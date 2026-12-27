"""The sound of a motion video: the voice, music that ducks under it, and small effects on the cuts.

The effects are synthesised here from the storyboard: a soft sweep where a transition moves, a low
tap where a figure or keyword lands, a tick for each item of a list. The mix is measured and brought
to the kit's loudness (−14 LUFS, −1 dBTP for DGTL), so every video from the kit plays at one level.
"""

from __future__ import annotations

import hashlib
import json
import math
import re
import subprocess
import wave
from pathlib import Path

import numpy as np

from .. import media, paths
from . import project as P

SR = 48000
MIXER = 5            # bump when the mix changes, so cached ones are made again


def _db(x: float) -> float:
    return 10 ** (x / 20)


def decode(path: str, start: float, length: float) -> np.ndarray:
    """Stereo float32, exactly length long, silent past the end of the file."""
    cmd = [paths.ffmpeg(), "-v", "error", "-ss", f"{start:.4f}", "-i", str(path), "-t", f"{length:.4f}", "-vn",
           "-ac", "2", "-ar", str(SR), "-f", "f32le", "pipe:1"]
    r = subprocess.run(cmd, capture_output=True, timeout=300)
    if r.returncode:
        raise P.MotionError(f"Could not read {Path(path).name}.")
    x = np.frombuffer(r.stdout, np.float32).reshape(-1, 2)
    n = round(length * SR)
    out = np.zeros((n, 2), np.float32)
    out[:min(n, len(x))] = x[:n]
    return out


