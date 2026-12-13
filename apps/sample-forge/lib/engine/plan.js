// From recipe to playback events. Pure: no audio, no Web Audio. graph.js plays
// what this returns; the tests check it directly.
//
// An event plays one stretch of a reference:
//   { start, dur }        output seconds, start in [0, duration)
//   { offset }            source seconds where reading begins
//   { rate }              playback rate (pitch, varispeed-style)
//   { reverse }           read the stretch backwards
//   { gain, attack, release, pan }
// The source covered by an event is [offset, offset + dur * rate].

import { makeRng } from "./rng.js";

const PREROLL = 0.003; // start a slice just before its transient
const SNAP = 0.025; // how far a grid line may move onto a nearby onset

export const rateOf = (semis) => 2 ** (semis / 12);

/**
 * Euclidean rhythm: `pulses` hits spread as evenly as possible over `steps`,
 * rotated. Step i hits when (i * pulses) mod steps < pulses, which lands
 * exactly `pulses` hits (3 in 8 gives the tresillo, x..x..x.).
 */
export function euclid(pulses, steps, rotation = 0) {
  const out = [];
  for (let i = 0; i < steps; i++) {
    const j = (((i + rotation) % steps) + steps) % steps;
    out.push((j * pulses) % steps < pulses);
  }
  return out;
}

/**
 * The step pattern of a chop layer. Every step draws the same seven numbers
 * whatever the chaos, so turning chaos up only ever adds variation: the steps
 * that were already changed stay changed the same way.
 * Returns one entry per step: null for a rest, else { slice, reverse, rolls }.
 */
export function beatPattern(seed, steps, sliceCount, chaos, stepsPerBar) {
  const rng = makeRng(seed);
  const c = Math.max(0, Math.min(1, chaos));
  const loopLen = Math.min(steps, stepsPerBar * 2);
  const draws = (n) => Array.from({ length: n }, () => Array.from({ length: 7 }, () => rng.next()));
  const base = draws(loopLen);
  const fill = draws(stepsPerBar);

  const decide = (i, u, level, prev) => {
    const inOrder = i % sliceCount;
    if (i > 0 && u[0] < level * 0.12) return null;
    let slice = u[1] < level * 0.6 ? Math.floor(u[2] * sliceCount) : inOrder;
    if (prev && u[3] < level * 0.3) slice = prev.slice;
    return {
      slice: Math.min(sliceCount - 1, slice),
      reverse: u[4] < level * 0.2,
      rolls: u[5] < level * 0.16 ? 2 + Math.floor(u[6] * 2) : 1
    };
  };

  const loop = [];
  for (let i = 0; i < loopLen; i++) loop.push(decide(i, base[i], c, loop[i - 1]));
  const out = [];
  const fillFrom = steps > loopLen ? steps - stepsPerBar : Infinity;
  for (let i = 0; i < steps; i++) {
    if (i >= fillFrom) {
      const k = i - fillFrom;
      out.push(decide(i, fill[k], Math.min(1, c + 0.3), out[i - 1]));
    } else {
      out.push(loop[i % loopLen]);
    }
  }
  return out;
}

function snapToOnset(time, onsets) {
  // onsets are [time, strength] in time order: binary search for the nearest.
  let lo = 0;
  let hi = onsets.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (onsets[mid][0] < time) lo = mid + 1;
    else hi = mid;
  }
  let best = time;
  let gap = SNAP;
  for (const i of [lo - 1, lo]) {
    const o = onsets[i];
    if (o && Math.abs(o[0] - time) < gap) {
      gap = Math.abs(o[0] - time);
      best = o[0];
    }
  }
  return best;
}

/** Shorten an event so it never reads past the end of its source. */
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

