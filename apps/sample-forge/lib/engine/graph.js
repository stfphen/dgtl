// Render a recipe with Web Audio. The page passes its OfflineAudioContext; the
// tests pass node-web-audio-api's.
//
// Signal flow:
//
//   events -> sampler (sampler.js: slices, grains, stabs into one buffer per layer)
//          -> layer chain (EQ, drive, crush, tremolo, sweep, chorus) -> layer gain
//          -> dry bus ----------------------------------------------\
//          -> reverb send -> convolver (seeded impulse) -> return ---+-> master
//          -> delay send  -> stereo feedback delays (tempo-synced) --/
//   master: low cut -> tone shelves -> tone low-pass -> glue compressor
//           -> drive -> crush -> width (M/S) -> out
//
// v2 recipes (forge.js) plan their events with plan2.js and may add two
// effects: "tape" in a layer chain (a delay line wobbled by wow and flutter
// LFOs into a soft saturation) and the master's seeded vinyl "noise" bed,
// a buffer exactly one sample long played once per pass like a layer.
//
// Seamless loops: the sample is rendered twice back to back and the second
// pass is kept. Reverb and delay tails from the end of the first pass spill
// into the start of the second, the compressor is already settled, and every
// LFO runs a whole number of cycles per pass, so the end of the kept audio
// flows straight into its start.

import { planLayer } from "./plan.js";
import { planLayer2 } from "./plan2.js";
import { cleanFx } from "./fx.js";
import { makeRng } from "./rng.js";
import { renderEvents } from "./sampler.js";
import { crushBits, crushCurve, dbToGain, driveCurve, makeImpulse, normalize, reverseInPlace } from "./dsp.js";

export const RENDER_RATE = 44100;

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

function gainNode(ctx, value) {
  const g = ctx.createGain();
  g.gain.value = value;
  return g;
}

function biquad(ctx, type, freq, q = 0.7, gain = 0) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = clamp(freq, 10, ctx.sampleRate / 2 - 100);
  f.Q.value = q;
  f.gain.value = gain;
  return f;
}

/** An oscillator that runs exactly `cycles` cycles per sample length. */
function lfo(ctx, cycles, duration, type = "sine") {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = Math.max(1, Math.round(cycles)) / duration;
  o.start(0);
  return o;
}

function shaper(ctx, curve, oversample = "none") {
  const ws = ctx.createWaveShaper();
  ws.curve = curve;
  ws.oversample = oversample;
  return ws;
}

function buildLayerChain(ctx, layer, recipe) {
  const D = recipe.duration;
  const input = ctx.createGain();
  let node = input;
  const then = (next) => {
    node.connect(next);
    node = next;
  };
  // A Forge 2 chain can be edited by hand, so its values are held to the
  // effect schema; a v1 chain renders exactly as it always has.
  const chain = recipe.v === 2 ? (layer.chain || []).map(cleanFx).filter(Boolean) : layer.chain || [];
  for (const fx of chain) {
    switch (fx.type) {
      case "highpass":
      case "lowpass":
      case "bandpass":
        then(biquad(ctx, fx.type, fx.freq, fx.q));
        break;
      case "peaking":
        then(biquad(ctx, "peaking", fx.freq, fx.q, fx.gain));
        break;
      case "drive":
        then(gainNode(ctx, 0.8));
        then(shaper(ctx, driveCurve(fx.amount), "2x"));
        break;
      case "crush":
        then(shaper(ctx, crushCurve(fx.bits)));
        break;
      case "tremolo": {
        const g = gainNode(ctx, 1 - fx.depth / 2);
        const depth = gainNode(ctx, fx.depth / 2);
        lfo(ctx, fx.cycles, D, fx.shape === "square" ? "square" : "sine").connect(depth);
        depth.connect(g.gain);
        then(g);
        break;
      }
      case "sweep": {
        const f = biquad(ctx, fx.filter === "bandpass" ? "bandpass" : "lowpass", fx.freq, fx.q);
        const depth = gainNode(ctx, fx.octaves * 1200);
        lfo(ctx, fx.cycles, D).connect(depth);
        depth.connect(f.detune);
        then(f);
        break;
      }
      case "chorus": {
        const out = ctx.createGain();
        node.connect(gainNode(ctx, 1 - fx.mix * 0.4)).connect(out);
        const merger = ctx.createChannelMerger(2);
        for (const side of [0, 1]) {
          const delay = ctx.createDelay(0.1);
          delay.delayTime.value = 0.012 + side * 0.005;
          const depth = gainNode(ctx, side ? -fx.depth : fx.depth);
          lfo(ctx, fx.cycles, D).connect(depth);
          depth.connect(delay.delayTime);
          node.connect(delay);
          delay.connect(gainNode(ctx, fx.mix)).connect(merger, 0, side);
        }
        merger.connect(out);
        node = out;
        break;
      }
      case "tape": {
        // Wow (slow) and flutter (fast) wobble a short delay: pitch drifts
        // like a worn tape transport. Both LFOs run whole cycles per pass.
        const delay = ctx.createDelay(0.1);
        delay.delayTime.value = 0.012;
        const wow = gainNode(ctx, (fx.wow || 0) / 1000);
        lfo(ctx, fx.wowCycles || 1, D).connect(wow);
        wow.connect(delay.delayTime);
        const flutter = gainNode(ctx, (fx.flutter || 0) / 1000);
        lfo(ctx, fx.flutterCycles || 1, D).connect(flutter);
        flutter.connect(delay.delayTime);
        then(delay);
        if (fx.drive > 0) {
          then(gainNode(ctx, 0.85));
          then(shaper(ctx, driveCurve(fx.drive), "2x"));
        }
        break;
      }
      default:
        break;
    }
  }
  const output = gainNode(ctx, dbToGain(layer.gain || 0) * (layer.level ?? 1));
  node.connect(output);
  return { input, output };
}

