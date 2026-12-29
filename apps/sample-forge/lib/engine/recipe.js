// The recipe: everything that decides how a sample sounds, as plain JSON.
//
// makeRecipe() turns references + a seed + a duration into a recipe. It never
// touches audio: it reads each reference's analysis (lib/engine/analysis.js)
// to choose where to cut, how to pitch, and which chain to run each layer
// through. plan.js turns a recipe into playback events and graph.js renders
// those with Web Audio. A sample is stored as its recipe plus the person's
// adjustments, so it can be re-rendered, tweaked or varied at any time.

import { hashSeed, makeRng, seedLabel } from "./rng.js";
import { keyLabel } from "./analysis.js";

export const RECIPE_VERSION = 1;
/** Forge 2 recipes (forge.js): explicit decisions, rendered by plan2.js. */
export const RECIPE_V2 = 2;
/** The longest a Forge 2 sample may be, in seconds. */
export const MAX_SECONDS = 32;
export const MIN_DURATION = 5;
export const MAX_DURATION = 20;
export const MAX_REFERENCES = 3;
export const ROLES = ["beat", "texture", "stab"];

/**
 * Moods bias every choice. "any" picks one per sample.
 * Ranges are [min, max]; chances are 0..1.
 */
export const MOODS = {
  dusty: {
    label: "Dusty",
    blurb: "Lo-fi chops with soft tops and a little crunch.",
    tempo: [70, 98],
    roles: { beat: 1, texture: 0.6, stab: 0.35 },
    semis: [[0, 5], [-2, 1.5], [-5, 2], [-7, 1], [-12, 0.5]],
    chaos: [0.12, 0.4],
    bars: [[1, 1], [2, 1]],
    division: [[2, 1], [4, 1]],
    highpass: [40, 140],
    lowpass: [3200, 8000],
    lowpassChance: 0.85,
    drive: 0.6,
    crush: 0.45,
    tremolo: 0.08,
    sweep: 0.12,
    chorus: 0.25,
    reverb: { size: [1.1, 2.4], damp: [0.5, 0.85], ret: [0.15, 0.32] },
    delay: { chance: 0.35, ret: [0.08, 0.2], feedback: [0.2, 0.4] },
    tone: -0.25,
    width: [0.8, 1.1],
    gate: [0.8, 1],
    textureOctave: 0
  },
  haze: {
    label: "Haze",
    blurb: "Slow, washed-out pads and drifting grains.",
    tempo: [64, 96],
    roles: { beat: 0.35, texture: 1.6, stab: 0.3 },
    semis: [[0, 4], [-12, 2], [-5, 1.5], [7, 1.5], [12, 1]],
    chaos: [0.05, 0.25],
    bars: [[2, 1], [1, 0.5]],
    division: [[2, 1], [4, 0.4]],
    highpass: [60, 200],
    lowpass: [2200, 6500],
    lowpassChance: 0.9,
    drive: 0.15,
    crush: 0.1,
    tremolo: 0.15,
    sweep: 0.35,
    chorus: 0.6,
    reverb: { size: [2.6, 5.5], damp: [0.3, 0.7], ret: [0.4, 0.7] },
    delay: { chance: 0.7, ret: [0.15, 0.35], feedback: [0.35, 0.6] },
    tone: -0.15,
    width: [1.1, 1.5],
    gate: [1, 1],
    textureOctave: 0.15
  },
  chop: {
    label: "Chop",
    blurb: "Punchy, re-sequenced chops on the grid.",
    tempo: [84, 150],
    roles: { beat: 1.8, texture: 0.35, stab: 0.75 },
    semis: [[0, 6], [-2, 1], [2, 1], [-5, 1], [5, 0.5]],
    chaos: [0.35, 0.7],
    bars: [[1, 1], [2, 1]],
    division: [[4, 1.2], [2, 1]],
    highpass: [30, 110],
    lowpass: [7000, 16000],
    lowpassChance: 0.4,
    drive: 0.35,
    crush: 0.15,
    tremolo: 0.06,
    sweep: 0.12,
    chorus: 0.05,
    reverb: { size: [0.6, 1.4], damp: [0.4, 0.7], ret: [0.05, 0.16] },
    delay: { chance: 0.3, ret: [0.05, 0.15], feedback: [0.15, 0.3] },
    tone: 0.05,
    width: [0.9, 1.15],
    gate: [0.6, 1],
    textureOctave: 0
  },
  glitch: {
    label: "Glitch",
    blurb: "Stutters, reversals, gates and bit-crush.",
    tempo: [90, 160],
    roles: { beat: 1.6, texture: 0.5, stab: 0.8 },
    semis: [[0, 4], [12, 1], [-12, 1], [7, 1], [-5, 1]],
    chaos: [0.65, 1],
    bars: [[1, 1.5], [2, 1]],
    division: [[4, 1.5], [2, 0.6]],
    highpass: [40, 200],
    lowpass: [4000, 14000],
    lowpassChance: 0.4,
    drive: 0.45,
    crush: 0.55,
    tremolo: 0.4,
    sweep: 0.4,
    chorus: 0.1,
    reverb: { size: [0.8, 2], damp: [0.3, 0.6], ret: [0.08, 0.25] },
    delay: { chance: 0.55, ret: [0.1, 0.3], feedback: [0.25, 0.55] },
    tone: 0.1,
    width: [0.9, 1.3],
    gate: [0.45, 1],
    textureOctave: 0.25
  },
  air: {
    label: "Air",
    blurb: "Bright, lifted tops with long echoes.",
    tempo: [80, 140],
    roles: { beat: 0.9, texture: 1.1, stab: 0.9 },
    semis: [[0, 3], [5, 1.5], [7, 2], [12, 2]],
    chaos: [0.1, 0.4],
    bars: [[1, 1], [2, 1]],
    division: [[2, 1], [4, 1]],
    highpass: [120, 420],
    lowpass: [9000, 16000],
    lowpassChance: 0.2,
    drive: 0.15,
    crush: 0.05,
    tremolo: 0.12,
    sweep: 0.2,
    chorus: 0.45,
    reverb: { size: [1.8, 4], damp: [0.1, 0.4], ret: [0.25, 0.5] },
    delay: { chance: 0.85, ret: [0.15, 0.35], feedback: [0.3, 0.55] },
    tone: 0.35,
    width: [1.1, 1.5],
    gate: [0.85, 1],
    textureOctave: 0.45
  },
  dark: {
    label: "Dark",
    blurb: "Pitched-down, heavy and low-passed.",
    tempo: [66, 110],
    roles: { beat: 1.2, texture: 0.9, stab: 0.5 },
    semis: [[-12, 2], [-7, 1.5], [-5, 2], [-3, 1], [0, 1.5]],
    chaos: [0.15, 0.5],
    bars: [[1, 1], [2, 1]],
    division: [[2, 1], [4, 0.8]],
    highpass: [25, 70],
    lowpass: [1400, 5000],
    lowpassChance: 0.9,
    drive: 0.5,
    crush: 0.2,
    tremolo: 0.1,
    sweep: 0.3,
    chorus: 0.15,
    reverb: { size: [1.6, 3.6], damp: [0.6, 0.9], ret: [0.18, 0.4] },
    delay: { chance: 0.4, ret: [0.08, 0.22], feedback: [0.25, 0.5] },
    tone: -0.45,
    width: [0.85, 1.2],
    gate: [0.85, 1],
    textureOctave: 0
  }
};
export const MOOD_IDS = Object.keys(MOODS);

