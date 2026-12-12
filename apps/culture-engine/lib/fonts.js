// Culture Engine — the fonts graphics are drawn and measured with.
//
// Manrope is vendored in assets/fonts/manrope (SIL OFL, licence beside the
// files). The rasterizer loads ONLY these files: system fonts are never
// scanned (slow, and a silent Arial fallback is how a brand drifts unnoticed).
// The same files give the layout engine real advance widths, so headlines
// wrap and shrink-to-fit against the glyphs that will actually be drawn.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { APP_ROOT } from "./paths.js";

const WEIGHT_FILES = { 400: "Manrope_400Regular.ttf", 500: "Manrope_500Medium.ttf", 600: "Manrope_600SemiBold.ttf", 700: "Manrope_700Bold.ttf", 800: "Manrope_800ExtraBold.ttf" };

export function fontDir() {
  return process.env.CULTURE_FONT_DIR || path.join(APP_ROOT, "assets", "fonts", "manrope");
}

export function cultureFontFiles() {
  const dir = fontDir();
  try {
    return readdirSync(dir)
      .filter((name) => name.toLowerCase().endsWith(".ttf"))
      .sort()
      .map((name) => path.join(dir, name));
  } catch {
    return [];
  }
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

const metricsCache = new Map();

function metricsFor(weight) {
  const w = [400, 500, 600, 700, 800].reduce((best, candidate) => (Math.abs(candidate - weight) < Math.abs(best - weight) ? candidate : best), 800);
  if (!metricsCache.has(w)) {
    let metrics = null;
    try {
      metrics = readMetrics(readFileSync(path.join(fontDir(), WEIGHT_FILES[w])));
    } catch {
      metrics = null;
    }
    metricsCache.set(w, metrics);
  }
  return metricsCache.get(w);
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

/** Width in px of `text` at `size`px, Manrope `weight`, plus letter-spacing per glyph. */
export function measureText(text, { size, weight = 400, letterSpacing = 0 } = {}) {
  const str = String(text || "");
  const metrics = metricsFor(weight);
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
export function wrapText(text, { width, size, weight = 400, letterSpacing = 0, maxLines = 99 }) {
  const words = String(text || "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const fits = (candidate) => measureText(candidate, { size, weight, letterSpacing }) <= width;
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
export function fitText(text, { width, sizes, weight = 800, maxLines, letterSpacingEm = 0 }) {
  for (const size of sizes) {
    const result = wrapText(text, { width, size, weight, letterSpacing: letterSpacingEm * size, maxLines });
    if (!result.overflow) return { ...result, size };
  }
  const size = sizes[sizes.length - 1];
  return { ...wrapText(text, { width, size, weight, letterSpacing: letterSpacingEm * size, maxLines }), size };
}
