// The local server: its guards, the reference store, samples and exports.
// Runs a real server on a free port with a throwaway library and exports folder.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { analyzeAudio } from "../lib/engine/analysis.js";
import { downmix } from "../lib/engine/dsp.js";
import { makeRecipe } from "../lib/engine/recipe.js";
import { encodeWav } from "../lib/engine/wav.js";
import { synthTrack } from "./helpers.js";

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

const PORT = await freePort();
const ROOT = await mkdtemp(path.join(os.tmpdir(), "sample-forge-test-"));
process.env.SAMPLE_FORGE_PORT = String(PORT);
process.env.SAMPLE_FORGE_DATA_DIR = path.join(ROOT, "library");
process.env.SAMPLE_FORGE_EXPORT_DIR = path.join(ROOT, "exports");
const { handler, refuse, sessionCookieForTests, cookieName } = await import("../server/server.mjs");

const server = http.createServer(handler);
await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));
test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await rm(ROOT, { recursive: true, force: true });
});

const COOKIE = sessionCookieForTests();

/** A raw request, so Host, Origin and Cookie are exactly what the test says. */
function call(method, url, { headers = {}, body, cookie = true } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port: PORT, method, path: url, headers: { host: `127.0.0.1:${PORT}`, ...(cookie ? { cookie: COOKIE } : {}), ...headers } },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const raw = Buffer.concat(chunks);
          let json = null;
          if (String(res.headers["content-type"] || "").startsWith("application/json")) json = JSON.parse(raw.toString("utf8"));
          resolve({ status: res.statusCode, headers: res.headers, raw, json });
        });
      }
    );
    req.on("error", reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

const sendJson = (method, url, value) => call(method, url, { headers: { "content-type": "application/json" }, body: JSON.stringify(value) });

const upload = (bytes, name) =>
  call("POST", "/api/references", { headers: { "content-type": "application/octet-stream", "x-filename": encodeURIComponent(name) }, body: Buffer.from(bytes) });

function track(bpm, key, seconds = 4) {
  const audio = synthTrack({ bpm, key, seconds });
  const mono = downmix([audio.left, audio.right], audio.sampleRate);
  return { wav: encodeWav([audio.left, audio.right], audio.sampleRate, 16), analysis: analyzeAudio(mono.samples, mono.sampleRate) };
}

// ---------------------------------------------------------------------------
// Guards
// ---------------------------------------------------------------------------

test("refuse() checks host, origin and the session cookie", () => {
  const req = (headers, url = "/api/state") => ({ headers, url });
  const host = `127.0.0.1:${PORT}`;
  const cookie = `${cookieName(PORT)}=secret`;
  assert.equal(refuse(req({ host, cookie }), PORT, "secret"), null);
  assert.equal(refuse(req({ host: `localhost:${PORT}`, cookie }), PORT, "secret"), null);
  assert.equal(refuse(req({ host: "evil.example", cookie }), PORT, "secret")[0], 421);
  assert.equal(refuse(req({ host: `127.0.0.1:${PORT + 1}`, cookie }), PORT, "secret")[0], 421);
  assert.equal(refuse(req({ host, cookie, origin: "http://evil.example" }), PORT, "secret")[0], 403);
  assert.equal(refuse(req({ host, cookie, origin: "null" }), PORT, "secret")[0], 403);
  assert.equal(refuse(req({ host, cookie: `${cookieName(PORT)}=wrong` }), PORT, "secret")[0], 401);
  assert.equal(refuse(req({ host, cookie: `${cookieName(PORT + 1)}=secret` }), PORT, "secret")[0], 401);
  assert.equal(refuse(req({ host }), PORT, "secret")[0], 401);
  assert.equal(refuse(req({ host }, "/"), PORT, "secret"), null, "the page itself needs no cookie");
  assert.equal(refuse(req({ host, origin: `http://localhost:${PORT}` }, "/app.js"), PORT, "secret"), null);
});

test("the page sets the session cookie and a strict CSP; the API refuses without it", async () => {
  const page = await call("GET", "/", { cookie: false });
  assert.equal(page.status, 200);
  assert.match(String(page.headers["set-cookie"]), new RegExp(`^${cookieName(PORT)}=[0-9a-f]{48}; HttpOnly; SameSite=Strict`));
  assert.match(page.headers["content-security-policy"], /default-src 'self'/);
  assert.match(page.headers["content-security-policy"], /media-src 'self' blob:/);
  assert.equal((await call("GET", "/healthz", { cookie: false })).raw.toString(), "sample-forge");
  assert.equal((await call("GET", "/api/state", { cookie: false })).status, 401);
  assert.equal((await call("GET", "/api/state", { headers: { origin: "https://evil.example" } })).status, 403);
  assert.equal((await call("GET", "/api/state", { headers: { host: "evil.example" } })).status, 421);
  assert.equal((await call("GET", "/fonts/../../package.json")).status, 404);
});

// ---------------------------------------------------------------------------
// References, samples, exports
// ---------------------------------------------------------------------------

test("references: upload, dedupe, type checks, the three-track limit, audio and analysis", async () => {
  const empty = await call("GET", "/api/state");
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.json.references, []);
  assert.deepEqual(empty.json.limits, { references: 3, minDuration: 5, maxDuration: 20, referenceBytes: 250 * 1024 * 1024 });
  assert.equal(empty.json.exportDir, process.env.SAMPLE_FORGE_EXPORT_DIR);

  const a = track(100, "A min");
  const first = await upload(a.wav, "Drum Break.wav");
  assert.equal(first.status, 201);
  const ref = first.json.reference;
  assert.equal(ref.name, "Drum Break");
  assert.equal(ref.ext, "wav");
  assert.equal(ref.file, undefined, "the stored file name stays on the server");

  const again = await upload(a.wav, "copy.wav");
  assert.equal(again.status, 200);
  assert.equal(again.json.duplicate, true);
  assert.equal(again.json.reference.id, ref.id);

  assert.equal((await upload(new TextEncoder().encode("#!/bin/sh\necho not audio at all\n"), "x.wav")).status, 415);
  assert.equal((await call("POST", "/api/references", { headers: { "content-type": "application/json" }, body: "{}" })).status, 415);

  const audio = await call("GET", `/api/references/${ref.id}/audio`);
  assert.equal(audio.status, 200);
  assert.equal(audio.headers["content-type"], "audio/wav");
  assert.ok(audio.raw.equals(Buffer.from(a.wav)));
  assert.equal((await call("GET", `/api/references/${encodeURIComponent("../library.json")}/audio`)).status, 404);

  // The page analyses, the server keeps a cleaned copy.
  const patched = await sendJson("PATCH", `/api/references/${ref.id}`, { analysis: { ...a.analysis, extra: "dropped", tempo: 999 } });
  assert.equal(patched.status, 200);
  assert.equal(patched.json.reference.analysis.tempo, 300);
  assert.equal(patched.json.reference.analysis.extra, undefined);
  assert.equal((await sendJson("PATCH", `/api/references/${ref.id}`, { analysis: { tempo: "fast" } })).status, 400);
  const override = await sendJson("PATCH", `/api/references/${ref.id}`, { tempoOverride: 92.456, analysis: a.analysis });
  assert.equal(override.json.reference.tempoOverride, 92.46);
  assert.equal((await sendJson("PATCH", `/api/references/${ref.id}`, { tempoOverride: null })).json.reference.tempoOverride, null);

  // Notes read by Basic Pitch in the page are kept beside the analysis, and survive a new one.
  const notes = { v: 1, to: 8, items: [[200, 300, 57, 64], [800, 250, 60, 70]] };
  assert.deepEqual((await sendJson("PATCH", `/api/references/${ref.id}`, { notes })).json.reference.notes, notes);
  assert.deepEqual((await sendJson("PATCH", `/api/references/${ref.id}`, { analysis: a.analysis })).json.reference.notes, notes);
  const badNotes = await sendJson("PATCH", `/api/references/${ref.id}`, { notes: { ...notes, items: [[0, 100, 300, 50]] } });
  assert.equal(badNotes.status, 400);
  assert.equal(badNotes.json.code, "bad_notes");
  assert.equal((await sendJson("PATCH", `/api/references/${ref.id}`, { notes: null })).json.reference.notes, null);

  assert.equal((await upload(track(124, "C maj").wav, "two.wav")).status, 201);
  assert.equal((await upload(track(87, "D min").wav, "three.wav")).status, 201);
  const full = await upload(track(140, "A min").wav, "four.wav");
  assert.equal(full.status, 409);
  assert.match(full.json.error, /Three references/);
  const leftovers = (await readdir(path.join(process.env.SAMPLE_FORGE_DATA_DIR, "references"))).filter((f) => f.endsWith(".part"));
  assert.deepEqual(leftovers, [], "refused uploads leave no temp files");
});

