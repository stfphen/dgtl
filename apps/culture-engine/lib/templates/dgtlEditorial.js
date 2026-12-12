// Culture Engine — the DGTL editorial template pack (1080 x 1350, 4:5 portrait).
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

import { SPARK_SVG } from "../vendor/brandAssets.js";
import { fitText, wrapText } from "../fonts.js";
import { DEFAULT_TYPE } from "../settings.js";
import { esc, loadLogo, shortDate, textLines, upper } from "./common.js";

export const WIDTH = 1080;
export const HEIGHT = 1350;
const X = 88;
const RIGHT = WIDTH - 88;
const CONTENT_W = RIGHT - X;
const HEADER_Y = 104;
const HEADER_RULE = 140;
const FOOTER_RULE = 1214;
const CONTENT_BOTTOM = 1120;

export const TEMPLATES = [
  { key: "dgtl_signal", name: "Signal", assetType: "post", description: "News post: kicker, accent-word headline, context, source." },
  { key: "dgtl_take", name: "Take", assetType: "post", description: "Opinion post: a big hook and the desk's read on it." },
  { key: "dgtl_quote", name: "Quote", assetType: "quote_card", description: "A verified line (gold quote mark) or a house line (accent word)." },
  { key: "dgtl_carousel", name: "Carousel", assetType: "carousel", description: "Cover, 3-6 teaching slides, CTA slide. Built for saves." }
];

// Templates that can carry a licensed stock photo (lib/media.js). The quote
// card and the carousel's inside slides stay typographic.
export const PHOTO_TEMPLATES = ["dgtl_signal", "dgtl_take", "dgtl_carousel"];

export function templateKeyFor(assetType, format = "") {
  if (assetType === "quote_card") return "dgtl_quote";
  if (assetType === "carousel") return "dgtl_carousel";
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

function watermark(brand) {
  if (brand.watermark !== "spark" || !SPARK.d) return "";
  const h = 1560;
  const scale = h / SPARK.height;
  const left = 470;
  const top = -150;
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
  even: [[0, 0.8], [0.5, 0.78], [1, 0.94]]
};

function photoLayer(brand, photo, scrim) {
  const stops = SCRIMS[scrim] || SCRIMS.bottom;
  return `<defs><linearGradient id="scrim" x1="0" y1="0" x2="0" y2="1">${stops.map(([o, a]) => `<stop offset="${o}" stop-color="${brand.colors.background}" stop-opacity="${a}"/>`).join("")}</linearGradient></defs>
  <image href="${photo.href}" x="0" y="0" width="${WIDTH}" height="${HEIGHT}" preserveAspectRatio="xMidYMid slice"/>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#scrim)"/>`;
}

// The credit runs up the right margin, clear of every text block.
function photoCreditMark(brand, credit) {
  const text = credit.length > 56 ? `${credit.slice(0, 55)}…` : credit;
  return `<text transform="translate(${WIDTH - 38} ${FOOTER_RULE - 24}) rotate(-90)" ${font(T(brand).label, T(brand).label.quiet)} font-size="17" letter-spacing="${track(brand, 1.4)}" fill="${brand.colors.textMuted}" fill-opacity="0.85">${esc(labelText(brand, text))}</text>`;
}

function frame(brand, { kicker, meta, photo, scrim }, inner) {
  const c = brand.colors;
  const ground = photo?.href
    ? photoLayer(brand, photo, scrim)
    : brand.vignette === false
      ? `<rect width="${WIDTH}" height="${HEIGHT}" fill="${c.background}"/>
  ${watermark(brand)}`
      : `<defs>
    <radialGradient id="vignette" cx="0.15" cy="0.05" r="1.05">
      <stop offset="0" stop-color="${c.surfaceRaised}" stop-opacity="1"/>
      <stop offset="0.55" stop-color="${c.background}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="${c.background}"/>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#vignette)"/>
  ${watermark(brand)}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  ${photo?.href ? `<rect width="${WIDTH}" height="${HEIGHT}" fill="${c.background}"/>` : ""}
  ${ground}
  ${photo?.href && photo.credit ? photoCreditMark(brand, photo.credit) : ""}
  ${header(brand, kicker, meta)}
  ${inner}
  ${footer(brand)}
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
  return { svg, height: fit.lines.length * lineHeight, size: fit.size };
}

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

/** Opinion post: a top-anchored hook, a short rule, then the read. */
export function renderTake(brand, f) {
  const top = 236;
  const head = headline(brand, f.headline, { y: top, sizes: [120, 110, 100, 90, 80, 70, 62], maxLines: 6 });
  const ruleY = top + head.height + 52;
  const maxBodyLines = Math.max(0, Math.min(6, Math.floor((CONTENT_BOTTOM - ruleY - 48) / 54)));
  const read = body(brand, f.body, { y: ruleY + 44, size: 38, lineHeight: 54, maxLines: maxBodyLines });
  const rule = `<rect x="${X}" y="${ruleY}" width="72" height="6" rx="3" fill="${brand.colors.rule || brand.colors.kicker}"/>`;
  return frame(brand, { kicker: f.kicker, meta: f.date, photo: f.photo, scrim: "even" }, `${head.svg}${rule}${read.svg}${sourceLine(brand, f.source)}`);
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
  return frame(brand, { kicker: f.kicker, meta: f.date }, `${inner}${credited ? "" : sourceLine(brand, f.source)}`);
}

/** Carousel: returns an array of slide SVGs (cover, value slides, CTA). */
export function renderCarousel(brand, f) {
  const c = brand.colors;
  const slides = Array.isArray(f.slides) ? f.slides.slice(0, 6) : [];
  const total = slides.length + 2;
  const out = [];

  const cover = headline(brand, f.coverHook, { y: 0, sizes: [128, 116, 104, 94, 84, 76, 68], maxLines: 6 });
  const coverTop = Math.max(240, 1010 - cover.height);
  out.push(
    frame(
      brand,
      { kicker: f.kicker, meta: `1/${total}`, photo: f.photo },
      `${headline(brand, f.coverHook, { y: coverTop, sizes: [128, 116, 104, 94, 84, 76, 68], maxLines: 6 }).svg}
      <text x="${X}" y="1112" ${font(T(brand).body, T(brand).label.weight)} font-size="28" fill="${c.textMuted}">Swipe →</text>`
    )
  );

  slides.forEach((slide, i) => {
    const number = `<text x="${X - 6}" y="420" ${font(T(brand).number)} font-size="220" letter-spacing="-6" fill="${c.surfaceRaised}" stroke="${c.line}" stroke-width="2">${String(i + 1).padStart(2, "0")}</text>`;
    const heading = headline(brand, slide.heading, { y: 480, sizes: [76, 68, 60, 54, 48], maxLines: 3, accent: false });
    const bodyTop = 480 + heading.height + 40;
    const maxLines = Math.max(1, Math.floor((CONTENT_BOTTOM - bodyTop) / 56));
    const text = body(brand, slide.body, { y: bodyTop, size: 38, lineHeight: 56, maxLines: Math.min(maxLines, 9) });
    out.push(frame(brand, { kicker: f.kicker, meta: `${i + 2}/${total}` }, `${number}${heading.svg}${text.svg}`));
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

export function render(templateKey, brand, fields) {
  if (templateKey === "dgtl_carousel") return renderCarousel(brand, fields);
  if (templateKey === "dgtl_quote") return [renderQuote(brand, fields)];
  if (templateKey === "dgtl_take") return [renderTake(brand, fields)];
  return [renderSignal(brand, fields)];
}
