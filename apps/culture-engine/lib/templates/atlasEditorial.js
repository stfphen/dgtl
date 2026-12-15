// Culture Engine — the "atlas_editorial" template pack (1080 x 1350, 4:5 portrait).
// On a 9:16 canvas (story, reel) the ground fills the frame and these layouts
// sit inside its safe zone (common.js place()).
//
// A quiet, private-client editorial look:
//   - three grounds that alternate by layout: dark (background), mid (surface)
//     and paper (paper / ink), so a grid of posts reads as a system, not a stack
//   - a serif headline whose last word turns italic in the accent colour: the
//     one accent moment per graphic (a verified quote spends it on the mark)
//   - a sans kicker behind a short rule, a typeset wordmark (or the desk's logo)
//     over a hairline footer, and the desk's domain on the right
//   - an optional fine-line globe cropped off the edge (brand.watermark
//     "globe") in place of photography, and an optional small tag (brand.tag)
//     so a concept never passes for a published post
// Colours and families arrive resolved (lib/settings.js resolveCultureBrand);
// this file holds geometry only and names no desk.
//
//   atlas_statement  post (news)     dark ground, globe, bottom-anchored headline
//   atlas_brief      post (take)     paper ground: headline, rule, the read
//   atlas_question   quote_card      mid ground, the line set large
//   atlas_carousel   carousel        mid cover, paper value slides, dark close

import { fitText, measureText, wrapText } from "../fonts.js";
import { esc, loadLogo, place, plainSlide, upper } from "./common.js";

export const WIDTH = 1080;
export const HEIGHT = 1350;
const PAD = 96;
const X = PAD;
const RIGHT = WIDTH - PAD;
const CONTENT_W = RIGHT - X;
const KICKER_Y = PAD + 26;
const CONTENT_TOP = 236;
const FOOT_RULE = 1166;
const FOOT_Y = 1250;
const SOURCE_Y = FOOT_RULE - 40;
const CONTENT_BOTTOM = FOOT_RULE - 72;
const CONTENT_BOTTOM_SOURCED = SOURCE_Y - 60;
// Everything a reader has to see: the kicker row down to the footer mark, and
// on a 9:16 canvas the concept tag, which moves in from the corner to sit
// above the kicker row. The globe is not in it.
const TAG_Y_TALL = 62;
export const CONTENT_BOX = { left: X, top: 44, right: RIGHT, bottom: 1264 };
const placement = (brand) => place(brand, { width: WIDTH, height: HEIGHT }, CONTENT_BOX);

export const TEMPLATES = [
  { key: "atlas_statement", name: "Statement", assetType: "post", description: "News post on the dark ground: kicker, serif headline with an italic accent word, context, source." },
  { key: "atlas_brief", name: "Brief", assetType: "post", description: "Considered post on paper: headline, a short rule, then the read." },
  { key: "atlas_question", name: "Question", assetType: "quote_card", description: "One line set large on the mid ground. A verified quote gets the mark; a paraphrase says so." },
  { key: "atlas_carousel", name: "Carousel", assetType: "carousel", description: "Mid-ground cover, numbered paper slides, a dark close with the desk's button." }
];

// No photo layouts: the pack's device is the fine-line globe, drawn in place
// of photography. (lib/media.js offers photos only to templates listed here.)
export const PHOTO_TEMPLATES = [];

export function templateKeyFor(assetType, format = "") {
  if (assetType === "quote_card") return "atlas_question";
  if (assetType === "carousel") return "atlas_carousel";
  return /take|brief|note/i.test(format) ? "atlas_brief" : "atlas_statement";
}

// ---------------------------------------------------------------------------
// Grounds and devices
// ---------------------------------------------------------------------------

function ground(brand, kind) {
  const c = brand.colors;
  if (kind === "paper") {
    return { kind, fill: c.paper, text: c.ink, muted: c.inkMuted, accent: c.inkAccent, kicker: c.inkAccent, kickerOpacity: 1, line: c.ink, lineOpacity: 0.16, mark: c.inkAccent, foot: c.inkMuted, device: c.inkAccent, deviceOpacity: 0.16 };
  }
  return {
    kind,
    fill: kind === "mid" ? c.surface : c.background,
    text: c.text,
    muted: c.textMuted,
    accent: c.accent,
    kicker: c.text,
    kickerOpacity: 0.78,
    line: c.text,
    lineOpacity: 0.22,
    mark: c.text,
    foot: c.text,
    device: c.accent,
    deviceOpacity: 0.2
  };
}