test("samples: save, adjust, star, export without overwriting, clear and delete", async () => {
  const { references } = (await call("GET", "/api/state")).json;
  const withAnalysis = references.filter((r) => r.analysis);
  assert.ok(withAnalysis.length >= 1);
  const recipe = makeRecipe(withAnalysis, { seed: 1234, duration: 8 });

  const saved = await sendJson("POST", "/api/samples", { recipe, adjust: { pitch: 30, junk: 1 }, parent: null });
  assert.equal(saved.status, 201);
  const sample = saved.json.sample;
  assert.equal(sample.name, recipe.name);
  assert.deepEqual(sample.adjust, { pitch: 12 });
  assert.equal((await sendJson("POST", "/api/samples", { recipe: { v: 99 } })).status, 400);
  assert.equal((await sendJson("POST", "/api/samples", { recipe: { ...recipe, layers: [...recipe.layers, ...recipe.layers, ...recipe.layers, ...recipe.layers] } })).status, 400);

  const other = (await sendJson("POST", "/api/samples", { recipe: makeRecipe(withAnalysis, { seed: 99, duration: 5 }) })).json.sample;

  const patched = await sendJson("PATCH", `/api/samples/${sample.id}`, { adjust: { tone: 0.5, reverse: true }, starred: true, name: "  Keeper \u0007" });
  assert.equal(patched.status, 200);
  assert.deepEqual(patched.json.sample.adjust, { tone: 0.5, reverse: true });
  assert.equal(patched.json.sample.starred, true);
  assert.equal(patched.json.sample.name, "Keeper");

  const wav = encodeWav([new Float32Array(44100 * 2).fill(0.1), new Float32Array(44100 * 2)], 44100, 24);
  const exportOnce = () => call("POST", `/api/samples/${sample.id}/export`, { headers: { "content-type": "audio/wav" }, body: Buffer.from(wav) });
  const one = await exportOnce();
  assert.equal(one.status, 201);
  assert.equal(one.json.file, "keeper.wav");
  assert.equal(one.json.seconds, 2);
  const two = await exportOnce();
  assert.equal(two.json.file, "keeper-2.wav", "a second export never overwrites the first");
  assert.ok((await readFile(path.join(process.env.SAMPLE_FORGE_EXPORT_DIR, "keeper.wav"))).equals(Buffer.from(wav)));
  const bad = await call("POST", `/api/samples/${sample.id}/export`, { headers: { "content-type": "audio/wav" }, body: Buffer.from("RIFF....not really") });
  assert.equal(bad.status, 415);
  assert.equal((await call("POST", `/api/samples/${other.id}/reveal`)).status, 409, "nothing to reveal before an export");

  const cleared = await call("DELETE", "/api/samples?unstarred=1");
  assert.equal(cleared.json.removed, 1);
  const after = (await call("GET", "/api/state")).json.samples;
  assert.deepEqual(after.map((s) => s.id), [sample.id]);
  assert.equal(after[0].exports.length, 2);

  assert.equal((await call("DELETE", `/api/samples/${sample.id}`)).status, 200);
  assert.equal((await call("DELETE", `/api/samples/${sample.id}`)).status, 404);
  assert.ok(existsSync(path.join(process.env.SAMPLE_FORGE_EXPORT_DIR, "keeper.wav")), "deleting a sample keeps its exports");
});

