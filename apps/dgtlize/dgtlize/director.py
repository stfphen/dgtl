"""The director: turns analysed shots and a beat map into an edit decision list.

1. Cut grid. Walk the beats of the chosen audio window and pick where each shot ends.
   Loud bars cut faster than quiet ones, within the vibe's range in seconds. Cuts lean
   onto downbeats as the vibe asks, a cut always lands on the drop, and loud bars may
   break into a stutter burst (one shot re-triggered on half or quarter beats). Every
   cut is a frame index rounded from its own beat time, never a sum of rounded
   durations, so a 60 s edit is still on the beat at the end.

2. Casting. Each shot is scored for the slot (the vibe's taste, how hard it moves
   against how loud the music is there, the opener's hook, the hero shot held back for
   the drop) and against the shot before it (screen direction, where the subject sits,
   shot scale, camera move, brightness, near-duplicates). A seeded beam search with
   Gumbel noise finds a strong order. Each variation re-seeds and is penalised for
   repeating an earlier variation's opener or slots, so the orders really differ.

3. In-points. Inside each 5 s window the director picks the stretch to use: away from
   hard cuts, sharp, not overlapping a stretch already used, and for Hype with the
   action peak just after the cut.

Every decision is written down as a reason, and those go into the manifest.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from .audio import AudioAnalysis
from .vibes import Vibe
from .vision import AN_FPS, ClipAnalysis

VELOCITY_LO, VELOCITY_HI = 0.45, 2.2
SCALES = {"wide": 0, "medium": 1, "close": 2}
DISSOLVE_FRAMES = 8


@dataclass
class Shot:
    id: str
    name: str
    path: str              # the original file (read-only)
    window_start: float    # seconds into the original where the 5 s window starts
    shot_fps: float        # the rate shots are decoded at: 60 for 50 fps+ sources, else 30
    src_fps: float
    src_duration: float
    a: ClipAnalysis

    @property
    def window(self) -> float:
        return self.a.duration


def mean_rate(mode: str, shot_fps: float) -> float:
    if mode == "velocity":
        return VELOCITY_LO + (VELOCITY_HI - VELOCITY_LO) / 3.0    # mean of lo + (hi-lo)*p^2
    if mode == "slow":
        return 0.8 if shot_fps >= 50 else 1.0
    return 1.0


def rate_at(mode: str, shot_fps: float, p: float, scale: float = 1.0) -> float:
    """Playback rate at progress p (0..1) through a shot."""
    if mode == "velocity":
        return scale * (VELOCITY_LO + (VELOCITY_HI - VELOCITY_LO) * p * p)
    return scale * mean_rate(mode, shot_fps)


# -- 1. cut grid -----------------------------------------------------------------------

def _subdivide(t0: float, t1: float, beats: list[float], parts: int) -> list[float]:
    """`parts` + 1 equal steps of beat time from t0 to t1. The tracked beats inside the
    span are the knots, so a stutter hits the real beat even when the tempo breathes."""
    knots = [t0] + [b for b in beats if t0 + 0.02 < b < t1 - 0.02] + [t1]
    n = len(knots) - 1
    out = []
    for k in range(parts + 1):
        u = n * k / parts
        i = min(int(u), n - 1)
        out.append(knots[i] + (knots[i + 1] - knots[i]) * (u - i))
    return out


def cut_grid(audio: AudioAnalysis, start: float, length: float, vibe: Vibe, fps: float,
             rng: np.random.Generator) -> tuple[list[dict], dict]:
    period = 60.0 / max(audio.bpm, 1.0)
    beats = [round(float(b) - start, 4) for b in audio.beats if start - 0.02 <= b <= start + length]
    downs = {round(float(b) - start, 4) for b in audio.downbeats if start - 0.02 <= b <= start + length}
    drop = round(audio.drop - start, 4)
    drop = drop if 0.3 < drop < length - 0.3 else None

    # Loudness of each stretch, normalised inside this window.
    probe = np.linspace(0, length, 64)
    raw = np.array([audio.energy_at(start + t, start + t + period) for t in probe])
    lo_e, hi_e = float(raw.min()), float(raw.max())

    def energy(t0: float, t1: float) -> float:
        return float(np.clip((audio.energy_at(start + t0, start + t1) - lo_e)
                             / max(hi_e - lo_e, 1e-6), 0, 1))

    short, long_ = vibe.cut_seconds
    cuts = [0.0]
    t = 0.0
    while True:
        remaining = length - t
        if remaining <= long_ * 1.1:
            break
        e = energy(t, t + 2 * period)
        target = long_ - (long_ - short) * e
        options = [b for b in beats if short * 0.6 <= b - t <= long_ * 1.6 and b < length - short * 0.5]
        if not options:   # no beat in reach (beatless audio): fall back to the clock
            options = [t + target]
        scored = []
        for c in options:
            s = -1.5 * abs(math.log((c - t) / target))
            s += vibe.downbeat_bias * (c in downs)
            s += 3.0 * (drop is not None and abs(c - drop) < 0.03)
            s += float(rng.normal(0, 0.25))
            scored.append((s, c))
        best = max(scored)[1]
        if drop is not None and t + short * 0.5 < drop < best - 0.03:
            best = drop          # never let a shot run across the drop
        cuts.append(best)
        t = best
    if length - cuts[-1] < short * 0.55 and len(cuts) > 1:
        cuts.pop()
    cuts.append(length)

    frames = [int(round(c * fps)) for c in cuts]
    segs: list[dict] = []
    group = 0
    for t0, t1, f0, f1 in zip(cuts[:-1], cuts[1:], frames[:-1], frames[1:]):
        if f1 - f0 < 3:
            continue
        e = energy(t0, t1)
        base = {"energy": round(e, 3), "drop": drop is not None and abs(t0 - drop) < 0.03,
                "downbeat": t0 in downs or t0 == 0.0}
        # A stutter burst: one shot re-triggered on half (Hype) or quarter (Glitch) beats.
        parts = 4 if vibe.key == "glitch" else 2
        if (vibe.stutter and e > 0.6 and (t1 - t0) <= 2.2 * period and not base["drop"]
                and rng.random() < vibe.stutter and (f1 - f0) // parts >= 4 and segs):
            group += 1
            edges = [int(round(x * fps)) for x in _subdivide(t0, t1, beats, parts)]
            for k, (a, b) in enumerate(zip(edges[:-1], edges[1:])):
                segs.append({**base, "f0": a, "f1": b, "stutter": group,
                             "downbeat": base["downbeat"] and k == 0})
            continue
        segs.append({**base, "f0": f0, "f1": f1, "stutter": 0})

    info = {
        "beats": [int(round(b * fps)) for b in beats if b >= 0],
        "downbeats": sorted(int(round(b * fps)) for b in downs if b >= 0),
        "drop": int(round(drop * fps)) if drop is not None else None,
        "period": period,
    }
    return segs, info


# -- 2. casting ------------------------------------------------------------------------

def _pct(values: np.ndarray) -> np.ndarray:
    if values.size <= 1:
        return np.full(values.shape, 0.5)
    order = values.argsort().argsort()
    return order / (values.size - 1)


class _Pool:
    """Pool-relative features: half percentile rank, half absolute, so a reel made only
    of locked-off shots doesn't pretend one of them is an action shot."""

    def __init__(self, shots: list[Shot], vibe: Vibe):
        self.shots = shots
        n = len(shots)

        def feat(name):
            raw = np.array([getattr(s.a, name) for s in shots], float)
            return 0.5 * raw + 0.5 * _pct(raw)

        self.f = {k: feat(k) for k in ("motion", "action", "composition", "quality",
                                       "stability", "colorfulness")}
        self.intensity = 0.55 * self.f["motion"] + 0.45 * self.f["action"]
        self.base = sum(w * self.f[k] for k, w in vibe.prefer.items())
        if vibe.key == "cinematic":
            self.hook = 0.45 * self.f["composition"] + 0.4 * self.f["quality"] + 0.15 * self.intensity
        else:
            self.hook = 0.45 * self.intensity + 0.3 * self.f["composition"] + 0.25 * self.f["quality"]
        self.hero = int(np.argmax(self.base + 0.3 * self.f["quality"] + 0.2 * self.intensity))
        sig = np.array([s.a.signature or [0.0] * 128 for s in shots], float)
        self.sim = np.minimum(sig[:, None, :], sig[None, :, :]).sum(axis=2) if n else np.zeros((0, 0))


