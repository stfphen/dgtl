// Culture Engine — render an asset to SVG slides and rasterize them to PNG.
//
// Graphics are drawn on demand from the asset's stored copy and the tenant's
// CURRENT brand, so a brand change re-skins every draft. The source's own
// image (item.thumbnail_url) is reference only and is never drawn. A graphic
// may carry a licensed stock photo the reviewer picked (lib/media.js); its
// bytes are embedded, so a render never fetches anything.
//
// A graphic draws in any size (lib/sizes.js): the pack's own canvas for the
// feed, or a 9:16 story or reel with the layout inside that size's safe zone.

import crypto from "node:crypto";
import jpeg from "jpeg-js";
import { Resvg } from "@resvg/resvg-js";
import { cultureFontFiles, fontFilesFor, renderableText } from "./fonts.js";
import { photoCredit, photoHref } from "./media.js";
import { disclaimerFor } from "./settings.js";
import { isFinished } from "./finished.js";
import { canvasOf, sizeFor, sizesView } from "./sizes.js";
import { CultureError } from "./store.js";
import { shortDate } from "./templates/common.js";
import * as dgtlEditorial from "./templates/dgtlEditorial.js";
import * as flyerSquare from "./templates/flyerSquare.js";
import * as atlasEditorial from "./templates/atlasEditorial.js";
import * as neonBlock from "./templates/neonBlock.js";
import * as slashBar from "./templates/slashBar.js";
import * as galleryWall from "./templates/galleryWall.js";
import * as grainPoster from "./templates/grainPoster.js";

export const PACKS = { dgtl_editorial: dgtlEditorial, flyer_square: flyerSquare, atlas_editorial: atlasEditorial, slash_bar: slashBar, gallery_wall: galleryWall, grain_poster: grainPoster, neon_block: neonBlock };

export function packFor(settings) {
  return PACKS[settings.templatePack] || dgtlEditorial;
}

export function templateKeyFor(settings, assetType, format) {
  return packFor(settings).templateKeyFor(assetType, format);
}

export function listTemplates(settings) {
  const pack = packFor(settings);
  return pack.TEMPLATES.map((t) => ({ ...t, width: pack.WIDTH, height: pack.HEIGHT, photo: pack.PHOTO_TEMPLATES.includes(t.key), layouts: layoutList(pack, t.key).map(({ key, name, photo }) => ({ key, name, photo })) }));
}

/** The sizes a desk's graphics go out in, with each one's canvas under its pack. */
export function listSizes(settings) {
  return sizesView(packFor(settings));
}

/** The template an asset renders with under the desk's current pack. */
export function resolvedTemplateKey(asset, settings) {
  const pack = packFor(settings);
  return asset.templateKey && pack.TEMPLATES.some((t) => t.key === asset.templateKey)
    ? asset.templateKey
    : pack.templateKeyFor(asset.assetType || asset.asset_type, (asset.payload || asset).format);
}

export function supportsPhoto(asset, settings) {
  if (isFinished(asset)) return false; // imported as made: never redrawn, so no photo slot
  return packFor(settings).PHOTO_TEMPLATES.includes(resolvedTemplateKey(asset, settings));
}

// ---------------------------------------------------------------------------
// Layouts: the shapes one template can take
//
// A pack may list several layouts per template (LAYOUTS[templateKey]), each
// { key, name, description, photo }, the first being the template's original
// look. `photo` says when a layout can be used:
//   optional  draws the photo when there is one, stays typographic otherwise
//   required  only with a photo (a split, a backdrop)
//   none      only without one
// payload.layout picks one: a key the reviewer chose, "auto" (what the
// pipeline stores on new graphics: the layout rotates by a stable hash of the
// graphic, among those that fit, so a feed of one desk does not repeat one
// shape), or nothing at all (a graphic made before layouts: its original
// look, unchanged). A chosen layout that stops fitting (a photo layout after
// the photo came off) falls back to the rotation.
// ---------------------------------------------------------------------------

export const LAYOUT_PHOTO = ["optional", "required", "none"];

/** One template's layouts under a pack: never empty, the first is the default. */
export function layoutList(pack, templateKey) {
  const list = pack.LAYOUTS?.[templateKey];
  if (Array.isArray(list) && list.length) return list;
  return [{ key: "standard", name: "Standard", description: "", photo: pack.PHOTO_TEMPLATES.includes(templateKey) ? "optional" : "none" }];
}

export const layoutFits = (layout, hasPhoto) => layout.photo === "optional" || (layout.photo === "required" ? hasPhoto : !hasPhoto);

