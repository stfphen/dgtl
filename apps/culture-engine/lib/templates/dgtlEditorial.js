// Culture Engine — the DGTL editorial template pack (1080 x 1350, 4:5 portrait).
// On a 9:16 canvas (story, reel) the ground fills the frame and these layouts
// sit inside its safe zone (common.js place()).
//
// Built from the DGTL brand kit's emphasis hierarchy:
//   1. one accent moment per graphic: the last word of the headline, the
//      opening mark of a verified quote, or the CTA arrow (never two)
//   2. big white Manrope 800 with tight tracking carries the weight
//   3. supporting copy is muted (#D0D0D0, then #8a8a8a); kickers are gold-tan,
//      uppercase, letterspaced 0.15em
//   4. near-invisible structure: #2a2a2a hairlines, a black ground with a
//      barely-there vignette and (optionally) the brand spark as a ghost
//      watermark at 5% opacity
// Colours and type arrive resolved (lib/settings.js resolveCultureBrand), so
// another desk can use this pack in its own palette and its own type: the
// brand's type roles (display, body, label, number) replace the Manrope
// weights above, every weight capped at the brand's maximum, and a brand that
// rules out gradients turns the vignette off.
//
// Seven templates, so a feed of them does not read as one template repeated:
// Signal (news), Take (opinion), Question (open question), Quote, Stat (one
// figure), Brief (three numbered points) and Carousel, whose value slides
// change shape with what they carry: a beat (heading and body, or a whole
// sentence standing as a statement), a stat or a verified quote. Signal also
// comes as a Poster (headline at the top) and a Split (photo above, copy
// below), Take as a Split, and the Quote and Stat cards as a Backdrop over a
// photo (LAYOUTS).

import { SPARK_SVG } from "../vendor/brandAssets.js";
import { fitText, wrapText } from "../fonts.js";
import { DEFAULT_TYPE } from "../settings.js";
import { esc, loadLogo, place, shortDate, textLines, upper } from "./common.js";

export const WIDTH = 1080;
export const HEIGHT = 1350;
const X = 88;
const RIGHT = WIDTH - 88;
const CONTENT_W = RIGHT - X;
const HEADER_Y = 104;
const HEADER_RULE = 140;
const FOOTER_RULE = 1214;
const CONTENT_BOTTOM = 1120;
// Everything a reader has to see: the type between the margins, the footer
// mark and the photo credit up the right margin. The ghost question mark and
// the watermark are not in it.
export const CONTENT_BOX = { left: 80, top: 80, right: 1048, bottom: 1300 };
const placement = (brand) => place(brand, { width: WIDTH, height: HEIGHT }, CONTENT_BOX);

export const TEMPLATES = [
  { key: "dgtl_signal", name: "Signal", assetType: "post", description: "News post: kicker, accent-word headline, context, source." },
  { key: "dgtl_take", name: "Take", assetType: "post", description: "Opinion post: a big hook and the desk's read on it." },
  { key: "dgtl_question", name: "Question", assetType: "post", description: "Open question post: the question big, the context under it. Built for comments; written by a model only." },
  { key: "dgtl_quote", name: "Quote", assetType: "quote_card", description: "A verified line (gold quote mark) or a house line (accent word)." },
  { key: "dgtl_stat", name: "Stat", assetType: "stat_card", description: "One figure from the source, set huge, and the sentence that explains it." },
  { key: "dgtl_brief", name: "Brief", assetType: "brief", description: "The story at a glance: a title and three numbered points on one card." },
  { key: "dgtl_carousel", name: "Carousel", assetType: "carousel", description: "Cover, 2-6 value slides (beat, statement, stat or quote), CTA slide. Built for saves." }
];

// Templates that can carry a licensed stock photo (lib/media.js). The quote
// and stat cards carry one only in their Backdrop layout; the question and
// brief cards and the carousel's inside slides stay typographic.
export const PHOTO_TEMPLATES = ["dgtl_signal", "dgtl_take", "dgtl_quote", "dgtl_stat", "dgtl_carousel"];

// The shapes a template can take (lib/render.js resolveLayout). The first is
// the template's original look; new graphics rotate among those that fit.
export const LAYOUTS = {
  dgtl_signal: [
    { key: "standard", name: "Standard", photo: "optional", description: "Bottom-anchored headline and context, like a magazine cover line. A photo fills the frame." },
    { key: "poster", name: "Poster", photo: "optional", description: "The headline set huge at the top, the context at the foot. A photo fills the frame between them." },
    { key: "split", name: "Split", photo: "required", description: "The photo across the top half, edge to edge; the headline and context on the ground below." }
  ],
  dgtl_take: [
    { key: "standard", name: "Standard", photo: "optional", description: "The hook, a short rule, then the read." },
    { key: "split", name: "Split", photo: "required", description: "The photo across the top, the hook and the read below it." }
  ],
  dgtl_quote: [
    { key: "standard", name: "Standard", photo: "none", description: "The line on the ground, typographic." },
    { key: "backdrop", name: "Backdrop", photo: "required", description: "The line over a photo under a deep scrim." }
  ],
  dgtl_stat: [
    { key: "standard", name: "Standard", photo: "none", description: "The figure huge on the ground, typographic." },
    { key: "backdrop", name: "Backdrop", photo: "required", description: "The figure over a photo under a deep scrim." }
  ]
};

