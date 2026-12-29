// Culture Engine: finished graphics. PNGs, JPEGs and videos made outside the
// engine go into a desk's review queue as they are: checked, copied into the
// data folder, served and exported byte for byte, never redrawn, no photo slot.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { crc32, deflateSync, inflateRawSync } from "node:zlib";
import { PGlite } from "@electric-sql/pglite";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "culture-finished-"));
process.env.CULTURE_DATA_DIR = dataDir;
const src = path.join(dataDir, "src");
mkdirSync(src);

const { applySchema } = await import("../lib/db.js");
const store = await import("../lib/store.js");
const { FINISHED_SOURCE, finishedFilePath, imageSize, importFinished, isFinished, planGraphic } = await import("../lib/finished.js");
const { renderAsset, supportsFramePhotos, supportsPhoto } = await import("../lib/render.js");
const { buildExportZip, draftDownload, keepExport } = await import("../lib/export.js");
const { packageItem } = await import("../lib/pipeline.js");
const { cultureSettingsForTenant } = await import("../lib/settings.js");
const { dgtlGroupProfile } = await import("../profiles/dgtl-group.js");

const db = new PGlite();
await applySchema(db);
store.__setCultureDbForTests(db);
after(() => {
  store.__setCultureDbForTests(null);
  rmSync(dataDir, { recursive: true, force: true });
});

const scope = { teamId: "local", tenantId: "dgtl-group" };
const settings = cultureSettingsForTenant(dgtlGroupProfile);

/** A real (tiny, grey) PNG of the given size. */
function png(width, height) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body) >>> 0, body.length + 4);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // greyscale
  const rows = Buffer.alloc((width + 1) * height, 0x80);
  for (let y = 0; y < height; y += 1) rows[y * (width + 1)] = 0;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom", "latin1"), Buffer.alloc(64, 1)]);

const put = (name, bytes) => {
  const file = path.join(src, name);
  writeFileSync(file, bytes);
  return file;
};
const slide1 = put("E05-carousel-01.png", png(40, 50));
const slide2 = put("E05-carousel-02.png", png(40, 50));
const reel = put("E01-reel.mp4", MP4);
const cover = put("E01-reel-cover.png", png(36, 64));
const single = put("D03-square.png", png(30, 30));
const fake = put("fake.png", Buffer.from("not an image at all"));
const fakeVideo = put("fake.mp4", png(10, 10));

/** Unpack a stored or deflated zip into { name: Buffer }. */
function unzip(buffer) {
  const files = {};
  let i = 0;
  while (buffer.readUInt32LE(i) === 0x04034b50) {
    const method = buffer.readUInt16LE(i + 8);
    const size = buffer.readUInt32LE(i + 18);
    const nameLength = buffer.readUInt16LE(i + 26);
    const extra = buffer.readUInt16LE(i + 28);
    const name = buffer.toString("utf8", i + 30, i + 30 + nameLength);
    const start = i + 30 + nameLength + extra;
    const data = buffer.subarray(start, start + size);
    files[name] = method === 8 ? inflateRawSync(data) : data;
    i = start + size;
  }
  return files;
}

test("a file is what its name says or it is refused, and only full paths are read", () => {
  assert.throws(() => planGraphic({ files: [fake] }), /PNG, JPEG and MP4/);
  assert.throws(() => planGraphic({ files: [fakeVideo] }), /PNG, JPEG and MP4/);
  assert.throws(() => planGraphic({ files: ["E05-carousel-01.png"] }), /full path/);
  assert.throws(() => planGraphic({ files: [path.join(src, "missing.png")] }), /not found/);
  assert.throws(() => planGraphic({ files: [src] }), /Not a file/);
  assert.throws(() => planGraphic({ files: [] }), /no files/);
  assert.deepEqual(imageSize(png(1080, 1350)), { width: 1080, height: 1350 });
});

