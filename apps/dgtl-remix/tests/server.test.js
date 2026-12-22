// The local server: its guards, link checks, tracks, the job pipeline
// (upload → separate → generate → master) and the session. Runs a real
// server on a free port with a throwaway library and exports folder, and a
// stand-in worker (tests/fixtures/fake-worker.mjs) instead of Demucs. The
// pipeline tests need ffmpeg with rubberband, and skip without it.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { analyzeAudio } from "../lib/engine/analysis.js";
import { encodeWav } from "../lib/engine/wav.js";
import { canonicalYouTube } from "../lib/links.js";
import { synthTrack } from "./helpers.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));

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
const ROOT = await mkdtemp(path.join(os.tmpdir(), "dgtl-remix-test-"));
process.env.DGTL_REMIX_PORT = String(PORT);
process.env.DGTL_REMIX_DATA_DIR = path.join(ROOT, "library");
process.env.DGTL_REMIX_EXPORT_DIR = path.join(ROOT, "exports");
process.env.DGTL_REMIX_PYTHON = path.join(HERE, "fixtures", "fake-worker.mjs");
const { handler, refuse, sessionCookieForTests, cookieName } = await import("../server/server.mjs");
const { ffmpegPath } = await import("../lib/paths.js");
const { hasFilter, decodeMono, run } = await import("../lib/tools.js");
const jobs = await import("../lib/jobs.js");

const FFMPEG = ffmpegPath();
const canMix = Boolean(FFMPEG) && (await hasFilter("rubberband"));
const skipMix = canMix ? false : "needs ffmpeg with the rubberband filter";

const server = http.createServer(handler);
await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));
test.after(async () => {
  server.closeAllConnections?.();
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
const upload = (bytes, name) => call("POST", "/api/tracks", { headers: { "content-type": "application/octet-stream", "x-filename": encodeURIComponent(name) }, body: Buffer.from(bytes) });
const trackWav = (bpm, key, seconds = 20, offset = 0.2) => {
  const audio = synthTrack({ bpm, key, seconds, offset });
  return encodeWav([audio.left, audio.right], audio.sampleRate, 16);
};

/** Integrated loudness and true peak, from ffmpeg's ebur128 summary. */
async function loudness(file) {
  const { stderr } = await run(FFMPEG, ["-hide_banner", "-nostats", "-i", file, "-af", "ebur128=peak=true", "-f", "null", "-"]);
  const summary = stderr.slice(stderr.lastIndexOf("Summary:"));
  return { integrated: Number(/I:\s+(-?[\d.]+) LUFS/.exec(summary)?.[1]), truePeak: Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(summary)?.[1]) };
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
  assert.equal(refuse(req({ host }), PORT, "secret")[0], 401);
  assert.equal(refuse(req({ host }, "/api/events"), PORT, "secret")[0], 401, "the event stream needs the cookie too");
  assert.equal(refuse(req({ host }, "/"), PORT, "secret"), null, "the page itself needs no cookie");
});

test("the page sets the session cookie and a strict CSP; the API refuses without it", async () => {
  const page = await call("GET", "/", { cookie: false });
  assert.equal(page.status, 200);
  assert.match(String(page.headers["set-cookie"]), new RegExp(`^${cookieName(PORT)}=[0-9a-f]{48}; HttpOnly; SameSite=Strict`));
  assert.match(page.headers["content-security-policy"], /default-src 'self'/);
  assert.match(page.raw.toString(), /<title>DGTL Remix<\/title>/);
  assert.equal((await call("GET", "/healthz", { cookie: false })).raw.toString(), "dgtl-remix");
  assert.equal((await call("GET", "/api/state", { cookie: false })).status, 401);
  assert.equal((await call("GET", "/api/state", { headers: { origin: "https://evil.example" } })).status, 403);
  assert.equal((await call("GET", "/api/state", { headers: { host: "evil.example" } })).status, 421);
  assert.equal((await call("GET", "/fonts/../../package.json")).status, 404);
});

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

