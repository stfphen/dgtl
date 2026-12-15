// Auto photo (lib/autoPhoto.js and POST /api/assets/:id/photo/auto): the search
// ladder, the ranking, passing over a file that cannot be used, stopping on a
// rate limit, the streamed progress, and the download that exports nothing.
// Every provider response is canned: no DNS, no network.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const tmp = await mkdtemp(path.join(os.tmpdir(), "culture-auto-"));
process.env.CULTURE_DATA_DIR = tmp;
process.env.CULTURE_AI = "mock";
delete process.env.UNSPLASH_ACCESS_KEY;

const { autoPickPhoto, contentWords, photoQueries, photoTerms, rankPhotos } = await import("../lib/autoPhoto.js");
const { applySchema } = await import("../lib/db.js");
const { draftDownload } = await import("../lib/export.js");
const { cultureSettingsForTenant } = await import("../lib/settings.js");
const store = await import("../lib/store.js");
const { PORT, __setMediaDepsForTests, handler } = await import("../server/server.mjs");
const { dgtlGroupProfile } = await import("../profiles/dgtl-group.js");

after(async () => {
  store.__setCultureDbForTests(null);
  __setMediaDepsForTests(null);
  delete process.env.UNSPLASH_ACCESS_KEY;
  await rm(tmp, { recursive: true, force: true });
});

const dgtl = cultureSettingsForTenant(dgtlGroupProfile);
// A real 8x10 JPEG (the same fixture as culture-media.test.js).
const JPEG = Buffer.from("/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAACKADAAQAAAABAAAACgAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgACgAIAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMABAQEBAQEBgQEBgkGBgYJDAkJCQkMDwwMDAwMDxIPDw8PDw8SEhISEhISEhUVFRUVFRkZGRkZHBwcHBwcHBwcHP/bAEMBBAUFBwcHDAcHDB0UEBQdHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHf/dAAQAAf/aAAwDAQACEQMRAD8A4WiiivzM/oY//9k=", "base64");
const BROKEN = Buffer.concat([JPEG.subarray(0, 20), Buffer.alloc(200, 7)]); // looks like a JPEG, draws nothing
const lookup = async () => [{ address: "93.184.216.34", family: 4 }];
const OV = "https://api.openverse.org/v1/images/";
const codeOf = (code) => (error) => error?.code === code;
// An unsplash-key.txt on this Mac would add Unsplash to every run: pin Openverse
// unless a test is about Unsplash.
const OV_ONLY = { providers: ["openverse"] };

const jsonRes = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const imgRes = (buf = JPEG) => new Response(buf, { status: 200, headers: { "content-type": "image/jpeg", "content-length": String(buf.length) } });

const rec = (id, over = {}) => ({
  id,
  title: `Photo ${id}`,
  url: `https://live.staticflickr.com/1/${id}.jpg`,
  creator: `Creator ${id}`,
  license: "cc0",
  license_url: "https://creativecommons.org/publicdomain/zero/1.0/",
  foreign_landing_url: `https://www.flickr.com/photos/x/${id}`,
  source: "flickr",
  category: "photograph",
  width: 2000,
  height: 2500,
  tags: [],
  ...over
});

/**
 * A canned Openverse: `searches` maps the q parameter to a list of records;
 * every record answers its own lookup and serves `files[id]` (or a good JPEG).
 */
function openverse({ searches = {}, files = {}, status = {} }, calls = []) {
  const byId = new Map(Object.values(searches).flat().map((r) => [r.id, r]));
  return async (url, options = {}) => {
    calls.push(String(url));
    const u = new URL(url);
    if (`${u.origin}${u.pathname}` === OV) {
      const q = u.searchParams.get("q");
      if (status[q]) return new Response("{}", { status: status[q] });
      return jsonRes({ page_count: 1, results: searches[q] || [] });
    }
    const one = /^\/v1\/images\/([^/]+)\/$/.exec(u.pathname);
    if (u.host === "api.openverse.org" && one && byId.has(one[1])) return jsonRes(byId.get(one[1]));
    const file = /^\/1\/([^/]+)\.jpg$/.exec(u.pathname);
    if (u.host === "live.staticflickr.com" && file) {
      const body = files[file[1]];
      if (typeof body === "number") return new Response("nope", { status: body });
      return imgRes(body || JPEG);
    }
    return new Response("not found", { status: 404 });
  };
}