export function templateKeyFor(assetType, format = "") {
  if (assetType === "quote_card") return "dgtl_quote";
  if (assetType === "carousel") return "dgtl_carousel";
  if (assetType === "stat_card") return "dgtl_stat";
  if (assetType === "brief") return "dgtl_brief";
  if (/question/i.test(format)) return "dgtl_question";
  return /take/i.test(format) ? "dgtl_take" : "dgtl_signal";
}

// Type roles. Label tracking is written for 0.15em; a brand's own tracking scales it.
const T = (brand) => brand.type || DEFAULT_TYPE;
const track = (brand, px) => ((px * T(brand).label.tracking) / 0.15).toFixed(2);
const labelText = (brand, value) => (T(brand).label.case === "upper" ? upper(value) : String(value || ""));
const displayText = (brand, value) => (T(brand).display.case === "upper" ? upper(value) : String(value || ""));
const font = (role, weight) => `font-family="${esc(role.family)}" font-weight="${weight ?? role.weight}"`;

const SPARK = (() => {
  const viewBox = /viewBox="([^"]+)"/.exec(SPARK_SVG)?.[1].split(/\s+/).map(Number) || [0, 0, 1, 1];
  const d = /\sd="([^"]+)"/.exec(SPARK_SVG)?.[1] || "";
  return { x: viewBox[0], y: viewBox[1], width: viewBox[2], height: viewBox[3], d };
})();

// Sized to the canvas height, so it bleeds off the top and bottom of a 9:16
// frame as it does off this pack's own; its centre line stays where it is.
function watermark(brand, p) {
  if (brand.watermark !== "spark" || !SPARK.d) return "";
  const k = p.height / HEIGHT;
  const h = 1560 * k;
  const scale = h / SPARK.height;
  const left = Math.round(470 - (SPARK.width * scale * (1 - 1 / k)) / 2);
  const top = Math.round(-150 * k);
  const cx = left + (SPARK.width * scale) / 2;
  const cy = top + h / 2;
  return `<g transform="rotate(14 ${cx.toFixed(0)} ${cy.toFixed(0)})"><path transform="translate(${left} ${top}) scale(${scale.toFixed(4)}) translate(${-SPARK.x} ${-SPARK.y})" d="${SPARK.d}" fill="${brand.colors.accent}" fill-opacity="0.05"/></g>`;
}

function footer(brand) {
  const c = brand.colors;
  const logo = loadLogo(brand.logo);
  const logoH = 50;
  const mark = logo
    ? `<image href="${logo.href}" x="${X}" y="${FOOTER_RULE + 34}" width="${(logoH * logo.aspect).toFixed(1)}" height="${logoH}" preserveAspectRatio="xMinYMid meet"/>`
    : `<text x="${X}" y="${FOOTER_RULE + 74}" ${font(T(brand).number)} font-size="40" letter-spacing="-0.8" fill="${c.text}">${esc(brand.logoText)}</text>`;
  const handle = brand.handle
    ? `<text x="${RIGHT}" y="${FOOTER_RULE + 70}" text-anchor="end" ${font(T(brand).body, T(brand).body.strong)} font-size="24" fill="${c.textDim}">${esc(brand.handle)}</text>`
    : "";
  return `<rect x="${X}" y="${FOOTER_RULE}" width="${CONTENT_W}" height="1" fill="${c.line}"/>${mark}${handle}`;
}

function header(brand, kicker, meta) {
  const c = brand.colors;
  const label = T(brand).label;
  return `<text x="${X}" y="${HEADER_Y}" ${font(label)} font-size="24" letter-spacing="${track(brand, 3.6)}" fill="${c.kicker}">${esc(labelText(brand, kicker))}</text>
  <text x="${RIGHT}" y="${HEADER_Y}" text-anchor="end" ${font(label, label.quiet)} font-size="22" letter-spacing="${track(brand, 2)}" fill="${c.textDim}">${esc(labelText(brand, meta))}</text>
  <rect x="${X}" y="${HEADER_RULE}" width="${CONTENT_W}" height="1" fill="${c.line}"/>`;
}

