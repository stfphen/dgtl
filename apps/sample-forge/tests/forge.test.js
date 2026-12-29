// Forge 2: the theory-governed generator (forge.js), its planner (plan2.js),
// its render path and its place in the library.

import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { analyzeAudio } from "../lib/engine/analysis.js";
import { DEPENDS, PARTS, applyAdjust2, diceLocks, forgeSample, sectionKey, theoryCheck } from "../lib/engine/forge.js";
import { RENDER_RATE, renderRecipe } from "../lib/engine/graph.js";
import { planLayer2, semisToNote } from "../lib/engine/plan2.js";
import { adjustRecipe, controlsOf, layerDetails, layerLabel, summaryOf } from "../lib/engine/sample.js";
import { sectionHarmony } from "../lib/engine/chords.js";
import { chordAt, chordPcs, pcOf } from "../lib/theory/index.js";
import { synthSong } from "./helpers.js";

process.env.SAMPLE_FORGE_DATA_DIR = await mkdtemp(path.join(os.tmpdir(), "sf-forge-"));
const { checkRecipe } = await import("../lib/library.js");

// A C major record: verse vi–IV–I–V (quiet), chorus ii–iii–IV–V (loud, bright).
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
const timelineOf = (recipe) => recipe.progression.map((p) => ({ startBeat: p.startBeat, beats: p.beats, chord: p }));
const rule = (recipe, id) => theoryCheck(recipe).rules.find((r) => r.id === id);

test("the same seed and design give the same recipe", () => {
  for (const style of ["source", "lofi", "trap", "ambient"]) {
    const a = forgeSample(refs, { seed: 99, design: { style } });
    const b = forgeSample(refs, { seed: 99, design: { style } });
    assert.deepEqual(a, b, style);
  }
});

test("a sample is whole bars at 60–180 BPM, under 32 s, in the record's key family", () => {
  for (const style of ["source", "lofi", "boombap", "trap", "drill", "house", "ukg", "neosoul", "ambient", "cinematic", "glitch"]) {
    const r = forgeSample(refs, { seed: 5, design: { style } });
    assert.ok([1, 2, 4, 8].includes(r.bars), `${style}: ${r.bars} bars`);
    assert.ok(r.tempo >= 60 && r.tempo <= 180, `${style}: ${r.tempo} BPM`);
    assert.ok(Math.abs(r.duration - (r.bars * 240) / r.tempo) < 1e-9 && r.duration <= 32, `${style}: ${r.duration} s`);
    // C major's notes, whether centred on C (major styles) or A (minor ones).
    assert.ok((r.key.tonic === 0 && r.key.scale !== "minor") || r.key.tonic === 9 || r.key.scale === "lydian", `${style}: ${JSON.stringify(r.key)}`);
    assert.ok(r.progression.length >= 1 && r.progression.every((p) => p.startBeat + p.beats <= r.beats), style);
  }
});

test("a section's key comes from the chords it plays, not a neighbouring key its chroma leans to", () => {
  const chorus = analysis.segments.find((g) => g.label === "B");
  const h = sectionHarmony(analysis, chorus);
  // ii–iii–IV–V in C: the chroma alone leans toward G (it has no F sharp to say otherwise).
  assert.deepEqual([sectionKey(analysis, h).tonic, sectionKey(analysis, h).mode], [0, "major"]);
});

test("a minor style on a major record moves to the relative minor: the same notes", () => {
  const r = forgeSample(refs, { seed: 3, design: { style: "trap" } });
  assert.equal(r.key.tonic, 9);
  assert.equal(r.layers.every((l) => l.transpose === 0), true);
});

test("at full strictness, chops fit their chords and stabs play chord tones", () => {
  for (const seed of [1, 2, 3]) {
    const r = forgeSample(refs, { seed, design: { style: "lofi", strictness: 1 }, locks: { strictness: true } });
    const h2 = rule(r, "H2");
    assert.equal(h2.pass, true, `seed ${seed}: H2 ${h2.detail}`);
    const timeline = timelineOf(r);
    for (const layer of r.layers.filter((l) => l.technique === "stab" && l.voicings)) {
      layer.steps.forEach((s, step) => {
        if (!s) return;
        const tones = chordPcs(chordAt(timeline, step / 4));
        for (const m of s.notes) assert.ok(tones.includes(pcOf(m)), `seed ${seed} step ${step}: ${m} not in chord`);
      });
    }
  }
});

