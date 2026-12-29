// Notes from Basic Pitch: storing them, folding them into the analysis, and
// what the generator takes from them. The model itself runs only when
// SAMPLE_FORGE_MODEL_TEST=1 is set (about a minute on the CPU); the other
// tests use tests/fixtures/notes-synth.json, the model's notes for
// synthNotesSong(), made by tests/fixtures/make-notes.mjs.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { analyzeAudio } from "../lib/engine/analysis.js";
import { chordAtBeat } from "../lib/engine/chords.js";
import { forgeSample } from "../lib/engine/forge.js";
import { MAX_NOTES, NOTES_VERSION, cleanNotes, clearNote, compactNotes, lowNote, withNotes } from "../lib/engine/notes.js";
import { MODEL_RATE, runBasicPitch, toModelRate } from "../lib/engine/pitch.js";
import { NOTES_SONG, loadBasicPitch, synthNotesSong } from "./helpers.js";

const fixture = JSON.parse(await readFile(new URL("./fixtures/notes-synth.json", import.meta.url), "utf8")).notes;
const song = synthNotesSong();
const analysis = analyzeAudio(song.samples, song.sampleRate);
const beat = 60 / song.bpm;
// The beat in the analysis's grid where the song's beat b starts.
const gridBeat = (b) => Math.round((song.offset + b * beat - analysis.beatOffset) / (60 / analysis.tempo));

test("the analysis reads the synthetic song's grid", () => {
  assert.ok(Math.abs(analysis.tempo - song.bpm) < 1, `tempo ${analysis.tempo}`);
  assert.equal(gridBeat(1) - gridBeat(0), 1);
});

test("compactNotes stores notes sorted, rounded and capped, and cleanNotes keeps them", () => {
  const raw = [
    { startTimeSeconds: 1.2344, durationSeconds: 0.5, pitchMidi: 64, amplitude: 0.42 },
    { startTimeSeconds: 0.1, durationSeconds: 0.25, pitchMidi: 60, amplitude: 0.9 },
    { startTimeSeconds: 0.5, durationSeconds: 0, pitchMidi: 62, amplitude: 0.5 },
    { startTimeSeconds: 0.6, durationSeconds: 0.2, pitchMidi: 130, amplitude: 0.5 }
  ];
  const notes = compactNotes(raw, 4);
  assert.deepEqual(notes, { v: NOTES_VERSION, to: 4, items: [[100, 250, 60, 90], [1234, 500, 64, 42]] });
  assert.deepEqual(cleanNotes(notes), notes);
  assert.deepEqual(cleanNotes(fixture), fixture);

  const many = Array.from({ length: MAX_NOTES + 10 }, (_, i) => ({ startTimeSeconds: i / 100, durationSeconds: 0.1, pitchMidi: 60, amplitude: i < 10 ? 0.01 : 0.5 }));
  const capped = compactNotes(many, 300);
  assert.equal(capped.items.length, MAX_NOTES);
  assert.ok(capped.items.every(([, , , amp]) => amp === 50), "the quietest go first");
});

test("cleanNotes refuses what is not notes", () => {
  const ok = { v: NOTES_VERSION, to: 10, items: [[0, 100, 60, 50]] };
  assert.ok(cleanNotes(ok));
  for (const bad of [
    null,
    { ...ok, v: 99 },
    { ...ok, to: -1 },
    { ...ok, to: 10_000 },
    { ...ok, items: "x" },
    { ...ok, items: [[0, 100, 60]] },
    { ...ok, items: [[0, 100, 60.5, 50]] },
    { ...ok, items: [[0, 100, 12, 50]] },
    { ...ok, items: [[0, 0, 60, 50]] },
    { ...ok, items: [[0, 100, 60, 101]] },
    { ...ok, items: [[500, 100, 60, 50], [100, 100, 60, 50]] },
    { ...ok, items: Array.from({ length: MAX_NOTES + 1 }, () => [0, 100, 60, 50]) }
  ]) {
    assert.equal(cleanNotes(bad), null, JSON.stringify(bad)?.slice(0, 80));
  }
});

test("withNotes folds the notes into the beat chroma, bass and chords", () => {
  assert.equal(withNotes(analysis, null), analysis);
  const folded = withNotes(analysis, fixture);
  assert.equal(withNotes(analysis, fixture), folded, "the fold is kept for the same analysis and notes");
  assert.equal(folded.beatChroma.length, analysis.beatChroma.length);
  assert.equal(folded.notes, fixture);

  let bassRight = 0;
  let chordsRight = 0;
  song.truth.forEach(({ root, quality }, b) => {
    const g = gridBeat(b);
    if (parseInt(folded.beatBass[g], 16) === root) bassRight++;
    const chord = chordAtBeat(folded.chords, g);
    if (chord?.root === root && (chord.quality === quality || chord.quality.startsWith(quality === "min" ? "m" : "maj"))) chordsRight++;
  });
  assert.equal(bassRight, song.truth.length, "the bass is the lowest held note on every chord beat");
  assert.ok(chordsRight >= 0.8 * song.truth.length, `${chordsRight}/${song.truth.length} chord beats read`);
});

