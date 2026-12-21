// Stock photos (lib/media.js): licence filters, lookup by id, the download
// guard, rendering with an embedded photo, and the credit everywhere it must go.
// Every provider response is canned: no DNS, no network.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const tmp = await mkdtemp(path.join(os.tmpdir(), "culture-media-"));
process.env.CULTURE_DATA_DIR = tmp;
process.env.CULTURE_AI = "mock";
delete process.env.UNSPLASH_ACCESS_KEY;

const { applySchema } = await import("../lib/db.js");
const { captionText } = await import("../lib/export.js");
const { fetchPhoto, libraryThumb, lookupPhoto, mediaProviders, normalizeJpeg, openverseThumb, photoAttribution, photoCredit, searchPhotos, unsplashKey, wikimediaThumb } = await import("../lib/media.js");
const { rightsNotesFor } = await import("../lib/pipeline.js");
const { renderAsset, supportsPhoto, svgToPng } = await import("../lib/render.js");
const { cultureSettingsForTenant } = await import("../lib/settings.js");
const store = await import("../lib/store.js");
const { dgtlGroupProfile } = await import("../profiles/dgtl-group.js");
const { dmtvProfile } = await import("../profiles/dmtv.js");

after(async () => {
  store.__setCultureDbForTests(null);
  delete process.env.UNSPLASH_ACCESS_KEY;
  await rm(tmp, { recursive: true, force: true });
});

const dgtl = cultureSettingsForTenant(dgtlGroupProfile);
const dmtv = cultureSettingsForTenant(dmtvProfile);
const JPEG = Buffer.from("/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAACKADAAQAAAABAAAACgAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgACgAIAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMABAQEBAQEBgQEBgkGBgYJDAkJCQkMDwwMDAwMDxIPDw8PDw8SEhISEhISEhUVFRUVFRkZGRkZHBwcHBwcHBwcHP/bAEMBBAUFBwcHDAcHDB0UEBQdHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHf/dAAQAAf/aAAwDAQACEQMRAD8A4WiiivzM/oY//9k=", "base64");
const lookup = async () => [{ address: "93.184.216.34", family: 4 }];

function fakeFetch(routes, calls) {
  return async (url, options = {}) => {
    calls.push({ url: String(url), headers: options.headers || {} });
    const u = new URL(url);
    const route = routes[`${u.origin}${u.pathname}`];
    return route ? route(u, options) : new Response("not found", { status: 404 });
  };
}
const jsonRes = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const imgRes = (buf = JPEG, type = "image/jpeg") => new Response(buf, { status: 200, headers: { "content-type": type } });
const codeOf = (code) => (error) => error?.code === code;

const OV = "https://api.openverse.org/v1/images/";
const OV_ID = "e7380edf-237e-4a94-9e7b-02add930d7e3";
const ovRecord = (over = {}) => ({
  id: OV_ID,
  title: "Concert crowd",
  url: "https://live.staticflickr.com/3490/crowd_b.jpg",
  thumbnail: `${OV}${OV_ID}/thumb/`,
  creator: "Ann Example",
  creator_url: "https://www.flickr.com/photos/ann",
  license: "by",
  license_version: "2.0",
  license_url: "https://creativecommons.org/licenses/by/2.0/",
  foreign_landing_url: "https://www.flickr.com/photos/ann/1",
  source: "flickr",
  width: 1024,
  height: 616,
  ...over
});
const unsplashPhoto = (id = "abc123", over = {}) => ({
  id,
  alt_description: "a crowd at a concert",
  width: 4000,
  height: 6000,
  urls: { raw: `https://images.unsplash.com/photo-${id}?ixid=track_${id}&ixlib=rb-4.0.3`, small: `https://images.unsplash.com/photo-${id}?ixid=track_${id}&w=400` },
  links: { html: `https://unsplash.com/photos/${id}`, download_location: `https://api.unsplash.com/photos/${id}/download?ixid=track_${id}` },
  user: { name: "Bo Shooter", links: { html: "https://unsplash.com/@bo" } },
  ...over
});

