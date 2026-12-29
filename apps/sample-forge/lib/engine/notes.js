// Notes transcribed from a reference by Basic Pitch (lib/engine/pitch.js),
// stored on the reference and reduced here for the generator:
//
// - per-beat pitch classes of the notes from C3 up, blended into the audio's
//   beat chroma, so chord reading and the H2/H3 fits hear the notes rather
//   than their overtones;
// - the bass: the lowest note held through a beat. Notes below C3 count only
//   here: a bass note names a root, not a chord. A beat whose only notes are
//   an 808 line keeps its audio chroma rather than growing seventh chords;
// - a slice's own pitch (Flip and single-note stabs): the real MIDI note when
//   one pitch class carries most of what sounds at its start.
//
// The notes stay in seconds. They are mapped onto the beat grid here, at
// generation time, so a new analysis or tempo never invalidates them. Pure,
// with no TF.js: the model itself only loads in ui/pitch.js.

import { bassChar, decodeChroma, encodeChroma, keyFromChroma, recognizeChords, sumChroma } from "./chords.js";

export const NOTES_VERSION = 1;
/** Seconds of a reference that are transcribed, from its start. */
export const MAX_NOTE_SECONDS = 300;
export const MAX_NOTES = 8000;

// How much the notes count against the audio chroma where both exist.
const NOTE_WEIGHT = 0.6;
// A slice is one clear pitch when that pitch class has this share of it.
const CLEAR_SHARE = 0.6;
const CLEAR_WINDOW = 0.15;
const BASS_BELOW = 48;
// The longest note searched back for when asking what sounds at a time.
const LOOKBACK = 12;

const round = (value, places = 0) => {
  const f = 10 ** places;
  return Math.round(value * f) / f;
};

/**
 * Basic Pitch's notes ({ startTimeSeconds, durationSeconds, pitchMidi,
 * amplitude }) over the first `seconds` of a reference, in the stored form:
 * { v, to, items: [[startMs, durMs, midi, amp 0-100]] } sorted by start. Past
 * MAX_NOTES the quietest are dropped.
 */
export function compactNotes(raw, seconds) {
  let items = [];
  for (const n of raw || []) {
    const start = Math.round(n.startTimeSeconds * 1000);
    const dur = Math.round(n.durationSeconds * 1000);
    const midi = Math.round(n.pitchMidi ?? n.pitch_midi);
    const amp = Math.round(Math.max(0, Math.min(1, n.amplitude)) * 100);
    if (Number.isFinite(start) && start >= 0 && dur > 0 && midi >= 21 && midi <= 108 && amp > 0) items.push([start, Math.min(dur, 60000), midi, amp]);
  }
  if (items.length > MAX_NOTES) items = items.sort((x, y) => y[3] - x[3]).slice(0, MAX_NOTES);
  items.sort((x, y) => x[0] - y[0] || x[2] - y[2]);
  return { v: NOTES_VERSION, to: round(Math.max(0, Math.min(MAX_NOTE_SECONDS, seconds)), 3), items };
}

/** Stored notes checked field by field, or null when they are not notes. */
export function cleanNotes(value) {
  if (!value || typeof value !== "object" || value.v !== NOTES_VERSION || !Array.isArray(value.items)) return null;
  const to = Number(value.to);
  if (!Number.isFinite(to) || to <= 0 || to > MAX_NOTE_SECONDS + 1) return null;
  if (value.items.length > MAX_NOTES) return null;
  const items = [];
  let last = -1;
  for (const item of value.items) {
    if (!Array.isArray(item) || item.length !== 4 || !item.every(Number.isInteger)) return null;
    const [start, dur, midi, amp] = item;
    if (start < 0 || start > (to + 5) * 1000 || dur < 1 || dur > 60000 || midi < 21 || midi > 108 || amp < 0 || amp > 100) return null;
    if (start < last) return null;
    last = start;
    items.push([start, dur, midi, amp]);
  }
  return { v: NOTES_VERSION, to: round(to, 3), items };
}

const memo = new WeakMap();

/**
 * The analysis with the notes folded in: beat chroma and bass from the notes
 * where they cover a beat, chords and tonality read again from those, and the
 * notes kept for clearNote(). Without notes, the analysis as it is.
 */
