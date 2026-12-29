// Sample Forge — the local server: the UI, the library API, and the exports folder.
//
//   node server/server.mjs        (npm start; the Mac app runs this for you)
//
// The audio work happens in the page (Web Audio). This server keeps the
// library (reference files, analyses, sample recipes) in ~/.sample-forge and
// writes exported WAVs to ~/Music/Sample Forge. Bound to 127.0.0.1 only, and
// guarded so no website open in a browser can drive it:
//   - Host must be 127.0.0.1:<port> or localhost:<port> (blocks DNS rebinding)
//   - a foreign Origin is refused
//   - /api needs the per-launch session cookie (HttpOnly, SameSite=Strict)
//     that only loading the app itself sets

import { execFile } from "node:child_process";
import crypto from "node:crypto";
import { createReadStream, realpathSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { MAX_DURATION, MAX_REFERENCES, MIN_DURATION, MOODS } from "../lib/engine/recipe.js";
import * as library from "../lib/library.js";
import { APP_ROOT, dataDir, exportDir } from "../lib/paths.js";
import { DIST, buildUi, uiIsStale } from "./build-ui.mjs";

const { ForgeError } = library;

export const PORT = Number(process.env.SAMPLE_FORGE_PORT || 8795);
const HOST = "127.0.0.1";
const SESSION = crypto.randomBytes(24).toString("hex");
// Named per port: browsers share cookies across ports on one host, so two
// copies open side by side (the app and `npm run dev`) would sign each other out.
export const cookieName = (port) => `sf_session_${port}`;
const MAX_JSON = 1_500_000;
const VERSION = JSON.parse(await readFile(path.join(APP_ROOT, "package.json"), "utf8")).version;

// ---------------------------------------------------------------------------
// HTTP plumbing
// ---------------------------------------------------------------------------

const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};

function errorResponse(res, error) {
  if (error instanceof ForgeError) return json(res, error.status, { error: error.message, code: error.code });
  console.error("[forge]", error);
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
  if (!/^application\/json\b/i.test(type)) throw new ForgeError("json_required", "Send JSON.", 415);
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_JSON) throw new ForgeError("body_too_large", "Request too large.", 413);
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return body && typeof body === "object" ? body : {};
  } catch {
    throw new ForgeError("invalid_json", "The request body is not valid JSON.", 400);
  }
}

async function readBytes(req, limit) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new ForgeError("body_too_large", "Request too large.", 413);
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