function buildMaster(ctx, recipe) {
  const m = recipe.master;
  const beat = 60 / recipe.tempo;
  const sum = ctx.createGain();
  const dry = ctx.createGain();
  dry.connect(sum);

  const reverbIn = ctx.createGain();
  if (m.reverb.ret > 0.001) {
    const conv = ctx.createConvolver();
    const [L, R] = makeImpulse(ctx.sampleRate, m.reverb);
    const ir = ctx.createBuffer(2, L.length, ctx.sampleRate);
    ir.copyToChannel(L, 0);
    ir.copyToChannel(R, 1);
    conv.buffer = ir;
    reverbIn.connect(conv).connect(gainNode(ctx, m.reverb.ret * 1.4)).connect(sum);
  }

  const delayIn = ctx.createGain();
  if (m.delay.ret > 0.001) {
    const split = ctx.createChannelSplitter(2);
    const merge = ctx.createChannelMerger(2);
    delayIn.connect(split);
    for (const side of [0, 1]) {
      const d = ctx.createDelay(4);
      d.delayTime.value = clamp(m.delay.beats[side] * beat, 0.01, 3.9);
      const tone = biquad(ctx, "lowpass", m.delay.tone, 0.7);
      split.connect(d, side);
      d.connect(tone);
      tone.connect(gainNode(ctx, clamp(m.delay.feedback, 0, 0.85))).connect(d);
      tone.connect(merge, 0, side);
    }
    merge.connect(gainNode(ctx, m.delay.ret)).connect(sum);
  }

  const tone = clamp(m.tone, -1, 1);
  let node = sum;
  const then = (next) => {
    node.connect(next);
    node = next;
  };
  then(biquad(ctx, "highpass", 30 + Math.max(0, tone) * 90, 0.7));
  then(biquad(ctx, "lowshelf", 180, 0.7, -tone * 4));
  then(biquad(ctx, "highshelf", 3500, 0.7, tone * 8));
  if (tone < 0) then(biquad(ctx, "lowpass", 20000 * 2 ** (tone * 4.5), 0.7));

  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = m.comp.threshold;
  comp.ratio.value = m.comp.ratio;
  comp.attack.value = m.comp.attack;
  comp.release.value = m.comp.release;
  comp.knee.value = 6;
  then(comp);

  if (m.drive > 0.001) {
    then(gainNode(ctx, 0.5));
    then(shaper(ctx, driveCurve(m.drive), "2x"));
  }

  if (m.crush > 0.001) {
    const out = ctx.createGain();
    const wet = Math.min(1, m.crush * 1.6);
    node.connect(gainNode(ctx, 1 - wet)).connect(out);
    node
      .connect(gainNode(ctx, 0.5))
      .connect(shaper(ctx, crushCurve(crushBits(m.crush))))
      .connect(biquad(ctx, "lowpass", 20000 * 2 ** (-m.crush * 3), 0.7))
      .connect(gainNode(ctx, 2 * wet))
      .connect(out);
    node = out;
  }

  // Width: L' = aL + bR, R' = aR + bL with a = (1 + w) / 2, b = (1 - w) / 2.
  const w = clamp(m.width ?? 1, 0, 2);
  const split = ctx.createChannelSplitter(2);
  const merge = ctx.createChannelMerger(2);
  node.connect(split);
  const a = (1 + w) / 2;
  const b = (1 - w) / 2;
  split.connect(gainNode(ctx, a), 0).connect(merge, 0, 0);
  split.connect(gainNode(ctx, b), 1).connect(merge, 0, 0);
  split.connect(gainNode(ctx, a), 1).connect(merge, 0, 1);
  split.connect(gainNode(ctx, b), 0).connect(merge, 0, 1);
  merge.connect(ctx.destination);

  return { dry, reverbIn, delayIn };
}

