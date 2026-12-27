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
os.environ["DGTLIZE_LISTEN"] = ""
os.environ["DGTLIZE_CLAUDE"] = ""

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