test("Openverse search asks for, and enforces, licences that allow commercial edits", async () => {
  const calls = [];
  const fetchImpl = fakeFetch({
    [OV]: () => jsonRes({ page_count: 3, results: [ovRecord(), ovRecord({ id: "nc-1", license: "by-nc" }), ovRecord({ id: "sa-1", license: "by-sa" }), ovRecord({ id: "pd-1", license: "pdm" })] })
  }, calls);
  const result = await searchPhotos({ provider: "openverse", query: "concert crowd" }, { fetchImpl, lookup });
  assert.deepEqual(result.results.map((p) => p.id), [OV_ID, "pd-1"]);
  assert.equal(result.totalPages, 3);
  const url = new URL(calls[0].url);
  assert.equal(url.searchParams.get("license"), "cc0,pdm,by");
  assert.equal(url.searchParams.get("extension"), "jpg,png");
  assert.equal(url.searchParams.get("page_size"), "20"); // the anonymous maximum: 24 is a 401
  assert.equal(calls[0].headers["user-agent"], "CultureEngine/0.1 (local desktop app)"); // a generic client name
  // The page gets cards, never the file URL the server will download.
  assert.equal(result.results[0].downloadUrl, undefined);
  assert.equal(result.results[0].licenseName, "CC BY 2.0");
  // Openverse refuses browsers, so the picker's thumbnail is served locally, by id.
  assert.equal(result.results[0].thumb, `/api/media/thumb?id=${OV_ID}`);
  await assert.rejects(searchPhotos({ provider: "openverse", query: "  " }, { fetchImpl, lookup }), codeOf("invalid_query"));
  await assert.rejects(searchPhotos({ provider: "cosmos", query: "x" }, { fetchImpl, lookup }), codeOf("invalid_provider"));
});

test("Unsplash needs a key, sends it as Client-ID and drops paid Unsplash+ photos", async (t) => {
  const calls = [];
  const fetchImpl = fakeFetch({
    "https://api.unsplash.com/search/photos": () => jsonRes({
      total_pages: 2,
      results: [unsplashPhoto("free1"), unsplashPhoto("plus1", { premium: true }), unsplashPhoto("plus2", { urls: { raw: "https://plus.unsplash.com/premium_photo-2?ixid=x", small: "https://plus.unsplash.com/premium_photo-2?w=400" } })]
    })
  }, calls);
  if (!unsplashKey()) {
    assert.equal(mediaProviders().find((p) => p.key === "unsplash").ready, false);
    await assert.rejects(searchPhotos({ provider: "unsplash", query: "crowd" }, { fetchImpl, lookup }), codeOf("media_key_missing"));
  } else {
    t.diagnostic("an unsplash-key.txt is present, so the no-key case was skipped");
  }
  process.env.UNSPLASH_ACCESS_KEY = "test-key";
  try {
    assert.equal(mediaProviders().find((p) => p.key === "unsplash").ready, true);
    const result = await searchPhotos({ provider: "unsplash", query: "crowd" }, { fetchImpl, lookup });
    assert.deepEqual(result.results.map((p) => p.id), ["free1"]);
    assert.equal(calls.at(-1).headers.authorization, "Client-ID test-key");
    // Thumbnails hotlink the URL Unsplash returned; credit links carry the app's utm tags.
    assert.equal(result.results[0].thumb, "https://images.unsplash.com/photo-free1?ixid=track_free1&w=400");
    assert.match(result.results[0].creatorUrl, /^https:\/\/unsplash\.com\/@bo\?utm_source=[^&]+&utm_medium=referral$/);
  } finally {
    delete process.env.UNSPLASH_ACCESS_KEY;
  }
});

