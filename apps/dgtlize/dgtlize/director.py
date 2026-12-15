"""The director: turns analysed shots and a beat map into a cut list.

Every cut is a hard cut. The edit is carried by three decisions, made in this order:

1. Rhythm: where the cuts land. A dynamic programme over the beats of the chosen song
   section picks every cut point at once. Shot lengths follow the pace (in beats, bounded
   in seconds), get shorter as the music gets louder, accelerate over the bars before the
   drop, and hold on the drop. Cuts lean onto downbeats and harder onto 4-bar phrase lines.
   Each cut is a frame rounded from its own beat time, so a 60 s edit is still on the beat
   at the end.

2. Casting with in and out points together. A seeded beam search fills the slots in
   order. For every candidate shot it scans the in-points inside the shot's 5 s window and
   scores the span it would use (sharp, no hard cut inside, entering on movement, not
   dying before the out-point, not reusing frames already shown) together with the hand-off
   from the shot before: the camera move at the outgoing shot's out-point against the move
   at the incoming shot's in-point (direction, push or pull, on-screen speed) and where the
   subject sits on both sides of the cut. On paces that allow it, 50 fps footage may run in
   slow motion when that matches the on-screen speed across the cut better.

3. Reasons. Every decision is written down, and the reasons go into the manifest.

Variations re-seed the search and are penalised for repeating an earlier variation's
opener or slots, so they are genuinely different edits.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from .audio import AudioAnalysis
from .pace import Pace
from .vision import AN_FPS, ClipAnalysis

SCALES = {"wide": 0, "medium": 1, "close": 2}
EDGE = 0.3            # seconds of output either side of a cut that define its motion
STEP = 0.1            # in-point search step, seconds
MOVING = 0.03         # frame-lengths per second: below this, the frame reads as still
ZOOMING = 0.02        # relative scale change per second
BEAM = 6
SHORTLIST = 18        # shots fully evaluated per slot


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
    vault: dict | None = None   # ClipVault's tags, rating and flags for the file, if it knows it

    @property
    def window(self) -> float:
        return self.a.duration

    @property
    def scale(self) -> str:
        """Shot size. A face measures it; without one, ClipVault's CLIP tag beats the
        reader's busy-frame guess."""
        v = (self.vault or {}).get("scale")
        return v if v in SCALES and self.a.faces == 0 else self.a.scale


# -- 1. rhythm ------------------------------------------------------------------------

def _phrase_marks(audio: AudioAnalysis, start: float, length: float) -> set[float]:
    """Downbeats that start a 4-bar phrase, counted from the drop (drops land on phrase
    lines), or from the song's first downbeat when there is no drop."""
    downs = [float(d) for d in audio.downbeats]
    if not downs:
        return set()
    anchor = audio.drop if 0 < audio.drop < audio.duration else downs[0]
    ia = int(np.argmin([abs(d - anchor) for d in downs]))
    return {round(d - start, 4) for i, d in enumerate(downs)
            if (i - ia) % 4 == 0 and start - 0.02 <= d <= start + length + 0.02}


