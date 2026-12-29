// The layer effects: every type the renderer builds, with each parameter's
// range. graph.js clamps to it before building nodes, library.js refuses a
// stored chain outside it, and the Sound panel draws its knobs from it, so the
// three can't drift apart. Pure.
//
// A parameter is { min, max, step, unit, label } for a number, or
// { options: [...] } for a choice. `cycles` counts whole LFO cycles over the
// loop, so a modulation always meets itself at the seam.

const HZ = { min: 20, max: 20000, step: 1, unit: "Hz", label: "Frequency", log: true };
const Q = { min: 0.1, max: 18, step: 0.1, label: "Resonance" };
const CYCLES = { min: 1, max: 1024, step: 1, label: "Cycles per loop", integer: true };

export const FX = {
  highpass: { label: "High-pass", blurb: "Cuts the lows", params: { freq: HZ, q: Q }, defaults: { freq: 200, q: 0.7 } },
  lowpass: { label: "Low-pass", blurb: "Cuts the highs", params: { freq: HZ, q: Q }, defaults: { freq: 6000, q: 0.7 } },
  bandpass: { label: "Band-pass", blurb: "Keeps one band", params: { freq: HZ, q: Q }, defaults: { freq: 1200, q: 1 } },
  peaking: {
    label: "EQ bell",
    blurb: "Lifts or dips one band",
    params: { freq: HZ, q: Q, gain: { min: -24, max: 24, step: 0.5, unit: "dB", label: "Gain" } },
    defaults: { freq: 1000, q: 0.9, gain: 3 }
  },
  drive: { label: "Drive", blurb: "Saturation", params: { amount: { min: 0, max: 1, step: 0.01, label: "Amount" } }, defaults: { amount: 0.2 } },
  crush: { label: "Bitcrush", blurb: "Fewer bits, more grit", params: { bits: { min: 2, max: 16, step: 1, label: "Bits", integer: true } }, defaults: { bits: 10 } },
  tremolo: {
    label: "Tremolo",
    blurb: "Volume that pulses",
    params: { cycles: CYCLES, depth: { min: 0, max: 1, step: 0.01, label: "Depth" }, shape: { options: ["sine", "square"], label: "Shape" } },
    defaults: { cycles: 16, depth: 0.5, shape: "sine" }
  },
  sweep: {
    label: "Filter sweep",
    blurb: "A filter that moves",
    params: { filter: { options: ["lowpass", "bandpass"], label: "Filter" }, freq: HZ, octaves: { min: 0, max: 4, step: 0.1, label: "Range", unit: "oct" }, cycles: CYCLES, q: Q },
    defaults: { filter: "lowpass", freq: 1400, octaves: 1.5, cycles: 1, q: 2 }
  },
  chorus: {
    label: "Chorus",
    blurb: "Doubled and widened",
    params: { depth: { min: 0, max: 0.02, step: 0.0005, label: "Depth", unit: "s" }, cycles: CYCLES, mix: { min: 0, max: 1, step: 0.01, label: "Mix" } },
    defaults: { depth: 0.004, cycles: 3, mix: 0.4 }
  },
  tape: {
    label: "Tape",
    blurb: "Wow, flutter and a little drive",
    params: {
      wow: { min: 0, max: 5, step: 0.05, label: "Wow", unit: "ms" },
      flutter: { min: 0, max: 2, step: 0.01, label: "Flutter", unit: "ms" },
      wowCycles: { ...CYCLES, label: "Wow cycles" },
      flutterCycles: { ...CYCLES, label: "Flutter cycles" },
      drive: { min: 0, max: 1, step: 0.01, label: "Drive" }
    },
    defaults: { wow: 1.2, flutter: 0.3, wowCycles: 4, flutterCycles: 64, drive: 0.1 }
  }
};

export const FX_TYPES = Object.keys(FX);
export const MAX_CHAIN = 12;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Is this effect, as stored, inside the schema? */
export function validFx(fx) {
  const spec = fx && typeof fx === "object" ? FX[fx.type] : null;
  if (!spec) return false;
  for (const [name, p] of Object.entries(spec.params)) {
    const v = fx[name];
    if (p.options) {
      if (v !== undefined && !p.options.includes(v)) return false;
    } else if (!(Number.isFinite(v) && v >= p.min && v <= p.max) || (p.integer && !Number.isInteger(v))) return false;
  }
  return true;
}

/** The effect with every parameter forced into range (missing ones take the default). */
export function cleanFx(fx) {
  const spec = FX[fx?.type];
  if (!spec) return null;
  const out = { type: fx.type };
  for (const [name, p] of Object.entries(spec.params)) {
    const v = fx[name];
    if (p.options) out[name] = p.options.includes(v) ? v : spec.defaults[name];
    else {
      const n = Number.isFinite(v) ? clamp(v, p.min, p.max) : spec.defaults[name];
      out[name] = p.integer ? Math.round(n) : n;
    }
  }
  return out;
}

/** A new effect of a type, at its defaults. */
export const newFx = (type) => ({ type, ...FX[type].defaults });
