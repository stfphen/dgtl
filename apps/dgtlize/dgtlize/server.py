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

The Transition tab (/api/transition) takes two of the session's clips, an out point on
the first and an in point on the second, and renders one designed move between them
(transition.py) as a preview in the job folder or an export under Transitions/.

The Motion mode (/api/motion) edits motion graphics projects, which are files under
~/.dgtlize/motion (motion/api.py). Its jobs are in motion/jobs.py: listening for words,
writing with Claude, and drawing the video.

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

from . import __version__, clipvault, media, pace as pace_mod, paths, pipeline, sampleforge, transition
from . import chat as chat_mod, commands, edit as edit_mod, line as line_mod, render as render_mod, sound as sound_mod, terminal
from .footage import FootageError, desk as footage_desk, grab as footage_grab, library as footage_library, sources as footage_sources, youtube as footage_youtube
from .footage.desk import Desk
from .motion import api as motion, kits as motion_kits, sources as motion_sources, universe
from .motion.project import MotionError

DEFAULT_PORT = 8793
VIDEO_EXT = {".mov", ".mp4", ".m4v", ".avi", ".mkv", ".webm", ".mts", ".m2ts", ".3gp", ".mxf"}
AUDIO_EXT = {".mp3", ".wav", ".m4a", ".aac", ".aif", ".aiff", ".flac", ".ogg", ".opus", ".caf"}
MAX_UPLOAD = 8 * 1024 ** 3
KEEP_JOBS = 6
FRAMES = threading.BoundedSemaphore(3)   # a timeline asks for dozens of thumbnails at once
LENGTHS = [int(x) for x in pace_mod.LENGTHS]
TX_DEFAULTS = {"a": None, "b": None, "a_out": None, "b_in": None, "style": transition.DEFAULT,
               "lead": 1.5, "tail": 1.5, "format": "9:16", "audio": True}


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
                         "audio_start": None, "project": None, "sound": dict(sound_mod.NEUTRAL),
                         "count": 5, "quality": "quick", "advanced": False}      # the simple screen's own
        self.audio_gen = 0
        self.draft: dict | None = None
        self.exports: list[dict] = []
        self.tx = dict(TX_DEFAULTS)
        self.tx_preview: dict | None = None
        self.tx_exports: list[dict] = []
        self.edits: dict[str, dict] = {}
        self.pointed = {"seq": 0}                         # where a command last asked the window to go
        self.edit_error: dict | None = None              # the last clip that couldn't be put in
        self.edit_id: str | None = None                  # the edit open in the window
        self.edit_pending: dict[str, dict[str, str]] = {}  # edit id -> shot key -> clip being prepared
        self.job: Job | None = None
        self.prep = ThreadPoolExecutor(max_workers=3, thread_name_prefix="prep")
        self.warmer = ThreadPoolExecutor(max_workers=1, thread_name_prefix="warm")
        self.audio_worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="audio")
        self.warm_gen: dict[str, int] = {}
        self.idle = threading.Event()
        self.idle.set()
        self._last_bump = 0.0
        self.found: dict[str, str] = {}                  # ClipVault ids by their first eight letters, as commands show them
        self.boards: list[list[dict]] = []               # the clips before each one taken off by a command
        self.line = line_mod.Line(self._start_lined, self._busy, self._line_needs, lambda often=False: self.bump(throttle=often))
        self._load()
        self.desk = Desk(lambda spec, room, ended: Fetch(self, spec, room, ended), lambda: self.bump())
        self.chat = chat_mod.Chat(self)
        self.line.nudge()

    # persistence ---------------------------------------------------------------

    def _load(self) -> None:
        try:
            data = json.loads(self.file.read_text())
        except (OSError, ValueError):
            return
        self.settings.update({k: v for k, v in (data.get("settings") or {}).items() if k in self.settings})
        if self.settings["pace"] not in {p["key"] for p in pace_mod.catalogue()}:
            self.settings["pace"] = pace_mod.DEFAULT
        self.settings["sound"] = sound_mod.sanitize(self.settings.get("sound"))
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
        src = (a or {}).get("source") or (a or {}).get("path")
        if src and Path(src).is_file():
            self.audio = {"id": None, "path": src, "source": src, "name": Path(src).name,
                          "status": "queued", "error": None, "forge": sampleforge.info_for(src)}
            self.audio_worker.submit(self._prep_audio, src, self.audio_gen)
        # The Transition tab's clips are ids into the clip list, so it loads after it.
        tx = data.get("transition") or {}
        try:
            self.update_transition(tx.get("settings") or {}, loading=True)
        except (ApiError, KeyError, TypeError, ValueError):
            self.tx = dict(TX_DEFAULTS)
        pv = tx.get("preview")
        if pv and (paths.jobs_dir() / pv.get("job", "-") / "preview-0.mp4").is_file():
            self.tx_preview = pv
        self.tx_exports = [e for e in tx.get("exports") or [] if Path(e.get("file", "")).is_file()][:10]
        self.edits = edit_mod.load_all()
        if data.get("edit") in self.edits:
            self.edit_id = data["edit"]

    def save(self) -> None:
        with self.lock:
            data = {"settings": self.settings, "draft": self.draft, "exports": self.exports,
                    "transition": {"settings": self.tx, "preview": self.tx_preview, "exports": self.tx_exports},
                    "edit": self.edit_id,
                    "clips": [{k: c.get(k) for k in ("id", "path", "name", "start", "suggested_start",
                                                       "duration", "width", "height", "fps", "interest", "read",
                                                       "vault")}
                              for c in self.clips],
                    "audio": {k: self.audio.get(k) for k in ("id", "path", "name", "source")}
                    if self.audio else None}
        tmp = self.file.with_name(f"session.{os.getpid()}.{threading.get_ident()}.tmp")
        tmp.write_text(json.dumps(data))
        tmp.replace(self.file)

    def point(self, where: dict) -> None:
        """Ask the open window to go somewhere: {video: n}, {editor: true} or {view: name}. `seq` says it is a new ask."""
        with self.lock:
            self.pointed = {"seq": self.pointed["seq"] + 1, **where}
        self.bump()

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
        made = self.line.view()              # before our own lock: the line takes its lock first, then ours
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
                "transition": self._tx_view(),
                "edits": self._edits_view(), "edit": self._edit_view(),
                "editError": self.edit_error,
                "footage": self.desk.view(), "made": made, "chat": self.chat.view(), "show": self.pointed,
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

    def _tx_view(self) -> dict:
        t = self.tx
        clips = {c["id"]: c for c in self.clips}
        a, b = clips.get(t["a"]), clips.get(t["b"])
        need_a, need_b = transition.source_need(t["style"], t["lead"], t["tail"],
                                                (a or {}).get("fps") or 30.0, (b or {}).get("fps") or 30.0)
        pv = None
        if self.tx_preview:
            jid, res = self.tx_preview["job"], self.tx_preview["result"]
            pv = {"job": jid, "video": f"/api/jobs/{jid}/files/preview-0.mp4",
                  "poster": f"/api/jobs/{jid}/files/preview-0.jpg" if res.get("poster") else None,
                  "stale": self.tx_preview.get("key") != self._tx_key(),
                  **{k: res.get(k) for k in ("style", "length", "cut", "a_out", "b_in", "fps", "seconds", "notes")}}
        return {"styles": transition.catalogue(),
                "formats": [{"key": k, "size": list(v)} for k, v in transition.FORMATS.items()],
                "handles": list(transition.HANDLES), "settings": dict(t),
                "need": {"a": need_a, "b": need_b}, "preview": pv, "exports": self.tx_exports[:3],
                "blocker": self._tx_blocker()}

    def _edits_view(self) -> list[dict]:
        rows = sorted(self.edits.values(), key=lambda e: -e.get("updated", 0))
        return [{"id": e["id"], "name": e["name"], "length": e["length"], "shots": len(e["segments"]),
                 "from": e.get("from"), "updated": e.get("updated")} for e in rows]

    def _edit_view(self) -> dict | None:
        e = self.edits.get(self.edit_id or "")
        if not e:
            return None
        v = {k: x for k, x in e.items() if k not in ("undo", "redo", "sound", "clips")}
        shown = edit_mod.used(e)
        v["clips"] = {cid: {**c, "proxy": f"/api/clips/{cid}/proxy", "strip": f"/api/clips/{cid}/strip",
                            "rates": edit_mod.rates_for(c)} for cid, c in e["clips"].items() if cid in shown}
        v.update(undo=len(e["undo"]), redo=len(e["redo"]), song=f"/api/edits/{e['id']}/song",
                 pending=dict(self.edit_pending.get(e["id"], {})), minFrames=edit_mod.MIN_FRAMES)
        return v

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
            self.line.nudge()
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
        self.line.nudge()                    # a video in the line may have been waiting for this clip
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
            for side in ("a", "b"):
                if self.tx[side] == cid:
                    self.tx[side] = None
        self.bump(persist=True)

    def clear_clips(self) -> None:
        with self.lock:
            self.clips.clear()
            self.warm_gen.clear()
            self._mark_stale()
            self.tx["a"] = self.tx["b"] = None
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
            if start is None:                # taken off and put back: it is being read again
                return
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
            self.audio_gen += 1
            self.audio = {"id": None, "path": path, "source": path, "name": Path(path).name,
                          "status": "queued", "error": None, "forge": sampleforge.info_for(path)}
            self.settings["audio_start"] = None
            self._mark_stale()
            gen = self.audio_gen
        self.bump(persist=True)
        self.audio_worker.submit(self._prep_audio, path, gen)

    def _current(self, source: str, gen: int) -> bool:
        return bool(self.audio) and self.audio.get("source") == source and self.audio_gen == gen

    def _prep_audio(self, source: str, gen: int) -> None:
        """Ready the song at the current sound. A newer song or sound supersedes it."""
        with self.lock:
            if not self._current(source, gen):
                return
            self.audio["status"] = "preparing"
            sound = dict(self.settings["sound"])
            forge = self.audio.get("forge")
        self.bump()
        try:
            info = pipeline.prep_audio(source, sound=sound, loop=forge)
        except Exception as e:
            with self.lock:
                if self._current(source, gen):
                    self.audio.update(status="error", error=_message(e))
            self.bump(persist=True)
            self.line.nudge()
            return
        with self.lock:
            if not self._current(source, gen):
                return
            self.audio = {**info, "status": "ready", "error": None, "beat_count": len(info["beats"]),
                          "forge": forge}
            s = self.settings
            if s["audio_start"] is not None:   # keep the chosen section inside the song
                s["audio_start"] = round(max(0.0, min(s["audio_start"], info["duration"] - s["length"])), 3)
        self.bump(persist=True)
        self.line.nudge()

    def _requeue_audio(self) -> None:
        """Make the song again after the sound changed. Call with the lock held."""
        if not self.audio:
            return
        self.audio_gen += 1
        self.audio["status"] = "queued"
        self.audio_worker.submit(self._prep_audio, self.audio["source"], self.audio_gen)

    def audio_detail(self) -> dict:
        with self.lock:
            if not self.audio or self.audio.get("status") != "ready":
                raise ApiError(409, "No song is ready yet.")
            keep = ("id", "name", "duration", "bpm", "drop", "beats", "downbeats", "peaks", "energy", "suggested",
                    "looped")
            return {k: self.audio.get(k) for k in keep}

    def remove_audio(self) -> None:
        with self.lock:
            self.audio_gen += 1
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
            if "sound" in body:
                if not isinstance(body["sound"], dict):
                    raise ApiError(400, "Send sound as {pitch, tone, space, echo, drive, crush, width}.")
                old = s["sound"]
                new = sound_mod.sanitize({**old, **body["sound"]})
                if new != old:
                    if s["audio_start"] is not None:
                        # Pitch moves every beat: keep the same moment of the song chosen.
                        s["audio_start"] = round(s["audio_start"] * sound_mod.rate(old) / sound_mod.rate(new), 3)
                    s["sound"] = new
                    self._requeue_audio()
            if "audio_start" in body:
                v = body["audio_start"]
                if v is not None and self.audio and self.audio.get("duration"):
                    v = max(0.0, min(float(v), max(0.0, self.audio["duration"] - s["length"])))
                s["audio_start"] = None if v is None else round(float(v), 3)
            if "count" in body:
                s["count"] = max(1, min(line_mod.MOST, int(body["count"])))
            if body.get("quality") in ("quick", "full"):
                s["quality"] = body["quality"]
            if "advanced" in body:
                s["advanced"] = bool(body["advanced"])
            if set(body) - {"project", "count", "quality", "advanced"}:   # these change no draft
                self._mark_stale()
        self.bump(persist=True)
        return dict(self.settings)

    # transition --------------------------------------------------------------

    def _tx_point(self, c: dict, side: str) -> float:
        """Where a clip enters the transition before anyone moves it: A is cut 3.5 s into
        its window, the liveliest stretch; B comes in at the start of its window."""
        dur = float(c.get("duration") or 0.0)
        start = float(c.get("start") if c.get("start") is not None else c.get("suggested_start") or 0.0)
        return round(min(dur, start + min(3.5, dur)) if side == "a" else min(start, dur), 3)

    def update_transition(self, body: dict, loading: bool = False) -> dict:
        with self.lock:
            t = self.tx
            clips = {c["id"]: c for c in self.clips}
            if body.get("swap"):
                t["a"], t["b"] = t["b"], t["a"]
                for side, key in (("a", "a_out"), ("b", "b_in")):
                    t[key] = self._tx_point(clips[t[side]], side) if t[side] in clips else None
            for side, key in (("a", "a_out"), ("b", "b_in")):
                if side not in body:
                    continue
                cid = body[side]
                if cid is not None and cid not in clips:
                    if loading:
                        continue
                    raise ApiError(404, "That clip isn't in DGTLize any more.")
                other = "b" if side == "a" else "a"
                if cid is not None and cid == t[other]:          # picking the other slot's clip swaps them
                    t[other] = t[side]
                    okey = "b_in" if other == "b" else "a_out"
                    t[okey] = self._tx_point(clips[t[other]], other) if t[other] in clips else None
                if cid != t[side] or loading:
                    t[side] = cid
                    if not loading:
                        t[key] = self._tx_point(clips[cid], side) if cid is not None else None
            for key, side in (("a_out", "a"), ("b_in", "b")):
                if key in body and body[key] is not None:
                    c = clips.get(t[side])
                    dur = float((c or {}).get("duration") or 1e9)
                    t[key] = round(max(0.0, min(float(body[key]), dur)), 3)
            if "style" in body:
                if body["style"] not in transition.STYLES:
                    raise ApiError(400, f"Style is one of {list(transition.STYLES)}.")
                t["style"] = body["style"]
            for key in ("lead", "tail"):
                if key in body:
                    v = float(body[key])
                    if v not in transition.HANDLES:
                        raise ApiError(400, f"{key.title()} is one of {list(transition.HANDLES)} seconds.")
                    t[key] = v
            if "format" in body:
                if body["format"] not in transition.FORMATS:
                    raise ApiError(400, f"Format is one of {list(transition.FORMATS)}.")
                t["format"] = body["format"]
            if "audio" in body:
                t["audio"] = bool(body["audio"])
        if not loading:
            self.bump(persist=True)
        return dict(self.tx)

    def _tx_clips(self) -> tuple[dict | None, dict | None]:
        clips = {c["id"]: c for c in self.clips if c.get("status") == "ready"}
        return clips.get(self.tx["a"]), clips.get(self.tx["b"])

    def _tx_blocker(self) -> str:
        ready = [c for c in self.clips if c.get("status") == "ready"]
        if len(ready) < 2:
            busy = any(c.get("status") in ("queued", "preparing") for c in self.clips)
            return "Preparing clips…" if busy else "Add two clips to make a transition."
        a, b = self._tx_clips()
        if not a or not b:
            return "Choose the clip going out (A) and the clip coming in (B)."
        return ""

    def _tx_key(self) -> str:
        """What a preview depends on: when any of it changes, the preview is out of date."""
        t = self.tx
        a, b = self._tx_clips()
        return json.dumps([a and a["path"], b and b["path"], t["a_out"], t["b_in"], t["style"],
                           t["lead"], t["tail"], t["format"], t["audio"]])

    def tx_job(self, a: dict, b: dict, t: dict) -> dict:
        def side(c: dict, point: float | None, key: str) -> dict:
            read = c.get("read") or {}
            return {"path": c["path"], "name": c["name"], "point": point if point is not None else self._tx_point(c, key),
                    "cx": read.get("crop_x", 0.5), "cy": read.get("crop_y", 0.5)}
        return {"kind": "transition", "preview": False, "style": t["style"], "lead": t["lead"], "tail": t["tail"], "format": t["format"], "audio": t["audio"],
                "a": side(a, t["a_out"], "a"), "b": side(b, t["b_in"], "b"), "project": self.settings.get("project")}

    def start_transition(self, preview: bool) -> dict:
        with self.lock:
            self._no_job_running()
            why = self._tx_blocker()
            if why:
                raise ApiError(409, why)
            a, b = self._tx_clips()
            for c in (a, b):
                if not Path(c["path"]).is_file():
                    raise ApiError(409, f"{c['name']} has moved or been deleted.")
            self.job = Job(self, {**self.tx_job(a, b, self.tx), "preview": bool(preview), "key": self._tx_key()})
        self._prune_jobs()
        self.job.start()
        self.bump()
        return self.job.view()

    # edits ---------------------------------------------------------------------

    def edit(self, eid: str) -> dict:
        e = self.edits.get(eid)
        if not e:
            raise ApiError(404, "No such edit.")
        return e

    def knows_clip(self, cid: str) -> bool:
        """On the board, or in an edit: an edit keeps its clips when the board is cleared."""
        return any(c["id"] == cid for c in self.clips) or any(cid in e["clips"] for e in self.edits.values())

    def keep_board(self) -> None:
        with self.lock:
            self.boards = [*self.boards, [dict(c) for c in self.clips]][-10:]

    def restore_board(self) -> int:
        """Put back what the last removal took. Clips added since then stay."""
        with self.lock:
            if not self.boards:
                return 0
            have, old = {c["id"] for c in self.clips}, self.boards.pop()
            back = [c for c in old if c["id"] not in have and Path(c["path"]).is_file()][:max(0, paths.MAX_CLIPS - len(self.clips))]
            order = {c["id"]: i for i, c in enumerate(old)}
            for c in back:
                c.update(status="queued", error=None)
            self.clips = sorted([*self.clips, *back], key=lambda c: order.get(c["id"], len(order)))
            for c in back:
                self.prep.submit(self._prep_clip, c["id"])
            self._mark_stale()
        self.bump(persist=True)
        return len(back)

    def open_made(self, draft: dict, it: dict) -> dict:
        """Open a montage from the line for editing. Asking again returns to the same edit."""
        with self.lock:
            same = [x for x in self.edits.values() if (x.get("from") or {}).get("job") == draft["job"] and x["from"].get("variation") == it["variation"]]
            if same:
                e = max(same, key=lambda x: x.get("updated", 0))
            else:
                try:
                    e = edit_mod.from_draft(draft, it["variation"], self.settings.get("project"))
                except (OSError, KeyError, edit_mod.EditError) as err:
                    raise ApiError(409, f"Video {it['n']} can't be opened: {_message(err)}")
                e["name"] = it["name"]
                self._name_apart(e)
                self.edits[e["id"]] = e
                edit_mod.save(e)
            self.edit_id = e["id"]
        self.bump(persist=True)
        return e

    def as_one_step(self, touched: dict) -> None:
        """What one chat turn did to an edit becomes one undo. `touched` is where each edit's history stood."""
        with self.lock:
            for eid, first in touched.items():
                e = self.edits.get(eid)
                at = next((i for i, x in enumerate(e["undo"]) if x is first), None) if e else None
                if at is not None and at < len(e["undo"]) - 1:
                    e["undo"] = e["undo"][:at + 1]
                    edit_mod.save(e)
        self.bump()

    def open_edit(self, body: dict) -> dict:
        """Open a saved edit, or start one from a draft variation. Opening the same
        variation twice returns to the edit already made from it unless `fresh` is set."""
        with self.lock:
            if body.get("id"):
                e = self.edit(str(body["id"]))
            else:
                d = self.draft
                v = int(body.get("variation") or 0)
                if not d or v not in {x["variation"] for x in d["result"]["variations"]}:
                    raise ApiError(409, "Make a draft first.")
                same = [x for x in self.edits.values()
                        if (x.get("from") or {}).get("job") == d["job"] and x["from"].get("variation") == v]
                if same and not body.get("fresh"):
                    e = max(same, key=lambda x: x.get("updated", 0))
                else:
                    try:
                        e = edit_mod.from_draft(d, v, self.settings.get("project"))
                    except (OSError, KeyError, edit_mod.EditError) as err:
                        raise ApiError(409, f"That draft can't be opened: {_message(err)}")
                    self._name_apart(e)
                    self.edits[e["id"]] = e
                    edit_mod.save(e)
            self.edit_id = e["id"]
            view = self._edit_view()
        self.bump(persist=True)
        return view

    def _name_apart(self, e: dict) -> None:
        names = {x["name"] for x in self.edits.values() if x is not e}
        base, n = e["name"], 2
        while e["name"] in names:
            e["name"] = f"{base} ({n})"
            n += 1

    def change_edit(self, eid: str, op: dict) -> dict:
        with self.lock:
            e = self.edit(eid)
            if op.get("op") == "replace":
                return self._replace_shot(e, op)
            try:
                edit_mod.apply(e, op)
            except edit_mod.EditError as err:
                raise ApiError(400, str(err))
            edit_mod.save(e)
            view = self._edit_view()
        self.bump()
        return view

    def _replace_shot(self, e: dict, op: dict) -> dict:
        """Put another clip in a shot's slot: one on the board, one from ClipVault, or a
        file. One that DGTLize hasn't seen is prepared first; the shot changes when it's ready."""
        key = str(op.get("key"))
        if key not in {s["key"] for s in e["segments"]}:
            raise ApiError(404, "That shot isn't in this edit any more.")
        vault = None
        if op.get("clip"):
            cid = str(op["clip"])
            c = next((x for x in self.clips if x["id"] == cid), None)
            if c and c.get("status") != "ready":
                raise ApiError(409, "That clip is still being prepared.")
            known = c or e["clips"].get(cid)
            if not known:
                raise ApiError(404, "That clip isn't in DGTLize any more.")
            path, start, vault = known["path"], known.get("start"), known.get("vault")
        elif op.get("asset"):
            try:
                items = clipvault.assets([str(op["asset"])])
            except clipvault.Unavailable as err:
                raise ApiError(409, str(err))
            if not items:
                raise ApiError(404, "ClipVault doesn't have that clip any more.")
            if not items[0]["online"]:
                raise ApiError(409, "That clip can't be read now: its drive isn't connected, or the file moved.")
            path, start, vault = items[0]["path"], None, clipvault.cut_meta(items[0])
        elif isinstance(op.get("path"), str) and _kind_of(op["path"]) == "video" and Path(op["path"]).is_file():
            path, start = op["path"], None
        else:
            raise ApiError(400, "Pick a video.")
        self.edit_pending.setdefault(e["id"], {})[key] = Path(path).name
        self.prep.submit(self._finish_replace, e["id"], key, path, start, vault)
        view = self._edit_view()
        self.bump()
        return view

    def _finish_replace(self, eid: str, key: str, path: str, start: float | None, vault: dict | None) -> None:
        error = None
        try:
            meta = pipeline.prep_clip(path)
            start = meta["suggested_start"] if start is None else start
            a = pipeline.analysis_for(meta, start)
            op = {"op": "replace", "key": key, "info": edit_mod.clip_info(meta, vault), "src": start,
                  "crop_x": a.crop_x, "crop_y": a.crop_y, "camera": a.camera, "scale": a.scale}
        except Exception as err:
            op, error = None, _message(err)
        with self.lock:
            waiting = self.edit_pending.get(eid, {})
            waiting.pop(key, None)
            e = self.edits.get(eid)
            if e and op:
                try:
                    edit_mod.apply(e, op)
                    edit_mod.save(e)
                except edit_mod.EditError as err:
                    error = str(err)
            self.edit_error = {"id": uuid.uuid4().hex[:8], "text": f"{Path(path).name}: {error}"} if error else None
        self.bump()

    def rename_edit(self, eid: str, body: dict) -> dict:
        with self.lock:
            e = self.edit(eid)
            if "name" in body:
                name = _project_name(body["name"])
                if not name:
                    raise ApiError(400, "Give the edit a name.")
                e["name"] = name
                self._name_apart(e)
            if "project" in body:
                e["project"] = _project_name(body["project"])
            edit_mod.save(e)
            view = self._edit_view()
        self.bump()
        return view

    def delete_edit(self, eid: str) -> None:
        with self.lock:
            self.edit(eid)
            if self.job and self.job.state == "running" and self.job.kind == "edit" and self.job.spec["edit"]["id"] == eid:
                raise ApiError(409, "This edit is being exported.")
            del self.edits[eid]
            edit_mod.delete(eid)
            if self.edit_id == eid:
                self.edit_id = None
        self.bump(persist=True)

    def edit_wave(self, eid: str, bins: int = 900) -> dict:
        """The song's loudness over the edit's own stretch, for the timeline."""
        e = self.edit(eid)
        if not Path(e["audio"]).is_file():
            return {"peaks": []}
        x = abs(media.decode_audio(e["audio"], 8000, e["start"], e["length"]))
        per = max(1, x.size // bins)
        peaks = x[:x.size // per * per].reshape(-1, per).max(axis=1)
        top = float(peaks.max()) if peaks.size else 0.0
        return {"peaks": [round(float(v) / (top or 1.0), 3) for v in peaks]}

    def _edit_job(self, eid: str) -> dict:
        e = self.edit(eid)
        if self.edit_pending.get(eid):
            raise ApiError(409, "A clip is still being prepared for this edit.")
        gone = edit_mod.missing(e)
        if gone:
            raise ApiError(409, f"{gone[0]} has moved or been deleted. Replace that shot first.")
        if not Path(e["audio"]).is_file():
            raise ApiError(409, "The song has moved or been deleted.")
        return {"kind": "edit", "edit": json.loads(json.dumps({k: v for k, v in e.items() if k not in ("undo", "redo")}))}

    def start_edit_export(self, eid: str) -> dict:
        with self.lock:
            self._no_job_running()
            self.job = Job(self, self._edit_job(eid))
        self.job.start()
        self.bump()
        return self.job.view()

    def motion_busy(self, pid: str) -> None:
        """Words and writing change the project's file when they finish, so nothing else may meanwhile."""
        j = self.job
        if j and j.state == "running" and j.kind == "motion" and j.spec["project"] == pid and j.spec["task"] in ("words", "write", "make"):
            raise ApiError(409, "This project is being worked on. Wait for it to finish, or cancel it.")

    def start_motion(self, body: dict) -> dict:
        with self.lock:
            self._no_job_running()
            pid, task = str(body.get("project") or ""), body.get("task") or "video"
            v = motion.view(pid)
            if task not in ("words", "write", "video", "universe"):
                raise ApiError(400, "DGTLize doesn't know that job.")
            if v["missing"] and task != "universe":
                raise ApiError(409, f"{v['missing'][0]} has moved or been deleted.")
            wrong = [x for x in v["problems"] if x["level"] == "error"]
            if task == "video" and wrong:
                raise ApiError(409, f"Scene {wrong[0]['scene']}: {wrong[0]['text']}" if wrong[0]["scene"] else wrong[0]["text"])
            self.job = Job(self, {"kind": "motion", "task": task, "project": pid, "name": v["project"]["name"],
                                  "note": str(body.get("note") or "")[:4000], "folder": self.settings.get("project")})
        self._prune_jobs()
        self.job.start()
        self.bump()
        return self.job.view()

    def _mark_stale(self) -> None:
        if self.draft:
            self.draft["stale"] = True

    # jobs ----------------------------------------------------------------------

    def start_draft(self, seed: int | None = None) -> dict:
        with self.lock:
            self._no_job_running()
            if self.audio and self.audio.get("status") in ("queued", "preparing"):
                raise ApiError(409, "The song is still being made. Try again in a moment.")
            if not self.audio or self.audio.get("status") != "ready":
                raise ApiError(409, "Add a song first.")
            ready = [c for c in self.clips if c.get("status") == "ready"]
            if len(ready) < 2:
                raise ApiError(409, "Add at least two clips.")
            busy = [c for c in self.clips if c.get("status") in ("queued", "preparing")]
            if busy:
                raise ApiError(409, f"Still preparing {len(busy)} clip{'s' if len(busy) > 1 else ''}.")
            s = self.settings
            job = {"kind": "draft", "pace": s["pace"], "audio": self.audio["path"],
                   "source": self.audio.get("source") or self.audio["path"], "sound": dict(s["sound"]),
                   "length": s["length"],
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
                   "source": d.get("source") or d["audio"], "sound": d.get("sound"),
                   "overlay": d["overlay"], "clips": d["clips"], "draft_dir": d["dir"],
                   "variations": chosen, "project": self.settings.get("project")}
            self.job = Job(self, job)
        self.job.start()
        self.bump()
        return self.job.view()

    # the line --------------------------------------------------------------------

    def _busy(self) -> bool:
        return bool(self.job and self.job.state == "running")

    def _line_needs(self, recipe: dict) -> str:
        """What a recipe is waiting for. Two processes must never prepare the same clip."""
        with self.lock:
            ids = {c["id"] for c in recipe["clips"]}
            n = sum(c["id"] in ids and c.get("status") in ("queued", "preparing") for c in self.clips)
            if n:
                return f"Waiting for {n} clip{'s' if n > 1 else ''}"
            a = self.audio
            same = a and (a.get("source") or a.get("path")) == recipe["source"]
            return "Waiting for the song" if same and a.get("status") in ("queued", "preparing") else ""

    def _start_lined(self, spec: dict) -> "Job":
        with self.lock:
            self._no_job_running()
            self.job = job = Job(self, spec)
        self._prune_jobs()
        job.start()
        return job

    def recipe_clips(self) -> list[dict]:
        """The board as a recipe keeps it. A clip still being read is in it, and the line waits for it."""
        with self.lock:
            return [{"id": c["id"], "path": c["path"], "start": c.get("start"), "vault": c.get("vault")} for c in self.clips if c.get("status") in ("ready", "queued", "preparing")]

    def line_edit(self, eid: str) -> dict:
        """An edit into the line, as it is now."""
        with self.lock:
            spec = self._edit_job(eid)
        return self.line.add("edit", spec["edit"]["name"], spec, spec["edit"].get("project"), length=spec["edit"]["length"])

    def _no_job_running(self) -> None:
        if self._busy():
            raise ApiError(409, "A video is being made. Wait for it, or cancel it." if self.job is not self.line.job
                           else "The line is making a video. Pause the line, or wait for it.")

    def job_finished(self, job: "Job") -> None:
        with self.lock:
            if job.state == "done" and job.result:
                if job.result["kind"] in ("motion", "make"):
                    pass                             # it is in the project's own folder, or the line has it
                elif job.result["kind"] == "transition":
                    if job.result.get("preview"):
                        self.tx_preview = {"job": job.id, "key": job.spec.get("key"), "result": job.result}
                    else:
                        self.tx_exports.insert(0, {"job": job.id, "file": job.result["video"],
                                                   "folder": job.result["folder"], "style": job.result["style"],
                                                   "made": time.strftime("%H:%M")})
                        self.tx_exports = self.tx_exports[:10]
                elif job.result["kind"] == "draft":
                    self.draft = {"job": job.id, "dir": str(job.dir), "audio": job.spec["audio"],
                                  "source": job.spec.get("source"), "sound": job.spec.get("sound"),
                                  "overlay": job.spec["overlay"], "clips": job.spec["clips"],
                                  "result": job.result, "stale": False}
                else:
                    self.exports.insert(0, {"job": job.id, "folder": job.result["folder"],
                                            "files": [Path(f).name for f in job.result["files"]],
                                            "made": time.strftime("%H:%M")})
                    self.exports = self.exports[:10]
        self.idle.set()
        self.line.ended(job)
        self.bump(persist=True)
        self.line.nudge()

    def _prune_jobs(self) -> None:
        """Keep the last few job folders; drafts are cheap to remake."""
        root = paths.jobs_dir()
        keep = {self.draft["job"]} if self.draft else set()
        if self.tx_preview:
            keep.add(self.tx_preview["job"])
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
        self.line.closing()
        self.chat.stop()
        if self.job and self.job.state == "running":
            self.job.cancel()
        self.desk.stop()


def _message(e: Exception) -> str:
    if "Operation not permitted" in str(e):
        return "macOS is blocking this folder or drive. Allow DGTLize in System Settings, Privacy & Security, Files and Folders."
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

STAGE_SPAN = {"edit": {"export": (0.0, 1.0)},
              "draft": {"analyze": (0.0, 0.12), "plan": (0.12, 0.15), "cut": (0.15, 0.35),
                        "render": (0.35, 1.0)},
              "export": {"export": (0.0, 1.0)},
              "make": {"analyze": (0.0, 0.04), "plan": (0.04, 0.06), "make": (0.06, 1.0)},
              "transition": {"render": (0.0, 1.0)},
              "motion": {"sound": (0.0, 0.03), "draw": (0.03, 0.98), "finish": (0.98, 1.0)}}


class Job:
    def __init__(self, session: Session, spec: dict, room: Path | None = None) -> None:
        self.session = session
        self.id = uuid.uuid4().hex[:12]
        self.kind = spec["kind"]
        self.dir = (room or paths.jobs_dir()) / self.id
        self.dir.mkdir(parents=True)
        spec = {**spec, "out_dir": str(self.dir)} if self.kind in ("draft", "transition") else spec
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
        if self.kind == "edit":
            v["edit"], v["name"] = self.spec["edit"]["id"], self.spec["edit"]["name"]
            if self.result:
                v["folder"] = self.result["folder"]
        if self.kind == "motion":
            v.update(task=self.spec["task"], project=self.spec["project"], name=self.spec["name"])
            if self.result and self.result.get("video"):
                v["file"], v["folder"] = self.result["video"], self.result["folder"]
        if self.kind == "transition":
            v["preview"] = bool(self.spec.get("preview"))
            if self.result and not v["preview"]:
                v["file"], v["folder"] = self.result["video"], self.result["folder"]
        return v

    def start(self) -> None:
        (self.dir / "job.json").write_text(json.dumps(self.spec))
        self._begin()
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
                lo, hi = STAGE_SPAN.get(self.kind, {}).get(self.stage, (self.progress, self.progress))
                self.progress = max(self.progress, lo + (hi - lo) * self.done / self.total)
                self.session.line.event(self, ev)
                self.session.bump(throttle=True)
            elif kind in ("made", "failed", "written"):
                self.session.line.event(self, ev)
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
        self._end()

    def _begin(self) -> None:
        self.session.idle.clear()                    # reading clips waits while a render runs

    def _end(self) -> None:
        self.session.job_finished(self)

    def cancel(self) -> None:
        if self.proc and self.proc.poll() is None:
            self.cancelled = True
            try:
                os.killpg(self.proc.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass


class Fetch(Job):
    """A footage worker. It has its own line (footage/desk.py), so a render never waits for a download."""

    def __init__(self, session: Session, spec: dict, room: Path, ended) -> None:
        super().__init__(session, spec, room)
        self.ended = ended

    def view(self) -> dict:
        v = {"id": self.id, "task": self.spec["task"], "title": self.spec.get("title") or "", "state": self.state, "label": self.label,
             "progress": round(self.done / self.total, 3), "error": self.error}
        if self.result:
            v.update(name=self.result.get("name") or "", file=self.result.get("file") or "")
        if self.spec["task"] == "stretch":
            v["film"] = {k: self.spec[k] for k in ("source", "id", "reel")}
            if self.result:
                v["stretch"] = {k: self.result[k] for k in ("key", "from", "seconds", "width", "height", "sound")}
        return v

    def _begin(self) -> None:
        pass

    def _end(self) -> None:
        shutil.rmtree(self.dir, ignore_errors=True)
        self.ended(self)

    def cancel(self) -> None:
        if self.state == "waiting":
            self.state = "cancelled"
        super().cancel()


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
        sent = self.headers.get("Content-Length") or "0"
        self.unread = int(sent) if sent.isdigit() else 0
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
        except MotionError as e:
            self._json({"error": str(e)}, 409 if isinstance(e, motion.Stale) else 400)
        except FootageError as e:
            self._json({"error": str(e)}, 400)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as e:   # keep serving; report it
            traceback.print_exc()
            try:
                self._json({"error": _message(e)}, 500)
            except (BrokenPipeError, ConnectionResetError):
                pass
        finally:
            if self.unread > 1 << 20:        # a body nobody read would be taken for the next request on this connection
                self.close_connection = True
            elif self.unread:
                self.rfile.read(self.unread)

    do_GET = do_HEAD = do_POST = do_PUT = do_PATCH = do_DELETE = _dispatch

    def _body(self) -> dict:
        n = int(self.headers.get("Content-Length") or 0)
        if not n:
            return {}
        if "application/json" not in (self.headers.get("Content-Type") or ""):
            raise ApiError(415, "Send JSON.")
        try:
            self.unread = 0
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
        if path.startswith("/universe/"):                    # the cast and the places live in the data folder
            got = universe.file(unquote(path[len("/universe/"):]))
            if not got:
                raise ApiError(404, "Not found.")
            return self._file(*got, cache="no-cache")
        if path.startswith("/motion/kits/"):                 # another brand's kit lives outside the app
            got = motion_kits.file(unquote(path[len("/motion/kits/"):]))
            if got:
                return self._file(*got, cache="no-cache")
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

    def _known(self, cid: str) -> None:
        if not self.session.knows_clip(cid):
            raise ApiError(404, "No clip with that id.")

    @route("GET", r"/api/clips/([0-9a-f]{16})/(proxy|strip)")
    def clip_media(self, cid: str, which: str) -> None:
        self._known(cid)
        f = pipeline.clip_dir(cid) / ("proxy.mp4" if which == "proxy" else "strip.jpg")
        if not f.is_file():
            raise ApiError(404, "Not ready.")
        self._file(f, "video/mp4" if which == "proxy" else "image/jpeg")

    @route("GET", r"/api/clips/([0-9a-f]{16})/frame")
    def clip_frame(self, cid: str) -> None:
        """One small JPEG from the proxy at ?t=, for the row's thumbnail."""
        self._known(cid)
        f = pipeline.clip_dir(cid) / "proxy.mp4"
        if not f.is_file():
            raise ApiError(404, "Not ready.")
        try:
            t = max(0.0, float((self.query.get("t") or ["0"])[0]))
        except ValueError:
            raise ApiError(400, "t is seconds.")
        with FRAMES:
            out = subprocess.run([paths.ffmpeg(), "-v", "error", "-threads", "1", "-ss", f"{t:.3f}", "-i", str(f),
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

    # found footage. The page names a library, a film and a moment, never an address -----------------

    def _ask_one(self, name: str, default: str = "") -> str:
        return (self.query.get(name) or [default])[0]

    @route("GET", r"/api/footage")
    def footage_overview(self) -> None:
        self._json(footage_desk.overview(self.session.desk))

    @route("GET", r"/api/footage/search")
    def footage_search(self) -> None:
        self._json(footage_sources.search(self._ask_one("source"), self._ask_one("shelf"), self._ask_one("q"), self._ask_one("after"), self._ask_one("pd") == "1"))

    @route("GET", r"/api/footage/film")
    def footage_film(self) -> None:
        film = footage_sources.item(self._ask_one("source"), self._ask_one("id"))
        for r in film["reels"]:
            r["seconds"] = footage_grab.length(r)
        self._json(footage_sources.public(film))

    @route("GET", r"/api/footage/picture")
    def footage_picture(self) -> None:
        n = self._ask_one("reel")
        f = footage_grab.still(self._ask_one("source"), self._ask_one("id"), int(n) if n.isdigit() else None, float(self._ask_one("t", "0")))
        self._file(f, "image/jpeg", cache="private, max-age=86400")

    @route("GET", r"/api/footage/saved")
    def footage_saved(self) -> None:
        try:
            f = footage_library.ours(self._ask_one("path"))
        except ValueError as e:
            raise ApiError(404, str(e))
        self._file(footage_grab.saved_still(f), "image/jpeg", cache="private, max-age=86400")

    @route("POST", r"/api/footage/stretch")
    def footage_stretch(self) -> None:
        b = self._body()
        self._json(self.session.desk.stretch(str(b.get("source")), str(b.get("id")), int(b.get("reel") or 0), float(b.get("at") or 0)))

    @route("GET", r"/api/footage/stretch/([0-9a-f]{20})\.(mp4|jpg)")
    def footage_stretch_file(self, key: str, kind: str) -> None:
        f = footage_grab.stretch_file(key).with_suffix(f".{kind}")
        if not f.is_file():
            raise ApiError(404, "Not found.")
        self._file(f, "video/mp4" if kind == "mp4" else "image/jpeg")

    @route("POST", r"/api/footage/keep")
    def footage_keep(self) -> None:
        b = self._body()
        if not re.fullmatch(r"[0-9a-f]{20}", str(b.get("key"))):
            raise ApiError(400, "Send the stretch to keep.")
        self._json(self.session.desk.add({"task": "keep", "source": str(b.get("source")), "id": str(b.get("id")), "reel": int(b.get("reel") or 0), "key": b["key"],
                                          "in": float(b.get("in") or 0), "out": float(b.get("out") or 0), "title": str(b.get("title") or "")[:120]}))

    @route("POST", r"/api/footage/link")
    def footage_link(self) -> None:
        self._json(footage_youtube.look(footage_youtube.video_id(self._body().get("url") or "")))

    @route("POST", r"/api/footage/youtube")
    def footage_get(self) -> None:
        b = self._body()
        footage_youtube.address(str(b.get("id")))
        self._json(self.session.desk.add({"task": "youtube", "id": str(b["id"]), "title": str(b.get("title") or "")[:120]}))

    @route("POST", r"/api/footage/downloader")
    def footage_downloader(self) -> None:
        self._json(self.session.desk.add({"task": "update", "title": "YouTube downloader"}))

    @route("DELETE", r"/api/footage/line/([0-9a-f]{12})")
    def footage_drop(self, fid: str) -> None:
        self.session.desk.drop(fid)
        self._json({"ok": True})

    @route("POST", r"/api/footage/add")
    def footage_add(self) -> None:
        """Put saved clips straight into the montage, whether or not ClipVault has them yet."""
        want = self._body().get("paths")
        if not isinstance(want, list) or not want:
            raise ApiError(400, "Send {paths: [...]}.")
        try:
            files = [str(footage_library.ours(str(p))) for p in want]
        except ValueError as e:
            raise ApiError(404, str(e))
        self._json(self.session.add_clips(files))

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

    @route("GET", r"/api/sampleforge")
    def forge_list(self) -> None:
        """Sample Forge's exported loops, to use as the song. Read-only."""
        self._json({"available": sampleforge.available(), "folder": str(sampleforge.export_dir()),
                    "exports": sampleforge.exports()})

    @route("POST", r"/api/sampleforge/use")
    def forge_use(self) -> None:
        p = sampleforge.resolve(self._body().get("file"))
        if not p:
            raise ApiError(404, "That loop isn't in Sample Forge's export folder.")
        self.session.set_audio(str(p))
        self._json({"ok": True})

    @route("POST", r"/api/sampleforge/open")
    def forge_open(self) -> None:
        """Open Sample Forge and send it the current song, as chosen (not the processed
        copy), to add as a reference. Sample Forge reports a refusal itself."""
        a = self.session.audio
        song = a.get("source") if a else None
        if not sampleforge.open_app(song):
            raise ApiError(404, "Sample Forge isn't installed on this Mac.")
        self._json({"ok": True, "sent": bool(song)})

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
                self.unread = left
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
        if body.get("kind") == "transition":
            self._json(self.session.start_transition(bool(body.get("preview"))))
        elif body.get("kind") == "export":
            vs = body.get("variations") or []
            if not isinstance(vs, list):
                raise ApiError(400, "Send {variations: [1, 2]}.")
            self._json(self.session.start_export(vs))
        elif body.get("kind") == "edit":
            self._json(self.session.start_edit_export(str(body.get("edit") or "")))
        elif body.get("kind") == "motion":
            self._json(self.session.start_motion(body))
        elif body.get("kind") in (None, "draft"):
            self._json(self.session.start_draft())
        else:
            raise ApiError(400, "DGTLize doesn't know that job.")

    # edits -------------------------------------------------------------------------

    @route("POST", r"/api/edits")
    def post_edit(self) -> None:
        """{variation} opens a draft as an edit; {id} opens a saved one."""
        try:
            self._json(self.session.open_edit(self._body()))
        except (TypeError, ValueError) as e:
            raise ApiError(400, _message(e))

    @route("POST", r"/api/edits/([0-9a-f]{12})/ops")
    def edit_op(self, eid: str) -> None:
        self._json(self.session.change_edit(eid, self._body()))

    @route("PATCH", r"/api/edits/([0-9a-f]{12})")
    def patch_edit(self, eid: str) -> None:
        self._json(self.session.rename_edit(eid, self._body()))

    @route("DELETE", r"/api/edits/([0-9a-f]{12})")
    def delete_edit(self, eid: str) -> None:
        self.session.delete_edit(eid)
        self._json({"ok": True})

    @route("GET", r"/api/edits/([0-9a-f]{12})/wave")
    def edit_wave(self, eid: str) -> None:
        self._json(self.session.edit_wave(eid))

    @route("GET", r"/api/edits/([0-9a-f]{12})/song")
    def edit_song(self, eid: str) -> None:
        f = Path(self.session.edit(eid)["audio"])
        if not f.is_file():
            raise ApiError(404, "The song has moved or been deleted.")
        self._file(f)

    # motion ------------------------------------------------------------------------

    def _kits(self) -> None:
        """The Culture Engine's brands, before the picker is filled. Never under a video that is being drawn in one."""
        job = self.session.job
        if not (job and job.state == "running"):
            motion_kits.refresh(3.0)

    @route("GET", r"/api/motion")
    def motion_overview(self) -> None:
        self._kits()
        self._json(motion.overview())

    @route("GET", r"/api/motion/sources")
    def motion_listing(self) -> None:
        self._kits()
        self._json({"sources": motion_sources.listing() if motion_sources.available() else [], "kits": motion_kits.listing()})

    @route("GET", r"/api/motion/sources/(article|podcast)/([a-z0-9-]{1,120})")
    def motion_source(self, kind: str, ref: str) -> None:
        self._json(motion_sources.read(kind, ref))

    @route("GET", r"/api/motion/sources/podcast/([a-z0-9-]{1,120})/voice")
    def motion_source_voice(self, ref: str) -> None:
        self._file(Path(motion_sources.read("podcast", ref)["voice"]))

    @route("POST", r"/api/motion/projects")
    def motion_new(self) -> None:
        self._json(motion.create(self._body()))

    @route("GET", r"/api/motion/projects/([a-z0-9-]{1,80})")
    def motion_view(self, pid: str) -> None:
        """With ?stamp= it answers {same: true} while the file hasn't changed."""
        stamp = (self.query.get("stamp") or [""])[0]
        if stamp and stamp == str(motion.P.stamp(pid)):
            return self._json({"same": True})
        self._json(motion.view(pid))

    @route("PUT", r"/api/motion/projects/([a-z0-9-]{1,80})")
    def motion_change(self, pid: str) -> None:
        self.session.motion_busy(pid)
        self._json(motion.change(pid, self._body()))

    @route("POST", r"/api/motion/projects/([a-z0-9-]{1,80})/(draft|copy)")
    def motion_do(self, pid: str, what: str) -> None:
        self.session.motion_busy(pid)
        self._json(motion.draft(pid) if what == "draft" else motion.copy(pid))

    @route("DELETE", r"/api/motion/projects/([a-z0-9-]{1,80})")
    def motion_delete(self, pid: str) -> None:
        j = self.session.job
        if j and j.state == "running" and j.kind == "motion" and j.spec["project"] == pid:
            raise ApiError(409, "This project is being worked on. Cancel that first.")
        motion.delete(pid)
        self._json({"ok": True})

    @route("GET", r"/api/motion/projects/([a-z0-9-]{1,80})/sound")
    def motion_sound(self, pid: str) -> None:
        f = motion.track(pid)
        if not f:
            raise ApiError(404, "This project has no sound.")
        self._file(f, cache="no-store")

    @route("GET", r"/api/motion/projects/([a-z0-9-]{1,80})/wave")
    def motion_wave(self, pid: str) -> None:
        self._json(motion.wave(pid))

    @route("PATCH", r"/api/transition")
    def patch_transition(self) -> None:
        try:
            self.session.update_transition(self._body())
        except (KeyError, ValueError, TypeError) as e:
            raise ApiError(400, _message(e))
        self._json(self.session.state()["transition"])

    @route("POST", r"/api/jobs/([0-9a-f]{12})/cancel")
    def cancel_job(self, jid: str) -> None:
        j = self.session.job
        if not j or j.id != jid:
            raise ApiError(404, "No such job.")
        line = self.session.line
        if j is line.job:
            line.cancel(list(line.on))           # or it would go straight back in the line
        else:
            j.cancel()
        self._json({"ok": True})

    @route("POST", r"/api/command")
    def one_command(self) -> None:
        """One line of the command language, from a button, a typed line or a terminal. What went wrong is an answer, not an error."""
        try:
            r = commands.run(self.session, str(self._body().get("line") or "")[:8000])
        except commands.CommandError as e:
            return self._json({"ok": False, "text": str(e)})
        self._json({"ok": True, "text": r.text, "data": r.data, "show": r.show})

    @route("GET", r"/api/chat")
    def chat_read(self) -> None:
        """What was said since ?after=. With wait=1 it holds on for more while something is running."""
        self._json(self.session.chat.since(int(float(self._ask_one("after", "0"))), 25 if self._ask_one("wait") == "1" else 0))

    @route("POST", r"/api/chat")
    def chat_say(self) -> None:
        try:
            self._json(self.session.chat.say(str(self._body().get("text") or "")))
        except commands.CommandError as e:
            raise ApiError(409, str(e))

    @route("POST", r"/api/chat/(stop|clear)")
    def chat_do(self, what: str) -> None:
        try:
            self.session.chat.stop() if what == "stop" else self.session.chat.clear()
        except commands.CommandError as e:
            raise ApiError(409, str(e))
        self._json({"ok": True})

    @route("POST", r"/api/chat/run")
    def chat_run(self) -> None:
        """Claude's one tool, through the bridge. It answers only the turn that is running."""
        b = self._body()
        self._json(self.session.chat.from_claude(str(b.get("key") or ""), str(b.get("line") or "")))

    @route("GET", r"/api/made/([0-9]{1,7})/(video|still)")
    def made_file(self, n: str, which: str) -> None:
        """A video from the line, by its number, or a picture of it."""
        try:
            it = self.session.line.find(int(n))
        except line_mod.LineError as e:
            raise ApiError(404, str(e))
        f = Path(it.get("file") or "/nowhere")
        if not f.is_file():
            raise ApiError(404, "It isn't there any more.")
        if which == "video":
            return self._file(f, cache="no-cache")
        still = Path(it.get("still") or "/nowhere")
        if not still.is_file():
            still = paths.cache_dir() / "stills" / f"{pipeline.file_id(str(f))}.jpg"
            if not still.is_file():
                still.parent.mkdir(parents=True, exist_ok=True)
                with FRAMES:
                    render_mod.poster(f, still, at=0.8)
        self._file(still, "image/jpeg", cache="no-cache")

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
    terminal.announce(port)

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
        terminal.gone()
    return 0
