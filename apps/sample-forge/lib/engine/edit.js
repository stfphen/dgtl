// Direct edits to a Forge 2 recipe: what the Arrange panel does to a step, a
// layer or its texture. Each returns a new recipe and leaves the one it was
// given alone. Pure.
//
// The edits keep to the theory where that's cheap. A hit placed on a step is
// fitted to that step's chord the way Forge 2 fits it (rule H2): a chop is
// re-pitched to the chord within ±5 semitones, a flip takes the nearest chord
// tone, and a stab takes the voicing for that chord. Pitch moves walk the
// key's scale, not semitones, and a stab's voicing moves by inversion, so it
// stays the same chord. The Theory check then says what an edit bent.

import { bestShiftToFit, chordAt, chordPcs, pcOf, rotateChroma, shortestShift, stepDegrees, voice, voiceLead } from "../theory/index.js";
import { decodeChroma } from "./chords.js";

export const SEMIS_LIMIT = 12;
export const NOTE_LOW = 36;
export const NOTE_HIGH = 96;
export const MAX_ROLL = 4;
export const MAX_LEN = 16;
export const MAX_OCTAVE = 2;
export const VEL_MIN = 0.1;
export const VEL_MAX = 1.2;
const STAB_RANGE = { low: 52, high: 79 };
const FLIP_LOW = 55;
const FLIP_HIGH = 79;

