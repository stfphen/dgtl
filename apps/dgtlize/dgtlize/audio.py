"""The beat engine: tempo, beats, downbeats, energy and the drop, in plain numpy.

    ffmpeg -> mono PCM at 22.05 kHz
    STFT (2048 / hop 512) -> 48 mel bands -> dB
    spectral flux, overall and per band (low < 150 Hz, mid, high > 2 kHz) = onset envelopes
    autocorrelation of the onset envelope, weighted to ~120 BPM          = tempo
    Ellis dynamic-programming beat tracker                                = beats
    the beat phase where the kick lands hardest                           = downbeats
    the biggest energy rise onto a downbeat                               = the drop

No librosa: its numba dependency is the thing that fails to install on Intel Macs.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from . import media

SR = 22050
HOP = 512
NFFT = 2048
FPS_A = SR / HOP          # onset frames per second (~43.07)
N_BANDS = 48


def _mel_filterbank(n_bands: int = N_BANDS, fmin: float = 30.0, fmax: float = 10000.0):
    def hz2mel(f):
        return 2595.0 * np.log10(1.0 + f / 700.0)

    def mel2hz(m):
        return 700.0 * (10.0 ** (m / 2595.0) - 1.0)

    edges = mel2hz(np.linspace(hz2mel(fmin), hz2mel(fmax), n_bands + 2))
    freqs = np.fft.rfftfreq(NFFT, 1.0 / SR)
    fb = np.zeros((n_bands, freqs.size), np.float32)
    for i in range(n_bands):
        lo, c, hi = edges[i], edges[i + 1], edges[i + 2]
        up = (freqs - lo) / max(c - lo, 1e-6)
        down = (hi - freqs) / max(hi - c, 1e-6)
        fb[i] = np.maximum(0.0, np.minimum(up, down))
    return fb, edges[1:-1]


_FB, _CENTERS = _mel_filterbank()
_LOW = _CENTERS < 150
_HIGH = _CENTERS > 2000
_MID = ~(_LOW | _HIGH)


def mel_db(y: np.ndarray) -> np.ndarray:
    """(frames, bands) log-mel spectrogram, chunked so a long song stays small in memory."""
    y = np.pad(y.astype(np.float32), (NFFT // 2, NFFT // 2))
    if y.size < NFFT:
        y = np.pad(y, (0, NFFT - y.size))
    frames = np.lib.stride_tricks.sliding_window_view(y, NFFT)[::HOP]
    win = np.hanning(NFFT).astype(np.float32)
    out = np.empty((frames.shape[0], N_BANDS), np.float32)
    for a in range(0, frames.shape[0], 1024):
        spec = np.abs(np.fft.rfft(frames[a:a + 1024] * win, axis=1)) ** 2
        out[a:a + 1024] = spec.astype(np.float32) @ _FB.T
    db = 10.0 * np.log10(np.maximum(out, 1e-10))
    return np.maximum(db, db.max() - 80.0)


def _flux(db: np.ndarray, mask: np.ndarray | None = None) -> np.ndarray:
    d = db if mask is None else db[:, mask]
    f = np.maximum(0.0, np.diff(d, axis=0, prepend=d[:1])).mean(axis=1)
    return f.astype(np.float32)


def _norm(x: np.ndarray, lo_pct: float = 5, hi_pct: float = 98) -> np.ndarray:
    if x.size == 0:
        return x
    lo, hi = np.percentile(x, lo_pct), np.percentile(x, hi_pct)
    return np.clip((x - lo) / max(hi - lo, 1e-9), 0.0, 1.0).astype(np.float32)


def _smooth(x: np.ndarray, width: int) -> np.ndarray:
    if width <= 1 or x.size == 0:
        return x
    k = np.ones(width, np.float32) / width
    return np.convolve(np.pad(x, (width // 2, width - 1 - width // 2), mode="edge"), k, "valid")


def estimate_period(onset: np.ndarray, prior_bpm: float = 120.0) -> float:
    """Beat period in onset frames (fractional), from the onset autocorrelation."""
    env = onset - onset.mean()
    n = env.size
    spec = np.fft.rfft(env, 2 * n)
    ac = np.fft.irfft(spec * np.conj(spec))[:n]
    lags = np.arange(n, dtype=np.float64)
    with np.errstate(divide="ignore"):
        bpm = 60.0 * FPS_A / lags
    valid = (bpm >= 60) & (bpm <= 180)
    if not valid.any():
        return 60.0 * FPS_A / prior_bpm
    # A kick-snare groove repeats every two beats, so the raw peak is often half tempo.
    # Scoring each lag with its double (the bar-level echo of a real beat) and a prior
    # of 0.6 octaves around 120 BPM picks the beat rather than the half-bar.
    prior = np.exp(-0.5 * ((np.log2(np.where(valid, bpm, prior_bpm)) - np.log2(prior_bpm)) / 0.6) ** 2)
    pos = np.maximum(ac, 0)
    double = np.interp(2 * lags, lags, pos, right=0.0)
    score = np.where(valid, (pos + 0.5 * double) * prior, -np.inf)
    k = int(np.argmax(score))
    # Parabolic interpolation: integer lags at ~43 fps are 3-5 BPM apart near 120.
    if 1 <= k < n - 1:
        a, b, c = ac[k - 1], ac[k], ac[k + 1]
        den = a - 2 * b + c
        if den < 0:
            k = k + 0.5 * (a - c) / den
    return float(k)


def track_beats(onset: np.ndarray, period: float, tightness: float = 100.0) -> np.ndarray:
    """Ellis (2007) DP beat tracker. Returns beat positions in onset frames."""
    n = onset.size
    if n == 0:
        return np.zeros(0, int)
    std = onset.std()
    norm = onset / std if std > 0 else onset
    half = int(round(period))
    g = np.exp(-0.5 * (np.arange(-half, half + 1) * 32.0 / period) ** 2)
    local = np.convolve(norm, g, "same")

    offsets = np.arange(-int(round(2 * period)), -int(round(period / 2)) + 1)
    txwt = -tightness * np.log(-offsets / period) ** 2
    cum = np.zeros(n)
    back = np.full(n, -1)
    for i in range(n):
        z = i + offsets
        ok = z >= 0
        if ok.any():
            cand = txwt[ok] + cum[z[ok]]
            k = int(np.argmax(cand))
            cum[i] = local[i] + cand[k]
            back[i] = z[ok][k]
        else:
            cum[i] = local[i]

    is_max = np.zeros(n, bool)
    is_max[1:-1] = (cum[1:-1] > cum[:-2]) & (cum[1:-1] >= cum[2:])
    if not is_max.any():
        return np.zeros(0, int)
    thresh = 0.5 * np.median(cum[is_max])
    last = int(np.nonzero(is_max & (cum >= thresh))[0][-1])
    beats = [last]
    while back[beats[-1]] >= 0:
        beats.append(int(back[beats[-1]]))
    return np.array(beats[::-1], int)


@dataclass
class AudioAnalysis:
    duration: float
    bpm: float
    beats: np.ndarray                  # seconds
    downbeats: np.ndarray              # seconds
    drop: float                        # seconds
    onset: np.ndarray                  # all of these at FPS_A
    low: np.ndarray
    mid: np.ndarray
    high: np.ndarray
    rms: np.ndarray
    energy: np.ndarray                 # 0..1, smoothed over ~1 s
    peaks: list = field(default_factory=list)   # waveform for the UI, 0..1

    def summary(self) -> dict:
        return {
            "duration": round(self.duration, 3),
            "bpm": round(self.bpm, 1),
            "beats": [round(float(b), 4) for b in self.beats],
            "downbeats": [round(float(b), 4) for b in self.downbeats],
            "drop": round(self.drop, 3),
            "peaks": self.peaks,
            "energy": [round(float(e), 3) for e in self.energy[:: max(1, self.energy.size // 600)]],
        }

    def save(self, path: Path) -> None:
        np.savez_compressed(path, beats=self.beats, downbeats=self.downbeats, onset=self.onset,
                            low=self.low, mid=self.mid, high=self.high, rms=self.rms,
                            energy=self.energy)
        path.with_suffix(".json").write_text(json.dumps({
            "duration": self.duration, "bpm": self.bpm, "drop": self.drop, "peaks": self.peaks}))

    @classmethod
    def load(cls, path: Path) -> "AudioAnalysis":
        z = np.load(path)
        meta = json.loads(path.with_suffix(".json").read_text())
        return cls(meta["duration"], meta["bpm"], z["beats"], z["downbeats"], meta["drop"],
                   z["onset"], z["low"], z["mid"], z["high"], z["rms"], z["energy"], meta["peaks"])

    # -- helpers the director and renderer use --------------------------------------

    def energy_at(self, t0: float, t1: float) -> float:
        a, b = int(t0 * FPS_A), max(int(t0 * FPS_A) + 1, int(t1 * FPS_A))
        seg = self.energy[a:b]
        return float(seg.mean()) if seg.size else 0.0

    def best_window(self, length: float) -> float:
        """Start (on a downbeat) of the strongest `length` seconds, drop near the front."""
        if self.duration <= length + 0.05:
            return 0.0
        starts = [float(d) for d in self.downbeats if d + length <= self.duration + 1e-6]
        starts = starts or [0.0]
        bar = 4 * 60.0 / max(self.bpm, 1)
        best, best_score = starts[0], -1.0
        for s in starts:
            score = self.energy_at(s, s + length)
            if s + 0.5 * bar <= self.drop <= s + 0.45 * length:
                score += 0.15
            if score > best_score:
                best, best_score = s, score
        return best


def analyze(path: str | Path) -> AudioAnalysis:
    y = media.decode_audio(path, SR)
    duration = y.size / SR
    if y.size < SR:   # under a second: nothing to track
        raise media.MediaError("The audio is shorter than a second.")

    db = mel_db(y)
    onset = _flux(db)
    low, mid, high = _flux(db, _LOW), _flux(db, _MID), _flux(db, _HIGH)

    # Kicks and snares carry the beat; hats on every eighth would otherwise dominate a
    # plain mean over the bands and pull the tempo to double time.
    pulse = 0.5 * _norm(low) + 0.3 * _norm(mid) + 0.2 * _norm(high)
    period = estimate_period(pulse)
    frames = track_beats(pulse, period)
    # Flux rises one hop before the hit: the window centred a hop early already holds
    # its attack. Measured at -23 ms on click tracks at every tempo, so shift it back.
    beats = (frames + 1) / FPS_A
    if beats.size >= 4:
        ibi = np.diff(beats)
        bpm = 60.0 / float(np.median(ibi))
        # A straight-line fit over a steady grid is far more precise than any one gap.
        idx = np.arange(beats.size)
        slope = float(np.polyfit(idx, beats, 1)[0])
        if abs(slope - np.median(ibi)) < 0.03 * np.median(ibi):
            bpm = 60.0 / slope
    else:
        bpm = 60.0 * FPS_A / period

    # Downbeats: the beat phase (of four) where the arrangement changes and the low end
    # hits hardest. Kicks alone can't tell beat 1 from beat 3; sections start on 1.
    if frames.size >= 12:
        f = np.clip(frames, 0, low.size - 1)
        lo_at = _smooth(low, 3)[f]
        sync = np.array([db[a:b].mean(axis=0) if b > a else db[a] for a, b in
                         zip(f, np.append(f[1:], db.shape[0]))])
        nov = np.zeros(f.size)
        for i in range(4, f.size - 4):
            nov[i] = np.linalg.norm(sync[i:i + 4].mean(axis=0) - sync[i - 4:i].mean(axis=0))
        # Only the peaks count: a change on beat 1 also leaks 3/4 of itself onto beat 2.
        peak = np.zeros_like(nov)
        peak[1:-1] = np.where((nov[1:-1] > nov[:-2]) & (nov[1:-1] >= nov[2:]), nov[1:-1], 0.0)
        lo_ph = np.array([lo_at[p::4].mean() for p in range(4)])
        nov_ph = np.array([peak[p::4].sum() for p in range(4)])
        scores = lo_ph / max(lo_ph.max(), 1e-9) + nov_ph / max(nov_ph.max(), 1e-9)
        phase = int(np.argmax(scores))
        downbeats = beats[phase::4]
    else:
        downbeats = beats[:1]

    # Energy: frame RMS in dB, normalised, smoothed over ~1 s.
    pad = np.pad(y.astype(np.float64), (NFFT // 2, NFFT // 2))
    cs = np.r_[0.0, np.cumsum(pad * pad)]
    starts = np.arange(onset.size) * HOP
    ends = np.minimum(starts + NFFT, pad.size)
    rms = np.sqrt(np.maximum(cs[ends] - cs[starts], 0) / NFFT).astype(np.float32)
    rms_db = 20 * np.log10(np.maximum(rms, 1e-5))
    energy = _smooth(_norm(rms_db, 10, 99), int(FPS_A))

    # The drop: the downbeat with the biggest rise from the two bars before to the four after.
    drop = float(downbeats[0]) if downbeats.size else 0.0
    if downbeats.size >= 3:
        bar = 4 * 60.0 / bpm
        best = -1.0
        for d in downbeats:
            before = energy[int(max(0, d - 2 * bar) * FPS_A): int(d * FPS_A)]
            after = energy[int(d * FPS_A): int((d + 4 * bar) * FPS_A)]
            if before.size < 4 or after.size < 4:
                continue
            rise = float(after.mean() - before.mean()) + 0.25 * float(after.mean())
            if rise > best:
                best, drop = rise, float(d)

    buckets = 1200
    edges = np.linspace(0, y.size, buckets + 1).astype(int)
    peaks = np.array([np.abs(y[a:b]).max() if b > a else 0.0 for a, b in zip(edges[:-1], edges[1:])])
    peaks = peaks / max(peaks.max(), 1e-9)

    return AudioAnalysis(duration, float(bpm), beats, downbeats, drop, _norm(onset), _norm(low),
                         _norm(mid), _norm(high), _norm(rms_db, 10, 99), energy.astype(np.float32),
                         [round(float(p), 3) for p in peaks])


def envelopes(a: AudioAnalysis, start: float, length: float, fps: float) -> dict[str, np.ndarray]:
    """Per-video-frame envelopes for the renderer: instant attack, short release.

    bass   kick and sub energy, for the zoom pulse
    hit    overall onsets, for flashes and glitches
    high   hats and snare crack, for RGB split
    level  loudness, for exposure breathing
    """
    n = int(round(length * fps))
    t = start + np.arange(n) / fps
    idx = t * FPS_A
    base = np.arange(a.onset.size)

    def at(x: np.ndarray) -> np.ndarray:
        return np.interp(idx, base, x).astype(np.float32)

    def release(x: np.ndarray, seconds: float) -> np.ndarray:
        decay = float(np.exp(-1.0 / max(seconds * fps, 1e-3)))
        out = np.empty_like(x)
        prev = 0.0
        for i, v in enumerate(x):
            prev = max(float(v), prev * decay)
            out[i] = prev
        return out

    def window_norm(x: np.ndarray) -> np.ndarray:
        lo, hi = np.percentile(x, 20), np.percentile(x, 99)
        return np.clip((x - lo) / max(hi - lo, 1e-6), 0, 1).astype(np.float32)

    return {
        "bass": release(window_norm(at(a.low)), 0.14),
        "hit": release(window_norm(at(a.onset)), 0.09),
        "high": release(window_norm(at(a.high)), 0.07),
        "level": window_norm(at(_smooth(a.rms, 8))),
    }
