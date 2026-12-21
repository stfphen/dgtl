// Culture Engine — the "flyer_square" template pack (1080 x 1080).
// On a 9:16 canvas (story, reel) the ground and the photo fill the frame and
// the square layout sits inside its safe zone (common.js place()).
//
// The layouts came from the original standalone culture engine (radar, take,
// scene, aesthetic, quote, carousel); the look follows the desk's own brand
// system, read entirely from its profile:
//   - a solid ground with faint static scanlines,
//   - display headlines in the heading face, upper case, tracked -0.02em,
//     wrapped and shrunk to fit against the real glyph widths (lib/fonts.js),
//   - labels and eyebrows in the label face, upper case, tracked 0.16em,
//   - body copy in the body face,
//   - the desk's mark at 16% of the frame width, 5% in from the bottom-left
//     corner, over a bottom-up scrim when a photo is behind it,
//   - photos graded to grayscale when the brand asks for "mono".
// Hierarchy is carried by value, weight, case and scale. Nothing here names a
// desk: colours, faces, mark and handle all come from the brand.

import { fitText, measureText, wrapText } from "../fonts.js";
import { esc, loadLogo, place, shortDate, upper } from "./common.js";

export const WIDTH = 1080;
export const HEIGHT = 1080;

export const TEMPLATES = [
  { key: "core_radar", name: "Culture Radar", assetType: "post", description: "Headline + short context. News, drops, updates." },
  { key: "core_take", name: "Take", assetType: "post", description: "Commentary: bold hook + take." },
  { key: "core_scene", name: "Scene Watch", assetType: "post", description: "Events, venues, promoters." },
  { key: "core_aesthetic", name: "Aesthetic Breakdown", assetType: "post", description: "Mood card: label + big headline." },
  { key: "core_quote", name: "Quote Card", assetType: "quote_card", description: "Big quote mark, quote, attribution." },
  { key: "core_carousel", name: "Carousel", assetType: "carousel", description: "Cover, value slides, CTA." }
];

// Templates that can carry a licensed stock photo (lib/media.js): the posts
// and the carousel cover. The quote card stays typographic.
export const PHOTO_TEMPLATES = ["core_radar", "core_take", "core_scene", "core_aesthetic", "core_carousel"];

// This pack has no stat or brief layout: a desk using it keeps the original
// three asset types (the engine default). Any other type lands on the news
// layout rather than failing.
export function templateKeyFor(assetType, format = "") {
  if (assetType === "quote_card") return "core_quote";
  if (assetType === "carousel") return "core_carousel";
  const f = String(format).toLowerCase();
  if (f.includes("take")) return "core_take";
  if (f.includes("scene") || f.includes("weekend") || f.includes("event")) return "core_scene";
  if (f.includes("aesthetic") || f.includes("swipe") || f.includes("fit")) return "core_aesthetic";
  return "core_radar";
}

// ---------------------------------------------------------------------------
// Grid and type
// ---------------------------------------------------------------------------

const PAD = 54; // 5% of the frame
const RIGHT = WIDTH - PAD;
const CONTENT_W = RIGHT - PAD;
const MARK_W = Math.round(WIDTH * 0.16);
const FOOT = HEIGHT - PAD; // the mark's bottom edge, and the footer baseline
const TEXT_BOTTOM = 862; // the lowest baseline of a layout's text block
const TOP = 100; // the eyebrow's baseline
// Everything a reader has to see: the eyebrow down to the mark, and the photo
// credit up the right edge.
export const CONTENT_BOX = { left: PAD, top: 58, right: 1056, bottom: 1032 };
const placement = (b) => place(b, { width: WIDTH, height: HEIGHT }, CONTENT_BOX);

const LABEL_TRACK = 0.16;
const DISPLAY_TRACK = -0.02;

/** A display block: upper case, tight, shrunk to fit `maxLines`. */
function display(b, text, { sizes, maxLines, width = CONTENT_W, leading = 1.0, caps = true, track = DISPLAY_TRACK }) {
  const str = caps ? upper(text || "") : String(text || "");
  const fit = fitText(str, { width, sizes, weight: 700, maxLines, letterSpacingEm: track, family: b.fontHeading });
  return { lines: fit.lines, size: fit.size, lh: Math.round(fit.size * leading), track: track * fit.size, family: b.fontHeading, weight: 700 };
}

