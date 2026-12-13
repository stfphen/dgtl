"""Every ffmpeg and ffprobe call DGTLize makes.

Sources are only ever read. A clip's derivatives (a 640 px scrub proxy and a filmstrip)
are written to the cache dir; renders decode the chosen window of the original directly.
"""

from __future__ import annotations

import json
import math
import os
import subprocess
import threading
from dataclasses import asdict, dataclass
from fractions import Fraction
from pathlib import Path
from typing import Iterator

import numpy as np

from . import paths

VIDEO_EXTS = {".mp4", ".mov", ".m4v", ".mkv", ".avi", ".webm", ".mts", ".m2ts", ".3gp", ".mxf"}
AUDIO_EXTS = {".mp3", ".wav", ".m4a", ".aac", ".aif", ".aiff", ".flac", ".ogg", ".opus", ".caf"}

OUT_W, OUT_H = 1080, 1920


class MediaError(RuntimeError):
    pass


def run(cmd: list[str], timeout: float | None = None) -> subprocess.CompletedProcess:
    proc = subprocess.run(cmd, capture_output=True, timeout=timeout)
    if proc.returncode != 0:
        tail = proc.stderr.decode("utf-8", "replace").strip().splitlines()[-6:]
        raise MediaError(f"{Path(cmd[0]).name} failed: " + " | ".join(tail))
    return proc


@dataclass
class Probe:
    path: str
    kind: str              # "video" or "audio"
    duration: float
    width: int = 0         # display orientation, after rotation
    height: int = 0
    fps: float = 0.0
    codec: str = ""
    has_audio: bool = False
    sample_rate: int = 0

    def to_dict(self) -> dict:
        return asdict(self)


def _rate(s: str | None) -> float:
    try:
        f = Fraction(s or "0")
        return float(f) if f > 0 else 0.0
    except (ValueError, ZeroDivisionError):
        return 0.0


def probe(path: str | Path) -> Probe:
    path = str(path)
    out = run([paths.ffprobe(), "-v", "error", "-print_format", "json",
               "-show_format", "-show_streams", path], timeout=60).stdout
    info = json.loads(out or b"{}")
    streams = info.get("streams", [])
    fmt = info.get("format", {})
    video = next((s for s in streams if s.get("codec_type") == "video"
                  and not s.get("disposition", {}).get("attached_pic")), None)
    audio = next((s for s in streams if s.get("codec_type") == "audio"), None)

    def dur(s: dict | None) -> float:
        for v in ((s or {}).get("duration"), fmt.get("duration")):
            try:
                if v is not None and float(v) > 0:
                    return float(v)
            except ValueError:
                pass
        return 0.0

    if video:
        w, h = int(video.get("width", 0)), int(video.get("height", 0))
        rot = 0
        for sd in video.get("side_data_list", []) or []:
            if "rotation" in sd:
                rot = int(float(sd["rotation"]))
        rot = rot or int(float((video.get("tags") or {}).get("rotate", 0) or 0))
        if abs(rot) % 180 == 90:
            w, h = h, w
        fps = _rate(video.get("avg_frame_rate")) or _rate(video.get("r_frame_rate"))
        if fps > 240:   # a timebase, not a frame rate
            fps = _rate(video.get("r_frame_rate"))
        return Probe(path, "video", dur(video), w, h, round(fps, 3),
                     video.get("codec_name", ""), audio is not None,
                     int(audio.get("sample_rate", 0)) if audio else 0)
    if audio:
        return Probe(path, "audio", dur(audio), codec=audio.get("codec_name", ""),
                     has_audio=True, sample_rate=int(audio.get("sample_rate", 0)))
    raise MediaError("No video or audio stream in this file.")


def even(n: float) -> int:
    return max(2, int(round(n / 2.0)) * 2)


def fit_long_side(w: int, h: int, long_side: int) -> tuple[int, int]:
    if w >= h:
        return even(long_side), even(long_side * h / max(1, w))
    return even(long_side * w / max(1, h)), even(long_side)


def _decode_args(hw: bool) -> list[str]:
    return ["-hwaccel", "videotoolbox"] if hw else []