def _continuity(vibe: Vibe, p: Shot, c: Shot, sim: float) -> tuple[float, list[str]]:
    a, b = p.a, c.a
    why: list[str] = []
    dot = a.screen[0] * b.screen[0] + a.screen[1] * b.screen[1]
    moving = (abs(a.screen[0]) + abs(a.screen[1])) > 0 and (abs(b.screen[0]) + abs(b.screen[1])) > 0
    eye = math.hypot(a.subject[0] - b.subject[0], a.subject[1] - b.subject[1])
    step = abs(SCALES.get(a.scale, 1) - SCALES.get(b.scale, 1))
    s = 0.0
    if vibe.continuity == "match":
        if moving and dot > 0.5:
            s += 0.7
            why.append("carries the previous shot's screen direction (match on action)")
        elif moving and dot < -0.5:
            s -= 0.5      # reversing direction across a cut reads as crossing the line
        s += 0.45 * max(0.0, 1 - eye / 0.45)
        if eye < 0.2:
            why.append("subject sits where the eye already is")
        if step == 1:
            s += 0.25
            why.append(f"scale steps {a.scale} to {b.scale}")
        if step == 0 and a.camera == b.camera:
            s -= 0.35
        s -= 0.6 * abs(a.luma - b.luma)
        s -= 0.9 * (sim > 0.85)
    elif vibe.continuity == "contrast":
        if moving and dot < -0.3:
            s += 0.35
            why.append("flips the screen direction for impact")
        elif a.camera != b.camera:
            s += 0.25
            why.append(f"switches camera move ({a.camera} to {b.camera})")
        if step >= 1:
            s += 0.3
            why.append(f"jumps scale {a.scale} to {b.scale}")
        s += 0.3 * max(0.0, 1 - eye / 0.45)     # fast cuts still need the eye to land
        s -= 0.9 * (sim > 0.85)
    else:   # clash
        s += 0.35 * (1 - sim) + 0.25 * abs(a.luma - b.luma)
        if step >= 1:
            s += 0.15
        s -= 0.4 * (sim > 0.92)
        if sim < 0.4:
            why.append("hard clash in look against the previous shot")
    return s, why


