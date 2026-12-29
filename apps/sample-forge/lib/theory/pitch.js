// Pitch classes and their names. A pitch class (pc) is 0..11 with C = 0.
// Spelling follows the key, the way a musician would write it: Eb in C minor,
// D# in E major. Tonal (lib/theory is built on it) names chords from pcs.

import { Chord } from "tonal";

export const pcOf = (n) => ((Math.round(n) % 12) + 12) % 12;

const SHARPS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLATS = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

/** Keys on the flat side of the circle of fifths: F, Bb, Eb, Ab, Db, Gb major and their relative minors. */
export function prefersFlats(tonic, family = "major") {
  const major = family === "minor" ? pcOf(tonic + 3) : pcOf(tonic);
  return [5, 10, 3, 8, 1, 6].includes(major);
}

export const pcName = (pc, flats = false) => (flats ? FLATS : SHARPS)[pcOf(pc)];

export const midiToHz = (midi) => 440 * 2 ** ((midi - 69) / 12);
export const hzToMidi = (hz) => 69 + 12 * Math.log2(hz / 440);

/** Semitones from `from` up to `to`, as -6..5: the shortest way round. */
export function shortestShift(from, to) {
  const d = pcOf(to - from);
  return d >= 6 ? d - 12 : d;
}

/** Rotate a 12-bin chroma up by `semis` (bin i moves to i + semis). */
export function rotateChroma(chroma, semis) {
  const out = new Array(12).fill(0);
  for (let i = 0; i < 12; i++) out[pcOf(i + semis)] = chroma[i] || 0;
  return out;
}

/** Tonal's name for a set of pitch classes, bass first, or "" if it isn't a chord it knows. */
export function nameOfPcs(pcs, flats = false) {
  if (!pcs?.length) return "";
  const found = Chord.detect(pcs.map((p) => pcName(p, flats)));
  return found[0] || "";
}