def _wants_hw(p: "Probe") -> bool:
    """VideoToolbox decode for HEVC, ProRes and anything over 1080p: a quarter of the CPU
    of software decode at about the same speed. Plain 1080p H.264 decodes faster in
    software, so it stays there."""
    return p.codec in ("hevc", "prores") or max(p.width, p.height) > 1920


def _run_with_fallback(build, p: "Probe", timeout: float | None = None) -> None:
    if _wants_hw(p):
        try:
            run(build(True), timeout=timeout)
            return
        except MediaError:
            pass
    run(build(False), timeout=timeout)


def part(dst: Path) -> Path:
    """A temporary name beside dst that no other process or thread will pick: the
    server warms caches while a job may be building the same file."""
    return dst.with_name(f"{dst.stem}.part-{os.getpid()}-{threading.get_ident()}{dst.suffix}")


def make_proxy(src: str, dst: Path, p: Probe, long_side: int = 640) -> None:
    """A small H.264 copy for the scrubber and for analysis: plays in any WebView."""
    w, h = fit_long_side(p.width, p.height, long_side)
    tmp = part(dst)

    def build(hw: bool) -> list[str]:
        return [paths.ffmpeg(), "-y", "-v", "error", *_decode_args(hw), "-i", src,
                "-vf", f"fps=30,scale={w}:{h}:flags=bilinear,setsar=1",
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "27", "-g", "15",
                "-pix_fmt", "yuv420p", "-an", "-movflags", "+faststart", str(tmp)]

    _run_with_fallback(build, p, timeout=1800)
    tmp.replace(dst)


def make_strip(proxy: Path, dst: Path, duration: float, n: int = 10, height: int = 112) -> None:
    """One JPEG of n evenly spaced frames side by side, for the scrubber's track."""
    rate = n / max(duration, 0.1)
    tmp = part(dst)
    run([paths.ffmpeg(), "-y", "-v", "error", "-i", str(proxy),
         "-vf", f"fps={rate:.6f}:start_time=0,scale=-2:{height},tile={n}x1",
         "-frames:v", "1", "-q:v", "4", "-update", "1", str(tmp)], timeout=300)
    tmp.replace(dst)


def read_frames(path: str | Path, start: float, duration: float, width: int, height: int,
                fps: float, gray: bool = False, vf: str = "") -> Iterator[np.ndarray]:
    """Decode a span as raw frames at a fixed size and rate."""
    pix, ch = ("gray", 1) if gray else ("bgr24", 3)
    chain = f"fps={fps},scale={width}:{height}:flags=area" + (f",{vf}" if vf else "")
    cmd = [paths.ffmpeg(), "-v", "error", "-ss", f"{max(0.0, start):.4f}", "-i", str(path),
           "-t", f"{duration:.4f}", "-vf", chain, "-f", "rawvideo", "-pix_fmt", pix, "-"]
    size = width * height * ch
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=size * 4)
    try:
        while True:
            buf = proc.stdout.read(size)
            if len(buf) < size:
                break
            arr = np.frombuffer(buf, np.uint8)
            yield arr.reshape(height, width) if gray else arr.reshape(height, width, 3)
    finally:
        proc.stdout.close()
        proc.kill()
        proc.wait()