const ASSET = { assetType: "post", title: "Trend: Sneaker culture takes over the runway", payload: { hook: "Sneaker culture takes over the runway" } };
const ITEM = { title: "Sneakers on the runway", category_tags: ["streetwear_fashion"] };

// ---------------------------------------------------------------------------
// Queries and ranking (pure)
// ---------------------------------------------------------------------------

test("the search ladder goes from the post's own words to its category", () => {
  assert.deepEqual(contentWords("Trend: Nike’s new campaign with the 2026 crew"), ["Nike", "campaign", "crew"]);
  // Headline verbs make a photo search match a word, not a subject.
  assert.deepEqual(contentWords("Toronto Raptors unveil new jerseys"), ["Toronto", "Raptors", "jerseys"]);
  assert.deepEqual(photoQueries(ASSET, ITEM), ["Sneaker culture runway", "Sneaker culture", "Sneaker", "streetwear fashion", "streetwear"]);
  // No repeats when the rungs collapse, and a one-word title still searches.
  assert.deepEqual(photoQueries({ title: "Toronto" }, { category_tags: ["toronto"] }), ["Toronto"]);
  assert.deepEqual(photoQueries({ title: "" }, {}), []);
  assert.deepEqual(photoTerms(ASSET, ITEM).slice(0, 4), ["sneaker", "culture", "runway", "sneakers"]);
});

test("ranking prefers a sharp photo that fits the frame and matches the post", () => {
  const terms = ["sneaker", "runway"];
  const base = { provider: "openverse", license: "cc0", source: "flickr", rung: 0 };
  const ranked = rankPhotos([
    { ...base, id: "wide-small", position: 0, title: "Sneaker runway", width: 1024, height: 600 },
    { ...base, id: "tall-sharp", position: 1, title: "Sneakers on a runway", width: 2400, height: 3000 },
    { ...base, id: "unrelated", position: 2, title: "Harbour at dusk", width: 2400, height: 3000 },
    { ...base, id: "logo", position: 3, title: "Sneaker brand logo", width: 2400, height: 3000 }
  ], { terms, width: 1080, height: 1350 });
  assert.equal(ranked[0].id, "tall-sharp");
  assert.equal(ranked.at(-1).id, "logo");
  assert.ok(ranked[0].why.includes("portrait"), ranked[0].why.join());
  assert.match(ranked[0].why[0], /matches “sneaker, runway”/);
  assert.ok(ranked.find((c) => c.id === "wide-small").why.includes("small, will soften"));
  assert.ok(ranked.at(-1).why.includes("may not be a photo"));

  // Seen live: Openverse's Flickr files are 1024px, blown up 2x at 1080x1350. A
  // sharp stock photo from the broader search beats a soft exact-title match.
  const live = rankPhotos([
    { ...base, id: "flickr-exact", rung: 1, position: 0, license: "by", title: "Sneaker Culture", width: 1024, height: 683 },
    { ...base, id: "stocksnap", rung: 2, position: 1, source: "stocksnap", title: "Nike Sneakers", width: 3000, height: 2000 }
  ], { terms, width: 1080, height: 1350 });
  assert.equal(live[0].id, "stocksnap");
  // A square frame (the flyer pack) wants a square photo.
  const square = rankPhotos([
    { ...base, id: "tall", position: 0, title: "x", width: 2000, height: 3000 },
    { ...base, id: "square", position: 1, title: "x", width: 2400, height: 2400 }
  ], { terms: [], width: 1080, height: 1080 });
  assert.equal(square[0].id, "square");
});

// ---------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------