function stableIndex(seed, n) {
  return crypto.createHash("sha1").update(String(seed)).digest().readUInt32BE(0) % n;
}

/** The layout key an asset draws with under the desk's current pack. */
export function resolveLayout(asset, settings) {
  const templateKey = resolvedTemplateKey(asset, settings);
  const list = layoutList(packFor(settings), templateKey);
  const p = asset.payload || asset;
  const hasPhoto = Boolean(p.photo);
  const named = list.find((layout) => layout.key === p.layout);
  if (named && layoutFits(named, hasPhoto)) return named.key;
  if (!p.layout && layoutFits(list[0], hasPhoto)) return list[0].key;
  const fits = list.filter((layout) => layoutFits(layout, hasPhoto));
  if (!fits.length) return list[0].key;
  return fits[stableIndex(`${asset.id || p.title || p.hook || ""}:${templateKey}`, fits.length)].key;
}

/**
 * What the Review card offers: every layout of the asset's template, which
 * one it draws with now, and whether each fits (a photo layout needs a photo).
 */
export function layoutsFor(asset, settings) {
  const list = layoutList(packFor(settings), resolvedTemplateKey(asset, settings));
  const hasPhoto = Boolean((asset.payload || asset).photo);
  const current = resolveLayout(asset, settings);
  return list.map(({ key, name, description = "", photo = "optional" }) => ({ key, name, description, photo, fits: layoutFits({ photo }, hasPhoto), current: key === current }));
}

/** True when `layout` is one this asset's template has ("auto" always is). */
export function isLayoutFor(asset, settings, layout) {
  return layout === "auto" || layoutList(packFor(settings), resolvedTemplateKey(asset, settings)).some((l) => l.key === layout);
}

/** True when every frame of this graphic can carry its own photo (a pack's FRAME_PHOTO_TEMPLATES). */
export function supportsFramePhotos(asset, settings) {
  if (isFinished(asset)) return false;
  return (packFor(settings).FRAME_PHOTO_TEMPLATES || []).includes(resolvedTemplateKey(asset, settings));
}

/**
 * What each frame of a graphic is about, one entry per slide, for picking a
 * photo per frame. A pack without photoFrames has one frame: the headline.
 */
export function photoFramesFor(asset, settings, item = {}) {
  const pack = packFor(settings);
  const fields = fieldsFor({ ...asset, payload: { ...(asset.payload || asset), photo: null, slide_photos: null } }, { item, families: brandFamilies(settings.brand) });
  return pack.photoFrames ? pack.photoFrames(resolvedTemplateKey(asset, settings), fields) : [fields.headline];
}

/** The families a desk's graphics are set in (CSS-style stacks): every type role it names (display, label, body, number, emphasis). */
export function brandFamilies(brand = {}) {
  const type = brand.type || {};
  const roles = [brand.fontHeading, brand.fontLabel, brand.fontBody, type.display?.family, type.label?.family, type.body?.family, type.number?.family, type.emphasis?.family];
  return [...new Set(roles.filter(Boolean))];
}

/**
 * The fields every template reads, built from a stored asset (or a package
 * asset), cleaned to what the desk's families can all draw.
 */
export function fieldsFor(asset, { item = {}, franchiseName = "", families, disclaimer = "", seriesMark = "" } = {}) {
  const p = asset.payload || asset;
  const t = (text) => renderableText(text, families);
  return {
    kicker: t(franchiseName || p.franchise_name || ""),
    date: shortDate(item.published_at || asset.createdAt),
    category: t((item.category_tags || [])[0]?.replace(/_/g, " ") || ""),
    source: t(item.source_name || ""),
    headline: t(p.hook || p.title || item.title || ""),
    body: t(p.angle || ""),
    quote: t(p.quote || p.hook || ""),
    quoteKind: p.quote_kind || "house_line",
    attribution: t(p.attribution || ""),
    coverHook: t(p.cover_hook || p.title || ""),
    // Slides stored before slide kinds existed are beats.
    slides: (p.slides || []).map((slide) => ({ ...slide, kind: slide?.kind || "beat", heading: t(slide?.heading || ""), body: t(slide?.body || "") })),
    stat: t(p.stat || ""),
    points: (p.points || []).map((point) => t(point || "")).filter(Boolean),
    cta: t(p.cta || ""),
    photo: p.photo ? { href: photoHref(p.photo), credit: t(photoCredit(p.photo)) } : null,
    // A photo per carousel frame after the cover (slide k+2 takes slidePhotos[k]), for packs that draw them.
    slidePhotos: (Array.isArray(p.slide_photos) ? p.slide_photos : []).map((photo) => (photo ? { href: photoHref(photo), credit: t(photoCredit(photo)) } : null)),
    // The desk's compliance line for this package's franchise (packs that draw it).
    disclaimer: t(disclaimer),
    // The franchise's own logo, a local path (packs that draw it).
    seriesMark
  };
}

