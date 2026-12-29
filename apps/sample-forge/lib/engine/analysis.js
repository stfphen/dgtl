// Reference analysis: what the forge needs to know about a track before it can
// cut good samples from it.
//
//   tempo + beat offset  -> where the beats are, so chops land on them
//   onsets               -> where the hits are, so slices start on a transient
//   key                  -> so layers from different tracks can be transposed together
//   energy + flux        -> which stretches are dense and alive, and which are
//                           sustained (pads) or silent (intros, gaps)
//   brightness           -> so the master EQ can lean against a dark or a bright source
//   peaks                -> the waveform the reference card draws
//
// Version 2 adds, without changing any version 1 field (old samples are
// rendered from those):
//   beatChroma + beatBass -> each beat's pitch classes and bass note
//   chords               -> the chords, beat by beat (lib/engine/chords.js)
//   barOffset            -> which beat of the grid is the first downbeat
//   tonality             -> the key from three key profiles, not one
//   segments             -> the song's sections (lib/engine/segments.js)
//
// Input is a mono Float32Array, normally downsampled to 22.05 kHz by the page.
// Pure JS: the page runs it in a Web Worker, the tests run it in Node.

import { findBarOffset, keyFromChroma, recognizeChords, sumChroma, bassChar, encodeChroma } from "./chords.js";
import { stft } from "./fft.js";
import { findSegments } from "./segments.js";

export const ANALYSIS_VERSION = 2;
export const ENERGY_HOP = 0.25; // seconds per energy / flux window
export const MAX_ANALYSIS_SECONDS = 480;

const ONSET_N = 1024;
const ONSET_HOP = 256;
const CHROMA_N = 4096; // at half the input rate: ~2.7 Hz per bin
const PEAK_BUCKETS = 480;
const BEAT_N = 4096; // beat chroma, at half the input rate
const BEAT_HOP = 2048;
const MAX_BEATS = 2000;

const NOTE_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
// Krumhansl–Kessler key profiles.
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

const round = (value, places) => {
  const f = 10 ** places;
  return Math.round(value * f) / f;
};

export const keyLabel = (tonic, mode) => `${NOTE_NAMES[((tonic % 12) + 12) % 12]} ${mode === "minor" ? "min" : "maj"}`;

function prefixSums(values) {
  const sums = new Float64Array(values.length + 1);
  for (let i = 0; i < values.length; i++) sums[i + 1] = sums[i] + values[i];
  return sums;
}

const windowMean = (sums, from, to) => {
  const a = Math.max(0, from);
  const b = Math.min(sums.length - 1, to);
  return b > a ? (sums[b] - sums[a]) / (b - a) : 0;
};

const interp = (values, position) => {
  if (position < 0 || position > values.length - 1) return 0;
  const i = Math.floor(position);
  const frac = position - i;
  return i + 1 < values.length ? values[i] * (1 - frac) + values[i + 1] * frac : values[i];
};

/** Log-compressed spectral flux (the onset envelope) and the spectral centroid per frame. */
function onsetEnvelope(x, sampleRate) {
  const bins = ONSET_N / 2 + 1;
  const binHz = sampleRate / ONSET_N;
  let prev = new Float64Array(bins);
  let cur = new Float64Array(bins);
  const flux = [];
  const centroid = [];
  const weight = [];
  stft(x, ONSET_N, ONSET_HOP, (f, mags) => {
    let rise = 0;
    let num = 0;
    let den = 0;
    for (let k = 0; k < bins; k++) {
      const v = Math.log1p(100 * mags[k]);
      cur[k] = v;
      if (f > 0 && v > prev[k]) rise += v - prev[k];
      num += k * binHz * mags[k];
      den += mags[k];
    }
    flux.push(rise);
    centroid.push(den > 1e-9 ? num / den : 0);
    weight.push(den);
    [prev, cur] = [cur, prev];
  });
  // Subtract the local mean (half a second either side) so only rises count.
  const hopSec = ONSET_HOP / sampleRate;
  const span = Math.max(1, Math.round(0.5 / hopSec));
  const sums = prefixSums(flux);
  const env = new Float64Array(flux.length);
  for (let t = 0; t < flux.length; t++) env[t] = Math.max(0, flux[t] - windowMean(sums, t - span, t + span + 1));
  let mean = 0;
  for (const v of env) mean += v;
  mean /= env.length || 1;
  let variance = 0;
  for (const v of env) variance += (v - mean) ** 2;
  const std = Math.sqrt(variance / (env.length || 1)) || 1;
  for (let t = 0; t < env.length; t++) env[t] /= std;
  return { env, centroid, weight, hopSec };
}