function requireBinary(req) {
  const type = String(req.headers["content-type"] || "");
  if (!/^(application\/octet-stream|audio\/)/i.test(type)) throw new ForgeError("binary_required", "Send the file's bytes.", 415);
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
// API
// ---------------------------------------------------------------------------

async function state() {
  return {
    ...(await library.snapshot()),
    version: VERSION,
    exportDir: exportDir(),
    limits: { references: MAX_REFERENCES, minDuration: MIN_DURATION, maxDuration: MAX_DURATION, referenceBytes: library.MAX_REFERENCE_BYTES },
    moods: Object.entries(MOODS).map(([id, m]) => ({ id, label: m.label, blurb: m.blurb }))
  };
}

async function api(req, res, url) {
  const [resource, id, action] = url.pathname.split("/").filter(Boolean).slice(1).map(decodeURIComponent);
  const method = req.method;

  if (resource === "state" && method === "GET") return json(res, 200, await state());

  if (resource === "references") {
    if (!id && method === "POST") {
      requireBinary(req);
      let name = "";
      try {
        name = decodeURIComponent(String(req.headers["x-filename"] || ""));
      } catch {
        name = "";
      }
      const result = await library.addReference(req, name);
      return json(res, result.duplicate ? 200 : 201, result);
    }
    if (id && action === "audio" && (method === "GET" || method === "HEAD")) {
      const ref = await library.findReference(id);
      const file = library.referencePath(ref);
      const info = await stat(file).catch(() => null);
      if (!info) throw new ForgeError("reference_missing", "That reference's file is missing.", 404);
      res.writeHead(200, { "content-type": ref.mime, "content-length": info.size, "cache-control": "no-store" });
      if (method === "HEAD") return res.end();
      return createReadStream(file).pipe(res);
    }
    if (id && !action && method === "PATCH") {
      const body = await readJson(req);
      return json(res, 200, { reference: await library.updateReference(id, body) });
    }
    if (id && !action && method === "DELETE") {
      await library.removeReference(id);
      return json(res, 200, { ok: true });
    }
  }

  if (resource === "samples") {
    if (!id && method === "POST") return json(res, 201, { sample: await library.addSample(await readJson(req)) });
    if (!id && method === "DELETE" && url.searchParams.get("unstarred") === "1") {
      return json(res, 200, { removed: await library.clearUnstarred() });
    }
    if (id && !action && method === "PATCH") return json(res, 200, { sample: await library.updateSample(id, await readJson(req)) });
    if (id && !action && method === "DELETE") {
      await library.removeSample(id);
      return json(res, 200, { ok: true });
    }
    if (id && action === "export" && method === "POST") {
      requireBinary(req);
      const bytes = await readBytes(req, library.MAX_EXPORT_BYTES);
      return json(res, 201, await library.exportSample(id, bytes, { suffix: url.searchParams.get("suffix") || "" }));
    }
    if (id && action === "reveal" && method === "POST") {
      const target = await library.lastExportPath(id);
      if (!target) throw new ForgeError("not_exported", "Export this sample first.", 409);
      return json(res, 200, { ok: await reveal(target), path: target });
    }
  }

  if (resource === "exports" && !id && method === "POST") {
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
  "/app.css": [path.join(DIST, "app.css"), "text/css; charset=utf-8"],
  "/analysis-worker.js": [path.join(DIST, "analysis-worker.js"), "text/javascript; charset=utf-8"],
  "/pitch.js": [path.join(DIST, "pitch.js"), "text/javascript; charset=utf-8"]
};

async function serveStatic(req, res, url) {
  if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error: "Method not allowed." });
  if (url.pathname === "/healthz") {
    res.writeHead(200, { "content-type": "text/plain", "cache-control": "no-store" });
    return res.end("sample-forge");
  }
  if (url.pathname === "/" || url.pathname === "/index.html") {
    const html = await readFile(path.join(APP_ROOT, "ui", "index.html"));
    res.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-frame-options": "DENY",
      "content-security-policy":
        "default-src 'self'; img-src 'self' data:; media-src 'self' blob:; style-src 'self'; script-src 'self'; worker-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'",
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
  if (process.env.SAMPLE_FORGE_PREBUILT_UI !== "1" && uiIsStale()) {
    console.log("[forge] building the interface…");
    await buildUi();
  }
  const server = http.createServer(handler);
  server.on("error", (error) => {
    console.error(error.code === "EADDRINUSE" ? `Port ${PORT} is in use. Quit the other copy, or set SAMPLE_FORGE_PORT.` : error);
    process.exit(1);
  });

  let closing = false;
  const shutdown = () => {
    if (closing) return;
    closing = true;
    server.close();
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
  // The Mac app keeps a pipe on our stdin: if it dies without signalling us,
  // the pipe closes and the server goes with it instead of lingering.
  if (process.env.SAMPLE_FORGE_EXIT_ON_STDIN_CLOSE === "1") {
    process.stdin.on("end", shutdown);
    process.stdin.on("close", shutdown);
    process.stdin.resume();
  }

  server.listen(PORT, HOST, () => {
    console.log(`Sample Forge ready on http://${HOST}:${PORT}  (library: ${dataDir()}, exports: ${exportDir()})`);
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
    console.error("[forge] failed to start:", error);
    process.exit(1);
  });
}
