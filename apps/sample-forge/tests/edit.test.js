// Editing a Forge 2 sample by hand (edit.js), the effect schema (fx.js), the
// per-layer dice, what Generate holds of an edit, and the stricter check a
// stored recipe now has to pass.

import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { analyzeAudio } from "../lib/engine/analysis.js";
import { decodeChroma } from "../lib/engine/chords.js";
import { EDIT_HOLDS, MAX_PADS, applyAdjust2, diceLayer, forgeSample } from "../lib/engine/forge.js";
import { SEMIS_LIMIT, anchorOf, chordAtStep, clearStep, movePitch, placeHit, setHit, setOctave, setTexture } from "../lib/engine/edit.js";
import { FX, FX_TYPES, cleanFx, newFx, validFx } from "../lib/engine/fx.js";
import { planLayer2 } from "../lib/engine/plan2.js";
import { sanitizeAdjust } from "../lib/engine/recipe.js";
import { chordFit, chordPcs, pcOf, rotateChroma, scalePcs } from "../lib/theory/index.js";
import { synthSong } from "./helpers.js";

process.env.SAMPLE_FORGE_DATA_DIR = await mkdtemp(path.join(os.tmpdir(), "sf-edit-"));
const { checkRecipe } = await import("../lib/library.js");

const C = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9 };
const song = synthSong({
  bpm: 96,
  sections: [
    { bars: 8, chords: [[C.A, "min"], [C.F, "maj"], [C.C, "maj"], [C.G, "maj"]], level: 0.4 },
    { bars: 8, chords: [[C.D, "min"], [C.E, "min"], [C.F, "maj"], [C.G, "maj"]], level: 0.8, bright: true }
  ]
});
const analysis = analyzeAudio(song.samples, song.sampleRate);
const refs = [{ id: "r1", name: "Song", analysis }];
const STYLE_IDS = ["source", "lofi", "boombap", "trap", "drill", "house", "ukg", "neosoul", "ambient", "cinematic", "glitch"];

const forge = (style, seed = 7) => forgeSample(refs, { seed, design: { style } });
const layerOf = (recipe, technique) => recipe.layers.find((l) => l.technique === technique);
const firstRest = (layer) => layer.steps.findIndex((s) => s === null);
const firstHit = (layer) => layer.steps.findIndex((s) => s && !s.drop);
const deepFrozen = (v) => (v && typeof v === "object" ? Object.freeze(Object.values(v).forEach(deepFrozen) || v) : v);

test("every style's recipe passes the strict check, with up to 16 pads in time order", () => {
  for (const style of STYLE_IDS) {
    const r = forge(style);
    assert.doesNotThrow(() => checkRecipe(structuredClone(r)), style);
    for (const l of r.layers) {
      if (l.technique === "texture") continue;
      const used = new Set(l.steps.filter((s) => s && !s.drop).map((s) => s.slice));
      assert.ok(l.slices.length >= used.size && l.slices.length <= Math.max(MAX_PADS, used.size), `${style} ${l.technique}: ${l.slices.length} pads for ${used.size} played`);
      for (let i = 1; i < l.slices.length; i++) assert.ok(l.slices[i].offset >= l.slices[i - 1].offset, `${style} ${l.technique}: pads in time order`);
    }
  }
});

test("a chop placed by hand is fitted to its step's chord, within ±5 semitones", () => {
  const r = forge("source");
  const chop = layerOf(r, "chop");
  const step = firstRest(chop);
  assert.ok(step >= 0);
  const chord = chordAtStep(r, step);
  for (let pad = 0; pad < chop.slices.length; pad++) {
    const edited = placeHit(r, chop.id, step, pad);
    const hit = layerOf(edited, "chop").steps[step];
    assert.equal(hit.slice, pad);
    assert.ok(Math.abs(hit.semis) <= 5);
    const chroma = decodeChroma(chop.slices[pad].chroma);
    const fitted = chordFit(rotateChroma(chroma, chop.transpose + hit.semis), chord);
    assert.ok(fitted >= chordFit(rotateChroma(chroma, chop.transpose), chord) - 1e-9, `pad ${pad} fits no worse than as it is`);
  }
});

test("a flip placed by hand takes a chord tone, and a stab its chord's voicing or root", () => {
  const r = forge("neosoul");
  const flip = layerOf(r, "flip");
  const stab = layerOf(r, "stab");
  for (const layer of [flip, stab]) {
    const step = firstRest(layer);
    const edited = placeHit(r, layer.id, step, 0);
    const hit = edited.layers.find((l) => l.id === layer.id).steps[step];
    const tones = chordPcs(chordAtStep(r, step));
    if (hit.notes) assert.ok(hit.notes.every((n) => tones.includes(pcOf(n))), `${layer.technique}: ${hit.notes} on ${tones}`);
    else assert.equal(pcOf(anchorOf(layer.slices[0]) + layer.transpose + hit.semis), chordAtStep(r, step).root, layer.technique);
  }
});

