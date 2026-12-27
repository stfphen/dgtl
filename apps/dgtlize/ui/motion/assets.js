/* The 3D library. Every object is built here from simple solids in the kit's materials, so they
   all share one light, one finish and one amount of detail. Each builder gets `m` (materials by
   role) and returns a group, with an optional act(t, dur) that moves it.

   Roles: hero (the part that turns gold when the object owns the scene's gold), body, trim, dark,
   line. An object faces +z; its size and centre are normalised afterwards, so units don't matter. */
import * as THREE from "./vendor/three.module.min.js";
import { clamp, smooth } from "./kit.js";

const V = (x, y) => new THREE.Vector2(x, y);
const TAU = Math.PI * 2;
const out = (t, a, d, ease = (p) => 1 - (1 - p) ** 3) => ease(clamp((t - a) / d));

// -- solids ----------------------------------------------------------------------------------

function mesh(geo, mat, x = 0, y = 0, z = 0) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; }
function group(...kids) { const g = new THREE.Group(); if (kids.length) g.add(...kids.flat()); return g; }

function rounded(w, h, r) {
  const s = new THREE.Shape(), x = w / 2, y = h / 2;
  r = Math.min(r, x, y);
  s.moveTo(-x + r, -y).lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0).lineTo(x, y - r)
    .absarc(x - r, y - r, r, 0, Math.PI / 2).lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI)
    .lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5 - 0.03);   // stops short: a doubled point nicks the bevel
  return s;
}
/** A flat shape with depth and a rolled edge, centred in z. */
function solid(shape, depth, mat, bevel = 0.02, seg = 5) {
  const b = Math.min(bevel, depth / 2.01);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: depth - 2 * b, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: seg, curveSegments: 24 });
  geo.translate(0, 0, -(depth - 2 * b) / 2);
  return new THREE.Mesh(geo, mat);
}
const box = (w, h, d, mat, r = 0.05, x = 0, y = 0, z = 0) => { const m = solid(rounded(w, h, r), d, mat, Math.min(0.022, r * 0.45, w * 0.3, h * 0.3)); m.position.set(x, y, z); return m; };
/** A turned solid from a profile of [radius, height] points, with rounded corners. */
function turn(points, mat, corner = 0.02, seg = 96) {
  const p = [];
  points.forEach(([r, y], i) => {
    const a = points[i - 1], b = points[i + 1];
    if (!a || !b || !corner) { p.push(V(r, y)); return; }
    const c = V(r, y), u = V(a[0], a[1]).sub(c), v = V(b[0], b[1]).sub(c), k = Math.min(corner, u.length() / 2, v.length() / 2);
    const s = c.clone().add(u.setLength(k)), e = c.clone().add(v.setLength(k));
    for (let j = 0; j <= 6; j++) { const t = j / 6; p.push(V((1 - t) ** 2 * s.x + 2 * t * (1 - t) * c.x + t * t * e.x, (1 - t) ** 2 * s.y + 2 * t * (1 - t) * c.y + t * t * e.y)); }
  });
  return new THREE.Mesh(new THREE.LatheGeometry(p, seg), mat);
}
const cyl = (r, h, mat, x = 0, y = 0, z = 0, c = 0.018) => { const m = turn([[0, -h / 2], [r, -h / 2], [r, h / 2], [0, h / 2]], mat, c); m.position.set(x, y, z); return m; };
const disc = (r, h, mat, x = 0, y = 0, z = 0, c = 0.018) => { const m = cyl(r, h, mat, x, y, z, c); m.rotation.x = Math.PI / 2; return m; };   // faces +z
const ball = (r, mat, x = 0, y = 0, z = 0) => mesh(new THREE.SphereGeometry(r, 64, 40), mat, x, y, z);
const hoop = (r, tube, mat, arc = TAU, x = 0, y = 0, z = 0) => mesh(new THREE.TorusGeometry(r, tube, 28, 120, arc), mat, x, y, z);
function pipe(points, r, mat, closed = false) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed, "catmullrom", 0.5);
  const g = group(mesh(new THREE.TubeGeometry(curve, 120, r, 20, closed), mat));
  if (!closed) for (const p of [points[0], points[points.length - 1]]) g.add(ball(r, mat, ...p));
  return g;
}
function rod(a, b, r, mat) {
  const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), d = q.clone().sub(p);
  const m = mesh(new THREE.CapsuleGeometry(r, d.length(), 12, 28), mat);
  m.position.copy(p.add(q).multiplyScalar(0.5));
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}
const poly = (pts) => { const s = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); s.closePath(); return s; };

/** An outline out of an SVG path: M L H V C Z, absolute. */
export function svgShape(d, box) {
  const [bx, by, w, h] = box, k = 1 / Math.max(w, h), X = (v) => (v - bx - w / 2) * k, Y = (v) => -(v - by - h / 2) * k;
  const s = new THREE.Shape();
  let x = 0, y = 0;
  for (const [, c, rest] of d.matchAll(/([MLHVCZ])([^MLHVCZ]*)/g)) {
    const n = (rest.match(/-?\d*\.?\d+(?:e-?\d+)?/g) || []).map(Number);
    if (c === "M") { [x, y] = n; s.moveTo(X(x), Y(y)); }
    else if (c === "L") for (let i = 0; i < n.length; i += 2) { [x, y] = [n[i], n[i + 1]]; s.lineTo(X(x), Y(y)); }
    else if (c === "H") { x = n[0]; s.lineTo(X(x), Y(y)); }
    else if (c === "V") { y = n[0]; s.lineTo(X(x), Y(y)); }
    else if (c === "C") for (let i = 0; i < n.length; i += 6) { s.bezierCurveTo(X(n[i]), Y(n[i + 1]), X(n[i + 2]), Y(n[i + 3]), X(n[i + 4]), Y(n[i + 5])); [x, y] = [n[i + 4], n[i + 5]]; }
  }
  return s;
}

