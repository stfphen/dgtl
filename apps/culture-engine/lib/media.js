// Culture Engine — licensed stock photos for graphics.
//
// Two free providers:
//   openverse  no key. Openly licensed images (Flickr, Wikimedia and more),
//              limited to licences that allow commercial use AND edits:
//              CC0, Public Domain Mark and CC BY (credit required). NC, ND
//              and SA are excluded: a branded graphic is commercial, putting
//              text on a photo is an edit, and share-alike would bind the post.
//   unsplash   free Unsplash access key (UNSPLASH_ACCESS_KEY, or
//              ~/.culture-engine/unsplash-key.txt). Follows the API
//              guidelines: thumbnails hotlink the returned urls, picking a
//              photo calls its download_location once, and every use credits
//              the photographer and Unsplash.
//
// The page only ever sends {provider, id}. The server looks the photo up again
// by id and downloads it itself (through the SSRF guard, capped, JPEG/PNG
// only), so a client can neither point the server at an arbitrary URL nor
// fake a licence. The bytes are kept in <data dir>/media and embedded in the
// SVG as a data URI: rendering never touches the network.
//
// Cosmos (cosmos.so) is not a provider: it has no public API, and its terms
// grant no reuse rights in the images people save there.
//
// Seven more sources live in lib/photoSources.js: Pexels and Pixabay (stock,
// free keys), the Smithsonian, the Cleveland Museum of Art, The Met and NASA
// (public-domain archives), and Wellcome Collection (an archive of CC0,
// public-domain and CC BY images). They return the same records, so
// everything below treats them like the two here.
//
// A desk can also pick from the owner's own photos in ClipVault (provider
// "clipvault", licence "owned" like the desk's library): lib/clipvault.js.
//
// One photo is not stock at all: a video link's cover frame (provider "video",
// licence "source"). See the section on it below.

import { mkdir, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { APP_ROOT, dataDir } from "./paths.js";
import { CultureError } from "./store.js";
import { safeFetch } from "./vendor/ssrfGuard.js";
import { SOURCES, sourceReady } from "./photoSources.js";
import { CLIPVAULT_ID, clipvaultThumbnail, lookupClipvault, readClipvaultPhoto, searchClipvault } from "./clipvault.js";

const UA = "CultureEngine/0.1 (local desktop app)";
const MAX_BYTES = 12 * 1024 * 1024;
const PER_PAGE = 24;
// Anonymous Openverse allows 20 a page and 240 results in all (more is a 401).
const OPENVERSE_PER_PAGE = 20;
const OPENVERSE_MAX_PAGE = 12;
const OPENVERSE = "https://api.openverse.org/v1/images/";
const UNSPLASH = "https://api.unsplash.com";
export const ALLOWED_LICENSES = ["cc0", "pdm", "by"];

const LICENSE_NAMES = { cc0: "CC0", pdm: "Public Domain", by: "CC BY", unsplash: "Unsplash License" };
const PROVIDER_KEYS = ["library", "clipvault", "openverse", "unsplash", ...Object.keys(SOURCES)];
const badProvider = () => new CultureError("invalid_provider", `Provider must be one of ${PROVIDER_KEYS.join(", ")}.`, 400, "provider");

function readKeyFile(file) {
  try {
    return readFileSync(file, "utf8").split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith("#")) || "";
  } catch {
    return "";
  }
}

export function unsplashKey() {
  return (
    String(process.env.UNSPLASH_ACCESS_KEY || "").trim() ||
    readKeyFile(path.join(dataDir(), "unsplash-key.txt")) ||
    readKeyFile(path.join(APP_ROOT, "unsplash-key.txt"))
  );
}

// Unsplash asks that photographer and Unsplash links carry the app's name.
const utm = () => `utm_source=${encodeURIComponent(process.env.UNSPLASH_APP_NAME || "culture_engine")}&utm_medium=referral`;
const withUtm = (url) => (url ? `${url}${url.includes("?") ? "&" : "?"}${utm()}` : null);

