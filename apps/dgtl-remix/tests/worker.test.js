// The real Python worker: Demucs separates a short synthetic track into four
// stems. Slow (it loads torch, and downloads the 80 MB model the first time)
// and needs the venv, so it runs only on request:
//
//   npm run test:worker        (DGTL_REMIX_DEMUCS=1)

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { decodeWav, encodeWav } from "../lib/engine/wav.js";
import { synthTrack } from "./helpers.js";

const wanted = process.env.DGTL_REMIX_DEMUCS === "1";

test("Demucs splits a track into vocals, drums, bass and other", { skip: wanted ? false : "set DGTL_REMIX_DEMUCS=1 (npm run test:worker)", timeout: 15 * 60_000 }, async () => {
  // Never the owner's library: a scratch data folder, and a shared model cache
  // so the 80 MB model is downloaded once, not on every run.
  process.env.DGTL_REMIX_DATA_DIR = await mkdtemp(path.join(os.tmpdir(), "dgtl-remix-worker-data-"));
  process.env.DGTL_REMIX_MODEL_DIR ||= path.join(os.homedir(), ".cache", "dgtl-remix-test-models");
  const { pythonPath } = await import("../lib/paths.js");
  assert.ok(pythonPath(), "the worker isn't set up: npm run setup");
  const { runWorker } = await import("../lib/tools.js");
  const dir = await mkdtemp(path.join(os.tmpdir(), "dgtl-remix-worker-"));
  try {
    const audio = synthTrack({ bpm: 110, key: "A min", seconds: 10 });
    const source = path.join(dir, "source.wav");
    await writeFile(source, encodeWav([audio.left, audio.right], audio.sampleRate, 16));
    const progress = [];
    const out = path.join(dir, "stems");
    const result = await runWorker(["separate", source, out], { onProgress: (p) => progress.push(p.progress) });
    assert.equal(result.done, true);
    assert.equal(result.samplerate, 44100);
    assert.ok(progress.length >= 2 && progress.at(-1) === 1, "it reports progress to the end");
    for (const stem of ["vocals", "drums", "bass", "other"]) {
      const file = path.join(out, `${stem}.wav`);
      assert.ok(existsSync(file), stem);
      const { channels, sampleRate } = decodeWav(new Uint8Array(await (await import("node:fs/promises")).readFile(file)));
      assert.equal(sampleRate, 44100);
      assert.equal(channels.length, 2);
      assert.ok(Math.abs(channels[0].length / 44100 - 10) < 0.05);
    }
    // Synthetic drums (noise bursts on the beat) should land mostly in the drums stem.
    const energy = async (stem) => {
      const { channels } = decodeWav(new Uint8Array(await (await import("node:fs/promises")).readFile(path.join(out, `${stem}.wav`))));
      let s = 0;
      for (const v of channels[0]) s += v * v;
      return s;
    };
    assert.ok((await energy("drums")) > (await energy("vocals")), "the kicks are drums, not vocals");
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(process.env.DGTL_REMIX_DATA_DIR, { recursive: true, force: true });
  }
});