/** The sample where a transient starts, searched inside one analysis frame. */
function refineOnset(x, frame) {
  const block = 64;
  const from = Math.max(0, frame * ONSET_HOP - block * 4);
  const to = Math.min(x.length, frame * ONSET_HOP + ONSET_N);
  const energies = [];
  for (let s = from; s + block <= to; s += block) {
    let e = 0;
    for (let i = s; i < s + block; i++) e += x[i] * x[i];
    energies.push(e);
  }
  let best = -1;
  let bestRatio = 0;
  for (let b = 2; b < energies.length; b++) {
    const before = (energies[b - 1] + energies[b - 2]) / 2 + 1e-9;
    const ratio = energies[b] / before;
    if (ratio > bestRatio) {
      bestRatio = ratio;
      best = b;
    }
  }
  return best < 0 ? frame * ONSET_HOP + ONSET_N / 2 : from + best * block;
}

function pickOnsets(env, x, sampleRate, hopSec) {
  const span = Math.max(1, Math.round(0.5 / hopSec));
  const sums = prefixSums(env);
  const minGap = Math.round(0.045 / hopSec);
  const onsets = [];
  let last = -Infinity;
  for (let t = 3; t < env.length - 3; t++) {
    const v = env[t];
    if (v < 0.6) continue;
    let isPeak = true;
    for (let d = -3; d <= 3 && isPeak; d++) if (d && env[t + d] > v) isPeak = false;
    if (!isPeak) continue;
    if (v < windowMean(sums, t - span, t + span + 1) * 1.5 + 0.3) continue;
    if (t - last < minGap) continue;
    last = t;
    onsets.push([refineOnset(x, t) / sampleRate, v]);
  }
  // Keep the strongest few thousand, in time order.
  if (onsets.length > 3000) {
    const floor = [...onsets].sort((a, b) => b[1] - a[1])[2999][1];
    return onsets.filter((o) => o[1] >= floor).slice(0, 3000);
  }
  return onsets;
}

/** Tempo by prior-weighted autocorrelation of the onset envelope. */
function estimateTempo(env, hopSec) {
  const n = env.length;
  if (n < 64) return { tempo: 120, confidence: 0, period: 0.5 / hopSec };
  let mean = 0;
  for (const v of env) mean += v;
  mean /= n;
  const centred = new Float64Array(n);
  for (let i = 0; i < n; i++) centred[i] = env[i] - mean;
  const maxLag = Math.min(n - 1, Math.ceil(4 / hopSec) + 2); // four beats at 60 BPM
  const acf = new Float64Array(maxLag + 1);
  for (let lag = 0; lag <= maxLag; lag++) {
    let s = 0;
    for (let i = 0; i + lag < n; i++) s += centred[i] * centred[i + lag];
    acf[lag] = s / (n - lag);
  }
  const zero = acf[0] || 1;
  for (let lag = 0; lag <= maxLag; lag++) acf[lag] /= zero;

  let best = { tempo: 120, score: -Infinity, period: 0.5 / hopSec };
  for (let bpm = 60; bpm <= 180; bpm += 0.1) {
    const period = 60 / bpm / hopSec;
    let score = 0;
    for (let k = 1; k <= 4; k++) score += interp(acf, k * period) / k;
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 110) / 0.9) ** 2);
    score *= prior;
    if (score > best.score) best = { tempo: bpm, score, period };
  }
  const confidence = Math.max(0, Math.min(1, interp(acf, best.period)));
  return { tempo: best.tempo, confidence, period: best.period };
}

