"""Preparation, caching and the two jobs: drafts (fast previews) and exports.

    prep_clip   on import: probe, 640 px proxy, filmstrip, and a suggested 5 s window
    prep_audio  on import: beats, downbeats, energy, drop, waveform; suggested start
    draft job   analyse every window -> plan N variations (hard cuts) -> cache the used windows at
                540x960 (all-intra, cropped) -> 540x960 previews
    export job  the same plans at 1080x1920, plus .otio, .xml and a manifest, into
                ~/Movies/DGTLize/[<project>/]<date> <pace>/

Everything derived is cached under the data dir, keyed on the source's path, size and
modification time, so re-adding a clip or re-running a draft reuses the work.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Callable

from . import audio as audio_mod
from . import director, media, pace as pace_mod, paths, render, sound as sound_mod, timeline, vision

PLAN_VERSION = 2   # bump when the plan format changes, so older saved drafts are dropped

Emit = Callable[[dict], None]


def file_id(path: str) -> str:
    real = os.path.realpath(path)
    st = os.stat(real)
    return hashlib.sha1(f"{real}|{st.st_size}|{int(st.st_mtime)}".encode()).hexdigest()[:16]


def _write_json(path: Path, data) -> None:
    tmp = media.part(path)
    tmp.write_text(json.dumps(data))
    tmp.replace(path)


# -- clips ---------------------------------------------------------------------------

def clip_dir(cid: str) -> Path:
    d = paths.cache_dir() / "clips" / cid
    d.mkdir(parents=True, exist_ok=True)
    return d


def prep_clip(path: str) -> dict:
    path = os.path.realpath(path)
    cid = file_id(path)
    d = clip_dir(cid)
    meta_path = d / "clip.json"
    if meta_path.exists() and (d / "proxy.mp4").exists() and (d / "strip.jpg").exists():
        meta = json.loads(meta_path.read_text())
        meta["path"] = path
        return meta
    p = media.probe(path)
    if p.kind != "video":
        raise media.MediaError(f"{Path(path).name} has no video stream.")
    if p.duration < 0.5:
        raise media.MediaError(f"{Path(path).name} is shorter than half a second.")
    proxy = d / "proxy.mp4"
    media.make_proxy(path, proxy, p)
    pp = media.probe(proxy)
    media.make_strip(proxy, d / "strip.jpg", pp.duration)
    window = min(paths.WINDOW_SECONDS, pp.duration)
    start, interest = vision.scan_interest(str(proxy), pp.duration, pp.width, pp.height, window)
    meta = {
        "id": cid, "path": path, "name": Path(path).name, "probe": p.to_dict(),
        "proxy": {"width": pp.width, "height": pp.height, "duration": pp.duration},
        "strip_frames": 10, "suggested_start": round(start, 2), "interest": interest,
    }
    _write_json(meta_path, meta)
    return meta


def load_clip(cid: str) -> dict:
    return json.loads((clip_dir(cid) / "clip.json").read_text())


def window_for(meta: dict, start: float) -> tuple[float, float]:
    dur = float(meta["proxy"]["duration"])
    window = min(paths.WINDOW_SECONDS, dur)
    start = min(max(0.0, float(start)), max(0.0, dur - window))
    return round(start, 2), window


def analysis_for(meta: dict, start: float) -> vision.ClipAnalysis:
    start, window = window_for(meta, start)
    f = clip_dir(meta["id"]) / f"window-v{vision.ANALYSIS_VERSION}-{start:.2f}.json"
    if f.exists():
        return vision.ClipAnalysis.from_dict(json.loads(f.read_text()))
    a = vision.analyze_window(str(clip_dir(meta["id"]) / "proxy.mp4"), start, window,
                              meta["proxy"]["width"], meta["proxy"]["height"])
    _write_json(f, a.to_dict())
    return a


DRAFT_W, DRAFT_H = 540, 960


def source_for(meta: dict, start: float, a: vision.ClipAnalysis, cached: bool = False) -> dict:
    """What the renderer needs to decode a shot: the original's window, and for drafts
    the window cache at draft size."""
    start, window = window_for(meta, start)
    src = {"path": meta["path"], "window_start": start, "probe": meta["probe"],
           "crop_x": a.crop_x, "crop_y": a.crop_y}
    if cached:
        fps = 60.0 if meta["probe"]["fps"] >= 49 else 30.0
        f = clip_dir(meta["id"]) / f"draft-{start:.2f}-{a.crop_x:.3f}-{a.crop_y:.3f}.mkv"
        if not f.exists():
            media.make_window_cache(meta["path"], f, media.Probe(**meta["probe"]), start, window, fps,
                                    a.crop_x, a.crop_y, DRAFT_W, DRAFT_H)
        src["cache"] = {"path": str(f), "size": [DRAFT_W, DRAFT_H]}
    return src


def shot_for(meta: dict, start: float, a: vision.ClipAnalysis, vault: dict | None = None) -> director.Shot:
    p = meta["probe"]
    start, _ = window_for(meta, start)
    return director.Shot(id=meta["id"], name=meta["name"], path=meta["path"], window_start=start,
                         shot_fps=60.0 if p["fps"] >= 49 else 30.0, src_fps=p["fps"] or 30.0,
                         src_duration=p["duration"], a=a, vault=vault)


# -- audio ---------------------------------------------------------------------------

def audio_dir(aid: str) -> Path:
    d = paths.cache_dir() / "audio" / aid
    d.mkdir(parents=True, exist_ok=True)
    return d


def _analysis(path: str) -> audio_mod.AudioAnalysis:
    """The song's own beat map, made once and cached by file."""
    npz = audio_dir(file_id(path)) / "analysis.npz"
    if npz.exists() and npz.with_suffix(".json").exists():
        return audio_mod.AudioAnalysis.load(npz)
    p = media.probe(path)
    if not p.has_audio:
        raise media.MediaError(f"{Path(path).name} has no audio.")
    a = audio_mod.analyze(path)
    a.save(npz)
    return a


