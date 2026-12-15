// Layouts (lib/render.js resolveLayout and every pack's LAYOUTS): how a
// graphic's shape is chosen, that every declared layout draws, and the route
// the Review card's Layout switch calls. No network.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const tmp = await mkdtemp(path.join(os.tmpdir(), "culture-layouts-"));
process.env.CULTURE_DATA_DIR = tmp;
process.env.CULTURE_AI = "mock";

const { applySchema } = await import("../lib/db.js");
const { LAYOUT_PHOTO, PACKS, isLayoutFor, layoutList, layoutsFor, renderAsset, resolveLayout, supportsPhoto, svgToPng } = await import("../lib/render.js");
const { cultureSettingsForTenant } = await import("../lib/settings.js");
const store = await import("../lib/store.js");
const { PORT, handler } = await import("../server/server.mjs");
const { PROFILES, profileById } = await import("../profiles/index.js");

after(async () => {
  store.__setCultureDbForTests(null);
  await rm(tmp, { recursive: true, force: true });
});

const dgtl = cultureSettingsForTenant(profileById("dgtl-group"));
const yang = cultureSettingsForTenant(profileById("yang"));
// A real 8x10 JPEG, embedded as the photo layouts expect it (render.js fieldsFor makes the data URI).
const JPEG_URI =
  "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAACKADAAQAAAABAAAACgAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgACgAIAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMABAQEBAQEBgQEBgkGBgYJDAkJCQkMDwwMDAwMDxIPDw8PDw8SEhISEhISEhUVFRUVFRkZGRkZHBwcHBwcHBwcHP/bAEMBBAUFBwcHDAcHDB0UEBQdHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHf/dAAQAAf/aAAwDAQACEQMRAD8A4WiiivzM/oY//9k=";
const FIELDS = {
  kicker: "Market Signal",
  date: "12 DEC 2026",
  category: "creator economy",
  source: "Marketing Dive",
  headline: "Brands are moving creator budgets into always-on retainers",
  body: "Three of the five largest agencies now sign creators for a year, not a post, and pay for usage rights up front.",
  quote: "We stopped buying posts and started buying people's time.",
  quoteKind: "direct",
  attribution: "A head of social",
  coverHook: "Creator retainers are the new media buy",
  stat: "62%",
  points: ["One point", "Two points", "Three points"],
  cta: "Save this",
  slides: [{ kind: "beat", heading: "Budgets moved", body: "Spend moved from posts to retainers." }],
  photo: null,
  slidePhotos: [],
  disclaimer: ""
};
const PHOTO = { href: JPEG_URI, credit: "Photo: Ann Example / Pexels" };
const stored = (assetType, payload = {}, id = "cast_1") => ({ id, assetType, payload: { title: "Creator retainers", hook: FIELDS.headline, ...payload } });

test("every pack's layouts are well formed, and every one of them draws", () => {
  for (const [key, pack] of Object.entries(PACKS)) {
    for (const [templateKey, list] of Object.entries(pack.LAYOUTS || {})) {
      assert.ok(pack.TEMPLATES.some((t) => t.key === templateKey), `${key}: ${templateKey} is a template`);
      assert.equal(new Set(list.map((l) => l.key)).size, list.length, `${key}/${templateKey}: unique keys`);
      assert.notEqual(list[0].photo, "required", `${key}/${templateKey}: the original look works without a photo`);
      for (const layout of list) {
        assert.ok(LAYOUT_PHOTO.includes(layout.photo), `${key}/${templateKey}/${layout.key}: photo is one of ${LAYOUT_PHOTO}`);
        assert.ok(layout.name && layout.description, `${key}/${templateKey}/${layout.key}: named and described`);
        if (layout.photo !== "none") assert.ok(pack.PHOTO_TEMPLATES.includes(templateKey), `${key}/${templateKey}: a photo layout makes the template photo-capable`);
      }
    }
    for (const t of pack.TEMPLATES) {
      for (const layout of layoutList(pack, t.key)) {
        for (const withPhoto of layout.photo === "none" ? [false] : layout.photo === "required" ? [true] : [false, true]) {
          const slides = pack.render(t.key, dgtl.brand, { ...FIELDS, layout: layout.key, photo: withPhoto ? PHOTO : null });
          assert.ok(slides.length >= 1, `${key}/${t.key}/${layout.key}`);
          assert.match(slides[0], /^<svg /, `${key}/${t.key}/${layout.key}`);
          if (withPhoto && layout.photo === "required") assert.ok(slides[0].includes(JPEG_URI), `${key}/${t.key}/${layout.key} draws its photo`);
        }
      }
    }
  }
});

test("a graphic made before layouts keeps its look; a new one rotates among the layouts that fit", () => {
  // No payload.layout: the template's first layout, as before.
  assert.equal(resolveLayout(stored("post"), dgtl), "standard");
  // "auto" is stable for one graphic...
  const one = stored("post", { layout: "auto" }, "cast_stable");
  assert.equal(resolveLayout(one, dgtl), resolveLayout({ ...one }, dgtl));
  // ...never lands on a photo-only layout without a photo, and spreads across a feed.
  const seen = new Set();
  for (let i = 0; i < 60; i += 1) {
    const key = resolveLayout(stored("post", { layout: "auto" }, `cast_${i}`), dgtl);
    assert.notEqual(key, "split", "Split needs a photo");
    seen.add(key);
  }
  assert.deepEqual([...seen].sort(), ["poster", "standard"]);
  const withPhoto = new Set();
  for (let i = 0; i < 60; i += 1) withPhoto.add(resolveLayout(stored("post", { layout: "auto", photo: { file: "x.jpg" } }, `cast_${i}`), dgtl));
  assert.deepEqual([...withPhoto].sort(), ["poster", "split", "standard"]);
});

