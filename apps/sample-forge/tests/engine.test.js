// The pure engine: seeds, analysis, recipes, plans, the sampler, DSP helpers
// and WAV files. No Web Audio here; render.test.js covers the graph.

import assert from "node:assert/strict";
import test from "node:test";

import { analyzeAudio } from "../lib/engine/analysis.js";
import { crushBits, downmix, makeImpulse, normalize, reverseInPlace, waveformPeaks } from "../lib/engine/dsp.js";
import { beatPattern, euclid, planLayer } from "../lib/engine/plan.js";
import {
  MOOD_IDS,
  applyAdjust,
  generatedControls,
  keyShift,
  makeRecipe,
  normalizeDuration,
  recipeSummary,
  sanitizeAdjust,
  varyRecipe
} from "../lib/engine/recipe.js";
import { hashSeed, makeRng, seedLabel } from "../lib/engine/rng.js";
import { renderEvents } from "../lib/engine/sampler.js";
import { decodeWav, encodeWav, readWavHeader } from "../lib/engine/wav.js";
import { synthTrack } from "./helpers.js";

// Three synthetic references, analysed once for the whole file.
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
const REFS = analysed.map(({ id, name, analysis }) => ({ id, name, analysis, tempoOverride: null }));

// ---------------------------------------------------------------------------
// rng
// ---------------------------------------------------------------------------

test("a seed always gives the same numbers, and forks are independent of the parent's draws", () => {
  const a = makeRng(1234);
  const b = makeRng(1234);
  const seqA = Array.from({ length: 20 }, () => a.next());
  const seqB = Array.from({ length: 20 }, () => b.next());
  assert.deepEqual(seqA, seqB);
  assert.ok(seqA.every((v) => v >= 0 && v < 1));
  assert.notDeepEqual(seqA, Array.from({ length: 20 }, makeRng(1235).next));

  const untouched = makeRng(99).fork("L1").next();
  const used = makeRng(99);
  used.next();
  used.next();
  assert.equal(used.fork("L1").next(), untouched);
  assert.notEqual(makeRng(99).fork("L2").next(), untouched);
});

test("hashSeed is a stable uint32 and seedLabel is eight hex digits", () => {
  assert.equal(hashSeed(1, "reverb"), hashSeed(1, "reverb"));
  assert.notEqual(hashSeed(1, "reverb"), hashSeed(2, "reverb"));
  assert.ok(Number.isInteger(hashSeed("x")) && hashSeed("x") >= 0 && hashSeed("x") < 2 ** 32);
  assert.equal(seedLabel(255), "000000FF");
  assert.equal(seedLabel(-1), "FFFFFFFF");
});

// ---------------------------------------------------------------------------
// analysis
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// recipe
// ---------------------------------------------------------------------------

test("the same seed makes the same recipe; a different seed makes a different one", () => {
  const one = makeRecipe(REFS, { seed: 42, duration: 10 });
  assert.deepEqual(makeRecipe(REFS, { seed: 42, duration: 10 }), one);
  assert.notDeepEqual(makeRecipe(REFS, { seed: 43, duration: 10 }), one);
  assert.equal(one.seedLabel, seedLabel(42));
});

test("every recipe fills its duration with a whole, even number of beats from real references", () => {
  const ids = new Set(REFS.map((r) => r.id));
  for (let seed = 1; seed <= 60; seed++) {
    const duration = [5, 7, 10, 13, 20][seed % 5];
    const mood = seed % 3 === 0 ? "any" : MOOD_IDS[seed % MOOD_IDS.length];
    const r = makeRecipe(REFS, { seed, duration, mood });
    assert.equal(r.duration, duration);
    assert.ok(MOOD_IDS.includes(r.mood));
    if (mood !== "any") assert.equal(r.mood, mood);
    assert.ok(r.layers.length >= 1 && r.layers.length <= 3, `${r.layers.length} layers`);
    assert.ok(Number.isInteger(r.beats) && r.beats % 2 === 0, `beats ${r.beats}`);
    assert.ok(Math.abs((r.tempo * duration) / 60 - r.beats) < 1e-6, `tempo ${r.tempo} × ${duration}s ≠ ${r.beats} beats`);
    assert.ok(r.tempo >= 50 && r.tempo <= 200, `tempo ${r.tempo}`);
    for (const layer of r.layers) {
      assert.ok(ids.has(layer.ref));
      const src = REFS.find((x) => x.id === layer.ref).analysis;
      assert.ok(layer.region.start >= 0 && layer.region.start + layer.region.length <= src.duration + 1e-6, "region inside the track");
      assert.ok(Number.isFinite(layer.semis) && Math.abs(layer.semis) <= 24);
      assert.ok(Array.isArray(layer.chain));
    }
    assert.ok(JSON.stringify(r).length < 64_000, "fits the server's size cap");
  }
});