/**
 * The picker's sources. A desk with its own library (settings.mediaLibrary)
 * gets it first; then the sources Auto photo searches for this desk (`auto`,
 * the desk's photoSources), in its order; then the rest. Each says whether it
 * is ready (a key it needs is set), what kind it is (stock photos or a
 * public-domain archive) and whether Auto photo uses it.
 *
 * `clipvault` ({ ready }) adds the owner's own photos from ClipVault, for a
 * desk whose profile opts in and a request from the app window. It is ready
 * while ClipVault is open, and Auto photo never searches it. It comes last, so
 * the picker still opens on the source it always did.
 */
export function mediaProviders(library = null, { auto = null, clipvault = null } = {}) {
  const own = library?.items?.length
    ? [{ key: "library", name: `${library.owner || "Desk"} library`, kind: "library", ready: true, auto: false, note: `${library.owner || "The desk"}'s own footage. No credit needed, but check who is pictured before using it.` }]
    : [];
  const vault = [];
  if (clipvault) {
    const ready = Boolean(clipvault.ready);
    vault.push({
      key: "clipvault",
      name: "ClipVault",
      kind: "library",
      ready,
      auto: false,
      note: ready
        ? "Photos from your ClipVault library. It holds everything in the folders it watches, client shoots and downloads included, so use only what is yours to use and check who is pictured. A copy is drawn: the original is never changed."
        : "Open ClipVault to search your own photos here."
    });
  }
  const all = [
    { key: "openverse", name: "Openverse", kind: "stock", ready: true, note: "Free, no key. CC0, public domain and CC BY only." },
    {
      key: "unsplash",
      name: "Unsplash",
      kind: "stock",
      ready: Boolean(unsplashKey()),
      note: unsplashKey() ? "Free under the Unsplash License." : "Add a free Unsplash access key to turn this on (see the README)."
    },
    ...Object.values(SOURCES).map((source) => {
      const ready = sourceReady(source);
      return { key: source.key, name: source.name, kind: source.kind, ready, note: source.note(ready), ...(source.link ? { link: source.link } : {}) };
    })
  ];
  const order = Array.isArray(auto) ? auto : [];
  const rank = (key) => (order.includes(key) ? order.indexOf(key) : order.length + all.findIndex((p) => p.key === key));
  return [...own, ...all.map((p) => ({ ...p, auto: Array.isArray(auto) ? order.includes(p.key) : p.kind === "stock" })).sort((a, b) => rank(a.key) - rank(b.key)), ...vault];
}

async function getJson(url, { headers = {}, ...deps } = {}) {
  const response = await safeFetch(url, { headers: { "user-agent": UA, accept: "application/json", ...headers } }, deps);
  if (response.status === 401 || response.status === 403) throw new CultureError("media_unauthorized", `The photo provider refused the request (${response.status}). If it is Unsplash, check the access key.`, 502);
  if (response.status === 429) throw new CultureError("media_rate_limited", "The photo provider's rate limit is used up. Try again later.", 429);
  if (response.status === 404) throw new CultureError("photo_not_found", "That photo is no longer available.", 404);
  if (!response.ok) throw new CultureError("media_unavailable", `The photo provider answered ${response.status}.`, 502);
  return response.json();
}

const validId = (id) => {
  const photoId = String(id || "").trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(photoId)) throw new CultureError("invalid_photo", "That is not a photo id.", 400, "photoId");
  return photoId;
};

// ---------------------------------------------------------------------------
// Providers: search returns cards for the picker; lookup returns the full
// record the server stores (including the private download URL).
// ---------------------------------------------------------------------------