def prep_audio(path: str, sound: dict | None = None, loop: dict | None = None) -> dict:
    """Ready a song to cut to. With a sound or a loop (a Sample Forge export), the song is
    processed into one WAV that every later stage uses, with the beat map moved to match:
    `path` in the result is that file, `source` the song as chosen."""
    path = os.path.realpath(path)
    base = _analysis(path)
    s = sound_mod.sanitize(sound)
    if sound_mod.is_neutral(s) and not loop:
        return _audio_info(path, path, base, s, looped=False)
    grid = sound_mod.on_grid(base, loop.get("tempo"), loop.get("beats")) if loop else base
    loops = sound_mod.loops_for(base.duration, s, max(pace_mod.LENGTHS)) if loop else 1
    a = sound_mod.retime(grid, loops=loops, speed=sound_mod.rate(s))
    out = audio_dir(file_id(path)) / f"sound-{sound_mod.cache_key(s, loops)}.wav"
    if not out.exists():
        sound_mod.render_song(path, out, s, bpm=a.bpm, loops=loops,
                              loop_len=base.duration if loops > 1 else None)
    npz = audio_dir(file_id(str(out))) / "analysis.npz"
    if not (npz.exists() and npz.with_suffix(".json").exists()):
        a.save(npz)
    return _audio_info(str(out), path, a, s, looped=loops > 1)


def _audio_info(path: str, source: str, a: audio_mod.AudioAnalysis, s: dict, looped: bool) -> dict:
    return {"id": file_id(path), "path": path, "source": source, "name": Path(source).name,
            "sound": s, "looped": looped, **a.summary(),
            "suggested": {str(int(L)): a.best_window(L) for L in pace_mod.LENGTHS}}


def load_audio(path: str) -> audio_mod.AudioAnalysis:
    aid = file_id(path)
    npz = audio_dir(aid) / "analysis.npz"
    if not npz.exists():
        prep_audio(path)
    return audio_mod.AudioAnalysis.load(npz)


# -- jobs ----------------------------------------------------------------------------