def rhythm(audio: AudioAnalysis, start: float, length: float, pace: Pace, fps: float,
           rng: np.random.Generator, max_shot: float = 5.0) -> tuple[list[dict], dict]:
    """Where the cuts go. `max_shot` is the longest a slot may run: the longest a shot in
    the pool can fill without being stretched (real slow motion included)."""
    period = 60.0 / max(audio.bpm, 1.0)
    beats = sorted({round(float(b) - start, 4) for b in audio.beats if start - 0.02 <= b <= start + length})
    downs = {round(float(b) - start, 4) for b in audio.downbeats if start - 0.02 <= b <= start + length}
    phrases = _phrase_marks(audio, start, length)
    drop = round(audio.drop - start, 4)
    drop = drop if 0.3 < drop < length - 0.3 else None
    zone = pace.build_bars * 4 * period

    probe = np.linspace(0, length, 64)
    raw = np.array([audio.energy_at(start + t, start + t + period) for t in probe])
    lo_e, hi_e = float(raw.min()), float(raw.max())

    def energy(t0: float, t1: float) -> float:
        return float(np.clip((audio.energy_at(start + t0, start + t1) - lo_e)
                             / max(hi_e - lo_e, 1e-6), 0, 1))

    lo_s, hi_s = pace.seconds
    hi_s = max(min(hi_s, max_shot), lo_s)
    shortest = min(max(lo_s, min(pace.beats) * period), hi_s)
    longest = max(min(hi_s, max(pace.beats) * period), shortest)
    min_dur = max(0.2, 3.0 / fps)

    def at_drop(t: float) -> bool:
        return drop is not None and abs(t - drop) < 0.03

    def in_build(t: float) -> bool:
        return drop is not None and drop - zone < t < drop - 0.01

    # Candidate cut points: the beats, half beats over the last bar into the drop on paces
    # that already cut on the beat, the drop, and a clock where the music has no beat.
    nodes = {0.0, round(length, 4), *[b for b in beats if 0.0 < b < length]}
    if drop is not None:
        nodes.add(drop)
        if min(pace.beats) <= 1.0:
            for a, b in zip(beats, beats[1:]):
                if drop - 4 * period - 0.02 <= a < drop:
                    nodes.add(round((a + b) / 2, 4))
    if len(beats) < 2:
        nodes |= {round(float(t), 4) for t in np.arange(0.25, length, 0.25)}
    nodes = sorted(n for n in nodes if 0.0 <= n <= length)

    def desired(t0: float, t1: float) -> float:
        if at_drop(t0):
            return float(np.clip(pace.drop_hold * period, lo_s, min(hi_s * 1.25, max_shot)))
        e = energy(t0, t1)
        mix = pace.energy_follow * e + (1 - pace.energy_follow) * 0.5
        want = math.exp(math.log(longest) - (math.log(longest) - math.log(shortest)) * mix)
        if in_build(t0):
            q = 1.0 - (drop - t0) / zone          # 0 at the start of the build, 1 at the drop
            want *= 2.0 ** (-2.0 * q)             # down to a quarter of the usual length
        return max(want, min_dur)

    musical = sorted({0.5, *pace.beats, *(b / 2 for b in pace.beats), *(b * 2 for b in pace.beats)})
    noise: dict[tuple[int, int], float] = {}

    def score(i: int, j: int, last: bool) -> float:
        t0, t1 = nodes[i], nodes[j]
        d = t1 - t0
        want = desired(t0, t1)
        s = -1.6 * abs(math.log(d / want))
        if len(beats) >= 2 and not last:
            nb = d / period
            allowed = [m for m in musical if m >= 1.0 or in_build(t0)]
            s -= 0.8 * min(abs(nb - m) / m for m in allowed)
        if not last:
            s += pace.phrase_bias * (0.5 * (t1 in downs) + 0.8 * (t1 in phrases))
            if not in_build(t0) and not at_drop(t0) and d < lo_s * 0.95:
                s -= 2.0                      # quicker than the pace allows outside the build
        if (i, j) not in noise:
            noise[(i, j)] = float(rng.normal(0, 0.15))
        return s + noise[(i, j)]

    gaps = [b - a for a, b in zip(nodes, nodes[1:])] or [length]
    reach = max(min(hi_s * 1.6, max_shot / 0.9), max(gaps) + 0.01)

    def solve(a: int, b: int) -> list[int]:
        """Best chain of nodes from index a to index b."""
        best = {a: 0.0}
        prev: dict[int, int] = {}
        for j in range(a + 1, b + 1):
            top, arg = -math.inf, None
            for i in range(j - 1, a - 1, -1):
                d = nodes[j] - nodes[i]
                if d > reach:
                    break
                if d < min_dur or i not in best:
                    continue
                s = best[i] + score(i, j, j == len(nodes) - 1)
                if s > top:
                    top, arg = s, i
            if arg is not None:
                best[j], prev[j] = top, arg
        if b not in best:
            return [a, b]
        chain = [b]
        while chain[-1] != a:
            chain.append(prev[chain[-1]])
        return chain[::-1]

    end = len(nodes) - 1
    if drop is not None:
        di = nodes.index(drop)
        chain = solve(0, di) + solve(di, end)[1:]
    else:
        chain = solve(0, end)
    cuts = [nodes[i] for i in chain]

    frames = [int(round(c * fps)) for c in cuts]
    segs: list[dict] = []
    for t0, t1, f0, f1 in zip(cuts[:-1], cuts[1:], frames[:-1], frames[1:]):
        segs.append({
            "f0": f0, "f1": f1, "energy": round(energy(t0, t1), 3), "drop": at_drop(t0),
            "downbeat": t0 in downs or t0 == 0.0, "phrase": t0 in phrases, "build": in_build(t0),
        })
    info = {
        "beats": [int(round(b * fps)) for b in beats if b >= 0],
        "downbeats": sorted(int(round(b * fps)) for b in downs if b >= 0),
        "phrases": sorted(int(round(b * fps)) for b in phrases if b >= 0),
        "drop": int(round(drop * fps)) if drop is not None else None,
        "period": period,
    }
    return segs, info


