// Culture Engine — the fonts graphics are drawn and measured with.
//
// Every family is vendored in its own folder under assets/fonts (SIL OFL,
// licence beside the files). Manrope is the default; a desk's profile can name
// another vendored family for its headings, labels or body. The rasterizer
// loads ONLY these files: system fonts are never scanned (slow, and a silent
// Arial fallback is how a brand drifts unnoticed). The same files give the
// layout engine real advance widths, so headlines wrap and shrink-to-fit
// against the glyphs that will actually be drawn. Families, weights and
// italics are read from each file's own tables, so no family is named in code
// but the default. A desk's graphics load only its own families plus the
// default (fontFilesFor), and its copy is cleaned to the glyphs every one of
// those families can draw (renderableText): resvg sets a WHOLE text run in a
// fallback family when the named one lacks a single glyph.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { APP_ROOT } from "./paths.js";

export const DEFAULT_FAMILY = "Manrope";

/** The folder holding one folder per vendored family. */
export function fontRoot() {
  return process.env.CULTURE_FONT_DIR || path.join(APP_ROOT, "assets", "fonts");
}

const ttfIn = (dir) => {
  try {
    return readdirSync(dir)
      .filter((name) => name.toLowerCase().endsWith(".ttf"))
      .sort()
      .map((name) => path.join(dir, name));
  } catch {
    return [];
  }
};

/** Every vendored font file: those in the root and one folder down. */
export function cultureFontFiles() {
  const root = fontRoot();
  let dirs = [];
  try {
    dirs = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  } catch {
    return [];
  }
  return [...ttfIn(root), ...dirs.flatMap((d) => ttfIn(path.join(root, d)))];
}

// ---------------------------------------------------------------------------
// Minimal TrueType reader: unitsPerEm, cmap (format 4, the BMP) and hmtx.
// Enough for advance widths; kerning is ignored (a ~1-2% overestimate is safe).
// ---------------------------------------------------------------------------

function readMetrics(buffer) {
  const numTables = buffer.readUInt16BE(4);
  const tables = {};
  for (let i = 0; i < numTables; i += 1) {
    const rec = 12 + i * 16;
    tables[buffer.toString("ascii", rec, rec + 4)] = { offset: buffer.readUInt32BE(rec + 8), length: buffer.readUInt32BE(rec + 12) };
  }
  for (const required of ["head", "hhea", "hmtx", "cmap"]) if (!tables[required]) throw new Error(`Font is missing the ${required} table.`);
  const { family, weight, italic } = readName(buffer, tables);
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
  return { unitsPerEm, advance, glyphId, family, weight, italic };
}

/**
 * The family, weight and style a font file declares: the typographic family
 * (name ID 16) when present, else the legacy family (ID 1); OS/2
 * usWeightClass; and italic from OS/2 fsSelection (else head macStyle).
 * resvg matches font-family against the same names.
 */
function readName(buffer, tables) {
  let family = "";
  if (tables.name) {
    const base = tables.name.offset;
    const count = buffer.readUInt16BE(base + 2);
    const strings = base + buffer.readUInt16BE(base + 4);
    const found = {};
    for (let i = 0; i < count; i += 1) {
      const rec = base + 6 + i * 12;
      const platform = buffer.readUInt16BE(rec);
      const nameId = buffer.readUInt16BE(rec + 6);
      if (platform !== 3 || (nameId !== 1 && nameId !== 16)) continue;
      const len = buffer.readUInt16BE(rec + 8);
      const at = strings + buffer.readUInt16BE(rec + 10);
      let text = "";
      for (let k = 0; k + 1 < len; k += 2) text += String.fromCharCode(buffer.readUInt16BE(at + k));
      found[nameId] = text;
    }
    family = found[16] || found[1] || "";
  }
  const os2 = tables["OS/2"];
  const weight = os2 ? buffer.readUInt16BE(os2.offset + 4) : 400;
  const italic = os2 ? (buffer.readUInt16BE(os2.offset + 62) & 1) === 1 : (buffer.readUInt16BE(tables.head.offset + 44) & 2) === 2;
  return { family, weight, italic };
}

