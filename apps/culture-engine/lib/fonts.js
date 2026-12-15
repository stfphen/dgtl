// Culture Engine — the fonts graphics are drawn and measured with.
//
// Every font is a file the app carries, never a system font: the rasterizer
// loads ONLY these (scanning system fonts is slow, and a silent Arial fallback
// is how a brand drifts unnoticed). Two places hold them:
//   assets/fonts/<family>/   vendored with the app, licence beside each family
//                            (Manrope, Bricolage Grotesque, Space Grotesk, Geist,
//                            Technor, Inter, JetBrains Mono)
//   <data dir>/fonts/<desk>/ fonts a design-system import brought in
// A file's family and weight are read from the file itself (typographic family,
// name ID 16, else ID 1; OS/2 usWeightClass), the way resvg's font database
// reads them, so the family a brand names is the family resvg draws, and the
// layout engine measures the same glyphs: headlines wrap and shrink-to-fit
// against the advance widths that will actually be drawn.
//
// A desk's graphics load only its own families plus Manrope (fontFilesFor),
// and its copy is cleaned to the glyphs every one of those families can draw
// (renderableText with the desk's stacks): resvg sets a WHOLE text run in a
// fallback family when the named one lacks a single glyph, so one stray
// character must not pull a line into another face.

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { APP_ROOT, dataDir } from "./paths.js";

/** The family every brand falls back to, and the one renderableText checks by default. */
export const DEFAULT_FAMILY = "Manrope";
const FONT_FILE = /\.(ttf|otf)$/i;

/** Where fonts are looked for. CULTURE_FONT_DIR replaces both (tests, a custom build). */
export function fontRoots() {
  if (process.env.CULTURE_FONT_DIR) return [process.env.CULTURE_FONT_DIR];
  return [path.join(APP_ROOT, "assets", "fonts"), path.join(dataDir(), "fonts")];
}

/** The vendored folder, one folder per family. */
export const fontRoot = () => fontRoots()[0];

function listFontFiles(dir, depth = 0) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory() && depth < 2) out.push(...listFontFiles(full, depth + 1));
    else if (entry.isFile() && FONT_FILE.test(entry.name)) out.push(full);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Minimal OpenType reader: names, weight, unitsPerEm, cap height (OS/2),
// cmap (format 4, the BMP) and hmtx. Enough for advance widths; kerning is ignored (a ~1-2% overestimate
// is safe). Works for TrueType (.ttf) and CFF (.otf) outlines alike.
// ---------------------------------------------------------------------------

function tableDirectory(buffer) {
  const numTables = buffer.readUInt16BE(4);
  const tables = {};
  for (let i = 0; i < numTables; i += 1) {
    const rec = 12 + i * 16;
    tables[buffer.toString("ascii", rec, rec + 4)] = { offset: buffer.readUInt32BE(rec + 8), length: buffer.readUInt32BE(rec + 12) };
  }
  return tables;
}

/** Name `id` from the name table: Windows Unicode (English first), then Mac Roman. */
function readName(buffer, tables, id) {
  if (!tables.name) return "";
  const base = tables.name.offset;
  const count = buffer.readUInt16BE(base + 2);
  const strings = base + buffer.readUInt16BE(base + 4);
  let best = null;
  for (let i = 0; i < count; i += 1) {
    const rec = base + 6 + i * 12;
    const platform = buffer.readUInt16BE(rec);
    const language = buffer.readUInt16BE(rec + 4);
    if (buffer.readUInt16BE(rec + 6) !== id) continue;
    const length = buffer.readUInt16BE(rec + 8);
    const start = strings + buffer.readUInt16BE(rec + 10);
    const rank = platform === 3 ? (language === 0x409 ? 0 : 1) : platform === 1 ? 2 : 3;
    if (best && best.rank <= rank) continue;
    let value = "";
    if (platform === 3 || platform === 0) {
      for (let at = start; at + 1 < start + length; at += 2) value += String.fromCharCode(buffer.readUInt16BE(at));
    } else value = buffer.toString("latin1", start, start + length);
    best = { rank, value: value.trim() };
  }
  return best?.value || "";
}