/** Beat phase: the offset whose grid collects the most onset strength, nudged onto the refined onsets. */
function estimateBeatOffset(env, hopSec, period, onsets, sampleRate) {
  let bestPhase = 0;
  let bestScore = -Infinity;
  for (let phase = 0; phase < period; phase += 0.25) {
    let s = 0;
    for (let t = phase; t < env.length; t += period) s += interp(env, t);
    if (s > bestScore) {
      bestScore = s;
      bestPhase = phase;
    }
  }
  let beat = period * hopSec;
  let offset = (bestPhase * ONSET_HOP + ONSET_N / 2 - ONSET_HOP / 2) / sampleRate;
  // Fit the grid to the refined transients: t = offset + k * beat, by least
  // squares over the onsets that sit near a grid line. Twice, tighter the
  // second time. A fit that wanders more than 3% from the first guess is dropped.
  for (const tolerance of [0.2, 0.08]) {
    const ks = [];
    const ts = [];
    for (const [time] of onsets) {
      const k = Math.round((time - offset) / beat);
      if (Math.abs(time - (offset + k * beat)) < tolerance * beat) {
        ks.push(k);
        ts.push(time);
      }
    }
    if (ks.length < 6) break;
    const n = ks.length;
    const mk = ks.reduce((a, b) => a + b, 0) / n;
    const mt = ts.reduce((a, b) => a + b, 0) / n;
    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i++) {
      num += (ks[i] - mk) * (ts[i] - mt);
      den += (ks[i] - mk) ** 2;
    }
    if (!(den > 0)) break;
    const slope = num / den;
    if (Math.abs(slope / beat - 1) > 0.03) break;
    beat = slope;
    offset = mt - slope * mk;
  }
  return { beat, offset: ((offset % beat) + beat) % beat };
}

function estimateKey(input, inputRate) {
  // Chroma only needs up to 2.5 kHz: halve the rate first, which quarters the work.
  const x = new Float32Array(Math.floor(input.length / 2));
  for (let i = 0; i < x.length; i++) x[i] = 0.5 * (input[2 * i] + input[2 * i + 1]);
  const sampleRate = inputRate / 2;
  const bins = CHROMA_N / 2 + 1;
  const binHz = sampleRate / CHROMA_N;
  const pcOfBin = new Int8Array(bins).fill(-1);
  for (let k = 1; k < bins; k++) {
    const f = k * binHz;
    if (f < 150 || f > 2500) continue; // below 150 Hz, kicks and bass swamp the chroma
    const midi = 69 + 12 * Math.log2(f / 440);
    if (Math.abs(midi - Math.round(midi)) > 0.35) continue;
    pcOfBin[k] = ((Math.round(midi) % 12) + 12) % 12;
  }
  const chroma = new Float64Array(12);
  const frame = new Float64Array(12);
  stft(x, CHROMA_N, CHROMA_N, (f, mags) => {
    frame.fill(0);
    let total = 0;
    for (let k = 1; k < bins; k++) {
      const pc = pcOfBin[k];
      if (pc < 0) continue;
      frame[pc] += mags[k];
      total += mags[k];
    }
    if (total < 1e-3) return;
    for (let pc = 0; pc < 12; pc++) chroma[pc] += frame[pc] / total;
  });
  const correlate = (profile, tonic) => {
    let ma = 0;
    let mb = 0;
    for (let i = 0; i < 12; i++) {
      ma += chroma[(i + tonic) % 12];
      mb += profile[i];
    }
    ma /= 12;
    mb /= 12;
    let num = 0;
    let da = 0;
    let db = 0;
    for (let i = 0; i < 12; i++) {
      const a = chroma[(i + tonic) % 12] - ma;
      const b = profile[i] - mb;
      num += a * b;
      da += a * a;
      db += b * b;
    }
    return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
  };
  const scores = [];
  for (let tonic = 0; tonic < 12; tonic++) {
    scores.push({ tonic, mode: "major", r: correlate(MAJOR, tonic) });
    scores.push({ tonic, mode: "minor", r: correlate(MINOR, tonic) });
  }
  scores.sort((a, b) => b.r - a.r);
  const [best, second] = scores;
  return {
    tonic: best.tonic,
    mode: best.mode,
    label: keyLabel(best.tonic, best.mode),
    confidence: round(Math.max(0, best.r) * Math.min(1, (best.r - second.r) * 10 + 0.3), 3)
  };
}