def _gather_shots(job: dict, emit: Emit) -> list[tuple[dict, float, vision.ClipAnalysis]]:
    clips = job["clips"]
    total = len(clips)
    emit({"event": "stage", "stage": "analyze", "label": f"Reading {total} clips", "done": 0, "total": total})
    out: list = [None] * total
    done = 0
    with ThreadPoolExecutor(max_workers=3) as ex:
        futs = {}
        for i, c in enumerate(clips):
            meta = prep_clip(c["path"]) if not (clip_dir(c["id"]) / "clip.json").exists() else load_clip(c["id"])
            meta["path"] = c["path"]
            futs[ex.submit(analysis_for, meta, c["start"])] = (i, meta, c["start"])
        for fut in as_completed(futs):
            i, meta, start = futs[fut]
            out[i] = (meta, start, fut.result())
            done += 1
            emit({"event": "stage", "stage": "analyze", "label": f"Read {meta['name']}",
                  "done": done, "total": total})
    return out


def run_draft(job: dict, emit: Emit) -> dict:
    pace = pace_mod.get(job["pace"])
    a = load_audio(job["audio"])
    length = float(job.get("length") or 15.0)
    start = job.get("start")
    start = a.best_window(length) if start is None else float(start)
    gathered = _gather_shots(job, emit)
    shots = [shot_for(meta, s, an, c.get("vault")) for (meta, s, an), c in zip(gathered, job["clips"])]
    by_id = {sh.id: (meta, s, an) for sh, (meta, s, an) in zip(shots, gathered)}

    emit({"event": "stage", "stage": "plan", "label": "Directing the cut", "done": 0, "total": 1})
    seed = int(job.get("seed") or int(time.time()) % 100000)
    plans = director.variations(shots, a, start, length, pace, int(job.get("variations", 3)),
                                base_seed=seed)
    emit({"event": "stage", "stage": "plan", "label": "Cut planned", "done": 1, "total": 1})

    used = sorted({s for p in plans for s in p["shots_used"]})
    emit({"event": "stage", "stage": "cut", "label": f"Cutting {len(used)} windows to 9:16",
          "done": 0, "total": len(used)})
    sources: dict[str, dict] = {}
    with ThreadPoolExecutor(max_workers=3) as ex:
        futs = {ex.submit(source_for, *by_id[sid], True): sid for sid in used}
        for n, fut in enumerate(as_completed(futs), 1):
            sources[futs[fut]] = fut.result()
            emit({"event": "stage", "stage": "cut", "label": "Cut to 9:16", "done": n, "total": len(used)})
    out_dir = Path(job["out_dir"])
    out_dir.mkdir(parents=True, exist_ok=True)
    overlay = bool(job.get("overlay", True))

    def one(p: dict, prog) -> dict:
        v = p["variation"]
        video = render.render(p, sources, job["audio"], a, out_dir / f"preview-{v}.mp4",
                              width=DRAFT_W, height=DRAFT_H, overlay=overlay, preview=True,
                              progress=prog)
        render.poster(video, out_dir / f"preview-{v}.jpg", at=min(1.0, p["length"] / 3))
        _write_json(out_dir / f"plan-{v}.json", p)
        return _summary(p, video, out_dir / f"preview-{v}.jpg")

    results = _render_all(plans, one, emit, "render",
                          lambda n: f"Rendering {n} preview{'s' if n > 1 else ''}")
    return {"kind": "draft", "pace": pace.key, "plan_version": PLAN_VERSION, "start": start,
            "length": length, "seed": seed, "variations": results}


def _render_all(plans: list[dict], one, emit: Emit, stage: str, label) -> list[dict]:
    """Render the variations side by side: the compositing is mostly OpenCV and numpy,
    which release the GIL, and each render has its own ffmpeg decoders and encoder."""
    import threading

    lock = threading.Lock()
    done = {p["variation"]: 0 for p in plans}
    total = sum(p["frames"] for p in plans)
    text = label(len(plans))
    emit({"event": "stage", "stage": stage, "label": text, "done": 0, "total": total})

    def progress_for(v):
        def prog(n, _total):
            with lock:
                done[v] = n
                emit({"event": "stage", "stage": stage, "label": text,
                      "done": sum(done.values()), "total": total})
        return prog

    results: dict[int, dict] = {}
    with ThreadPoolExecutor(max_workers=min(3, len(plans))) as ex:
        futs = {ex.submit(one, p, progress_for(p["variation"])): p["variation"] for p in plans}
        for fut in as_completed(futs):
            results[futs[fut]] = fut.result()
            emit({"event": "variation", "variation": results[futs[fut]]})
    return [results[v] for v in sorted(results)]


