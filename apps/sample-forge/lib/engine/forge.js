// Forge 2: samples built under the theory ruleset, from explicit decisions.
//
// A v2 recipe stores what was decided (the key, the chords bar by bar, the
// tempo, the groove, every layer's slices and its 16th-note steps), not a
// seed that regenerates them, so any part can be edited or re-rolled alone.
//
// forgeSample() resolves the design part by part, in dependency order:
//
//   layers (technique, reference, section) -> key -> progression -> tempo
//   -> bars -> groove -> rhythm (steps) -> slices (what each step plays)
//   -> character (colour)
//
// A locked part keeps its value. An unlocked part is drawn from the style
// preset and the references. A part is also redrawn when a part it depends
// on changed, so re-rolling the chords re-fits the slices to them. Rhythm
// and slices are drawn as candidates and the one the ruleset scores best
// (with a little chance) is kept: the "Theory check" the page shows is the
// same theoryView() + evaluate() the generator optimised.

import {
  GROOVES,
  GROOVE_IDS,
  SCALES,
  STYLES,
  TIMELINES,
  accentAt,
  bestShiftToFit,
  chordAt,
  chordFit,
  chordPcs,
  evaluate,
  familyOf,
  generateProgression,
  isDiatonic,
  keyShift,
  metricWeights,
  parseRoman,
  pcName,
  pcOf,
  phrasePlan,
  placeChord,
  prefersFlats,
  progressionChords,
  progressionOptions,
  progressionPlausibility,
  progressionTimeline,
  rotateChroma,
  shortestShift,
  stepDegrees,
  euclid as euclidRhythm,
  voice,
  voiceLead
} from "../theory/index.js";
import { TECHNIQUE_GAIN, layerChain, layerSends, masterFor } from "./character.js";
import { bassAt, beatAtTime, chordAtBeat, decodeChroma, encodeChroma, sectionHarmony, sumChroma } from "./chords.js";
import { clearNote, lowNote, withNotes } from "./notes.js";
import { ADJECTIVES, MAX_REFERENCES, MAX_SECONDS, NOUNS, RECIPE_V2, clamp, referenceTempo, sanitizeAdjust } from "./recipe.js";
import { hashSeed, makeRng, seedLabel } from "./rng.js";

export { RECIPE_V2, MAX_SECONDS };
export const MIN_TEMPO = 60;
export const MAX_TEMPO = 180;
export const BAR_CHOICES = [1, 2, 4, 8];
export const STEPS_PER_BAR = 16;
export const PARTS = ["layers", "key", "progression", "tempo", "bars", "groove", "rhythm", "slices", "character", "strictness"];
export const TECHNIQUE_LABELS = { chop: "Chop", flip: "Flip", stutter: "Stutter", texture: "Texture", stab: "Stabs", loop: "Loop" };

const CANDIDATES = 8;
const PREROLL = 0.003;
const SNAP = 0.025;
const LOWEST_LINE = 55;

/**
 * The key of a section: the section's own key estimate or the whole track's,
 * whichever its recognised chords sit in best (a short section's chroma can
 * lean toward a neighbouring key: ii–iii–IV–V in C reads as G).
 */
export function sectionKey(analysis, harmony) {
  const candidates = [harmony.key, analysis.tonality, analysis.key].filter(Boolean);
  if (!candidates.length) return { tonic: 0, mode: "major", confidence: 0 };
  if (!harmony.chords?.length) return candidates[0];
  let best = null;
  for (const k of candidates) {
    const key = { tonic: pcOf(k.tonic), scale: k.mode === "minor" ? "minor" : "major" };
    let fit = 0;
    let total = 0;
    for (const [, beats, root, quality] of harmony.chords) {
      if (!QUALITY_OK.has(quality)) continue;
      total += beats;
      if (isDiatonic({ root, quality }, key)) fit += beats;
    }
    const score = (total ? fit / total : 0) + 0.05 * (k.confidence ?? 0);
    if (!best || score > best.score + 1e-9) best = { k, score };
  }
  return best.k;
}
const QUALITY_OK = new Set(["maj", "min", "7", "maj7", "m7", "dim", "sus2", "sus4", "5"]);

const round = (value, places = 3) => {
  const f = 10 ** places;
  return Math.round(value * f) / f;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const weightedTop = (rng, scored, n = 3, power = 3) => {
  const top = [...scored].sort((a, b) => b.score - a.score).slice(0, n);
  return rng.weighted(top.map((c) => [c, Math.max(1e-6, c.score) ** power]));
};

/** "A Dorian", "C major". */
export function keyName(key) {
  if (!key) return "";
  const scale = SCALES[key.scale];
  return `${pcName(key.tonic, prefersFlats(key.tonic, scale?.family))} ${scale ? scale.label.toLowerCase() : key.mode || ""}`.trim();
}

// ---------------------------------------------------------------------------
// Reading a reference
// ---------------------------------------------------------------------------

/** The beat chroma, bass and chord under a time in a reference (v2 analysis). */
function harmonyAt(a, t) {
  const b = Math.floor(((t - a.beatOffset) * a.tempo) / 60 + 1e-6);
  return { beat: b, chroma: a.beatChroma?.[b] || "000000000000", bassPc: bassAt(a.beatBass, b), chord: chordAtBeat(a.chords, b) };
}

const strongPcs = (digits) => [...digits].filter((d) => Number(d) >= 6).length;
const argmaxPc = (digits) => {
  let best = 0;
  for (let i = 1; i < 12; i++) if (Number(digits[i]) > Number(digits[best])) best = i;
  return best;
};
/** One clear pitch (and perhaps its fifth): a note a melody can be built from. */
const noteLike = (digits) => Number(digits[argmaxPc(digits)]) >= 8 && strongPcs(digits) <= 2;

function nearestOnset(onsets, t) {
  let lo = 0;
  let hi = onsets.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (onsets[mid][0] < t) lo = mid + 1;
    else hi = mid;
  }
  let best = null;
  for (const i of [lo - 1, lo]) if (onsets[i] && (best === null || Math.abs(onsets[i][0] - t) < Math.abs(best - t))) best = onsets[i][0];
  return best;
}