test("the files decide the graphic: several images are a carousel, a video is a video and its -cover is its poster", () => {
  const carousel = planGraphic({ title: "Carousel", files: [slide1, slide2] });
  assert.equal(carousel.assetType, "carousel");
  assert.equal(carousel.size, "40x50");
  assert.deepEqual(carousel.frames.map((f) => f.file), ["E05-carousel-01.png", "E05-carousel-02.png"]);

  const video = planGraphic({ title: "Reel", files: [reel, cover], captions: { instagram: "  Paint Up.  ", "bad key!": "x", tiktok: "" } });
  assert.equal(video.assetType, "video");
  assert.deepEqual(video.frames, [{ file: "E01-reel.mp4", kind: "video", type: "video/mp4", poster: "E01-reel-cover.png" }]);
  assert.equal(video.size, "36x64", "the size comes from the poster when the video's own cannot be read");
  assert.deepEqual(video.captions, { instagram: "Paint Up." }, "captions are trimmed; bad keys and empty ones dropped");

  assert.equal(planGraphic({ files: [single] }).assetType, "post");
  assert.equal(planGraphic({ files: [single], type: "carousel" }).assetType, "carousel", "the caller may say");
});

test("an import copies the files into the data folder and files the graphics under one story, awaiting review", async () => {
  const before = (await store.listItems({ ...scope })).length;
  await assert.rejects(importFinished({ ...scope, title: "Bad", graphics: [{ files: [single] }, { files: [fake] }] }), /PNG, JPEG and MP4/);
  assert.equal((await store.listItems({ ...scope })).length, before, "a bad file imports nothing");
  assert.equal(existsSync(path.join(dataDir, "finished")), false);

  const { item, assets } = await importFinished({
    ...scope,
    title: "Paint Up promo",
    sourceName: "DGTL",
    graphics: [
      { title: "Reel", series: "Paint Up", format: "reel", files: [reel, cover], captions: { instagram: "Play it." } },
      { title: "Carousel", series: "Paint Up", format: "carousel", files: [slide1, slide2] },
      { title: "Square", files: [single] }
    ]
  });
  assert.equal(item.status, "draft_ready");
  const stored = await store.getItem({ ...scope, id: item.id });
  assert.equal(stored.source_type, FINISHED_SOURCE);
  assert.equal(stored.source_name, "DGTL");
  assert.equal(stored.gate.verdict, "pass", "the advisor never judges finished graphics");
  assert.equal(stored.gate.override, true);
  assert.equal(assets.length, 3);
  assert.ok(assets.every((a) => a.status === "needs_review" && a.templateKey === "finished" && isFinished(a)), "awaiting review, never approved");
  assert.deepEqual(assets.map((a) => a.assetType), ["video", "carousel", "post"]);
  assert.equal(assets[0].payload.franchise_name, "Paint Up");
  assert.deepEqual(assets[0].captions, { instagram: "Play it." });

  const dir = path.join(dataDir, "finished", assets[0].payload.finished.dir);
  assert.deepEqual(readdirSync(dir).sort(), ["E01-reel-cover.png", "E01-reel.mp4"]);
  assert.deepEqual(readFileSync(path.join(dir, "E01-reel.mp4")), MP4, "byte for byte");
});

test("a finished graphic is never drawn, takes no photo, and its story is not packaged again", async () => {
  const [asset] = await store.listAssets({ ...scope, limit: 1 });
  assert.ok(isFinished(asset));
  assert.equal(supportsPhoto(asset, settings), false);
  assert.equal(supportsFramePhotos(asset, settings), false);
  assert.throws(() => renderAsset(asset, { settings }), /imported finished/);
  await assert.rejects(packageItem(scope, asset.itemId, settings), /imported finished/);
});