function planBeat(layer, recipe, source) {
  const { beat, region } = layer;
  const onsets = source.analysis?.onsets || [];
  const srcBeat = 60 / beat.srcTempo;
  const sliceCount = Math.max(1, beat.regionBeats * beat.division);
  const sliceLen = srcBeat / beat.division;
  const points = [];
  for (let j = 0; j < sliceCount; j++) points.push(Math.max(0, snapToOnset(region.start + j * sliceLen, onsets) - PREROLL));

  const gridBeat = 60 / recipe.tempo;
  const step = gridBeat / beat.division;
  const steps = Math.round(recipe.beats * beat.division);
  const pattern = beatPattern(beat.patternSeed, steps, sliceCount, beat.chaos, 4 * beat.division);
  const rate = rateOf(layer.semis);
  const events = [];
  pattern.forEach((entry, s) => {
    if (!entry) return;
    const sub = step / entry.rolls;
    for (let r = 0; r < entry.rolls; r++) {
      const dur = sub * (entry.rolls > 1 ? 0.92 : beat.gate);
      events.push({
        start: s * step + r * sub,
        offset: points[entry.slice],
        dur,
        rate,
        reverse: entry.reverse,
        gain: r ? 0.82 ** r : 1,
        attack: 0.002,
        release: Math.min(0.012, dur * 0.3),
        pan: layer.pan
      });
    }
  });
  return events;
}

function planTexture(layer, recipe, source) {
  const t = layer.texture;
  const { region } = layer;
  const D = recipe.duration;
  const rng = makeRng(t.grainSeed);
  const baseRate = rateOf(layer.semis);
  const count = Math.max(1, Math.round(D * t.density));
  const gain = Math.min(1, 0.9 / Math.sqrt(t.density * t.grainLength));
  const events = [];
  for (let i = 0; i < count; i++) {
    // Draw every number for every grain, so the stream never shifts.
    const uStart = rng.float(-0.4, 0.4);
    const uPos = rng.next();
    const uOct = rng.next();
    const uDetune = rng.float(-1, 1);
    const uRev = rng.next();
    const uPan = rng.float(-1, 1);
    const start = ((((i + uStart) / t.density) % D) + D) % D;
    const rate = baseRate * (uOct < t.octaveChance ? 2 : 1) * 2 ** ((uDetune * t.detune) / 1200);
    const span = t.grainLength * rate;
    const room = Math.max(0, region.length - span);
    const travel = ((start / D) * t.scan + uPos * t.jitter) % 1;
    events.push({
      start,
      offset: region.start + travel * room,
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

function planStab(layer, recipe) {
  const s = layer.stab;
  const rng = makeRng(s.seed);
  const rhythm = euclid(s.pulses, s.steps, s.rotation);
  // One chord tone per position in the bar, fixed, so the line repeats.
  const tones = rhythm.map(() => rng.pick(s.chord));
  const barDur = (4 * 60) / recipe.tempo;
  const step = barDur / s.steps;
  const total = Math.round((recipe.beats / 4) * s.steps);
  const hits = [];
  for (let i = 0; i < total; i++) if (rhythm[i % s.steps]) hits.push(i);
  const baseRate = rateOf(layer.semis);
  const events = [];
  hits.forEach((i, h) => {
    const start = i * step;
    const next = h + 1 < hits.length ? hits[h + 1] * step : hits[0] * step + recipe.duration;
    const rate = baseRate * rateOf(tones[i % s.steps]);
    const dur = Math.min(layer.region.length / rate, next - start, 0.6);
    events.push({
      start,
      offset: layer.region.start,
      dur,
      rate,
      reverse: false,
      gain: i % s.steps === 0 ? 1 : 0.8,
      attack: 0.002,
      release: Math.min(0.03, dur * 0.4),
      pan: h % 2 ? -layer.pan : layer.pan
    });
  });
  return events;
}

/**
 * Events for one layer. `source` is { duration, analysis } of the layer's
 * reference. Every event starts inside [0, recipe.duration).
 */
export function planLayer(layer, recipe, source) {
  const raw = layer.role === "beat" ? planBeat(layer, recipe, source) : layer.role === "texture" ? planTexture(layer, recipe, source) : planStab(layer, recipe, source);
  return raw
    .filter((e) => e.start >= 0 && e.start < recipe.duration)
    .map((e) => fit(e, source.duration))
    .filter(Boolean);
}