// Wikimedia serves thumbnails at fixed widths only (250, 330, 500, 960, 1280, 1920).
export function wikimediaThumb(url, width) {
  const m = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/([a-z0-9-]+)\/([0-9a-f])\/([0-9a-f]{2})\/([^/?#]+)$/i.exec(String(url || ""));
  return m ? `https://upload.wikimedia.org/wikipedia/${m[1]}/thumb/${m[2]}/${m[3]}/${m[4]}/${width}px-${m[4]}` : null;
}

// Photo URLs the server has seen in its own Openverse searches, by id, for
// the thumbnail fallback. Never filled from anything the page sends.
const seen = new Map();
function remember(photo) {
  seen.delete(photo.id);
  seen.set(photo.id, photo.downloadUrl);
  if (seen.size > 1000) seen.delete(seen.keys().next().value);
}

function fromOpenverse(r) {
  const license = String(r.license || "").toLowerCase();
  const version = r.license_version && license !== "cc0" && license !== "pdm" ? ` ${r.license_version}` : "";
  return {
    provider: "openverse",
    id: String(r.id),
    title: String(r.title || "").slice(0, 200),
    // Openverse refuses thumbnail requests from a browser (403, CORP same-origin),
    // so the local server fetches them: see openverseThumb.
    thumb: `/api/media/thumb?${new URLSearchParams({ id: String(r.id) })}`,
    width: Number(r.width) || null,
    height: Number(r.height) || null,
    creator: String(r.creator || "").slice(0, 120) || null,
    creatorUrl: r.creator_url || null,
    pageUrl: r.foreign_landing_url || null,
    source: r.source || r.provider || null,
    license,
    licenseName: `${LICENSE_NAMES[license] || license.toUpperCase()}${version}`,
    licenseUrl: r.license_url || null,
    attribution: r.attribution || null,
    // For the auto-pick ranking only (lib/autoPhoto.js); never sent to the page.
    tags: (r.tags || []).map((tag) => String(tag?.name || "").toLowerCase()).filter(Boolean).slice(0, 30),
    category: r.category || null,
    // Large Wikimedia originals can run to tens of MB: take the 1920px rendition.
    downloadUrl: (Number(r.width) > 1920 && wikimediaThumb(r.url, 1920)) || r.url || null
  };
}

function fromUnsplash(p) {
  const raw = p.urls?.raw || "";
  return {
    provider: "unsplash",
    id: String(p.id),
    title: String(p.alt_description || p.description || "").slice(0, 200),
    thumb: p.urls?.small || p.urls?.thumb || null,
    width: Number(p.width) || null,
    height: Number(p.height) || null,
    creator: String(p.user?.name || "").slice(0, 120) || null,
    creatorUrl: withUtm(p.user?.links?.html),
    pageUrl: withUtm(p.links?.html),
    source: "unsplash",
    license: "unsplash",
    licenseName: LICENSE_NAMES.unsplash,
    licenseUrl: "https://unsplash.com/license",
    attribution: null,
    tags: (p.tags || []).map((tag) => String(tag?.title || "").toLowerCase()).filter(Boolean).slice(0, 30),
    likes: Number(p.likes) || 0,
    category: "photograph",
    // urls.raw keeps its ixid tracking parameter; the size and format are added to it.
    downloadUrl: raw ? `${raw}${raw.includes("?") ? "&" : "?"}fm=jpg&q=80&w=2000&fit=max` : null,
    trackUrl: p.links?.download_location || null
  };
}

const publicCard = ({ downloadUrl, trackUrl, attribution, tags, likes, category, localFile, large, ...card }) => card;

// ---------------------------------------------------------------------------
// The desk's own library: files under assets/media/, listed in its profile.
// Passed in as deps.library ({ owner, items }); the page only ever sends an id.
// ---------------------------------------------------------------------------

const LIBRARY_ROOT = () => path.join(APP_ROOT, "assets", "media");

function fromLibrary(item, library) {
  const owner = library.owner || "The desk";
  return {
    provider: "library",
    id: item.id,
    title: item.title,
    creator: owner,
    creatorUrl: null,
    pageUrl: null,
    source: owner,
    license: "owned",
    licenseName: `${owner}'s own`,
    licenseUrl: null,
    pictured: item.pictured || "",
    thumb: `/api/media/library?id=${encodeURIComponent(item.id)}`,
    localFile: item.file
  };
}

function libraryPhoto(id, deps) {
  const library = deps.library;
  const item = library?.items?.find((x) => x.id === id);
  if (!item) throw new CultureError("photo_not_found", "That photo is not in this desk's library.", 404);
  return fromLibrary(item, library);
}

/** A library file's bytes, only from inside assets/media/. */
function readLibraryFile(relative) {
  const root = LIBRARY_ROOT();
  const file = path.resolve(APP_ROOT, String(relative || ""));
  if (!file.startsWith(`${root}${path.sep}`)) throw new CultureError("photo_not_found", "That photo is not in this desk's library.", 404);
  let buffer;
  try {
    buffer = readFileSync(file);
  } catch {
    throw new CultureError("photo_not_found", "That library photo's file is missing.", 404);
  }
  const kind = sniff(buffer);
  if (!kind) throw new CultureError("photo_download_failed", "That library photo is not a JPEG or PNG.", 502);
  return { buffer, ...kind };
}

/** A picker thumbnail for a library photo: the file itself. */
export function libraryThumb(id, deps = {}) {
  const photo = libraryPhoto(validId(id), deps);
  const { buffer, mime } = readLibraryFile(photo.localFile);
  return { buffer, mime };
}

// ---------------------------------------------------------------------------
// ClipVault: the owner's own photos (lib/clipvault.js, read-only). Passed in as
// deps.clipvault ({ owner }) only for a desk whose profile opts in; the server
// leaves it out for a request the MCP token carried.
// ---------------------------------------------------------------------------

function clipvaultOwner(deps) {
  if (!deps.clipvault) throw new CultureError("invalid_provider", "This desk does not pick photos from ClipVault.", 400, "provider");
  return deps.clipvault.owner || "The desk";
}

/** A picker thumbnail for a ClipVault photo: the preview ClipVault already made. */
export async function clipvaultThumb(id, deps = {}) {
  clipvaultOwner(deps);
  return clipvaultThumbnail(id);
}

// Unsplash+ photos come back in search but are paid, not under the free licence.
const isUnsplashPlus = (p) => Boolean(p.premium || p.plus) || /(^|\.)plus\.unsplash\.com$/i.test(safeHost(p.urls?.raw));
function safeHost(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

/**
 * Search one provider; results are full server-side records (with download
 * URLs and ranking fields). Only lib/ sees these: the page gets searchPhotos.
 *
 * `photosOnly` asks Openverse for photographs at medium or large size (the
 * auto-pick wants a picture to put copy on, not a logo, scan or icon);
 * `orientation` (portrait | landscape | squarish) is passed to Unsplash.
 */
export async function searchRecords({ provider, query, page = 1, photosOnly = false, orientation } = {}, deps = {}) {
  const q = String(query || "").trim().slice(0, 100);
  if (provider === "library") {
    // A handful of photos: all of them, best matches first.
    const library = deps.library;
    if (!library?.items?.length) throw new CultureError("invalid_provider", "This desk has no photo library.", 400, "provider");
    const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
    const score = (item) => words.filter((w) => [item.title, item.pictured, ...(item.tags || [])].join(" ").toLowerCase().includes(w)).length;
    const results = [...library.items].sort((a, b) => score(b) - score(a)).map((item) => fromLibrary(item, library));
    return { provider, page: 1, totalPages: 1, results: results.map(publicCard) };
  }
  // The owner's own photos: no words asks for the library as ClipVault lists it.
  if (provider === "clipvault") return { provider, ...(await searchClipvault({ q, page, orientation }, clipvaultOwner(deps))) };
  if (!q) throw new CultureError("invalid_query", "Type something to search for.", 400, "q");
  const pageNo = Math.min(Math.max(Number.parseInt(page, 10) || 1, 1), provider === "openverse" ? OPENVERSE_MAX_PAGE : 20);
  if (provider === "openverse") {
    const params = new URLSearchParams({ q, license: ALLOWED_LICENSES.join(","), extension: "jpg,png", page_size: String(OPENVERSE_PER_PAGE), page: String(pageNo) });
    if (photosOnly) {
      params.set("category", "photograph");
      params.set("size", "large,medium");
    }
    const data = await getJson(`${OPENVERSE}?${params}`, deps);
    // The licence filter is asked for in the query and enforced again here.
    const results = (data.results || []).map(fromOpenverse).filter((p) => ALLOWED_LICENSES.includes(p.license) && p.downloadUrl);
    results.forEach(remember);
    return { provider, page: pageNo, totalPages: Math.min(Number(data.page_count) || 1, OPENVERSE_MAX_PAGE), results };
  }
  if (provider === "unsplash") {
    const key = unsplashKey();
    if (!key) throw new CultureError("media_key_missing", "Unsplash needs a free access key first (see the README).", 409);
    const params = new URLSearchParams({ query: q, per_page: String(PER_PAGE), page: String(pageNo), content_filter: "high" });
    if (["portrait", "landscape", "squarish"].includes(orientation)) params.set("orientation", orientation);
    const data = await getJson(`${UNSPLASH}/search/photos?${params}`, { ...deps, headers: { authorization: `Client-ID ${key}`, "accept-version": "v1" } });
    const results = (data.results || []).filter((p) => !isUnsplashPlus(p)).map(fromUnsplash);
    return { provider, page: pageNo, totalPages: Math.min(Number(data.total_pages) || 1, 20), results };
  }
  const source = SOURCES[provider];
  if (source) {
    if (!sourceReady(source)) throw new CultureError("media_key_missing", `${source.name} needs a key first (see the README).`, 409);
    const found = await source.search({ q, page: pageNo, photosOnly, orientation }, deps);
    return { provider, ...found, results: found.results.filter((p) => p.downloadUrl) };
  }
  throw badProvider();
}

/** The picker's search: the same results as cards, without private URLs. */
export async function searchPhotos({ provider, query, page = 1 }, deps = {}) {
  const found = await searchRecords({ provider, query, page }, deps);
  return { ...found, results: found.results.map(publicCard) };
}

/** Look a photo up by provider + id, the only thing the page may send. */
export async function lookupPhoto({ provider, id }, deps = {}) {
  // A source checks its own id shape (the Smithsonian's ids carry dots).
  const source = SOURCES[provider];
  if (source) {
    const sourceId = String(id || "").trim();
    if (!source.idPattern.test(sourceId)) throw new CultureError("invalid_photo", "That is not a photo id.", 400, "photoId");
    if (!sourceReady(source)) throw new CultureError("media_key_missing", `${source.name} needs a key first (see the README).`, 409);
    return source.lookup(sourceId, deps);
  }
  if (provider === "clipvault") {
    const owner = clipvaultOwner(deps);
    if (!CLIPVAULT_ID.test(String(id || "").trim())) throw new CultureError("invalid_photo", "That is not a photo id.", 400, "photoId");
    return lookupClipvault(id, owner);
  }
  const photoId = validId(id);
  if (provider === "library") return libraryPhoto(photoId, deps);
  if (provider === "openverse") {
    const photo = fromOpenverse(await getJson(`${OPENVERSE}${encodeURIComponent(photoId)}/`, deps));
    if (!ALLOWED_LICENSES.includes(photo.license)) throw new CultureError("license_not_allowed", "That photo's licence does not allow commercial edits.", 422);
    return photo;
  }
  if (provider === "unsplash") {
    const key = unsplashKey();
    if (!key) throw new CultureError("media_key_missing", "Unsplash needs a free access key first (see the README).", 409);
    const raw = await getJson(`${UNSPLASH}/photos/${encodeURIComponent(photoId)}`, { ...deps, headers: { authorization: `Client-ID ${key}`, "accept-version": "v1" } });
    if (isUnsplashPlus(raw)) throw new CultureError("license_not_allowed", "That is an Unsplash+ photo: it is not free to use.", 422);
    return fromUnsplash(raw);
  }
  throw badProvider();
}

// ---------------------------------------------------------------------------
// Bytes on disk
// ---------------------------------------------------------------------------

const mediaDir = () => path.join(dataDir(), "media");

// What resvg can draw. A picker thumbnail may also be WebP: the browser shows it.
function sniff(buffer, { webp = false } = {}) {
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { ext: "jpg", mime: "image/jpeg" };
  if (buffer.length > 8 && buffer.readUInt32BE(0) === 0x89504e47) return { ext: "png", mime: "image/png" };
  if (webp && buffer.length > 12 && buffer.toString("latin1", 0, 4) === "RIFF" && buffer.toString("latin1", 8, 12) === "WEBP") return { ext: "webp", mime: "image/webp" };
  return null;
}

async function download(url, deps = {}, { max = MAX_BYTES, webp = false, onProgress } = {}) {
  // Openverse's thumbnail endpoint answers 406 to an Accept that names WebP or image/*.
  const response = await safeFetch(url, { headers: { "user-agent": UA, accept: "image/jpeg,image/png" } }, deps);
  if (response.status === 404) throw new CultureError("photo_not_found", "That photo is no longer available.", 404);
  if (response.status === 429) throw new CultureError("media_rate_limited", "The photo host is rate limiting. Try again in a minute.", 429);
  if (!response.ok) throw new CultureError("photo_download_failed", `The photo could not be downloaded (${response.status}).`, 502);
  const tooLarge = () => new CultureError("photo_too_large", `That file is too large (over ${Math.round(max / 1048576)} MB).`, 422);
  const total = Number(response.headers?.get?.("content-length") || 0);
  if (total > max) throw tooLarge();
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > max) throw tooLarge();
    chunks.push(Buffer.from(chunk));
    // total is 0 when the host sends no content-length: the caller shows bytes only.
    onProgress?.({ received: size, total });
  }
  const buffer = Buffer.concat(chunks);
  const kind = sniff(buffer, { webp });
  if (!kind) throw new CultureError("photo_not_image", "That file is not a JPEG or PNG photo.", 422);
  return { buffer, ...kind };
}

/**
 * Drop 0xFF fill bytes between JPEG header segments. They are legal, but
 * resvg's decoder rejects them and silently draws nothing (seen on a Flickr
 * file that starts ff d8 ff ff e1). Anything unexpected is returned as is.
 */
export function normalizeJpeg(buffer) {
  if (!(buffer[0] === 0xff && buffer[1] === 0xd8)) return buffer;
  const parts = [buffer.subarray(0, 2)];
  let p = 2;
  let changed = false;
  while (p < buffer.length - 3) {
    if (buffer[p] !== 0xff) return buffer;
    while (buffer[p + 1] === 0xff) {
      p += 1;
      changed = true;
    }
    const marker = buffer[p + 1];
    if (marker === 0xda || marker === 0xd9) {
      parts.push(buffer.subarray(p));
      return changed ? Buffer.concat(parts) : buffer;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(buffer.subarray(p, p + 2));
      p += 2;
      continue;
    }
    const end = p + 2 + buffer.readUInt16BE(p + 2);
    parts.push(buffer.subarray(p, end));
    p = end;
  }
  return buffer;
}

/** True when resvg actually draws the image (it skips ones it cannot decode). */
function drawable(buffer, mime) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><image href="data:${mime};base64,${buffer.toString("base64")}" width="8" height="8" preserveAspectRatio="none"/></svg>`;
  const pixels = new Resvg(svg, { font: { loadSystemFonts: false } }).render().pixels;
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 0) return true;
  return false;
}

/**
 * A picker thumbnail from Openverse, fetched by id on the page's behalf.
 * Openverse's own thumbnailer fails for some sources (Wikimedia answers it
 * "Thumbnail unavailable from provider"), so a photo from one of our own
 * searches falls back to Wikimedia's 330px rendition, or to the file itself.
 */
export async function openverseThumb(id, deps = {}) {
  const photoId = validId(id);
  const cached = thumbs.get(photoId);
  if (cached) return cached;
  let thumb;
  try {
    thumb = await download(`${OPENVERSE}${encodeURIComponent(photoId)}/thumb/`, deps, { max: 3 * 1024 * 1024, webp: true });
  } catch (error) {
    const original = seen.get(photoId);
    // Only when Openverse could not supply one: a bad or oversized file stays an error.
    if (!original || !["photo_download_failed", "photo_not_found"].includes(error?.code)) throw error;
    const url = wikimediaThumb(original.replace(/\/thumb\/(.+)\/[0-9]+px-[^/]+$/, "/$1"), 330) || original;
    // A page of 20 at once trips Wikimedia's rate limit: three at a time, one retry.
    thumb = await limited(async () => {
      try {
        return await download(url, deps, { max: 6 * 1024 * 1024, webp: true });
      } catch (e) {
        if (e?.code !== "media_rate_limited") throw e;
        await new Promise((resolve) => setTimeout(resolve, deps.retryDelayMs ?? 1500));
        return download(url, deps, { max: 6 * 1024 * 1024, webp: true });
      }
    });
  }
  thumbs.set(photoId, thumb);
  if (thumbs.size > 300) thumbs.delete(thumbs.keys().next().value);
  return thumb;
}

const thumbs = new Map();
let active = 0;
const waiting = [];
async function limited(fn) {
  while (active >= 3) await new Promise((resolve) => waiting.push(resolve));
  active += 1;
  try {
    return await fn();
  } finally {
    active -= 1;
    waiting.shift()?.();
  }
}

const fileFor = (photo) => path.join(mediaDir(), path.basename(String(photo.file || "")));

/**
 * Pick a photo: look it up by id, download it, tell Unsplash it was used.
 * Returns what is stored on the asset (no private URLs beyond the source's).
 * deps.onDownload({received, total}) follows the file's bytes as they arrive.
 */
export async function fetchPhoto({ provider, id }, deps = {}) {
  const photo = await lookupPhoto({ provider, id }, deps);
  const local = photo.provider === "library" || photo.provider === "clipvault";
  if (!local && !photo.downloadUrl) throw new CultureError("photo_download_failed", "That photo has no downloadable file.", 502);
  const fetched =
    photo.provider === "library"
      ? readLibraryFile(photo.localFile)
      : photo.provider === "clipvault"
        ? await readClipvaultPhoto(photo)
        : await download(photo.downloadUrl, deps, { onProgress: deps.onDownload });
  const { ext, mime } = fetched;
  const buffer = mime === "image/jpeg" ? normalizeJpeg(fetched.buffer) : fetched.buffer;
  if (!drawable(buffer, mime)) throw new CultureError("photo_not_drawable", "That photo's file can't be drawn into a graphic. Pick another one.", 422);
  await mkdir(mediaDir(), { recursive: true });
  const file = `${photo.provider}-${photo.id}.${ext}`;
  await writeFile(path.join(mediaDir(), file), buffer);
  if (photo.trackUrl) {
    // Unsplash's "a photo was used" ping: required by its API guidelines.
    await getJson(photo.trackUrl, { ...deps, headers: { authorization: `Client-ID ${unsplashKey()}`, "accept-version": "v1" } }).catch(() => {});
  }
  // A ClipVault photo keeps its id, never its path on this Mac.
  const { downloadUrl, trackUrl, thumb, tags, likes, category, localFile, large, offline, folder, ...stored } = photo;
  return { ...stored, file, mime, pickedAt: new Date().toISOString() };
}

// ---------------------------------------------------------------------------
// A video link's cover frame (lib/video.js). Not a stock photo: it is the
// creator's, fetched from the platform's own address for it, and drawn only
// when the person importing the link asked for it.
// ---------------------------------------------------------------------------

const COVER_MAX_BYTES = 8 * 1024 * 1024;
// Covers the server fetched for a preview, by video, so the import that
// follows does not fetch them again. Never filled from anything the page sends.
const covers = new Map();

/**
 * The first of a video's cover addresses that answers with a JPEG or PNG resvg
 * can draw: { buffer, mime, ext }, or null when none does. `key` names the
 * video (platform-id) for the cache.
 */
export async function fetchVideoCover(key, urls = [], deps = {}) {
  const cached = covers.get(key);
  if (cached) return cached;
  for (const url of urls) {
    try {
      const got = await download(url, deps, { max: COVER_MAX_BYTES });
      const buffer = got.mime === "image/jpeg" ? normalizeJpeg(got.buffer) : got.buffer;
      if (!drawable(buffer, got.mime)) continue;
      const cover = { buffer, mime: got.mime, ext: got.ext };
      covers.set(key, cover);
      if (covers.size > 24) covers.delete(covers.keys().next().value);
      return cover;
    } catch (error) {
      if (error?.name === "SsrfBlockedError") throw error;
      // A missing size (YouTube has no maxres still for an old upload) falls through to the next.
    }
  }
  return null;
}

/** A cover the server already fetched for a preview, by its key; null otherwise. */
export function previewedCover(key) {
  return covers.get(String(key || "")) || null;
}

export function forgetVideoCovers() {
  covers.clear();
}

/** Keep a video's cover frame in the media folder: { file, mime }, or null when it cannot be had. */
export async function saveVideoCover(key, urls = [], deps = {}) {
  const safe = String(key || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  if (!safe) return null;
  const cover = await fetchVideoCover(key, urls, deps);
  if (!cover) return null;
  await mkdir(mediaDir(), { recursive: true });
  const file = `video-${safe}.${cover.ext}`;
  await writeFile(path.join(mediaDir(), file), cover.buffer);
  return { file, mime: cover.mime };
}

/** Whether a photo's file is in the media folder. */
export const photoOnDisk = (photo) => Boolean(photo?.file) && existsSync(fileFor(photo));

/** Before a render: put the file back if the media folder lost it. */
export async function ensurePhotoFile(photo, deps = {}) {
  if (!photo?.file || existsSync(fileFor(photo))) return;
  // A video's cover frame has no catalogue to look it up in again.
  if (photo.provider === "video") throw new CultureError("photo_missing", "The video's cover frame is no longer on this Mac. Remove the photo, or choose Use video cover to fetch it again.", 409);
  const again = await fetchPhoto({ provider: photo.provider, id: photo.id }, deps);
  if (again.file !== photo.file) throw new CultureError("photo_missing", "The photo file is missing. Pick the photo again.", 409);
}

/** Sync, for the renderer: the photo as a data URI. */
export function photoHref(photo) {
  if (!photo?.file) return null;
  let buffer;
  try {
    buffer = readFileSync(fileFor(photo));
  } catch {
    throw new CultureError("photo_missing", "The photo file is missing. Pick the photo again.", 409);
  }
  const kind = sniff(buffer);
  if (!kind) throw new CultureError("photo_missing", "The photo file is damaged. Pick the photo again.", 409);
  const bytes = kind.mime === "image/jpeg" ? normalizeJpeg(buffer) : buffer;
  return `data:${kind.mime};base64,${bytes.toString("base64")}`;
}

/** Short credit drawn on the graphic. The desk's own footage carries none. */
export function photoCredit(photo) {
  if (!photo || photo.license === "owned") return "";
  if (SOURCES[photo.provider]) return SOURCES[photo.provider].credit(photo);
  const who = photo.creator || "Unknown";
  if (photo.provider === "video") return `Video: ${who} / ${photo.source}`;
  if (photo.provider === "unsplash") return `Photo: ${who} / Unsplash`;
  if (photo.license === "pdm" || photo.license === "cc0") return `Photo: ${who} (${photo.licenseName})`;
  return `Photo: ${who}, ${photo.licenseName}`;
}

/**
 * Every photo a graphic carries, in slide order, each once: the cover's
 * (payload.photo) as slide 1, then each frame's own (payload.slide_photos[k]
 * is slide k+2). Returns [{ slide, photo }].
 */
export function assetPhotos(payload = {}) {
  const out = [];
  const seen = new Set();
  const add = (photo, slide) => {
    if (!photo) return;
    const key = `${photo.provider}:${photo.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ slide, photo });
  };
  add(payload?.photo, 1);
  (Array.isArray(payload?.slide_photos) ? payload.slide_photos : []).forEach((photo, k) => add(photo, k + 2));
  return out;
}

