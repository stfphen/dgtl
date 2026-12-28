/* Captions: the ways a sentence can arrive. A video picks one, and every scene's main text uses it.
   The plain one, "light", is `spoken` in stage.js; these are the others.

   Each is given the words, the style they are set in, the width they have and the moment each is said,
   and hands back how tall it is and a `paint` for any moment. Like everything on the stage, what it
   paints depends on that moment alone.

   Three things hold for all of them. The opening scene is on screen from its first frame, dim, and lights
   up, because that frame is the hook. A phrase marked *like this* is the gold one, and gold is on nothing
   else: the word being said is told apart by being bright. And nothing leaves the width it was given. */
import * as THREE from "./vendor/three.module.min.js";
import { clamp, mix, smooth } from "./kit.js";
import { letters } from "./assets.js";
import { draw, layout, measure } from "./type.js";

const LIT = 0.12;                          // seconds for a word to go from dim to bright
const lit = (t, cue) => clamp((t - cue) / LIT);
const inkOf = (E, s) => ({ bright: E.kit.token(s.color || "--text"), dim: E.kit.token("--text-dim"), wait: E.kit.token("--text-muted"), gold: s.gold === "text" ? E.kit.token("--gold") : null });
const isGold = (w) => w.runs.some((r) => r.gold);
const left = (x, w, align) => (align === "center" ? x - w / 2 : align === "right" ? x - w : x);
/** Which words of a layout are on which line, and the first of each. */
const lineOf = (lay) => { const out = []; let i = 0; for (const l of lay.lines) { out.push({ line: l, from: i, to: i + l.words.length }); i += l.words.length; } return out; };
/** Where a line's letters stand: the same sum as `draw`. */
const baseline = (lay, y, n) => y + n * lay.size * lay.style.line + lay.size * (lay.style.line / 2 + 0.36);

/** A layout no taller than it may be: the picture needs its share of the frame. */
function within(E, style, list, w, type, most) {
  let size = (type && type.size) || E.kit.type[style].size, lay;
  do { lay = layout(E.g, E.kit, style, list, w, { ...type, size, min: Math.min(size, E.kit.type[style].min) }); size = Math.min(size, lay.size) * 0.94; } while (lay.h > most && size > 52);
  return lay;
}

/** All the words are there, and a block of light sits on the one being said. */
function tag(E, s, list, style, o) {
  const { kit } = E, lay0 = within(E, style, list, o.w * 0.97, { ...o.type, line: 1.24 }, o.most), pad = lay0.size * 0.13, C = inkOf(E, s), lines = lineOf(lay0);
  return {
    h: lay0.h, w: lay0.w + pad * 2, lines: lay0.lines.length,
    paint(c, x, y, t, align) {
      const x0 = left(x, lay0.w + pad * 2, align) + pad;
      let now = -1;
      o.cues.forEach((q, i) => { if (t >= q && (i + 1 >= o.cues.length ? t < q + 0.7 : t < o.cues[i + 1])) now = i; });
      lines.forEach(({ line, from, to }, n) => {
        if (now < from || now >= to) return;
        const w = line.words[now - from], base = baseline(lay0, y, n), gold = C.gold && isGold(w);
        c.fillStyle = gold ? C.gold : C.bright;
        c.beginPath(); c.roundRect(x0 + w.x - pad, base - lay0.size * 0.9, w.w + pad * 2, lay0.size * 1.16, lay0.size * 0.09); c.fill();
      });
      draw(c, kit, lay0, x0, y, (w, i) => {
        const a = E.enter(s, t, lines.findIndex((l) => i < l.to) * E.M.stagger), on = i === now, said = t >= o.cues[i];
        const ink = kit.token("--bg");
        return { a, dy: (1 - a) * E.M.rise, color: on ? ink : said ? C.bright : C.wait, gold: on ? ink : said ? C.gold : null };
      });
    },
  };
}

