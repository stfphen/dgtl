// Culture Engine — the "flyer_square" template pack (1080 x 1080), ported from the
// standalone DMTV Culture Engine (lib/culture-engine/renderTemplate.js).
//
// Kept faithful to the original look so a tenant that used it (DMTV) gets the
// same graphics when its engine is switched back on: solid ground, a fine
// grain, a 12px accent bar down the left edge, heavy caps and the logo
// bottom-left. Labels that were hardcoded "DMTV" now come from the tenant's
// brand and franchise names. Fonts: the original Helvetica/Poppins stack is
// kept in the tenant config; the rasterizer only loads the vendored Manrope,
// so PNGs set in Manrope until the tenant's own font files are vendored.

import { Resvg } from "@resvg/resvg-js";
import { esc, loadLogo, shortDate, upper } from "./common.js";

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

// This pack has no stat or brief layout: a desk using it keeps the original
// three asset types (its profile pins them). Any other type lands on the
// news layout rather than failing.
export function templateKeyFor(assetType, format = "") {
  if (assetType === "quote_card") return "core_quote";
  if (assetType === "carousel") return "core_carousel";
  const f = String(format).toLowerCase();
  if (f.includes("take")) return "core_take";
  if (f.includes("scene") || f.includes("weekend") || f.includes("event")) return "core_scene";
  if (f.includes("aesthetic") || f.includes("swipe") || f.includes("fit")) return "core_aesthetic";
  return "core_radar";
}

// The original character-count wrap, kept for layout fidelity. Text that does
// not fit ends in an ellipsis instead of stopping mid-sentence.
function wrap(text, maxChars, maxLines) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  let used = 0;
  for (const w of words) {
    if (`${cur} ${w}`.trim().length > maxChars && cur) {
      lines.push(cur);
      if (lines.length >= maxLines) break;
      cur = w;
    } else cur = `${cur} ${w}`.trim();
    used += 1;
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  if (used < words.length && lines.length) {
    const last = lines[lines.length - 1];
    lines[lines.length - 1] = `${last.length > maxChars - 1 ? last.slice(0, maxChars - 1) : last}…`;
  }
  return lines.slice(0, maxLines);
}