test("a chosen layout holds while it fits, and falls back to the rotation when it stops fitting", () => {
  assert.equal(resolveLayout(stored("post", { layout: "split", photo: { file: "x.jpg" } }), dgtl), "split");
  // The photo came off: Split no longer fits.
  assert.notEqual(resolveLayout(stored("post", { layout: "split" }), dgtl), "split");
  // A typographic layout with a photo on it gives way to one that draws it.
  assert.equal(resolveLayout(stored("quote_card", { layout: "standard", photo: { file: "x.jpg" } }), dgtl), "backdrop");
  assert.equal(resolveLayout(stored("quote_card", {}), dgtl), "standard");
  // An unknown key is not a layout; "auto" always is.
  assert.equal(isLayoutFor(stored("post"), dgtl, "poster"), true);
  assert.equal(isLayoutFor(stored("post"), dgtl, "auto"), true);
  assert.equal(isLayoutFor(stored("post"), dgtl, "nope"), false);
  // A pack with no layouts for a template offers one: the original.
  assert.deepEqual(layoutsFor(stored("brief"), dgtl).map((l) => l.key), ["standard"]);
});

test("the slash bar stays typographic unless a desk adds a photo; its Split is grayscale and gradient-free", () => {
  assert.equal(supportsPhoto(stored("post"), yang), true);
  assert.equal(resolveLayout(stored("post", { layout: "auto" }), yang), "standard");
  const plain = renderAsset(stored("post", { layout: "auto" }), { settings: yang }).slides[0];
  assert.doesNotMatch(plain, /<image href="data:image\/jpeg/);
  const split = PACKS.slash_bar.render("slash_news", yang.brand, { ...FIELDS, layout: "split", photo: PHOTO })[0];
  assert.ok(split.includes(JPEG_URI));
  assert.match(split, /feColorMatrix type="saturate" values="0"/);
  assert.doesNotMatch(split, /Gradient/, "the slash bar pack draws no gradients");
  const png = svgToPng(split, { width: 270 });
  assert.equal(png.readUInt32BE(0), 0x89504e47);
});

test("no desk's built-in look changes for graphics made before layouts", () => {
  for (const profile of PROFILES) {
    const settings = cultureSettingsForTenant(profile);
    for (const type of settings.assetTypes) assert.equal(resolveLayout(stored(type), settings), layoutList(PACKS[settings.templatePack], renderAsset(stored(type), { settings }).templateKey)[0].key, `${profile.id}/${type}`);
  }
});

// ---------------------------------------------------------------------------
// The route
// ---------------------------------------------------------------------------

function request(port, { method = "GET", path: url, cookie, body }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ port, method, path: url, headers: { host: `127.0.0.1:${PORT}`, ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) } }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

test("POST /api/assets/:id/layout sets the layout, reopens an approved graphic and refuses an exported one", async () => {
  const db = new PGlite();
  await applySchema(db);
  store.__setCultureDbForTests(db);
  const server = http.createServer(handler).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const port = server.address().port;
  try {
    const scope = { teamId: store.LOCAL_TEAM, tenantId: "dgtl-group" };
    const { item } = await store.createItem({ ...scope, item: { title: "Creator retainers", canonical_url: "https://e.com/layouts", content_hash: "h-layouts", source_name: "Marketing Dive", category_tags: ["creator_economy"] } });
    const [post, done] = await store.createAssets({
      ...scope,
      itemId: item.id,
      packageId: "pkg_layouts",
      assets: [
        { asset_type: "post", template_key: "dgtl_signal", title: "A post", hook: FIELDS.headline, payload: { hook: FIELDS.headline, layout: "auto" }, captions: {}, rights_notes: "orig" },
        { asset_type: "post", template_key: "dgtl_signal", title: "Done", hook: "x", payload: { hook: "x" }, captions: {}, rights_notes: "orig" }
      ]
    });
    await store.updateAsset({ ...scope, id: post.id, status: "approved", userId: "local" });
    await store.updateAsset({ ...scope, id: done.id, status: "approved", userId: "local" });
    await store.markExported({ ...scope, ids: [done.id] });
    const page = await request(port, { path: "/" });
    const cookie = String((await new Promise((resolve) => http.get({ port, path: "/", headers: { host: `127.0.0.1:${PORT}` } }, resolve))).headers["set-cookie"]).split(";")[0];
    assert.equal(page.status, 200);

    // The queue lists each graphic's layouts, which fit, and the one it draws with.
    const listed = JSON.parse((await request(port, { path: "/api/assets?tenantId=dgtl-group&status=approved", cookie })).body).assets.find((a) => a.id === post.id);
    assert.deepEqual(listed.layouts.map((l) => [l.key, l.fits]), [["standard", true], ["poster", true], ["split", false]]);
    assert.ok(["standard", "poster"].includes(listed.layout));

    const set = await request(port, { method: "POST", path: `/api/assets/${post.id}/layout?tenantId=dgtl-group`, cookie, body: { layout: "poster" } });
    assert.equal(set.status, 200);
    const updated = JSON.parse(set.body).asset;
    assert.equal(updated.layout, "poster");
    assert.equal(updated.payload.layout, "poster");
    assert.equal(updated.status, "needs_review", "the approval covered the old look");

    const bad = await request(port, { method: "POST", path: `/api/assets/${post.id}/layout?tenantId=dgtl-group`, cookie, body: { layout: "collage" } });
    assert.equal(bad.status, 400);
    assert.match(JSON.parse(bad.body).error, /standard, poster, split, auto/);
    const locked = await request(port, { method: "POST", path: `/api/assets/${done.id}/layout?tenantId=dgtl-group`, cookie, body: { layout: "poster" } });
    assert.equal(locked.status, 409);
  } finally {
    server.close();
  }
});