/** Family, weight and italic flag, as the font database will register the face. */
export function readFace(buffer) {
  const tables = tableDirectory(buffer);
  const family = readName(buffer, tables, 16) || readName(buffer, tables, 1);
  let weight = 400;
  let italic = false;
  if (tables["OS/2"]) {
    weight = buffer.readUInt16BE(tables["OS/2"].offset + 4) || 400;
    italic = (buffer.readUInt16BE(tables["OS/2"].offset + 62) & 1) === 1;
  }
  return { family, weight, italic };
}

function readMetrics(buffer) {
  const tables = tableDirectory(buffer);
  for (const required of ["head", "hhea", "hmtx", "cmap"]) if (!tables[required]) throw new Error(`Font is missing the ${required} table.`);
  const unitsPerEm = buffer.readUInt16BE(tables.head.offset + 18);
  const numberOfHMetrics = buffer.readUInt16BE(tables.hhea.offset + 34);
  const advances = [];
  for (let i = 0; i < numberOfHMetrics; i += 1) advances.push(buffer.readUInt16BE(tables.hmtx.offset + i * 4));

  // Find a Unicode BMP subtable (platform 3 encoding 1, or platform 0).
  const cmap = tables.cmap.offset;
  const count = buffer.readUInt16BE(cmap + 2);
  let sub = null;
  for (let i = 0; i < count; i += 1) {
    const platform = buffer.readUInt16BE(cmap + 4 + i * 8);
    const encoding = buffer.readUInt16BE(cmap + 6 + i * 8);
    const offset = cmap + buffer.readUInt32BE(cmap + 8 + i * 8);
    if (buffer.readUInt16BE(offset) === 4 && ((platform === 3 && encoding === 1) || platform === 0)) {
      sub = offset;
      break;
    }
  }
  if (sub === null) throw new Error("Font has no format-4 Unicode cmap.");
  const segX2 = buffer.readUInt16BE(sub + 6);
  const ends = sub + 14;
  const starts = ends + segX2 + 2;
  const deltas = starts + segX2;
  const rangeOffsets = deltas + segX2;
  const glyphCache = new Map();
  function glyphId(code) {
    if (glyphCache.has(code)) return glyphCache.get(code);
    let gid = 0;
    for (let s = 0; s < segX2 / 2; s += 1) {
      const end = buffer.readUInt16BE(ends + s * 2);
      if (code > end) continue;
      const start = buffer.readUInt16BE(starts + s * 2);
      if (code < start) break;
      const delta = buffer.readInt16BE(deltas + s * 2);
      const rangeOffset = buffer.readUInt16BE(rangeOffsets + s * 2);
      if (rangeOffset === 0) gid = (code + delta) & 0xffff;
      else {
        const at = rangeOffsets + s * 2 + rangeOffset + (code - start) * 2;
        const raw = buffer.readUInt16BE(at);
        gid = raw === 0 ? 0 : (raw + delta) & 0xffff;
      }
      break;
    }
    glyphCache.set(code, gid);
    return gid;
  }
  const advance = (code) => {
    const gid = glyphId(code);
    return advances[Math.min(gid, advances.length - 1)] / unitsPerEm;
  };
  // Capital height in em: OS/2 sCapHeight (version 2 and later), else 0.7.
  const os2 = tables["OS/2"];
  const capHeight = os2 && buffer.readUInt16BE(os2.offset) >= 2 && os2.length >= 90 ? buffer.readInt16BE(os2.offset + 88) / unitsPerEm || 0.7 : 0.7;
  return { unitsPerEm, advance, glyphId, capHeight };
}

// ---------------------------------------------------------------------------
// The registry: every face in every root, read once (refreshFonts after an import).
// ---------------------------------------------------------------------------

let registry = null;

function loadRegistry() {
  const faces = [];
  for (const root of fontRoots()) {
    for (const file of listFontFiles(root)) {
      try {
        const buffer = readFileSync(file);
        const face = readFace(buffer);
        if (!face.family) continue;
        faces.push({ ...face, file, size: statSync(file).size, metrics: null });
      } catch {
        // An unreadable file is skipped here; svgToPng never sees it either.
      }
    }
  }
  faces.sort((a, b) => a.file.localeCompare(b.file));
  return faces;
}

function faces() {
  if (!registry) registry = loadRegistry();
  return registry;
}

/** Forget what was read, so fonts added at runtime (an import) are picked up. */
export function refreshFonts() {
  registry = null;
  familyCache.clear();
}