// A photo fills the frame under a scrim in the background colour, heaviest
// where the text sits, so white type keeps its contrast. No accent colour.
const SCRIMS = {
  // Dark behind the header row, clearest through the middle, near-solid under the copy.
  // The middle never drops below ~0.5, so large white type holds 3:1 even on a near-white photo.
  bottom: [[0, 0.86], [0.11, 0.74], [0.24, 0.52], [0.42, 0.6], [0.64, 0.88], [1, 0.97]],
  even: [[0, 0.8], [0.5, 0.78], [1, 0.94]],
  // Poster: near-solid under the headline in the top half, the photo clear
  // through the lower middle, solid again under the context at the foot.
  top: [[0, 0.92], [0.4, 0.84], [0.52, 0.42], [0.63, 0.28], [0.74, 0.5], [0.82, 0.9], [1, 0.97]],
  // Backdrop: a quote or a figure set over the frame keeps 3:1 where the type is, lighter below it.
  deep: [[0, 0.86], [0.5, 0.78], [0.78, 0.62], [1, 0.93]]
};

// The stops are written for this pack's canvas; p.stop() keeps them under the
// same type on a taller one, where the scrim holds its end values to the edges.
function photoLayer(brand, photo, scrim, p) {
  const stops = SCRIMS[scrim] || SCRIMS.bottom;
  return `<defs><linearGradient id="scrim" x1="0" y1="0" x2="0" y2="1">${stops.map(([o, a]) => `<stop offset="${p.stop(o)}" stop-color="${brand.colors.background}" stop-opacity="${a}"/>`).join("")}</linearGradient></defs>
  <image href="${photo.href}" x="0" y="0" width="${p.width}" height="${p.height}" preserveAspectRatio="xMidYMid slice"/>
  <rect width="${p.width}" height="${p.height}" fill="url(#scrim)"/>`;
}

// The credit runs up the right margin, clear of every text block.
function photoCreditMark(brand, credit) {
  const text = credit.length > 56 ? `${credit.slice(0, 55)}…` : credit;
  return `<text transform="translate(${WIDTH - 38} ${FOOTER_RULE - 24}) rotate(-90)" ${font(T(brand).label, T(brand).label.quiet)} font-size="17" letter-spacing="${track(brand, 1.4)}" fill="${brand.colors.textMuted}" fill-opacity="0.85">${esc(labelText(brand, text))}</text>`;
}

// Split: the photo across the top, edge to edge, ending in a hard edge on the
// ground. A short scrim keeps the header row readable over it; the credit sits
// under the photo's edge like a caption. It is drawn inside the placement, in
// the layout's own coordinates, so on a 9:16 canvas the photo still starts at
// the frame's top and side edges (p.top, p.left, p.right) and ends on the same
// line of the layout. A pixel of overdraw there hides the rounding seam.
const SPLIT_H = 580;
function splitLayer(brand, photo, p) {
  const c = brand.colors;
  const left = p.tall ? Math.floor(p.left) - 1 : 0;
  const top = p.tall ? Math.floor(p.top) - 1 : 0;
  const width = (p.tall ? Math.ceil(p.right) + 1 : WIDTH) - left;
  const height = SPLIT_H - top;
  // The scrim's stops are written for the photo's own 580px; they stay under the header row.
  const stop = (o) => Number(((o * SPLIT_H - top) / height).toFixed(4));
  return `<defs><clipPath id="split"><rect x="${left}" y="${top}" width="${width}" height="${height}"/></clipPath>
    <linearGradient id="splitScrim" x1="0" y1="0" x2="0" y2="1"><stop offset="${stop(0)}" stop-color="${c.background}" stop-opacity="0.88"/><stop offset="${stop(0.3)}" stop-color="${c.background}" stop-opacity="0.4"/><stop offset="${stop(0.62)}" stop-color="${c.background}" stop-opacity="0"/></linearGradient></defs>
  <image href="${photo.href}" x="${left}" y="${top}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice" clip-path="url(#split)"/>
  <rect x="${left}" y="${top}" width="${width}" height="${height}" fill="url(#splitScrim)"/>`;
}

function splitCredit(brand, credit) {
  if (!credit) return "";
  const text = credit.length > 72 ? `${credit.slice(0, 71)}…` : credit;
  return `<text x="${RIGHT}" y="${SPLIT_H + 36}" text-anchor="end" ${font(T(brand).label, T(brand).label.quiet)} font-size="17" letter-spacing="${track(brand, 1.4)}" fill="${brand.colors.textDim}">${esc(labelText(brand, text))}</text>`;
}

