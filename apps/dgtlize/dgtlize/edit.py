"""The edit suite: one drafted variation, opened as a timeline you can change.

An edit is a plain dict saved as one JSON file in the data dir's edits/ folder. It carries
its own clips, song and history, so a new draft or a cleared board never touches it.

    from_draft(draft, variation)   copy a drafted plan into an edit
    apply(edit, op)                make one change, with undo
    run_export(job, emit)          MP4, .otio, .xml and a manifest, as the montage exports

The slots belong to the song: they cover the whole length with no gaps, and moving a shot
moves what is in the slot. A shot's `src` is where it starts in the whole file, in seconds,
so unlike a draft an edit isn't held to the clip's 5 second window. Every change ends in
normalise(), which is the one place the rules live.
"""

from __future__ import annotations

import copy
import json
import os
import re
import time
import uuid
from pathlib import Path

from . import audio as audio_mod
from . import director, media, pace as pace_mod, paths, pipeline, render, timeline
from .footage import library as footage

VERSION = 1
MIN_FRAMES = 6                       # 0.2 s: under this a shot is a flicker
RATES = (0.5, 1.0, 1.5, 2.0)
HISTORY = 80
SLOTS = ("f0", "f1")                 # what stays put when shots change places


class EditError(ValueError):
    """A change that can't be made. The message is shown to the user."""


# -- making and keeping ----------------------------------------------------------------

def edits_dir() -> Path:
    d = paths.data_dir() / "edits"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _file(eid: str) -> Path:
    if not re.fullmatch(r"[0-9a-f]{12}", eid or ""):
        raise EditError("No such edit.")
    return edits_dir() / f"{eid}.json"


def save(e: dict) -> None:
    e["updated"] = time.time()
    pipeline._write_json(_file(e["id"]), e)


def load(eid: str) -> dict:
    try:
        e = json.loads(_file(eid).read_text())
    except (OSError, ValueError):
        raise EditError("No such edit.") from None
    if e.get("version") != VERSION:
        raise EditError("This edit was made by another version of DGTLize.")
    return e


def load_all() -> dict[str, dict]:
    out = {}
    for f in edits_dir().glob("*.json"):
        try:
            e = load(f.stem)
        except EditError:
            continue
        out[e["id"]] = e
    return out


def delete(eid: str) -> None:
    _file(eid).unlink(missing_ok=True)


def clip_info(meta: dict, vault: dict | None = None) -> dict:
    p = meta["probe"]
    return {"id": meta["id"], "path": meta["path"], "name": meta["name"],
            "duration": round(float(meta["proxy"]["duration"]), 3), "fps": round(float(p["fps"] or 30.0), 3),
            "width": p["width"], "height": p["height"], "vault": vault}


def _segment(info: dict, src: float, rate: float, cx: float, cy: float, **more) -> dict:
    return {"key": uuid.uuid4().hex[:8], "clip": info["id"], "name": info["name"], "src": round(float(src), 3),
            "rate": float(rate), "crop_x": round(float(cx), 4), "crop_y": round(float(cy), 4), **more}


def from_draft(draft: dict, variation: int, project: str | None = None) -> dict:
    plan = json.loads((Path(draft["dir"]) / f"plan-{int(variation)}.json").read_text())
    chosen = {c["id"]: c for c in draft["clips"]}
    clips, windows = {}, {}
    for cid in plan["shots_used"]:
        meta = pipeline.load_clip(cid)
        meta["path"] = chosen[cid]["path"]
        start, _ = pipeline.window_for(meta, chosen[cid]["start"])
        clips[cid] = clip_info(meta, chosen[cid].get("vault"))
        windows[cid] = (start, pipeline.analysis_for(meta, chosen[cid]["start"]))
    segs = []
    for s in plan["segments"]:
        start, a = windows[s["shot"]]
        segs.append(_segment(clips[s["shot"]], start + s["src_in"], s["rate"], a.crop_x, a.crop_y,
                             f0=s["f0"], f1=s["f1"], camera=s.get("camera"), scale=s.get("scale"),
                             why=list(s.get("reasons") or [])))
    pace = pace_mod.get(plan["pace"])
    e = {"version": VERSION, "id": uuid.uuid4().hex[:12], "name": f"{pace.name} v{plan['variation']}",
         "made": time.time(), "updated": time.time(), "project": project,
         "from": {"job": draft.get("job"), "variation": plan["variation"], "seed": plan["seed"]},
         "pace": plan["pace"], "overlay": bool(draft.get("overlay")),
         "audio": draft["audio"], "source": draft.get("source") or draft["audio"], "sound": draft.get("sound"),
         **{k: plan[k] for k in ("start", "length", "fps", "frames", "bpm", "drop", "beats", "downbeats", "phrases")},
         "clips": clips, "segments": segs, "undo": [], "redo": []}
    normalise(e)
    return e


