// The visualizer's bands and bar ballistics.

import assert from "node:assert/strict";
import test from "node:test";

import { fft, hann } from "../lib/engine/fft.js";
import { bandEdges, bandLevels, makeMeter } from "../lib/engine/spectrum.js";

const SR = 44100;
const N = 4096;

/** A dB spectrum like AnalyserNode.getFloatFrequencyData, from a signal. */
function spectrumDb(signal) {
  const w = hann(N);
  const re = Float64Array.from({ length: N }, (_, i) => signal[i] * w[i]);
  const im = new Float64Array(N);
  fft(re, im);
  return Float32Array.from({ length: N / 2 }, (_, k) => 20 * Math.log10(Math.hypot(re[k], im[k]) / N + 1e-12));
}

test("bands are log-spaced, contiguous and cover the range", () => {
  const bands = bandEdges(64, { sampleRate: SR, fftSize: N, minHz: 30, maxHz: 16000 });
  const binHz = SR / N;
  assert.equal(bands.length, 64);
  assert.ok(Math.abs(bands[0].lo * binHz - 30) < 1e-9);
  assert.ok(Math.abs(bands[63].hi * binHz - 16000) < 1e-6);
  for (let i = 1; i < bands.length; i++) {
    assert.ok(Math.abs(bands[i].lo - bands[i - 1].hi) < 1e-9, "contiguous");
    const ratio = bands[i].hi / bands[i].lo;
    assert.ok(Math.abs(ratio - bands[0].hi / bands[0].lo) < 1e-9, "equal width in octaves");
  }
  // maxHz above Nyquist is clipped to Nyquist.
  assert.ok(bandEdges(8, { sampleRate: 22050, fftSize: N, maxHz: 20000 })[7].hi * (22050 / N) <= 11025 + 1e-6);
});

test("a pure tone lights the band it falls in, and silence lights none", () => {
  const bands = bandEdges(48, { sampleRate: SR, fftSize: N });
  for (const hz of [80, 440, 1000, 5000, 12000]) {
    const tone = Float32Array.from({ length: N }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / SR));
    const levels = bandLevels(spectrumDb(tone), bands, { tilt: 0 });
    const loudest = levels.indexOf(Math.max(...levels));
    const binHz = SR / N;
    assert.ok(bands[loudest].lo * binHz <= hz * 1.08 && bands[loudest].hi * binHz >= hz / 1.08, `${hz} Hz lit band ${loudest} (${bands[loudest].hz.toFixed(0)} Hz)`);
    assert.ok(levels[loudest] > 0.9);
  }
  const silent = bandLevels(new Float32Array(N / 2).fill(-Infinity), bands);
  assert.ok(silent.every((v) => v === 0));
});

test("levels stay in 0..1 whatever the spectrum, and tilt lifts the highs", () => {
  const bands = bandEdges(32, { sampleRate: SR, fftSize: N });
  const flat = new Float32Array(N / 2).fill(-50);
  const plain = bandLevels(flat, bands, { tilt: 0 });
  const tilted = bandLevels(flat, bands, { tilt: 3 });
  assert.ok(plain.every((v) => Math.abs(v - plain[0]) < 1e-6), "a flat spectrum is flat without tilt");
  assert.ok(tilted[31] > tilted[0], "tilt raises the top end");
  const loud = bandLevels(new Float32Array(N / 2).fill(0), bands);
  assert.ok(loud.every((v) => v === 1));
});

test("the meter rises fast, falls slow, and its caps hang before dropping", () => {
  const meter = makeMeter(1);
  const frame = 1 / 60;
  meter.update([1], frame);
  meter.update([1], frame);
  meter.update([1], frame);
  assert.ok(meter.values[0] > 0.85, `attack reached ${meter.values[0]}`);
  for (let i = 0; i < 6; i++) meter.update([0], frame);
  const top = meter.peaks[0];
  const afterFall = meter.values[0];
  assert.ok(afterFall > 0.5, `release is slow: ${afterFall}`);
  assert.ok(top > 0.85 && top - afterFall > 0.2, "the cap holds at the top while the bar falls");
  for (let i = 0; i < 60; i++) meter.update([0], frame);
  assert.ok(meter.peaks[0] < top - 0.1, "after the hold, it falls");
  assert.ok(meter.peaks[0] >= meter.values[0], "never below its bar");
  assert.equal(meter.idle(), false);
  for (let i = 0; i < 240; i++) meter.update(null, frame);
  assert.equal(meter.idle(), true, "settles when the sound stops");
});

test("the meter behaves the same at 30 and 120 frames a second", () => {
  const run = (fps) => {
    const m = makeMeter(1);
    for (let t = 0; t < 0.2; t += 1 / fps) m.update([0.8], 1 / fps);
    for (let t = 0; t < 0.3; t += 1 / fps) m.update([0], 1 / fps);
    return m.values[0];
  };
  assert.ok(Math.abs(run(30) - run(120)) < 0.05);
});
