// Culture Engine — the "grain_poster" template pack (1080 x 1350).
// On a 9:16 canvas (story, reel) the ground or the photo fills the frame and
// these layouts sit inside its safe zone (common.js place()).
//
// A community-post look: one tall condensed headline, upper case, centred and
// set as large as the frame allows, on a textured ground; a short prompt under
// it ("Let us know in the comments" and a speech bubble); the desk's wordmark
// small in the top-left corner. Carousels run short: the question as the cover,
// FAQ-style pages that stack heading and answer down the left, and a closing
// frame that is the desk's action word beside its mark ("Follow" + logo) over a
// photo.
//
// Everything that names a desk comes from its brand and its copy: the faces
// (display for the headline and labels, body for the action word), the colours,
// the corner mark (brand.mark, else the logo), the line under a question
// (brand.prompt), the closing word (brand.actionLabel), the grounds it rotates
// through (brand.grounds) and a series mark under the prompt
// (fields.seriesMark, from the franchise).
//
// The grounds are owned JPEGs in assets/textures/ (scripts/make-textures.mjs):
//   grain      black with a fine salt grain
//   denim      a charcoal diagonal twill
//   blue_wall  a pale blue painted block wall
// A graphic takes one of the desk's grounds by a hash of its headline, so the
// same graphic always renders on the same ground and a feed varies. Each has a
// <name>_tall.jpg at 1080 x 1920 for a 9:16 canvas: the same ground drawn
// taller, so its grain is not stretched.

import { readFileSync } from "node:fs";
import path from "node:path";
import { APP_ROOT } from "../paths.js";
import { capHeight, fitText, measureText, wrapText } from "../fonts.js";
import { esc, loadLogo, place, upper } from "./common.js";

export const WIDTH = 1080;
export const HEIGHT = 1350;

export const GROUNDS = ["grain", "denim", "blue_wall"];
// Grounds light enough that the muted tone would fade: their secondary text takes the main colour.
const LIGHT_GROUNDS = ["blue_wall"];

export const TEMPLATES = [
  { key: "poster_post", name: "Question post", assetType: "post", description: "One big condensed question or headline, a prompt under it. On a textured ground, or over a photo." },
  { key: "poster_quote", name: "Quote", assetType: "quote_card", description: "A line in condensed capitals, centred, with who said it." },
  { key: "poster_carousel", name: "Carousel", assetType: "carousel", description: "Question cover, FAQ-style pages, and a closing frame with the desk's action word and mark over a photo." }
];

// The post takes a photo behind its headline; the carousel hangs its photo
// behind the closing frame. The quote card stays on its ground.
export const PHOTO_TEMPLATES = ["poster_post", "poster_carousel"];

export function templateKeyFor(assetType) {
  if (assetType === "quote_card") return "poster_quote";
  if (assetType === "carousel") return "poster_carousel";
  return "poster_post";
}

// ---------------------------------------------------------------------------
// Grid
// ---------------------------------------------------------------------------

const PAD = 64;
const CONTENT_W = WIDTH - PAD * 2;
const HEAD_W = Math.round(WIDTH * 0.88); // the widest a centred headline line runs
const PITCH = 1.13; // line pitch as a multiple of the cap height: the lines nearly touch
const CORNER_H = 52; // the corner mark's height
const HEAD_SIZES = [260, 240, 220, 204, 190, 176, 164, 152, 142, 132, 122, 114, 106, 98, 90, 84, 78];
// Everything a reader has to see: the corner mark, the type (an FAQ page's
// title starts 4px left of the margin), the series mark and the photo credit
// up the right edge. The ground and a photo are not in it: they fill the frame.
export const CONTENT_BOX = { left: PAD - 4, top: PAD, right: WIDTH - 20, bottom: HEIGHT - PAD + 4 };
const placement = (brand) => place(brand, { width: WIDTH, height: HEIGHT }, CONTENT_BOX);

