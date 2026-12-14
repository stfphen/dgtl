"""DGTLize's local server: the panel UI, the session, background prep, and jobs.

    python -m dgtlize serve        http://127.0.0.1:8793  (DGTLIZE_PORT to change it)

It binds 127.0.0.1 only and checks every request's Host (so a DNS-rebinding page can't
reach it), any Origin, and, on anything that changes state, an `X-DGTLize: 1` header a
cross-site page can't send without a preflight this server never answers.

The session (clips, their 5 s windows, the song, the settings, the last draft) lives in
~/.dgtlize/session.json. Clips come from the Finder or from the ClipVault library
(/api/clipvault/*, proxied here because ClipVault's own API refuses other origins); any
clip ClipVault knows carries its tags, rating and flags into the cut. Importing a clip makes its proxy and filmstrip at once; moving
its window re-reads that window and cuts it to 9:16 in the background, so pressing
DGTLize mostly finds the work already done. Drafts and exports run as a separate
`python -m dgtlize job` process: it streams JSON lines, and cancelling kills its group.

DGTLIZE_EXIT_ON_STDIN_CLOSE=1 makes the server quit when its stdin closes, which is how
the native app takes it down with it.
"""

from __future__ import annotations

import json
import mimetypes
import os
import re
import shutil
import signal
import subprocess
import sys
import threading
import time
import traceback
import uuid
from concurrent.futures import ThreadPoolExecutor
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

from . import __version__, clipvault, pace as pace_mod, paths, pipeline

DEFAULT_PORT = 8793
VIDEO_EXT = {".mov", ".mp4", ".m4v", ".avi", ".mkv", ".webm", ".mts", ".m2ts", ".3gp", ".mxf"}
AUDIO_EXT = {".mp3", ".wav", ".m4a", ".aac", ".aif", ".aiff", ".flac", ".ogg", ".opus", ".caf"}
MAX_UPLOAD = 8 * 1024 ** 3
KEEP_JOBS = 6
LENGTHS = [int(x) for x in pace_mod.LENGTHS]


def _kind_of(path: str) -> str | None:
    ext = Path(path).suffix.lower()
    return "video" if ext in VIDEO_EXT else "audio" if ext in AUDIO_EXT else None


def _expand(items: list[str]) -> list[str]:
    """Files as given, and the media inside any folder (one level, by name)."""
    out: list[str] = []
    for raw in items:
        p = Path(str(raw)).expanduser()
        if p.is_dir():
            out += [str(c) for c in sorted(p.iterdir(), key=lambda c: c.name.lower())
                    if c.is_file() and not c.name.startswith(".") and _kind_of(c.name)]
        elif p.is_file():
            out.append(str(p))
    return out


class ApiError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


# -- the session ---------------------------------------------------------------------