class ShotStream:
    """One shot's frames, decoded straight from the original's window on a background
    thread: scaled to cover the output, cropped to 9:16 at the analysis's crop point,
    at a steady frame rate. Starting it early hides ffmpeg's start-up and seek behind
    the shot that is still on screen. The queue is bounded, so memory stays flat."""

    def __init__(self, path: str | Path, start: float, duration: float, out_w: int,
                 out_h: int, fps: float, src: "Probe | None" = None, cx: float = 0.5,
                 cy: float = 0.5, ahead: int = 12):
        """`src` is the original's probe; leave it out for a window cache, which is
        already cropped, sized and at the shot's rate."""
        import queue

        self.width, self.height = out_w, out_h
        self.size = out_w * out_h * 3
        if src is not None:
            sw, sh, x, y = cover_crop(src.width, src.height, cx, cy, out_w, out_h)
            vf = ["-vf", f"fps={fps},scale={sw}:{sh}:flags=bicubic,crop={out_w}:{out_h}:{x}:{y},setsar=1"]
        else:
            vf = []
        # Software decode: VideoToolbox takes ~0.5 s longer to open, and shots are short.
        cmd = [paths.ffmpeg(), "-v", "error", "-ss", f"{max(0.0, start):.4f}", "-i", str(path),
               "-t", f"{duration:.4f}", *vf, "-f", "rawvideo", "-pix_fmt", "bgr24", "-"]
        self.proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                     bufsize=self.size)
        self.q: "queue.Queue" = queue.Queue(maxsize=ahead)
        self.index = -1
        self.frame: np.ndarray | None = None
        self.ended = False
        self._stop = False
        self.thread = threading.Thread(target=self._pump, daemon=True)
        self.thread.start()

    def _pump(self) -> None:
        try:
            while not self._stop:
                buf = self.proc.stdout.read(self.size)
                if len(buf) < self.size:
                    break
                self.q.put(np.frombuffer(buf, np.uint8).reshape(self.height, self.width, 3))
        except (ValueError, OSError):
            pass
        finally:
            self.q.put(None)

    def advance_to(self, index: int) -> np.ndarray:
        while self.index < index and not self.ended:
            f = self.q.get()
            if f is None:
                self.ended = True
                break
            self.frame = f
            self.index += 1
        if self.frame is None:
            self.frame = np.zeros((self.height, self.width, 3), np.uint8)
        return self.frame

    def close(self) -> None:
        self._stop = True
        self.proc.kill()
        while True:       # unblock the pump if it is waiting on a full queue
            try:
                self.q.get_nowait()
            except Exception:
                break
        try:
            self.proc.stdout.close()
        except OSError:
            pass
        self.proc.wait()


def decode_audio(path: str | Path, sr: int = 22050, start: float = 0.0,
                 duration: float | None = None) -> np.ndarray:
    cmd = [paths.ffmpeg(), "-v", "error"]
    if start > 0:
        cmd += ["-ss", f"{start:.4f}"]
    cmd += ["-i", str(path)]
    if duration:
        cmd += ["-t", f"{duration:.4f}"]
    cmd += ["-vn", "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"]
    out = run(cmd, timeout=600).stdout
    return np.frombuffer(out, np.float32).copy()


def cover_crop(w: int, h: int, cx: float, cy: float, out_w: int = OUT_W,
               out_h: int = OUT_H) -> tuple[int, int, int, int]:
    """Scale a w x h frame to cover out_w x out_h, then place the crop on (cx, cy)."""
    s = max(out_w / max(1, w), out_h / max(1, h))
    sw, sh = max(out_w, even(w * s)), max(out_h, even(h * s))
    x = int(round(min(max(cx * sw - out_w / 2, 0), sw - out_w)))
    y = int(round(min(max(cy * sh - out_h / 2, 0), sh - out_h)))
    return sw, sh, x, y


def make_window_cache(src: str, dst: Path, p: Probe, start: float, duration: float,
                      fps: float, cx: float, cy: float, out_w: int, out_h: int) -> None:
    """Decode a clip's window once into an all-intra MJPEG at the draft size, already
    cropped to 9:16. Every shot cut from it opens instantly at any frame, and every
    variation and vibe reuses it."""
    sw, sh, x, y = cover_crop(p.width, p.height, cx, cy, out_w, out_h)
    tmp = part(dst)

    def build(hw: bool) -> list[str]:
        return [paths.ffmpeg(), "-y", "-v", "error", *_decode_args(hw),
                "-ss", f"{max(0.0, start):.4f}", "-i", src, "-t", f"{duration:.4f}",
                "-vf", f"fps={fps},scale={sw}:{sh}:flags=bicubic,crop={out_w}:{out_h}:{x}:{y},setsar=1",
                "-c:v", "mjpeg", "-q:v", "3", "-pix_fmt", "yuvj420p", "-an", str(tmp)]

    _run_with_fallback(build, p, timeout=600)
    tmp.replace(dst)


def frame_count(path: str | Path) -> int:
    out = run([paths.ffprobe(), "-v", "error", "-select_streams", "v:0", "-count_packets",
               "-show_entries", "stream=nb_read_packets", "-of", "csv=p=0", str(path)]).stdout
    try:
        return int(out.decode().strip().split(",")[0])
    except ValueError:
        return 0


def ceil_frames(seconds: float, fps: float) -> int:
    return int(math.ceil(seconds * fps - 1e-6))