test("locked parts keep their values; unlocked ones may change", () => {
  const design = { style: "boombap", key: { tonic: 2, scale: "dorian" }, tempo: 90, bars: 2, progression: { id: "dorian-vamp" }, character: { id: "dark", amount: 0.7 } };
  const locks = { key: true, tempo: true, bars: true, progression: true, character: true };
  for (const seed of [11, 12]) {
    const r = forgeSample(refs, { seed, design, locks });
    assert.deepEqual(r.key, { tonic: 2, scale: "dorian" });
    assert.equal(r.tempo, 90);
    assert.equal(r.bars, 2);
    assert.deepEqual(r.design.progression, { id: "dorian-vamp" });
    assert.equal(r.progressionId, "dorian-vamp");
    assert.deepEqual(r.character, { id: "dark", amount: 0.7 });
    // A record in C moved to D Dorian (C major's notes) needs no transposition.
    assert.ok(r.layers.every((l) => l.transpose === 0));
  }
});

test("dice: re-rolling one part holds the others and redraws only what depends on it", () => {
  const base = forgeSample(refs, { seed: 21, design: { style: "lofi", strictness: 1 }, locks: { strictness: true } });
  const again = (part, seed) => forgeSample(refs, { seed, design: base.design, locks: diceLocks(part, {}), base, reroll: part });

  // The pattern: chords held byte for byte, every stab still on a chord tone.
  const pattern = again("rhythm", 22);
  assert.deepEqual(pattern.progression, base.progression);
  assert.deepEqual(pattern.key, base.key);
  for (const layer of pattern.layers.filter((l) => l.voicings)) {
    layer.steps.forEach((s, step) => s && s.notes.forEach((m) => assert.ok(chordPcs(chordAt(timelineOf(pattern), step / 4)).includes(pcOf(m)))));
  }

  // The chords: the cuts are fitted again to the new chords, so H2 still holds.
  let changed = false;
  for (const seed of [23, 24, 25, 26]) {
    const chords = again("progression", seed);
    assert.deepEqual(chords.key, base.key);
    if (JSON.stringify(chords.progression) !== JSON.stringify(base.progression)) changed = true;
    assert.equal(rule(chords, "H2").pass, true, `seed ${seed}: ${rule(chords, "H2").detail}`);
    // The pattern was held: the same steps hit.
    chords.layers.forEach((l, i) => {
      if (l.technique === "texture") return;
      assert.deepEqual(l.steps.map((s) => !!s && s.len), base.layers[i].steps.map((s) => !!s && s.len).map((v, k) => (l.steps[k] ? v : false)));
    });
  }
  assert.ok(changed, "re-rolling the chords never changed them");

  // The character: steps and slices byte-equal, only the sound moves.
  const colour = again("character", 27);
  colour.layers.forEach((l, i) => {
    assert.deepEqual(l.steps, base.layers[i].steps);
    assert.deepEqual(l.slices, base.layers[i].slices);
  });
  assert.deepEqual(colour.progression, base.progression);
});

test("Generate with the pattern held keeps the style's groove and character", () => {
  const first = forgeSample(refs, { seed: 51, design: { style: "lofi" } });
  for (const seed of [52, 53, 54, 55, 56]) {
    const r = forgeSample(refs, { seed, design: { style: "lofi" }, locks: { rhythm: true }, base: first });
    assert.equal(r.groove.id, "dilla", `seed ${seed}`);
    assert.equal(r.character.id, first.character.id, `seed ${seed}`);
    r.layers.forEach((l, i) => l.technique !== "texture" && assert.deepEqual(l.steps.map((s) => s && s.len), first.layers[i].steps.map((s) => s && s.len)));
  }
  // Held through several Generates at full strictness, the pattern never thins.
  let held = forgeSample(refs, { seed: 60, design: { style: "boombap", strictness: 1 }, locks: { strictness: true } });
  const shape = (r) => r.layers.map((l) => l.steps.map((s) => (s ? s.len : 0)).join(","));
  const start = shape(held);
  for (const seed of [61, 62, 63, 64]) {
    held = forgeSample(refs, { seed, design: { style: "boombap", strictness: 1, layers: held.design.layers }, locks: { strictness: true, rhythm: true, layers: true }, base: held });
    assert.deepEqual(shape(held), start, `seed ${seed}`);
  }

  // The dice on the groove itself reach past the style for something new.
  const rolled = forgeSample(refs, { seed: 57, design: first.design, locks: diceLocks("groove"), base: first, reroll: "groove" });
  assert.notEqual(rolled.groove.id, first.groove.id);
});

test("diceLocks frees the part and its dependants, unless the person locked them", () => {
  const free = (locks) => PARTS.filter((p) => !locks[p]);
  assert.deepEqual(free(diceLocks("progression")), ["progression", "slices"]);
  assert.deepEqual(free(diceLocks("character")), ["character"]);
  assert.deepEqual(free(diceLocks("key", { slices: true })), ["key", "progression"]);
  for (const [part, deps] of Object.entries(DEPENDS)) for (const d of deps) assert.ok(PARTS.includes(d), `${part} -> ${d}`);
});

