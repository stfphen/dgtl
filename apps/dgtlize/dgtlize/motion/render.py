"""Frames out of the stage: a headless browser draws them, this end receives them.

A one-off server on 127.0.0.1 serves ui/ to that one browser under a random path. The page posts
each frame back as raw pixels, in order, and they go straight into ffmpeg: nothing is written to
disk but the video.
"""

from __future__ import annotations

import glob
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Callable
from urllib.parse import parse_qs, unquote, urlparse

import cv2
import numpy as np

from .. import media, paths
from . import kits, universe

TYPES = {".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css",
         ".svg": "image/svg+xml", ".ttf": "font/ttf", ".otf": "font/otf", ".woff2": "font/woff2", ".png": "image/png"}
STALL = 150.0          # seconds without a frame before giving up; a busy Mac can be slow to start


class NoBrowser(RuntimeError):
    pass


def find_browser() -> str | None:
    """DGTLIZE_CHROME, then the newest headless shell Playwright has installed, then Chrome itself."""
    env = os.environ.get("DGTLIZE_CHROME", "").strip()
    if env:
        return env if Path(env).is_file() else None
    shells = glob.glob(os.path.expanduser("~/Library/Caches/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell"))
    shells.sort(key=lambda p: int(re.search(r"shell-(\d+)", p).group(1)), reverse=True)
    rest = ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            os.path.expanduser("~/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
            shutil.which("google-chrome"), shutil.which("chromium"), shutil.which("chromium-browser")]
    return next((p for p in [*shells, *rest] if p and Path(p).is_file()), None)


def _flags(profile: str) -> list[str]:
    flags = ["--headless=new", f"--user-data-dir={profile}", "--no-first-run", "--no-default-browser-check", "--mute-audio",
             "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows",
             "--disable-extensions", "--disable-sync", "--disable-component-update", "--disable-background-networking"]
    if sys.platform == "darwin":
        return [*flags, "--use-angle=metal", "--force_high_performance_gpu", "--enable-gpu", "--ignore-gpu-blocklist"]
    return [*flags, "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--no-sandbox"]


