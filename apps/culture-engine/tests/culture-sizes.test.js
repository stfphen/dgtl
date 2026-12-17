// Culture Engine: the sizes a graphic goes out in (lib/sizes.js). No database.
// Feed stays each pack's own canvas; story and reel are 1080 x 1920 with the
// pack's layout inside that format's safe zone. Covers the size list, the
// placement maths, every layout of every template of every pack drawn at 9:16
// with nothing a reader needs outside the safe zone, scrims that follow the
// type, full-bleed pieces that still reach the edges, and sizes through
// download and export.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { Resvg } from "@resvg/resvg-js";
import { fontFilesFor } from "../lib/fonts.js";
import { PACKS, brandFamilies, layoutList, listSizes, renderAsset, svgToPng } from "../lib/render.js";
import { cultureSettingsForTenant } from "../lib/settings.js";
import { DEFAULT_SIZE, SIZES, SIZE_KEYS, canvasOf, sizeFor, sizesFrom } from "../lib/sizes.js";
import { buildExportZip, draftDownload, sizeSuffix } from "../lib/export.js";
import { place } from "../lib/templates/common.js";
import { SIZE_KEYS as MCP_SIZE_KEYS, TOOLS } from "../mcp/tools.mjs";
import { dgtlGroupProfile } from "../profiles/dgtl-group.js";
import { dmtvProfile } from "../profiles/dmtv.js";
import { henleyPartnersProfile } from "../profiles/henley-partners.js";
import { yangProfile } from "../profiles/yang.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// One desk per pack, each in a brand made for it.
const DESKS = {
  dgtl_editorial: cultureSettingsForTenant(dgtlGroupProfile),
  // DMTV's brand before its 2026 posts: the flyer pack stays for any desk that wants it.
  flyer_square: cultureSettingsForTenant({
    ...dmtvProfile,
    culture: { ...dmtvProfile.culture, templatePack: "flyer_square", brand: { ...dmtvProfile.culture.brand, fontHeading: "Bricolage Grotesque", fontLabel: "Space Grotesk", type: undefined, photoFinish: "mono" } }
  }),
  atlas_editorial: cultureSettingsForTenant(henleyPartnersProfile),
  slash_bar: cultureSettingsForTenant(yangProfile),
  gallery_wall: cultureSettingsForTenant({ ...dgtlGroupProfile, culture: { ...dgtlGroupProfile.culture, templatePack: "gallery_wall" } }),
  grain_poster: cultureSettingsForTenant(dmtvProfile),
  // No built-in desk draws in the neon pack: an imported one does. A dark brand with a second accent stands in.
  neon_block: cultureSettingsForTenant({
    ...dgtlGroupProfile,
    culture: { ...dgtlGroupProfile.culture, templatePack: "neon_block", brand: { ...dgtlGroupProfile.culture.brand, band: "Discover / Create / Post", colors: { ...dgtlGroupProfile.culture.brand?.colors, accent2: "#B026FF" } } }
  })
};
const STORY = sizeFor("story");
const REEL = sizeFor("reel");
const TALL = [STORY, REEL];

// A photo of one flat colour: under a pack's scrim every row of the frame is
// still one colour from edge to edge, so anything drawn over it shows.
const FLAT_PHOTO = `data:image/png;base64,${new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="90" height="160"><rect width="90" height="160" fill="#7d8a99"/></svg>').render().asPng().toString("base64")}`;
const PHOTO = { href: FLAT_PHOTO, credit: "Photo: Jane Okafor-Lindqvist / Unsplash, a credit long enough to run" };

const FIELDS = {
  kicker: "The Signal",
  date: "11 DEC 2026",
  category: "social platforms",
  source: "Social Media Today",
  headline: "Instagram changes how Reels reach non-followers",
  body: "Instagram is rolling out an update to how Reels are recommended. Creators and brand marketers say it will reshape campaign planning.",
  quote: "We are prioritizing original content",
  quoteKind: "direct",
  attribution: "via Social Media Today",
  coverHook: "What the Reels change means for brands",
  slides: [
    { kind: "beat", heading: "Reels now favour original posts", body: "Instagram changed how Reels reach non-followers." },
    { kind: "stat", heading: "400", body: "The survey covered 400 brand marketers." },
    { kind: "quote", heading: "We are prioritizing original content", body: "via Social Media Today" },
    { kind: "beat", heading: "", body: "Accounts that mostly repost will see less reach from non-followers." }
  ],
  slidePhotos: [],
  stat: "400",
  points: ["Reels now favour original posts.", "Reposts lose reach from non-followers.", "The survey covered 400 brand marketers."],
  cta: "Save this for your next campaign",
  disclaimer: "",
  photo: null
};