# -- 2. casting, with in and out points ---------------------------------------------

def _pct(values: np.ndarray) -> np.ndarray:
    if values.size <= 1:
        return np.full(values.shape, 0.5)
    order = values.argsort().argsort()
    return order / (values.size - 1)


class _Curves:
    """One shot's per-frame curves at AN_FPS, with prefix sums for span means."""

    def __init__(self, sh: Shot):
        c = sh.a.curves
        n = max(2, len(c.get("motion", [])))

        def arr(name: str, fill: float) -> np.ndarray:
            v = np.asarray(c.get(name) or [], float)
            if v.size < n:
                v = np.r_[v, np.full(n - v.size, v[-1] if v.size else fill)]
            return v[:n]

        self.n = n
        sharp = np.log1p(arr("sharp", 1.0))
        self.sharp = (sharp - sharp.min()) / max(float(np.ptp(sharp)), 1e-9)
        self.act = arr("motion", 0.0) + arr("action", 0.0)
        self.tx, self.ty, self.zoom = arr("tx", 0.0), arr("ty", 0.0), arr("zoom", 0.0)
        self.sx = arr("sx", sh.a.subject[0])
        self.sy = arr("sy", sh.a.subject[1])
        self.act_mean = float(self.act.mean())
        self.act_max = float(self.act.max())
        self.cs = {k: np.r_[0.0, np.cumsum(getattr(self, k))]
                   for k in ("sharp", "act", "tx", "ty", "zoom", "sx", "sy")}
        self.cuts = list(sh.a.cuts)

    def mean(self, key: str, i0: np.ndarray, i1: np.ndarray) -> np.ndarray:
        i0 = np.clip(np.asarray(i0), 0, self.n - 1)
        i1 = np.clip(np.maximum(np.asarray(i1), i0 + 1), 1, self.n)
        cs = self.cs[key]
        return (cs[i1] - cs[i0]) / (i1 - i0)


@dataclass
class _Option:
    """Using shot k at rate r for one slot, over every in-point."""
    k: int
    rate: float
    starts: np.ndarray
    need: float
    quality: np.ndarray
    entry: np.ndarray       # (len(starts), 5): tx, ty, zoom (on screen, per output second), sx, sy
    exit: np.ndarray
    notes: list


