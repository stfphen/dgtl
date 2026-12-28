"""Transitions: one clip into another through one designed move, exported as a single clip.

The montage engine cuts clean (director.py, render.py). This is the one place DGTLize draws
effects, and each style is built from what the footage really does rather than an overlay:

    xray   X-ray flash. A overexposes toward white, strobes through a negative x-ray frame
           and a white flash, and B bursts out of the light and settles. A music-video hit.
    ramp   Speed ramp. A accelerates into the cut and B lands fast and eases back to real
           time. Each sped-up frame is a true shutter: the source frames it covers averaged
           in linear light. A zoom burst carries the push across the cut.
    mosh   Datamosh. B's motion vectors move A's last frame, the way a decoder does when B's
           keyframe is missing, with B's own changes riding on top; then B's blocks resolve
           one by one as if the keyframe had arrived late. If B is still, A's own motion
           keeps pushing its pixels (a bloom).

Output: `lead` seconds of A, the cut, `tail` seconds of B, as one MP4 with both clips' sound.
`a_out` is the source time A is cut at (the first moment of A not shown at real speed);
`b_in` is the source time B enters at.
"""

from __future__ import annotations

import json
import math
import subprocess
import time
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from typing import Callable

import cv2
import numpy as np

from . import media, paths
from .footage import library as footage

STYLES = {
    "xray": {"name": "X-ray flash",
             "tagline": "A blows out to white, strobes through a negative x-ray, and B bursts out of the light."},
    "ramp": {"name": "Speed ramp",
             "tagline": "A accelerates into the cut with real motion blur; B lands fast and eases back to real time."},
    "mosh": {"name": "Datamosh",
             "tagline": "B's motion drags A's pixels like a missing keyframe, then B resolves block by block."},
}
DEFAULT = "xray"
FORMATS = {"9:16": (1080, 1920), "4:5": (1080, 1350), "1:1": (1080, 1080), "16:9": (1920, 1080)}
HANDLES = (1.0, 1.5, 2.0, 3.0)
BEAT = 1 / 30          # the strobe's unit: one frame at 30 fps, two at 60


def catalogue() -> list[dict]:
    return [{"key": k, **v} for k, v in STYLES.items()]


@dataclass
class Side:
    path: str
    point: float                  # A: the out point; B: the in point (seconds in the source)
    cx: float = 0.5               # where to centre the crop when the shapes differ
    cy: float = 0.5
    probe: media.Probe | None = None

    def load(self) -> "Side":
        if self.probe is None:
            self.probe = media.probe(self.path)
        if self.probe.kind != "video":
            raise media.MediaError(f"{Path(self.path).name} has no video stream.")
        return self


@dataclass
class Spec:
    a: Side
    b: Side
    style: str = DEFAULT
    lead: float = 1.5             # seconds of A before the cut
    tail: float = 1.5             # seconds of B after it
    size: tuple[int, int] = FORMATS["9:16"]
    audio: bool = True
    preview: bool = False
    seed: int = 7
    notes: list[str] = field(default_factory=list)


# -- pixels ------------------------------------------------------------------------------

_LIN = ((np.arange(256, dtype=np.float32) / 255.0) ** 2.2).astype(np.float32)
_SRGB = np.round(255.0 * np.linspace(0.0, 1.0, 4096) ** (1 / 2.2)).astype(np.uint8)


def _lin(u8: np.ndarray) -> np.ndarray:
    """sRGB-ish bytes to linear light, where light adds up the way it does in a lens."""
    return _LIN[u8]


def _u8(x: np.ndarray) -> np.ndarray:
    return _SRGB[np.clip(x * 4095.0 + 0.5, 0, 4095).astype(np.int32)]


def _film(x: np.ndarray) -> np.ndarray:
    """A soft shoulder: overexposure rolls into white instead of clipping flat."""
    return (1.0 - np.exp(-1.6 * x)) * (1.0 / (1.0 - math.exp(-1.6)))


def _expose(lin: np.ndarray, gain: float) -> np.ndarray:
    if gain <= 1.0001:
        return lin
    x = lin * gain
    k = min(1.0, (gain - 1.0) / 1.5)
    return x * (1 - k) + _film(x) * k


_LUMA = np.float32([0.0722, 0.7152, 0.2126])        # BGR


def _bleach(lin: np.ndarray, k: float) -> np.ndarray:
    """Move toward grey: strong light washes colour out before it clips."""
    if k <= 0.001:
        return lin
    y = lin @ _LUMA
    return lin + (y[..., None] - lin) * k


