"""The line: every video that is waiting, being made, or done, one after another.

    make(...)            line up any number of montages, over any paces, lengths and songs
    add(kind, ...)       line up one motion video, edit or transition
    nudge()              start the next one if nothing is running

Each video is an item with a number that is its own for good ("video 12"), so a person, a chat and
a terminal all mean the same one. A montage item belongs to a recipe: the clips, song, pace and
length as they were when it was asked for. The board can change straight after without touching what
is already in the line. A recipe's plans are made once and kept, so a quick video and its full-size
version are the same cut, and either can be opened in the editor.

The line shares the app's one job slot. Up to three montages of one recipe are drawn side by side,
as a draft is, because they share the reading and most of the waiting. A motion video, edit or
transition that stops is tried once more by itself. One that still fails says why and the rest go on,
and it leaves the list once the same thing has been asked for again. It is all kept in <data>/made.json, so quitting only pauses it.

    <data>/takes/<recipe>/   the recipe, its plans, quick videos and stills
    <exports>/[project/]<date> <name>/   what was finished, and Timelines/ for other editors
"""

from __future__ import annotations

import json
import os
import re
import shutil
import threading
import time
import uuid
from pathlib import Path

from . import pace as pace_mod, paths, sampleforge

MOST = 100                          # in one ask
KEPT = 300                          # items remembered
BESIDE = 3                          # montages drawn at once
OPEN = ("waiting", "running")


class LineError(ValueError):
    """Something the person can read and act on."""


def takes() -> Path:
    d = paths.data_dir() / "takes"
    d.mkdir(parents=True, exist_ok=True)
    return d


