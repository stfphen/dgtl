// Harmony: chords, roman numerals, harmonic function and progressions.
//
// A chord is { root: pc, quality } plus, once placed in a key, its roman
// numeral and function. Roman numerals are read against the key's family
// scale (major, or natural minor), so "VI" in A minor is F major and "bVI" in
// C major is Ab major: the way producers and most pop/jazz texts write them.
//
// Function follows Riemann's three roles, as taught in common-practice and
// pop harmony: Tonic (T, home), Predominant (PD, moving away) and Dominant
// (D, wanting home). A progression is plausible when it moves T -> PD -> D -> T
// and its last chord cadences back into its first, which is what makes a loop
// sound like it resolves at the seam.

import { parentMajor } from "./keymatch.js";
import { pcOf, pcName } from "./pitch.js";
import { FAMILY_STEPS, familyOf, scaleOf, scalePcs } from "./scales.js";

// Intervals above the root. Names follow Tonal's chord symbols.
export const QUALITIES = {
  maj: { iv: [0, 4, 7], tonal: "M", minorish: false },
  min: { iv: [0, 3, 7], tonal: "m", minorish: true },
  dim: { iv: [0, 3, 6], tonal: "dim", minorish: true },
  aug: { iv: [0, 4, 8], tonal: "aug", minorish: false },
  sus2: { iv: [0, 2, 7], tonal: "sus2", minorish: false },
  sus4: { iv: [0, 5, 7], tonal: "sus4", minorish: false },
  5: { iv: [0, 7], tonal: "5", minorish: false },
  7: { iv: [0, 4, 7, 10], tonal: "7", minorish: false },
  maj7: { iv: [0, 4, 7, 11], tonal: "maj7", minorish: false },
  m7: { iv: [0, 3, 7, 10], tonal: "m7", minorish: true },
  mMaj7: { iv: [0, 3, 7, 11], tonal: "mMaj7", minorish: true },
  m7b5: { iv: [0, 3, 6, 10], tonal: "m7b5", minorish: true },
  dim7: { iv: [0, 3, 6, 9], tonal: "dim7", minorish: true },
  "maj7#5": { iv: [0, 4, 8, 11], tonal: "maj7#5", minorish: false },
  9: { iv: [0, 4, 7, 10, 14], tonal: "9", minorish: false },
  maj9: { iv: [0, 4, 7, 11, 14], tonal: "maj9", minorish: false },
  m9: { iv: [0, 3, 7, 10, 14], tonal: "m9", minorish: true },
  13: { iv: [0, 4, 7, 10, 14, 21], tonal: "13", minorish: false }
};

// How much each chord tone defines the chord, for chroma matching and
// voicing priority: the third and seventh say "major/minor/dominant", the
// root anchors, the fifth is the most expendable.
const TONE_WEIGHT = { 0: 1, 3: 0.9, 4: 0.9, 6: 0.8, 7: 0.75, 8: 0.8, 2: 0.6, 5: 0.6, 9: 0.6, 10: 0.65, 11: 0.65 };

export const chordPcs = (chord) => [...new Set(QUALITIES[chord.quality].iv.map((i) => pcOf(chord.root + i)))];

/** A 12-bin weight profile of the chord's tones (root 1, third 0.9, fifth 0.75, sevenths 0.65, tensions less). */
export function chordProfile(chord) {
  const out = new Array(12).fill(0);
  for (const i of QUALITIES[chord.quality].iv) {
    const ic = pcOf(i);
    const w = i >= 12 ? 0.45 : TONE_WEIGHT[ic] ?? 0.5;
    out[pcOf(chord.root + i)] = Math.max(out[pcOf(chord.root + i)], w);
  }
  return out;
}

export function chordName(chord, flats = false) {
  const q = QUALITIES[chord.quality];
  const symbol = q.tonal === "M" ? "" : q.tonal;
  return `${pcName(chord.root, flats)}${symbol}`;
}

// ---------------------------------------------------------------------------
// Roman numerals
// ---------------------------------------------------------------------------

