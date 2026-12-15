// Culture Engine — the slash-bar template pack (1080 x 1350, 4:5 portrait).
// On a 9:16 canvas (story, reel) the ground fills the frame and these layouts
// sit inside its safe zone (common.js place()); the slash bar and the waves
// still run off both edges.
//
// A loud sport-poster system for desks whose brand runs on one hard accent:
//   - a solid ground and square corners: no gradients, glows, shadows or
//     rounded rects anywhere
//   - headlines in the desk's display face, uppercase, slanted like an
//     italic (condensed display faces often have no italic cut, and a browser
//     slants them the same way)
//   - exactly ONE accent moment per graphic: the highlight field behind the
//     last words of the headline, the slash bar (a full-bleed band tilted -4
//     degrees, carrying the desk's band line), the opening mark of a verified
//     quote, a slide's number chip, or the CTA chip. Text on the accent is
//     always the readable foreground (colors.onAccent).
//   - chips lean 8 degrees; body copy never leans
//   - an optional compliance line (the desk's disclaimer) at 22px, above the
//     footer, on every slide it applies to
// Colours and type arrive resolved (lib/settings.js resolveCultureBrand). The
// pack reads the type roles this way:
//   display  headlines, quotes, the band line, the CTA line (always uppercase:
//            the look is a poster's)
//   body     reading copy and the disclaimer
//   label    the kicker and SWIPE chips, the source and attribution lines
//   number   data: the date or slide count, the handle, the number chips and
//            the CTA chip (a mono face, when the desk names one)
// A family that is not loaded is measured and drawn in Manrope (lib/fonts.js).

import { capHeight, DEFAULT_FAMILY, hasFamily, measureText, wrapText } from "../fonts.js";
import { DEFAULT_TYPE } from "../settings.js";
import { esc, loadLogo, place, plainSlide, upper } from "./common.js";

export const WIDTH = 1080;
export const HEIGHT = 1350;
const X = 72;
const RIGHT = WIDTH - 72;
const CONTENT_W = RIGHT - X;
const CHIP_TOP = 64;
const CHIP_H = 46;
const FOOTER_RULE = 1214;
const TOP_LIMIT = 220;
// Everything a reader has to see: the chip row down to the footer mark. The
// slash bar and the waves are not in it: they are full-bleed.
export const CONTENT_BOX = { left: X, top: 62, right: RIGHT, bottom: 1332 };
const placement = (brand) => place(brand, { width: WIDTH, height: HEIGHT }, CONTENT_BOX);

// tan(12deg): the drawn italic of the display face. tan(8deg): the chip lean.
const SLANT = 0.2126;
const LEAN = 0.1405;

// The slash bar's own layouts draw no stock photo: the type and the accent
// carry the graphic. The Split layout is the one exception, for a desk that
// wants a picture: the photo graded to grayscale under a flat ground (no
// gradient), cut off by the slash bar, which is then the accent moment.
export const PHOTO_TEMPLATES = ["slash_news", "slash_take"];

// The shapes a template can take (lib/render.js resolveLayout); the first is the original.
export const LAYOUTS = {
  slash_news: [
    { key: "standard", name: "Standard", photo: "none", description: "The headline low like a poster's cover line, its last words on the accent field." },
    { key: "split", name: "Split", photo: "required", description: "A grayscale photo across the top, cut off by the slash bar; the headline and context below." }
  ],
  slash_take: [
    { key: "standard", name: "Standard", photo: "none", description: "The slash bar across the top, a big hook and the read." },
    { key: "split", name: "Split", photo: "required", description: "A grayscale photo across the top, the slash bar along its edge, the hook and the read below." }
  ]
};

export const TEMPLATES = [
  { key: "slash_news", name: "News", assetType: "post", description: "News post: chip, slanted headline with its last words on the accent field, context, source." },
  { key: "slash_take", name: "Take", assetType: "post", description: "Opinion post: the slash bar across the top, a big hook and the desk's read." },
  { key: "slash_quote", name: "Quote", assetType: "quote_card", description: "A verified line (accent quote mark), a paraphrase (quiet mark) or a house line (accent field)." },
  { key: "slash_carousel", name: "Carousel", assetType: "carousel", description: "Slash-bar cover, numbered teaching slides, CTA chip slide. Built for saves." }
];

