// Rhythm: meter, metric weight, syncopation, timelines and groove.
//
// - Metric weight follows Lerdahl & Jackendoff's metrical hierarchy (A
//   Generative Theory of Tonal Music, 1983): a position is as strong as the
//   number of levels (bar, half bar, beat, eighth, sixteenth) it falls on.
// - Syncopation is Longuet-Higgins & Lee's measure (1984): a note followed by
//   silence on a stronger position syncopates by the difference in weight.
// - Timelines are Toussaint's catalogue (The Geometry of Musical Rhythm,
//   2013): the Euclidean rhythms and the claves they generate.
// - Groove is swing (the second note of each pair pushed late, measured the
//   MPC way: 50% straight, 66% a triplet shuffle), a micro-timing map, and an
//   accent map. Templates are idealisations of the named feels, not
//   transcriptions of particular records.

export const METERS = {
  "4/4": { label: "4/4", beatsPerBar: 4, stepsPerBeat: 4 },
  "3/4": { label: "3/4", beatsPerBar: 3, stepsPerBeat: 4 },
  "6/8": { label: "6/8", beatsPerBar: 2, stepsPerBeat: 6, compound: true }
};

export const stepsPerBar = (meter) => {
  const m = METERS[meter] || METERS["4/4"];
  return m.beatsPerBar * m.stepsPerBeat;
};

/** Lerdahl–Jackendoff weights for one bar's steps (bar = highest). */
export function metricWeights(meter = "4/4") {
  const m = METERS[meter] || METERS["4/4"];
  const n = m.beatsPerBar * m.stepsPerBeat;
  const levels = [n]; // the bar
  if (m.beatsPerBar % 2 === 0 && m.beatsPerBar > 2) levels.push(n / 2); // half bar
  levels.push(m.stepsPerBeat); // the beat
  if (m.compound) levels.push(2); // eighths within a dotted quarter
  else levels.push(m.stepsPerBeat / 2); // eighths
  levels.push(1); // sixteenths
  return Array.from({ length: n }, (_, i) => levels.filter((l) => i % l === 0).length);
}

/**
 * Longuet-Higgins & Lee syncopation of a cyclic onset pattern (booleans),
 * normalised by the number of bars so patterns of any length compare.
 */
export function syncopation(onsets, weights) {
  const n = onsets.length;
  const w = (i) => weights[i % weights.length];
  const hits = [];
  for (let i = 0; i < n; i++) if (onsets[i]) hits.push(i);
  if (!hits.length) return 0;
  let total = 0;
  for (let h = 0; h < hits.length; h++) {
    const i = hits[h];
    const next = h + 1 < hits.length ? hits[h + 1] : hits[0] + n;
    let strongest = -Infinity;
    for (let j = i + 1; j < next; j++) strongest = Math.max(strongest, w(j));
    if (strongest > w(i)) total += strongest - w(i);
  }
  return total / Math.max(1, n / weights.length);
}

/** Syncopation scaled 0..1 against the most syncopated pattern of the same density. */
export function syncopationNorm(onsets, weights) {
  const raw = syncopation(onsets, weights);
  const max = weights.length * (Math.max(...weights) - 1) / 2;
  return Math.min(1, raw / Math.max(1, max));
}

/**
 * Euclidean rhythm by Bjorklund's algorithm, the form Toussaint catalogues:
 * `pulses` hits spread as evenly as possible over `steps`, then rotated.
 * E(3,8) is the tresillo x..x..x., E(5,8) the cinquillo x.xx.xx.
 */
export function euclid(pulses, steps, rotation = 0) {
  const k = Math.max(0, Math.min(steps, Math.round(pulses)));
  let out;
  if (k === 0) out = new Array(steps).fill(false);
  else if (k === steps) out = new Array(steps).fill(true);
  else {
    let a = Array.from({ length: k }, () => [true]);
    let b = Array.from({ length: steps - k }, () => [false]);
    while (b.length > 1) {
      const n = Math.min(a.length, b.length);
      const joined = [];
      for (let i = 0; i < n; i++) joined.push([...a[i], ...b[i]]);
      b = a.length > n ? a.slice(n) : b.slice(n);
      a = joined;
    }
    out = [...a, ...b].flat();
  }
  const r = ((rotation % steps) + steps) % steps;
  return [...out.slice(r), ...out.slice(0, r)];
}

