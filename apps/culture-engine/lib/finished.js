// Culture Engine — finished graphics: PNGs, JPEGs and videos made outside the
// engine, brought into a desk's review queue as they are.
//
// The engine never redraws them. Each graphic's files are copied into the data
// folder (<data>/finished/<dir>/) and served, downloaded and exported byte for
// byte; the desk's template pack does not touch them, and they take no photo.
// One import is one story (an item with source type "finished") holding its
// graphics, so the review queue groups them, and packaging that story again is
// refused: there is no text to write graphics from.
//
// Approval is the same human gate as for every other graphic. Nothing is posted.

import { copyFileSync, constants, mkdirSync, openSync, readSync, closeSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { dataDir } from "./paths.js";
import * as store from "./store.js";
import { finishedGate } from "./advisor.js";

const { CultureError } = store;

export const FINISHED_TEMPLATE = "finished";
export const FINISHED_SOURCE = "finished";

const IMAGE_TYPES = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg" };
const VIDEO_TYPES = { ".mp4": "video/mp4", ".m4v": "video/x-m4v", ".mov": "video/quicktime" };
const ASSET_TYPES = ["post", "carousel", "video"];

const MAX_GRAPHICS = 100;
const MAX_FILES = 20;
const MAX_FILE_BYTES = 300 * 1024 * 1024;
const MAX_CAPTION = 5000;
const DIR_PATTERN = /^cfin_[a-f0-9]{20}$/;

/** True for a graphic that was imported finished: served as stored, never drawn. */
export const isFinished = (asset) => (asset?.templateKey ?? asset?.template_key) === FINISHED_TEMPLATE && Boolean((asset?.payload || {}).finished);

/** The folder a finished graphic's files live in. The stored name is checked, so it cannot point elsewhere. */
export function finishedDir(dir) {
  if (!DIR_PATTERN.test(String(dir || ""))) throw new CultureError("finished_missing", "This graphic's files are missing.", 404);
  return path.join(dataDir(), "finished", dir);
}

/** What the review screen pages through: one entry per frame, an image or a video (with its poster, if any). */
export const finishedFrames = (asset) => (asset?.payload?.finished?.frames || []).filter((frame) => frame && frame.file);

/** Every stored file of a finished graphic, frames and posters, each once. */
export function finishedFiles(asset) {
  const fin = asset?.payload?.finished || {};
  return (fin.files || []).filter((file) => file && file.name);
}

/** The path of one stored file, looked up by name among the graphic's own files: never a path the caller made up. */
export function finishedFilePath(asset, name) {
  const file = finishedFiles(asset).find((f) => f.name === name);
  if (!file) return null;
  return { ...file, path: path.join(finishedDir(asset.payload.finished.dir), file.name) };
}

// ---------------------------------------------------------------------------
// Reading files
// ---------------------------------------------------------------------------

function head(file, bytes = 64 * 1024) {
  const fd = openSync(file, "r");
  try {
    const buffer = Buffer.alloc(bytes);
    const read = readSync(fd, buffer, 0, bytes, 0);
    return buffer.subarray(0, read);
  } finally {
    closeSync(fd);
  }
}

/** Width and height from a PNG's header or a JPEG's frame marker; null when they cannot be read. */
export function imageSize(buffer) {
  if (buffer.length >= 24 && buffer.readUInt32BE(0) === 0x89504e47) return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buffer.length) {
      if (buffer[i] !== 0xff) {
        i += 1;
        continue;
      }
      const marker = buffer[i + 1];
      const length = buffer.readUInt16BE(i + 2);
      // SOF0..SOF15, except DHT (C4), JPG (C8) and DAC (CC).
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: buffer.readUInt16BE(i + 7), height: buffer.readUInt16BE(i + 5) };
      i += 2 + length;
    }
  }
  return null;
}

/** The file's kind, from its extension, confirmed by its first bytes. */
function sniff(file, buffer) {
  const ext = path.extname(file).toLowerCase();
  if (IMAGE_TYPES[ext]) {
    const png = buffer.length >= 8 && buffer.readUInt32BE(0) === 0x89504e47;
    const jpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    if ((ext === ".png" && png) || (ext !== ".png" && jpeg)) return { kind: "image", type: IMAGE_TYPES[ext] };
  }
  if (VIDEO_TYPES[ext] && buffer.length >= 12 && buffer.toString("latin1", 4, 8) === "ftyp") return { kind: "video", type: VIDEO_TYPES[ext] };
  return null;
}

const safeName = (name) => path.basename(String(name)).replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+/, "").slice(-120) || "file";
const isCover = (name) => /(^|[-_.])cover$/i.test(path.basename(name, path.extname(name)));
const clean = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Check one file on disk: a regular file, small enough, and really the image or video its name says. */
function inspect(file) {
  const src = path.resolve(String(file || ""));
  if (!path.isAbsolute(String(file || ""))) throw new CultureError("finished_path", `Give each file as a full path on this Mac: ${file}`, 400, "files");
  let stat;
  try {
    stat = statSync(src);
  } catch {
    throw new CultureError("finished_path", `File not found: ${src}`, 400, "files");
  }
  if (!stat.isFile()) throw new CultureError("finished_path", `Not a file: ${src}`, 400, "files");
  if (stat.size > MAX_FILE_BYTES) throw new CultureError("finished_too_large", `Too large (over ${MAX_FILE_BYTES / 1024 / 1024} MB): ${src}`, 413, "files");
  const buffer = head(src);
  const kind = sniff(src, buffer);
  if (!kind) throw new CultureError("finished_type", `Only PNG, JPEG and MP4, M4V or MOV files can be imported, and their contents must match: ${src}`, 400, "files");
  return { src, bytes: stat.size, ...kind, ...(kind.kind === "image" ? imageSize(buffer) || {} : {}) };
}

