/* Type on a canvas: wrapping, balancing, tracking (drawn by hand: Safari's canvas has no
   letterSpacing), and words that arrive on their own time. */
import { clamp } from "./kit.js";

/** "Which *actions* count|today" to words. Each knows which part is gold and whether a line break is
    forced before it: "*3%*." is one word in two colours. */
export function words(text) {
  const out = [];
  let gold = false, brk = false, word = null;
  const end = () => { if (word && word.text) { out.push(word); } word = null; };
  for (const ch of String(text || "")) {
    if (ch === "*") { gold = !gold; continue; }
    if (ch === "|") { end(); brk = true; continue; }
    if (/\s/.test(ch)) { end(); continue; }
    if (!word) { word = { text: "", runs: [], brk }; brk = false; }
    word.text += ch;
    const last = word.runs[word.runs.length - 1];
    if (last && last.gold === gold) last.text += ch; else word.runs.push({ text: ch, gold });
  }
  end();
  return out;
}

export const font = (kit, style, size) => `${style.weight} ${size}px ${kit.font}, sans-serif`;

export function measure(g, text, size, track) { return g.measureText(text).width + track * size * text.length; }

/** Fit words into a width: at most style.lines lines, shrinking no further than style.min. */
export function layout(g, kit, styleName, list, width, opt = {}) {
  const style = { ...kit.type[styleName], ...opt };
  const src = style.upper ? list.map((w) => ({ ...w, text: w.text.toUpperCase(), runs: w.runs.map((r) => ({ ...r, text: r.text.toUpperCase() })) })) : list;
  const wrap = (size, max) => {
    g.font = font(kit, style, size);
    const space = measure(g, " ", size, style.track);
    const lines = [];
    let line = null;
    for (const w of src) {
      const ww = measure(g, w.text, size, style.track) - style.track * size;
      if (!line || w.brk || line.w + space + ww > max) { line = { words: [], w: 0 }; lines.push(line); }
      const x = line.words.length ? line.w + space : 0;
      line.words.push({ ...w, x, w: ww });
      line.w = x + ww;
    }
    return lines;
  };
  let size = style.size, lines;
  for (;;) {
    lines = wrap(size, width);
    const wide = Math.max(0, ...lines.map((l) => l.w));
    if ((lines.length <= style.lines && wide <= width + 1) || size <= style.min) break;
    size = Math.max(style.min, size - 2);
  }
  // Balance: the narrowest measure that still gives the same number of lines.
  if (lines.length > 1 && !src.some((w) => w.brk)) {
    let lo = width * 0.4, hi = width;
    for (let i = 0; i < 10; i++) { const mid = (lo + hi) / 2, t = wrap(size, mid); if (t.length <= lines.length && Math.max(...t.map((l) => l.w)) <= mid + 1) hi = mid; else lo = mid; }
    lines = wrap(size, hi);
  }
  const wide = Math.max(0, ...lines.map((l) => l.w));
  return { lines, size, style, w: wide, h: lines.length * size * style.line, fits: lines.length <= style.lines && wide <= width + 1 };
}

/** One run of text with tracking, kerning kept. */
export function run(g, text, x, y, size, track) {
  if (!track) { g.fillText(text, x, y); return; }
  for (let i = 0; i < text.length; i++) {
    if (text[i] === " ") continue;
    g.fillText(text[i], x + g.measureText(text.slice(0, i + 1)).width - g.measureText(text[i]).width + track * size * i, y);
  }
}

/** Draw a layout with its top left at x, y. `state(word, index)` gives {a, dy, color} for each word. */
export function draw(g, kit, lay, x, y, state, align = "left") {
  const { size, style } = lay;
  g.font = font(kit, style, size);
  g.textBaseline = "alphabetic";
  let i = 0;
  lay.lines.forEach((line, n) => {
    const base = y + n * size * style.line + size * (style.line / 2 + 0.36);
    const x0 = align === "center" ? x - line.w / 2 : align === "right" ? x - line.w : x;
    for (const w of line.words) {
      const s = state(w, i++);
      if (!s || s.a <= 0.001) continue;
      g.globalAlpha = clamp(s.a);
      let rx = x0 + w.x;
      for (const r of w.runs) {
        g.fillStyle = r.gold && s.gold ? s.gold : s.color;
        run(g, r.text, rx, base + (s.dy || 0), size, style.track);
        rx += measure(g, r.text, size, style.track);
      }
    }
  });
  g.globalAlpha = 1;
}
