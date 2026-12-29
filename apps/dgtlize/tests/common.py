"""Shared setup: every test run gets its own data and export folders, and fixtures are
made once per run. Import this before anything from dgtlize.pipeline or dgtlize.server."""

from __future__ import annotations

import atexit
import os
import shutil
import sys
import tempfile
from functools import lru_cache
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
if str(APP) not in sys.path:   # so the tests run from any folder
    sys.path.insert(0, str(APP))

ROOT = Path(tempfile.mkdtemp(prefix="dgtlize-tests-"))
atexit.register(shutil.rmtree, ROOT, ignore_errors=True)
# Forced, not defaulted: a developer's own DGTLIZE_DATA_DIR must never receive test files.
os.environ["DGTLIZE_DATA_DIR"] = str(ROOT / "data")
os.environ["DGTLIZE_EXPORT_DIR"] = str(ROOT / "exports")
# Nor may the owner's ClipVault library be read: tests get an empty one and a port
# nothing listens on, and test_clipvault builds its own.
os.environ["CLIPVAULT_DATA_DIR"] = str(ROOT / "clipvault")
os.environ["CLIPVAULT_URL"] = "http://127.0.0.1:9"
# Sample Forge's library and exports likewise: test_sound makes its own.
os.environ["SAMPLE_FORGE_DATA_DIR"] = str(ROOT / "sampleforge")
os.environ["SAMPLE_FORGE_EXPORT_DIR"] = str(ROOT / "sampleforge-exports")
# Motion: no journal, no recogniser and no Claude unless a test brings its own.
os.environ["DGTL_JOURNAL"] = str(ROOT / "journal")
# Nor the owner's brand kits: test_motion_kits builds its own.
os.environ["DGTL_KITS"] = str(ROOT / "kits")
os.environ["DGTL_DESK"] = str(ROOT / "desk.json")
os.environ["DGTLIZE_LISTEN"] = ""
os.environ["DGTLIZE_CLAUDE"] = ""
# Found footage: no test asks the internet for anything. test_footage runs a library of its own.
os.environ["DGTLIZE_FOOTAGE_TEST"] = "http://127.0.0.1:9"

import fixtures  # noqa: E402  (after the environment is set)

MEDIA = ROOT / "media"
MEDIA.mkdir()

MOTIONS = ("static", "pan-left", "pan-right", "tilt-up", "tilt-down", "push-in", "pull-out")


@lru_cache(maxsize=None)
def loop(bpm: float, seconds: float = 24.0, quiet_bars: int = 2, first_beat: float = 0.0) -> Path:
    name = f"loop-{bpm:g}-{seconds:g}-{quiet_bars}-{first_beat:g}.wav"
    return fixtures.drum_loop(MEDIA / name, bpm, seconds, quiet_bars=quiet_bars, first_beat=first_beat)


@lru_cache(maxsize=None)
def moving(motion: str, seed: int = 3, seconds: float = 4.0) -> Path:
    return fixtures.moving_clip(MEDIA / f"{motion}-{seed}.mp4", motion, seconds=seconds, seed=seed)


@lru_cache(maxsize=None)
def clip_set(n: int = 8) -> tuple[Path, ...]:
    """Distinct textures and moves, so every cut between two of them is visible."""
    return tuple(moving(MOTIONS[i % len(MOTIONS)], seed=11 + i, seconds=6.0) for i in range(n))


_last = None


def session():
    """The app as it is the first time it opens. The whole run shares one data folder, and the app remembers its board, so
    without this a file's tests would start with the clips of the file before, or hand its saved footage to ClipVault."""
    global _last
    from dgtlize import paths, server
    if _last:                       # its workers may still be saving: let them, somewhere nobody reads
        for part in (_last, _last.line, _last.chat):
            part.file = ROOT / f"over-{part.file.name}"
    for f in ("session.json", "made.json", "chat.json"):
        (paths.data_dir() / f).unlink(missing_ok=True)
    for d in (paths.data_dir() / "edits", paths.data_dir() / "takes", paths.export_dir() / "Footage"):
        shutil.rmtree(d, ignore_errors=True)
    _last = server.Session()
    return _last
