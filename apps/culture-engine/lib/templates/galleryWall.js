// Culture Engine — the "gallery_wall" template pack (1080 x 1350, 4:5 portrait).
// On a 9:16 canvas (story, reel) the wall fills the frame and these layouts
// sit inside its safe zone (common.js place()); a photo stays a hung plate.
//
// A gallery-wall editorial look, for a desk whose site is a white wall where
// the work hangs and the type stays out of its way:
//   - the desk's logo top left over an ink hairline (a masthead, not a
//     footer), the date or slide count on the right in the label face
//   - the kicker as the one live item of a sub-navigation row, underlined,
//     between two hairlines
//   - roman headlines at the display face's own weight and tracking, whose
//     closing phrase turns to the emphasis face (an italic serif) on its own
//     line: the one emphasis moment per graphic. No colour does that job.
//   - a photo is hung, not bled: a plate inside the margins with a hairline
//     and a caption row (its credit) under it, the way a gallery labels a work
//   - credits, sources and counts in the label face (a mono), small and quiet
// Every carousel frame can carry its own photo (FRAME_PHOTO_TEMPLATES): the
// cover takes fields.photo, slide k+2 takes fields.slidePhotos[k]. A frame
// without one stays typographic.
// Colours and families arrive resolved (lib/settings.js resolveCultureBrand);
// this file holds geometry only and names no desk.

import { fitText, measureText, wrapText } from "../fonts.js";
import { DEFAULT_TYPE } from "../settings.js";
import { esc, loadLogo, place, upper } from "./common.js";

export const WIDTH = 1080;
export const HEIGHT = 1350;
const X = 72;
const RIGHT = WIDTH - 72;
const CONTENT_W = RIGHT - X;
const MAST_TOP = 58;
const LOGO_H = 50;
const MAST_RULE = 138;
const NAV_Y = 190;
const NAV_RULE = 226;
const CONTENT_TOP = 286;
const FOOT_RULE = 1240;
const FOOT_Y = 1290;
const CONTENT_BOTTOM = 1184;
const HAIR = 2;
// Everything a reader has to see: the masthead down to the footer row.
export const CONTENT_BOX = { left: X, top: 52, right: RIGHT, bottom: 1298 };
const placement = (brand) => place(brand, { width: WIDTH, height: HEIGHT }, CONTENT_BOX);

export const TEMPLATES = [
  { key: "gallery_signal", name: "Signal", assetType: "post", description: "News post: masthead, a roman headline closing in the italic serif, context, source. A photo hangs as a captioned plate." },
  { key: "gallery_take", name: "Take", assetType: "post", description: "Opinion post: the hook, a short ink rule, then the desk's read." },
  { key: "gallery_question", name: "Question", assetType: "post", description: "Open question post: the question large, closing in the italic serif, the context under it." },
  { key: "gallery_quote", name: "Quote", assetType: "quote_card", description: "A verified line set in the italic serif under its mark; a paraphrase says so; a house line closes in italic." },
  { key: "gallery_stat", name: "Stat", assetType: "stat_card", description: "One figure from the source set large in the display face, the sentence that explains it under an ink rule." },
  { key: "gallery_brief", name: "Brief", assetType: "brief", description: "The story at a glance: a title and up to four numbered points between hairlines." },
  { key: "gallery_carousel", name: "Carousel", assetType: "carousel", description: "Cover, 2-6 value slides (beat, statement, stat or quote) and a closing slide; every frame can hang its own photo." }
];

// Templates that can carry a licensed stock photo, and those whose every
// frame can carry its own (lib/autoPhoto.js picks one per frame for these).
export const PHOTO_TEMPLATES = ["gallery_signal", "gallery_take", "gallery_carousel"];
export const FRAME_PHOTO_TEMPLATES = ["gallery_carousel"];
// The box a photo hangs in (the largest plate), so the auto-pick ranks fit against it, not the whole frame.
export const PHOTO_BOX = { width: CONTENT_W, height: 520 };

export function templateKeyFor(assetType, format = "") {
  if (assetType === "quote_card") return "gallery_quote";
  if (assetType === "carousel") return "gallery_carousel";
  if (assetType === "stat_card") return "gallery_stat";
  if (assetType === "brief") return "gallery_brief";
  if (/question/i.test(format)) return "gallery_question";
  return /take/i.test(format) ? "gallery_take" : "gallery_signal";
}

/**
 * The words each frame of a graphic is about, for picking a photo per frame:
 * the cover's hook, each value slide's heading (or its sentence), the close's
 * line. One entry per rendered slide, in order.
 */