/**
 * Plan one graphic from its files, in the order given. An image named
 * "...-cover" beside a video is that video's poster, not a frame. Every other
 * file is a frame. The type is a video when any frame is one, a carousel when
 * there is more than one image, otherwise a post, unless the caller says.
 */
export function planGraphic(input, index = 0) {
  const where = `Graphic ${index + 1}`;
  const files = Array.isArray(input?.files) ? input.files : [];
  if (!files.length) throw new CultureError("finished_files", `${where} has no files.`, 400, "files");
  if (files.length > MAX_FILES) throw new CultureError("finished_files", `${where} has more than ${MAX_FILES} files.`, 400, "files");
  const inspected = files.map(inspect);
  const hasVideo = inspected.some((f) => f.kind === "video");
  const used = new Set();
  const named = inspected.map((f) => {
    let name = safeName(f.src);
    for (let k = 2; used.has(name.toLowerCase()); k += 1) name = `${path.basename(safeName(f.src), path.extname(f.src))}-${k}${path.extname(f.src).toLowerCase()}`;
    used.add(name.toLowerCase());
    return { ...f, name };
  });
  const poster = hasVideo ? named.find((f) => f.kind === "image" && isCover(f.src)) : null;
  const frameFiles = named.filter((f) => f !== poster);
  const frames = frameFiles.map((f) => ({ file: f.name, kind: f.kind, type: f.type, ...(f.kind === "video" && poster ? { poster: poster.name } : {}) }));
  // A video's poster goes with the first video only.
  let posterUsed = false;
  for (const frame of frames) {
    if (frame.poster && posterUsed) delete frame.poster;
    if (frame.poster) posterUsed = true;
  }
  const images = frameFiles.filter((f) => f.kind === "image").length;
  const wanted = String(input.type || "").toLowerCase();
  const assetType = ASSET_TYPES.includes(wanted) ? wanted : hasVideo ? "video" : images > 1 ? "carousel" : "post";
  const first = [poster, ...frameFiles].find((f) => f?.width && f?.height);
  const size = /^\d{2,5}x\d{2,5}$/.test(String(input.size || "")) ? String(input.size) : first ? `${first.width}x${first.height}` : "";
  const captions = {};
  for (const [platform, text] of Object.entries(input.captions && typeof input.captions === "object" ? input.captions : {})) {
    if (!/^[a-z_]{1,24}$/.test(platform) || typeof text !== "string" || !text.trim()) continue;
    captions[platform] = text.trim().slice(0, MAX_CAPTION);
  }
  return {
    title: clean(input.title, 300) || `${where}`,
    series: clean(input.series, 80),
    headline: clean(input.headline || input.title, 500),
    format: clean(input.format, 40),
    size,
    assetType,
    captions,
    rights: clean(input.rights, 1500),
    files: named,
    frames
  };
}

/**
 * Bring finished graphics into a desk's review queue. Every file is checked
 * before anything is written, so a bad path imports nothing. Returns the story
 * and its graphics.
 */
export async function importFinished({ teamId, tenantId, title, sourceName, note, graphics }) {
  const list = Array.isArray(graphics) ? graphics : [];
  if (!list.length) throw new CultureError("finished_empty", "Give at least one graphic to import.", 400, "graphics");
  if (list.length > MAX_GRAPHICS) throw new CultureError("finished_too_many", `Import at most ${MAX_GRAPHICS} graphics at a time.`, 400, "graphics");
  const plans = list.map((g, k) => planGraphic(g, k));

  const storyTitle = clean(title, 300) || "Finished graphics";
  const { item } = await store.createItem({
    teamId,
    tenantId,
    item: {
      source_type: FINISHED_SOURCE,
      source_name: clean(sourceName, 120) || "Imported",
      title: storyTitle,
      raw_excerpt: clean(note, 2000) || `${plans.length} finished graphic${plans.length === 1 ? "" : "s"}, imported as made.`,
      published_at: new Date().toISOString(),
      category_tags: [],
      gate: finishedGate()
    }
  });
  await store.setItemStatus({ teamId, tenantId, id: item.id, status: "draft_ready" });

  const root = path.join(dataDir(), "finished");
  const written = [];
  try {
    const rows = plans.map((plan) => {
      const dir = store.newId("cfin");
      const folder = path.join(root, dir);
      mkdirSync(folder, { recursive: true });
      written.push(folder);
      for (const f of plan.files) copyFileSync(f.src, path.join(folder, f.name), constants.COPYFILE_EXCL);
      const files = plan.files.map((f) => ({ name: f.name, kind: f.kind, type: f.type, bytes: f.bytes, ...(f.width ? { width: f.width, height: f.height } : {}) }));
      return {
        asset_type: plan.assetType,
        template_key: FINISHED_TEMPLATE,
        franchise: plan.series ? plan.series.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60) : null,
        title: plan.title,
        hook: plan.headline,
        payload: { finished: { dir, frames: plan.frames, files, format: plan.format, size: plan.size }, franchise_name: plan.series, hook: plan.headline, title: plan.title },
        captions: plan.captions,
        rights_notes: plan.rights || "Imported as finished files: the engine did not make or check them. Confirm the rights to every image, clip and sound before posting."
      };
    });
    const assets = await store.createAssets({ teamId, tenantId, itemId: item.id, packageId: store.newId("cpkg"), assets: rows });
    return { item: { ...item, status: "draft_ready" }, assets };
  } catch (error) {
    for (const folder of written) rmSync(folder, { recursive: true, force: true });
    throw error;
  }
}
