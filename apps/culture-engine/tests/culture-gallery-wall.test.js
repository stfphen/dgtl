// The gallery_wall template pack and photos on every carousel frame: an
// imported desk choosing its pack, the headline's italic close, the captioned
// photo plates, one photo per frame picked from one search, and every frame's
// photo credited in the rights note, the caption file and the manifest.
// Every provider response is canned: no DNS, no network.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { inflateRawSync } from "node:zlib";
import { PGlite } from "@electric-sql/pglite";

const tmp = await mkdtemp(path.join(os.tmpdir(), "culture-gallery-"));
process.env.CULTURE_DATA_DIR = tmp;
process.env.CULTURE_AI = "mock";
delete process.env.UNSPLASH_ACCESS_KEY;

const { autoPickFramePhotos } = await import("../lib/autoPhoto.js");
const { applySchema } = await import("../lib/db.js");
const { buildDeskProfile } = await import("../lib/designSystems.js");
const { buildExportZip, captionText } = await import("../lib/export.js");
const { assetPhotos } = await import("../lib/media.js");
const { rightsNotesFor } = await import("../lib/pipeline.js");
const { PACKS, brandFamilies, fieldsFor, photoFramesFor, renderAsset, supportsFramePhotos, supportsPhoto, svgToPng } = await import("../lib/render.js");
const { TEMPLATE_PACKS, cultureSettingsForTenant } = await import("../lib/settings.js");
const { splitEmphasis } = await import("../lib/templates/galleryWall.js");
const store = await import("../lib/store.js");
const { PORT, __setMediaDepsForTests, handler } = await import("../server/server.mjs");
const { dgtlGroupProfile } = await import("../profiles/dgtl-group.js");

after(async () => {
  store.__setCultureDbForTests(null);
  __setMediaDepsForTests(null);
  await rm(tmp, { recursive: true, force: true });
});

// A white-wall desk, imported the way the design-system screen builds one.
const GALLERY_DRAFT = {
  name: "Gallery Desk",
  handle: "@gallerydesk",
  scheme: "light",
  templatePack: "gallery_wall",
  colors: { background: "#FFFFFF", surfaceRaised: "#FFFFFF", line: "#D8D6CD", text: "#191916", textMuted: "#5E5C54", accent: "#191916", rule: "#191916" },
  type: {
    display: { family: "Inter", weight: 400, tracking: -0.055, leading: 1.02 },
    body: { family: "Inter", weight: 400 },
    label: { family: "JetBrains Mono", weight: 400, tracking: 0.015, case: "as_is" },
    number: { family: "Inter", weight: 400 },
    emphasis: { family: "EB Garamond", weight: 400, italic: true },
    maxWeight: 400
  }
};
const galleryProfile = buildDeskProfile(GALLERY_DRAFT);
const gallery = cultureSettingsForTenant(galleryProfile);
const dgtl = cultureSettingsForTenant(dgtlGroupProfile);

const JPEG = Buffer.from("/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAACKADAAQAAAABAAAACgAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgACgAIAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMABAQEBAQEBgQEBgkGBgYJDAkJCQkMDwwMDAwMDxIPDw8PDw8SEhISEhISEhUVFRUVFRkZGRkZHBwcHBwcHBwcHP/bAEMBBAUFBwcHDAcHDB0UEBQdHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHf/dAAQAAf/aAAwDAQACEQMRAD8A4WiiivzM/oY//9k=", "base64");
const lookup = async () => [{ address: "93.184.216.34", family: 4 }];
const OV = "https://api.openverse.org/v1/images/";
const OV_ONLY = { providers: ["openverse"] };
const jsonRes = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const imgRes = () => new Response(JPEG, { status: 200, headers: { "content-type": "image/jpeg", "content-length": String(JPEG.length) } });

const rec = (id, over = {}) => ({
  id,
  title: `Photo ${id}`,
  url: `https://live.staticflickr.com/1/${id}.jpg`,
  creator: `Creator ${id}`,
  license: "by",
  license_version: "2.0",
  license_url: "https://creativecommons.org/licenses/by/2.0/",
  foreign_landing_url: `https://www.flickr.com/photos/x/${id}`,
  source: "flickr",
  category: "photograph",
  width: 2000,
  height: 2500,
  tags: [],
  ...over
});