test("an auto pick climbs the ladder, ranks, fetches the best and reports each stage", async () => {
  const calls = [];
  const fetchImpl = openverse({
    searches: {
      // The headline finds nothing (Openverse matches every word): the next rung does.
      "Sneaker culture": [rec("a", { title: "Street market", width: 1024, height: 680 }), rec("b", { title: "Sneakers on the runway", tags: [{ name: "sneakers" }] })]
    }
  }, calls);
  const events = [];
  const result = await autoPickPhoto({ asset: ASSET, item: ITEM }, { ...OV_ONLY, fetchImpl, lookup, onProgress: (e) => events.push(e) });

  assert.equal(result.photo.id, "b");
  assert.equal(result.photo.file, "openverse-b.jpg");
  assert.equal(result.pick.rank, 1);
  assert.deepEqual(result.queries.slice(0, 2), ["Sneaker culture runway", "Sneaker culture"]);
  assert.equal(result.queries.length, 5, "two photos is a thin pool: the whole ladder was searched");
  assert.equal(result.photo.autoPick.considered, 2);
  assert.deepEqual(result.photo.autoPick.passed, []);
  // Ranking fields never reach what is stored on the asset.
  assert.equal(result.photo.tags, undefined);
  assert.equal(result.photo.downloadUrl, undefined);

  // Only photographs of a usable size are asked for.
  const search = new URL(calls.find((c) => c.startsWith(OV + "?")));
  assert.equal(search.searchParams.get("category"), "photograph");
  assert.equal(search.searchParams.get("size"), "large,medium");
  assert.equal(search.searchParams.get("license"), "cc0,pdm,by");

  const stages = [...new Set(events.map((e) => e.stage))];
  assert.deepEqual(stages, ["read", "search", "rank", "download"]);
  assert.ok(events.some((e) => e.stage === "download" && /100%/.test(e.label)), "byte progress reaches 100%");
  const pcts = events.map((e) => e.pct);
  assert.deepEqual(pcts, [...pcts].sort((x, y) => x - y), "progress only moves forward on a clean run");
  assert.ok(pcts.at(-1) <= 85, "the server's save and render stages come after");
});

test("the ladder stops once the pool holds enough sharp photos, not just enough photos", async () => {
  const soft = Array.from({ length: 12 }, (_, i) => rec(`soft${i}`, { title: "Sneaker culture", width: 1024, height: 683 }));
  const sharp = Array.from({ length: 3 }, (_, i) => rec(`sharp${i}`, { title: "Sneakers", width: 3000, height: 3750, source: "stocksnap" }));
  const calls = [];
  const climbs = openverse({ searches: { "Sneaker culture runway": soft, "Sneaker culture": sharp } }, calls);
  const result = await autoPickPhoto({ asset: ASSET, item: ITEM }, { ...OV_ONLY, fetchImpl: climbs, lookup });
  assert.deepEqual(result.queries, ["Sneaker culture runway", "Sneaker culture"]);
  assert.match(result.photo.id, /^sharp/);
  // Enough sharp ones on the first search: one search, no more.
  const once = [];
  await autoPickPhoto({ asset: ASSET, item: ITEM }, { ...OV_ONLY, fetchImpl: openverse({ searches: { "Sneaker culture runway": [...soft, ...sharp] } }, once), lookup });
  assert.equal(once.filter((c) => c.startsWith(OV + "?")).length, 1);
});

test("a photo that cannot be downloaded or drawn is passed over for the next best", async () => {
  const fetchImpl = openverse({
    searches: { "Sneaker culture runway": [rec("top"), rec("gone"), rec("next")] },
    files: { top: BROKEN, gone: 404 }
  });
  const events = [];
  const result = await autoPickPhoto({ asset: ASSET, item: ITEM }, { ...OV_ONLY, fetchImpl, lookup, onProgress: (e) => events.push(e) });
  assert.equal(result.photo.id, "next");
  assert.equal(result.pick.rank, 3);
  assert.equal(events.filter((e) => /^Passed over/.test(e.label)).length, 2);
  assert.ok(events.some((e) => /Trying the next best \(3 of 3\)/.test(e.label)));

  // All of them unusable: a clear error, not a blank graphic.
  const none = openverse({ searches: { "Sneaker culture runway": [rec("x1"), rec("x2")] }, files: { x1: BROKEN, x2: BROKEN } });
  await assert.rejects(autoPickPhoto({ asset: ASSET, item: ITEM }, { ...OV_ONLY, fetchImpl: none, lookup }), codeOf("no_photo_usable"));
});