test("removing a reference deletes its file and the library survives a reload from disk", async () => {
  const { references } = (await call("GET", "/api/state")).json;
  const target = references[0];
  const dir = path.join(process.env.SAMPLE_FORGE_DATA_DIR, "references");
  const before = await readdir(dir);
  assert.equal((await call("DELETE", `/api/references/${target.id}`)).status, 200);
  const remaining = await readdir(dir);
  assert.equal(remaining.length, before.length - 1);
  assert.ok(!remaining.some((f) => f.startsWith(target.id)));
  const onDisk = JSON.parse(await readFile(path.join(process.env.SAMPLE_FORGE_DATA_DIR, "library.json"), "utf8"));
  assert.deepEqual(onDisk.references.map((r) => r.id), references.slice(1).map((r) => r.id));
  assert.equal((await call("GET", `/api/references/${target.id}/audio`)).status, 404);
});

// ---------------------------------------------------------------------------
// Files handed over by the Mac app (native/SampleForgeApp.swift)
// ---------------------------------------------------------------------------

/** What the window's headerSafe() does: UTF-8, percent-encoded down to ASCII letters, digits and -._~ */
const nativeEncode = (name) =>
  [...Buffer.from(name.normalize("NFC"), "utf8")].map((b) => (/[A-Za-z0-9\-._~]/.test(String.fromCharCode(b)) ? String.fromCharCode(b) : `%${b.toString(16).toUpperCase().padStart(2, "0")}`)).join("");

test("the window's upload of an opened file: the page's cookie and no Origin pass, nothing else does", async () => {
  const before = (await call("GET", "/api/state")).json.references.length;
  assert.ok(before < 3, "a free slot for this test");
  const name = "Café Señal (ünïcode) ✓.wav";
  const headers = { "content-type": "application/octet-stream", accept: "application/json", "x-filename": nativeEncode(name) };
  assert.match(headers["x-filename"], /^[\x21-\x7e]+$/, "the header stays printable ASCII");
  const bytes = Buffer.from(track(110, "A min").wav);

  // A web page can't send this: its browser adds an Origin, and it has no cookie for this port.
  assert.equal((await call("POST", "/api/references", { headers: { ...headers, origin: "https://evil.example" }, body: bytes })).status, 403);
  assert.equal((await call("POST", "/api/references", { headers: { ...headers, origin: "null" }, body: bytes })).status, 403);
  assert.equal((await call("POST", "/api/references", { headers, body: bytes, cookie: false })).status, 401);
  assert.equal((await call("GET", "/api/state")).json.references.length, before, "refused uploads add nothing");

  const sent = await call("POST", "/api/references", { headers, body: bytes });
  assert.equal(sent.status, 201);
  assert.equal(sent.json.reference.name, "Café Señal (ünïcode) ✓");
  assert.equal(sent.json.duplicate, false);
  assert.equal((await call("GET", "/api/state")).json.references.length, before + 1);
});
