// Culture Engine — the photo sources beyond Openverse and Unsplash.
//
// Each source turns a search into the same server-side record lib/media.js
// already stores (provider, id, title, creator, licence, sizes, a private
// download URL), so the picker, Auto photo, every-frame photos, the rights
// note and the export treat every source alike. The terms each one is built
// to were read from the provider's own pages on 2026-12-12:
//
//   stock (free licences that allow commercial use and edits, no credit
//   required, credited anyway)
//     pexels       free key (PEXELS_API_KEY or pexels-key.txt); if Pexels is
//                  not issuing new keys, an existing one still works. The
//                  picker shows "Photos provided by Pexels", as its API
//                  guidelines ask. 200 requests an hour.
//     pixabay      free key (PIXABAY_API_KEY or pixabay-key.txt). Search
//                  results may be shown from Pixabay's URLs; the file is
//                  downloaded, never hotlinked. Responses are cached 24 hours,
//                  as its API terms require. Files top out at 1280px.
//
//   archives (public-domain works released as CC0; credit requested, not
//   required; never their logos or any implied endorsement)
//     smithsonian  free api.data.gov key (SMITHSONIAN_API_KEY or
//                  smithsonian-key.txt). CC0 media only, checked per record.
//     cleveland    no key. The Cleveland Museum of Art's CC0 works only.
//     met          no key. The Met's search returns ids only and cannot filter
//                  by licence, so every hit is looked up and only
//                  isPublicDomain works with an image are kept.
//     nasa         no key. NASA imagery has no US copyright, but must never
//                  imply NASA's endorsement, and promotional use of NASA
//                  logos or staff needs clearance (the rights note says so).
//                  Only items credited to NASA alone are kept: a partner's
//                  photo, another agency's image or a named copyright is not.
//
// Not sources, and why: the Art Institute of Chicago's image server refuses
// unattended downloads unless the app names a contact (AIC-User-Agent);
// Rijksmuseum's new API returns linked-data ids only; Europeana's "open" set
// includes share-alike; StockSnap, Burst and Kaboompics have no public API;
// Reshot closed in January 2026.

import { readFileSync } from "node:fs";
import path from "node:path";
import { APP_ROOT, dataDir } from "./paths.js";
import { CultureError } from "./store.js";
import { safeFetch } from "./vendor/ssrfGuard.js";

const UA = "CultureEngine/0.1 (local desktop app)";
const PER_PAGE = 24;
const MAX_FILE = 12 * 1024 * 1024; // lib/media.js's download cap: pick renditions under it
const CC0_URL = "https://creativecommons.org/publicdomain/zero/1.0/";

export function readKeyFile(file) {
  try {
    return readFileSync(file, "utf8").split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith("#")) || "";
  } catch {
    return "";
  }
}

/** A source's key: <NAME>_API_KEY, else <data dir>/<name>-key.txt, else <name>-key.txt beside the app. */
export function sourceKey(name) {
  return (
    String(process.env[`${name.toUpperCase()}_API_KEY`] || "").trim() ||
    readKeyFile(path.join(dataDir(), `${name}-key.txt`)) ||
    readKeyFile(path.join(APP_ROOT, `${name}-key.txt`))
  );
}

async function getJson(url, source, { headers = {}, ...deps } = {}) {
  const response = await safeFetch(url, { headers: { "user-agent": UA, accept: "application/json", ...headers } }, deps);
  if (response.status === 401 || response.status === 403) throw new CultureError("media_unauthorized", `${source.name} refused the request (${response.status}).${source.keyName ? ` Check the ${source.name} key.` : ""}`, 502);
  if (response.status === 429) throw new CultureError("media_rate_limited", `${source.name}'s rate limit is used up. Try again later.`, 429);
  if (response.status === 404 || response.status === 410) throw new CultureError("photo_not_found", "That photo is no longer available.", 404);
  if (!response.ok) throw new CultureError("media_unavailable", `${source.name} answered ${response.status}.`, 502);
  return response.json();
}

