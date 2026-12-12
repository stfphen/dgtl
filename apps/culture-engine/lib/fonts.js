// Culture Engine — the fonts graphics are drawn and measured with.
//
// Every family lives in its own folder under assets/fonts (SIL OFL, licence
// beside the files). Manrope is the house fallback and must be there; a desk
// may name others for its graphics (a display face, a mono for data) and they
// are used once their files are vendored. The rasterizer loads ONLY these
// files: system fonts are never scanned (slow, and a silent Arial fallback is
// how a brand drifts unnoticed). The same files give the layout engine real
// advance widths, so headlines wrap and shrink-to-fit against the glyphs that
// will actually be drawn, in whichever family a stack resolves to.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { APP_ROOT } from "./paths.js";

export const FALLBACK_FAMILY = "Manrope";

const FONT_FILE = /\.(ttf|otf)$/i;

export function fontRoot() {
  return path.join(APP_ROOT, "assets", "fonts");
}

/** The fallback family's folder. */
export function fontDir() {
  return process.env.CULTURE_FONT_DIR || path.join(fontRoot(), "manrope");
}

function fontFilesIn(dir) {
  try {
    return readdirSync(dir)
      .filter((name) => FONT_FILE.test(name))
      .sort()
      .map((name) => path.join(dir, name));
  } catch {
    return [];
  }
}

/**
 * Every vendored font file, the fallback's first. Without the fallback there is
 * nothing to fall back to, so the list is empty and rendering refuses to run.
 */
export function cultureFontFiles() {
  const fallback = fontFilesIn(fontDir());
  if (!fallback.length) return [];
  const others = [];
  try {
    for (const entry of readdirSync(fontRoot(), { withFileTypes: true })) {
      const dir = path.join(fontRoot(), entry.name);
      if (!entry.isDirectory() || path.resolve(dir) === path.resolve(fontDir())) continue;
      others.push(...fontFilesIn(dir));
    }
  } catch {
    // No root beyond the fallback's folder: the fallback alone.
  }
  return [...fallback, ...others];
}

// ---------------------------------------------------------------------------
// Minimal TrueType reader: unitsPerEm, cmap (format 4, the BMP) and hmtx for
// advance widths (kerning is ignored: a ~1-2% overestimate is safe), plus the
// name and OS/2 tables for family, weight and cap height.
// ---------------------------------------------------------------------------

function readTables(buffer) {
  const numTables = buffer.readUInt16BE(4);
  const tables = {};
  for (let i = 0; i < numTables; i += 1) {
    const rec = 12 + i * 16;
    tables[buffer.toString("ascii", rec, rec + 4)] = { offset: buffer.readUInt32BE(rec + 8), length: buffer.readUInt32BE(rec + 12) };
  }
  return tables;
}

// The typographic family (name 16) when the font has one, else the family (name 1).
function readFamilyName(buffer, tables) {
  if (!tables.name) return "";
  const base = tables.name.offset;
  const count = buffer.readUInt16BE(base + 2);
  const strings = base + buffer.readUInt16BE(base + 4);
  for (const wanted of [16, 1]) {
    let found = "";
    for (let i = 0; i < count; i += 1) {
      const rec = base + 6 + i * 12;
      if (buffer.readUInt16BE(rec + 6) !== wanted) continue;
      const platform = buffer.readUInt16BE(rec);
      const bytes = buffer.subarray(strings + buffer.readUInt16BE(rec + 10), strings + buffer.readUInt16BE(rec + 10) + buffer.readUInt16BE(rec + 8));
      if (platform === 0 || platform === 3) {
        let text = "";
        for (let j = 0; j + 1 < bytes.length; j += 2) text += String.fromCharCode(bytes.readUInt16BE(j));
        if (platform === 3 && buffer.readUInt16BE(rec + 4) === 0x409) return text.trim();
        found = found || text.trim();
      } else if (platform === 1) found = found || bytes.toString("latin1").trim();
    }
    if (found) return found;
  }
  return "";
}

/** Family, weight and style of one font file. */
export function readFontInfo(buffer) {
  const tables = readTables(buffer);
  const os2 = tables["OS/2"];
  return {
    family: readFamilyName(buffer, tables),
    weight: os2 ? buffer.readUInt16BE(os2.offset + 4) : 400,
    italic: os2 ? (buffer.readUInt16BE(os2.offset + 62) & 1) === 1 : false
  };
}

function readMetrics(buffer) {
  const tables = readTables(buffer);
  for (const required of ["head", "hhea", "hmtx", "cmap"]) if (!tables[required]) throw new Error(`Font is missing the ${required} table.`);
  const unitsPerEm = buffer.readUInt16BE(tables.head.offset + 18);
  // OS/2 version 2+ records the cap height; older fonts get a typical 0.7 em.
  const os2 = tables["OS/2"];
  const capHeight = os2 && buffer.readUInt16BE(os2.offset) >= 2 && os2.length >= 90 ? buffer.readInt16BE(os2.offset + 88) / unitsPerEm : 0.7;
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
  return { unitsPerEm, advance, glyphId, capHeight };
}

