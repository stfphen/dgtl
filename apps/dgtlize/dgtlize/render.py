"""The compositor: draws every output frame in numpy and pipes it to ffmpeg.

Output frame j is at exactly j / fps, and the music is muxed from the same start, so
picture and sound share one clock. Each shot is decoded straight from its original's
5 s window, cropped to 9:16 on the way out of ffmpeg and prefetched two shots ahead,
then retimed at the shot's constant rate (slow motion from 50 fps+ sources is real
frames; anything in between blends neighbouring frames).

Every cut is a hard cut and the picture is left as shot: no grade, flashes or
transitions. The only thing drawn on top is the optional waveform overlay in brand gold.
"""

from __future__ import annotations

import math
import subprocess
from pathlib import Path
from typing import Callable

import cv2
import numpy as np

from . import audio as audio_mod
from . import brand, media, paths

class _Reader:
    """One shot's frames, with neighbour blending for retimed playback."""

    def __init__(self, src: dict, src_in: float, seconds: float, w: int, h: int, fps: float):
        cache = src.get("cache")
        if cache and cache.get("size") == [w, h]:
            self.stream = media.ShotStream(cache["path"], src_in, seconds, w, h, fps)
        else:
            self.stream = media.ShotStream(src["path"], src["window_start"] + src_in, seconds, w, h,
                                           fps, media.Probe(**src["probe"]), src["crop_x"], src["crop_y"])
        self.cache: dict[int, np.ndarray] = {}

    def frame(self, k: int) -> np.ndarray:
        k = max(0, k)
        if k in self.cache:
            return self.cache[k]
        f = self.stream.advance_to(k)
        idx = self.stream.index
        self.cache = {i: v for i, v in self.cache.items() if i >= idx - 2}
        self.cache[max(idx, 0)] = f
        return f

    def at(self, pos: float, blend: bool) -> np.ndarray:
        k = int(math.floor(pos))
        frac = pos - k
        a = self.frame(k)
        if blend and 0.2 < frac < 0.8:
            b = self.frame(k + 1)
            if b is not a:
                return cv2.addWeighted(a, 1.0 - frac, b, frac, 0)
        return self.frame(k + 1) if frac >= 0.5 and not blend else a

    def close(self) -> None:
        self.stream.close()


class _Overlay:
    """The waveform overlay in brand gold: mirrored spectrum bars on the music."""

    def __init__(self, samples: np.ndarray, sr: int, fps: float, n: int, w: int, h: int):
        self.samples, self.sr, self.fps = samples, sr, fps
        self.w, self.h = w, h
        self.gold = brand.bgr("gold")
        self.y0, self.y1 = int(h * 0.695), int(h * 0.775)
        self.x0, self.x1 = int(w * 0.11), int(w * 0.89)
        self.thick = max(2, int(round(3 * w / 1080)))
        self.bands = self._spectrum(n)

    def _spectrum(self, n: int) -> np.ndarray:
        nb = 24
        win = np.hanning(2048)
        freqs = np.fft.rfftfreq(2048, 1 / self.sr)
        edges = np.geomspace(45, 9000, nb + 1)
        idx = [(freqs >= a) & (freqs < b) for a, b in zip(edges[:-1], edges[1:])]
        mags = np.zeros((n, nb), np.float32)
        for j in range(n):
            c = int(j / self.fps * self.sr)
            seg = self.samples[max(0, c - 2048):c]
            if seg.size < 2048:
                seg = np.pad(seg, (2048 - seg.size, 0))
            spec = np.abs(np.fft.rfft(seg * win))
            mags[j] = [spec[m].mean() if m.any() else 0 for m in idx]
        db = 20 * np.log10(mags + 1e-6)
        ref = np.percentile(db, 97, axis=0)
        val = np.clip((db - (ref - 38)) / 38, 0, 1)
        out = np.zeros_like(val)
        prev = np.zeros(nb, np.float32)
        for j in range(n):    # instant attack, eased fall
            prev = np.maximum(val[j], prev * 0.82)
            out[j] = prev
        return out

    def draw(self, frame: np.ndarray, j: int) -> None:
        roi = frame[self.y0:self.y1, self.x0:self.x1]
        layer = roi.copy()
        rh, rw = roi.shape[:2]
        vals = self.bands[min(j, self.bands.shape[0] - 1)]
        mirrored = np.r_[vals[::-1], vals]
        slot = rw / mirrored.size
        bw = max(2, int(slot * 0.56))
        for i, v in enumerate(mirrored):
            bh = max(self.thick, int(v * rh))
            x = int(i * slot + (slot - bw) / 2)
            cv2.rectangle(layer, (x, rh - bh), (x + bw, rh - 1), self.gold, -1)
        cv2.addWeighted(layer, 0.88, roi, 0.12, 0, dst=roi)