// The files of a ZIP made by lib/vendor/zip.js (stored or deflated entries), by name.
function unzip(buffer) {
  const files = {};
  let at = 0;
  while (at + 30 <= buffer.length && buffer.readUInt32LE(at) === 0x04034b50) {
    const method = buffer.readUInt16LE(at + 8);
    const size = buffer.readUInt32LE(at + 18);
    const nameLength = buffer.readUInt16LE(at + 26);
    const extraLength = buffer.readUInt16LE(at + 28);
    const name = buffer.subarray(at + 30, at + 30 + nameLength).toString("utf8");
    const start = at + 30 + nameLength + extraLength;
    const data = buffer.subarray(start, start + size);
    files[name] = method === 8 ? zlib.inflateRawSync(data) : Buffer.from(data);
    at = start + size;
  }
  return files;
}

const onCanvas = (brand, size) => (size.safe ? { ...brand, canvas: { width: size.width, height: size.height, safe: size.safe } } : brand);
const pngSize = (png) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------

test("three sizes: feed is the pack's own canvas, story and reel are 1080 x 1920 with their safe zones", () => {
  assert.deepEqual(SIZE_KEYS, ["feed", "story", "reel"]);
  assert.equal(DEFAULT_SIZE, "feed");
  assert.equal(sizeFor().key, "feed");
  assert.equal(sizeFor("").key, "feed");
  assert.equal(sizeFor("STORY").key, "story");
  assert.deepEqual({ width: STORY.width, height: STORY.height, safe: STORY.safe }, { width: 1080, height: 1920, safe: { top: 250, right: 72, bottom: 340, left: 72 } });
  assert.deepEqual({ width: REEL.width, height: REEL.height, safe: REEL.safe }, { width: 1080, height: 1920, safe: { top: 220, right: 160, bottom: 460, left: 72 } });
  assert.equal(sizeFor("feed").safe, undefined, "the feed size has no canvas of its own");
  assert.deepEqual(canvasOf(sizeFor("feed"), PACKS.flyer_square), { width: 1080, height: 1080 });
  assert.deepEqual(canvasOf(STORY, PACKS.flyer_square), { width: 1080, height: 1920 });
  assert.deepEqual(listSizes(DESKS.dgtl_editorial).map((s) => `${s.key} ${s.width}x${s.height}`), ["feed 1080x1350", "story 1080x1920", "reel 1080x1920"]);
  assert.deepEqual(listSizes(DESKS.flyer_square).map((s) => `${s.key} ${s.width}x${s.height}`), ["feed 1080x1080", "story 1080x1920", "reel 1080x1920"]);
});

test("a size that does not exist is an error, never a silent feed render", () => {
  assert.throws(() => sizeFor("banner"), { code: "invalid_size", status: 400 });
  assert.throws(() => sizesFrom(["feed", "tall"]), { code: "invalid_size" });
  assert.throws(() => renderAsset({ assetType: "post", payload: { hook: "A line" } }, { settings: DESKS.dgtl_editorial, size: "9:16" }), { code: "invalid_size" });
});

test("a list of sizes comes back once each, in the list's own order; nothing asked for is feed alone", () => {
  assert.deepEqual(sizesFrom(undefined), ["feed"]);
  assert.deepEqual(sizesFrom([]), ["feed"]);
  assert.deepEqual(sizesFrom(""), ["feed"]);
  assert.deepEqual(sizesFrom(["reel", "feed", "reel"]), ["feed", "reel"]);
  assert.deepEqual(sizesFrom("story, reel"), ["story", "reel"]);
  assert.deepEqual(sizesFrom(["story"]), ["story"], "feed is not forced in");
});

test("the MCP tools offer the same sizes as the app", () => {
  assert.deepEqual(MCP_SIZE_KEYS, SIZE_KEYS);
  const view = TOOLS.find((t) => t.name === "culture_view_graphic");
  const exporter = TOOLS.find((t) => t.name === "culture_export");
  assert.deepEqual(view.inputSchema.properties.size.enum, SIZE_KEYS);
  assert.deepEqual(exporter.inputSchema.properties.sizes.items.enum, SIZE_KEYS);
});

// ---------------------------------------------------------------------------
// Placement
// ---------------------------------------------------------------------------

test("on its own canvas a pack's layout is not moved at all", () => {
  const p = place({}, { width: 1080, height: 1350 }, { left: 80, top: 80, right: 1048, bottom: 1300 });
  assert.deepEqual({ tall: p.tall, width: p.width, height: p.height, scale: p.scale, open: p.open, close: p.close }, { tall: false, width: 1080, height: 1350, scale: 1, open: "", close: "" });
  assert.deepEqual([p.left, p.top, p.right, p.bottom], [0, 0, 1080, 1350]);
  assert.equal(p.stop(0.42), 0.42);
});