class _Pool:
    """Pool-relative shot features: half percentile rank, half absolute, so a reel made only
    of locked-off shots doesn't pretend one of them is an action shot."""

    def __init__(self, shots: list[Shot]):
        self.shots = shots
        self.curves = [_Curves(s) for s in shots]

        def feat(name):
            raw = np.array([getattr(s.a, name) for s in shots], float)
            return 0.5 * raw + 0.5 * _pct(raw)

        self.f = {k: feat(k) for k in ("motion", "action", "composition", "quality", "stability")}
        self.intensity = 0.55 * self.f["motion"] + 0.45 * self.f["action"]
        self.vault = [s.vault or {} for s in shots]
        # The owner's own judgement from ClipVault: stars and favourites lift a shot, and
        # a file ClipVault flagged as blurry, too dark or blown out sinks.
        self.taste = np.array([0.06 * int(v.get("rating") or 0) + 0.25 * bool(v.get("favorite"))
                               - 0.5 * len(v.get("flags") or []) for v in self.vault], float)
        self.base = (0.45 * self.f["quality"] + 0.35 * self.f["composition"] + 0.2 * self.intensity
                     + self.taste)
        self.hook = 0.45 * self.intensity + 0.3 * self.f["composition"] + 0.25 * self.f["quality"]
        self.hero = int(np.argmax(self.base + 0.3 * self.f["quality"] + 0.2 * self.intensity))
        sig = np.array([s.a.signature or [0.0] * 128 for s in shots], float)
        self.sim = np.minimum(sig[:, None, :], sig[None, :, :]).sum(axis=2) if shots else np.zeros((0, 0))

    def rates(self, k: int, pace: Pace) -> list[float]:
        if pace.slow_motion and self.shots[k].shot_fps >= 50:
            return [1.0, 0.75, 0.5]
        return [1.0]

    def option(self, k: int, rate: float, dur: float, pace: Pace) -> _Option:
        sh, cv = self.shots[k], self.curves[k]
        w = sh.window
        notes: list[str] = []
        need = dur * rate
        stretch = 1.0
        if need > w - 1e-3:
            stretch = max(0.5, w / need)
            if stretch < 0.999:
                notes.append(f"window is short: slowed to {rate * stretch:.2f}x to fill the slot")
            rate *= stretch
            need = min(w, dur * rate)
            starts = np.array([0.0])
        else:
            starts = np.arange(0.0, w - need + 1e-6, STEP)
        f = float(AN_FPS)
        a0 = np.floor(starts * f).astype(int)
        a1 = np.maximum(a0 + 1, np.floor((starts + need) * f).astype(int))
        edge = max(1, int(round(EDGE * rate * f)))

        q = 0.8 * cv.mean("sharp", a0, a1)
        for c in cv.cuts:   # a hard cut inside the span is a jump in the source
            q = q - 2.0 * ((starts + 0.05 < c) & (c < starts + need - 0.05))
        if cv.act_mean > 1e-6:
            span = cv.mean("act", a0, a1)
            if sh.a.motion + sh.a.action > 0.12:
                enter = cv.mean("act", a0, a0 + edge)
                leave = cv.mean("act", a1 - edge, a1)
                q = q + 0.3 * np.clip(enter / cv.act_mean, 0, 1.5)              # cut in on movement
                q = q - 0.4 * (leave < 0.3 * np.maximum(span, 1e-6))             # not after it dies
            q = q + (0.5 if pace.key == "drive" else 0.2) * span / max(cv.act_max, 1e-6)
        if pace.key != "drive":
            # Longer shots want a move that holds steady from in-point to out-point.
            for key in ("tx", "ty", "zoom"):
                head = cv.mean(key, a0, a0 + edge)
                tail = cv.mean(key, a1 - edge, a1)
                q = q - 0.3 * np.abs(head - tail) / (np.abs(cv.mean(key, a0, a1)) + 0.05)
        if rate < 1.0 and not notes:
            q = q - 0.15          # slow motion has to earn its place
        if stretch < 0.999:
            q = q - 2.5 * (1.0 - stretch)   # stretched to fit: blended frames, avoid

        def vec(i0, i1, j):
            return np.stack([cv.mean("tx", i0, i1) * rate, cv.mean("ty", i0, i1) * rate,
                             cv.mean("zoom", i0, i1) * rate,
                             cv.mean("sx", j, j + 1), cv.mean("sy", j, j + 1)], axis=1)

        entry = vec(a0, a0 + edge, a0)
        ex = vec(a1 - edge, a1, a1 - 1)
        return _Option(k, rate, starts, need, np.asarray(q, float), entry, ex, notes)