/** Each line on a plate of its own, wiped in as its first word is said. The one to pick over a busy picture. */
function plate(E, s, list, style, o) {
  const { kit } = E, size = kit.type[style].size, lay = within(E, style, list, o.w - size * 0.5, { ...o.type, line: 1.42 }, o.most), pad = lay.size * 0.25, C = inkOf(E, s), lines = lineOf(lay), tall = lay.size * 1.3;
  return {
    h: lay.h, w: lay.w + pad * 2, lines: lay.lines.length,
    paint(c, x, y, t, align) {
      lines.forEach(({ line, from }, n) => {
        const p = s.first ? 1 : kit.ease((t - o.cues[from] + 0.06) / (E.M.enter * 0.9));
        if (p <= 0.002) return;
        const x0 = left(x, line.w + pad * 2, align), y0 = baseline(lay, y, n) - lay.size * 0.99;
        c.save();
        c.beginPath(); c.roundRect(x0, y0, (line.w + pad * 2) * p, tall, lay.size * 0.12); c.clip();
        c.fillStyle = kit.ink("--bg", 0.86); c.fillRect(x0, y0, line.w + pad * 2, tall);
        c.strokeStyle = kit.token("--text-ghost"); c.lineWidth = 4; c.beginPath(); c.roundRect(x0, y0, line.w + pad * 2, tall, lay.size * 0.12); c.stroke();      // half of it is cut off by the clip
        draw(c, kit, { ...lay, lines: [line], h: lay.size * lay.style.line }, x0 + pad, y + n * lay.size * lay.style.line, (w, i) => { const on = lit(t, o.cues[from + i]) > 0.5; return { a: 1, color: on ? C.bright : C.dim, gold: on ? C.gold : null }; });
        c.restore();
      });
    },
  };
}

/** One to three short words at a time, as large as the width allows, each lot replacing the last. */
function big(E, s, list, style, o) {
  const { g, kit } = E, K = kit.type.keyword, C = inkOf(E, s), size = Math.min(K.size, kit.type[style].size * 2.4), lots = [];
  list.forEach((w, i) => {
    const last = lots[lots.length - 1], long = last && last.words.map((x) => x.text).join(" ").length + 1 + w.text.length;
    const stop = last && /[.?!,:;]$/.test(last.words[last.words.length - 1].text);
    if (last && !w.brk && !stop && long <= 9 && last.words.length < 3 && isGold(w) === isGold(last.words[0])) last.words.push(w); else lots.push({ from: i, words: [w] });
  });
  for (const l of lots) l.lay = layout(g, kit, "keyword", l.words.map((w) => ({ ...w, brk: false })), o.w, { size, min: 72, lines: 1 });
  const H = Math.max(...lots.map((l) => l.lay.h));
  return {
    h: H, w: o.w, lines: 1,
    paint(c, x, y, t, align) {
      let n = 0;
      while (n + 1 < lots.length && t >= o.cues[lots[n + 1].from]) n++;
      const { lay, from } = lots[n], start = o.cues[from], p = s.first && !n ? 1 : kit.ease((t - start) / Math.min(0.16, E.M.enter));
      if (p <= 0.001) return;
      const k = mix(0.82, 1, p), x0 = left(x, lay.w, align), cy = y + H / 2;
      c.save();
      c.translate(align === "center" ? x : x0, cy); c.scale(k, k); c.translate(align === "center" ? -x : -x0, -cy);
      draw(c, kit, lay, x0, cy - lay.h / 2, (w, i) => { const on = lit(t, o.cues[from + i]) > 0.5; return { a: clamp(p * 1.6), color: on ? C.bright : C.dim, gold: on ? C.gold : null }; });
      c.restore();
    },
  };
}