const HEART = () => { const s = new THREE.Shape(); s.moveTo(0, -0.47).bezierCurveTo(-0.07, -0.47, -0.52, -0.1, -0.52, 0.2).bezierCurveTo(-0.52, 0.4, -0.38, 0.5, -0.25, 0.5).bezierCurveTo(-0.13, 0.5, -0.05, 0.42, 0, 0.36).bezierCurveTo(0.05, 0.42, 0.13, 0.5, 0.25, 0.5).bezierCurveTo(0.38, 0.5, 0.52, 0.4, 0.52, 0.2).bezierCurveTo(0.52, -0.1, 0.07, -0.47, 0, -0.47); return s; };
const TICK = [[-0.3, 0.02, 0], [-0.09, -0.2, 0], [0.32, 0.26, 0]];
const LEAF = [[0, 1], [0.13, 0.75], [0.3, 0.84], [0.235, 0.47], [0.4, 0.62], [0.45, 0.53], [0.66, 0.57], [0.6, 0.34], [0.72, 0.27], [0.36, -0.03], [0.4, -0.16], [0.05, -0.1], [0.055, -0.5], [-0.055, -0.5], [-0.05, -0.1], [-0.4, -0.16], [-0.36, -0.03], [-0.72, 0.27], [-0.6, 0.34], [-0.66, 0.57], [-0.45, 0.53], [-0.4, 0.62], [-0.235, 0.47], [-0.3, 0.84], [-0.13, 0.75]];

function coinAt(m, r, h, face = true) {
  const g = group(disc(r, h, m.hero, 0, 0, 0, h * 0.18));
  if (face) { g.add(hoop(r * 0.86, r * 0.035, m.hero, TAU, 0, 0, h / 2)); }
  return g;
}