function sliceAt(a, onsets, t, length) {
  const near = nearestOnset(onsets, t);
  const snapped = near !== null && Math.abs(near - t) <= SNAP ? near : t;
  const h = harmonyAt(a, snapped + 0.01);
  const end = harmonyAt(a, snapped + length - 0.01);
  return {
    offset: round(Math.max(0, snapped - PREROLL), 4),
    length: round(length, 4),
    chroma: h.chroma,
    bassPc: h.bassPc,
    root: h.chord?.root ?? null,
    quality: h.chord?.quality ?? null,
    note: ownNote(a, h, snapped, length),
    onsetDist: round(near === null ? 1 : Math.abs(near - snapped), 4),
    crosses: !!(h.chord && end.chord && (h.chord.root !== end.chord.root || h.chord.quality !== end.chord.quality))
  };
}

// A slice's own pitch, for Flip and single-note stabs: from the notes Basic
// Pitch read where they show a line or a chord (the real MIDI note, or null),
// otherwise from the beat's chroma. When the chroma's one clear pitch is the
// bass the notes already know, it is that bass note, in its own octave.
function ownNote(a, h, t, length) {
  const fromNotes = clearNote(a, t, length);
  if (fromNotes !== undefined) return fromNotes;
  if (!noteLike(h.chroma)) return null;
  const pc = argmaxPc(h.chroma);
  const low = lowNote(a, t, length);
  return low !== null && low % 12 === pc ? low : 60 + pc;
}

/** The slices a technique can play from a section of a reference. */
export function slicePool(ref, section, technique) {
  const a = ref.analysis;
  const onsets = a.onsets || [];
  const srcBeat = 60 / referenceTempo(ref);
  const total = a.duration || a.analyzedSeconds || 0;
  const { start, end } = section;
  const out = [];
  if (technique === "chop" || technique === "stutter") {
    const len = srcBeat / (technique === "stutter" ? 4 : 2);
    let t = a.beatOffset + Math.ceil((start - a.beatOffset) / len - 1e-6) * len;
    for (; t + len <= end && out.length < 128; t += len) out.push(sliceAt(a, onsets, t, len));
  } else if (technique === "loop") {
    const h = sectionHarmony(a, section);
    let t = a.beatOffset + (h.firstBeat + (h.barOffset || 0)) * (60 / a.tempo);
    for (; t + srcBeat <= end + 0.01 && out.length < 64; t += srcBeat) out.push(sliceAt(a, onsets, t, srcBeat));
  } else if (technique === "texture") {
    const length = Math.min(4, Math.max(1, end - start), total || 4);
    const hop = a.hop || 0.25;
    let best = { t: start, flux: Infinity };
    for (let t = start; t + length <= end; t += hop) {
      const from = Math.floor(t / hop);
      const to = Math.floor((t + length) / hop);
      let f = 0;
      let e = 0;
      for (let i = from; i < to; i++) {
        f += a.flux?.[i] ?? 0;
        e += a.energy?.[i] ?? 0;
      }
      const score = e < 0.05 * (to - from) ? Infinity : f / Math.max(1, to - from);
      if (score < best.flux) best = { t, flux: score };
    }
    const first = beatAtTime(a, best.t);
    const last = beatAtTime(a, best.t + length);
    const chroma = encodeChroma(sumChroma(a.beatChroma || [], first, Math.max(first + 1, last)));
    out.push({ offset: round(best.t, 4), length: round(length, 4), chroma, bassPc: null, root: null, quality: null, note: null, onsetDist: 0, crosses: false });
  } else {
    // stab and flip: hits that start on a transient, up to the next one.
    const inside = onsets.filter(([t]) => t >= start && t < end - 0.08);
    const strengths = inside.map(([, s]) => s).sort((x, y) => y - x);
    const floor = technique === "stab" ? strengths[Math.min(strengths.length - 1, Math.floor(strengths.length * 0.3))] ?? 0 : 0;
    inside.forEach(([t, s], i) => {
      if (s < floor || out.length >= 64) return;
      const next = inside[i + 1]?.[0] ?? t + 0.5;
      const slice = sliceAt(a, onsets, t, Math.max(0.08, Math.min(0.5, next - t - 0.005)));
      // Flip plays lines and stabs voice chords, both above a 400-500 Hz
      // high-pass (A1): a hit whose own note is a bass note would vanish.
      if (technique === "flip" && (slice.note === null || slice.note < LOWEST_LINE)) return;
      if (technique === "stab" && slice.note !== null && slice.note < LOWEST_LINE) return;
      out.push(slice);
    });
    if (!out.length) out.push(sliceAt(a, onsets, start, Math.min(0.4, end - start)));
  }
  return out;
}

const SUITS = {
  chop: (a) => 0.2 + (a.tempoConfidence ?? 0.5) + mean(a.flux),
  loop: (a) => 0.2 + (a.tempoConfidence ?? 0.5) + mean(a.flux),
  stutter: (a) => 0.2 + mean(a.flux) + Math.min(1, (a.onsets?.length || 0) / 200),
  texture: (a) => 0.2 + (1 - mean(a.flux)) + (a.duration > 4 ? 0.3 : 0),
  stab: (a) => 0.2 + mean(a.flux) + Math.min(1, (a.onsets?.length || 0) / 200),
  flip: (a) => 0.2 + (a.beatChroma || []).filter(noteLike).length / Math.max(1, (a.beatChroma || []).length) * 2
};
function mean(list) {
  return list?.length ? list.reduce((s, v) => s + v, 0) / list.length : 0.5;
}

/** A section for a technique: the reference's own window if it has one, else the segment that suits it best. */
function chooseSection(rng, ref, technique) {
  const a = ref.analysis;
  const total = a.analyzedSeconds || a.duration || 0;
  const bar = (4 * 60) / (a.tempo || 120);
  const cap = (s) => ({ start: round(s.start, 3), end: round(Math.min(s.end, s.start + 16 * bar, total), 3) });
  if (ref.section && ref.section.end > ref.section.start) return cap(ref.section);
  const segments = (a.segments?.length ? a.segments : [{ start: 0, end: total, energy: "mid" }]).filter((g) => g.end - g.start >= Math.min(total, 2 * bar) - 0.01);
  if (!segments.length) return cap({ start: 0, end: total });
  const hop = a.hop || 0.25;
  const windowMean = (list, g) => {
    const from = Math.floor(g.start / hop);
    const to = Math.max(from + 1, Math.floor(g.end / hop));
    return mean((list || []).slice(from, to));
  };
  const rank = { low: 0, mid: 1, high: 2 };
  const scored = segments.map((g) => {
    const energy = rank[g.energy] ?? 1;
    const flux = windowMean(a.flux, g);
    const score = technique === "texture" ? 1.2 - flux + 0.2 * (2 - energy) : technique === "stab" || technique === "flip" ? 0.4 + flux + 0.2 * energy : 0.5 + 0.4 * energy + flux;
    return { g, score: Math.max(0.01, score) };
  });
  return cap(weightedTop(rng, scored, 3, 2).g);
}