def _handoff(prev_exit: np.ndarray, entry: np.ndarray, weight: float) -> np.ndarray:
    """How well the outgoing move carries into each candidate in-point (vectorised)."""
    tx1, ty1, z1, sx1, sy1 = (float(v) for v in prev_exit)
    tx2, ty2, z2, sx2, sy2 = entry.T
    s1 = math.hypot(tx1, ty1)
    s2 = np.hypot(tx2, ty2)
    out = np.zeros(entry.shape[0])
    if s1 > MOVING:
        cos = (tx1 * tx2 + ty1 * ty2) / np.maximum(s1 * s2, 1e-9)
        out += np.where(s2 > MOVING, 0.8 * cos, -0.15)             # carry the direction
    else:
        out -= 0.08 * (s2 > MOVING)
    if abs(z1) > ZOOMING:
        out += np.where(np.abs(z2) > ZOOMING, np.where(np.sign(z2) == np.sign(z1), 0.5, -0.4), 0.0)
    if s1 > MOVING or abs(z1) > ZOOMING:                           # on-screen speed, matched
        sp1 = s1 + 3 * abs(z1)
        sp2 = s2 + 3 * np.abs(z2)
        out -= 0.5 * np.abs(np.log((sp1 + 0.02) / (sp2 + 0.02)))
    eye = np.hypot(sx1 - sx2, sy1 - sy2)
    out += 0.5 * np.maximum(0.0, 1 - eye / 0.4)                    # the eye lands where it was
    return weight * out


def _direction(tx: float, ty: float) -> str:
    """The camera move that makes the scene travel this way on screen."""
    if abs(tx) >= abs(ty):
        return "pan-right" if tx < 0 else "pan-left"
    return "tilt-down" if ty < 0 else "tilt-up"


def _handoff_words(prev_exit, entry, prev_rate: float, rate: float) -> list[str]:
    tx1, ty1, z1, sx1, sy1 = (float(v) for v in prev_exit)
    tx2, ty2, z2, sx2, sy2 = (float(v) for v in entry)
    s1, s2 = math.hypot(tx1, ty1), math.hypot(tx2, ty2)
    why = []
    if s1 > MOVING and s2 > MOVING and (tx1 * tx2 + ty1 * ty2) / (s1 * s2) > 0.6:
        why.append(f"carries the {_direction(tx1, ty1)} move into this shot (match on action)")
    if abs(z1) > ZOOMING and abs(z2) > ZOOMING and (z1 > 0) == (z2 > 0):
        why.append("push carried into push" if z1 > 0 else "pull carried into pull")
    if (s1 > MOVING or abs(z1) > ZOOMING) and (s2 > MOVING or abs(z2) > ZOOMING):
        sp1, sp2 = s1 + 3 * abs(z1), s2 + 3 * abs(z2)
        if abs(math.log((sp1 + 0.02) / (sp2 + 0.02))) < 0.35:
            why.append("on-screen speed matched across the cut")
    if math.hypot(sx1 - sx2, sy1 - sy2) < 0.15:
        why.append("subject lands where the eye already is")
    if rate < 0.8 and abs(rate - prev_rate) > 0.01:
        why.append(f"{rate:.2f}x slow motion to match the move")
    return why


def _pair(pool: _Pool, a: int, b: int) -> float:
    """Shot-level continuity that doesn't depend on the in-points: scale, look, jump cuts,
    and from ClipVault's tags, whether the cut jumps setting or time of day."""
    sa, sb = pool.shots[a].a, pool.shots[b].a
    step = abs(SCALES.get(pool.shots[a].scale, 1) - SCALES.get(pool.shots[b].scale, 1))
    s = 0.25 * (step == 1)
    if step == 0 and sa.camera == sb.camera:
        s -= 0.35
    s -= 0.6 * abs(sa.luma - sb.luma)
    s -= 0.9 * (pool.sim[a, b] > 0.85)
    va, vb = pool.vault[a], pool.vault[b]
    for key, w in (("setting", 0.12), ("time_of_day", 0.18)):
        if va.get(key) and vb.get(key):
            s += w if va[key] == vb[key] else -w
    return s


@dataclass
class _Pick:
    k: int
    src_in: float
    rate: float
    entry: np.ndarray
    exit: np.ndarray
    notes: list


@dataclass
class _State:
    score: float
    picks: list
    uses: dict
    last: dict
    spans: dict


