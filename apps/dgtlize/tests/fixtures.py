"""Deterministic test media, made on the spot with numpy and ffmpeg. Nothing is downloaded."""

from __future__ import annotations

import subprocess
import wave
from pathlib import Path

import numpy as np

from dgtlize import paths

SR = 44100


def _write_wav(path: Path, y: np.ndarray, sr: int = SR) -> Path:
    y = np.clip(y, -1, 1)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes((y * 32767).astype("<i2").tobytes())
    return path


def drum_loop(path: Path, bpm: float, seconds: float, quiet_bars: int = 0,
              first_beat: float = 0.0, seed: int = 7) -> Path:
    """Kick on 1 and 3, snare on 2 and 4, eighth-note hats. `quiet_bars` bars of hats only
    first, so there is an energy rise (a drop) on the bar after them."""
    rng = np.random.default_rng(seed)
    n = int(seconds * SR)
    y = np.zeros(n, np.float64)
    beat = 60.0 / bpm

    def add(at: float, sig: np.ndarray, gain: float) -> None:
        i = int(round(at * SR))
        if 0 <= i < n:
            j = min(n, i + sig.size)
            y[i:j] += gain * sig[: j - i]

    t = np.arange(int(0.25 * SR)) / SR
    kick = np.sin(2 * np.pi * (50 * t + 70 * (1 - np.exp(-t * 30)) / 30)) * np.exp(-t * 14)
    noise = rng.standard_normal(int(0.2 * SR))
    snare = (0.6 * noise * np.exp(-np.arange(noise.size) / SR * 22)
             + 0.4 * np.sin(2 * np.pi * 190 * np.arange(noise.size) / SR) * np.exp(-np.arange(noise.size) / SR * 30))
    hat_n = rng.standard_normal(int(0.05 * SR))
    hat = np.diff(hat_n, prepend=0) * np.exp(-np.arange(hat_n.size) / SR * 90)

    i = 0
    while first_beat + i * beat < seconds:
        at = first_beat + i * beat
        bar = i // 4
        loud = bar >= quiet_bars
        add(at, hat, 0.15)
        add(at + beat / 2, hat, 0.12)
        if loud:
            if i % 4 in (0, 2):
                add(at, kick, 0.9)
            else:
                add(at, snare, 0.6)
        i += 1
    return _write_wav(path, 0.8 * y / max(np.abs(y).max(), 1e-9))


def _texture(w: int, h: int, seed: int = 3) -> np.ndarray:
    """A smooth, detailed, non-repeating image: optical flow locks onto it cleanly."""
    rng = np.random.default_rng(seed)
    img = np.zeros((h, w, 3), np.float32)
    import cv2
    for scale in (8, 32, 96):
        small = rng.random((max(2, h // scale), max(2, w // scale), 3)).astype(np.float32)
        img += cv2.resize(small, (w, h), interpolation=cv2.INTER_CUBIC) / 3
    return np.clip(img * 255, 0, 255).astype(np.uint8)


def moving_clip(path: Path, motion: str, seconds: float = 4.0, w: int = 640, h: int = 360,
                fps: int = 30, speed: float = 90.0, seed: int = 3) -> Path:
    """A camera move over a still texture: pan-left, pan-right, tilt-up, tilt-down,
    push-in, pull-out or static. `speed` is pixels per second for pans and tilts."""
    import cv2
    big = _texture(w * 3, h * 3, seed)
    cx, cy = big.shape[1] / 2, big.shape[0] / 2
    n = int(seconds * fps)
    cmd = [paths.ffmpeg(), "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "bgr24",
           "-s", f"{w}x{h}", "-r", str(fps), "-i", "-", "-c:v", "libx264", "-preset", "ultrafast",
           "-crf", "18", "-pix_fmt", "yuv420p", str(path)]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for i in range(n):
        t = i / fps
        dx = dy = 0.0
        zoom = 1.0
        if motion == "pan-right":       # camera turns right: the scene slides left
            dx = speed * t
        elif motion == "pan-left":
            dx = -speed * t
        elif motion == "tilt-down":
            dy = speed * t
        elif motion == "tilt-up":
            dy = -speed * t
        elif motion == "push-in":
            zoom = 1.0 + 0.12 * t
        elif motion == "pull-out":
            zoom = 1.5 - 0.12 * t
        m = np.array([[zoom, 0, w / 2 - zoom * (cx + dx)],
                      [0, zoom, h / 2 - zoom * (cy + dy)]], np.float32)
        frame = cv2.warpAffine(big, m, (w, h), flags=cv2.INTER_LINEAR)
        proc.stdin.write(frame.tobytes())
    proc.stdin.close()
    proc.wait()
    return path


def colour_clip(path: Path, colour: str, seconds: float = 3.0, size: str = "1280x720",
                fps: int = 30) -> Path:
    """ffmpeg's moving test pattern with a colour wash, for render smoke tests."""
    subprocess.run([paths.ffmpeg(), "-y", "-v", "error", "-f", "lavfi",
                    "-i", f"testsrc2=size={size}:rate={fps}:duration={seconds}",
                    "-vf", f"colorbalance=rm={0.4 if colour == 'red' else 0}:bm={0.4 if colour == 'blue' else 0}",
                    "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", str(path)],
                   check=True)
    return path
