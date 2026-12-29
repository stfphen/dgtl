// DGTL Remix — the local server: the UI, the library and job API, and the
// tools behind them (ffmpeg, and the Python worker for Demucs and yt-dlp).
//
//   node server/server.mjs        (npm start; the Mac app runs this for you)
//
// Bound to 127.0.0.1 only, and guarded so no website open in a browser can
// drive it:
//   - Host must be 127.0.0.1:<port> or localhost:<port> (blocks DNS rebinding)
//   - a foreign Origin is refused
//   - /api needs the per-launch session cookie (HttpOnly, SameSite=Strict)
//     that only loading the app itself sets

import { execFile } from "node:child_process";
import crypto from "node:crypto";
import { createReadStream, realpathSync } from "node:fs";
import { mkdir, readFile, rename, rm, stat } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import * as jobs from "../lib/jobs.js";
import * as library from "../lib/library.js";
import { canonicalYouTube } from "../lib/links.js";
import { GAIN_DB, MAX_SHIFT, STEMS, STEM_LABELS } from "../lib/mixplan.js";
import { APP_ROOT, dataDir, exportDir, ffmpegPath, isPortable, pythonPath } from "../lib/paths.js";
import { mixFile, renderMix } from "../lib/render.js";
import { ToolError, hasFilter, killAll, python, run, runWorker } from "../lib/tools.js";
import { DIST, buildUi, uiIsStale } from "./build-ui.mjs";

const { RemixError } = library;

// 8803, and 8804 for `npm run dev`. This app shared Slate's 8797 and 8798 until 2026-12-21, then
// DGTL Studio's 8799 until 2026-12-28: each time the two couldn't be open at once. Keep the ports
// in step with native/.
export const PORT = Number(process.env.DGTL_REMIX_PORT || 8803);
const HOST = "127.0.0.1";
const SESSION = crypto.randomBytes(24).toString("hex");
// Named per port: browsers share cookies across ports on one host, so two
// copies open side by side (the app and `npm run dev`) would sign each other out.
export const cookieName = (port) => `remix_session_${port}`;
const MAX_JSON = 200_000;
const VERSION = JSON.parse(await readFile(path.join(APP_ROOT, "package.json"), "utf8")).version;
export const MAX_LINK_SECONDS = 12 * 60;

// ---------------------------------------------------------------------------
// HTTP plumbing
// ---------------------------------------------------------------------------

const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};

function errorResponse(res, error) {
  if (error instanceof RemixError || error instanceof ToolError) return json(res, error.status, { error: error.message, code: error.code });
  console.error("[remix]", error);
  return json(res, 500, { error: "Something went wrong. The server log has the details.", code: "server_error" });
}

const allowedHosts = (port) => new Set([`127.0.0.1:${port}`, `localhost:${port}`]);

const sameSecret = (given, secret) => {
  const a = Buffer.from(String(given || ""));
  const b = Buffer.from(String(secret || ""));
  return a.length === b.length && b.length > 0 && crypto.timingSafeEqual(a, b);
};