def _cast(segs: list[dict], pool: _Pool, pace: Pace, fps: float, rng: np.random.Generator,
          avoid: list[list[str]]) -> list[_Pick]:
    shots = pool.shots
    n = len(shots)
    ids = [s.id for s in shots]
    drop_idx = next((i for i, s in enumerate(segs) if s["drop"]), None)
    beam = [_State(0.0, [], {}, {}, {})]
    for i, seg in enumerate(segs):
        dur = (seg["f1"] - seg["f0"]) / fps
        fit = pool.base.copy()
        fit += 0.6 * (1 - np.abs(seg["energy"] - pool.intensity))
        if i == 0:
            fit += 0.8 * pool.hook
        if seg["drop"]:
            fit[pool.hero] += 1.5
            fit += 0.5 * pool.f["quality"]
        elif drop_idx is not None and i < drop_idx:
            fit[pool.hero] -= 0.8
        if i == len(segs) - 1:
            fit += 0.35 * pool.f["composition"]
        for prev in avoid:
            if i < len(prev) and prev[i] in ids:
                fit[ids.index(prev[i])] -= 1.2 if i == 0 else 0.6

        options = {(k, r): pool.option(k, r, dur, pace) for k in range(n) for r in pool.rates(k, pace)}
        best_q = np.array([max(float(options[(k, r)].quality.max()) for r in pool.rates(k, pace))
                           for k in range(n)])
        shortlist = [int(k) for k in np.argsort(-(fit + best_q))[:SHORTLIST]]

        expanded = []
        for st in beam:
            noise = rng.gumbel(size=n) * 0.3
            prev_k = st.picks[-1].k if st.picks else None
            for k in shortlist:
                if k == prev_k and n > 1:
                    continue
                base = fit[k] + noise[k] - 0.7 * st.uses.get(k, 0)
                if k in st.last:
                    gap = i - st.last[k]
                    base -= 2.5 if gap <= 2 else 1.0 if gap <= 4 else 0.0
                if prev_k is not None:
                    base += _pair(pool, prev_k, k)
                    for prev in avoid:
                        if 0 < i < len(prev) and prev[i - 1] == ids[prev_k] and prev[i] == ids[k]:
                            base -= 0.4
                for r in pool.rates(k, pace):
                    op = options[(k, r)]
                    total = op.quality.copy()
                    if st.picks:
                        total += _handoff(st.picks[-1].exit, op.entry, pace.match)
                    for a, b in st.spans.get(k, []):
                        ov = np.maximum(0.0, np.minimum(b, op.starts + op.need) - np.maximum(a, op.starts))
                        total -= 1.5 * ov / max(op.need, 1e-6)
                    j = int(np.argmax(total))
                    expanded.append((st.score + base + float(total[j]), st, op, j))
        expanded.sort(key=lambda x: -x[0])
        nxt: list[_State] = []
        for score, st, op, j in expanded[:BEAM]:
            start = float(op.starts[j])
            uses = dict(st.uses)
            uses[op.k] = uses.get(op.k, 0) + 1
            last = dict(st.last)
            last[op.k] = i
            spans = {kk: list(v) for kk, v in st.spans.items()}
            spans.setdefault(op.k, []).append((start, start + op.need))
            pick = _Pick(op.k, start, op.rate, op.entry[j], op.exit[j], op.notes)
            nxt.append(_State(score, st.picks + [pick], uses, last, spans))
        beam = nxt
    return max(beam, key=lambda s: s.score).picks


def _in_words(pool: _Pool, k: int, start: float, need: float) -> list[str]:
    sh, cv = pool.shots[k], pool.curves[k]
    if sh.window - need < STEP:
        return []
    f = AN_FPS
    a0 = int(start * f)
    a1 = max(a0 + 1, int((start + need) * f))
    edge = max(1, int(EDGE * f))
    span = cv.act[a0:a1]
    why = []
    if span.size and cv.act_mean > 1e-6 and sh.a.motion + sh.a.action > 0.12:
        if cv.act[a0:a0 + edge].mean() >= 0.8 * cv.act_mean:
            why.append("cuts in on movement")
        if cv.act[max(a1 - edge, a0):a1].mean() >= 0.3 * max(float(span.mean()), 1e-6):
            why.append("cuts out before the move dies")
    if span.size and cv.sharp[a0:a1].mean() >= 0.75:
        why.append("sharpest stretch of the window")
    return why


