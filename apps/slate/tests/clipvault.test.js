// ClipVault in the library (lib/clipvault.js): the owner's footage library, read
// only, a photo copied in by its id. ClipVault here is a stand-in on a free port
// with its files in a temp folder: the owner's real library is never asked.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import test from "node:test";
import { png, scratchHome } from "./helpers.js";

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

const PORT = await freePort();
const SHUT = String(await freePort()); // a port nothing is listening on: ClipVault, closed
const ROOT = scratchHome("clipvault");
process.env.SLATE_PORT = String(PORT);
process.env.CLIPVAULT_DATA_DIR = path.join(ROOT, "no-clipvault-here");

// 8 x 10, with an Exif block that does not say which way up it is.
const JPEG = Buffer.from("/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAACKADAAQAAAABAAAACgAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgACgAIAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMABAQEBAQEBgQEBgkGBgYJDAkJCQkMDwwMDAwMDxIPDw8PDw8SEhISEhISEhUVFRUVFRkZGRkZHBwcHBwcHBwcHP/bAEMBBAUFBwcHDAcHDB0UEBQdHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHf/dAAQAAf/aAAwDAQACEQMRAD8A4WiiivzM/oY//9k=", "base64");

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

const watched = path.join(ROOT, "watched", "Summer shoot");
const outside = path.join(ROOT, "outside");
await mkdir(watched, { recursive: true });
await mkdir(outside, { recursive: true });
const id = (n) => String(n).repeat(32);
const ids = { small: id("a"), turned: id("b"), gone: id("c"), outside: id("d"), video: id("e"), broken: id("f"), png: id("1") };
const fileOf = { small: path.join(watched, "small.jpg"), turned: path.join(watched, "turned.jpg"), gone: path.join(watched, "gone.jpg"), outside: path.join(outside, "elsewhere.jpg"), video: path.join(watched, "clip.mov"), broken: path.join(watched, "broken.arw"), png: path.join(watched, "mark.png") };
await writeFile(fileOf.small, JPEG);
await writeFile(fileOf.turned, turned(6));
await writeFile(fileOf.outside, JPEG);
await writeFile(fileOf.video, "not a film");
await writeFile(fileOf.broken, "not a photo");
await writeFile(fileOf.png, png(9, 9, 9));
const entry = (key, more = {}) => ({ id: ids[key], file_path: fileOf[key], file_name: path.basename(fileOf[key]), media_type: "photo", width: 8, height: 10, ...more });
const vaultAssets = [entry("small"), entry("turned"), entry("gone"), entry("outside"), entry("video", { media_type: "video" }), entry("broken", { width: 6000, height: 4000 }), entry("png", { width: 1, height: 1 })];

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
  if (url.pathname === "/api/folders") return send(200, { items: [{ path: path.join(ROOT, "watched") }] });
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

const { handler, sessionCookieForTests } = await import("../server/server.mjs");
const { CLIPVAULT_ID, __forgetClipvaultForTests, clipvaultStatus, jpegOrientation, markUpright } = await import("../lib/clipvault.js");
const { allowedToolNames } = await import("../lib/chatTools.js");

const server = http.createServer(handler);
await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));
test.after(async () => {
  delete process.env.CLIPVAULT_PORT;
  delete process.env.CLIPVAULT_DATA_DIR;
  for (const s of [server, vault]) {
    s.closeAllConnections?.();
    await new Promise((resolve) => s.close(resolve));
  }
  await rm(ROOT, { recursive: true, force: true });
});

const COOKIE = sessionCookieForTests();