// The original's film grain. A full-frame feTurbulence costs about a second
// per render in resvg, so it is rendered once as a seamless tile and repeated.
const GRAIN = 216;
let grainHref = "";
function grainTile() {
  if (grainHref) return grainHref;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${GRAIN}" height="${GRAIN}"><filter id="g" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.04 0"/></filter><rect width="${GRAIN}" height="${GRAIN}" filter="url(#g)"/></svg>`;
  const png = new Resvg(svg, { font: { loadSystemFonts: false } }).render().asPng();
  grainHref = `data:image/png;base64,${Buffer.from(png).toString("base64")}`;
  return grainHref;
}

const tspans = (lines, x, y, lh) => lines.map((l, i) => `<tspan x="${x}" y="${y + i * lh}">${esc(l)}</tspan>`).join("");

function frame(brand, inner) {
  const c = brand.colors;
  const head = brand.fontHeading;
  const logo = loadLogo(brand.logo);
  const footer = brand.handle || brand.name;
  const mark = logo
    ? `<image href="${logo.href}" x="60" y="${1056 - Math.min(120, 120 / logo.aspect)}" width="${Math.min(120, 120 * logo.aspect).toFixed(0)}" height="${Math.min(120, 120 / logo.aspect).toFixed(0)}"/>`
    : `<text x="64" y="1016" fill="${c.text}" font-size="34" font-weight="800" letter-spacing="3" font-family="${esc(head)}">${esc(brand.logoText)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080" font-family="${esc(head)}">
  <defs>
    <pattern id="grain" width="${GRAIN}" height="${GRAIN}" patternUnits="userSpaceOnUse"><image href="${grainTile()}" width="${GRAIN}" height="${GRAIN}"/></pattern>
  </defs>
  <rect width="1080" height="1080" fill="${c.background}"/>
  <rect width="1080" height="1080" fill="url(#grain)"/>
  <rect x="0" y="0" width="12" height="1080" fill="${c.accent}"/>
  ${inner({ fg: c.text, acc: c.accent, bg: c.background, head })}
  ${mark}
  <text x="1020" y="1014" fill="${c.text}" font-size="26" text-anchor="end" opacity="0.75" font-family="${esc(head)}">${esc(footer)}</text>
</svg>`;
}

const attributionLine = (fg, text) => `<text x="210" y="1004" fill="${fg}" font-size="24" opacity="0.6">${esc(text || "")}</text>`;

function radar(b, f) {
  return frame(b, ({ fg, acc }) => `
    <text x="64" y="150" fill="${acc}" font-size="30" font-weight="800" letter-spacing="6">${esc(upper(f.kicker || "Culture Radar"))}</text>
    <text x="64" y="196" fill="${fg}" font-size="24" opacity="0.75">${esc([upper(f.category || ""), f.date || ""].filter(Boolean).join("  ·  "))}</text>
    <text x="64" fill="${fg}" font-size="86" font-weight="800">${tspans(wrap(f.headline, 21, 4), 64, 470, 96)}</text>
    <text x="64" fill="${fg}" font-size="33" opacity="0.9" font-family="${esc(b.fontBody)}">${tspans(wrap(f.body, 48, 3), 64, 820, 46)}</text>
    ${attributionLine(fg, f.source ? `Source: ${f.source}` : "")}`);
}

function take(b, f) {
  const label = upper(f.kicker || `${b.logoText} Take`);
  const w = Math.max(232, 40 + label.length * 22);
  return frame(b, ({ fg, acc, bg }) => `
    <rect x="64" y="108" width="${w}" height="58" fill="${acc}"/>
    <text x="84" y="149" fill="${bg}" font-size="32" font-weight="800" letter-spacing="4">${esc(label)}</text>
    <text x="64" fill="${fg}" font-size="94" font-weight="800">${tspans(wrap(f.headline, 19, 4), 64, 380, 104)}</text>
    <text x="64" fill="${fg}" font-size="37" opacity="0.9" font-family="${esc(b.fontBody)}">${tspans(wrap(f.body, 44, 3), 64, 800, 52)}</text>
    ${attributionLine(fg, f.source ? `Source: ${f.source}` : "")}`);
}

function scene(b, f) {
  return frame(b, ({ fg, acc }) => `
    <text x="64" y="150" fill="${acc}" font-size="30" font-weight="800" letter-spacing="6">${esc(upper(f.kicker || "Scene Watch"))}</text>
    <text x="64" fill="${fg}" font-size="82" font-weight="800">${tspans(wrap(f.headline, 21, 3), 64, 330, 92)}</text>
    <text x="64" fill="${fg}" font-size="33" opacity="0.9" font-family="${esc(b.fontBody)}">${tspans(wrap(f.body, 48, 4), 64, 640, 46)}</text>
    <text x="64" y="892" fill="${fg}" font-size="34" font-weight="800">${esc(f.cta || "Would you go?")}</text>`);
}

function aesthetic(b, f) {
  return frame(b, ({ fg, acc }) => `
    <text x="64" y="150" fill="${acc}" font-size="30" font-weight="800" letter-spacing="6">${esc(upper(f.kicker || "Aesthetic Breakdown"))}</text>
    <text x="64" fill="${fg}" font-size="78" font-weight="800">${tspans(wrap(f.headline, 22, 4), 64, 770, 86)}</text>
    ${attributionLine(fg, f.source ? `Source: ${f.source}` : "")}`);
}

function quote(b, f) {
  const label = f.quoteKind === "paraphrase" ? `Paraphrasing ${f.attribution}` : f.attribution;
  return frame(b, ({ fg, acc }) => `
    <text x="64" y="150" fill="${acc}" font-size="30" font-weight="800" letter-spacing="6">${esc(upper(f.kicker || b.logoText))}</text>
    ${f.quoteKind === "house_line" ? "" : `<text x="60" y="430" fill="${acc}" font-size="220" font-weight="800" opacity="0.9">“</text>`}
    <text x="64" fill="${fg}" font-size="72" font-weight="800">${tspans(wrap(f.quote, 24, 6), 64, 480, 84)}</text>
    <text x="64" y="900" fill="${acc}" font-size="30" font-weight="700">${esc(label || "")}</text>`);
}

function carousel(b, f) {
  const slides = [];
  slides.push(
    frame(b, ({ fg, acc }) => `
    <text x="64" y="150" fill="${acc}" font-size="28" font-weight="800" letter-spacing="6">${esc(upper(f.kicker || b.logoText))}</text>
    <text x="64" fill="${fg}" font-size="96" font-weight="800">${tspans(wrap(f.coverHook, 18, 5), 64, 430, 106)}</text>
    <text x="64" y="900" fill="${acc}" font-size="30" font-weight="700">Swipe →</text>`)
  );
  (f.slides || []).slice(0, 6).forEach((s, i) => {
    // A quote slide prints its marks and its source, so it never reads as the
    // desk's own line; a stat slide sets its figure big; a slide with no
    // heading is one sentence standing alone, set large.
    const statSize = String(s.heading || "").length <= 6 ? 170 : String(s.heading || "").length <= 11 ? 120 : 84;
    const inner = s.kind === "quote"
      ? ({ fg }) => `
      <text x="64" fill="${fg}" font-size="60" font-weight="800">${tspans(wrap(`“${s.heading}”`, 24, 6), 64, 330, 72)}</text>
      <text x="64" y="860" fill="${fg}" font-size="34" opacity="0.9" font-family="${esc(b.fontBody)}">${esc(`— ${s.body}`)}</text>`
      : s.kind === "stat"
      ? ({ fg }) => `
      <text x="64" y="${230 + statSize}" fill="${fg}" font-size="${statSize}" font-weight="800">${esc(s.heading)}</text>
      <text x="64" fill="${fg}" font-size="40" opacity="0.9" font-family="${esc(b.fontBody)}">${tspans(wrap(s.body, 38, 6), 64, 330 + statSize, 56)}</text>`
      : s.heading
      ? ({ fg }) => `
      <text x="64" fill="${fg}" font-size="64" font-weight="800">${tspans(wrap(s.heading, 22, 3), 64, 330, 76)}</text>
      <text x="64" fill="${fg}" font-size="40" opacity="0.9" font-family="${esc(b.fontBody)}">${tspans(wrap(s.body, 38, 7), 64, 580, 56)}</text>`
      : ({ fg }) => `
      <text x="64" fill="${fg}" font-size="56" font-weight="800">${tspans(wrap(s.body, 26, 9), 64, 330, 70)}</text>`;
    slides.push(
      frame(b, (colors) => `
      <text x="64" y="150" fill="${colors.acc}" font-size="40" font-weight="800">${String(i + 1).padStart(2, "0")}</text>${inner(colors)}`)
    );
  });
  slides.push(
    frame(b, ({ fg, acc }) => `
    <text x="64" fill="${fg}" font-size="80" font-weight="800">${tspans(wrap(f.cta || `More on ${b.name}`, 18, 3), 64, 460, 92)}</text>
    <text x="64" y="700" fill="${acc}" font-size="34" font-weight="700">${esc(b.handle || b.name)}</text>`)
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