test("Picking a photo looks it up by id and downloads it through the guard", async () => {
  await assert.rejects(lookupPhoto({ provider: "openverse", id: "../../etc/passwd" }), codeOf("invalid_photo"));

  const calls = [];
  const fetchImpl = fakeFetch({
    [`${OV}${OV_ID}/`]: () => jsonRes(ovRecord()),
    "https://live.staticflickr.com/3490/crowd_b.jpg": () => imgRes()
  }, calls);
  const stored = await fetchPhoto({ provider: "openverse", id: OV_ID }, { fetchImpl, lookup });
  assert.deepEqual(calls.map((c) => c.url), [`${OV}${OV_ID}/`, "https://live.staticflickr.com/3490/crowd_b.jpg"]);
  assert.equal(stored.file, `openverse-${OV_ID}.jpg`);
  assert.equal(stored.mime, "image/jpeg");
  assert.equal(stored.license, "by");
  assert.equal(stored.downloadUrl, undefined);
  assert.deepEqual(await readFile(path.join(tmp, "media", stored.file)), JPEG);

  // A licence that changed upstream is refused at pick time, not trusted from the search.
  const nc = fakeFetch({ [`${OV}${OV_ID}/`]: () => jsonRes(ovRecord({ license: "by-nc" })) }, []);
  await assert.rejects(fetchPhoto({ provider: "openverse", id: OV_ID }, { fetchImpl: nc, lookup }), codeOf("license_not_allowed"));

  // Unsplash: the file keeps its ixid, comes as JPEG, and the use is reported once.
  process.env.UNSPLASH_ACCESS_KEY = "test-key";
  try {
    const uCalls = [];
    const uFetch = fakeFetch({
      "https://api.unsplash.com/photos/abc123": () => jsonRes(unsplashPhoto()),
      "https://images.unsplash.com/photo-abc123": () => imgRes(),
      "https://api.unsplash.com/photos/abc123/download": () => jsonRes({ url: "https://images.unsplash.com/photo-abc123" })
    }, uCalls);
    const photo = await fetchPhoto({ provider: "unsplash", id: "abc123" }, { fetchImpl: uFetch, lookup });
    const file = new URL(uCalls[1].url);
    assert.equal(file.searchParams.get("ixid"), "track_abc123");
    assert.equal(file.searchParams.get("fm"), "jpg");
    const pings = uCalls.filter((c) => c.url.includes("/download"));
    assert.equal(pings.length, 1);
    assert.equal(new URL(pings[0].url).searchParams.get("ixid"), "track_abc123");
    assert.equal(pings[0].headers.authorization, "Client-ID test-key");
    assert.equal(photo.licenseName, "Unsplash License");
    assert.equal(photo.trackUrl, undefined);
    assert.match(photoAttribution(photo), /^Photo by Bo Shooter on Unsplash/);
  } finally {
    delete process.env.UNSPLASH_ACCESS_KEY;
  }
});

test("Openverse thumbnails are fetched by id only, and capped", async () => {
  const calls = [];
  const fetchImpl = fakeFetch({ [`${OV}${OV_ID}/thumb/`]: () => imgRes() }, calls);
  const thumb = await openverseThumb(OV_ID, { fetchImpl, lookup });
  assert.equal(thumb.mime, "image/jpeg");
  assert.deepEqual(calls.map((c) => c.url), [`${OV}${OV_ID}/thumb/`]);
  await assert.rejects(openverseThumb("https://evil.example/x"), codeOf("invalid_photo"));
  const big = fakeFetch({ [`${OV}big-1/thumb/`]: () => imgRes(Buffer.concat([JPEG, Buffer.alloc(4 * 1024 * 1024)])) }, []);
  await assert.rejects(openverseThumb("big-1", { fetchImpl: big, lookup }), codeOf("photo_too_large"));
});

test("A Wikimedia photo falls back to Wikimedia's own fixed-width renditions", async () => {
  const WM = "https://upload.wikimedia.org/wikipedia/commons/9/94/Crowd_2015.jpg";
  assert.equal(wikimediaThumb(WM, 330), "https://upload.wikimedia.org/wikipedia/commons/thumb/9/94/Crowd_2015.jpg/330px-Crowd_2015.jpg");
  assert.equal(wikimediaThumb("https://live.staticflickr.com/1/x.jpg", 330), null);
  const calls = [];
  const fetchImpl = fakeFetch({
    [OV]: () => jsonRes({ page_count: 1, results: [ovRecord({ id: "wm-1", url: WM, width: 4000, height: 3000, source: "wikimedia" })] }),
    [`${OV}wm-1/thumb/`]: () => new Response(JSON.stringify({ detail: "Thumbnail unavailable from provider." }), { status: 424 }),
    // Rate limited once, then served: the fallback retries.
    "https://upload.wikimedia.org/wikipedia/commons/thumb/9/94/Crowd_2015.jpg/330px-Crowd_2015.jpg": (() => {
      let n = 0;
      return () => (n++ === 0 ? new Response("slow down", { status: 429 }) : imgRes());
    })()
  }, calls);
  await searchPhotos({ provider: "openverse", query: "crowd" }, { fetchImpl, lookup });
  const thumb = await openverseThumb("wm-1", { fetchImpl, lookup, retryDelayMs: 1 });
  assert.equal(thumb.mime, "image/jpeg");
  const wm = calls.filter((c) => c.url.startsWith("https://upload.wikimedia.org/"));
  assert.equal(wm.length, 2);
  assert.equal(wm[1].url, "https://upload.wikimedia.org/wikipedia/commons/thumb/9/94/Crowd_2015.jpg/330px-Crowd_2015.jpg");
  // Cached after that: no more requests.
  const before = calls.length;
  await openverseThumb("wm-1", { fetchImpl, lookup });
  assert.equal(calls.length, before);
  // An id the server never searched has no fallback.
  await assert.rejects(openverseThumb("never-seen", { fetchImpl, lookup }), codeOf("photo_not_found"));
});