test("a rate limit stops the run instead of hammering the provider", async () => {
  // While searching, with nothing found yet.
  const limited = openverse({ searches: {}, status: { "Sneaker culture runway": 429 } });
  await assert.rejects(autoPickPhoto({ asset: ASSET, item: ITEM }, { ...OV_ONLY, fetchImpl: limited, lookup }), codeOf("media_rate_limited"));
  // While downloading: not a reason to try the next photo.
  const calls = [];
  const fileLimited = openverse({ searches: { "Sneaker culture runway": [rec("r1"), rec("r2")] }, files: { r1: 429 } }, calls);
  await assert.rejects(autoPickPhoto({ asset: ASSET, item: ITEM }, { ...OV_ONLY, fetchImpl: fileLimited, lookup }), codeOf("media_rate_limited"));
  assert.ok(!calls.some((c) => c.includes("/r2")), "the second photo was not tried");
  // Nothing anywhere on the ladder.
  await assert.rejects(autoPickPhoto({ asset: ASSET, item: ITEM }, { ...OV_ONLY, fetchImpl: openverse({}), lookup }), codeOf("no_photo_found"));
  await assert.rejects(autoPickPhoto({ asset: { title: "" }, item: {} }, { ...OV_ONLY, fetchImpl: openverse({}), lookup }), codeOf("no_photo_query"));
});

test("Try another moves past the current photo and earlier auto picks", async () => {
  const fetchImpl = openverse({ searches: { "Sneaker culture runway": [rec("p1"), rec("p2"), rec("p3")] } });
  const first = await autoPickPhoto({ asset: ASSET, item: ITEM }, { ...OV_ONLY, fetchImpl, lookup });
  assert.equal(first.photo.id, "p1");
  const second = await autoPickPhoto({ asset: { ...ASSET, payload: { ...ASSET.payload, photo: first.photo } }, item: ITEM }, { ...OV_ONLY, fetchImpl, lookup });
  assert.equal(second.photo.id, "p2");
  assert.deepEqual(second.photo.autoPick.passed, ["openverse:p1"]);
  const third = await autoPickPhoto({ asset: { ...ASSET, payload: { ...ASSET.payload, photo: second.photo } }, item: ITEM }, { ...OV_ONLY, fetchImpl, lookup });
  assert.equal(third.photo.id, "p3");
  assert.deepEqual(third.photo.autoPick.passed, ["openverse:p1", "openverse:p2"]);
});

test("a refused Unsplash key does not sink a run Openverse can finish", async () => {
  process.env.UNSPLASH_ACCESS_KEY = "bad-key";
  try {
    const ov = openverse({ searches: { "Sneaker culture runway": [rec("ok")] } });
    const calls = [];
    const fetchImpl = async (url, options) => {
      calls.push(String(url));
      if (String(url).startsWith("https://api.unsplash.com/")) return new Response("{}", { status: 401 });
      return ov(url, options);
    };
    const events = [];
    const result = await autoPickPhoto({ asset: ASSET, item: ITEM }, { fetchImpl, lookup, onProgress: (e) => events.push(e) });
    assert.equal(result.photo.provider, "openverse");
    assert.equal(calls.filter((c) => c.startsWith("https://api.unsplash.com/")).length, 1, "Unsplash is asked once, then dropped");
    assert.equal(new URL(calls.find((c) => c.startsWith("https://api.unsplash.com/"))).searchParams.get("orientation"), "portrait");
    assert.match(events.find((e) => e.stage === "search").label, /Openverse and Unsplash/);
  } finally {
    delete process.env.UNSPLASH_ACCESS_KEY;
  }
});