class Session:
    def __init__(self) -> None:
        self.lock = threading.RLock()
        self.changed = threading.Condition(self.lock)
        self.version = 1
        self.file = paths.data_dir() / "session.json"
        self.clips: list[dict] = []
        self.audio: dict | None = None
        self.settings = {"pace": pace_mod.DEFAULT, "length": 15, "variations": 3, "overlay": True,
                         "audio_start": None, "project": None}
        self.draft: dict | None = None
        self.exports: list[dict] = []
        self.job: Job | None = None
        self.prep = ThreadPoolExecutor(max_workers=3, thread_name_prefix="prep")
        self.warmer = ThreadPoolExecutor(max_workers=1, thread_name_prefix="warm")
        self.audio_worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="audio")
        self.warm_gen: dict[str, int] = {}
        self.idle = threading.Event()
        self.idle.set()
        self._last_bump = 0.0
        self._load()

    # persistence ---------------------------------------------------------------

    def _load(self) -> None:
        try:
            data = json.loads(self.file.read_text())
        except (OSError, ValueError):
            return
        self.settings.update({k: v for k, v in (data.get("settings") or {}).items() if k in self.settings})
        if self.settings["pace"] not in {p["key"] for p in pace_mod.catalogue()}:
            self.settings["pace"] = pace_mod.DEFAULT
        self.draft = data.get("draft")
        if self.draft and not Path(self.draft.get("dir", "")).is_dir():
            self.draft = None
        if self.draft and (self.draft.get("result") or {}).get("plan_version") != pipeline.PLAN_VERSION:
            self.draft = None   # made by an older engine: its plans can't be exported now
        self.exports = [e for e in data.get("exports") or [] if Path(e.get("folder", "")).is_dir()][:10]
        for c in data.get("clips") or []:
            if not Path(c["path"]).is_file():
                c.update(status="missing", error="The file has moved or been deleted.")
                self.clips.append(c)
                continue
            c.update(status="queued", error=None)
            self.clips.append(c)
            self.prep.submit(self._prep_clip, c["id"])
        a = data.get("audio")
        if a and Path(a["path"]).is_file():
            self.audio = {**a, "status": "queued", "error": None}
            self.audio_worker.submit(self._prep_audio, a["path"])

    def save(self) -> None:
        with self.lock:
            data = {"settings": self.settings, "draft": self.draft, "exports": self.exports,
                    "clips": [{k: c.get(k) for k in ("id", "path", "name", "start", "suggested_start",
                                                       "duration", "width", "height", "fps", "interest", "read",
                                                       "vault")}
                              for c in self.clips],
                    "audio": {k: self.audio.get(k) for k in ("id", "path", "name")} if self.audio else None}
        tmp = self.file.with_name(f"session.{os.getpid()}.{threading.get_ident()}.tmp")
        tmp.write_text(json.dumps(data))
        tmp.replace(self.file)

    def bump(self, throttle: bool = False, persist: bool = False) -> None:
        with self.lock:
            now = time.monotonic()
            if throttle and now - self._last_bump < 0.2:
                return
            self._last_bump = now
            self.version += 1
            self.changed.notify_all()
        if persist:
            self.save()

    # views ---------------------------------------------------------------------

    def state(self) -> dict:
        with self.lock:
            return {
                "version": self.version, "app": "DGTLize", "appVersion": __version__,
                "limits": {"clips": paths.MAX_CLIPS, "window": paths.WINDOW_SECONDS},
                "paces": pace_mod.catalogue(), "lengths": LENGTHS,
                "settings": dict(self.settings),
                "clips": [self._clip_view(c) for c in self.clips],
                "audio": self._audio_view(),
                "job": self.job.view() if self.job else None,
                "draft": self._draft_view(),
                "exports": self.exports[:5],
                "exportDir": str(paths.export_dir()),
            }

    def _clip_view(self, c: dict) -> dict:
        v = {k: c.get(k) for k in ("id", "name", "path", "status", "error", "start", "suggested_start",
                                   "duration", "width", "height", "fps", "interest", "read", "warm",
                                   "vault")}
        if c.get("status") == "ready":
            v["strip"] = f"/api/clips/{c['id']}/strip"
            v["proxy"] = f"/api/clips/{c['id']}/proxy"
        return v

    def _audio_view(self) -> dict | None:
        if not self.audio:
            return None
        a = {k: v for k, v in self.audio.items() if k not in ("beats", "downbeats", "peaks", "energy")}
        if a.get("status") == "ready":
            a["file"] = "/api/audio/file"
            a["detail"] = "/api/audio"
        return a

    def _draft_view(self) -> dict | None:
        d = self.draft
        if not d:
            return None
        res = d["result"]
        return {"job": d["job"], "pace": res["pace"], "length": res["length"], "start": res["start"],
                "seed": res["seed"], "stale": d.get("stale", False),
                "variations": [_variation_view(d["job"], v) for v in res["variations"]]}

    def find(self, cid: str) -> dict:
        for c in self.clips:
            if c["id"] == cid:
                return c
        raise ApiError(404, "No clip with that id.")

    # clips ---------------------------------------------------------------------

    def add_clips(self, items: list[str], vault: dict[str, dict] | None = None) -> dict:
        """Add files (or the media in folders). `vault` maps a path to what ClipVault
        knows about it, when the clips came from the library."""
        files = _expand(items)
        vault = {k.lower(): v for k, v in (vault or {}).items()}
        added, skipped, audio = [], [], None
        with self.lock:
            have = {c["id"] for c in self.clips}
            for f in files:
                kind = _kind_of(f)
                if kind == "audio":
                    audio = audio or f
                    continue
                if kind != "video":
                    skipped.append({"name": Path(f).name, "why": "not a video"})
                    continue
                if len(self.clips) >= paths.MAX_CLIPS:
                    skipped.append({"name": Path(f).name, "why": f"the limit is {paths.MAX_CLIPS} clips"})
                    continue
                try:
                    cid = pipeline.file_id(f)
                except OSError as e:
                    skipped.append({"name": Path(f).name, "why": str(e)})
                    continue
                if cid in have:
                    skipped.append({"name": Path(f).name, "why": "already added"})
                    continue
                have.add(cid)
                c = {"id": cid, "path": os.path.realpath(f), "name": Path(f).name, "status": "queued",
                     "error": None, "start": None, "vault": vault.get(f.lower())}
                self.clips.append(c)
                added.append(cid)
                self.prep.submit(self._prep_clip, cid)
            self._mark_stale()
        if audio:
            self.set_audio(audio)
        self.bump(persist=True)
        return {"added": len(added), "skipped": skipped, "audio": Path(audio).name if audio else None}

    def _prep_clip(self, cid: str) -> None:
        with self.lock:
            try:
                c = self.find(cid)
            except ApiError:
                return
            c["status"] = "preparing"
            path = c["path"]
        self.bump()
        try:
            meta = pipeline.prep_clip(path)
        except Exception as e:   # shown on the clip's row
            with self.lock:
                c["status"], c["error"] = "error", _message(e)
            self.bump(persist=True)
            return
        with self.lock:
            if meta["id"] != cid:   # the file changed since it was added
                self.warm_gen.pop(cid, None)
                c["id"] = cid = meta["id"]
            c.update(status="ready", error=None, name=meta["name"],
                     duration=round(meta["proxy"]["duration"], 3), width=meta["probe"]["width"],
                     height=meta["probe"]["height"], fps=round(meta["probe"]["fps"], 3),
                     suggested_start=meta["suggested_start"],
                     interest=[round(float(x), 3) for x in meta.get("interest") or []])
            if c.get("start") is None:
                c["start"] = meta["suggested_start"]
            c["start"], _ = pipeline.window_for(meta, c["start"])
        self.bump(persist=True)
        self.warm(cid, delay=0.0)
        if c.get("vault") is None:
            self._vault_lookup(cid, path)

    def _vault_lookup(self, cid: str, path: str) -> None:
        """Ask ClipVault whether it knows a file added from the Finder. Quiet when
        ClipVault isn't on this Mac."""
        try:
            hit = clipvault.lookup([path]).get(path)
        except Exception:   # never let the library break an import
            return
        if not hit:
            return
        with self.lock:
            try:
                self.find(cid)["vault"] = clipvault.cut_meta(hit)
            except ApiError:
                return
            self._mark_stale()
        self.bump(persist=True)

    def import_from_vault(self, ids: list[str]) -> dict:
        try:
            items = clipvault.assets(ids)
        except clipvault.Unavailable as e:
            raise ApiError(409, str(e))
        why = {"offline": "its drive isn't connected", "missing": "the file was moved or deleted",
               "blocked": "macOS hasn't allowed DGTLize into that folder"}
        online = [it for it in items if it["online"]]
        res = self.add_clips([it["path"] for it in online],
                             vault={it["path"]: clipvault.cut_meta(it) for it in online})
        res["skipped"] += [{"name": it["name"], "why": why.get(it["state"], "it can't be read")}
                           for it in items if not it["online"]]
        return res

    def set_window(self, cid: str, start: float) -> dict:
        with self.lock:
            c = self.find(cid)
            if c.get("status") != "ready":
                raise ApiError(409, "That clip is still being prepared.")
            meta = pipeline.load_clip(cid)
            c["start"], _ = pipeline.window_for(meta, start)
            c["read"], c["warm"] = None, None
            self._mark_stale()
        self.bump(persist=True)
        self.warm(cid)
        return self._clip_view(c)

    def remove_clip(self, cid: str) -> None:
        with self.lock:
            c = self.find(cid)
            self.clips.remove(c)
            self.warm_gen.pop(cid, None)
            self._mark_stale()
        self.bump(persist=True)

    def clear_clips(self) -> None:
        with self.lock:
            self.clips.clear()
            self.warm_gen.clear()
            self._mark_stale()
        self.bump(persist=True)

    def warm(self, cid: str, delay: float = 0.6) -> None:
        """Read the window and cut it to 9:16 at draft size, after the scrubber settles."""
        with self.lock:
            gen = self.warm_gen.get(cid, 0) + 1
            self.warm_gen[cid] = gen
        self.warmer.submit(self._warm, cid, gen, delay)

    def _warm(self, cid: str, gen: int, delay: float) -> None:
        time.sleep(delay)
        self.idle.wait()   # never compete with a running job
        with self.lock:
            if self.warm_gen.get(cid) != gen:
                return
            try:
                c = self.find(cid)
            except ApiError:
                return
            start = c["start"]
            c["warm"] = "reading"
        self.bump()
        try:
            meta = pipeline.load_clip(cid)
            meta["path"] = c["path"]
            a = pipeline.analysis_for(meta, start)
            with self.lock:
                if self.warm_gen.get(cid) == gen:
                    c["read"] = _read_view(a)
            self.bump()
            pipeline.source_for(meta, start, a, cached=True)
            with self.lock:
                if self.warm_gen.get(cid) == gen:
                    c["warm"] = "ready"
        except Exception as e:   # a failed warm-up is retried by the job itself
            with self.lock:
                c["warm"] = None
            print(f"warm {cid}: {_message(e)}", file=sys.stderr)
        self.bump(persist=True)

    # audio ---------------------------------------------------------------------

    def set_audio(self, path: str) -> None:
        path = os.path.realpath(str(Path(path).expanduser()))
        if not Path(path).is_file():
            raise ApiError(404, "That audio file isn't there.")
        if _kind_of(path) not in ("audio", "video"):
            raise ApiError(400, "Pick an audio file (mp3, wav, m4a, aiff, flac).")
        with self.lock:
            self.audio = {"id": None, "path": path, "name": Path(path).name, "status": "queued", "error": None}
            self.settings["audio_start"] = None
            self._mark_stale()
        self.bump(persist=True)
        self.audio_worker.submit(self._prep_audio, path)

    def _prep_audio(self, path: str) -> None:
        with self.lock:
            if not self.audio or self.audio["path"] != path:
                return
            self.audio["status"] = "preparing"
        self.bump()
        try:
            info = pipeline.prep_audio(path)
        except Exception as e:
            with self.lock:
                if self.audio and self.audio["path"] == path:
                    self.audio.update(status="error", error=_message(e))
            self.bump(persist=True)
            return
        with self.lock:
            if not self.audio or self.audio["path"] != path:
                return
            self.audio = {**info, "status": "ready", "error": None, "beat_count": len(info["beats"])}
        self.bump(persist=True)

    def audio_detail(self) -> dict:
        with self.lock:
            if not self.audio or self.audio.get("status") != "ready":
                raise ApiError(409, "No song is ready yet.")
            keep = ("id", "name", "duration", "bpm", "drop", "beats", "downbeats", "peaks", "energy", "suggested")
            return {k: self.audio.get(k) for k in keep}

    def remove_audio(self) -> None:
        with self.lock:
            self.audio = None
            self.settings["audio_start"] = None
            self._mark_stale()
        self.bump(persist=True)

    # settings ------------------------------------------------------------------

    def update_settings(self, body: dict) -> dict:
        with self.lock:
            s = self.settings
            if "pace" in body:
                pace_mod.get(str(body["pace"]))   # raises on an unknown pace
                s["pace"] = str(body["pace"])
            if "project" in body:
                s["project"] = _project_name(body["project"])
            if "length" in body:
                if int(body["length"]) not in LENGTHS:
                    raise ApiError(400, f"Length is one of {LENGTHS} seconds.")
                s["length"] = int(body["length"])
            if "variations" in body:
                s["variations"] = max(1, min(5, int(body["variations"])))
            if "overlay" in body:
                s["overlay"] = bool(body["overlay"])
            if "audio_start" in body:
                v = body["audio_start"]
                if v is not None and self.audio and self.audio.get("duration"):
                    v = max(0.0, min(float(v), max(0.0, self.audio["duration"] - s["length"])))
                s["audio_start"] = None if v is None else round(float(v), 3)
            if set(body) - {"project"}:   # the project only decides where exports go
                self._mark_stale()
        self.bump(persist=True)
        return dict(self.settings)

    def _mark_stale(self) -> None:
        if self.draft:
            self.draft["stale"] = True

    # jobs ----------------------------------------------------------------------

    def start_draft(self, seed: int | None = None) -> dict:
        with self.lock:
            self._no_job_running()
            if not self.audio or self.audio.get("status") != "ready":
                raise ApiError(409, "Add a song first.")
            ready = [c for c in self.clips if c.get("status") == "ready"]
            if len(ready) < 2:
                raise ApiError(409, "Add at least two clips.")
            busy = [c for c in self.clips if c.get("status") in ("queued", "preparing")]
            if busy:
                raise ApiError(409, f"Still preparing {len(busy)} clip{'s' if len(busy) > 1 else ''}.")
            s = self.settings
            job = {"kind": "draft", "pace": s["pace"], "audio": self.audio["path"], "length": s["length"],
                   "variations": s["variations"], "overlay": s["overlay"], "start": s["audio_start"],
                   "seed": seed or int.from_bytes(os.urandom(3), "big"),
                   "clips": [{"id": c["id"], "path": c["path"], "start": c["start"], "vault": c.get("vault")}
                             for c in ready]}
            self.job = Job(self, job)
        self._prune_jobs()
        self.job.start()
        self.bump()
        return self.job.view()

    def start_export(self, variations: list[int]) -> dict:
        with self.lock:
            self._no_job_running()
            d = self.draft
            if not d:
                raise ApiError(409, "Make a draft first.")
            have = {v["variation"] for v in d["result"]["variations"]}
            chosen = sorted({int(v) for v in variations} & have) or sorted(have)
            for c in d["clips"]:
                if not Path(c["path"]).is_file():
                    raise ApiError(409, f"{Path(c['path']).name} has moved since the draft. Re-draft first.")
            job = {"kind": "export", "pace": d["result"]["pace"], "audio": d["audio"],
                   "overlay": d["overlay"], "clips": d["clips"], "draft_dir": d["dir"],
                   "variations": chosen, "project": self.settings.get("project")}
            self.job = Job(self, job)
        self.job.start()
        self.bump()
        return self.job.view()

    def _no_job_running(self) -> None:
        if self.job and self.job.state == "running":
            raise ApiError(409, "A render is already running.")

    def job_finished(self, job: "Job") -> None:
        with self.lock:
            if job.state == "done" and job.result:
                if job.result["kind"] == "draft":
                    self.draft = {"job": job.id, "dir": str(job.dir), "audio": job.spec["audio"],
                                  "overlay": job.spec["overlay"], "clips": job.spec["clips"],
                                  "result": job.result, "stale": False}
                else:
                    self.exports.insert(0, {"job": job.id, "folder": job.result["folder"],
                                            "files": [Path(f).name for f in job.result["files"]],
                                            "made": time.strftime("%H:%M")})
                    self.exports = self.exports[:10]
        self.idle.set()
        self.bump(persist=True)

    def _prune_jobs(self) -> None:
        """Keep the last few job folders; drafts are cheap to remake."""
        root = paths.jobs_dir()
        keep = {self.draft["job"]} if self.draft else set()
        dirs = sorted((d for d in root.iterdir() if d.is_dir()), key=lambda d: d.stat().st_mtime, reverse=True)
        for d in dirs[KEEP_JOBS:]:
            if d.name not in keep:
                shutil.rmtree(d, ignore_errors=True)

    def job_file(self, jid: str, name: str) -> Path:
        if not re.fullmatch(r"[0-9a-f]{12}", jid) or not re.fullmatch(r"preview-\d+\.(mp4|jpg)", name):
            raise ApiError(404, "Not found.")
        f = paths.jobs_dir() / jid / name
        if not f.is_file():
            raise ApiError(404, "Not found.")
        return f

    def shutdown(self) -> None:
        if self.job and self.job.state == "running":
            self.job.cancel()