test("its files are found by their stored names only, never by a path", async () => {
  const assets = await store.listAssets({ ...scope });
  const video = assets.find((a) => a.assetType === "video");
  assert.equal(finishedFilePath(video, "E01-reel.mp4").type, "video/mp4");
  for (const name of ["../E01-reel.mp4", "/etc/passwd", "E05-carousel-01.png", "", undefined]) assert.equal(finishedFilePath(video, name), null, String(name));
  const tampered = { ...video, payload: { ...video.payload, finished: { ...video.payload.finished, dir: "../../.." } } };
  assert.throws(() => finishedFilePath(tampered, "E01-reel.mp4"), /missing/);
});

test("download and export hand over the original files with their captions", async () => {
  const assets = await store.listAssets({ ...scope });
  const square = assets.find((a) => a.assetType === "post");
  const one = draftDownload(square, { settings });
  assert.equal(one.type, "image/png");
  assert.match(one.name, /\.png$/);
  assert.deepEqual(one.buffer, png(30, 30), "a single file comes as itself");

  const video = assets.find((a) => a.assetType === "video");
  const bundle = draftDownload(video, { settings });
  assert.equal(bundle.type, "application/zip");
  const inside = unzip(bundle.buffer);
  const names = Object.keys(inside);
  assert.ok(names.some((n) => n.endsWith(".mp4")) && names.some((n) => n.endsWith("-cover.png")) && names.some((n) => n.endsWith(".txt")), names.join(", "));
  assert.deepEqual(inside[names.find((n) => n.endsWith(".mp4"))], MP4);
  assert.match(inside[names.find((n) => n.endsWith(".txt"))].toString("utf8"), /Play it\./);

  const { buffer } = buildExportZip(assets, { settings, tenantSlug: "dgtl-group", exportedAt: new Date("2026-12-14T12:00:00Z") });
  const exported = unzip(buffer);
  const files = Object.keys(exported);
  assert.equal(files.filter((n) => n.endsWith(".mp4")).length, 1);
  assert.equal(files.filter((n) => /-[12]\.png$/.test(n)).length, 2, "the carousel's frames, numbered");
  const manifest = JSON.parse(exported[files.find((n) => n.endsWith("manifest.json"))].toString("utf8"));
  const entries = manifest.assets || manifest;
  assert.ok(entries.some((e) => e.template === "finished" && e.format === "reel"), "the manifest says what came in finished");
  // A finished graphic is never redrawn: asking for more sizes adds no files for it.
  const sized = unzip(buildExportZip(assets, { settings, tenantSlug: "dgtl-group", exportedAt: new Date("2026-12-14T12:00:00Z"), sizes: ["feed", "story", "reel"] }).buffer);
  assert.deepEqual(Object.keys(sized).sort(), [...files].sort());
});

test("an export is kept in the data folder too, unzipped, and never over an earlier one", () => {
  const home = path.join(dataDir, "exports", "dgtl-group");
  const first = keepExport("dgtl-group", "2026-12-28", { "01-post.png": Buffer.from("one"), "media/social/01-post.jpg": Buffer.from("two") });
  assert.equal(first, path.join(home, "2026-12-28"));
  assert.equal(readFileSync(path.join(first, "media/social/01-post.jpg"), "utf8"), "two");
  const second = keepExport("dgtl-group", "2026-12-28", { "01-post.png": Buffer.from("later that day") });
  assert.equal(second, path.join(home, "2026-12-28 2"));
  assert.equal(readFileSync(path.join(first, "01-post.png"), "utf8"), "one");
  assert.equal(keepExport("dgtl-group", "2026-12-28", { "01-post.png": Buffer.from("later that day") }), second, "the same files again are kept once");
  assert.deepEqual(readdirSync(home).sort(), ["2026-12-28", "2026-12-28 2"], "nothing half written is left");
});

test("a folder that cannot be written does not cost the person the export", (t) => {
  writeFileSync(path.join(dataDir, "exports", "blocked"), "a file where the desk's folder should be");
  t.mock.method(console, "error", () => {});
  assert.equal(keepExport("blocked", "2026-12-28", { "01-post.png": Buffer.from("x") }), null);
  assert.equal(console.error.mock.callCount(), 1);
});
