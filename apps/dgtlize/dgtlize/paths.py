"""Where DGTLize keeps things, and where it finds ffmpeg.

    DGTLIZE_DATA_DIR    session, cache and job files      (default ~/.dgtlize)
    DGTLIZE_EXPORT_DIR  finished renders and timelines     (default ~/Movies/DGTLize)
    DGTLIZE_FFMPEG      absolute path to ffmpeg            (default: found on PATH)
    DGTLIZE_FFPROBE     absolute path to ffprobe           (default: beside ffmpeg)

A Finder-launched app gets a bare PATH, so the native wrapper passes the ffmpeg it
was built against; the usual Homebrew locations are searched after that.
"""

from __future__ import annotations

import os
import shutil
from functools import lru_cache
from pathlib import Path

APP_ROOT = Path(__file__).resolve().parent.parent
UI_DIR = APP_ROOT / "ui"
TOKENS_CSS = UI_DIR / "dgtl-tokens.css"

MAX_CLIPS = 50
WINDOW_SECONDS = 5.0


def data_dir() -> Path:
    d = Path(os.environ.get("DGTLIZE_DATA_DIR") or Path.home() / ".dgtlize").expanduser().resolve()
    d.mkdir(parents=True, exist_ok=True)
    return d


def cache_dir() -> Path:
    d = data_dir() / "cache"
    d.mkdir(parents=True, exist_ok=True)
    return d


def uploads_dir() -> Path:
    d = data_dir() / "uploads"
    d.mkdir(parents=True, exist_ok=True)
    return d


def jobs_dir() -> Path:
    d = data_dir() / "jobs"
    d.mkdir(parents=True, exist_ok=True)
    return d


def export_dir() -> Path:
    d = Path(os.environ.get("DGTLIZE_EXPORT_DIR") or Path.home() / "Movies" / "DGTLize").expanduser().resolve()
    d.mkdir(parents=True, exist_ok=True)
    return d


def _find(name: str, env: str, beside: str | None = None) -> str:
    explicit = os.environ.get(env)
    if explicit and os.access(explicit, os.X_OK):
        return explicit
    if beside:
        sibling = Path(beside).with_name(name)
        if os.access(sibling, os.X_OK):
            return str(sibling)
    on_path = shutil.which(name)
    if on_path:
        return on_path
    for d in ("/opt/homebrew/bin", "/usr/local/bin", "/opt/local/bin"):
        p = Path(d) / name
        if os.access(p, os.X_OK):
            return str(p)
    raise FileNotFoundError(f"{name} not found. Install it with:  brew install ffmpeg")


@lru_cache(maxsize=1)
def ffmpeg() -> str:
    return _find("ffmpeg", "DGTLIZE_FFMPEG")


@lru_cache(maxsize=1)
def ffprobe() -> str:
    return _find("ffprobe", "DGTLIZE_FFPROBE", beside=ffmpeg())