def _message(e: Exception) -> str:
    return str(e) or e.__class__.__name__


def _project_name(v) -> str | None:
    """A project is a folder under the export folder: keep its name to safe characters."""
    if v is None:
        return None
    name = re.sub(r"[^\w .&()+-]", "", str(v)).strip(" .")[:80]
    return name or None


def _read_view(a) -> dict:
    """What the clip reader saw in the window, for the row's chips."""
    return {"camera": a.camera, "scale": a.scale, "motion": round(float(a.motion), 3),
            "crop_x": round(float(a.crop_x), 4), "crop_y": round(float(a.crop_y), 4),
            "action": round(float(a.action), 3), "quality": round(float(a.quality), 3),
            "composition": round(float(a.composition), 3), "faces": int(a.faces),
            "cuts": len(a.cuts or [])}


def _variation_view(jid: str, v: dict) -> dict:
    out = {k: v[k] for k in ("variation", "cuts", "shots", "bpm", "length", "opener", "drop")}
    out["video"] = f"/api/jobs/{jid}/files/{Path(v['video']).name}"
    out["poster"] = f"/api/jobs/{jid}/files/{Path(v['poster']).name}"
    return out


# -- jobs ----------------------------------------------------------------------------

STAGE_SPAN = {"draft": {"analyze": (0.0, 0.12), "plan": (0.12, 0.15), "cut": (0.15, 0.35),
                        "render": (0.35, 1.0)},
              "export": {"export": (0.0, 1.0)}}