test("one reference feeds every layer", () => {
  for (let seed = 1; seed <= 10; seed++) {
    const r = makeRecipe(REFS.slice(0, 1), { seed, duration: 10 });
    assert.ok(r.layers.every((l) => l.ref === REFS[0].id));
  }
});

test("a tempo override beats the detected tempo (the grid may sit at its double or half)", () => {
  const near = (tempo, source) => Math.min(...[source / 2, source, source * 2].map((t) => Math.abs(Math.log2(tempo / t)))) < 0.15;
  for (const override of [70, 140, 95]) {
    const ref = [{ ...REFS[0], tempoOverride: override }];
    for (let seed = 1; seed <= 5; seed++) {
      const r = makeRecipe(ref, { seed, duration: 10 });
      assert.ok(near(r.tempo, override), `override ${override} gave ${r.tempo}`);
    }
  }
  // 100 BPM detected; an override of 70 must move the grid off it.
  const detected = makeRecipe(REFS.slice(0, 1), { seed: 5, duration: 10, mood: "air" });
  const overridden = makeRecipe([{ ...REFS[0], tempoOverride: 70 }], { seed: 5, duration: 10, mood: "air" });
  assert.notEqual(overridden.tempo, detected.tempo);
});

test("references without analysis are refused", () => {
  assert.throws(() => makeRecipe([{ id: "x", name: "x", analysis: null }], { seed: 1, duration: 10 }), /reference/i);
});

test("durations are whole seconds from 5 to 20", () => {
  assert.equal(normalizeDuration(3), 5);
  assert.equal(normalizeDuration(25), 20);
  assert.equal(normalizeDuration("12"), 12);
  assert.equal(normalizeDuration(9.6), 10);
  assert.equal(normalizeDuration("junk"), 10);
});

test("keyShift moves a layer the shortest way to the lead's key, treating relatives as one", () => {
  const C = { tonic: 0, mode: "major" };
  assert.equal(keyShift({ tonic: 2, mode: "major" }, C), -2);
  assert.equal(keyShift({ tonic: 9, mode: "minor" }, C), 0); // A minor is C major's relative
  assert.ok(Math.abs(keyShift({ tonic: 6, mode: "major" }, C)) <= 6);
});

test("vary keeps the references and cut points but re-rolls the rest", () => {
  const base = makeRecipe(REFS, { seed: 9, duration: 10 });
  const varied = varyRecipe(base, REFS, { seed: 10 });
  assert.deepEqual(
    varied.layers.map((l) => [l.role, l.ref, l.region.start]),
    base.layers.map((l) => [l.role, l.ref, l.region.start])
  );
  assert.equal(varied.mood, base.mood);
  assert.equal(varied.duration, base.duration);
  assert.notEqual(varied.seed, base.seed);
  assert.notDeepEqual(varied, base);
  assert.throws(() => varyRecipe(base, [{ id: "other", name: "o", analysis: REFS[0].analysis }], { seed: 11 }), /gone/);
});

test("adjustments fold into a copy of the recipe and leave the original alone", () => {
  const recipe = makeRecipe(REFS, { seed: 21, duration: 10, mood: "chop" });
  const before = structuredClone(recipe);
  const out = applyAdjust(recipe, { pitch: 3, chop: 1, space: 0.5, crush: 0.4, reverse: true, layers: { L1: { mute: true }, L2: { gain: 0.5 } } });
  assert.deepEqual(recipe, before);
  out.layers.forEach((l, i) => assert.equal(l.semis, recipe.layers[i].semis + 3));
  assert.equal(out.key.tonic, (recipe.key.tonic + 3) % 12);
  for (const l of out.layers) if (l.beat) assert.equal(l.beat.chaos, 1);
  assert.equal(out.master.reverb.ret, 0.5);
  assert.equal(out.master.crush, 0.4);
  assert.equal(out.reverse, true);
  assert.equal(out.layers[0].mute, true);
  if (out.layers[1]) assert.equal(out.layers[1].level, 0.5);
  // No adjustment renders the recipe as made.
  const plain = applyAdjust(recipe, {});
  assert.deepEqual(plain.master, recipe.master);
  assert.equal(plain.reverse, false);
  assert.equal(generatedControls(recipe).pitch, 0);
});

