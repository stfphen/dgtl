"""The video-language pass: what is in each 5 s window, and how it moves.

All of it runs on the clip's 640 px proxy, never the original:

    dense optical flow (Farneback, 192 px)   -> a similarity fit per frame pair:
        translation  = pan / tilt (content moving the other way to the camera)
        scale        = push-in / pull-out
        rotation     = roll
        residual     = the subject moving inside the frame (camera motion removed)
    spectral-residual saliency + residual motion -> where the eye goes; the 9:16 crop
    Haar faces (480 px, 2 fps)                   -> people, and the shot scale
    Laplacian variance, exposure, colourfulness  -> technical quality
    HSV histogram                                 -> look, and near-duplicate detection
    frame-to-frame histogram breaks               -> hard cuts inside the window

Directions are named for the camera: pan-right means the scene slides left on screen.
`screen` is the direction the viewer's eye is pulled, as a unit vector in screen space.
"""

from __future__ import annotations

import math
from dataclasses import asdict, dataclass, field

import cv2
import numpy as np

from . import media

AN_FPS = 10
ANALYSIS_VERSION = 3   # bump when ClipAnalysis gains fields, so cached windows are re-read
FLOW_LONG = 192
FACE_LONG = 400
UI_ZONE_Y = 0.80      # Reels and TikTok put captions and buttons in the bottom fifth
UI_ZONE_X = 0.86      # and the action rail down the right edge

_FACES = None


def _face_detector():
    global _FACES
    if _FACES is None:
        _FACES = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
    return _FACES


@dataclass
class ClipAnalysis:
    duration: float
    fps: float = AN_FPS
    camera: str = "static"             # static, handheld, pan-left/right, tilt-up/down, push-in, pull-out, roll
    camera_strength: float = 0.0       # how far past the detection threshold (1 = just detected)
    screen: tuple = (0.0, 0.0)         # unit vector of on-screen motion
    motion: float = 0.0                # overall on-screen speed, 0..1
    action: float = 0.0                # subject motion with the camera taken out, 0..1
    stability: float = 1.0             # 1 = locked off, 0 = shaky
    sharpness: float = 0.0             # 0..1
    exposure: float = 0.0              # 0..1, 1 = well exposed
    colorfulness: float = 0.0          # 0..1
    luma: float = 0.0                  # mean brightness 0..1
    faces: int = 0
    scale: str = "medium"              # close, medium, wide
    crop_x: float = 0.5                # centre of the 9:16 crop in source width (0..1)
    crop_y: float = 0.5
    subject: tuple = (0.5, 0.5)        # salient point inside the 9:16 frame
    composition: float = 0.0           # 0..1
    quality: float = 0.0               # 0..1
    cuts: list = field(default_factory=list)       # seconds into the window
    signature: list = field(default_factory=list)  # HSV histogram, L1-normalised
    curves: dict = field(default_factory=dict)     # per-frame at AN_FPS

    def to_dict(self) -> dict:
        d = asdict(self)
        d["screen"] = list(self.screen)
        d["subject"] = list(self.subject)
        return d

    @classmethod
    def from_dict(cls, d: dict) -> "ClipAnalysis":
        d = dict(d)
        d["screen"] = tuple(d.get("screen", (0, 0)))
        d["subject"] = tuple(d.get("subject", (0.5, 0.5)))
        return cls(**d)


def _squash(x: float, k: float) -> float:
    """Map 0..inf onto 0..1 with x = k landing at 0.5."""
    return float(x / (x + k)) if x > 0 else 0.0


def _saliency(gray: np.ndarray) -> np.ndarray:
    """Spectral residual saliency (Hou & Zhang 2007) on a 64x64 thumbnail."""
    img = cv2.resize(gray, (64, 64), interpolation=cv2.INTER_AREA).astype(np.float32)
    f = np.fft.fft2(img)
    log_amp = np.log(np.abs(f) + 1e-6).astype(np.float32)
    resid = log_amp - cv2.blur(log_amp, (3, 3))
    sal = np.abs(np.fft.ifft2(np.exp(resid + 1j * np.angle(f)))) ** 2
    sal = cv2.GaussianBlur(sal.astype(np.float32), (9, 9), 2.5)
    return sal / max(float(sal.max()), 1e-9)


