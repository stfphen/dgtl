// The mix planner: tempo matching (with half/double time folded), key
// matching on the tonal stems only, start points on the beat grid, the sync
// corrections (½×, 2×, typed BPM, nudge), and the filtergraph it builds.

import assert from "node:assert/strict";
import test from "node:test";

import { cleanDeck, defaultDeck, deckTempo, describeChange, keyShift, mixGraph, planMix, snapStart, stemChain, stretchRatio } from "../lib/mixplan.js";

const key = (tonic, mode = "minor", confidence = 0.8) => ({ tonic, mode, confidence, label: "" });
const analysis = (tempo, { offset = 0.1, duration = 180, k = key(9) } = {}) => ({ tempo, beatOffset: offset, duration, key: k, tempoConfidence: 0.8 });
const deck = (tempo, opts = {}, settings = {}) => ({ ...defaultDeck("t"), ...settings, analysis: analysis(tempo, opts) });

test("the stretch ratio matches tempos and folds half and double time", () => {
  assert.equal(stretchRatio(120, 120), 1);
  assert.ok(Math.abs(stretchRatio(100, 120) - 1.2) < 1e-9, "100 → 120 plays 20% faster");
  assert.ok(Math.abs(stretchRatio(70, 140) - 1) < 1e-9, "70 against 140 is half time, not a 2x stretch");
  assert.ok(Math.abs(stretchRatio(174, 87) - 1) < 1e-9);
  assert.ok(Math.abs(stretchRatio(90, 128) - 128 / 180) < 1e-9, "128/90 = 1.42 folds to 0.71");
  for (const [a, b] of [[60, 200], [180, 61], [95, 140]]) {
    const r = stretchRatio(a, b);
    assert.ok(r <= Math.SQRT2 + 1e-9 && r >= Math.SQRT1_2 - 1e-9, `${a}->${b} gives ${r}`);
  }
  assert.equal(stretchRatio(0, 120), 1);
});

test("keyShift takes the shortest way and treats relative keys as one", () => {
  assert.equal(keyShift(key(9), key(9)), 0);
  assert.equal(keyShift(key(9, "minor"), key(0, "major")), 0, "A minor and C major share notes");
  assert.equal(keyShift(key(9), key(11)), 2);
  assert.equal(keyShift(key(9), key(7)), -2);
  assert.equal(keyShift(key(0, "minor"), key(6, "minor")), -6);
  assert.equal(keyShift(key(9, "minor", 0.05), key(2)), 0, "an unsure key is left alone");
});

test("the deck's tempo takes the typed BPM over the ½×/2× fix over the detection", () => {
  assert.equal(deckTempo(deck(140)), 140);
  assert.equal(deckTempo(deck(140, {}, { tempoMultiplier: 0.5 })), 70);
  assert.equal(deckTempo(deck(70, {}, { tempoMultiplier: 2 })), 140);
  assert.equal(deckTempo(deck(140, {}, { tempoMultiplier: 0.5, bpmOverride: 128 })), 128);
  assert.equal(deckTempo(deck(140, {}, { bpmOverride: 5 })), 140, "a nonsense BPM is ignored");
});

test("start points snap to the beat grid, and a nudge moves them whole beats", () => {
  const d = deck(120, { offset: 0.1, duration: 60 });
  assert.equal(snapStart({ ...d, start: 0 }), 0.1);
  assert.equal(snapStart({ ...d, start: 10.2 }), 10.1, "the nearest beat (every 0.5 s from 0.1)");
  assert.equal(snapStart({ ...d, start: 10.2, nudge: 1 }), 10.6);
  assert.equal(snapStart({ ...d, start: 10.2, nudge: -2 }), 9.1);
  assert.equal(snapStart({ ...d, start: 0, nudge: -4 }), 0.1, "never before the first beat");
  assert.ok(snapStart({ ...d, start: 999 }) <= 59.6, "never past the end");
  assert.equal(snapStart({ ...d, start: 0, tempoMultiplier: 0.5 }), 0.1);
  assert.equal(snapStart({ ...d, start: 1.0, tempoMultiplier: 0.5 }), 1.1, "the grid follows the corrected tempo (1 s beats)");
});

test("the plan: the master plays as is, the other deck is matched to it", () => {
  const a = deck(120, { k: key(9) });
  const b = deck(100, { k: key(11), duration: 200 });
  const plan = planMix({ decks: { a, b }, master: "a" });
  assert.equal(plan.master, "a");
  assert.equal(plan.tempo, 120);
  assert.equal(plan.decks.a.ratio, 1);
  assert.equal(plan.decks.a.shift, 0);
  assert.ok(Math.abs(plan.decks.b.ratio - 1.2) < 1e-6);
  assert.equal(plan.decks.b.tempoChange, 20);
  assert.equal(plan.decks.b.shift, -2, "B minor moves down to A minor");
  assert.deepEqual(plan.decks.a.kept, ["vocals", "drums", "bass", "other"]);
  // Runs until the shorter deck ends: A has 179.9 s; B has 199.9 s / 1.2 = 166.6 s.
  assert.ok(Math.abs(plan.seconds - (200 - 0.1) / 1.2) < 0.01);
  assert.ok(plan.fadeOut > 0 && plan.fadeOut <= plan.seconds / 4);
  assert.equal(describeChange(plan.decks.a), "Master · plays as is");
  assert.equal(describeChange(plan.decks.b), "+20.0% · −2 st");

  const swapped = planMix({ decks: { a, b }, master: "b" });
  assert.equal(swapped.tempo, 100);
  assert.equal(swapped.decks.b.ratio, 1);
  assert.ok(Math.abs(swapped.decks.a.ratio - 100 / 120) < 1e-6);
  assert.equal(swapped.decks.a.shift, 2);

  const unlocked = planMix({ decks: { a, b }, master: "a", keyLock: false });
  assert.equal(unlocked.decks.b.shift, 0, "key match off leaves the key alone");
});