def level(x: np.ndarray) -> float:
    """Loudness in dB of the parts that aren't silence. Rough, and enough to set one track against another."""
    n = SR // 10
    if x.size == 0 or len(x) < n:
        return -80.0
    p = (x[:len(x) // n * n].reshape(-1, n, x.shape[1]) ** 2).mean(axis=(1, 2))
    loud = p[p > max(p.max() * 1e-3, 1e-9)]
    return 10 * math.log10(float(loud.mean())) if loud.size else -80.0


def envelope(x: np.ndarray, attack: float = 0.03, release: float = 0.35) -> np.ndarray:
    """0 to 1, how much someone is talking, for ducking. Works on 5 ms steps."""
    n = SR // 200
    p = np.sqrt((x[:len(x) // n * n].reshape(-1, n, 2) ** 2).mean(axis=(1, 2)))
    gate = (p > max(1e-4, float(np.percentile(p, 95)) * 0.12)).astype(np.float32)
    out, v = np.empty_like(gate), 0.0
    up, down = 1 - math.exp(-0.005 / attack), 1 - math.exp(-0.005 / release)
    for i, g in enumerate(gate):
        v += (g - v) * (up if g > v else down)
        out[i] = v
    return np.interp(np.arange(len(x)) / n, np.arange(len(out)), out).astype(np.float32)


# -- effects ----------------------------------------------------------------------------------------------


def _noise(n: int, seed: int) -> np.ndarray:
    return np.random.default_rng(seed).standard_normal(n).astype(np.float32)


def _band(x: np.ndarray, centre: np.ndarray, q: float) -> np.ndarray:
    """A band-pass whose centre moves: overlapping windows, each filtered in the frequency domain."""
    size, hop = 2048, 512
    win, f = np.hanning(size).astype(np.float32), np.fft.rfftfreq(size, 1 / SR)
    pad = np.concatenate([np.zeros(size, np.float32), x, np.zeros(size, np.float32)])
    out = np.zeros_like(pad)
    for i in range(0, len(pad) - size, hop):
        c = centre[min(len(centre) - 1, max(0, i - size // 2))]
        shape = np.exp(-0.5 * (np.log2(np.maximum(f, 1) / c) * q) ** 2)
        out[i:i + size] += np.fft.irfft(np.fft.rfft(pad[i:i + size] * win) * shape, size).astype(np.float32) * win
    return out[size:size + len(x)]


def sweep(seed: int, length: float = 0.7, lo: float = 280, hi: float = 2600) -> np.ndarray:
    n = round(length * SR)
    t = np.linspace(0, 1, n, dtype=np.float32)
    centre = lo * (hi / lo) ** np.sin(np.pi * np.clip(t * 1.05, 0, 1) * 0.62)
    x = _band(_noise(n, seed), centre, 1.5) * np.clip(np.sin(np.pi * t), 0, 1) ** 1.6
    pan = 0.5 + 0.28 * np.sin(np.pi * (t - 0.5))
    y = np.stack([x * np.sqrt(1 - pan), x * np.sqrt(pan)], 1)
    return y / (np.abs(y).max() or 1)


def tap(length: float = 0.55) -> np.ndarray:
    """A low, round hit: a falling sine with a soft click."""
    n = round(length * SR)
    t = np.arange(n, dtype=np.float32) / SR
    f = 48 + 62 * np.exp(-t * 26)
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 8.5)
    x[:round(0.004 * SR)] *= np.linspace(0, 1, round(0.004 * SR))
    click = _band(_noise(n, 7), np.full(n, 1700.0), 2.0) * np.exp(-t * 190) * 0.4
    y = (x + click).astype(np.float32)
    return np.stack([y, y], 1) / (np.abs(y).max() or 1)


def tick(pitch: float = 1.0) -> np.ndarray:
    n = round(0.09 * SR)
    t = np.arange(n, dtype=np.float32) / SR
    y = (np.sin(2 * np.pi * 1320 * pitch * t) * np.exp(-t * 95) + 0.4 * np.sin(2 * np.pi * 2640 * pitch * t) * np.exp(-t * 150)).astype(np.float32)
    y[:48] *= np.linspace(0, 1, 48)
    return np.stack([y, y], 1) / (np.abs(y).max() or 1)


def _said_at(p: dict, i: int, value) -> float | None:
    """When a scene's figure is spoken, from the start of the video."""
    want = {str(value), f"{value:,}" if isinstance(value, int) else str(value)}
    a, b = p["scenes"][i]["at"], P.end_of(p, i)
    for w in p["words"]:
        if a - 0.12 <= w["t"] < b and re.sub(r"[^\d.,]", "", w["w"]).strip(".,") in want:
            return w["t"]
    return None


def cues(p: dict) -> list[dict]:
    """Which effect plays when: [{t, fx, gain}], in the storyboard's own order."""
    out = []
    for i, s in enumerate(p["scenes"]):
        at, dur = s["at"], P.end_of(p, i) - s["at"]
        if i and s["in"] != "cut":
            out.append({"t": max(0.0, at - 0.12), "fx": "sweep", "gain": 0.0, "seed": i})
        if s["type"] in ("number", "gauge", "dots") or s["type"] == "formula":
            v = s.get("result", {}).get("value") if s["type"] == "formula" else s.get("lit") if s["type"] == "dots" else s.get("value")
            t = _said_at(p, i, v)
            out.append({"t": t if t is not None else at + min(0.35, dur * 0.3), "fx": "tap", "gain": 0.0})
        elif s["type"] == "keyword":
            out.append({"t": at, "fx": "tap", "gain": -4.0})
        elif s["type"] in ("bars", "steps", "compare"):
            m = P.kit(p["kit"])["motion"]                   # the same rule as cueItems in ui/motion/timing.js
            step = max(0.0, dur - min(m["holdMin"], dur * 0.45)) / len(s["items"])
            if not any(at - 0.12 <= w["t"] < at + dur - 0.02 for w in p["words"]):
                step = min(step, m["step"])
            for j, it in enumerate(s["items"]):
                t = _said_at(p, i, it["value"]) if "value" in it else None
                out.append({"t": at + it["at"] if "at" in it else t if t is not None else at + step * j, "fx": "tick", "gain": -5.0, "pitch": 1 + 0.06 * j})
        elif s["type"] == "end":
            out.append({"t": at, "fx": "tap", "gain": -2.0})
    return out


def _effects(p: dict, n: int) -> np.ndarray:
    bed = np.zeros((n, 2), np.float32)
    for c in cues(p):
        y = sweep(c["seed"]) if c["fx"] == "sweep" else tap() if c["fx"] == "tap" else tick(c.get("pitch", 1.0))
        a = round(c["t"] * SR)
        if a >= n:
            continue
        y = y[:n - a] * _db(c["gain"])
        bed[a:a + len(y)] += y
    return bed


# -- the mix ----------------------------------------------------------------------------------------------------


def key(p: dict) -> str:
    """The same key means the same sound."""
    def track(t):
        if not t:
            return None
        f = Path(t["path"])
        return {**t, "stat": [f.stat().st_size, int(f.stat().st_mtime)] if f.is_file() else None}
    scenes = [{k: s.get(k) for k in ("at", "in", "type", "value", "lit", "items", "result")} for s in p["scenes"]]
    raw = json.dumps([MIXER, p["length"], p["kit"], p["sound"], track(p["voice"]), track(p["music"]), scenes, p["words"]], sort_keys=True)
    return hashlib.sha1(raw.encode()).hexdigest()[:16]


def mix(p: dict) -> np.ndarray:
    spec, n = P.kit(p["kit"])["sound"], round(p["length"] * SR)
    bus, voice = np.zeros((n, 2), np.float32), None
    if p["voice"]:
        v = p["voice"]
        span = p["length"] if v.get("end") is None else min(p["length"], v["end"] - v["start"])
        voice = np.zeros((n, 2), np.float32)
        x = decode(v["path"], v["start"], span)
        fade = min(len(x), round(0.04 * SR))
        if fade:
            x[-fade:] *= np.linspace(1, 0, fade)[:, None]
        x *= _db(-20 - level(x))
        voice[:len(x)] = x[:n]
        bus += voice
    if p["music"]:
        m = p["music"]
        have = max(0.1, (m.get("end") or media.probe(m["path"]).duration) - m["start"])
        one = decode(m["path"], m["start"], min(have, p["length"] + 0.5))
        join = min(round(0.4 * SR), len(one) // 4)
        x = one
        while len(x) < n:                                   # a short bed goes round again, crossfaded
            ramp = np.linspace(0, 1, join, dtype=np.float32)[:, None]
            x = np.concatenate([x[:-join], x[-join:] * np.sqrt(1 - ramp) + one[:join] * np.sqrt(ramp), one[join:]])
        x = x[:n] * _db(-20 - level(one))
        if voice is not None:
            under = p["sound"]["music"] if p["sound"]["music"] is not None else spec["music"]
            duck = spec["duck"] if p["sound"]["duck"] else 0
            x = x * _db(under - spec["duck"] * 0.6) * (10 ** (duck * envelope(voice) / 20))[:, None]
        tail = min(n, round(1.1 * SR))
        x[-tail:] *= np.linspace(1, 0, tail, dtype=np.float32)[:, None] ** 1.5
        bus += x
    if p["sound"]["fx"]:
        bus += _effects(p, n) * _db(-20 + spec["fx"] + 14)
    return bus


def write(x: np.ndarray, out: Path) -> Path:
    with wave.open(str(out), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype("<i2").tobytes())
    return out


def loudness(path: Path) -> dict:
    """{i, tp}: integrated LUFS and true peak, measured by ffmpeg."""
    r = subprocess.run([paths.ffmpeg(), "-hide_banner", "-nostats", "-i", str(path), "-af", "ebur128=peak=true", "-f", "null", "-"],
                       capture_output=True, text=True, timeout=300).stderr
    tail = r[r.rfind("Summary:"):]
    i, tp = re.search(r"I:\s+(-?[\d.]+|-inf) LUFS", tail), re.search(r"Peak:\s+(-?[\d.]+|-inf) dBFS", tail)
    return {"i": max(-70.0, float(i.group(1))) if i else -70.0, "tp": float(tp.group(1)) if tp else -70.0}


def master(p: dict, out: Path) -> Path | None:
    """The finished track as a WAV, or None for a silent project."""
    if not (p["voice"] or p["music"] or p["sound"]["fx"]):
        return None
    if out.is_file():
        return out
    spec = P.kit(p["kit"])["sound"]
    out.parent.mkdir(parents=True, exist_ok=True)
    raw, tmp = media.part(out.with_suffix(".raw.wav")), media.part(out)
    try:
        x = mix(p)
        peak = float(np.abs(x).max()) if x.size else 0.0
        head = min(1.0, 0.98 / peak) if peak else 1.0
        write(x * head, raw)
        gain = 0.0
        for _ in range(6):                                   # the limiter takes some level back; ask again for what it took
            now = loudness(raw)["i"] if not gain else loudness(tmp)["i"]
            if now < -65:
                break
            step = spec["loudness"] - now
            if gain and abs(step) < 0.25:
                break
            gain += step
            af = f"volume={gain:.2f}dB,aresample=192000,alimiter=limit={_db(spec['peak'] - 0.3):.4f}:attack=4:release=60:level=disabled,aresample={SR}"
            subprocess.run([paths.ffmpeg(), "-y", "-v", "error", "-i", str(raw), "-af", af, "-c:a", "pcm_s16le", str(tmp)], check=True, timeout=300)
        (tmp if tmp.is_file() else raw).replace(out)
    finally:
        raw.unlink(missing_ok=True)
        tmp.unlink(missing_ok=True)
    return out


def track(p: dict) -> Path | None:
    """The project's mastered sound, kept beside it until something about it changes."""
    d = P.folder(p["id"])
    out = d / f"sound-{key(p)}.wav"
    made = master(p, out)
    for old in d.glob("sound-*.wav"):
        if old != out and ".part-" not in old.name:
            old.unlink(missing_ok=True)
    return made


def peaks(path: Path, bins: int = 1200) -> list[float]:
    x = np.abs(media.decode_audio(path, 8000))
    per = max(1, x.size // bins)
    v = x[:x.size // per * per].reshape(-1, per).max(axis=1)
    top = float(v.max()) if v.size else 1.0
    return [round(float(a) / (top or 1.0), 3) for a in v]