/**
 * Vinyl noise, exactly `frames` long so it loops with the sample: hiss
 * (white noise through a one-pole low-pass) and sparse crackle (short
 * decaying clicks), seeded so a recipe always sounds the same.
 */
export function vinylNoise(frames, sampleRate, { level, seed }) {
  const rng = makeRng(seed >>> 0);
  const channels = [new Float32Array(frames), new Float32Array(frames)];
  const a = Math.exp((-2 * Math.PI * 5000) / sampleRate);
  for (const ch of channels) {
    let y = 0;
    for (let i = 0; i < frames; i++) {
      y = a * y + (1 - a) * rng.float(-1, 1);
      ch[i] = y * 2.2 * level;
    }
  }
  const clicks = Math.round((frames / sampleRate) * 9);
  for (let k = 0; k < clicks; k++) {
    const at = rng.int(0, frames - 1);
    const amp = level * rng.float(4, 14) * (rng.chance(0.5) ? 1 : -1);
    const len = Math.round(sampleRate * rng.float(0.0004, 0.002));
    const side = rng.int(0, 2);
    for (let i = 0; i < len; i++) {
      const v = amp * Math.exp(-i / (len / 4));
      const j = (at + i) % frames;
      if (side !== 1) channels[0][j] += v;
      if (side !== 0) channels[1][j] += v;
    }
  }
  return channels;
}

/**
 * Render a recipe (already passed through applyAdjust) to Float32 channels.
 * sources: { [refId]: { buffer: AudioBuffer, analysis } }.
 */
export async function renderRecipe(recipe, sources, { OfflineAudioContext: Offline = globalThis.OfflineAudioContext, sampleRate = RENDER_RATE } = {}) {
  if (!Offline) throw new Error("This browser has no OfflineAudioContext.");
  const D = recipe.duration;
  const frames = Math.round(D * sampleRate);
  const ctx = new Offline(2, frames * 2, sampleRate);
  const master = buildMaster(ctx, recipe);
  let scheduled = 0;
  for (const layer of recipe.layers) {
    if (layer.mute || (layer.level ?? 1) <= 0) continue;
    const source = sources[layer.ref];
    if (!source?.buffer) continue;
    const buffer = source.buffer;
    const events = recipe.v === 2 ? planLayer2(layer, recipe, { duration: buffer.duration }) : planLayer(layer, recipe, { duration: buffer.duration, analysis: source.analysis });
    if (!events.length) continue;
    const channels = [];
    for (let c = 0; c < Math.min(2, buffer.numberOfChannels); c++) channels.push(buffer.getChannelData(c));
    const dry = renderEvents(events, channels, buffer.sampleRate, sampleRate, D);
    const layerBuffer = ctx.createBuffer(2, dry.length, sampleRate);
    layerBuffer.copyToChannel(dry.channels[0], 0);
    layerBuffer.copyToChannel(dry.channels[1], 1);
    const chain = buildLayerChain(ctx, layer, recipe);
    chain.output.connect(master.dry);
    if (layer.sends?.reverb > 0) chain.output.connect(gainNode(ctx, layer.sends.reverb)).connect(master.reverbIn);
    if (layer.sends?.delay > 0) chain.output.connect(gainNode(ctx, layer.sends.delay)).connect(master.delayIn);
    // Once per pass; the first pass's overhang lands on the second pass's start.
    for (const pass of [0, 1]) {
      const src = ctx.createBufferSource();
      src.buffer = layerBuffer;
      src.connect(chain.input);
      src.start(pass * D);
    }
    scheduled += events.length;
  }
  if (scheduled && recipe.master.noise?.level > 0) {
    const [L, R] = vinylNoise(frames, sampleRate, recipe.master.noise);
    const bed = ctx.createBuffer(2, frames, sampleRate);
    bed.copyToChannel(L, 0);
    bed.copyToChannel(R, 1);
    for (const pass of [0, 1]) {
      const src = ctx.createBufferSource();
      src.buffer = bed;
      src.connect(master.dry);
      src.start(pass * D);
    }
  }
  const rendered = await ctx.startRendering();
  const left = rendered.getChannelData(0).slice(frames, frames * 2);
  const right = rendered.getChannelData(1).slice(frames, frames * 2);
  if (recipe.reverse) {
    reverseInPlace(left);
    reverseInPlace(right);
  }
  const peak = normalize([left, right]);
  return { left, right, sampleRate, frames, peak, events: scheduled };
}
