// Song sections from beat-level features, after Foote (2000): build a
// self-similarity matrix of the beats (harmony and loudness), slide a
// checkerboard kernel down its diagonal, and the peaks of that novelty curve
// are where one section gives way to the next. Boundaries snap to bar lines.
// Sections that sound alike get the same letter, so a verse and its return
// are both "A", and each gets an energy class against the whole track.

import { decodeChroma } from "./chords.js";

const round = (value, places) => {
  const f = 10 ** places;
  return Math.round(value * f) / f;
};

function unit(v) {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
  return n > 0 ? v.map((x) => x / n) : v.map(() => 0);
}
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);

/** Per-beat feature: chroma smoothed over a bar, unit length, and the beat's energy (0..1). */
function features(beatChroma, beatEnergy) {
  const raw = beatChroma.map((c) => (typeof c === "string" ? decodeChroma(c) : c));
  return raw.map((_, b) => {
    const sum = new Array(12).fill(0);
    for (let k = b - 2; k <= b + 1; k++) if (raw[k]) for (let i = 0; i < 12; i++) sum[i] += raw[k][i];
    return { chroma: unit(sum), energy: beatEnergy[b] ?? 0 };
  });
}

/**
 * Foote novelty with a Gaussian-tapered checkerboard kernel of half-width
 * `half` beats, as a contrast: the weighted mean similarity within the two
 * blocks either side of a beat minus the mean similarity across them. 0 is
 * "the same on both sides", 1 the most different two blocks can be.
 */
export function noveltyCurve(feats, half = 16) {
  const n = feats.length;
  const sim = (i, j) => 0.7 * dot(feats[i].chroma, feats[j].chroma) + 0.3 * (1 - Math.abs(feats[i].energy - feats[j].energy));
  const taper = (k) => Math.exp(-0.5 * ((k + 0.5) / (half / 2)) ** 2);
  let total = 0;
  for (let i = -half; i < half; i++) for (let j = -half; j < half; j++) total += taper(i < 0 ? -i - 1 : i) * taper(j < 0 ? -j - 1 : j);
  const out = new Float64Array(n);
  for (let c = half; c < n - half; c++) {
    let v = 0;
    for (let i = -half; i < half; i++) {
      for (let j = -half; j < half; j++) {
        const sign = (i < 0) === (j < 0) ? 1 : -1;
        v += sign * taper(i < 0 ? -i - 1 : i) * taper(j < 0 ? -j - 1 : j) * sim(c + i, c + j);
      }
    }
    out[c] = Math.max(0, v / (total / 2));
  }
  return out;
}

/**
 * Sections of a track: [{ startBeat, endBeat, start, end, label, energy }].
 * `beatTime(b)` maps a beat to seconds; `barOffset` is the first downbeat.
 */
export function findSegments(beatChroma, beatEnergy, { beatTime, barOffset = 0, beatsPerBar = 4, half = 16, minBeats = 16, maxSegments = 32, minContrast = 0.06 } = {}) {
  const n = beatChroma.length;
  const feats = features(beatChroma, beatEnergy);
  if (n < 2 * half + 4) return n ? label([describe(0, n)]) : [];
  const nov = noveltyCurve(feats, half);
  const values = [...nov].slice(half, n - half);
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const std = Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length);
  const threshold = Math.max(minContrast, mean + 0.5 * std);
  const peaks = [];
  for (let b = half; b < n - half; b++) {
    if (nov[b] < threshold) continue;
    let isPeak = true;
    for (let k = Math.max(0, b - minBeats / 2); k <= Math.min(n - 1, b + minBeats / 2); k++) if (nov[k] > nov[b]) isPeak = false;
    if (isPeak) peaks.push(b);
  }
  // Snap to the nearest bar line and keep sections at least minBeats long, strongest first.
  const snapped = [...new Set(peaks.map((b) => barOffset + Math.round((b - barOffset) / beatsPerBar) * beatsPerBar))]
    .filter((b) => b > 0 && b < n)
    .sort((a, b) => nov[b] - nov[a]);
  const bounds = [];
  for (const b of snapped) {
    if (bounds.length >= maxSegments - 1) break;
    if (b < minBeats / 2 || n - b < minBeats / 2) continue;
    if (bounds.every((x) => Math.abs(x - b) >= minBeats)) bounds.push(b);
  }
  // Sections change where the music gets louder or quieter: move each edge to
  // the bar line within a bar of it with the clearly biggest loudness step.
  const step = (c) => {
    if (c - beatsPerBar < 0 || c + beatsPerBar > n) return 0;
    let before = 0;
    let after = 0;
    for (let k = 0; k < beatsPerBar; k++) {
      before += feats[c - 1 - k].energy;
      after += feats[c + k].energy;
    }
    return Math.abs(after - before) / beatsPerBar;
  };
  for (let i = 0; i < bounds.length; i++) {
    const c = bounds[i];
    let best = c;
    for (const d of [c - beatsPerBar, c + beatsPerBar]) if (step(d) > Math.max(0.1, 1.5 * step(best))) best = d;
    bounds[i] = best;
  }
  bounds.sort((a, b) => a - b);
  const edges = [0, ...bounds, n];
  const segs = [];
  for (let i = 0; i + 1 < edges.length; i++) segs.push(describe(edges[i], edges[i + 1]));
  return label(segs);

  function describe(startBeat, endBeat) {
    return {
      startBeat,
      endBeat,
      start: round(beatTime ? beatTime(startBeat) : startBeat, 3),
      end: round(beatTime ? beatTime(endBeat) : endBeat, 3)
    };
  }

  function label(list) {
    const prototypes = [];
    const described = list.map((seg) => {
      const sum = new Array(12).fill(0);
      let e = 0;
      for (let b = seg.startBeat; b < seg.endBeat; b++) {
        for (let i = 0; i < 12; i++) sum[i] += feats[b].chroma[i];
        e += feats[b].energy;
      }
      return { seg, chroma: unit(sum), energy: e / Math.max(1, seg.endBeat - seg.startBeat) };
    });
    // Energy against the track's own range: a loud song's chorus is "high"
    // next to its verse, not next to some absolute level.
    const levels = described.map((d) => d.energy);
    const lo = Math.min(...levels);
    const hi = Math.max(...levels);
    const energyClass = (e) => (hi - lo < 0.15 ? "mid" : (e - lo) / (hi - lo) < 0.34 ? "low" : (e - lo) / (hi - lo) > 0.66 ? "high" : "mid");
    return described.map(({ seg, chroma, energy }) => {
      let letter = null;
      for (const p of prototypes) {
        if (dot(p.chroma, chroma) > 0.95 && Math.abs(p.energy - energy) < 0.2) {
          letter = p.letter;
          break;
        }
      }
      if (!letter) {
        letter = String.fromCharCode(65 + Math.min(7, prototypes.length));
        prototypes.push({ chroma, energy, letter });
      }
      return { ...seg, label: letter, energy: energyClass(energy) };
    });
  }
}
