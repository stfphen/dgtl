// Culture Engine — the fonts graphics are drawn and measured with.
//
// Every family is vendored under assets/fonts/<family>/ (SIL OFL, licence
// beside the files): Manrope is the default, and a desk whose brand names
// another family (a serif headline face, say) gets it by dropping its static
// TTFs into a folder of their own. The rasterizer loads ONLY these files:
// system fonts are never scanned (slow, and a silent Arial fallback is how a
// brand drifts unnoticed). The same files give the layout engine real advance
// widths, so headlines wrap and shrink-to-fit against the glyphs that will
// actually be drawn, in the family that will actually draw them.
//
// Files are named like the vendored packages ship them:
//   <Prefix>_<weight><Style>[_Italic].ttf   e.g. Manrope_800ExtraBold.ttf
// The family a file belongs to is read from its own name table, so a brand's
// `fontHeading: "EB Garamond, Georgia, serif"` finds the EB Garamond folder
// without a lookup table here. A stack whose families are all missing falls
// back to the default family, as resvg will when it draws.

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { APP_ROOT } from "./paths.js";

export const DEFAULT_FONT_FAMILY = "Manrope";
const WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900];
const FILE = /_(\d00)[A-Za-z]*?(_Italic)?\.ttf$/i;

/** The folder holding one sub-folder per family. */
export function fontRoot() {
  return process.env.CULTURE_FONT_DIR || path.join(APP_ROOT, "assets", "fonts");
}

/** The default family's folder (kept for callers that only want Manrope). */
export function fontDir() {
  return path.join(fontRoot(), "manrope");
}

function familyDirs() {
  const root = fontRoot();
  try {
    return readdirSync(root)
      .filter((name) => !name.startsWith("."))
      .map((name) => path.join(root, name))
      .filter((dir) => statSync(dir).isDirectory())
      .sort();
  } catch {
    return [];
  }
}

export function cultureFontFiles() {
  return familyDirs().flatMap((dir) => {
    try {
      return readdirSync(dir)
        .filter((name) => name.toLowerCase().endsWith(".ttf"))
        .sort()
        .map((name) => path.join(dir, name));
    } catch {
      return [];
    }
  });
}

// ---------------------------------------------------------------------------
// Minimal TrueType reader: unitsPerEm, cmap (format 4, the BMP), hmtx and the
// family name. Enough for advance widths; kerning is ignored (a ~1-2%
// overestimate is safe).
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

/** The typographic family (name ID 16) or, without one, the legacy family (ID 1). */
export function readFamilyName(buffer) {
  const tables = tableDirectory(buffer);
  if (!tables.name) return null;
  const base = tables.name.offset;
  const count = buffer.readUInt16BE(base + 2);
  const strings = base + buffer.readUInt16BE(base + 4);
  const found = {};
  for (let i = 0; i < count; i += 1) {
    const rec = base + 6 + i * 12;
    const platform = buffer.readUInt16BE(rec);
    const nameId = buffer.readUInt16BE(rec + 6);
    if (platform !== 3 || (nameId !== 1 && nameId !== 16)) continue;
    const length = buffer.readUInt16BE(rec + 8);
    const offset = buffer.readUInt16BE(rec + 10);
    const raw = buffer.subarray(strings + offset, strings + offset + length);
    let text = "";
    for (let j = 0; j + 1 < raw.length; j += 2) text += String.fromCharCode(raw.readUInt16BE(j));
    found[nameId] = text;
  }
  return found[16] || found[1] || null;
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
  return { unitsPerEm, advance, glyphId };
}

// ---------------------------------------------------------------------------
// The catalogue: family name (lower-case) -> its faces, by weight and style.
// Built once per font root; metrics are parsed lazily per face.
// ---------------------------------------------------------------------------

let catalogue = null;

function buildCatalogue() {
  const families = new Map();
  for (const file of cultureFontFiles()) {
    const match = FILE.exec(path.basename(file));
    if (!match) continue;
    let family = null;
    try {
      family = readFamilyName(readFileSync(file));
    } catch {
      family = null;
    }
    if (!family) continue;
    const key = family.toLowerCase();
    if (!families.has(key)) families.set(key, { name: family, faces: [] });
    families.get(key).faces.push({ file, weight: Number(match[1]), italic: Boolean(match[2]), metrics: undefined });
  }
  return { root: fontRoot(), families };
}

function currentCatalogue() {
  if (!catalogue || catalogue.root !== fontRoot()) catalogue = buildCatalogue();
  return catalogue;
}

/** For tests that swap CULTURE_FONT_DIR. */
export function __resetFontCacheForTests() {
  catalogue = null;
}

