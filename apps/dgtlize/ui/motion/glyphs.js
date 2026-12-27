/* Outlines from the kit's own font file, so figures and signs can be solid objects. Reads only the
   parts of a TrueType file that needs: cmap 4, glyf, loca, hmtx. */
import * as THREE from "./vendor/three.module.min.js";

export async function loadGlyphs(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Could not load ${url}`);
  const d = new DataView(await r.arrayBuffer());
  const u16 = (o) => d.getUint16(o), i16 = (o) => d.getInt16(o), u32 = (o) => d.getUint32(o);
  const table = {};
  for (let i = 0, n = u16(4); i < n; i++) {
    const o = 12 + i * 16;
    table[String.fromCharCode(d.getUint8(o), d.getUint8(o + 1), d.getUint8(o + 2), d.getUint8(o + 3))] = u32(o + 8);
  }
  const em = u16(table.head + 18), long = i16(table.head + 50) === 1, wide = u16(table.hhea + 34);
  let map = 0;
  for (let i = 0, n = u16(table.cmap + 2); i < n; i++) { const o = table.cmap + u32(table.cmap + 8 + i * 8); if (u16(o) === 4) map = o; }
  const glyphOf = (code) => {
    const seg = u16(map + 6) / 2, end = map + 14, start = end + seg * 2 + 2, delta = start + seg * 2, range = delta + seg * 2;
    for (let i = 0; i < seg; i++) if (code <= u16(end + i * 2)) {
      if (code < u16(start + i * 2)) return 0;
      const ro = u16(range + i * 2);
      const g = ro ? u16(range + i * 2 + ro + (code - u16(start + i * 2)) * 2) : code;
      return g ? (g + u16(delta + i * 2)) & 0xffff : 0;
    }
    return 0;
  };
  const advance = (g) => u16(table.hmtx + Math.min(g, wide - 1) * 4) / em;
  const offset = (g) => table.glyf + (long ? u32(table.loca + g * 4) : u16(table.loca + g * 2) * 2);

  function contours(g) {
    let o = offset(g);
    if (o === offset(g + 1)) return [];
    const n = i16(o);
    o += 10;
    if (n < 0) {                                         // built from other glyphs
      const out = [];
      for (let more = true; more;) {
        const f = u16(o), child = u16(o + 2);
        o += 4;
        const [dx, dy] = f & 1 ? [i16(o), i16(o + 2)] : [d.getInt8(o), d.getInt8(o + 1)];
        o += f & 1 ? 4 : 2;
        let a = 1, b = 0, c = 0, e = 1;
        const f2 = () => { const v = i16(o) / 16384; o += 2; return v; };
        if (f & 8) a = e = f2(); else if (f & 64) { a = f2(); e = f2(); } else if (f & 128) { a = f2(); b = f2(); c = f2(); e = f2(); }
        for (const k of contours(child)) out.push(k.map((p) => ({ x: a * p.x + c * p.y + dx, y: b * p.x + e * p.y + dy, on: p.on })));
        more = !!(f & 32);
      }
      return out;
    }
    const ends = [];
    for (let i = 0; i < n; i++, o += 2) ends.push(u16(o));
    o += 2 + u16(o);
    const total = ends[n - 1] + 1, flags = [];
    while (flags.length < total) { const f = d.getUint8(o++); flags.push(f); if (f & 8) for (let k = d.getUint8(o++); k > 0; k--) flags.push(f); }
    const axis = (short, same) => { let v = 0; return flags.map((f) => { if (f & short) { const x = d.getUint8(o++); v += f & same ? x : -x; } else if (!(f & same)) { v += i16(o); o += 2; } return v; }); };
    const xs = axis(2, 16), ys = axis(4, 32), out = [];
    let at = 0;
    for (const e of ends) { const k = []; for (; at <= e; at++) k.push({ x: xs[at], y: ys[at], on: !!(flags[at] & 1) }); out.push(k); }
    return out;
  }

  function trace(target, k) {
    const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, on: true });
    const pts = [];
    k.forEach((p, i) => { const q = k[(i + 1) % k.length]; pts.push(p); if (!p.on && !q.on) pts.push(mid(p, q)); });
    while (!pts[0].on) pts.push(pts.shift());
    target.moveTo(pts[0].x / em, pts[0].y / em);
    for (let i = 1; i <= pts.length; i++) {
      const p = pts[i % pts.length];
      if (p.on) target.lineTo(p.x / em, p.y / em);
      else { const q = pts[(i + 1) % pts.length]; target.quadraticCurveTo(p.x / em, p.y / em, q.x / em, q.y / em); i++; }
    }
    return target;
  }
  const area = (k) => k.reduce((s, p, i) => { const q = k[(i + 1) % k.length]; return s + p.x * q.y - q.x * p.y; }, 0);

  /** Shapes for a word, one em high, starting at x = 0. */
  function shapes(text, track = -0.03) {
    const out = [];
    let x = 0;
    for (const ch of text) {
      const g = glyphOf(ch.codePointAt(0)), ks = contours(g).map((k) => k.map((p) => ({ ...p, x: p.x + x * em })));
      const solid = ks.filter((k) => area(k) < 0).map((k) => trace(new THREE.Shape(), k));      // TrueType winds solids clockwise
      const holes = ks.filter((k) => area(k) >= 0);
      for (const h of holes) {
        const p = new THREE.Vector2(h[0].x / em, h[0].y / em);
        const home = solid.find((s) => inside(p, s.getPoints(8))) || solid[0];
        if (home) home.holes.push(trace(new THREE.Path(), h));
      }
      out.push(...solid);
      x += advance(g) + track;
    }
    return { shapes: out, width: x - track };
  }
  return { shapes };
}

function inside(p, poly) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}