/** A phone's screen: a post, drawn flat. */
function screenTexture(kit) {
  const c = document.createElement("canvas"), g = c.getContext("2d");
  c.width = 512; c.height = 1100;
  g.fillStyle = kit.token("--surface-1"); g.fillRect(0, 0, 512, 1100);
  const pic = g.createLinearGradient(0, 170, 512, 760);
  pic.addColorStop(0, kit.token("--border")); pic.addColorStop(1, kit.token("--text-ghost"));
  g.fillStyle = pic; g.fillRect(0, 190, 512, 590);
  g.fillStyle = kit.token("--text-dim"); g.beginPath(); g.arc(74, 122, 34, 0, TAU); g.fill();
  const bar = (x, y, w, h, t) => { g.fillStyle = kit.token(t); g.beginPath(); g.roundRect(x, y, w, h, h / 2); g.fill(); };
  bar(126, 100, 190, 18, "--text-muted"); bar(126, 130, 120, 14, "--text-ghost");
  for (let i = 0; i < 3; i++) bar(40 + i * 78, 816, 46, 46, "--text-muted");
  bar(426, 816, 46, 46, "--text-muted");
  bar(40, 896, 300, 20, "--text-dim"); bar(40, 934, 410, 16, "--text-ghost"); bar(40, 964, 330, 16, "--text-ghost");
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// -- the objects -----------------------------------------------------------------------------

export const BUILD = {
  spark: (m, k) => ({ g: group(solid(svgShape(/ d="([^"]+)"/.exec(k.kit.spark.text)[1], k.kit.spark.box), 0.13, m.hero, 0.022)) }),
  coin: (m, k) => { const g = coinAt(m, 0.5, 0.1), s = BUILD.spark(m, k).g; s.scale.setScalar(0.56); s.position.z = 0.045; s.scale.z = 0.3; g.add(s); return { g, turn: -0.35 }; },
  coins: (m) => {
    const g = group(), all = [];
    [[-0.42, 0.08, 3], [0.02, -0.05, 6], [0.46, 0.1, 9]].forEach(([x, z, n], c) => { for (let i = 0; i < n; i++) { const o = cyl(0.2, 0.066, (c * 7 + i) % 9 === 4 ? m.trim : m.hero, x + Math.sin(i * 2.4 + c) * 0.008, 0.036 + i * 0.071, z + Math.cos(i * 1.9) * 0.008, 0.012); all.push([o, o.position.y, 0.1 + c * 0.12 + i * 0.05]); g.add(o); } });
    return { g, act: (t) => all.forEach(([o, y, a]) => { const p = out(t, a, 0.3); o.position.y = y + (1 - p) * 0.35; o.visible = p > 0; }) };
  },
  card: (m) => ({ g: group(box(1, 0.63, 0.035, m.body, 0.055), box(1.001, 0.12, 0.036, m.dark, 0.001, 0, 0.17, 0.0015), box(0.15, 0.115, 0.012, m.hero, 0.02, -0.33, -0.02, 0.02), ...[0, 1, 2, 3].map((i) => box(0.13, 0.028, 0.008, m.line, 0.012, -0.335 + i * 0.17, -0.19, 0.018))), turn: -0.4, tilt: 0.12 }),
  tag: (m) => { const s = poly([[-0.24, -0.5], [0.24, -0.5], [0.24, 0.26], [0.1, 0.46], [-0.1, 0.46], [-0.24, 0.26]]); s.holes.push(new THREE.Path().absarc(0, 0.29, 0.05, 0, TAU, true)); return { g: group(solid(s, 0.07, m.hero, 0.02), hoop(0.062, 0.014, m.trim, TAU, 0, 0.29, 0.034), box(0.27, 0.035, 0.012, m.dark, 0.015, 0, -0.06, 0.037), box(0.19, 0.035, 0.012, m.dark, 0.015, -0.04, -0.15, 0.037), pipe([[0, 0.29, 0.03], [0.02, 0.5, 0.06], [0.16, 0.68, 0.02], [0.02, 0.76, -0.04], [-0.08, 0.6, -0.05], [0, 0.29, -0.03]], 0.013, m.trim)), turn: -0.3, lean: -0.14 }; },
  wallet: (m) => ({ g: group(box(1, 0.7, 0.13, m.body, 0.09), box(1.0, 0.42, 0.16, m.body, 0.08, 0, -0.14, 0.02), box(0.34, 0.2, 0.05, m.trim, 0.09, 0.36, -0.12, 0.11), disc(0.05, 0.04, m.hero, 0.28, -0.12, 0.14), box(0.8, 0.5, 0.02, m.line, 0.04, -0.02, 0.17, -0.02), box(0.76, 0.5, 0.02, m.hero, 0.04, -0.03, 0.25, -0.05)), turn: -0.32 }),
  phone: (m, k) => { const scr = mesh(new THREE.PlaneGeometry(0.455, 0.965), new THREE.MeshBasicMaterial({ map: screenTexture(k.kit), toneMapped: false }), 0, 0, 0.0335), h = solid(HEART(), 0.42, m.hero, 0.16, 9); h.scale.setScalar(0.27); h.position.set(0.24, 0.05, 0.16); return { g: group(box(0.5, 1.01, 0.065, m.body, 0.075), scr, box(0.12, 0.028, 0.004, m.dark, 0.014, 0, 0.45, 0.036), rod([0.252, 0.12, 0], [0.252, 0.26, 0], 0.009, m.trim), h), turn: -0.38, act: (t) => { h.scale.setScalar(0.27 * out(t, 0.25, 0.45)); h.position.z = 0.16 + Math.sin(t * 1.4) * 0.012; } }; },
  play: (m) => { const tri = poly([[-0.17, -0.22], [0.23, 0], [-0.17, 0.22]]); return { g: group(box(1.06, 0.76, 0.16, m.body, 0.19), (() => { const s = solid(tri, 0.12, m.hero, 0.04); s.position.z = 0.11; return s; })()), turn: -0.34 }; },
  heart: (m) => ({ g: group(solid(HEART(), 0.36, m.hero, 0.15, 12)), turn: -0.3 }),
  comment: (m) => { const s = rounded(1.04, 0.74, 0.24), tail = poly([[-0.34, -0.3], [-0.06, -0.33], [-0.38, -0.58]]); const dots = [-0.24, 0, 0.24].map((x) => ball(0.066, m.hero, x, 0, 0.12)); return { g: group(solid(s, 0.22, m.body, 0.07, 8), solid(tail, 0.2, m.body, 0.03), ...dots), turn: -0.3, act: (t) => dots.forEach((d, i) => d.scale.setScalar(Math.max(0.001, out(t, 0.25 + i * 0.13, 0.3)))) }; },
  share: (m) => {
    const tri = (a, b, c, mat) => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute([...a, ...b, ...c], 3)); g.computeVertexNormals(); const q = mat.clone(); q.side = THREE.DoubleSide; q.flatShading = true; return mesh(g, q); };
    const nose = [0.62, 0.34, 0], l = [-0.56, 0.16, 0.2], r = [-0.1, -0.5, -0.24], keel = [-0.22, -0.12, 0.02], tail = [-0.28, -0.42, 0.24];
    return { g: group(tri(nose, l, keel, m.hero), tri(nose, keel, r, m.hero), tri(nose, keel, tail, m.trim), tri(nose, tail, r, m.body)), act: (t, d, g) => { g.position.x += -0.05 + 0.1 * smooth(t / Math.max(1, d)); g.position.y += Math.sin(t * 1.6) * 0.02; } };
  },
  save: (m) => ({ g: group(solid(poly([[-0.33, 0.52], [0.33, 0.52], [0.33, -0.52], [0, -0.24], [-0.33, -0.52]]), 0.2, m.hero, 0.045)), turn: -0.42 }),
  bell: (m) => { const cl = ball(0.09, m.trim, 0, -0.43, 0), g = group(turn([[0, 0.5], [0.07, 0.5], [0.2, 0.42], [0.29, 0.18], [0.32, -0.14], [0.46, -0.32], [0.46, -0.38], [0, -0.38]], m.hero, 0.05), hoop(0.07, 0.025, m.trim, TAU, 0, 0.55, 0), cl); return { g, act: (t) => { const a = Math.sin(t * 7) * 0.13 * Math.exp(-t * 0.9); g.rotation.z += a; cl.position.x = -a * 0.6; } }; },
  eye: (m) => { const s = new THREE.Shape(); s.moveTo(-0.62, 0).quadraticCurveTo(0, 0.68, 0.62, 0).quadraticCurveTo(0, -0.68, -0.62, 0); const iris = group(disc(0.21, 0.1, m.hero), disc(0.1, 0.05, m.dark, 0, 0, 0.055), ball(0.032, m.line, 0.06, 0.07, 0.085)); iris.position.z = 0.09; return { g: group(solid(s, 0.16, m.line, 0.05, 8), iris), turn: -0.22, act: (t, d) => { iris.position.x = 0.09 * Math.sin(smooth(t / Math.max(1, d)) * TAU); } }; },
  person: (m) => ({ g: group(pawn(m.hero, m.hero)) }),
  people: (m) => {
    const g = group(), all = [[0, 0, 0.12, 1, m.hero], [-0.44, -0.02, -0.16, 0.86, m.trim], [0.44, -0.02, -0.16, 0.86, m.trim], [-0.82, -0.05, -0.42, 0.74, m.body], [0.82, -0.05, -0.42, 0.74, m.body]].map(([x, y, z, s, mat], i) => { const p = pawn(mat, mat); p.position.set(x, y, z); p.scale.setScalar(s); g.add(p); return [p, s, 0.05 + i * 0.09]; });
    return { g, act: (t) => all.forEach(([p, s, a]) => p.scale.setScalar(Math.max(0.001, s * out(t, a, 0.35)))) };
  },
  chart: (m) => { const g = group(), hs = [0.28, 0.45, 0.62, 0.98], bs = hs.map((h, i) => { const b = box(0.2, h, 0.2, i === 3 ? m.hero : i === 2 ? m.trim : m.body, 0.03); b.position.set(-0.42 + i * 0.28, h / 2, 0); g.add(b); return [b, h, 0.1 + i * 0.12]; }); g.add(box(1.2, 0.05, 0.36, m.body, 0.02, 0, -0.03, 0)); return { g, turn: -0.42, act: (t) => bs.forEach(([b, h, a]) => { const p = Math.max(0.02, out(t, a, 0.5)); b.scale.y = p; b.position.y = (h * p) / 2; }) }; },
  ring: (m) => { const arc = (r, w, d, a0, a1, mat) => { const s = new THREE.Shape(); s.absarc(0, 0, r, a0, a1, false).absarc(0, 0, r - w, a1, a0, true); return solid(s, d, mat, 0.02); }; const h = arc(0.54, 0.22, 0.24, Math.PI / 2 - 1.75, Math.PI / 2 - 0.05, m.hero); return { g: group(arc(0.5, 0.18, 0.16, Math.PI / 2 + 0.05, Math.PI * 2.5 - 1.8, m.body), h), turn: -0.36, act: (t) => { const p = out(t, 0.2, 0.5); h.position.set(0.05 * p, 0.04 * p, 0.03 * p); } }; },
  percent: (m, k) => ({ g: letters(k, "%", 0.24, m.hero), turn: -0.36 }),
  dollar: (m, k) => ({ g: letters(k, "$", 0.24, m.hero), turn: -0.4 }),
  hashtag: (m, k) => ({ g: letters(k, "#", 0.24, m.hero), turn: -0.36 }),
  question: (m, k) => ({ g: letters(k, "?", 0.24, m.hero), turn: -0.4 }),
  check: (m) => ({ g: group(...TICK.slice(1).map((p, i) => rod(TICK[i].map((v) => v * 1.5), p.map((v) => v * 1.5), 0.095, m.hero))), turn: -0.36 }),
  cross: (m) => ({ g: group(rod([-0.36, -0.36, 0], [0.36, 0.36, 0], 0.095, m.hero), rod([-0.36, 0.36, 0], [0.36, -0.36, 0], 0.095, m.hero)), turn: -0.36 }),
  stopwatch: (m) => { const hand = group(rod([0, 0, 0], [0, 0.27, 0], 0.017, m.hero), disc(0.038, 0.05, m.hero)); hand.position.z = 0.115; const ticks = Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * TAU, b = box(i % 3 ? 0.012 : 0.022, i % 3 ? 0.045 : 0.07, 0.008, m.dark, 0.004); b.position.set(Math.sin(a) * 0.34, Math.cos(a) * 0.34, 0.087); b.rotation.z = -a; return b; }); return { g: group(disc(0.5, 0.17, m.body, 0, 0, 0, 0.05), disc(0.415, 0.03, m.line, 0, 0, 0.072), hoop(0.435, 0.02, m.trim, TAU, 0, 0, 0.085), ...ticks, hand, box(0.13, 0.12, 0.1, m.trim, 0.03, 0, 0.56, 0), box(0.2, 0.07, 0.13, m.trim, 0.03, 0, 0.64, 0), (() => { const b = box(0.1, 0.09, 0.09, m.trim, 0.03, 0.37, 0.41, 0); b.rotation.z = -0.75; return b; })()), turn: -0.32, act: (t, d) => { hand.rotation.z = -TAU * 0.75 * smooth(t / Math.max(1, d)); } }; },
  hourglass: (m) => { const glass = m.glass, sand = turn([[0, -0.36], [0.24, -0.36], [0.2, -0.28], [0, -0.1]], m.hero, 0.02), top = turn([[0, 0.02], [0.05, 0.05], [0.2, 0.22], [0, 0.22]], m.hero, 0.01); return { g: group(turn([[0.29, 0.42], [0.29, 0.28], [0.04, 0.02], [0.04, -0.02], [0.29, -0.28], [0.29, -0.42]], glass, 0.08), cyl(0.37, 0.07, m.body, 0, 0.46, 0), cyl(0.37, 0.07, m.body, 0, -0.46, 0), ...[0.6, 2.7, 4.8].map((a) => rod([Math.cos(a) * 0.32, -0.42, Math.sin(a) * 0.32], [Math.cos(a) * 0.32, 0.42, Math.sin(a) * 0.32], 0.018, m.trim)), sand, top, cyl(0.007, 0.34, m.hero, 0, -0.12, 0, 0.001)), act: (t, d) => { const p = clamp(t / Math.max(2, d)); sand.scale.set(1, 0.45 + 0.55 * p, 1); sand.position.y = -0.36 * (0.55 - 0.55 * p); top.scale.setScalar(Math.max(0.05, 1 - 0.75 * p)); } }; },
  calendar: (m) => { const cells = []; for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) cells.push(box(0.12, 0.1, 0.03, r === 2 && c === 3 ? m.hero : m.trim, 0.022, -0.32 + c * 0.16, 0.13 - r * 0.145, 0.065)); const h = cells[13]; return { g: group(box(1, 0.98, 0.1, m.body, 0.09), box(1.0, 0.22, 0.12, m.line, 0.08, 0, 0.38, 0.005), ...[-0.26, 0.26].map((x) => rod([x, 0.42, 0.04], [x, 0.58, 0.04], 0.028, m.trim)), ...cells), turn: -0.36, act: (t) => { h.position.z = 0.065 + 0.05 * out(t, 0.3, 0.4); } }; },
  megaphone: (m) => { const horn = turn([[0.1, -0.36], [0.13, -0.36], [0.17, -0.1], [0.42, 0.42], [0.46, 0.44], [0.43, 0.47], [0.38, 0.42], [0.12, -0.08], [0, -0.1]], m.hero, 0.02), waves = [0.2, 0.36, 0.52].map((r) => { const h = hoop(r, 0.022, m.trim, 1.15); h.rotation.z = -0.575; h.position.x = 0.46; return h; }); horn.rotation.z = -Math.PI / 2; const g = group(horn, (() => { const c = cyl(0.17, 0.2, m.body); c.rotation.z = Math.PI / 2; c.position.x = -0.42; return c; })(), box(0.12, 0.34, 0.12, m.body, 0.04, -0.3, -0.27, 0), ...waves); return { g, turn: -0.45, lean: 0.2, act: (t) => waves.forEach((w, i) => { const p = out(t, 0.25 + i * 0.14, 0.35); w.scale.setScalar(Math.max(0.001, p)); }) }; },
  camera: (m) => ({ g: group(box(1.08, 0.68, 0.3, m.body, 0.09), box(0.36, 0.16, 0.24, m.body, 0.05, 0, 0.4, 0), disc(0.3, 0.2, m.trim, 0, -0.02, 0.2), disc(0.27, 0.22, m.dark, 0, -0.02, 0.24), hoop(0.255, 0.024, m.hero, TAU, 0, -0.02, 0.35), (() => { const b = ball(0.2, m.lens, 0, -0.02, 0.27); b.scale.z = 0.5; return b; })(), cyl(0.06, 0.06, m.hero, 0.38, 0.36, 0), box(0.16, 0.07, 0.02, m.line, 0.02, -0.38, 0.22, 0.155)), turn: -0.42, tilt: 0.1 }),
  mic: (m) => { const ribs = Array.from({ length: 9 }, (_, i) => { const y = 0.24 + i * 0.047, r = i < 5 ? 0.212 : 0.212 * Math.cos((i - 4.4) * 0.27); return hoop(r, 0.009, m.trim, TAU, 0, y, 0); }); ribs.forEach((r) => { r.rotation.x = Math.PI / 2; }); const cap = mesh(new THREE.CapsuleGeometry(0.205, 0.22, 24, 64), m.dark, 0, 0.32, 0), ring = hoop(0.215, 0.026, m.hero, TAU, 0, 0.17, 0); ring.rotation.x = Math.PI / 2; return { g: group(cap, ...ribs, ring, turn([[0, -0.2], [0.17, -0.2], [0.21, -0.12], [0.21, 0.15], [0, 0.15]], m.body, 0.03), pipe([[-0.34, 0.2, 0], [-0.33, -0.05, 0], [-0.2, -0.26, 0], [0, -0.33, 0], [0.2, -0.26, 0], [0.33, -0.05, 0], [0.34, 0.2, 0]], 0.026, m.trim), rod([0, -0.33, 0], [0, -0.56, 0], 0.03, m.trim), cyl(0.26, 0.055, m.body, 0, -0.6, 0)) }; },
  headphones: (m) => { const cup = (s) => { const c = group(cyl(0.23, 0.13, m.body), cyl(0.2, 0.1, m.dark, 0, -s * 0.1, 0, 0.04), hoop(0.15, 0.016, m.hero, TAU, 0, s * 0.068, 0)); c.children[2].rotation.x = Math.PI / 2; c.rotation.z = Math.PI / 2; c.position.set(-s * 0.47, -0.2, 0); return c; }; return { g: group(hoop(0.47, 0.045, m.body, Math.PI, 0, 0.02, 0), hoop(0.44, 0.032, m.trim, Math.PI * 0.62, 0, 0.02, 0), rod([-0.47, 0.03, 0], [-0.47, -0.16, 0], 0.032, m.trim), rod([0.47, 0.03, 0], [0.47, -0.16, 0], 0.032, m.trim), cup(1), cup(-1)), turn: -0.55 }; },
  record: (m) => { const d = group(disc(0.55, 0.035, m.dark, 0, 0, 0, 0.012), ...[0.5, 0.45, 0.4, 0.35, 0.3, 0.25].map((r) => hoop(r, 0.0035, m.trim, TAU, 0, 0, 0.0175)), disc(0.19, 0.045, m.hero), disc(0.022, 0.06, m.dark), box(0.13, 0.016, 0.006, m.dark, 0.004, 0, 0.09, 0.024)); return { g: group(d), turn: -0.5, tilt: 0.2, act: (t) => { d.rotation.z = -t * 1.5; } }; },
  globe: (m) => { const lines = group(...[0, 1, 2, 3, 4, 5].map((i) => { const h = hoop(0.462, 0.0075, m.trim); h.rotation.y = (i / 6) * Math.PI; return h; }), ...[-0.6, -0.3, 0, 0.3, 0.6].map((a) => { const h = hoop(0.462 * Math.cos(a), a ? 0.0075 : 0.016, a ? m.trim : m.hero, TAU, 0, 0.462 * Math.sin(a), 0); h.rotation.x = Math.PI / 2; return h; })); const g = group(ball(0.455, m.body), lines); return { g, lean: -0.3, act: (t) => { lines.rotation.y = t * 0.22; } }; },
  leaf: (m) => ({ g: group(solid(poly(LEAF), 0.16, m.hero, 0.035)), turn: -0.34 }),
  pin: (m) => ({ g: group(turn([[0, -0.62], [0.05, -0.52], [0.27, -0.1], [0.33, 0.12], [0.27, 0.34], [0.12, 0.46], [0, 0.48]], m.hero, 0.1), disc(0.14, 0.08, m.dark, 0, 0.13, 0.31)), act: (t, d, g) => { g.position.y += (1 - out(t, 0, 0.45)) * 0.4; } }),
  lock: (m) => { const sh = group(hoop(0.24, 0.058, m.trim, Math.PI), rod([-0.24, 0, 0], [-0.24, -0.2, 0], 0.058, m.trim), rod([0.24, 0, 0], [0.24, -0.2, 0], 0.058, m.trim)); return { g: group(box(0.84, 0.66, 0.28, m.hero, 0.11, 0, -0.24, 0), disc(0.075, 0.04, m.dark, 0, -0.19, 0.145), box(0.06, 0.17, 0.04, m.dark, 0.025, 0, -0.29, 0.145), sh), turn: -0.38, act: (t) => { sh.position.y = 0.28 - 0.14 * out(t, 0.35, 0.22); } }; },
  key: (m) => ({ g: group(hoop(0.2, 0.06, m.hero, TAU, 0, 0.36, 0), rod([0, 0.14, 0], [0, -0.52, 0], 0.052, m.hero), box(0.2, 0.08, 0.075, m.hero, 0.02, 0.11, -0.48, 0), box(0.15, 0.08, 0.075, m.hero, 0.02, 0.09, -0.33, 0)), turn: -0.45, lean: -0.5 }),
  shield: (m) => { const s = new THREE.Shape(); s.moveTo(0, 0.56).quadraticCurveTo(0.24, 0.42, 0.46, 0.4).lineTo(0.46, 0.02).quadraticCurveTo(0.42, -0.38, 0, -0.6).quadraticCurveTo(-0.42, -0.38, -0.46, 0.02).lineTo(-0.46, 0.4).quadraticCurveTo(-0.24, 0.42, 0, 0.56); const c = pipe(TICK.map(([x, y]) => [x * 0.86, y * 0.86 - 0.02, 0.16]), 0.055, m.hero); return { g: group(solid(s, 0.22, m.body, 0.06, 8), c), turn: -0.32, act: (t) => c.scale.setScalar(Math.max(0.001, out(t, 0.3, 0.4))) }; },
  scales: (m) => { const pan = (x) => { const g = group(turn([[0, -0.1], [0.12, -0.08], [0.21, 0], [0.2, 0.012], [0.11, -0.06], [0, -0.075]], m.hero, 0.01), ...[0, 2.1, 4.2].map((a) => rod([Math.cos(a) * 0.19, 0, Math.sin(a) * 0.19], [0, 0.36, 0], 0.007, m.trim))); g.position.set(x, 0.02, 0); return g; }; const l = pan(-0.46), r = pan(0.46), beam = group(rod([-0.46, 0, 0], [0.46, 0, 0], 0.026, m.trim)); beam.position.y = 0.4; return { g: group(cyl(0.27, 0.06, m.body, 0, -0.52, 0), rod([0, -0.5, 0], [0, 0.42, 0], 0.035, m.body), ball(0.055, m.hero, 0, 0.47, 0), beam, l, r), turn: -0.2, act: (t) => { const a = 0.24 * Math.exp(-t * 1.1) * Math.cos(t * 2.6); beam.rotation.z = a; l.position.y = 0.04 - Math.sin(a) * 0.46; r.position.y = 0.04 + Math.sin(a) * 0.46; } }; },
  magnifier: (m) => { const g = group(hoop(0.34, 0.05, m.hero), disc(0.32, 0.03, m.glass), rod([0.28, -0.28, 0], [0.38, -0.38, 0], 0.04, m.trim), rod([0.4, -0.4, 0], [0.68, -0.68, 0], 0.066, m.body)); return { g, turn: -0.25, act: (t, d, o) => { const p = smooth(t / Math.max(1, d)); o.position.x += -0.05 + 0.1 * p; } }; },
  trophy: (m) => ({ g: group(turn([[0, -0.02], [0.06, -0.02], [0.22, 0.12], [0.32, 0.36], [0.34, 0.56], [0.37, 0.57], [0.36, 0.6], [0.31, 0.58], [0.28, 0.36], [0.16, 0.16], [0, 0.1]], m.hero, 0.03), ...[1, -1].map((s) => pipe([[s * 0.32, 0.5, 0], [s * 0.5, 0.48, 0], [s * 0.5, 0.28, 0], [s * 0.26, 0.16, 0]], 0.028, m.hero)), turn([[0.055, 0], [0.045, -0.14], [0.14, -0.24], [0, -0.24]], m.hero, 0.04), box(0.46, 0.17, 0.4, m.body, 0.03, 0, -0.33, 0), box(0.6, 0.09, 0.5, m.body, 0.03, 0, -0.46, 0), box(0.24, 0.06, 0.02, m.trim, 0.01, 0, -0.33, 0.2)), turn: -0.2 }),
  target: (m) => { const arrow = group(rod([0, 0, 0], [0, 0, 0.62], 0.018, m.trim), ...[0, 2.09, 4.19].map((a) => { const f = box(0.012, 0.11, 0.17, m.line, 0.005); f.rotation.z = a; f.position.set(-Math.sin(a) * 0.055, Math.cos(a) * 0.055, 0.55); return f; })); arrow.rotation.set(-0.42, 0.62, 0); return { g: group(disc(0.52, 0.09, m.body), disc(0.39, 0.1, m.line, 0, 0, 0.012), disc(0.26, 0.11, m.body, 0, 0, 0.024), disc(0.13, 0.13, m.hero, 0, 0, 0.034), arrow), turn: -0.42, act: (t) => { const p = out(t, 0.2, 0.22); arrow.position.set(0.9 * (1 - p), 0.62 * (1 - p), 0.1 + 1.2 * (1 - p)); arrow.visible = p > 0.02; } }; },
  document: (m) => ({ g: paper(m, m.hero), turn: -0.36 }),
  contract: (m) => { const pen = group(rod([0, 0.09, 0], [0, 0.58, 0], 0.036, m.dark), turn([[0, -0.02], [0.034, 0.08], [0, 0.09]], m.hero, 0.005), cyl(0.039, 0.05, m.hero, 0, 0.22, 0)), sig = pipe([[-0.26, -0.35, 0.035], [-0.2, -0.27, 0.035], [-0.17, -0.37, 0.035], [-0.08, -0.28, 0.035], [-0.04, -0.36, 0.035], [0.08, -0.31, 0.035], [0.13, -0.34, 0.035]], 0.011, m.hero); pen.rotation.set(0.45, 0, -0.62); pen.position.set(0.14, -0.33, 0.06); return { g: group(paper(m, null), sig, pen), turn: -0.34, act: (t) => { const p = out(t, 0.25, 0.8, smooth); pen.position.x = -0.26 + 0.4 * p; pen.position.y = -0.33 + Math.sin(p * 14) * 0.03 * (1 - p); sig.children[0].geometry.setDrawRange(0, Math.floor((120 * p)) * 120); sig.children[1].visible = p > 0; sig.children[2].visible = p > 0.99; } }; },
  calculator: (m, k) => { const keys = []; for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) keys.push(box(0.135, 0.115, 0.06, c === 3 && r === 3 ? m.hero : c === 3 ? m.trim : m.line, 0.03, -0.255 + c * 0.17, 0.07 - r * 0.155, 0.08)); return { g: group(box(0.78, 1.04, 0.13, m.body, 0.08), box(0.64, 0.23, 0.03, m.dark, 0.03, 0, 0.33, 0.06), ...[0, 1, 2].map((i) => box(0.05, 0.1, 0.012, m.line, 0.01, 0.25 - i * 0.075, 0.33, 0.078)), ...keys), turn: -0.4, act: (t) => keys.forEach((o, i) => { const a = [13, 6, 10, 15].indexOf(i); o.position.z = 0.08 - (a < 0 ? 0 : 0.03 * Math.max(0, 1 - Math.abs(t - 0.35 - a * 0.22) / 0.09)); }) }; },
  envelope: (m) => ({ g: group(box(1.08, 0.72, 0.09, m.line, 0.05), solidAt(poly([[-0.5, 0.32], [0.5, 0.32], [0, -0.1]]), 0.03, m.line, 0.012, 0, 0, 0.06), pipe([[-0.5, 0.31, 0.055], [-0.25, 0.1, 0.075], [0, -0.1, 0.082], [0.25, 0.1, 0.075], [0.5, 0.31, 0.055]], 0.007, m.trim), disc(0.1, 0.05, m.hero, 0, -0.08, 0.095)), turn: -0.36 }),
  funnel: (m) => { const balls = [0, 1, 2, 3, 4, 5].map((i) => ball(0.062, i % 3 === 2 ? m.hero : m.trim)); return { g: group(turn([[0.5, 0.42], [0.53, 0.44], [0.53, 0.38], [0.1, -0.1], [0.09, -0.42], [0.06, -0.42], [0.06, -0.09], [0.48, 0.38], [0.5, 0.42]], m.body, 0.01), hoopFlat(0.515, 0.02, m.hero, 0.42), ...balls), tilt: 0.24, act: (t) => balls.forEach((b, i) => { const p = (t * 0.55 + i / 6) % 1, y = 0.86 - 1.5 * p, w = Math.max(0, y - 0.0) * 0.55; b.position.set(Math.cos(i * 2.4) * w, y, Math.sin(i * 2.4) * w); b.visible = p < 0.97; }), measure: () => balls.forEach((b) => b.position.set(0, 0, 0)) }; },
  bulb: (m) => ({ g: group(turn([[0, 0.52], [0.18, 0.49], [0.33, 0.33], [0.35, 0.12], [0.24, -0.1], [0.15, -0.22], [0.15, -0.26]], m.glass, 0.08), pipe([[-0.07, -0.22, 0], [-0.1, 0.06, 0], [-0.05, 0.16, 0], [0, 0.06, 0], [0.05, 0.16, 0], [0.1, 0.06, 0], [0.07, -0.22, 0]], 0.016, m.hero), cyl(0.16, 0.07, m.trim, 0, -0.29, 0), cyl(0.15, 0.06, m.body, 0, -0.355, 0), cyl(0.14, 0.06, m.trim, 0, -0.415, 0), cyl(0.09, 0.05, m.body, 0, -0.465, 0)) }),
  link: (m) => { const oval = (mat) => pipe([[-0.2, 0.17, 0], [0.2, 0.17, 0], [0.37, 0, 0], [0.2, -0.17, 0], [-0.2, -0.17, 0], [-0.37, 0, 0]], 0.066, mat, true), a = oval(m.hero), b = oval(m.trim); a.position.set(-0.25, -0.0, 0); b.position.set(0.25, 0, 0); b.rotation.x = Math.PI / 2; return { g: group(a, b), lean: 0.5, turn: -0.2, act: (t) => { const p = out(t, 0.1, 0.4); a.position.x = -0.25 - 0.2 * (1 - p); b.position.x = 0.25 + 0.2 * (1 - p); } }; },
  gift: (m) => { const lid = group(box(0.94, 0.2, 0.94, m.body, 0.04), box(0.17, 0.206, 0.95, m.hero, 0.01), box(0.95, 0.206, 0.17, m.hero, 0.01), ...[1, -1].map((s) => pipe([[0, 0.1, 0], [s * 0.16, 0.3, 0], [s * 0.31, 0.27, 0], [s * 0.2, 0.13, 0], [0, 0.1, 0]], 0.036, m.hero))); lid.position.y = 0.3; return { g: group(box(0.86, 0.6, 0.86, m.body, 0.03, 0, -0.1, 0), box(0.165, 0.605, 0.87, m.hero, 0.01, 0, -0.1, 0), box(0.87, 0.605, 0.165, m.hero, 0.01, 0, -0.1, 0), lid), turn: -0.5, tilt: 0.2, act: (t) => { lid.position.y = 0.3 + 0.25 * (1 - out(t, 0.1, 0.4)); } }; },
};
function solidAt(shape, d, mat, b, x, y, z) { const s = solid(shape, d, mat, b); s.position.set(x, y, z); return s; }
function hoopFlat(r, t, mat, y) { const h = hoop(r, t, mat, TAU, 0, y, 0); h.rotation.x = Math.PI / 2; return h; }
function pawn(head, body) { return group(ball(0.17, head, 0, 0.36, 0), turn([[0, -0.5], [0.3, -0.5], [0.3, -0.4], [0.27, -0.1], [0.17, 0.1], [0, 0.16]], body, 0.09)); }
function paper(m, stamp) {
  const s = poly([[-0.36, -0.5], [0.36, -0.5], [0.36, 0.3], [0.18, 0.5], [-0.36, 0.5]]);
  const rows = [0.62, 1, 0.86, 1, 0.5].map((w, i) => { const l = 0.5 * w, b = box(l, 0.034, 0.012, i ? m.trim : m.dark, 0.015); b.position.set(-0.25 + l / 2, 0.3 - i * 0.12, 0.03); return b; });
  const fold = solidAt(poly([[0.18, 0.5], [0.36, 0.3], [0.18, 0.3]]), 0.02, m.trim, 0.005, 0, 0, 0.026);
  return group(solid(s, 0.05, m.line, 0.014), fold, ...rows, ...(stamp ? [disc(0.1, 0.035, stamp, 0.18, -0.34, 0.035), hoop(0.074, 0.008, m.dark, TAU, 0.18, -0.34, 0.054)] : []));
}
/** Solid lettering in the kit's own face. */
export function letters(k, text, depth, mat, bevel = 0.018) {
  const { shapes } = k.glyphs.shapes(text);
  return group(...shapes.map((s) => solid(s, depth, mat, bevel, 4)));
}

