// Consonance: how well notes sit together, and how well a slice of audio
// fits a chord.
//
// Two measures:
// - the classical ranking of intervals (perfect consonances, imperfect
//   consonances, dissonances), used where a rule needs a yes or no;
// - sensory roughness after Plomp & Levelt (1965) in Sethares' formulation
//   (Tuning, Timbre, Spectrum, Scale, 1998): beating between the partials of
//   two harmonic tones. It is what makes a minor second grind and a fifth
//   blend, and it scores pitch-class clashes between layers.

import { chordPcs, chordProfile } from "./harmony.js";
import { midiToHz, pcOf, rotateChroma } from "./pitch.js";

/** Interval class (0..11 semitones) -> "perfect" | "imperfect" | "dissonant". */
export function intervalClass(semis) {
  const ic = pcOf(semis);
  if (ic === 0 || ic === 7 || ic === 5) return "perfect"; // the fourth counts as consonant above a bass in pop harmony
  if (ic === 3 || ic === 4 || ic === 8 || ic === 9) return "imperfect";
  return "dissonant";
}

function dissonancePair(f1, a1, f2, a2) {
  const s = 0.24 / (0.021 * Math.min(f1, f2) + 19);
  const d = Math.abs(f2 - f1);
  return a1 * a2 * (Math.exp(-3.5 * s * d) - Math.exp(-5.75 * s * d));
}

/** Sethares roughness of two harmonic tones (6 partials, amplitudes 0.88^k). */
export function roughness(midiA, midiB, partials = 6) {
  const fa = midiToHz(midiA);
  const fb = midiToHz(midiB);
  let sum = 0;
  for (let i = 1; i <= partials; i++) {
    for (let j = 1; j <= partials; j++) sum += dissonancePair(fa * i, 0.88 ** (i - 1), fb * j, 0.88 ** (j - 1));
  }
  return sum;
}

/**
 * Roughness of each interval class at middle C, normalised so the worst is 1.
 * Inversions are averaged (a pitch class pair can sound either way up).
 */
export const IC_ROUGHNESS = (() => {
  const raw = [];
  for (let ic = 0; ic < 12; ic++) raw.push((roughness(60, 60 + ic) + roughness(60, 60 + 12 - ic)) / 2);
  const base = raw[0];
  const adj = raw.map((r) => Math.max(0, r - base));
  const top = Math.max(...adj);
  return adj.map((r) => r / top);
})();

/**
 * How well a 12-bin chroma fits a chord, 0..1: the cosine between the chroma
 * and the chord's tone profile, cut by the share of energy on notes outside
 * the chord, weighted double when that note sits a semitone off a chord
 * tone (the clash you hear most).
 */
export function chordFit(chroma, chord) {
  const total = chroma.reduce((s, v) => s + Math.max(0, v), 0);
  if (!(total > 1e-9)) return 0;
  const profile = chordProfile(chord);
  let dot = 0;
  let nc = 0;
  let np = 0;
  for (let i = 0; i < 12; i++) {
    dot += chroma[i] * profile[i];
    nc += chroma[i] * chroma[i];
    np += profile[i] * profile[i];
  }
  const cos = dot / Math.sqrt(nc * np);
  const tones = new Set(chordPcs(chord));
  let clash = 0;
  for (let pc = 0; pc < 12; pc++) {
    if (tones.has(pc)) continue;
    const nearTone = tones.has(pcOf(pc + 1)) || tones.has(pcOf(pc - 1));
    clash += (Math.max(0, chroma[pc]) / total) * (nearTone ? 1 : 0.5);
  }
  return Math.max(0, Math.min(1, cos * (1 - 0.6 * clash)));
}

/**
 * The transposition (within ±maxShift semitones) that makes a chroma fit a
 * chord best. Smaller shifts are preferred: every semitone of varispeed is
 * audible as a change of colour.
 */
export function bestShiftToFit(chroma, chord, maxShift = 5) {
  let best = { shift: 0, fit: chordFit(chroma, chord), score: -Infinity };
  for (let s = -maxShift; s <= maxShift; s++) {
    const fit = chordFit(rotateChroma(chroma, s), chord);
    const score = fit - 0.015 * Math.abs(s);
    if (score > best.score) best = { shift: s, fit, score };
  }
  return { shift: best.shift, fit: best.fit };
}

/** Clash between two chromas (two layers sounding at once), 0 (blend) .. 1 (grind). */
export function chromaClash(a, b) {
  const sa = a.reduce((s, v) => s + Math.max(0, v), 0);
  const sb = b.reduce((s, v) => s + Math.max(0, v), 0);
  if (!(sa > 1e-9) || !(sb > 1e-9)) return 0;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    if (a[i] <= 0) continue;
    for (let j = 0; j < 12; j++) if (b[j] > 0) sum += a[i] * b[j] * IC_ROUGHNESS[pcOf(j - i)];
  }
  return Math.min(1, sum / (sa * sb));
}

/** A one-hot-ish chroma for a set of MIDI notes or pitch classes (for comparing pitched events). */
export function chromaOfPcs(pcs, weight = 1) {
  const out = new Array(12).fill(0);
  for (const p of pcs) out[pcOf(p)] += weight;
  return out;
}
