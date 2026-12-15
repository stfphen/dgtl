"""The song's sound: Sample Forge's post controls, run by ffmpeg.

Sample Forge (a separate local app) shapes its loops with post controls. DGTLize offers the
seven that mean something on a finished song, with Sample Forge's names, ranges and formulas
(its lib/engine/graph.js `buildMaster` and dsp.js), so a setting means the same in both apps:

    pitch   -12..12 semitones, varispeed like a record: the tempo moves with it
    tone    -1..1, darker to brighter: a low cut, two shelves, and a low-pass below 0
    space   0..1, reverb: a send through a seeded, decaying-noise impulse
    echo    0..1, a stereo feedback echo on the beat (3/4 of a beat left, 1/2 right)
    drive   0..1, tanh saturation
    crush   0..1, bit-crush blended in
    width   0..2, stereo width (1 = as recorded)

Sample Forge's chop and reverse drive its own sequencer, so they have no meaning here.

The song is processed once per setting into a WAV in the cache, and every stage uses that
one file: the beat map, the cut, the mux and the timelines, so a cut can't drift off the
beat. Pitch and looping move the beats, so the song's beat map is retimed to match rather
than detected again: the grid the cut was planned on is the grid that plays.
"""

from __future__ import annotations

import hashlib
import json
import math
from dataclasses import replace
from pathlib import Path

import numpy as np

from . import media, paths
from .audio import AudioAnalysis

VERSION = 1            # bump when a formula changes, so cached songs are made again
SR = 44100
LIMITS = {"pitch": (-12.0, 12.0), "tone": (-1.0, 1.0), "space": (0.0, 1.0), "echo": (0.0, 1.0),
          "drive": (0.0, 1.0), "crush": (0.0, 1.0), "width": (0.0, 2.0)}
NEUTRAL = {"pitch": 0.0, "tone": 0.0, "space": 0.0, "echo": 0.0, "drive": 0.0, "crush": 0.0, "width": 1.0}

# Sample Forge picks these per mood; DGTLize fixes one room and one echo.
REVERB = {"size": 2.2, "damp": 0.5, "predelay": 0.02, "seed": 1}
ECHO = {"beats": (0.75, 0.5), "feedback": 0.35, "tone": 3500.0}


def sanitize(value) -> dict:
    """Every control, clamped to its range. Unknown keys and non-numbers are ignored."""
    out = dict(NEUTRAL)
    if not isinstance(value, dict):
        return out
    for k, (lo, hi) in LIMITS.items():
        v = value.get(k)
        if v is None or v == "" or isinstance(v, bool):
            continue
        try:
            n = float(v)
        except (TypeError, ValueError):
            continue
        if math.isfinite(n):
            out[k] = round(min(hi, max(lo, n)), 3)
    return out


def is_neutral(s: dict) -> bool:
    return sanitize(s) == NEUTRAL


def rate(s: dict) -> float:
    """Playback speed of the song: +12 semitones plays it twice as fast."""
    return 2.0 ** (sanitize(s)["pitch"] / 12.0)


def cache_key(s: dict, loops: int) -> str:
    raw = json.dumps([VERSION, sanitize(s), int(loops)], sort_keys=True)
    return hashlib.sha1(raw.encode()).hexdigest()[:12]


# -- the beat map, moved with the sound ----------------------------------------------

def on_grid(a: AudioAnalysis, tempo: float, beats: int | None = None) -> AudioAnalysis:
    """An exact grid for a loop whose tempo is known (a Sample Forge export starts on beat
    one at 0 s). Of the recipe tempo, half and double, the one nearest what was heard is
    used: the beat tracker hears a 60 BPM loop of eighth notes at about 120."""
    if not tempo or tempo <= 0:
        return a
    heard = a.bpm if a.bpm > 0 else tempo
    bpm = min((tempo * m for m in (0.5, 1.0, 2.0)), key=lambda t: abs(math.log(t / heard)))
    step = 60.0 / bpm
    grid = np.arange(0.0, a.duration - 1e-6, step)
    downbeats = grid[::4]
    drop = float(downbeats[np.argmin(np.abs(downbeats - a.drop))]) if downbeats.size else 0.0
    return replace(a, bpm=float(bpm), beats=grid, downbeats=downbeats, drop=drop)


def retime(a: AudioAnalysis, loops: int = 1, speed: float = 1.0) -> AudioAnalysis:
    """The beat map of `loops` back-to-back copies of the song, played at `speed`."""
    loops = max(1, int(loops))
    d = a.duration

    def tile_times(t: np.ndarray) -> np.ndarray:
        return np.concatenate([np.asarray(t, float) + i * d for i in range(loops)]) / speed

    def tile_curve(c: np.ndarray) -> np.ndarray:
        c = np.tile(np.asarray(c, float), loops)
        n = max(1, int(round(c.size / speed)))
        return np.interp(np.linspace(0, c.size - 1, n), np.arange(c.size), c).astype(np.float32)

    peaks = np.tile(np.asarray(a.peaks or [0.0], float), loops)
    keep = max(1, len(a.peaks or [0.0]))
    peaks = np.interp(np.linspace(0, peaks.size - 1, keep), np.arange(peaks.size), peaks)
    return AudioAnalysis(
        duration=loops * d / speed, bpm=a.bpm * speed,
        beats=tile_times(a.beats), downbeats=tile_times(a.downbeats), drop=a.drop / speed,
        onset=tile_curve(a.onset), low=tile_curve(a.low), mid=tile_curve(a.mid),
        high=tile_curve(a.high), rms=tile_curve(a.rms), energy=tile_curve(a.energy),
        peaks=[round(float(p), 3) for p in peaks])