/** What a texture layer's grains may be set to. */
export const TEXTURE_LIMITS = {
  density: [1, 60],
  grainLength: [0.03, 1],
  scan: [0, 1],
  jitter: [0, 1],
  spread: [0, 1],
  reverseChance: [0, 1],
  octaveChance: [0, 1],
  detune: [0, 50]
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = (v, d = 3) => Math.round(v * 10 ** d) / 10 ** d;

const timelineOf = (recipe) => recipe.progression.map((p) => ({ startBeat: p.startBeat, beats: p.beats, chord: p }));

/** The chord under a 16th step. */
export const chordAtStep = (recipe, step) => chordAt(timelineOf(recipe), step / 4);

/** Which progression entry a step falls in. */
const segmentAt = (recipe, step) => {
  const i = recipe.progression.findIndex((p) => step / 4 >= p.startBeat && step / 4 < p.startBeat + p.beats);
  return i < 0 ? recipe.progression.length - 1 : i;
};

/** A slice's own pitch class: its note, else its chord root, its bass or its strongest class. */
export function anchorOf(slice) {
  if (slice.note !== null && slice.note !== undefined) return pcOf(slice.note);
  if (slice.root !== null && slice.root !== undefined) return slice.root;
  if (slice.bassPc !== null && slice.bassPc !== undefined) return slice.bassPc;
  const c = decodeChroma(slice.chroma || "000000000000");
  let best = 0;
  for (let i = 1; i < 12; i++) if (c[i] > c[best]) best = i;
  return best;
}

/** Does this step play a voicing (stab) or a line note (flip), rather than a re-pitch? */
export const usesNotes = (step) => Array.isArray(step?.notes) && step.notes.length > 0;

function withLayer(recipe, layerId, change) {
  let found = false;
  const layers = recipe.layers.map((l) => {
    if (l.id !== layerId) return l;
    found = true;
    return change(l);
  });
  if (!found) throw new Error(`No layer ${layerId}.`);
  return { ...recipe, layers };
}

function layerOf(recipe, layerId) {
  const layer = recipe.layers.find((l) => l.id === layerId);
  if (!layer) throw new Error(`No layer ${layerId}.`);
  return layer;
}

/** Change one step of a layer; `patch` also changes the layer itself. Steps are padded to the length. */
function withStep(recipe, layerId, step, change, patch = null) {
  if (!Number.isInteger(step) || step < 0 || step >= recipe.bars * 16) throw new Error("That step is outside the sample.");
  return withLayer(recipe, layerId, (layer) => {
    if (layer.technique === "texture") throw new Error("A texture has no steps.");
    const steps = Array.from({ length: recipe.bars * 16 }, (_, i) => layer.steps[i] ?? null);
    const next = change(steps[step], layer);
    if (next === steps[step] && !patch) return layer;
    steps[step] = next;
    return { ...layer, ...patch, steps };
  });
}

/** The pitch a new hit of `slice` gets on `step`, fitted to the chord there. */
export function fitHit(recipe, layer, sliceIndex, step) {
  const slice = layer.slices[sliceIndex];
  const chord = chordAtStep(recipe, step);
  const transpose = layer.transpose || 0;
  if (layer.technique === "loop" || !chord) return { semis: 0 };
  if (layer.technique === "flip") {
    let before = null;
    for (let s = step - 1; s >= 0 && before === null; s--) if (usesNotes(layer.steps[s])) before = layer.steps[s].notes[0];
    const centre = before ?? clamp(slice.note ?? 67, FLIP_LOW, FLIP_HIGH);
    const tones = chordPcs(chord);
    let best = null;
    for (let m = FLIP_LOW; m <= FLIP_HIGH; m++) if (tones.includes(pcOf(m)) && (best === null || Math.abs(m - centre) < Math.abs(best - centre))) best = m;
    return { semis: 0, notes: [best ?? centre] };
  }
  if (layer.technique === "stab") {
    if (slice.note !== null && slice.note !== undefined) {
      const voicings = layer.voicings?.length === recipe.progression.length ? layer.voicings : voicingsFor(recipe);
      return { semis: 0, notes: voicings[segmentAt(recipe, step)], voicings: layer.voicings === voicings ? undefined : voicings };
    }
    return { semis: shortestShift(pcOf(anchorOf(slice) + transpose), chord.root) };
  }
  if (!slice.chroma) return { semis: 0 };
  return { semis: bestShiftToFit(rotateChroma(decodeChroma(slice.chroma), transpose), chord, 5).shift };
}

/** A voicing per chord, voice-led from the first: what Forge 2 gives a note-like stab. */
export function voicingsFor(recipe) {
  let prev = null;
  return recipe.progression.map((chord) => (prev = prev ? voiceLead(prev, chord, STAB_RANGE) : voice(chord, { voices: 3, center: 64, ...STAB_RANGE })));
}

/**
 * Put a hit of pad `slice` on a step, fitted to its chord. A hit already
 * there keeps its length, velocity, roll and direction; a new one is accented
 * on the beat.
 */
export function placeHit(recipe, layerId, step, slice) {
  const layer = layerOf(recipe, layerId);
  if (layer.technique === "texture") throw new Error("A texture has no steps.");
  if (!Number.isInteger(slice) || slice < 0 || slice >= layer.slices.length) throw new Error("That pad is not in this layer.");
  const { voicings, ...fit } = fitHit(recipe, layer, slice, step);
  return withStep(recipe, layerId, step, (current) => {
    const base = current
      ? { len: current.len ?? 1, vel: current.vel ?? 0.85, roll: current.roll ?? 1, reverse: !!current.reverse }
      : { len: 1, vel: step % 4 === 0 ? 0.95 : 0.8, roll: 1, reverse: false };
    const hit = { ...base, slice, semis: fit.semis };
    if (fit.notes) hit.notes = fit.notes;
    return hit;
  }, voicings ? { voicings } : null);
}

/** Clear a step to a rest. */
export const clearStep = (recipe, layerId, step) => withStep(recipe, layerId, step, () => null);

/** Change a hit's velocity, roll, length or direction. A rest or a silenced hit is left alone. */
export function setHit(recipe, layerId, step, change) {
  return withStep(recipe, layerId, step, (current) => {
    if (!current || current.drop) return current;
    const next = { ...current };
    if (change.vel !== undefined) next.vel = round(clamp(Number(change.vel) || 0, VEL_MIN, VEL_MAX), 2);
    if (change.roll !== undefined) next.roll = clamp(Math.round(Number(change.roll) || 1), 1, MAX_ROLL);
    if (change.len !== undefined) next.len = clamp(Math.round(Number(change.len) || 1), 1, MAX_LEN);
    if (change.reverse !== undefined) next.reverse = change.reverse === true;
    return next;
  });
}

/**
 * Move a hit's pitch by `degrees` steps of the key's scale (a stab's voicing
 * by inversions instead). Returns the recipe unchanged when the move would
 * leave the range: ±12 semitones of re-pitch, or the note range.
 */
export function movePitch(recipe, layerId, step, degrees) {
  const key = recipe.key;
  return withStep(recipe, layerId, step, (current, layer) => {
    if (!current || current.drop || !degrees) return current;
    if (usesNotes(current) && layer.technique === "stab") {
      const notes = [...current.notes].sort((a, b) => a - b);
      for (let i = 0; i < Math.abs(degrees); i++) {
        if (degrees > 0) notes.push(notes.shift() + 12);
        else notes.unshift(notes.pop() - 12);
      }
      if (notes[0] < NOTE_LOW || notes[notes.length - 1] > NOTE_HIGH) return current;
      return { ...current, notes };
    }
    if (usesNotes(current)) {
      const note = stepDegrees(current.notes[0], degrees, key);
      if (note < NOTE_LOW || note > NOTE_HIGH) return current;
      return { ...current, notes: [note, ...current.notes.slice(1)] };
    }
    const slice = layer.slices[current.slice ?? 0];
    const sounding = 60 + anchorOf(slice) + (layer.transpose || 0) + (current.semis || 0);
    const semis = (current.semis || 0) + stepDegrees(sounding, degrees, key) - sounding;
    if (Math.abs(semis) > SEMIS_LIMIT) return current;
    return { ...current, semis };
  });
}

/** Move a whole layer by octaves (varispeed: an octave up plays twice as fast). Keeps the key. */
export function setOctave(recipe, layerId, octave) {
  const o = clamp(Math.round(Number(octave) || 0), -MAX_OCTAVE, MAX_OCTAVE);
  return withLayer(recipe, layerId, (layer) => {
    const { octave: _drop, ...rest } = layer;
    return o ? { ...rest, octave: o } : rest;
  });
}

/** Change a texture layer's grains. */
export function setTexture(recipe, layerId, change) {
  return withLayer(recipe, layerId, (layer) => {
    if (!layer.texture) throw new Error("That layer is not a texture.");
    const texture = { ...layer.texture };
    for (const [k, [lo, hi]] of Object.entries(TEXTURE_LIMITS)) {
      if (change[k] === undefined) continue;
      const n = Number(change[k]);
      if (Number.isFinite(n)) texture[k] = round(clamp(n, lo, hi), 3);
    }
    return { ...layer, texture };
  });
}