def _flash(u8: np.ndarray, gain: float, lift: float) -> np.ndarray:
    """A flashbang frame: the picture bleached, overexposed and lifted toward white."""
    lin = _expose(_bleach(_lin(u8), 0.8), gain) + lift
    return _bloom(lin, 2.0, 0.3)


def _bloom(lin: np.ndarray, amount: float, threshold: float = 0.55) -> np.ndarray:
    """Light spilling out of the bright parts, worked at quarter size."""
    if amount <= 0.001:
        return lin
    h, w = lin.shape[:2]
    small = cv2.resize(lin, (max(8, w // 4), max(8, h // 4)), interpolation=cv2.INTER_AREA)
    bright = np.maximum(small - threshold, 0.0)
    glow = cv2.GaussianBlur(bright, (0, 0), max(1.0, small.shape[1] * 0.035))
    return lin + amount * cv2.resize(glow, (w, h), interpolation=cv2.INTER_LINEAR)


def _zoom(img: np.ndarray, z: float, dx: float = 0.0, dy: float = 0.0) -> np.ndarray:
    """Scale about the centre (z >= 1, so nothing outside the frame shows), plus a shift."""
    if abs(z - 1.0) < 1e-4 and abs(dx) < 0.05 and abs(dy) < 0.05:
        return img
    h, w = img.shape[:2]
    m = np.float32([[z, 0, (1 - z) * w / 2 + dx], [0, z, (1 - z) * h / 2 + dy]])
    return cv2.warpAffine(img, m, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)


def _radial(lin: np.ndarray, amount: float, taps: int = 9) -> np.ndarray:
    """Zoom blur: the frame averaged with copies of itself scaled out from the centre."""
    if amount <= 0.002:
        return lin
    h, w = lin.shape[:2]
    half = cv2.resize(lin, (w // 2, h // 2), interpolation=cv2.INTER_AREA)
    acc = half.copy()
    for i in range(1, taps):
        acc += _zoom(half, 1.0 + amount * i / (taps - 1))
    blurred = cv2.resize(acc / taps, (w, h), interpolation=cv2.INTER_LINEAR)
    # The centre of a zoom blur stays sharp: keep the full-size detail there.
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    r = np.sqrt(((xx - w / 2) / (w / 2)) ** 2 + ((yy - h / 2) / (h / 2)) ** 2) / math.sqrt(2)
    k = np.clip(r * 1.6, 0, 1)[..., None]
    return lin * (1 - k) + blurred * k


_CLAHE = cv2.createCLAHE(clipLimit=2.5, tileGridSize=(6, 6))


def _xray(u8: np.ndarray) -> np.ndarray:
    """A negative x-ray: local contrast evened out, luminance inverted on a hard curve so
    bright scenes go to deep black, and every edge glowing. 0..1 grey, display space."""
    w = u8.shape[1]
    g = _CLAHE.apply(cv2.cvtColor(u8, cv2.COLOR_BGR2GRAY)).astype(np.float32) / 255.0
    lo, hi = np.percentile(g, (1.5, 99.5))
    g = np.clip((g - lo) / max(float(hi - lo), 1e-3), 0, 1).astype(np.float32)
    g = cv2.GaussianBlur(g, (0, 0), max(0.6, w / 1350))
    inv = (1.0 - g) ** 1.9
    ex = cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3)
    ey = cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3)
    e = np.sqrt(ex * ex + ey * ey)
    e = np.clip(e / max(float(np.percentile(e, 99.0)), 1e-3), 0, 1) ** 1.2
    glow = cv2.GaussianBlur(e, (0, 0), max(1.0, w * 0.008))
    y = np.clip(0.75 * inv + 0.55 * e + 0.9 * glow, 0, 1)
    return np.clip((y - 0.08) / 0.92, 0, 1) ** 1.3


def _ray(u8: np.ndarray) -> np.ndarray:
    """The x-ray of a frame in linear light, three channels, ready to bloom."""
    y = np.power(_xray(u8), 2.2)
    return np.repeat(y[..., None], 3, axis=2)


# -- sources -------------------------------------------------------------------------------

class _Source:
    """One clip's span at a fixed rate, cover-cropped to the output and read in order."""

    def __init__(self, side: Side, t0: float, t1: float, w: int, h: int, rate: float):
        self.t0 = max(0.0, t0)
        self.rate = rate
        dur = max(2.0 / rate, t1 - self.t0)
        self.stream = media.ShotStream(side.path, self.t0, dur, w, h, rate, side.probe, side.cx, side.cy,
                                       ahead=16)
        self.cache: dict[int, np.ndarray] = {}
        self.last: np.ndarray | None = None

    def frame(self, k: int) -> np.ndarray:
        k = max(0, int(k))
        while self.stream.index < k and not self.stream.ended:
            f = self.stream.advance_to(self.stream.index + 1)
            if self.stream.index >= 0:
                self.cache[self.stream.index] = f
                self.last = f
        if len(self.cache) > 40:          # a shutter reaches back at most ~15 frames
            self.release(k - 24)
        if k in self.cache:
            return self.cache[k]
        if self.cache:
            return self.cache[min(self.cache, key=lambda i: abs(i - k))]
        return self.stream.advance_to(0)

    def index(self, t: float) -> int:
        return int(round((t - self.t0) * self.rate))

    def at(self, t: float) -> np.ndarray:
        return self.frame(self.index(t))

    def release(self, below: int) -> None:
        for i in [i for i in self.cache if i < below]:
            del self.cache[i]

    def exposure(self, t_end: float, win: float) -> np.ndarray:
        """Linear light gathered over [t_end - win, t_end]: a real shutter for sped-up frames."""
        pos = (t_end - self.t0) * self.rate
        span = win * self.rate
        if span < 1.0:
            k = int(math.floor(pos))
            frac = pos - k
            a = _lin(self.frame(k))
            if frac < 0.03 or span < 0.05:
                return a
            return a * (1 - frac) + _lin(self.frame(k + 1)) * frac
        k0, k1 = int(math.ceil(pos - span)), int(math.floor(pos))
        acc = None
        for k in range(k0, k1 + 1):
            f = _lin(self.frame(k))
            acc = f if acc is None else acc + f
        self.release(k0 - 2)
        return acc / (k1 - k0 + 1)

    def close(self) -> None:
        self.stream.close()


# -- styles ----------------------------------------------------------------------------------

class _Style:
    """A transition as a function of output frame: what to show at frame j."""

    def __init__(self, spec: Spec, fps: float):
        self.spec, self.fps = spec, fps
        self.w, self.h = spec.size
        self.n = int(round((spec.lead + spec.tail) * fps))
        self.cut = int(round(spec.lead * fps))
        self.rng = np.random.default_rng(spec.seed)
        self.a: _Source | None = None
        self.b: _Source | None = None

    def tau(self, j: int) -> float:
        """Output seconds from the cut: negative is A, zero and after is B."""
        return (j - self.cut) / self.fps

    # source time needed before A's out point and after B's in point
    def need(self) -> tuple[float, float]:
        return self.spec.lead, self.spec.tail

    def open(self, a_out: float, b_in: float) -> None:
        self.a_out, self.b_in = a_out, b_in
        na, nb = self.need()
        pad = 2.0 / self.fps
        self.a = _Source(self.spec.a, a_out - na - pad, a_out + pad, self.w, self.h, self.fps)
        self.b = _Source(self.spec.b, b_in - pad, b_in + nb + pad, self.w, self.h, self.fps)

    def a_frame(self, tau: float) -> np.ndarray:
        return self.a.at(self.a_out + tau)

    def b_frame(self, tau: float) -> np.ndarray:
        return self.b.at(self.b_in + tau)

    def frame(self, j: int) -> np.ndarray:
        t = self.tau(j)
        return self.a_frame(t) if t < 0 else self.b_frame(t)

    def audio(self) -> dict:
        """Where each clip's sound starts and how it hands over: A until the cut, B after."""
        xf = 0.06
        return {"a_start": self.a_out - self.spec.lead, "a_fade_at": self.spec.lead - xf / 2, "a_fade": xf,
                "b_start": self.b_in - xf / 2, "b_at": self.spec.lead - xf / 2, "b_fade": xf}

    def close(self) -> None:
        for s in (self.a, self.b):
            if s is not None:
                s.close()


class XRay(_Style):
    GLOW = 0.24        # seconds of A building toward white
    DECAY = 0.42       # seconds of B settling out of the light

    def __init__(self, spec: Spec, fps: float):
        super().__init__(spec, fps)
        self.beat = max(1, int(round(fps * BEAT)))          # one strobe step, in frames
        self.glow = max(2, int(round(self.GLOW * fps)))
        self.decay = max(3, int(round(self.DECAY * fps)))

    def frame(self, j: int) -> np.ndarray:
        d, b, t = j - self.cut, self.beat, self.tau(j)
        if d < -2 * b - self.glow or d >= 2 * b + self.decay:
            return super().frame(j)
        if d < -2 * b:                                      # A heats up: exposure, bloom, a creep in
            u = (d + 2 * b + self.glow + 1) / (self.glow + 1)
            lin = _lin(_zoom(self.a_frame(t), 1.0 + 0.035 * u * u))
            lin = _bleach(lin, 0.45 * u * u)               # light bleaches colour as it builds
            return _u8(_bloom(_expose(lin, 1.0 + 2.6 * u ** 2.2), 1.2 * u * u))
        if d < -b:                                          # A as an x-ray
            return _u8(_bloom(_ray(self.a_frame(t)), 0.45))
        if d < 0:                                           # the flash
            return _u8(_flash(self.a_frame(t), 16.0, 0.35))
        if d < b:                                           # B as an x-ray
            return _u8(_bloom(_ray(self.b_frame(t)), 0.45))
        if d < 2 * b:                                       # the second flash
            return _u8(_flash(self.b_frame(t), 9.0, 0.22))
        if 4 * b <= d < 5 * b:                              # one late strobe of the negative
            return _u8(_bloom(_ray(self.b_frame(t)), 0.3) * 0.85)
        u = (d - 2 * b) / self.decay                        # B settles out of the light
        e = math.exp(-4.2 * u)
        amp = 0.010 * self.w * math.exp(-6.0 * u)
        dx, dy = (self.rng.uniform(-1, 1) * amp, self.rng.uniform(-1, 1) * amp) if amp > 0.3 else (0.0, 0.0)
        lin = _lin(_zoom(self.b_frame(t), 1.0 + 0.05 * e, dx, dy))
        return _u8(_bloom(_expose(lin, 1.0 + 3.2 * e), 1.3 * e))

    def audio(self) -> dict:
        d = super().audio()
        return {**d, "a_fade": 0.04, "b_fade": 0.03}


class Ramp(_Style):
    RISE = 0.55         # output seconds A spends accelerating
    FALL = 0.65         # output seconds B spends easing back to real time
    PEAK = 12.0         # speed at the cut
    PUNCH = 0.14        # zoom at the cut
    BURST = 0.16        # zoom-blur spread at the cut

    def __init__(self, spec: Spec, fps: float):
        super().__init__(spec, fps)
        self.rise = min(self.RISE, spec.lead * 0.6)
        self.fall = min(self.FALL, spec.tail * 0.6)
        src = min(spec.a.probe.fps or 30, spec.b.probe.fps or 30, 60.0)
        self.src_rate = max(fps, src)
        # Source seconds per output second, sampled finely and integrated, so the time
        # each output frame shows (and the shutter it gathers) is exact.
        self.step = 1.0 / (fps * 8)
        ta = np.arange(-spec.lead, 0, self.step)
        tb = np.arange(0, spec.tail + self.step, self.step)
        self.cum_a = np.cumsum(self.speed(ta)[::-1])[::-1] * self.step   # source seconds from t to the cut
        self.ta = ta
        self.cum_b = np.r_[0.0, np.cumsum(self.speed(tb))[:-1] * self.step]
        self.tb = tb

    def speed(self, t: np.ndarray | float) -> np.ndarray:
        t = np.asarray(t, dtype=np.float64)
        up = np.clip((t + self.rise) / self.rise, 0, 1) ** 3          # ease in to the cut
        down = (1 - np.clip(t / self.fall, 0, 1)) ** 2.4                # ease out of it
        return 1.0 + (self.PEAK - 1.0) * np.where(t < 0, up, down)

    def need(self) -> tuple[float, float]:
        return float(self.cum_a[0]) + 0.1, float(self.cum_b[-1]) + 0.1

    def open(self, a_out: float, b_in: float) -> None:
        self.a_out, self.b_in = a_out, b_in
        na, nb = self.need()
        pad = 3.0 / self.src_rate
        self.a = _Source(self.spec.a, a_out - na - pad, a_out + pad, self.w, self.h, self.src_rate)
        self.b = _Source(self.spec.b, b_in - pad, b_in + nb + pad, self.w, self.h, self.src_rate)

    def pos(self, t: float) -> float:
        if t < 0:
            return self.a_out - float(np.interp(t, self.ta, self.cum_a))
        return self.b_in + float(np.interp(t, self.tb, self.cum_b))

    def zoom(self, t: float) -> float:
        if t < 0:
            return 1.0 + self.PUNCH * float(np.clip((t + self.rise) / self.rise, 0, 1)) ** 2
        return 1.0 + self.PUNCH * (1 - float(np.clip(t / self.fall, 0, 1))) ** 2.4

    def frame(self, j: int) -> np.ndarray:
        t = self.tau(j)
        s = float(self.speed(t))
        src = self.a if t < 0 else self.b
        if s < 1.02 and abs(self.zoom(t) - 1.0) < 1e-3:
            return src.at(self.pos(t))
        win = (s - 1.0) / self.fps                       # a 360° shutter on the sped-up part
        lin = src.exposure(self.pos(t), win)
        lin = _zoom(lin, self.zoom(t))
        burst = math.exp(-(t / 0.07) ** 2)               # the blur and lift peak on the cut
        lin = _radial(lin, self.BURST * burst)
        return _u8(_expose(lin, 1.0 + 0.3 * burst))

    def audio(self) -> dict:
        # A's sound runs in time with its real-speed part and dips under the ramp; B's sound
        # is in time once B is back to real speed, and rises as it gets there.
        end_b = self.pos(self.spec.tail - 1 / self.fps) + 1 / self.fps
        return {"a_start": self.pos(-self.spec.lead), "a_fade_at": self.spec.lead - self.rise,
                "a_fade": self.rise, "b_start": end_b - self.spec.tail, "b_at": self.spec.lead,
                "b_fade": self.fall * 0.7}


class Mosh(_Style):
    BLOCK = 16          # macroblock size at 1080 wide
    LENGTH = 0.95       # seconds of mosh before B is whole again
    RESIDUAL = 0.55     # how much of B's own frame-to-frame change rides on A's pixels
    PUSH = 0.010        # vectors are scaled up to move about this much of the width a frame,
    MAX_GAIN = 5.0      # as if each P-frame were repeated (a "bloom"), up to this many times
    STILL = 0.0005      # below this much of the width a frame, a clip counts as still

    def __init__(self, spec: Spec, fps: float):
        super().__init__(spec, fps)
        self.length = min(self.LENGTH, max(0.3, spec.tail - 0.3))
        self.block = max(8, int(round(self.BLOCK * min(self.w, self.h) / 1080)))
        self.bw, self.bh = max(1, self.w // self.block), max(1, self.h // self.block)
        self.fw, self.fh = media.fit_long_side(self.w, self.h, 360)
        yy, xx = np.mgrid[0:self.h, 0:self.w].astype(np.float32)
        self.gx, self.gy = xx, yy
        self.canvas: np.ndarray | None = None
        self.prev_b: np.ndarray | None = None
        self.prev_out: np.ndarray | None = None
        self.fallback: tuple[np.ndarray, np.ndarray] | None = None
        # B's picture comes back in chunks twice a macroblock across, which read as blocks
        # at phone size rather than as sparkle.
        self.rw, self.rh = max(1, self.w // (2 * self.block)), max(1, self.h // (2 * self.block))
        self.thresh = self.rng.random((self.rh, self.rw)).astype(np.float32)
        self.gain: float | None = None
        self.heat = np.zeros((self.rh, self.rw), np.float32)

    def vectors(self, cur: np.ndarray, ref: np.ndarray) -> tuple[np.ndarray, np.ndarray, float]:
        """Block motion vectors from cur back into ref, as a codec would store them."""
        g1 = cv2.cvtColor(cv2.resize(cur, (self.fw, self.fh), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
        g0 = cv2.cvtColor(cv2.resize(ref, (self.fw, self.fh), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
        f = cv2.calcOpticalFlowFarneback(g1, g0, None, 0.5, 3, 15, 3, 5, 1.2, 0)
        f *= self.w / self.fw
        blocks = cv2.resize(f, (self.bw, self.bh), interpolation=cv2.INTER_AREA)
        full = cv2.resize(blocks, (self.w, self.h), interpolation=cv2.INTER_NEAREST)
        mag = float(np.median(np.hypot(blocks[..., 0], blocks[..., 1])))
        return self.gx + full[..., 0], self.gy + full[..., 1], mag

    def frame(self, j: int) -> np.ndarray:
        t = self.tau(j)
        if t < -3 * BEAT or t >= self.length:
            out = super().frame(j)
        elif t < 0:                                      # the stream starts to break: stuck blocks
            out = self.a_frame(t).copy()
            if self.prev_out is not None:
                mask = self.rng.random((self.bh, self.bw)) < 0.07
                m = cv2.resize(mask.astype(np.uint8), (self.w, self.h), interpolation=cv2.INTER_NEAREST) > 0
                out[m] = self.prev_out[m]
        else:
            out = self.mosh(t)
        self.prev_out = out
        return out

    def mosh(self, t: float) -> np.ndarray:
        cur = self.b_frame(t)
        if self.canvas is None:                          # the frame B's keyframe should have replaced
            self.canvas = self.prev_out.astype(np.float32) if self.prev_out is not None else \
                self.a_frame(-1 / self.fps).astype(np.float32)
            self.prev_b = self.b_frame(t - 1 / self.fps)
            a1, a0 = self.a_frame(-1 / self.fps), self.a_frame(-2 / self.fps)
            mx, my, mag_a = self.vectors(a1, a0)
            self.fallback = (mx, my) if mag_a > self.STILL * self.w else None
        bx, by, mag = self.vectors(cur, self.prev_b)
        still = mag < self.STILL * self.w and self.fallback is not None
        mx, my = self.fallback if still else (bx, by)
        if still and not any("bloom" in n for n in self.spec.notes):
            self.spec.notes.append("B barely moves at its in point, so A's own motion drives the mosh (a bloom).")
        if self.gain is None:
            self.gain = float(np.clip(self.PUSH * self.w / max(mag, 0.05), 1.0, self.MAX_GAIN))
        if self.gain > 1.0:
            mx = self.gx + (mx - self.gx) * self.gain
            my = self.gy + (my - self.gy) * self.gain
        warped = cv2.remap(self.canvas, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        pred = cv2.remap(self.prev_b.astype(np.float32), bx, by, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        residual = cv2.GaussianBlur(cur.astype(np.float32) - pred, (0, 0), self.block * 0.35)
        canvas = warped + (0.0 if still else self.RESIDUAL) * residual
        # The keyframe arrives late, block by block: busiest blocks first, all of them by the end.
        energy = cv2.resize(np.abs(residual).mean(axis=2), (self.rw, self.rh), interpolation=cv2.INTER_AREA)
        self.heat = np.maximum(self.heat * 0.9, energy / max(float(energy.max()), 1e-3))
        u = t / self.length
        p = float(np.clip((u - 0.32) / 0.6, 0, 1)) ** 1.4
        fresh = self.thresh * (1.0 - 0.45 * self.heat) < p
        if u >= 1.0 - 1.0 / (self.length * self.fps):
            fresh[:] = True
        m = cv2.resize(fresh.astype(np.uint8), (self.w, self.h), interpolation=cv2.INTER_NEAREST) > 0
        canvas[m] = cur[m]
        self.canvas = np.clip(canvas, 0, 255)
        self.prev_b = cur
        return self.canvas.astype(np.uint8)

    def audio(self) -> dict:
        d = super().audio()
        return {**d, "a_fade": 0.12, "b_fade": 0.12, "b_start": self.b_in - 0.06, "b_at": self.spec.lead - 0.06,
                "a_fade_at": self.spec.lead - 0.06}


STYLE_CLASS = {"xray": XRay, "ramp": Ramp, "mosh": Mosh}


# -- render ------------------------------------------------------------------------------------

def output_fps(a: media.Probe, b: media.Probe) -> float:
    """The clips' own rate when they share one, otherwise 30."""
    fa, fb = a.fps or 30.0, b.fps or 30.0
    if abs(fa - fb) < 0.05 and 23.0 <= fa <= 61.0:
        return round(fa, 3)
    return 30.0


def _rate(fps: float) -> str:
    """The rate for ffmpeg: NTSC rates as their exact fractions, so 29.97 is 30000/1001."""
    for num in (24000, 30000, 48000, 60000):
        if abs(fps - num / 1001) < 0.01:
            return f"{num}/1001"
    return f"{fps:g}"


def _clamp_points(spec: Spec, style: _Style) -> tuple[float, float]:
    na, nb = style.need()
    da, db = spec.a.probe.duration, spec.b.probe.duration
    if da < na - 0.05:
        raise media.MediaError(f"{Path(spec.a.path).name} is {da:.1f} s long; this transition needs "
                               f"{na:.1f} s of it before the cut. Choose a shorter lead.")
    if db < nb - 0.05:
        raise media.MediaError(f"{Path(spec.b.path).name} is {db:.1f} s long; this transition needs "
                               f"{nb:.1f} s of it after the cut. Choose a shorter tail.")
    a_out = min(max(spec.a.point, na), da)
    b_in = max(0.0, min(spec.b.point, db - nb))
    if abs(a_out - spec.a.point) > 0.05:
        spec.notes.append(f"A's cut moved to {a_out:.2f} s so there is enough of A before it.")
    if abs(b_in - spec.b.point) > 0.05:
        spec.notes.append(f"B's in point moved to {b_in:.2f} s so there is enough of B after it.")
    return a_out, b_in


def _encoder(spec: Spec, style: _Style, out: Path, fps: float) -> list[str]:
    w, h = spec.size
    total = style.n / fps
    cmd = [paths.ffmpeg(), "-y", "-v", "error",
           "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}", "-r", _rate(fps), "-i", "-"]
    tail = ["-map", "0:v:0"]
    if spec.audio:
        d = style.audio()
        a_len = d["a_fade_at"] + d["a_fade"] + 0.05
        b_len = total - d["b_at"] + 0.05
        for side, start, length in ((spec.a, d["a_start"], a_len), (spec.b, d["b_start"], b_len)):
            if side.probe.has_audio:
                cmd += ["-ss", f"{max(0.0, start):.4f}", "-t", f"{length:.4f}", "-i", side.path]
            else:
                cmd += ["-f", "lavfi", "-t", f"{length:.4f}", "-i", "anullsrc=r=48000:cl=stereo"]
        delay = int(round(max(0.0, d["b_at"]) * 1000))
        norm = "aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo"
        graph = (f"[1:a]{norm},afade=t=out:st={d['a_fade_at']:.4f}:d={d['a_fade']:.4f}[a1];"
                 f"[2:a]{norm},afade=t=in:d={d['b_fade']:.4f},adelay={delay}:all=1[a2];"
                 f"[a1][a2]amix=inputs=2:normalize=0:duration=longest,atrim=0:{total:.4f}[a]")
        cmd += ["-filter_complex", graph]
        tail += ["-map", "[a]", "-c:a", "aac", "-b:a", "192k"]
    else:
        tail += ["-an"]
    cmd += tail + ["-c:v", "libx264", "-preset", "ultrafast" if spec.preview else "medium",
                   *(["-crf", "24"] if spec.preview else ["-crf", "16", "-maxrate", "40M", "-bufsize", "80M"]),
                   "-pix_fmt", "yuv420p", "-r", _rate(fps), "-t", f"{total:.4f}", "-movflags", "+faststart", str(out)]
    return cmd


def render(spec: Spec, out: Path, progress: Callable[[int, int], None] | None = None) -> dict:
    """Render the transition to out (an .mp4). Returns what was made."""
    if spec.style not in STYLE_CLASS:
        raise ValueError(f"Unknown transition style: {spec.style}")
    spec.a.load()
    spec.b.load()
    fps = output_fps(spec.a.probe, spec.b.probe)
    style = STYLE_CLASS[spec.style](spec, fps)
    a_out, b_in = _clamp_points(spec, style)
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = media.part(out)
    style.open(a_out, b_in)
    proc = subprocess.Popen(_encoder(spec, style, tmp, fps), stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    started = time.time()
    try:
        for j in range(style.n):
            frame = style.frame(j)
            proc.stdin.write(np.ascontiguousarray(frame).data)
            if progress and (j % 6 == 0 or j == style.n - 1):
                progress(j + 1, style.n)
        proc.stdin.close()
        err = proc.stderr.read().decode("utf-8", "replace")
        if proc.wait() != 0:
            raise media.MediaError("Encoding failed: " + err.strip()[-400:])
    except BrokenPipeError:
        err = proc.stderr.read().decode("utf-8", "replace")
        proc.wait()
        raise media.MediaError("The encoder stopped: " + err.strip()[-400:]) from None
    finally:
        style.close()
        if proc.poll() is None:
            proc.kill()
            proc.wait()
        for pipe in (proc.stdin, proc.stderr):
            try:
                pipe.close()
            except (OSError, ValueError):
                pass
    tmp.replace(out)
    return {"video": str(out), "style": spec.style, "fps": fps, "frames": style.n,
            "length": round(style.n / fps, 3), "cut": round(style.cut / fps, 3),
            "a_out": round(a_out, 3), "b_in": round(b_in, 3), "size": list(spec.size),
            "seconds": round(time.time() - started, 1), "notes": list(spec.notes)}


# -- the app's job -----------------------------------------------------------------------------

@lru_cache(maxsize=64)
def source_need(style: str, lead: float, tail: float, fps_a: float, fps_b: float) -> tuple[float, float]:
    """Seconds of A before its out point, and of B after its in point, that a style reads.
    A speed ramp reads far more than it shows: at 12× the last instants of A cover seconds."""
    pa = media.Probe("", "video", 1e9, 64, 64, fps_a or 30.0)
    pb = media.Probe("", "video", 1e9, 64, 64, fps_b or 30.0)
    spec = Spec(Side("", 0.0, probe=pa), Side("", 0.0, probe=pb), style=style, lead=lead, tail=tail, size=(64, 64))
    na, nb = STYLE_CLASS[style](spec, output_fps(pa, pb)).need()
    return round(na, 3), round(nb, 3)


def _name(path: str) -> str:
    stem = Path(path).stem
    return "".join(ch if ch.isalnum() or ch in " ._-()&+" else "_" for ch in stem).strip(" .")[:40] or "clip"


def run_job(job: dict, emit: Callable[[dict], None]) -> dict:
    """A transition job from the server: a half-size preview into the job folder, or the
    full-size export into <export folder>/[project/]Transitions/."""
    style = job.get("style") or DEFAULT
    if style not in STYLE_CLASS:
        raise ValueError(f"Unknown transition style: {style}")
    preview = bool(job.get("preview"))
    w, h = FORMATS.get(job.get("format") or "9:16", FORMATS["9:16"])
    if preview:
        w, h = media.even(w / 2), media.even(h / 2)
    sides = [Side(s["path"], float(s["point"]), float(s.get("cx", 0.5)), float(s.get("cy", 0.5)))
             for s in (job["a"], job["b"])]
    spec = Spec(*sides, style=style, lead=float(job.get("lead", 1.5)), tail=float(job.get("tail", 1.5)),
                size=(w, h), audio=bool(job.get("audio", True)), preview=preview,
                seed=int(job.get("seed") or 7))
    label = f"{'Previewing' if preview else 'Exporting'} the {STYLES[style]['name'].lower()}"
    emit({"event": "stage", "stage": "render", "label": label, "done": 0, "total": 1})
    progress = lambda done, total: emit({"event": "stage", "stage": "render", "label": label,   # noqa: E731
                                         "done": done, "total": total})
    if preview:
        out = Path(job["out_dir"]) / "preview-0.mp4"
        res = render(spec, out, progress)
        poster = out.with_suffix(".jpg")
        try:
            from .render import poster as make_poster
            make_poster(out, poster, max(0.0, res["cut"] + 0.3))
        except Exception:   # a missing poster only costs the still before playback
            poster = None
        return {"kind": "transition", "preview": True, **res, "poster": str(poster) if poster else None}

    root = paths.export_dir() / job["project"] if job.get("project") else paths.export_dir()
    folder = root / "Transitions"
    folder.mkdir(parents=True, exist_ok=True)
    stamp = time.strftime("%Y-%m-%d %H%M")
    base = f"{stamp} {STYLES[style]['name']} {_name(sides[0].path)} to {_name(sides[1].path)}"
    out, n = folder / f"{base}.mp4", 2
    while out.exists():
        out, n = folder / f"{base} ({n}).mp4", n + 1
    res = render(spec, out, progress)
    sidecar = out.with_suffix(".json")
    sidecar.write_text(json.dumps({"app": "DGTLize", "transition": style, "made": stamp, **res,
                                   "a": {"path": sides[0].path, "out": res["a_out"]},
                                   "b": {"path": sides[1].path, "in": res["b_in"]},
                                   "lead": spec.lead, "tail": spec.tail, "format": job.get("format") or "9:16",
                                   "project": job.get("project")}, indent=2))
    footage.write_credits([s.path for s in sides], out.with_name(f"{out.stem} credits.txt"))
    return {"kind": "transition", "preview": False, **res, "folder": str(folder),
            "files": [str(out), str(sidecar)]}