export function withNotes(analysis, notes) {
  if (!analysis?.beatChroma?.length || !(analysis.tempo > 0) || !notes?.items?.length) return analysis;
  const hit = memo.get(notes);
  if (hit && hit.analysis === analysis) return hit.derived;
  const derived = fold(analysis, notes);
  memo.set(notes, { analysis, derived });
  return derived;
}

function fold(a, notes) {
  const beat = 60 / a.tempo;
  const offset = a.beatOffset || 0;
  const n = a.beatChroma.length;
  const pcs = Array.from({ length: n }, () => new Array(12).fill(0));
  const low = new Array(n).fill(null);
  for (const [start, dur, midi, amp] of notes.items) {
    const t0 = start / 1000;
    const t1 = (start + dur) / 1000;
    const first = Math.max(0, Math.floor((t0 - offset) / beat));
    const last = Math.min(n - 1, Math.floor((t1 - offset) / beat));
    for (let b = first; b <= last; b++) {
      const from = offset + b * beat;
      const overlap = Math.min(t1, from + beat) - Math.max(t0, from);
      if (overlap <= 0) continue;
      if (midi >= BASS_BELOW) pcs[b][midi % 12] += (overlap / beat) * (amp / 100);
      if (midi <= 62 && overlap >= 0.35 * beat && (low[b] === null || midi < low[b])) low[b] = midi;
    }
  }
  const beatChroma = [];
  let beatBass = "";
  for (let b = 0; b < n; b++) {
    const covered = offset + (b + 1) * beat <= notes.to + 1e-6;
    const top = Math.max(...pcs[b]);
    if (covered && top > 0.05) {
      const audio = decodeChroma(a.beatChroma[b]);
      beatChroma.push(encodeChroma(audio.map((v, i) => (1 - NOTE_WEIGHT) * v + (NOTE_WEIGHT * pcs[b][i]) / top)));
    } else beatChroma.push(a.beatChroma[b]);
    beatBass += covered && low[b] !== null ? bassChar(low[b]) : a.beatBass?.[b] ?? "-";
  }
  return {
    ...a,
    beatChroma,
    beatBass,
    chords: recognizeChords(beatChroma, beatBass),
    tonality: keyFromChroma(sumChroma(beatChroma)),
    notes
  };
}

function firstFrom(items, ms) {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (items[mid][0] < ms) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function soundingAt(analysis, t, length) {
  const notes = analysis?.notes;
  if (!notes?.items?.length) return undefined;
  const until = t + Math.min(length, CLEAR_WINDOW);
  if (until > notes.to) return undefined;
  const sounding = [];
  const { items } = notes;
  for (let i = firstFrom(items, (t - LOOKBACK) * 1000); i < items.length && items[i][0] / 1000 < until; i++) {
    const [start, dur, midi, amp] = items[i];
    const overlap = Math.min(until, (start + dur) / 1000) - Math.max(t, start / 1000);
    if (overlap > 0.01) sounding.push({ midi, w: overlap * amp });
  }
  return sounding;
}

/**
 * A slice's own pitch from the notes of an analysis that went through
 * withNotes(), judged on what sounds from C3 up in its first 150 ms: the MIDI
 * note when one pitch class carries most of it, null when it is a chord, and
 * undefined when no such note sounds or the notes do not reach that far.
 * Basic Pitch misses quiet lines, so silence there is not proof of no pitch:
 * the chroma decides then.
 */
export function clearNote(analysis, t, length) {
  const sounding = soundingAt(analysis, t, length);
  const upper = sounding?.filter((n) => n.midi >= BASS_BELOW);
  if (!upper?.length) return undefined;
  const weight = new Array(12).fill(0);
  const loudest = new Array(12).fill(null);
  for (const n of upper) {
    const pc = n.midi % 12;
    weight[pc] += n.w;
    if (!loudest[pc] || n.w > loudest[pc].w) loudest[pc] = n;
  }
  const total = weight.reduce((s, v) => s + v, 0);
  let best = 0;
  for (let pc = 1; pc < 12; pc++) if (weight[pc] > weight[best]) best = pc;
  return weight[best] / total >= CLEAR_SHARE ? loudest[best].midi : null;
}

/** The lowest note below C3 sounding at the start of a slice, or null. */
export function lowNote(analysis, t, length) {
  const low = (soundingAt(analysis, t, length) || []).filter((n) => n.midi < BASS_BELOW);
  return low.length ? Math.min(...low.map((n) => n.midi)) : null;
}