const textures = new Map();
function ground(name) {
  if (!textures.has(name)) {
    let href = null;
    try {
      href = `data:image/jpeg;base64,${readFileSync(path.join(APP_ROOT, "assets", "textures", `${name}.jpg`)).toString("base64")}`;
    } catch {
      href = null;
    }
    textures.set(name, href);
  }
  return textures.get(name);
}

/** The ground a graphic takes: one of the desk's, picked by its headline so it never changes. */
export function groundFor(brand, seed = "") {
  const list = (Array.isArray(brand.grounds) ? brand.grounds : []).filter((g) => GROUNDS.includes(g));
  const pool = list.length ? list : ["grain"];
  let h = 0;
  for (const ch of String(seed)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return pool[h % pool.length];
}

// ---------------------------------------------------------------------------
// Type
// ---------------------------------------------------------------------------

const display = (b) => b.type?.display || { family: b.fontHeading, weight: 400 };
const capOf = (b, size) => capHeight(display(b).family, display(b).weight) * size;

/**
 * Lines of `text` at `size`, wrapped as evenly as the line count allows: the
 * narrowest width that still gives the same number of lines, so a question
 * breaks "WHO'S HAD / THE GREATEST / ALBUM ROLLOUT" and not into a long line
 * over a stub.
 */
function balanced(b, text, size, width, track = 0) {
  const { family, weight } = display(b);
  const opts = { size, weight, family, letterSpacing: track * size };
  const first = wrapText(text, { ...opts, width });
  let lo = Math.round(width * 0.4);
  let hi = width;
  while (hi - lo > 4) {
    const mid = Math.round((lo + hi) / 2);
    const tryLines = wrapText(text, { ...opts, width: mid }).lines;
    if (tryLines.length <= first.lines.length && tryLines.every((l) => measureText(l, opts) <= mid)) hi = mid;
    else lo = mid;
  }
  return wrapText(text, { ...opts, width: hi }).lines;
}

/** The headline set as large as fits `maxH` in `maxLines`, balanced. A hook too long for the smallest size is clipped. */
function headline(b, text, { maxH, maxLines = 6, width = HEAD_W, sizes = HEAD_SIZES, track = 0 }) {
  const str = upper(text);
  const { family, weight } = display(b);
  const set = (size, lines) => {
    const cap = capOf(b, size);
    const pitch = Math.round(cap * PITCH);
    return { lines, size, cap, pitch, height: cap + (lines.length - 1) * pitch, track: track * size };
  };
  for (const size of sizes) {
    const lines = balanced(b, str, size, width, track);
    if (lines.length > maxLines) continue;
    // A single word wider than the frame never fits at this size.
    if (lines.some((l) => measureText(l, { size, weight, family, letterSpacing: track * size }) > width + 1)) continue;
    const block = set(size, lines);
    if (block.height <= maxH) return block;
  }
  const size = sizes[sizes.length - 1];
  const pitch = Math.round(capOf(b, size) * PITCH);
  const fitLines = Math.max(1, Math.min(maxLines, Math.floor((maxH - capOf(b, size)) / pitch) + 1));
  return set(size, wrapText(str, { width, size, weight, family, letterSpacing: track * size, maxLines: fitLines }).lines);
}

/** A block of condensed capitals at a fixed size, wrapped to `width` and clipped to `maxLines`. */
function caps(b, text, { size, width = CONTENT_W, maxLines = 3, track = 0, lead = 1.16 }) {
  const { family, weight } = display(b);
  const { lines } = wrapText(upper(text), { width, size, weight, family, letterSpacing: track * size, maxLines });
  const cap = capOf(b, size);
  return { lines: String(text || "").trim() ? lines : [], size, cap, pitch: Math.round(cap * lead + size * 0.12), track: track * size };
}

const blockHeight = (block) => (block.lines.length ? block.cap + (block.lines.length - 1) * block.pitch : 0);

/** Draw a block with its first baseline at `y`. */
function draw(b, block, { x, y, fill, anchor = "start" }) {
  if (!block.lines.length) return "";
  const { family, weight } = display(b);
  const spans = block.lines.map((l, i) => `<tspan x="${x}" y="${(y + i * block.pitch).toFixed(1)}">${esc(l)}</tspan>`).join("");
  const track = block.track ? ` letter-spacing="${block.track.toFixed(2)}"` : "";
  return `<text fill="${fill}" font-family="${esc(family)}" font-size="${block.size}" font-weight="${weight}"${track}${anchor === "start" ? "" : ` text-anchor="${anchor}"`}>${spans}</text>`;
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

/** A speech bubble with three dots, sat on a baseline, `h` tall. */
function bubble(x, baseline, h, fill, dots) {
  const w = h * 1.18;
  const cy = baseline - h * 0.56;
  const rx = w / 2;
  const ry = h * 0.42;
  const tail = `M${(x + w * 0.2).toFixed(1)} ${(cy + ry * 0.7).toFixed(1)} L${(x + w * 0.08).toFixed(1)} ${baseline.toFixed(1)} L${(x + w * 0.42).toFixed(1)} ${(cy + ry * 0.92).toFixed(1)} Z`;
  const dot = (k) => `<circle cx="${(x + rx + (k - 1) * w * 0.24).toFixed(1)}" cy="${cy.toFixed(1)}" r="${(h * 0.075).toFixed(1)}" fill="${dots}"/>`;
  return `<g><ellipse cx="${(x + rx).toFixed(1)}" cy="${cy.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="${fill}"/><path d="${tail}" fill="${fill}"/>${[0, 1, 2].map(dot).join("")}</g>`;
}

/** The prompt line, centred, with a speech bubble after it when it asks for comments. */
function prompt(b, text, y, c) {
  if (!String(text || "").trim()) return { svg: "", height: 0 };
  const size = 46;
  const track = -0.03;
  const { family, weight } = display(b);
  const str = upper(text);
  const line = wrapText(str, { width: CONTENT_W - 80, size, weight, family, letterSpacing: track * size, maxLines: 1 }).lines[0] || "";
  const w = measureText(line, { size, weight, family, letterSpacing: track * size });
  const cap = capOf(b, size);
  const withBubble = /comment/i.test(text);
  const bubbleH = cap * 1.25;
  const total = w + (withBubble ? 14 + bubbleH * 1.18 : 0);
  const x = (WIDTH - total) / 2;
  const svg = `<text x="${x.toFixed(1)}" y="${y}" fill="${c.text}" font-family="${esc(family)}" font-size="${size}" font-weight="${weight}" letter-spacing="${(track * size).toFixed(2)}">${esc(line)}</text>${withBubble ? bubble(x + w + 14, y + 2, bubbleH, c.text, c.background) : ""}`;
  return { svg, height: cap };
}

function cornerMark(b, c) {
  const logo = loadLogo(b.mark) || loadLogo(b.logo);
  if (!logo) {
    const name = b.logoText || b.name || "";
    return name ? `<text x="${PAD}" y="${PAD + 40}" fill="${c.text}" font-family="${esc(display(b).family)}" font-size="44">${esc(upper(name))}</text>` : "";
  }
  const w = Math.min(320, CORNER_H * logo.aspect);
  const h = w / logo.aspect;
  return `<image href="${logo.href}" x="${PAD}" y="${PAD}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"/>`;
}

function seriesMark(f, y) {
  const logo = f.seriesMark ? loadLogo(f.seriesMark) : null;
  if (!logo) return "";
  const h = Math.min(84, 300 / logo.aspect);
  const w = h * logo.aspect;
  return `<image href="${logo.href}" x="${((WIDTH - w) / 2).toFixed(1)}" y="${(y - h).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"/>`;
}

/**
 * The frame: a ground (or a photo, darkened) drawn to the canvas, then the
 * content inside the placement, which is the identity on this pack's own canvas.
 */
function frame(b, inner, { seed = "", photo = null, shade = 0.5 } = {}) {
  const name = groundFor(b, seed);
  const c = !photo?.href && LIGHT_GROUNDS.includes(name) ? { ...b.colors, textMuted: b.colors.text } : b.colors;
  const mono = b.photoFinish === "mono";
  const p = placement(b);
  let base;
  let credit = "";
  if (photo?.href) {
    base = `<rect width="${p.width}" height="${p.height}" fill="${c.background}"/>
  <image href="${photo.href}" x="0" y="0" width="${p.width}" height="${p.height}" preserveAspectRatio="xMidYMid slice"${mono ? ` filter="url(#mono)"` : ""}/>
  <rect width="${p.width}" height="${p.height}" fill="${c.background}" fill-opacity="${shade}"/>
  <rect width="${p.width}" height="${p.height}" fill="url(#vignette)"/>`;
    credit = photo.credit ? `<text transform="translate(${WIDTH - 26} ${HEIGHT - PAD}) rotate(-90)" fill="${c.textDim}" font-family="${esc(b.fontBody)}" font-size="16" letter-spacing="1">${esc(photo.credit.slice(0, 90))}</text>` : "";
  } else {
    // A 9:16 canvas takes the ground's own tall file; without one the 4:5 file is scaled to fill.
    const href = (p.tall && ground(`${name}_tall`)) || ground(name);
    base = `<rect width="${p.width}" height="${p.height}" fill="${c.background}"/>${href ? `\n  <image href="${href}" x="0" y="0" width="${p.width}" height="${p.height}" preserveAspectRatio="xMidYMid slice"/>` : ""}`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${p.width}" height="${p.height}" viewBox="0 0 ${p.width} ${p.height}">
  <defs>
    <radialGradient id="vignette" cx="0.5" cy="0.5" r="0.75"><stop offset="0.55" stop-color="${c.background}" stop-opacity="0"/><stop offset="1" stop-color="${c.background}" stop-opacity="0.55"/></radialGradient>
    <filter id="mono" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values="0"/></filter>
  </defs>
  ${base}
  ${p.open}
  ${credit}
  ${inner(c)}
  ${p.close}
</svg>`;
}

// ---------------------------------------------------------------------------
// Layouts
// ---------------------------------------------------------------------------

/**
 * The question post (and a carousel's cover): the headline centred, the
 * prompt under it, a series mark under that. A question takes its context
 * above it as a small line; a statement takes it below.
 */
function post(b, f, { text = f.headline, photo = f.photo, cta = f.cta } = {}) {
  const isQuestion = /\?\s*$/.test(String(text || "").trim());
  // A question takes the desk's own prompt line under it; anything else its call to action, if it has one.
  if (isQuestion && b.prompt) cta = b.prompt;
  const context = caps(b, f.body, { size: 40, maxLines: 2, track: 0.01 });
  const hasMark = Boolean(f.seriesMark && loadLogo(f.seriesMark));
  const ctaH = String(cta || "").trim() ? capOf(b, 46) : 0;
  const contextH = blockHeight(context);
  // The headline has the frame between the corner mark and whatever sits under it.
  const top = PAD + CORNER_H + 70 + (isQuestion && contextH ? contextH + 48 : 0);
  const bottom = HEIGHT - 110 - (hasMark ? 120 : 0) - (ctaH ? ctaH + 64 : 0) - (!isQuestion && contextH ? contextH + 52 : 0);
  const head = headline(b, text, { maxH: bottom - top, maxLines: 7 });
  // The group (context, headline, prompt) sits on the optical centre, a little high.
  const group = (isQuestion && contextH ? contextH + 48 : 0) + head.height + (ctaH ? ctaH + 64 : 0) + (!isQuestion && contextH ? contextH + 52 : 0);
  let y = Math.max(top - (isQuestion && contextH ? contextH + 48 : 0), Math.round(HEIGHT * 0.5 - group / 2));
  return frame(
    b,
    (c) => {
      let out = cornerMark(b, c);
      if (isQuestion && contextH) {
        out += draw(b, context, { x: WIDTH / 2, y: y + context.cap, fill: c.textMuted, anchor: "middle" });
        y += contextH + 48;
      }
      out += draw(b, head, { x: WIDTH / 2, y: y + head.cap, fill: c.text, anchor: "middle" });
      y += head.height;
      if (!isQuestion && contextH) {
        out += draw(b, context, { x: WIDTH / 2, y: y + 52 + context.cap, fill: c.textMuted, anchor: "middle" });
        y += contextH + 52;
      }
      if (ctaH) {
        out += prompt(b, cta, Math.round(y + 64 + ctaH), c).svg;
        y += ctaH + 64;
      }
      if (hasMark) out += seriesMark(f, Math.min(HEIGHT - 90, y + 150));
      return out;
    },
    { seed: text, photo }
  );
}

function quote(b, f) {
  const who = f.quoteKind === "paraphrase" ? `Paraphrasing ${f.attribution}` : f.attribution;
  const credit = caps(b, who ? `— ${who}` : "", { size: 40, maxLines: 1, track: 0.01 });
  const creditH = blockHeight(credit);
  const head = headline(b, `“${String(f.quote || "").replace(/^[“"]|[”"]$/g, "")}”`, { maxH: HEIGHT - 2 * (PAD + CORNER_H + 80) - (creditH ? creditH + 56 : 0), maxLines: 8, sizes: HEAD_SIZES.filter((s) => s <= 190) });
  const group = head.height + (creditH ? creditH + 56 : 0);
  const y = Math.round(HEIGHT * 0.5 - group / 2);
  return frame(
    b,
    (c) => `${cornerMark(b, c)}
  ${draw(b, head, { x: WIDTH / 2, y: y + head.cap, fill: c.text, anchor: "middle" })}
  ${creditH ? draw(b, credit, { x: WIDTH / 2, y: y + head.height + 56 + credit.cap, fill: c.textMuted, anchor: "middle" }) : ""}`,
    { seed: f.quote }
  );
}

/** One heading-and-answer pair on an FAQ page. */
function beat(b, s) {
  const answer = (text) => caps(b, text, { size: 46, maxLines: 4, track: -0.01, lead: 1.12 });
  if (s.kind === "stat") return { head: caps(b, s.heading, { size: 150, maxLines: 1 }), body: answer(s.body) };
  if (s.kind === "quote") return { head: caps(b, `“${s.heading}”`, { size: 72, maxLines: 4, lead: 1.1 }), body: answer(s.body ? `— ${s.body}` : "") };
  if (!s.heading) return { head: caps(b, s.body, { size: 64, maxLines: 5, lead: 1.1 }), body: answer("") };
  return { head: caps(b, s.heading, { size: 84, maxLines: 3, lead: 1.08 }), body: answer(s.body) };
}

const ANSWER_GAP = 24; // between a heading and its answer
const BEAT_GAP = 72; // between one pair and the next
const beatHeight = (x) => blockHeight(x.head) + (x.body.lines.length ? ANSWER_GAP + blockHeight(x.body) : 0);

/**
 * FAQ pages: the series as a big title top-left on the first, then the
 * heading-and-answer pairs stacked down the left. As few pages as the pairs
 * need, split evenly (four pairs are two and two, not three and one).
 */
function infoPages(b, f, seed) {
  const title = headline(b, f.kicker || b.name || "", { maxH: 300, maxLines: 2, width: CONTENT_W, sizes: [200, 184, 168, 152, 138, 124, 112, 100] });
  const beats = (f.slides || []).slice(0, 6).map((s) => beat(b, s)).filter((x) => x.head.lines.length || x.body.lines.length);
  if (!beats.length) return [];
  const floor = HEIGHT - 110;
  const top = (first) => (first ? PAD + title.height + 96 : PAD + 24);
  const fits = (group, first) => group.reduce((h, x, i) => h + beatHeight(x) + (i ? BEAT_GAP : 0), top(first)) <= floor;
  // The fewest pages, from an even split upward, whose every page fits.
  let pages = null;
  for (let count = 1; count <= Math.min(3, beats.length) && !pages; count += 1) {
    const per = Math.ceil(beats.length / count);
    const split = Array.from({ length: count }, (_, k) => beats.slice(k * per, (k + 1) * per)).filter((g) => g.length);
    if (split.every((g, k) => fits(g, k === 0))) pages = split;
  }
  // Too much for three pages: one pair per page, the rest dropped.
  pages ||= beats.slice(0, 3).map((x) => [x]);
  return pages.map((items, i) => {
    let y = top(i === 0);
    const placed = items.map((x) => {
      const at = y;
      y += beatHeight(x) + BEAT_GAP;
      return { ...x, y: at };
    });
    return frame(
      b,
      (c) =>
        (i === 0 ? draw(b, title, { x: PAD - 4, y: PAD + title.cap, fill: c.text }) : "") +
        placed
          .map((x) => draw(b, x.head, { x: PAD, y: x.y + x.head.cap, fill: c.text }) + (x.body.lines.length ? draw(b, x.body, { x: PAD, y: x.y + blockHeight(x.head) + ANSWER_GAP + x.body.cap, fill: c.textMuted }) : ""))
          .join(""),
      { seed }
    );
  });
}

/** The closing frame: the desk's action word beside its mark, centred, over the photo. */
function closing(b, f, seed) {
  const logo = loadLogo(b.logo);
  const word = String(b.actionLabel || "").trim();
  const wordSize = 132;
  const weight = b.type?.body?.weight || 500;
  const wordW = word ? measureText(word, { size: wordSize, weight, family: b.fontBody, letterSpacing: -0.03 * wordSize }) : 0;
  const wordCap = capHeight(b.fontBody, weight) * wordSize;
  const logoH = logo ? Math.min(176, (CONTENT_W - wordW - 40) / logo.aspect) : 0;
  const logoW = logo ? logoH * logo.aspect : 0;
  const gap = word && logo ? 40 : 0;
  const total = wordW + gap + logoW;
  const x = (WIDTH - total) / 2;
  const centre = Math.round(HEIGHT * 0.5);
  return frame(
    b,
    (c) => {
      let out = "";
      if (word) out += `<text x="${x.toFixed(1)}" y="${(centre + wordCap / 2).toFixed(1)}" fill="${c.text}" font-family="${esc(b.fontBody)}" font-size="${wordSize}" font-weight="${weight}" letter-spacing="${(-0.03 * wordSize).toFixed(2)}">${esc(word)}</text>`;
      if (logo) out += `<image href="${logo.href}" x="${(x + wordW + gap).toFixed(1)}" y="${(centre - logoH / 2).toFixed(1)}" width="${logoW.toFixed(1)}" height="${logoH.toFixed(1)}"/>`;
      if (!word && !logo) out += draw(b, headline(b, b.name || "", { maxH: 300, maxLines: 2 }), { x: WIDTH / 2, y: centre, fill: c.text, anchor: "middle" });
      return out;
    },
    { seed, photo: f.photo, shade: 0.42 }
  );
}

function carousel(b, f) {
  const seed = f.coverHook || f.headline;
  return [post(b, f, { text: f.coverHook || f.headline, photo: null, cta: f.cta }), ...infoPages(b, f, seed), closing(b, f, seed)];
}

export function render(templateKey, brand, fields) {
  switch (templateKey) {
    case "poster_carousel":
      return carousel(brand, fields);
    case "poster_quote":
      return [quote(brand, fields)];
    default:
      return [post(brand, fields)];
  }
}