test("sanitizeAdjust clamps numbers and drops anything it doesn't know", () => {
  assert.deepEqual(sanitizeAdjust({ pitch: 40, tone: "-3", chop: "x", width: null, evil: 1, reverse: "yes" }), { pitch: 12, tone: -1 });
  assert.deepEqual(sanitizeAdjust({ layers: { L1: { gain: 9, mute: true }, "../x": { gain: 1 }, L2: "x" } }), { layers: { L1: { gain: 1.5, mute: true } } });
  assert.deepEqual(sanitizeAdjust(null), {});
});

test("the summary reads tempo, key, mood and seed", () => {
  const r = makeRecipe(REFS, { seed: 77, duration: 10, mood: "dusty" });
  assert.match(recipeSummary(r), /^[\d.]+ BPM · [A-G]#? (maj|min) · Dusty · #0000004D$/);
});

// ---------------------------------------------------------------------------
// plan
// ---------------------------------------------------------------------------

test("euclid spreads hits evenly", () => {
  const show = (p) => p.map((x) => (x ? "x" : ".")).join("");
  assert.equal(show(euclid(3, 8)), "x..x..x.");
  assert.equal(show(euclid(4, 16)), "x...x...x...x...");
  for (const [pulses, steps] of [[5, 8], [7, 16], [0, 4], [4, 4]]) {
    assert.equal(euclid(pulses, steps).filter(Boolean).length, pulses);
  }
  assert.equal(euclid(3, 8, 1).length, 8);
});

test("chop patterns play in order at chaos 0 and only add variation as chaos rises", () => {
  const steps = 48;
  const perBar = 16;
  for (const seed of [1, 2, 3, 4, 5]) {
    const calm = beatPattern(seed, steps, 8, 0, perBar);
    for (let i = 0; i < 32; i++) assert.deepEqual(calm[i], { slice: i % 8, reverse: false, rolls: 1 });
    let lastRests = new Set();
    let lastOdd = new Set();
    for (const chaos of [0, 0.25, 0.5, 0.75, 1]) {
      const p = beatPattern(seed, steps, 8, chaos, perBar);
      assert.equal(p.length, steps);
      const rests = new Set(p.map((s, i) => (s === null ? i : -1)).filter((i) => i >= 0));
      const odd = new Set(p.map((s, i) => (s === null || s.reverse ? i : -1)).filter((i) => i >= 0));
      for (const i of lastRests) assert.ok(rests.has(i), `seed ${seed}: rest at ${i} vanished at chaos ${chaos}`);
      for (const i of lastOdd) assert.ok(odd.has(i), `seed ${seed}: reverse at ${i} vanished at chaos ${chaos}`);
      lastRests = rests;
      lastOdd = odd;
    }
  }
});

test("every planned event starts inside the sample and reads inside its reference", () => {
  for (let seed = 100; seed < 130; seed++) {
    const recipe = applyAdjust(makeRecipe(REFS, { seed, duration: [5, 10, 20][seed % 3] }), { pitch: (seed % 5) - 2 });
    for (const layer of recipe.layers) {
      const src = REFS.find((r) => r.id === layer.ref).analysis;
      const events = planLayer(layer, recipe, { duration: src.duration, analysis: src });
      assert.ok(events.length > 0, `seed ${seed} ${layer.id} ${layer.role} has no events`);
      for (const e of events) {
        assert.ok(e.start >= 0 && e.start < recipe.duration, `start ${e.start}`);
        assert.ok(e.dur > 0 && e.rate > 0 && Number.isFinite(e.gain), JSON.stringify(e));
        assert.ok(e.offset >= 0 && e.offset + e.dur * e.rate <= src.duration + 1e-6, `reads ${e.offset}+${e.dur * e.rate} of ${src.duration}`);
        assert.ok(e.pan >= -1 && e.pan <= 1);
      }
    }
  }
});

// ---------------------------------------------------------------------------
// sampler
// ---------------------------------------------------------------------------

test("the sampler reads the right stretch of source, forwards, backwards and at speed", () => {
  const sr = 1000;
  // A ramp whose value is its own time in seconds.
  const ramp = Float32Array.from({ length: 10 * sr }, (_, i) => i / sr);
  const base = { start: 0, dur: 1, offset: 2, gain: 1, attack: 0.001, release: 0.001, pan: 0 };
  const at = (ev, t) => renderEvents([ev], [ramp], sr, sr, 2).channels[0][Math.round(t * sr)];
  assert.ok(Math.abs(at({ ...base, rate: 1, reverse: false }, 0.25) - 2.25) < 0.01);
  assert.ok(Math.abs(at({ ...base, rate: 2, reverse: false }, 0.25) - 2.5) < 0.01);
  assert.ok(Math.abs(at({ ...base, rate: 2, reverse: true }, 0.25) - 3.5) < 0.01);
  const out = renderEvents([{ ...base, start: 1.5, rate: 1, reverse: false }], [ramp], sr, sr, 2);
  assert.ok(out.length >= 2.5 * sr, "the overhang past the end is kept for the next pass");
  assert.equal(out.channels[0][Math.round(0.5 * sr)], 0, "nothing before the event");
});

test("the sampler pans by balance and resamples between rates", () => {
  const dc = new Float32Array(48000).fill(0.5);
  const ev = { start: 0, dur: 0.5, offset: 0, rate: 1, reverse: false, gain: 1, attack: 0.001, release: 0.001, pan: 0.5 };
  const out = renderEvents([ev], [dc], 48000, 44100, 1);
  assert.equal(out.length, 44101);
  const mid = Math.round(0.25 * 44100);
  assert.ok(Math.abs(out.channels[0][mid] - 0.25) < 1e-4, "left drops by the pan");
  assert.ok(Math.abs(out.channels[1][mid] - 0.5) < 1e-4, "right stays");
});

// ---------------------------------------------------------------------------
// dsp
// ---------------------------------------------------------------------------

test("dsp helpers", () => {
  const a = Float32Array.from([0.1, -0.5, 0.25]);
  const b = Float32Array.from([0.2, 0.1, -0.05]);
  assert.equal(normalize([a, b]), 0.5);
  assert.ok(Math.abs(a[1] + 0.89) < 1e-6 && Math.abs(b[0] - 0.356) < 1e-6);
  const silent = new Float32Array(4);
  assert.equal(normalize([silent]), 0);
  assert.deepEqual([...silent], [0, 0, 0, 0]);
  assert.deepEqual([...reverseInPlace(Float32Array.from([1, 2, 3]))], [3, 2, 1]);
  assert.equal(crushBits(0), 16);
  assert.equal(crushBits(1), 4);
  const peaks = waveformPeaks([Float32Array.from([0, 1, -1, 0.5])], 2);
  assert.deepEqual(peaks, { min: [0, -1], max: [1, 0.5] });
  const mono = downmix([new Float32Array(44100).fill(1), new Float32Array(44100)], 44100);
  assert.equal(mono.sampleRate, 22050);
  assert.equal(mono.samples.length, 22050);
  assert.ok(Math.abs(mono.samples[100] - 0.5) < 1e-6);
});

test("reverb impulses are seeded, stereo, and as long as asked", () => {
  const one = makeImpulse(8000, { size: 1.5, damp: 0.4, predelay: 0.02, seed: 3 });
  const two = makeImpulse(8000, { size: 1.5, damp: 0.4, predelay: 0.02, seed: 3 });
  assert.equal(one.length, 2);
  assert.equal(one[0].length, 160 + 12000);
  assert.deepEqual(one, two);
  assert.notDeepEqual(one[0], one[1], "left and right are decorrelated");
  assert.equal(one[0][100], 0, "silent through the predelay");
  const head = one[0].subarray(160, 2160).reduce((s, v) => s + v * v, 0);
  const tail = one[0].subarray(10000, 12000).reduce((s, v) => s + v * v, 0);
  assert.ok(tail < head / 100, "it decays");
});

// ---------------------------------------------------------------------------
// wav
// ---------------------------------------------------------------------------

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
