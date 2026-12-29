// The Mac app's build and window: the names, ports and Info.plist keys the
// build script writes and the window reads, kept in step. Text checks: the
// window itself is Swift, built and tried by hand (npm run build:app).

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFile(path.join(ROOT, file), "utf8");

test("the build writes the keys the window reads, under DGTL Remix's own bundle id", async () => {
  const build = await read("native/build-app.sh");
  const swift = await read("native/DGTLRemixApp.swift");
  assert.match(build, /<key>CFBundleIdentifier<\/key><string>io\.dgtl\.remix<\/string>/);
  assert.match(build, /APP="\$ROOT\/DGTL Remix\.app"/);
  assert.match(build, /-o "\$APP\/Contents\/MacOS\/DGTLRemix"/);
  for (const key of ["RXAppRoot", "RXNodePath", "RXPythonPath", "RXFfmpegPath"]) {
    assert.match(build, new RegExp(`<key>${key}</key>`), `build writes ${key}`);
    assert.match(swift, new RegExp(`"${key}"`), `window reads ${key}`);
  }
  assert.doesNotMatch(build + swift, /sample-forge|SampleForge|Sample Forge\.app|SFAppRoot|SAMPLE_FORGE/, "nothing still points at Sample Forge");
  assert.doesNotMatch(build, /CFBundleDocumentTypes/, "DGTL Remix doesn't register to open files");
  assert.doesNotMatch(build, /\|\s*grep -q/, "under pipefail a piped grep -q kills the writer with SIGPIPE");
});

test("the window and the server agree on the port, the health string and the folders", async () => {
  const swift = await read("native/DGTLRemixApp.swift");
  const server = await read("server/server.mjs");
  const paths = await read("lib/paths.js");
  assert.match(swift, /\?\? "8803"/);
  assert.match(server, /DGTL_REMIX_PORT \|\| 8803/);
  // Slate holds 8797 and 8798, DGTL Studio 8799 and DGTL Foundry 8801; this app and its dev
  // server stay off all four.
  assert.match(await read("package.json"), /DGTL_REMIX_PORT=8804 /);
  assert.match(await read("start.command"), /DGTL_REMIX_PORT:-8803\}/);
  assert.match(swift, /== "dgtl-remix"/);
  assert.match(server, /res\.end\("dgtl-remix"\)/);
  assert.match(swift, /\.dgtl-remix/);
  assert.match(paths, /"\.dgtl-remix"/);
  assert.match(swift, /Music\/DGTL Remix/);
  assert.match(paths, /"Music", "DGTL Remix"/);
  assert.match(swift, /DGTL_REMIX_EXIT_ON_STDIN_CLOSE/);
  assert.match(server, /DGTL_REMIX_EXIT_ON_STDIN_CLOSE/);
});

test("the worker setup picks Python 3.12 or 3.11 by name, never a newer one torch can't install on", async () => {
  const setup = await read("native/setup-worker.sh");
  assert.match(setup, /for name in python3\.12 python3\.11; do/);
  assert.doesNotMatch(setup, /python3(\s|"|$)/m, "never a bare python3, which may be 3.13+");
  const requirements = await read("requirements.txt");
  for (const pin of ["torch==2.2.2", "torchaudio==2.2.2", "demucs==4.0.1", "numpy==1.26.4", "soundfile==", "yt-dlp=="]) {
    assert.ok(requirements.includes(pin), `requirements pin ${pin}`);
  }
});
