// The line to ClipVault, the owner's footage library on this Mac. Read-only, always.
//
// ClipVault is a separate local app that indexes photos and videos where they
// lie, on this Mac and on external drives. The library's "From ClipVault"
// picker searches its photos and copies one into the project, through the same
// door as a dropped file (lib/assets.js addAsset).
//
// With lib/universe.js, this is one of the two files in Slate that open a
// connection, and it can only reach 127.0.0.1: the address is fixed here and
// never comes from the page, a project or a setting (CLIPVAULT_PORT moves the
// port, 8000). Only the GETs listed in CALLS go through. tests/clipvault.test.js
// and tests/brand.test.js hold it to that.
//
// What else it may do, and nothing more:
//   - Read one photo's file, at the path ClipVault's own index gives for an id,
//     and only inside a folder ClipVault watches. The page sends an id, never a
//     path, and no path goes back to the page or into a project.
//   - Make an upright JPEG copy, no more than LONG_EDGE across, in a temp folder
//     (macOS's sips) of a file the library cannot take as it is: camera raw,
//     TIFF, HEIC, anything large, anything turned on its side.
//
// It never writes to ClipVault, to its index or to a file it finds, never opens
// that index (ClipVault has to be open), and never asks for a video. The chat
// has no tool for it: picking is a person's click in the window.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { request } from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { sniffImage } from "./assets.js";
import { SlateError } from "./errors.js";

const sh = promisify(execFile);
const HOST = "127.0.0.1";
const ID = "[0-9a-f]{32}";
export const CLIPVAULT_ID = new RegExp(`^${ID}$`);
// Every request this file can make. All are reads without side effects.
const CALLS = [/^\/api\/health$/, /^\/api\/folders$/, /^\/api\/assets\?[A-Za-z0-9_=&%.+*-]*$/, new RegExp(`^/api/assets/${ID}$`), new RegExp(`^/api/assets/${ID}/thumbnail$`)];
const PER_PAGE = 24;
const MAX_PAGES = 50;
const LONG_EDGE = 2400;
// An image the library takes, no bigger than this, no wider than AS_IS_EDGE and upright, is copied as it is.
const AS_IS_BYTES = 8 * 1024 * 1024;
const AS_IS_EDGE = 3000;
// A scanned TIFF or a camera raw runs to hundreds of MB; past this nothing is opened.
const MAX_SOURCE_BYTES = 400 * 1024 * 1024;
const SIPS = "/usr/bin/sips";

const port = () => {
  const p = Number(process.env.CLIPVAULT_PORT);
  return Number.isInteger(p) && p >= 1024 && p <= 65535 ? p : 8000;
};

const closed = () => new SlateError("clipvault_closed", "ClipVault is not open. Open ClipVault, then search again.", 409);