const pattern = (text) => [...text].map((c) => c === "x");

/** Timelines on a 16-step bar. */
export const TIMELINES = {
  fourFloor: { label: "Four on the floor", steps: pattern("x...x...x...x...") },
  backbeat: { label: "Backbeat (2 and 4)", steps: pattern("....x.......x...") },
  offbeat: { label: "Offbeats", steps: pattern("..x...x...x...x.") },
  tresillo: { label: "Tresillo E(3,8)", steps: pattern("x..x..x.x..x..x.") },
  cinquillo: { label: "Cinquillo E(5,8)", steps: pattern("x.xx.xx.x.xx.xx.") },
  habanera: { label: "Habanera", steps: pattern("x..xx.x.x..xx.x.") },
  sonClave: { label: "Son clave 3-2", steps: pattern("x..x..x...x.x...") },
  rumbaClave: { label: "Rumba clave 3-2", steps: pattern("x..x...x..x.x...") },
  bossa: { label: "Bossa nova", steps: pattern("x..x..x...x..x..") },
  shiko: { label: "Shiko", steps: pattern("x...x.x...x.x...") },
  gahu: { label: "Gahu", steps: pattern("x..x..x...x...x.") },
  dembow: { label: "Dembow", steps: pattern("x..x..x.x..x..x.") },
  twoStep: { label: "2-step kick", steps: pattern("x.........x.....") }
};

// Accent maps (velocity multipliers) on a 16-step bar.
const ACCENTS = {
  metric: [1, 0.62, 0.74, 0.62, 0.9, 0.62, 0.74, 0.62, 0.95, 0.62, 0.74, 0.62, 0.9, 0.62, 0.74, 0.62],
  backbeat: [1, 0.6, 0.72, 0.64, 1, 0.6, 0.72, 0.68, 0.9, 0.6, 0.72, 0.64, 1, 0.62, 0.74, 0.7],
  halftime: [1, 0.6, 0.72, 0.6, 0.78, 0.6, 0.72, 0.62, 1, 0.6, 0.72, 0.6, 0.78, 0.62, 0.74, 0.66],
  offbeat: [1, 0.6, 0.92, 0.6, 1, 0.6, 0.92, 0.6, 1, 0.6, 0.92, 0.6, 1, 0.6, 0.92, 0.6],
  twostep: [1, 0.6, 0.72, 0.68, 0.95, 0.62, 0.82, 0.7, 0.76, 0.62, 0.92, 0.66, 0.95, 0.62, 0.82, 0.7],
  dembow: [1, 0.6, 0.62, 0.95, 1, 0.6, 0.95, 0.6, 1, 0.6, 0.62, 0.95, 1, 0.6, 0.95, 0.6],
  flat: new Array(16).fill(0.85)
};
const ZERO = new Array(16).fill(0);
// "Drunk" timing in the J Dilla manner: offbeats late by uneven amounts, the
// backbeat dragged, the downbeat a touch early. Milliseconds.
const DILLA = [-4, 16, 6, 22, 14, 12, 4, 24, -6, 18, 8, 20, 16, 14, 6, 26];

/**
 * swing: where the second note of each `unit`-note pair lands, as a share of
 * the pair (0.5 straight, 0.667 triplet). syncopation: the target range
 * (syncopationNorm) for rhythmic layers in this feel. rolls: the retrigger
 * counts a stutter may use (2, 4 = 32nds; 3, 6 = triplets).
 */