class Job:
    def __init__(self, session: Session, spec: dict) -> None:
        self.session = session
        self.id = uuid.uuid4().hex[:12]
        self.kind = spec["kind"]
        self.dir = paths.jobs_dir() / self.id
        self.dir.mkdir(parents=True)
        spec = {**spec, "out_dir": str(self.dir)} if self.kind == "draft" else spec
        self.spec = spec
        self.state = "running"
        self.stage, self.label, self.done, self.total = "start", "Starting", 0, 1
        self.progress = 0.0
        self.variations: list[dict] = []
        self.result: dict | None = None
        self.error: str | None = None
        self.started = time.time()
        self.finished: float | None = None
        self.proc: subprocess.Popen | None = None
        self.cancelled = False

    def view(self) -> dict:
        v = {"id": self.id, "kind": self.kind, "state": self.state, "stage": self.stage,
             "label": self.label, "done": self.done, "total": self.total,
             "progress": round(self.progress, 4), "error": self.error,
             "elapsed": round((self.finished or time.time()) - self.started, 1)}
        if self.kind == "draft":
            v["variations"] = [_variation_view(self.id, x) for x in self.variations]
            v["expected"] = int(self.spec.get("variations") or 0)
        else:
            v["expected"] = len(self.spec.get("variations") or [])
        if self.kind == "export" and self.result:
            v["folder"] = self.result["folder"]
        return v

    def start(self) -> None:
        (self.dir / "job.json").write_text(json.dumps(self.spec))
        self.session.idle.clear()
        env = {**os.environ, "PYTHONUNBUFFERED": "1"}
        env.pop("DGTLIZE_EXIT_ON_STDIN_CLOSE", None)
        self.log = open(self.dir / "worker.log", "wb")
        self.proc = subprocess.Popen([sys.executable, "-m", "dgtlize", "job", str(self.dir / "job.json")],
                                     cwd=str(paths.APP_ROOT), env=env, stdin=subprocess.DEVNULL,
                                     stdout=subprocess.PIPE, stderr=self.log, start_new_session=True)
        threading.Thread(target=self._read, name=f"job-{self.id}", daemon=True).start()

    def _read(self) -> None:
        assert self.proc and self.proc.stdout
        for raw in self.proc.stdout:
            try:
                ev = json.loads(raw)
            except ValueError:
                continue
            kind = ev.get("event")
            if kind == "stage":
                self.stage, self.label = ev.get("stage", self.stage), ev.get("label", self.label)
                self.done, self.total = int(ev.get("done", 0)), max(1, int(ev.get("total", 1)))
                lo, hi = STAGE_SPAN[self.kind].get(self.stage, (self.progress, self.progress))
                self.progress = max(self.progress, lo + (hi - lo) * self.done / self.total)
                self.session.bump(throttle=True)
            elif kind == "variation" and self.kind == "draft":
                self.variations.append(ev["variation"])
                self.variations.sort(key=lambda v: v["variation"])
                self.session.bump()
            elif kind == "done":
                self.result = ev["result"]
            elif kind == "error":
                self.error = ev.get("message") or "The render failed."
                (self.dir / "error.txt").write_text(ev.get("trace", ""))
        self.proc.stdout.close()
        code = self.proc.wait()
        self.log.close()
        self.finished = time.time()
        if self.cancelled:
            self.state, self.error = "cancelled", None
        elif code == 0 and self.result:
            self.state, self.progress = "done", 1.0
            if self.kind == "draft":
                self.variations = self.result["variations"]
        else:
            self.state = "error"
            if not self.error:
                tail = (self.dir / "worker.log").read_text(errors="replace").strip().splitlines()[-3:]
                self.error = "The render stopped unexpectedly. " + " ".join(tail)[-300:]
        self.session.job_finished(self)

    def cancel(self) -> None:
        if self.proc and self.proc.poll() is None:
            self.cancelled = True
            try:
                os.killpg(self.proc.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass


# -- HTTP ----------------------------------------------------------------------------

class Server(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address) -> None:
        """A page that navigates away or a video that seeks drops its connection mid-
        request. That is routine; anything else still gets a traceback in the log."""
        if isinstance(sys.exc_info()[1], (ConnectionResetError, BrokenPipeError, TimeoutError)):
            return
        super().handle_error(request, client_address)


ROUTES: list[tuple[str, re.Pattern, str]] = []


def route(method: str, pattern: str):
    def deco(fn):
        ROUTES.append((method, re.compile(f"^{pattern}$"), fn.__name__))
        return fn
    return deco


class Handler(BaseHTTPRequestHandler):
    server_version = f"DGTLize/{__version__}"
    protocol_version = "HTTP/1.1"
    session: Session
    port: int

    def log_message(self, fmt, *args) -> None:   # quiet: the app has no console
        if os.environ.get("DGTLIZE_LOG_REQUESTS"):
            super().log_message(fmt, *args)

    # plumbing ------------------------------------------------------------------

    def _allowed_hosts(self) -> set[str]:
        return {f"127.0.0.1:{self.port}", f"localhost:{self.port}"}

    def _guard(self) -> None:
        hosts = self._allowed_hosts()
        if self.headers.get("Host", "") not in hosts:
            raise ApiError(403, "Wrong host.")
        origin = self.headers.get("Origin")
        if origin and origin not in {f"http://{h}" for h in hosts}:
            raise ApiError(403, "Wrong origin.")
        if self.command not in ("GET", "HEAD") and self.headers.get("X-DGTLize") != "1":
            raise ApiError(403, "Missing the X-DGTLize header.")

    def _dispatch(self) -> None:
        url = urlparse(self.path)
        self.query = parse_qs(url.query)
        try:
            self._guard()
            if url.path == "/healthz":
                return self._send(200, b"dgtlize", "text/plain; charset=utf-8")
            if url.path.startswith("/api/"):
                for method, pattern, name in ROUTES:
                    m = pattern.match(url.path)
                    if m and (method == self.command or (method == "GET" and self.command == "HEAD")):
                        return getattr(self, name)(*[unquote(g) for g in m.groups()])
                raise ApiError(404, "No such endpoint.")
            if self.command not in ("GET", "HEAD"):
                raise ApiError(405, "Method not allowed.")
            return self._static(url.path)
        except ApiError as e:
            self._json({"error": str(e)}, e.status)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as e:   # keep serving; report it
            traceback.print_exc()
            try:
                self._json({"error": _message(e)}, 500)
            except (BrokenPipeError, ConnectionResetError):
                pass

    do_GET = do_HEAD = do_POST = do_PUT = do_PATCH = do_DELETE = _dispatch

    def _body(self) -> dict:
        n = int(self.headers.get("Content-Length") or 0)
        if not n:
            return {}
        if "application/json" not in (self.headers.get("Content-Type") or ""):
            raise ApiError(415, "Send JSON.")
        try:
            data = json.loads(self.rfile.read(n))
        except ValueError:
            raise ApiError(400, "That isn't valid JSON.")
        if not isinstance(data, dict):
            raise ApiError(400, "Send a JSON object.")
        return data

    def _send(self, status: int, body: bytes, ctype: str, extra: dict | None = None) -> None:
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, data, status: int = 200) -> None:
        self._send(status, json.dumps(data).encode(), "application/json; charset=utf-8",
                   {"Cache-Control": "no-store"})

    def _file(self, path: Path, ctype: str | None = None, cache: str = "private, max-age=3600") -> None:
        size = path.stat().st_size
        ctype = ctype or mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        start, end, status = 0, size - 1, 200
        rng = self.headers.get("Range")
        if rng:
            m = re.fullmatch(r"bytes=(\d*)-(\d*)", rng.strip())
            if not m or (m.group(1) == "" and m.group(2) == ""):
                return self._send(416, b"", "text/plain", {"Content-Range": f"bytes */{size}"})
            if m.group(1) == "":
                start = max(0, size - int(m.group(2)))
            else:
                start = int(m.group(1))
                end = min(size - 1, int(m.group(2))) if m.group(2) else size - 1
            if start >= size or start > end:
                return self._send(416, b"", "text/plain", {"Content-Range": f"bytes */{size}"})
            status = 206
        length = end - start + 1
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(length))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", cache)
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        if self.command == "HEAD":
            return
        with open(path, "rb") as f:
            f.seek(start)
            left = length
            while left > 0:
                chunk = f.read(min(1 << 20, left))
                if not chunk:
                    break
                self.wfile.write(chunk)
                left -= len(chunk)

    def _static(self, path: str) -> None:
        rel = "index.html" if path in ("", "/") else path.lstrip("/")
        f = (paths.UI_DIR / rel).resolve()
        if paths.UI_DIR.resolve() not in f.parents or not f.is_file():
            raise ApiError(404, "Not found.")
        ctype = mimetypes.guess_type(f.name)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript",):
            ctype += "; charset=utf-8"
        self._file(f, ctype, cache="no-cache")

    # API -----------------------------------------------------------------------

    @route("GET", r"/api/state")
    def get_state(self) -> None:
        """Long-polls: with ?since=N it waits up to 20 s for a version after N."""
        since = int((self.query.get("since") or ["0"])[0] or 0)
        s = self.session
        with s.changed:
            if since >= s.version:
                s.changed.wait_for(lambda: s.version > since, timeout=20)
        self._json(s.state())

    @route("POST", r"/api/clips")
    def post_clips(self) -> None:
        items = self._body().get("paths") or []
        if not isinstance(items, list) or not all(isinstance(p, str) for p in items):
            raise ApiError(400, "Send {paths: [...]}.")
        self._json(self.session.add_clips(items))

    @route("DELETE", r"/api/clips")
    def delete_clips(self) -> None:
        self.session.clear_clips()
        self._json({"ok": True})

    @route("PATCH", r"/api/clips/([0-9a-f]{16})")
    def patch_clip(self, cid: str) -> None:
        body = self._body()
        try:
            start = float(body["start"])
        except (KeyError, TypeError, ValueError):
            raise ApiError(400, "Send {start: seconds}.")
        self._json(self.session.set_window(cid, start))

    @route("DELETE", r"/api/clips/([0-9a-f]{16})")
    def delete_clip(self, cid: str) -> None:
        self.session.remove_clip(cid)
        self._json({"ok": True})

    @route("GET", r"/api/clips/([0-9a-f]{16})/(proxy|strip)")
    def clip_media(self, cid: str, which: str) -> None:
        self.session.find(cid)
        f = pipeline.clip_dir(cid) / ("proxy.mp4" if which == "proxy" else "strip.jpg")
        if not f.is_file():
            raise ApiError(404, "Not ready.")
        self._file(f, "video/mp4" if which == "proxy" else "image/jpeg")

    @route("GET", r"/api/clips/([0-9a-f]{16})/frame")
    def clip_frame(self, cid: str) -> None:
        """One small JPEG from the proxy at ?t=, for the row's thumbnail."""
        self.session.find(cid)
        f = pipeline.clip_dir(cid) / "proxy.mp4"
        if not f.is_file():
            raise ApiError(404, "Not ready.")
        try:
            t = max(0.0, float((self.query.get("t") or ["0"])[0]))
        except ValueError:
            raise ApiError(400, "t is seconds.")
        out = subprocess.run([paths.ffmpeg(), "-v", "error", "-ss", f"{t:.3f}", "-i", str(f),
                              "-frames:v", "1", "-vf", "scale=-2:240", "-q:v", "4",
                              "-f", "image2", "-c:v", "mjpeg", "pipe:1"],
                             capture_output=True, timeout=20).stdout
        if not out:
            raise ApiError(404, "No frame there.")
        self._send(200, out, "image/jpeg", {"Cache-Control": "private, max-age=86400"})

    # ClipVault ---------------------------------------------------------------------

    def _vault(self, fn, *args, **kw):
        try:
            return fn(*args, **kw)
        except clipvault.Unavailable as e:
            raise ApiError(409, str(e))

    @route("GET", r"/api/clipvault/status")
    def vault_status(self) -> None:
        self._json(clipvault.status())

    @route("GET", r"/api/clipvault/places")
    def vault_places(self) -> None:
        self._json(self._vault(clipvault.places))

    @route("GET", r"/api/clipvault/facets")
    def vault_facets(self) -> None:
        self._json({"groups": self._vault(clipvault.facets)})

    @route("GET", r"/api/clipvault/assets")
    def vault_assets(self) -> None:
        q = self.query
        one = lambda k, d="": (q.get(k) or [d])[0]   # noqa: E731
        try:
            res = self._vault(clipvault.browse, q=one("q")[:200], tags=q.get("tag") or [],
                              folder=one("folder"), collection=one("collection"), project=one("project"),
                              favorite=one("favorite") in ("1", "true"), rating=int(one("rating", "0") or 0),
                              orientation=one("orientation"), connected=one("connected") in ("1", "true"),
                              offset=int(one("offset", "0") or 0))
        except ValueError:
            raise ApiError(400, "rating and offset are numbers.")
        have = {c["path"].lower() for c in self.session.clips}   # clips are kept by real path
        for it in res["items"]:
            it["real"] = os.path.realpath(it["path"])
            it["added"] = it["real"].lower() in have
        self._json(res)

    @route("GET", r"/api/clipvault/thumb/([0-9a-f]{32})")
    def vault_thumb(self, aid: str) -> None:
        f = clipvault.thumbnail(aid)
        if not f:
            raise ApiError(404, "No thumbnail.")
        self._file(f, "image/jpeg", cache="private, max-age=86400")

    @route("POST", r"/api/clipvault/import")
    def vault_import(self) -> None:
        ids = self._body().get("ids") or []
        if not isinstance(ids, list) or not all(isinstance(i, str) for i in ids):
            raise ApiError(400, "Send {ids: [...]}.")
        self._json(self.session.import_from_vault(ids))

    @route("POST", r"/api/audio")
    def post_audio(self) -> None:
        path = self._body().get("path")
        if not isinstance(path, str):
            raise ApiError(400, "Send {path}.")
        self.session.set_audio(path)
        self._json({"ok": True})

    @route("DELETE", r"/api/audio")
    def delete_audio(self) -> None:
        self.session.remove_audio()
        self._json({"ok": True})

    @route("GET", r"/api/audio")
    def get_audio(self) -> None:
        self._json(self.session.audio_detail())

    @route("GET", r"/api/audio/file")
    def audio_file(self) -> None:
        a = self.session.audio
        if not a or not Path(a["path"]).is_file():
            raise ApiError(404, "No song.")
        self._file(Path(a["path"]))

    @route("PUT", r"/api/upload")
    def upload(self) -> None:
        """The browser fallback: a dropped or picked file arrives as the body. The native
        app sends paths instead, so nothing is copied."""
        name = Path((self.query.get("name") or ["upload"])[0]).name or "upload"
        if not _kind_of(name):
            raise ApiError(400, "That isn't a video or audio file DGTLize reads.")
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > MAX_UPLOAD:
            raise ApiError(413, "The file is empty or larger than 8 GB.")
        dst = paths.uploads_dir() / f"{uuid.uuid4().hex[:8]}-{re.sub(r'[^A-Za-z0-9._ -]', '_', name)}"
        left = n
        with open(dst, "wb") as f:
            while left > 0:
                chunk = self.rfile.read(min(1 << 20, left))
                if not chunk:
                    break
                f.write(chunk)
                left -= len(chunk)
        if left:
            dst.unlink(missing_ok=True)
            raise ApiError(400, "The upload was cut short.")
        self._json({"path": str(dst)})

    @route("PATCH", r"/api/settings")
    def patch_settings(self) -> None:
        try:
            self._json(self.session.update_settings(self._body()))
        except (KeyError, ValueError, TypeError) as e:
            raise ApiError(400, _message(e))

    @route("POST", r"/api/jobs")
    def post_job(self) -> None:
        body = self._body()
        if body.get("kind") == "export":
            vs = body.get("variations") or []
            if not isinstance(vs, list):
                raise ApiError(400, "Send {variations: [1, 2]}.")
            self._json(self.session.start_export(vs))
        else:
            self._json(self.session.start_draft())

    @route("POST", r"/api/jobs/([0-9a-f]{12})/cancel")
    def cancel_job(self, jid: str) -> None:
        j = self.session.job
        if not j or j.id != jid:
            raise ApiError(404, "No such job.")
        j.cancel()
        self._json({"ok": True})

    @route("GET", r"/api/jobs/([0-9a-f]{12})/files/([A-Za-z0-9.-]+)")
    def job_file(self, jid: str, name: str) -> None:
        self._file(self.session.job_file(jid, name))

    @route("POST", r"/api/reveal")
    def reveal(self) -> None:
        """Show an export in Finder. Only folders and files under the export folder."""
        raw = self._body().get("path")
        if not isinstance(raw, str):
            raise ApiError(400, "Send {path}.")
        p = Path(raw).resolve()
        root = paths.export_dir().resolve()
        if p != root and root not in p.parents:
            raise ApiError(403, "DGTLize only opens its own export folder.")
        if not p.exists():
            raise ApiError(404, "It isn't there any more.")
        subprocess.run(["open", str(p)] if p.is_dir() else ["open", "-R", str(p)], check=False)
        self._json({"ok": True})


def main() -> int:
    port = int(os.environ.get("DGTLIZE_PORT") or DEFAULT_PORT)
    try:
        paths.ffmpeg()
        paths.ffprobe()
    except FileNotFoundError as e:
        print(str(e), file=sys.stderr)
        return 2
    session = Session()
    Handler.session, Handler.port = session, port
    try:
        httpd = Server(("127.0.0.1", port), Handler)
    except OSError as e:
        print(f"DGTLize can't listen on 127.0.0.1:{port}: {e.strerror}", file=sys.stderr)
        return 3

    def stop(*_):
        session.shutdown()
        threading.Thread(target=httpd.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, stop)
    if os.environ.get("DGTLIZE_EXIT_ON_STDIN_CLOSE") == "1":
        def watch() -> None:
            try:
                while sys.stdin.buffer.read(4096):
                    pass
            except OSError:
                pass
            stop()
        threading.Thread(target=watch, name="stdin-watch", daemon=True).start()

    print(f"DGTLize {__version__} on http://127.0.0.1:{port}", flush=True)
    try:
        httpd.serve_forever(poll_interval=0.25)
    except KeyboardInterrupt:
        stop()
    finally:
        session.shutdown()
        httpd.server_close()
    return 0