/** Host, Origin and (for /api) the session cookie. Returns [status, reason] or null. */
export function refuse(req, port = PORT, session = SESSION) {
  const hosts = allowedHosts(port);
  if (!hosts.has(String(req.headers.host || "").toLowerCase())) return [421, "Unknown host."];
  const origin = req.headers.origin;
  if (origin === "null") return [403, "Cross-origin requests are refused."];
  if (origin && !hosts.has(origin.replace(/^http:\/\//i, "").toLowerCase())) return [403, "Cross-origin requests are refused."];
  const url = req.url || "/";
  if (url === "/api" || url.startsWith("/api/") || url.startsWith("/api?")) {
    const cookie = String(req.headers.cookie || "")
      .split(";")
      .map((part) => part.trim().split("="))
      .find(([name]) => name === cookieName(port))?.[1];
    if (!sameSecret(cookie, session)) return [401, "The app restarted. Reload the window (⌘R)."];
  }
  return null;
}

async function readJson(req) {
  const type = String(req.headers["content-type"] || "");
  if (!/^application\/json\b/i.test(type)) throw new RemixError("json_required", "Send JSON.", 415);
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_JSON) throw new RemixError("body_too_large", "Request too large.", 413);
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return body && typeof body === "object" ? body : {};
  } catch {
    throw new RemixError("invalid_json", "The request body is not valid JSON.", 400);
  }
}

function requireBinary(req) {
  const type = String(req.headers["content-type"] || "");
  if (!/^(application\/octet-stream|audio\/)/i.test(type)) throw new RemixError("binary_required", "Send the file's bytes.", 415);
}

/** Serve a file with Range support, so <audio> can seek in it. */
async function sendFile(req, res, file, type) {
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) throw new RemixError("file_missing", "That file is missing.", 404);
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ""));
  const headers = { "content-type": type, "accept-ranges": "bytes", "cache-control": "no-store" };
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, info.size - Number(range[2]));
    let end = range[1] && range[2] ? Number(range[2]) : info.size - 1;
    end = Math.min(end, info.size - 1);
    if (start > end || start >= info.size) {
      res.writeHead(416, { "content-range": `bytes */${info.size}` });
      return res.end();
    }
    res.writeHead(206, { ...headers, "content-range": `bytes ${start}-${end}/${info.size}`, "content-length": end - start + 1 });
    if (req.method === "HEAD") return res.end();
    return createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, "content-length": info.size });
  if (req.method === "HEAD") return res.end();
  return createReadStream(file).pipe(res);
}

/** Show a file in Finder (macOS only; a no-op elsewhere). */
function reveal(target) {
  if (process.platform !== "darwin") return Promise.resolve(false);
  return new Promise((resolve) => execFile("/usr/bin/open", ["-R", target], (error) => resolve(!error)));
}

function openFolder(target) {
  if (process.platform !== "darwin") return Promise.resolve(false);
  return new Promise((resolve) => execFile("/usr/bin/open", [target], (error) => resolve(!error)));
}

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------

const announceTrack = (track) => jobs.broadcast("track", track);

/** Queue a track's separation (once: a second request returns the queued job). */
export async function queueSeparation(trackId) {
  const existing = jobs.activeFor("separate", trackId);
  if (existing) return existing;
  const track = await library.findTrack(trackId);
  if (track.stems?.status === "ready" && (await library.stemsPresent(track))) return null;
  python(); // fail now, with the setup message, rather than inside the job
  announceTrack(await library.setStems(trackId, { status: "queued" }));
  return jobs.enqueue("separate", {
    label: `Separating ${track.name}`,
    trackId,
    async work({ report, signal }) {
      if (!(await library.hasRoomToSeparate())) {
        throw new RemixError("disk_full", "Less than 2 GB free on this disk. Clear the stem cache or free some space, then try again.", 507);
      }
      announceTrack(await library.setStems(trackId, { status: "running" }));
      const current = await library.findTrack(trackId);
      const out = path.join(library.trackDir(current), "stems.part");
      await rm(out, { recursive: true, force: true });
      await runWorker(["separate", library.sourcePath(current), out], {
        signal,
        onProgress: ({ stage, progress }) => report({ stage, progress: stage === "model" ? 0.02 : 0.03 + progress * 0.9 })
      });
      await rm(library.stemDir(current), { recursive: true, force: true });
      await rename(out, library.stemDir(current));
      report({ stage: "refining", progress: 0.95 });
      await library.refineFromStems(trackId);
      const done = await library.setStems(trackId, { status: "ready", at: new Date().toISOString() });
      announceTrack(done);
      return { trackId };
    },
    async after(job) {
      if (job.status === "done") return;
      const track = await library.findTrack(trackId).catch(() => null);
      if (!track) return;
      await rm(path.join(library.trackDir(track), "stems.part"), { recursive: true, force: true });
      announceTrack(await library.setStems(trackId, job.status === "error" ? { status: "error", error: job.error } : { status: "none" }));
    }
  });
}