export const GROOVES = {
  straight: { label: "Straight", swing: 0.5, unit: 16, accents: ACCENTS.metric, micro: ZERO, syncopation: [0, 0.3], rolls: [2, 4] },
  boombap: { label: "Boom bap (MPC 56%)", swing: 0.56, unit: 16, accents: ACCENTS.backbeat, micro: ZERO, syncopation: [0.08, 0.4], rolls: [2] },
  mpc62: { label: "MPC swing 62%", swing: 0.62, unit: 16, accents: ACCENTS.backbeat, micro: ZERO, syncopation: [0.08, 0.4], rolls: [2] },
  dilla: { label: "Dilla (drunk)", swing: 0.57, unit: 16, accents: ACCENTS.backbeat, micro: DILLA, syncopation: [0.1, 0.45], rolls: [2] },
  shuffle: { label: "Shuffle (triplet)", swing: 2 / 3, unit: 8, accents: ACCENTS.backbeat, micro: ZERO, syncopation: [0.05, 0.35], rolls: [3] },
  halftime: { label: "Half-time", swing: 0.5, unit: 16, accents: ACCENTS.halftime, micro: ZERO, syncopation: [0.05, 0.4], rolls: [2, 4] },
  trap: { label: "Trap (rolls)", swing: 0.5, unit: 16, accents: ACCENTS.halftime, micro: ZERO, syncopation: [0.15, 0.6], rolls: [2, 3, 4, 6] },
  twostep: { label: "UK 2-step", swing: 0.63, unit: 16, accents: ACCENTS.twostep, micro: ZERO, syncopation: [0.2, 0.6], rolls: [2] },
  dembow: { label: "Dembow", swing: 0.5, unit: 16, accents: ACCENTS.dembow, micro: ZERO, syncopation: [0.2, 0.55], rolls: [2] },
  house: { label: "House", swing: 0.54, unit: 16, accents: ACCENTS.offbeat, micro: ZERO, syncopation: [0.05, 0.4], rolls: [2, 4] },
  free: { label: "Free (no pulse)", swing: 0.5, unit: 16, accents: ACCENTS.flat, micro: ZERO, syncopation: [0, 1], rolls: [2] }
};
export const GROOVE_IDS = Object.keys(GROOVES);

/** Swing warp of a position within one swing pair (0..1): the midpoint moves to `swing`. */
function warp(f, swing) {
  return f < 0.5 ? f * (swing / 0.5) : swing + (f - 0.5) * ((1 - swing) / 0.5);
}

/**
 * Seconds from the start of the sample to step `step` (16ths in 4/4), with
 * the groove's swing and micro-timing. `swing` overrides the template's.
 */
export function stepTime(step, stepDur, groove = GROOVES.straight, swing = groove.swing) {
  const pairSteps = groove.unit === 8 ? 4 : 2;
  const pair = Math.floor(step / pairSteps);
  const f = (step - pair * pairSteps) / pairSteps;
  const base = (pair + warp(f, swing)) * pairSteps * stepDur;
  // Not clamped: a downbeat pushed early lands before 0, and the planner
  // wraps it to the end of the loop, where it is heard as the early hit.
  const micro = (groove.micro?.[step % 16] ?? 0) / 1000;
  return base + micro;
}

/**
 * The groove's accent (0..1) on a step. The templates are 4/4 bars; other
 * meters take their accents from the metric weights.
 */
export function accentAt(groove, step, meter = "4/4") {
  if (meter === "4/4") return (groove.accents || ACCENTS.metric)[step % 16];
  const weights = metricWeights(meter);
  const top = Math.max(...weights);
  return 0.55 + 0.45 * ((weights[step % weights.length] - 1) / Math.max(1, top - 1));
}

/** Humanise: bounded random timing (±12 ms × amount) and velocity (±12% × amount). */
export function humanize(rng, amount = 0) {
  const a = Math.max(0, Math.min(1, amount));
  return { dt: rng.float(-0.012, 0.012) * a, dv: rng.float(-0.12, 0.12) * a };
}