def _centroid(m: np.ndarray) -> tuple[float, float, float]:
    """Weighted centre (0..1, 0..1) of the strongest part of a map, and its spread."""
    w = np.where(m > m.mean() + m.std(), m, 0).astype(np.float64)
    tot = w.sum()
    if tot <= 0:
        return 0.5, 0.5, 0.5
    h, wd = m.shape
    ys, xs = np.mgrid[0:h, 0:wd]
    cx = float((w * xs).sum() / tot) / max(wd - 1, 1)
    cy = float((w * ys).sum() / tot) / max(h - 1, 1)
    spread = math.sqrt(float((w * ((xs / wd - cx) ** 2 + (ys / h - cy) ** 2)).sum() / tot))
    return cx, cy, spread


class _SimilarityFit:
    """Least-squares fit of u = tx + s*x - r*y, v = ty + s*y + r*x over a flow grid."""

    def __init__(self, w: int, h: int, step: int = 4):
        ys, xs = np.mgrid[step // 2:h:step, step // 2:w:step]
        self.ys, self.xs = ys, xs
        x = (xs - w / 2.0).ravel()
        y = (ys - h / 2.0).ravel()
        n = x.size
        a = np.zeros((2 * n, 4))
        a[:n, 0], a[:n, 2], a[:n, 3] = 1, x, -y
        a[n:, 1], a[n:, 2], a[n:, 3] = 1, y, x
        self.a = a
        self.n = n
        self.a1 = np.c_[np.ones(n), x, y]

    def fit(self, flow: np.ndarray):
        u = flow[self.ys, self.xs, 0].ravel()
        v = flow[self.ys, self.xs, 1].ravel()
        b = np.r_[u, v]
        p, *_ = np.linalg.lstsq(self.a, b, rcond=None)
        # One reweighting pass: moving subjects are outliers to the camera's motion.
        res = np.abs(self.a @ p - b)
        keep = res <= max(2.5 * np.median(res), 0.05)
        if keep.sum() > 8:
            p, *_ = np.linalg.lstsq(self.a[keep], b[keep], rcond=None)
        else:
            keep = np.ones(2 * self.n, bool)
        model = self.a @ p
        ru, rv = (b - model)[: self.n], (b - model)[self.n:]
        p = p.copy()
        p[3] = self._roll(u, v, keep[: self.n], keep[self.n:])
        return p, ru.reshape(self.xs.shape), rv.reshape(self.xs.shape)

    def _roll(self, u: np.ndarray, v: np.ndarray, ku: np.ndarray, kv: np.ndarray) -> float:
        """Rotation only where both halves agree. A roll turns horizontal flow with height
        (du/dy = -r) and vertical flow with width (dv/dx = r). Parallax from a drone
        orbiting or tracking sideways gives the first alone, near ground sliding faster
        than the horizon, which the similarity fit would half read as a roll."""
        if ku.sum() < 8 or kv.sum() < 8:
            ku = kv = np.ones(self.n, bool)
        (_, _, du_dy), *_ = np.linalg.lstsq(self.a1[ku], u[ku], rcond=None)
        (_, dv_dx, _), *_ = np.linalg.lstsq(self.a1[kv], v[kv], rcond=None)
        if -du_dy * dv_dx <= 0:
            return 0.0
        return float(np.sign(dv_dx) * min(abs(du_dy), abs(dv_dx)))


def scan_interest(proxy: str, duration: float, pw: int, ph: int,
                  window: float = 5.0) -> tuple[float, list[float]]:
    """Cheap whole-clip pass to place the 5 s window on its liveliest, sharpest stretch.
    Returns (best start, interest per 0.25 s)."""
    if duration <= window + 0.05:
        return 0.0, []
    w, h = media.fit_long_side(pw, ph, 128)
    prev = None
    motion, sharp, expo = [], [], []
    for g in media.read_frames(proxy, 0.0, duration, w, h, 4, gray=True):
        motion.append(float(np.abs(g.astype(np.int16) - prev).mean()) if prev is not None else 0.0)
        sharp.append(float(cv2.Laplacian(g, cv2.CV_32F).var()))
        expo.append(1.0 - min(1.0, abs(float(g.mean()) / 255.0 - 0.45) * 2.2))
        prev = g.astype(np.int16)
    if len(motion) < 3:
        return 0.0, []
    m = np.array(motion)
    m[0] = m[1]
    s = np.log1p(np.array(sharp))

    def nz(x):
        return (x - x.min()) / max(x.max() - x.min(), 1e-9)

    interest = 0.5 * nz(m) + 0.3 * nz(s) + 0.2 * np.array(expo)
    n = int(round(window * 4))
    if interest.size <= n:
        return 0.0, [round(float(v), 3) for v in interest]
    sums = np.convolve(interest, np.ones(n), "valid")
    best = int(np.argmax(sums)) / 4.0
    return min(best, max(0.0, duration - window)), [round(float(v), 3) for v in interest]


def analyze_window(proxy: str, start: float, duration: float, pw: int, ph: int) -> ClipAnalysis:
    """Analyse one window of a proxy whose frame is pw x ph."""
    # One decode at face size; flow and saliency work on a further downscale of it.
    face_w, face_h = media.fit_long_side(pw, ph, FACE_LONG)
    big = list(media.read_frames(proxy, start, duration, face_w, face_h, AN_FPS))
    fw, fh = media.fit_long_side(pw, ph, FLOW_LONG)
    frames = [cv2.resize(f, (fw, fh), interpolation=cv2.INTER_AREA) for f in big]
    if len(frames) < 2:
        raise media.MediaError("The window is too short to analyse.")
    dur = len(frames) / AN_FPS
    norm = float(max(fw, fh))
    fitter = _SimilarityFit(fw, fh)

    grays = [cv2.cvtColor(f, cv2.COLOR_BGR2GRAY) for f in frames]
    tx, ty, sc, rot, mag, act = [], [], [], [], [], []
    sal_x, sal_y, sharp, luma = [], [], [], []
    act_dir = []
    motion_map_acc = np.zeros((fitter.xs.shape[0], fitter.xs.shape[1]), np.float32)
    hists, cuts = [], []
    hsv_prev = None

    for i, (bgr, g) in enumerate(zip(frames, grays)):
        sharp.append(float(cv2.Laplacian(g, cv2.CV_32F).var()))
        luma.append(float(g.mean()) / 255.0)
        sal = _saliency(g)
        cx, cy, _ = _centroid(sal)
        sal_x.append(cx)
        sal_y.append(cy)
        hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
        hist = cv2.calcHist([hsv], [0, 1, 2], None, [8, 4, 4], [0, 180, 0, 256, 0, 256]).ravel()
        hist /= max(hist.sum(), 1e-9)
        if hsv_prev is not None and float(np.minimum(hist, hsv_prev).sum()) < 0.45:
            cuts.append(round(i / AN_FPS, 2))
        hsv_prev = hist
        if i % 3 == 0:
            hists.append(hist)
        if i == 0:
            continue
        flow = cv2.calcOpticalFlowFarneback(grays[i - 1], g, None, 0.5, 3, 13, 3, 5, 1.1, 0)
        p, ru, rv = fitter.fit(flow)
        tx.append(p[0] * AN_FPS / norm)          # frame lengths per second
        ty.append(p[1] * AN_FPS / norm)
        sc.append(p[2] * AN_FPS)                 # relative scale change per second
        rot.append(p[3] * AN_FPS)                # radians per second
        mag.append(float(np.hypot(flow[..., 0], flow[..., 1]).mean()) * AN_FPS / norm)
        rmag = np.hypot(ru, rv)
        act.append(float(rmag.mean()) * AN_FPS / norm)
        motion_map_acc += rmag.astype(np.float32)
        strong = rmag > max(np.percentile(rmag, 90), 1e-6)
        act_dir.append((float(ru[strong].mean()) if strong.any() else 0.0,
                        float(rv[strong].mean()) if strong.any() else 0.0))

    tx_a, ty_a, sc_a, rot_a = map(np.array, (tx, ty, sc, rot))
    med = {k: float(np.median(v)) for k, v in (("tx", tx_a), ("ty", ty_a), ("s", sc_a), ("r", rot_a))}
    jitter = float(np.std(tx_a) + np.std(ty_a))

    # Camera move: the strongest of pan, tilt, zoom and roll relative to its threshold.
    ratios = {"pan": abs(med["tx"]) / 0.035, "tilt": abs(med["ty"]) / 0.035,
              "zoom": abs(med["s"]) / 0.025, "roll": abs(med["r"]) / 0.03}
    kind, strength = max(ratios.items(), key=lambda kv: kv[1])
    if strength >= 1.0:
        camera = {"pan": "pan-right" if med["tx"] < 0 else "pan-left",
                  "tilt": "tilt-down" if med["ty"] < 0 else "tilt-up",
                  "zoom": "push-in" if med["s"] > 0 else "pull-out",
                  "roll": "roll"}[kind]
    else:
        camera = "handheld" if jitter > 0.06 else "static"
        strength = jitter / 0.06 if camera == "handheld" else 0.0

    motion = _squash(float(np.mean(mag)), 0.12)
    action = _squash(float(np.mean(act)), 0.05)
    stability = 1.0 - _squash(jitter, 0.08)

    # What the eye follows across a cut: the subject when it outruns the camera,
    # otherwise the scene sliding past.
    ad = np.array(act_dir) if act_dir else np.zeros((1, 2))
    if action > motion * 0.6 and np.abs(ad).sum() > 0:
        vec = ad.mean(axis=0)
    else:
        vec = np.array([med["tx"], med["ty"]])
    if camera in ("push-in", "pull-out", "roll") and action <= motion * 0.6:
        vec = np.zeros(2)   # radial: no single direction for the eye to carry
    nv = float(np.hypot(*vec))
    screen = (float(vec[0] / nv), float(vec[1] / nv)) if nv > 0.01 else (0.0, 0.0)

    # Faces at a usable size, about once a second.
    det = _face_detector()
    faces, face_hfrac, face_cx, face_cy = 0, 0.0, [], []
    for f in big[::AN_FPS]:
        g = cv2.cvtColor(f, cv2.COLOR_BGR2GRAY)
        found = det.detectMultiScale(g, scaleFactor=1.2, minNeighbors=6,
                                     minSize=(max(20, face_h // 24),) * 2)
        if len(found):
            faces = max(faces, len(found))
            x, y, w, h = max(found, key=lambda r: r[2] * r[3])
            face_hfrac = max(face_hfrac, h / face_h)
            face_cx.append((x + w / 2) / face_w)
            face_cy.append((y + h / 2) / face_h)

    # Where the 9:16 crop goes: faces first, then where things move, then saliency.
    mm = motion_map_acc / max(float(motion_map_acc.max()), 1e-9)
    mcx, mcy, _ = _centroid(cv2.resize(mm, (64, 64)))
    scx, scy = float(np.median(sal_x)), float(np.median(sal_y))
    if face_cx:
        fx, fy = float(np.median(face_cx)), float(np.median(face_cy))
    elif action > 0.25:
        fx, fy = 0.5 * mcx + 0.5 * scx, 0.5 * mcy + 0.5 * scy
    else:
        fx, fy = scx, scy
    aspect = pw / max(ph, 1)
    crop_wf = min(1.0, (9 / 16) / aspect)     # crop width as a fraction of source width
    crop_hf = min(1.0, aspect / (9 / 16))     # crop height fraction (for very tall frames)
    crop_x = min(max(fx, crop_wf / 2), 1 - crop_wf / 2)
    crop_y = min(max(fy, crop_hf / 2), 1 - crop_hf / 2)
    sub_x = 0.5 + (fx - crop_x) / crop_wf
    sub_y = 0.5 + (fy - crop_y) / crop_hf
    sub_x, sub_y = min(max(sub_x, 0.0), 1.0), min(max(sub_y, 0.0), 1.0)

    # Composition inside the vertical frame: centred or on a third, clear of the UI.
    thirds = min(math.hypot(sub_x - a, sub_y - b) for a in (1 / 3, 2 / 3) for b in (1 / 3, 2 / 3))
    centre = math.hypot(sub_x - 0.5, (sub_y - 0.45) * 0.8)
    composition = max(1 - thirds / 0.3, 1 - centre / 0.35, 0.0)
    if sub_y > UI_ZONE_Y or sub_x > UI_ZONE_X:
        composition *= 0.6

    # Shot scale: face size when there is a face, else how busy the frame is.
    if face_hfrac > 0:
        scale = "close" if face_hfrac > 0.2 else "medium" if face_hfrac > 0.07 else "wide"
    else:
        edges = float(np.mean([cv2.Canny(g, 60, 160).mean() / 255.0 for g in grays[::5]]))
        scale = "wide" if edges > 0.11 else "close" if edges < 0.045 else "medium"

    sharpness = float(np.clip((np.log1p(np.median(sharp)) - 2.5) / 4.5, 0, 1))
    lm = float(np.mean(luma))
    clip_hi = float(np.mean([(g > 245).mean() for g in grays[::5]]))
    clip_lo = float(np.mean([(g < 10).mean() for g in grays[::5]]))
    exposure = float(np.clip(1 - abs(lm - 0.47) * 2.2 - clip_hi * 2 - clip_lo * 1.5, 0, 1))
    cf = []
    for f in frames[::5]:
        b, g_, r = [c.astype(np.float32) for c in cv2.split(f)]
        rg, yb = r - g_, 0.5 * (r + g_) - b
        cf.append(math.hypot(rg.std(), yb.std()) + 0.3 * math.hypot(rg.mean(), yb.mean()))
    colorfulness = float(np.clip(np.mean(cf) / 110.0, 0, 1))
    quality = float(np.clip(0.4 * sharpness + 0.3 * exposure + 0.15 * stability
                            + 0.15 * colorfulness, 0, 1))

    sig = np.mean(hists, axis=0) if hists else np.zeros(128)
    sig = sig / max(float(sig.sum()), 1e-9)

    pad = lambda xs: [0.0] + [round(float(v), 4) for v in xs]   # noqa: E731
    return ClipAnalysis(
        duration=round(dur, 3), camera=camera, camera_strength=round(float(strength), 3),
        screen=screen, motion=round(motion, 4), action=round(action, 4),
        stability=round(stability, 4), sharpness=round(sharpness, 4),
        exposure=round(exposure, 4), colorfulness=round(colorfulness, 4), luma=round(lm, 4),
        faces=int(faces), scale=scale, crop_x=round(crop_x, 4), crop_y=round(crop_y, 4),
        subject=(round(sub_x, 4), round(sub_y, 4)), composition=round(composition, 4),
        quality=round(quality, 4), cuts=cuts, signature=[round(float(v), 5) for v in sig],
        curves={"motion": pad(mag), "action": pad(act), "tx": pad(tx), "ty": pad(ty),
                "zoom": pad(sc), "sharp": [round(float(v), 1) for v in sharp],
                "luma": [round(v, 3) for v in luma],
                # Where the eye is on each frame, inside the 9:16 crop (0..1), for eye-trace cuts.
                "sx": [round(min(max(0.5 + (x - crop_x) / crop_wf, 0.0), 1.0), 3) for x in sal_x],
                "sy": [round(min(max(0.5 + (y - crop_y) / crop_hf, 0.0), 1.0), 3) for y in sal_y]},
    )


def similarity(a: ClipAnalysis, b: ClipAnalysis) -> float:
    """How alike two windows look, 0..1 (histogram intersection)."""
    if not a.signature or not b.signature:
        return 0.0
    return float(np.minimum(np.array(a.signature), np.array(b.signature)).sum())