function windowed(x, sampleRate, env, hopSec) {
  const size = Math.round(ENERGY_HOP * sampleRate);
  const count = Math.ceil(x.length / size);
  const energy = [];
  const flux = [];
  let maxEnergy = 0;
  for (let w = 0; w < count; w++) {
    let s = 0;
    const from = w * size;
    const to = Math.min(x.length, from + size);
    for (let i = from; i < to; i++) s += x[i] * x[i];
    const rms = Math.sqrt(s / Math.max(1, to - from));
    energy.push(rms);
    maxEnergy = Math.max(maxEnergy, rms);
    const f0 = Math.floor((w * ENERGY_HOP) / hopSec);
    const f1 = Math.floor(((w + 1) * ENERGY_HOP) / hopSec);
    let fs = 0;
    for (let f = f0; f < f1 && f < env.length; f++) fs += env[f];
    flux.push(fs / Math.max(1, f1 - f0));
  }
  const maxFlux = Math.max(1e-9, ...flux);
  return {
    energy: energy.map((e) => round(maxEnergy > 0 ? e / maxEnergy : 0, 3)),
    flux: flux.map((f) => round(f / maxFlux, 3))
  };
}

function peaksOf(x) {
  const size = Math.max(1, Math.ceil(x.length / PEAK_BUCKETS));
  const peaks = [];
  let top = 0;
  for (let b = 0; b * size < x.length; b++) {
    let m = 0;
    for (let i = b * size; i < Math.min(x.length, (b + 1) * size); i++) m = Math.max(m, Math.abs(x[i]));
    peaks.push(m);
    top = Math.max(top, m);
  }
  return peaks.map((p) => round(top > 0 ? p / top : 0, 3));
}

/**
 * Per-beat chroma (130 Hz - 2.5 kHz), bass note (50 - 260 Hz), low-end
 * strength (40 - 150 Hz) and loudness, on the beat grid the analysis stores.
 */
function beatFeatures(input, inputRate, beat, offset, seconds) {
  const count = Math.max(0, Math.min(MAX_BEATS, Math.floor((seconds - offset) / beat)));
  const x = new Float32Array(Math.floor(input.length / 2));
  for (let i = 0; i < x.length; i++) x[i] = 0.5 * (input[2 * i] + input[2 * i + 1]);
  const sampleRate = inputRate / 2;
  const bins = BEAT_N / 2 + 1;
  const binHz = sampleRate / BEAT_N;
  const treblePc = new Int8Array(bins).fill(-1);
  const bassPc = new Int8Array(bins).fill(-1);
  const isLow = new Uint8Array(bins);
  for (let k = 1; k < bins; k++) {
    const f = k * binHz;
    const midi = 69 + 12 * Math.log2(f / 440);
    const near = Math.abs(midi - Math.round(midi));
    const p = ((Math.round(midi) % 12) + 12) % 12;
    if (f >= 130 && f <= 2500 && near <= 0.35) treblePc[k] = p;
    if (f >= 50 && f <= 260) bassPc[k] = p;
    if (f >= 40 && f <= 150) isLow[k] = 1;
  }
  const chroma = Array.from({ length: count }, () => new Float64Array(12));
  const bass = Array.from({ length: count }, () => new Float64Array(12));
  const low = new Float64Array(count);
  stft(x, BEAT_N, BEAT_HOP, (f, mags) => {
    const b = Math.floor(((f * BEAT_HOP + BEAT_N / 2) / sampleRate - offset) / beat);
    if (b < 0 || b >= count) return;
    for (let k = 1; k < bins; k++) {
      const m = mags[k];
      if (treblePc[k] >= 0) chroma[b][treblePc[k]] += m;
      if (bassPc[k] >= 0) bass[b][bassPc[k]] += m;
      if (isLow[k]) low[b] += m;
    }
  });
  const bassTotals = bass.map((c) => c.reduce((s, v) => s + v, 0));
  const bassTop = Math.max(1e-9, ...bassTotals);
  let bassLine = "";
  for (let b = 0; b < count; b++) {
    let arg = 0;
    for (let i = 1; i < 12; i++) if (bass[b][i] > bass[b][arg]) arg = i;
    const clear = bassTotals[b] >= 0.1 * bassTop && bass[b][arg] >= 0.3 * bassTotals[b];
    bassLine += bassChar(clear ? arg : null);
  }
  const lowRise = Array.from(low, (v, b) => Math.max(0, v - Math.min(low[b - 1] ?? v, low[b + 1] ?? v)));
  const energy = [];
  for (let b = 0; b < count; b++) {
    const from = Math.max(0, Math.round((offset + b * beat) * inputRate));
    const to = Math.min(input.length, Math.round((offset + (b + 1) * beat) * inputRate));
    let sq = 0;
    for (let i = from; i < to; i++) sq += input[i] * input[i];
    energy.push(Math.sqrt(sq / Math.max(1, to - from)));
  }
  const top = Math.max(1e-9, ...energy);
  return {
    beatChroma: chroma.map((c) => encodeChroma([...c])),
    beatBass: bassLine,
    lowRise,
    beatEnergy: energy.map((e) => e / top)
  };
}

