// Culture Engine — the neon-block template pack (1080 x 1350, 4:5 portrait).
// On a 9:16 canvas (story, reel) the ground fills the frame and these layouts
// sit inside its safe zone (common.js place()); the glows, a flood ground, its
// footer strip and the marquee band still reach every edge.
//
// A club-flyer system for a dark brand with one hot accent and a second colour
// it fades into:
//   - a dark ground lit by two soft glows, the accent from the top left and
//     the second accent from the bottom right (brand.vignette; off = flat)
//   - headlines in the display face, heavy and tight, closing on the accent:
//     the last sentence when the line has several ("Post it. Get paid."), else
//     its last word
//   - pills, never boxes: the series in a pill filled with the accent gradient,
//     Swipe and the closing action in pills too
//   - Flood: the ground turns to the accent itself, the type to the ink that
//     reads on it, and the logo stays on a dark strip along the bottom
//   - Marquee: a full-bleed band in the accent gradient, its line repeated
//     between four-point stars
//   - numbered slides carry their number large, in the gradient
// The gradient runs from colors.accent to colors.accent2; a desk that names no
// second accent gets a flat accent. Type roles are read as the other packs do:
// display (headlines, numerals, the band), body (reading copy), label (pills,
// meta, source and attribution lines). No photo layouts.

import { capHeight, DEFAULT_FAMILY, hasFamily, measureText, wrapText } from "../fonts.js";
import { DEFAULT_TYPE } from "../settings.js";
import { esc, loadLogo, place, plainSlide, upper } from "./common.js";

export const WIDTH = 1080;
export const HEIGHT = 1350;
const X = 80;
const RIGHT = WIDTH - 80;
const CONTENT_W = RIGHT - X;
const PILL_TOP = 76;
const PILL_H = 54;
const FOOTER_RULE = 1196;
const TOP_LIMIT = 210;
const BAND_CY = 258;
const BAND_H = 78;
// Everything a reader has to see: the pill row down to the footer mark. The
// glows, a flood ground, its strip and the marquee band are full-bleed.
export const CONTENT_BOX = { left: X, top: 72, right: RIGHT, bottom: 1296 };
const placement = (brand) => place(brand, { width: WIDTH, height: HEIGHT }, CONTENT_BOX);

export const PHOTO_TEMPLATES = [];

export const LAYOUTS = {
  neon_post: [
    { key: "standard", name: "Standard", photo: "none", description: "The headline low on the lit dark ground, closing on the accent." },
    { key: "flood", name: "Flood", photo: "none", description: "The accent as the ground, the type in the ink that reads on it, the logo on a dark strip." },
    { key: "marquee", name: "Marquee", photo: "none", description: "A full-bleed gradient band across the top, its line repeated between stars." }
  ],
  neon_quote: [
    { key: "standard", name: "Standard", photo: "none", description: "The line large on the dark ground, a gradient bar and its source under it." },
    { key: "flood", name: "Flood", photo: "none", description: "The line on the accent ground." }
  ]
};

export const TEMPLATES = [
  { key: "neon_post", name: "Post", assetType: "post", description: "Pill, heavy headline closing on the accent, context, source." },
  { key: "neon_quote", name: "Quote", assetType: "quote_card", description: "A verified line (gradient mark), a paraphrase (quiet mark) or a house line (accent close)." },
  { key: "neon_carousel", name: "Carousel", assetType: "carousel", description: "Marquee cover, slides numbered in the gradient, a flood closing slide with its action pill." }
];

export function templateKeyFor(assetType) {
  if (assetType === "quote_card") return "neon_quote";
  if (assetType === "carousel") return "neon_carousel";
  return "neon_post";
}