test("the plan refuses what can't play, with a message the page can show", () => {
  assert.throws(() => planMix({ decks: {}, master: "a" }), /master deck/);
  const muted = deck(120, {}, { stems: Object.fromEntries(["vocals", "drums", "bass", "other"].map((s) => [s, { on: false, gain: 0 }])) });
  assert.throws(() => planMix({ decks: { a: muted }, master: "a" }), /at least one stem/);
  assert.throws(() => planMix({ decks: { a: { ...deck(120, { duration: 20 }), start: 19 } }, master: "a" }), /four seconds/);
  // A single deck is a remix of one song: fine.
  assert.equal(planMix({ decks: { a: deck(120) }, master: "a" }).decks.b, undefined);
});

test("only kept stems reach the graph, at their fader gains, and drums keep their pitch", () => {
  const a = deck(120, { k: key(9) }, { stems: { vocals: { on: true, gain: 0 }, drums: { on: false, gain: 0 }, bass: { on: false, gain: 0 }, other: { on: false, gain: 0 } } });
  const b = deck(100, { k: key(11) }, { stems: { vocals: { on: false, gain: 0 }, drums: { on: true, gain: -6 }, bass: { on: true, gain: 3 }, other: { on: false, gain: 0 } } });
  const plan = planMix({ decks: { a, b }, master: "a" });
  const graph = mixGraph(plan, { a, b }, (d, s) => `/stems/${d}/${s}.wav`);
  assert.deepEqual(graph.inputs, ["/stems/a/vocals.wav", "/stems/b/drums.wav", "/stems/b/bass.wav"]);
  assert.match(graph.filter, /amix=inputs=3:normalize=0/);
  assert.match(graph.filter, /\[premaster\]$/);

  const [vocals, drums, bass] = graph.filter.split(";");
  assert.doesNotMatch(vocals, /rubberband/, "the master deck isn't stretched or shifted");
  assert.match(vocals, /volume=1\b/);
  assert.match(drums, /rubberband=tempo=1\.2:pitch=1:/, "drums are stretched, never pitched");
  assert.match(drums, /detector=percussive/);
  assert.match(drums, /volume=0\.50119/);
  const ratio = 2 ** (-2 / 12);
  assert.match(bass, new RegExp(`rubberband=tempo=1\\.2:pitch=${ratio.toFixed(6).replace(/0+$/, "")}`), "bass moves to the master's key, as a pitch ratio");
  assert.match(bass, /volume=1\.41254/);
  assert.doesNotMatch(bass, /highpass/, "the bass stem keeps its lows");
  assert.match(drums, /highpass=f=30/);
  assert.match(drums, /equalizer=f=3000:t=q:w=1:g=-3/, "a pocket for the vocal while one is on");
  assert.doesNotMatch(vocals, /equalizer/);
});

test("each stem chain trims in source time so the stretched result fills the mix", () => {
  const chain = stemChain("other", { ratio: 1.25, shift: 0, start: 4 }, 0, { vocalsOn: false, seconds: 60 });
  assert.match(chain, /^atrim=start=4:duration=75\.5,asetpts=PTS-STARTPTS,rubberband=tempo=1\.25:pitch=1:/);
  assert.match(chain, /atrim=duration=60,asetpts=PTS-STARTPTS$/);
  assert.doesNotMatch(chain, /equalizer/);
});

test("cleanDeck keeps known fields in range and drops the rest", () => {
  const d = cleanDeck({ trackId: "abc", start: -4, nudge: 999, tempoMultiplier: 3, bpmOverride: "500", stems: { vocals: { on: true, gain: 40 }, drums: { on: "yes" } }, junk: 1 });
  assert.equal(d.trackId, "abc");
  assert.equal(d.start, 0);
  assert.equal(d.nudge, 64);
  assert.equal(d.tempoMultiplier, 1);
  assert.equal(d.bpmOverride, 260);
  assert.deepEqual(d.stems.vocals, { on: true, gain: 6 });
  assert.deepEqual(d.stems.drums, { on: false, gain: 0 });
  assert.deepEqual(d.stems.other, { on: false, gain: 0 });
  assert.equal(d.junk, undefined);
  assert.equal(cleanDeck({ bpmOverride: "" }).bpmOverride, null);
  assert.ok(Object.values(defaultDeck().stems).every((s) => s.on && s.gain === 0));
});