export const ADJECTIVES = {
  dusty: ["Dusty", "Faded", "Worn", "Velvet", "Smoked", "Amber", "Tape", "Sunday"],
  haze: ["Hazy", "Drifting", "Glass", "Misty", "Slow", "Hollow", "Floating", "Pale"],
  chop: ["Chopped", "Clipped", "Snapped", "Cut", "Punch", "Hard", "Flipped", "Tight"],
  glitch: ["Broken", "Stutter", "Scrambled", "Fractured", "Static", "Jittered", "Bent", "Split"],
  air: ["Bright", "Lifted", "Silver", "Open", "Halo", "Sky", "Gleam", "Weightless"],
  dark: ["Low", "Deep", "Shadow", "Night", "Heavy", "Murk", "Iron", "Smoke"]
};
export const NOUNS = [
  "Loop", "Flip", "Halo", "Ritual", "Signal", "Bloom", "Ghost", "Engine", "Prism", "Ember",
  "Tide", "Pulse", "Relic", "Mirage", "Circuit", "Orbit", "Echo", "Monolith", "Lantern", "Thread",
  "Atlas", "Cinder", "Harbor", "Vessel", "Spire", "Drift", "Static", "Garden", "Mirror", "Hymn"
];

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round = (value, places = 3) => {
  const f = 10 ** places;
  return Math.round(value * f) / f;
};
const logUniform = (rng, [min, max]) => Math.exp(rng.float(Math.log(min), Math.log(max)));
const inRange = (rng, [min, max]) => rng.float(min, max);

