// ClipVault as a photo source (lib/clipvault.js): the owner's own photos, read
// only, for the desks whose profile opts in, picked in the app window only.
// ClipVault here is a stand-in on a free port with its files in a temp folder:
// the owner's real library is never asked.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const tmp = await mkdtemp(path.join(os.tmpdir(), "culture-clipvault-test-"));
process.env.CULTURE_DATA_DIR = path.join(tmp, "data");
process.env.CULTURE_AI = "mock";
delete process.env.CULTURE_PORTABLE;

const { CLIPVAULT_ID, __forgetClipvaultForTests, clipvaultReady, jpegOrientation, markUpright } = await import("../lib/clipvault.js");
const { applySchema } = await import("../lib/db.js");
const { buildDeskProfile } = await import("../lib/designSystems.js");
const { clipvaultThumb, fetchPhoto, lookupPhoto, mediaProviders, photoAttribution, photoCredit, searchPhotos } = await import("../lib/media.js");
const { rightsNotesFor } = await import("../lib/pipeline.js");
const { PHOTO_SOURCES, cleanPhotoSources, cultureSettingsForTenant } = await import("../lib/settings.js");
const store = await import("../lib/store.js");
const { PROFILES } = await import("../profiles/index.js");
const { PORT, __mcpTokenForTests, handler, viaMcp } = await import("../server/server.mjs");

const codeOf = (code) => (error) => error?.code === code;
// 8 x 10, with an Exif block that does not say which way up it is.
const JPEG = Buffer.from("/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAACKADAAQAAAABAAAACgAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgACgAIAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMABAQEBAQEBgQEBgkGBgYJDAkJCQkMDwwMDAwMDxIPDw8PDw8SEhISEhISEhUVFRUVFRkZGRkZHBwcHBwcHBwcHP/bAEMBBAUFBwcHDAcHDB0UEBQdHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHf/dAAQAAf/aAAwDAQACEQMRAD8A4WiiivzM/oY//9k=", "base64");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

/** The same JPEG, saying a camera held it another way up. */
function turned(value, { le = false } = {}) {
  const tiff = le
    ? Buffer.from([0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, value, 0, 0, 0, 0, 0, 0, 0])
    : Buffer.from([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, value, 0, 0, 0, 0, 0, 0]);
  const body = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const head = Buffer.alloc(4);
  head.writeUInt16BE(0xffe1, 0);
  head.writeUInt16BE(body.length + 2, 2);
  // In place of the fixture's own Exif block (bytes 20 to 98, after its JFIF header).
  return Buffer.concat([JPEG.subarray(0, 20), head, body, JPEG.subarray(98)]);
}

/** A JPEG's width and height, from its frame header. */
function sizeOf(jpeg) {
  let p = 2;
  while (p + 9 < jpeg.length) {
    const marker = jpeg[p + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: jpeg.readUInt16BE(p + 7), height: jpeg.readUInt16BE(p + 5) };
    p += 2 + jpeg.readUInt16BE(p + 2);
  }
  return null;
}

// ---------------------------------------------------------------------------
// A stand-in ClipVault: two folders, one of them watched
// ---------------------------------------------------------------------------

const watched = path.join(tmp, "watched", "Summer shoot");
const outside = path.join(tmp, "outside");
await mkdir(watched, { recursive: true });
await mkdir(outside, { recursive: true });
const id = (n) => String(n).repeat(32).slice(0, 32);
const ids = { small: id("a"), turned: id("b"), gone: id("c"), outside: id("d"), video: id("e"), broken: id("f"), png: id("1") };
const fileOf = { small: path.join(watched, "small.jpg"), turned: path.join(watched, "turned.jpg"), gone: path.join(watched, "gone.jpg"), outside: path.join(outside, "elsewhere.jpg"), video: path.join(watched, "clip.mov"), broken: path.join(watched, "broken.arw"), png: path.join(watched, "mark.png") };
await writeFile(fileOf.small, JPEG);
await writeFile(fileOf.turned, turned(6));
await writeFile(fileOf.outside, JPEG);
await writeFile(fileOf.video, "not a film");
await writeFile(fileOf.broken, "not a photo");
await writeFile(fileOf.png, PNG);
const asset = (key, more = {}) => ({ id: ids[key], file_path: fileOf[key], file_name: path.basename(fileOf[key]), media_type: "photo", width: 8, height: 10, ...more });
const vaultAssets = [asset("small"), asset("turned"), asset("gone"), asset("outside"), asset("video", { media_type: "video" }), asset("broken", { width: 6000, height: 4000 }), asset("png", { width: 1, height: 1 })];