test("every pack's box lands inside the story and reel safe zones, centred, and is never scaled up", () => {
  assert.deepEqual(Object.keys(DESKS).sort(), Object.keys(PACKS).sort(), "a new pack is drawn in these tests too");
  for (const [name, pack] of Object.entries(PACKS)) {
    assert.ok(pack.CONTENT_BOX, `${name} says what a reader has to see`);
    for (const size of TALL) {
      const p = place(onCanvas({}, size), { width: pack.WIDTH, height: pack.HEIGHT }, pack.CONTENT_BOX);
      const at = { left: pack.CONTENT_BOX.left * p.scale + p.x, right: pack.CONTENT_BOX.right * p.scale + p.x, top: pack.CONTENT_BOX.top * p.scale + p.y, bottom: pack.CONTENT_BOX.bottom * p.scale + p.y };
      const zone = { left: size.safe.left, right: size.width - size.safe.right, top: size.safe.top, bottom: size.height - size.safe.bottom };
      const where = `${name} at ${size.key}`;
      assert.ok(p.scale > 0.8 && p.scale <= 1, `${where}: scale ${p.scale}`);
      assert.ok(at.left >= zone.left - 0.05 && at.right <= zone.right + 0.05, `${where}: x ${at.left.toFixed(1)}..${at.right.toFixed(1)}`);
      assert.ok(at.top >= zone.top - 0.05 && at.bottom <= zone.bottom + 0.05, `${where}: y ${at.top.toFixed(1)}..${at.bottom.toFixed(1)}`);
      assert.ok(Math.abs(at.top - zone.top - (zone.bottom - at.bottom)) < 0.1, `${where}: centred top to bottom`);
      assert.ok(Math.abs(at.left - zone.left - (zone.right - at.right)) < 0.1, `${where}: centred side to side`);
      // The canvas's own edges, back in the layout's coordinates.
      assert.ok(Math.abs(p.left * p.scale + p.x) < 0.01 && Math.abs(p.right * p.scale + p.x - size.width) < 0.01, `${where}: edges`);
    }
  }
  // A layout smaller than the zone is centred at full size, not blown up to fill it.
  const small = place(onCanvas({}, STORY), { width: 1080, height: 1080 }, { left: 200, top: 200, right: 880, bottom: 880 });
  assert.equal(small.scale, 1);
  assert.equal(small.open, '<g transform="translate(0 375)">', "its box (y 200 to 880) sits at 575 to 1255, the middle of the story zone (250 to 1580)");
});

// ---------------------------------------------------------------------------
// Every template, drawn at 9:16
// ---------------------------------------------------------------------------

// The poster pack's ground is a texture and its photo takes a radial vignette.
// Both fill the frame by design, so the safe-zone check takes them off.
const plainGround = (svg) =>
  svg
    .replace(/<image href="data:image\/jpeg;base64,[^"]+" x="0" y="0" width="1080" height="\d+" preserveAspectRatio="xMidYMid slice"\/>/, "")
    .replace(/<rect width="1080" height="\d+" fill="url\(#vignette\)"\/>/, "");

/** The slides of one template at one size; `quiet` switches off the pieces that are meant to bleed. */
function draw(name, key, size, { photo = false, quiet = true, layout = "standard" } = {}) {
  const pack = PACKS[name];
  const base = DESKS[name].brand;
  const brand = quiet ? { ...base, watermark: "none", vignette: false, texture: "none" } : base;
  const fields = { ...FIELDS, layout, ...(photo ? { photo: PHOTO, slidePhotos: [PHOTO, null, null, PHOTO] } : {}) };
  const slides = pack.render(key, onCanvas(brand, size), fields);
  return quiet ? slides.map(plainGround) : slides;
}

/** Every way a pack can draw: each template, in each of its layouts, with and without a photo as the layout allows. */
function shapes(pack) {
  const out = [];
  for (const t of pack.TEMPLATES) {
    for (const layout of layoutList(pack, t.key)) {
      const photos = layout.photo === "required" ? [true] : layout.photo === "none" ? [false] : [false, true];
      for (const photo of photos) out.push({ key: t.key, layout: layout.key, photo, label: `${t.key}${layout.key === "standard" ? "" : ` (${layout.key})`}${photo ? " with a photo" : ""}` });
    }
  }
  return out;
}

test("every layout of every template of every pack draws at story and reel size as a 1080 x 1920 PNG", () => {
  for (const [name, pack] of Object.entries(PACKS)) {
    const families = brandFamilies(DESKS[name].brand);
    for (const shape of shapes(pack)) {
      const feed = draw(name, shape.key, sizeFor("feed"), { ...shape, quiet: false });
      assert.match(feed[0], new RegExp(`^<svg[^>]+width="${pack.WIDTH}" height="${pack.HEIGHT}"`), `${shape.label} feed keeps the pack's canvas`);
      for (const size of TALL) {
        const slides = draw(name, shape.key, size, { ...shape, quiet: false });
        assert.equal(slides.length, feed.length, `${shape.label} ${size.key}: the same slides as the feed size`);
        for (const svg of slides) assert.match(svg, /^<svg[^>]+width="1080" height="1920" viewBox="0 0 1080 1920"/, `${shape.label} ${size.key}`);
        assert.deepEqual(pngSize(svgToPng(slides[0], { width: 1080, families })), { width: 1080, height: 1920 }, `${shape.label} ${size.key}`);
      }
    }
  }
});