test("YouTube links become one canonical URL built from the video id, or nothing", () => {
  const id = "dQw4w9WgXcQ";
  const want = `https://www.youtube.com/watch?v=${id}`;
  for (const link of [
    `https://www.youtube.com/watch?v=${id}`,
    `https://youtube.com/watch?v=${id}&list=PL123&t=42`,
    `http://m.youtube.com/watch?v=${id}`,
    `https://music.youtube.com/watch?v=${id}`,
    `https://youtu.be/${id}?si=abc`,
    `youtu.be/${id}`,
    `https://www.youtube.com/shorts/${id}`,
    `  https://www.youtube.com/watch?v=${id}  `
  ]) {
    assert.equal(canonicalYouTube(link), want, link);
  }
  for (const link of [
    "",
    "--exec=touch /tmp/pwned",
    `https://www.youtube.com/watch?v=${id}--exec`,
    `https://evil.example/watch?v=${id}`,
    `https://youtube.com.evil.example/watch?v=${id}`,
    "file:///etc/passwd",
    "javascript:alert(1)",
    `https://user:pass@www.youtube.com/watch?v=${id}`,
    `https://www.youtube.com:8443/watch?v=${id}`,
    "https://www.youtube.com/playlist?list=PL123",
    "https://www.youtube.com/watch?v=short",
    `https://www.youtube.com/watch?v=${id} --exec x`
  ]) {
    assert.equal(canonicalYouTube(link), null, link);
  }
});

test("the link endpoint refuses anything but a YouTube video link", async () => {
  const bad = await sendJson("POST", "/api/tracks/link", { url: "https://evil.example/x.mp3" });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /YouTube/);
  assert.equal((await sendJson("POST", "/api/tracks/link", { url: "-o /tmp/x" })).status, 400);
  // A good link queues a fetch; the stand-in worker refuses the network, and the job says so.
  const ok = await sendJson("POST", "/api/tracks/link", { url: "https://youtu.be/dQw4w9WgXcQ" });
  assert.equal(ok.status, 202);
  const done = await jobs.settled(ok.json.job.id);
  assert.equal(done.status, "error");
  assert.match(done.error, /No network/);
  const downloads = path.join(process.env.DGTL_REMIX_DATA_DIR, "downloads");
  const leftovers = existsSync(downloads) ? await readdir(downloads) : [];
  assert.deepEqual(leftovers, [], "a failed fetch leaves nothing behind");
});

// ---------------------------------------------------------------------------
// Tracks and the pipeline
// ---------------------------------------------------------------------------

test("uploads: type checks, analysis, dedupe, and separation queued", { skip: FFMPEG ? false : "needs ffmpeg" }, async () => {
  const empty = await call("GET", "/api/state");
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.json.tracks, []);
  assert.deepEqual(empty.json.stems.map((s) => s.label), ["Vocals", "Beat", "Bass", "Melody"]);
  assert.equal(empty.json.exportDir, process.env.DGTL_REMIX_EXPORT_DIR);
  assert.equal(empty.json.tools.worker, true);

  assert.equal((await upload(new TextEncoder().encode("#!/bin/sh\necho not audio at all\n"), "x.wav")).status, 415);
  assert.equal((await call("POST", "/api/tracks", { headers: { "content-type": "application/json" }, body: "{}" })).status, 415);
  assert.equal((await upload(trackWav(120, "A min", 4), "short.wav")).status, 400, "under eight seconds is refused");

  const first = await upload(trackWav(120, "A min"), "Song One.wav");
  assert.equal(first.status, 201);
  const track = first.json.track;
  assert.equal(track.name, "Song One");
  assert.ok(Math.abs(track.analysis.tempo - 120) < 2, `tempo ${track.analysis.tempo}`);
  assert.ok(Math.abs(track.analysis.duration - 20) < 0.1);
  assert.ok(track.analysis.peaks.length > 100);
  assert.ok(first.json.separation?.id, "separation is queued straight away");

  const again = await upload(trackWav(120, "A min"), "copy.wav");
  assert.equal(again.status, 200);
  assert.equal(again.json.duplicate, true);
  assert.equal(again.json.track.id, track.id);

  await jobs.settled(first.json.separation.id);
  const ready = (await call("GET", "/api/state")).json.tracks.find((t) => t.id === track.id);
  assert.equal(ready.stems.status, "ready");
  for (const stem of ["vocals", "drums", "bass", "other"]) {
    const res = await call("GET", `/api/tracks/${track.id}/stems/${stem}`, { headers: { range: "bytes=0-99" } });
    assert.equal(res.status, 206);
    assert.equal(res.raw.length, 100);
  }
  assert.equal((await call("GET", `/api/tracks/${track.id}/stems/..%2F..%2Flibrary.json`)).status, 404);
  assert.equal((await call("GET", `/api/tracks/${encodeURIComponent("../library")}/audio`)).status, 404);
  const audio = await call("HEAD", `/api/tracks/${track.id}/audio`);
  assert.equal(audio.status, 200);
  assert.equal(audio.headers["accept-ranges"], "bytes");
});