const calls = [];
const vault = http.createServer((req, res) => {
  calls.push(`${req.method} ${req.url}`);
  const url = new URL(req.url, "http://clipvault.test");
  const send = (status, body, type = "application/json") => {
    res.writeHead(status, { "content-type": type });
    res.end(Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  if (req.method !== "GET") return send(405, { detail: "this stand-in only reads" });
  if (url.pathname === "/api/health") return send(200, { status: "ok" });
  if (url.pathname === "/api/folders") return send(200, { items: [{ path: path.join(tmp, "watched") }] });
  if (url.pathname === "/api/assets") {
    const words = (url.searchParams.get("q") || "").toLowerCase();
    const found = vaultAssets.filter((a) => a.media_type === url.searchParams.get("media_type") && a.file_name.includes(words));
    const offset = Number(url.searchParams.get("offset") || 0);
    return send(200, { items: found.slice(offset, offset + Number(url.searchParams.get("limit") || 100)), total: found.length });
  }
  const one = /^\/api\/assets\/([0-9a-f]{32})(\/thumbnail)?$/.exec(url.pathname);
  const hit = one && vaultAssets.find((a) => a.id === one[1]);
  if (!hit) return send(404, { detail: "Not found" });
  return one[2] ? send(200, JPEG, "image/jpeg") : send(200, hit);
});
await new Promise((resolve) => vault.listen(0, "127.0.0.1", resolve));
const VAULT_PORT = String(vault.address().port);
process.env.CLIPVAULT_PORT = VAULT_PORT;

after(async () => {
  store.__setCultureDbForTests(null);
  delete process.env.CLIPVAULT_PORT;
  delete process.env.CULTURE_PORTABLE;
  vault.closeAllConnections();
  await new Promise((resolve) => vault.close(resolve));
  await rm(tmp, { recursive: true, force: true });
});

const own = { clipvault: { owner: "DGTL Group" } };

// ---------------------------------------------------------------------------
// Who gets it
// ---------------------------------------------------------------------------

test("only DGTL's own desks opt in, and no imported desk or Auto photo list can", () => {
  const optedIn = PROFILES.filter((profile) => cultureSettingsForTenant(profile).clipvault).map((profile) => profile.id);
  assert.deepEqual(optedIn.sort(), ["dgtl-group", "influence-journal"], "a client's desk does not see the owner's library");
  assert.deepEqual(cultureSettingsForTenant(PROFILES.find((p) => p.id === "dgtl-group")).clipvault, { owner: "DGTL Group" });
  // An imported design system's draft cannot switch it on, whoever sends the draft.
  const imported = buildDeskProfile({ name: "Northwall", colors: { background: "#FFFFFF", text: "#191916", accent: "#191916" }, lane: ["Art shows"], audience: "Artists", clipvault: true });
  assert.equal(cultureSettingsForTenant(imported).clipvault, null);
  assert.equal(cultureSettingsForTenant({ id: "x", brand: { name: "X" }, culture: { clipvault: "yes" } }).clipvault, null, "true, and only true");
  // Auto photo searches a desk's photoSources, and ClipVault can never be one of them.
  assert.ok(!PHOTO_SOURCES.includes("clipvault"));
  assert.deepEqual(cleanPhotoSources(["clipvault", "pexels"]), ["pexels"]);
});

test("the picker lists it last, only when asked to, ready only while ClipVault is open", async () => {
  assert.ok(!mediaProviders(null).some((p) => p.key === "clipvault"), "never by default");
  const open = mediaProviders(null, { clipvault: { ready: true } });
  assert.equal(open.at(-1).key, "clipvault", "last, so the picker opens on the source it always did");
  assert.deepEqual({ kind: open.at(-1).kind, ready: open.at(-1).ready, auto: open.at(-1).auto }, { kind: "library", ready: true, auto: false });
  assert.match(open.at(-1).note, /client shoots and downloads included.*original is never changed/);
  const shut = mediaProviders(null, { clipvault: { ready: false } }).at(-1);
  assert.equal(shut.ready, false);
  assert.match(shut.note, /Open ClipVault/);

  assert.equal(await clipvaultReady(), true);
  process.env.CLIPVAULT_PORT = "1"; // not a port ClipVault can be on: falls back to 8000, where the stand-in is not
  __forgetClipvaultForTests();
  try {
    if (!(await clipvaultReady())) await assert.rejects(searchPhotos({ provider: "clipvault", query: "" }, own), codeOf("clipvault_closed"));
  } finally {
    process.env.CLIPVAULT_PORT = VAULT_PORT;
    __forgetClipvaultForTests();
  }
});

// ---------------------------------------------------------------------------
// What the page sees, and what is kept
// ---------------------------------------------------------------------------

test("a search returns photos only, as ids: never a path, and it says which are on a drive that is away", async () => {
  await assert.rejects(searchPhotos({ provider: "clipvault", query: "" }, {}), codeOf("invalid_provider"));
  const found = await searchPhotos({ provider: "clipvault", query: "" }, own);
  assert.deepEqual(found.results.map((p) => p.id), [ids.small, ids.turned, ids.gone, ids.outside, ids.broken, ids.png], "no words: the library as ClipVault lists it, without the video");
  assert.ok(!JSON.stringify(found).includes(tmp), "no path reaches the page");
  const small = found.results[0];
  assert.equal(small.thumb, `/api/media/clipvault?id=${ids.small}`);
  assert.deepEqual({ title: small.title, folder: small.folder, license: small.license, licenseName: small.licenseName, offline: small.offline }, { title: "small.jpg", folder: "Summer shoot", license: "owned", licenseName: "From ClipVault", offline: false });
  assert.equal(found.results.find((p) => p.id === ids.gone).offline, true);
  assert.deepEqual((await searchPhotos({ provider: "clipvault", query: "turned" }, own)).results.map((p) => p.id), [ids.turned]);
  assert.equal((await clipvaultThumb(ids.small, own)).mime, "image/jpeg");
  await assert.rejects(clipvaultThumb(ids.small, {}), codeOf("invalid_provider"));
  await assert.rejects(clipvaultThumb("../../etc/passwd", own), codeOf("invalid_photo"));
});

test("picking copies the photo in and leaves the original exactly as it was", async () => {
  const before = await stat(fileOf.small);
  const stored = await fetchPhoto({ provider: "clipvault", id: ids.small }, own);
  assert.equal(stored.file, `clipvault-${ids.small}.jpg`);
  assert.deepEqual(await readFile(path.join(process.env.CULTURE_DATA_DIR, "media", stored.file)), JPEG, "a small upright JPEG is kept as it is");
  const after_ = await stat(fileOf.small);
  assert.deepEqual(await readFile(fileOf.small), JPEG);
  assert.equal(after_.mtimeMs, before.mtimeMs, "the original was only read");
  for (const key of ["localFile", "offline", "folder", "thumb"]) assert.ok(!(key in stored), `${key} is not kept`);
  assert.ok(!JSON.stringify(stored).includes(tmp), "the graphic keeps the photo's id, never its path on this Mac");
  assert.equal(photoCredit(stored), "", "no credit is drawn on the graphic");
  // ClipVault holds client shoots and downloads too: nothing may say the photo is the desk's own.
  assert.equal(photoAttribution(stored), `"small.jpg", from DGTL Group's ClipVault library. Not recorded: whose photo it is, or who is pictured.`);
  const note = rightsNotesFor({}, {}, stored);
  assert.match(note, /Uses a photo from ClipVault \("small\.jpg"\): no credit is drawn\. ClipVault does not record whose a photo is or who is pictured: confirm it is DGTL Group's to use and that everyone in it has agreed/);
  assert.doesNotMatch(`${note} ${photoAttribution(stored)} ${stored.licenseName}`, /own footage|'s own\b|no credit needed/, "ownership is never claimed");
  assert.equal((await fetchPhoto({ provider: "clipvault", id: ids.png }, own)).mime, "image/png");
});

test("what cannot be picked: an unplugged drive, a file outside ClipVault's folders, a video, a bad id, a file that will not open", async () => {
  await assert.rejects(fetchPhoto({ provider: "clipvault", id: ids.gone }, own), (e) => e.code === "photo_offline" && /drive is not connected/.test(e.message));
  await assert.rejects(fetchPhoto({ provider: "clipvault", id: ids.outside }, own), codeOf("photo_not_found"));
  await assert.rejects(lookupPhoto({ provider: "clipvault", id: ids.video }, own), codeOf("photo_not_found"));
  await assert.rejects(lookupPhoto({ provider: "clipvault", id: id("9") }, own), codeOf("photo_not_found"));
  for (const bad of ["", "abc", ids.small.toUpperCase(), `${ids.small}/thumbnail`, "../" + ids.small]) await assert.rejects(lookupPhoto({ provider: "clipvault", id: bad }, own), codeOf("invalid_photo"));
  await assert.rejects(fetchPhoto({ provider: "clipvault", id: ids.small }, {}), codeOf("invalid_provider"));
  await assert.rejects(fetchPhoto({ provider: "clipvault", id: ids.broken }, own), codeOf("photo_not_drawable"));
  assert.equal((await readFile(fileOf.broken)).toString(), "not a photo", "and it is left as it was");
});

test("a JPEG says which way up it is, and the kept copy says upright", () => {
  assert.equal(jpegOrientation(JPEG), null, "the fixture does not say");
  assert.equal(jpegOrientation(turned(6)).value, 6);
  assert.equal(jpegOrientation(turned(8, { le: true })).value, 8);
  assert.equal(jpegOrientation(turned(9)), null, "not an orientation");
  assert.equal(jpegOrientation(PNG), null);
  assert.equal(jpegOrientation(Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff])), null, "a cut-off file is not read past its end");
  for (const le of [false, true]) {
    const source = turned(6, { le });
    const upright = markUpright(source);
    assert.equal(jpegOrientation(upright).value, 1);
    assert.equal(jpegOrientation(source).value, 6, "the bytes it was given are not changed");
    assert.equal(upright.length, source.length);
  }
  assert.equal(markUpright(JPEG), JPEG);
});

test("a photo a camera turned on its side is stood upright in the copy, never in the original", { skip: process.platform !== "darwin" && "macOS's sips does the turning" }, async () => {
  const original = turned(6);
  const stored = await fetchPhoto({ provider: "clipvault", id: ids.turned }, own);
  const kept = await readFile(path.join(process.env.CULTURE_DATA_DIR, "media", stored.file));
  assert.deepEqual(sizeOf(original), { width: 8, height: 10 });
  assert.deepEqual(sizeOf(kept), { width: 10, height: 8 }, "the pixels were turned");
  assert.equal(jpegOrientation(kept)?.value ?? 1, 1, "and the copy no longer asks to be turned again");
  assert.deepEqual(await readFile(fileOf.turned), original, "the original is byte for byte what it was");
});

// ---------------------------------------------------------------------------
// The rules, held to
// ---------------------------------------------------------------------------

test("the reader can only read: one fixed address, a fixed list of GETs, no file it can change but its own temp copy", () => {
  const src = readFileSync(new URL("../lib/clipvault.js", import.meta.url), "utf8");
  assert.match(src, /const HOST = "127\.0\.0\.1";/);
  assert.equal(src.match(/\bfetch\(/g).length, 1, "one place opens a connection");
  assert.match(src, /fetch\(`http:\/\/\$\{HOST\}:\$\{port\(\)\}\$\{target\}`, \{ method: "GET", redirect: "error"/);
  assert.doesNotMatch(src, /method: "(POST|PUT|PATCH|DELETE)"|node:(net|tls|dgram|http2?|https)|\.sqlite|safeFetch/);
  assert.match(src, /import \{ mkdtemp, readFile, rm, stat \} from "node:fs\/promises";/, "nothing here can write, rename or copy over a file");
  assert.match(src, /import \{ existsSync \} from "node:fs";/);
  // sips rewrites the file it is given unless told where to write: every call on a found file names --out.
  assert.match(src, /file, "--out", out\)/);
  assert.match(src, /await sips\("-g", "pixelWidth", "-g", "pixelHeight", file\)/, "asking a file's size only reads it");
  assert.equal(src.match(/await sips\(/g).length, 3, "the size, the convert, and the turn of our own copy");
  assert.ok(CLIPVAULT_ID.test(ids.small) && !CLIPVAULT_ID.test("a".repeat(31)));
});

test("viaMcp: the token, without the window's cookie", () => {
  const SESSION = "s".repeat(48);
  const TOKEN = "t".repeat(64);
  const req = (headers) => ({ url: "/api/media/providers", headers: { host: "127.0.0.1:8791", ...headers } });
  const cookie = { cookie: `ce_session_8791=${SESSION}` };
  const bearer = { authorization: `Bearer ${TOKEN}` };
  assert.equal(viaMcp(req(bearer), 8791, SESSION, TOKEN), true);
  assert.equal(viaMcp(req(cookie), 8791, SESSION, TOKEN), false);
  assert.equal(viaMcp(req({ ...cookie, ...bearer }), 8791, SESSION, TOKEN), false, "the window stays the window");
  assert.equal(viaMcp(req({}), 8791, SESSION, TOKEN), false);
  assert.equal(viaMcp(req({ authorization: "Bearer wrong" }), 8791, SESSION, TOKEN), false);
});

function request(port, { method = "GET", path: url, cookie, bearer, body }) {
  return new Promise((resolve, reject) => {
    const headers = { host: `127.0.0.1:${PORT}`, ...(cookie ? { cookie } : {}), ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...(body ? { "content-type": "application/json" } : {}) };
    const req = http.request({ port, method, path: url, headers }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

test("the routes: the window picks on an opted-in desk; a tool, another desk and the portable copy cannot", async () => {
  const db = new PGlite();
  await applySchema(db);
  store.__setCultureDbForTests(db);
  const server = http.createServer(handler).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const port = server.address().port;
  const json = (res) => JSON.parse(res.body.toString("utf8"));
  try {
    const scope = { teamId: store.LOCAL_TEAM, tenantId: "dgtl-group" };
    const { item } = await store.createItem({ ...scope, item: { title: "A story", canonical_url: "https://e.com/story", content_hash: "h-clipvault", source_name: "Example" } });
    const [post] = await store.createAssets({ ...scope, itemId: item.id, packageId: "pkg_clipvault", assets: [{ asset_type: "post", template_key: "dgtl_signal", title: "A post", hook: "A hook", payload: { hook: "A hook" }, captions: {}, rights_notes: "orig" }] });
    const cookie = String((await request(port, { path: "/" })).headers["set-cookie"]).split(";")[0];
    const bearer = __mcpTokenForTests();
    assert.match(bearer, /^[0-9a-f]{64}$/);
    const keys = async (who, desk = "dgtl-group") => json(await request(port, { path: `/api/media/providers?tenantId=${desk}`, ...who })).providers.map((p) => p.key);

    // Listed for the window on an opted-in desk, and nowhere else.
    assert.equal((await keys({ cookie })).at(-1), "clipvault");
    assert.ok(!(await keys({ bearer })).includes("clipvault"), "a tool is not told it exists");
    assert.ok(!(await keys({ cookie }, "dmtv")).includes("clipvault"), "another brand's desk does not get it");
    assert.ok((await keys({ cookie }, "dmtv")).includes("library"), "and keeps its own library");

    // Search and thumbnails.
    const search = `/api/media/search?tenantId=dgtl-group&provider=clipvault&q=`;
    const found = json(await request(port, { path: search, cookie }));
    assert.equal(found.results[0].thumb, `/api/media/clipvault?id=${ids.small}&tenantId=dgtl-group`);
    assert.ok(!JSON.stringify(found).includes(tmp));
    const refused = await request(port, { path: search, bearer });
    assert.equal(refused.status, 403);
    assert.equal(json(refused).error, "Photos from ClipVault are picked in the app window only.");
    assert.equal((await request(port, { path: "/api/media/search?tenantId=dmtv&provider=clipvault&q=", cookie })).status, 400);
    const thumb = await request(port, { path: found.results[0].thumb, cookie });
    assert.deepEqual([thumb.status, thumb.headers["content-type"]], [200, "image/jpeg"]);
    assert.equal((await request(port, { path: found.results[0].thumb, bearer })).status, 403);
    assert.equal((await request(port, { path: `/api/media/clipvault?id=${ids.small}&tenantId=dmtv`, cookie })).status, 400);

    // Picking.
    const route = `/api/assets/${post.id}/photo`;
    const pick = { tenantId: "dgtl-group", provider: "clipvault", photoId: ids.small };
    assert.equal((await request(port, { method: "POST", path: route, bearer, body: pick })).status, 403, "a tool cannot pick one either");
    const picked = await request(port, { method: "POST", path: route, cookie, body: pick });
    assert.equal(picked.status, 200, picked.body.toString());
    const { asset: drawn } = json(picked);
    assert.deepEqual({ provider: drawn.payload.photo.provider, id: drawn.payload.photo.id, license: drawn.payload.photo.license }, { provider: "clipvault", id: ids.small, license: "owned" });
    assert.match(drawn.rightsNotes ?? drawn.rights_notes, /Uses a photo from ClipVault/);
    assert.ok(!JSON.stringify(drawn).includes(tmp), "no path is stored on the graphic");
    // A tool can still take a photo off, and put a stock one on: only ClipVault is the window's.
    assert.equal((await request(port, { method: "DELETE", path: `${route}?tenantId=dgtl-group`, bearer })).status, 200);

    // The portable copy runs on someone else's Mac: their ClipVault is not this desk's.
    process.env.CULTURE_PORTABLE = "1";
    assert.ok(!(await keys({ cookie })).includes("clipvault"));
    assert.equal((await request(port, { path: search, cookie })).status, 400);
    delete process.env.CULTURE_PORTABLE;
  } finally {
    delete process.env.CULTURE_PORTABLE;
    store.__setCultureDbForTests(null);
    await db.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("every request the stand-in ClipVault saw was a GET this app is allowed to make", () => {
  assert.ok(calls.length > 10);
  const allowed = [/^GET \/api\/health$/, /^GET \/api\/folders$/, /^GET \/api\/assets\?media_type=photo&limit=24&offset=\d+(&q=[a-z]+)?$/, /^GET \/api\/assets\/[0-9a-f]{32}(\/thumbnail)?$/];
  for (const call of calls) assert.ok(allowed.some((a) => a.test(call)), call);
});
