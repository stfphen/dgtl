// Scales and modes. A key here is { tonic: pc, scale: id }. Each scale belongs
// to a family, major or minor: the family decides how roman numerals are read
// (against the major scale or the natural minor) and which keys count as
// relatives when references are matched.
//
// Steps are semitones above the tonic. tests/theory.test.js checks every one
// against Tonal's scale dictionary.

import { pcOf } from "./pitch.js";

export const SCALES = {
  major: { label: "Major", family: "major", tonal: "major", steps: [0, 2, 4, 5, 7, 9, 11], blurb: "Bright and settled." },
  minor: { label: "Minor", family: "minor", tonal: "aeolian", steps: [0, 2, 3, 5, 7, 8, 10], blurb: "Natural minor: the home of most beats." },
  dorian: { label: "Dorian", family: "minor", tonal: "dorian", steps: [0, 2, 3, 5, 7, 9, 10], blurb: "Minor with a raised 6th: soulful, for neo-soul, lo-fi and funk." },
  phrygian: { label: "Phrygian", family: "minor", tonal: "phrygian", steps: [0, 1, 3, 5, 7, 8, 10], blurb: "Minor with a flat 2nd: dark and tense, for trap, drill and film." },
  harmonicMinor: { label: "Harmonic minor", family: "minor", tonal: "harmonic minor", steps: [0, 2, 3, 5, 7, 8, 11], blurb: "Minor with a leading tone: dramatic cadences, drill." },
  melodicMinor: { label: "Melodic minor", family: "minor", tonal: "melodic minor", steps: [0, 2, 3, 5, 7, 9, 11], blurb: "Jazz minor: smooth and sophisticated." },
  lydian: { label: "Lydian", family: "major", tonal: "lydian", steps: [0, 2, 4, 6, 7, 9, 11], blurb: "Major with a raised 4th: dreamy, for ambient and film." },
  mixolydian: { label: "Mixolydian", family: "major", tonal: "mixolydian", steps: [0, 2, 4, 5, 7, 9, 10], blurb: "Major with a flat 7th: bluesy, for gospel, funk and house." },
  majorPentatonic: { label: "Major pentatonic", family: "major", tonal: "major pentatonic", steps: [0, 2, 4, 7, 9], blurb: "Five notes, no half steps: nothing can clash." },
  minorPentatonic: { label: "Minor pentatonic", family: "minor", tonal: "minor pentatonic", steps: [0, 3, 5, 7, 10], blurb: "Five-note minor: soul, rap and rock hooks." },
  blues: { label: "Blues", family: "minor", tonal: "minor blues", steps: [0, 3, 5, 6, 7, 10], blurb: "Minor pentatonic plus the flat 5th." }
};
export const SCALE_IDS = Object.keys(SCALES);

/** The reference scale roman numerals are read against: major, or natural minor. */
export const FAMILY_STEPS = { major: SCALES.major.steps, minor: SCALES.minor.steps };

export const scaleOf = (key) => SCALES[key?.scale] || SCALES.minor;
export const familyOf = (key) => scaleOf(key).family;

/** The key's pitch classes, tonic first. */
export const scalePcs = (key) => scaleOf(key).steps.map((s) => pcOf(key.tonic + s));

export const inScale = (pc, key) => scalePcs(key).includes(pcOf(pc));

/** Which degree (0-based) of the key a pitch class is, or -1. */
export const degreeOf = (pc, key) => scaleOf(key).steps.indexOf(pcOf(pc - key.tonic));

/** The nearest pitch class in the key (ties go down, the gentler move). */
export function snapToScale(pc, key) {
  if (inScale(pc, key)) return pcOf(pc);
  for (let d = 1; d <= 6; d++) {
    if (inScale(pc - d, key)) return pcOf(pc - d);
    if (inScale(pc + d, key)) return pcOf(pc + d);
  }
  return pcOf(pc);
}

/**
 * Move a MIDI note by `degrees` steps along the key (2 = up a third in the
 * scale). Off-key notes are snapped into the key first.
 */
export function stepDegrees(midi, degrees, key) {
  const steps = scaleOf(key).steps;
  const n = steps.length;
  const rel = Math.round(midi) - key.tonic;
  const octave = Math.floor(rel / 12);
  const pc = pcOf(rel);
  let idx = steps.indexOf(pc);
  if (idx < 0) idx = steps.indexOf(pcOf(snapToScale(pc + key.tonic, key) - key.tonic));
  const target = idx + degrees;
  const o = Math.floor(target / n);
  const i = ((target % n) + n) % n;
  return key.tonic + (octave + o) * 12 + steps[i];
}

/** The analysis key ({tonic, mode}) as a key for this module. */
export const keyFromAnalysis = (k) => (k ? { tonic: pcOf(k.tonic), scale: k.mode === "minor" ? "minor" : "major", confidence: k.confidence ?? 1 } : null);