// Pieces that are meant to run past the safe zone: the DGTL pack's ghost
// question mark, the slash bar across a Take and a carousel cover, the
// slash pack's Split, whose photo is cut off along the bar's tilted line, and
// the neon pack's marquee band across a post and a carousel cover.
const BLEEDS = { "dgtl_question:standard": [1], "slash_take:standard": [1], "slash_carousel:standard": [1], "slash_news:split": [1], "slash_take:split": [1], "neon_post:marquee": [1], "neon_carousel:standard": [1] };
// How far past the zone a piece that is not type may reach, in canvas pixels:
// a ghost numeral's side bearing, a leaning chip's corner. The slash-bar
// pack's accent field pads its words by up to 0.12 of their size.
const SLACK = { default: 8, slash_bar: 20 };

/**
 * Pixels outside the safe zone that are not the ground. With the bleeding
 * pieces off, every ground here is one colour along each row (a flat fill,
 * scanlines, a top-to-bottom scrim over a flat photo, or a Split's photo band
 * above its hard edge), so a pixel that differs from its row's first pixel is
 * type, a mark or a credit.
 */
function strays(svg, size, families, slack) {
  const k = 0.5;
  const image = new Resvg(svg, { fitTo: { mode: "width", value: size.width * k }, font: { fontFiles: fontFilesFor(families), loadSystemFonts: false, defaultFontFamily: "Manrope" } }).render();
  const { width, height, pixels } = image;
  const left = Math.floor((size.safe.left - slack) * k);
  const right = Math.ceil((size.width - size.safe.right + slack) * k);
  const top = Math.floor((size.safe.top - slack) * k);
  const bottom = Math.ceil((size.height - size.safe.bottom + slack) * k);
  let count = 0;
  let first = null;
  let inside = 0;
  for (let y = 0; y < height; y += 1) {
    const row = y * width * 4;
    const banded = y >= top && y < bottom;
    for (let x = 1; x < width; x += 1) {
      const i = row + x * 4;
      const differs = Math.abs(pixels[i] - pixels[row]) > 6 || Math.abs(pixels[i + 1] - pixels[row + 1]) > 6 || Math.abs(pixels[i + 2] - pixels[row + 2]) > 6;
      if (banded && x >= left && x < right) {
        if (differs) inside += 1;
        continue;
      }
      if (differs) {
        count += 1;
        first ??= `(${Math.round(x / k)}, ${Math.round(y / k)})`;
      }
    }
  }
  return { count, first, inside };
}

test("at story and reel size nothing a reader needs is drawn outside the safe zone, in any layout of any pack", () => {
  let checked = 0;
  for (const [name, pack] of Object.entries(PACKS)) {
    const families = brandFamilies(DESKS[name].brand);
    const slack = SLACK[name] || SLACK.default;
    for (const shape of shapes(pack)) {
      for (const size of TALL) {
        draw(name, shape.key, size, shape).forEach((svg, k) => {
          if ((BLEEDS[`${shape.key}:${shape.layout}`] || []).includes(k + 1)) return;
          const found = strays(svg, size, families, slack);
          const where = `${shape.label}, slide ${k + 1}, ${size.key}`;
          assert.ok(found.inside > 500, `${where}: the layout is drawn (${found.inside} px of it)`);
          assert.equal(found.count, 0, `${where}: ${found.count} px outside the safe zone, the first near ${found.first}`);
          checked += 1;
        });
      }
    }
  }
  assert.ok(checked > 170, `${checked} slides checked`);
});

test("the check itself catches type under the interface: a feed layout left where it was fails it", () => {
  // The DGTL Signal drawn on a 9:16 ground with no placement: its header sits at y 104, under the story's account row.
  const pack = PACKS.dgtl_editorial;
  const brand = { ...DESKS.dgtl_editorial.brand, watermark: "none", vignette: false };
  const unplaced = pack.render("dgtl_signal", brand, FIELDS)[0].replace('width="1080" height="1350" viewBox="0 0 1080 1350"', 'width="1080" height="1920" viewBox="0 0 1080 1920"').replace(/<rect width="1080" height="1350"/g, '<rect width="1080" height="1920"');
  assert.ok(strays(unplaced, STORY, brandFamilies(brand), SLACK.default).count > 200);
});

// ---------------------------------------------------------------------------
// Grounds, scrims and full-bleed pieces
// ---------------------------------------------------------------------------

