// Analysis v2 (beat chroma, chords, downbeat, tonality, segments) and the
// promise that v1's fields never move: old samples are rendered from them.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { analyzeAudio } from "../lib/engine/analysis.js";
import {
  CHORD_QUALITIES,
  bassChar,
  chordAtBeat,
  decodeChroma,
  encodeChroma,
  findBarOffset,
  keyFromChroma,
  recognizeChords,
  sectionHarmony,
  sumChroma
} from "../lib/engine/chords.js";
import { downmix } from "../lib/engine/dsp.js";
import { synthSong, synthTrack } from "./helpers.js";

const V1_FIELDS = ["duration", "analyzedSeconds", "tempo", "tempoConfidence", "beatOffset", "key", "brightness", "loudness", "hop", "energy", "flux", "onsets", "peaks"];
const fixture = JSON.parse(readFileSync(new URL("./fixtures/analysis-v1.json", import.meta.url), "utf8"));

test("v1's fields come out exactly as v1 computed them", () => {
  for (const t of [{ bpm: 100, offset: 0.2, key: "A min" }, { bpm: 128, offset: 0.05, key: "C maj" }]) {
    const audio = synthTrack({ ...t, seconds: 12 });
    const mono = downmix([audio.left, audio.right], audio.sampleRate);
    const a = analyzeAudio(mono.samples, mono.sampleRate);
    const want = fixture[`${t.bpm}-${t.key}`];
    for (const field of V1_FIELDS) assert.deepEqual(a[field], want[field], `${t.bpm}-${t.key}: ${field}`);
  }
});

// ---------------------------------------------------------------------------
// v2: chords, downbeat, tonality, sections
// ---------------------------------------------------------------------------

const AXIS = [[0, "maj"], [7, "maj"], [9, "min"], [5, "maj"]]; // C G Am F
const LIFT = [[5, "maj"], [7, "maj"], [4, "min"], [9, "min"]]; // F G Em Am
const song = synthSong({
  bpm: 100,
  pickup: 1,
  sections: [
    { bars: 8, chords: AXIS, level: 0.45 },
    { bars: 8, chords: LIFT, level: 1, bright: true },
    { bars: 8, chords: AXIS, level: 0.45 }
  ]
});
const v2 = analyzeAudio(song.samples, song.sampleRate);

test("analysis v2 reads the chords of a I–V–vi–IV song beat by beat", () => {
  assert.equal(v2.version, 2);
  assert.ok(Math.abs(v2.tempo - 100) < 1.5, `tempo ${v2.tempo}`);
  assert.equal(v2.beatChroma.length, v2.beatBass.length);
  let right = 0;
  let total = 0;
  for (let b = 0; b < Math.min(song.truth.length, v2.beatChroma.length); b++) {
    total++;
    const got = chordAtBeat(v2.chords, b);
    if (got && got.root === song.truth[b].root && got.quality === song.truth[b].quality) right++;
  }
  assert.ok(right / total >= 0.9, `${right} of ${total} beats right`); // the plan's bar is 80%; this song reads 100%
  for (const [start, beats, root, quality, conf] of v2.chords) {
    assert.ok(start >= 0 && beats >= 1 && root >= 0 && root < 12 && CHORD_QUALITIES.includes(quality) && conf >= 0 && conf <= 1);
  }
});

test("analysis v2 finds the downbeat after a pickup, the key and the sections", () => {
  assert.equal(v2.barOffset, 1, `bar offset ${v2.barOffset}`);
  assert.equal(v2.tonality.label, "C maj");
  // The lift starts on the same F chord the verse ends on: only the loudness
  // marks the edge, and the edges land on it exactly.
  assert.deepEqual(v2.segments.map((g) => g.startBeat), [0, ...song.boundaries.slice(1)]);
  assert.deepEqual(v2.segments.map((g) => g.label), ["A", "B", "A"]);
  assert.deepEqual(v2.segments.map((g) => g.energy), ["low", "high", "low"]);
  for (const g of v2.segments) assert.ok(g.end > g.start);
});

