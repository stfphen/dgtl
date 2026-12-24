// Slate — the local server: the page, the project API and the chat.
//
//   node server/server.mjs        (npm start; the Mac app runs this for you)
//
// Projects, their image libraries and their chats live in ~/.slate; exports go
// to ~/Documents/Slate. Bound to 127.0.0.1 only, and guarded so no website open
// in a browser can drive it:
//   - Host must be 127.0.0.1:<port> or localhost:<port> (blocks DNS rebinding)
//   - a foreign Origin is refused
//   - /api needs the per-launch session cookie (HttpOnly, SameSite=Strict)
//     that only loading the app itself sets
// The routes are in server/api.mjs; this file is the plumbing around them.

import crypto from "node:crypto";
import { readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { SlateError } from "../lib/errors.js";
import { APP_ROOT, dataDir, exportDir, isPortable } from "../lib/paths.js";
import { api, stopActiveChat } from "./api.mjs";
import { DIST, buildUi, uiIsStale } from "./build-ui.mjs";
import { json } from "./http.mjs";

export const PORT = Number(process.env.SLATE_PORT || 8797);
const HOST = "127.0.0.1";
const SESSION = crypto.randomBytes(24).toString("hex");
// Named per port: browsers share cookies across ports on one host, so two
// copies open side by side (the app and `npm run dev`) would sign each other out.
export const cookieName = (port) => `slate_session_${port}`;

// ---------------------------------------------------------------------------
// HTTP plumbing
// ---------------------------------------------------------------------------

function errorResponse(res, error) {
  if (error instanceof SlateError) return json(res, error.status, { error: error.message, code: error.code });
  console.error("[slate]", error);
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
    return res.end("slate");
  }
  if (url.pathname === "/" || url.pathname === "/index.html") {
    const page = await readFile(path.join(APP_ROOT, "ui", "index.html"), "utf8");
    // The portable copy has no Claude chat: ui/portable.js reads this mark and hides it.
    const html = isPortable() ? page.replace("<html ", "<html data-portable ") : page;
    res.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-frame-options": "DENY",
      "content-security-policy":
        "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'",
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
  if (!isPortable() && uiIsStale()) {
    console.log("[slate] building the interface…");
    await buildUi();
  }
  const server = http.createServer(handler);
  server.on("error", (error) => {
    console.error(error.code === "EADDRINUSE" ? `Port ${PORT} is in use. Quit the other copy, or set SLATE_PORT.` : error);
    process.exit(1);
  });

  let closing = false;
  const shutdown = () => {
    if (closing) return;
    closing = true;
    stopActiveChat(); // ends the Claude Code process of a turn in progress
    server.close();
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
  // The Mac app keeps a pipe on our stdin: if it dies without signalling us,
  // the pipe closes and the server goes with it instead of lingering.
  if (process.env.SLATE_EXIT_ON_STDIN_CLOSE === "1") {
    process.stdin.on("end", shutdown);
    process.stdin.on("close", shutdown);
    process.stdin.resume();
  }

  server.listen(PORT, HOST, () => {
    console.log(`Slate ready on http://${HOST}:${PORT}  (projects: ${dataDir()}, exports: ${exportDir()})`);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(APP_ROOT, "server", "server.mjs")) {
  main().catch((error) => {
    console.error("[slate] failed to start:", error);
    process.exit(1);
  });
}