// ---------------------------------------------------------------------------
// Rhythm: the steps of a layer (16ths), without what they play
// ---------------------------------------------------------------------------

function mutateBar(rng, bar, variation, groove) {
  const out = bar.map((s) => (s ? { ...s } : null));
  for (let i = 1; i < 16; i++) {
    if (!out[i] || !rng.chance(variation * 0.45)) continue;
    const to = i + rng.pick([-2, -1, 1, 2]);
    if (to > 0 && to < 16 && !out[to]) {
      out[to] = { ...out[i], vel: round(accentAt(groove, to), 2) };
      out[i] = null;
    } else if (rng.chance(0.5)) out[i] = null;
  }
  for (let i = 1; i < 16; i++) if (!out[i] && rng.chance(variation * 0.12)) out[i] = { len: 1, vel: round(accentAt(groove, i) * 0.85, 2), roll: 1, reverse: false };
  return out;
}

function addFill(rng, bar, groove, variation) {
  const out = bar.map((s) => (s ? { ...s } : null));
  const positions = variation > 0.5 ? [12, 13, 14, 15] : [12, 14];
  for (const p of positions) if (!out[p] || rng.chance(0.5)) out[p] = { len: 1, vel: round(accentAt(groove, p), 2), roll: 1, reverse: false };
  const target = rng.pick(positions);
  out[target].roll = rng.pick(groove.rolls || [2]);
  return out;
}

function fixLengths(bar, maxLen) {
  for (let i = 0; i < 16; i++) {
    if (!bar[i]) continue;
    let gap = 1;
    while (i + gap < 16 && !bar[i + gap]) gap++;
    bar[i].len = Math.max(1, Math.min(bar[i].len || gap, gap, maxLen));
  }
  return bar;
}

const stabTimeline = (rng, grooveId) => {
  const byGroove = {
    house: ["offbeat", "offbeat", "tresillo"],
    twostep: ["twoStep", "tresillo", "habanera"],
    dembow: ["dembow"],
    trap: ["tresillo", "sonClave", "shiko"],
    halftime: ["tresillo", "sonClave", "backbeat"],
    boombap: ["tresillo", "backbeat", "rumbaClave"],
    dilla: ["tresillo", "bossa", "rumbaClave"],
    shuffle: ["backbeat", "tresillo"],
    straight: ["tresillo", "sonClave", "offbeat", "bossa"],
    mpc62: ["tresillo", "backbeat"],
    free: ["fourFloor"]
  }[grooveId] || ["tresillo", "sonClave"];
  if (rng.chance(0.25)) return euclidRhythm(rng.int(3, 5), 16, rng.int(0, 3) * 2);
  return TIMELINES[rng.pick(byGroove)].steps;
};

/** A bar's base pattern for a technique. */
function baseBar(rng, technique, groove, grooveId) {
  const bar = new Array(16).fill(null);
  const hit = (i, extra = {}) => {
    bar[i] = { len: 1, vel: round(accentAt(groove, i) * rng.float(0.92, 1), 2), roll: 1, reverse: false, ...extra };
  };
  if (technique === "loop") {
    for (const i of [0, 4, 8, 12]) hit(i, { len: 4 });
    return bar;
  }
  if (technique === "stab") {
    stabTimeline(rng, grooveId).forEach((on, i) => on && hit(i));
    if (!bar.some(Boolean)) hit(0);
    return fixLengths(bar, 3);
  }
  if (technique === "stutter") {
    hit(0, { roll: 1 });
    const weak = rng.shuffle([2, 3, 6, 7, 10, 11, 14, 15]).slice(0, rng.int(4, 6));
    for (const i of weak) hit(i, { roll: rng.chance(0.5) ? rng.pick(groove.rolls || [2]) : 1 });
    return fixLengths(bar, 2);
  }
  // chop and flip: weighted toward strong positions, more for chop.
  hit(0);
  const want = technique === "flip" ? rng.int(3, 5) : rng.int(5, 9);
  const positions = technique === "flip" ? [2, 4, 6, 8, 10, 12, 14, 3, 7, 11] : Array.from({ length: 15 }, (_, i) => i + 1);
  const weights = metricWeights("4/4");
  const pool = positions.map((i) => [i, (weights[i] + 1) ** 1.6 * accentAt(groove, i)]);
  while (bar.filter(Boolean).length < want && pool.length) {
    const i = rng.weighted(pool);
    pool.splice(pool.findIndex(([p]) => p === i), 1);
    hit(i, { reverse: technique === "chop" && rng.chance(0.04) });
  }
  return fixLengths(bar, technique === "flip" ? 4 : rng.pick([2, 2, 3, 4]));
}

/** Every step of a layer, bar by bar, following the phrase form. */
export function makeRhythm(rng, technique, { bars, grooveId, form }) {
  if (technique === "texture") return [];
  const groove = GROOVES[grooveId] || GROOVES.straight;
  const base = baseBar(rng.fork("base"), technique, groove, grooveId);
  const answer = mutateBar(rng.fork("answer"), base, 0.6, groove);
  const plan = phrasePlan(bars, form);
  const steps = [];
  plan.forEach((p, b) => {
    const r = rng.fork(`bar${b}`);
    let bar = p.section.startsWith("B") ? mutateBar(r, answer, Math.max(0, p.variation - 0.6), groove) : p.variation > 0 ? mutateBar(r, base, p.variation, groove) : base;
    if (p.fill && technique !== "loop" && technique !== "texture") bar = addFill(r, bar, groove, p.variation);
    bar = fixLengths(bar.map((s) => (s ? { ...s } : null)), technique === "loop" ? 4 : 4);
    if (technique !== "stab" && !bar[0]) bar[0] = { len: 1, vel: round(accentAt(groove, 0), 2), roll: 1, reverse: false };
    steps.push(...bar);
  });
  return steps;
}

// ---------------------------------------------------------------------------
// Slices: what each step plays, fitted to the chords
// ---------------------------------------------------------------------------

/**
 * Fit a layer's steps to the progression: chops choose the slice (and a
 * small re-pitch) that fits each bar's chord, repeating choices where the
 * form repeats; stabs voice-lead the chords; flips build a line on chord
 * tones; loops play in order; textures shift with the chords.
 */