test("a section of a reference has its own beats, bars, key and chords", () => {
  const b = v2.segments[1];
  const section = sectionHarmony(v2, { start: b.start, end: b.end });
  assert.equal(section.firstBeat, b.startBeat);
  assert.equal(section.bars, 8);
  assert.equal(section.barOffset, 0);
  assert.equal(section.chords[0][0], 0, "chords are counted from the section's start");
  const roots = new Set(section.chords.map((c) => c[2]));
  for (const r of [5, 7, 4, 9]) assert.ok(roots.has(r), `F G Em Am in the lift: ${[...roots]}`);
  assert.equal(section.key.label, "C maj"); // F G Em Am: C major's notes
  // A v1 analysis has no beat chroma: the section falls back to the track key.
  const v1 = fixture["100-A min"];
  assert.deepEqual(sectionHarmony(v1, { start: 2, end: 8 }).key, v1.key);
});

test("chord recognition and the downbeat from clean beat chroma", () => {
  const beats = [];
  const truth = [[0, "maj"], [5, "maj"], [9, "min"], [7, "7"]];
  for (const [root, quality] of truth) {
    const c = new Array(12).fill(0);
    for (const iv of { maj: [0, 4, 7], min: [0, 3, 7], 7: [0, 4, 7, 10] }[quality]) c[(root + iv) % 12] = 1;
    for (let k = 0; k < 4; k++) beats.push(encodeChroma(c));
  }
  const bass = truth.map(([root]) => bassChar(root).repeat(4)).join("");
  const chords = recognizeChords(["000000000000", "000000000000", ...beats], "--" + bass);
  assert.deepEqual(chords.map((c) => c.slice(0, 4)), [[2, 4, 0, "maj"], [6, 4, 5, "maj"], [10, 4, 9, "min"], [14, 4, 7, "7"]]);
  assert.equal(findBarOffset(chords, 18).barOffset, 2);
  assert.equal(decodeChroma(encodeChroma([0, 0.5, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]))[2], 1);
  assert.equal(encodeChroma(new Array(12).fill(0)), "000000000000");
  assert.equal(keyFromChroma(sumChroma(beats)).label, "C maj");
});

test("analysis v2 of silence is finite and empty", () => {
  const a = analyzeAudio(new Float32Array(22050 * 6), 22050);
  assert.deepEqual(a.chords, []);
  assert.ok(Number.isInteger(a.barOffset));
  assert.ok(a.segments.length <= 1);
  assert.ok(Number.isFinite(a.tonality.confidence));
});

test("the library keeps v2's fields, typed and capped, and leaves v1 analyses as they were", async () => {
  process.env.SAMPLE_FORGE_DATA_DIR = await mkdtemp(path.join(os.tmpdir(), "sf-analysis-"));
  const { cleanAnalysis } = await import("../lib/library.js");
  const kept = cleanAnalysis(JSON.parse(JSON.stringify(v2)));
  for (const field of ["beatChroma", "beatBass", "chords", "barOffset", "barConfidence", "tonality", "segments"]) assert.deepEqual(kept[field], v2[field], field);
  const junk = cleanAnalysis({
    ...v2,
    beatChroma: ["12345678901x", "123", 5, ...new Array(3000).fill("900000000000")],
    beatBass: "zz;" + "0".repeat(3000),
    chords: [[0, 4, 0, "maj", 0.9], [4, 4, 0, "evil", 1], "x", [-5, 0, 40, "min", 7]],
    barOffset: 9,
    segments: [{ startBeat: 0, endBeat: 4, start: 0, end: 2, label: "<b>", energy: "max" }, null]
  });
  assert.equal(junk.beatChroma.length, 2000);
  assert.deepEqual(junk.beatChroma.slice(0, 3), ["000000000000", "000000000000", "000000000000"]);
  assert.equal(junk.beatBass.length, 2000);
  assert.ok(junk.beatBass.startsWith("---"));
  assert.deepEqual(junk.chords, [[0, 4, 0, "maj", 0.9], [0, 1, 11, "min", 1]]);
  assert.equal(junk.barOffset, 3);
  assert.deepEqual(junk.segments, [{ startBeat: 0, endBeat: 4, start: 0, end: 2, label: "A", energy: "mid" }]);
  const v1 = cleanAnalysis(fixture["100-A min"]);
  assert.equal(v1.beatChroma, undefined);
  assert.deepEqual(v1.key, fixture["100-A min"].key);
});
