"""What the job worker does for a motion project: words, write, board, or the finished video.

Words and write change the project's file; the window reads it again when the job ends. "universe"
brings the cast and the places in, and is started from a project like the rest.
"""

from __future__ import annotations

import re
import subprocess
import time
from pathlib import Path
from typing import Callable

from .. import media, paths
from . import project as P, render, sound, universe, words, writer

TASKS = ("words", "write", "board", "video", "universe", "make")


def _clock(t: float) -> str:
    ms = round(t * 1000)
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"


def captions(p: dict, out: Path) -> Path | None:
    """The words that are said, as an .srt: short lines, for a platform's own captions."""
    if not p["words"]:
        return None
    rows, cur = [], []
    for i, w in enumerate(p["words"]):
        cur.append(w)
        nxt = p["words"][i + 1] if i + 1 < len(p["words"]) else None
        if nxt is None or re.search(r"[.?!]$", w["w"]) or len(cur) >= 7 or nxt["t"] - (w["t"] + w["d"]) > 0.6:
            rows.append((cur[0]["t"], min(w["t"] + w["d"] + 0.15, nxt["t"] if nxt else p["length"]), " ".join(x["w"] for x in cur)))
            cur = []
    out.write_text("".join(f"{i}\n{_clock(a)} --> {_clock(b)}\n{t}\n\n" for i, (a, b, t) in enumerate(rows, 1)), encoding="utf-8")
    return out


def credits(p: dict, out: Path) -> Path | None:
    """What has to go in the caption when it is posted. The map's licence asks for it; the people are owed it."""
    c = P.credits(p)
    if not c["map"] and not c["people"]:
        return None
    rows = ["For the caption, wherever this video is posted:", *c["map"]] if c["map"] else []
    if c["people"]:
        rows += [*([""] if rows else []), f"Shown in this video: {', '.join(c['people'])}. They are real people, so get each one's yes before it is posted."]
    out.write_text("\n".join(rows) + "\n", encoding="utf-8")
    return out


def bring(checkout: str, ref: str | None, say: Callable[[str, str, int, int], None]) -> dict:
    """The cast and the places from a DGTL Camera checkout, with a small picture of each."""
    say("draw", "Copying the cast and the places", 0, 1)
    pack = universe.bring(checkout, ref)
    if render.find_browser():
        say("draw", "Drawing their pictures", 0, 1)
        render.pictures(pack, lambda n, of: say("draw", "Drawing their pictures", n, of))
    return pack


def out_name(p: dict, sub: str | None = None) -> Path:
    """<exports>/[<project>/]Motion/<name>.mp4, or the next number that is free. Nothing is written over."""
    folder = paths.export_dir() / sub / "Motion" if sub else paths.export_dir() / "Motion"
    folder.mkdir(parents=True, exist_ok=True)
    base = re.sub(r'[/:\\\x00-\x1f"*?<>|]', " ", p["name"]).strip(" .")[:80] or "Motion"
    n = 1
    while True:
        f = folder / f"{base}{f' v{n}' if n > 1 else ''}.mp4"
        if not f.exists():
            return f
        n += 1


def video(p: dict, out: Path, say: Callable[[str, str, int, int], None], scale: float = 1.0) -> dict:
    wrong = P.errors(p)
    if wrong:
        x = wrong[0]
        raise P.MotionError(f"{'Scene ' + str(x['scene']) + ': ' if x['scene'] else ''}{x['text']}")
    if not render.find_browser():
        raise render.NoBrowser("Motion videos are drawn with Google Chrome. Install it, then try again.")
    say("sound", "Mixing the sound", 0, 1)
    wav = sound.track(p)
    total = round(p["length"] * p["fps"])
    say("draw", "Drawing the video", 0, total)
    last = [0.0]

    def progress(x: float) -> None:
        if time.monotonic() - last[0] > 0.25 or x >= 1:
            last[0] = time.monotonic()
            say("draw", "Drawing the video", round(x * total), total)

    notes: list = []
    got = render.video(p, wav, out, scale, progress, notes)
    say("finish", "Finishing", 0, 1)
    captions(p, out.with_suffix(".srt"))
    credits(p, out.with_name(f"{out.stem} credits.txt"))
    at = min(p["length"] - 0.1, max(0.5, P.end_of(p, 0) - 0.2))
    media.run([paths.ffmpeg(), "-y", "-v", "error", "-ss", f"{at:.3f}", "-i", str(out), "-frames:v", "1", "-q:v", "2", str(out.with_suffix(".jpg"))], timeout=60)
    return {**got, "folder": str(out.parent), "cover": str(out.with_suffix(".jpg")), **({"notes": notes} if notes else {})}


def run_job(job: dict, emit: Callable[[dict], None]) -> dict:
    task, pid = job["task"], job["project"]
    if task not in TASKS:
        raise P.MotionError("There is no such job.")
    say = lambda stage, label, done=0, total=1: emit({"event": "stage", "stage": stage, "label": label, "done": done, "total": total})  # noqa: E731
    p = P.load(pid)
    out: dict = {"kind": "motion", "task": task, "project": pid}
    if task == "make":                       # from the line: whatever it still needs, then the video
        for step in [*(["words"] if p["voice"] and not p["words"] else []), *(["write"] if job.get("write") else []), "video"]:
            out = {**run_job({**job, "task": step}, emit), "task": "make"}
            if step == "write":
                emit({"event": "written"})       # if the drawing stops, trying again draws this storyboard
        return out
    if task == "words":
        say("words", "Listening for when each word is said")
        got = words.time_project(p, paths.cache_dir())
        timed = got.pop("timed")
        P.save({**P.load(pid), "words": got["words"], "script": got["script"]})
        out["timed"] = timed
    elif task == "write":
        got, wrong = writer.write(p, str(job.get("note") or "")[:4000], lambda t: say("write", t))
        now = P.load(pid)
        P.save({**now, "scenes": got["scenes"], "length": got["length"]})
        out["problems"] = len(wrong)
    elif task == "universe":
        src = universe.guess()
        if not src:
            raise P.MotionError("DGTL Camera isn't on this Mac.")
        out["commit"] = bring(src, None, say)["commit"]
    elif task == "board":
        say("draw", "Drawing the board")
        out["board"] = str(render.board(p, P.folder(pid) / "board.png"))
    else:
        dst = out_name(p, job.get("folder") or None)
        out.update(video(p, dst, say))
        from .api import add_render
        add_render(pid, out["video"], time.time())
    return out