def _cast(segs: list[dict], pool: _Pool, vibe: Vibe, fps: float, rng: np.random.Generator,
          avoid: list[list[str]], has_drop: bool) -> list[int]:
    shots = pool.shots
    n = len(shots)
    drop_idx = next((i for i, s in enumerate(segs) if s["drop"]), None)
    beam = [(0.0, [], {}, {})]    # score, sequence, uses, last index
    width = 8
    for i, seg in enumerate(segs):
        dur = (seg["f1"] - seg["f0"]) / fps
        repeat_of = None
        if seg["stutter"] and i > 0 and segs[i - 1]["stutter"] == seg["stutter"]:
            repeat_of = True
        expanded = []
        for score, seq, uses, last in beam:
            if repeat_of:
                k = seq[-1]
                expanded.append((score, seq + [k], uses, last))
                continue
            noise = rng.gumbel(size=n) * vibe.temperature
            for k, sh in enumerate(shots):
                fit = pool.base[k]
                match_w = 0.3 if vibe.key == "cinematic" else 0.6
                fit += match_w * (1 - abs(seg["energy"] - pool.intensity[k]))
                if i == 0:
                    fit += 0.8 * pool.hook[k]
                if seg["drop"]:
                    fit += 1.5 * (k == pool.hero) + 0.5 * pool.f["quality"][k]
                elif has_drop and drop_idx is not None and i < drop_idx and k == pool.hero:
                    fit -= 0.8
                if i == len(segs) - 1:
                    fit += 0.35 * (pool.f["composition"][k] if vibe.key == "cinematic" else pool.intensity[k])
                need = dur * mean_rate(vibe.speed, sh.shot_fps)
                if need > sh.window:
                    fit -= (need - sh.window) / need
                if seq:
                    cont, _ = _continuity(vibe, shots[seq[-1]], sh, pool.sim[seq[-1], k])
                    fit += cont
                u = uses.get(k, 0)
                fit -= 0.7 * u
                if k in last:
                    gap = i - last[k]
                    fit -= 2.5 if gap <= 2 else 1.0 if gap <= 4 else 0.0
                for prev in avoid:
                    if i < len(prev) and prev[i] == sh.id:
                        fit -= 1.2 if i == 0 else 0.6
                    if seq and i < len(prev) and i > 0 and prev[i - 1] == shots[seq[-1]].id and prev[i] == sh.id:
                        fit -= 0.4
                expanded.append((score + fit + noise[k], seq + [k], uses, last, k))
        nxt = []
        for item in sorted(expanded, key=lambda x: -x[0])[: width * 4]:
            if len(item) == 4:
                nxt.append(item)
                continue
            score, seq, uses, last, k = item
            u2 = dict(uses)
            u2[k] = u2.get(k, 0) + 1
            l2 = dict(last)
            l2[k] = i
            nxt.append((score, seq, u2, l2))
            if len(nxt) >= width:
                break
        beam = nxt[:width]
    return max(beam, key=lambda b: b[0])[1]