# -- impulses ----------------------------------------------------------------------

def reverb_impulse(size: float, damp: float, predelay: float, seed: int, sr: int = SR) -> np.ndarray:
    """Sample Forge's makeImpulse: decaying noise, darkening as it decays, per side. Scaled
    the way Web Audio's ConvolverNode normalises an impulse, so `space` sounds as loud here."""
    pre = max(0, round(predelay * sr))
    length = pre + max(1, round(size * sr))
    out = np.zeros((2, length), np.float64)
    t = np.arange(length - pre) / sr
    env = np.exp(-6.9 * t / size)
    coef = np.minimum(0.97, damp * 0.92 * np.minimum(1.0, t / size + 0.15))
    fade = np.minimum(1.0, np.arange(length - pre) / (0.004 * sr))
    for side in range(2):
        noise = np.random.default_rng([seed, side]).uniform(-1, 1, length - pre)
        lp = np.empty_like(noise)
        acc = 0.0
        for i in range(noise.size):   # a one-pole low-pass whose pole moves with time
            acc = (1 - coef[i]) * noise[i] + coef[i] * acc
            lp[i] = acc
        v = lp * env * fade
        peak = np.abs(v).max()
        out[side, pre:] = v / peak if peak > 0 else v
    power = max(math.sqrt(float((out ** 2).sum()) / out.size), 0.000125)
    return out * (0.00125 / power) * (44100.0 / sr)


def _biquad_lowpass(f: np.ndarray, f0: float, q: float, sr: int) -> np.ndarray:
    """Frequency response of the RBJ low-pass that Web Audio's BiquadFilterNode uses."""
    w0 = 2 * math.pi * f0 / sr
    alpha = math.sin(w0) / (2 * q)
    cw = math.cos(w0)
    b = np.array([(1 - cw) / 2, 1 - cw, (1 - cw) / 2])
    a = np.array([1 + alpha, -2 * cw, 1 - alpha])
    z = np.exp(-1j * 2 * np.pi * f / sr)
    return (b[0] + b[1] * z + b[2] * z * z) / (a[0] + a[1] * z + a[2] * z * z)


def echo_impulse(bpm: float, sr: int = SR) -> np.ndarray:
    """Sample Forge's master delay: per side, a delay of so many beats whose output goes
    through a low-pass and back in at `feedback`. As an impulse: tap k arrives k delays in,
    k times low-passed, at feedback^(k-1)."""
    beat = 60.0 / max(bpm, 1.0)
    fb, taps = ECHO["feedback"], 1 + int(math.ceil(math.log(1e-3) / math.log(ECHO["feedback"])))
    longest = max(ECHO["beats"]) * beat * taps + 0.5
    n = 1 << int(math.ceil(math.log2(longest * sr)))
    f = np.fft.rfftfreq(n, 1.0 / sr)
    lp = _biquad_lowpass(f, ECHO["tone"], 0.7, sr)
    out = np.zeros((2, n))
    for side, beats in enumerate(ECHO["beats"]):
        d = min(max(beats * beat, 0.01), 3.9)
        spec = sum(fb ** (k - 1) * lp ** k * np.exp(-2j * np.pi * f * k * d) for k in range(1, taps + 1))
        out[side] = np.fft.irfft(spec, n)
    return out[:, : int(longest * sr)]


def impulse(s: dict, bpm: float) -> np.ndarray | None:
    """Dry plus the two sends, as one impulse per side, or None when both are off."""
    s = sanitize(s)
    if s["space"] <= 0.001 and s["echo"] <= 0.001:
        return None
    parts = []
    if s["space"] > 0.001:
        parts.append(reverb_impulse(**REVERB) * (s["space"] * 1.4))
    if s["echo"] > 0.001:
        parts.append(echo_impulse(bpm) * s["echo"])
    n = max(p.shape[1] for p in parts)
    ir = np.zeros((2, n))
    ir[:, 0] = 1.0
    for p in parts:
        ir[:, : p.shape[1]] += p
    return ir


# -- the ffmpeg graph ----------------------------------------------------------------

def _num(x: float) -> str:
    return f"{x:.6g}"


