// The image library: every picture a project holds, kept once.
//
// A file is named by the SHA-256 of its bytes, so dropping the same image twice
// stores it once and every node that shows it points at the same file. The
// index (assets.json) keeps a name, tags and the recipe: the prompt pack that
// made the picture, which is how the library answers "do we already have this?"
// (lib/shared/prompts.js). Where an image is used is read off the nodes, never
// stored here, so the two can't disagree.

import crypto from "node:crypto";
import { mkdir, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { SlateError } from "./errors.js";
import { dataDir } from "./paths.js";
import { isAssetId, line } from "./shared/model.js";
import { compilePack, recipeFor } from "./shared/prompts.js";
import * as store from "./store.js";

export const MAX_IMAGE_BYTES = 40 * 1024 * 1024;
export const MAX_ASSETS = 3000;

const ascii = (b, from, to) => String.fromCharCode(...b.subarray(from, to));

/** What kind of image the first bytes say this is, or null. SVG is left out on purpose: it can carry script. */
export function sniffImage(head) {
  const b = head instanceof Uint8Array ? head : new Uint8Array(head);
  if (b.length < 12) return null;
  if (b[0] === 0x89 && ascii(b, 1, 4) === "PNG" && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return { ext: "png", mime: "image/png" };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", mime: "image/jpeg" };
  if (["GIF87a", "GIF89a"].includes(ascii(b, 0, 6))) return { ext: "gif", mime: "image/gif" };
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP") return { ext: "webp", mime: "image/webp" };
  if (ascii(b, 4, 8) === "ftyp" && ["avif", "avis"].includes(ascii(b, 8, 12))) return { ext: "avif", mime: "image/avif" };
  return null;
}

const assetDir = (projectId) => path.join(store.projectDir(projectId), "assets");
export const assetPath = (projectId, asset) => path.join(assetDir(projectId), `${asset.id}.${asset.ext}`);

export async function listAssets(projectId) {
  return store.libraryOf(projectId);
}

export async function findAsset(projectId, assetId) {
  const asset = isAssetId(assetId) ? (await store.libraryOf(projectId)).find((a) => a.id === assetId) : null;
  if (!asset) throw new SlateError("asset_not_found", "That image is not in this project's library.", 404);
  return asset;
}

const cleanName = (name) => line(String(name || "").replace(/[\\/]/g, " "), 120) || "Untitled image";
const cleanTags = (tags) => (Array.isArray(tags) ? [...new Set(tags.map((t) => line(t, 40).toLowerCase()).filter(Boolean))].slice(0, 20) : []);

/** Add an image. The same bytes come back as the image already there, with `duplicate: true`. */
export async function addAsset(projectId, bytes, name) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!data.length) throw new SlateError("empty_file", "That file is empty.");
  if (data.length > MAX_IMAGE_BYTES) throw new SlateError("file_too_large", "Images can be up to 40 MB.", 413);
  const kind = sniffImage(data);
  if (!kind) throw new SlateError("not_an_image", "Slate takes PNG, JPEG, WebP, GIF and AVIF images.", 415);
  const library = await store.libraryOf(projectId);
  const id = crypto.createHash("sha256").update(data).digest("hex");
  const existing = library.find((a) => a.id === id);
  if (existing) return { asset: existing, duplicate: true };
  if (library.length >= MAX_ASSETS) throw new SlateError("library_full", `A project's library holds up to ${MAX_ASSETS} images.`);
  const asset = { id, ext: kind.ext, mime: kind.mime, bytes: data.length, name: cleanName(name), tags: [], recipe: null, addedAt: new Date().toISOString() };
  await mkdir(assetDir(projectId), { recursive: true });
  const file = assetPath(projectId, asset);
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, data);
  await rename(tmp, file);
  library.push(asset);
  await store.saveLibrary(projectId);
  return { asset, duplicate: false };
}

export async function updateAsset(projectId, assetId, patch = {}) {
  const asset = await findAsset(projectId, assetId);
  if (patch.name !== undefined) asset.name = cleanName(patch.name);
  if (patch.tags !== undefined) asset.tags = cleanTags(patch.tags);
  if (patch.recipe === null) asset.recipe = null;
  await store.saveLibrary(projectId);
  return asset;
}

/**
 * Record that this image is the picture of a pack as the bible stands now:
 * the generated frame for a shot, or a bible entry's sheet. Stamping again
 * later ("keep it") marks a stale frame as current without making a new one.
 */
export async function stampRecipe(projectId, assetId, { nodeId, shotId } = {}) {
  const asset = await findAsset(projectId, assetId);
  const pack = compilePack(await store.getProject(projectId), nodeId, shotId);
  if (!pack) throw new SlateError("no_pack", "There is no prompt pack for that.", 404);
  asset.recipe = recipeFor(pack);
  await store.saveLibrary(projectId);
  return asset;
}

/** Take an image out of the library and off every node. The file moves to <data dir>/trash. */
export async function removeAsset(projectId, assetId) {
  const asset = await findAsset(projectId, assetId);
  const library = await store.libraryOf(projectId);
  library.splice(library.indexOf(asset), 1);
  await store.saveLibrary(projectId);
  await store.pruneAfterLibraryChange(projectId);
  const trash = path.join(dataDir(), "trash", "images");
  await mkdir(trash, { recursive: true });
  await rename(assetPath(projectId, asset), path.join(trash, `${projectId}-${Date.now()}-${asset.id.slice(0, 12)}.${asset.ext}`)).catch(() => {});
  return asset;
}

export async function assetFile(projectId, assetId) {
  const asset = await findAsset(projectId, assetId);
  const file = assetPath(projectId, asset);
  const info = await stat(file).catch(() => null);
  if (!info) throw new SlateError("asset_missing", "That image's file is missing.", 404);
  return { asset, file, size: info.size };
}
