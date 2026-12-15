// Culture Engine — SVG helpers shared by the template packs.

import { readFileSync } from "node:fs";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { APP_ROOT, dataDir } from "../paths.js";

export const esc = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

export function shortDate(value) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

export const upper = (value) => String(value || "").toUpperCase();

/** <text> lines; the last word of the last line can be tinted (the accent moment). */
export function textLines(lines, { x, y, lineHeight, size, weight, fill, letterSpacing = 0, family, accent = null, anchor = "start" }) {
  const spans = lines
    .map((line, i) => {
      const at = `x="${x}" y="${(y + i * lineHeight).toFixed(1)}"`;
      if (accent && i === lines.length - 1) {
        const match = /^(.*\s)?(\S+)$/.exec(line);
        if (match) return `<tspan ${at}>${esc(match[1] || "")}<tspan fill="${accent}">${esc(match[2])}</tspan></tspan>`;
      }
      return `<tspan ${at}>${esc(line)}</tspan>`;
    })
    .join("");
  return `<text xml:space="preserve" font-family="${esc(family)}" font-size="${size}" font-weight="${weight}" letter-spacing="${letterSpacing}" fill="${fill}" text-anchor="${anchor}">${spans}</text>`;
}

// ---------------------------------------------------------------------------
// Canvases. A pack's layouts are written once, for its own canvas. On a 9:16
// one (lib/sizes.js: story, reel) the ground fills the whole frame and the
// layout is set, whole, inside that size's safe zone: scaled down only when
// its box is wider or taller than the zone, never up, and centred in it. So a
// story or a reel is the feed graphic's own composition, clear of the app's
// interface, on a ground that reaches every edge.
//
// Every layout function already takes the brand first, so the canvas rides on
// it as brand.canvas (lib/render.js sets it). A pack reads it only through
// place().
// ---------------------------------------------------------------------------

/**
 * Where a pack's layout sits on the canvas being drawn.
 *   native  the pack's own { width, height }
 *   box     { left, top, right, bottom } on that canvas: everything a reader
 *           has to be able to see (type, marks, credits). This is what lands
 *           inside the safe zone. Ghost numerals and full-bleed bands are not
 *           in it: they may run under the interface.
 * Returns the canvas size, the layout's transform (open / close wrap it; both
 * are empty on the pack's own canvas, so a feed graphic draws exactly as it
 * always has), the canvas's edges in the layout's own coordinates (how far a
 * full-bleed piece must reach), and stop(), which turns a gradient stop
 * written as a fraction of the pack's canvas into a fraction of this one, so
 * a scrim stays under the type it was tuned for.
 */
export function place(brand, native, box) {
  const canvas = brand?.canvas;
  if (!canvas?.safe) {
    return { tall: false, width: native.width, height: native.height, scale: 1, x: 0, y: 0, left: 0, top: 0, right: native.width, bottom: native.height, open: "", close: "", stop: (offset) => offset };
  }
  const zone = { left: canvas.safe.left, top: canvas.safe.top, width: canvas.width - canvas.safe.left - canvas.safe.right, height: canvas.height - canvas.safe.top - canvas.safe.bottom };
  const boxW = box.right - box.left;
  const boxH = box.bottom - box.top;
  // Rounded down, so the transform written out never draws a hair past the zone.
  const scale = Math.floor(Math.min(1, zone.width / boxW, zone.height / boxH) * 10000) / 10000;
  const x = Number((zone.left + (zone.width - boxW * scale) / 2 - box.left * scale).toFixed(2));
  const y = Number((zone.top + (zone.height - boxH * scale) / 2 - box.top * scale).toFixed(2));
  return {
    tall: true,
    width: canvas.width,
    height: canvas.height,
    scale,
    x,
    y,
    left: -x / scale,
    top: -y / scale,
    right: (canvas.width - x) / scale,
    bottom: (canvas.height - y) / scale,
    open: `<g transform="translate(${x} ${y})${scale === 1 ? "" : ` scale(${scale})`}">`,
    close: "</g>",
    stop: (offset) => Number(((y + offset * native.height * scale) / canvas.height).toFixed(4))
  };
}

// ---------------------------------------------------------------------------
// Logos: a file under the app root (assets/brand/...) or an imported one under
// the data dir (data:/brands/...), embedded as a data URI. SVG logos are trimmed
// to their drawn bounds so a padded artboard does not shrink the mark.
// ---------------------------------------------------------------------------

const logoCache = new Map();

function publicRoot() {
  return process.env.CULTURE_PUBLIC_DIR || APP_ROOT;
}

/**
 * The file a logo path names, or null if it would leave its root.
 * "/assets/..." is under the app; "data:/brands/..." (an imported design
 * system's logo) is under the data dir's brands folder.
 */
export function logoFile(logoPath) {
  const imported = String(logoPath).startsWith("data:/");
  const root = path.resolve(imported ? path.join(dataDir(), "brands") : publicRoot());
  const relative = String(logoPath).replace(imported ? /^data:\/brands\// : /^\//, "");
  if (imported && !String(logoPath).startsWith("data:/brands/")) return null;
  const file = path.resolve(root, relative);
  return file.startsWith(root + path.sep) ? file : null;
}

export function loadLogo(logoPath) {
  if (!logoPath) return null;
  if (logoCache.has(logoPath)) return logoCache.get(logoPath);
  let result = null;
  try {
    const file = logoFile(logoPath);
    if (!file) throw new Error("Logo path escapes its root.");
    const buffer = readFileSync(file);
    if (logoPath.toLowerCase().endsWith(".svg")) {
      let svg = buffer.toString("utf8");
      const box = new Resvg(svg, { font: { loadSystemFonts: false } }).getBBox();
      if (box && box.width > 0 && box.height > 0) {
        const viewBox = `${box.x.toFixed(2)} ${box.y.toFixed(2)} ${box.width.toFixed(2)} ${box.height.toFixed(2)}`;
        svg = svg.replace(/<svg\b([^>]*)>/i, (open, attrs) => {
          const clean = attrs.replace(/\s(width|height|viewBox)="[^"]*"/gi, "");
          return `<svg${clean} viewBox="${viewBox}" width="${box.width.toFixed(2)}" height="${box.height.toFixed(2)}">`;
        });
        result = { href: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`, aspect: box.width / box.height };
      }
    } else if (logoPath.toLowerCase().endsWith(".png")) {
      // PNG IHDR: width at byte 16, height at byte 20.
      const width = buffer.readUInt32BE(16);
      const height = buffer.readUInt32BE(20);
      result = { href: `data:image/png;base64,${buffer.toString("base64")}`, aspect: width / height };
    }
  } catch {
    result = null;
  }
  logoCache.set(logoPath, result);
  return result;
}

export function __clearLogoCacheForTests() {
  logoCache.clear();
}

/**
 * A carousel slide for a pack with no layout of its own for slide kinds: a
 * quote slide still reads as a quotation, with its marks and its source, so a
 * source's words never pass for the desk's. Stat and beat slides read as
 * heading and body already.
 */
export function plainSlide(slide) {
  if (slide?.kind !== "quote" || !slide.heading) return slide;
  return { ...slide, heading: `“${slide.heading}”`, body: slide.body ? `— ${slide.body}` : "" };
}
