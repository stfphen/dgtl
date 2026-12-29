// Voicing and voice leading: which actual notes play a chord, and how to get
// from one chord to the next by moving as little as possible.
//
// Parsimonious voice leading is the oldest rule in the book (keep common
// tones, move the rest by step) and the reason a progression sounds smooth
// rather than like blocks being dropped. The Neo-Riemannian moves (P, L, R)
// are the triad changes that move just one voice by a semitone or a tone,
// the moves film and ambient harmony lean on.

import { QUALITIES, chordPcs } from "./harmony.js";
import { pcOf } from "./pitch.js";

/** Pitch classes in the order they matter when voices are scarce: 3rd, 7th, root, tensions, 5th. */
function priorityPcs(chord) {
  const iv = QUALITIES[chord.quality].iv;
  const rank = (i) => {
    const ic = pcOf(i);
    if (ic === 3 || ic === 4) return 0;
    if (ic === 10 || ic === 11 || (ic === 9 && iv.length === 4 && chord.quality === "dim7")) return 1;
    if (ic === 0) return 2;
    if (ic === 7) return 4;
    return 3;
  };
  const seen = new Set();
  return [...iv]
    .sort((a, b) => rank(a) - rank(b))
    .map((i) => pcOf(chord.root + i))
    .filter((pc) => (seen.has(pc) ? false : seen.add(pc)));
}

/** The pitch classes a voicing of `voices` notes uses: drops the 5th, then the root, when voices run out; doubles the root when there are spare voices. */
export function voicingPcs(chord, voices) {
  const pcs = priorityPcs(chord);
  if (pcs.length >= voices) return pcs.slice(0, voices);
  const out = [...pcs];
  while (out.length < voices) out.push(pcOf(chord.root));
  return out;
}

/** Every way to place `pcs` as MIDI notes within [low, high], one note per pc, sorted. */
function placements(pcs, low, high) {
  const results = [];
  const options = pcs.map((pc) => {
    const list = [];
    for (let m = low; m <= high; m++) if (pcOf(m) === pc) list.push(m);
    return list;
  });
  const walk = (i, acc) => {
    if (i === options.length) {
      const sorted = [...acc].sort((a, b) => a - b);
      if (sorted[sorted.length - 1] - sorted[0] <= 19) results.push(sorted); // keep it within about an octave and a half
      return;
    }
    for (const m of options[i]) {
      if (acc.includes(m)) continue;
      acc.push(m);
      walk(i + 1, acc);
      acc.pop();
    }
  };
  walk(0, []);
  return results;
}

/** Total semitones moved between two voicings of the same size (voices matched low to high). */
export function voiceLeadingDistance(a, b) {
  const x = [...a].sort((p, q) => p - q);
  const y = [...b].sort((p, q) => p - q);
  let d = 0;
  for (let i = 0; i < Math.min(x.length, y.length); i++) d += Math.abs(x[i] - y[i]);
  return d;
}

/** A close, root-position voicing centred on `center`. */
export function voice(chord, { voices = 3, center = 62, low = 48, high = 79 } = {}) {
  const pcs = voicingPcs(chord, voices);
  const all = placements(pcs, low, high);
  const bassIsRoot = (v) => pcOf(v[0]) === pcOf(chord.root);
  let best = null;
  for (const v of all) {
    const mid = v.reduce((s, m) => s + m, 0) / v.length;
    const spread = v[v.length - 1] - v[0];
    const score = Math.abs(mid - center) + spread * 0.3 + (bassIsRoot(v) ? 0 : 3);
    if (!best || score < best.score) best = { v, score };
  }
  return best ? best.v : pcs.map((pc) => 60 + pc);
}

/** The voicing of `chord` that moves least from `prev`. */
export function voiceLead(prev, chord, { low = 48, high = 79 } = {}) {
  if (!prev?.length) return voice(chord, { low, high });
  const pcs = voicingPcs(chord, prev.length);
  let best = null;
  for (const v of placements(pcs, low, high)) {
    const d = voiceLeadingDistance(prev, v);
    if (!best || d < best.d) best = { v, d };
  }
  return best ? best.v : voice(chord, { voices: prev.length, low, high });
}

// ---------------------------------------------------------------------------
// Neo-Riemannian transformations (major and minor triads only)
// ---------------------------------------------------------------------------

/**
 * P (parallel): C <-> Cm. R (relative): C <-> Am. L (leading-tone exchange):
 * C <-> Em. Each keeps two common tones and moves one voice by a step.
 */
export function neoRiemann(chord, op) {
  const major = chord.quality === "maj";
  if (!major && chord.quality !== "min") return null;
  const r = chord.root;
  if (op === "P") return { root: r, quality: major ? "min" : "maj" };
  if (op === "R") return major ? { root: pcOf(r + 9), quality: "min" } : { root: pcOf(r + 3), quality: "maj" };
  if (op === "L") return major ? { root: pcOf(r + 4), quality: "min" } : { root: pcOf(r + 8), quality: "maj" };
  return null;
}

/** How many tones two chords share. */
export const commonTones = (a, b) => {
  const pb = new Set(chordPcs(b));
  return chordPcs(a).filter((pc) => pb.has(pc)).length;
};