test("a photo fills the 9:16 frame and its scrim stays under the type it was tuned for", () => {
  for (const size of TALL) {
    const svg = draw("dgtl_editorial", "dgtl_signal", size, { photo: true, quiet: false })[0];
    assert.match(svg, /<image href="data:image\/png;base64,[^"]+" x="0" y="0" width="1080" height="1920" preserveAspectRatio="xMidYMid slice"\/>/);
    const p = place(onCanvas({}, size), { width: 1080, height: 1350 }, PACKS.dgtl_editorial.CONTENT_BOX);
    const stops = [...svg.matchAll(/<stop offset="([\d.]+)" stop-color="[^"]+" stop-opacity="([\d.]+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);
    assert.equal(stops.length, 6);
    // The heaviest stop written for y = 64% of the pack's canvas sits on the same line of the layout here.
    const copy = stops.find(([, opacity]) => opacity === 0.88);
    assert.ok(Math.abs(copy[0] * 1920 - (p.y + 0.64 * 1350 * p.scale)) < 1, `${size.key}: ${copy[0]}`);
    assert.ok(stops[0][0] > 0.1 && stops[5][0] < 0.85, "the scrim holds its end values out to the frame's edges");
    for (let i = 1; i < stops.length; i += 1) assert.ok(stops[i][0] > stops[i - 1][0]);
  }
  // The square pack: its scrim and its top fade move with the layout too.
  const square = draw("flyer_square", "core_radar", STORY, { photo: true, quiet: false })[0];
  assert.match(square, /<image href="[^"]+" x="0" y="0" width="1080" height="1920"/);
  const top = /<linearGradient id="top"[^>]*><stop offset="([\d.]+)"[^>]*\/><stop offset="([\d.]+)"/.exec(square);
  assert.ok(Number(top[1]) > 0.2 && Number(top[2]) > Number(top[1]), "the top fade starts where the square does");
});

test("the gallery pack still hangs its photo as a plate inside the margins", () => {
  const svg = draw("gallery_wall", "gallery_signal", REEL, { photo: true, quiet: false })[0];
  assert.ok(!/<image[^>]+width="1080" height="1920"/.test(svg), "no full-bleed photo");
  assert.match(svg, /<g transform="translate\([\d.-]+ [\d.-]+\) scale\(0\.9\d+\)">/);
  assert.match(svg, /<image href="[^"]+" x="72" y="\d+" width="936"/);
});

test("the DGTL watermark is sized to the frame, so it still runs off the top and bottom", () => {
  const feed = draw("dgtl_editorial", "dgtl_signal", sizeFor("feed"), { quiet: false })[0];
  const story = draw("dgtl_editorial", "dgtl_signal", STORY, { quiet: false })[0];
  const mark = (svg) => /<path transform="translate\((-?[\d.]+) (-?[\d.]+)\) scale\(([\d.]+)\)/.exec(svg).slice(1).map(Number);
  const [, feedTop, feedScale] = mark(feed);
  const [, storyTop, storyScale] = mark(story);
  assert.equal(feedTop, -150);
  assert.ok(storyTop < -200, `top ${storyTop}`);
  assert.ok(Math.abs(storyScale / feedScale - 1920 / 1350) < 0.001);
});

test("the slash bar and the waves reach both edges of a story and a reel", () => {
  const brand = DESKS.slash_bar.brand;
  const families = brandFamilies(brand);
  const hex = brand.colors.accent.replace("#", "");
  const accent = [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  for (const size of TALL) {
    for (const [key, layout] of [["slash_take", "standard"], ["slash_carousel", "standard"], ["slash_news", "split"], ["slash_take", "split"]]) {
      const svg = PACKS.slash_bar.render(key, onCanvas(brand, size), { ...FIELDS, layout, photo: layout === "split" ? PHOTO : null })[0];
      const { width, height, pixels } = new Resvg(svg, { fitTo: { mode: "width", value: 540 }, font: { fontFiles: fontFilesFor(families), loadSystemFonts: false, defaultFontFamily: "Manrope" } }).render();
      const onAccent = (x) => {
        for (let y = 0; y < height; y += 1) {
          const i = (y * width + x) * 4;
          if (Math.abs(pixels[i] - accent[0]) < 8 && Math.abs(pixels[i + 1] - accent[1]) < 8 && Math.abs(pixels[i + 2] - accent[2]) < 8) return true;
        }
        return false;
      };
      assert.ok(onAccent(0) && onAccent(width - 1), `${key} ${layout} ${size.key}: the bar touches both edges`);
    }
    // Yang's texture: the wave lines start left of the frame and end right of it, in the layout's own coordinates.
    assert.equal(brand.texture, "waves");
    const news = PACKS.slash_bar.render("slash_news", onCanvas(brand, size), FIELDS)[0];
    const p = place(onCanvas({}, size), { width: 1080, height: 1350 }, PACKS.slash_bar.CONTENT_BOX);
    const wave = /<path d="M(-?[\d.]+) [\d.]+ L.* L(-?[\d.]+) [\d.]+" fill="none"/.exec(news);
    assert.ok(Number(wave[1]) <= p.left && Number(wave[2]) >= p.right - 4, `${size.key}: waves from ${wave[1]} to ${wave[2]}, frame ${p.left.toFixed(0)} to ${p.right.toFixed(0)}`);
  }
});

/** A slide at half size, with a reader for one pixel. */
function raster(svg, families) {
  const { width, height, pixels } = new Resvg(svg, { fitTo: { mode: "width", value: 540 }, font: { fontFiles: fontFilesFor(families), loadSystemFonts: false, defaultFontFamily: "Manrope" } }).render();
  const at = (x, y) => [0, 1, 2].map((c) => pixels[(Math.round(y) * width + Math.round(x)) * 4 + c]);
  return { width, height, at };
}
const near = (a, b, by = 6) => a.every((v, i) => Math.abs(v - b[i]) <= by);

test("a Split layout's photo starts at the top and side edges of a story and a reel, and ends on the same line of the layout", () => {
  for (const size of TALL) {
    // DGTL: a straight edge 580px down the layout.
    const dgtl = DESKS.dgtl_editorial.brand;
    const p = place(onCanvas({}, size), { width: 1080, height: 1350 }, PACKS.dgtl_editorial.CONTENT_BOX);
    for (const key of ["dgtl_signal", "dgtl_take"]) {
      const svg = draw("dgtl_editorial", key, size, { photo: true, layout: "split" })[0];
      assert.match(svg, /<image href="[^"]+" x="-?\d+" y="-\d+" width="\d+" height="\d+" preserveAspectRatio="xMidYMid slice" clip-path="url\(#split\)"\/>/, "drawn in the layout's coordinates, from above its own top");
      const img = raster(svg, brandFamilies(dgtl));
      const ground = img.at(0, img.height - 1);
      const where = `${key} ${size.key}`;
      // Below the scrim the photo is its own colour, at both edges of the frame.
      const photoRow = (p.y + 480 * p.scale) / 2;
      assert.ok(near(img.at(0, photoRow), [125, 138, 153]) && near(img.at(img.width - 1, photoRow), [125, 138, 153]), `${where}: the photo reaches both sides`);
      assert.ok(!near(img.at(0, 0), ground) && !near(img.at(img.width - 1, 0), ground), `${where}: the photo reaches the top corners`);
      let edge = Math.round(photoRow);
      while (edge < img.height && !near(img.at(0, edge), ground)) edge += 1;
      assert.ok(Math.abs(edge - (p.y + 580 * p.scale) / 2) <= 2, `${where}: the photo ends at y ${edge * 2}, the layout's split line is at ${(p.y + 580 * p.scale).toFixed(0)}`);
    }
    // The slash pack: a tilted cut under the bar, higher at the right than at the left.
    const yang = DESKS.slash_bar.brand;
    const q = place(onCanvas({}, size), { width: 1080, height: 1350 }, PACKS.slash_bar.CONTENT_BOX);
    const img = raster(draw("slash_bar", "slash_news", size, { photo: true, layout: "split" })[0], brandFamilies(yang));
    const ground = img.at(0, img.height - 1);
    const above = (q.y + 300 * q.scale) / 2;
    assert.ok(!near(img.at(0, 0), ground) && !near(img.at(img.width - 1, 0), ground), `slash_news ${size.key}: the photo reaches the top corners`);
    assert.ok(!near(img.at(0, above), ground) && !near(img.at(img.width - 1, above), ground), `slash_news ${size.key}: the photo reaches both sides`);
    assert.ok(near(img.at(0, (q.y + 760 * q.scale) / 2), ground) && near(img.at(img.width - 1, (q.y + 760 * q.scale) / 2), ground), `slash_news ${size.key}: the ground is clear below the bar`);
  }
});

/** A JPEG's pixel size, from its start-of-frame marker. */
function jpegSize(buffer) {
  let at = 2;
  while (at < buffer.length) {
    const marker = buffer[at + 1];
    if (marker >= 0xc0 && marker <= 0xc3) return { width: buffer.readUInt16BE(at + 7), height: buffer.readUInt16BE(at + 5) };
    at += 2 + buffer.readUInt16BE(at + 2);
  }
  return null;
}

test("the poster pack's ground on a story or a reel is its own 9:16 file, not the 4:5 one stretched", () => {
  for (const name of PACKS.grain_poster.GROUNDS) {
    assert.deepEqual(jpegSize(readFileSync(path.join(root, "assets/textures", `${name}.jpg`))), { width: 1080, height: 1350 }, name);
    assert.deepEqual(jpegSize(readFileSync(path.join(root, "assets/textures", `${name}_tall.jpg`))), { width: 1080, height: 1920 }, `${name}_tall`);
  }
  const ground = (svg) => /<image href="data:image\/jpeg;base64,([^"]+)" x="0" y="0" width="1080" height="(\d+)" preserveAspectRatio="xMidYMid slice"\/>/.exec(svg);
  const feed = ground(draw("grain_poster", "poster_post", sizeFor("feed"), { quiet: false })[0]);
  assert.equal(feed[2], "1350");
  assert.deepEqual(jpegSize(Buffer.from(feed[1], "base64")), { width: 1080, height: 1350 });
  for (const size of TALL) {
    const tall = ground(draw("grain_poster", "poster_post", size, { quiet: false })[0]);
    assert.equal(tall[2], "1920");
    assert.deepEqual(jpegSize(Buffer.from(tall[1], "base64")), { width: 1080, height: 1920 }, size.key);
  }
  // Over a photo there is no ground: the photo fills the frame under the same shade and vignette.
  const photo = draw("grain_poster", "poster_post", STORY, { photo: true, quiet: false })[0];
  assert.match(photo, /<image href="data:image\/png;base64,[^"]+" x="0" y="0" width="1080" height="1920" preserveAspectRatio="xMidYMid slice"/);
  assert.match(photo, /<rect width="1080" height="1920" fill="url\(#vignette\)"\/>/);
  assert.ok(photo.indexOf("rotate(-90)") > photo.indexOf('<g transform="translate('), "the credit moves with the layout");
});

test("the atlas pack's concept tag moves in from the corner, where the interface would cover it", () => {
  assert.ok(DESKS.atlas_editorial.brand.tag);
  const feed = draw("atlas_editorial", "atlas_statement", sizeFor("feed"), { quiet: false })[0];
  const story = draw("atlas_editorial", "atlas_statement", STORY, { quiet: false })[0];
  assert.match(feed, /<text x="1058" y="34" text-anchor="end"/);
  assert.ok(!story.includes('<text x="1058" y="34"'));
  assert.match(story, /<text x="984" y="62" text-anchor="end"[^>]*>CONCEPT BY OCTION<\/text>/);
});

// ---------------------------------------------------------------------------
// Render, download, export
// ---------------------------------------------------------------------------

const PAYLOAD = { franchise_name: "Signal", hook: "Sneakers take the runway", angle: "Why it matters to brands this season.", cover_hook: "Sneakers take the runway", slides: [{ heading: "One", body: "Two" }], cta: "Save this" };
const post = { id: "cast_post", itemId: "i1", assetType: "post", franchise: "signal", payload: PAYLOAD, captions: { instagram: "cap" }, rightsNotes: "Commentary and a link." };
const carousel = { id: "cast_car", itemId: "i1", assetType: "carousel", franchise: "signal", payload: PAYLOAD, captions: { instagram: "cap" }, rightsNotes: "Commentary and a link." };
const dgtl = DESKS.dgtl_editorial;

test("renderAsset takes a size and says which one it drew", () => {
  const feed = renderAsset(post, { settings: dgtl });
  assert.deepEqual([feed.size, feed.width, feed.height], ["feed", 1080, 1350]);
  const story = renderAsset(post, { settings: dgtl, size: "story" });
  assert.deepEqual([story.size, story.width, story.height, story.templateKey], ["story", 1080, 1920, feed.templateKey]);
  assert.match(story.slides[0], /^<svg[^>]+width="1080" height="1920"/);
  assert.equal(dgtl.brand.canvas, undefined, "the desk's brand is not changed by a render");
  const square = renderAsset(post, { settings: DESKS.flyer_square, size: "reel" });
  assert.deepEqual([square.width, square.height], [1080, 1920]);
});

test("a download in another size says so in its name; the feed size keeps the names it had", () => {
  assert.equal(sizeSuffix("feed"), "");
  assert.equal(sizeSuffix(undefined), "");
  assert.equal(sizeSuffix("story"), "-story");
  const feed = draftDownload(post, { settings: dgtl });
  assert.equal(feed.name, "signal-post.png");
  const story = draftDownload(post, { settings: dgtl, size: "story" });
  assert.equal(story.name, "signal-post-story.png");
  assert.deepEqual(pngSize(story.buffer), { width: 1080, height: 1920 });
  const reel = draftDownload(carousel, { settings: dgtl, size: "reel" });
  assert.equal(reel.name, "signal-carousel-reel.zip");
  const inside = unzip(reel.buffer);
  assert.deepEqual(Object.keys(inside).sort(), ["signal-carousel-reel-1.png", "signal-carousel-reel-2.png", "signal-carousel-reel-3.png", "signal-carousel-reel.txt"]);
  assert.deepEqual(pngSize(inside["signal-carousel-reel-2.png"]), { width: 1080, height: 1920 });
});

test("an export writes each graphic once per size asked for, and the manifest says which file is which", () => {
  const opts = { settings: dgtl, items: new Map([["i1", { title: "Story", source_name: "Hypebeast" }]]), tenantSlug: "dgtl-group", exportedAt: new Date("2026-12-14T12:00:00Z") };
  const plain = buildExportZip([post, carousel], opts);
  assert.deepEqual(plain.files, ["01-signal-post.png", "01-signal-post.txt", "02-signal-carousel-1.png", "02-signal-carousel-2.png", "02-signal-carousel-3.png", "02-signal-carousel.txt", "manifest.json"], "with no sizes asked for it is the ZIP it always was");

  const all = buildExportZip([post, carousel], { ...opts, sizes: ["reel", "feed", "story"] });
  const files = unzip(all.buffer);
  assert.deepEqual(Object.keys(files).filter((n) => n.startsWith("01-")).sort(), ["01-signal-post-reel.png", "01-signal-post-story.png", "01-signal-post.png", "01-signal-post.txt"]);
  assert.equal(Object.keys(files).filter((n) => n.startsWith("02-") && n.endsWith(".png")).length, 9, "three slides in three sizes");
  assert.equal(Object.keys(files).filter((n) => n.endsWith(".txt")).length, 2, "captions once per graphic, not once per size");
  assert.deepEqual(pngSize(files["01-signal-post.png"]), { width: 1080, height: 1350 });
  assert.deepEqual(pngSize(files["01-signal-post-story.png"]), { width: 1080, height: 1920 });
  assert.deepEqual(pngSize(files["02-signal-carousel-reel-3.png"]), { width: 1080, height: 1920 });
  assert.notDeepEqual(files["01-signal-post-story.png"], files["01-signal-post-reel.png"], "a story and a reel are the same canvas with different safe zones");

  const manifest = JSON.parse(files["manifest.json"].toString("utf8"));
  assert.deepEqual(manifest.sizes, ["feed", "story", "reel"]);
  const [first, second] = manifest.assets;
  assert.equal(first.size, "1080x1350");
  assert.deepEqual(first.files, ["01-signal-post.png", "01-signal-post-story.png", "01-signal-post-reel.png"]);
  assert.deepEqual(first.renders, [
    { size: "feed", pixels: "1080x1350", files: ["01-signal-post.png"] },
    { size: "story", pixels: "1080x1920", files: ["01-signal-post-story.png"] },
    { size: "reel", pixels: "1080x1920", files: ["01-signal-post-reel.png"] }
  ]);
  assert.deepEqual(second.renders[2].files, ["02-signal-carousel-reel-1.png", "02-signal-carousel-reel-2.png", "02-signal-carousel-reel-3.png"]);

  const storyOnly = buildExportZip([post], { ...opts, sizes: ["story"] });
  assert.deepEqual(storyOnly.files, ["01-signal-post-story.png", "01-signal-post.txt", "manifest.json"]);
  assert.equal(JSON.parse(unzip(storyOnly.buffer)["manifest.json"].toString("utf8")).assets[0].size, "1080x1920");
  assert.throws(() => buildExportZip([post], { ...opts, sizes: ["poster"] }), { code: "invalid_size" });
});

// ---------------------------------------------------------------------------
// The safe zones are the DGTL brand kit's. Like the tokens, they are copied by
// hand; this runs when this folder is dgtl's mirror at apps/culture-engine, or
// when DGTL_REPO points at a dgtl checkout, and skips in a plain clone.
// ---------------------------------------------------------------------------

const repoRoot = process.env.DGTL_REPO ? path.resolve(process.env.DGTL_REPO) : path.resolve(root, "../..");
const kitCss = path.join(repoRoot, "engine/dgtl-brand-kit/assets/dgtl-social.css");
const needsKit = existsSync(kitCss) ? false : "needs the DGTL monorepo's social kit: set DGTL_REPO to a dgtl checkout";

test("the story and reel safe zones mirror the brand kit's dgtl-social.css", { skip: needsKit }, async () => {
  const css = await readFile(kitCss, "utf8");
  const px = (name) => {
    const found = new RegExp(`${name}\\s*:\\s*(\\d+)px`).exec(css);
    assert.ok(found, `${name} is in the kit`);
    return Number(found[1]);
  };
  assert.equal(STORY.width, px("--sc-width"));
  assert.equal(STORY.height, px("--sc-tall-h"));
  assert.deepEqual(STORY.safe, { top: px("--sc-story-top"), right: px("--sc-margin"), bottom: px("--sc-story-bottom"), left: px("--sc-margin") });
  assert.deepEqual(REEL.safe, { top: px("--sc-reel-top"), right: px("--sc-reel-right"), bottom: px("--sc-reel-bottom"), left: px("--sc-margin") });
});
