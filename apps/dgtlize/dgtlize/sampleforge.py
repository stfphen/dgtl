"""Sample Forge as a source of songs, and somewhere to send one. Read-only.

Sample Forge (a separate local app) makes 5–20 s loops from reference tracks and exports
them as 24-bit WAVs to ~/Music/Sample Forge. Its library, ~/.sample-forge/library.json,
keeps each sample's recipe: tempo, beats, key and mood. DGTLize lists the exports as songs,
loops one to fill a cut (Sample Forge renders its loops to repeat seamlessly), and puts the
cut on the recipe's exact beat grid instead of a detected one.

DGTLize never writes to Sample Forge's folders. To give Sample Forge a song, it asks macOS
to open the file with Sample Forge (`open -b io.dgtl.sample-forge <file>`): Sample Forge
(stfphen/sample-forge#1 and later) adds it as a reference to make loops from, through its
own server and session, and says so itself if it refuses (three references already, a
duplicate, not audio). macOS reports only that the request was sent, not what Sample Forge
did with it. An older Sample Forge ignores the file and just comes forward.
"""

from __future__ import annotations

import json
import os
import subprocess
import wave
from pathlib import Path

BUNDLE_ID = "io.dgtl.sample-forge"
OPEN = "/usr/bin/open"
KEYS = ("C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B")


def _dir(env: str, default: Path) -> Path:
    raw = os.environ.get(env)
    return Path(raw).expanduser() if raw else default


def data_dir() -> Path:
    """Sample Forge's library folder (its SAMPLE_FORGE_DATA_DIR)."""
    return _dir("SAMPLE_FORGE_DATA_DIR", Path.home() / ".sample-forge")


def export_dir() -> Path:
    """Where Sample Forge writes its WAVs (its SAMPLE_FORGE_EXPORT_DIR)."""
    return _dir("SAMPLE_FORGE_EXPORT_DIR", Path.home() / "Music" / "Sample Forge")


def _recipes() -> dict[str, dict]:
    """Each exported file name, mapped to the sample it came from."""
    try:
        lib = json.loads((data_dir() / "library.json").read_text())
    except (OSError, ValueError):
        return {}
    out: dict[str, dict] = {}
    for s in lib.get("samples") or []:
        if not isinstance(s, dict):
            continue
        r = s.get("recipe") or {}
        key = r.get("key") or {}
        tonic = key.get("tonic")
        info = {
            "name": s.get("name") or "",
            "tempo": float(r["tempo"]) if isinstance(r.get("tempo"), (int, float)) else None,
            "beats": int(r["beats"]) if isinstance(r.get("beats"), (int, float)) else None,
            "mood": r.get("mood") or "",
            "key": f"{KEYS[tonic % 12]} {key.get('mode', '')}".strip() if isinstance(tonic, int) else "",
        }
        for e in s.get("exports") or []:
            if isinstance(e, dict) and isinstance(e.get("file"), str):
                out[Path(e["file"]).name] = info
    return out


def _seconds(path: Path) -> float | None:
    try:
        with wave.open(str(path), "rb") as w:
            return round(w.getnframes() / float(w.getframerate()), 2)
    except (OSError, wave.Error, EOFError):
        return None


def available() -> bool:
    return export_dir().is_dir()


def exports() -> list[dict]:
    """Sample Forge's exported WAVs, newest first, with what its library knows of each."""
    d = export_dir()
    if not d.is_dir():
        return []
    recipes = _recipes()
    files = [p for p in d.iterdir() if p.is_file() and p.suffix.lower() == ".wav" and not p.name.startswith(".")]
    files.sort(key=lambda p: p.stat().st_mtime, reverse=True)
    out = []
    for p in files[:200]:
        r = recipes.get(p.name, {})
        out.append({"file": p.name, "path": str(p), "name": r.get("name") or p.stem,
                    "seconds": _seconds(p), "tempo": r.get("tempo"), "beats": r.get("beats"),
                    "mood": r.get("mood") or "", "key": r.get("key") or ""})
    return out


def resolve(file: str) -> Path | None:
    """An export by its file name, never a path outside the export folder."""
    if not isinstance(file, str) or not file or Path(file).name != file:
        return None
    p = export_dir() / file
    return p if p.is_file() and p.suffix.lower() == ".wav" else None


def info_for(path: str) -> dict | None:
    """When `path` is one of Sample Forge's exports: it loops, and its recipe if known."""
    try:
        p = Path(os.path.realpath(path))
        root = Path(os.path.realpath(export_dir()))
    except OSError:
        return None
    if p.parent != root or p.suffix.lower() != ".wav":
        return None
    r = _recipes().get(p.name, {})
    return {"loop": True, "tempo": r.get("tempo"), "beats": r.get("beats"), "name": r.get("name") or p.stem,
            "mood": r.get("mood") or "", "key": r.get("key") or ""}


def bundle_id() -> str:
    """Sample Forge's bundle ID. SAMPLE_FORGE_BUNDLE_ID points DGTLize at a relabelled
    test build, so trying the hand-off never reaches the owner's Sample Forge."""
    return os.environ.get("SAMPLE_FORGE_BUNDLE_ID") or BUNDLE_ID


def open_app(song: str | None = None) -> bool:
    """Open Sample Forge, handing it `song` (an absolute path, as its own argument, no
    shell) to add as a reference. False when no app has Sample Forge's bundle ID."""
    args = [OPEN, "-b", bundle_id()]
    if song and Path(song).is_file():
        args.append(str(Path(song).resolve()))
    return subprocess.run(args, check=False, capture_output=True).returncode == 0