# -- 3. in-points ----------------------------------------------------------------------

def _choose_in(sh: Shot, need: float, vibe: Vibe, used: list[tuple[float, float]],
               rng: np.random.Generator) -> tuple[float, list[str]]:
    w = sh.window
    if need >= w - 1e-3:
        return 0.0, []
    c = sh.a.curves
    motion = np.array(c.get("motion", [0.0]))
    action = np.array(c.get("action", [0.0]))
    sharp = np.log1p(np.array(c.get("sharp", [1.0])))
    sharp = (sharp - sharp.min()) / max(float(np.ptp(sharp)), 1e-9)
    best, best_s, why = 0.0, -1e9, []
    for start in np.arange(0.0, w - need + 1e-6, 0.1):
        i0, i1 = int(start * AN_FPS), max(int(start * AN_FPS) + 1, int((start + need) * AN_FPS))
        s = float(sharp[i0:i1].mean()) if sharp.size > i0 else 0.0
        if any(start + 0.05 < cut < start + need - 0.05 for cut in sh.a.cuts):
            s -= 2.0
        for a, b in used:
            ov = max(0.0, min(b, start + need) - max(a, start))
            s -= 1.5 * ov / need
        reason = None
        if vibe.key == "hype" and i1 > i0 and motion.size > i0:
            energy = (motion + action)[i0:i1]
            if energy.size:
                pos = int(np.argmax(energy)) / max(energy.size, 1)
                s += 0.6 * (1 - abs(pos - 0.3) / 0.7)
                reason = "action peak lands just after the cut"
        elif vibe.key == "cinematic" and motion.size > i0:
            s -= 2.0 * float(np.std(motion[i0:i1]))
            reason = "smoothest stretch of the move"
        elif action.size > i0:
            s += float(action[i0:i1].mean()) * 2
            reason = "busiest stretch of subject motion"
        s += float(rng.normal(0, 0.05))
        if s > best_s:
            best, best_s, why = float(start), s, [reason] if reason else []
    return round(best, 3), why


# -- the plan --------------------------------------------------------------------------

