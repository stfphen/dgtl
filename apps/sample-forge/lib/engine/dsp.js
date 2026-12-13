// Plain-array audio helpers the render and the page share: reverb impulse
// responses, waveshaper curves, normalising, reversing, waveform peaks and the
// downmix the analysis runs on. No Web Audio here, so all of it is testable.

import { makeRng } from "./rng.js";

/**
 * A stereo reverb impulse: decorrelated noise with an exponential tail that
 * reaches -60 dB at `size` seconds, darkening as it decays (`damp` 0..1).
 * Seeded, so a recipe's reverb is the same every render.
 */
export function makeImpulse(sampleRate, { size = 2, damp = 0.5, predelay = 0.01, seed = 1 } = {}) {
  const pre = Math.max(0, Math.round(predelay * sampleRate));
  const length = pre + Math.max(1, Math.round(size * sampleRate));
  const channels = [];
  for (const side of ["L", "R"]) {
    const rng = makeRng(seed).fork(side);
    const data = new Float32Array(length);
    let lp = 0;
    let peak = 0;
    for (let i = pre; i < length; i++) {
      const t = (i - pre) / sampleRate;
      const env = Math.exp((-6.9 * t) / size);
      const c = Math.min(0.97, damp * 0.92 * Math.min(1, t / size + 0.15));
      lp = (1 - c) * rng.float(-1, 1) + c * lp;
      const fadeIn = Math.min(1, (i - pre) / (0.004 * sampleRate));
      const v = lp * env * fadeIn;
      data[i] = v;
      peak = Math.max(peak, Math.abs(v));
    }
    if (peak > 0) for (let i = 0; i < length; i++) data[i] /= peak;
    channels.push(data);
  }
  return channels;
}

/** tanh saturation, level-matched at full scale. amount 0..1. */
export function driveCurve(amount, size = 2048) {
  const k = 1 + Math.max(0, amount) * 18;
  const norm = Math.tanh(k);
  const curve = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const x = (i / (size - 1)) * 2 - 1;
    curve[i] = Math.tanh(k * x) / norm;
  }
  return curve;
}

/** Bit reduction: a staircase with 2^(bits-1) steps per side. */
export function crushCurve(bits, size = 65537) {
  const levels = 2 ** (Math.max(2, Math.min(16, Math.round(bits))) - 1);
  const curve = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const x = (i / (size - 1)) * 2 - 1;
    curve[i] = Math.round(x * levels) / levels;
  }
  return curve;
}

/** Bits for the master crush control (0 = off). */
export const crushBits = (amount) => Math.round(16 - Math.max(0, Math.min(1, amount)) * 12);

/** Scale every channel together so the loudest sample hits `target`. Returns the original peak. */
export function normalize(channels, target = 0.89) {
  let peak = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
  if (peak > 1e-6) {
    const g = target / peak;
    for (const ch of channels) for (let i = 0; i < ch.length; i++) ch[i] *= g;
  }
  return peak;
}

export function reverseInPlace(data) {
  for (let i = 0, j = data.length - 1; i < j; i++, j--) {
    const t = data[i];
    data[i] = data[j];
    data[j] = t;
  }
  return data;
}

/** Min/max pairs per bucket across channels, for drawing a waveform. Values in -1..1. */
export function waveformPeaks(channels, buckets = 800) {
  const length = channels[0]?.length || 0;
  const size = Math.max(1, Math.ceil(length / buckets));
  const min = [];
  const max = [];
  for (let b = 0; b * size < length; b++) {
    let lo = 0;
    let hi = 0;
    for (const ch of channels) {
      for (let i = b * size; i < Math.min(length, (b + 1) * size); i++) {
        const v = ch[i];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    min.push(lo);
    max.push(hi);
  }
  return { min, max };
}

/**
 * Mono at about 22 kHz for the analysis: average the channels, then average
 * each run of `factor` samples (a box filter is plenty for onsets and chroma).
 */
export function downmix(channels, sampleRate, targetRate = 22050) {
  const factor = Math.max(1, Math.round(sampleRate / targetRate));
  const length = Math.floor((channels[0]?.length || 0) / factor);
  const out = new Float32Array(length);
  const scale = 1 / (factor * channels.length);
  for (let i = 0; i < length; i++) {
    let s = 0;
    for (const ch of channels) for (let k = 0; k < factor; k++) s += ch[i * factor + k];
    out[i] = s * scale;
  }
  return { samples: out, sampleRate: sampleRate / factor };
}

export const dbToGain = (db) => 10 ** (db / 20);