export const ASSETS = Object.keys(BUILD);

// -- materials and the finished object ------------------------------------------------------------

export function materials(kit) {
  const make = (n) => { const s = kit.materials[n]; const p = { ...s, color: new THREE.Color(kit.token(s.color)) }; return new THREE.MeshPhysicalMaterial(p); };
  const M = Object.fromEntries(Object.keys(kit.materials).map((n) => [n, make(n)]));
  M.pitch = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(kit.token("--surface-2")), roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.15 });
  M.glass = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(kit.token("--text")), roughness: 0.04, metalness: 0, transparent: true, opacity: 0.16, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false });
  M.lens = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(kit.token("--surface-1")), roughness: 0.04, metalness: 0.3, clearcoat: 1 });
  return M;
}

/** Who wears what. The hero part is the kit's gold when the object owns the scene's gold, else white. */
export function roles(M, tone) {
  return { hero: tone === "gold" ? M.gold : M.bone, body: M.ink, trim: M.steel, dark: M.pitch, line: M.bone, glass: M.glass, lens: M.lens };
}

/** Build one, centred, with its longest side 1. */
export function build(id, k, tone) {
  if (!BUILD[id]) throw new Error(`There is no asset called ${id}.`);
  const made = BUILD[id](roles(k.materials, tone), k);
  if (made.measure) made.measure();
  const b = new THREE.Box3().setFromObject(made.g), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
  const inner = new THREE.Group(), fit = new THREE.Group(), pose = new THREE.Group(), k1 = 1 / Math.max(s.x, s.y);
  inner.add(made.g);
  fit.add(inner);
  fit.scale.setScalar(k1);
  fit.position.copy(c).multiplyScalar(-k1);
  pose.add(fit);
  pose.rotation.set(made.tilt || 0.05, made.turn || 0, made.lean || 0);
  const outer = new THREE.Group();
  outer.add(pose);
  return {
    group: outer, pose, foot: (s.y * k1) / 2, aspect: s.x / s.y,
    act(t, d) {
      inner.position.set(0, 0, 0);
      made.g.rotation.set(0, 0, 0);
      if (made.act) made.act(Math.max(0, t), d, inner);
    },
  };
}
