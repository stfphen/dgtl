// The line to DGTL Studio, the app that makes the animated reels (Universe) and
// the podcast (Podcast).
//
// This is the ONLY file in Slate that opens a connection, and it can only reach
// 127.0.0.1: the address is fixed here and never comes from the page, a project
// or a setting. Only the calls listed in CALLS go through. tests/universe.test.js
// and tests/brand.test.js hold it to that.
//
// The studio keeps every script, plan, reel and episode. Slate stores none of it.

import { execFile, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { request } from "node:http";
import os from "node:os";
import path from "node:path";
import { SlateError } from "./errors.js";

const HOST = "127.0.0.1";
const IDLE_MINUTES = "30";
const ID = "[a-z0-9][a-z0-9-]{0,63}";
const CALLS = [
  /^GET (state|episodes|jobs|podcast)$/,
  /^POST (episodes|season|prompt|scripts|jobs|reveal|open|series|podcast|podcast-refresh)$/,
  new RegExp(`^(GET|PATCH|DELETE) episode/${ID}$`),
  new RegExp(`^(GET|POST|PATCH|DELETE) podcast/${ID}$`),
  new RegExp(`^POST shape/${ID}$`),
  new RegExp(`^PUT series/${ID}$`),
  new RegExp(`^DELETE jobs/${ID}$`)
];
const MEDIA = [/^out\/(?!\.|.*\/\.)[\w .\-/]+\.(webp|jpg|png|mp4)$/, new RegExp(`^podcast/${ID}/(episode|scratch)\\.mp3$`)];
const PASS = ["content-type", "content-length", "content-range", "accept-ranges"];

/** Where the studio said it lives, the last time it ran. Null when it never has on this Mac. */
export function studioHome() {
  try {
    const file = process.env.SLATE_STUDIO_FILE || path.join(os.homedir(), ".dgtl-studio", "where.json");
    const { server, node, port } = JSON.parse(readFileSync(file, "utf8"));
    if (typeof server !== "string" || !server.endsWith(path.join("universe", "studio", "server.mjs")) || !existsSync(server)) return null;
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
    return { server, port, node: typeof node === "string" && path.basename(node) === "node" && existsSync(node) ? node : process.execPath };
  } catch {
    return null;
  }
}

function call(port, method, target, { body, range, timeout = 330_000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const headers = { ...(payload ? { "content-type": "application/json", "content-length": payload.length } : {}), ...(range ? { range } : {}) };
    const req = request({ host: HOST, port, method, path: target, headers, timeout }, resolve);
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end(payload);
  });
}

async function answers(port) {
  try {
    const res = await call(port, "GET", "/healthz", { timeout: 1500 });
    let text = "";
    for await (const chunk of res) text += chunk;
    return JSON.parse(text).app === "dgtl-studio";
  } catch {
    return false;
  }
}

export async function studioStatus() {
  const home = studioHome();
  return { installed: Boolean(home), running: home ? await answers(home.port) : false };
}

/** Open the DGTL Studio app behind Slate, if this Mac has it. It holds its own permission to read the project's folder. */
function openApp() {
  if (process.platform !== "darwin" || process.env.SLATE_STUDIO_FILE) return Promise.resolve(false);
  return new Promise((resolve) => execFile("/usr/bin/open", ["-g", "-b", "io.dgtl.studio"], { timeout: 5000 }, (error) => resolve(!error)));
}

/** Start the studio: its app, or its server in the background, which closes itself after half an hour with nothing to do. */
export async function startStudio() {
  const home = studioHome();
  if (!home) throw new SlateError("studio_missing", "DGTL Studio has not been opened on this Mac yet. Open it once, then try again.", 404);
  if (await answers(home.port)) return { installed: true, running: true };
  const PATH = [process.env.PATH, "/usr/local/bin", "/opt/homebrew/bin", path.join(os.homedir(), ".local", "bin")].filter(Boolean).join(":");
  if (await openApp()) {
    for (let i = 0; i < 60; i++) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      if (await answers(home.port)) return { installed: true, running: true };
    }
    throw new SlateError("studio_failed", "DGTL Studio is still opening. If macOS asks whether it may use a folder, choose Allow, then try again.", 502);
  }
  // A clean environment. USER is needed: without it the studio's Claude Code cannot find this Mac's sign-in.
  const child = spawn(home.node, [home.server], { detached: true, stdio: "ignore", env: { HOME: os.homedir(), USER: os.userInfo().username, LOGNAME: os.userInfo().username, TMPDIR: os.tmpdir(), LANG: "en_US.UTF-8", PATH, STUDIO_IDLE: IDLE_MINUTES } });
  let failed = false;
  child.on("error", () => (failed = true));
  child.on("exit", () => (failed = true));
  child.unref();
  for (let i = 0; i < 40 && !failed; i++) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    if (await answers(home.port)) return { installed: true, running: true };
  }
  throw new SlateError("studio_failed", "DGTL Studio did not start. Open it from its own folder to see why.", 502);
}

/** Pass one listed call on to the studio and stream its answer back. */
export async function relay(res, method, target, { body, range } = {}) {
  const media = method === "GET" && MEDIA.some((rule) => rule.test(target));
  if (!media && !CALLS.some((rule) => rule.test(`${method} ${target}`))) throw new SlateError("not_found", "Not found.", 404);
  const home = studioHome();
  if (!home) throw new SlateError("studio_missing", "DGTL Studio has not been opened on this Mac yet.", 404);
  let answer;
  try {
    const safe = target.split("/").map(encodeURIComponent).join("/");
    answer = await call(home.port, method, media ? `/${safe}` : `/api/${safe}`, { body, range });
  } catch {
    throw new SlateError("studio_closed", "DGTL Studio is not running.", 503);
  }
  const headers = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
  for (const name of PASS) if (answer.headers[name]) headers[name] = answer.headers[name];
  res.writeHead(answer.statusCode || 502, headers);
  res.on("close", () => answer.destroy());
  answer.on("error", () => res.destroy());
  answer.pipe(res);
}