const GLOBE_PATHS = [
  [480, 480], [380, 480], [260, 480], [130, 480], [480, 330], [480, 170], [480, 30]
].map(([rx, ry]) => `<ellipse cx="500" cy="500" rx="${rx}" ry="${ry}"/>`).join("") + `<line x1="500" y1="20" x2="500" y2="980"/>`;

// Where the globe sits: off the top-right corner, as on the concept artboards.
const GLOBE_AT = { corner: { x: 360, y: -300, size: 1100 }, high: { x: 500, y: -360, size: 1000 } };

function globe(brand, g, at) {
  if (brand.watermark !== "globe") return "";
  const scale = at.size / 1000;
  return `<g transform="translate(${at.x} ${at.y}) scale(${scale})" fill="none" stroke="${g.device}" stroke-opacity="${g.deviceOpacity}" stroke-width="1.6">${GLOBE_PATHS}</g>`;
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

function kicker(brand, g, text, meta = "") {
  const size = 26;
  const spacing = 0.16 * size;
  const metaW = meta ? 200 : 0;
  const { lines } = wrapText(upper(text), { width: CONTENT_W - 78 - metaW, size, weight: 500, letterSpacing: spacing, maxLines: 1, family: brand.fontLabel });
  const rule = `<rect x="${X}" y="${KICKER_Y - 10}" width="56" height="2" fill="${g.kicker}" fill-opacity="${(g.kickerOpacity * 0.7).toFixed(2)}"/>`;
  const label = lines[0]
    ? `<text x="${X + 78}" y="${KICKER_Y}" font-family="${esc(brand.fontLabel)}" font-size="${size}" font-weight="500" letter-spacing="${spacing.toFixed(2)}" fill="${g.kicker}" fill-opacity="${g.kickerOpacity}">${esc(lines[0])}</text>`
    : "";
  const right = meta
    ? `<text x="${RIGHT}" y="${KICKER_Y}" text-anchor="end" font-family="${esc(brand.fontLabel)}" font-size="20" font-weight="500" letter-spacing="2.8" fill="${g.kicker}" fill-opacity="${(g.kickerOpacity * 0.75).toFixed(2)}">${esc(upper(meta))}</text>`
    : "";
  return `${rule}${label}${right}`;
}

// A trailing "→" is drawn, not typeset: a sans that lacks the glyph would make
// resvg set the whole run in another family (the label turns serif).
function splitArrow(label) {
  const text = String(label || "");
  const match = /^(.*?)\s*→\s*$/.exec(text);
  return match ? { text: match[1], arrow: true } : { text, arrow: false };
}

const arrowWidth = (size) => Math.round(size * 0.95);

/** A thin right arrow whose shaft sits at mid x-height of `size`px text on `baseline`. */
function arrow(x, baseline, size, color) {
  const w = arrowWidth(size);
  const y = (baseline - size * 0.33).toFixed(1);
  const head = (size * 0.28).toFixed(1);
  const stroke = Math.max(1.5, size * 0.07).toFixed(2);
  return `<path d="M${x} ${y}h${w}m-${head} -${head}l${head} ${head}l-${head} ${head}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="square" stroke-linejoin="miter"/>`;
}

function footer(brand, g, right) {
  const logo = loadLogo(brand.logo);
  const logoH = 52;
  const mark = logo
    ? `<image href="${logo.href}" x="${X}" y="${FOOT_Y - 40}" width="${(logoH * logo.aspect).toFixed(1)}" height="${logoH}" preserveAspectRatio="xMinYMid meet"/>`
    : `<text x="${X}" y="${FOOT_Y}" font-family="${esc(brand.fontHeading)}" font-size="44" font-weight="500" letter-spacing="-0.44" fill="${g.mark}">${esc(brand.logoText)}</text>`;
  const label = splitArrow(right);
  const arrowRoom = label.arrow ? arrowWidth(24) + 14 : 0;
  const side = label.text || label.arrow
    ? `<text x="${RIGHT - arrowRoom}" y="${FOOT_Y - 6}" text-anchor="end" font-family="${esc(brand.fontLabel)}" font-size="24" font-weight="400" letter-spacing="1.92" fill="${g.foot}">${esc(upper(label.text))}</text>${label.arrow ? arrow(RIGHT - arrowWidth(24), FOOT_Y - 6, 24, g.foot) : ""}`
    : "";
  return `<rect x="${X}" y="${FOOT_RULE}" width="${CONTENT_W}" height="2" fill="${g.line}" fill-opacity="${g.lineOpacity}"/>${mark}${side}`;
}

// In the canvas corner on this pack's own canvas. A 9:16 frame's corner is
// under the app's interface, so there the tag sits at the right margin.
function tag(brand, g, tall = false) {
  if (!brand.tag) return "";
  return `<text x="${tall ? RIGHT : WIDTH - 22}" y="${tall ? TAG_Y_TALL : 34}" text-anchor="end" font-family="${esc(brand.fontLabel)}" font-size="15" font-weight="400" letter-spacing="2.1" fill="${g.text}" fill-opacity="0.5">${esc(upper(brand.tag))}</text>`;
}

function sourceLine(brand, g, sourceName) {
  if (!sourceName) return "";
  return `<text x="${X}" y="${SOURCE_Y}" font-family="${esc(brand.fontLabel)}" font-size="20" font-weight="500" letter-spacing="2.8" fill="${g.muted}">${esc(upper(`Source · ${sourceName}`))}</text>`;
}

/** Serif lines; the last word of the last line can turn italic in the accent colour. */
function serifLines(lines, { x, y, lineHeight, size, fill, family, tracking, accent }) {
  const spans = lines
    .map((line, i) => {
      const at = `x="${x}" y="${(y + i * lineHeight).toFixed(1)}"`;
      if (accent && i === lines.length - 1) {
        const match = /^(.*\s)?(\S+)$/.exec(line);
        if (match) return `<tspan ${at}>${esc(match[1] || "")}<tspan font-style="italic" font-weight="400" fill="${accent}">${esc(match[2])}</tspan></tspan>`;
      }
      return `<tspan ${at}>${esc(line)}</tspan>`;
    })
    .join("");
  return `<text xml:space="preserve" font-family="${esc(family)}" font-size="${size}" font-weight="500" letter-spacing="${(tracking * size).toFixed(2)}" fill="${fill}">${spans}</text>`;
}

/**
 * A headline measured first, placed later: { height, size, place(top) -> svg }.
 * It takes the largest size whose lines fit both maxLines and maxHeight, so a
 * long line shrinks instead of running into the footer; at the smallest size
 * it ellipsizes.
 */
function headline(brand, g, text, { sizes, maxLines, maxHeight = Infinity, leading = 1.0, tracking = -0.015, accent = true, width = CONTENT_W }) {
  const linesAt = (size) => Math.max(1, Math.min(maxLines, Math.floor(maxHeight / Math.round(size * leading))));
  let fit = null;
  for (const size of sizes) {
    const attempt = fitText(text, { width, sizes: [size], weight: 500, maxLines: linesAt(size), letterSpacingEm: tracking, family: brand.fontHeading });
    fit = attempt;
    if (!attempt.overflow) break;
  }
  const lineHeight = Math.round(fit.size * leading);
  return {
    size: fit.size,
    height: fit.lines.length * lineHeight,
    place: (top) =>
      serifLines(fit.lines, {
        x: X,
        y: top + fit.size * 0.78,
        lineHeight,
        size: fit.size,
        fill: g.text,
        family: brand.fontHeading,
        tracking,
        accent: accent ? g.accent : null
      })
  };
}

/** Roboto-style running text: { height, place(top) -> svg }. */
function body(brand, g, text, { size = 34, leading = 1.45, maxLines, width = CONTENT_W - 60, fill } = {}) {
  if (!text || maxLines < 1) return { height: 0, place: () => "" };
  const lineHeight = Math.round(size * leading);
  const { lines } = wrapText(text, { width, size, weight: 400, maxLines, family: brand.fontBody });
  return {
    height: lines.length * lineHeight,
    place: (top) => {
      const spans = lines.map((line, i) => `<tspan x="${X}" y="${(top + size * 0.8 + i * lineHeight).toFixed(1)}">${esc(line)}</tspan>`).join("");
      return `<text xml:space="preserve" font-family="${esc(brand.fontBody)}" font-size="${size}" font-weight="400" fill="${fill || g.muted}">${spans}</text>`;
    }
  };
}

function bodyLinesThatFit(room, size = 34, leading = 1.45, max = 6) {
  return Math.max(0, Math.min(max, Math.floor(room / Math.round(size * leading))));
}

function rule(g, y, width = 120) {
  return `<rect x="${X}" y="${y}" width="${width}" height="2" fill="${g.text}" fill-opacity="0.5"/>`;
}

// The ground is drawn to the canvas; the layout, with its globe, goes inside
// the placement, which is the identity on this pack's own canvas.
function frame(brand, g, { kicker: kickerText, meta, footRight, device }, inner) {
  const p = placement(brand);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${p.width}" height="${p.height}" viewBox="0 0 ${p.width} ${p.height}">
  <rect width="${p.width}" height="${p.height}" fill="${g.fill}"/>
  ${p.open}
  ${device ? globe(brand, g, device) : ""}
  ${kicker(brand, g, kickerText, meta)}
  ${inner}
  ${footer(brand, g, footRight)}
  ${tag(brand, g, p.tall)}
  ${p.close}
</svg>`;
}

const XL = [132, 120, 108, 98, 90, 82, 74, 66];

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

/** News post: dark ground, globe, a bottom-anchored statement and its context. */
export function renderStatement(brand, f) {
  const g = ground(brand, "dark");
  const bottom = f.source ? CONTENT_BOTTOM_SOURCED : CONTENT_BOTTOM;
  const head = headline(brand, g, f.headline, { sizes: XL, maxLines: 5, maxHeight: bottom - CONTENT_TOP });
  const gap = 44;
  const context = body(brand, g, f.body, { size: 32, maxLines: bodyLinesThatFit(bottom - CONTENT_TOP - head.height - gap, 32, 1.45, 3) });
  const top = Math.max(CONTENT_TOP, bottom - head.height - (context.height ? gap + context.height : 0));
  const inner = `${head.place(top)}${context.place(top + head.height + gap)}${sourceLine(brand, g, f.source)}`;
  return frame(brand, g, { kicker: f.kicker, meta: f.date, footRight: brand.handle, device: GLOBE_AT.corner }, inner);
}

/** Considered post on paper: headline, a short rule, then the read. */
export function renderBrief(brand, f) {
  const g = ground(brand, "paper");
  const bottom = f.source ? CONTENT_BOTTOM_SOURCED : CONTENT_BOTTOM;
  const head = headline(brand, g, f.headline, { sizes: [96, 88, 80, 72, 64, 58], maxLines: 5, maxHeight: bottom - CONTENT_TOP, leading: 1.04, tracking: -0.012 });
  const ruleGap = { before: 56, after: 44 };
  const read = body(brand, g, f.body, { maxLines: bodyLinesThatFit(bottom - CONTENT_TOP - head.height - ruleGap.before - ruleGap.after, 34, 1.45, 7) });
  const blockHeight = head.height + (read.height ? ruleGap.before + ruleGap.after + read.height : 0);
  const top = Math.max(CONTENT_TOP, bottom - blockHeight);
  const ruleY = top + head.height + ruleGap.before;
  const inner = `${head.place(top)}${read.height ? `${rule(g, ruleY)}${read.place(ruleY + ruleGap.after)}` : ""}${sourceLine(brand, g, f.source)}`;
  return frame(brand, g, { kicker: f.kicker, meta: f.date, footRight: brand.handle }, inner);
}

/**
 * Quote card on the mid ground. A direct quote (verified verbatim against the
 * source) gets the opening mark in the accent colour; a paraphrase gets no
 * mark and says so; a house line spends its accent on the italic last word.
 */
export function renderQuestion(brand, f) {
  const g = ground(brand, "mid");
  const kind = ["direct", "paraphrase", "house_line"].includes(f.quoteKind) ? f.quoteKind : "house_line";
  const credited = f.source && String(f.attribution || "").toLowerCase().includes(String(f.source).toLowerCase());
  const bottom = f.source && !credited ? CONTENT_BOTTOM_SOURCED : CONTENT_BOTTOM;
  const label = kind === "paraphrase" ? `Paraphrasing ${f.attribution}` : f.attribution;
  const labelBlock = label ? 76 : 0;
  const markBlock = kind === "direct" ? 150 : 0;
  const line = headline(brand, g, f.quote, { sizes: [124, 112, 100, 90, 80, 72, 64, 58, 52], maxLines: 7, maxHeight: bottom - labelBlock - CONTENT_TOP - markBlock, leading: 1.02, tracking: -0.01, accent: kind === "house_line" });
  const top = Math.max(CONTENT_TOP + markBlock, bottom - labelBlock - line.height);
  let inner = "";
  if (markBlock) inner += `<text x="${X - 6}" y="${top + 56}" font-family="${esc(brand.fontHeading)}" font-size="240" font-weight="500" fill="${g.accent}">“</text>`;
  inner += line.place(top);
  if (label) {
    inner += `<text x="${X}" y="${top + line.height + 64}" font-family="${esc(brand.fontLabel)}" font-size="24" font-weight="500" letter-spacing="3.4" fill="${g.text}" fill-opacity="0.75">${esc(upper(`— ${label}`))}</text>`;
  }
  inner += credited ? "" : sourceLine(brand, g, f.source);
  return frame(brand, g, { kicker: f.kicker, meta: f.date, footRight: brand.handle }, inner);
}

/** Carousel: mid cover, numbered paper slides, a dark close. Returns an array of SVGs. */
export function renderCarousel(brand, f) {
  const slides = Array.isArray(f.slides) ? f.slides.slice(0, 6) : [];
  const total = slides.length + 2;
  const out = [];

  const coverG = ground(brand, "mid");
  const cover = headline(brand, coverG, f.coverHook, { sizes: XL, maxLines: 5, maxHeight: CONTENT_BOTTOM - CONTENT_TOP });
  out.push(
    frame(brand, coverG, { kicker: f.kicker, meta: `1 / ${total}`, footRight: "Swipe →", device: GLOBE_AT.high }, cover.place(Math.max(CONTENT_TOP, CONTENT_BOTTOM - cover.height)))
  );

  slides.map(plainSlide).forEach((slide, i) => {
    const g = ground(brand, "paper");
    const number = 34 + 28;
    const heading = headline(brand, g, slide.heading, { sizes: [84, 76, 68, 60, 54], maxLines: 3, leading: 1.08, tracking: -0.01, accent: false });
    const gaps = { before: 48, after: 40 };
    const room = CONTENT_BOTTOM - CONTENT_TOP - number - heading.height - gaps.before - gaps.after;
    const text = body(brand, g, slide.body, { maxLines: bodyLinesThatFit(room, 34, 1.45, 9) });
    const blockHeight = number + heading.height + (text.height ? gaps.before + gaps.after + text.height : 0);
    const top = Math.max(CONTENT_TOP, CONTENT_BOTTOM - blockHeight);
    const step = `<text x="${X}" y="${top + 24}" font-family="${esc(brand.fontLabel)}" font-size="24" font-weight="500" letter-spacing="3.4" fill="${g.accent}">${String(i + 1).padStart(2, "0")}</text>`;
    const ruleY = top + number + heading.height + gaps.before;
    const inner = `${step}${heading.place(top + number)}${text.height ? `${rule(g, ruleY)}${text.place(ruleY + gaps.after)}` : ""}`;
    out.push(frame(brand, g, { kicker: f.kicker, meta: `${i + 2} / ${total}`, footRight: "Swipe →" }, inner));
  });

  // The close: the CTA line (its italic last word is the accent) and, when the
  // desk names one, a quiet button in the text colour.
  const closeG = ground(brand, "dark");
  const button = brand.actionLabel ? { gap: 56, height: 92 } : null;
  const cta = headline(brand, closeG, f.cta || "Save this for later", { sizes: XL, maxLines: 4, maxHeight: CONTENT_BOTTOM - CONTENT_TOP - (button ? button.gap + button.height : 0) });
  const top = Math.max(CONTENT_TOP, CONTENT_BOTTOM - cta.height - (button ? button.gap + button.height : 0));
  let inner = cta.place(top);
  if (button) {
    const labelSize = 32;
    const y = top + cta.height + button.gap;
    const label = splitArrow(brand.actionLabel);
    const textW = measureText(label.text, { size: labelSize, weight: 500, family: brand.fontLabel });
    const arrowRoom = label.arrow ? 16 + arrowWidth(labelSize) : 0;
    const width = Math.round(textW + arrowRoom + 88);
    inner += `<rect x="${X}" y="${y}" width="${width}" height="${button.height}" rx="2" fill="${closeG.text}"/>
      <text x="${X + 44}" y="${y + 57}" font-family="${esc(brand.fontLabel)}" font-size="${labelSize}" font-weight="500" fill="${brand.colors.background}">${esc(label.text)}</text>${label.arrow ? arrow(Math.round(X + 44 + textW + 16), y + 57, labelSize, brand.colors.background) : ""}`;
  }
  out.push(frame(brand, closeG, { kicker: f.kicker, meta: `${total} / ${total}`, footRight: brand.handle, device: GLOBE_AT.corner }, inner));
  return out;
}

export function render(templateKey, brand, fields) {
  if (templateKey === "atlas_carousel") return renderCarousel(brand, fields);
  if (templateKey === "atlas_question") return [renderQuestion(brand, fields)];
  if (templateKey === "atlas_brief") return [renderBrief(brand, fields)];
  return [renderStatement(brand, fields)];
}
