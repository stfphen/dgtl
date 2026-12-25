// The copy given to other people (native/build-dmg.sh): no YouTube links, and only
// the tools inside the bundle.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

process.env.DGTL_REMIX_PORTABLE = "1";
process.env.DGTL_REMIX_PORT = "18796";
process.env.DGTL_REMIX_DATA_DIR = path.join(os.tmpdir(), `dgtl-remix-portable-${process.pid}`);
process.env.DGTL_REMIX_FFMPEG = "/nowhere/ffmpeg";
process.env.DGTL_REMIX_PYTHON = "/nowhere/python";
const { handler, sessionCookieForTests } = await import("../server/server.mjs");
const { ffmpegPath, pythonPath } = await import("../lib/paths.js");
const { ffmpeg, python } = await import("../lib/tools.js");

const PORT = Number(process.env.DGTL_REMIX_PORT);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const server = http.createServer(handler);
await new Promise((done) => server.listen(PORT, "127.0.0.1", done));
test.after(() => server.close());

const call = (method, url, body) =>
  new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port: PORT, method, path: url, headers: { host: `127.0.0.1:${PORT}`, cookie: sessionCookieForTests(), "content-type": "application/json" } },
      (res) => {
        let text = "";
        res.on("data", (c) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode, text }));
      }
    );
    req.on("error", reject);
    req.end(body);
  });

test("the portable copy refuses links and yt-dlp updates, and tells the page", async () => {
  for (const [url, body] of [["/api/tracks/link", '{"url":"https://youtu.be/dQw4w9WgXcQ"}'], ["/api/tools/yt-dlp", "{}"]]) {
    const refused = await call("POST", url, body);
    assert.equal(refused.status, 403, url);
    assert.match(refused.text, /links_not_included/);
  }
  assert.match((await call("GET", "/")).text, /<html data-portable /);
});

test("the portable copy never falls back to this Mac's ffmpeg or Python", () => {
  assert.equal(ffmpegPath(), null);
  assert.equal(pythonPath(), null);
  assert.throws(ffmpeg, /fresh copy/);
  assert.throws(python, /fresh copy/);
});

test("the lock leaves yt-dlp out and matches requirements.txt", async () => {
  const lock = await readFile(path.join(root, "native/worker-lock.txt"), "utf8");
  assert.doesNotMatch(lock, /^yt[-_]dlp==/m);
  for (const line of (await readFile(path.join(root, "requirements.txt"), "utf8")).split("\n")) {
    if (/^[a-z]/.test(line) && !line.startsWith("yt-dlp")) assert.ok(lock.includes(`\n${line} --hash=`), line);
  }
});
