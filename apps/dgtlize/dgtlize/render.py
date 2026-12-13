"""The compositor: draws every output frame in numpy and pipes it to ffmpeg.

Output frame j is at exactly j / fps, and the music is muxed from the same start, so
picture and sound share one clock. Each shot is decoded straight from its original's
5 s window, cropped to 9:16 on the way out of ffmpeg and prefetched two shots ahead,
then retimed through the shot's rate curve (velocity ramps blend neighbouring frames
for smoother slow motion). Every reaction is driven by the music at that frame:

    bass envelope   -> zoom pulse                hit envelope -> flashes, glitch slices
    high envelope   -> RGB split                 level        -> bloom and overlay size
    beat and cut    -> punch-ins, shake, flashes on the drop and the loud downbeats

then the vibe's grade, vignette, grain and the optional waveform overlay in brand gold.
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
from .director import rate_at
from .vibes import Vibe

BIG = 10_000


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


def _grade_lut(g: dict) -> np.ndarray:
    x = np.linspace(0, 1, 256)
    c = g.get("lift", 0.0) + (1 - g.get("lift", 0.0)) * x
    c = 0.5 + (c - 0.5) * g.get("contrast", 1.0)
    c = np.clip(c, 0, 1)
    w = g.get("warmth", 0.0)
    mid = c * (1 - c) * 2
    r = np.clip(c + w * 0.6 * mid + w * 0.08 * c, 0, 1)
    b = np.clip(c - w * 0.6 * mid + w * 0.25 * (1 - c) ** 2, 0, 1)
    lut = np.stack([b, c, r], axis=1)          # BGR
    return (lut * 255).round().astype(np.uint8).reshape(256, 1, 3)


def _vignette(w: int, h: int, amount: float, scanlines: float) -> np.ndarray:
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    r = np.hypot((xs - w / 2) / (w / 2), (ys - h / 2) / (h / 2)) / math.sqrt(2)
    m = 1 - amount * np.clip(r, 0, 1) ** 2.2 * 1.6
    if scanlines:
        m[(np.arange(h) % 4) < 2, :] *= 1 - scanlines
    m = np.clip(m, 0, 1)
    return np.repeat((m * 255).astype(np.uint8)[:, :, None], 3, axis=2)


def _grain(w: int, h: int, amount: float, rng: np.random.Generator, n: int = 5):
    out = []
    for _ in range(n):
        small = rng.normal(0, amount, (h // 2, w // 2)).astype(np.float32)
        g = cv2.resize(small, (w, h), interpolation=cv2.INTER_NEAREST)
        pos = np.clip(g, 0, 255).astype(np.uint8)
        neg = np.clip(-g, 0, 255).astype(np.uint8)
        out.append((np.repeat(pos[:, :, None], 3, 2), np.repeat(neg[:, :, None], 3, 2)))
    return out


class _Overlay:
    """The waveform overlay in brand gold: spectrum bars, a breathing line or a scope."""

    def __init__(self, style: str, samples: np.ndarray, sr: int, fps: float, n: int, w: int, h: int,
                 level: np.ndarray):
        self.style, self.samples, self.sr, self.fps = style, samples, sr, fps
        self.w, self.h = w, h
        self.gold = brand.bgr("gold")
        self.y0, self.y1 = int(h * 0.695), int(h * 0.775)
        self.x0, self.x1 = int(w * 0.11), int(w * 0.89)
        self.level = level
        self.thick = max(2, int(round(3 * w / 1080)))
        if style == "bars":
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

    def draw(self, frame: np.ndarray, j: int, hit: float) -> None:
        roi = frame[self.y0:self.y1, self.x0:self.x1]
        layer = roi.copy()
        rh, rw = roi.shape[:2]
        if self.style == "bars":
            vals = self.bands[min(j, self.bands.shape[0] - 1)]
            mirrored = np.r_[vals[::-1], vals]
            n = mirrored.size
            slot = rw / n
            bw = max(2, int(slot * 0.56))
            for i, v in enumerate(mirrored):
                bh = max(self.thick, int(v * rh))
                x = int(i * slot + (slot - bw) / 2)
                cv2.rectangle(layer, (x, rh - bh), (x + bw, rh - 1), self.gold, -1)
            cv2.addWeighted(layer, 0.88, roi, 0.12, 0, dst=roi)
            return
        c = int(j / self.fps * self.sr)
        span = 1400 if self.style == "line" else 900
        seg = self.samples[max(0, c - span):c]
        if seg.size < span:
            seg = np.pad(seg, (span - seg.size, 0))
        pts = 160
        seg = seg[: span - span % pts].reshape(pts, -1)
        wave = seg[np.arange(pts), np.abs(seg).argmax(axis=1)]
        if self.style == "line":
            wave = np.convolve(wave, np.ones(5) / 5, "same")
        peak = max(float(np.abs(wave).max()), 1e-3)
        lvl = float(self.level[min(j, self.level.size - 1)])
        amp = (0.25 + 0.75 * lvl) * (rh / 2 - self.thick) / peak
        xs = np.linspace(0, rw - 1, pts)
        ys = rh / 2 - wave * amp
        poly = np.stack([xs, ys], 1).astype(np.int32).reshape(-1, 1, 2)
        if self.style == "scope":
            off = int(round(6 * self.w / 1080 * (0.5 + hit)))
            cv2.polylines(layer, [poly + np.array([off, 0])], False, (235, 235, 235), 1, cv2.LINE_AA)
            cv2.polylines(layer, [poly], False, self.gold, self.thick, cv2.LINE_AA)
            cv2.addWeighted(layer, 0.85, roi, 0.15, 0, dst=roi)
        else:
            cv2.polylines(layer, [poly], False, self.gold, self.thick, cv2.LINE_AA)
            cv2.addWeighted(layer, 0.78, roi, 0.22, 0, dst=roi)


def render(plan: dict, sources: dict[str, dict], audio_path: str,
           analysis: audio_mod.AudioAnalysis, vibe: Vibe, out: Path, width: int = 1080,
           height: int = 1920, overlay: bool = True, preview: bool = False,
           progress: Callable[[int, int], None] | None = None) -> Path:
    fps = float(plan["fps"])
    n = int(plan["frames"])
    start, length = float(plan["start"]), float(plan["length"])
    k = width / 1080.0
    fx, grade = vibe.fx, vibe.grade
    rng = np.random.default_rng(int(plan["seed"]) * 7 + 1)

    env = audio_mod.envelopes(analysis, start, length, fps)
    for key in env:
        if env[key].size < n:
            env[key] = np.pad(env[key], (0, n - env[key].size), mode="edge")
    bass, hit, high, level = env["bass"], env["hit"], env["high"], env["level"]

    def ages(marks: list[int]) -> np.ndarray:
        a = np.full(n, BIG, np.int32)
        for m in sorted(marks):
            if 0 <= m < n:
                a[m:] = np.arange(n - m)
        return a

    down_age = ages(plan.get("downbeats", []))
    drop_age = ages([plan["drop"]] if plan.get("drop") is not None else [])

    lut = _grade_lut(grade)
    vig = _vignette(width, height, grade.get("vignette", 0.0), grade.get("scanlines", 0.0))
    grains = _grain(width, height, fx.get("grain", 0.0) * k, rng) if fx.get("grain") else []
    sat = grade.get("saturation", 1.0)
    luma_w = np.array([0.114, 0.587, 0.299])          # BGR
    sat_m = (sat * np.eye(3) + (1 - sat) * np.tile(luma_w, (3, 1))).astype(np.float32)
    ov = None
    if overlay:
        samples = media.decode_audio(audio_path, 22050, start, length + 0.25)
        ov = _Overlay(vibe.visualizer, samples, 22050, fps, n, width, height, level)

    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(".part.mp4")
    fade_a = max(0.0, length - 0.35)
    enc = [paths.ffmpeg(), "-y", "-v", "error",
           "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{width}x{height}", "-r", f"{fps}", "-i", "-",
           "-ss", f"{start:.4f}", "-t", f"{length:.4f}", "-i", str(audio_path),
           "-map", "0:v:0", "-map", "1:a:0",
           "-c:v", "libx264", "-preset", "ultrafast" if preview else "veryfast",
           # Capped so grain can't balloon the file: the apps re-encode anything over ~20 Mb/s.
           *(["-crf", "26"] if preview else ["-crf", "19", "-maxrate", "18M", "-bufsize", "36M"]),
           "-pix_fmt", "yuv420p",
           "-af", f"afade=t=in:d=0.02,afade=t=out:st={fade_a:.3f}:d=0.35",
           "-c:a", "aac", "-b:a", "192k", "-t", f"{length:.4f}", "-movflags", "+faststart", str(tmp)]
    proc = subprocess.Popen(enc, stdin=subprocess.PIPE, stderr=subprocess.PIPE)

    segs = plan["segments"]
    readers: dict[int, _Reader] = {}
    maps: dict[int, np.ndarray] = {}

    def src_positions(s: dict) -> np.ndarray:
        """Mezzanine frame position for each local frame of a shot (and its tail)."""
        count = s["f1"] - s["f0"]
        total = count + s.get("tail", 0) + 1
        p = np.minimum(np.arange(total) / max(count, 1), 1.0)
        rates = np.array([rate_at(s["mode"], s["shot_fps"], q, s.get("rate_scale", 1.0)) for q in p])
        t = np.r_[0.0, np.cumsum(rates[:-1])] / fps
        return t * s["shot_fps"]

    def reader(i: int) -> _Reader:
        if i not in readers:
            s = segs[i]
            src = sources[s["shot"]]
            pos = maps.setdefault(i, src_positions(s))
            seconds = pos[-1] / s["shot_fps"] + 0.3
            readers[i] = _Reader(src, s["src_in"], seconds, width, height, s["shot_fps"])
        return readers[i]

    def shot_frame(i: int, local: int) -> np.ndarray:
        s = segs[i]
        pos = maps.setdefault(i, src_positions(s))
        local = min(local, pos.size - 1)
        slow = s["mode"] in ("velocity", "slow") or s.get("rate_scale", 1.0) < 0.95
        return reader(i).at(float(pos[local]), blend=slow)

    prev_out: np.ndarray | None = None
    last_of_prev: np.ndarray | None = None
    seg_i = 0
    try:
        for j in range(n):
            while seg_i < len(segs) - 1 and j >= segs[seg_i]["f1"]:
                seg_i += 1
            s = segs[seg_i]
            cut_age = j - s["f0"]
            frame = shot_frame(seg_i, cut_age)
            if cut_age == 0:
                # Start decoding the next two shots now, behind this one.
                for nxt in (seg_i + 1, seg_i + 2):
                    if nxt < len(segs):
                        reader(nxt)

            if s["transition"] == "dissolve" and seg_i > 0 and cut_age < segs[seg_i - 1].get("tail", 0):
                p = segs[seg_i - 1]
                tail_local = (p["f1"] - p["f0"]) + cut_age
                prev_frame = shot_frame(seg_i - 1, tail_local)
                a = (cut_age + 1) / (p["tail"] + 1)
                a = a * a * (3 - 2 * a)
                frame = cv2.addWeighted(prev_frame, 1 - a, frame, a, 0)
            elif cut_age == 0 and seg_i > 0 and prev_out is not None:
                last_of_prev = prev_out

            # Close shots that are finished (keeping the one a dissolve still needs).
            for i in [i for i in readers if i < seg_i - 1 or (i == seg_i - 1 and cut_age >= segs[i].get("tail", 0))]:
                readers.pop(i).close()

            # Geometry: bass pulse, punch-in on the cut, slow push, shake on the drop.
            scale = 1.0 + fx.get("pulse", 0) * float(bass[j])
            scale += fx.get("punch", 0) * math.exp(-cut_age / 3.5)
            if fx.get("drift"):
                scale += fx["drift"] * min(1.0, cut_age / max(s["f1"] - s["f0"], 1))
            shake = fx.get("shake", 0) * k * (math.exp(-drop_age[j] / 7.0)
                                              + (0.35 * float(hit[j]) ** 2 if vibe.key == "hype" else 0))
            dx = dy = 0.0
            if shake > 0.5:
                dx, dy = rng.normal(0, shake), rng.normal(0, shake)
                scale = max(scale, 1 + 2.2 * shake / min(width, height))
            if abs(scale - 1) > 1e-3 or dx or dy:
                m = np.array([[scale, 0, (1 - scale) * width / 2 + dx],
                              [0, scale, (1 - scale) * height / 2 + dy]], np.float32)
                frame = cv2.warpAffine(frame, m, (width, height), flags=cv2.INTER_LINEAR,
                                       borderMode=cv2.BORDER_REFLECT)
            elif not frame.flags.writeable:
                frame = frame.copy()

            # Glitch: torn slices on the cut and on hard hits, pulling in the last shot.
            glitchy = fx.get("glitch", 0) and ((s["transition"] == "glitch" and cut_age < 4)
                                               or (hit[j] > 0.8 and rng.random() < 0.45))
            if glitchy:
                for _ in range(int(rng.integers(3, 8))):
                    bh = int(height * rng.uniform(0.015, 0.11))
                    y0 = int(rng.integers(0, height - bh))
                    off = int(rng.integers(-1, 2) * width * rng.uniform(0.03, 0.18))
                    band = frame[y0:y0 + bh]
                    if last_of_prev is not None and cut_age < 4 and rng.random() < 0.5:
                        band = last_of_prev[y0:y0 + bh]
                    band = np.roll(band, off, axis=1)
                    if rng.random() < 0.35:
                        band = band[:, :, [2, 0, 1]]
                    frame[y0:y0 + bh] = band

            # Grade.
            frame = cv2.LUT(frame, lut)
            if abs(sat - 1) > 0.02:
                frame = cv2.transform(frame, sat_m)

            # Bloom on the downbeats (Cinematic).
            if fx.get("bloom"):
                b = fx["bloom"] * (0.6 * math.exp(-down_age[j] / 6.0) + 0.25 * float(level[j]))
                if b > 0.02:
                    small = cv2.resize(frame, (width // 8, height // 8), interpolation=cv2.INTER_AREA)
                    small = cv2.GaussianBlur(small, (0, 0), 3)
                    up = cv2.resize(small, (width, height), interpolation=cv2.INTER_LINEAR)
                    frame = cv2.addWeighted(frame, 1.0, up, b, 0)

            # Flash: full on the drop, softer on loud downbeat cuts.
            if fx.get("flash"):
                a = math.exp(-drop_age[j] / 4.0)
                if s["downbeat"] and s["energy"] > 0.65 and not s["stutter"]:
                    a = max(a, 0.45 * math.exp(-cut_age / 2.5))
                a *= fx["flash"]
                if a > 0.02:
                    frame = cv2.convertScaleAbs(frame, alpha=1 - a, beta=255 * a)

            # RGB split on the highs.
            d = fx.get("rgb", 0) * k * float(high[j])
            if s["transition"] == "glitch":
                d += 12 * k * math.exp(-cut_age / 2.0)
            d = int(round(d))
            if 1 <= d < width // 4:
                split = frame.copy()
                split[:, :-d, 0] = frame[:, d:, 0]
                split[:, d:, 2] = frame[:, :-d, 2]
                frame = split

            # Echo trails on the bass (Glitch).
            if fx.get("echo") and prev_out is not None and bass[j] > 0.25:
                frame = cv2.max(frame, cv2.convertScaleAbs(prev_out, alpha=fx["echo"] * float(bass[j]) * 0.85))

            if grade.get("vignette") or grade.get("scanlines"):
                frame = cv2.multiply(frame, vig, scale=1 / 255.0)
            if grains:
                gp, gn = grains[j % len(grains)]
                frame = cv2.subtract(cv2.add(frame, gp), gn)

            if ov is not None:
                ov.draw(frame, j, float(hit[j]))

            fi, fo = fx.get("fade_in", 0), fx.get("fade_out", 0)
            if fi and j < fi:
                frame = cv2.convertScaleAbs(frame, alpha=(j + 1) / (fi + 1))
            if fo and j >= n - fo:
                frame = cv2.convertScaleAbs(frame, alpha=(n - j) / (fo + 1))

            prev_out = frame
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