/**
 * Analyse a mono signal. Only the first MAX_ANALYSIS_SECONDS are scanned for
 * beats, keys and regions; the peaks cover the whole track.
 */
export function analyzeAudio(input, sampleRate) {
  const duration = input.length / sampleRate;
  const length = Math.min(input.length, Math.floor(MAX_ANALYSIS_SECONDS * sampleRate));
  const x = input.subarray(0, length);

  const { env, centroid, weight, hopSec } = onsetEnvelope(x, sampleRate);
  const onsets = pickOnsets(env, x, sampleRate, hopSec);
  const tempo = estimateTempo(env, hopSec);
  const grid = estimateBeatOffset(env, hopSec, tempo.period, onsets, sampleRate);
  const key = estimateKey(x, sampleRate);
  const { energy, flux } = windowed(x, sampleRate, env, hopSec);

  let num = 0;
  let den = 0;
  for (let i = 0; i < centroid.length; i++) {
    num += centroid[i] * weight[i];
    den += weight[i];
  }
  let sq = 0;
  for (let i = 0; i < x.length; i++) sq += x[i] * x[i];
  const rms = Math.sqrt(sq / Math.max(1, x.length));

  const tempoOut = round(60 / grid.beat, 2);
  const offsetOut = round(grid.offset, 4);
  const beat = 60 / tempoOut;
  const beats = beatFeatures(x, sampleRate, beat, offsetOut, length / sampleRate);
  const chords = recognizeChords(beats.beatChroma, beats.beatBass);
  const bar = findBarOffset(chords, beats.beatChroma.length, beats.lowRise);
  const segments = findSegments(beats.beatChroma, beats.beatEnergy, { beatTime: (b) => offsetOut + b * beat, barOffset: bar.barOffset });

  return {
    version: ANALYSIS_VERSION,
    duration: round(duration, 3),
    analyzedSeconds: round(length / sampleRate, 3),
    tempo: round(60 / grid.beat, 2),
    tempoConfidence: round(tempo.confidence, 3),
    beatOffset: round(grid.offset, 4),
    key,
    brightness: Math.round(den > 0 ? num / den : 0),
    loudness: round(rms > 0 ? 20 * Math.log10(rms) : -120, 1),
    hop: ENERGY_HOP,
    energy,
    flux,
    onsets: onsets.map(([t, s]) => [round(t, 4), round(s, 2)]),
    peaks: peaksOf(input),
    beatChroma: beats.beatChroma,
    beatBass: beats.beatBass,
    chords,
    barOffset: bar.barOffset,
    barConfidence: bar.confidence,
    tonality: keyFromChroma(sumChroma(beats.beatChroma)),
    segments
  };
}
