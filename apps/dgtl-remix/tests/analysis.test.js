// Sample Forge's analysis, DSP and WAV helpers, which DGTL Remix reads every
// track with: tempo, beat grid and key on synthetic tracks with known
// answers, plus the plain-array helpers and the WAV codec.

import assert from "node:assert/strict";
import test from "node:test";

import { analyzeAudio } from "../lib/engine/analysis.js";
import { downmix, normalize, reverseInPlace, waveformPeaks } from "../lib/engine/dsp.js";
import { decodeWav, encodeWav, readWavHeader } from "../lib/engine/wav.js";
import { synthTrack } from "./helpers.js";

const TRACKS = [
  { id: "ref-a", name: "Boom bap", bpm: 100, offset: 0.2, key: "A min" },
  { id: "ref-b", name: "House", bpm: 128, offset: 0.05, key: "C maj" },
  { id: "ref-c", name: "Slow", bpm: 87, offset: 0.35, key: "D min" }
];
const analysed = TRACKS.map((t) => {
  const audio = synthTrack({ bpm: t.bpm, offset: t.offset, key: t.key, seconds: 20 });
  const mono = downmix([audio.left, audio.right], audio.sampleRate);
  return { ...t, audio, analysis: analyzeAudio(mono.samples, mono.sampleRate) };
});

for (const t of analysed) {
  test(`analysis finds ${t.bpm} BPM, the downbeat and ${t.key} in a synthetic track`, () => {
    const a = t.analysis;
    assert.ok(Math.abs(a.tempo - t.bpm) < 1.5, `tempo ${a.tempo}`);
    const beat = 60 / t.bpm;
    const phase = Math.abs(((a.beatOffset - t.offset) % beat) + beat) % beat;
    assert.ok(Math.min(phase, beat - phase) < 0.03, `beat offset ${a.beatOffset} vs ${t.offset}`);
    assert.equal(a.key.label, t.key);
    assert.ok(Math.abs(a.duration - 20) < 0.01);
    assert.equal(a.energy.length, Math.ceil(a.analyzedSeconds / a.hop));
    assert.ok(a.onsets.length > 20, "onsets");
    assert.ok(a.energy.every((v) => v >= 0 && v <= 1));
  });
}

test("analysis of silence returns finite numbers, not NaN", () => {
  const a = analyzeAudio(new Float32Array(22050 * 4), 22050);
  for (const value of [a.tempo, a.beatOffset, a.brightness, a.loudness, a.key.tonic, a.key.confidence]) {
    assert.ok(Number.isFinite(value), `got ${value}`);
  }
});

test("dsp helpers", () => {
  const a = Float32Array.from([0.1, -0.5, 0.25]);
  const b = Float32Array.from([0.2, 0.1, -0.05]);
  assert.equal(normalize([a, b]), 0.5);
  assert.ok(Math.abs(a[1] + 0.89) < 1e-6 && Math.abs(b[0] - 0.356) < 1e-6);
  const silent = new Float32Array(4);
  assert.equal(normalize([silent]), 0);
  assert.deepEqual([...silent], [0, 0, 0, 0]);
  assert.deepEqual([...reverseInPlace(Float32Array.from([1, 2, 3]))], [3, 2, 1]);
  const peaks = waveformPeaks([Float32Array.from([0, 1, -1, 0.5])], 2);
  assert.deepEqual(peaks, { min: [0, -1], max: [1, 0.5] });
  const mono = downmix([new Float32Array(44100).fill(1), new Float32Array(44100)], 44100);
  assert.equal(mono.sampleRate, 22050);
  assert.equal(mono.samples.length, 22050);
  assert.ok(Math.abs(mono.samples[100] - 0.5) < 1e-6);
});

test("WAV files round-trip at 16 and 24 bits", () => {
  const left = Float32Array.from({ length: 4410 }, (_, i) => Math.sin(i / 7) * 0.8);
  const right = Float32Array.from({ length: 4410 }, (_, i) => Math.cos(i / 11) * 0.6);
  // Encoding scales by 2^(n-1) - 1 and decoding by 2^(n-1), so allow two steps.
  for (const [bits, tolerance] of [[16, 2 / 32768], [24, 2 / 8388608]]) {
    const bytes = encodeWav([left, right], 44100, bits);
    const header = readWavHeader(bytes);
    assert.deepEqual(
      { channels: header.channels, sampleRate: header.sampleRate, bitDepth: header.bitDepth, frames: header.frames },
      { channels: 2, sampleRate: 44100, bitDepth: bits, frames: 4410 }
    );
    assert.ok(Math.abs(header.duration - 0.1) < 1e-9);
    const back = decodeWav(bytes);
    assert.equal(back.sampleRate, 44100);
    for (const [c, src] of [left, right].entries()) {
      let worst = 0;
      for (let i = 0; i < src.length; i++) worst = Math.max(worst, Math.abs(back.channels[c][i] - src[i]));
      assert.ok(worst <= tolerance, `${bits}-bit error ${worst}`);
    }
  }
  assert.equal(readWavHeader(new TextEncoder().encode("not a wav file at all, honestly")), null);
});

test("clipping is clamped, not wrapped", () => {
  const back = decodeWav(encodeWav([Float32Array.from([1.5, -1.5])], 8000, 16));
  assert.ok(back.channels[0][0] > 0.99 && back.channels[0][1] < -0.99);
});