/** A poster: every line as wide as the frame, so short lines are huge. Words come up from under their own line. */
function stack(E, s, list, style, o) {
  const { g, kit } = E, K = kit.type.keyword, C = inkOf(E, s), most = Math.min(o.most, Math.max(330, kit.type[style].size * 6)), LINE = 0.98;
  const width = (ws, size = 100) => { g.font = `${K.weight} ${size}px "${kit.font}", sans-serif`; return measure(g, ws.map((w) => w.text).join(" "), size, K.track); };
  const split = (n) => {
    if (list.some((w) => w.brk)) { const out = []; for (const w of list) if (!out.length || w.brk) out.push([w]); else out[out.length - 1].push(w); return out; }
    const goal = width(list) / n, out = [[]];
    for (const w of list) { const cur = out[out.length - 1]; if (cur.length && out.length < n && width([...cur, w]) > goal * 1.08) out.push([w]); else cur.push(w); }
    return out;
  };
  let best = null;
  for (let n = 1; n <= Math.min(6, list.length); n++) {
    const rows = split(n), sizes = rows.map((r) => Math.min(K.size * 0.86, (o.w * 100) / width(r))), h = sizes.reduce((a, z) => a + z * LINE, 0), k = Math.min(1, most / h);
    const score = h * k * (k < 1 ? 0.6 + 0.4 * k : 1);           // the tallest that fits; one that has to shrink no longer fills its width
    if (!best || score > best.score + 1) best = { score, rows, sizes: sizes.map((z) => z * k) };
  }
  let i = 0, y0 = 0;
  const rows = best.rows.map((r, n) => {
    const size = Math.floor(best.sizes[n]), lay = layout(g, kit, "keyword", r.map((w) => ({ ...w, brk: false })), o.w + 4, { size, min: Math.min(40, size), lines: 1, line: LINE }), row = { lay, from: i, y: y0 };
    i += r.length; y0 += lay.h;
    return row;
  });
  return {
    h: y0, w: o.w, lines: rows.length,
    paint(c, x, y, t, align) {
      for (const { lay, from, y: dy } of rows) {
        const x0 = left(x, lay.w, align);
        c.save();
        c.beginPath(); c.rect(x0 - lay.size * 0.1, y + dy - lay.size * 0.12, lay.w + lay.size * 0.3, lay.size * 1.24); c.clip();
        draw(c, kit, lay, x0, y + dy, (w, n) => {
          const p = s.first ? 1 : kit.ease((t - o.cues[from + n]) / (E.M.enter * 1.2)), on = !s.first || lit(t, o.cues[from + n]) > 0.5;
          return { a: p > 0.004 ? 1 : 0, dy: (1 - p) * lay.size * 1.2, color: on ? C.bright : C.dim, gold: on ? C.gold : null };
        });
        c.restore();
      }
    },
  };
}

/** Typed on, a letter at a time, each word in the time it takes to say. */
function type(E, s, list, style, o) {
  const { g, kit } = E, lay = layout(g, kit, style, list, o.w * 0.95, o.type), C = inkOf(E, s), flat = lay.lines.flatMap((l) => l.words);
  const typed = (i, t) => { const n = flat[i].text.length, room = (o.cues[i + 1] ?? 1e9) - o.cues[i]; return t < o.cues[i] ? 0 : Math.min(n, 1 + Math.floor((t - o.cues[i]) / Math.min(0.045, (room * 0.85) / n))); };
  return {
    h: lay.h, w: lay.w, lines: lay.lines.length,
    paint(c, x, y, t, align) {
      let at = -1;
      flat.forEach((_, i) => { if (typed(i, t)) at = i; });
      const busy = at >= 0 && typed(at, t) < flat[at].text.length, cursor = busy || (t * 1.6) % 1 < 0.55;
      const mark = (q, px, base) => { if (!cursor) return; q.globalAlpha = 1; q.fillStyle = C.bright; q.fillRect(px + lay.size * 0.07, base - lay.size * 0.74, lay.size * 0.1, lay.size * 0.86); };
      if (s.first) draw(c, kit, lay, x, y, () => ({ a: 1, color: C.dim }), align);
      draw(c, kit, lay, x, y, (w, i) => ({ a: 1, upto: typed(i, t), color: C.bright, gold: C.gold, after: i === at ? mark : null }), align);
      if (at < 0) mark(c, left(x, lay.lines[0].w, align) - lay.size * 0.07, baseline(lay, y, 0));
    },
  };
}

/** Hollow letters that fill, left to right, as each word is said. */
function outline(E, s, list, style, o) {
  const { g, kit } = E, lay = layout(g, kit, style, list, o.w * 0.99, { weight: 800, ...o.type }), C = inkOf(E, s), lines = lineOf(lay);
  return {
    h: lay.h, w: lay.w, lines: lay.lines.length,
    paint(c, x, y, t, align) {
      // The font's letters are built from strokes that overlap, so the edge is drawn on a sheet of its own and everything inside it taken out.
      const come = (i) => E.enter(s, t, lines.findIndex((l) => i < l.to) * E.M.stagger * 1.5), at = (i) => { const a = come(i); return { a, dy: (1 - a) * E.M.rise }; }, full = (i) => smooth((t - o.cues[i]) / 0.24);
      if (o.cues.some((_, i) => full(i) < 1)) {
        const q = E.sheet();
        draw(q, kit, lay, x, y, (w, i) => ({ ...at(i), a: full(i) < 1 ? at(i).a : 0, stroke: C.wait }), align);
        q.globalCompositeOperation = "destination-out";
        draw(q, kit, lay, x, y, (w, i) => ({ ...at(i), a: come(i) > 0.001 ? 1 : 0, color: C.bright }), align);
        q.globalCompositeOperation = "source-over";
        E.lay(c, q.canvas);
      }
      draw(c, kit, lay, x, y, (w, i) => ({ ...at(i), a: full(i) > 0 ? at(i).a : 0, part: full(i), color: C.bright, gold: C.gold }), align);
    },
  };
}