# -- the rules -------------------------------------------------------------------------

def shot_fps(info: dict) -> float:
    return 60.0 if info["fps"] >= 49 else 30.0


def rates_for(info: dict) -> list[float]:
    """Speeds a clip can play cleanly: half speed needs the frames for it."""
    return [r for r in RATES if r >= 1.0 or info["fps"] >= 49]


def need(e: dict, s: dict) -> float:
    """Source seconds the shot uses."""
    return (s["f1"] - s["f0"]) / e["fps"] * s["rate"]


def normalise(e: dict) -> dict:
    segs = e["segments"]
    if not segs:
        raise EditError("An edit needs at least one shot.")
    frames = int(e["frames"])
    if len(segs) * MIN_FRAMES > frames:
        raise EditError("There isn't room for another shot.")
    # No gaps and no flickers: each cut lands after the last and leaves room for the rest.
    at = 0
    for i, s in enumerate(segs):
        s["f0"] = at
        room = frames - (len(segs) - 1 - i) * MIN_FRAMES
        s["f1"] = frames if i == len(segs) - 1 else int(min(max(s["f1"], at + MIN_FRAMES), room))
        at = s["f1"]
    downs, phrases = set(e["downbeats"]), set(e["phrases"])
    for i, s in enumerate(segs):
        info = e["clips"][s["clip"]]
        s["name"] = info["name"]
        allowed = rates_for(info)
        if s["rate"] < 1.0 and s["rate"] < min(allowed) - 1e-6 and s["rate"] < 0.9:
            s["rate"] = 1.0          # slow motion on a clip without the frames for it
        s["rate"] = min(max(float(s["rate"]), 0.25), 2.0)
        slot = (s["f1"] - s["f0"]) / e["fps"]
        if slot * s["rate"] > info["duration"]:      # a clip shorter than its slot plays slower to fill it
            s["rate"] = round(max(0.25, info["duration"] / slot), 4)
        s["src"] = round(min(max(0.0, float(s["src"])), max(0.0, info["duration"] - slot * s["rate"])), 3)
        s["crop_x"] = round(min(max(float(s["crop_x"]), 0.0), 1.0), 4)
        s["crop_y"] = round(min(max(float(s["crop_y"]), 0.0), 1.0), 4)
        s["index"], s["shot_fps"] = i, shot_fps(info)
        s["downbeat"] = i == 0 or s["f0"] in downs
        s["phrase"] = s["f0"] in phrases
        s["drop"] = e["drop"] is not None and s["f0"] == e["drop"]
    return e


# -- changes ---------------------------------------------------------------------------

def _at(e: dict, op: dict, field: str = "key") -> int:
    for i, s in enumerate(e["segments"]):
        if s["key"] == op.get(field):
            return i
    raise EditError("That shot isn't in this edit any more.")


def _snapshot(e: dict) -> dict:
    return copy.deepcopy({"segments": e["segments"], "overlay": e["overlay"]})


def _slots(e: dict) -> list[tuple[int, int]]:
    return [(s["f0"], s["f1"]) for s in e["segments"]]


def _refill(e: dict, slots: list[tuple[int, int]]) -> None:
    for s, (f0, f1) in zip(e["segments"], slots):
        s["f0"], s["f1"] = f0, f1


def _swap(e, op):
    i, j, slots = _at(e, op), _at(e, op, "with"), _slots(e)
    segs = e["segments"]
    segs[i], segs[j] = segs[j], segs[i]
    _refill(e, slots)