/** Full credit for captions, the manifest and the rights note. */
export function photoAttribution(photo) {
  if (!photo) return "";
  // ClipVault does not know whose a file is: say where it came from, and claim nothing.
  if (photo.provider === "clipvault") return `"${photo.title || "Photo"}", from ${photo.source}'s ClipVault library. Not recorded: whose photo it is, or who is pictured.`;
  if (photo.license === "owned") {
    return `"${photo.title || "Photo"}", ${photo.source}'s own footage${photo.pictured ? `. Pictured: ${photo.pictured}` : ""}.`;
  }
  if (photo.provider === "unsplash") {
    return `Photo by ${photo.creator || "unknown"} on Unsplash${photo.pageUrl ? ` (${photo.pageUrl})` : ""}. Unsplash License: ${photo.licenseUrl}`;
  }
  if (photo.provider === "video") {
    return `Cover frame of ${photo.creator || "the creator"}'s ${photo.source} video${photo.pageUrl ? ` (${photo.pageUrl})` : ""}. Not licensed: it belongs to its creator.`;
  }
  if (SOURCES[photo.provider]) return SOURCES[photo.provider].attribution(photo);
  const title = photo.title ? `"${photo.title}"` : "Photo";
  const by = photo.creator ? ` by ${photo.creator}` : "";
  const license = photo.licenseUrl ? `${photo.licenseName} (${photo.licenseUrl})` : photo.licenseName;
  return `${title}${by}${photo.pageUrl ? `, ${photo.pageUrl}` : ""}. Licence: ${license}.`;
}