export function fitSlices(rng, layer, rhythm, { pool, timeline, key, strictness, bars, form }) {
  const { technique, transpose } = layer;
  const plan = phrasePlan(bars, form);
  const weights = metricWeights("4/4");
  const chordAtStep = (s) => chordAt(timeline, s / 4);
  const out = { slices: pool, steps: rhythm.map((s) => (s ? { ...s } : null)) };

  if (technique === "texture") {
    const chroma = decodeChroma(pool[0].chroma);
    const g = rng.fork("grains");
    out.texture = {
      density: round(g.float(9, 16), 1),
      grainLength: round(g.float(0.12, 0.3), 3),
      scan: round(g.float(0.1, 0.8), 2),
      jitter: round(g.float(0.05, 0.3), 2),
      spread: round(g.float(0.4, 0.9), 2),
      reverseChance: round(g.chance(0.4) ? g.float(0.1, 0.4) : 0, 2),
      octaveChance: 0,
      detune: round(g.float(0, 12), 1),
      grainSeed: hashSeed(rng.seed, layer.id, "grains"),
      shifts: timeline.map((seg) => ({ startStep: seg.startBeat * 4, steps: seg.beats * 4, semis: bestShiftToFit(rotateChroma(chroma, transpose), seg.chord, 5).shift }))
    };
    return out;
  }

  if (technique === "loop") {
    let k = 0;
    out.steps = out.steps.map((s) => (s ? { ...s, slice: k++ % pool.length, semis: 0 } : null));
    return out;
  }

  if (technique === "stab") {
    // The hit that fits the chords best on average, then a voicing per chord.
    const scored = pool.map((slice, i) => {
      const fits = timeline.map((seg) => (slice.note !== null ? 0.6 : bestShiftToFit(rotateChroma(decodeChroma(slice.chroma), transpose), seg.chord, 6).fit));
      return { i, score: mean(fits) + (slice.note !== null ? 0.1 : 0) - Math.min(0.2, slice.onsetDist * 4) };
    });
    const { i } = weightedTop(rng.fork("stab"), scored, 3, 3);
    const slice = pool[i];
    if (slice.note !== null) {
      let prev = null;
      out.voicings = timeline.map((seg) => (prev = prev ? voiceLead(prev, seg.chord, { low: 52, high: 79 }) : voice(seg.chord, { voices: 3, center: 64, low: 52, high: 79 })));
      out.steps = out.steps.map((s, step) => {
        if (!s) return null;
        const seg = timeline.findIndex((x) => step / 4 >= x.startBeat && step / 4 < x.startBeat + x.beats);
        return { ...s, slice: i, semis: 0, notes: out.voicings[Math.max(0, seg)] };
      });
    } else {
      // A chord-like hit moves root to root (house and garage chord stabs).
      const srcRoot = slice.root ?? argmaxPc(slice.chroma);
      out.steps = out.steps.map((s, step) => {
        if (!s) return null;
        const chord = chordAtStep(step);
        return { ...s, slice: i, semis: shortestShift(pcOf(srcRoot + transpose), chord.root) };
      });
    }
    return out;
  }

  if (technique === "flip") {
    let prev = 67;
    out.steps = out.steps.map((s, step) => {
      if (!s) return null;
      const chord = chordAtStep(step);
      const strong = weights[step % 16] >= 3;
      let target;
      if (strong) {
        const tones = chordPcs(chord);
        target = [];
        for (let m = 55; m <= 79; m++) if (tones.includes(pcOf(m))) target.push(m);
        target = target.sort((x, y) => Math.abs(x - prev) - Math.abs(y - prev))[rng.chance(0.25) ? 1 : 0];
      } else target = clamp(stepDegrees(prev, rng.pick([-1, 1, -2, 2]), key), 55, 79);
      prev = target;
      // The slice whose own note is closest, so the varispeed stays small.
      let best = 0;
      for (let i = 1; i < pool.length; i++) {
        const d = (n) => Math.abs(shortestShift(pcOf(n), pcOf(target)));
        if (d(pool[i].note ?? 60) < d(pool[best].note ?? 60)) best = i;
      }
      return { ...s, slice: best, semis: 0, notes: [target] };
    });
    return out;
  }

  // chop and stutter: the best few (slice, re-pitch) pairs per chord, once.
  const shifts = [0, -1, 1, -2, 2, -3, 3, -4, 4, -5, 5];
  const memo = new Map();
  const tops = new Map();
  const chromas = pool.map((slice) => decodeChroma(slice.chroma));
  const dropBelow = 0.2 + 0.35 * strictness;
  const topFor = (chord, strong) => {
    const id = `${chord.root}:${chord.quality}:${strong}`;
    if (!tops.has(id)) {
      const scored = [];
      pool.forEach((slice, i) => {
        for (const shift of shifts) {
          const fit = chordFit(rotateChroma(chromas[i], transpose + shift), chord);
          let score = fit - 0.04 * Math.abs(shift) - (slice.crosses ? 0.2 : 0) - Math.min(0.2, slice.onsetDist * 4);
          if (strong && slice.bassPc !== null) score += pcOf(slice.bassPc + transpose + shift) === chord.root ? 0.1 : 0;
          scored.push({ i, shift, fit, score });
        }
      });
      tops.set(id, scored.sort((x, y) => y.score - x.score).slice(0, 6));
    }
    return tops.get(id);
  };
  out.steps = out.steps.map((s, step) => {
    if (!s) return null;
    const bar = Math.floor(step / 16);
    const p = plan[bar] || { variation: 0 };
    const chord = chordAtStep(step);
    const strong = weights[step % 16] >= 3;
    const memoKey = `${step % 16}|${chord.root}:${chord.quality}`;
    if (memo.has(memoKey) && rng.chance(1 - p.variation)) return { ...s, ...memo.get(memoKey) };
    const pick = weightedTop(rng, topFor(chord, strong), 3, 4);
    // A hit nothing fits is silenced, not removed: a held pattern keeps it
    // and the next chords may have a slice for it.
    if (pick.fit < dropBelow && step % 16 !== 0) return { len: s.len, vel: s.vel, roll: s.roll, reverse: s.reverse, drop: true };
    const choice = { slice: pick.i, semis: pick.shift };
    if (!memo.has(memoKey)) memo.set(memoKey, choice);
    return { ...s, ...choice };
  });
  return out;
}

