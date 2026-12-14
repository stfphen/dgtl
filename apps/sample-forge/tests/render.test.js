// The Web Audio render, run in Node through node-web-audio-api (a dev
// dependency). Slower than WebKit, so the samples here are short.

import assert from "node:assert/strict";
import test from "node:test";

import { analyzeAudio } from "../lib/engine/analysis.js";
import { downmix } from "../lib/engine/dsp.js";
import { RENDER_RATE, renderRecipe } from "../lib/engine/graph.js";
import { applyAdjust, makeRecipe } from "../lib/engine/recipe.js";
import { synthTrack } from "./helpers.js";

const webAudio = await import("node-web-audio-api").catch(() => null);
const skip = webAudio ? false : "node-web-audio-api is not installed (npm install)";

function setup() {
  const { OfflineAudioContext, AudioBuffer } = webAudio;
  const refs = [];
  const sources = {};
  for (const [id, bpm, key] of [["a", 96, "A min"], ["b", 124, "C maj"]]) {
    const audio = synthTrack({ bpm, key, seconds: 12, offset: 0.1 });
    const mono = downmix([audio.left, audio.right], audio.sampleRate);
    const analysis = analyzeAudio(mono.samples, mono.sampleRate);
    const buffer = new AudioBuffer({ length: audio.left.length, numberOfChannels: 2, sampleRate: audio.sampleRate });
    buffer.copyToChannel(audio.left, 0);
    buffer.copyToChannel(audio.right, 1);
    refs.push({ id, name: id, analysis });
    sources[id] = { buffer, analysis };
  }
  return { refs, sources, OfflineAudioContext };
}

function stats(channel) {
  let peak = 0;
  let sq = 0;
  let finite = true;
  const deltas = new Float32Array(channel.length - 1);
  for (let i = 0; i < channel.length; i++) {
    const v = channel[i];
    if (!Number.isFinite(v)) finite = false;
    peak = Math.max(peak, Math.abs(v));
    sq += v * v;
    if (i) deltas[i - 1] = Math.abs(v - channel[i - 1]);
  }
  deltas.sort();
  return { peak, rms: Math.sqrt(sq / channel.length), finite, p99: deltas[Math.floor(deltas.length * 0.99)] };
}

test("a render is the asked length, finite, normalised and loops without a click", { skip }, async () => {
  const { refs, sources, OfflineAudioContext } = setup();
  for (const [seed, mood] of [[3, "chop"], [8, "haze"], [13, "glitch"]]) {
    const recipe = makeRecipe(refs, { seed, duration: 5, mood });
    const out = await renderRecipe(applyAdjust(recipe, {}), sources, { OfflineAudioContext });
    assert.equal(out.sampleRate, RENDER_RATE);
    assert.equal(out.left.length, 5 * RENDER_RATE);
    assert.equal(out.right.length, 5 * RENDER_RATE);
    assert.ok(out.events > 0);
    // Both channels scale together, so the louder one hits the target.
    const peak = Math.max(stats(out.left).peak, stats(out.right).peak);
    assert.ok(peak <= 0.8901 && peak > 0.88, `${mood}: peak ${peak}`);
    for (const ch of [out.left, out.right]) {
      const s = stats(ch);
      assert.ok(s.finite, `${mood}: non-finite samples`);
      assert.ok(s.rms > 0.02, `${mood}: nearly silent (rms ${s.rms})`);
      // The wrap from the last sample to the first is no bigger a step than the audio's own.
      const seam = Math.abs(ch[0] - ch[ch.length - 1]);
      assert.ok(seam <= Math.max(s.p99 * 1.5, 0.01), `${mood}: seam ${seam} vs p99 ${s.p99}`);
    }
  }
});

test("the same recipe renders the same audio, and adjustments change it", { skip }, async () => {
  const { refs, sources, OfflineAudioContext } = setup();
  const recipe = makeRecipe(refs, { seed: 21, duration: 5, mood: "dusty" });
  const one = await renderRecipe(applyAdjust(recipe, {}), sources, { OfflineAudioContext });
  const two = await renderRecipe(applyAdjust(recipe, {}), sources, { OfflineAudioContext });
  assert.deepEqual(one.left, two.left);
  const reversed = await renderRecipe(applyAdjust(recipe, { reverse: true }), sources, { OfflineAudioContext });
  // Reversing is the last step before normalising, so it is the same audio backwards.
  const n = one.left.length;
  let worst = 0;
  for (let i = 0; i < n; i += 97) worst = Math.max(worst, Math.abs(reversed.left[i] - one.left[n - 1 - i]));
  assert.ok(worst < 1e-5, `reverse differs by ${worst}`);
});

test("muting every layer renders silence instead of failing", { skip }, async () => {
  const { refs, sources, OfflineAudioContext } = setup();
  const recipe = makeRecipe(refs, { seed: 4, duration: 5 });
  const layers = Object.fromEntries(recipe.layers.map((l) => [l.id, { mute: true }]));
  const out = await renderRecipe(applyAdjust(recipe, { layers }), sources, { OfflineAudioContext });
  assert.equal(out.events, 0);
  assert.ok(out.left.every((v) => v === 0));
});