def _summary(p: dict, video: Path, poster: Path) -> dict:
    segs = p["segments"]
    return {"variation": p["variation"], "video": str(video), "poster": str(poster),
            "cuts": len(segs), "shots": len(p["shots_used"]), "bpm": p["bpm"],
            "length": p["length"], "opener": segs[0]["name"] if segs else "",
            "drop": p["drop"] is not None}


def export_folder(project: str | None, label: str) -> Path:
    """A new folder for one export: <exports>/[<project>/]<date> <label>/"""
    stamp = time.strftime("%Y-%m-%d %H%M")
    root = paths.export_dir() / project if project else paths.export_dir()
    folder = root / f"{stamp} {label}"
    n = 2
    while folder.exists():
        folder = root / f"{stamp} {label} ({n})"
        n += 1
    folder.mkdir(parents=True)
    return folder


def song_for_export(audio: str, source: str, folder: Path) -> str:
    """The song file the timelines point at. A processed song lives in the cache, so the
    timelines get a copy that lasts."""
    if os.path.realpath(audio) == os.path.realpath(source):
        return audio
    song = folder / f"{Path(source).stem} (DGTLize sound).wav"
    shutil.copyfile(audio, song)
    return str(song)


def run_export(job: dict, emit: Emit) -> dict:
    """Render chosen draft plans at full size, with timelines and a manifest."""
    pace = pace_mod.get(job["pace"])
    a = load_audio(job["audio"])
    draft_dir = Path(job["draft_dir"])
    plans = [json.loads((draft_dir / f"plan-{v}.json").read_text()) for v in job["variations"]]
    clip_starts = {c["id"]: c for c in job["clips"]}
    shots_meta: dict[str, tuple] = {}
    shots: dict[str, director.Shot] = {}
    for sid in sorted({sid for p in plans for sid in p["shots_used"]}):
        meta = load_clip(sid)
        meta["path"] = clip_starts[sid]["path"]
        an = analysis_for(meta, clip_starts[sid]["start"])
        shots_meta[sid] = (meta, clip_starts[sid]["start"], an)
        shots[sid] = shot_for(meta, clip_starts[sid]["start"], an)
    sources = {sid: source_for(*shots_meta[sid]) for sid in shots_meta}

    folder = export_folder(job.get("project"), pace.name)
    source = job.get("source") or job["audio"]
    song = song_for_export(job["audio"], source, folder)
    manifest = {"app": "DGTLize", "pace": pace.key, "audio": source, "bpm": round(a.bpm, 2),
                "made": time.strftime("%Y-%m-%d %H%M"), "project": job.get("project"), "variations": []}
    if song != job["audio"] or job.get("sound"):
        manifest["song_file"] = Path(song).name if song != job["audio"] else None
        manifest["sound"] = sound_mod.sanitize(job.get("sound"))
    overlay = bool(job.get("overlay", True))

    def one(p: dict, prog) -> dict:
        v = p["variation"]
        name = f"DGTLize {pace.name} v{v}"
        video = render.render(p, sources, job["audio"], a, folder / f"{name}.mp4",
                              overlay=overlay, progress=prog)
        tl = timeline.write(p, shots, song, a.duration, folder / name, name)
        return {"variation": v, "file": video.name, "path": str(video),
                "timelines": [t.name for t in tl], "seed": p["seed"], "start": p["start"],
                "length": p["length"],
                "cuts": [{"at": round(s["f0"] / p["fps"], 3), "shot": s["name"],
                          "source": shots[s["shot"]].path,
                          "source_in": round(shots[s["shot"]].window_start + s["src_in"], 3),
                          "rate": s["rate"], "why": s["reasons"]}
                         for s in p["segments"]]}

    done = _render_all(plans, one, emit, "export",
                       lambda n: f"Exporting {n} at 1080x1920")
    manifest["variations"] = done
    files = [str(folder / f) for d in done for f in [d["file"], *d["timelines"]]]
    if song != job["audio"]:
        files.append(song)
    (folder / "manifest.json").write_text(json.dumps(manifest, indent=2))
    return {"kind": "export", "folder": str(folder), "files": files}