test("an Unsplash rate limit sets Unsplash aside; the run finishes on Openverse", async () => {
  // A demo key's 50 requests an hour run out fast. Searching: the first Openverse
  // rung is empty, so nothing is in the pool when Unsplash refuses.
  process.env.UNSPLASH_ACCESS_KEY = "demo-key";
  try {
    const ov = openverse({ searches: { "Sneaker culture": [rec("ov1")] } });
    const calls = [];
    const searchLimited = async (url, options) => {
      calls.push(String(url));
      if (String(url).startsWith("https://api.unsplash.com/")) return new Response("{}", { status: 429 });
      return ov(url, options);
    };
    const events = [];
    const result = await autoPickPhoto({ asset: ASSET, item: ITEM }, { fetchImpl: searchLimited, lookup, onProgress: (e) => events.push(e) });
    assert.equal(result.photo.id, "ov1");
    assert.deepEqual(result.providersDown, ["unsplash"]);
    assert.equal(calls.filter((c) => c.startsWith("https://api.unsplash.com/")).length, 1);
    const searches = events.filter((e) => e.stage === "search").map((e) => e.label);
    assert.match(searches[0], /Openverse and Unsplash/);
    assert.match(searches[1], /^Searching Openverse for/);

    // Picking: Unsplash's photo ranks first, but its lookup is refused; Openverse's is next.
    const unsplash = (id) => ({ id, alt_description: "sneakers on a runway", width: 4000, height: 5000, likes: 900, urls: { raw: `https://images.unsplash.com/photo-${id}?ixid=t`, small: `https://images.unsplash.com/photo-${id}?w=400` }, links: { html: `https://unsplash.com/photos/${id}`, download_location: `https://api.unsplash.com/photos/${id}/download` }, user: { name: "Bo", links: { html: "https://unsplash.com/@bo" } } });
    const ov2 = openverse({ searches: { "Sneaker culture runway": [rec("ov2", { title: "Sneaker", width: 1024, height: 683 })] } });
    const lookupLimited = async (url, options) => {
      const u = new URL(url);
      if (u.host === "api.unsplash.com" && u.pathname === "/search/photos") return jsonRes({ total_pages: 1, results: [unsplash("u1")] });
      if (u.host === "api.unsplash.com") return new Response("{}", { status: 429 });
      return ov2(url, options);
    };
    const picked = [];
    const second = await autoPickPhoto({ asset: ASSET, item: ITEM }, { fetchImpl: lookupLimited, lookup, onProgress: (e) => picked.push(e) });
    assert.equal(second.photo.provider, "openverse");
    assert.equal(second.photo.id, "ov2");
    assert.equal(second.pick.rank, 2);
    assert.ok(picked.some((e) => /Unsplash is refusing requests \(media_rate_limited\)/.test(e.label)));
  } finally {
    delete process.env.UNSPLASH_ACCESS_KEY;
  }
});

test("a draft download is the PNG, or for a carousel every slide plus captions", () => {
  const payload = { franchise_name: "Signal", hook: "Sneakers take the runway", angle: "Why it matters.", cover_hook: "Sneakers", slides: [{ heading: "One", body: "Two" }], cta: "Save this" };
  const post = draftDownload({ assetType: "post", payload, captions: { instagram: "cap" } }, { settings: dgtl });
  assert.equal(post.name, "signal-post.png");
  assert.equal(post.type, "image/png");
  assert.equal(post.buffer.readUInt32BE(0), 0x89504e47);
  const carousel = draftDownload({ assetType: "carousel", payload, captions: { instagram: "cap" } }, { settings: dgtl });
  assert.equal(carousel.name, "signal-carousel.zip");
  assert.equal(carousel.slides, 3);
  const names = carousel.buffer.toString("latin1");
  for (const name of ["signal-carousel-1.png", "signal-carousel-2.png", "signal-carousel-3.png", "signal-carousel.txt"]) assert.ok(names.includes(name), name);
});

// ---------------------------------------------------------------------------
// The route: streamed progress, then a download that exports nothing
// ---------------------------------------------------------------------------

function request(port, { method = "GET", path: url, cookie, body }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ port, method, path: url, headers: { host: `127.0.0.1:${PORT}`, ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) } }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}
const lines = (buffer) => buffer.toString("utf8").trim().split("\n").map((l) => JSON.parse(l));