test("notes below C3 set the bass but leave the chroma, chords and tonality to the audio", () => {
  const bassOnly = { ...fixture, items: fixture.items.filter(([, , midi]) => midi < 48) };
  assert.ok(bassOnly.items.length >= 8);
  const folded = withNotes(analysis, bassOnly);
  assert.deepEqual(folded.beatChroma, analysis.beatChroma);
  assert.deepEqual(folded.tonality, analysis.tonality);
  song.truth.forEach(({ root }, b) => assert.equal(parseInt(folded.beatBass[gridBeat(b)], 16), root, `bass on beat ${b}`));
});

test("clearNote gives a melody note its MIDI pitch, a chord none, and defers past the notes", () => {
  const folded = withNotes(analysis, fixture);
  song.melody.forEach((midi, i) => {
    const t = song.offset + (song.melodyFrom + i) * beat;
    assert.equal(clearNote(folded, t, 0.3), midi, `melody beat ${i}`);
  });
  // A minor triad over its bass is a chord.
  for (let b = 0; b < 4; b++) assert.equal(clearNote(folded, song.offset + b * beat, 0.3), null, `chord beat ${b}`);
  assert.equal(clearNote(folded, fixture.to + 1, 0.3), undefined);
  // Only a bass note sounding: the notes say nothing about a line there.
  const bassOnly = withNotes(analysis, { ...fixture, items: fixture.items.filter(([, , midi]) => midi < 48) });
  assert.equal(clearNote(bassOnly, song.offset, 0.3), undefined);
  assert.equal(lowNote(bassOnly, song.offset, 0.3), 45);
  assert.equal(clearNote(analysis, 1, 0.3), undefined, "no notes, no answer");
});

test("Flip takes the melody's real notes when Basic Pitch has read them", () => {
  const ref = { id: "r1", name: "synth", analysis };
  const melody = { start: song.offset + song.melodyFrom * beat - 0.02, end: song.offset + (song.melodyFrom + NOTES_SONG.melody.length) * beat };
  const design = { style: "source", layers: [{ technique: "flip", ref: "r1", section: melody }] };
  const withRead = forgeSample([{ ...ref, notes: fixture }], { seed: 7, design, locks: { layers: true } });
  const again = forgeSample([{ ...ref, notes: fixture }], { seed: 7, design, locks: { layers: true } });
  assert.deepEqual(withRead, again, "the same notes give the same recipe");

  const slices = withRead.layers[0].slices;
  assert.ok(slices.length >= 4, `${slices.length} flip slices`);
  assert.ok(slices.every((s) => NOTES_SONG.melody.includes(s.note)), `notes ${slices.map((s) => s.note)}`);
  // A hit that is only a bass note is no use to Flip, whose band starts at 400 Hz.
  const bassy = { ...fixture, items: fixture.items.map((n) => (n[2] === 69 ? [n[0], n[1], 33, n[3]] : n)) };
  const fromBassy = forgeSample([{ ...ref, notes: bassy }], { seed: 7, design, locks: { layers: true } }).layers[0].slices;
  assert.ok(fromBassy.every((s) => s.note >= 55), `notes ${fromBassy.map((s) => s.note)}`);
  // Without notes the chroma names only the pitch class, in the octave above middle C.
  const fromChroma = forgeSample([ref], { seed: 7, design, locks: { layers: true } }).layers[0].slices;
  assert.ok(fromChroma.every((s) => s.note === null || (s.note >= 60 && s.note < 72)));
});

const modelTest = process.env.SAMPLE_FORGE_MODEL_TEST === "1";
const webAudio = modelTest ? await import("node-web-audio-api").catch(() => null) : null;
test(
  "Basic Pitch reads a 48 kHz render of the song once it is resampled",
  { skip: !modelTest ? "set SAMPLE_FORGE_MODEL_TEST=1 to run the model (about a minute)" : !webAudio && "node-web-audio-api is not installed", timeout: 600_000 },
  async () => {
    const hi = synthNotesSong({ sampleRate: 48000 });
    const ctx = new webAudio.OfflineAudioContext(1, hi.samples.length, 48000);
    const buffer = ctx.createBuffer(1, hi.samples.length, 48000);
    buffer.copyToChannel(hi.samples, 0);
    const samples = await toModelRate(buffer, webAudio.OfflineAudioContext);
    assert.equal(samples.length, Math.ceil(buffer.duration * MODEL_RATE));
    const notes = compactNotes(await runBasicPitch(await loadBasicPitch(), samples), buffer.duration);
    const folded = withNotes(analysis, notes);
    song.melody.forEach((midi, i) => assert.equal(clearNote(folded, song.offset + (song.melodyFrom + i) * beat, 0.3), midi, `melody beat ${i}`));
  }
);