/** Every font file the rasterizer loads. */
export function cultureFontFiles() {
  return faces().map((face) => face.file);
}

/** The families on hand, for the import screen and validation. */
export function fontFamilies() {
  const byFamily = new Map();
  for (const face of faces()) {
    const key = face.family.toLowerCase();
    if (!byFamily.has(key)) byFamily.set(key, { family: face.family, weights: [], vendored: face.file.startsWith(path.join(APP_ROOT, "assets")) });
    const entry = byFamily.get(key);
    if (!face.italic && !entry.weights.includes(face.weight)) entry.weights.push(face.weight);
  }
  return [...byFamily.values()].map((entry) => ({ ...entry, weights: entry.weights.sort((a, b) => a - b) })).sort((a, b) => a.family.localeCompare(b.family));
}

/** True when the family has an italic face on hand (resvg synthesises none: without one, italic draws upright). */
export function hasItalic(family) {
  const want = String(family || "").trim().toLowerCase();
  return Boolean(want) && faces().some((face) => face.italic && face.family.toLowerCase() === want);
}

export function hasFamily(family) {
  const want = String(family || "").trim().toLowerCase();
  return Boolean(want) && faces().some((face) => face.family.toLowerCase() === want);
}

const familyCache = new Map();

/**
 * The family a CSS-style stack resolves to: the first name in it that is
 * loaded, as resvg picks. A stack with none of ours falls back to Manrope.
 */
export function resolveFamily(stack) {
  const key = String(stack || "");
  if (familyCache.has(key)) return familyCache.get(key);
  const names = key.split(",").map((name) => name.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
  const found = names.find((name) => hasFamily(name));
  const family = found ? faces().find((face) => face.family.toLowerCase() === found.toLowerCase()).family : DEFAULT_FAMILY;
  familyCache.set(key, family);
  return family;
}

/** The same as resolveFamily: the first loaded family of a stack, else Manrope. */
export const vendoredFamily = resolveFamily;

/**
 * The face resvg draws for (family, weight, style): the closest weight in the
 * family, italic when asked and the family has one (resvg synthesises nothing),
 * else upright.
 */
function faceFor(weight, family, italic = false) {
  const resolved = resolveFamily(family || DEFAULT_FAMILY).toLowerCase();
  const inFamily = faces().filter((face) => face.family.toLowerCase() === resolved);
  let pool = italic ? inFamily.filter((face) => face.italic) : [];
  if (!pool.length) pool = inFamily.filter((face) => !face.italic);
  if (!pool.length) pool = faces().filter((face) => face.family.toLowerCase() === DEFAULT_FAMILY.toLowerCase() && !face.italic);
  if (!pool.length) return null;
  return pool.reduce((best, face) => (Math.abs(face.weight - weight) < Math.abs(best.weight - weight) ? face : best), pool[0]);
}

function metricsFor(weight, family, italic = false) {
  const face = faceFor(weight, family, italic);
  if (!face) return null;
  if (face.metrics === null) {
    try {
      face.metrics = readMetrics(readFileSync(face.file));
    } catch {
      face.metrics = false;
    }
  }
  return face.metrics || null;
}

/** Capital height in em of the face drawn for (family, weight): for centring caps on a bar or a chip. */
export function capHeight(family = DEFAULT_FAMILY, weight = 400) {
  return metricsFor(weight, family)?.capHeight || 0.7;
}

// ZWJ, the word joiner and the text/emoji variation selectors.
const INVISIBLE_JOINERS = new Set([0x200d, 0x2060, 0xfe0e, 0xfe0f]);

/**
 * The text as the brand's fonts can draw it. resvg loads no system fonts, and
 * when the family a run names lacks one glyph it sets the WHOLE run in a
 * fallback family: one "₦" would pull a Manrope headline into Roboto. So a
 * character stays only if every family given has a glyph for it. `families`
 * is one CSS-style stack or a list of them (a desk's roles: render.js
 * brandFamilies). Anything else (emoji, symbols one face lacks, CJK) is
 * dropped, with the joiners and variation selectors around it. The fonts' own
 * cmaps decide, not a list. Without the fonts, text is unchanged.
 */
export function renderableText(text, families = DEFAULT_FAMILY) {
  const str = String(text ?? "");
  const stacks = (Array.isArray(families) ? families : [families]).filter(Boolean);
  const resolved = [...new Set((stacks.length ? stacks : [DEFAULT_FAMILY]).map((stack) => resolveFamily(stack)))];
  const fonts = resolved.map((family) => metricsFor(400, family)).filter(Boolean);
  if (!fonts.length) return str;
  let out = "";
  let dropped = false;
  for (const char of str) {
    const code = char.codePointAt(0);
    // Joiners and emoji variation selectors draw nothing on their own. Some
    // fonts map them (Roboto has a ZWJ glyph), which would strand them
    // between the emoji they joined, so they always go.
    if (INVISIBLE_JOINERS.has(code)) dropped = true;
    else if (/\s/.test(char) || (code <= 0xffff && fonts.every((metrics) => metrics.glyphId(code) !== 0))) out += char;
    else dropped = true;
  }
  if (!dropped) return str;
  return out.replace(/[ \t\u00a0]{2,}/g, " ").replace(/ ([,.!?;:)])/g, "$1").trim();
}