function get(target, { timeout = 8000, max = 4 * 1024 * 1024 } = {}) {
  if (!CALLS.some((call) => call.test(target))) return Promise.reject(new Error(`clipvault: ${target} is not a request this app makes`));
  return new Promise((resolve, reject) => {
    // node:http follows no redirect, so whatever answers on that port cannot send the request anywhere else.
    const req = request({ host: HOST, port: port(), method: "GET", path: target, headers: { accept: "application/json, image/jpeg, image/png" }, timeout }, (res) => {
      const chunks = [];
      let size = 0;
      res.on("data", (chunk) => {
        size += chunk.length;
        if (size > max) req.destroy(new Error("too much"));
        else chunks.push(chunk);
      });
      res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end();
  });
}

async function answer(target, options) {
  let res;
  try {
    res = await get(target, options);
  } catch (error) {
    if (/not a request this app makes/.test(error?.message || "")) throw error;
    throw closed();
  }
  if (res.status === 404) throw new SlateError("photo_not_found", "ClipVault no longer has that photo.", 404);
  if (res.status !== 200) throw new SlateError("clipvault_unavailable", `ClipVault answered ${res.status}. Try again, or search for something else.`, 502);
  return res.body;
}

async function getJson(target, options) {
  const body = await answer(target, options);
  try {
    return JSON.parse(body.toString("utf8"));
  } catch {
    throw new SlateError("clipvault_unavailable", "ClipVault's answer could not be read.", 502);
  }
}

// Asked each time the library opens, so the answer is kept for a few seconds.
let health = { at: 0, ok: false, port: 0 };
let watched = { at: 0, roots: [], port: 0 };

/** For tests: forget what was learned about a ClipVault that has since changed. */
export function __forgetClipvaultForTests() {
  health = { at: 0, ok: false, port: 0 };
  watched = { at: 0, roots: [], port: 0 };
}

async function isOpen() {
  if (health.port === port() && Date.now() - health.at < 4000) return health.ok;
  let ok = false;
  try {
    ok = (await getJson("/api/health", { timeout: 1500 }))?.status === "ok";
  } catch {
    ok = false;
  }
  health = { at: Date.now(), ok, port: port() };
  return ok;
}

/** Whether ClipVault has ever run on this Mac (its data folder is there), and whether it is open now. */
export async function clipvaultStatus() {
  const home = process.env.CLIPVAULT_DATA_DIR || path.join(os.homedir(), ".clipvault");
  const open = await isOpen();
  return { installed: open || existsSync(home), open };
}

/** The folders ClipVault watches: the only places a photo's file is read from. */
async function folders() {
  if (watched.port === port() && Date.now() - watched.at < 30_000) return watched.roots;
  const data = await getJson("/api/folders");
  const roots = (Array.isArray(data?.items) ? data.items : []).map((f) => String(f?.path || "")).filter((p) => path.isAbsolute(p) && p !== path.sep).map((p) => path.resolve(p));
  watched = { at: Date.now(), roots, port: port() };
  return roots;
}

async function insideWatched(file) {
  const full = path.resolve(file);
  return (await folders()).some((root) => full.startsWith(`${root}${path.sep}`));
}

const num = (value) => (Number(value) > 0 ? Math.round(Number(value)) : null);
const isPhoto = (asset) => asset && CLIPVAULT_ID.test(String(asset.id || "")) && asset.media_type === "photo" && path.isAbsolute(String(asset.file_path || ""));
const nameOf = (asset) => String(asset.file_name || path.basename(String(asset.file_path || ""))).slice(0, 160);

/** What the page may know of a photo: its id, its name, the folder it sits in. Never its path. */
function card(asset) {
  const file = String(asset.file_path);
  return { id: String(asset.id), name: nameOf(asset), folder: path.basename(path.dirname(file)).slice(0, 80), width: num(asset.width), height: num(asset.height), offline: !existsSync(file) };
}

/** A page of photos. No words asks for the library as ClipVault lists it. Videos are never asked for. */
export async function searchClipvault({ q = "", page = 1 } = {}) {
  const pageNo = Math.min(Math.max(Number.parseInt(page, 10) || 1, 1), MAX_PAGES);
  const params = new URLSearchParams({ media_type: "photo", limit: String(PER_PAGE), offset: String((pageNo - 1) * PER_PAGE) });
  const words = String(q || "").trim().slice(0, 100);
  if (words) params.set("q", words);
  const data = await getJson(`/api/assets?${params}`);
  return { page: pageNo, totalPages: Math.min(Math.ceil((Number(data?.total) || 0) / PER_PAGE) || 1, MAX_PAGES), results: (Array.isArray(data?.items) ? data.items : []).filter(isPhoto).map(card) };
}

const photoId = (id, field = "photoId") => {
  const value = String(id || "").trim();
  if (!CLIPVAULT_ID.test(value)) throw Object.assign(new SlateError("invalid_photo", "That is not a photo id."), { field });
  return value;
};

/** The small preview ClipVault already made of a photo, for the picker. */
export async function clipvaultThumbnail(id) {
  const buffer = await answer(`/api/assets/${photoId(id, "id")}/thumbnail`, { max: 3 * 1024 * 1024 });
  const kind = sniffImage(buffer);
  if (!kind || !["image/jpeg", "image/png"].includes(kind.mime)) throw new SlateError("photo_not_found", "ClipVault has no preview of that photo.", 404);
  return { buffer, mime: kind.mime };
}

/**
 * Where a JPEG says which way up it is: { value 1-8, offset, le }, or null
 * when it does not say. A copy is stood upright before it is kept, so the
 * picture reads the same in the page, in an export and in a generator.
 */
export function jpegOrientation(buffer) {
  if (!(buffer?.length > 4 && buffer[0] === 0xff && buffer[1] === 0xd8)) return null;
  let p = 2;
  while (p + 4 <= buffer.length && buffer[p] === 0xff) {
    const marker = buffer[p + 1];
    if (marker === 0xff) {
      p += 1;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return null;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      p += 2;
      continue;
    }
    const size = buffer.readUInt16BE(p + 2);
    if (marker === 0xe1 && buffer.toString("latin1", p + 4, p + 10) === "Exif\0\0") {
      const tiff = p + 10;
      const end = Math.min(p + 2 + size, buffer.length);
      const order = buffer.toString("latin1", tiff, tiff + 2);
      if (tiff + 8 > end || (order !== "II" && order !== "MM")) return null;
      const le = order === "II";
      const u16 = (at) => (le ? buffer.readUInt16LE(at) : buffer.readUInt16BE(at));
      const ifd = tiff + (le ? buffer.readUInt32LE(tiff + 4) : buffer.readUInt32BE(tiff + 4));
      if (ifd + 2 > end) return null;
      const count = u16(ifd);
      for (let i = 0; i < count; i += 1) {
        const entry = ifd + 2 + i * 12;
        if (entry + 12 > end) return null;
        if (u16(entry) !== 0x0112) continue;
        const value = u16(entry + 8);
        return value >= 1 && value <= 8 ? { value, offset: entry + 8, le } : null;
      }
      return null;
    }
    p += 2 + size;
  }
  return null;
}

/** The same JPEG saying it is upright, once its pixels are. */
export function markUpright(buffer) {
  const o = jpegOrientation(buffer);
  if (!o || o.value === 1) return buffer;
  const copy = Buffer.from(buffer);
  if (o.le) copy.writeUInt16LE(1, o.offset);
  else copy.writeUInt16BE(1, o.offset);
  return copy;
}

// What sips does to our copy to stand each orientation upright (clockwise turns, then a mirror).
const TURNS = { 2: [["-f", "horizontal"]], 3: [["-r", "180"]], 4: [["-f", "vertical"]], 5: [["-r", "90"], ["-f", "horizontal"]], 6: [["-r", "90"]], 7: [["-r", "270"], ["-f", "horizontal"]], 8: [["-r", "270"]] };

async function uprightCopy(file) {
  if (process.platform !== "darwin" || !existsSync(SIPS)) throw new SlateError("photo_not_usable", "That photo has to be converted first, and Slate only does that on a Mac. Pick a JPEG or PNG under 8 MB.", 422);
  const dir = await mkdtemp(path.join(os.tmpdir(), "slate-clipvault-"));
  const out = path.join(dir, "photo.jpg");
  const sips = (...args) => sh(SIPS, args, { timeout: 120_000 });
  try {
    // -Z resamples to exactly that size, so a smaller photo would be blown up: ask first (-g only reads).
    const { stdout } = await sips("-g", "pixelWidth", "-g", "pixelHeight", file);
    const edges = [...String(stdout).matchAll(/pixel(?:Width|Height): (\d+)/g)].map((m) => Number(m[1]));
    const shrink = edges.length === 2 && Math.max(...edges) <= LONG_EDGE ? [] : ["-Z", String(LONG_EDGE)];
    // --out, always: without it sips rewrites the file it is given. The original is only ever read.
    await sips(...shrink, "-s", "format", "jpeg", "-s", "formatOptions", "88", file, "--out", out);
    // sips keeps the camera's "turn me" mark and leaves the pixels lying down. `out` is our own copy.
    for (const step of TURNS[jpegOrientation(await readFile(out))?.value] || []) await sips(...step, "-s", "formatOptions", "88", out);
    const buffer = markUpright(await readFile(out));
    if (sniffImage(buffer)?.mime !== "image/jpeg") throw new Error("not a JPEG");
    return buffer;
  } catch {
    throw new SlateError("photo_not_usable", "That photo could not be opened. Pick another one.", 422);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * One photo's bytes, as an image the library takes: { bytes, name }. The id is
 * looked up again in ClipVault's own index, so the path read here never came
 * from the page.
 */
export async function readClipvaultPhoto(id) {
  const asset = await getJson(`/api/assets/${photoId(id)}`);
  if (!isPhoto(asset)) throw new SlateError("photo_not_found", "That is not a photo in ClipVault.", 404);
  const file = String(asset.file_path);
  if (!(await insideWatched(file))) throw new SlateError("photo_not_found", "That photo is not in a folder ClipVault watches.", 404);
  let info;
  try {
    info = await stat(file);
  } catch {
    throw new SlateError("photo_offline", "That photo's drive is not connected. Plug it in, then pick the photo again.", 409);
  }
  if (!info.isFile()) throw new SlateError("photo_not_found", "That photo is not in a folder ClipVault watches.", 404);
  if (info.size > MAX_SOURCE_BYTES) throw new SlateError("file_too_large", `That file is too large (over ${Math.round(MAX_SOURCE_BYTES / 1048576)} MB).`, 413);
  const name = nameOf(asset);
  const [width, height] = [num(asset.width), num(asset.height)];
  if (info.size <= AS_IS_BYTES && width && height && Math.max(width, height) <= AS_IS_EDGE) {
    const bytes = await readFile(file);
    const kind = sniffImage(bytes);
    if (kind && (kind.mime !== "image/jpeg" || (jpegOrientation(bytes)?.value || 1) === 1)) return { bytes, name };
  }
  return { bytes: await uprightCopy(file), name: `${name.replace(/\.[A-Za-z0-9]{2,5}$/, "")}.jpg` };
}
