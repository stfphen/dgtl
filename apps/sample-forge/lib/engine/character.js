// Character: a sample's colour, separate from how it's cut. An id and an
// amount (0..1) map deterministically to each layer's effects and to the
// master: the same character at the same amount always sounds the same, so
// re-rolling the pattern never changes the colour and re-rolling the colour
// never changes the pattern.
//
// New effects beyond v1's: "tape" (a delay line wobbled by two LFOs, wow and
// flutter, into a soft saturation) and the master's seeded vinyl "noise".

import { hashSeed } from "./rng.js";

const lerp = (a, b, t) => a + (b - a) * t;
const round = (value, places = 3) => {
  const f = 10 ** places;
  return Math.round(value * f) / f;
};
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// Each technique sits in its own band so layers don't mask each other
// (ruleset A1): chops and loops full range, pads under them, stabs, stutters
// and flips above.
export const TECHNIQUE_BANDS = {
  chop: [50, 14000],
  loop: [40, 16000],
  texture: [120, 1800],
  stab: [500, 9000],
  stutter: [700, 12000],
  flip: [400, 8000]
};

// Where each technique sits in the mix, in dB against the lead layer (A2).
export const TECHNIQUE_GAIN = { chop: 0, loop: 0, texture: -7, stab: -3, stutter: -4, flip: -3 };

/** Bars of a sample's length that an LFO should cycle over, as whole cycles. */
const cyclesOver = (duration, seconds) => Math.max(1, Math.round(duration / seconds));

/**
 * A layer's effect chain for a technique under a character. `ctx` is
 * { duration, beats } of the sample, so LFOs run whole cycles per pass.
 */
export function layerChain(technique, { id = "clean", amount = 0.3 } = {}, { duration, beats }) {
  const a = clamp01(amount);
  const [hp, lp] = TECHNIQUE_BANDS[technique] || TECHNIQUE_BANDS.chop;
  const chain = [{ type: "highpass", freq: hp, q: 0.7 }];
  let lowpass = lp;
  const rhythmic = technique !== "texture";
  switch (id) {
    case "dusty":
      lowpass = Math.min(lowpass, Math.round(lerp(12000, 3800, a)));
      chain.push({ type: "tape", wow: round(lerp(0.4, 2.4, a), 2), flutter: round(lerp(0.1, 0.5, a), 2), wowCycles: cyclesOver(duration, 1.6), flutterCycles: cyclesOver(duration, 0.11), drive: round(lerp(0.04, 0.18, a), 2) });
      if (rhythmic && a > 0.5) chain.push({ type: "crush", bits: Math.round(lerp(12, 9, (a - 0.5) * 2)) });
      break;
    case "haze":
      lowpass = Math.min(lowpass, Math.round(lerp(9000, 2600, a)));
      chain.push({ type: "chorus", depth: round(lerp(0.002, 0.005, a), 4), cycles: cyclesOver(duration, 3), mix: round(lerp(0.25, 0.6, a), 2) });
      break;
    case "air":
      chain.push({ type: "peaking", freq: 7500, gain: round(lerp(2, 6, a), 1), q: 0.8 });
      if (technique === "texture") chain[0].freq = Math.round(lerp(hp, 300, a));
      break;
    case "dark":
      lowpass = Math.min(lowpass, Math.round(lerp(6000, 1500, a)));
      chain.push({ type: "peaking", freq: 120, gain: round(lerp(1, 4, a), 1), q: 0.9 });
      if (rhythmic) chain.push({ type: "drive", amount: round(lerp(0.04, 0.16, a), 2) });
      break;
    case "glitch":
      if (rhythmic) chain.push({ type: "crush", bits: Math.round(lerp(11, 5, a)) });
      if (rhythmic && a > 0.3) chain.push({ type: "tremolo", cycles: Math.max(1, Math.round(beats * 4)), depth: round(lerp(0.4, 0.9, a), 2), shape: "square" });
      if (technique === "texture") chain.push({ type: "sweep", filter: "bandpass", freq: 1400, octaves: round(lerp(1, 2.4, a), 2), cycles: Math.max(1, Math.round(beats / 4)), q: 2 });
      break;
    default:
      break;
  }
  if (lowpass < 16000) chain.push({ type: "lowpass", freq: lowpass, q: 0.7 });
  return chain;
}