test("pitch moves walk the key's scale, stop at ±12 semitones, and a stab moves by inversion", () => {
  const r = forge("neosoul");
  const key = scalePcs(r.key);
  const chop = layerOf(r, "chop");
  const step = firstHit(chop);
  let edited = r;
  let last = chop.steps[step].semis;
  for (let i = 0; i < 20; i++) edited = movePitch(edited, chop.id, step, 1);
  const moved = layerOf(edited, "chop").steps[step];
  assert.ok(moved.semis > last && moved.semis <= SEMIS_LIMIT, `${last} → ${moved.semis}`);
  assert.ok(key.includes(pcOf(anchorOf(chop.slices[moved.slice]) + chop.transpose + moved.semis)), "lands in the key");

  const flip = layerOf(r, "flip");
  const fs = firstHit(flip);
  const note = flip.steps[fs].notes[0];
  const up = layerOf(movePitch(r, flip.id, fs, 1), "flip").steps[fs].notes[0];
  assert.ok(up > note && up - note <= 2 && key.includes(pcOf(up)), `${note} → ${up}`);

  const stab = layerOf(r, "stab");
  const ss = firstHit(stab);
  if (stab.steps[ss].notes) {
    const before = stab.steps[ss].notes;
    const after = layerOf(movePitch(r, stab.id, ss, 1), "stab").steps[ss].notes;
    assert.deepEqual(new Set(after.map(pcOf)), new Set(before.map(pcOf)), "same chord");
    assert.ok(Math.max(...after) > Math.max(...before), "inverted up");
  }
});

test("setHit clamps, clearStep rests, a silenced hit is left alone, and the recipe given is never changed", () => {
  const r = deepFrozen(structuredClone(forge("lofi")));
  const chop = layerOf(r, "chop");
  const step = firstHit(chop);
  const edited = setHit(r, chop.id, step, { vel: 9, roll: 7, len: 0, reverse: true });
  assert.deepEqual(
    (({ vel, roll, len, reverse }) => ({ vel, roll, len, reverse }))(layerOf(edited, "chop").steps[step]),
    { vel: 1.2, roll: 4, len: 1, reverse: true }
  );
  assert.equal(layerOf(clearStep(r, chop.id, step), "chop").steps[step], null);
  const dropped = chop.steps.findIndex((s) => s?.drop);
  if (dropped >= 0) assert.deepEqual(layerOf(setHit(r, chop.id, dropped, { vel: 0.2 }), "chop").steps[dropped], chop.steps[dropped]);
  assert.throws(() => placeHit(r, chop.id, r.bars * 16, 0), /outside/);
  assert.throws(() => placeHit(r, chop.id, 0, chop.slices.length), /pad/);
  const texture = layerOf(r, "texture");
  assert.throws(() => placeHit(r, texture.id, 0, 0), /texture/);
  const grains = layerOf(setTexture(r, texture.id, { density: 999, scan: -1, grainSeed: 5 }), "texture").texture;
  assert.deepEqual([grains.density, grains.scan, grains.grainSeed], [60, 0, texture.texture.grainSeed]);
});

test("a layer an octave up plays every hit at twice the rate", () => {
  const r = forge("lofi");
  const chop = layerOf(r, "chop");
  const plain = planLayer2(chop, r, { duration: analysis.duration });
  const up = planLayer2(layerOf(setOctave(r, chop.id, 1), "chop"), r, { duration: analysis.duration });
  assert.equal(up.length, plain.length);
  up.forEach((e, i) => assert.ok(Math.abs(e.rate / plain[i].rate - 2) < 1e-9));
  assert.equal(layerOf(setOctave(r, chop.id, 5), "chop").octave, 2);
  assert.equal("octave" in layerOf(setOctave(setOctave(r, chop.id, 1), chop.id, 0), "chop"), false);
});

test("a layer's dice re-roll that layer alone", () => {
  const r = forge("lofi");
  for (const part of ["rhythm", "slices"]) {
    const rolled = diceLayer(refs, r, "L1", part, { seed: 1234 });
    assert.deepEqual(rolled.layers.slice(1), r.layers.slice(1), `${part}: the other layers`);
    assert.deepEqual({ ...rolled, layers: null }, { ...r, layers: null }, `${part}: the rest of the recipe`);
    assert.notDeepEqual(rolled.layers[0].steps, r.layers[0].steps, part);
    assert.deepEqual(rolled.layers[0].chain, r.layers[0].chain, `${part}: the layer keeps its sound`);
    if (part === "slices") {
      const shape = (steps) => steps.map((s) => (s ? [s.len, s.vel, s.roll, s.reverse] : null));
      assert.deepEqual(shape(rolled.layers[0].steps), shape(r.layers[0].steps), "same pattern");
    }
    assert.doesNotThrow(() => checkRecipe(structuredClone(rolled)));
  }
  assert.throws(() => diceLayer(refs, r, "L9", "rhythm"), /No layer/);
});