// ---------------------------------------------------------------------------
// The theory view: what the ruleset reads
// ---------------------------------------------------------------------------

/** A recipe as the ruleset sees it (lib/theory/rules.js). */
export function theoryView(recipe) {
  const timeline = recipe.progression.map((p) => ({ startBeat: p.startBeat, beats: p.beats, chord: { root: p.root, quality: p.quality, roman: p.roman, fn: p.fn } }));
  return {
    meter: "4/4",
    stepsPerBar: STEPS_PER_BAR,
    stepsPerBeat: 4,
    bars: recipe.bars,
    tempo: recipe.tempo,
    key: recipe.key,
    timeline,
    progressionId: recipe.progressionId,
    progressionFromSource: recipe.design?.progression?.id === "follow",
    groove: GROOVES[recipe.groove.id] || GROOVES.straight,
    form: phrasePlan(recipe.bars, recipe.form),
    layers: recipe.layers.map((layer) => {
      const band = [20, 20000];
      for (const fx of layer.chain || []) {
        if (fx.type === "highpass") band[0] = Math.max(band[0], fx.freq);
        if (fx.type === "lowpass") band[1] = Math.min(band[1], fx.freq);
      }
      let events;
      if (layer.technique === "texture") {
        const slice = layer.slices[0];
        events = (layer.texture?.shifts || []).map((sh) => ({ step: sh.startStep, len: sh.steps, vel: 0.6, semis: layer.transpose + sh.semis, chroma: decodeChroma(slice.chroma) }));
      } else {
        events = [];
        layer.steps.forEach((s, step) => {
          if (!s || s.drop) return;
          const slice = layer.slices[s.slice] || layer.slices[0];
          const ev = { step, len: s.len, vel: s.vel, semis: layer.transpose + (s.semis || 0), slice: s.slice, onsetDist: slice.onsetDist, crossesChange: slice.crosses };
          if (s.notes) ev.pitches = s.notes;
          else {
            ev.chroma = decodeChroma(slice.chroma);
            if (slice.bassPc !== null && slice.bassPc !== undefined) ev.bassPc = slice.bassPc;
          }
          events.push(ev);
        });
      }
      return { id: layer.id, technique: layer.technique, sourceKey: layer.sourceKey, transpose: layer.transpose, band, gainDb: layer.gain, voicings: layer.voicings, events };
    })
  };
}

/** What each part's value is drawn from: re-rolling a part redraws these too. */
export const DEPENDS = {
  layers: ["key", "progression", "tempo", "rhythm", "slices"],
  key: ["progression", "slices"],
  progression: ["slices"],
  tempo: [],
  bars: ["rhythm", "slices"],
  groove: [],
  rhythm: ["slices"],
  slices: [],
  character: [],
  strictness: ["slices"]
};

/**
 * What a hand edit in Arrange stands on, so locks: the hits were placed on
 * this pattern, fitted to these chords in this key, in these layers and
 * bars. Generate then keeps the edit and re-rolls only what's left (tempo,
 * groove, character, strictness) until the person unlocks a row.
 */
export const EDIT_HOLDS = ["layers", "key", "progression", "bars", "rhythm", "slices"];

/**
 * The locks for re-rolling one part: every other part is held, except the
 * parts drawn from it, which are redrawn unless the person locked them.
 */
export function diceLocks(part, userLocks = {}) {
  const free = new Set([part, ...(DEPENDS[part] || [])]);
  const out = {};
  for (const p of PARTS) out[p] = free.has(p) ? p !== part && userLocks[p] === true : true;
  return out;
}

/** The ruleset's verdict on a recipe at its strictness. */
export const theoryCheck = (recipe) => evaluate(theoryView(recipe), { strictness: recipe.strictness });

// ---------------------------------------------------------------------------
// Resolving the design
// ---------------------------------------------------------------------------

/** The section's chords, one per bar, as the progression ("From source"). */
function followSource(lead, section, transpose, bars) {
  const h = sectionHarmony(lead.analysis, section);
  const out = [];
  const srcBars = Math.max(1, h.bars);
  for (let b = 0; b < bars; b++) {
    const from = h.barOffset + (b % srcBars) * 4;
    const tally = new Map();
    for (const [start, beats, root, quality] of h.chords) {
      const overlap = Math.min(start + beats, from + 4) - Math.max(start, from);
      if (overlap > 0) tally.set(`${root}:${quality}`, (tally.get(`${root}:${quality}`) || 0) + overlap);
    }
    const best = [...tally.entries()].sort((x, y) => y[1] - x[1])[0];
    if (best) {
      const [root, quality] = best[0].split(":");
      out.push({ root: pcOf(Number(root) + transpose), quality });
    } else out.push(out[out.length - 1] || null);
  }
  return out;
}

/** The chords of a progression design in a key. */
export function progressionFor(design, key, ctx) {
  if (design.id === "follow") {
    const chords = followSource(ctx.lead, ctx.leadSection, ctx.leadTranspose, ctx.bars).map((c) => c || { root: key.tonic, quality: familyOf(key) === "minor" ? "min" : "maj" });
    return chords.map((c) => placeChord(c, key));
  }
  if (design.romans?.length) return design.romans.map((r) => parseRoman(r, key)).filter(Boolean).map((c) => placeChord(c, key));
  return progressionChords(design.id, key) || [placeChord({ root: key.tonic, quality: "maj" }, key)];
}

function timelineEntries(chords, bars, harmonicRhythm) {
  const rhythm = chords.length > bars * (harmonicRhythm === "half" ? 2 : 1) ? "half" : harmonicRhythm;
  return progressionTimeline(chords, { bars, rhythm }).map((seg) => ({ startBeat: seg.startBeat, beats: seg.beats, root: seg.chord.root, quality: seg.chord.quality, roman: seg.chord.roman, fn: seg.chord.fn }));
}

/** How well the material can play a progression: each chord's best-fitting slice, averaged. */
function sourceFit(chords, pools) {
  if (!pools.length) return 0.5;
  return mean(
    chords.map((chord) => {
      let best = 0;
      for (const { slices, transpose } of pools) for (const s of slices) best = Math.max(best, chordFit(rotateChroma(decodeChroma(s.chroma), transpose), chord));
      return best;
    })
  );
}