/** Reverb and delay sends for a layer: pads wet, chops dry, the character on top. */
export function layerSends(technique, { id = "clean", amount = 0.3 } = {}) {
  const a = clamp01(amount);
  const base = { texture: [0.6, 0.15], stab: [0.3, 0.35], flip: [0.3, 0.3], stutter: [0.15, 0.2], chop: [0.1, 0.05], loop: [0.08, 0.03] }[technique] || [0.1, 0.05];
  const wet = id === "haze" ? lerp(1.1, 1.6, a) : id === "air" ? lerp(1.05, 1.4, a) : id === "dark" ? 0.9 : id === "glitch" ? 0.8 : 1;
  return { reverb: round(Math.min(1, base[0] * wet), 2), delay: round(Math.min(1, base[1] * (id === "air" || id === "haze" ? 1.5 : 1)), 2) };
}

/** The master bus for a character, in v1's master shape plus vinyl noise. */
export function masterFor({ id = "clean", amount = 0.3 } = {}, { seed = 1, brightness = 2000 } = {}) {
  const a = clamp01(amount);
  const lean = brightness < 1200 ? 0.15 : brightness > 3200 ? -0.15 : 0;
  const p = {
    clean: { tone: 0, size: 1.2, ret: lerp(0.05, 0.15, a), delay: 0, width: 1, drive: 0, crush: 0, noise: 0 },
    dusty: { tone: lerp(-0.1, -0.45, a), size: 1.6, ret: lerp(0.1, 0.22, a), delay: lerp(0, 0.12, a), width: lerp(1, 0.85, a), drive: lerp(0.02, 0.1, a), crush: 0, noise: a },
    haze: { tone: lerp(-0.05, -0.3, a), size: lerp(2.6, 5.2, a), ret: lerp(0.3, 0.62, a), delay: lerp(0.12, 0.3, a), width: lerp(1.15, 1.45, a), drive: 0, crush: 0, noise: 0 },
    air: { tone: lerp(0.1, 0.45, a), size: lerp(2, 3.6, a), ret: lerp(0.18, 0.38, a), delay: lerp(0.1, 0.28, a), width: lerp(1.15, 1.4, a), drive: 0, crush: 0, noise: 0 },
    dark: { tone: lerp(-0.25, -0.7, a), size: lerp(1.4, 2.6, a), ret: lerp(0.12, 0.28, a), delay: lerp(0, 0.1, a), width: lerp(0.95, 0.85, a), drive: lerp(0.02, 0.12, a), crush: 0, noise: 0 },
    glitch: { tone: lerp(0, 0.15, a), size: 1.1, ret: lerp(0.06, 0.18, a), delay: lerp(0.12, 0.3, a), width: lerp(1, 1.3, a), drive: lerp(0.02, 0.1, a), crush: lerp(0.05, 0.3, a), noise: 0 }
  }[id] || null;
  const c = p || { tone: 0, size: 1.2, ret: 0.1, delay: 0, width: 1, drive: 0, crush: 0, noise: 0 };
  return {
    tone: round(Math.max(-1, Math.min(1, c.tone + lean)), 2),
    reverb: { size: round(c.size, 2), damp: round(id === "air" ? 0.3 : id === "dark" ? 0.85 : 0.6, 2), predelay: 0.02, ret: round(c.ret, 2), seed: hashSeed(seed, "reverb") },
    delay: { beats: id === "glitch" ? [0.375, 0.5] : [0.75, 0.5], feedback: round(id === "haze" ? 0.5 : 0.3, 2), tone: id === "dark" ? 2200 : id === "air" ? 6500 : 4000, ret: round(c.delay, 2) },
    comp: { threshold: -20, ratio: 3, attack: 0.01, release: 0.15 },
    drive: round(c.drive, 2),
    crush: round(c.crush, 2),
    width: round(c.width, 2),
    noise: { level: round(c.noise > 0 ? lerp(0.004, 0.02, c.noise) : 0, 4), seed: hashSeed(seed, "noise") }
  };
}