test("generate: two decks synced, mixed and mastered into a WAV and an MP3", { skip: skipMix }, async () => {
  const b = await upload(trackWav(100, "C maj", 24, 0.3), "Song Two.wav");
  assert.equal(b.status, 201);
  await jobs.settled(b.json.separation.id);
  const { tracks } = (await call("GET", "/api/state")).json;
  const one = tracks.find((t) => t.name === "Song One");
  const two = tracks.find((t) => t.name === "Song Two");
  assert.equal(two.stems.status, "ready");

  const stems = (on) => Object.fromEntries(["vocals", "drums", "bass", "other"].map((s) => [s, { on: on.includes(s), gain: 0 }]));
  const session = {
    master: "a",
    keyLock: true,
    decks: { a: { trackId: one.id, start: 2, stems: stems(["drums", "bass"]) }, b: { trackId: two.id, start: 0, stems: stems(["vocals", "other"]) } }
  };
  const started = await sendJson("POST", "/api/mixes", session);
  assert.equal(started.status, 202);
  const done = await jobs.settled(started.json.job.id);
  assert.equal(done.status, "done", done.error || "");

  const state = (await call("GET", "/api/state")).json;
  const mix = state.mixes[0];
  assert.equal(mix.id, done.result.mixId);
  assert.equal(mix.name, "Song One x Song Two");
  assert.equal(mix.wav, "Song One x Song Two.wav");
  assert.equal(mix.mp3, "Song One x Song Two.mp3");
  assert.deepEqual(mix.decks.a.kept, ["drums", "bass"]);
  assert.match(mix.decks.b.change, /^\+20\.\d%/, "B is stretched up to A's tempo");
  assert.equal(state.session.decks.a.trackId, one.id, "generating saves the decks");

  const wav = path.join(process.env.DGTL_REMIX_EXPORT_DIR, mix.wav);
  const mp3 = path.join(process.env.DGTL_REMIX_EXPORT_DIR, mix.mp3);
  assert.ok((await stat(mp3)).size > 10_000);
  const mono = await decodeMono(wav);
  const seconds = mono.length / 22050;
  assert.ok(Math.abs(seconds - mix.seconds) < 0.25, `${seconds}s vs planned ${mix.seconds}s`);
  // Mastered: loud enough, true peak held under -1 dBTP, no NaNs.
  const loud = await loudness(wav);
  assert.ok(loud.integrated > -17 && loud.integrated < -11, `integrated ${loud.integrated} LUFS`);
  assert.ok(loud.truePeak <= -0.9, `true peak ${loud.truePeak} dBTP`);
  assert.ok(Math.abs(mix.loudness.truePeak - loud.truePeak) < 0.11, "the record holds the final measurement");
  assert.ok(mono.every(Number.isFinite));
  // The beat follows the master deck's grid.
  const tempo = analyzeAudio(mono, 22050).tempo;
  const folded = [tempo, tempo * 2, tempo / 2].reduce((best, t) => (Math.abs(t - 120) < Math.abs(best - 120) ? t : best));
  assert.ok(Math.abs(folded - 120) < 3, `the mix runs at ${tempo} BPM`);

  // Another render never overwrites the first.
  const second = await jobs.settled((await sendJson("POST", "/api/mixes", session)).json.job.id);
  assert.equal(second.status, "done");
  const files = (await readdir(process.env.DGTL_REMIX_EXPORT_DIR)).sort();
  assert.deepEqual(files, ["Song One x Song Two 2.mp3", "Song One x Song Two 2.wav", "Song One x Song Two.mp3", "Song One x Song Two.wav"]);

  const served = await call("GET", `/api/mixes/${mix.id}/audio`);
  assert.equal(served.status, 200);
  assert.equal(served.headers["content-type"], "audio/mpeg");
  assert.equal((await call("DELETE", `/api/mixes/${mix.id}`)).status, 200);
  assert.ok(existsSync(wav), "forgetting a mix keeps its files");
  assert.equal((await call("GET", `/api/mixes/${mix.id}/audio`)).status, 404);
});