export function photoFrames(templateKey, fields) {
  if (templateKey !== "gallery_carousel") return [fields.headline || ""];
  const slides = Array.isArray(fields.slides) ? fields.slides.slice(0, 6) : [];
  return [fields.coverHook || fields.headline || "", ...slides.map((slide) => slide.heading || slide.body || ""), fields.cta || fields.coverHook || ""];
}

// ---------------------------------------------------------------------------
// Type
// ---------------------------------------------------------------------------

const T = (brand) => brand.type || DEFAULT_TYPE;
const font = (role, weight) => `font-family="${esc(role.family)}" font-weight="${weight ?? role.weight}"`;
const labelText = (brand, value) => (T(brand).label.case === "upper" ? upper(value) : String(value || ""));
const displayText = (brand, value) => (T(brand).display.case === "upper" ? upper(value) : String(value || ""));
const labelSpacing = (brand, size) => (T(brand).label.tracking * size).toFixed(2);

/** The emphasis face: the brand's own, else the display face set italic. */
function emphasisRole(brand) {
  const d = T(brand).display;
  const e = T(brand).emphasis || {};
  return { family: e.family || d.family, weight: e.weight ?? d.weight, italic: e.italic !== false, tracking: e.tracking ?? d.tracking };
}

// Short words that never end a line on their own: the italic phrase reaches back past them.
const CONNECTORS = new Set(["a", "an", "the", "of", "in", "on", "at", "to", "for", "by", "with", "from", "and", "&", "or", "be", "is", "are", "as", "into", "about", "your", "my", "our", "their", "his", "her", "its", "this", "that"]);

/**
 * Where a headline turns to the emphasis face. A natural break first (a
 * colon, a dash, a question mark, then a comma), the phrase after it in
 * italic; otherwise the closing word, reaching back past short connectors
 * ("in Music" becomes "Unpredictable in Music"). Two words or fewer stay roman.
 */
