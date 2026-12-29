// Culture Engine — ClipVault as a photo source: the owner's own photos. Read-only, always.
//
// ClipVault is a separate local app that indexes the owner's photos and videos
// where they lie, on this Mac and on external drives. A desk whose profile says
// `clipvault: true` gets it in the photo picker, beside its own library.
//
// What this file may do, and nothing else:
//   - GET the five things in CALLS from ClipVault's local API, at 127.0.0.1
//     only. The host is fixed here and never comes from the page, a desk or a
//     setting; CLIPVAULT_PORT moves the port (8000). ClipVault has to be open:
//     its index is never opened from here.
//   - Read one photo's file, at the path ClipVault's own index gives for an id,
//     and only inside a folder ClipVault watches. The page sends an id, never a
//     path, and a path never goes back to the page or into a stored graphic.
//   - Make an upright JPEG copy, no more than 2000px across, in a temp folder
//     (macOS's sips) of a file resvg cannot draw as it is: camera raw, TIFF,
//     HEIC, anything large, anything turned on its side.
//
// It never writes to ClipVault, to its index or to a file it finds, and it
// never asks for a video. Picking is for the app window only: server.mjs keeps
// the MCP token away from it, the chat has no photo tool, and Auto photo never
// searches it (lib/settings.js PHOTO_SOURCES does not list it).

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { CultureError } from "./store.js";

const sh = promisify(execFile);
const HOST = "127.0.0.1";
const ID = "[0-9a-f]{32}";
export const CLIPVAULT_ID = new RegExp(`^${ID}$`);
// Every request this file can make. All are reads without side effects.
const CALLS = [/^\/api\/health$/, /^\/api\/folders$/, /^\/api\/assets\?[A-Za-z0-9_=&%.+*-]*$/, new RegExp(`^/api/assets/${ID}$`), new RegExp(`^/api/assets/${ID}/thumbnail$`)];
const PER_PAGE = 24;
const MAX_PAGES = 50;
const LONG_EDGE = 2000;
// A JPEG or PNG no bigger than this, no wider than AS_IS_EDGE and upright is drawn as it is.
const AS_IS_BYTES = 12 * 1024 * 1024;
const AS_IS_EDGE = 2400;
// A scanned TIFF or a camera raw runs to hundreds of MB; past this nothing is opened.
const MAX_SOURCE_BYTES = 400 * 1024 * 1024;
const SIPS = "/usr/bin/sips";

const port = () => {
  const p = Number(process.env.CLIPVAULT_PORT);
  return Number.isInteger(p) && p >= 1024 && p <= 65535 ? p : 8000;
};

const closed = () => new CultureError("clipvault_closed", "ClipVault is not open. Open ClipVault, then search again.", 409);

async function get(target, { timeout = 8000, max = 4 * 1024 * 1024, raw = false } = {}) {
  if (!CALLS.some((call) => call.test(target))) throw new Error(`clipvault: ${target} is not a request this app makes`);
  let response;
  let buffer;
  try {
    // redirect: "error", so whatever answers on that port cannot send the request anywhere else.
    response = await fetch(`http://${HOST}:${port()}${target}`, { method: "GET", redirect: "error", headers: { accept: raw ? "image/jpeg,image/png" : "application/json" }, signal: AbortSignal.timeout(timeout) });
    buffer = Buffer.from(await response.arrayBuffer());
  } catch {
    throw closed();
  }
  if (response.status === 404) throw new CultureError("photo_not_found", "ClipVault no longer has that photo.", 404);
  if (!response.ok) throw new CultureError("clipvault_unavailable", `ClipVault answered ${response.status}. Try again, or search for something else.`, 502);
  if (buffer.length > max) throw new CultureError("clipvault_unavailable", "ClipVault sent more than expected.", 502);
  if (raw) return buffer;
  try {
    return JSON.parse(buffer.toString("utf8"));
  } catch {
    throw new CultureError("clipvault_unavailable", "ClipVault's answer could not be read.", 502);
  }
}

// Asked on every open of the picker, so the answer is kept for a few seconds.
let health = { at: 0, ok: false, port: 0 };