function drawProgression(rng, style, key, pools, ctx, avoid = null) {
  if (style.progressions === "follow") return { id: "follow" };
  const ids = style.progressions.map(([id]) => id);
  const weight = new Map(style.progressions);
  const allowance = style.colour > 0.15 ? 1 : 0;
  const options = progressionOptions(key, ids).filter((o) => o.borrowed <= allowance);
  const candidates = [];
  for (let k = 0; k < 10; k++) {
    const r = rng.fork(`prog${k}`);
    let design;
    if (!options.length || r.chance(0.25)) {
      const chords = generateProgression(r, key, { length: ctx.bars >= 4 ? 4 : Math.max(2, ctx.bars), sevenths: r.chance(style.sevenths), colour: style.colour });
      design = { id: "generated", romans: chords.map((c) => c.roman) };
    } else {
      const o = r.weighted(options.map((x) => [x, (weight.get(x.id) || 1) * (x.crossFamily ? 0.3 : 1)]));
      design = { id: o.id };
    }
    // Each progression once, and a re-roll never hands back the one it replaces.
    if (candidates.some((c) => same(c.design, design)) || (avoid && same(avoid, design))) continue;
    const chords = progressionFor(design, key, ctx);
    const plausible = progressionPlausibility(chords, key);
    if (design.id === "generated" && plausible < 0.55) continue;
    candidates.push({ design, score: 0.5 * plausible + 0.5 * sourceFit(chords, pools) + (design.id !== "generated" ? 0.05 : 0) });
  }
  if (!candidates.length) return avoid || { id: options[0]?.id || style.progressions[0][0] };
  return weightedTop(rng, candidates, 3, 3).design;
}

function nearestOctave(tempo, lo = MIN_TEMPO, hi = MAX_TEMPO) {
  let t = tempo;
  while (t < lo) t *= 2;
  while (t > hi) t /= 2;
  return t;
}

/**
 * refs: [{ id, name, analysis (v2), tempoOverride?, section? }].
 * opts: {
 *   seed,
 *   design: { style, layers, key, progression, tempo, bars, groove, character, strictness },
 *   locks: { [part]: true }  (PARTS),
 *   base: the v2 recipe being re-rolled (locked rhythm and slices come from it),
 *   reroll: the part being re-rolled with the dice, if any
 * }
 * An unlocked groove or character comes from the style. Only re-rolling that
 * part itself reaches past the style, for something different from before.
 */