def effects(s: dict) -> list[str]:
    """The chain after the sends, in Sample Forge's order: tone, drive, crush, width."""
    s = sanitize(s)
    out: list[str] = []
    tone = s["tone"]
    if abs(tone) > 0.001:
        out.append(f"highpass=f={_num(30 + max(0.0, tone) * 90)}:t=q:w=0.7")
        out.append(f"lowshelf=f=180:t=s:w=1:g={_num(-tone * 4)}")
        out.append(f"highshelf=f=3500:t=s:w=1:g={_num(tone * 8)}")
        if tone < 0:
            out.append(f"lowpass=f={_num(20000 * 2 ** (tone * 4.5))}:t=q:w=0.7")
    if s["drive"] > 0.001:
        k = 1 + s["drive"] * 18
        e = f"tanh({_num(k)}*0.5*val(%d))/{_num(math.tanh(k))}"
        out.append(f"aeval='{e % 0}|{e % 1}':c=same")
    return out


def _crush(s: dict, src: str, dst: str) -> list[str]:
    c = sanitize(s)["crush"]
    if c <= 0.001:
        return []
    bits = round(16 - c * 12)
    levels = 2 ** (max(2, min(16, bits)) - 1)
    wet = min(1.0, c * 1.6)
    q = f"round(0.5*val(%d)*{levels})/{levels}"
    return [f"[{src}]asplit=2[{dst}d][{dst}w]",
            f"[{dst}d]volume={_num(1 - wet)}[{dst}dd]",
            f"[{dst}w]aeval='{q % 0}|{q % 1}':c=same,lowpass=f={_num(20000 * 2 ** (-c * 3))}:t=q:w=0.7,"
            f"volume={_num(2 * wet)}[{dst}ww]",
            f"[{dst}dd][{dst}ww]amix=inputs=2:normalize=0[{dst}]"]


def graph(s: dict, has_ir: bool, loop_len: float | None) -> str:
    """The whole filter graph: speed, sends, tone, drive, crush, width, a safety limiter,
    and, for a loop, dropping the warm-up pass (Sample Forge renders a loop twice and keeps
    the second, so reverb and echo tails from the end wrap into the start)."""
    s = sanitize(s)
    r = rate(s)
    chain = ["aresample=44100", "aformat=sample_fmts=fltp:channel_layouts=stereo"]
    if abs(r - 1) > 1e-6:
        chain += [f"asetrate={_num(SR * r)}", "aresample=44100"]
    lines = [f"[0:a]{','.join(chain)}[a0]"]
    cur = "a0"
    if has_ir:
        lines.append(f"[{cur}][1:a]afir=irnorm=-1:irgain=1:dry=1:wet=1[a1]")
        cur = "a1"
    fx = effects(s)
    if fx:
        lines.append(f"[{cur}]{','.join(fx)}[a2]")
        cur = "a2"
    crush = _crush(s, cur, "a3")
    if crush:
        lines += crush
        cur = "a3"
    tail = []
    if abs(s["width"] - 1) > 0.001:
        a, b = (1 + s["width"]) / 2, (1 - s["width"]) / 2
        tail.append(f"pan=stereo|c0={_num(a)}*c0+{_num(b)}*c1|c1={_num(b)}*c0+{_num(a)}*c1")
    if loop_len:
        tail.append(f"atrim=start={_num(loop_len / r)},asetpts=PTS-STARTPTS")
    tail.append("alimiter=limit=0.891:level=0:attack=5:release=50")
    lines.append(f"[{cur}]{','.join(tail)}[out]")
    return ";".join(lines)


def render_song(src: str | Path, out: Path, s: dict, bpm: float, loops: int = 1,
                loop_len: float | None = None) -> Path:
    """Write the processed song: `loops` copies (plus one warm-up pass when looping), at
    the set pitch, through the set effects, as a 24-bit WAV."""
    s = sanitize(s)
    out.parent.mkdir(parents=True, exist_ok=True)
    ir = impulse(s, bpm)
    looping = loops > 1
    cmd = [paths.ffmpeg(), "-y", "-v", "error"]
    if looping:
        cmd += ["-stream_loop", str(loops)]   # loops + 1 passes in all: one is the warm-up
    cmd += ["-i", str(src)]
    ir_file = None
    if ir is not None:
        ir_file = media.part(out).with_suffix(".ir.f32")
        np.ascontiguousarray(ir.T, dtype="<f4").tofile(ir_file)
        cmd += ["-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", str(ir_file)]
    cmd += ["-filter_complex", graph(s, ir is not None, loop_len if looping else None),
            "-map", "[out]", "-c:a", "pcm_s24le", "-ar", str(SR)]
    tmp = media.part(out)
    cmd += ["-f", "wav", str(tmp)]
    try:
        media.run(cmd, timeout=900)
        tmp.replace(out)
    finally:
        tmp.unlink(missing_ok=True)
        if ir_file:
            ir_file.unlink(missing_ok=True)
    return out


def loops_for(duration: float, s: dict, longest: float) -> int:
    """How many copies of a loop fill the longest cut, at the set pitch, with room to move."""
    if duration <= 0:
        return 1
    return max(1, math.ceil((longest + 6.0) * rate(s) / duration))
