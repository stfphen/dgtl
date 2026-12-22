// Plain-array audio helpers (from Sample Forge): normalising, reversing,
// waveform peaks and the downmix the analysis runs on. No Web Audio here, so
// all of it is testable.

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