export function forgeSample(refs, { seed, design = {}, locks = {}, base = null, reroll = null } = {}) {
  // Where Basic Pitch has read a reference's notes, they sharpen its chords,
  // bass and slice pitches (lib/engine/notes.js).
  const usable = (refs || [])
    .filter((r) => r?.analysis?.beatChroma)
    .slice(0, MAX_REFERENCES)
    .map((r) => (r.notes ? { ...r, analysis: withNotes(r.analysis, r.notes) } : r));
  if (!usable.length) throw new Error((refs || []).length ? "These references are still being analysed." : "Add a reference track first.");
  const rng = makeRng(seed >>> 0);
  const prev = base?.v === RECIPE_V2 ? base : null;
  const styleId = STYLES[design.style] ? design.style : "source";
  const style = STYLES[styleId];
  const byId = new Map(usable.map((r) => [r.id, r]));
  const locked = (part) => locks[part] === true && design[part] !== undefined && design[part] !== null;
  const changed = new Set();
  const note = (part, value) => {
    if (!prev || !same(prev.design?.[part], value)) changed.add(part);
    return value;
  };

  // Layers: technique, reference and section.
  let layerDesign = locked("layers")
    ? design.layers
        .filter((l) => byId.has(l.ref) && TECHNIQUE_LABELS[l.technique])
        .slice(0, 3)
        .map((l) => ({ technique: l.technique, ref: l.ref, section: l.section?.end > l.section?.start ? l.section : chooseSection(rng.fork(`section:${l.technique}`), byId.get(l.ref), l.technique) }))
    : null;
  if (!layerDesign?.length) {
    const r = rng.fork("layers");
    const techniques = (style.layers || ["chop"]).slice(0, 3);
    const used = new Map();
    layerDesign = techniques.map((technique) => {
      const scored = usable.map((ref) => ({ ref, score: (SUITS[technique] || SUITS.chop)(ref.analysis) / (1 + (used.get(ref.id) || 0)) }));
      const { ref } = weightedTop(r, scored, usable.length, 2);
      used.set(ref.id, (used.get(ref.id) || 0) + 1);
      return { technique, ref: ref.id, section: chooseSection(r.fork(technique), ref, technique) };
    });
  }
  layerDesign = note("layers", layerDesign);
  const lead = byId.get(layerDesign[0].ref);
  const leadSection = layerDesign[0].section;
  const leadHarmony = sectionHarmony(lead.analysis, leadSection);
  const leadKey = sectionKey(lead.analysis, leadHarmony);

  // Key: the lead section's, in a scale the style likes from the same family.
  let key;
  if (locked("key") && SCALES[design.key.scale]) key = { tonic: pcOf(design.key.tonic), scale: design.key.scale };
  else {
    const detected = leadKey;
    const family = detected.mode === "minor" ? "minor" : "major";
    const options = (style.scales || []).filter(([s]) => SCALES[s]?.family === family);
    if (options.length || !style.scales?.length) key = { tonic: pcOf(detected.tonic), scale: options.length ? rng.fork("scale").weighted(options) : family };
    else {
      // A minor style on a major record (or the reverse) moves to the
      // relative key: the same notes, centred on the other tonic.
      const scale = rng.fork("scale").weighted(style.scales);
      key = { tonic: pcOf(detected.tonic + (family === "major" ? 9 : 3)), scale };
    }
  }
  key = note("key", key);

  const sectionKeys = layerDesign.map((l, i) => {
    const k = i === 0 ? leadKey : sectionKey(byId.get(l.ref).analysis, sectionHarmony(byId.get(l.ref).analysis, l.section));
    return { tonic: k.tonic, mode: k.mode, confidence: k.confidence ?? 1 };
  });
  const transposes = sectionKeys.map((k) => keyShift(k, key));

  // Bars come before the progression ("follow" reads one chord per bar); tempo decides the cap.
  const srcTempo = referenceTempo(lead);
  let tempo;
  if (locked("tempo")) tempo = clamp(Number(design.tempo) || 120, MIN_TEMPO, MAX_TEMPO);
  else if (!style.tempo) tempo = nearestOctave(srcTempo);
  else {
    const [lo, hi] = style.tempo;
    const fits = [srcTempo, srcTempo * 2, srcTempo / 2].filter((t) => t >= lo && t <= hi);
    tempo = fits.length ? fits[0] : rng.fork("tempo").int(Math.ceil(lo), Math.floor(hi));
  }
  // A loop plays one source beat per beat: its tempo follows its pitch (varispeed).
  const loopIndex = layerDesign.findIndex((l) => l.technique === "loop");
  if (loopIndex >= 0 && !locked("tempo")) tempo = nearestOctave(referenceTempo(byId.get(layerDesign[loopIndex].ref)) * 2 ** (transposes[loopIndex] / 12));
  tempo = note("tempo", round(tempo, 2));

  let bars = locked("bars") && BAR_CHOICES.includes(Number(design.bars)) ? Number(design.bars) : style.bars || 4;
  while (bars > 1 && (bars * 240) / tempo > MAX_SECONDS) bars /= 2;
  bars = note("bars", bars);

  const pools = layerDesign.map((l) => slicePool(byId.get(l.ref), l.section, l.technique));
  const ctx = { lead, leadSection, leadTranspose: transposes[0], bars };
  const fitPools = layerDesign.map((l, i) => ({ slices: pools[i], transpose: transposes[i] })).filter((_, i) => ["chop", "stutter", "texture"].includes(layerDesign[i].technique));
  let progression;
  if (locked("progression")) progression = design.progression;
  else progression = drawProgression(rng.fork("progression"), style, key, fitPools, ctx, prev?.design?.progression);
  progression = note("progression", progression);
  const chords = progressionFor(progression, key, ctx);
  const timeline = timelineEntries(chords, bars, style.harmonicRhythm || "bar");

  let groove;
  if (locked("groove") && GROOVES[design.groove.id]) groove = { id: design.groove.id, swing: clamp(Number(design.groove.swing) || 0.5, 0.5, 0.75), humanize: clamp(Number(design.groove.humanize) || 0, 0, 1) };
  else {
    const r = rng.fork("groove");
    const id = reroll === "groove" && prev ? r.pick(GROOVE_IDS.filter((g) => g !== "free" && g !== prev.groove?.id)) : style.groove;
    groove = { id, swing: GROOVES[id].swing, humanize: style.humanize ?? 0.1 };
  }
  groove = note("groove", groove);
  const strictness = note("strictness", locked("strictness") ? clamp(Number(design.strictness), 0, 1) : style.strictness ?? 0.7);
  let character;
  if (locked("character")) character = { id: design.character.id, amount: clamp(Number(design.character.amount) || 0, 0, 1) };
  else if (reroll === "character" && prev) {
    const r = rng.fork("character");
    character = { id: r.pick(["clean", "dusty", "haze", "air", "dark", "glitch"].filter((c) => c !== prev.character?.id)), amount: round(r.float(0.2, 0.8), 2) };
  } else character = { ...style.character };
  character = note("character", character);
  const form = style.form || "AAAB";
  const duration = (bars * 240) / tempo;

  const shell = {
    v: RECIPE_V2,
    seed: seed >>> 0,
    seedLabel: seedLabel(seed >>> 0),
    style: styleId,
    tempo,
    meter: "4/4",
    bars,
    beats: bars * 4,
    duration,
    key,
    progressionId: progression.id === "follow" || progression.id === "generated" ? null : progression.id,
    progression: timeline,
    groove,
    form,
    strictness,
    character
  };

  // Rhythm and slices: candidates, scored by the ruleset.
  // A held pattern carries over layer by layer where the technique is the
  // same (steps are 16ths, so only a new length releases them). Held cuts
  // also need the same reference and section, and the same key and chords.
  const holdRhythm = locks.rhythm === true && prev && !changed.has("bars");
  const holdSlices = locks.slices === true && holdRhythm && !["key", "progression"].some((p) => changed.has(p));
  const prevAt = (i, l) => {
    const p = prev?.layers?.[i];
    return p && p.technique === l.technique ? p : null;
  };
  const keepsRhythm = (i, l) => holdRhythm && !!prevAt(i, l);
  const keepsSlices = (i, l) => holdSlices && !!prevAt(i, l) && prevAt(i, l).ref === l.ref && same(prevAt(i, l).section, l.section);
  const allKept = layerDesign.every((l, i) => keepsSlices(i, l));
  const candidates = [];
  for (let k = 0; k < (allKept ? 1 : CANDIDATES); k++) {
    const r = rng.fork(`candidate${k}`);
    const layers = layerDesign.map((l, i) => {
      const ref = byId.get(l.ref);
      const id = `L${i + 1}`;
      const prevLayer = prevAt(i, l);
      const layer = { id, technique: l.technique, ref: ref.id, refName: ref.name, section: l.section, sourceKey: sectionKeys[i], transpose: transposes[i] };
      if (keepsSlices(i, l)) return { ...layer, slices: prevLayer.slices, steps: prevLayer.steps, voicings: prevLayer.voicings, texture: prevLayer.texture };
      const rhythm = keepsRhythm(i, l) ? prevLayer.steps.map((s) => (s ? { len: s.len, vel: s.vel, roll: s.roll, reverse: s.reverse } : null)) : makeRhythm(r.fork(`${id}:rhythm`), l.technique, { bars, grooveId: groove.id, form });
      const fitted = fitSlices(r.fork(`${id}:slices`), layer, rhythm, { pool: pools[i], timeline: shell.progression.map((p) => ({ startBeat: p.startBeat, beats: p.beats, chord: p })), key, strictness, bars, form });
      return { ...layer, ...fitted };
    });
    const recipe = { ...shell, layers: layers.map((layer, i) => finishLayer(layer, character, shell, i, prevAt(i, layerDesign[i]), keepsSlices(i, layerDesign[i]))) };
    candidates.push({ recipe, score: theoryCheck(recipe).score });
  }
  const chosen = weightedTop(rng.fork("choose"), candidates, 3, 6).recipe;

  const brightness = usable.reduce((s, r) => s + (r.analysis.brightness || 2000), 0) / usable.length;
  const adjectives = ADJECTIVES[character.id] || ADJECTIVES.chop;
  const n = rng.fork("name");
  const recipe = {
    ...chosen,
    name: prev?.name && locks.name ? prev.name : `${n.pick(adjectives)} ${n.pick(NOUNS)}`,
    design: { style: styleId, layers: layerDesign, key, progression, tempo, bars, groove, character, strictness },
    master: masterFor(character, { seed, brightness })
  };
  return recipe;
}

