// Regenerates tests/fixtures/notes-synth.json: Basic Pitch's notes for
// synthNotesSong(), from the model on the CPU in Node (a few minutes).
//
//   node tests/fixtures/make-notes.mjs          write the fixture
//   node tests/fixtures/make-notes.mjs --check  also run Basic Pitch's own
//     evaluateModel and confirm our windowing decodes the same notes

import { writeFile } from "node:fs/promises";
import { DECODE, runBasicPitch } from "../../lib/engine/pitch.js";
import { compactNotes } from "../../lib/engine/notes.js";
import { loadBasicPitch, synthNotesSong } from "../helpers.js";

const song = synthNotesSong();
const bp = await loadBasicPitch();
let t = Date.now();
const raw = await runBasicPitch(bp, song.samples);
console.log(`ours: ${raw.length} notes in ${((Date.now() - t) / 1000).toFixed(1)} s`);
const notes = compactNotes(raw, song.samples.length / song.sampleRate);

if (process.argv.includes("--check")) {
  t = Date.now();
  const frames = [];
  const onsets = [];
  await new bp.BasicPitch(bp.model).evaluateModel(song.samples, (f, o) => {
    frames.push(...f);
    onsets.push(...o);
  }, () => {});
  const theirs = compactNotes(bp.decode.noteFramesToTime(bp.decode.outputToNotesPoly(frames, onsets, DECODE.onset, DECODE.frame, DECODE.minFrames)), song.samples.length / song.sampleRate);
  const same = JSON.stringify(theirs.items) === JSON.stringify(notes.items);
  console.log(`theirs: ${theirs.items.length} notes in ${((Date.now() - t) / 1000).toFixed(1)} s; identical: ${same}`);
  if (!same) process.exitCode = 1;
}

const url = new URL("notes-synth.json", import.meta.url);
await writeFile(url, JSON.stringify({ about: "Basic Pitch notes for tests/helpers.js synthNotesSong() at its defaults; regenerate with node tests/fixtures/make-notes.mjs", notes }) + "\n");
console.log(`wrote ${url.pathname}: ${notes.items.length} notes over ${notes.to} s`);
