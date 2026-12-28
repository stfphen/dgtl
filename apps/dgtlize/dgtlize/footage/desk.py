"""What the window is waiting for: one stretch to look at, and a queue of clips on their way.

These run beside a render, not in its place: a download can take minutes and has nothing to do with
the Mac's processor, so they have their own line and never touch the one job slot. Each runs as its
own process like a render does, so stopping one stops everything it started.
"""

from __future__ import annotations

import json
import shutil
import threading
import time
from pathlib import Path
from typing import Callable

from .. import paths
from . import FootageError, grab, library, net, sources, youtube

TASKS = {"stretch": grab.stretch, "keep": grab.keep, "clip": grab.clip, "youtube": youtube.get, "update": youtube.update}


def run_job(job: dict, emit: Callable[[dict], None]) -> dict:
    """In the worker process."""
    last = [0.0, ""]

    def say(stage: str, label: str, done: float) -> None:
        now = time.monotonic()
        if label != last[1] or done >= 1 or now - last[0] > 0.25:
            last[:] = [now, label]
            emit({"event": "stage", "stage": stage, "label": label, "done": round(done * 1000), "total": 1000})
    return TASKS[job["task"]](job, say)


class Desk:
    """`make` starts a worker: make(spec, folder, when it has finished) -> something with view() and cancel()."""

    def __init__(self, make: Callable, changed: Callable[[], None]) -> None:
        self.make, self.changed = make, changed
        self.lock = threading.RLock()
        self.look = None                          # the stretch being fetched or on show
        self.line: list = []                      # clips waiting, coming and done, oldest first
        self.vault = "in"                         # what ClipVault said last
        self._pushing = threading.Event()
        shutil.rmtree(self._room(), ignore_errors=True)
        library.sweep()
        threading.Thread(target=self._keeper, name="footage-clipvault", daemon=True).start()

    def _room(self) -> Path:
        return paths.data_dir() / "fetches"

    def view(self) -> dict:
        with self.lock:
            return {"look": self.look.view() if self.look else None, "fetches": [f.view() for f in self.line], "vault": self.vault}

    # -- looking ------------------------------------------------------------------------------------

    def stretch(self, source: str, iid: str, reel: int, at: float) -> dict:
        with self.lock:
            if self.look:
                self.look.cancel()                # the person has moved on
            self.look = self.make({"kind": "footage", "task": "stretch", "source": source, "id": iid, "reel": reel, "at": at, "title": ""}, self._room(), lambda _: self.changed())
            self.look.start()
        self.changed()
        return self.look.view()

    # -- the line -------------------------------------------------------------------------------------

    def add(self, spec: dict) -> dict:
        with self.lock:
            same = next((f for f in self.line if f.state in ("waiting", "running") and all(f.spec.get(k) == spec.get(k) for k in ("task", "id", "key", "in", "out", "at", "reel"))), None)
            if same:
                return same.view()
            f = self.make({"kind": "footage", **spec}, self._room(), self._ended)
            f.state = "waiting"
            self.line = [x for x in self.line if x.state in ("waiting", "running")] + [x for x in self.line if x.state not in ("waiting", "running")][-6:]
            self.line.append(f)
            self._next()
        self.changed()
        return f.view()

    def _next(self) -> None:
        if any(f.state == "running" for f in self.line):
            return
        f = next((f for f in self.line if f.state == "waiting"), None)
        if f:
            f.state = "running"
            f.start()

    def _ended(self, f) -> None:
        with self.lock:
            if f.state == "cancelled" and f in self.line:
                self.line.remove(f)
            self._next()
        if f.state == "done" and f.result and f.result.get("file"):
            self._pushing.set()
        self.changed()

    def drop(self, fid: str) -> None:
        with self.lock:
            f = next((x for x in self.line if x.id == fid), None)
            if not f:
                raise FootageError("That one has already gone.")
            if f.state == "running":
                f.cancel()
            else:
                self.line.remove(f)
        self.changed()

    def stop(self) -> None:
        with self.lock:
            for f in [*self.line, *([self.look] if self.look else [])]:
                f.cancel()

    # -- ClipVault -----------------------------------------------------------------------------------------

    def _keeper(self) -> None:
        """Hand new clips over as they land, and the ones that landed while ClipVault was closed."""
        while True:
            try:
                now = library.push() if library.waiting() else "in"
            except Exception:                    # its library is mid-update, or its disk is away: later will do
                now = "busy"
            if now != self.vault:
                self.vault = now
                self.changed()
            self._pushing.wait(None if now == "in" else 6 if now == "busy" else 20)
            self._pushing.clear()


def overview(desk: Desk) -> dict:
    net.tidy()
    return {"sources": sources.catalogue(), "youtube": youtube.state(), "folder": str(library.folder()), "whole": grab.WHOLE, "saved": library.listing(), "vault": desk.vault}