// ---------------------------------------------------------------------------
// Families: which vendored files a font-family stack resolves to.
// ---------------------------------------------------------------------------

let familyCache = null;

/** family (lower case) -> [{ weight, file }], upright faces only. */
function familyIndex() {
  const key = `${fontRoot()}|${fontDir()}`;
  if (familyCache?.key === key) return familyCache.map;
  const map = new Map();
  for (const file of cultureFontFiles()) {
    try {
      const info = readFontInfo(readFileSync(file));
      if (!info.family || info.italic) continue;
      const family = info.family.toLowerCase();
      if (!map.has(family)) map.set(family, []);
      map.get(family).push({ weight: info.weight, file });
    } catch {
      // An unreadable file is skipped; the rasterizer decides for itself.
    }
  }
  familyCache = { key, map };
  return map;
}

/** The families in a CSS-style stack ("Anton, Impact, sans-serif"), unquoted. */
export function familyStack(stack) {
  return String(stack || "")
    .split(",")
    .map((name) => name.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
}

/** The first family in the stack that is vendored, else the fallback. */
export function resolveFamily(stack) {
  const index = familyIndex();
  return familyStack(stack).find((name) => index.has(name.toLowerCase())) || FALLBACK_FAMILY;
}

/** True when the stack's first family is vendored (not just the fallback). */
export function familyAvailable(stack) {
  const [first] = familyStack(stack);
  return Boolean(first) && familyIndex().has(first.toLowerCase());
}

/**
 * A font-family attribute for the rasterizer: the stack with the fallback
 * last, names with spaces quoted, so a face that is not vendored falls back to
 * Manrope instead of to nothing.
 */
export function svgFamily(stack) {
  const names = familyStack(stack);
  if (!names.some((name) => name.toLowerCase() === FALLBACK_FAMILY.toLowerCase())) names.push(FALLBACK_FAMILY);
  return names.map((name) => (/\s/.test(name) ? `'${name}'` : name)).join(", ");
}

const metricsCache = new Map();

function metricsFor(weight, stack = FALLBACK_FAMILY) {
  const index = familyIndex();
  const faces = index.get(resolveFamily(stack).toLowerCase()) || index.get(FALLBACK_FAMILY.toLowerCase()) || [];
  if (!faces.length) return null;
  // The nearest weight the family has (Anton has only 400; ask for 800, get 400).
  const face = faces.reduce((best, f) => (Math.abs(f.weight - weight) < Math.abs(best.weight - weight) ? f : best));
  if (!metricsCache.has(face.file)) {
    let metrics = null;
    try {
      metrics = readMetrics(readFileSync(face.file));
    } catch {
      metrics = null;
    }
    metricsCache.set(face.file, metrics);
  }
  return metricsCache.get(face.file);
}

/** Cap height in em of the face a stack resolves to (for highlight fields). */
export function capHeight(stack, weight = 400) {
  return metricsFor(weight, stack)?.capHeight || 0.7;
}

/**
 * The text as the vendored font can draw it. resvg loads no system fonts, so a
 * character Manrope has no glyph for (emoji, most symbols, CJK) would render as
 * a tofu box: drop it, with the joiners and variation selectors around it.
 * The font's own cmap decides, not a list. Without the font, text is unchanged.
 */
export function renderableText(text) {
  const str = String(text ?? "");
  const metrics = metricsFor(400);
  if (!metrics) return str;
  let out = "";
  let dropped = false;
  for (const char of str) {
    const code = char.codePointAt(0);
    if (/\s/.test(char) || (code <= 0xffff && metrics.glyphId(code) !== 0)) out += char;
    else dropped = true;
  }
  if (!dropped) return str;
  return out.replace(/[ \t\u00a0]{2,}/g, " ").replace(/ ([,.!?;:)])/g, "$1").trim();
}

/** Width in px of `text` at `size`px in `family` (a stack; Manrope by default) and `weight`, plus letter-spacing per glyph. */
export function measureText(text, { size, weight = 400, letterSpacing = 0, family = FALLBACK_FAMILY } = {}) {
  const str = String(text || "");
  const metrics = metricsFor(weight, family);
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
export function wrapText(text, { width, size, weight = 400, letterSpacing = 0, maxLines = 99, family = FALLBACK_FAMILY }) {
  const words = String(text || "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const fits = (candidate) => measureText(candidate, { size, weight, letterSpacing, family }) <= width;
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
export function fitText(text, { width, sizes, weight = 800, maxLines, letterSpacingEm = 0, family = FALLBACK_FAMILY }) {
  for (const size of sizes) {
    const result = wrapText(text, { width, size, weight, letterSpacing: letterSpacingEm * size, maxLines, family });
    if (!result.overflow) return { ...result, size };
  }
  const size = sizes[sizes.length - 1];
  return { ...wrapText(text, { width, size, weight, letterSpacing: letterSpacingEm * size, maxLines, family }), size };
}
