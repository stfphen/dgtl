"""Motion projects for the window. The file on disk is the truth: an agent on the command line may be
editing the same project, so every view carries the file's stamp and a change made against an old
stamp is refused instead of overwriting what the agent wrote."""

from __future__ import annotations

import json
import shutil
import threading
from pathlib import Path

from .. import media
from . import cli, project as P, render, sound, sources, storyboard, universe, words, writer

_sound = threading.Lock()
_save = threading.Lock()
EDITABLE = ("name", "kit", "page", "format", "length", "brief", "script", "facts", "voice", "music", "sound", "look", "scenes", "words")


class Stale(P.MotionError):
    pass


def overview() -> dict:
    return {"projects": P.load_all(), "kits": P.kits(), "formats": list(P.FORMATS),
            "can": {"write": bool(writer.find()), "draw": bool(render.find_browser()), "listen": bool(words.listener()), "journal": sources.available()},
            "universe": universe.view()}


def renders(pid: str) -> list[dict]:
    try:
        rows = json.loads((P.folder(pid) / "renders.json").read_text())
    except (OSError, ValueError):
        return []
    return [r for r in rows if isinstance(r, dict) and Path(r.get("file", "")).is_file()][:8]


def add_render(pid: str, file: str, made: float) -> None:
    rows = [{"file": file, "name": Path(file).name, "folder": str(Path(file).parent), "made": made}, *renders(pid)]
    (P.folder(pid) / "renders.json").write_text(json.dumps(rows[:8]))


def view(pid: str) -> dict:
    p = P.load(pid)
    names = {k: Path(p[k]["path"]).name for k in ("voice", "music") if p[k]}
    gone = [names[k] for k in names if not Path(p[k]["path"]).is_file()]
    return {"project": p, "stamp": str(P.stamp(pid)), "problems": P.check(p), "phrases": storyboard.phrases(p) if p["script"] or p["words"] else [],
            "names": names, "missing": gone, "sound": sound.key(p), "renders": renders(pid)}


def create(body: dict) -> dict:
    allowed = {k: body.get(k) for k in ("voice", "start", "end", "music", "format", "kit", "page", "brief", "script", "ai")}
    p = cli.start(str(body.get("name") or ""), str(body.get("source") or ""), str(body.get("lines") or ""), **allowed)
    if p["script"] and body.get("draft", True) and (p["words"] or not p["voice"]):
        p = P.save(storyboard.draft(p))
    return view(p["id"])


def change(pid: str, body: dict) -> dict:
    with _save:
        now = P.load(pid)
        if body.get("stamp") and str(body["stamp"]) != str(P.stamp(pid)):
            raise Stale("This project changed outside the window. It has been loaded again.")
        new = {**now, **{k: body[k] for k in EDITABLE if k in body and k != "kit"}}
        if body.get("kit") and body["kit"] != now["kit"]:
            new = P.rekit(new, str(body["kit"]))
        for k in ("voice", "music"):
            if new.get(k) and new[k] != now.get(k) and not Path(str(new[k].get("path") or "")).is_file():
                raise P.MotionError("That sound file isn't there.")
        if "words" not in body and body.get("script") is not None and body["script"] != now["script"]:
            new["words"] = []                       # the old times belong to the old words
        P.save(new)
    return view(pid)


def draft(pid: str) -> dict:
    with _save:
        P.save(storyboard.draft(P.load(pid)))
    return view(pid)


def copy(pid: str) -> dict:
    p = P.load(pid)
    twin = P.new(f"{p['name']} copy"[:80])
    return view(P.save({**p, "id": twin["id"], "name": twin["name"], "made": twin["made"]})["id"])


def delete(pid: str) -> None:
    d = P.folder(pid)
    if not (d / "project.json").is_file():
        raise P.MotionError("That motion project does not exist.")
    shutil.rmtree(d)


def track(pid: str) -> Path | None:
    """The mixed sound for the preview: the same file the export uses."""
    with _sound:
        return sound.track(P.load(pid))


def wave(pid: str) -> dict:
    p = P.load(pid)
    f = track(pid)
    return {"length": p["length"], "peaks": sound.peaks(f) if f else []}


def seconds(path: str) -> float:
    return media.probe(path).duration
