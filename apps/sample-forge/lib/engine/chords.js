// Reading harmony from beat-synchronous chroma: chords, key and downbeat.
//
// - Chords: each beat's 12-bin chroma (plus its bass note) is matched
//   against chord templates, and a hidden Markov model smooths the result so
//   a chord holds until the evidence changes (Fujishima's pitch-class
//   profiles, 1999; Sheh & Ellis's HMM chord recognition, 2003).
// - Key: the beat chroma summed over a window, correlated with three key
//   profiles and averaged (Krumhansl & Kessler 1982; Temperley's
//   Kostka-Payne profiles, 2007; Albrecht & Shanahan 2013). Three corpora
//   disagree less than any one of them alone.
// - Downbeat: the beat phase on which chords change and the low end hits.
//
// Beat chroma is stored as one 12-digit string per beat (0-9, relative to
// the beat's loudest pitch class), so a section can be re-read from the
// stored analysis without decoding the audio again.

const NOTE_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

// Interval sets, named as lib/theory's QUALITIES so a recognised chord is a theory chord.
export const CHORD_TEMPLATES = {
  maj: [0, 4, 7],
  min: [0, 3, 7],
  7: [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  dim: [0, 3, 6],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  5: [0, 7]
};
export const CHORD_QUALITIES = Object.keys(CHORD_TEMPLATES);
// Simpler chords win a near tie: a triad with a passing seventh is a triad.
const PRIOR = { maj: 0, min: 0, 7: -0.03, maj7: -0.03, m7: -0.03, dim: -0.06, sus2: -0.06, sus4: -0.06, 5: -0.05 };

const KEY_PROFILES = {
  krumhansl: {
    major: [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
    minor: [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]
  },
  temperley: {
    major: [0.748, 0.06, 0.488, 0.082, 0.67, 0.46, 0.096, 0.715, 0.104, 0.366, 0.057, 0.4],
    minor: [0.712, 0.084, 0.474, 0.618, 0.049, 0.46, 0.105, 0.747, 0.404, 0.067, 0.133, 0.33]
  },
  albrechtShanahan: {
    major: [0.238, 0.006, 0.111, 0.006, 0.137, 0.094, 0.016, 0.214, 0.009, 0.08, 0.008, 0.081],
    minor: [0.22, 0.006, 0.104, 0.123, 0.019, 0.103, 0.012, 0.214, 0.062, 0.022, 0.061, 0.052]
  }
};

const round = (value, places) => {
  const f = 10 ** places;
  return Math.round(value * f) / f;
};
const pc = (n) => ((Math.round(n) % 12) + 12) % 12;

// ---------------------------------------------------------------------------
// Beat chroma encoding
// ---------------------------------------------------------------------------

/** 12 floats -> "905003800200" (each bin as 0-9 of the loudest). */
export function encodeChroma(chroma) {
  const top = Math.max(...chroma);
  if (!(top > 0)) return "000000000000";
  return chroma.map((v) => Math.max(0, Math.min(9, Math.round((9 * v) / top)))).join("");
}

/** "905003800200" -> 12 floats in 0..1. */
export const decodeChroma = (text) => Array.from({ length: 12 }, (_, i) => (Number(text?.[i]) || 0) / 9);

/** "-" (no clear bass) or a pitch class as one hex digit, per beat. */
export const bassChar = (pitchClass) => (pitchClass === null || pitchClass === undefined ? "-" : pc(pitchClass).toString(16));
export const bassAt = (bass, beat) => {
  const ch = bass?.[beat];
  return ch && ch !== "-" ? parseInt(ch, 16) : null;
};

// ---------------------------------------------------------------------------
// Chord recognition
// ---------------------------------------------------------------------------

function cosine(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < 12; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na > 0 && nb > 0 ? dot / Math.sqrt(na * nb) : 0;
}

const STATES = (() => {
  const out = [];
  for (const quality of CHORD_QUALITIES) {
    for (let root = 0; root < 12; root++) {
      const t = new Array(12).fill(0);
      for (const i of CHORD_TEMPLATES[quality]) t[pc(root + i)] = 1;
      out.push({ root, quality, template: t, tones: new Set(CHORD_TEMPLATES[quality].map((i) => pc(root + i))) });
    }
  }
  return out;
})();
const N_STATE = STATES.length; // the "no chord" state
const UNIFORM = new Array(12).fill(1);

/** How well one beat matches each state (chords, then "no chord"), about 0..1. */
function beatScores(chroma, bassPc) {
  const scores = new Float64Array(N_STATE + 1);
  for (let s = 0; s < N_STATE; s++) {
    const st = STATES[s];
    let v = cosine(chroma, st.template) + PRIOR[st.quality];
    if (bassPc !== null) v += bassPc === st.root ? 0.08 : st.tones.has(bassPc) ? 0.02 : -0.04;
    scores[s] = v;
  }
  // Flat chroma (drums, noise) or silence reads as no chord.
  const flat = chroma.some((v) => v > 0) ? cosine(chroma, UNIFORM) : 1;
  scores[N_STATE] = flat - 0.22;
  return scores;
}

/**
 * Chords from beat chroma (strings or float arrays) and bass, smoothed by
 * Viterbi decoding with a sticky self-transition. Returns
 * [[startBeat, beats, root, quality, confidence]], gaps where no chord sounds.
 */
export function recognizeChords(beatChroma, beatBass = "", { stay = 0.85, sharpness = 12 } = {}) {
  const n = beatChroma.length;
  if (!n) return [];
  const S = N_STATE + 1;
  const logStay = Math.log(stay);
  const logMove = Math.log((1 - stay) / (S - 1));
  const back = new Int16Array(n * S);
  let prev = new Float64Array(S);
  let cur = new Float64Array(S);
  const emissions = [];
  for (let t = 0; t < n; t++) {
    const chroma = typeof beatChroma[t] === "string" ? decodeChroma(beatChroma[t]) : beatChroma[t];
    const e = beatScores(chroma, bassAt(beatBass, t));
    emissions.push(e);
    if (t === 0) {
      for (let s = 0; s < S; s++) prev[s] = sharpness * e[s];
      continue;
    }
    let best = 0;
    for (let s = 1; s < S; s++) if (prev[s] > prev[best]) best = s;
    for (let s = 0; s < S; s++) {
      const hold = prev[s] + logStay;
      const move = prev[best] + logMove;
      if (hold >= move) {
        cur[s] = hold + sharpness * e[s];
        back[t * S + s] = s;
      } else {
        cur[s] = move + sharpness * e[s];
        back[t * S + s] = best;
      }
    }
    [prev, cur] = [cur, prev];
  }
  let state = 0;
  for (let s = 1; s < S; s++) if (prev[s] > prev[state]) state = s;
  const path = new Int16Array(n);
  for (let t = n - 1; t >= 0; t--) {
    path[t] = state;
    if (t > 0) state = back[t * S + state];
  }
  const out = [];
  for (let t = 0; t < n; ) {
    let u = t;
    let conf = 0;
    while (u < n && path[u] === path[t]) conf += emissions[u++][path[t]];
    if (path[t] !== N_STATE) {
      const st = STATES[path[t]];
      out.push([t, u - t, st.root, st.quality, round(Math.max(0, Math.min(1, conf / (u - t))), 2)]);
    }
    t = u;
  }
  return out;
}

/** The chord (as {root, quality}) at a beat, or null. */
export function chordAtBeat(chords, beat) {
  for (const [start, beats, root, quality] of chords || []) if (beat >= start && beat < start + beats) return { root, quality };
  return null;
}

// ---------------------------------------------------------------------------
// Key
// ---------------------------------------------------------------------------

function pearson(chroma, profile, tonic) {
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < 12; i++) {
    ma += chroma[(i + tonic) % 12];
    mb += profile[i];
  }
  ma /= 12;
  mb /= 12;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < 12; i++) {
    const a = chroma[(i + tonic) % 12] - ma;
    const b = profile[i] - mb;
    num += a * b;
    da += a * a;
    db += b * b;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

/** Key from a summed chroma: the three profiles' correlations averaged per key. */
export function keyFromChroma(chroma) {
  const scores = [];
  for (let tonic = 0; tonic < 12; tonic++) {
    for (const mode of ["major", "minor"]) {
      let r = 0;
      for (const p of Object.values(KEY_PROFILES)) r += pearson(chroma, p[mode], tonic);
      scores.push({ tonic, mode, r: r / 3 });
    }
  }
  scores.sort((a, b) => b.r - a.r);
  const [best, second] = scores;
  return {
    tonic: best.tonic,
    mode: best.mode,
    label: `${NOTE_NAMES[best.tonic]} ${best.mode === "minor" ? "min" : "maj"}`,
    confidence: round(Math.max(0, best.r) * Math.min(1, (best.r - second.r) * 10 + 0.3), 3)
  };
}

/** Beat chroma summed over [from, to), each beat weighted equally. */
export function sumChroma(beatChroma, from = 0, to = beatChroma.length) {
  const out = new Array(12).fill(0);
  for (let b = Math.max(0, from); b < Math.min(beatChroma.length, to); b++) {
    const c = typeof beatChroma[b] === "string" ? decodeChroma(beatChroma[b]) : beatChroma[b];
    const total = c.reduce((s, v) => s + v, 0);
    if (total > 0) for (let i = 0; i < 12; i++) out[i] += c[i] / total;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Downbeat
// ---------------------------------------------------------------------------

/**
 * Which beat of the grid (0..beatsPerBar-1) is the first downbeat: the phase
 * where chord changes land, with low-end onsets as the tie-breaker.
 */
export function findBarOffset(chords, beatCount, lowRise = [], beatsPerBar = 4) {
  const change = new Float64Array(beatCount);
  for (const [start] of chords) if (start > 0 && start < beatCount) change[start] = 1;
  const top = Math.max(1e-9, ...lowRise);
  const scores = [];
  for (let p = 0; p < beatsPerBar; p++) {
    let c = 0;
    let l = 0;
    let n = 0;
    for (let b = p; b < beatCount; b += beatsPerBar) {
      c += change[b];
      l += (lowRise[b] || 0) / top;
      n++;
    }
    scores.push(n ? (c + 0.5 * l) / n : 0);
  }
  let best = 0;
  for (let p = 1; p < beatsPerBar; p++) if (scores[p] > scores[best]) best = p;
  const sorted = [...scores].sort((a, b) => b - a);
  return { barOffset: best, confidence: round(sorted[0] > 0 ? (sorted[0] - sorted[1]) / sorted[0] : 0, 3) };
}

// ---------------------------------------------------------------------------
// A section of a reference
// ---------------------------------------------------------------------------

/** Seconds of beat `b` on the analysis' grid. */
export const beatTime = (analysis, b) => analysis.beatOffset + (b * 60) / analysis.tempo;
/** The beat at or after `seconds`. */
export const beatAtTime = (analysis, seconds) => Math.max(0, Math.ceil(((seconds - analysis.beatOffset) * analysis.tempo) / 60 - 1e-6));

/**
 * What a window of a reference holds: its beats, whole bars, key and
 * chords (clipped to the window, beats relative to the window's start).
 * Works on a v2 analysis; a v1 analysis gives the track key and no chords.
 */
export function sectionHarmony(analysis, { start = 0, end = analysis.analyzedSeconds } = {}) {
  const beatChroma = analysis.beatChroma || [];
  const first = beatAtTime(analysis, start);
  const last = Math.min(beatChroma.length || Infinity, beatAtTime(analysis, end));
  const beats = Math.max(0, last - first);
  if (!beatChroma.length) return { firstBeat: first, beats, bars: Math.floor(beats / 4), key: analysis.key, chords: [] };
  const key = beats >= 4 ? keyFromChroma(sumChroma(beatChroma, first, last)) : analysis.tonality || analysis.key;
  const chords = [];
  for (const [s, len, root, quality, conf] of analysis.chords || []) {
    const a = Math.max(s, first);
    const b = Math.min(s + len, last);
    if (b > a) chords.push([a - first, b - a, root, quality, conf]);
  }
  const offset = (((analysis.barOffset || 0) - first) % 4 + 4) % 4;
  return { firstBeat: first, beats, barOffset: offset, bars: Math.floor(Math.max(0, beats - offset) / 4), key, chords };
}
