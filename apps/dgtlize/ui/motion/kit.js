/* The brand kit as the drawing code sees it: tokens read out of the kit's own stylesheets, the
   type scale, easing, and its logos. No value of the brand is written down here. */

export const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const mix = (a, b, p) => a + (b - a) * p;
export const smooth = (p) => { p = clamp(p); return p * p * (3 - 2 * p); };

/** cubic-bezier(x1, y1, x2, y2) as a function of progress. */
export function bezier(x1, y1, x2, y2) {
  const at = (a, b, t) => ((1 - 3 * b + 3 * a) * t + 3 * b - 6 * a) * t * t + 3 * a * t;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0, hi = 1, t = x;
    for (let i = 0; i < 24; i++) { const v = at(x1, x2, t); if (Math.abs(v - x) < 1e-5) break; if (v < x) lo = t; else hi = t; t = (lo + hi) / 2; }
    return at(y1, y2, t);
  };
}

const image = (src) => new Promise((ok, no) => {
  const i = new Image();
  i.onload = () => ok(i);
  i.onerror = () => no(new Error(`Could not load ${src}`));
  i.src = src;
});

/** An SVG without a size of its own, drawn sharp at any scale. */
async function svgImage(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Could not load ${url}`);
  const text = await r.text();
  const box = /viewBox="([^"]+)"/.exec(text)[1].split(/[\s,]+/).map(Number);
  const k = 1600 / Math.max(box[2], box[3]);
  const sized = text.replace("<svg ", `<svg width="${Math.round(box[2] * k)}" height="${Math.round(box[3] * k)}" `);
  const img = await image(URL.createObjectURL(new Blob([sized], { type: "image/svg+xml" })));
  return { img, box, text };
}

export const OWN = "dgtl";                 // the app's own kit, and what another kit falls back on
const SHARED = ["type", "motion", "movements", "materials", "daylight", "sound"];
const BODY = ["body", "meta", "label"];    // the styles set in a kit's second face, when it has one

export async function loadKit(id = OWN, base = "motion/") {
  const root = new URL(`${base}kits/${id}/`, document.baseURI).href;
  const get = async (f, as = "text", from = root) => {
    const r = await fetch(from + f);
    if (!r.ok) throw new Error(`The ${id} kit has no ${f}.`);
    return r[as]();
  };
  const kit = await get("kit.json", "json");
  if (id !== OWN) {                          // what a kit doesn't say about moving, type, materials, light and sound is the app's own (kits.py does the same)
    const own = await get("kit.json", "json", new URL(`${base}kits/${OWN}/`, document.baseURI).href);
    for (const n of SHARED) kit[n] = n === "motion" && kit[n] ? { ...own[n], ...kit[n] } : kit[n] || own[n];
  }
  for (const f of kit.fonts || []) {         // a kit that brings its own faces; the app's own are already on the page
    const w = f.weight || 400, top = !kit.fonts.some((o) => o.family === f.family && (o.weight || 400) > w);     // the heaviest answers for anything heavier, or the browser smears it into a fake bold
    const face = new FontFace(f.family, `url("${root}${f.file}")`, { weight: top && w < 900 ? `${w} 900` : String(w), style: f.style || "normal" });
    document.fonts.add(await face.load());
  }
  const tokens = {};
  for (const f of kit.tokens) {
    const css = (await get(f)).replace(/\/\*[\s\S]*?\*\//g, "");
    const rootBlock = /:root\s*\{([\s\S]*?)\}/.exec(css);
    for (const m of (rootBlock ? rootBlock[1] : "").matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) tokens[m[1]] = m[2].trim();
  }
  const token = (n) => { if (!(n in tokens)) throw new Error(`The ${id} kit has no token ${n}.`); return tokens[n]; };
  const px = (n) => parseFloat(token(n));
  const type = {};
  for (const [name, t] of Object.entries(kit.type)) type[name] = { ...t, size: t.token ? px(t.token) : t.max, family: (BODY.includes(name) && kit.bodyFont) || kit.font };
  const [x1, y1, x2, y2] = /cubic-bezier\(([^)]+)\)/.exec(token("--sc-ease"))[1].split(",").map(Number);
  const [logo, spark] = await Promise.all([svgImage(root + kit.logo), svgImage(root + kit.spark)]);
  await Promise.all([kit.font, kit.bodyFont].filter(Boolean).flatMap((f) => [500, 700, 800].map((w) => document.fonts.load(`${w} 80px "${f}"`))));
  const m = px("--sc-margin"), W = px("--sc-width"), tall = px("--sc-tall-h");
  return {
    ...kit, root, type, token, px, logo, spark,
    logoCrop: kit.logoCrop || logo.box,      // the part of the logo's picture that is the mark; all of it unless told
    glyphs: kit.glyphs ? root + kit.glyphs : new URL(`${base}../fonts/Manrope_800ExtraBold.ttf`, document.baseURI).href,
    ease: bezier(x1, y1, x2, y2),
    /** A token's colour at an opacity. */
    ink(name, a = 1) {
      const v = token(name), h = /^#([0-9a-f]{6})$/i.exec(v);
      if (!h) return v;
      const n = parseInt(h[1], 16);
      return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
    },
    formats: {
      reel: { w: W, h: tall, x0: m, y0: px("--sc-reel-top"), x1: W - px("--sc-reel-right"), y1: tall - px("--sc-reel-bottom") },
      story: { w: W, h: tall, x0: m, y0: px("--sc-story-top"), x1: W - m, y1: tall - px("--sc-story-bottom") },
      feed: { w: W, h: px("--sc-feed-h"), x0: m, y0: m, x1: W - m, y1: px("--sc-feed-h") - m },
      square: { w: W, h: px("--sc-square-h"), x0: m, y0: m, x1: W - m, y1: px("--sc-square-h") - m },
    },
  };
}