// The ground is drawn to the canvas; the layout (credit, header, copy, footer)
// goes inside the placement, which is the identity on this pack's own canvas.
function frame(brand, { kicker, meta, photo, scrim }, inner) {
  const c = brand.colors;
  const p = placement(brand);
  if (photo?.href && scrim === "split") {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${p.width}" height="${p.height}" viewBox="0 0 ${p.width} ${p.height}">
  <rect width="${p.width}" height="${p.height}" fill="${c.background}"/>
  ${p.open}
  ${splitLayer(brand, photo, p)}
  ${splitCredit(brand, photo.credit)}
  ${header(brand, kicker, meta)}
  ${inner}
  ${footer(brand)}
  ${p.close}
</svg>`;
  }
  const ground = photo?.href
    ? photoLayer(brand, photo, scrim, p)
    : brand.vignette === false
      ? `<rect width="${p.width}" height="${p.height}" fill="${c.background}"/>
  ${watermark(brand, p)}`
      : `<defs>
    <radialGradient id="vignette" cx="0.15" cy="0.05" r="1.05">
      <stop offset="0" stop-color="${c.surfaceRaised}" stop-opacity="1"/>
      <stop offset="0.55" stop-color="${c.background}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${p.width}" height="${p.height}" fill="${c.background}"/>
  <rect width="${p.width}" height="${p.height}" fill="url(#vignette)"/>
  ${watermark(brand, p)}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${p.width}" height="${p.height}" viewBox="0 0 ${p.width} ${p.height}">
  ${photo?.href ? `<rect width="${p.width}" height="${p.height}" fill="${c.background}"/>` : ""}
  ${ground}
  ${p.open}
  ${photo?.href && photo.credit ? photoCreditMark(brand, photo.credit) : ""}
  ${header(brand, kicker, meta)}
  ${inner}
  ${footer(brand)}
  ${p.close}
</svg>`;
}

function sourceLine(brand, sourceName) {
  if (!sourceName) return "";
  return `<text x="${X}" y="${FOOTER_RULE - 44}" ${font(T(brand).label)} font-size="20" letter-spacing="${track(brand, 3)}" fill="${brand.colors.textDim}">${esc(labelText(brand, `Source · ${sourceName}`))}</text>`;
}

function headline(brand, text, { y, sizes, maxLines, accent = true, width = CONTENT_W }) {
  const d = T(brand).display;
  const fit = fitText(displayText(brand, text), { width, sizes, weight: d.weight, maxLines, letterSpacingEm: d.tracking, family: d.family });
  const lineHeight = Math.round(fit.size * d.leading);
  const svg = textLines(fit.lines, {
    x: X,
    y: y + fit.size * 0.8,
    lineHeight,
    size: fit.size,
    weight: d.weight,
    fill: brand.colors.text,
    letterSpacing: (d.tracking * fit.size).toFixed(2),
    family: d.family,
    accent: accent ? brand.colors.accent : null
  });
  return { svg, height: fit.lines.length * lineHeight, size: fit.size, overflow: fit.overflow };
}

// A sentence set large as the slide's whole message: the display face a step
// lighter, white, in its own case, no accent.
function statement(brand, text, { y, sizes = [64, 58, 52, 48, 44, 40], maxLines = 9, width = CONTENT_W - 40 }) {
  if (!text) return { svg: "", height: 0, size: sizes[sizes.length - 1] };
  const d = T(brand).display;
  const weight = Math.min(700, d.weight);
  const fit = fitText(String(text), { width, sizes, weight, maxLines, letterSpacingEm: -0.01, family: d.family });
  const lineHeight = Math.round(fit.size * 1.2);
  const svg = textLines(fit.lines, {
    x: X,
    y: y + fit.size * 0.8,
    lineHeight,
    size: fit.size,
    weight,
    fill: brand.colors.text,
    letterSpacing: (-0.01 * fit.size).toFixed(2),
    family: d.family
  });
  return { svg, height: fit.lines.length * lineHeight, size: fit.size };
}

// The rule under a Take's hook and a Stat's figure: the rule colour (gold-tan), never the accent.
const shortRule = (brand, y) => `<rect x="${X}" y="${y}" width="72" height="6" rx="3" fill="${brand.colors.rule || brand.colors.kicker}"/>`;

function body(brand, text, { y, size = 34, lineHeight = 48, maxLines, fill }) {
  if (!text || maxLines < 1) return { svg: "", height: 0 };
  const b = T(brand).body;
  const { lines } = wrapText(text, { width: CONTENT_W - 40, size, weight: b.weight, maxLines, family: b.family });
  return {
    svg: textLines(lines, { x: X, y: y + size * 0.8, lineHeight, size, weight: b.weight, fill: fill || brand.colors.textMuted, family: b.family }),
    height: lines.length * lineHeight
  };
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

/** News post, bottom-anchored like a magazine cover line. */
export function renderSignal(brand, f) {
  const sizes = [108, 100, 92, 84, 76, 68, 60];
  const head = headline(brand, f.headline, { y: 0, sizes, maxLines: 6 });
  const bodySize = 34;
  const gap = 44;
  const maxBodyLines = Math.max(0, Math.min(f.photo ? 3 : 5, Math.floor((CONTENT_BOTTOM - 220 - head.height - gap) / 48)));
  const bodyText = body(brand, f.body, { y: 0, maxLines: maxBodyLines, size: bodySize });
  const blockHeight = head.height + (bodyText.height ? gap + bodyText.height : 0);
  const top = Math.max(220, CONTENT_BOTTOM - blockHeight);
  const placedHead = headline(brand, f.headline, { y: top, sizes, maxLines: 6 });
  const placedBody = body(brand, f.body, { y: top + head.height + gap, maxLines: maxBodyLines, size: bodySize });
  return frame(brand, { kicker: f.kicker, meta: f.date, photo: f.photo }, `${placedHead.svg}${placedBody.svg}${sourceLine(brand, f.source)}`);
}

/** A headline that fits `room` px tall: the largest size whose lines fit, stepping down. */
function headlineIn(brand, text, { y, sizes, maxLines, room, accent = true }) {
  let head = null;
  for (let i = 0; i < sizes.length; i += 1) {
    head = headline(brand, text, { y, sizes: sizes.slice(i), maxLines, accent });
    if (head.height <= room) break;
  }
  return head;
}

/**
 * Poster: the hierarchy flipped. The headline is set huge at the top under
 * the header, a short rule closes it, and the context sits at the foot. Over
 * a photo the scrim is heaviest where the type is and clearest between.
 */
export function renderPoster(brand, f) {
  const top = 236;
  const bodySize = 34;
  const sized = body(brand, f.body, { y: 0, maxLines: 3, size: bodySize });
  const bodyTop = CONTENT_BOTTOM - sized.height;
  // Over a photo the headline keeps to the top half, so the picture shows below it.
  const room = f.photo?.href ? 640 - top : (sized.height ? bodyTop - 96 : CONTENT_BOTTOM - 40) - top;
  const head = headlineIn(brand, f.headline, { y: top, sizes: [140, 128, 116, 104, 94, 84, 76, 68], maxLines: 5, room });
  const placedBody = body(brand, f.body, { y: bodyTop, maxLines: 3, size: bodySize, fill: f.photo?.href ? brand.colors.text : undefined });
  return frame(brand, { kicker: f.kicker, meta: f.date, photo: f.photo, scrim: "top" }, `${head.svg}${shortRule(brand, top + head.height + 36)}${placedBody.svg}${sourceLine(brand, f.source)}`);
}

/** Split: the photo across the top, edge to edge; the headline and context on the ground below. */
export function renderSplitSignal(brand, f) {
  if (!f.photo?.href) return renderSignal(brand, f);
  const top = SPLIT_H + 72;
  // The headline leaves the context room for at least two lines.
  const head = headlineIn(brand, f.headline, { y: top, sizes: [96, 88, 80, 72, 64, 58, 52], maxLines: 4, room: CONTENT_BOTTOM - top - (f.body ? 36 + 2 * 48 : 0) });
  const gap = 36;
  const maxBodyLines = Math.max(0, Math.min(3, Math.floor((CONTENT_BOTTOM - top - head.height - gap) / 48)));
  const placedBody = body(brand, f.body, { y: top + head.height + gap, maxLines: maxBodyLines });
  return frame(brand, { kicker: f.kicker, meta: f.date, photo: f.photo, scrim: "split" }, `${head.svg}${placedBody.svg}${sourceLine(brand, f.source)}`);
}

/** Split take: the photo across the top, then the hook, a short rule and the read. */
export function renderSplitTake(brand, f) {
  if (!f.photo?.href) return renderTake(brand, f);
  const top = SPLIT_H + 72;
  // A take without its read is a headline: the hook leaves room for three lines of it.
  const head = headlineIn(brand, f.headline, { y: top, sizes: [92, 84, 76, 68, 60, 54, 50], maxLines: 3, room: CONTENT_BOTTOM - top - (f.body ? 72 + 3 * 48 : 36) });
  const ruleY = top + head.height + 36;
  const maxLines = Math.max(0, Math.min(4, Math.floor((CONTENT_BOTTOM - ruleY - 40) / 48)));
  const read = body(brand, f.body, { y: ruleY + 36, maxLines });
  return frame(brand, { kicker: f.kicker, meta: f.date, photo: f.photo, scrim: "split" }, `${head.svg}${shortRule(brand, ruleY)}${read.svg}${sourceLine(brand, f.source)}`);
}

/**
 * Opinion post: a top-anchored hook, a short rule, then the read. The hook
 * gives up lines (and size) until the read has room for three lines: a Take
 * without its read is just a headline.
 */
export function renderTake(brand, f) {
  const top = 236;
  let placed = null;
  for (const maxLines of [6, 5, 4, 3]) {
    const head = headline(brand, f.headline, { y: top, sizes: [120, 110, 100, 90, 80, 70, 62], maxLines });
    if (head.overflow && placed) break;
    const ruleY = top + head.height + 52;
    placed = { head, ruleY, maxBodyLines: Math.max(0, Math.min(6, Math.floor((CONTENT_BOTTOM - ruleY - 48) / 54))) };
    if (!f.body || placed.maxBodyLines >= 3) break;
  }
  const { head, ruleY, maxBodyLines } = placed;
  const read = body(brand, f.body, { y: ruleY + 44, size: 38, lineHeight: 54, maxLines: maxBodyLines });
  return frame(brand, { kicker: f.kicker, meta: f.date, photo: f.photo, scrim: "even" }, `${head.svg}${shortRule(brand, ruleY)}${read.svg}${sourceLine(brand, f.source)}`);
}

/**
 * Open question: a tall ghost question mark as structure, the question
 * bottom-anchored with its last word as the accent, the context under it.
 */
export function renderQuestion(brand, f) {
  const c = brand.colors;
  const glyph = `<text x="${RIGHT + 24}" y="900" text-anchor="end" ${font(T(brand).number)} font-size="900" fill="${c.surfaceRaised}" stroke="${c.line}" stroke-width="2">?</text>`;
  const sizes = [104, 96, 88, 80, 72, 64, 58];
  const head = headline(brand, f.headline, { y: 0, sizes, maxLines: 5 });
  const gap = 40;
  const maxBodyLines = Math.max(0, Math.min(4, Math.floor((CONTENT_BOTTOM - 260 - head.height - gap) / 48)));
  const context = body(brand, f.body, { y: 0, maxLines: maxBodyLines });
  const top = Math.max(260, CONTENT_BOTTOM - head.height - (context.height ? gap + context.height : 0));
  const placedHead = headline(brand, f.headline, { y: top, sizes, maxLines: 5 });
  const placedBody = body(brand, f.body, { y: top + head.height + gap, maxLines: maxBodyLines });
  return frame(brand, { kicker: f.kicker, meta: f.date }, `${glyph}${placedHead.svg}${placedBody.svg}${sourceLine(brand, f.source)}`);
}

// A figure in the number face, as large as one line allows, in the accent.
function figureLine(brand, text, { y, sizes }) {
  const n = T(brand).number;
  const fig = fitText(String(text || ""), { width: CONTENT_W, sizes, weight: n.weight, maxLines: 1, letterSpacingEm: -0.045, family: n.family });
  const baseline = y + fig.size * 0.8;
  const svg = textLines(fig.lines, { x: X - 4, y: baseline, lineHeight: fig.size, size: fig.size, weight: n.weight, fill: brand.colors.accent, letterSpacing: (-0.045 * fig.size).toFixed(2), family: n.family });
  return { svg, baseline };
}

/**
 * Stat card: one figure from the source, set as large as it will go (the
 * accent moment), a short rule, and the sentence that says what it counts.
 */
export function renderStat(brand, f) {
  const figure = figureLine(brand, f.stat, { y: 232, sizes: [340, 300, 260, 220, 190, 160, 130, 110] });
  const ruleY = Math.round(figure.baseline + 64);
  const room = FOOTER_RULE - 90 - (ruleY + 56);
  const line = statement(brand, f.headline, { y: ruleY + 56, sizes: [72, 66, 60, 54, 48, 42, 38], maxLines: Math.max(2, Math.floor(room / 56)) });
  // Backdrop layout: the same card over the photo, under a deep scrim.
  return frame(brand, { kicker: f.kicker, meta: f.date, photo: f.photo, scrim: "deep" }, `${figure.svg}${shortRule(brand, ruleY)}${line.svg}${sourceLine(brand, f.source)}`);
}

/**
 * Brief: a title (last word is the accent) and three numbered points between
 * hairlines. The point size steps down until every point fits whole.
 */
export function renderBrief(brand, f) {
  const c = brand.colors;
  const b = T(brand).body;
  const points = (Array.isArray(f.points) ? f.points : []).filter(Boolean).slice(0, 4);
  const title = headline(brand, f.headline, { y: 224, sizes: [84, 76, 68, 60, 54], maxLines: 3 });
  const top = 224 + title.height + 64;
  const textX = X + 96;
  const width = RIGHT - textX;
  let layout = null;
  for (const size of [40, 37, 34, 31, 28]) {
    const lineHeight = Math.round(size * 1.32);
    const rows = points.map((point) => wrapText(point, { width, size, weight: b.strong, maxLines: 4, family: b.family }));
    const height = rows.reduce((sum, row) => sum + row.lines.length * lineHeight + 72, 0);
    layout = { size, lineHeight, rows };
    if (top + height <= CONTENT_BOTTOM && rows.every((row) => !row.overflow)) break;
  }
  let y = top;
  let rowsSvg = "";
  layout.rows.forEach((row, i) => {
    rowsSvg += `<rect x="${X}" y="${y}" width="${CONTENT_W}" height="1" fill="${c.line}"/>`;
    const first = y + 40 + layout.size * 0.8;
    rowsSvg += `<text x="${X}" y="${first.toFixed(1)}" ${font(T(brand).number)} font-size="30" letter-spacing="2" fill="${c.kicker}">${String(i + 1).padStart(2, "0")}</text>`;
    rowsSvg += textLines(row.lines, { x: textX, y: first, lineHeight: layout.lineHeight, size: layout.size, weight: b.strong, fill: c.text, family: b.family });
    y += row.lines.length * layout.lineHeight + 72;
  });
  return frame(brand, { kicker: f.kicker, meta: f.date }, `${title.svg}${rowsSvg}${sourceLine(brand, f.source)}`);
}

/**
 * Quote card. A direct quote (verified verbatim against the source) gets the
 * gold opening mark; a paraphrase gets a quiet one and says so; a house line
 * has no marks and spends its accent on the last word instead.
 */
export function renderQuote(brand, f) {
  const c = brand.colors;
  const kind = ["direct", "paraphrase", "house_line"].includes(f.quoteKind) ? f.quoteKind : "house_line";
  let inner = "";
  let top = 300;
  if (kind !== "house_line") {
    inner += `<text x="${X - 8}" y="420" ${font(T(brand).number)} font-size="300" fill="${kind === "direct" ? c.accent : c.kicker}">“</text>`;
    top = 450;
  }
  const quote = headline(brand, f.quote, { y: top, sizes: [88, 80, 72, 64, 58, 52, 46], maxLines: 7, accent: kind === "house_line" });
  inner += quote.svg;
  const label = kind === "paraphrase" ? `Paraphrasing ${f.attribution}` : f.attribution;
  if (label) {
    inner += `<text x="${X}" y="${top + quote.height + 76}" ${font(T(brand).label)} font-size="26" letter-spacing="${track(brand, 3.2)}" fill="${c.textDim}">${esc(labelText(brand, `— ${label}`))}</text>`;
  }
  // The attribution already names the source: don't credit it twice.
  const credited = f.source && String(f.attribution || "").toLowerCase().includes(String(f.source).toLowerCase());
  // Backdrop layout: the same card over the photo, under a deep scrim.
  return frame(brand, { kicker: f.kicker, meta: f.date, photo: f.photo, scrim: "deep" }, `${inner}${credited ? "" : sourceLine(brand, f.source)}`);
}

/** Carousel: returns an array of slide SVGs (cover, value slides, CTA). */
export function renderCarousel(brand, f) {
  const c = brand.colors;
  const slides = Array.isArray(f.slides) ? f.slides.slice(0, 6) : [];
  const total = slides.length + 2;
  const out = [];

  // The cover carries the story's headline, so it carries the source credit too.
  const cover = headline(brand, f.coverHook, { y: 0, sizes: [128, 116, 104, 94, 84, 76, 68], maxLines: 6 });
  const coverTop = Math.max(240, 1010 - cover.height);
  out.push(
    frame(
      brand,
      { kicker: f.kicker, meta: `1/${total}`, photo: f.photo },
      `${headline(brand, f.coverHook, { y: coverTop, sizes: [128, 116, 104, 94, 84, 76, 68], maxLines: 6 }).svg}
      <text x="${X}" y="1112" ${font(T(brand).body, T(brand).label.weight)} font-size="28" fill="${c.textMuted}">Swipe →</text>
      ${sourceLine(brand, f.source)}`
    )
  );

  // Only beats carry a ghost index number, so they count among themselves:
  // a stat or a quote between them never leaves a gap (01, 02, 04).
  let beat = 0;
  slides.forEach((slide, i) => {
    const numbered = !(["stat", "quote"].includes(slide.kind) && slide.heading);
    if (numbered) beat += 1;
    out.push(frame(brand, { kicker: f.kicker, meta: `${i + 2}/${total}` }, valueSlide(brand, slide, beat - 1)));
  });

  // CTA: the arrow is this slide's accent moment, so the line itself stays white.
  const cta = headline(brand, f.cta || "Save this for later", { y: 0, sizes: [100, 90, 80, 72, 64], maxLines: 4, accent: false, width: CONTENT_W - 80 });
  const ctaTop = Math.max(300, 620 - cta.height / 2);
  const ctaPlaced = headline(brand, f.cta || "Save this for later", { y: ctaTop, sizes: [100, 90, 80, 72, 64], maxLines: 4, accent: false, width: CONTENT_W - 80 });
  const arrowY = ctaTop + ctaPlaced.height + ctaPlaced.size * 0.9;
  const follow = brand.handle ? `Follow ${brand.handle}` : brand.name;
  out.push(
    frame(
      brand,
      { kicker: f.kicker, meta: `${total}/${total}` },
      `${ctaPlaced.svg}
      <text x="${X}" y="${arrowY.toFixed(0)}" ${font(T(brand).number)} font-size="${ctaPlaced.size}" fill="${c.accent}">→</text>
      <text x="${X}" y="${(arrowY + 90).toFixed(0)}" ${font(T(brand).body, T(brand).body.strong)} font-size="30" fill="${c.textMuted}">${esc(follow)}</text>`
    )
  );
  return out;
}

/**
 * One carousel value slide. Its shape follows what it carries:
 *   stat:  the figure huge in the accent, the sentence under a short rule
 *   quote: a gold opening mark (quotes are verified before they get here)
 *   beat:  a ghost index number, then a heading and body bottom-anchored, or,
 *          with no heading, the sentence set large as a statement
 */
function valueSlide(brand, slide, i) {
  const c = brand.colors;
  const kind = ["beat", "stat", "quote"].includes(slide.kind) ? slide.kind : "beat";
  if (kind === "stat" && slide.heading) {
    const figure = figureLine(brand, slide.heading, { y: 236, sizes: [280, 240, 210, 180, 150, 124, 100] });
    const ruleY = Math.round(figure.baseline + 60);
    const line = statement(brand, slide.body, { y: ruleY + 56, sizes: [64, 58, 52, 46, 42, 38], maxLines: Math.max(2, Math.floor((CONTENT_BOTTOM - ruleY - 56) / 50)) });
    return `${figure.svg}${shortRule(brand, ruleY)}${line.svg}`;
  }
  if (kind === "quote" && slide.heading) {
    const mark = `<text x="${X - 8}" y="440" ${font(T(brand).number)} font-size="280" fill="${c.accent}">“</text>`;
    const quote = headline(brand, slide.heading, { y: 470, sizes: [80, 72, 64, 58, 52, 46], maxLines: 7, accent: false });
    const by = slide.body
      ? `<text x="${X}" y="${(470 + quote.height + 72).toFixed(0)}" ${font(T(brand).label)} font-size="26" letter-spacing="${track(brand, 3.2)}" fill="${c.textDim}">${esc(labelText(brand, `— ${slide.body}`))}</text>`
      : "";
    return `${mark}${quote.svg}${by}`;
  }
  const number = `<text x="${X - 6}" y="420" ${font(T(brand).number)} font-size="220" letter-spacing="-6" fill="${c.surfaceRaised}" stroke="${c.line}" stroke-width="2">${String(i + 1).padStart(2, "0")}</text>`;
  const minTop = 480;
  if (!slide.heading) {
    const sized = statement(brand, slide.body, { y: 0 });
    const top = Math.max(minTop, CONTENT_BOTTOM - sized.height);
    return `${number}${statement(brand, slide.body, { y: top }).svg}`;
  }
  const sizes = [76, 68, 60, 54, 48];
  const heading = headline(brand, slide.heading, { y: 0, sizes, maxLines: 4, accent: false });
  const maxLines = Math.min(9, Math.max(1, Math.floor((CONTENT_BOTTOM - minTop - heading.height - 40) / 56)));
  const text = body(brand, slide.body, { y: 0, size: 38, lineHeight: 56, maxLines });
  const top = Math.max(minTop, CONTENT_BOTTOM - heading.height - (text.height ? 40 + text.height : 0));
  const placedHeading = headline(brand, slide.heading, { y: top, sizes, maxLines: 4, accent: false });
  const placedText = body(brand, slide.body, { y: top + heading.height + 40, size: 38, lineHeight: 56, maxLines });
  return `${number}${placedHeading.svg}${placedText.svg}`;
}

export function render(templateKey, brand, fields) {
  const layout = fields.layout || "standard";
  // The quote and stat cards draw a photo only in their Backdrop layout.
  const backdrop = (f) => (layout === "backdrop" ? f : { ...f, photo: null });
  switch (templateKey) {
    case "dgtl_carousel":
      return renderCarousel(brand, fields);
    case "dgtl_quote":
      return [renderQuote(brand, backdrop(fields))];
    case "dgtl_take":
      return [layout === "split" ? renderSplitTake(brand, fields) : renderTake(brand, fields)];
    case "dgtl_question":
      return [renderQuestion(brand, fields)];
    case "dgtl_stat":
      return [renderStat(brand, backdrop(fields))];
    case "dgtl_brief":
      return [renderBrief(brand, fields)];
    default:
      if (layout === "poster") return [renderPoster(brand, fields)];
      if (layout === "split") return [renderSplitSignal(brand, fields)];
      return [renderSignal(brand, fields)];
  }
}