/** A canned Openverse: any query not listed finds nothing; every listed record answers its lookup and serves the JPEG. */
function openverse(searches, calls = []) {
  const byId = new Map(Object.values(searches).flat().map((r) => [r.id, r]));
  return async (url) => {
    calls.push(String(url));
    const u = new URL(url);
    if (`${u.origin}${u.pathname}` === OV) return jsonRes({ page_count: 1, results: searches[u.searchParams.get("q")] || [] });
    const one = /^\/v1\/images\/([^/]+)\/$/.exec(u.pathname);
    if (u.host === "api.openverse.org" && one && byId.has(one[1])) return jsonRes(byId.get(one[1]));
    if (u.host === "live.staticflickr.com") return imgRes();
    return new Response("not found", { status: 404 });
  };
}

const FIELDS = {
  kicker: "Studio Visit",
  date: "11 Dec 2026",
  category: "contemporary art",
  source: "Hypebeast",
  headline: "Instagram turns its saved folders into a gallery in Miami",
  body: "Forty artists lent the posts they had saved as references, and the show hung them as a wall.",
  quote: "In telling the story of their process, you celebrate the people",
  quoteKind: "direct",
  attribution: "via Hypebeast",
  coverHook: "What artists save when no one is looking",
  slides: [
    { kind: "beat", heading: "A gallery built from saved posts", body: "Instagram filled a Miami space with the posts artists had saved." },
    { kind: "stat", heading: "40", body: "Forty artists lent their saved folders to the show." },
    { kind: "quote", heading: "In telling the story of their process, you celebrate the people", body: "via Hypebeast" },
    { kind: "beat", heading: "", body: "Doing something for the gram has become shorthand. In Miami it became a show." }
  ],
  stat: "40",
  points: ["Instagram opened a gallery of saved posts.", "Forty artists lent their folders.", "It ran during Art Basel in Miami."],
  cta: "Save this for your next studio visit"
};
const photoOf = (n) => ({ href: `data:image/jpeg;base64,${JPEG.toString("base64")}`, credit: `Photo: Creator ${n}, CC BY 2.0` });
const pngSize = (buf) => ({ width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) });

// ---------------------------------------------------------------------------
// The pack
// ---------------------------------------------------------------------------

test("an imported desk can choose its template pack, and keeps it through a replace", () => {
  assert.ok(TEMPLATE_PACKS.includes("gallery_wall"));
  assert.equal(gallery.templatePack, "gallery_wall");
  assert.equal(cultureSettingsForTenant(buildDeskProfile({ ...GALLERY_DRAFT, templatePack: undefined })).templatePack, "dgtl_editorial", "no choice keeps the DGTL layouts");
  assert.equal(cultureSettingsForTenant(buildDeskProfile({ ...GALLERY_DRAFT, templatePack: "nope" })).templatePack, "dgtl_editorial", "an unknown pack is not trusted");
  // The emphasis face resolves, and the renderer loads it.
  assert.deepEqual(
    { family: gallery.brand.type.emphasis.family.split(",")[0], italic: gallery.brand.type.emphasis.italic },
    { family: "EB Garamond", italic: true }
  );
  assert.ok(brandFamilies(gallery.brand).includes("EB Garamond"));
  // A desk that names no emphasis face sets its display face in italic.
  const plain = cultureSettingsForTenant(buildDeskProfile({ ...GALLERY_DRAFT, type: { ...GALLERY_DRAFT.type, emphasis: undefined } }));
  assert.equal(plain.brand.type.emphasis.family, plain.brand.type.display.family);
  assert.equal(plain.brand.type.emphasis.italic, true);
  // Tracking is tuned per face: the same family keeps the display tracking, another gets its own.
  assert.equal(plain.brand.type.emphasis.tracking, -0.055);
  assert.equal(gallery.brand.type.emphasis.tracking, -0.02, "a serif italic does not inherit a grotesk's -0.055");
  const tracked = cultureSettingsForTenant(buildDeskProfile({ ...GALLERY_DRAFT, type: { ...GALLERY_DRAFT.type, emphasis: { ...GALLERY_DRAFT.type.emphasis, tracking: 0.01 } } }));
  assert.equal(tracked.brand.type.emphasis.tracking, 0.01, "a desk's own tracking wins");
});

