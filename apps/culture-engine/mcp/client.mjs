// How the MCP server reaches the running Culture Engine.
//
// The app owns the database (PGlite is single-process), so the MCP server
// never opens it: it calls the app's own API on 127.0.0.1, exactly as the
// window does. The app writes its port and a per-launch bearer token to
// <data dir>/mcp.json (mode 0600) when it starts and removes it when it quits;
// the token is read fresh on every call, so a restart is picked up without
// restarting this process.

import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export class CultureApiError extends Error {
  constructor(message, status = 0, code = "") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * The data dir of the copy to drive: CULTURE_DATA_DIR, else ~/.culture-engine
 * (the Mac app). A relative path is taken from apps/culture-engine, which is
 * where `npm run dev` keeps its copy (.culture-engine).
 */
export function dataDir(env = process.env) {
  const dir = env.CULTURE_DATA_DIR;
  if (!dir) return path.join(os.homedir(), ".culture-engine");
  const expanded = dir.replace(/^~(?=$|\/)/, os.homedir());
  return path.isAbsolute(expanded) ? expanded : path.resolve(APP_ROOT, expanded);
}

export function connection(env = process.env) {
  const file = path.join(dataDir(env), "mcp.json");
  let info;
  try {
    info = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new CultureApiError(`The Culture Engine is not running (no ${file}). Open the app, or start the dev copy with npm run dev and set CULTURE_DATA_DIR=.culture-engine.`);
    }
    throw new CultureApiError(`Could not read ${file}: ${error.message}`);
  }
  const port = Number(info.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535 || typeof info.token !== "string" || info.token.length < 32) {
    throw new CultureApiError(`${file} is not a Culture Engine connection file.`);
  }
  return { port, token: info.token, file };
}

/**
 * One API call. JSON in and out unless `raw` is set, in which case the
 * response body comes back as a Buffer with its headers.
 */
export async function request(method, route, { query, body, raw = false, timeoutMs = 120_000, env } = {}) {
  const { port, token } = connection(env);
  // The app takes only JSON on a write, even an empty one.
  if (body === undefined && (method === "POST" || method === "PATCH")) body = {};
  const url = new URL(`/api${route}`, `http://127.0.0.1:${port}`);
  for (const [key, value] of Object.entries(query || {})) {
    if (value === undefined || value === null || value === "") continue;
    for (const v of Array.isArray(value) ? value : [value]) url.searchParams.append(key, String(v));
  }
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: raw ? "*/*" : "application/json",
        ...(body !== undefined ? { "content-type": "application/json" } : {})
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (error) {
    if (error?.name === "TimeoutError") throw new CultureApiError(`The app did not answer within ${Math.round(timeoutMs / 1000)}s.`);
    const code = error?.cause?.code;
    if (code === "ECONNREFUSED") throw new CultureApiError(`Nothing is listening on 127.0.0.1:${port}. The app has quit (its mcp.json is stale): open it again.`);
    throw new CultureApiError(`Could not reach the app on 127.0.0.1:${port}: ${error?.message || error}`);
  }
  if (raw && response.ok) {
    return { buffer: Buffer.from(await response.arrayBuffer()), headers: response.headers };
  }
  const text = await response.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text.slice(0, 300) };
  }
  if (!response.ok) throw new CultureApiError(data.error || `HTTP ${response.status}`, response.status, data.code || "");
  return data;
}