/** Whether ClipVault is open on this Mac right now. */
export async function clipvaultReady() {
  if (health.port === port() && Date.now() - health.at < 4000) return health.ok;
  let ok = false;
  try {
    ok = (await get("/api/health", { timeout: 1500 }))?.status === "ok";
  } catch {
    ok = false;
  }
  health = { at: Date.now(), ok, port: port() };
  return ok;
}

let watched = { at: 0, roots: [], port: 0 };

/** The folders ClipVault watches: the only places a photo's file is read from. */
async function folders() {
  if (watched.port === port() && Date.now() - watched.at < 30_000) return watched.roots;
  const data = await get("/api/folders");
  const roots = (Array.isArray(data?.items) ? data.items : []).map((f) => String(f?.path || "")).filter((p) => path.isAbsolute(p) && p !== path.sep).map((p) => path.resolve(p));
  watched = { at: Date.now(), roots, port: port() };
  return roots;
}

async function insideWatched(file) {
  const full = path.resolve(file);
  return (await folders()).some((root) => full.startsWith(`${root}${path.sep}`));
}

/** For tests: forget what was learned about a ClipVault that has since changed. */
export function __forgetClipvaultForTests() {
  health = { at: 0, ok: false, port: 0 };
  watched = { at: 0, roots: [], port: 0 };
}

const num = (value) => (Number(value) > 0 ? Math.round(Number(value)) : null);

/** A ClipVault photo as the record lib/media.js stores. `localFile` and `offline` never reach a stored graphic. */
function record(asset, owner) {
  const file = String(asset.file_path || "");
  const who = String(owner || "The desk");
  return {
    provider: "clipvault",
    id: String(asset.id),
    title: String(asset.file_name || path.basename(file)).slice(0, 200),
    // The folder it sits in: the nearest thing to a caption a camera file has.
    folder: path.basename(path.dirname(file)).slice(0, 80),
    thumb: `/api/media/clipvault?id=${encodeURIComponent(String(asset.id))}`,
    width: num(asset.width),
    height: num(asset.height),
    // Who took it is not recorded either. `source` is the desk it was picked for.
    creator: null,
    creatorUrl: null,
    pageUrl: null,
    source: who,
    // "owned" draws no credit, like a desk's library. But ClipVault holds whatever is in the folders
    // it watches (client shoots, downloads), so nothing here says the photo is the desk's: the
    // label, the attribution and the rights note all say it is unchecked.
    license: "owned",
    licenseName: "From ClipVault",
    licenseUrl: null,
    // Nobody has written down who is in a camera file either.
    pictured: "",
    offline: !existsSync(file),
    localFile: file
  };
}

const isPhoto = (asset) => asset && CLIPVAULT_ID.test(String(asset.id || "")) && asset.media_type === "photo" && path.isAbsolute(String(asset.file_path || ""));

/** A page of photos. No words asks for the library as ClipVault lists it. Videos are never asked for. */
export async function searchClipvault({ q = "", page = 1, orientation } = {}, owner) {
  const pageNo = Math.min(Math.max(Number.parseInt(page, 10) || 1, 1), MAX_PAGES);
  const params = new URLSearchParams({ media_type: "photo", limit: String(PER_PAGE), offset: String((pageNo - 1) * PER_PAGE) });
  const words = String(q || "").trim().slice(0, 100);
  if (words) params.set("q", words);
  const shape = { portrait: "portrait", landscape: "landscape", squarish: "square" }[orientation];
  if (shape) params.set("orientation", shape);
  const data = await get(`/api/assets?${params}`);
  const results = (Array.isArray(data?.items) ? data.items : []).filter(isPhoto).map((asset) => record(asset, owner));
  return { page: pageNo, totalPages: Math.min(Math.ceil((Number(data?.total) || 0) / PER_PAGE) || 1, MAX_PAGES), results };
}

/** One photo by its ClipVault id, looked up again in ClipVault's own index. */
export async function lookupClipvault(id, owner) {
  const photoId = String(id || "").trim();
  if (!CLIPVAULT_ID.test(photoId)) throw new CultureError("invalid_photo", "That is not a photo id.", 400, "photoId");
  const asset = await get(`/api/assets/${photoId}`);
  if (!isPhoto(asset)) throw new CultureError("photo_not_found", "That is not a photo in ClipVault.", 404);
  return record(asset, owner);
}

