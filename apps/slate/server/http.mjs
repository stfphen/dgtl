// Small HTTP helpers shared by the server and its routes.

import { execFile } from "node:child_process";
import { SlateError } from "../lib/errors.js";

const MAX_JSON = 2_000_000;

export const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};

export async function readJson(req) {
  const type = String(req.headers["content-type"] || "");
  if (!/^application\/json\b/i.test(type)) throw new SlateError("json_required", "Send JSON.", 415);
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_JSON) throw new SlateError("body_too_large", "Request too large.", 413);
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return body && typeof body === "object" && !Array.isArray(body) ? body : {};
  } catch {
    throw new SlateError("invalid_json", "The request body is not valid JSON.", 400);
  }
}

export async function readBytes(req, limit) {
  const type = String(req.headers["content-type"] || "");
  if (!/^(application\/octet-stream|image\/)/i.test(type)) throw new SlateError("binary_required", "Send the file's bytes.", 415);
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new SlateError("file_too_large", "That file is too large.", 413);
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

// Finder is macOS only, and the tests set SLATE_NO_REVEAL so a run never opens windows on the desktop.
const canReveal = () => process.platform === "darwin" && process.env.SLATE_NO_REVEAL !== "1";

/** Show a file in Finder (a no-op where there is none). */
export function reveal(target) {
  if (!canReveal()) return Promise.resolve(false);
  return new Promise((resolve) => execFile("/usr/bin/open", ["-R", target], (error) => resolve(!error)));
}

export function openFolder(target) {
  if (!canReveal()) return Promise.resolve(false);
  return new Promise((resolve) => execFile("/usr/bin/open", [target], (error) => resolve(!error)));
}