test("Generate keeps a hand edit under the locks an edit sets, and an edited chain until it's reset", () => {
  const r = forge("lofi");
  const chop = layerOf(r, "chop");
  const step = firstRest(chop);
  let edited = placeHit(r, chop.id, step, 0);
  edited = setOctave(edited, chop.id, -1);
  const locks = Object.fromEntries(EDIT_HOLDS.map((p) => [p, true]));
  const again = forgeSample(refs, { seed: 77, design: { ...edited.design, character: { id: "haze", amount: 0.8 } }, locks: { ...locks, character: true }, base: edited });
  assert.deepEqual(layerOf(again, "chop").steps, layerOf(edited, "chop").steps);
  assert.equal(layerOf(again, "chop").octave, -1);
  assert.notDeepEqual(layerOf(again, "chop").chain, layerOf(edited, "chop").chain, "the new character still colours it");
  // Unlock the chords and the cuts are fitted again.
  const refit = forgeSample(refs, { seed: 79, design: { ...edited.design, progression: { id: "andalusian" } }, locks: { ...locks, progression: false }, base: edited });
  assert.notDeepEqual(layerOf(refit, "chop").steps, layerOf(edited, "chop").steps);

  const chain = [{ type: "lowpass", freq: 900, q: 1 }, newFx("tape")];
  const custom = { ...edited, layers: edited.layers.map((l) => (l.id === chop.id ? { ...l, chain, chainEdited: true } : l)) };
  const kept = forgeSample(refs, { seed: 78, design: { ...custom.design, character: { id: "glitch", amount: 0.9 } }, locks: { character: true }, base: custom });
  assert.deepEqual(layerOf(kept, "chop").chain, chain);
  assert.equal(layerOf(kept, "chop").chainEdited, true);
  const reset = forgeSample(refs, { seed: 78, design: { ...edited.design, character: { id: "glitch", amount: 0.9 } }, locks: { character: true }, base: edited });
  assert.notDeepEqual(layerOf(reset, "chop").chain, chain);
});

test("the strict check refuses what the renderer can't play", () => {
  const r = forge("lofi");
  const chop = r.layers.findIndex((l) => l.technique === "chop");
  const step = firstHit(r.layers[chop]);
  const broken = (change) => {
    const copy = structuredClone(r);
    change(copy, copy.layers[chop]);
    return () => checkRecipe(copy);
  };
  assert.doesNotThrow(broken(() => {}));
  assert.throws(broken((_, l) => (l.steps[step].semis = 99)), /not valid/);
  assert.throws(broken((_, l) => (l.steps[step].vel = Number.NaN)), /not valid/);
  assert.throws(broken((_, l) => (l.steps[step].slice = l.slices.length)), /not valid/);
  assert.throws(broken((_, l) => (l.steps[step].notes = [200])), /not valid/);
  assert.throws(broken((_, l) => l.chain.push({ type: "flanger", rate: 1 })), /not valid/);
  assert.throws(broken((_, l) => l.chain.push({ type: "lowpass", freq: Number.NaN, q: 1 })), /not valid/);
  assert.throws(broken((_, l) => (l.pan = 3)), /not valid/);
  assert.throws(broken((_, l) => (l.octave = 4)), /not valid/);
  assert.throws(broken((_, l) => (l.sends.reverb = -1)), /not valid/);
  assert.throws(broken((c) => (c.master.reverb.ret = Number.POSITIVE_INFINITY)), /not valid/);
  assert.throws(broken((c) => (c.key.tonic = 12)), /not valid/);
});

test("the effect schema covers every effect, and cleanFx forces a chain into range", () => {
  for (const type of FX_TYPES) {
    assert.ok(validFx(newFx(type)), type);
    assert.ok(Object.keys(FX[type].defaults).every((k) => k in FX[type].params), type);
  }
  assert.deepEqual(cleanFx({ type: "lowpass", freq: 1e9, q: Number.NaN }), { type: "lowpass", freq: 20000, q: 0.7 });
  assert.deepEqual(cleanFx({ type: "tremolo", cycles: 3.6, depth: 0.5, shape: "saw" }), { type: "tremolo", cycles: 4, depth: 0.5, shape: "sine" });
  assert.equal(cleanFx({ type: "nope" }), null);
  assert.equal(validFx({ type: "crush", bits: 9.5 }), false);
});

test("a layer's pan is an adjustment, clamped, and moves the layer", () => {
  assert.deepEqual(sanitizeAdjust({ layers: { L1: { pan: -4, gain: 1 }, L2: { pan: "x" } } }), { layers: { L1: { gain: 1, pan: -1 } } });
  const r = forge("lofi");
  const adjusted = applyAdjust2(r, { layers: { L1: { pan: 0.5 } } });
  assert.equal(adjusted.layers[0].pan, 0.5);
  assert.equal(adjusted.layers[1].pan, r.layers[1].pan);
});