# -- the plan --------------------------------------------------------------------------

def plan(shots: list[Shot], audio: AudioAnalysis, start: float, length: float, pace: Pace,
         seed: int, fps: float = 30.0, avoid: list[list[str]] | None = None) -> dict:
    if not shots:
        raise ValueError("No clips to cut.")
    rng = np.random.default_rng(seed)
    length = min(length, audio.duration - start)
    max_shot = max(s.window / (0.5 if pace.slow_motion and s.shot_fps >= 50 else 1.0) for s in shots)
    segs, info = rhythm(audio, start, length, pace, fps, rng, max_shot=max_shot)
    pool = _Pool(shots)
    picks = _cast(segs, pool, pace, fps, rng, avoid or [])

    out = []
    for i, (seg, pk) in enumerate(zip(segs, picks)):
        sh = shots[pk.k]
        dur = (seg["f1"] - seg["f0"]) / fps
        reasons: list[str] = []
        if i == 0:
            reasons.append(f"opener: strongest hook in the pool ({pool.hook[pk.k]:.2f})")
        if seg["drop"]:
            reasons.append("on the drop, held" + (": the hero shot" if pk.k == pool.hero else ""))
        elif seg["build"]:
            reasons.append("accelerating into the drop")
        elif seg["phrase"] and i > 0:
            reasons.append("cut on the 4-bar phrase line")
        elif seg["downbeat"] and i > 0:
            reasons.append("cut on the downbeat")
        reasons += pk.notes
        reasons += _in_words(pool, pk.k, pk.src_in, dur * pk.rate)
        if i > 0:
            prev = picks[i - 1]
            reasons += _handoff_words(prev.exit, pk.entry, prev.rate, pk.rate)
            a, b = shots[prev.k].scale, sh.scale
            if abs(SCALES.get(a, 1) - SCALES.get(b, 1)) == 1:
                reasons.append(f"scale steps {a} to {b}")
            va, vb = pool.vault[prev.k], pool.vault[pk.k]
            if va.get("time_of_day") and va.get("time_of_day") == vb.get("time_of_day") \
                    and va.get("setting") and va.get("setting") == vb.get("setting"):
                reasons.append(f"stays {vb['setting']}, {vb['time_of_day'].replace('_', ' ')}")
        v = pool.vault[pk.k]
        if v.get("favorite") or int(v.get("rating") or 0) >= 4:
            reasons.append("a favourite in ClipVault" if v.get("favorite") else
                           f"rated {int(v['rating'])} stars in ClipVault")
        if not reasons:
            reasons.append("best remaining fit for the slot")
        out.append({
            "index": i, "shot": sh.id, "name": sh.name, "f0": seg["f0"], "f1": seg["f1"],
            "src_in": round(pk.src_in, 3), "rate": round(pk.rate, 4), "shot_fps": sh.shot_fps,
            "transition": "cut", "drop": seg["drop"], "downbeat": seg["downbeat"],
            "phrase": seg["phrase"], "build": seg["build"], "energy": seg["energy"],
            "camera": sh.a.camera, "scale": sh.scale, "reasons": reasons,
        })

    return {
        "pace": pace.key, "seed": seed, "fps": fps, "start": round(start, 4),
        "length": round(length, 4), "frames": int(round(length * fps)), "bpm": round(audio.bpm, 2),
        "beats": info["beats"], "downbeats": info["downbeats"], "phrases": info["phrases"],
        "drop": info["drop"], "segments": out, "shots_used": sorted({s["shot"] for s in out}),
        "order": [s["shot"] for s in out],
    }


def variations(shots: list[Shot], audio: AudioAnalysis, start: float, length: float,
               pace: Pace, count: int, fps: float = 30.0, base_seed: int = 1) -> list[dict]:
    plans: list[dict] = []
    for v in range(count):
        p = plan(shots, audio, start, length, pace, base_seed + 101 * v, fps,
                 avoid=[q["order"] for q in plans])
        p["variation"] = v + 1
        plans.append(p)
    return plans