export function splitEmphasis(text) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  const words = s.split(" ").filter(Boolean);
  if (words.length < 3) return { head: s, tail: "" };
  const candidates = [];
  for (const m of s.matchAll(/([:?;,])\s|\s[—–]\s/g)) {
    const mark = m[1] || "—";
    const headEnd = m[1] ? m.index + 1 : m.index;
    const tail = s.slice(m.index + m[0].length);
    const head = s.slice(0, headEnd);
    const share = tail.length / s.length;
    const strong = mark !== ",";
    if (head.split(" ").length >= 2 && tail.split(" ").length >= 1 && share >= 0.15 && share <= (strong ? 0.8 : 0.65)) {
      candidates.push({ head, tail, strong, at: m.index });
    }
  }
  const pick = candidates.filter((c) => c.strong).at(-1) || candidates.at(-1);
  if (pick) return { head: pick.head, tail: pick.tail };
  let start = words.length - 1;
  // The italic phrase stays the lesser part of the line.
  const limit = Math.max(2, Math.ceil(words.length / 2));
  const reachBack = () => {
    while (start > 1 && words.length - start < 4 && CONNECTORS.has(words[start - 1].toLowerCase())) {
      const step = words.length - (start - 2) <= limit ? 2 : words.length - (start - 1) <= limit ? 1 : 0;
      if (!step) break;
      start -= step;
    }
  };
  reachBack();
  // One italic word reads as an orphan: a longer line closes on two.
  if (words.length - start < 2 && words.length >= 5) {
    start -= 1;
    reachBack();
  }
  // Never cut a quoted name in two: the italic phrase starts at its opening quote.
  const closesQuote = (w) => w.length > 1 && /[’”"']$/.test(w.replace(/[.,!?:;]+$/, ""));
  for (let j = start - 1; j >= Math.max(1, start - 4); j -= 1) {
    if (!/^[‘“"']/.test(words[j])) continue;
    if (!words.slice(j, start).some(closesQuote)) start = j;
    break;
  }
  start = Math.max(1, start);
  return { head: words.slice(0, start).join(" "), tail: words.slice(start).join(" ") };
}

/** <text> lines in one face; italic when asked. */
function lines(rows, { x = X, y, lineHeight, size, role, weight, fill, italic = false, tracking = 0 }) {
  if (!rows.length) return "";
  const spans = rows.map((row, i) => `<tspan x="${x}" y="${(y + i * lineHeight).toFixed(1)}">${esc(row)}</tspan>`).join("");
  return `<text xml:space="preserve" font-family="${esc(role.family)}" font-size="${size}" font-weight="${weight ?? role.weight}"${italic ? ' font-style="italic"' : ""} letter-spacing="${(tracking * size).toFixed(2)}" fill="${fill}">${spans}</text>`;
}

/**
 * A headline in two faces: the roman head, then the closing phrase on its own
 * line in the emphasis face, at one size. The largest size whose lines fit
 * both maxLines and maxHeight wins; at the smallest, a phrase that cannot fit
 * folds back into roman and the line ends in an ellipsis.
 */
function headline(brand, text, { y, sizes, maxLines, maxHeight = Infinity, width = CONTENT_W, emphasize = true, fill }) {
  const d = T(brand).display;
  const e = emphasisRole(brand);
  const value = displayText(brand, text);
  const { head, tail } = emphasize ? splitEmphasis(value) : { head: value, tail: "" };
  const layout = (size) => {
    const h = head ? wrapText(head, { width, size, weight: d.weight, letterSpacing: d.tracking * size, maxLines, family: d.family }) : { lines: [], overflow: false };
    const t = tail ? wrapText(tail, { width, size, weight: e.weight, letterSpacing: e.tracking * size, maxLines, family: e.family, italic: e.italic }) : { lines: [], overflow: false };
    const lineHeight = Math.round(size * d.leading);
    const count = h.lines.length + t.lines.length;
    return { size, h, t, lineHeight, count, fits: !h.overflow && !t.overflow && count <= maxLines && count * lineHeight <= maxHeight };
  };
  let chosen = sizes.map(layout).find((l) => l.fits);
  const fits = Boolean(chosen);
  if (!chosen) {
    const size = sizes[sizes.length - 1];
    const lineHeight = Math.round(size * d.leading);
    const room = Math.max(1, Math.min(maxLines, Math.floor(maxHeight / lineHeight)));
    const flat = fitText(value, { width, sizes: [size], weight: d.weight, maxLines: room, letterSpacingEm: d.tracking, family: d.family });
    chosen = { size, h: { lines: flat.lines }, t: { lines: [] }, lineHeight, count: flat.lines.length };
  }
  const { size, h, t, lineHeight } = chosen;
  const first = y + size * 0.8;
  const ink = fill || brand.colors.text;
  const svg =
    lines(h.lines, { y: first, lineHeight, size, role: d, fill: ink, tracking: d.tracking }) +
    lines(t.lines, { y: first + h.lines.length * lineHeight, lineHeight, size, role: e, weight: e.weight, fill: ink, italic: e.italic, tracking: e.tracking });
  return { svg, height: chosen.count * lineHeight, size, lines: chosen.count, fits };
}

/**
 * A photo plate with a headline under it. The plate gives way before the
 * type does: it steps down through heights until the headline fits with its
 * italic close, so a long hook still reads at a size that holds the frame.
 */
function plateAndHeadline(brand, photo, text, { heights, sizes, maxLines, reserve = 0, gap = 34, emphasize = true }) {
  // First pass: the larger half of the sizes, the plate stepping down; then every size.
  const large = sizes.slice(0, Math.ceil(sizes.length / 2));
  let last = null;
  for (const pass of [large, sizes]) {
    for (const height of heights) {
      const hung = plate(brand, photo, { y: CONTENT_TOP, height });
      const top = hung.bottom + gap;
      const head = headline(brand, text, { y: top, sizes: pass, maxLines, maxHeight: CONTENT_BOTTOM - reserve - top, emphasize });
      last = { hung, head, top };
      if (head.fits) return last;
    }
  }
  return last;
}

/** Reading copy in the body face; returns the svg and the height it takes. */
function bodyText(brand, text, { y, size = 34, lineHeight = 48, maxLines = 6, fill, width = CONTENT_W }) {
  if (!text || maxLines < 1) return { svg: "", height: 0 };
  const b = T(brand).body;
  const wrapped = wrapText(text, { width, size, weight: b.weight, maxLines, family: b.family });
  return { svg: lines(wrapped.lines, { y: y + size * 0.8, lineHeight, size, role: b, fill: fill || brand.colors.textMuted }), height: wrapped.lines.length * lineHeight };
}

/** A small label (source, credit, count) in the label face. */
function label(brand, text, { x = X, y, size = 20, anchor = "start", fill, quiet = true }) {
  if (!text) return "";
  const l = T(brand).label;
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" ${font(l, quiet ? l.quiet : l.weight)} font-size="${size}" letter-spacing="${labelSpacing(brand, size)}" fill="${fill || brand.colors.textMuted}">${esc(labelText(brand, text))}</text>`;
}

/** A label cut to a width with an ellipsis. */
function fitLabel(brand, text, { size, width, quiet = true }) {
  const l = T(brand).label;
  const value = labelText(brand, text);
  const measure = (s) => measureText(s, { size, weight: quiet ? l.quiet : l.weight, letterSpacing: l.tracking * size, family: l.family });
  if (measure(value) <= width) return value;
  let cut = value;
  while (cut.length > 1 && measure(`${cut}…`) > width) cut = cut.slice(0, -1).trimEnd();
  return `${cut}…`;
}

const hairline = (y, fill, { x = X, width = CONTENT_W } = {}) => `<rect x="${x}" y="${y}" width="${width}" height="${HAIR}" fill="${fill}"/>`;

/** A drawn arrow (never typeset: a label face may lack the glyph). */
function arrow(x, y, length, stroke, weight = 2.5) {
  const head = Math.max(8, Math.round(length * 0.28));
  return `<path d="M${x} ${y} h${length} M${x + length - head} ${y - head} L${x + length} ${y} L${x + length - head} ${y + head}" fill="none" stroke="${stroke}" stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

// ---------------------------------------------------------------------------
// Frame: masthead, the kicker row, footer
// ---------------------------------------------------------------------------

function masthead(brand, { kicker, meta }) {
  const c = brand.colors;
  const logo = loadLogo(brand.logo);
  const d = T(brand).display;
  const mark = logo
    ? `<image href="${logo.href}" x="${X}" y="${MAST_TOP}" width="${(LOGO_H * logo.aspect).toFixed(1)}" height="${LOGO_H}" preserveAspectRatio="xMinYMid meet"/>`
    : `<text x="${X}" y="${MAST_TOP + 40}" ${font(d)} font-size="44" letter-spacing="${(d.tracking * 44).toFixed(2)}" fill="${c.text}">${esc(brand.logoText)}</text>`;
  const metaSvg = label(brand, meta, { x: RIGHT, y: MAST_TOP + LOGO_H / 2 + 7, size: 21, anchor: "end" });
  let nav = "";
  if (kicker) {
    const b = T(brand).body;
    const size = 27;
    const text = displayText(brand, kicker);
    const width = Math.min(CONTENT_W, measureText(text, { size, weight: b.weight, family: b.family }));
    nav = `<text x="${X}" y="${NAV_Y}" ${font(b)} font-size="${size}" fill="${c.text}">${esc(text)}</text>
  <rect x="${X}" y="${NAV_Y + 8}" width="${width.toFixed(1)}" height="1.5" fill="${c.text}"/>`;
  }
  return `${mark}${metaSvg}
  ${hairline(MAST_RULE, c.rule)}
  ${nav}
  ${hairline(NAV_RULE, c.rule)}`;
}

function footer(brand, { source }) {
  const c = brand.colors;
  const handle = brand.handle || "";
  const handleW = handle ? measureText(labelText(brand, handle), { size: 20, weight: T(brand).label.quiet, letterSpacing: T(brand).label.tracking * 20, family: T(brand).label.family }) : 0;
  const sourceText = source ? fitLabel(brand, `Source · ${source}`, { size: 20, width: CONTENT_W - handleW - 48 }) : "";
  return `${hairline(FOOT_RULE, c.line)}
  ${label(brand, sourceText, { y: FOOT_Y, size: 20 })}
  ${label(brand, handle, { x: RIGHT, y: FOOT_Y, size: 20, anchor: "end" })}`;
}

// The wall is drawn to the canvas; the layout goes inside the placement, which
// is the identity on this pack's own canvas.
function frame(brand, { kicker, meta, source }, inner) {
  const p = placement(brand);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${p.width}" height="${p.height}" viewBox="0 0 ${p.width} ${p.height}">
  <rect width="${p.width}" height="${p.height}" fill="${brand.colors.background}"/>
  ${p.open}
  ${masthead(brand, { kicker, meta })}
  ${inner}
  ${footer(brand, { source })}
  ${p.close}
</svg>`;
}

// ---------------------------------------------------------------------------
// The plate: a photo hung inside the margins, its caption row under it
// ---------------------------------------------------------------------------

/** Returns { svg, bottom } for a photo at (X, y), height h; bottom is under the caption row. One plate per slide, so its ids are fixed. */
function plate(brand, photo, { y, height }) {
  if (!photo?.href) return { svg: "", bottom: y };
  const id = "plate";
  const mono = brand.photoFinish === "mono";
  const filter = mono
    ? `<filter id="${id}m" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values="0"/></filter>`
    : "";
  const captionY = y + height + 44;
  const credit = photo.credit ? fitLabel(brand, photo.credit, { size: 19, width: CONTENT_W }) : "";
  const svg = `<defs><clipPath id="${id}"><rect x="${X}" y="${y}" width="${CONTENT_W}" height="${height}"/></clipPath>${filter}</defs>
  <image href="${photo.href}" x="${X}" y="${y}" width="${CONTENT_W}" height="${height}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id})"${mono ? ` filter="url(#${id}m)"` : ""}/>
  ${hairline(y + height + 14, brand.colors.line)}
  ${label(brand, credit, { y: captionY, size: 19 })}`;
  return { svg, bottom: captionY + 24 };
}

// ---------------------------------------------------------------------------
// Layouts
// ---------------------------------------------------------------------------

const HEADLINE_SIZES = [112, 100, 90, 80, 72, 64, 58, 52];
const PLATE_HEADLINE_SIZES = [80, 72, 64, 58, 52, 46];

/** Signal: the headline top-anchored like a site's hero, context under it; or a plate, then the headline. */
export function renderSignal(brand, f) {
  if (f.photo?.href) {
    const { hung, head, top } = plateAndHeadline(brand, f.photo, f.headline, { heights: [500, 440, 380], sizes: PLATE_HEADLINE_SIZES, maxLines: 4, reserve: 90 });
    const bodyTop = top + head.height + 26;
    const maxLines = Math.min(3, Math.floor((CONTENT_BOTTOM - bodyTop) / 44));
    // Context that cannot have two lines is left to the caption.
    const body = maxLines >= 2 ? bodyText(brand, f.body, { y: bodyTop, size: 30, lineHeight: 44, maxLines }) : { svg: "" };
    return frame(brand, { kicker: f.kicker, meta: f.date, source: f.source }, `${hung.svg}${head.svg}${body.svg}`);
  }
  const head = headline(brand, f.headline, { y: CONTENT_TOP, sizes: HEADLINE_SIZES, maxLines: 6, maxHeight: 640 });
  const bodyTop = CONTENT_TOP + head.height + 48;
  const maxLines = Math.max(0, Math.min(6, Math.floor((CONTENT_BOTTOM - bodyTop) / 50)));
  const body = bodyText(brand, f.body, { y: bodyTop, size: 35, lineHeight: 50, maxLines });
  return frame(brand, { kicker: f.kicker, meta: f.date, source: f.source }, `${head.svg}${body.svg}`);
}

/** Take: the hook, a short ink rule, then the desk's read in the text colour. */
export function renderTake(brand, f) {
  const c = brand.colors;
  const { hung, head, top } = f.photo?.href
    ? plateAndHeadline(brand, f.photo, f.headline, { heights: [420, 360, 300], sizes: PLATE_HEADLINE_SIZES, maxLines: 4, reserve: 200 })
    : { hung: { svg: "" }, top: CONTENT_TOP, head: headline(brand, f.headline, { y: CONTENT_TOP, sizes: [96, 88, 80, 72, 64, 58, 52], maxLines: 5, maxHeight: 560 }) };
  const ruleY = top + head.height + 36;
  const readTop = ruleY + 44;
  const maxLines = Math.max(1, Math.min(7, Math.floor((CONTENT_BOTTOM - readTop) / 54)));
  const read = bodyText(brand, f.body, { y: readTop, size: 38, lineHeight: 54, maxLines, fill: c.text });
  return frame(brand, { kicker: f.kicker, meta: f.date, source: f.source }, `${hung.svg}${head.svg}${hairline(ruleY, c.rule, { width: 96 })}${read.svg}`);
}

/** Question: the question large, closing in italic, the context under it. */
export function renderQuestion(brand, f) {
  const head = headline(brand, f.headline, { y: CONTENT_TOP + 40, sizes: [108, 96, 86, 78, 70, 62, 56], maxLines: 6, maxHeight: 680 });
  const bodyTop = CONTENT_TOP + 40 + head.height + 56;
  const maxLines = Math.max(0, Math.min(5, Math.floor((CONTENT_BOTTOM - bodyTop) / 50)));
  const body = bodyText(brand, f.body, { y: bodyTop, size: 35, lineHeight: 50, maxLines });
  return frame(brand, { kicker: f.kicker, meta: f.date, source: f.source }, `${head.svg}${body.svg}`);
}

/** A quotation set wholly in the emphasis face under its opening mark. */
function quotation(brand, text, { y, sizes, maxLines, maxHeight, markFill, markSize = 200 }) {
  const e = emphasisRole(brand);
  const d = T(brand).display;
  const mark = `<text x="${X - 6}" y="${y + Math.round(markSize * 0.75)}" font-family="${esc(e.family)}" font-weight="${e.weight}"${e.italic ? ' font-style="italic"' : ""} font-size="${markSize}" fill="${markFill}">“</text>`;
  const lead = Math.round(markSize * 0.95);
  const top = y + lead;
  const fit = (() => {
    for (const size of sizes) {
      const wrapped = wrapText(text, { width: CONTENT_W, size, weight: e.weight, letterSpacing: e.tracking * size, maxLines, family: e.family, italic: e.italic });
      const lineHeight = Math.round(size * Math.max(1.06, d.leading));
      if (!wrapped.overflow && wrapped.lines.length * lineHeight <= maxHeight - lead) return { ...wrapped, size, lineHeight };
    }
    const size = sizes[sizes.length - 1];
    const lineHeight = Math.round(size * Math.max(1.06, d.leading));
    return { ...wrapText(text, { width: CONTENT_W, size, weight: e.weight, letterSpacing: e.tracking * size, maxLines: Math.max(1, Math.floor((maxHeight - lead) / lineHeight)), family: e.family, italic: e.italic }), size, lineHeight };
  })();
  const svg = mark + lines(fit.lines, { y: top + fit.size * 0.8, lineHeight: fit.lineHeight, size: fit.size, role: e, weight: e.weight, fill: brand.colors.text, italic: e.italic, tracking: e.tracking });
  return { svg, height: lead + fit.lines.length * fit.lineHeight };
}

/**
 * Quote card. A direct quote (verified verbatim) hangs under an ink mark; a
 * paraphrase under a quiet one, and says so; a house line has no marks and
 * closes in italic like a headline.
 */
export function renderQuote(brand, f) {
  const c = brand.colors;
  const kind = ["direct", "paraphrase", "house_line"].includes(f.quoteKind) ? f.quoteKind : "house_line";
  let inner;
  let height;
  if (kind === "house_line") {
    const head = headline(brand, f.quote, { y: CONTENT_TOP + 60, sizes: [100, 90, 80, 72, 64, 58, 52], maxLines: 7, maxHeight: 700 });
    inner = head.svg;
    height = 60 + head.height;
  } else {
    const q = quotation(brand, f.quote, { y: CONTENT_TOP, sizes: [80, 72, 66, 60, 54, 48, 44], maxLines: 8, maxHeight: CONTENT_BOTTOM - CONTENT_TOP - 90, markFill: kind === "direct" ? c.text : c.textMuted });
    inner = q.svg;
    height = q.height;
  }
  const by = kind === "paraphrase" ? `Paraphrasing ${f.attribution}` : f.attribution;
  if (by) inner += label(brand, `— ${by}`, { y: CONTENT_TOP + height + 64, size: 24, fill: c.textMuted, quiet: false });
  // The attribution already names the source: don't credit it twice.
  const credited = f.source && String(f.attribution || "").toLowerCase().includes(String(f.source).toLowerCase());
  return frame(brand, { kicker: f.kicker, meta: f.date, source: credited ? "" : f.source }, inner);
}

/** A figure set large in the display face; returns { svg, baseline }. */
function figure(brand, text, { y, sizes }) {
  const d = T(brand).display;
  const fit = fitText(String(text || ""), { width: CONTENT_W, sizes, weight: d.weight, maxLines: 1, letterSpacingEm: Math.min(d.tracking, -0.03), family: d.family });
  const baseline = y + fit.size * 0.78;
  return { svg: lines(fit.lines, { y: baseline, lineHeight: fit.size, size: fit.size, role: d, fill: brand.colors.text, tracking: Math.min(d.tracking, -0.03) }), baseline };
}

/** Stat: one figure, an ink rule, the sentence that explains it. */
export function renderStat(brand, f) {
  const c = brand.colors;
  const fig = figure(brand, f.stat || f.headline, { y: CONTENT_TOP + 30, sizes: [320, 280, 240, 200, 170, 140, 116, 96] });
  const ruleY = Math.round(fig.baseline + 64);
  const sentence = headline(brand, f.body || f.headline, { y: ruleY + 56, sizes: [64, 58, 52, 48, 44, 40], maxLines: 6, maxHeight: CONTENT_BOTTOM - ruleY - 56, emphasize: false });
  return frame(brand, { kicker: f.kicker, meta: f.date, source: f.source }, `${fig.svg}${hairline(ruleY, c.rule, { width: 96 })}${sentence.svg}`);
}

/** Brief: a title closing in italic and up to four numbered points between hairlines. */
export function renderBrief(brand, f) {
  const c = brand.colors;
  const b = T(brand).body;
  const points = (Array.isArray(f.points) ? f.points : []).filter(Boolean).slice(0, 4);
  const title = headline(brand, f.headline, { y: CONTENT_TOP, sizes: [80, 72, 64, 58, 52, 46], maxLines: 3, maxHeight: 260 });
  const top = CONTENT_TOP + title.height + 56;
  const textX = X + 84;
  const width = RIGHT - textX;
  let layout = null;
  for (const size of [38, 35, 32, 29, 27]) {
    const lineHeight = Math.round(size * 1.34);
    const rows = points.map((point) => wrapText(point, { width, size, weight: b.weight, maxLines: 4, family: b.family }));
    const height = rows.reduce((sum, row) => sum + row.lines.length * lineHeight + 64, 0);
    layout = { size, lineHeight, rows };
    if (top + height <= CONTENT_BOTTOM && rows.every((row) => !row.overflow)) break;
  }
  let y = top;
  let rows = "";
  layout.rows.forEach((row, i) => {
    rows += hairline(y, c.line);
    const first = y + 36 + layout.size * 0.8;
    rows += label(brand, String(i + 1).padStart(2, "0"), { y: Math.round(first), size: 24, fill: c.textMuted });
    rows += lines(row.lines, { x: textX, y: first, lineHeight: layout.lineHeight, size: layout.size, role: b, fill: c.text });
    y += row.lines.length * layout.lineHeight + 64;
  });
  return frame(brand, { kicker: f.kicker, meta: f.date, source: f.source }, `${title.svg}${rows}`);
}

/** Carousel: cover, value slides and a close, each frame with its own photo when it has one. */
export function renderCarousel(brand, f) {
  const c = brand.colors;
  const slides = Array.isArray(f.slides) ? f.slides.slice(0, 6) : [];
  const total = slides.length + 2;
  const framePhoto = (k) => (k === 0 ? f.photo : f.slidePhotos?.[k - 1]) || null;
  const count = (k) => `${k + 1} / ${total}`;
  const out = [];

  // Cover: the story's headline, so it carries the source credit.
  {
    const photo = framePhoto(0);
    let inner = "";
    if (photo?.href) {
      const { hung, head } = plateAndHeadline(brand, photo, f.coverHook, { heights: [540, 480, 420, 360], sizes: PLATE_HEADLINE_SIZES, maxLines: 5, reserve: 70 });
      inner = hung.svg + head.svg;
    } else {
      inner = headline(brand, f.coverHook, { y: CONTENT_TOP, sizes: [124, 112, 100, 90, 80, 72, 64], maxLines: 6, maxHeight: CONTENT_BOTTOM - 90 - CONTENT_TOP }).svg;
    }
    inner += label(brand, "Swipe", { y: CONTENT_BOTTOM + 8, size: 22, fill: c.text, quiet: false });
    inner += arrow(X + 92, CONTENT_BOTTOM, 38, c.text, 2);
    out.push(frame(brand, { kicker: f.kicker, meta: count(0), source: f.source }, inner));
  }

  let beat = 0;
  slides.forEach((slide, i) => {
    const numbered = !(["stat", "quote"].includes(slide.kind) && slide.heading);
    if (numbered) beat += 1;
    out.push(frame(brand, { kicker: f.kicker, meta: count(i + 1) }, valueSlide(brand, slide, numbered ? beat : 0, framePhoto(i + 1))));
  });

  // Close: the line closes in italic; the arrow is drawn; the follow line is quiet.
  {
    const photo = framePhoto(total - 1);
    const line = f.cta || "Save this for later";
    const { hung, head: cta, top } = photo?.href
      ? plateAndHeadline(brand, photo, line, { heights: [470, 410, 350], sizes: [80, 72, 64, 58, 52], maxLines: 4, reserve: 150, gap: 40 })
      : { hung: { svg: "" }, top: CONTENT_TOP + 60, head: headline(brand, line, { y: CONTENT_TOP + 60, sizes: [104, 94, 84, 76, 68, 60], maxLines: 4, maxHeight: CONTENT_BOTTOM - CONTENT_TOP - 210 }) };
    const arrowY = Math.round(top + cta.height + 56);
    const follow = brand.handle ? `Follow ${brand.handle}` : brand.name;
    const b = T(brand).body;
    out.push(
      frame(
        brand,
        { kicker: f.kicker, meta: count(total - 1) },
        `${hung.svg}${cta.svg}${arrow(X, arrowY, 64, c.text, 3)}
  <text x="${X}" y="${arrowY + 82}" ${font(b)} font-size="32" fill="${c.textMuted}">${esc(follow)}</text>`
      )
    );
  }
  return out;
}

/**
 * One value slide. Its shape follows what it carries (a stat, a verified
 * quote, a beat with a heading, a sentence standing alone); a photo, when the
 * frame has one, hangs above it and the copy steps down to make room.
 */
function valueSlide(brand, slide, number, photo) {
  const c = brand.colors;
  const kind = ["beat", "stat", "quote"].includes(slide.kind) ? slide.kind : "beat";
  let top = CONTENT_TOP;
  let hung = { svg: "" };
  if (photo?.href) {
    hung = plate(brand, photo, { y: CONTENT_TOP, height: kind === "quote" ? 380 : 460 });
    top = hung.bottom + 34;
  }

  if (kind === "stat" && slide.heading) {
    const fig = figure(brand, slide.heading, { y: top, sizes: photo?.href ? [180, 150, 124, 100, 84] : [300, 260, 220, 180, 150, 124, 100] });
    const ruleY = Math.round(fig.baseline + 52);
    const sentence = bodyText(brand, slide.body, { y: ruleY + 40, size: photo?.href ? 34 : 42, lineHeight: photo?.href ? 48 : 58, maxLines: Math.max(1, Math.floor((CONTENT_BOTTOM - ruleY - 40) / (photo?.href ? 48 : 58))), fill: c.text });
    return `${hung.svg}${fig.svg}${hairline(ruleY, c.rule, { width: 96 })}${sentence.svg}`;
  }
  if (kind === "quote" && slide.heading) {
    const qTop = photo?.href ? top : top - 40;
    const q = quotation(brand, slide.heading, { y: qTop, sizes: photo?.href ? [56, 50, 46, 42, 38] : [76, 68, 62, 56, 50, 46], maxLines: 7, maxHeight: CONTENT_BOTTOM - qTop - 60, markFill: c.text, markSize: photo?.href ? 120 : 200 });
    const by = slide.body ? label(brand, `— ${slide.body}`, { y: Math.round(qTop + q.height + 58), size: 24, quiet: false }) : "";
    return `${hung.svg}${q.svg}${by}`;
  }
  const index = number ? label(brand, String(number).padStart(2, "0"), { y: top + 22, size: 24, fill: c.textMuted }) : "";
  const textTop = top + (number ? 64 : 0);
  if (!slide.heading) {
    const said = headline(brand, slide.body, { y: textTop, sizes: photo?.href ? [56, 50, 46, 42, 38] : [72, 64, 58, 52, 46, 42], maxLines: 9, maxHeight: CONTENT_BOTTOM - textTop, emphasize: false });
    return `${hung.svg}${index}${said.svg}`;
  }
  const heading = headline(brand, slide.heading, { y: textTop, sizes: photo?.href ? [60, 54, 48, 44] : [80, 72, 64, 58, 52, 48], maxLines: 4, maxHeight: Math.min(380, CONTENT_BOTTOM - textTop - 60), emphasize: false });
  const bodyTop = textTop + heading.height + 30;
  const size = photo?.href ? 32 : 37;
  const lineHeight = photo?.href ? 46 : 54;
  const text = bodyText(brand, slide.body, { y: bodyTop, size, lineHeight, maxLines: Math.max(0, Math.min(8, Math.floor((CONTENT_BOTTOM - bodyTop) / lineHeight))) });
  return `${hung.svg}${index}${heading.svg}${text.svg}`;
}

export function render(templateKey, brand, fields) {
  switch (templateKey) {
    case "gallery_carousel":
      return renderCarousel(brand, fields);
    case "gallery_quote":
      return [renderQuote(brand, fields)];
    case "gallery_take":
      return [renderTake(brand, fields)];
    case "gallery_question":
      return [renderQuestion(brand, fields)];
    case "gallery_stat":
      return [renderStat(brand, fields)];
    case "gallery_brief":
      return [renderBrief(brand, fields)];
    default:
      return [renderSignal(brand, fields)];
  }
}