def draw(job: dict, on_frame: Callable[[dict, int, int, bytes], None], notes: list | None = None) -> int:
    """Run the page for a job ({mode, project, scale, …}) and hand each frame on, in order. Returns the count.
    What the page has to say about its shots ([{scene, text}]) is added to `notes`."""
    browser = find_browser()
    if not browser:
        raise NoBrowser("Motion videos are drawn with Google Chrome. Install it, then try again.")
    token, body = secrets.token_urlsafe(18), json.dumps(job).encode()
    state = {"n": 0, "error": None, "last": time.monotonic()}
    done, turn = threading.Event(), threading.Condition()

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *a) -> None:
            pass

        def _send(self, status: int, data: bytes = b"", kind: str = "text/plain") -> None:
            self.send_response(status)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def _path(self) -> tuple[str, dict] | None:
            u = urlparse(self.path)
            head = f"/{token}/"
            return (unquote(u.path[len(head):]), parse_qs(u.query)) if u.path.startswith(head) else None

        def do_GET(self) -> None:
            at = self._path()
            if at is None:
                return self._send(404)
            if at[0] == "job.json":
                return self._send(200, body, "application/json")
            if at[0].startswith("universe/"):
                got = universe.file(at[0][len("universe/"):])
                return self._send(200, got[0].read_bytes(), got[1]) if got else self._send(404)
            if at[0].startswith("motion/kits/"):               # another brand's kit lives outside the app
                got = kits.file(at[0][len("motion/kits/"):])
                if got:
                    return self._send(200, got[0].read_bytes(), got[1])
            f = (paths.UI_DIR / at[0]).resolve()
            if not f.is_relative_to(paths.UI_DIR.resolve()) or not f.is_file() or f.suffix not in TYPES:
                return self._send(404)
            self._send(200, f.read_bytes(), TYPES[f.suffix])

        def do_POST(self) -> None:
            data = self.rfile.read(int(self.headers.get("Content-Length") or 0))
            at = self._path()
            if at is None or done.is_set():
                return self._send(404)
            what, q = at
            if what == "frame":
                try:
                    w, h = int(q["w"][0]), int(q["h"][0])
                    if len(data) != w * h * 4:
                        raise ValueError("a frame of the wrong size")
                    with turn:
                        # The page sends a frame while the one before is still on its way, so on a busy Mac they can land the wrong way round.
                        n = int(q["n"][0]) if "n" in q else state["n"]
                        if not turn.wait_for(lambda: done.is_set() or state["n"] >= n, STALL) or state["n"] != n:
                            raise ValueError("a frame went missing")
                        on_frame({k: v[0] for k, v in q.items()}, w, h, data)
                        state["n"] += 1
                        state["last"] = time.monotonic()
                        turn.notify_all()
                except Exception as e:  # noqa: BLE001  (reported by draw)
                    state["error"] = state["error"] or str(e) or e.__class__.__name__
                    done.set()
                    with turn:
                        turn.notify_all()
                    return self._send(500)
            elif what == "error":
                state["error"] = state["error"] or data.decode("utf-8", "replace")[:1200]
                done.set()
            elif what == "alive":                       # building a street takes a while before there is a frame
                state["last"] = time.monotonic()
            elif what == "notes":
                if notes is not None:
                    notes.extend({"scene": int(x["scene"]), "text": str(x["text"])[:300]} for x in json.loads(data))
            elif what == "done":
                done.set()
            else:
                return self._send(404)
            self._send(204)

    httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    httpd.daemon_threads = True
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    profile = tempfile.mkdtemp(prefix="dgtlize-motion-")
    url = f"http://127.0.0.1:{httpd.server_address[1]}/{token}/motion/render.html"
    log = open(Path(profile) / "browser.log", "wb")
    proc = subprocess.Popen([browser, *_flags(profile), url], stdin=subprocess.DEVNULL, stdout=log, stderr=log)
    try:
        while not done.wait(0.25):
            if proc.poll() is not None and not done.wait(1.0):
                raise RuntimeError(f"The browser stopped before the video was finished ({proc.returncode}).")
            if time.monotonic() - state["last"] > STALL:
                raise RuntimeError("The browser stopped sending frames.")
        if state["error"]:
            raise RuntimeError(state["error"].splitlines()[0][:300])
        return state["n"]
    finally:
        proc.terminate()
        try:
            proc.wait(5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()
        httpd.shutdown()
        httpd.server_close()
        log.close()
        shutil.rmtree(profile, ignore_errors=True)


def bgr(w: int, h: int, data: bytes) -> np.ndarray:
    return cv2.cvtColor(np.frombuffer(data, np.uint8).reshape(h, w, 4), cv2.COLOR_RGBA2BGR)


def sheet(frames: list[np.ndarray], out: Path, cols: int, gap: int = 12) -> Path:
    """Frames of one size on one picture."""
    h, w = frames[0].shape[:2]
    rows = -(-len(frames) // cols)
    page = np.zeros((rows * (h + gap) + gap, cols * (w + gap) + gap, 3), np.uint8) + 34
    for i, f in enumerate(frames):
        y, x = gap + (i // cols) * (h + gap), gap + (i % cols) * (w + gap)
        page[y:y + h, x:x + w] = f
    out.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(out), page)
    return out


def board(project: dict, out: Path, scale: float = 0.3, cols: int = 6, notes: list | None = None) -> Path:
    """One picture with a frame of every scene, drawn once everything in it has landed."""
    got: list[np.ndarray] = []
    draw({"mode": "board", "project": project, "scale": scale}, lambda q, w, h, d: got.append(bgr(w, h, d)), notes)
    return sheet(got, out, min(cols, len(got)))


def library(ids: list[str], out: Path, tone: str = "gold", kit: str = "dgtl", scale: float = 0.22, cols: int = 10) -> Path:
    """The 3D assets on one picture."""
    got: list[np.ndarray] = []
    draw({"mode": "assets", "assets": ids, "tone": tone, "project": {"kit": kit}, "scale": scale},
         lambda q, w, h, d: got.append(bgr(w, h, d)))
    return sheet(got, out, cols)


def pictures(pack: dict, progress: Callable[[int, int], None] | None = None, scale: float = 0.2) -> list[Path]:
    """A small picture of everyone in the cast and every place, beside the pack, for the picker."""
    into, places = universe.folder() / pack["commit"] / "pictures", universe.shelf(pack)
    into.mkdir(exist_ok=True)
    total, out = len(pack["cast"]) + len(places), []

    def take(q: dict, w: int, h: int, data: bytes) -> None:
        f = into / f"{Path(q['id']).name}.jpg"
        cv2.imwrite(str(f), bgr(w, h, data), [cv2.IMWRITE_JPEG_QUALITY, 88])
        out.append(f)
        if progress:
            progress(len(out), total)

    draw({"mode": "universe", "project": {"kit": "dgtl"}, "scale": scale, "cast": list(pack["cast"]),
          "places": [{"id": k, "time": "day" if p["kind"] in ("town", "room", "home") else "dusk"} for k, p in places.items()]}, take)
    return out


def video(project: dict, audio: Path | None, out: Path, scale: float = 1.0,
          progress: Callable[[float], None] | None = None, notes: list | None = None) -> dict:
    """The whole project as an H.264 MP4, with its sound."""
    fps, total = project["fps"], max(1, round(project["length"] * project["fps"]))
    tmp = media.part(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    enc: dict = {"proc": None}
    errors = tempfile.TemporaryFile()

    def start(w: int, h: int) -> subprocess.Popen:
        cmd = [paths.ffmpeg(), "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{w}x{h}", "-r", str(fps), "-i", "pipe:0"]
        if audio:
            cmd += ["-i", str(audio)]
        cmd += ["-map", "0:v:0", *(["-map", "1:a:0", "-c:a", "aac", "-b:a", "256k"] if audio else []),
                "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "16",
                "-profile:v", "high", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
                "-t", f"{total / fps:.4f}", "-movflags", "+faststart", str(tmp)]
        return subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=errors)

    def take(q: dict, w: int, h: int, data: bytes) -> None:
        if enc["proc"] is None:
            enc["proc"] = start(w, h)
        enc["proc"].stdin.write(data)
        if progress:
            progress((int(q["n"]) + 1) / total)

    try:
        n = draw({"mode": "video", "project": project, "scale": scale}, take, notes)
        enc["proc"].stdin.close()
        code = enc["proc"].wait()
        errors.seek(0)
        if code or n != total:
            raise RuntimeError(f"ffmpeg could not finish the video. {errors.read().decode('utf-8', 'replace')[-300:]}")
        os.replace(tmp, out)
    finally:
        p = enc["proc"]
        if p and p.poll() is None:
            p.kill()
            p.wait()
        errors.close()
        Path(tmp).unlink(missing_ok=True)
    return {"video": str(out), "frames": total, "seconds": round(total / fps, 3)}