/**
 * The font files a desk's graphics may load: its own families plus the
 * default (the rasterizer's last resort). Fewer files to parse per render,
 * and no family the desk did not choose can stand in for a missing glyph.
 */
export function fontFilesFor(families = []) {
  const wanted = new Set([DEFAULT_FAMILY, ...families.map((stack) => resolveFamily(stack))].map((name) => name.toLowerCase()));
  return faces().filter((face) => wanted.has(face.family.toLowerCase())).map((face) => face.file);
}

/** Width in px of `text` at `size`px in `family` at `weight` (italic if asked), plus letter-spacing per glyph. */
export function measureText(text, { size, weight = 400, letterSpacing = 0, family = DEFAULT_FAMILY, italic = false } = {}) {
  const str = String(text || "");
  const metrics = metricsFor(weight, family, italic);
  let em = 0;
  for (const char of str) {
    const code = char.codePointAt(0);
    // Without the font (should not happen) assume a wide average so text still fits.
    em += metrics && code <= 0xffff ? metrics.advance(code) || 0.6 : 0.6;
  }
  return em * size + Math.max(0, [...str].length - 1) * letterSpacing;
}

/**
 * Greedy word wrap against real advance widths. Returns { lines, overflow }:
 * overflow is true when the text needed more than maxLines (the last line is
 * then ellipsized).
 */
export function wrapText(text, { width, size, weight = 400, letterSpacing = 0, maxLines = 99, family = DEFAULT_FAMILY, italic = false }) {
  const words = String(text || "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const fits = (candidate) => measureText(candidate, { size, weight, letterSpacing, family, italic }) <= width;
  const lines = [];
  let current = "";
  let overflow = false;
  for (let i = 0; i < words.length; i += 1) {
    let word = words[i];
    // A single word wider than the line is hard-broken.
    while (!fits(word) && word.length > 1) {
      let cut = word.length - 1;
      while (cut > 1 && !fits(`${word.slice(0, cut)}-`)) cut -= 1;
      if (current) {
        lines.push(current);
        current = "";
      }
      lines.push(`${word.slice(0, cut)}-`);
      word = word.slice(cut);
    }
    const candidate = current ? `${current} ${word}` : word;
    if (fits(candidate)) current = candidate;
    else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  if (lines.length > maxLines) {
    overflow = true;
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last && !fits(`${last}…`)) last = last.replace(/\s*\S+$/, "");
    kept[maxLines - 1] = `${last || kept[maxLines - 1]}…`;
    return { lines: kept, overflow };
  }
  return { lines, overflow };
}

/**
 * The largest size from `sizes` (descending) at which the text fits in
 * maxLines without ellipsis; the smallest size (ellipsized) otherwise.
 */
export function fitText(text, { width, sizes, weight = 800, maxLines, letterSpacingEm = 0, family = DEFAULT_FAMILY, italic = false }) {
  for (const size of sizes) {
    const result = wrapText(text, { width, size, weight, letterSpacing: letterSpacingEm * size, maxLines, family, italic });
    if (!result.overflow) return { ...result, size };
  }
  const size = sizes[sizes.length - 1];
  return { ...wrapText(text, { width, size, weight, letterSpacing: letterSpacingEm * size, maxLines, family, italic }), size };
}