test("the auto photo route streams its stages, sets the photo and leaves the graphic editable", async () => {
  const db = new PGlite();
  await applySchema(db);
  store.__setCultureDbForTests(db);
  const server = http.createServer(handler).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const port = server.address().port;
  try {
    const scope = { teamId: store.LOCAL_TEAM, tenantId: "dgtl-group" };
    const { item } = await store.createItem({ ...scope, item: { title: ITEM.title, canonical_url: "https://e.com/sneakers", content_hash: "h-auto", source_name: "Hypebeast", category_tags: ITEM.category_tags } });
    const [post, done, brief] = await store.createAssets({
      ...scope,
      itemId: item.id,
      packageId: "pkg_auto",
      assets: [
        { asset_type: "post", template_key: "dgtl_signal", title: ASSET.title, hook: ASSET.payload.hook, payload: { hook: ASSET.payload.hook }, captions: {}, rights_notes: "orig" },
        { asset_type: "post", template_key: "dgtl_signal", title: ASSET.title, hook: "x", payload: { hook: "x" }, captions: {}, rights_notes: "orig" },
        // The brief card has no photo slot (the quote card takes one as a Backdrop).
        { asset_type: "brief", template_key: "dgtl_brief", title: "A brief", hook: "A brief", payload: { title: "A brief", points: ["One", "Two", "Three"] }, captions: {}, rights_notes: "orig" }
      ]
    });
    await store.updateAsset({ ...scope, id: post.id, status: "approved", userId: "local" });
    await store.updateAsset({ ...scope, id: done.id, status: "approved", userId: "local" });
    await store.markExported({ ...scope, ids: [done.id] });

    const page = await request(port, { path: "/" });
    const cookie = String(page.headers["set-cookie"]).split(";")[0];
    __setMediaDepsForTests({ ...OV_ONLY, fetchImpl: openverse({ searches: { "Sneaker culture runway": [rec("route1", { title: "Sneakers on a runway" })] } }), lookup });

    // The manual picker's first search comes from the same ladder.
    const listed = JSON.parse((await request(port, { path: "/api/assets?tenantId=dgtl-group", cookie })).body);
    assert.equal(listed.assets.find((a) => a.id === post.id).photoQuery, "Sneaker culture runway");

    const res = await request(port, { method: "POST", path: `/api/assets/${post.id}/photo/auto`, cookie, body: { tenantId: "dgtl-group" } });
    assert.equal(res.status, 200);
    assert.match(res.headers["content-type"], /^application\/x-ndjson/);
    const events = lines(res.body);
    const last = events.at(-1);
    assert.equal(last.type, "done", JSON.stringify(last));
    assert.deepEqual([...new Set(events.slice(0, -1).map((e) => e.stage))], ["read", "search", "rank", "download", "save", "render"]);
    assert.equal(last.pct, 100);
    assert.equal(last.asset.payload.photo.id, "route1");
    assert.equal(last.asset.payload.photo.autoPick.considered, 1);
    assert.match(last.asset.rightsNotes, /licensed stock photo/);
    // Approved before, so the new photo sends it back for a fresh approval.
    assert.equal(last.reopened, true);
    assert.equal(last.asset.status, "needs_review");
    assert.equal(last.download, `/api/assets/${post.id}/download`);

    const file = await request(port, { path: last.download, cookie });
    assert.equal(file.status, 200);
    assert.equal(file.headers["content-type"], "image/png");
    assert.match(file.headers["content-disposition"], /^attachment; filename=".+\.png"$/);
    assert.equal(Number(file.headers["content-length"]), file.body.length);
    assert.equal(file.body.readUInt32BE(0), 0x89504e47);
    assert.equal((await store.getAsset({ ...scope, id: post.id })).status, "needs_review", "a download exports nothing");

    // Fails fast, before any stream: exported, or no photo slot.
    assert.equal((await request(port, { method: "POST", path: `/api/assets/${done.id}/photo/auto`, cookie, body: { tenantId: "dgtl-group" } })).status, 409);
    assert.equal((await request(port, { method: "POST", path: `/api/assets/${brief.id}/photo/auto`, cookie, body: { tenantId: "dgtl-group" } })).status, 409);

    // A failure mid-run arrives as an error event, and the photo is untouched.
    __setMediaDepsForTests({ ...OV_ONLY, fetchImpl: openverse({ status: { "Sneaker culture runway": 429 } }), lookup });
    const limited = await request(port, { method: "POST", path: `/api/assets/${post.id}/photo/auto`, cookie, body: { tenantId: "dgtl-group" } });
    assert.equal(limited.status, 200);
    const failure = lines(limited.body).at(-1);
    assert.equal(failure.type, "error");
    assert.equal(failure.code, "media_rate_limited");
    assert.equal((await store.getAsset({ ...scope, id: post.id })).payload.photo.id, "route1");
  } finally {
    server.close();
    __setMediaDepsForTests(null);
    store.__setCultureDbForTests(null);
    await db.close();
  }
});