export const formatTime = (seconds) => {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, "0")}`;
};

/** The tempo a reference is cut at: the person's override, else the analysis. */
export const referenceTempo = (ref) => Number(ref.tempoOverride) || Number(ref.analysis?.tempo) || 120;

/** Normalise a duration to whole seconds within the slider's range. */
export const normalizeDuration = (value) => clamp(Math.round(Number(value) || 10), MIN_DURATION, MAX_DURATION);

// ---------------------------------------------------------------------------
// Grid and key
// ---------------------------------------------------------------------------

/**
 * The grid tempo for a sample: a whole, even number of beats must fill the
 * duration exactly, so the sample loops on the beat. Picks the count whose
 * tempo sits closest to the source tempo (or its double or half), preferring
 * whole bars and the mood's tempo range.
 */
export function gridFor(sourceTempo, duration, mood = MOODS.chop) {
  const targets = [sourceTempo, sourceTempo * 2, sourceTempo / 2].filter((t) => t >= 50 && t <= 200);
  let best = null;
  for (let beats = 2; beats <= 80; beats += 2) {
    const tempo = (beats * 60) / duration;
    if (tempo < 60 || tempo > 180) continue;
    let score = Math.min(...targets.map((t) => Math.abs(Math.log2(tempo / t))));
    if (beats % 4) score += 0.04;
    if (tempo < mood.tempo[0] || tempo > mood.tempo[1]) score += 0.06;
    if (!best || score < best.score) best = { beats, tempo, score };
  }
  // Not rounded: beats × 60 / tempo must equal the duration exactly.
  return { beats: best.beats, tempo: best.tempo };
}

/** Semitones that move `key` onto `lead` (relative major/minor count as one), in -6..5. */
export function keyShift(key, lead) {
  if (!key || !lead || (key.confidence ?? 1) < 0.15 || (lead.confidence ?? 1) < 0.15) return 0;
  const rel = (k) => (k.mode === "minor" ? k.tonic + 3 : k.tonic) % 12;
  const d = (((rel(lead) - rel(key)) % 12) + 12) % 12;
  return d >= 6 ? d - 12 : d;
}

// ---------------------------------------------------------------------------
// Where to cut: region scoring
// ---------------------------------------------------------------------------

/**
 * Score every window of `length` seconds in a reference. "beat" and "stab"
 * want dense, transient-rich stretches; "texture" wants sustained ones.
 * Near-silent windows and the outer 3% (intros, fade-outs) are pushed down.
 */
export function scoreRegions(analysis, length, kind = "beat") {
  const hop = analysis?.hop || 0.25;
  const energy = analysis?.energy || [];
  const flux = analysis?.flux || [];
  const total = analysis?.analyzedSeconds || energy.length * hop;
  const w = Math.max(1, Math.round(length / hop));
  if (!energy.length || energy.length <= w) return [{ start: 0, score: 1 }];
  const sorted = [...energy].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] || 0;
  const se = [0];
  const sf = [0];
  for (let i = 0; i < energy.length; i++) {
    se.push(se[i] + energy[i]);
    sf.push(sf[i] + (flux[i] ?? 0));
  }
  const out = [];
  for (let i = 0; i + w <= energy.length; i++) {
    const meanE = (se[i + w] - se[i]) / w;
    if (meanE < 0.04) continue;
    const meanF = (sf[i + w] - sf[i]) / w;
    let minE = Infinity;
    for (let j = i; j < i + w; j++) minE = Math.min(minE, energy[j]);
    let score = kind === "texture" ? meanE * (1.25 - Math.min(1, meanF)) : meanE * (0.25 + meanF);
    if (minE < 0.15 * median) score *= 0.25;
    const start = i * hop;
    if (start < 0.03 * total || start + length > 0.97 * total) score *= 0.6;
    out.push({ start, score });
  }
  return out.length ? out : [{ start: 0, score: 1 }];
}

/** A weighted pick among the best-scoring windows. */
export function pickRegion(rng, analysis, length, kind) {
  const ranked = scoreRegions(analysis, length, kind).sort((a, b) => b.score - a.score);
  const top = ranked.slice(0, Math.max(3, Math.ceil(ranked.length * 0.2)));
  return rng.weighted(top.map((r) => [r.start, r.score * r.score + 1e-9]));
}

/** Snap a time down onto the reference's beat grid (or up, if that lands before zero). */
function snapToBeat(time, beat, offset) {
  const k = Math.floor((time - offset) / beat);
  const t = offset + k * beat;
  return t < 0 ? t + beat : t;
}

/** How suited a reference is to a role, from its analysis. */
function suitability(ref, role) {
  const a = ref.analysis || {};
  const mean = (list) => (list?.length ? list.reduce((s, v) => s + v, 0) / list.length : 0.5);
  const flux = mean(a.flux);
  const conf = a.tempoConfidence ?? 0.5;
  if (role === "beat") return 0.2 + conf + flux;
  if (role === "texture") return 0.2 + (1 - flux) + (a.duration > 4 ? 0.3 : 0);
  return 0.2 + flux + Math.min(1, (a.onsets?.length || 0) / 200);
}

// ---------------------------------------------------------------------------
// Chains
// ---------------------------------------------------------------------------

function layerChain(rng, role, mood, grid) {
  const chain = [];
  const hp = role === "stab" ? [150, 600] : role === "texture" ? [Math.max(60, mood.highpass[0]), Math.max(300, mood.highpass[1])] : mood.highpass;
  chain.push({ type: "highpass", freq: Math.round(logUniform(rng, hp)), q: 0.7 });
  const lpChance = role === "texture" ? Math.max(0.6, mood.lowpassChance) : role === "stab" ? mood.lowpassChance * 0.5 : mood.lowpassChance;
  if (rng.chance(lpChance)) {
    const lp = role === "texture" ? [Math.max(1200, mood.lowpass[0] * 0.7), mood.lowpass[1] * 0.85] : mood.lowpass;
    chain.push({ type: "lowpass", freq: Math.round(logUniform(rng, lp)), q: round(rng.float(0.6, 1.4), 2) });
  }
  if (rng.chance(role === "stab" ? 0.65 : 0.45)) {
    const boost = rng.chance(role === "stab" ? 0.75 : 0.5);
    chain.push({
      type: "peaking",
      freq: Math.round(logUniform(rng, role === "stab" ? [700, 4500] : [180, 5000])),
      gain: round((boost ? 1 : -1) * rng.float(2, 6), 1),
      q: round(rng.float(0.7, 2.2), 2)
    });
  }
  const scale = role === "beat" ? 1 : role === "stab" ? 0.7 : 0.35;
  if (rng.chance(mood.drive * scale)) chain.push({ type: "drive", amount: round(rng.float(0.15, 0.65), 2) });
  if (rng.chance(mood.crush * scale)) chain.push({ type: "crush", bits: rng.int(6, 12) });
  if (rng.chance(mood.tremolo * (role === "texture" ? 1.2 : 1))) {
    const perBeat = rng.pick(role === "texture" ? [0.25, 0.5, 1] : [1, 2, 4]);
    chain.push({
      type: "tremolo",
      cycles: Math.max(1, Math.round(grid.beats * perBeat)),
      depth: round(rng.float(0.3, 0.9), 2),
      shape: rng.chance(role === "texture" ? 0.2 : 0.55) ? "square" : "sine"
    });
  }
  if (rng.chance(mood.sweep * (role === "texture" ? 1.3 : 1))) {
    const bars = Math.max(1, Math.round(grid.beats / 4));
    chain.push({
      type: "sweep",
      filter: rng.chance(0.65) ? "lowpass" : "bandpass",
      freq: Math.round(logUniform(rng, [500, 3500])),
      octaves: round(rng.float(1, 2.6), 2),
      cycles: rng.pick([1, 1, bars, Math.max(1, Math.round(bars / 2))]),
      q: round(rng.float(0.8, 5), 2)
    });
  }
  if (rng.chance(mood.chorus * (role === "texture" ? 1.4 : 0.5))) {
    chain.push({ type: "chorus", depth: round(rng.float(0.002, 0.005), 4), cycles: Math.max(1, Math.round(rng.float(0.15, 0.6) * grid.duration)), mix: round(rng.float(0.3, 0.6), 2) });
  }
  return chain;
}

// ---------------------------------------------------------------------------
// The recipe
// ---------------------------------------------------------------------------

function chooseRoles(rng, mood, refCount) {
  const count = clamp(
    refCount === 1 ? rng.weighted([[2, 0.55], [3, 0.3], [1, 0.15]]) : rng.weighted([[refCount, 0.65], [3, 0.25], [2, 0.1]]),
    1,
    3
  );
  const pool = ROLES.map((role) => [role, mood.roles[role]]);
  const roles = [];
  while (roles.length < count && pool.length) {
    const role = rng.weighted(pool);
    roles.push(role);
    pool.splice(pool.findIndex(([r]) => r === role), 1);
  }
  // A lone stab layer is too sparse to be a sample: make it a beat.
  if (!roles.includes("beat") && !roles.includes("texture")) roles[0] = "beat";
  // Rhythm leads: it sets the grid and the key.
  roles.sort((a, b) => ROLES.indexOf(a) - ROLES.indexOf(b));
  return roles;
}

function assignReferences(rng, roles, refs) {
  const used = new Set();
  return roles.map((role) => {
    const fresh = refs.filter((r) => !used.has(r.id));
    const pool = fresh.length ? fresh : refs;
    const ref = rng.weighted(pool.map((r) => [r, suitability(r, role) ** 2]));
    used.add(ref.id);
    return ref;
  });
}

function buildLayer(rng, { id, role, ref, lead, mood, grid, duration, base }) {
  const a = ref.analysis || {};
  const refDuration = a.duration || 0;
  const srcTempoRaw = referenceTempo(ref);
  // Cut at the octave of the source tempo nearest the grid (a 170 BPM source on an 85 grid is cut in half-time).
  const srcTempo = [srcTempoRaw, srcTempoRaw * 2, srcTempoRaw / 2].reduce((best, t) =>
    Math.abs(Math.log2(t / grid.tempo)) < Math.abs(Math.log2(best / grid.tempo)) ? t : best
  );
  const srcBeat = 60 / srcTempo;
  const semis = clamp(keyShift(a.key, lead.analysis?.key) + rng.fork("pitch").weighted(mood.semis), -24, 24);
  const layer = {
    id,
    role,
    ref: ref.id,
    refName: ref.name,
    semis,
    gain: role === "beat" ? 0 : role === "stab" ? round(rng.float(-5, -2), 1) : round(rng.float(-9, -5), 1),
    pan: role === "stab" ? round(rng.float(0.15, 0.4), 2) : role === "beat" ? round(rng.float(-0.08, 0.08), 2) : 0,
    chain: layerChain(rng.fork("chain"), role, mood, { ...grid, duration }),
    sends: {
      reverb: round(role === "texture" ? rng.float(0.45, 0.95) : role === "stab" ? rng.float(0.2, 0.55) : rng.float(0.05, 0.3), 2),
      delay: round(role === "texture" ? rng.float(0, 0.4) : role === "stab" ? rng.float(0.2, 0.65) : rng.float(0, 0.2), 2)
    }
  };
  const cut = rng.fork("cut");
  if (role === "beat") {
    const bars = cut.weighted(mood.bars);
    const regionBeats = Math.max(1, Math.min(bars * 4, Math.floor(refDuration / srcBeat) || 1));
    const length = regionBeats * srcBeat;
    let start = base?.region?.start;
    if (start === undefined) {
      start = pickRegion(cut, a, length, "beat");
      start = snapToBeat(start, srcBeat, a.beatOffset || 0);
    }
    start = clamp(start, 0, Math.max(0, refDuration - length));
    layer.region = { start: round(start, 4), length: round(length, 4) };
    layer.beat = {
      srcTempo: round(srcTempo, 3),
      regionBeats,
      division: cut.weighted(mood.division),
      chaos: round(rng.fork("chaos").float(...mood.chaos), 2),
      gate: round(rng.fork("gate").float(...mood.gate), 2),
      patternSeed: hashSeed(rng.seed, id, "pattern")
    };
  } else if (role === "texture") {
    const length = Math.min(refDuration || 2, base?.region?.length ?? cut.float(1.5, 4));
    let start = base?.region?.start;
    if (start === undefined) start = pickRegion(cut, a, length, "texture");
    start = clamp(start, 0, Math.max(0, refDuration - length));
    const g = rng.fork("grains");
    layer.region = { start: round(start, 4), length: round(length, 4) };
    layer.texture = {
      density: round(g.float(8, 18), 1),
      grainLength: round(g.float(0.09, 0.3), 3),
      scan: round(g.float(0, 1), 2),
      jitter: round(g.float(0.05, 0.35), 2),
      spread: round(g.float(0.3, 0.9), 2),
      reverseChance: round(g.chance(0.4) ? g.float(0.1, 0.5) : 0, 2),
      octaveChance: round(g.chance(mood.textureOctave) ? g.float(0.15, 0.45) : 0, 2),
      detune: round(g.float(0, 18), 1),
      grainSeed: hashSeed(rng.seed, id, "grains")
    };
  } else {
    const onsets = (a.onsets || []).filter(([t]) => t > 0.05 && t < refDuration - 0.2);
    let start = base?.region?.start;
    if (start === undefined) {
      if (onsets.length) {
        const strengths = onsets.map(([, s]) => s).sort((x, y) => y - x);
        const floor = strengths[Math.min(strengths.length - 1, Math.floor(strengths.length * 0.25))];
        const strong = onsets.filter(([, s]) => s >= floor);
        start = Math.max(0, cut.pick(strong)[0] - 0.003);
      } else {
        start = pickRegion(cut, a, 0.4, "stab");
      }
    }
    const next = onsets.find(([t]) => t > start + 0.08);
    const length = Math.max(0.08, Math.min(cut.float(0.14, 0.5), next ? next[0] - start - 0.005 : 0.5, Math.max(0.08, refDuration - start)));
    const r = rng.fork("rhythm");
    const steps = r.pick([8, 16, 16]);
    const minorish = (lead.analysis?.key?.mode || "minor") === "minor";
    layer.region = { start: round(start, 4), length: round(base?.region?.length ?? length, 4) };
    layer.stab = {
      steps,
      pulses: r.int(steps === 8 ? 2 : 3, steps === 8 ? 5 : 7),
      rotation: r.int(0, steps - 1),
      chord: r.pick(minorish ? [[0, 3, 7], [0, 3, 7, 10], [0, 7, 12], [0, 5, 7], [0, 0, 12]] : [[0, 4, 7], [0, 4, 7, 11], [0, 7, 12], [0, 5, 7], [0, 0, 12]]),
      seed: hashSeed(rng.seed, id, "stab")
    };
  }
  return layer;
}

/**
 * refs: [{ id, name, analysis, tempoOverride? }], each analysed.
 * opts: { seed, duration, mood ("any" or a mood id), base? (a recipe to vary:
 * its layers keep their references and cut points, everything else re-rolls) }
 */
export function makeRecipe(refs, { seed, duration, mood = "any", base = null } = {}) {
  const usable = (refs || []).filter((r) => r?.analysis).slice(0, MAX_REFERENCES);
  if (!usable.length) throw new Error("Add a reference track first.");
  const D = normalizeDuration(duration);
  const rng = makeRng(seed >>> 0);
  const moodId = base?.mood && mood === "any" ? base.mood : MOODS[mood] ? mood : rng.fork("mood").pick(MOOD_IDS);
  const m = MOODS[moodId];

  let roles;
  let layerRefs;
  if (base?.layers?.length) {
    const byId = new Map(usable.map((r) => [r.id, r]));
    const kept = base.layers.filter((l) => byId.has(l.ref));
    if (!kept.length) throw new Error("The references this sample was made from are gone.");
    roles = kept.map((l) => l.role);
    layerRefs = kept.map((l) => byId.get(l.ref));
  } else {
    roles = chooseRoles(rng.fork("roles"), m, usable.length);
    layerRefs = assignReferences(rng.fork("refs"), roles, usable);
  }
  const lead = layerRefs[0];
  const grid = gridFor(referenceTempo(lead), D, m);

  const layers = roles.map((role, i) =>
    buildLayer(rng.fork(`L${i + 1}`), {
      id: `L${i + 1}`,
      role,
      ref: layerRefs[i],
      lead,
      mood: m,
      grid,
      duration: D,
      base: base?.layers ? base.layers.filter((l) => layerRefs.some((r) => r.id === l.ref))[i] : null
    })
  );

  const mr = rng.fork("master");
  const brightness = usable.reduce((s, r) => s + (r.analysis.brightness || 2000), 0) / usable.length;
  const lean = brightness < 1200 ? 0.15 : brightness > 3200 ? -0.15 : 0;
  const delayOn = mr.chance(m.delay.chance);
  const leadKey = lead.analysis.key;
  const name = (() => {
    const n = rng.fork("name");
    const adjective = n.pick(ADJECTIVES[moodId]);
    let noun = n.pick(NOUNS);
    if (noun.toLowerCase().startsWith(adjective.slice(0, 3).toLowerCase())) noun = n.pick(NOUNS);
    return `${adjective} ${noun}`;
  })();

  return {
    v: RECIPE_VERSION,
    seed: seed >>> 0,
    seedLabel: seedLabel(seed),
    name,
    mood: moodId,
    duration: D,
    tempo: grid.tempo,
    beats: grid.beats,
    key: leadKey ? { tonic: (((leadKey.tonic + layers[0].semis) % 12) + 12) % 12, mode: leadKey.mode } : null,
    layers,
    master: {
      tone: round(clamp(m.tone + lean + mr.float(-0.15, 0.15), -1, 1), 2),
      reverb: {
        size: round(inRange(mr, m.reverb.size), 2),
        damp: round(inRange(mr, m.reverb.damp), 2),
        predelay: round(mr.float(0.005, 0.04), 3),
        ret: round(inRange(mr, m.reverb.ret), 2),
        seed: hashSeed(seed, "reverb")
      },
      delay: {
        beats: mr.pick([[0.75, 0.5], [0.5, 0.75], [0.75, 0.75], [1, 0.75], [0.5, 1], [0.375, 0.5]]),
        feedback: round(inRange(mr, m.delay.feedback), 2),
        tone: Math.round(logUniform(mr, [1800, 6500])),
        ret: delayOn ? round(inRange(mr, m.delay.ret), 2) : 0
      },
      comp: {
        threshold: Math.round(mr.float(-26, -14)),
        ratio: round(mr.float(2, 5), 1),
        attack: round(mr.float(0.003, 0.03), 3),
        release: round(mr.float(0.08, 0.3), 2)
      },
      drive: round(mr.chance(m.drive * 0.6) ? mr.float(0.05, 0.35) : 0, 2),
      crush: 0,
      width: round(inRange(mr, m.width), 2)
    }
  };
}

/** A new sample from an old one: same references and cut points, new patterns, pitches and chains. */
export function varyRecipe(recipe, refs, { seed, duration } = {}) {
  return makeRecipe(refs, { seed, duration: duration ?? recipe.duration, mood: "any", base: recipe });
}

// ---------------------------------------------------------------------------
// Adjustments (the "post" controls)
// ---------------------------------------------------------------------------

export const ADJUST_LIMITS = {
  pitch: [-12, 12],
  tone: [-1, 1],
  chop: [0, 1],
  space: [0, 1],
  echo: [0, 1],
  drive: [0, 1],
  crush: [0, 1],
  width: [0, 2]
};

/** What each slider shows before the person touches it: the values the forge chose. */
export function generatedControls(recipe) {
  const beat = recipe.layers.find((l) => l.role === "beat");
  return {
    pitch: 0,
    tone: recipe.master.tone,
    chop: beat ? beat.beat.chaos : null,
    space: recipe.master.reverb.ret,
    echo: recipe.master.delay.ret,
    drive: recipe.master.drive,
    crush: recipe.master.crush,
    width: recipe.master.width
  };
}

/** Keep only known, finite, in-range values. Safe on anything a client sends. */
export function sanitizeAdjust(adjust) {
  const out = {};
  if (!adjust || typeof adjust !== "object") return out;
  for (const [key, [min, max]] of Object.entries(ADJUST_LIMITS)) {
    const v = adjust[key];
    if (v === null || v === undefined || v === "") continue;
    const n = Number(v);
    if (Number.isFinite(n)) out[key] = round(clamp(n, min, max), 3);
  }
  if (adjust.reverse === true) out.reverse = true;
  if (adjust.layers && typeof adjust.layers === "object") {
    const layers = {};
    for (const [id, value] of Object.entries(adjust.layers)) {
      if (!/^L[1-9]$/.test(id) || !value || typeof value !== "object") continue;
      const entry = {};
      if (Number.isFinite(Number(value.gain))) entry.gain = round(clamp(Number(value.gain), 0, 1.5), 3);
      if (value.pan !== undefined && value.pan !== null && Number.isFinite(Number(value.pan))) entry.pan = round(clamp(Number(value.pan), -1, 1), 3);
      if (value.mute === true) entry.mute = true;
      if (Object.keys(entry).length) layers[id] = entry;
    }
    if (Object.keys(layers).length) out.layers = layers;
  }
  return out;
}

/** The recipe with the person's adjustments folded in: what actually renders. */
export function applyAdjust(recipe, adjust = {}) {
  const a = sanitizeAdjust(adjust);
  const r = structuredClone(recipe);
  const pitch = a.pitch ?? 0;
  r.layers = r.layers.map((layer) => {
    const la = a.layers?.[layer.id] || {};
    layer.semis = clamp(layer.semis + pitch, -36, 36);
    if (layer.beat && a.chop !== undefined) layer.beat.chaos = a.chop;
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
  if (r.key) r.key = { ...r.key, tonic: (((r.key.tonic + pitch) % 12) + 12) % 12 };
  return r;
}

// ---------------------------------------------------------------------------
// Describing a recipe to a person
// ---------------------------------------------------------------------------

const hz = (f) => (f >= 1000 ? `${round(f / 1000, 1)} kHz` : `${Math.round(f)} Hz`);
const semisLabel = (s) => (s === 0 ? "original pitch" : `${s > 0 ? "+" : "−"}${Math.abs(s)} st`);

export const ROLE_LABELS = { beat: "Chop", texture: "Texture", stab: "Stabs" };

export function describeLayer(layer) {
  const details = [];
  details.push(`from ${formatTime(layer.region?.start || 0)}`);
  details.push(semisLabel(layer.semis));
  if (layer.beat) details.push(`${layer.beat.regionBeats} beats in ${layer.beat.division === 4 ? "16ths" : "8ths"}`);
  if (layer.texture) details.push(`${Math.round(layer.texture.density)} grains/s`);
  if (layer.stab) details.push(`${layer.stab.pulses} hits in ${layer.stab.steps}`);
  for (const fx of layer.chain) {
    if (fx.type === "highpass") details.push(`HP ${hz(fx.freq)}`);
    else if (fx.type === "lowpass") details.push(`LP ${hz(fx.freq)}`);
    else if (fx.type === "peaking") details.push(`${fx.gain > 0 ? "+" : "−"}${Math.abs(fx.gain)} dB at ${hz(fx.freq)}`);
    else if (fx.type === "drive") details.push("drive");
    else if (fx.type === "crush") details.push(`${fx.bits}-bit crush`);
    else if (fx.type === "tremolo") details.push(fx.shape === "square" ? "gate" : "tremolo");
    else if (fx.type === "sweep") details.push(`${fx.filter === "bandpass" ? "band" : "filter"} sweep`);
    else if (fx.type === "chorus") details.push("chorus");
  }
  return details;
}

export function recipeSummary(recipe) {
  const key = recipe.key ? keyLabel(recipe.key.tonic, recipe.key.mode) : null;
  return [`${round(recipe.tempo, 1)} BPM`, key, MOODS[recipe.mood]?.label, `#${recipe.seedLabel}`].filter(Boolean).join(" · ");
}