// family (lower case) -> [{ file, weight, italic, metrics }], read once per
// font root (tests may point CULTURE_FONT_DIR elsewhere).
let registry = null;
let registryRoot = null;
function fontRegistry() {
  if (registry && registryRoot === fontRoot()) return registry;
  registryRoot = fontRoot();
  registry = new Map();
  for (const file of cultureFontFiles()) {
    try {
      const metrics = readMetrics(readFileSync(file));
      const key = metrics.family.toLowerCase();
      if (!key) continue;
      if (!registry.has(key)) registry.set(key, []);
      registry.get(key).push({ file, weight: metrics.weight, italic: metrics.italic, metrics });
    } catch {
      // An unreadable file is skipped: the family falls back to the default.
    }
  }
  return registry;
}

/** The vendored family names, as their files declare them. */
export function vendoredFamilies() {
  return [...fontRegistry().values()].map((cuts) => cuts[0].metrics.family).sort();
}

/** The first family of a CSS-style stack that is vendored, else the default. */
export function vendoredFamily(stack = DEFAULT_FAMILY) {
  const fonts = fontRegistry();
  for (const name of String(stack || "").split(",")) {
    const clean = name.trim().replace(/^["']|["']$/g, "");
    if (clean && fonts.has(clean.toLowerCase())) return fonts.get(clean.toLowerCase())[0].metrics.family;
  }
  return DEFAULT_FAMILY;
}

function metricsFor(weight, family = DEFAULT_FAMILY, italic = false) {
  const fonts = fontRegistry();
  const cuts = fonts.get(vendoredFamily(family).toLowerCase()) || fonts.get(DEFAULT_FAMILY.toLowerCase()) || [];
  // The requested style when the family has it (resvg synthesises nothing),
  // then the nearest weight.
  const styled = cuts.filter((cut) => cut.italic === Boolean(italic));
  let best = null;
  for (const cut of styled.length ? styled : cuts) if (!best || Math.abs(cut.weight - weight) < Math.abs(best.weight - weight)) best = cut;
  return best ? best.metrics : null;
}

// ZWJ, the word joiner and the text/emoji variation selectors.
const INVISIBLE_JOINERS = new Set([0x200d, 0x2060, 0xfe0e, 0xfe0f]);

/**
 * The text as a desk's own families can draw it. resvg loads no system fonts,
 * and when the family a run names lacks one glyph it sets the WHOLE run in a
 * fallback family: one "₦" would pull a Manrope headline into Roboto. So a
 * character stays only if every family in `families` (CSS-style stacks, as a
 * brand names them; Manrope by default) has a glyph for it. Anything else
 * (emoji, symbols one face lacks, CJK) is dropped, with the joiners and
 * variation selectors around it. The fonts' own cmaps decide, not a list.
 * Without the fonts, text is unchanged.
 */
export function renderableText(text, families = [DEFAULT_FAMILY]) {
  const str = String(text ?? "");
  const stacks = Array.isArray(families) && families.length ? families : [DEFAULT_FAMILY];
  const faces = [...new Set(stacks.map((stack) => vendoredFamily(stack)))].map((family) => metricsFor(400, family)).filter(Boolean);
  if (!faces.length) return str;
  let out = "";
  let dropped = false;
  for (const char of str) {
    const code = char.codePointAt(0);
    // Joiners and emoji variation selectors draw nothing on their own. Some
    // fonts map them (Roboto has a ZWJ glyph), which would strand them
    // between the emoji they joined, so they always go.
    if (INVISIBLE_JOINERS.has(code)) dropped = true;
    else if (/\s/.test(char) || (code <= 0xffff && faces.every((metrics) => metrics.glyphId(code) !== 0))) out += char;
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
  const wanted = new Set([DEFAULT_FAMILY, ...families.map((stack) => vendoredFamily(stack))].map((name) => name.toLowerCase()));
  const files = [];
  for (const [key, cuts] of fontRegistry()) if (wanted.has(key)) files.push(...cuts.map((cut) => cut.file));
  return files.sort();
}

/** Width in px of `text` at `size`px in `family` (a stack; Manrope by default) at `weight` (italic if asked), plus letter-spacing per glyph. */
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