def render(plan: dict, sources: dict[str, dict], audio_path: str,
           analysis: audio_mod.AudioAnalysis, out: Path, width: int = 1080,
           height: int = 1920, overlay: bool = True, preview: bool = False,
           progress: Callable[[int, int], None] | None = None) -> Path:
    """Render a plan. `analysis` is the song's beat map: unused while the cut has no
    effects, kept so the effects that come back one at a time can key off the music."""
    fps = float(plan["fps"])
    n = int(plan["frames"])
    start, length = float(plan["start"]), float(plan["length"])

    ov = None
    if overlay:
        samples = media.decode_audio(audio_path, 22050, start, length + 0.25)
        ov = _Overlay(samples, 22050, fps, n, width, height)

    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(".part.mp4")
    fade_a = max(0.0, length - 0.35)
    enc = [paths.ffmpeg(), "-y", "-v", "error",
           "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{width}x{height}", "-r", f"{fps}", "-i", "-",
           "-ss", f"{start:.4f}", "-t", f"{length:.4f}", "-i", str(audio_path),
           "-map", "0:v:0", "-map", "1:a:0",
           "-c:v", "libx264", "-preset", "ultrafast" if preview else "veryfast",
           *(["-crf", "26"] if preview else ["-crf", "18", "-maxrate", "18M", "-bufsize", "36M"]),
           "-pix_fmt", "yuv420p",
           "-af", f"afade=t=in:d=0.02,afade=t=out:st={fade_a:.3f}:d=0.35",
           "-c:a", "aac", "-b:a", "192k", "-t", f"{length:.4f}", "-movflags", "+faststart", str(tmp)]
    proc = subprocess.Popen(enc, stdin=subprocess.PIPE, stderr=subprocess.PIPE)

    segs = plan["segments"]
    readers: dict[int, _Reader] = {}

    def step(s: dict) -> float:
        """Source frames advanced per output frame: the shot's constant rate."""
        return float(s["rate"]) * s["shot_fps"] / fps

    def reader(i: int) -> _Reader:
        if i not in readers:
            s = segs[i]
            seconds = (s["f1"] - s["f0"] + 1) * step(s) / s["shot_fps"] + 0.3
            readers[i] = _Reader(sources[s["shot"]], s["src_in"], seconds, width, height, s["shot_fps"])
        return readers[i]

    def shot_frame(i: int, local: int) -> np.ndarray:
        s = segs[i]
        st = step(s)
        # Whole-frame steps (real time, or 0.5x from 60 fps) take real frames. Real slow
        # motion in between blends the two nearest so it doesn't stutter; a slight drift
        # (a slot a few frames longer than the window) just repeats a frame now and then.
        blend = abs(st - round(st)) > 1e-3 and st < 0.9
        return reader(i).at(local * st, blend=blend)

    seg_i = 0
    try:
        for j in range(n):
            while seg_i < len(segs) - 1 and j >= segs[seg_i]["f1"]:
                seg_i += 1
            s = segs[seg_i]
            cut_age = j - s["f0"]
            frame = shot_frame(seg_i, cut_age)
            if cut_age == 0:
                for nxt in (seg_i + 1, seg_i + 2):     # decode the next two shots behind this one
                    if nxt < len(segs):
                        reader(nxt)
                for i in [i for i in readers if i < seg_i]:
                    readers.pop(i).close()
            if ov is not None:
                if not frame.flags.writeable:
                    frame = frame.copy()
                ov.draw(frame, j)
            proc.stdin.write(np.ascontiguousarray(frame).data)
            if progress and (j % 15 == 0 or j == n - 1):
                progress(j + 1, n)
        proc.stdin.close()
        err = proc.stderr.read().decode("utf-8", "replace")
        if proc.wait() != 0:
            raise media.MediaError("Encoding failed: " + err.strip()[-400:])
    except BrokenPipeError:
        err = proc.stderr.read().decode("utf-8", "replace")
        proc.wait()
        raise media.MediaError("The encoder stopped: " + err.strip()[-400:]) from None
    finally:
        for r in readers.values():
            r.close()
        if proc.poll() is None:
            proc.kill()
            proc.wait()
        for pipe in (proc.stdin, proc.stderr):
            try:
                pipe.close()
            except (OSError, ValueError):
                pass
    tmp.replace(out)
    return out


def poster(video: Path, out: Path, at: float = 0.5) -> Path:
    media.run([paths.ffmpeg(), "-y", "-v", "error", "-ss", f"{at:.2f}", "-i", str(video),
               "-frames:v", "1", "-vf", "scale=360:-2", "-q:v", "4", str(out)])
    return out