/**
 * Returns { templateKey, size, width, height, slides: [svg, ...] }. `size` is
 * a key from lib/sizes.js (feed when left out). A finished graphic is never
 * drawn: serve its files (lib/finished.js).
 */
export function renderAsset(asset, { settings, item = {}, franchiseName, size } = {}) {
  if (isFinished(asset)) throw new CultureError("finished_not_drawn", "This graphic was imported finished: it is served as made, not drawn.", 409);
  const spec = sizeFor(size);
  const pack = packFor(settings);
  const canvas = canvasOf(spec, pack);
  const templateKey = resolvedTemplateKey(asset, settings);
  const disclaimer = disclaimerFor(settings, asset.franchise);
  const seriesMark = (settings.franchises || []).find((f) => f.key === asset.franchise)?.mark || "";
  const fields = fieldsFor(asset, { item, franchiseName: franchiseName || asset.payload?.franchise_name, families: brandFamilies(settings.brand), disclaimer, seriesMark });
  const layout = resolveLayout(asset, settings);
  // Every layout function takes the brand first, so a 9:16 canvas rides on it (templates/common.js place()).
  const brand = spec.safe ? { ...settings.brand, canvas: { ...canvas, safe: spec.safe } } : settings.brand;
  return { templateKey, layout, size: spec.key, width: canvas.width, height: canvas.height, slides: pack.render(templateKey, brand, { ...fields, layout }) };
}

// ---------------------------------------------------------------------------
// Rasterize
// ---------------------------------------------------------------------------

export class RenderError extends Error {
  constructor(message) {
    super(message);
    this.name = "RenderError";
  }
}

/**
 * SVG -> PNG with only vendored fonts loaded (never system fonts): the desk's
 * own families when `families` is given (brandFamilies(settings.brand)),
 * every vendored family otherwise. With no font files the text would
 * silently vanish, so that is an error, not a fallback.
 */
export function svgToPng(svg, { width, families } = {}) {
  const fontFiles = Array.isArray(families) ? fontFilesFor(families) : cultureFontFiles();
  if (!fontFiles.length) throw new RenderError("Culture fonts are missing (assets/fonts). Graphics cannot render text without them.");
  const resvg = new Resvg(svg, {
    ...(width ? { fitTo: { mode: "width", value: width } } : {}),
    font: { fontFiles, loadSystemFonts: false, defaultFontFamily: "Manrope", sansSerifFamily: "Manrope", serifFamily: "Manrope" }
  });
  return resvg.render().asPng();
}

/**
 * The same drawing as a JPEG: the one image format Instagram's publishing API
 * accepts. No chroma subsampling, so thin gold type on black stays sharp.
 */
export const JPEG_QUALITY = 92;
export function svgToJpeg(svg, { width, families, quality = JPEG_QUALITY } = {}) {
  const fontFiles = Array.isArray(families) ? fontFilesFor(families) : cultureFontFiles();
  if (!fontFiles.length) throw new RenderError("Culture fonts are missing (assets/fonts). Graphics cannot render text without them.");
  const image = new Resvg(svg, {
    ...(width ? { fitTo: { mode: "width", value: width } } : {}),
    // A JPEG has no transparency: anything a pack leaves clear is drawn on black.
    background: "#000000",
    font: { fontFiles, loadSystemFonts: false, defaultFontFamily: "Manrope", sansSerifFamily: "Manrope", serifFamily: "Manrope" }
  }).render();
  return Buffer.from(jpeg.encode({ data: image.pixels, width: image.width, height: image.height }, quality).data);
}

// Rendered PNGs are deterministic per (asset version, brand, slide, width).
const CACHE_LIMIT = 300;
const pngCache = new Map();

/** Forget every rendered PNG: after fonts change, the same key would draw differently. */
export function clearRenderCache() {
  pngCache.clear();
}

export function cachedPng(key, make) {
  if (pngCache.has(key)) {
    const value = pngCache.get(key);
    pngCache.delete(key);
    pngCache.set(key, value);
    return value;
  }
  const value = make();
  if (pngCache.size >= CACHE_LIMIT) pngCache.delete(pngCache.keys().next().value);
  pngCache.set(key, value);
  return value;
}