export function templateKeyFor(assetType, format = "") {
  if (assetType === "quote_card") return "slash_quote";
  if (assetType === "carousel") return "slash_carousel";
  return /take/i.test(format) ? "slash_take" : "slash_news";
}

const fixed = (n) => Number(n).toFixed(1);
const typeOf = (brand) => brand.type || DEFAULT_TYPE;
const firstName = (stack) => String(stack || "").split(",")[0].trim().replace(/^["']|["']$/g, "");

/** The stack as drawn: the brand's families, then Manrope, so resvg and the measurer agree. */
function family(stack) {
  const value = String(stack || DEFAULT_FAMILY);
  return esc(value.toLowerCase().split(",").some((name) => name.trim().replace(/^["']|["']$/g, "") === DEFAULT_FAMILY.toLowerCase()) ? value : `${value}, ${DEFAULT_FAMILY}`);
}

/** Slant about a baseline: x shifts by SLANT per px above it, the baseline stays put. */
const slantAt = (baseline) => `matrix(1 0 ${-SLANT} 1 ${fixed(SLANT * baseline)} 0)`;
const leanAt = (centre) => `matrix(1 0 ${-LEAN} 1 ${fixed(LEAN * centre)} 0)`;

// The display role's tracking; Manrope standing in for a display face that is
// not loaded (a condensed one, usually) is tightened a touch instead.
const displayTrack = (brand) => {
  const d = typeOf(brand).display;
  return hasFamily(firstName(d.family)) ? d.tracking : -0.02;
};

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

const leading = (brand) => Math.min(1.2, typeOf(brand).display.leading);

function displayHeight(brand, cap, size, lines, highlight) {
  return cap * size + (lines - 1) * Math.round(size * leading(brand)) + (highlight ? 0.14 * size : 0);
}

/**
 * The largest size whose lines fit the width in maxLines AND whose block fits
 * maxHeight. When none does, the smallest size with as many lines as the
 * height allows (the last ellipsized).
 */
function layoutDisplay(brand, value, { width, sizes, maxLines, maxHeight = Infinity, highlight }) {
  const d = typeOf(brand).display;
  const track = displayTrack(brand);
  const cap = capHeight(d.family, d.weight);
  const wrap = (size, lines) => wrapText(value, { width: width - 24, size, weight: d.weight, letterSpacing: track * size, maxLines: lines, family: d.family });
  for (const size of sizes) {
    const result = wrap(size, maxLines);
    if (!result.overflow && displayHeight(brand, cap, size, result.lines.length, highlight) <= maxHeight) return { ...result, size };
  }
  const size = sizes[sizes.length - 1];
  const room = Math.floor((maxHeight - cap * size - (highlight ? 0.14 * size : 0)) / Math.round(size * leading(brand))) + 1;
  return { ...wrap(size, Math.max(1, Math.min(maxLines, Number.isFinite(room) ? room : maxLines))), size };
}

/**
 * Display lines: uppercase, slanted, tight leading. `y` is the top of the
 * first line's capitals. With `highlight`, the last word of the last line (the
 * last two when that word is short) sits on an accent field in the
 * readable-on-accent colour: the graphic's one accent moment.
 */
function display(brand, text, { y, sizes, maxLines, maxHeight, width = CONTENT_W, highlight = false, fill }) {
  const c = brand.colors;
  const d = typeOf(brand).display;
  const track = displayTrack(brand);
  const value = upper(text);
  const fit = layoutDisplay(brand, value, { width, sizes, maxLines, maxHeight, highlight });
  const size = fit.size;
  const cap = capHeight(d.family, d.weight);
  const lineHeight = Math.round(size * leading(brand));
  const letterSpacing = (track * size).toFixed(2);
  const attrs = `font-family="${family(d.family)}" font-size="${size}" font-weight="${d.weight}" letter-spacing="${letterSpacing}"`;
  let svg = "";
  fit.lines.forEach((line, i) => {
    const baseline = y + cap * size + i * lineHeight;
    const last = i === fit.lines.length - 1;
    if (highlight && last) {
      const words = line.split(" ");
      let take = 1;
      if (words.length > 2 && words[words.length - 1].replace(/[^A-Z0-9]/g, "").length <= 3) take = 2;
      const phrase = words.slice(-take).join(" ");
      const prefix = words.slice(0, -take).join(" ");
      const measure = (s) => measureText(s, { size, weight: d.weight, letterSpacing: Number(letterSpacing), family: d.family });
      const at = X + (prefix ? measure(`${prefix} `) : 0);
      const pad = 0.12 * size;
      const fieldTop = baseline - (cap + 0.1) * size;
      const fieldH = (cap + 0.24) * size;
      svg += `<rect x="${fixed(at - pad)}" y="${fixed(fieldTop)}" width="${fixed(measure(phrase) + 2 * pad + SLANT * cap * size)}" height="${fixed(fieldH)}" fill="${c.accent}"/>`;
      svg += `<text xml:space="preserve" ${attrs} transform="${slantAt(baseline)}">`;
      if (prefix) svg += `<tspan x="${X}" y="${fixed(baseline)}" fill="${fill || c.text}">${esc(prefix)}</tspan>`;
      svg += `<tspan x="${fixed(at)}" y="${fixed(baseline)}" fill="${c.onAccent}">${esc(phrase)}</tspan></text>`;
    } else {
      svg += `<text xml:space="preserve" ${attrs} fill="${fill || c.text}" transform="${slantAt(baseline)}"><tspan x="${X}" y="${fixed(baseline)}">${esc(line)}</tspan></text>`;
    }
  });
  return { svg, height: displayHeight(brand, cap, size, fit.lines.length, highlight), size };
}

/** Body copy: the body face, upright, left-aligned. */
function body(brand, text, { y, size = 34, lineHeight = 46, maxLines, fill }) {
  if (!text || maxLines < 1) return { svg: "", height: 0 };
  const b = typeOf(brand).body;
  const { lines } = wrapText(text, { width: CONTENT_W - 24, size, weight: b.weight, maxLines, family: b.family });
  const spans = lines.map((line, i) => `<tspan x="${X}" y="${fixed(y + size * 0.8 + i * lineHeight)}">${esc(line)}</tspan>`).join("");
  return {
    svg: `<text xml:space="preserve" font-family="${family(b.family)}" font-size="${size}" font-weight="${b.weight}" fill="${fill || brand.colors.text}">${spans}</text>`,
    height: lines.length * lineHeight
  };
}

/**
 * A leaning chip: a parallelogram with its label, in the given colours. Set in
 * the label role unless a role is passed (the number chips use the data face).
 */
function chip(brand, label, { x = X, top, height = CHIP_H, fill, stroke = "none", color, role, size = 20, track, padX = 18, caps }) {
  const l = typeOf(brand).label;
  const face = (role || l).family;
  const weight = (role || l).weight;
  if (track === undefined) track = role ? 0 : l.tracking;
  const text = (caps ?? (!role && l.case === "upper")) ? upper(label) : String(label || "");
  const spacing = track * size;
  const width = measureText(text, { size, weight, letterSpacing: spacing, family: face }) + padX * 2;
  const centre = top + height / 2;
  const baseline = centre + capHeight(face, weight) * size * 0.5;
  return {
    width,
    svg: `<g transform="${leanAt(centre)}"><rect x="${fixed(x)}" y="${fixed(top)}" width="${fixed(width)}" height="${height}" fill="${fill}"${stroke === "none" ? "" : ` stroke="${stroke}" stroke-width="2"`}/>
    <text x="${fixed(x + padX)}" y="${fixed(baseline)}" font-family="${family(face)}" font-size="${size}" font-weight="${weight}" letter-spacing="${spacing.toFixed(2)}" fill="${color}">${esc(text)}</text></g>`
  };
}

/**
 * The slash bar: a full-bleed accent band tilted -4 degrees around (centre of
 * the canvas, cy), its line repeated in the display face so it runs off both
 * edges. The graphic's one accent moment.
 */
function slashBar(brand, line, { cy, height = 84 }) {
  const c = brand.colors;
  const size = Math.round(height * 0.5);
  const d = typeOf(brand).display;
  const unit = `${upper(line).trim()} / `;
  let text = unit;
  const track = displayTrack(brand) * size;
  // From the canvas's left edge to its right, in this layout's coordinates (0 and WIDTH on the pack's own canvas).
  const p = placement(brand);
  const from = Math.round(p.left);
  const span = Math.round(p.right - p.left);
  while (measureText(text, { size, weight: d.weight, letterSpacing: track, family: d.family }) < span + 260) text += unit;
  const baseline = cy + capHeight(d.family, d.weight) * size * 0.5;
  return `<g transform="rotate(-4 ${WIDTH / 2} ${cy})"><rect x="${from - 160}" y="${fixed(cy - height / 2)}" width="${span + 320}" height="${height}" fill="${c.accent}"/>
  <text xml:space="preserve" x="${from - 90}" y="${fixed(baseline)}" font-family="${family(d.family)}" font-size="${size}" font-weight="${d.weight}" letter-spacing="${track.toFixed(2)}" fill="${c.onAccent}" transform="${slantAt(baseline)}">${esc(text.trim())}</text></g>`;
}

/** Thin low-contrast wave lines behind the type (the desk's texture, when it asks for one). */
function waves(brand, { top = 150, bottom = 640 } = {}) {
  if (brand.texture !== "waves") return "";
  // Edge to edge of the canvas, in this layout's coordinates, on the same 24px steps (-20 to WIDTH + 20 on the pack's own canvas).
  const p = placement(brand);
  const from = Math.floor(p.left / 24) * 24 - 20;
  const to = p.right + 20;
  const count = 8;
  let paths = "";
  for (let i = 0; i < count; i += 1) {
    const base = top + (i * (bottom - top)) / (count - 1);
    const amp = 14 + i * 2.5;
    const phase = i * 0.55;
    const points = [];
    for (let x = from; x <= to; x += 24) points.push(`${x} ${fixed(base + amp * Math.sin((x / 540) * Math.PI * 2 + phase))}`);
    paths += `<path d="M${points.join(" L")}" fill="none" stroke="${brand.colors.surfaceRaised}" stroke-width="2"/>`;
  }
  return paths;
}

function header(brand, kicker, meta) {
  const c = brand.colors;
  const n = typeOf(brand).number;
  const tag = kicker ? chip(brand, kicker, { top: CHIP_TOP, fill: c.surface, stroke: c.line, color: c.text }).svg : "";
  const metaText = meta
    ? `<text x="${RIGHT}" y="${fixed(CHIP_TOP + CHIP_H / 2 + capHeight(n.family, n.weight) * 22 * 0.5)}" text-anchor="end" font-family="${family(n.family)}" font-size="22" font-weight="${n.weight}" fill="${c.textDim}">${esc(upper(meta))}</text>`
    : "";
  return `${tag}${metaText}`;
}

/**
 * The logo comfortably above a brand's usual minimum (144px wide), the
 * handle in the data face on the right. Falls back to the logo text in the display face.
 */
function footer(brand) {
  const c = brand.colors;
  const { display: d, number: n } = typeOf(brand);
  const logo = loadLogo(brand.logo);
  let mark;
  if (logo) {
    const h = Math.min(96, Math.max(64, 144 / logo.aspect));
    mark = `<image href="${logo.href}" x="${X}" y="${fixed(FOOTER_RULE + (HEIGHT - FOOTER_RULE - h) / 2)}" width="${fixed(h * logo.aspect)}" height="${fixed(h)}" preserveAspectRatio="xMinYMid meet"/>`;
  } else {
    const baseline = FOOTER_RULE + 86;
    mark = `<text x="${X}" y="${baseline}" font-family="${family(d.family)}" font-size="56" font-weight="${d.weight}" fill="${c.text}" transform="${slantAt(baseline)}">${esc(upper(brand.logoText))}</text>`;
  }
  const handle = brand.handle
    ? `<text x="${RIGHT}" y="${FOOTER_RULE + 76}" text-anchor="end" font-family="${family(n.family)}" font-size="24" font-weight="${n.weight}" fill="${c.textDim}">${esc(brand.handle)}</text>`
    : "";
  return `<rect x="${X}" y="${FOOTER_RULE}" width="${CONTENT_W}" height="1" fill="${c.line}"/>${mark}${handle}`;
}

/**
 * Source credit and compliance line, stacked above the footer rule. Returns
 * the SVG and the y content must stay above.
 */
function notes(brand, { source = "", disclaimer = "" } = {}) {
  const c = brand.colors;
  const { body: b, label: l } = typeOf(brand);
  let y = FOOTER_RULE - 32;
  let svg = "";
  if (disclaimer) {
    svg += `<text x="${X}" y="${y}" font-family="${family(b.family)}" font-size="22" font-weight="${b.weight}" fill="${c.textDim}">${esc(disclaimer)}</text>`;
    y -= 44;
  }
  if (source) {
    const line = `Source / ${source}`;
    svg += `<text x="${X}" y="${y}" font-family="${family(l.family)}" font-size="18" font-weight="${l.weight}" letter-spacing="${(l.tracking * 18).toFixed(2)}" fill="${c.textDim}">${esc(l.case === "upper" ? upper(line) : line)}</text>`;
    y -= 30;
  }
  return { svg, top: y - 36 };
}

/** The date or count in a chip at the right, like the kicker's: for a header that sits over a photo. */
function metaChip(brand, meta) {
  if (!meta) return "";
  const c = brand.colors;
  const n = typeOf(brand).number;
  const probe = chip(brand, meta, { top: CHIP_TOP, fill: c.surface, stroke: c.line, color: c.textMuted, role: n, size: 20, caps: true });
  return chip(brand, meta, { x: RIGHT - probe.width, top: CHIP_TOP, fill: c.surface, stroke: c.line, color: c.textMuted, role: n, size: 20, caps: true }).svg;
}

// The ground is drawn to the canvas; the layout goes inside the placement,
// which is the identity on this pack's own canvas.
function frame(brand, { kicker, meta, overPhoto = false }, inner) {
  const c = brand.colors;
  const p = placement(brand);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${p.width}" height="${p.height}" viewBox="0 0 ${p.width} ${p.height}">
  <rect width="${p.width}" height="${p.height}" fill="${c.background}"/>
  ${p.open}
  ${inner}
  ${overPhoto ? `${header(brand, kicker, "")}${metaChip(brand, meta)}` : header(brand, kicker, meta)}
  ${footer(brand)}
  ${p.close}
</svg>`;
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

/** News post: the headline sits low like a poster's cover line, its last words on the accent field. */
export function renderNews(brand, f) {
  const note = notes(brand, { source: f.source, disclaimer: f.disclaimer });
  const sizes = [132, 120, 108, 98, 88, 80, 72, 64];
  const head = display(brand, f.headline, { y: 0, sizes, maxLines: 5, highlight: true });
  const gap = 40;
  const maxBodyLines = Math.max(0, Math.min(4, Math.floor((note.top - TOP_LIMIT - head.height - gap) / 46)));
  const text = body(brand, f.body, { y: 0, maxLines: maxBodyLines });
  const block = head.height + (text.height ? gap + text.height : 0);
  const top = Math.max(TOP_LIMIT, note.top - block);
  const placed = display(brand, f.headline, { y: top, sizes, maxLines: 5, highlight: true });
  const placedBody = body(brand, f.body, { y: top + placed.height + gap, maxLines: maxBodyLines });
  return frame(brand, { kicker: f.kicker, meta: f.date }, `${waves(brand)}${placed.svg}${placedBody.svg}${note.svg}`);
}

/** Opinion post: the slash bar is the accent; the hook and the read stay white. */
export function renderTake(brand, f) {
  const note = notes(brand, { source: f.source, disclaimer: f.disclaimer });
  const band = slashBar(brand, brand.band || f.kicker || brand.name, { cy: 262 });
  const top = 400;
  // The hook may take the room down to two lines of the read, never all of it.
  const readRoom = f.body ? 44 + 40 + 2 * 50 : 0;
  const head = display(brand, f.headline, { y: top, sizes: [124, 112, 100, 90, 80, 72, 64, 58], maxLines: 5, maxHeight: note.top - top - readRoom });
  const ruleY = top + head.height + 44;
  const maxBodyLines = Math.max(0, Math.min(6, Math.floor((note.top - ruleY - 40) / 50)));
  const read = body(brand, f.body, { y: ruleY + 40, size: 36, lineHeight: 50, maxLines: maxBodyLines });
  const rule = `<rect x="${X}" y="${ruleY}" width="96" height="6" fill="${brand.colors.text}"/>`;
  return frame(brand, { kicker: f.kicker, meta: f.date }, `${band}${head.svg}${rule}${read.svg}${note.svg}`);
}

/**
 * Quote card. A direct quote (verified verbatim against the source) gets the
 * accent opening mark; a paraphrase gets a quiet mark and says so; a house
 * line has no marks and puts its last words on the accent field instead.
 */
export function renderQuote(brand, f) {
  const c = brand.colors;
  const kind = ["direct", "paraphrase", "house_line"].includes(f.quoteKind) ? f.quoteKind : "house_line";
  // The attribution already names the source: don't credit it twice.
  const credited = f.source && String(f.attribution || "").toLowerCase().includes(String(f.source).toLowerCase());
  const note = notes(brand, { source: credited ? "" : f.source, disclaimer: f.disclaimer });
  const sizes = [104, 96, 88, 80, 72, 64, 58, 52];
  let inner = waves(brand);
  let top = 260;
  if (kind !== "house_line") {
    const d = typeOf(brand).display;
    const markSize = 260;
    const baseline = 200 + capHeight(d.family, d.weight) * markSize;
    inner += `<text x="${X - 6}" y="${fixed(baseline)}" font-family="${family(d.family)}" font-size="${markSize}" font-weight="${d.weight}" fill="${kind === "direct" ? c.accent : c.line}" transform="${slantAt(baseline)}">“</text>`;
    top = 420;
  }
  const label = kind === "paraphrase" ? `Paraphrasing ${f.attribution}` : f.attribution;
  const labelSpace = label ? 76 : 0;
  const room = note.top - top - labelSpace;
  const measured = display(brand, f.quote, { y: 0, sizes, maxLines: 7, maxHeight: room, highlight: kind === "house_line" });
  // A short line sits in the optical middle of the space; a long one fills it.
  top = Math.max(top, Math.round(top + (room - measured.height) * 0.4));
  const quote = display(brand, f.quote, { y: top, sizes, maxLines: 7, maxHeight: room, highlight: kind === "house_line" });
  inner += quote.svg;
  if (label) {
    const l = typeOf(brand).label;
    const line = `— ${label}`;
    inner += `<text x="${X}" y="${fixed(top + quote.height + 64)}" font-family="${family(l.family)}" font-size="24" font-weight="${l.weight}" letter-spacing="${(l.tracking * 24).toFixed(2)}" fill="${c.textDim}">${esc(l.case === "upper" ? upper(line) : line)}</text>`;
  }
  return frame(brand, { kicker: f.kicker, meta: f.date }, `${inner}${note.svg}`);
}

/** Carousel: returns an array of slide SVGs (cover, numbered value slides, CTA). */
export function renderCarousel(brand, f) {
  const c = brand.colors;
  const { body: b, number: n } = typeOf(brand);
  const slides = Array.isArray(f.slides) ? f.slides.slice(0, 6) : [];
  const total = slides.length + 2;
  const out = [];
  const counter = (n) => `${String(n).padStart(2, "0")}/${String(total).padStart(2, "0")}`;
  const legal = { disclaimer: f.disclaimer };

  // Cover: the slash bar is the accent, the hook sits above a SWIPE chip.
  const coverNote = notes(brand, { source: f.source, ...legal });
  const coverSizes = [136, 124, 112, 100, 90, 80, 72];
  const swipeTop = coverNote.top - CHIP_H;
  const coverRoom = swipeTop - 48 - 400;
  const measured = display(brand, f.coverHook, { y: 0, sizes: coverSizes, maxLines: 5, maxHeight: coverRoom });
  const coverTop = Math.max(400, swipeTop - 48 - measured.height);
  const cover = display(brand, f.coverHook, { y: coverTop, sizes: coverSizes, maxLines: 5, maxHeight: coverRoom });
  const swipe = chip(brand, "Swipe →", { top: swipeTop, fill: c.surface, stroke: c.line, color: c.text });
  out.push(frame(brand, { kicker: f.kicker, meta: counter(1) }, `${slashBar(brand, brand.band || f.kicker || brand.name, { cy: 262 })}${cover.svg}${swipe.svg}${coverNote.svg}`));

  // Value slides: the number chip is the accent.
  const slideNote = notes(brand, legal);
  slides.map(plainSlide).forEach((slide, i) => {
    // Number chip, heading and body as one block, in the optical middle.
    const headingSizes = [96, 88, 80, 72, 64, 58, 52];
    const measuredHeading = display(brand, slide.heading, { y: 0, sizes: headingSizes, maxLines: 3 });
    const bodyLines = wrapText(slide.body, { width: CONTENT_W - 24, size: 40, weight: b.weight, maxLines: 9, family: b.family }).lines.length;
    const block = 64 + 56 + measuredHeading.height + 44 + bodyLines * 56;
    const blockTop = Math.max(TOP_LIMIT, Math.round(TOP_LIMIT + (slideNote.top - TOP_LIMIT - block) * 0.4));
    const number = chip(brand, String(i + 1).padStart(2, "0"), { top: blockTop, height: 64, fill: c.accent, color: c.onAccent, role: n, size: 34, padX: 20 });
    const headingTop = blockTop + 64 + 56;
    const heading = display(brand, slide.heading, { y: headingTop, sizes: headingSizes, maxLines: 3 });
    const bodyTop = headingTop + heading.height + 44;
    const maxLines = Math.max(1, Math.min(9, Math.floor((slideNote.top - bodyTop) / 56)));
    const text = body(brand, slide.body, { y: bodyTop, size: 40, lineHeight: 56, maxLines });
    out.push(frame(brand, { kicker: f.kicker, meta: counter(i + 2) }, `${number.svg}${heading.svg}${text.svg}${slideNote.svg}`));
  });

  // CTA: the line stays white; the accent is the chip that says where to go.
  const ctaText = f.cta || "Save this for later";
  const ctaSizes = [112, 100, 90, 80, 72, 64];
  const ctaMeasured = display(brand, ctaText, { y: 0, sizes: ctaSizes, maxLines: 4 });
  const ctaTop = Math.max(300, 600 - ctaMeasured.height / 2);
  const cta = display(brand, ctaText, { y: ctaTop, sizes: ctaSizes, maxLines: 4 });
  const go = chip(brand, `→ ${brand.handle || brand.name}`, { top: ctaTop + cta.height + 64, height: 72, fill: c.accent, color: c.onAccent, role: n, size: 32, padX: 24, caps: false });
  out.push(frame(brand, { kicker: f.kicker, meta: counter(total) }, `${cta.svg}${go.svg}${slideNote.svg}`));
  return out;
}

// ---------------------------------------------------------------------------
// Split: a photo across the top, cut off by the slash bar
// ---------------------------------------------------------------------------

const SPLIT_CY = 560; // the slash bar's centre: the photo's bottom edge runs along it
const TILT = Math.tan((4 * Math.PI) / 180);

/**
 * The photo graded to grayscale with a hard curve, under a flat ground at 30%
 * (square, no gradient), clipped to the slash bar's tilted line so the bar
 * covers the cut.
 */
function splitPhoto(brand, photo) {
  const c = brand.colors;
  // From the canvas's top and side edges, in this layout's coordinates (0 and
  // WIDTH on the pack's own canvas; a pixel of overdraw on a 9:16 one hides the
  // rounding seam), down to the bar's line, which keeps its tilt past both edges.
  const p = placement(brand);
  const left = p.tall ? Math.floor(p.left) - 1 : 0;
  const right = p.tall ? Math.ceil(p.right) + 1 : WIDTH;
  const top = p.tall ? Math.floor(p.top) - 1 : 0;
  const cut = (x) => SPLIT_CY + (WIDTH / 2 - x) * TILT;
  const height = fixed(cut(left) - top);
  const edge = `${left},${top} ${right},${top} ${right},${fixed(cut(right))} ${left},${fixed(cut(left))}`;
  return `<defs><clipPath id="slashCut"><polygon points="${edge}"/></clipPath>
    <filter id="slashMono" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values="0"/><feComponentTransfer><feFuncR type="linear" slope="1.25" intercept="-0.12"/><feFuncG type="linear" slope="1.25" intercept="-0.12"/><feFuncB type="linear" slope="1.25" intercept="-0.12"/></feComponentTransfer></filter></defs>
  <g clip-path="url(#slashCut)"><image href="${photo.href}" x="${left}" y="${top}" width="${right - left}" height="${height}" preserveAspectRatio="xMidYMid slice" filter="url(#slashMono)"/>
  <rect x="${left}" y="${top}" width="${right - left}" height="${height}" fill="${c.background}" fill-opacity="0.3"/></g>`;
}

function splitCredit(brand, credit) {
  if (!credit) return "";
  const n = typeOf(brand).number;
  const text = credit.length > 60 ? `${credit.slice(0, 59)}…` : credit;
  // Under the bar's high right end, clear of the headline.
  return `<text x="${RIGHT}" y="${SPLIT_CY + 46}" text-anchor="end" font-family="${family(n.family)}" font-size="16" font-weight="${n.weight}" fill="${brand.colors.textDim}">${esc(upper(text))}</text>`;
}

/**
 * Split, for news or a take: the photo, the slash bar along its cut (the one
 * accent moment, so the headline carries no accent field), then the headline
 * in white and the context or the read below it.
 */
export function renderSplit(brand, f, { take = false } = {}) {
  if (!f.photo?.href) return take ? renderTake(brand, f) : renderNews(brand, f);
  const note = notes(brand, { source: f.source, disclaimer: f.disclaimer });
  const band = slashBar(brand, brand.band || f.kicker || brand.name, { cy: SPLIT_CY });
  const top = SPLIT_CY + 110;
  const readRoom = f.body ? 40 + (take ? 44 : 0) + 2 * 48 : 0;
  const head = display(brand, f.headline, { y: top, sizes: [112, 100, 90, 80, 72, 64, 58, 52], maxLines: 4, maxHeight: note.top - top - readRoom });
  let below = "";
  if (take) {
    const ruleY = top + head.height + 40;
    const maxLines = Math.max(0, Math.min(4, Math.floor((note.top - ruleY - 36) / 48)));
    below = `<rect x="${X}" y="${ruleY}" width="96" height="6" fill="${brand.colors.text}"/>${body(brand, f.body, { y: ruleY + 36, size: 34, lineHeight: 48, maxLines }).svg}`;
  } else {
    const y = top + head.height + 36;
    below = body(brand, f.body, { y, maxLines: Math.max(0, Math.min(3, Math.floor((note.top - y) / 46))) }).svg;
  }
  return frame(brand, { kicker: f.kicker, meta: f.date, overPhoto: true }, `${splitPhoto(brand, f.photo)}${band}${splitCredit(brand, f.photo.credit)}${head.svg}${below}${note.svg}`);
}

export function render(templateKey, brand, fields) {
  const split = fields.layout === "split";
  if (templateKey === "slash_carousel") return renderCarousel(brand, fields);
  if (templateKey === "slash_quote") return [renderQuote(brand, fields)];
  if (templateKey === "slash_take") return [split ? renderSplit(brand, fields, { take: true }) : renderTake(brand, fields)];
  return [split ? renderSplit(brand, fields) : renderNews(brand, fields)];
}