test("JPEG fill bytes are stripped so resvg can draw the photo; undrawable files are refused", async () => {
  // A legal JPEG with an 0xFF fill byte after SOI (ff d8 ff ff e0 …): resvg draws nothing for it.
  const padded = Buffer.concat([JPEG.subarray(0, 2), Buffer.from([0xff]), JPEG.subarray(2)]);
  assert.deepEqual(normalizeJpeg(padded), JPEG);
  assert.equal(normalizeJpeg(JPEG), JPEG); // untouched when already clean
  const routes = (body) => fakeFetch({ [`${OV}${OV_ID}/`]: () => jsonRes(ovRecord()), "https://live.staticflickr.com/3490/crowd_b.jpg": () => imgRes(body) }, []);
  const stored = await fetchPhoto({ provider: "openverse", id: OV_ID }, { fetchImpl: routes(padded), lookup });
  assert.deepEqual(await readFile(path.join(tmp, "media", stored.file)), JPEG);
  // Looks like a JPEG, but there is no image in it: refused at pick time, not drawn as a blank.
  const broken = Buffer.concat([JPEG.subarray(0, 20), Buffer.alloc(200, 7)]);
  await assert.rejects(fetchPhoto({ provider: "openverse", id: OV_ID }, { fetchImpl: routes(broken), lookup }), codeOf("photo_not_drawable"));
});

test("Downloads are capped, must be JPEG or PNG, and cannot redirect to a private address", async () => {
  const withImage = (response) => fakeFetch({ [`${OV}${OV_ID}/`]: () => jsonRes(ovRecord()), "https://live.staticflickr.com/3490/crowd_b.jpg": response }, []);
  await assert.rejects(
    fetchPhoto({ provider: "openverse", id: OV_ID }, { fetchImpl: withImage(() => imgRes(Buffer.concat([JPEG, Buffer.alloc(12 * 1024 * 1024)]))), lookup }),
    codeOf("photo_too_large")
  );
  await assert.rejects(
    fetchPhoto({ provider: "openverse", id: OV_ID }, { fetchImpl: withImage(() => imgRes(Buffer.from("<html>nope</html>"), "image/jpeg")), lookup }),
    codeOf("photo_not_image")
  );
  await assert.rejects(
    fetchPhoto({ provider: "openverse", id: OV_ID }, { fetchImpl: withImage(() => new Response(null, { status: 302, headers: { location: "http://127.0.0.1:8791/api" } })), lookup }),
    (error) => error?.name === "SsrfBlockedError"
  );
});

const PHOTO = {
  provider: "openverse",
  id: "fixture",
  file: "openverse-fixture.jpg",
  title: "Concert crowd",
  creator: "Ann Example",
  pageUrl: "https://www.flickr.com/photos/ann/1",
  license: "by",
  licenseName: "CC BY 2.0",
  licenseUrl: "https://creativecommons.org/licenses/by/2.0/"
};
await mkdir(path.join(tmp, "media"), { recursive: true });
await writeFile(path.join(tmp, "media", PHOTO.file), JPEG);
const ITEM = { source_name: "Social Media Today", thumbnail_url: "https://img.example.com/never-drawn.jpg" };
const asset = (assetType, payload) => ({ assetType, payload: { hook: "Instagram changes how Reels reach non-followers", angle: "What it means for brand campaigns.", quote: "We are prioritizing original content", cover_hook: "What the Reels change means", slides: [{ heading: "One", body: "Two" }], cta: "Save this", ...payload } });