def _move(e, op):
    i, slots = _at(e, op), _slots(e)
    to = int(op["to"])
    segs = e["segments"]
    if not 0 <= to < len(segs):
        raise EditError("There is no slot there.")
    segs.insert(to, segs.pop(i))
    _refill(e, slots)


def _roll(e, op):
    """Move the cut at the start of a shot. The picture stays where it was in the music:
    the shot that starts earlier shows more of what came before."""
    i = _at(e, op)
    if i == 0:
        raise EditError("The first shot starts with the song.")
    a, b = e["segments"][i - 1], e["segments"][i]
    f = int(min(max(int(op["f"]), a["f0"] + MIN_FRAMES), b["f1"] - MIN_FRAMES))
    b["src"] = max(0.0, b["src"] + (f - b["f0"]) / e["fps"] * b["rate"])
    a["f1"] = b["f0"] = f


def _slip(e, op):
    s = e["segments"][_at(e, op)]
    s["src"] = float(op["src"])
    s["why"] = ["in point chosen by hand"]


def _split(e, op):
    i = _at(e, op)
    s, f = e["segments"][i], int(op["f"])
    if not s["f0"] + MIN_FRAMES <= f <= s["f1"] - MIN_FRAMES:
        raise EditError("That is too close to a cut to split.")
    b = {**copy.deepcopy(s), "key": uuid.uuid4().hex[:8], "f0": f,
         "src": s["src"] + (f - s["f0"]) / e["fps"] * s["rate"], "why": ["split by hand"]}
    s["f1"] = f
    e["segments"].insert(i + 1, b)


def _remove(e, op):
    """A neighbour takes the time: the shot before, or for the first shot the one after."""
    i, segs = _at(e, op), e["segments"]
    if len(segs) == 1:
        raise EditError("An edit needs at least one shot.")
    s = segs.pop(i)
    if i:
        segs[i - 1]["f1"] = s["f1"]
    else:
        b = segs[0]
        b["src"] = max(0.0, b["src"] - (b["f0"] - s["f0"]) / e["fps"] * b["rate"])
        b["f0"] = s["f0"]


def _set(e, op):
    s = e["segments"][_at(e, op)]
    if "rate" in op:
        r = float(op["rate"])
        if r not in rates_for(e["clips"][s["clip"]]):
            raise EditError("Half speed needs a clip shot at 50 frames a second or more." if r == 0.5
                            else f"Speed is one of {', '.join(f'{x:g}' for x in RATES)}.")
        s["rate"] = r
    for k in ("crop_x", "crop_y"):
        if k in op:
            s[k] = float(op[k])


def _replace(e, op):
    """Another clip in the same slot. `info` is what clip_info() says about it."""
    s, info = e["segments"][_at(e, op)], op["info"]
    e["clips"][info["id"]] = info
    s.update(clip=info["id"], src=float(op.get("src") or 0.0), rate=1.0 if s["rate"] < 1.0 else s["rate"],
             crop_x=float(op.get("crop_x", 0.5)), crop_y=float(op.get("crop_y", 0.5)),
             camera=op.get("camera"), scale=op.get("scale"), why=["chosen by hand"])


def _overlay(e, op):
    e["overlay"] = bool(op["on"])


OPS = {"swap": _swap, "move": _move, "roll": _roll, "slip": _slip, "split": _split, "remove": _remove,
       "set": _set, "replace": _replace, "overlay": _overlay}


def apply(e: dict, op: dict) -> dict:
    """Make one change in place. A change that can't be made leaves the edit as it was."""
    kind = op.get("op")
    if kind in ("undo", "redo"):
        a, b = (e["undo"], e["redo"]) if kind == "undo" else (e["redo"], e["undo"])
        if not a:
            raise EditError(f"Nothing to {kind}.")
        b.append(_snapshot(e))
        e.update(a.pop())
        return normalise(e)
    if kind not in OPS:
        raise EditError("DGTLize doesn't know that change.")
    before = _snapshot(e)
    try:
        OPS[kind](e, op)
        normalise(e)
    except EditError:
        e.update(before)
        raise
    except (KeyError, TypeError, ValueError):
        e.update(before)
        raise EditError("That change is missing something.") from None
    if _snapshot(e) != before:
        e["undo"] = [*e["undo"], before][-HISTORY:]
        e["redo"] = []
    return e