// The portable copy ships without yt-dlp: see isPortable() in lib/paths.js.
const NO_LINKS = () => new RemixError("links_not_included", "YouTube links aren't included in this copy of DGTL Remix. Load an audio file instead.", 403);

function queueFetch(url) {
  python();
  return jobs.enqueue("fetch", {
    label: "Fetching a link",
    async work({ report, signal }) {
      const dir = path.join(dataDir(), "downloads", crypto.randomBytes(6).toString("hex"));
      await mkdir(dir, { recursive: true });
      try {
        const got = await runWorker(["fetch", dir, url, "--max-seconds", String(MAX_LINK_SECONDS), "--ffmpeg", ffmpegPath() || ""], {
          signal,
          onProgress: ({ progress }) => report({ stage: "downloading", progress: progress * 0.8 })
        });
        report({ stage: "analysing", progress: 0.85 });
        const { track, duplicate } = await library.addDownloaded(got.file, { title: got.title, url });
        announceTrack(track);
        await queueSeparation(track.id).catch(() => null);
        return { trackId: track.id, duplicate };
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }
  });
}

function queueRender(session) {
  return jobs.enqueue("render", {
    label: "Generating the mashup",
    async work({ report, signal }) {
      const mix = await renderMix(session, { report, signal });
      jobs.broadcast("mix", mix);
      return { mixId: mix.id };
    }
  });
}

function queueYtDlpUpdate() {
  const bin = python();
  return jobs.enqueue("update", {
    label: "Updating yt-dlp",
    async work({ signal }) {
      const result = await run(bin, ["-m", "pip", "install", "--upgrade", "--disable-pip-version-check", "yt-dlp"], { signal });
      if (result.code !== 0) throw new ToolError("update_failed", result.stderr.trim().split("\n").slice(-1)[0] || "pip failed.");
      workerVersions = null;
      return { ok: true };
    }
  });
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

let rubberband = null;
let workerVersions = null;

async function tools() {
  if (rubberband === null) rubberband = await hasFilter("rubberband").catch(() => false);
  if (!workerVersions && pythonPath()) workerVersions = await runWorker(["versions"]).catch((error) => ({ error: error.message }));
  return {
    ffmpeg: Boolean(ffmpegPath()),
    rubberband,
    worker: Boolean(pythonPath()),
    versions: workerVersions
  };
}

async function state() {
  return {
    ...(await library.snapshot()),
    jobs: jobs.list(),
    version: VERSION,
    exportDir: exportDir(),
    tools: await tools(),
    usage: await library.usage(),
    stems: STEMS.map((id) => ({ id, label: STEM_LABELS[id] })),
    limits: { trackBytes: library.MAX_TRACK_BYTES, trackSeconds: library.MAX_TRACK_SECONDS, linkSeconds: MAX_LINK_SECONDS, gain: GAIN_DB, shift: MAX_SHIFT }
  };
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

function events(req, res) {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
  res.write("retry: 2000\n\n");
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  const unsubscribe = jobs.subscribe(send);
  const ping = setInterval(() => res.write(": ping\n\n"), 20_000);
  req.on("close", () => {
    clearInterval(ping);
    unsubscribe();
  });
}

async function api(req, res, url) {
  const [resource, id, action, extra] = url.pathname.split("/").filter(Boolean).slice(1).map(decodeURIComponent);
  const method = req.method;

  if (resource === "state" && method === "GET") return json(res, 200, await state());
  if (resource === "events" && method === "GET") return events(req, res);

  if (resource === "session" && method === "PUT") return json(res, 200, { session: await library.saveSession(await readJson(req)) });

  if (resource === "tracks") {
    if (!id && method === "POST") {
      requireBinary(req);
      let name = "";
      try {
        name = decodeURIComponent(String(req.headers["x-filename"] || ""));
      } catch {
        name = "";
      }
      const result = await library.addUpload(req, name);
      announceTrack(result.track);
      const job = await queueSeparation(result.track.id).catch((error) => ({ error: error.message }));
      return json(res, result.duplicate ? 200 : 201, { ...result, separation: job });
    }
    if (id === "link" && !action && method === "POST") {
      if (isPortable()) throw NO_LINKS();
      const body = await readJson(req);
      const link = canonicalYouTube(body.url);
      if (!link) throw new RemixError("link_invalid", "Paste a YouTube video link (youtube.com/watch?v=… or youtu.be/…).", 400);
      return json(res, 202, { job: queueFetch(link) });
    }
    if (id && action === "audio" && (method === "GET" || method === "HEAD")) {
      const track = await library.findTrack(id);
      return sendFile(req, res, library.sourcePath(track), "audio/wav");
    }
    if (id && action === "stems" && extra && (method === "GET" || method === "HEAD")) {
      const track = await library.findTrack(id);
      return sendFile(req, res, library.stemPath(track, extra), "audio/wav");
    }
    if (id && action === "separate" && method === "POST") {
      return json(res, 202, { job: await queueSeparation(id) });
    }
    if (id && !action && method === "PATCH") return json(res, 200, { track: await library.updateTrack(id, await readJson(req)) });
    if (id && !action && method === "DELETE") {
      const active = jobs.activeFor("separate", id);
      if (active) jobs.cancel(active.id);
      await library.removeTrack(id);
      return json(res, 200, { ok: true });
    }
  }

  if (resource === "mixes") {
    if (!id && method === "POST") {
      const session = await library.saveSession(await readJson(req));
      return json(res, 202, { job: queueRender(session) });
    }
    if (id && action === "audio" && (method === "GET" || method === "HEAD")) {
      const mix = await library.findMix(id);
      const kind = url.searchParams.get("format") === "wav" ? "wav" : "mp3";
      return sendFile(req, res, mixFile(mix, kind), kind === "wav" ? "audio/wav" : "audio/mpeg");
    }
    if (id && action === "reveal" && method === "POST") {
      const mix = await library.findMix(id);
      const target = mixFile(mix, "wav");
      if (!(await stat(target).catch(() => null))) throw new RemixError("mix_moved", "That mix's file isn't in the exports folder any more.", 404);
      return json(res, 200, { ok: await reveal(target), path: target });
    }
    if (id && !action && method === "DELETE") {
      await library.forgetMix(id);
      return json(res, 200, { ok: true });
    }
  }

  if (resource === "jobs" && id && action === "cancel" && method === "POST") return json(res, 200, { ok: jobs.cancel(id) });

  if (resource === "cache" && id === "stems" && method === "DELETE") return json(res, 200, { freed: await library.clearStems() });

  if (resource === "tools" && id === "yt-dlp" && method === "POST" && isPortable()) throw NO_LINKS();
  if (resource === "tools" && id === "yt-dlp" && method === "POST") return json(res, 202, { job: queueYtDlpUpdate() });

  if (resource === "exports" && !id && method === "POST") {
    await mkdir(exportDir(), { recursive: true });
    return json(res, 200, { ok: await openFolder(exportDir()), path: exportDir() });
  }

  return json(res, 404, { error: "Not found.", code: "not_found" });
}

// ---------------------------------------------------------------------------
// Static files
// ---------------------------------------------------------------------------

const FONT_DIR = path.join(APP_ROOT, "assets", "fonts", "manrope");
const STATIC = {
  "/app.js": [path.join(DIST, "app.js"), "text/javascript; charset=utf-8"],
  "/app.css": [path.join(DIST, "app.css"), "text/css; charset=utf-8"]
};

async function serveStatic(req, res, url) {
  if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error: "Method not allowed." });
  if (url.pathname === "/healthz") {
    res.writeHead(200, { "content-type": "text/plain", "cache-control": "no-store" });
    return res.end("dgtl-remix");
  }
  if (url.pathname === "/" || url.pathname === "/index.html") {
    const page = await readFile(path.join(APP_ROOT, "ui", "index.html"), "utf8");
    // The portable copy has no YouTube links: ui/portable.js reads this mark and hides them.
    const html = isPortable() ? page.replace("<html ", "<html data-portable ") : page;
    res.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-frame-options": "DENY",
      "content-security-policy":
        "default-src 'self'; img-src 'self' data:; media-src 'self' blob:; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'",
      "set-cookie": `${cookieName(PORT)}=${SESSION}; HttpOnly; SameSite=Strict; Path=/`
    });
    return res.end(html);
  }
  const file = STATIC[url.pathname];
  if (file) {
    res.writeHead(200, { "content-type": file[1], "cache-control": "no-store" });
    return res.end(await readFile(file[0]));
  }
  const font = /^\/fonts\/(Manrope_[0-9]{3}[A-Za-z]+\.ttf)$/.exec(url.pathname);
  if (font) {
    res.writeHead(200, { "content-type": "font/ttf", "cache-control": "max-age=86400" });
    return res.end(await readFile(path.join(FONT_DIR, font[1])));
  }
  return json(res, 404, { error: "Not found." });
}