function bodyBlock(b, text, { size = 32, maxLines = 3, width = CONTENT_W - 60, leading = 1.38 } = {}) {
  const { lines } = wrapText(String(text || ""), { width, size, weight: 400, maxLines, family: b.fontBody });
  return { lines: String(text || "").trim() ? lines : [], size, lh: Math.round(size * leading), track: 0, family: b.fontBody, weight: 400 };
}

/** Text that must stay on one line: ellipsized at `width`. */
function clip(text, width, { size, weight = 500, family, track = 0 }) {
  let str = String(text || "");
  const fits = (s) => measureText(s, { size, weight, family, letterSpacing: track }) <= width;
  if (fits(str)) return str;
  while (str.length > 1 && !fits(`${str}…`)) str = str.slice(0, -1).trimEnd();
  return `${str}…`;
}

function lines(block, x, firstBaseline, fill) {
  if (!block.lines.length) return "";
  const tspans = block.lines.map((l, i) => `<tspan x="${x}" y="${firstBaseline + i * block.lh}">${esc(l)}</tspan>`).join("");
  const track = block.track ? ` letter-spacing="${block.track.toFixed(2)}"` : "";
  return `<text fill="${fill}" font-family="${esc(block.family)}" font-size="${block.size}" font-weight="${block.weight}"${track}>${tspans}</text>`;
}

/**
 * Stack blocks upward so the last baseline sits at `bottom`. `gap` is the
 * clear space below a block, down to the cap height of the next one. Returns
 * each block's first baseline (null for an empty block).
 */
function stackUp(blocks, bottom = TEXT_BOTTOM) {
  const out = [];
  let y = bottom; // the last baseline of the block being placed
  let below = null; // the block placed under it, and the gap above that block
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    const { block, gap = 0 } = blocks[i];
    if (!block.lines.length) {
      out[i] = null;
      continue;
    }
    if (below) y = below.first - Math.round(below.size * 0.74) - gap;
    const first = y - (block.lines.length - 1) * block.lh;
    out[i] = first;
    below = { first, size: block.size };
  }
  return out;
}

function label(b, text, { x = PAD, y, size = 26, weight = 500, fill, anchor = "", track = LABEL_TRACK, width = CONTENT_W }) {
  const t = track * size;
  const str = clip(upper(text || ""), width, { size, weight, family: b.fontLabel, track: t });
  return `<text x="${x}" y="${y}" fill="${fill}" font-family="${esc(b.fontLabel)}" font-size="${size}" font-weight="${weight}" letter-spacing="${t.toFixed(2)}"${anchor ? ` text-anchor="${anchor}"` : ""}>${esc(str)}</text>`;
}

// ---------------------------------------------------------------------------
// The frame
// ---------------------------------------------------------------------------

// The share-card scrim: transparent above 45% of the height, then rising to
// 0.88 at the foot along a 1.6 power curve.
const SCRIM_STOPS = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1].map((t) => [0.45 + 0.55 * t, 0.88 * Math.pow(t, 1.6)]);