def used(e: dict) -> set[str]:
    """Every clip the edit or its history shows."""
    return {s["clip"] for snap in [e, *e["undo"], *e["redo"]] for s in snap["segments"]}


# -- export ----------------------------------------------------------------------------

def plan(e: dict) -> dict:
    """The edit as a plan the montage renderer and the timeline writers read. Each segment
    is its own shot, because two uses of one clip can be framed differently."""
    segs = [{"index": i, "shot": str(i), "name": s["name"], "f0": s["f0"], "f1": s["f1"], "src_in": s["src"],
             "rate": s["rate"], "shot_fps": s["shot_fps"], "transition": "cut", "reasons": s.get("why") or []}
            for i, s in enumerate(e["segments"])]
    return {**{k: e[k] for k in ("pace", "fps", "start", "length", "frames", "bpm", "beats", "downbeats",
                                 "phrases", "drop")},
            "seed": (e.get("from") or {}).get("seed"), "variation": (e.get("from") or {}).get("variation"),
            "segments": segs, "shots_used": [s["shot"] for s in segs], "order": [s["shot"] for s in segs]}


def _meta(info: dict) -> dict:
    meta = pipeline.load_clip(info["id"]) if (pipeline.clip_dir(info["id"]) / "clip.json").exists() \
        else pipeline.prep_clip(info["path"])
    meta["path"] = info["path"]
    return meta


def sources(e: dict) -> dict[str, dict]:
    return {str(i): {"path": e["clips"][s["clip"]]["path"], "window_start": 0.0,
                     "probe": _meta(e["clips"][s["clip"]])["probe"], "crop_x": s["crop_x"], "crop_y": s["crop_y"]}
            for i, s in enumerate(e["segments"])}


def shots(e: dict) -> dict[str, director.Shot]:
    out = {}
    for i, s in enumerate(e["segments"]):
        info = e["clips"][s["clip"]]
        out[str(i)] = director.Shot(id=info["id"], name=info["name"], path=info["path"], window_start=0.0,
                                    shot_fps=s["shot_fps"], src_fps=info["fps"], src_duration=info["duration"],
                                    a=None)
    return out


def missing(e: dict) -> list[str]:
    return sorted({e["clips"][s["clip"]]["name"] for s in e["segments"]
                   if not Path(e["clips"][s["clip"]]["path"]).is_file()})


def run_export(job: dict, emit: pipeline.Emit) -> dict:
    e = job["edit"]
    a: audio_mod.AudioAnalysis = pipeline.load_audio(e["audio"])
    p = plan(e)
    folder = pipeline.export_folder(e.get("project"), e["name"])
    name = f"DGTLize {e['name']}"
    song = pipeline.song_for_export(e["audio"], e["source"], folder)

    def prog(n: int, total: int) -> None:
        emit({"event": "stage", "stage": "export", "label": "Exporting at 1080x1920", "done": n, "total": total})

    prog(0, p["frames"])
    video = render.render(p, sources(e), e["audio"], a, folder / f"{name}.mp4", width=media.OUT_W,
                          height=media.OUT_H, overlay=e["overlay"], progress=prog)
    by = shots(e)
    tl = timeline.write(p, by, song, a.duration, folder / name, name)
    manifest = {"app": "DGTLize", "edit": e["id"], "name": e["name"], "pace": e["pace"], "audio": e["source"],
                "bpm": e["bpm"], "made": time.strftime("%Y-%m-%d %H%M"), "project": e.get("project"),
                "start": e["start"], "length": e["length"],
                "cuts": [{"at": round(s["f0"] / e["fps"], 3), "shot": s["name"], "source": by[str(i)].path,
                          "source_in": s["src"], "rate": s["rate"]} for i, s in enumerate(e["segments"])]}
    (folder / "manifest.json").write_text(json.dumps(manifest, indent=2))
    owed = footage.write_credits([c["source"] for c in manifest["cuts"]], folder / "credits.txt")
    files = [str(video), *map(str, tl)] + ([song] if os.path.dirname(song) == str(folder) else []) + ([str(owed)] if owed else [])
    return {"kind": "edit", "edit": e["id"], "folder": str(folder), "files": files}