test("plan2 wraps early hits to the end of the loop instead of dropping them", () => {
  const r = forgeSample(refs, { seed: 8, design: { style: "lofi", groove: { id: "dilla", swing: 0.56, humanize: 0.5 } }, locks: { groove: true } });
  const D = r.duration;
  let early = 0;
  for (const layer of r.layers) {
    const events = planLayer2(layer, r, { duration: analysis.duration });
    assert.ok(events.length > 0, layer.technique);
    for (const e of events) {
      assert.ok(e.start >= 0 && e.start < D, `${layer.technique}: start ${e.start}`);
      assert.ok(Number.isFinite(e.rate) && e.rate > 0 && Number.isFinite(e.gain) && e.dur > 0);
      if (layer.technique !== "texture" && e.start > D - 0.02) early++;
    }
  }
  // Dilla pushes the downbeat 4 ms early: some hit lands just before the seam.
  assert.ok(early > 0, "no downbeat wrapped to the end");
});

test("a note is reached from the slice's own note in the octave nearest the line", () => {
  assert.equal(semisToNote(60, 64), 4);
  assert.equal(semisToNote(72, 64), 4);
  assert.equal(semisToNote(61, 72, 72), -1);
});

test("the library stores a Forge 2 recipe, and the page's helpers read it without NaN", () => {
  const r = forgeSample(refs, { seed: 31, design: { style: "neosoul" } });
  assert.equal(checkRecipe(r), r);
  assert.ok(JSON.stringify(r).length < 64_000, `${JSON.stringify(r).length} bytes`);
  const adjusted = adjustRecipe(r, { pitch: 2, space: 0.4, layers: { L1: { gain: 0.5 } } });
  assert.equal(adjusted.key.tonic, pcOf(r.key.tonic + 2));
  assert.equal(adjusted.layers[0].pitch, 2);
  assert.equal(adjusted.layers[0].level, 0.5);
  assert.deepEqual(applyAdjust2(r, {}).layers.map((l) => l.pitch), r.layers.map(() => 0));
  const text = [summaryOf(r), ...r.layers.flatMap((l) => [layerLabel(l), ...layerDetails(r, l)]), JSON.stringify(controlsOf(r))].join(" ");
  assert.doesNotMatch(text, /NaN|undefined/);
  assert.equal(controlsOf(r).chop, null);

  // A step pointing past the slices, or a length that isn't whole bars, is refused.
  const broken = structuredClone(r);
  broken.layers[0].steps[0] = { slice: 999 };
  assert.throws(() => checkRecipe(broken), /not valid/);
  assert.throws(() => checkRecipe({ ...r, bars: 3 }), /not valid/);
  assert.throws(() => checkRecipe({ ...r, v: 3 }), /not valid/);
});

const webAudio = await import("node-web-audio-api").catch(() => null);
test("a Forge 2 render is whole bars long, finite and loops without a click", { skip: webAudio ? false : "node-web-audio-api is not installed" }, async () => {
  const { OfflineAudioContext, AudioBuffer } = webAudio;
  const buffer = new AudioBuffer({ length: song.samples.length, numberOfChannels: 2, sampleRate: song.sampleRate });
  buffer.copyToChannel(song.samples, 0);
  buffer.copyToChannel(song.samples, 1);
  const sources = { r1: { buffer, analysis } };
  // The hard case: a groove that pushes hits across the seam, humanised, with
  // tape wobble and vinyl noise at full amount.
  const r = forgeSample(refs, {
    seed: 41,
    design: { style: "lofi", bars: 2, groove: { id: "dilla", swing: 0.56, humanize: 0.5 }, character: { id: "dusty", amount: 1 } },
    locks: { bars: true, groove: true, character: true }
  });
  assert.ok(r.master.noise.level > 0);
  assert.ok(r.layers.some((l) => l.chain.some((fx) => fx.type === "tape")));
  const out = await renderRecipe(adjustRecipe(r, {}), sources, { OfflineAudioContext });
  assert.equal(out.left.length, Math.round(r.duration * RENDER_RATE));
  for (const ch of [out.left, out.right]) {
    let peak = 0;
    let sq = 0;
    const deltas = new Float32Array(ch.length - 1);
    for (let i = 0; i < ch.length; i++) {
      assert.ok(Number.isFinite(ch[i]));
      peak = Math.max(peak, Math.abs(ch[i]));
      sq += ch[i] * ch[i];
      if (i) deltas[i - 1] = Math.abs(ch[i] - ch[i - 1]);
    }
    deltas.sort();
    const p99 = deltas[Math.floor(deltas.length * 0.99)];
    const rms = Math.sqrt(sq / ch.length);
    assert.ok(rms > 0.03 && peak / rms > 2.2, `rms ${rms}, crest ${peak / rms}`);
    const seam = Math.abs(ch[0] - ch[ch.length - 1]);
    assert.ok(seam <= Math.max(p99 * 1.5, 0.01), `seam ${seam} vs p99 ${p99}`);
  }
});
