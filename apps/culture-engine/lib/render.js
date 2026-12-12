// Culture Engine — render an asset to SVG slides and rasterize them to PNG.
//
// Graphics are drawn on demand from the asset's stored copy and the tenant's
// CURRENT brand, so a brand change re-skins every draft. The source's own
// image (item.thumbnail_url) is reference only and is never drawn. A graphic
// may carry a licensed stock photo the reviewer picked (lib/media.js); its
// bytes are embedded, so a render never fetches anything.

import { Resvg } from "@resvg/resvg-js";
import { cultureFontFiles, fontFilesFor, renderableText } from "./fonts.js";
import { photoCredit, photoHref } from "./media.js";
import { disclaimerFor } from "./settings.js";
import { shortDate } from "./templates/common.js";
import * as dgtlEditorial from "./templates/dgtlEditorial.js";
import * as flyerSquare from "./templates/flyerSquare.js";
import * as atlasEditorial from "./templates/atlasEditorial.js";
import * as slashBar from "./templates/slashBar.js";

export const PACKS = { dgtl_editorial: dgtlEditorial, flyer_square: flyerSquare, atlas_editorial: atlasEditorial, slash_bar: slashBar };

export function packFor(settings) {
  return PACKS[settings.templatePack] || dgtlEditorial;
}

export function templateKeyFor(settings, assetType, format) {
  return packFor(settings).templateKeyFor(assetType, format);
}

export function listTemplates(settings) {
  const pack = packFor(settings);
  return pack.TEMPLATES.map((t) => ({ ...t, width: pack.WIDTH, height: pack.HEIGHT, photo: pack.PHOTO_TEMPLATES.includes(t.key) }));
}

/** The template an asset renders with under the desk's current pack. */
export function resolvedTemplateKey(asset, settings) {
  const pack = packFor(settings);
  return asset.templateKey && pack.TEMPLATES.some((t) => t.key === asset.templateKey)
    ? asset.templateKey
    : pack.templateKeyFor(asset.assetType || asset.asset_type, (asset.payload || asset).format);
}

export function supportsPhoto(asset, settings) {
  return packFor(settings).PHOTO_TEMPLATES.includes(resolvedTemplateKey(asset, settings));
}

/** The families a desk's graphics are set in (CSS-style stacks): every type role it names (display, label, body, number). */
export function brandFamilies(brand = {}) {
  const type = brand.type || {};
  const roles = [brand.fontHeading, brand.fontLabel, brand.fontBody, type.display?.family, type.label?.family, type.body?.family, type.number?.family];
  return [...new Set(roles.filter(Boolean))];
}

/**
 * The fields every template reads, built from a stored asset (or a package
 * asset), cleaned to what the desk's families can all draw.
 */
export function fieldsFor(asset, { item = {}, franchiseName = "", families, disclaimer = "" } = {}) {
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
    // The desk's compliance line for this package's franchise (packs that draw it).
    disclaimer: t(disclaimer)
  };
}

/** Returns { templateKey, width, height, slides: [svg, ...] }. */
export function renderAsset(asset, { settings, item = {}, franchiseName } = {}) {
  const pack = packFor(settings);
  const templateKey = resolvedTemplateKey(asset, settings);
  const disclaimer = disclaimerFor(settings, asset.franchise);
  const fields = fieldsFor(asset, { item, franchiseName: franchiseName || asset.payload?.franchise_name, families: brandFamilies(settings.brand), disclaimer });
  return { templateKey, width: pack.WIDTH, height: pack.HEIGHT, slides: pack.render(templateKey, settings.brand, fields) };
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