/** The vendored family names, as their files declare them. */
export function vendoredFamilies() {
  return [...currentCatalogue().families.values()].map((f) => f.name).sort();
}

const unquote = (name) => name.trim().replace(/^["']|["']$/g, "").trim();

/** The first family in a CSS-style stack that is vendored; the default family otherwise. */
export function resolveFamily(stack) {
  const { families } = currentCatalogue();
  for (const name of String(stack || "").split(",").map(unquote).filter(Boolean)) {
    if (families.has(name.toLowerCase())) return families.get(name.toLowerCase()).name;
  }
  return families.get(DEFAULT_FONT_FAMILY.toLowerCase())?.name || DEFAULT_FONT_FAMILY;
}

function metricsFor(weight = 400, { family = DEFAULT_FONT_FAMILY, italic = false } = {}) {
  const { families } = currentCatalogue();
  const entry = families.get(resolveFamily(family).toLowerCase());
  if (!entry || !entry.faces.length) return null;
  // The requested style if the family has it (resvg synthesises nothing), then the nearest weight.
  const styled = entry.faces.filter((f) => f.italic === Boolean(italic));
  const pool = styled.length ? styled : entry.faces;
  const target = WEIGHTS.includes(Number(weight)) ? Number(weight) : 400;
  const face = pool.reduce((best, f) => (Math.abs(f.weight - target) < Math.abs(best.weight - target) ? f : best), pool[0]);
  if (face.metrics === undefined) {
    try {
      face.metrics = readMetrics(readFileSync(face.file));
    } catch {
      face.metrics = null;
    }
  }
  return face.metrics;
}

// ZWJ, the word joiner and the text/emoji variation selectors.
const INVISIBLE_JOINERS = new Set([0x200d, 0x2060, 0xfe0e, 0xfe0f]);

/**
 * The text as a desk's own families can draw it. resvg loads no system fonts,
 * and when the family a run names lacks one glyph it sets the WHOLE run in a
 * fallback family: one "₦" would pull a Manrope headline into Roboto. So a
 * character stays only if every family in `families` (CSS-style stacks, as a
 * brand names them) has a glyph for it; anything else (emoji, symbols one
 * face lacks, CJK) is dropped, with the joiners and variation selectors
 * around it. The fonts' own cmaps decide, not a list. Without the font, text
 * is unchanged.
 */
export function renderableText(text, families = [DEFAULT_FONT_FAMILY]) {
  const str = String(text ?? "");
  const stacks = Array.isArray(families) && families.length ? families : [DEFAULT_FONT_FAMILY];
  const faces = [...new Set(stacks.map(resolveFamily))].map((family) => metricsFor(400, { family })).filter(Boolean);
  if (!faces.length) return str;
  let out = "";
  let dropped = false;
  for (const char of str) {
    const code = char.codePointAt(0);
    // Joiners and emoji variation selectors draw nothing on their own. Some
    // fonts map them (Roboto has a ZWJ glyph), which would strand them
    // between the emoji they joined, so they always go.
    if (INVISIBLE_JOINERS.has(code)) dropped = true;
    else if (/\s/.test(char) || (code <= 0xffff && faces.every((m) => m.glyphId(code) !== 0))) out += char;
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
  const wanted = new Set([DEFAULT_FONT_FAMILY, ...families.map(resolveFamily)].map((name) => name.toLowerCase()));
  const files = [];
  for (const [key, entry] of currentCatalogue().families) if (wanted.has(key)) files.push(...entry.faces.map((f) => f.file));
  return files.sort();
}

/** Width in px of `text` at `size`px in `family` (a stack is fine) and `weight`, plus letter-spacing per glyph. */
export function measureText(text, { size, weight = 400, letterSpacing = 0, family = DEFAULT_FONT_FAMILY, italic = false } = {}) {
  const str = String(text || "");
  const metrics = metricsFor(weight, { family, italic });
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
export function wrapText(text, { width, size, weight = 400, letterSpacing = 0, maxLines = 99, family = DEFAULT_FONT_FAMILY, italic = false }) {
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
export function fitText(text, { width, sizes, weight = 800, maxLines, letterSpacingEm = 0, family = DEFAULT_FONT_FAMILY, italic = false }) {
  for (const size of sizes) {
    const result = wrapText(text, { width, size, weight, letterSpacing: letterSpacingEm * size, maxLines, family, italic });
    if (!result.overflow) return { ...result, size };
  }
  const size = sizes[sizes.length - 1];
  return { ...wrapText(text, { width, size, weight, letterSpacing: letterSpacingEm * size, maxLines, family, italic }), size };
}
