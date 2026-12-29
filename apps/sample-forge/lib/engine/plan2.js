// From a v2 recipe to playback events (the same event shape as plan.js, so
// sampler.js plays them). Pure.
//
// Timing: each step lands where its groove puts it (swing, micro-timing),
// plus a bounded, seeded humanise. Times wrap around the loop: a downbeat
// pushed 4 ms early belongs 4 ms before the end, and the two-pass render
// turns that into the early hit you hear at the seam.
//
// Pitch is varispeed, as in v1: a slice plays at 2^(semis/12). A layer's
// octave (set in Arrange) moves all of it, notes included. Notes (stab
// voicings, flip lines) are absolute; each is reached from the slice's own
// note in the octave nearest the line, so a voicing never sends a hit two
// octaves away.

import { GROOVES, humanize, stepTime } from "../theory/rhythm.js";
import { hashSeed, makeRng } from "./rng.js";

export const rateOf = (semis) => 2 ** (semis / 12);
const GATE = 0.95;

function fit(event, sourceDuration) {
  if (!(sourceDuration > 0)) return event;
  const offset = Math.min(Math.max(0, event.offset), Math.max(0, sourceDuration - 0.01));
  const maxDur = (sourceDuration - offset) / event.rate;
  const dur = Math.min(event.dur, maxDur);
  if (dur < 0.012) return null;
  const attack = Math.min(event.attack, dur * 0.4);
  const release = Math.min(event.release, dur - attack);
  return { ...event, offset, dur, attack, release };
}

/** Semitones from a slice's own note to `target`, in the octave nearest `centre`. */
export function semisToNote(sliceNote, target, centre = target) {
  const octave = Math.round((centre - sliceNote) / 12) * 12;
  return target - (sliceNote + octave);
}

function stepEvents(layer, recipe) {
  const D = recipe.duration;
  const stepDur = 60 / recipe.tempo / 4;
  const groove = GROOVES[recipe.groove?.id] || GROOVES.straight;
  const swing = recipe.groove?.swing ?? groove.swing;
  const human = recipe.groove?.humanize ?? 0;
  const octave = 12 * (layer.octave || 0);
  const shift = (layer.transpose || 0) + (layer.pitch || 0) + octave;
  const events = [];
  layer.steps.forEach((s, step) => {
    if (!s || s.drop) return;
    const slice = layer.slices[s.slice] || layer.slices[0];
    if (!slice) return;
    const h = humanize(makeRng(hashSeed(recipe.seed, layer.id, step)), human);
    const t = stepTime(step, stepDur, groove, swing) + h.dt;
    const span = Math.max(1, s.len || 1) * stepDur;
    const rolls = Math.max(1, s.roll || 1);
    const vel = Math.max(0.05, Math.min(1.2, (s.vel ?? 1) * (1 + h.dv)));
    let voices;
    if (s.notes?.length) {
      const centre = s.notes.reduce((a, b) => a + b, 0) / s.notes.length;
      const own = slice.note ?? 60;
      voices = s.notes.map((n) => semisToNote(own, n, centre) + (layer.pitch || 0) + octave);
    } else voices = [shift + (s.semis || 0)];
    const voiceGain = 1 / Math.sqrt(voices.length);
    for (let r = 0; r < rolls; r++) {
      const sub = span / rolls;
      const dur = rolls > 1 ? sub * 0.9 : span * GATE;
      for (const semis of voices) {
        events.push({
          start: (((t + r * sub) % D) + D) % D,
          offset: slice.offset,
          dur,
          rate: rateOf(semis),
          reverse: !!s.reverse,
          gain: vel * voiceGain * (r ? 0.82 ** r : 1),
          attack: 0.002,
          release: Math.min(0.012, dur * 0.3),
          pan: layer.technique === "stab" && step % 8 >= 4 ? -(layer.pan || 0) : layer.pan || 0
        });
      }
    }
  });
  return events;
}

function textureEvents(layer, recipe) {
  const t = layer.texture;
  const slice = layer.slices[0];
  const D = recipe.duration;
  const stepDur = 60 / recipe.tempo / 4;
  const rng = makeRng(t.grainSeed);
  const count = Math.max(1, Math.round(D * t.density));
  const gain = Math.min(1, 0.9 / Math.sqrt(t.density * t.grainLength));
  const base = (layer.transpose || 0) + (layer.pitch || 0) + 12 * (layer.octave || 0);
  const shiftAt = (time) => {
    const step = time / stepDur;
    for (const sh of t.shifts || []) if (step >= sh.startStep && step < sh.startStep + sh.steps) return sh.semis;
    return 0;
  };
  const events = [];
  for (let i = 0; i < count; i++) {
    const uStart = rng.float(-0.4, 0.4);
    const uPos = rng.next();
    const uOct = rng.next();
    const uDetune = rng.float(-1, 1);
    const uRev = rng.next();
    const uPan = rng.float(-1, 1);
    const start = ((((i + uStart) / t.density) % D) + D) % D;
    const rate = rateOf(base + shiftAt(start)) * (uOct < t.octaveChance ? 2 : 1) * 2 ** ((uDetune * t.detune) / 1200);
    const span = t.grainLength * rate;
    const room = Math.max(0, slice.length - span);
    const travel = ((start / D) * t.scan + uPos * t.jitter) % 1;
    events.push({
      start,
      offset: slice.offset + travel * room,
      dur: t.grainLength,
      rate,
      reverse: uRev < t.reverseChance,
      gain,
      attack: t.grainLength * 0.45,
      release: t.grainLength * 0.45,
      pan: uPan * t.spread
    });
  }
  return events;
}

/** Events for one v2 layer. `source` is { duration } of its reference. */
export function planLayer2(layer, recipe, source) {
  const raw = layer.technique === "texture" ? textureEvents(layer, recipe) : stepEvents(layer, recipe);
  return raw
    .filter((e) => e.start >= 0 && e.start < recipe.duration)
    .map((e) => fit(e, source.duration))
    .filter(Boolean);
}