test("A photo is drawn behind the copy, embedded, with its credit; the source image never is", () => {
  const post = renderAsset(asset("post", { photo: PHOTO }), { settings: dgtl, item: ITEM });
  const svg = post.slides[0];
  assert.equal(post.templateKey, "dgtl_signal");
  assert.match(svg, /<image href="data:image\/jpeg;base64,/);
  assert.match(svg, /PHOTO: ANN EXAMPLE, CC BY 2\.0/);
  assert.doesNotMatch(svg, /href="https?:/);
  assert.doesNotMatch(svg, /never-drawn/);
  const png = svgToPng(svg, { width: 1080 });
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1080, 1350]);

  assert.doesNotMatch(renderAsset(asset("post", {}), { settings: dgtl, item: ITEM }).slides[0], /data:image\/jpeg/);
  assert.equal(supportsPhoto(asset("post", {}), dgtl), true);
  // The brief card stays typographic; the quote card carries a photo only as a Backdrop.
  assert.equal(supportsPhoto(asset("brief", {}), dgtl), false);
  assert.doesNotMatch(renderAsset(asset("brief", { photo: PHOTO }), { settings: dgtl, item: ITEM }).slides[0], /data:image\/jpeg/);
  assert.equal(supportsPhoto(asset("quote_card", {}), dgtl), true);
  const quote = renderAsset(asset("quote_card", { photo: PHOTO }), { settings: dgtl, item: ITEM });
  assert.equal(quote.layout, "backdrop");
  assert.match(quote.slides[0], /data:image\/jpeg/);
  assert.match(renderAsset(asset("quote_card", { photo: PHOTO, layout: "standard" }), { settings: dgtl, item: ITEM }).slides[0], /data:image\/jpeg/, "a typographic layout with a photo falls back to one that draws it");

  // Carousel: the cover only.
  const carousel = renderAsset(asset("carousel", { photo: PHOTO }), { settings: dgtl, item: ITEM }).slides;
  assert.deepEqual(carousel.map((s) => /data:image\/jpeg/.test(s)), [true, false, false]);

  // The flyer pack (DMTV) too.
  const flyer = renderAsset(asset("post", { photo: PHOTO }), { settings: dmtv, item: ITEM }).slides[0];
  assert.match(flyer, /data:image\/jpeg/);
  assert.doesNotMatch(flyer, /href="https?:/);

  assert.throws(() => renderAsset(asset("post", { photo: { ...PHOTO, file: "openverse-gone.jpg" } }), { settings: dgtl, item: ITEM }), codeOf("photo_missing"));
});

test("A desk's own library: offered first, read from assets/media only, never fetched, no credit drawn", async () => {
  const library = dmtv.mediaLibrary;
  assert.equal(dgtl.mediaLibrary, null, "only a desk whose profile lists one");
  assert.deepEqual(library.items.map((x) => x.id), ["stage", "artist", "city"]);
  const SOURCE_KEYS = ["openverse", "unsplash", "pexels", "pixabay", "smithsonian", "cleveland", "met", "wellcome", "nasa"];
  assert.deepEqual(mediaProviders(library).map((p) => p.key), ["library", ...SOURCE_KEYS]);
  assert.deepEqual(mediaProviders().map((p) => p.key), SOURCE_KEYS);

  const calls = [];
  const offline = { library, fetchImpl: async (url) => (calls.push(String(url)), new Response("no", { status: 500 })), lookup };
  const found = await searchPhotos({ provider: "library", query: "toronto street" }, offline);
  assert.equal(found.results[0].id, "city", "best match first");
  assert.equal(found.results.length, 3, "a small library shows everything");
  assert.ok(found.results.every((p) => p.thumb.startsWith("/api/media/library?id=") && !("localFile" in p)), "the page sees ids, never paths");
  assert.equal((await searchPhotos({ provider: "library", query: "" }, offline)).results.length, 3, "no search words needed");
  await assert.rejects(searchPhotos({ provider: "library", query: "x" }, {}), codeOf("invalid_provider"));
  assert.equal(libraryThumb("stage", { library }).mime, "image/jpeg");
  assert.throws(() => libraryThumb("nope", { library }), codeOf("photo_not_found"));

  const stored = await fetchPhoto({ provider: "library", id: "city" }, offline);
  assert.equal(calls.length, 0, "nothing went to the network");
  assert.equal(stored.file, "library-city.jpg");
  assert.equal(stored.license, "owned");
  assert.ok(!("localFile" in stored));
  assert.equal(photoCredit(stored), "", "own footage carries no credit on the graphic");
  assert.match(photoAttribution(stored), /"City", DMTV's own footage\. Pictured: an artist/);
  const notes = rightsNotesFor(ITEM, {}, stored);
  assert.match(notes, /Uses DMTV's own footage \("City"\): no credit needed\./);
  assert.match(notes, /never as if that person were the subject of someone else's news/);
  assert.doesNotMatch(notes, /licensed stock photo|Openverse/);

  const poster = renderAsset(asset("post", { photo: stored }), { settings: dmtv, item: ITEM }).slides[0];
  assert.match(poster, /<image href="data:image\/jpeg;base64,[^"]+" x="0" y="0" width="1080" height="1350" preserveAspectRatio="xMidYMid slice"\/>/, "drawn full bleed");
  assert.doesNotMatch(poster, /filter="url\(#mono\)"/, "in colour, as DMTV's own posts are");
  assert.doesNotMatch(poster, /rotate\(-90\)/, "no credit mark");

  // A profile cannot point the library outside assets/media/.
  const sneaky = cultureSettingsForTenant({ ...dmtvProfile, culture: { ...dmtvProfile.culture, mediaLibrary: { items: [{ id: "a", file: "assets/media/../../package.json" }, { id: "b", file: "/etc/hosts.jpg" }, { id: "c", file: "lib/media.js" }] } } });
  assert.equal(sneaky.mediaLibrary, null);
});

test("The credit follows the photo into the rights note and the captions", () => {
  const plain = rightsNotesFor(ITEM, {});
  assert.match(plain, /no third-party imagery/);
  const notes = rightsNotesFor(ITEM, {}, PHOTO);
  assert.doesNotMatch(notes, /no third-party imagery/);
  assert.ok(notes.includes(photoAttribution(PHOTO)), notes);
  assert.match(notes, /Openverse does not verify licences/);
  assert.match(photoAttribution(PHOTO), /"Concert crowd" by Ann Example, https:\/\/www\.flickr\.com\/photos\/ann\/1\. Licence: CC BY 2\.0 \(https:\/\/creativecommons\.org\/licenses\/by\/2\.0\/\)\./);
  const text = captionText({ title: "T", captions: { instagram: "cap" }, payload: { photo: PHOTO }, rightsNotes: notes }, { platforms: ["instagram"] });
  assert.match(text, /## photo credit\n"Concert crowd" by Ann Example/);
});

test("Changing the photo sends an approved graphic back to review; exported ones are locked", async () => {
  const db = new PGlite();
  await applySchema(db);
  store.__setCultureDbForTests(db);
  const scope = { teamId: store.LOCAL_TEAM, tenantId: "desk_test" };
  const { item } = await store.createItem({ ...scope, item: { title: "Reels change", canonical_url: "https://e.com/a", content_hash: "h1", source_name: "Src" } });
  const [made] = await store.createAssets({ ...scope, itemId: item.id, packageId: "pkg_1", assets: [{ asset_type: "post", template_key: "dgtl_signal", payload: { hook: "h" }, captions: {}, rights_notes: "orig" }] });
  await store.updateAsset({ ...scope, id: made.id, status: "approved", userId: "local" });

  const withPhoto = await store.setAssetPhoto({ ...scope, id: made.id, photo: PHOTO, rightsNotes: "credited" });
  assert.equal(withPhoto.status, "needs_review");
  assert.equal(withPhoto.decidedAt, null);
  assert.equal(withPhoto.payload.photo.id, "fixture");
  assert.equal(withPhoto.payload.hook, "h");
  assert.equal(withPhoto.rightsNotes, "credited");

  const cleared = await store.setAssetPhoto({ ...scope, id: made.id, photo: null, rightsNotes: "orig" });
  assert.equal(cleared.payload.photo, undefined);

  await store.updateAsset({ ...scope, id: made.id, status: "approved", userId: "local" });
  await store.markExported({ ...scope, ids: [made.id] });
  assert.equal(await store.setAssetPhoto({ ...scope, id: made.id, photo: PHOTO, rightsNotes: "x" }), null);
  await db.close();
});