def share(total: int, ways: int) -> list[int]:
    """20 over 3 is 7, 7, 6."""
    return [total // ways + (i < total % ways) for i in range(ways)]


class Line:
    """`start(spec)` starts a job in the app's slot and returns it. `ready(recipe)` says what a recipe is
    still waiting for, or nothing."""

    def __init__(self, start, busy, ready, changed) -> None:
        self.start, self.busy, self.ready, self.changed = start, busy, ready, changed
        self.lock = threading.RLock()
        self.items: list[dict] = []          # oldest first
        self.recipes: dict[str, dict] = {}
        self.batches: dict[str, dict] = {}
        self.next_n = 1
        self.paused = False
        self.job = None                      # the job it is running, and which items that is
        self.on: list[int] = []
        self.file = paths.data_dir() / "made.json"
        self._load()

    # -- keeping -----------------------------------------------------------------------------------

    def _load(self) -> None:
        try:
            d = json.loads(self.file.read_text())
            self.items, self.recipes, self.batches = d["items"], d["recipes"], d["batches"]
            self.next_n, self.paused = int(d["next"]), bool(d.get("paused"))
        except (OSError, ValueError, KeyError, TypeError):
            return
        for it in self.items:
            if it["state"] == "running":                 # the app closed in the middle of it
                it.update(state="waiting", progress=0, label="")
            if it.get("file") and not Path(it["file"]).is_file():
                it["gone"] = True

    def _save(self) -> None:
        d = {"items": self.items, "recipes": self.recipes, "batches": self.batches, "next": self.next_n, "paused": self.paused}
        tmp = self.file.with_name(f"made.{os.getpid()}.{threading.get_ident()}.tmp")
        tmp.write_text(json.dumps(d))
        tmp.replace(self.file)

    def _touch(self) -> None:
        with self.lock:
            self._tidy()
            self._save()
        self.changed()

    def _tidy(self) -> None:
        """Forget the oldest items over the limit, ones with nothing to show first. Their quick copies go with them; exports are never touched."""
        extra = len(self.items) - KEPT
        for it in sorted((x for x in self.items if x["state"] not in OPEN), key=lambda x: bool(x.get("file")))[:max(0, extra)]:
            self.items.remove(it)
        live = {it.get("recipe") for it in self.items}
        for rid in [r for r in self.recipes if r not in live]:
            del self.recipes[rid]
            if re.fullmatch(r"[0-9a-f]{12}", rid):
                shutil.rmtree(takes() / rid, ignore_errors=True)
        batches = {it["batch"] for it in self.items}
        self.batches = {k: v for k, v in self.batches.items() if k in batches}

    # -- asking for things -------------------------------------------------------------------------------

    def _batch(self, name: str, project: str | None) -> str:
        bid = uuid.uuid4().hex[:12]
        self.batches[bid] = {"name": name, "project": project, "folder": None, "made": time.time()}
        return bid

    def _item(self, kind: str, batch: str, name: str, **more) -> dict:
        it = {"n": self.next_n, "kind": kind, "batch": batch, "name": name, "state": "waiting", "label": "", "progress": 0.0,
              "error": None, "file": None, "still": None, "asked": time.time(), "done": None, **more}
        self.next_n += 1
        self.items.append(it)
        return it

    def make(self, count: int, clips: list[dict], songs: list[dict], pairs: list[tuple[str, int]], *, overlay: bool, quick: bool,
             project: str | None = None, name: str = "", seed: int | None = None) -> list[dict]:
        """`count` montages in all, shared over every song and (pace, length) pair. A clip is {id, path, start, vault}, a
        song {source, sound, loop, start, name}."""
        if not 1 <= count <= MOST:
            raise LineError(f"Ask for 1 to {MOST} videos at a time.")
        if len(clips) < 2:
            raise LineError("Add at least two clips first.")
        free = shutil.disk_usage(paths.data_dir() if quick else paths.export_dir()).free
        if free < count * (6 if quick else 70) * 1_000_000 + 1_000_000_000:
            raise LineError(f"There isn't room for {count} videos on this disk ({free / 1e9:.1f} GB free).")
        ways = [(s, p, n) for s in songs for p, n in pairs]
        if not ways:
            raise LineError("Add a song first.")
        if count < len(ways):
            raise LineError(f"That is {len(ways)} different kinds of video, so ask for at least {len(ways)}.")
        with self.lock:
            bid = self._batch(name or (f"{pace_mod.get(ways[0][1]).name} {ways[0][2]}s" if len(ways) == 1 else f"{count} videos"), project)
            out = []
            for (song, pace, length), n in zip(ways, share(count, len(ways))):
                rid = uuid.uuid4().hex[:12]
                self.recipes[rid] = {"clips": clips, "source": song["source"], "sound": song.get("sound"), "loop": song.get("loop"), "start": song.get("start"),
                                     "pace": pace, "length": length, "overlay": overlay, "count": n, "seed": seed or int.from_bytes(os.urandom(3), "big") or 1}
                label = f"{pace_mod.get(pace).name} {length}s"
                if len(songs) > 1:
                    label = f"{Path(song['source']).stem[:40]} {label}"
                for v in range(1, n + 1):
                    out.append(self._item("montage", bid, f"{label} v{v}", recipe=rid, variation=v, pace=pace, length=length, want="quick" if quick else "full", have=None))
        self._touch()
        self.nudge()
        return out

    def add(self, kind: str, name: str, spec: dict, into: str | None = None, **more) -> dict:
        """`into` is the export folder. A motion video also carries its own `project`, the storyboard it draws."""
        with self.lock:
            it = self._item(kind, self._batch(name, into), name, spec=spec, want="full", have=None, **more)
        self._touch()
        self.nudge()
        return it

    def finish(self, ns: list[int]) -> list[dict]:
        """Quick videos at full size: the same cut, drawn again."""
        with self.lock:
            its = [self.find(n) for n in ns]
            for it in its:
                if it["kind"] != "montage" or it.get("have") != "quick" or it["state"] in OPEN:
                    raise LineError(f"Video {it['n']} is {'already full size' if it.get('have') == 'full' else 'not a finished quick video'}.")
            for it in its:
                it.update(state="waiting", want="full", progress=0.0, label="", error=None)
        self._touch()
        self.nudge()
        return its

    def retry(self, ns: list[int]) -> list[dict]:
        with self.lock:
            its = [self.find(n) for n in ns]
            for it in its:
                if it["state"] not in ("failed", "cancelled"):
                    raise LineError(f"Video {it['n']} didn't fail.")
                it.update(state="waiting", progress=0.0, label="", error=None)
                it.pop("tries", None)
        self._touch()
        self.nudge()
        return its

    def cancel(self, ns: list[int]) -> int:
        """Take videos out of the line. Three drawn side by side are one job, so the others go back in the line."""
        with self.lock:
            hit = [it for it in (self.find(n) for n in ns) if it["state"] in OPEN]
            stop = any(it["n"] in self.on for it in hit)
            for it in hit:
                # A finished quick video that was waiting for full size is still a quick video.
                it.update(state="done" if it.get("have") else "cancelled", want=it.get("have") or it.get("want"), progress=0.0, label="")
            job = self.job if stop else None
        if job:
            job.cancel()
        self._touch()
        return len(hit)

    def forget(self, ns: list[int]) -> int:
        with self.lock:
            its = [self.find(n) for n in ns]
            if any(it["state"] in OPEN for it in its):
                raise LineError("Cancel it first.")
            self.items = [x for x in self.items if x not in its]
        self._touch()
        return len(its)

    def closing(self) -> None:
        """The app is quitting. What is running goes back in the line, and nothing else starts."""
        with self.lock:
            self.busy = lambda: True

    def pause(self, on: bool) -> None:
        self.paused = on
        self._touch()
        if not on:
            self.nudge()

    # -- running -------------------------------------------------------------------------------------------

    def find(self, n: int) -> dict:
        it = next((x for x in self.items if x["n"] == int(n)), None)
        if not it:
            raise LineError(f"There is no video {n}.")
        return it

    def _pick(self) -> list[dict]:
        """What to run next: the first item that has what it needs, and its twins."""
        seen: dict[str, str] = {}
        for it in self.items:
            if it["state"] != "waiting":
                continue
            if it["kind"] != "montage":
                return [it]
            rid = it["recipe"]
            if rid not in seen:
                seen[rid] = self.ready(self.recipes[rid])
            it["label"] = seen[rid]
            if not seen[rid]:
                return [x for x in self.items if x["state"] == "waiting" and x.get("recipe") == rid and x["want"] == it["want"]][:BESIDE]
        return []

    def nudge(self) -> None:
        with self.lock:
            if self.paused or self.job or self.busy():
                return
            its = self._pick()
            if not its:
                return
            first, batch = its[0], self.batches[its[0]["batch"]]
            for it in its:
                it.update(state="running", label="Starting", progress=0.0)
            self.on = [it["n"] for it in its]
            try:
                if first["kind"] == "montage":
                    spec = {"kind": "make", "dir": str(takes() / first["recipe"]), "recipe": self.recipes[first["recipe"]], "quick": first["want"] == "quick",
                            "batch": dict(batch), "picks": [{"n": it["n"], "variation": it["variation"], "name": it["name"]} for it in its]}
                else:
                    spec = {**first["spec"], "name": first["name"]}
                self.job = self.start(spec)
            except Exception as e:                       # it couldn't even start: say so and go on to the next
                for it in its:
                    it.update(state="failed", error=str(e) or e.__class__.__name__, label="")
                self.job, self.on = None, []
        self._touch()
        if self.job is None:
            self.nudge()

    def event(self, job, ev: dict) -> None:
        """Something its job said: how far one video is, that one is done, or that one failed."""
        with self.lock:
            if job is not self.job:
                return
            kind = ev.get("event")
            if kind == "stage":
                for it in self._running():
                    it["label"] = ev.get("label") or it["label"]
                    it["progress"] = round(float((ev.get("each") or {}).get(str(it["n"]), job.progress)), 3)
                self.changed(True)
                return
            if kind == "written":                        # trying it again draws the storyboard it has
                for it in self._running():
                    it["spec"]["write"] = False
                self._save()
                return
            it = next((x for x in self._running() if x["n"] == ev.get("n")), None)
            if not it:
                return
            if kind == "made":
                self._done(it, ev)
            elif kind == "failed":
                it.update(state="failed", error=ev.get("message") or "It could not be made.", label="", progress=0.0)
        self._touch()

    def _running(self) -> list[dict]:
        return [it for it in self.items if it["n"] in self.on and it["state"] == "running"]

    def _done(self, it: dict, got: dict) -> None:
        it.update(state="done", have=it["want"], progress=1.0, label="", error=None, done=time.time(), file=got["file"], still=got.get("still") or it.get("still"), folder=got.get("folder"))
        it.pop("gone", None)
        it.update({k: got[k] for k in ("cuts", "seconds", "took") if got.get(k) is not None})
        if it["kind"] == "montage" and it["have"] == "full":
            self.batches[it["batch"]]["folder"] = got.get("folder")

    def ended(self, job) -> None:
        """Its job is over, whichever way. Anything still marked running gets its answer here."""
        with self.lock:
            if job is not self.job:
                return
            left = self._running()
            res = job.result or {}
            for it in left:
                if job.state == "done" and it["kind"] != "montage":
                    f = res.get("video") or next((x for x in res.get("files") or [] if x.endswith(".mp4")), None)
                    if f:
                        self._done(it, {"file": f, "still": res.get("cover"), "folder": res.get("folder")})
                        continue
                if job.state == "cancelled":             # one of three was taken out: the other two go again
                    it.update(state="waiting", progress=0.0, label="")
                elif it["kind"] != "montage" and not it.get("tries"):
                    it.update(state="waiting", progress=0.0, label="", tries=1)
                else:
                    it.update(state="failed", error=job.error or "It stopped before it was done.", label="", progress=0.0)
                    if it["kind"] == "montage" and not (takes() / it["recipe"] / "recipe.json").is_file():
                        for x in self.items:             # the clips or the song are the trouble, so its twins would fail the same way
                            if x["state"] == "waiting" and x.get("recipe") == it["recipe"]:
                                x.update(state="failed", error=it["error"], label="")
            self.job, self.on = None, []
        self._touch()

    # -- showing -----------------------------------------------------------------------------------------------

    def recipe_of(self, n: int) -> tuple[dict, dict]:
        """A made montage as the editor wants it: what a draft is, and which of its cuts."""
        it = self.find(n)
        f = takes() / str(it.get("recipe")) / "recipe.json"
        if it["kind"] != "montage" or not (f.parent / f"plan-{it.get('variation')}.json").is_file():
            raise LineError(f"Video {n} can't be opened in the editor{'' if it['kind'] == 'montage' else ': only montages can'}.")
        r = json.loads(f.read_text())
        return {"job": it["recipe"], "dir": str(f.parent), "audio": r["audio"], "source": r["source"], "sound": r["sound"], "overlay": r["overlay"], "clips": r["clips"]}, it

    @staticmethod
    def _of(it: dict) -> str | None:
        """The motion project or edit a video is drawn from."""
        return it.get("project") or ((it.get("spec") or {}).get("edit") or {}).get("id")

    def failed(self) -> list[int]:
        """What failed and still matters: not one whose storyboard or edit has been asked for again since."""
        with self.lock:
            last = {of: it["n"] for it in self.items if it["state"] != "cancelled" and (of := self._of(it))}
            return [it["n"] for it in self.items if it["state"] == "failed" and last.get(self._of(it), it["n"]) == it["n"]]

    def view(self) -> dict:
        """Every item, newest first, but a failed one that was made again. The list is never cut: what is being made is often far from the newest."""
        with self.lock:
            rows, bad = [], self.failed()
            for it in self.items:
                if it["state"] == "failed" and it["n"] not in bad:
                    continue
                r = {k: it[k] for k in ("n", "kind", "name", "state", "label", "progress", "error", "have", "want", "pace", "length", "cuts", "seconds", "asked", "done", "gone") if it.get(k) is not None}
                of = self._of(it)
                rows.append({**r, "group": it["batch"], "batch": self.batches.get(it["batch"], {}).get("name"), "ready": bool(it.get("file")) and not it.get("gone"), "stamp": round(it.get("done") or 0), **({"of": of} if of else {})})
            count = lambda s: sum(it["state"] == s for it in self.items)      # noqa: E731
            return {"paused": self.paused, "items": rows[::-1], "waiting": count("waiting"), "running": count("running"), "left": self._left()}

    def left(self) -> float | None:
        with self.lock:
            return self._left()

    def _left(self) -> float | None:
        """Seconds to go, from how long the last montages took for each second of video. None until there is something to go on."""
        todo = [it for it in self.items if it["state"] in OPEN]
        rate = {}
        for q in ("quick", "full"):
            took = [it["took"] / it["seconds"] for it in self.items if it.get("took") and it.get("seconds") and it.get("have") == q][-8:]
            rate[q] = sum(took) / len(took) if took else None
        if not todo or any(it["kind"] != "montage" or rate[it["want"]] is None for it in todo):
            return None
        return round(sum(rate[it["want"]] * it["length"] * (1 - it["progress"]) for it in todo))


def song_of(audio: dict | None, settings: dict) -> dict:
    """The song on the board as a recipe keeps it."""
    if not audio:
        raise LineError("Add a song first.")
    if audio.get("status") == "error":
        raise LineError(f"The song can't be used: {audio.get('error')}")
    return {"source": audio.get("source") or audio["path"], "sound": dict(settings["sound"]), "loop": audio.get("forge"), "start": settings.get("audio_start")}


def song_from(path: str, settings: dict) -> dict:
    p = os.path.realpath(path)
    return {"source": p, "sound": dict(settings["sound"]), "loop": sampleforge.info_for(p), "start": None}