def plan(shots: list[Shot], audio: AudioAnalysis, start: float, length: float, vibe: Vibe,
         seed: int, fps: float = 30.0, avoid: list[list[str]] | None = None) -> dict:
    if not shots:
        raise ValueError("No clips to cut.")
    rng = np.random.default_rng(seed)
    length = min(length, audio.duration - start)
    segs, info = cut_grid(audio, start, length, vibe, fps, rng)
    pool = _Pool(shots, vibe)
    order = _cast(segs, pool, vibe, fps, rng, avoid or [], info["drop"] is not None)

    used: dict[int, list[tuple[float, float]]] = {}
    out = []
    for i, (seg, k) in enumerate(zip(segs, order)):
        sh = shots[k]
        dur = (seg["f1"] - seg["f0"]) / fps
        reasons: list[str] = []
        transition = "cut"
        if i > 0:
            if vibe.transition == "dissolve" and seg["downbeat"] and not seg["drop"] \
                    and (segs[i - 1]["f1"] - segs[i - 1]["f0"]) >= 1.2 * fps and rng.random() < 0.6:
                transition = "dissolve"
            elif vibe.transition == "glitch" and (seg["downbeat"] or seg["energy"] > 0.7) \
                    and not (seg["stutter"] and segs[i - 1]["stutter"] == seg["stutter"]):
                transition = "glitch"
        rate = mean_rate(vibe.speed, sh.shot_fps)
        nxt_dissolve = 0
        need = dur * rate
        scale = 1.0
        if need > sh.window:
            scale = max(0.5, sh.window / need)
            reasons.append(f"window is short: played at {scale:.2f}x of the vibe's speed")
            need = dur * rate * scale
        repeat = seg["stutter"] and i > 0 and segs[i - 1]["stutter"] == seg["stutter"]
        if repeat:
            src_in = out[-1]["src_in"]
            reasons.append("stutter: re-triggered on the beat")
        else:
            src_in, why = _choose_in(sh, min(need + DISSOLVE_FRAMES / fps, sh.window), vibe,
                                     used.get(k, []), rng)
            reasons += why
            used.setdefault(k, []).append((src_in, src_in + need))
        if i == 0:
            reasons.insert(0, f"opener: strongest hook in the pool ({pool.hook[k]:.2f})")
        if seg["drop"]:
            reasons.insert(0, "on the drop" + (": the hero shot" if k == pool.hero else ""))
        if i > 0 and not repeat:
            _, why = _continuity(vibe, shots[order[i - 1]], sh, pool.sim[order[i - 1], k])
            reasons += why
        if seg["energy"] > 0.7 and pool.intensity[k] > 0.6:
            reasons.append("high-motion shot under a loud bar")
        out.append({
            "index": i, "shot": sh.id, "name": sh.name, "f0": seg["f0"], "f1": seg["f1"],
            "src_in": src_in, "mode": vibe.speed, "rate_scale": round(scale, 3),
            "shot_fps": sh.shot_fps, "transition": transition, "tail": nxt_dissolve,
            "drop": seg["drop"], "downbeat": seg["downbeat"], "stutter": seg["stutter"],
            "energy": seg["energy"], "camera": sh.a.camera, "scale": sh.a.scale,
            "reasons": reasons,
        })
    # A dissolve plays the outgoing shot on under the incoming one: book that tail.
    for i in range(1, len(out)):
        if out[i]["transition"] == "dissolve":
            out[i - 1]["tail"] = DISSOLVE_FRAMES

    used_ids = sorted({s["shot"] for s in out})
    return {
        "vibe": vibe.key, "seed": seed, "fps": fps, "start": round(start, 4),
        "length": round(length, 4), "frames": int(round(length * fps)), "bpm": round(audio.bpm, 2),
        "beats": info["beats"], "downbeats": info["downbeats"], "drop": info["drop"],
        "segments": out, "shots_used": used_ids, "order": [s["shot"] for s in out],
    }


def variations(shots: list[Shot], audio: AudioAnalysis, start: float, length: float,
               vibe: Vibe, count: int, fps: float = 30.0, base_seed: int = 1) -> list[dict]:
    plans: list[dict] = []
    for v in range(count):
        p = plan(shots, audio, start, length, vibe, base_seed + 101 * v, fps,
                 avoid=[q["order"] for q in plans])
        p["variation"] = v + 1
        plans.append(p)
    return plans