const pageOf = (page, max = 20) => Math.min(Math.max(Number.parseInt(page, 10) || 1, 1), max);
const words = (text) => String(text || "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2).slice(0, 30);
const num = (value) => Number(value) || null;
/** "Charles Burchfield (American, 1893–1967)" -> "Charles Burchfield". */
const nameOnly = (value) => String(value || "").replace(/\s*\(.*$/, "").trim();

/** At most `limit` at once, in order. */
async function mapLimited(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// Pixabay's terms: "requests must be cached for 24 hours". Keyed by URL without the key.
const DAY = 24 * 60 * 60 * 1000;
const cache = new Map();
async function cachedJson(url, cacheKey, source, deps) {
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < DAY) return hit.data;
  const data = await getJson(url, source, deps);
  cache.set(cacheKey, { at: Date.now(), data });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return data;
}
export function __clearSourceCacheForTests() {
  cache.clear();
}

// ---------------------------------------------------------------------------
// Pexels
// ---------------------------------------------------------------------------

const PEXELS = "https://api.pexels.com/v1";
const pexels = {
  key: "pexels",
  name: "Pexels",
  kind: "stock",
  keyName: "pexels",
  idPattern: /^\d{1,12}$/,
  hosts: ["https://images.pexels.com"],
  link: { href: "https://www.pexels.com", label: "Photos provided by Pexels" },
  note: (ready) => (ready ? "Free under the Pexels License: commercial use and edits, no credit required (credited anyway)." : "Add a Pexels API key to turn this on (see the README)."),
  record(p) {
    const original = String(p.src?.original || "");
    return {
      provider: "pexels",
      id: String(p.id),
      title: String(p.alt || "").slice(0, 200),
      thumb: p.src?.medium || p.src?.small || null,
      width: num(p.width),
      height: num(p.height),
      creator: String(p.photographer || "").slice(0, 120) || null,
      creatorUrl: p.photographer_url || null,
      pageUrl: p.url || null,
      source: "Pexels",
      license: "pexels",
      licenseName: "Pexels License",
      licenseUrl: "https://www.pexels.com/license/",
      attribution: null,
      tags: words(p.alt),
      category: "photograph",
      // The original can run past 20 MB: Pexels' CDN scales it (the same parameters its own src sizes use).
      downloadUrl: original ? `${original.split("?")[0]}?auto=compress&cs=tinysrgb&w=2000` : null
    };
  },
  headers: () => ({ authorization: sourceKey("pexels") }),
  async search({ q, page, orientation }, deps) {
    const params = new URLSearchParams({ query: q, per_page: String(PER_PAGE), page: String(pageOf(page)) });
    const o = { portrait: "portrait", landscape: "landscape", squarish: "square" }[orientation];
    if (o) params.set("orientation", o);
    const data = await getJson(`${PEXELS}/search?${params}`, this, { ...deps, headers: this.headers() });
    return { page: pageOf(page), totalPages: Math.min(Math.ceil((Number(data.total_results) || 0) / PER_PAGE) || 1, 20), results: (data.photos || []).map((p) => this.record(p)) };
  },
  async lookup(id, deps) {
    return this.record(await getJson(`${PEXELS}/photos/${encodeURIComponent(id)}`, this, { ...deps, headers: this.headers() }));
  },
  credit: (photo) => `Photo: ${photo.creator || "Unknown"} / Pexels`,
  attribution: (photo) => `Photo by ${photo.creator || "unknown"} on Pexels${photo.pageUrl ? ` (${photo.pageUrl})` : ""}. Pexels License: ${photo.licenseUrl}`
};

// ---------------------------------------------------------------------------
// Pixabay
// ---------------------------------------------------------------------------

const PIXABAY = "https://pixabay.com/api/";
const PIXABAY_MAX = 1280; // largeImageURL; bigger files need Pixabay's full API access
const pixabay = {
  key: "pixabay",
  name: "Pixabay",
  kind: "stock",
  keyName: "pixabay",
  idPattern: /^\d{1,12}$/,
  hosts: ["https://pixabay.com", "https://cdn.pixabay.com"],
  link: { href: "https://pixabay.com", label: "Images from Pixabay" },
  note: (ready) => (ready ? "Free under the Pixabay Content License: commercial use and edits, no credit required (credited anyway). Files top out at 1280px." : "Add a free Pixabay API key to turn this on (see the README)."),
  record(h) {
    // Sizes as downloaded (largeImageURL fits 1280px), so the ranking sees how soft it will be.
    const w = num(h.imageWidth);
    const ht = num(h.imageHeight);
    const scale = w && ht ? Math.min(1, PIXABAY_MAX / Math.max(w, ht)) : 1;
    return {
      provider: "pixabay",
      id: String(h.id),
      title: String(h.tags || "").slice(0, 200),
      thumb: h.webformatURL || h.previewURL || null,
      width: w ? Math.round(w * scale) : null,
      height: ht ? Math.round(ht * scale) : null,
      creator: String(h.user || "").slice(0, 120) || null,
      creatorUrl: h.user && h.user_id ? `https://pixabay.com/users/${encodeURIComponent(h.user)}-${h.user_id}/` : null,
      pageUrl: h.pageURL || null,
      source: "Pixabay",
      license: "pixabay",
      licenseName: "Pixabay Content License",
      licenseUrl: "https://pixabay.com/service/license-summary/",
      attribution: null,
      tags: String(h.tags || "").toLowerCase().split(/\s*,\s*/).filter(Boolean).slice(0, 30),
      likes: Number(h.likes) || 0,
      category: "photograph",
      downloadUrl: h.largeImageURL || null
    };
  },
  async query(params, deps) {
    const key = sourceKey("pixabay");
    if (!key) throw new CultureError("media_key_missing", "Pixabay needs a free API key first (see the README).", 409);
    const cacheKey = `pixabay?${params}`;
    params.set("key", key);
    return cachedJson(`${PIXABAY}?${params}`, cacheKey, this, deps);
  },
  async search({ q, page, orientation }, deps) {
    const params = new URLSearchParams({ q, image_type: "photo", safesearch: "true", per_page: String(PER_PAGE), page: String(pageOf(page)) });
    const o = { portrait: "vertical", landscape: "horizontal" }[orientation];
    if (o) params.set("orientation", o);
    const data = await this.query(params, deps);
    // Pixabay serves at most 500 hits a query.
    const total = Math.min(Number(data.totalHits) || 0, 500);
    return { page: pageOf(page), totalPages: Math.min(Math.ceil(total / PER_PAGE) || 1, 20), results: (data.hits || []).map((h) => this.record(h)) };
  },
  async lookup(id, deps) {
    const data = await this.query(new URLSearchParams({ id }), deps);
    if (!data.hits?.[0]) throw new CultureError("photo_not_found", "That photo is no longer available.", 404);
    return this.record(data.hits[0]);
  },
  credit: (photo) => `Photo: ${photo.creator || "Unknown"} / Pixabay`,
  attribution: (photo) => `Image by ${photo.creator || "unknown"} via Pixabay${photo.pageUrl ? ` (${photo.pageUrl})` : ""}. Pixabay Content License: ${photo.licenseUrl}`
};

// ---------------------------------------------------------------------------
// Smithsonian Open Access
// ---------------------------------------------------------------------------

const SMITHSONIAN = "https://api.si.edu/openaccess/api/v1.0";
const smithsonian = {
  key: "smithsonian",
  name: "Smithsonian",
  kind: "archive",
  keyName: "smithsonian",
  // e.g. edanmdm-nmaahc_2011.155.287: dots allowed, never two in a row (the id becomes a file name).
  idPattern: /^(?!.*\.\.)[A-Za-z0-9_][A-Za-z0-9_.-]{0,95}$/,
  hosts: ["https://ids.si.edu"],
  note: (ready) => (ready ? "Smithsonian Open Access: CC0 images from its museums, free for any use. Never its logo or an implied endorsement." : "Add a free api.data.gov key to search the Smithsonian's CC0 collections (see the README)."),
  record(row) {
    const dn = row?.content?.descriptiveNonRepeating || {};
    const media = (dn.online_media?.media || []).find((m) => m?.type === "Images" && m?.usage?.access === "CC0" && /^https:\/\/ids\.si\.edu\/ids\/deliveryService\?id=/.test(String(m.content || "")));
    if (!media) return null;
    const names = (row.content?.freetext?.name || []).map((n) => String(n?.content || "")).filter(Boolean);
    const topics = (row.content?.freetext?.topic || []).map((t) => String(t?.content || ""));
    return {
      provider: "smithsonian",
      id: String(row.id),
      title: String(row.title || "").slice(0, 200),
      thumb: `${media.content}&max=400`,
      width: num(media.width),
      height: num(media.height),
      creator: nameOnly(names[0]).slice(0, 120) || null,
      creatorUrl: null,
      pageUrl: dn.record_link || null,
      source: String(dn.data_source || "Smithsonian").slice(0, 120),
      license: "cc0",
      licenseName: "CC0",
      licenseUrl: CC0_URL,
      attribution: null,
      tags: [...words(row.title), ...topics.flatMap(words)].slice(0, 30),
      category: /\b(photograph|photo)\b/i.test(String(dn.object_type || "")) ? "photograph" : "artwork",
      downloadUrl: `${media.content}&max=2000`
    };
  },
  params(extra) {
    const key = sourceKey("smithsonian");
    if (!key) throw new CultureError("media_key_missing", "The Smithsonian needs a free api.data.gov key first (see the README).", 409);
    return new URLSearchParams({ ...extra, api_key: key });
  },
  async search({ q, page }, deps) {
    const p = pageOf(page);
    const params = this.params({ q: `${q} AND online_media_type:Images AND media_usage:CC0`, start: String((p - 1) * PER_PAGE), rows: String(PER_PAGE) });
    const data = await getJson(`${SMITHSONIAN}/search?${params}`, this, deps);
    const rows = data.response?.rows || [];
    const total = Number(data.response?.rowCount) || 0;
    return { page: p, totalPages: Math.min(Math.ceil(total / PER_PAGE) || 1, 20), results: rows.map((row) => this.record(row)).filter((r) => r && this.idPattern.test(r.id)) };
  },
  async lookup(id, deps) {
    const data = await getJson(`${SMITHSONIAN}/content/${encodeURIComponent(id)}?${this.params({})}`, this, deps);
    const record = this.record(data.response);
    if (!record) throw new CultureError("license_not_allowed", "That Smithsonian record has no CC0 image.", 422);
    return record;
  },
  credit: (photo) => `${photo.creator ? `${photo.creator}, ` : ""}${photo.source} (CC0)`,
  attribution: (photo) => `"${photo.title || "Image"}"${photo.creator ? `, ${photo.creator}` : ""}, ${photo.source}, Smithsonian Open Access${photo.pageUrl ? ` (${photo.pageUrl})` : ""}. CC0: ${CC0_URL}`
};

// ---------------------------------------------------------------------------
// The Cleveland Museum of Art
// ---------------------------------------------------------------------------

const CLEVELAND = "https://openaccess-api.clevelandart.org/api/artworks";
const cleveland = {
  key: "cleveland",
  name: "Cleveland Museum of Art",
  kind: "archive",
  idPattern: /^\d{1,12}$/,
  hosts: ["https://openaccess-cdn.clevelandart.org"],
  note: () => "The Cleveland Museum of Art's open access works: CC0, free for any use. Never its logo or an implied endorsement.",
  record(r) {
    if (r?.share_license_status !== "CC0") return null;
    const web = r.images?.web;
    const print = r.images?.print;
    // "print" runs to 3400px; take it when it is under the download cap, else the 900px "web".
    const big = print?.url && Number(print.filesize) > 0 && Number(print.filesize) <= MAX_FILE ? print : null;
    const file = big || web;
    if (!file?.url) return null;
    return {
      provider: "cleveland",
      id: String(r.id),
      title: String(r.title || "").slice(0, 200),
      thumb: web?.url || file.url,
      width: num(file.width),
      height: num(file.height),
      creator: nameOnly(r.creators?.[0]?.description).slice(0, 120) || null,
      creatorUrl: null,
      pageUrl: r.url || null,
      source: "Cleveland Museum of Art",
      license: "cc0",
      licenseName: "CC0",
      licenseUrl: CC0_URL,
      // The tombstone up to its measurements: "Title, date. Artist (dates). Medium".
      attribution: r.tombstone ? String(r.tombstone).split(";")[0].trim().slice(0, 400) : null,
      tags: [...words(r.title), ...words(r.type), ...words(r.technique), ...(r.culture || []).flatMap(words)].slice(0, 30),
      category: /photograph/i.test(String(r.type || "")) ? "photograph" : "artwork",
      downloadUrl: file.url
    };
  },
  async search({ q, page }, deps) {
    const p = pageOf(page);
    const params = new URLSearchParams({ q, cc0: "1", has_image: "1", limit: String(PER_PAGE), skip: String((p - 1) * PER_PAGE) });
    const data = await getJson(`${CLEVELAND}/?${params}`, this, deps);
    const total = Number(data.info?.total) || 0;
    return { page: p, totalPages: Math.min(Math.ceil(total / PER_PAGE) || 1, 20), results: (data.data || []).map((r) => this.record(r)).filter(Boolean) };
  },
  async lookup(id, deps) {
    const data = await getJson(`${CLEVELAND}/${encodeURIComponent(id)}`, this, deps);
    const record = this.record(data.data);
    if (!record) throw new CultureError("license_not_allowed", "That work is not CC0, so its image cannot be used.", 422);
    return record;
  },
  credit: (photo) => `${photo.creator ? `${photo.creator}, ` : ""}Cleveland Museum of Art (CC0)`,
  attribution: (photo) => `${photo.attribution || `"${photo.title || "Artwork"}"${photo.creator ? `, ${photo.creator}` : ""}`}. The Cleveland Museum of Art${photo.pageUrl ? ` (${photo.pageUrl})` : ""}. CC0: ${CC0_URL}`
};

// ---------------------------------------------------------------------------
// The Metropolitan Museum of Art
// ---------------------------------------------------------------------------

const MET = "https://collectionapi.metmuseum.org/public/collection";
const MET_PER_PAGE = 16; // every hit is a lookup of its own
const met = {
  key: "met",
  name: "The Met",
  kind: "archive",
  idPattern: /^\d{1,12}$/,
  hosts: ["https://images.metmuseum.org"],
  note: () => "The Met's Open Access: public-domain works as CC0, free for any use. Never its logo or an implied endorsement.",
  record(o) {
    if (!o?.isPublicDomain || !o.primaryImage) return null;
    return {
      provider: "met",
      id: String(o.objectID),
      title: String(o.title || "").slice(0, 200),
      thumb: o.primaryImageSmall || o.primaryImage,
      // The API gives no pixel sizes; originals are large (lib/autoPhoto.js treats the size as unknown but big).
      width: null,
      height: null,
      large: true,
      creator: String(o.artistDisplayName || o.culture || "").slice(0, 120) || null,
      creatorUrl: null,
      pageUrl: o.objectURL || null,
      source: "The Met",
      license: "cc0",
      licenseName: "CC0",
      licenseUrl: CC0_URL,
      attribution: [o.title, o.artistDisplayName, o.objectDate, o.creditLine].filter(Boolean).join(", ").slice(0, 400) || null,
      tags: [...(o.tags || []).map((t) => String(t?.term || "").toLowerCase()), ...words(o.objectName), ...words(o.classification), ...words(o.title)].filter(Boolean).slice(0, 30),
      category: /photograph/i.test(String(o.classification || "")) ? "photograph" : "artwork",
      downloadUrl: o.primaryImage
    };
  },
  async search({ q, page }, deps) {
    const p = pageOf(page);
    const params = new URLSearchParams({ q, hasImages: "true", offset: String((p - 1) * MET_PER_PAGE), limit: String(MET_PER_PAGE) });
    const data = await getJson(`${MET}/v1.1/search?${params}`, this, deps);
    const ids = (data.objectIDs || []).map(String).filter((id) => this.idPattern.test(id));
    // Four at a time, well under the Met's 80 requests a second; a lookup that fails is just left out.
    const objects = await mapLimited(ids, 4, (id) => getJson(`${MET}/v1/objects/${encodeURIComponent(id)}`, this, deps).catch((error) => (error?.code === "media_rate_limited" ? Promise.reject(error) : null)));
    return { page: p, totalPages: Math.min(Math.ceil((Number(data.total) || 0) / MET_PER_PAGE) || 1, 20), results: objects.map((o) => this.record(o)).filter(Boolean) };
  },
  async lookup(id, deps) {
    const record = this.record(await getJson(`${MET}/v1/objects/${encodeURIComponent(id)}`, this, deps));
    if (!record) throw new CultureError("license_not_allowed", "That work is not in the public domain, so its image cannot be used.", 422);
    return record;
  },
  credit: (photo) => `${photo.creator ? `${photo.creator}, ` : ""}The Met (CC0)`,
  attribution: (photo) => `${photo.attribution || `"${photo.title || "Artwork"}"`}. The Metropolitan Museum of Art${photo.pageUrl ? ` (${photo.pageUrl})` : ""}. CC0: ${CC0_URL}`
};

// ---------------------------------------------------------------------------
// NASA Image and Video Library
// ---------------------------------------------------------------------------

const NASA = "https://images-api.nasa.gov";
// A rights line that is not NASA's own: the item is left out.
const NOT_NASA = /copyright|©|\(c\)\s*\d|all rights reserved|courtesy of|getty|associated press|\bap photo\b|reuters/i;
// NASA hosts partners' pictures too: a launch company's own photos, and other
// agencies' images under their own licences (ESA/Hubble's, some of them
// share-alike). Every credit an item gives, in its photographer and
// secondary-creator fields or as "Credit: ..." in its description, must be
// NASA's alone ("NASA", "NASA/Kim Shiflett", "NASA/JPL-Caltech", "NASA's
// Goddard Space Flight Center"); an item that names no one is kept.
const OTHER_AGENCY = /\b(ESA|CSA|JAXA|Roscosmos|ISRO|European Space Agency|Canadian Space Agency|Japan Aerospace)\b/i;
const nasaOnly = (credit) => {
  const c = String(credit).replace(/&amp;/g, "&").trim();
  return /^NASA\b/i.test(c) && !/[,;&+]|\band\b/i.test(c) && !OTHER_AGENCY.test(c);
};
/** "Credit: X" lines in a description, each cut at its end (a tag, two spaces, a sentence, a hashtag). */
const descriptionCredits = (text) =>
  [...String(text || "").matchAll(/\bcredits?\s*:\s*([^<\n]+)/gi)].map((m) => m[1].split(/\s{2,}|\.\s|\s#|\backnowledg/i)[0].trim()).filter(Boolean);
const nasa = {
  key: "nasa",
  name: "NASA",
  kind: "archive",
  idPattern: /^[A-Za-z0-9_-]{1,64}$/,
  hosts: ["https://images-assets.nasa.gov"],
  note: () => "NASA imagery: no US copyright, credit NASA. Never imply NASA's endorsement, and keep NASA logos and staff out of promotional posts.",
  record(item) {
    const d = item?.data?.[0];
    if (!d || d.media_type !== "image" || !this.idPattern.test(String(d.nasa_id || ""))) return null;
    if (NOT_NASA.test(`${d.description || ""} ${d.photographer || ""} ${d.secondary_creator || ""}`)) return null;
    const credits = [d.photographer, d.secondary_creator].map((c) => String(c || "").trim()).filter(Boolean);
    if (![...credits, ...descriptionCredits(d.description)].every(nasaOnly)) return null;
    const links = (item.links || []).filter((l) => l?.render === "image" && /^https:\/\/images-assets\.nasa\.gov\//.test(String(l.href || "")));
    const named = (suffix) => links.find((l) => String(l.href).includes(`~${suffix}.`));
    // The largest JPEG rendition that has a size and fits 2400px; the original only when nothing else does.
    const file = [named("large"), named("medium"), named("orig"), named("small")].find((l) => l && /\.jpe?g$/i.test(l.href));
    if (!file) return null;
    const thumb = links.find((l) => l.rel === "preview") || named("small") || file;
    // NASA's links carry raw spaces; one that is already encoded stays as it is.
    const enc = (href) => {
      try {
        return encodeURI(decodeURI(String(href)));
      } catch {
        return encodeURI(String(href));
      }
    };
    const who = String(d.photographer || d.secondary_creator || "").replace(/^NASA\s*\/\s*/i, "").trim();
    return {
      provider: "nasa",
      id: String(d.nasa_id),
      title: String(d.title || "").slice(0, 200),
      thumb: enc(thumb.href),
      width: num(file.width),
      height: num(file.height),
      large: !file.width,
      creator: who.slice(0, 120) || null,
      creatorUrl: null,
      pageUrl: `https://images.nasa.gov/details/${encodeURIComponent(d.nasa_id)}`,
      source: d.center ? `NASA ${d.center}` : "NASA",
      license: "nasa",
      licenseName: "NASA media (no US copyright)",
      licenseUrl: "https://www.nasa.gov/nasa-brand-center/images-and-media/",
      attribution: null,
      tags: [...(d.keywords || []).map((k) => String(k).toLowerCase()), ...words(d.title)].slice(0, 30),
      category: "photograph",
      downloadUrl: enc(file.href)
    };
  },
  async search({ q, page }, deps) {
    const p = pageOf(page, 10);
    const params = new URLSearchParams({ q, media_type: "image", page: String(p), page_size: String(PER_PAGE) });
    const data = await getJson(`${NASA}/search?${params}`, this, deps);
    const total = Number(data.collection?.metadata?.total_hits) || 0;
    return { page: p, totalPages: Math.min(Math.ceil(total / PER_PAGE) || 1, 10), results: (data.collection?.items || []).map((item) => this.record(item)).filter(Boolean) };
  },
  async lookup(id, deps) {
    const data = await getJson(`${NASA}/search?${new URLSearchParams({ nasa_id: id, media_type: "image" })}`, this, deps);
    const record = this.record(data.collection?.items?.[0]);
    if (!record) throw new CultureError("license_not_allowed", "That NASA item names another rights holder, or has no image file.", 422);
    return record;
  },
  credit: (photo) => `Image: NASA${photo.creator ? ` / ${photo.creator}` : ""}`,
  attribution: (photo) => `"${photo.title || "Image"}", ${photo.source}${photo.creator ? `, ${photo.creator}` : ""}${photo.pageUrl ? ` (${photo.pageUrl})` : ""}. NASA media guidelines: ${photo.licenseUrl}`
};

// ---------------------------------------------------------------------------

/** Every source here, by key, in the order the picker lists them after Openverse and Unsplash. */
export const SOURCES = { pexels, pixabay, smithsonian, cleveland, met, nasa };

/** True when a source can be searched now (its key is set, or it needs none). */
export const sourceReady = (source) => !source.keyName || Boolean(sourceKey(source.keyName));

/** The image hosts the picker may show thumbnails from (the page's CSP img-src). */
export const SOURCE_IMAGE_HOSTS = [...new Set(Object.values(SOURCES).flatMap((s) => s.hosts))];