/** Solid letters, lit like the kit's objects, that swing up as they are said and turn with the scene's camera. */
function solid(E, s, list, style, o) {
  const { g, kit, k } = E, lay = layout(g, kit, style, list, o.w * 0.95, { weight: 800, gap: 0.09, ...o.type }), all = new THREE.Group(), made = [], U = E.unit;
  let i = 0;
  lay.lines.forEach((line, n) => line.words.forEach((w) => {
    const word = new THREE.Group(), base = baseline(lay, 0, n);
    let rx = 0;
    g.font = `${lay.style.weight} ${lay.size}px "${lay.style.family || kit.font}", sans-serif`;
    for (const r of w.runs) {
      const wide = measure(g, r.text, lay.size, lay.style.track), mesh = letters(k, r.text, 0.17, k.materials.bone, 0.012), b = new THREE.Box3().setFromObject(mesh);
      if (b.isEmpty()) { rx += wide; continue; }
      const across = (wide - lay.size * 0.04) / U / (b.max.x - b.min.x);        // the font's kerning is in the 2D measure and not in the outlines
      mesh.scale.set(across, lay.size / U, lay.size / U);
      mesh.position.x = rx / U - b.min.x * across + (lay.size * 0.02) / U;
      word.add(mesh);
      made.push({ mesh, i, gold: r.gold });
      rx += wide;
    }
    word.userData = { i, x: w.x, line: line.w, base };
    all.add(word);
    i += 1;
  }));
  s.solid.push(all);
  return {
    h: lay.h, w: lay.w, lines: lay.lines.length,
    paint(c, x, y, t, align) {
      const cx = left(x, lay.w, align) + lay.w / 2, cy = y + lay.h / 2, cam = E.camera(s, t), goldOn = s.gold === "text";
      E.at3(all, cx, cy, U);
      const most = (a, m) => m * Math.tanh(a / m);          // however far the camera goes round, the letters stay readable
      all.rotation.set(most(-0.05 + cam.rx * 0.4, 0.16), most(-0.13 + cam.ry * 0.7, 0.3), 0);
      for (const word of all.children) {
        const u = word.userData, p = s.first ? 1 : kit.ease((t - o.cues[u.i]) / (E.M.enter * 1.35)), x0 = left(x, u.line, align) + u.x;
        word.visible = p > 0.01;
        word.position.set((x0 - cx) / U, -(u.base - lay.h / 2 + (1 - p) * lay.size * 0.5) / U, (1 - p) * -0.25);
        word.rotation.x = (1 - p) * -1.25;
      }
      for (const m of made) { const on = !s.first || lit(t, o.cues[m.i]) > 0.5, mat = !on ? k.materials.steel : m.gold && goldOn ? k.materials.gold : k.materials.bone; m.mesh.traverse((q) => { if (q.isMesh) q.material = mat; }); }
      E.show(c, s, t, all);
    },
  };
}

export const CAPTIONS = { tag, plate, big, stack, type, outline, solid };
/** The ones that go through a sentence a word at a time. With no voice to follow, they need time to be read. */
const PACED = new Set(["tag", "big", "type", "outline"]);
export const paced = (how, n, dur) => (PACED.has(how) ? Math.min(how === "big" ? 0.42 : 0.26, (dur * 0.62) / Math.max(1, n)) : null);

/** What is said during a scene, in lots short enough for one caption: [{ text, cues, from, to }], from the scene's start. */
export function lots(spoken, lead, dur) {
  const out = [];
  spoken.forEach((w, i) => {
    const last = out[out.length - 1], before = spoken[i - 1];
    const cut = !last || /[.?!,:;]$/.test(before.w) || w.t - (before.t + before.d) > 0.45 || last.words.length >= 7 || last.words.join(" ").length + w.w.length > 34;
    if (cut) out.push({ words: [w.w], cues: [Math.max(0, w.t - lead)], ends: w.t + w.d }); else { last.words.push(w.w); last.cues.push(Math.max(0, w.t - lead)); last.ends = w.t + w.d; }
  });
  return out.map((l, i) => ({ text: l.words.join(" ").replace(/[*|]/g, ""), cues: l.cues, from: i ? l.cues[0] : 0, to: i + 1 < out.length ? Math.min(out[i + 1].cues[0], l.ends + 1.2) : Math.min(dur, l.ends + 1.2) }));
}