function frame(b, inner, { photo = null, source = "" } = {}) {
  const c = b.colors;
  const logo = loadLogo(b.logo);
  const markH = logo ? Math.round(MARK_W / logo.aspect) : 0;
  const mark = logo
    ? `<image href="${logo.href}" x="${PAD}" y="${FOOT - markH}" width="${MARK_W}" height="${markH}"/>`
    : `<text x="${PAD}" y="${FOOT}" fill="${c.text}" font-family="${esc(b.fontHeading)}" font-size="56" font-weight="700" letter-spacing="-1.1">${esc(upper(b.logoText))}</text>`;
  const handle = b.handle || b.name;
  const handleSize = 24;
  const handleW = measureText(handle, { size: handleSize, weight: 500, family: b.fontLabel, letterSpacing: 0.04 * handleSize });
  const sourceX = PAD + MARK_W + 28;
  const sourceLine = source
    ? `<text x="${sourceX}" y="${FOOT - 2}" fill="${c.textDim}" font-family="${esc(b.fontBody)}" font-size="22">${esc(clip(source, RIGHT - handleW - 40 - sourceX, { size: 22, weight: 400, family: b.fontBody }))}</text>`
    : "";
  const mono = b.photoFinish === "mono";
  // The ground (colour, photo, scrims, scanlines) is drawn to the canvas; the
  // layout goes inside the placement, which is the identity on this pack's own
  // canvas. The scrim stops are written for the square: p.stop() keeps them
  // under the same type on a taller frame.
  const p = placement(b);
  const stop = (o) => Number(p.stop(o).toFixed(3));
  const photoLayer = photo?.href
    ? `<image href="${photo.href}" x="0" y="0" width="${p.width}" height="${p.height}" preserveAspectRatio="xMidYMid slice"${mono ? ` filter="url(#mono)"` : ""}/>
  <rect width="${p.width}" height="${p.height}" fill="${c.background}" fill-opacity="0.6"/>
  <rect width="${p.width}" height="${p.height}" fill="url(#scrim)"/>
  ${photo.credit ? `${p.open}<g transform="translate(${WIDTH - 30} ${TEXT_BOTTOM}) rotate(-90)">${label(b, photo.credit, { x: 0, y: 0, size: 15, fill: c.textDim, track: 0.12, width: 560 })}</g>${p.close}` : ""}`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${p.width}" height="${p.height}" viewBox="0 0 ${p.width} ${p.height}" font-family="${esc(b.fontBody)}">
  <defs>
    <pattern id="scan" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="1" fill="${c.text}" fill-opacity="0.024"/></pattern>
    <linearGradient id="scrim" x1="0" y1="0" x2="0" y2="1">${SCRIM_STOPS.map(([o, a]) => `<stop offset="${stop(o)}" stop-color="${c.background}" stop-opacity="${a.toFixed(3)}"/>`).join("")}</linearGradient>
    <linearGradient id="top" x1="0" y1="0" x2="0" y2="1"><stop offset="${stop(0)}" stop-color="${c.background}" stop-opacity="0.55"/><stop offset="${stop(0.22)}" stop-color="${c.background}" stop-opacity="0"/></linearGradient>
    <filter id="mono" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values="0"/><feComponentTransfer><feFuncR type="linear" slope="1.12" intercept="-0.075"/><feFuncG type="linear" slope="1.12" intercept="-0.075"/><feFuncB type="linear" slope="1.12" intercept="-0.075"/></feComponentTransfer></filter>
  </defs>
  <rect width="${p.width}" height="${p.height}" fill="${c.background}"/>
  ${photoLayer}${photo?.href ? `\n  <rect width="${p.width}" height="${p.height}" fill="url(#top)"/>` : ""}
  <rect width="${p.width}" height="${p.height}" fill="url(#scan)"/>
  ${p.open}
  ${inner({ fg: c.text, muted: c.textMuted, dim: c.textDim, ghost: c.textGhost, acc: c.accent, kicker: c.kicker, bg: c.background })}
  ${mark}
  ${sourceLine}
  <text x="${RIGHT}" y="${FOOT - 2}" fill="${c.textDim}" font-family="${esc(b.fontLabel)}" font-size="${handleSize}" font-weight="500" letter-spacing="${(0.04 * handleSize).toFixed(2)}" text-anchor="end">${esc(handle)}</text>
  ${p.close}
</svg>`;
}

const sourceOf = (f) => (f.source ? `Source: ${f.source}` : "");

// ---------------------------------------------------------------------------
// Layouts
// ---------------------------------------------------------------------------

function radar(b, f) {
  const head = display(b, f.headline, { sizes: [112, 104, 96, 88, 80, 72, 64, 56], maxLines: 4 });
  const body = bodyBlock(b, f.body, { maxLines: 3 });
  const [hy, by] = stackUp([{ block: head, gap: 50 }, { block: body }]);
  const meta = [f.category, f.date].filter(Boolean).join("  ·  ");
  return frame(
    b,
    ({ fg, muted, dim, kicker }) => `
  ${label(b, f.kicker || "Culture Radar", { y: TOP, fill: kicker })}
  ${meta ? label(b, meta, { y: TOP + 40, size: 22, fill: dim }) : ""}
  ${lines(head, PAD, hy, fg)}
  ${by ? lines(body, PAD, by, muted) : ""}`,
    { photo: f.photo, source: sourceOf(f) }
  );
}

function take(b, f) {
  const tag = upper(f.kicker || `${b.logoText} Take`);
  const tagSize = 26;
  const tagTrack = LABEL_TRACK * tagSize;
  const tagText = clip(tag, CONTENT_W - 44, { size: tagSize, weight: 700, family: b.fontLabel, track: tagTrack });
  const tagW = Math.ceil(measureText(tagText, { size: tagSize, weight: 700, family: b.fontLabel, letterSpacing: tagTrack })) + 44;
  const head = display(b, f.headline, { sizes: [124, 112, 104, 96, 88, 80, 72, 64, 56], maxLines: 4 });
  const body = bodyBlock(b, f.body, { size: 34, maxLines: 3 });
  const [hy, by] = stackUp([{ block: head, gap: 54 }, { block: body }]);
  return frame(
    b,
    ({ fg, muted, acc, bg }) => `
  <rect x="${PAD}" y="${TOP - 38}" width="${tagW}" height="54" fill="${acc}"/>
  <text x="${PAD + 22}" y="${TOP}" fill="${bg}" font-family="${esc(b.fontLabel)}" font-size="${tagSize}" font-weight="700" letter-spacing="${tagTrack.toFixed(2)}">${esc(tagText)}</text>
  ${lines(head, PAD, hy, fg)}
  ${by ? lines(body, PAD, by, muted) : ""}`,
    { photo: f.photo, source: sourceOf(f) }
  );
}

function scene(b, f) {
  const head = display(b, f.headline, { sizes: [104, 96, 88, 80, 72, 64, 56], maxLines: 4 });
  const body = bodyBlock(b, f.body, { maxLines: 4 });
  const cta = { lines: [clip(upper(f.cta || "Would you go?"), CONTENT_W, { size: 28, weight: 700, family: b.fontLabel, track: LABEL_TRACK * 28 })], size: 28, lh: 28, track: LABEL_TRACK * 28, family: b.fontLabel, weight: 700 };
  const [hy, by, cy] = stackUp([{ block: head, gap: 50 }, { block: body, gap: 48 }, { block: cta }]);
  return frame(
    b,
    ({ fg, muted, kicker }) => `
  ${label(b, f.kicker || "Scene Watch", { y: TOP, fill: kicker })}
  ${lines(head, PAD, hy, fg)}
  ${by ? lines(body, PAD, by, muted) : ""}
  ${lines(cta, PAD, cy, fg)}`,
    { photo: f.photo }
  );
}

function aesthetic(b, f) {
  const head = display(b, f.headline, { sizes: [140, 128, 116, 104, 96, 88, 80, 72], maxLines: 5, leading: 0.96 });
  const [hy] = stackUp([{ block: head }]);
  return frame(
    b,
    ({ fg, kicker }) => `
  ${label(b, f.kicker || "Aesthetic Breakdown", { y: TOP, fill: kicker })}
  ${lines(head, PAD, hy, fg)}`,
    { photo: f.photo, source: sourceOf(f) }
  );
}

function quote(b, f) {
  const who = f.quoteKind === "paraphrase" ? `Paraphrasing ${f.attribution}` : f.attribution;
  // A quote keeps its own case: it is someone's words, set large.
  const q = display(b, f.quote, { sizes: [84, 76, 68, 60, 54, 48], maxLines: 6, leading: 1.1, caps: false, track: -0.01 });
  const by = { lines: who ? [clip(upper(who), CONTENT_W, { size: 24, weight: 500, family: b.fontLabel, track: LABEL_TRACK * 24 })] : [], size: 24, lh: 24, track: LABEL_TRACK * 24, family: b.fontLabel, weight: 500 };
  const [qy, ay] = stackUp([{ block: q, gap: 52 }, { block: by }]);
  return frame(
    b,
    ({ fg, dim, ghost, kicker }) => `
  ${label(b, f.kicker || b.logoText, { y: TOP, fill: kicker })}
  ${f.quoteKind === "house_line" ? "" : `<text x="${PAD - 6}" y="${Math.max(TOP + 210, qy - q.size - 8)}" fill="${ghost}" font-family="${esc(b.fontHeading)}" font-size="240" font-weight="700">“</text>`}
  ${lines(q, PAD, qy, fg)}
  ${ay ? lines(by, PAD, ay, dim) : ""}`
  );
}

function carousel(b, f) {
  const slides = [];
  const hook = display(b, f.coverHook, { sizes: [128, 116, 104, 96, 88, 80, 72], maxLines: 5 });
  const swipe = { lines: ["SWIPE →"], size: 26, lh: 26, track: LABEL_TRACK * 26, family: b.fontLabel, weight: 700 };
  const [hy, sy] = stackUp([{ block: hook, gap: 60 }, { block: swipe }]);
  slides.push(
    frame(
      b,
      ({ fg, kicker }) => `
  ${label(b, f.kicker || b.logoText, { y: TOP, fill: kicker })}
  ${lines(hook, PAD, hy, fg)}
  ${lines(swipe, PAD, sy, fg)}`,
      { photo: f.photo }
    )
  );
  (f.slides || []).slice(0, 6).forEach((s, i) => {
    const number = (ghost) => `<text x="${PAD - 4}" y="230" fill="${ghost}" font-family="${esc(b.fontHeading)}" font-size="180" font-weight="700" letter-spacing="-3.6">${String(i + 1).padStart(2, "0")}</text>`;
    let inner;
    if (s.kind === "quote") {
      // A quote slide keeps its marks and its source, so it never reads as the
      // desk's own line. Someone's words keep their own case.
      const q = display(b, `“${s.heading}”`, { sizes: [76, 68, 60, 54, 48], maxLines: 6, leading: 1.1, caps: false, track: -0.01 });
      const credit = s.body ? `— ${s.body}` : "";
      const by = { lines: credit ? [clip(upper(credit), CONTENT_W, { size: 24, weight: 500, family: b.fontLabel, track: LABEL_TRACK * 24 })] : [], size: 24, lh: 24, track: LABEL_TRACK * 24, family: b.fontLabel, weight: 500 };
      const [qy, ay] = stackUp([{ block: q, gap: 52 }, { block: by }]);
      inner = ({ fg, dim, ghost }) => `
  ${number(ghost)}
  ${lines(q, PAD, qy, fg)}
  ${ay ? lines(by, PAD, ay, dim) : ""}`;
    } else if (s.kind === "stat") {
      // The figure, set as large as one line allows, over the sentence it comes from.
      const figure = display(b, s.heading, { sizes: [220, 190, 160, 140, 120, 100, 84], maxLines: 1, caps: false });
      const body = bodyBlock(b, s.body, { size: 36, maxLines: 6, width: CONTENT_W - 30, leading: 1.4 });
      const figFirst = 250 + figure.size;
      inner = ({ fg, muted, ghost }) => `
  ${number(ghost)}
  ${lines(figure, PAD, figFirst, fg)}
  ${lines(body, PAD, figFirst + 96, muted)}`;
    } else if (!s.heading) {
      // One sentence standing alone, set large in its own case.
      const statement = display(b, s.body, { sizes: [72, 64, 58, 52, 48, 44], maxLines: 8, leading: 1.12, caps: false, track: -0.01 });
      inner = ({ fg, ghost }) => `
  ${number(ghost)}
  ${lines(statement, PAD, 360, fg)}`;
    } else {
      const heading = display(b, s.heading, { sizes: [84, 76, 68, 60, 54], maxLines: 3 });
      const body = bodyBlock(b, s.body, { size: 36, maxLines: 7, width: CONTENT_W - 30, leading: 1.4 });
      const headFirst = 360;
      const bodyFirst = headFirst + (heading.lines.length - 1) * heading.lh + 84;
      inner = ({ fg, muted, ghost }) => `
  ${number(ghost)}
  ${lines(heading, PAD, headFirst, fg)}
  ${lines(body, PAD, bodyFirst, muted)}`;
    }
    slides.push(
      frame(b, inner)
    );
  });
  const cta = display(b, f.cta || `More on ${b.name}`, { sizes: [112, 104, 96, 88, 80, 72], maxLines: 3 });
  const ctaFirst = 470 - Math.round(((cta.lines.length - 1) * cta.lh) / 2);
  slides.push(
    frame(
      b,
      ({ fg }) => `
  ${lines(cta, PAD, ctaFirst, fg)}
  ${label(b, b.handle || b.name, { y: ctaFirst + (cta.lines.length - 1) * cta.lh + 96, size: 30, weight: 700, fill: fg, track: 0.04 })}`
    )
  );
  return slides;
}

export function render(templateKey, brand, fields) {
  const f = { ...fields, date: fields.date || shortDate() };
  switch (templateKey) {
    case "core_carousel":
      return carousel(brand, f);
    case "core_quote":
      return [quote(brand, f)];
    case "core_take":
      return [take(brand, f)];
    case "core_scene":
      return [scene(brand, f)];
    case "core_aesthetic":
      return [aesthetic(brand, f)];
    default:
      return [radar(brand, f)];
  }
}
