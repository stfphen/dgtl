// Key matching between references: which keys sit well together and how far
// to transpose one source into another's key.
//
// The circle of fifths orders keys by how many notes they share; the Camelot
// wheel is the DJ's version of it (8B = C major, 8A = A minor; the same
// number is a relative pair, ±1 is a fifth apart). Relative keys share all
// seven notes, so a source in A minor needs no transposition to sit under C
// major: matching the family-relative tonic is enough.

import { pcOf, shortestShift } from "./pitch.js";
import { SCALES } from "./scales.js";

const family = (key) => SCALES[key.scale]?.family || (key.mode === "minor" ? "minor" : "major");
const MAJOR = [0, 2, 4, 5, 7, 9, 11];

/**
 * The tonic of the major scale whose notes the key uses: C for C major, A
 * minor and D Dorian alike. Scales that aren't a mode of major (harmonic
 * minor, blues) take the major scale they share most notes with, the
 * relative major on a tie.
 */
export function parentMajor(key) {
  const steps = SCALES[key.scale]?.steps ?? SCALES[family(key)].steps;
  const fallback = family(key) === "minor" ? 3 : 0;
  let best = { p: fallback, n: -1 };
  for (const p of [fallback, ...Array.from({ length: 12 }, (_, i) => i)]) {
    const n = steps.filter((s) => MAJOR.includes(pcOf(s - p))).length;
    if (n > best.n) best = { p, n };
  }
  return pcOf(key.tonic + best.p);
}

/** Camelot code: "8B" for C major, "8A" for A minor. */
export function camelot(key) {
  const n = pcOf(8 + 7 * parentMajor(key)) || 12;
  return `${n}${family(key) === "minor" ? "A" : "B"}`;
}

/** Steps around the circle of fifths between two keys' parent majors (0..6). */
export function fifthsDistance(a, b) {
  const pa = pcOf(7 * parentMajor(a));
  const pb = pcOf(7 * parentMajor(b));
  const d = pcOf(pb - pa);
  return Math.min(d, 12 - d);
}

/**
 * How well two keys sit together, 0..1: same or relative 1, a fifth apart
 * 0.85, parallel (C major / C minor) 0.7, then falling with distance.
 */
export function compatibility(a, b) {
  if (!a || !b) return 0.5;
  const d = fifthsDistance(a, b);
  if (d === 0) return 1;
  if (pcOf(a.tonic) === pcOf(b.tonic)) return 0.7;
  if (d === 1) return 0.85;
  return Math.max(0, 0.6 - 0.12 * (d - 2));
}

/**
 * Semitones (-6..5) that move a source key onto a target key, treating keys
 * that share their notes (relatives, modes of one scale) as one key. Unsure keys (confidence below 0.15) aren't moved:
 * a wrong guess would put a correct source out of key.
 */
export function keyShift(source, target) {
  if (!source || !target) return 0;
  if ((source.confidence ?? 1) < 0.15 || (target.confidence ?? 1) < 0.15) return 0;
  return shortestShift(parentMajor(source), parentMajor(target));
}