export const MAX_PADS = 16;

/**
 * The slices a layer keeps as its pads, renumbered in time order: every one
 * its steps play, then others spread across the section, up to 16. Arrange
 * offers them to place by hand; the rest of the pool is not stored.
 */
function keepPads(layer) {
  if (layer.technique === "texture" || !layer.steps?.length) return layer;
  const pool = layer.slices;
  const used = new Set(layer.steps.filter((s) => s && !s.drop).map((s) => s.slice ?? 0));
  const spare = pool.map((_, i) => i).filter((i) => !used.has(i));
  const extra = Math.min(Math.max(0, MAX_PADS - used.size), spare.length);
  const keep = [...used];
  for (let k = 0; k < extra; k++) keep.push(spare[Math.floor((k * spare.length) / extra)]);
  keep.sort((a, b) => pool[a].offset - pool[b].offset || a - b);
  const index = new Map(keep.map((old, i) => [old, i]));
  return { ...layer, slices: keep.map((i) => pool[i]), steps: layer.steps.map((s) => (s && !s.drop ? { ...s, slice: index.get(s.slice ?? 0) } : s)) };
}

/**
 * What the person set by hand on a layer stays through Generate: its octave
 * while its cuts are held, and an edited effect chain until they reset it.
 */
function finishLayer(layer, character, shell, index, prev = null, held = false) {
  const out = {
    ...keepPads(layer),
    gain: index === 0 ? 0 : Math.min(-2, TECHNIQUE_GAIN[layer.technique] ?? -3),
    pan: layer.technique === "stab" ? 0.25 : layer.technique === "flip" ? -0.2 : 0,
    chain: layerChain(layer.technique, character, { duration: shell.duration, beats: shell.beats }),
    sends: layerSends(layer.technique, character)
  };
  if (held && prev?.octave) out.octave = prev.octave;
  if (prev?.chainEdited) {
    out.chain = prev.chain;
    out.chainEdited = true;
  }
  return out;
}

/**
 * Re-roll one part of one layer, holding everything else, the other layers
 * included: "rhythm" draws a new pattern (and the cuts on it), "slices" new
 * cuts and pitches on the same pattern. The layer keeps its sound.
 */
export function diceLayer(refs, recipe, layerId, part, { seed } = {}) {
  const i = recipe.layers.findIndex((l) => l.id === layerId);
  if (i < 0) throw new Error(`No layer ${layerId}.`);
  if (!["rhythm", "slices"].includes(part)) throw new Error(`A layer can't re-roll its ${part}.`);
  const fresh = forgeSample(refs, { seed, design: recipe.design, locks: diceLocks(part), base: recipe, reroll: part }).layers[i];
  const layer = { ...recipe.layers[i], slices: fresh.slices, steps: fresh.steps };
  delete layer.voicings;
  delete layer.texture;
  if (fresh.voicings) layer.voicings = fresh.voicings;
  if (fresh.texture) layer.texture = fresh.texture;
  return { ...recipe, layers: recipe.layers.map((l, j) => (j === i ? layer : l)) };
}

// ---------------------------------------------------------------------------
// Adjustments, labels
// ---------------------------------------------------------------------------

/** What each post slider shows before it is touched. Chaos has no meaning in v2. */
export function generatedControls2(recipe) {
  return {
    pitch: 0,
    tone: recipe.master.tone,
    chop: null,
    space: recipe.master.reverb.ret,
    echo: recipe.master.delay.ret,
    drive: recipe.master.drive,
    crush: recipe.master.crush,
    width: recipe.master.width
  };
}

/** The recipe with the person's adjustments folded in. Pitch moves every layer and the key together. */
export function applyAdjust2(recipe, adjust = {}) {
  const a = sanitizeAdjust(adjust);
  const r = structuredClone(recipe);
  const pitch = a.pitch ?? 0;
  r.layers = r.layers.map((layer) => {
    const la = a.layers?.[layer.id] || {};
    layer.pitch = pitch;
    layer.mute = la.mute === true;
    layer.level = la.gain ?? 1;
    if (la.pan !== undefined) layer.pan = la.pan;
    return layer;
  });
  if (a.tone !== undefined) r.master.tone = a.tone;
  if (a.space !== undefined) r.master.reverb.ret = a.space;
  if (a.echo !== undefined) r.master.delay.ret = a.echo;
  if (a.drive !== undefined) r.master.drive = a.drive;
  if (a.crush !== undefined) r.master.crush = a.crush;
  if (a.width !== undefined) r.master.width = a.width;
  r.reverse = a.reverse === true;
  r.key = { ...r.key, tonic: pcOf(r.key.tonic + pitch) };
  return r;
}

export function recipeSummary2(recipe) {
  return [`${round(recipe.tempo, 1)} BPM`, keyName(recipe.key), `${recipe.bars} bar${recipe.bars === 1 ? "" : "s"}`, STYLES[recipe.style]?.label, `#${recipe.seedLabel}`].filter(Boolean).join(" · ");
}

export function describeLayer2(layer) {
  const details = [];
  const fmt = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
  details.push(`${fmt(layer.section.start)}–${fmt(layer.section.end)}`);
  if (layer.transpose) details.push(`${layer.transpose > 0 ? "+" : "−"}${Math.abs(layer.transpose)} st to key`);
  const hits = (layer.steps || []).filter((s) => s && !s.drop).length;
  if (layer.technique !== "texture") details.push(`${hits} hits`);
  if (layer.texture) details.push("follows the chords");
  if (layer.voicings) details.push("voice-led");
  return details;
}

/** The chord names of a recipe's progression, bar by bar. */
export function chordNames(recipe) {
  const flats = prefersFlats(recipe.key.tonic, SCALES[recipe.key.scale]?.family);
  return recipe.progression.map((p) => ({ startBeat: p.startBeat, beats: p.beats, name: chordNameOf(p, flats), roman: p.roman, fn: p.fn }));
}

const QUALITY_SYMBOL = { maj: "", min: "m", dim: "dim", aug: "aug", sus2: "sus2", sus4: "sus4", 5: "5", 7: "7", maj7: "maj7", m7: "m7", mMaj7: "mMaj7", m7b5: "m7b5", dim7: "dim7", "maj7#5": "maj7#5", 9: "9", maj9: "maj9", m9: "m9", 13: "13" };
const chordNameOf = (c, flats) => `${pcName(c.root, flats)}${QUALITY_SYMBOL[c.quality] ?? ""}`;