export function handler(req, res) {
  const refusal = refuse(req);
  if (refusal) return json(res, refusal[0], { error: refusal[1], code: "refused" });
  const url = new URL(req.url || "/", `http://${req.headers.host}`);
  const isApi = url.pathname === "/api" || url.pathname.startsWith("/api/");
  (isApi ? api(req, res, url) : serveStatic(req, res, url)).catch((error) => {
    if (res.headersSent) return res.destroy();
    errorResponse(res, error);
  });
}

/** The session secret, so the tests can call the API as the page would. */
export const sessionCookieForTests = () => `${cookieName(PORT)}=${SESSION}`;

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

async function main() {
  // The packaged app ships a built UI in a signed, often read-only bundle: never rebuild there.
  if (!isPortable() && uiIsStale()) {
    console.log("[remix] building the interface…");
    await buildUi();
  }
  // Leftovers from a run that was killed mid-job.
  await rm(path.join(dataDir(), "render"), { recursive: true, force: true });
  await rm(path.join(dataDir(), "downloads"), { recursive: true, force: true });

  const server = http.createServer(handler);
  server.on("error", (error) => {
    console.error(error.code === "EADDRINUSE" ? `Port ${PORT} is in use. Quit the other copy, or set DGTL_REMIX_PORT.` : error);
    process.exit(1);
  });

  let closing = false;
  const shutdown = () => {
    if (closing) return;
    closing = true;
    killAll();
    server.close();
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
  // The Mac app keeps a pipe on our stdin: if it dies without signalling us,
  // the pipe closes and the server goes with it instead of lingering.
  if (process.env.DGTL_REMIX_EXIT_ON_STDIN_CLOSE === "1") {
    process.stdin.on("end", shutdown);
    process.stdin.on("close", shutdown);
    process.stdin.resume();
  }

  server.listen(PORT, HOST, () => {
    console.log(`DGTL Remix ready on http://${HOST}:${PORT}  (library: ${dataDir()}, exports: ${exportDir()}, ffmpeg: ${ffmpegPath() || "missing"}, worker: ${pythonPath() || "not set up"})`);
  });
}

// Real paths on both sides: macOS runs a downloaded app from a translocated copy
// under /var/folders (a symlink to /private/var), so the spellings can differ.
const realpath = (file) => {
  try {
    return realpathSync(file);
  } catch {
    return path.resolve(file);
  }
};
if (process.argv[1] && realpath(process.argv[1]) === realpath(path.join(APP_ROOT, "server", "server.mjs"))) {
  main().catch((error) => {
    console.error("[remix] failed to start:", error);
    process.exit(1);
  });
}