const fixed = (n) => Number(n).toFixed(1);
const typeOf = (brand) => brand.type || DEFAULT_TYPE;
const firstName = (stack) => String(stack || "").split(",")[0].trim().replace(/^["']|["']$/g, "");

/** The stack as drawn: the brand's families, then the default, so resvg and the measurer agree. */
function family(stack) {
  const value = String(stack || DEFAULT_FAMILY);
  return esc(value.toLowerCase().split(",").some((name) => name.trim().replace(/^["']|["']$/g, "") === DEFAULT_FAMILY.toLowerCase()) ? value : `${value}, ${DEFAULT_FAMILY}`);
}

const displayTrack = (brand) => {
  const d = typeOf(brand).display;
  return hasFamily(firstName(d.family)) ? d.tracking : -0.02;
};
const leading = (brand) => Math.min(1.15, Math.max(0.9, typeOf(brand).display.leading));
const cased = (role, value) => (role.case === "upper" ? upper(value) : String(value || ""));

/**
 * The colours one ground is drawn in. On the dark ground the close is the
 * accent; on a flood the ground is the accent, so the type is its ink and the
 * close turns to the brand's text colour.
 */
function tones(brand, flood) {
  const c = brand.colors;
  const accent2 = c.accent2 || c.accent;
  return flood
    ? { flood: true, ground: c.accent, text: c.onAccent, soft: c.onAccent, close: c.text, pill: c.background, pillText: c.text, line: c.onAccent, accent: c.accent, accent2 }
    : { flood: false, ground: c.background, text: c.text, soft: c.textMuted, close: c.accent, pill: "url(#neonFade)", pillText: c.onAccent, line: c.line, accent: c.accent, accent2 };
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

/** The gradient every pill, numeral and bar is filled with, left to right across the content. */
function defs(brand) {
  const c = brand.colors;
  return `<defs><linearGradient id="neonFade" gradientUnits="userSpaceOnUse" x1="${X}" y1="0" x2="${RIGHT}" y2="0"><stop offset="0" stop-color="${c.accent}"/><stop offset="1" stop-color="${c.accent2 || c.accent}"/></linearGradient></defs>`;
}

/** Two soft lights on the dark ground, drawn to the canvas itself. */
function glows(brand, p) {
  if (brand.vignette === false) return "";
  const c = brand.colors;
  const light = (id, color, cx, cy, r, opacity) =>
    `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${fixed(cx)}" cy="${fixed(cy)}" r="${fixed(r)}"><stop offset="0" stop-color="${color}" stop-opacity="${opacity}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`;
  return `<defs>${light("neonGlowA", c.accent, p.width * 0.04, p.height * 0.06, p.width * 0.82, 0.34)}${light("neonGlowB", c.accent2 || c.accent, p.width * 1.0, p.height * 0.94, p.width * 0.9, 0.3)}</defs>
  <rect width="${p.width}" height="${p.height}" fill="url(#neonGlowA)"/><rect width="${p.width}" height="${p.height}" fill="url(#neonGlowB)"/>`;
}

/** A four-point star centred on (cx, cy). */
function star(cx, cy, r, fill) {
  const k = r * 0.24;
  return `<path d="M${fixed(cx)} ${fixed(cy - r)} L${fixed(cx + k)} ${fixed(cy - k)} L${fixed(cx + r)} ${fixed(cy)} L${fixed(cx + k)} ${fixed(cy + k)} L${fixed(cx)} ${fixed(cy + r)} L${fixed(cx - k)} ${fixed(cy + k)} L${fixed(cx - r)} ${fixed(cy)} L${fixed(cx - k)} ${fixed(cy - k)} Z" fill="${fill}"/>`;
}

/** A pill with its label, in the label face. */
function pill(brand, label, { x = X, top, height = PILL_H, fill, stroke = "none", color, size = 22, padX = 26, alignRight = false }) {
  const l = typeOf(brand).label;
  const text = cased(l, label);
  const spacing = l.tracking * size;
  const width = measureText(text, { size, weight: l.weight, letterSpacing: spacing, family: l.family }) + padX * 2 - spacing;
  const left = alignRight ? x - width : x;
  const baseline = top + height / 2 + capHeight(l.family, l.weight) * size * 0.5;
  return {
    width,
    svg: `<rect x="${fixed(left)}" y="${fixed(top)}" width="${fixed(width)}" height="${height}" rx="${height / 2}" fill="${fill}"${stroke === "none" ? "" : ` stroke="${stroke}" stroke-width="2"`}/>
    <text xml:space="preserve" x="${fixed(left + padX)}" y="${fixed(baseline)}" font-family="${family(l.family)}" font-size="${size}" font-weight="${l.weight}" letter-spacing="${spacing.toFixed(2)}" fill="${color}">${esc(text)}</text>`
  };
}

/**
 * How many of the closing words take the accent: a short last sentence of
 * several ("Get paid."), else the last word. A long last sentence is a clause,
 * not a close: tinting it would turn most of the headline to the accent.
 */
function closingWords(value) {
  const sentences = String(value).trim().split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length < 2) return 1;
  const all = String(value).trim().split(/\s+/).length;
  const last = sentences[sentences.length - 1].split(/\s+/).length;
  return last <= 4 && last * 2 <= all ? last : 1;
}

function displayHeight(brand, cap, size, lines) {
  return cap * size + (lines - 1) * Math.round(size * leading(brand));
}

/** The largest size whose lines fit the width in maxLines and whose block fits maxHeight; else smaller and up to three lines deeper; else that, ellipsized. */
function layoutDisplay(brand, value, { width, sizes, maxLines, maxHeight = Infinity }) {
  const d = typeOf(brand).display;
  const track = displayTrack(brand);
  const cap = capHeight(d.family, d.weight);
  const wrap = (size, lines) => wrapText(value, { width, size, weight: d.weight, letterSpacing: track * size, maxLines: lines, family: d.family });
  // A word is never hard-broken while a smaller size would hold it whole.
  const longest = String(value).split(/\s+/).reduce((a, b) => (b.length > a.length ? b : a), "");
  const whole = (size) => measureText(longest, { size, weight: d.weight, letterSpacing: track * size, family: d.family }) <= width;
  for (const size of sizes) {
    if (!whole(size)) continue;
    const result = wrap(size, maxLines);
    if (!result.overflow && displayHeight(brand, cap, size, result.lines.length) <= maxHeight) return { ...result, size };
  }
  // A long headline is set small and deep before it is cut short.
  const least = sizes[sizes.length - 1];
  for (const size of [least, Math.round(least * 0.88), Math.round(least * 0.76)]) {
    if (!whole(size)) continue;
    const result = wrap(size, maxLines + 3);
    if (!result.overflow && displayHeight(brand, cap, size, result.lines.length) <= maxHeight) return { ...result, size };
  }
  const size = Math.round(least * 0.76);
  const room = Math.floor((maxHeight - cap * size) / Math.round(size * leading(brand))) + 1;
  return { ...wrap(size, Math.max(1, Math.min(maxLines + 3, Number.isFinite(room) ? room : maxLines + 3))), size };
}

/**
 * Display lines. `y` is the top of the first line's capitals. With `close`,
 * the closing words (closingWords) are drawn in that colour.
 */
function display(brand, text, { y, sizes, maxLines, maxHeight, width = CONTENT_W, fill, close = "" }) {
  const d = typeOf(brand).display;
  const track = displayTrack(brand);
  const value = cased(d, text);
  const fit = layoutDisplay(brand, value, { width, sizes, maxLines, maxHeight });
  const size = fit.size;
  const cap = capHeight(d.family, d.weight);
  const lineHeight = Math.round(size * leading(brand));
  const total = fit.lines.reduce((n, line) => n + line.split(" ").filter(Boolean).length, 0);
  const from = close ? total - Math.min(total, closingWords(value)) : total;
  let seen = 0;
  const spans = fit.lines
    .map((line, i) => {
      const words = line.split(" ").filter(Boolean);
      const cut = Math.max(0, Math.min(words.length, from - seen));
      seen += words.length;
      const at = `x="${X}" y="${fixed(y + cap * size + i * lineHeight)}"`;
      const plain = words.slice(0, cut).join(" ");
      const tinted = words.slice(cut).join(" ");
      if (!tinted) return `<tspan ${at}>${esc(plain)}</tspan>`;
      return `<tspan ${at}>${esc(plain ? `${plain} ` : "")}<tspan fill="${close}">${esc(tinted)}</tspan></tspan>`;
    })
    .join("");
  return {
    svg: `<text xml:space="preserve" font-family="${family(d.family)}" font-size="${size}" font-weight="${d.weight}" letter-spacing="${(track * size).toFixed(2)}" fill="${fill}">${spans}</text>`,
    height: displayHeight(brand, cap, size, fit.lines.length),
    size
  };
}

/** Body copy: the body face, left-aligned. */
function body(brand, text, { y, size = 36, lineHeight = 50, maxLines, fill }) {
  if (!text || maxLines < 1) return { svg: "", height: 0 };
  const b = typeOf(brand).body;
  const { lines } = wrapText(text, { width: CONTENT_W - 40, size, weight: b.weight, maxLines, family: b.family });
  const spans = lines.map((line, i) => `<tspan x="${X}" y="${fixed(y + size * 0.8 + i * lineHeight)}">${esc(line)}</tspan>`).join("");
  return { svg: `<text xml:space="preserve" font-family="${family(b.family)}" font-size="${size}" font-weight="${b.weight}" fill="${fill}">${spans}</text>`, height: lines.length * lineHeight };
}

/**
 * The marquee: a full-bleed band in the gradient, the line repeated between
 * four-point stars from one edge of the canvas to the other.
 */
function marquee(brand, line, { cy = BAND_CY, height = BAND_H } = {}) {
  const c = brand.colors;
  const d = typeOf(brand).display;
  const p = placement(brand);
  const from = Math.floor(p.left) - 2;
  const to = Math.ceil(p.right) + 2;
  const size = Math.round(height * 0.44);
  const track = displayTrack(brand) * size;
  // A line written in parts ("Discover / Create / Post") takes a star between each.
  const parts = upper(line || brand.name).split(/\s*[\/|·✦]\s*/).map((s) => s.trim()).filter(Boolean);
  const gap = 34;
  const r = size * 0.36;
  const baseline = cy + capHeight(d.family, d.weight) * size * 0.5;
  let svg = `<linearGradient id="neonBand" gradientUnits="userSpaceOnUse" x1="${from}" y1="0" x2="${to}" y2="0"><stop offset="0" stop-color="${c.accent}"/><stop offset="1" stop-color="${c.accent2 || c.accent}"/></linearGradient>
  <rect x="${from}" y="${fixed(cy - height / 2)}" width="${to - from}" height="${height}" fill="url(#neonBand)"/>`;
  // The first line starts on the content's left margin; the run then fills both ways.
  const widths = parts.map((text) => measureText(text, { size, weight: d.weight, letterSpacing: track, family: d.family }));
  const run = widths.reduce((sum, w) => sum + w + gap + 2 * r + gap, 0);
  if (!(run > 0)) return svg;
  for (let start = X - Math.ceil((X - from) / run) * run; start < to; start += run) {
    let x = start;
    parts.forEach((text, i) => {
      svg += `<text xml:space="preserve" x="${fixed(x)}" y="${fixed(baseline)}" font-family="${family(d.family)}" font-size="${size}" font-weight="${d.weight}" letter-spacing="${track.toFixed(2)}" fill="${c.onAccent}">${esc(text)}</text>${star(x + widths[i] + gap + r, cy, r, c.onAccent)}`;
      x += widths[i] + gap + 2 * r + gap;
    });
  }
  return svg;
}

function header(brand, t, kicker, meta) {
  const l = typeOf(brand).label;
  const tag = kicker ? pill(brand, kicker, { top: PILL_TOP, fill: t.pill, color: t.pillText }).svg : "";
  const size = 22;
  const metaText = meta
    ? `<text x="${RIGHT}" y="${fixed(PILL_TOP + PILL_H / 2 + capHeight(l.family, l.quiet) * size * 0.5)}" text-anchor="end" font-family="${family(l.family)}" font-size="${size}" font-weight="${l.quiet}" letter-spacing="${(l.tracking * size).toFixed(2)}" fill="${t.soft}">${esc(upper(meta))}</text>`
    : "";
  return `${tag}${metaText}`;
}

/** The logo (else the logo text in the display face) and the handle, under a hairline; on a flood, on a dark strip that runs off the frame. */
function footer(brand, t, p) {
  const c = brand.colors;
  const { display: d, label: l } = typeOf(brand);
  const logo = loadLogo(brand.logo);
  const mid = FOOTER_RULE + (CONTENT_BOX.bottom - FOOTER_RULE) / 2 + 4;
  let mark;
  if (logo) {
    const h = Math.min(64, Math.max(44, 240 / logo.aspect));
    mark = `<image href="${logo.href}" x="${X}" y="${fixed(mid - h / 2)}" width="${fixed(h * logo.aspect)}" height="${fixed(h)}" preserveAspectRatio="xMinYMid meet"/>`;
  } else {
    const size = 44;
    mark = `<text x="${X}" y="${fixed(mid + capHeight(d.family, d.weight) * size * 0.5)}" font-family="${family(d.family)}" font-size="${size}" font-weight="${d.weight}" letter-spacing="${(displayTrack(brand) * size).toFixed(2)}" fill="${c.text}">${esc(cased(d, brand.logoText))}</text>`;
  }
  const handle = brand.handle
    ? `<text x="${RIGHT}" y="${fixed(mid + capHeight(l.family, l.quiet) * 24 * 0.5)}" text-anchor="end" font-family="${family(l.family)}" font-size="24" font-weight="${l.quiet}" fill="${c.textMuted}">${esc(brand.handle)}</text>`
    : "";
  const base = t.flood
    ? `<rect x="${fixed(Math.floor(p.left) - 2)}" y="${FOOTER_RULE}" width="${fixed(Math.ceil(p.right) - Math.floor(p.left) + 4)}" height="${fixed(Math.ceil(p.bottom) - FOOTER_RULE + 2)}" fill="${c.background}"/>`
    : `<rect x="${X}" y="${FOOTER_RULE}" width="${CONTENT_W}" height="1" fill="${c.line}"/>`;
  return `${base}${mark}${handle}`;
}

/** Source credit and compliance line, stacked above the footer. Returns the SVG and the y content must stay above. */
function notes(brand, t, { source = "", disclaimer = "" } = {}) {
  const { body: b, label: l } = typeOf(brand);
  let y = FOOTER_RULE - 36;
  let svg = "";
  if (disclaimer) {
    svg += `<text x="${X}" y="${y}" font-family="${family(b.family)}" font-size="22" font-weight="${b.weight}" fill="${t.soft}">${esc(disclaimer)}</text>`;
    y -= 44;
  }
  if (source) {
    const line = `Source · ${source}`;
    svg += `<text x="${X}" y="${y}" font-family="${family(l.family)}" font-size="20" font-weight="${l.quiet}" letter-spacing="${(l.tracking * 20).toFixed(2)}" fill="${t.soft}">${esc(cased(l, line))}</text>`;
    y -= 32;
  }
  return { svg, top: y - 40 };
}

// The ground is drawn to the canvas; the layout goes inside the placement,
// which is the identity on this pack's own canvas.
function frame(brand, t, { kicker, meta }, inner) {
  const p = placement(brand);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${p.width}" height="${p.height}" viewBox="0 0 ${p.width} ${p.height}">
  <rect width="${p.width}" height="${p.height}" fill="${t.ground}"/>
  ${t.flood ? "" : glows(brand, p)}
  ${p.open}
  ${defs(brand)}
  ${inner}
  ${header(brand, t, kicker, meta)}
  ${footer(brand, t, p)}
  ${p.close}
</svg>`;
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

/** Post: the headline sits low, closing on the accent, its context under it. */
export function renderPost(brand, f) {
  const flood = f.layout === "flood";
  const band = f.layout === "marquee";
  const t = tones(brand, flood);
  const note = notes(brand, t, { source: f.source, disclaimer: f.disclaimer });
  const ceiling = band ? BAND_CY + BAND_H / 2 + 70 : TOP_LIMIT;
  const sizes = [132, 120, 108, 98, 88, 80, 72, 64, 58];
  const gap = 40;
  const readRoom = f.body ? gap + 2 * 50 : 0;
  const opts = { sizes, maxLines: 5, maxHeight: note.top - ceiling - readRoom, fill: t.text, close: t.close };
  const head = display(brand, f.headline, { ...opts, y: 0 });
  const maxBodyLines = Math.max(0, Math.min(5, Math.floor((note.top - ceiling - head.height - gap) / 50)));
  const text = body(brand, f.body, { y: 0, maxLines: maxBodyLines, fill: t.soft });
  const block = head.height + (text.height ? gap + text.height : 0);
  const top = Math.max(ceiling, note.top - block);
  const placed = display(brand, f.headline, { ...opts, y: top });
  const placedBody = body(brand, f.body, { y: top + placed.height + gap, maxLines: maxBodyLines, fill: t.soft });
  return frame(brand, t, { kicker: f.kicker, meta: f.date }, `${band ? marquee(brand, brand.band || f.kicker || brand.name) : ""}${placed.svg}${placedBody.svg}${note.svg}`);
}

/**
 * Quote card. A direct quote (verified verbatim against the source) gets its
 * opening mark in the gradient; a paraphrase gets a quiet mark and says so; a
 * house line has no marks and closes on the accent.
 */
export function renderQuote(brand, f) {
  const t = tones(brand, f.layout === "flood");
  const kind = ["direct", "paraphrase", "house_line"].includes(f.quoteKind) ? f.quoteKind : "house_line";
  // The attribution already names the source: don't credit it twice.
  const credited = f.source && String(f.attribution || "").toLowerCase().includes(String(f.source).toLowerCase());
  const note = notes(brand, t, { source: credited ? "" : f.source, disclaimer: f.disclaimer });
  const d = typeOf(brand).display;
  const l = typeOf(brand).label;
  const sizes = [116, 104, 94, 84, 76, 68, 60, 54];
  let inner = "";
  let top = TOP_LIMIT + 30;
  if (kind !== "house_line") {
    const markSize = 280;
    const baseline = TOP_LIMIT + capHeight(d.family, d.weight) * markSize;
    const markFill = kind === "direct" ? (t.flood ? t.close : "url(#neonFade)") : t.line;
    inner += `<text x="${X - 8}" y="${fixed(baseline)}" font-family="${family(d.family)}" font-size="${markSize}" font-weight="${d.weight}" fill="${markFill}">“</text>`;
    top = TOP_LIMIT + 200;
  }
  const label = kind === "paraphrase" ? `Paraphrasing ${f.attribution}` : f.attribution;
  const under = 44 + 12 + (label ? 60 : 0);
  const room = note.top - top - under;
  const opts = { sizes, maxLines: 7, maxHeight: room, fill: t.text, close: kind === "house_line" ? t.close : "" };
  const measured = display(brand, f.quote, { ...opts, y: 0 });
  // A short line sits in the optical middle of the space; a long one fills it.
  top = Math.max(top, Math.round(top + (room - measured.height) * 0.42));
  const quote = display(brand, f.quote, { ...opts, y: top });
  const barY = top + quote.height + 44;
  inner += `${quote.svg}<rect x="${X}" y="${fixed(barY)}" width="132" height="12" rx="6" fill="${t.flood ? t.pill : "url(#neonFade)"}"/>`;
  if (label) {
    const line = `— ${label}`;
    inner += `<text x="${X}" y="${fixed(barY + 12 + 48)}" font-family="${family(l.family)}" font-size="24" font-weight="${l.weight}" letter-spacing="${(l.tracking * 24).toFixed(2)}" fill="${t.soft}">${esc(cased(l, line))}</text>`;
  }
  return frame(brand, t, { kicker: f.kicker, meta: f.date }, `${inner}${note.svg}`);
}

/** Carousel: returns an array of slide SVGs (marquee cover, numbered slides, flood closing slide). */
export function renderCarousel(brand, f) {
  const c = brand.colors;
  const { body: b, display: d } = typeOf(brand);
  const slides = Array.isArray(f.slides) ? f.slides.slice(0, 6) : [];
  const total = slides.length + 2;
  const out = [];
  const counter = (n) => `${String(n).padStart(2, "0")} / ${String(total).padStart(2, "0")}`;
  const legal = { disclaimer: f.disclaimer };
  const dark = tones(brand, false);

  // Cover: the marquee across the top, the hook low, a Swipe pill under it.
  const coverNote = notes(brand, dark, { source: f.source, ...legal });
  const coverSizes = [144, 132, 120, 108, 96, 86, 76, 68];
  const ceiling = BAND_CY + BAND_H / 2 + 70;
  const swipeTop = coverNote.top - PILL_H;
  const coverRoom = swipeTop - 48 - ceiling;
  const coverOpts = { sizes: coverSizes, maxLines: 5, maxHeight: coverRoom, fill: dark.text, close: dark.close };
  const measured = display(brand, f.coverHook, { ...coverOpts, y: 0 });
  const cover = display(brand, f.coverHook, { ...coverOpts, y: Math.max(ceiling, swipeTop - 48 - measured.height) });
  const swipe = pill(brand, "Swipe →", { top: swipeTop, fill: "none", stroke: c.text, color: c.text });
  out.push(frame(brand, dark, { kicker: f.kicker, meta: counter(1) }, `${marquee(brand, brand.band || f.kicker || brand.name)}${cover.svg}${swipe.svg}${coverNote.svg}`));

  // Value slides: the number, large and in the gradient, then the heading and its body.
  const slideNote = notes(brand, dark, legal);
  const numeralSize = 230;
  const numeralCap = capHeight(d.family, d.weight) * numeralSize;
  slides.map(plainSlide).forEach((slide, i) => {
    const headingSizes = [100, 92, 84, 76, 68, 60, 54];
    // The number holds the top; the heading and its body sit low, like a post's.
    const ceiling = TOP_LIMIT + numeralCap + 84;
    const bodyRoom = slide.body ? 40 + 2 * 54 : 0;
    const headOpts = { sizes: headingSizes, maxLines: 4, maxHeight: slideNote.top - ceiling - bodyRoom, fill: dark.text };
    const measuredHead = slide.heading ? display(brand, slide.heading, { ...headOpts, y: 0 }).height + 40 : 0;
    // A slide with no heading sets its body large, since it is all the slide says.
    const [size, lineHeight] = slide.heading ? [40, 54] : [54, 72];
    const maxLines = Math.max(1, Math.min(9, Math.floor((slideNote.top - ceiling - measuredHead) / lineHeight)));
    const bodyOpts = { size, lineHeight, maxLines, fill: slide.heading ? dark.soft : dark.text };
    const headingTop = Math.max(ceiling, slideNote.top - measuredHead - body(brand, slide.body, { ...bodyOpts, y: 0 }).height);
    const heading = display(brand, slide.heading, { ...headOpts, y: headingTop });
    const text = body(brand, slide.body, { ...bodyOpts, y: headingTop + measuredHead });
    const numeral = `<text x="${X - 6}" y="${fixed(TOP_LIMIT + numeralCap)}" font-family="${family(d.family)}" font-size="${numeralSize}" font-weight="${d.weight}" letter-spacing="${(displayTrack(brand) * numeralSize).toFixed(2)}" fill="url(#neonFade)">${String(i + 1).padStart(2, "0")}</text>`;
    out.push(frame(brand, dark, { kicker: f.kicker, meta: counter(i + 2) }, `${numeral}${slide.heading ? heading.svg : ""}${text.svg}${slideNote.svg}`));
  });

  // Closing slide: a flood, the line in its ink, the action in a dark pill.
  const flood = tones(brand, true);
  const ctaNote = notes(brand, flood, legal);
  const ctaText = f.cta || "Save this for later";
  const ctaSizes = [132, 120, 108, 96, 86, 76, 68];
  const action = brand.actionLabel || `→ ${brand.handle || brand.name}`;
  const ctaOpts = { sizes: ctaSizes, maxLines: 5, maxHeight: ctaNote.top - TOP_LIMIT - 70 - 76, fill: flood.text, close: flood.close };
  const ctaMeasured = display(brand, ctaText, { ...ctaOpts, y: 0 });
  const ctaTop = Math.max(TOP_LIMIT, Math.round(TOP_LIMIT + (ctaNote.top - TOP_LIMIT - ctaMeasured.height - 70 - 76) * 0.45));
  const cta = display(brand, ctaText, { ...ctaOpts, y: ctaTop });
  const go = pill(brand, action, { top: ctaTop + cta.height + 70, height: 76, fill: flood.pill, color: flood.pillText, size: 28, padX: 36 });
  out.push(frame(brand, flood, { kicker: f.kicker, meta: counter(total) }, `${cta.svg}${go.svg}${ctaNote.svg}`));
  return out;
}

export function render(templateKey, brand, fields) {
  if (templateKey === "neon_carousel") return renderCarousel(brand, fields);
  if (templateKey === "neon_quote") return [renderQuote(brand, fields)];
  return [renderPost(brand, fields)];
}