test("every gallery template renders to 1080x1350 in the desk's own families, arrows drawn", () => {
  const templates = PACKS.gallery_wall.TEMPLATES.map((t) => t.key);
  assert.deepEqual(templates, ["gallery_signal", "gallery_take", "gallery_question", "gallery_quote", "gallery_stat", "gallery_brief", "gallery_carousel"]);
  for (const key of templates) {
    for (const fields of [FIELDS, { ...FIELDS, photo: photoOf(1), slidePhotos: [photoOf(2), photoOf(3), photoOf(4), photoOf(5), photoOf(6)] }]) {
      const slides = PACKS.gallery_wall.render(key, gallery.brand, fields);
      assert.equal(slides.length, key === "gallery_carousel" ? FIELDS.slides.length + 2 : 1, key);
      for (const svg of slides) {
        assert.deepEqual(pngSize(svgToPng(svg, { width: 1080, families: brandFamilies(gallery.brand) })), { width: 1080, height: 1350 }, key);
        assert.doesNotMatch(svg, /#F0CF50|#E8C24A/i, "never another desk's accent");
        assert.doesNotMatch(svg, /font-family="Manrope/, "the desk's families, not the default");
        assert.doesNotMatch(svg, /→/, "arrows are drawn, never typeset");
        assert.doesNotMatch(svg, /undefined|NaN/, `${key}: no missing value reached the SVG`);
      }
    }
  }
});

test("a headline closes on an italic phrase in the emphasis face, never a lone word or half a name", () => {
  const cases = [
    ["Multidisciplinary artist, creative director, & DJ.", "Multidisciplinary artist,", "creative director, & DJ."],
    ["Unpredictable is a strategy, not a mood", "Unpredictable is a strategy,", "not a mood"],
    ["British Rapper JD Cliffe on What It Takes to Be Unpredictable in Music", "British Rapper JD Cliffe on What It Takes", "to Be Unpredictable in Music"],
    ["Would you hang a stranger's saved folder on your wall?", "Would you hang a stranger's saved folder", "on your wall?"],
    ["Favorite Inspirations Linked at Instagram’s ‘Saved By’ Gallery", "Favorite Inspirations Linked at Instagram’s", "‘Saved By’ Gallery"],
    ["Drake drops a surprise album", "Drake drops", "a surprise album"],
    ["New show", "New show", ""]
  ];
  for (const [text, head, tail] of cases) assert.deepEqual(splitEmphasis(text), { head, tail }, text);

  const [svg] = PACKS.gallery_wall.render("gallery_signal", gallery.brand, { ...FIELDS, headline: "Unpredictable is a strategy, not a mood" });
  assert.match(svg, /font-family="EB Garamond[^"]*" font-size="\d+" font-weight="400" font-style="italic"[^>]*><tspan[^>]*>not a mood</, "the close is set in the italic serif");
  // The stat's sentence explains the figure: the figure is the moment, no italic close.
  const [stat] = PACKS.gallery_wall.render("gallery_stat", gallery.brand, FIELDS);
  assert.doesNotMatch(stat.split("</text>").filter((t) => t.includes(FIELDS.body.split(" ")[0])).join(""), /font-style="italic"/);
});

test("a photo hangs as a plate inside the margins with its credit under it, never full bleed", () => {
  const [svg] = PACKS.gallery_wall.render("gallery_signal", gallery.brand, { ...FIELDS, photo: photoOf(1) });
  const image = /<image href="data:image\/jpeg[^"]*" x="(\d+)" y="(\d+)" width="(\d+)"/.exec(svg);
  assert.ok(image, "the photo is drawn");
  assert.equal(Number(image[1]), 72, "inside the left margin");
  assert.equal(Number(image[3]), 1080 - 144, "inside both margins");
  assert.match(svg, />Photo: Creator 1, CC BY 2\.0</, "the credit is the caption");
  assert.doesNotMatch(svg, /linearGradient/, "no scrim: the type never sits on the photo");
});

test("every carousel frame hangs its own photo; a frame without one stays typographic", () => {
  const slides = PACKS.gallery_wall.render("gallery_carousel", gallery.brand, { ...FIELDS, photo: photoOf(1), slidePhotos: [photoOf(2), null, photoOf(4), photoOf(5), photoOf(6)] });
  assert.equal(slides.length, 6);
  const credits = slides.map((svg) => /Photo: Creator (\d)/.exec(svg)?.[1] || null);
  assert.deepEqual(credits, ["1", "2", null, "4", "5", "6"]);
  // The DGTL pack keeps its one cover photo: frame photos change nothing there.
  const withFrames = PACKS.dgtl_editorial.render("dgtl_carousel", dgtl.brand, { ...FIELDS, photo: photoOf(1), slidePhotos: [photoOf(2), photoOf(3)] });
  const withoutFrames = PACKS.dgtl_editorial.render("dgtl_carousel", dgtl.brand, { ...FIELDS, photo: photoOf(1) });
  assert.deepEqual(withFrames, withoutFrames);
});

test("a graphic made under the DGTL layouts redraws as a gallery carousel when its desk switches pack", () => {
  // ELiXR's first graphics were made before it chose a pack: their stored keys are dgtl_*.
  const old = { assetType: "carousel", templateKey: "dgtl_carousel", title: FIELDS.coverHook, payload: { hook: FIELDS.coverHook, slides: FIELDS.slides, cta: FIELDS.cta } };
  const rendered = renderAsset(old, { settings: gallery });
  assert.equal(rendered.templateKey, "gallery_carousel");
  assert.equal(rendered.slides.length, FIELDS.slides.length + 2);
  assert.equal(supportsFramePhotos(old, gallery), true, "Auto photo fills its frames too");
  assert.equal(renderAsset({ ...old, assetType: "post", templateKey: "dgtl_signal" }, { settings: gallery }).templateKey, "gallery_signal");
});

test("only a pack that hangs a photo per frame asks for one per frame", () => {
  const carousel = { assetType: "carousel", templateKey: "gallery_carousel", title: FIELDS.coverHook, payload: { hook: FIELDS.coverHook, slides: FIELDS.slides, cta: FIELDS.cta } };
  assert.equal(supportsPhoto(carousel, gallery), true);
  assert.equal(supportsFramePhotos(carousel, gallery), true);
  assert.equal(supportsFramePhotos({ ...carousel, templateKey: "dgtl_carousel" }, dgtl), false);
  assert.equal(supportsFramePhotos({ ...carousel, assetType: "post", templateKey: "gallery_signal" }, gallery), false);
  const frames = photoFramesFor(carousel, gallery);
  assert.deepEqual(frames, [FIELDS.coverHook, ...FIELDS.slides.map((s) => s.heading || s.body), FIELDS.cta]);
  // fieldsFor hands the renderer each frame's photo.
  const fields = fieldsFor({ ...carousel, payload: { ...carousel.payload, slide_photos: [null, { provider: "openverse", id: "x", title: "X", creator: "C", licenseName: "CC BY 2.0" }] } });
  assert.equal(fields.slidePhotos.length, 2);
  assert.equal(fields.slidePhotos[0], null);
  assert.match(fields.slidePhotos[1].credit, /C/);
});

// ---------------------------------------------------------------------------
// One photo per frame
// ---------------------------------------------------------------------------

const CAROUSEL_ASSET = { assetType: "carousel", title: "Sneaker culture takes over the runway", payload: { hook: "Sneaker culture takes over the runway" } };
const ITEM = { title: "Sneakers on the runway", category_tags: ["streetwear_fashion"] };

test("each frame gets a different photo from one search, ranked by its own words", async () => {
  const calls = [];
  const fetchImpl = openverse({
    "Sneaker culture runway": [
      rec("cover", { title: "Sneaker culture on the runway", tags: [{ name: "runway" }] }),
      rec("studio", { title: "Artist studio wall", tags: [{ name: "studio" }] }),
      rec("crowd", { title: "Crowd at a gallery opening", tags: [{ name: "gallery" }, { name: "crowd" }] }),
      rec("spare", { title: "Street" })
    ]
  }, calls);
  const events = [];
  const frames = ["Sneaker culture takes over the runway", "Inside the artist studio", "The gallery crowd", "Save this"];
  const result = await autoPickFramePhotos({ asset: CAROUSEL_ASSET, item: ITEM, frames }, { ...OV_ONLY, fetchImpl, lookup, onProgress: (e) => events.push(e) });

  assert.equal(result.frames, 4);
  assert.equal(result.picked, 4);
  assert.equal(result.photo.id, "cover");
  assert.deepEqual(result.slidePhotos.map((p) => p.id), ["studio", "crowd", "spare"], "each frame takes the best photo no earlier frame took");
  assert.equal(new Set([result.photo, ...result.slidePhotos].map((p) => p.id)).size, 4, "no photo twice");
  assert.deepEqual(result.slidePhotos.map((p) => p.autoPick.frame), [2, 3, 4]);
  assert.equal(calls.filter((u) => u.startsWith(OV) && !/\/v1\/images\/[^/?]+\/$/.test(new URL(u).pathname)).length, result.queries.length, "searches are counted once each");
  assert.ok(events.some((e) => /^Frame 3 of 4/.test(e.label)), "progress names the frame");
  const pcts = events.map((e) => e.pct);
  assert.deepEqual(pcts, [...pcts].sort((x, y) => x - y), "progress only moves forward");
});

test("a frame the pool cannot fill searches its own words once, then stays without a photo", async () => {
  const calls = [];
  const fetchImpl = openverse({ "Sneaker culture runway": [rec("only", { title: "Sneakers on a runway" })], "Inside artist studio": [rec("own", { title: "Inside an artist studio" })] }, calls);
  const result = await autoPickFramePhotos({ asset: CAROUSEL_ASSET, item: ITEM, frames: ["Sneaker culture", "Inside the artist studio", "Zzz"] }, { ...OV_ONLY, fetchImpl, lookup });
  assert.equal(result.photo.id, "only");
  assert.equal(result.slidePhotos[0].id, "own", "the dry frame found its own photo");
  assert.equal(result.slidePhotos[1], null, "nothing left: the frame stays typographic");
  assert.equal(result.picked, 2);
  assert.ok(result.queries.includes("Inside artist studio"));

  await assert.rejects(
    autoPickFramePhotos({ asset: CAROUSEL_ASSET, item: ITEM, frames: ["a", "b"] }, { ...OV_ONLY, fetchImpl: openverse({}), lookup }),
    (error) => error?.code === "no_photo_found"
  );
});

// ---------------------------------------------------------------------------
// Credits
// ---------------------------------------------------------------------------

const stock = (id, slide) => ({ provider: "openverse", id, title: `Frame ${slide}`, creator: `Creator ${id}`, creatorUrl: "", pageUrl: `https://www.flickr.com/photos/x/${id}`, source: "flickr", license: "by", licenseName: "CC BY 2.0", licenseUrl: "https://creativecommons.org/licenses/by/2.0/", file: `openverse-${id}.jpg` });

test("the rights note, the caption file and the manifest credit every frame's photo", () => {
  const payload = { hook: "Hook", photo: stock("a", 1), slide_photos: [stock("b", 2), null, stock("d", 4)] };
  assert.deepEqual(assetPhotos(payload).map((x) => [x.slide, x.photo.id]), [[1, "a"], [2, "b"], [4, "d"]]);

  const notes = rightsNotesFor({}, payload);
  assert.match(notes, /3 licensed stock photos, each on its own slide/);
  for (const [slide, id] of [[1, "a"], [2, "b"], [4, "d"]]) assert.match(notes, new RegExp(`slide ${slide}: .*Creator ${id}`));
  assert.match(notes, /check each photo's source page/);
  // One photo keeps its one-line credit.
  assert.match(rightsNotesFor({}, { photo: stock("a", 1) }), /^Uses a licensed stock photo\. Credit it when you post/);

  const asset = { id: "cast_1", assetType: "carousel", title: "Hook", captions: { instagram: "Caption" }, payload };
  const caption = captionText(asset, { platforms: ["instagram"] });
  assert.match(caption, /## photo credits\nSlide 1: .*Creator a.*\nSlide 2: .*Creator b.*\nSlide 4: .*Creator d/);
});

// Read back our own ZIP (deflate or store), central directory first.
function unzip(buffer) {
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  const files = {};
  for (let i = 0; i < count; i += 1) {
    const method = buffer.readUInt16LE(at + 10);
    const size = buffer.readUInt32LE(at + 20);
    const nameLength = buffer.readUInt16LE(at + 28);
    const local = buffer.readUInt32LE(at + 42);
    const name = buffer.subarray(at + 46, at + 46 + nameLength).toString("utf8");
    const dataAt = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const body = buffer.subarray(dataAt, dataAt + size);
    files[name] = method === 8 ? inflateRawSync(body) : Buffer.from(body);
    at += 46 + nameLength + buffer.readUInt16LE(at + 30) + buffer.readUInt16LE(at + 32);
  }
  return files;
}

test("an export draws every frame's photo and lists each in the manifest", async () => {
  await mkdir(path.join(tmp, "media"), { recursive: true });
  for (const id of ["a", "b"]) await writeFile(path.join(tmp, "media", `openverse-${id}.jpg`), JPEG);
  const payload = { hook: "Hook", slides: FIELDS.slides, cta: FIELDS.cta, photo: stock("a", 1), slide_photos: [stock("b", 2)] };
  const asset = { id: "cast_2", assetType: "carousel", templateKey: "gallery_carousel", title: "Hook", status: "approved", captions: {}, payload, itemId: "i1", createdAt: new Date().toISOString() };
  const { buffer, files } = buildExportZip([asset], { settings: gallery, items: new Map([["i1", { title: "Story" }]]), tenantSlug: "gallery", exportedAt: new Date() });
  assert.equal(files.filter((f) => f.endsWith(".png")).length, FIELDS.slides.length + 2);
  const manifest = JSON.parse(unzip(buffer)["manifest.json"].toString("utf8"));
  const [entry] = manifest.assets;
  assert.equal(entry.photo.id, "a");
  assert.deepEqual(entry.slidePhotos.map((p) => [p.slide, p.id]), [[2, "b"]]);
  assert.match(entry.slidePhotos[0].credit, /Creator b/);
});

// ---------------------------------------------------------------------------
// The route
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

test("the import routes keep the pack and the emphasis face, and warn when the italic is missing", async () => {
  const db = new PGlite();
  await applySchema(db);
  store.__setCultureDbForTests(db);
  const server = http.createServer(handler).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const port = server.address().port;
  try {
    const page = await request(port, { path: "/" });
    const cookie = String(page.headers["set-cookie"]).split(";")[0];
    const draft = { ...GALLERY_DRAFT, name: "Wall Desk", lane: ["contemporary art"] };

    const preview = JSON.parse((await request(port, { method: "POST", path: "/api/design-systems/preview", cookie, body: { draft } })).body);
    assert.equal(preview.previews.length, 3);
    assert.ok(!preview.warnings.some((w) => /italic/.test(w)), preview.warnings.join(" | "));
    // With no emphasis face, the italic is Inter's, and Inter has no italic file here.
    const upright = JSON.parse((await request(port, { method: "POST", path: "/api/design-systems/preview", cookie, body: { draft: { ...draft, type: { ...draft.type, emphasis: undefined } } } })).body);
    assert.ok(upright.warnings.some((w) => /Inter has no italic file/.test(w)), upright.warnings.join(" | "));

    const created = await request(port, { method: "POST", path: "/api/design-systems", cookie, body: { draft } });
    assert.equal(created.status, 201, created.body.toString());
    const { desk } = JSON.parse(created.body);
    const back = JSON.parse((await request(port, { path: `/api/design-systems/${desk.id}`, cookie })).body).draft;
    assert.equal(back.templatePack, "gallery_wall");
    assert.equal(back.type.emphasis.family, "EB Garamond");

    // A replace that sends the draft back keeps both.
    const replaced = await request(port, { method: "POST", path: "/api/design-systems", cookie, body: { draft: { ...back, voice: "Quiet." }, replace: true } });
    assert.equal(replaced.status, 200, replaced.body.toString());
    const again = JSON.parse((await request(port, { path: `/api/design-systems/${desk.id}`, cookie })).body).draft;
    assert.equal(again.templatePack, "gallery_wall");
    assert.equal(again.type.emphasis.family, "EB Garamond");
  } finally {
    server.close();
  }
});

test("Auto photo on a gallery carousel fills every frame; taking the photo off clears them all", async () => {
  const db = new PGlite();
  await applySchema(db);
  store.__setCultureDbForTests(db);
  const server = http.createServer(handler).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const port = server.address().port;
  try {
    await store.saveDesk({ profile: galleryProfile, origin: { files: ["tokens.css"] } });
    const profile = galleryProfile;
    const scope = { teamId: store.LOCAL_TEAM, tenantId: profile.id };
    const { item } = await store.createItem({ ...scope, item: { title: ITEM.title, canonical_url: "https://e.com/gallery", content_hash: "h-gallery", source_name: "Hypebeast", category_tags: ITEM.category_tags } });
    const [carousel] = await store.createAssets({
      ...scope,
      itemId: item.id,
      packageId: "pkg_gallery",
      assets: [{ asset_type: "carousel", template_key: "gallery_carousel", title: CAROUSEL_ASSET.title, hook: CAROUSEL_ASSET.payload.hook, payload: { hook: CAROUSEL_ASSET.payload.hook, slides: FIELDS.slides.slice(0, 2), cta: FIELDS.cta }, captions: {}, rights_notes: "orig" }]
    });

    // The design-system screen reads the pack back, so a replace keeps it.
    const page = await request(port, { path: "/" });
    const cookie = String(page.headers["set-cookie"]).split(";")[0];
    const draft = JSON.parse((await request(port, { path: `/api/design-systems/${profile.id}`, cookie })).body).draft;
    assert.equal(draft.templatePack, "gallery_wall");

    __setMediaDepsForTests({
      ...OV_ONLY,
      fetchImpl: openverse({ "Sneaker culture runway": ["r1", "r2", "r3", "r4", "r5"].map((id) => rec(id, { title: `Sneakers ${id}` })) }),
      lookup
    });
    const listed = JSON.parse((await request(port, { path: `/api/assets?tenantId=${profile.id}`, cookie })).body);
    assert.equal(listed.assets.find((a) => a.id === carousel.id).framePhotos, true, "the page knows Auto photo fills every frame");

    const res = await request(port, { method: "POST", path: `/api/assets/${carousel.id}/photo/auto`, cookie, body: { tenantId: profile.id } });
    assert.equal(res.status, 200, res.body.toString());
    const events = lines(res.body);
    const last = events.at(-1);
    assert.equal(last.type, "done", JSON.stringify(last));
    assert.equal(last.frames, 4);
    assert.equal(last.framesWithPhotos, 4);
    assert.equal(last.slides, 4);
    assert.ok(events.some((e) => e.stage === "save" && /Putting photos on 4 of 4 frames/.test(e.label)));
    const saved = last.asset.payload;
    assert.ok(saved.photo?.id);
    assert.equal(saved.slide_photos.length, 3);
    assert.equal(new Set([saved.photo.id, ...saved.slide_photos.map((p) => p.id)]).size, 4);
    assert.match(last.asset.rightsNotes, /4 licensed stock photos, each on its own slide/);

    // Every frame draws from the files the pick saved.
    const rendered = renderAsset(last.asset, { settings: cultureSettingsForTenant(profile), item });
    assert.equal(rendered.slides.filter((svg) => /<image href="data:image\/jpeg/.test(svg)).length, 4);

    const removed = await request(port, { method: "DELETE", path: `/api/assets/${carousel.id}/photo?tenantId=${profile.id}`, cookie });
    assert.equal(removed.status, 200, removed.body.toString());
    const cleared = JSON.parse(removed.body).asset.payload;
    assert.equal(cleared.photo, undefined);
    assert.equal(cleared.slide_photos, undefined, "taking the photo off takes every frame's off");
  } finally {
    server.close();
    __setMediaDepsForTests(null);
  }
});