test("a mix that keeps nothing, or has no master track, is refused with a reason", { skip: skipMix }, async () => {
  const { tracks } = (await call("GET", "/api/state")).json;
  const one = tracks.find((t) => t.name === "Song One");
  const none = Object.fromEntries(["vocals", "drums", "bass", "other"].map((s) => [s, { on: false, gain: 0 }]));
  const muted = await jobs.settled((await sendJson("POST", "/api/mixes", { master: "a", decks: { a: { trackId: one.id, stems: none }, b: {} } })).json.job.id);
  assert.equal(muted.status, "error");
  assert.match(muted.error, /at least one stem/);
  const empty = await jobs.settled((await sendJson("POST", "/api/mixes", { master: "a", decks: { a: {}, b: {} } })).json.job.id);
  assert.match(empty.error, /master deck/);
});

test("the session is cleaned, saved, and survives on disk; removing a track clears its deck", { skip: skipMix }, async () => {
  const { tracks } = (await call("GET", "/api/state")).json;
  const one = tracks.find((t) => t.name === "Song One");
  const saved = await sendJson("PUT", "/api/session", { master: "b", keyLock: false, decks: { a: { trackId: one.id, nudge: 3, junk: 1 }, b: { trackId: "nope" } } });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.session.master, "b");
  assert.equal(saved.json.session.keyLock, false);
  assert.equal(saved.json.session.decks.a.nudge, 3);
  assert.equal(saved.json.session.decks.a.junk, undefined);
  assert.equal(saved.json.session.decks.b.trackId, "", "a track that isn't in the library is dropped");
  const onDisk = JSON.parse(await readFile(path.join(process.env.DGTL_REMIX_DATA_DIR, "library.json"), "utf8"));
  assert.equal(onDisk.session.decks.a.trackId, one.id);

  const dir = path.join(process.env.DGTL_REMIX_DATA_DIR, "tracks", one.id);
  assert.ok(existsSync(dir));
  assert.equal((await call("DELETE", `/api/tracks/${one.id}`)).status, 200);
  assert.ok(!existsSync(dir), "the track's folder goes with it");
  assert.equal((await call("GET", "/api/state")).json.session.decks.a.trackId, "");
  assert.equal((await call("DELETE", `/api/tracks/${one.id}`)).status, 404);
});

test("clearing the stem cache keeps the track, drops its stems", { skip: skipMix }, async () => {
  const { tracks } = (await call("GET", "/api/state")).json;
  const two = tracks.find((t) => t.name === "Song Two");
  await sendJson("PUT", "/api/session", { master: "a", decks: { a: {}, b: {} } });
  const cleared = await call("DELETE", "/api/cache/stems");
  assert.equal(cleared.status, 200);
  assert.ok(cleared.json.freed > 0);
  const after = (await call("GET", "/api/state")).json.tracks.find((t) => t.id === two.id);
  assert.equal(after.stems.status, "none");
  assert.ok(!existsSync(path.join(process.env.DGTL_REMIX_DATA_DIR, "tracks", two.id, "stems")));
  assert.ok(existsSync(path.join(process.env.DGTL_REMIX_DATA_DIR, "tracks", two.id, "source.wav")), "the track itself stays");
});