function sniff(buffer) {
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { ext: "jpg", mime: "image/jpeg" };
  if (buffer.length > 8 && buffer.readUInt32BE(0) === 0x89504e47) return { ext: "png", mime: "image/png" };
  return null;
}

/** The small preview ClipVault already made of a photo, for the picker. */
export async function clipvaultThumbnail(id) {
  const photoId = String(id || "").trim();
  if (!CLIPVAULT_ID.test(photoId)) throw new CultureError("invalid_photo", "That is not a photo id.", 400, "id");
  const buffer = await get(`/api/assets/${photoId}/thumbnail`, { raw: true, max: 3 * 1024 * 1024 });
  const kind = sniff(buffer);
  if (!kind) throw new CultureError("photo_not_found", "ClipVault has no preview of that photo.", 404);
  return { buffer, mime: kind.mime };
}

/**
 * Where a JPEG says which way up it is: { value 1-8, offset, le }, or null
 * when it does not say. resvg draws the pixels as they are stored, so a photo
 * a phone or camera marked "turn me" has to be turned before it is kept.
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
  if (process.platform !== "darwin" || !existsSync(SIPS)) throw new CultureError("photo_not_drawable", "That photo has to be converted first, and this app only does that on a Mac. Pick a JPEG or PNG under 12 MB.", 422);
  const dir = await mkdtemp(path.join(os.tmpdir(), "culture-clipvault-"));
  const out = path.join(dir, "photo.jpg");
  const sips = (...args) => sh(SIPS, args, { timeout: 120_000 });
  try {
    // -Z resamples to exactly that size, so a smaller photo would be blown up: ask first (-g only reads).
    const { stdout } = await sips("-g", "pixelWidth", "-g", "pixelHeight", file);
    const edges = [...String(stdout).matchAll(/pixel(?:Width|Height): (\d+)/g)].map((m) => Number(m[1]));
    const shrink = edges.length === 2 && Math.max(...edges) <= LONG_EDGE ? [] : ["-Z", String(LONG_EDGE)];
    // --out, always: without it sips rewrites the file it is given. The original is only ever read.
    await sips(...shrink, "-s", "format", "jpeg", "-s", "formatOptions", "85", file, "--out", out);
    // sips keeps the camera's "turn me" mark and leaves the pixels lying down. `out` is our own copy.
    for (const step of TURNS[jpegOrientation(await readFile(out))?.value] || []) await sips(...step, "-s", "formatOptions", "85", out);
    const buffer = markUpright(await readFile(out));
    if (sniff(buffer)?.mime !== "image/jpeg") throw new Error("not a JPEG");
    return { buffer, ext: "jpg", mime: "image/jpeg" };
  } catch {
    throw new CultureError("photo_not_drawable", "That photo could not be opened. Pick another one.", 422);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * A picked photo's bytes, as something resvg can draw: { buffer, ext, mime }.
 * `photo` is a record from lookupClipvault, so its path came from ClipVault's
 * index a moment ago and not from the page.
 */
export async function readClipvaultPhoto(photo) {
  const file = String(photo?.localFile || "");
  if (!path.isAbsolute(file) || !(await insideWatched(file))) throw new CultureError("photo_not_found", "That photo is not in a folder ClipVault watches.", 404);
  let info;
  try {
    info = await stat(file);
  } catch {
    throw new CultureError("photo_offline", "That photo's drive is not connected. Plug it in, then pick the photo again.", 409);
  }
  if (!info.isFile()) throw new CultureError("photo_not_found", "That photo is not in a folder ClipVault watches.", 404);
  if (info.size > MAX_SOURCE_BYTES) throw new CultureError("photo_too_large", `That file is too large (over ${Math.round(MAX_SOURCE_BYTES / 1048576)} MB).`, 422);
  if (info.size <= AS_IS_BYTES && photo.width && photo.height && Math.max(photo.width, photo.height) <= AS_IS_EDGE) {
    const buffer = await readFile(file);
    const kind = sniff(buffer);
    if (kind && (kind.mime === "image/png" || (jpegOrientation(buffer)?.value || 1) === 1)) return { buffer, ...kind };
  }
  return uprightCopy(file);
}