function call(method, url, { body, cookie = true } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: PORT, method, path: url, headers: { host: `127.0.0.1:${PORT}`, ...(cookie ? { cookie: COOKIE } : {}), ...(body ? { "content-type": "application/json" } : {}) } }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const raw = Buffer.concat(chunks);
        const json = String(res.headers["content-type"] || "").startsWith("application/json") ? JSON.parse(raw.toString("utf8")) : null;
        resolve({ status: res.statusCode, headers: res.headers, raw, json });
      });
    });
    req.on("error", reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

async function newProject() {
  const res = await call("POST", "/api/projects", { body: { title: "Night Shift", kind: "music-video" } });
  assert.equal(res.status, 201);
  return `/api/projects/${res.json.project.id}`;
}
const take = (base, photoId) => call("POST", `${base}/assets/clipvault`, { body: { photoId } });

/** Every file under a folder, as one string: to be sure a path never landed in a project. */
async function everything(dir) {
  let all = "";
  for (const item of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (item.isFile() && /\.(json|md|txt|ndjson)$/.test(item.name)) all += await readFile(path.join(item.parentPath, item.name), "utf8");
  }
  return all;
}

// ---------------------------------------------------------------------------

test("the reader can only read: one fixed address, a fixed list of GETs, no file it can change but its own temp copy", () => {
  const src = readFileSync(new URL("../lib/clipvault.js", import.meta.url), "utf8");
  assert.match(src, /const HOST = "127\.0\.0\.1";/);
  assert.equal(src.match(/\brequest\(\{/g).length, 1, "one place opens a connection");
  assert.match(src, /request\(\{ host: HOST, port: port\(\), method: "GET", path: target,/);
  assert.doesNotMatch(src, /"(POST|PUT|PATCH|DELETE)"|node:(net|tls|dgram|http2|https)|\.sqlite|\bfetch\(/);
  assert.match(src, /import \{ mkdtemp, readFile, rm, stat \} from "node:fs\/promises";/, "nothing here can write, rename or copy over a file");
  assert.match(src, /import \{ existsSync \} from "node:fs";/);
  // sips rewrites the file it is given unless told where to write: every call on a found file names --out or only asks its size.
  assert.match(src, /file, "--out", out\)/);
  assert.match(src, /await sips\("-g", "pixelWidth", "-g", "pixelHeight", file\)/);
  assert.equal(src.match(/await sips\(/g).length, 3, "the size, the convert, and the turn of our own copy");
  assert.ok(CLIPVAULT_ID.test(ids.small) && !CLIPVAULT_ID.test("a".repeat(31)));
});

test("the chat has no tool for ClipVault", () => {
  assert.ok(allowedToolNames().length > 5);
  assert.ok(allowedToolNames().every((name) => !/clipvault|vault/i.test(name)));
  assert.doesNotMatch(readFileSync(new URL("../lib/chatTools.js", import.meta.url), "utf8"), /clipvault/i);
});

test("the library is told whether ClipVault is on this Mac and whether it is open", async () => {
  assert.deepEqual((await call("GET", "/api/clipvault")).json, { installed: true, open: true });
  assert.equal((await call("GET", "/api/clipvault", { cookie: false })).status, 401, "behind the same guard as everything else");
  process.env.CLIPVAULT_PORT = SHUT;
  __forgetClipvaultForTests();
  try {
    assert.deepEqual(await clipvaultStatus(), { installed: false, open: false }, "never run on this Mac: the button is not shown");
    process.env.CLIPVAULT_DATA_DIR = ROOT;
    assert.deepEqual(await clipvaultStatus(), { installed: true, open: false });
    const search = await call("GET", "/api/clipvault/search");
    assert.deepEqual([search.status, search.json.code, search.json.error], [409, "clipvault_closed", "ClipVault is not open. Open ClipVault, then search again."]);
  } finally {
    process.env.CLIPVAULT_PORT = VAULT_PORT;
    process.env.CLIPVAULT_DATA_DIR = path.join(ROOT, "no-clipvault-here");
    __forgetClipvaultForTests();
  }
});

test("a search returns photos only, by id: never a path, and it says which are on a drive that is away", async () => {
  const all = (await call("GET", "/api/clipvault/search")).json;
  assert.deepEqual(all.results.map((p) => p.id), [ids.small, ids.turned, ids.gone, ids.outside, ids.broken, ids.png], "no words: the library as ClipVault lists it, without the video");
  assert.deepEqual(all.results[0], { id: ids.small, name: "small.jpg", folder: "Summer shoot", width: 8, height: 10, offline: false });
  assert.equal(all.results.find((p) => p.id === ids.gone).offline, true);
  assert.ok(!JSON.stringify(all).includes(ROOT), "no path reaches the page");
  assert.deepEqual((await call("GET", "/api/clipvault/search?q=turned")).json.results.map((p) => p.id), [ids.turned]);
  const thumb = await call("GET", `/api/clipvault/thumb/${ids.small}`);
  assert.deepEqual([thumb.status, thumb.headers["content-type"], thumb.headers["x-content-type-options"]], [200, "image/jpeg", "nosniff"]);
  assert.equal((await call("GET", "/api/clipvault/thumb/..%2F..%2Fetc%2Fpasswd")).status, 400);
  assert.equal((await call("GET", `/api/clipvault/thumb/${id("9")}`)).status, 404);
  for (const method of ["POST", "PUT", "DELETE"]) assert.equal((await call(method, "/api/clipvault/search", method === "DELETE" ? {} : { body: {} })).status, 404, `${method}: there is nothing to write to`);
});

test("picking copies the photo into the library and leaves the original exactly as it was", async () => {
  const base = await newProject();
  const before = await stat(fileOf.small);
  const added = await take(base, ids.small);
  assert.equal(added.status, 201, added.raw.toString());
  assert.deepEqual({ name: added.json.asset.name, ext: added.json.asset.ext, tags: added.json.asset.tags, bytes: added.json.asset.bytes, duplicate: added.json.duplicate }, { name: "small.jpg", ext: "jpg", tags: ["clipvault"], bytes: JPEG.length, duplicate: false });
  const file = await call("GET", `${base}/assets/${added.json.asset.id}/file`);
  assert.deepEqual(file.raw, JPEG, "a small upright image is copied as it is");
  assert.deepEqual(await readFile(fileOf.small), JPEG);
  assert.equal((await stat(fileOf.small)).mtimeMs, before.mtimeMs, "the original was only read");

  // The same door as a dropped file: the same picture is stored once.
  const again = await take(base, ids.small);
  assert.deepEqual([again.status, again.json.duplicate, again.json.asset.id], [200, true, added.json.asset.id]);
  assert.equal((await call("GET", base)).json.assets.length, 1);
  assert.equal((await take(base, ids.png)).json.asset.ext, "png");

  assert.ok(!JSON.stringify(added.json).includes(ROOT), "no path goes back to the page");
  assert.ok(!(await everything(process.env.SLATE_DATA_DIR)).includes("watched"), "and none is written into the project");
});

test("what cannot be picked: an unplugged drive, a file outside ClipVault's folders, a video, a bad id, a file that will not open", async () => {
  const base = await newProject();
  const gone = await take(base, ids.gone);
  assert.deepEqual([gone.status, gone.json.code], [409, "photo_offline"]);
  assert.match(gone.json.error, /drive is not connected/);
  assert.deepEqual([(await take(base, ids.outside)).status, (await take(base, ids.video)).status, (await take(base, id("9"))).status], [404, 404, 404]);
  for (const bad of ["", "abc", ids.small.toUpperCase(), `${ids.small}/thumbnail`, `../${ids.small}`, 7, null]) assert.equal((await take(base, bad)).status, 400, JSON.stringify(bad));
  const broken = await take(base, ids.broken);
  assert.deepEqual([broken.status, broken.json.code], [422, "photo_not_usable"]);
  assert.equal((await readFile(fileOf.broken)).toString(), "not a photo", "and it is left as it was");
  assert.equal((await call("GET", base)).json.assets.length, 0, "nothing half-added");
  assert.equal((await take("/api/projects/p_0000000000", ids.small)).status, 404, "no such project");
  assert.equal((await call("POST", `${base}/assets/clipvault`, { body: { photoId: ids.small }, cookie: false })).status, 401);
});

test("a JPEG says which way up it is, and the kept copy says upright", () => {
  assert.equal(jpegOrientation(JPEG), null, "the fixture does not say");
  assert.equal(jpegOrientation(turned(6)).value, 6);
  assert.equal(jpegOrientation(turned(8, { le: true })).value, 8);
  assert.equal(jpegOrientation(turned(9)), null, "not an orientation");
  assert.equal(jpegOrientation(Buffer.from(png())), null);
  assert.equal(jpegOrientation(Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff])), null, "a cut-off file is not read past its end");
  for (const le of [false, true]) {
    const source = turned(6, { le });
    const upright = markUpright(source);
    assert.equal(jpegOrientation(upright).value, 1);
    assert.equal(jpegOrientation(source).value, 6, "the bytes it was given are not changed");
  }
  assert.equal(markUpright(JPEG), JPEG);
});

test("a photo a camera turned on its side is stood upright in the copy, never in the original", { skip: process.platform !== "darwin" && "macOS's sips does the turning" }, async () => {
  const base = await newProject();
  const original = turned(6);
  const added = await take(base, ids.turned);
  assert.equal(added.status, 201, added.raw.toString());
  assert.deepEqual([added.json.asset.name, added.json.asset.ext], ["turned.jpg", "jpg"]);
  const kept = (await call("GET", `${base}/assets/${added.json.asset.id}/file`)).raw;
  assert.deepEqual(sizeOf(original), { width: 8, height: 10 });
  assert.deepEqual(sizeOf(kept), { width: 10, height: 8 }, "the pixels were turned, and a small photo was not blown up");
  assert.equal(jpegOrientation(kept)?.value ?? 1, 1, "and the copy no longer asks to be turned again");
  assert.deepEqual(await readFile(fileOf.turned), original, "the original is byte for byte what it was");
});

test("every request the stand-in ClipVault saw was a GET this app is allowed to make", () => {
  assert.ok(calls.length > 10);
  const allowed = [/^GET \/api\/health$/, /^GET \/api\/folders$/, /^GET \/api\/assets\?media_type=photo&limit=24&offset=\d+(&q=[a-z]+)?$/, /^GET \/api\/assets\/[0-9a-f]{32}(\/thumbnail)?$/];
  for (const seen of calls) assert.ok(allowed.some((a) => a.test(seen)), seen);
});