const NUMERALS = ["I", "II", "III", "IV", "V", "VI", "VII"];
const ROMAN_RE = /^([b#]*)(VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)(°|ø|\+)?([a-z0-9#]*)(?:\/(.+))?$/;

function qualityFromRoman(upper, symbol, suffix) {
  if (symbol === "ø") return "m7b5";
  if (symbol === "°") return suffix === "7" ? "dim7" : "dim";
  if (symbol === "+") return suffix === "maj7" ? "maj7#5" : "aug";
  if (["sus2", "sus4", "5"].includes(suffix)) return suffix;
  if (upper) return { "": "maj", 7: "7", maj7: "maj7", 9: "9", maj9: "maj9", 13: "13" }[suffix] ?? null;
  return { "": "min", 7: "m7", 9: "m9", maj7: "mMaj7" }[suffix] ?? null;
}

/**
 * Read a roman numeral in a key: "bVII", "ii7", "V7/vi", "iiø7", "IVmaj7".
 * Returns { root, quality, roman } or null if it can't be read.
 */
export function parseRoman(text, key) {
  const m = ROMAN_RE.exec(String(text || "").trim());
  if (!m) return null;
  const [, acc, numeral, symbol = "", suffix, of] = m;
  const quality = qualityFromRoman(numeral === numeral.toUpperCase(), symbol, suffix);
  if (!quality) return null;
  const alt = [...acc].reduce((s, c) => s + (c === "b" ? -1 : 1), 0);
  const degree = NUMERALS.indexOf(numeral.toUpperCase());
  let base = key.tonic;
  if (of) {
    // An applied chord: V7/vi is the V7 of vi's root.
    const target = parseRoman(of, key);
    if (!target) return null;
    base = target.root;
    return { root: pcOf(base + FAMILY_STEPS.major[degree] + alt), quality, roman: String(text).trim(), applied: true };
  }
  const steps = FAMILY_STEPS[familyOf(key)];
  return { root: pcOf(base + steps[degree] + alt), quality, roman: String(text).trim() };
}

/** The roman numeral of a chord in a key (flats preferred for chromatic roots, as in bVI, bVII). */
export function romanOf(chord, key) {
  const family = familyOf(key);
  const steps = FAMILY_STEPS[family];
  const interval = pcOf(chord.root - key.tonic);
  let degree = steps.indexOf(interval);
  let acc = "";
  if (degree < 0) {
    // Chromatic roots: flats in major (bIII, bVI, bVII), raised degrees in
    // minor (#vi° in Dorian, #vii° in harmonic minor, a Picardy #III).
    const raised = family === "minor" ? [4, 9, 11].includes(interval) : interval === 6 && QUALITIES[chord.quality].minorish;
    const order = raised ? [["#", -1], ["b", 1]] : [["b", 1], ["#", -1]];
    for (const [sign, delta] of order) {
      const d = steps.indexOf(pcOf(interval + delta));
      if (d >= 0) {
        degree = d;
        acc = sign;
        break;
      }
    }
  }
  const q = QUALITIES[chord.quality];
  const numeral = q.minorish ? NUMERALS[degree].toLowerCase() : NUMERALS[degree];
  const suffix = {
    maj: "", min: "", dim: "°", aug: "+", sus2: "sus2", sus4: "sus4", 5: "5",
    7: "7", maj7: "maj7", m7: "7", mMaj7: "maj7", m7b5: "ø7", dim7: "°7", "maj7#5": "+maj7",
    9: "9", maj9: "maj9", m9: "9", 13: "13"
  }[chord.quality];
  return `${acc}${numeral}${suffix}`;
}

// ---------------------------------------------------------------------------
// Function
// ---------------------------------------------------------------------------

/**
 * T, PD or D for a chord in a key, from the interval of its root above the
 * tonic. vi in major is a tonic substitute (Riemann's Tp); VI in minor leads
 * on (PD); bVII and VII act as dominants (the subtonic "backdoor" cadence).
 */
export function functionOf(chord, key) {
  const i = pcOf(chord.root - key.tonic);
  const major = familyOf(key) === "major";
  if (i === 0) return "T";
  if (i === 3 || i === 4) return "T";
  if (i === 9) return major ? "T" : "PD";
  if (i === 7 || i === 10 || i === 11 || i === 6) return "D";
  return "PD"; // 1 (bII), 2 (ii), 5 (IV/iv), 8 (VI/bVI)
}

/**
 * The notes a key harmonises with: its own seven, or for a five- or six-note
 * scale (pentatonic, blues) its family's seven, the way a pentatonic melody
 * is harmonised.
 */
export function harmonyPcs(key) {
  if (scaleOf(key).steps.length === 7) return scalePcs(key);
  return FAMILY_STEPS[familyOf(key)].map((s) => pcOf(key.tonic + s));
}

/** Every chord tone is in the key. */
export const isDiatonic = (chord, key) => {
  const pcs = harmonyPcs(key);
  return chordPcs(chord).every((pc) => pcs.includes(pc));
};

/** Place a chord in a key: add its roman numeral, function and whether it's borrowed. */
export function placeChord(chord, key) {
  return { root: pcOf(chord.root), quality: chord.quality, roman: romanOf(chord, key), fn: functionOf(chord, key), borrowed: !isDiatonic(chord, key) };
}

// ---------------------------------------------------------------------------
// The chord palette of a key
// ---------------------------------------------------------------------------

function classify(intervals) {
  const sig = intervals.map((i) => pcOf(i)).join(",");
  for (const [quality, q] of Object.entries(QUALITIES)) {
    if (q.iv.length === intervals.length && q.iv.map((i) => pcOf(i)).join(",") === sig) return quality;
  }
  return null;
}

/**
 * The chords built by stacking thirds on each degree of the key (triads, or
 * sevenths). Five- and six-note scales borrow their family's seven-note
 * parent, the way a producer harmonises a pentatonic melody.
 */
export function diatonicChords(key, { sevenths = false } = {}) {
  let steps = scaleOf(key).steps;
  if (steps.length !== 7) steps = FAMILY_STEPS[familyOf(key)];
  const out = [];
  for (let d = 0; d < 7; d++) {
    const stack = [0, 2, 4, ...(sevenths ? [6] : [])].map((k) => {
      const s = steps[(d + k) % 7] + (d + k >= 7 ? 12 : 0);
      return s - steps[d];
    });
    const quality = classify(stack);
    if (!quality) continue;
    out.push(placeChord({ root: pcOf(key.tonic + steps[d]), quality }, key));
  }
  return out;
}

/**
 * Chords borrowed from the parallel mode (modal interchange): the minor iv,
 * bVI, bVII and bIII in a major key; the Dorian IV, the harmonic-minor V and
 * the Phrygian bII in a minor one.
 */
export function borrowedChords(key, { sevenths = false } = {}) {
  const family = familyOf(key);
  const list =
    family === "major"
      ? sevenths ? ["iv7", "bVImaj7", "bVII7", "bIIImaj7", "v7"] : ["iv", "bVI", "bVII", "bIII", "v"]
      : sevenths ? ["IV7", "V7", "bIImaj7", "I"] : ["IV", "V", "bII", "I"];
  return list
    .map((r) => parseRoman(r, key))
    .filter(Boolean)
    .map((c) => ({ ...placeChord(c, key), borrowed: true }));
}

/** Applied dominants: V7 of ii, iii, IV, V and vi (or the minor-key equivalents). */
export function secondaryDominants(key) {
  const targets = familyOf(key) === "major" ? ["ii", "iii", "IV", "V", "vi"] : ["iv", "v", "VI", "III"];
  return targets
    .map((t) => {
      const c = parseRoman(`V7/${t}`, key);
      return c ? { ...placeChord(c, key), roman: `V7/${t}`, fn: "D", borrowed: true, applied: true } : null;
    })
    .filter(Boolean);
}

// ---------------------------------------------------------------------------
// Progressions
// ---------------------------------------------------------------------------

/**
 * Named progressions, written as roman numerals in their family. Every one is
 * standard repertoire: the tags say where it's heard.
 */
export const PROGRESSIONS = [
  { id: "axis", label: "I–V–vi–IV (the axis)", family: "major", romans: ["I", "V", "vi", "IV"], tags: ["pop", "house"] },
  { id: "sensitive", label: "vi–IV–I–V", family: "major", romans: ["vi", "IV", "I", "V"], tags: ["pop", "house", "ukg"] },
  { id: "doo-wop", label: "I–vi–IV–V (doo-wop)", family: "major", romans: ["I", "vi", "IV", "V"], tags: ["soul", "lofi"] },
  { id: "jazz-251", label: "ii7–V7–Imaj7", family: "major", romans: ["ii7", "V7", "Imaj7", "Imaj7"], tags: ["jazz", "lofi", "neosoul"] },
  { id: "lofi-1625", label: "Imaj7–vi7–ii7–V7", family: "major", romans: ["Imaj7", "vi7", "ii7", "V7"], tags: ["lofi", "jazz", "boombap"] },
  { id: "neo-soul", label: "ii9–V13–Imaj9", family: "major", romans: ["ii9", "V13", "Imaj9", "Imaj9"], tags: ["neosoul", "lofi"] },
  { id: "royal-road", label: "IVmaj7–V7–iii7–vi7 (royal road)", family: "major", romans: ["IVmaj7", "V7", "iii7", "vi7"], tags: ["pop", "lofi", "ukg"] },
  { id: "gospel-plagal", label: "I–IV–iv–I (minor plagal)", family: "major", romans: ["I", "IV", "iv", "I"], tags: ["soul", "gospel", "cinematic"] },
  { id: "mixo-vamp", label: "I–bVII–IV–I", family: "major", romans: ["I", "bVII", "IV", "I"], tags: ["house", "rock", "gospel"] },
  { id: "lydian-float", label: "Imaj7–II (Lydian)", family: "major", romans: ["Imaj7", "II"], tags: ["ambient", "cinematic"] },
  { id: "epic-minor", label: "i–VI–III–VII", family: "minor", romans: ["i", "VI", "III", "VII"], tags: ["cinematic", "trap", "pop"] },
  { id: "andalusian", label: "i–VII–VI–V (Andalusian)", family: "minor", romans: ["i", "VII", "VI", "V"], tags: ["cinematic", "drill", "flamenco"] },
  { id: "minor-soul", label: "i7–iv7", family: "minor", romans: ["i7", "iv7"], tags: ["boombap", "lofi", "soul", "house"] },
  { id: "dorian-vamp", label: "i7–IV7 (Dorian)", family: "minor", romans: ["i7", "IV7"], tags: ["neosoul", "funk", "lofi", "house"] },
  { id: "trap-two", label: "i–VI", family: "minor", romans: ["i", "VI"], tags: ["trap", "drill", "boombap"] },
  { id: "drill", label: "i–VI–V (harmonic minor)", family: "minor", romans: ["i", "VI", "V", "V"], tags: ["drill", "trap", "cinematic"] },
  { id: "phrygian", label: "i–bII (Phrygian)", family: "minor", romans: ["i", "bII"], tags: ["trap", "drill", "cinematic"] },
  { id: "minor-cadence", label: "i–iv–v–i", family: "minor", romans: ["i", "iv", "v", "i"], tags: ["boombap", "soul"] },
  { id: "ukg-minor", label: "i9–VImaj7–iv9–v9", family: "minor", romans: ["i9", "VImaj7", "iv9", "v9"], tags: ["ukg", "house", "neosoul"] },
  { id: "deep-house", label: "i7–v7", family: "minor", romans: ["i7", "v7"], tags: ["house", "ukg"] },
  { id: "dark-descent", label: "i–VII–VI–VII", family: "minor", romans: ["i", "VII", "VI", "VII"], tags: ["trap", "cinematic", "boombap"] },
  { id: "vamp-minor", label: "i7 (one-chord vamp)", family: "minor", romans: ["i7"], tags: ["house", "ambient", "glitch", "funk"] },
  { id: "vamp-major", label: "Imaj7 (one-chord vamp)", family: "major", romans: ["Imaj7"], tags: ["ambient", "house"] }
];
export const PROGRESSION_IDS = PROGRESSIONS.map((p) => p.id);

/**
 * A named progression's chords in a key. A progression from the key's own
 * family is read from its tonic. One from the other family is read in the
 * major or minor scale that shares the key's notes: a minor progression in C
 * major is read in A minor, a major one in D Dorian is read in C major.
 */
export function progressionChords(id, key) {
  const p = PROGRESSIONS.find((x) => x.id === id);
  if (!p) return null;
  let home = key;
  if (p.family !== familyOf(key)) {
    const parent = parentMajor(key);
    home = p.family === "minor" ? { tonic: pcOf(parent + 9), scale: "minor" } : { tonic: parent, scale: "major" };
  }
  return p.romans.map((r) => placeChord(parseRoman(r, home), key));
}

/**
 * The library's progressions (or a style's pool) as options for a key: each
 * with its chords, how many fall outside the key, and whether it comes from
 * the other family (so its home chord isn't the key's tonic).
 */
export function progressionOptions(key, ids = PROGRESSION_IDS) {
  return ids
    .map((id) => {
      const p = PROGRESSIONS.find((x) => x.id === id);
      if (!p) return null;
      const chords = progressionChords(id, key);
      return { id, label: p.label, chords, borrowed: chords.filter((c) => c.borrowed).length, crossFamily: p.family !== familyOf(key) };
    })
    .filter(Boolean);
}

// Function to function: how likely each move is in common-practice and pop
// harmony. T -> PD -> D -> T is the strong path; PD -> T is the plagal
// ("amen") cadence; D -> PD is a retrogression, allowed but rare.
export const TRANSITIONS = {
  T: { T: 0.25, PD: 0.5, D: 0.25 },
  PD: { T: 0.3, PD: 0.15, D: 0.55 },
  D: { T: 0.75, PD: 0.15, D: 0.1 }
};

const sameChord = (a, b) => a.root === b.root && a.quality === b.quality;

/** A loop's distinct chord changes: repeats merged, and the last chord dropped if it is the first again. */
export function chordChanges(chords) {
  const out = [];
  for (const c of chords || []) if (!out.length || !sameChord(out[out.length - 1], c)) out.push(c);
  if (out.length > 1 && sameChord(out[0], out[out.length - 1])) out.pop();
  return out;
}

/**
 * How well a looped progression follows function grammar, 0..1: the
 * geometric mean of its transitions (held chords merged; the last chord
 * moving back to the first included), plus a bonus for a cadence: most when
 * it lands on the loop seam, less when it sits inside the loop.
 */
export function progressionPlausibility(chords, key) {
  const changes = chordChanges(chords);
  if (!changes.length) return 0;
  if (changes.length === 1) return 0.7; // a vamp is fine, it just doesn't move
  const fns = changes.map((c) => c.fn || functionOf(c, key));
  let logSum = 0;
  let cadence = 0;
  for (let i = 0; i < fns.length; i++) {
    const next = (i + 1) % fns.length;
    logSum += Math.log(TRANSITIONS[fns[i]][fns[next]] / 0.75);
    if (fns[next] === "T" && (fns[i] === "D" || fns[i] === "PD") && changes[next].root === key.tonic) cadence = Math.max(cadence, next === 0 ? 0.15 : 0.08);
  }
  return Math.max(0, Math.min(1, Math.exp(logSum / fns.length) + cadence));
}

/**
 * A new progression in a key, by function grammar. Starts on the tonic and
 * ends on a chord that cadences into it, so the loop resolves at its seam.
 * `colour` (0..1) is how often a borrowed chord may replace a diatonic one.
 * Draws `tries` candidates and keeps the most plausible one.
 */
export function generateProgression(rng, key, { length = 4, sevenths = false, colour = 0.15, tries = 16 } = {}) {
  const diatonic = diatonicChords(key, { sevenths });
  const borrowed = borrowedChords(key, { sevenths });
  const byFn = (fn, pool) => pool.filter((c) => c.fn === fn);
  const tonic = diatonic[0];
  let best = null;
  for (let t = 0; t < tries; t++) {
    const chords = [tonic];
    for (let i = 1; i < length; i++) {
      const prev = chords[i - 1].fn;
      let fn = rng.weighted(Object.entries(TRANSITIONS[prev]));
      if (i === length - 1 && length > 1) fn = rng.weighted([["D", 0.65], ["PD", 0.35]]);
      const useBorrowed = rng.chance(colour) && byFn(fn, borrowed).length;
      const pool = useBorrowed ? byFn(fn, borrowed) : byFn(fn, diatonic);
      const options = (pool.length ? pool : diatonic).filter((c) => !(c.root === chords[i - 1].root && c.quality === chords[i - 1].quality));
      chords.push(rng.pick(options.length ? options : diatonic));
    }
    // Variety: four bars should hold at least three different chords, or
    // the "progression" is a two-chord loop played twice.
    const distinct = new Set(chords.map((c) => `${c.root}:${c.quality}`)).size;
    const variety = 0.1 * Math.max(0, Math.min(length, 3) - distinct);
    const score = progressionPlausibility(chords, key) - variety + rng.float(0, 0.05);
    if (!best || score > best.score) best = { chords, score };
  }
  return best.chords;
}

/**
 * Lay chords out on the bars: one per bar ("bar"), one per two bars
 * ("2bars") or two per bar ("half"), cycling when there are more bars than
 * chords. Returns [{ startBeat, beats, chord }] covering every beat.
 */
export function progressionTimeline(chords, { bars, beatsPerBar = 4, rhythm = "bar" } = {}) {
  const total = bars * beatsPerBar;
  const span = rhythm === "2bars" ? beatsPerBar * 2 : rhythm === "half" ? beatsPerBar / 2 : beatsPerBar;
  const out = [];
  for (let start = 0, i = 0; start < total; start += span, i++) {
    out.push({ startBeat: start, beats: Math.min(span, total - start), chord: chords[i % chords.length] });
  }
  return out;
}

/** The chord sounding at a beat (fractional beats are fine). */
export function chordAt(timeline, beat) {
  for (const seg of timeline) if (beat >= seg.startBeat && beat < seg.startBeat + seg.beats) return seg.chord;
  return timeline[timeline.length - 1]?.chord ?? null;
}
