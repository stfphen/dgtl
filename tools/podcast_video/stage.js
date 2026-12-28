/* The long-form video's stage: draws any frame of an episode at 1920x1080. A frame depends only on its number,
   so frames can be drawn in any order and in several browsers at once.

   It borrows the kit loader, 3D lettering and objects from the DGTLize mirror and adds what a 16:9 podcast video
   needs: a floor that reflects, recorded web pages on a screen, and the show's own furniture. The brand is a kit
   (tools/brandkit.py) named in the page's address, and the show's name, notice and speakers come with the job, so
   nothing here names a brand.
   An episode is a module in boards/ that lists shots. Each shot is { at, type, ... } or { at, make(stage) }. */
import * as THREE from "/apps/dgtlize/ui/motion/vendor/three.module.min.js";
import { clamp, loadKit, mix, smooth } from "/apps/dgtlize/ui/motion/kit.js";
import { loadGlyphs } from "/apps/dgtlize/ui/motion/glyphs.js";
import { build, letters, materials } from "/apps/dgtlize/ui/motion/assets.js";

export { THREE, clamp, mix, smooth };
export const W = 1920, H = 1080, FPS = 30, M = 96, FLOOR = -1.02, TAU = Math.PI * 2;
const LIB = "/apps/dgtlize/ui/motion/";

const KIT = new URLSearchParams(location.search).get("kit") || "dgtl";
// A kit that brings its own faces lists them in fonts.css. The kit that ships has none: its face is the page's.
if ((await (await fetch(`/kits/${KIT}/kit.json`)).json()).fonts) await new Promise((ok) => document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: `/kits/${KIT}/fonts.css`, onload: ok, onerror: ok })));
export const kit = await loadKit(KIT, "/");
const BODY = kit.bodyFont || kit.font;
// Solid 3D figures need TrueType outlines. A kit without them keeps the stage's own face for those.
const glyphs = await loadGlyphs(kit.glyphs ? kit.root + kit.glyphs : `${LIB}../fonts/Manrope_800ExtraBold.ttf`);
await Promise.all([[500, kit.font], [700, kit.font], [800, kit.font], [500, BODY], [700, BODY]].map(([w, f]) => document.fonts.load(`${w} 40px "${f}"`)));
export const C = (name, a = 1) => kit.ink(name, a);
export const color = (name) => new THREE.Color(kit.token(name));
export const mats = materials(kit);
export const ease = kit.ease;
/** 0 to 1 from time a, over d seconds, eased. */
export const ramp = (t, a, d = 0.6) => ease(clamp((t - a) / d));
export const swing = (t, a, d) => smooth((t - a) / d);

const out = document.getElementById("out"), g = out.getContext("2d", { alpha: false });
const gl = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
gl.setPixelRatio(1); gl.setSize(W, H, false); gl.toneMapping = THREE.NeutralToneMapping; gl.autoClear = false;
const world = new THREE.Scene(), root = new THREE.Group(), floor = new THREE.Scene();
world.add(root);
export const eye = new THREE.PerspectiveCamera(30, W / H, 0.05, 60);

// -- light and floor ----------------------------------------------------------------------------------

{ // a dark room with softboxes, so metal has something to reflect
  const room = new THREE.Scene(), white = color("--text");
  room.add(new THREE.Mesh(new THREE.BoxGeometry(20, 20, 20), new THREE.MeshBasicMaterial({ color: color("--border").multiplyScalar(0.55), side: THREE.BackSide })));
  const panel = (w, h, x, y, z, power) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: white.clone().multiplyScalar(power), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m); };
  panel(6, 3, 0, 9, 2.5, 6); panel(2, 11, -8.5, 1.5, 3, 7); panel(1.4, 11, 8.5, 1, -1.5, 10); panel(9, 5, -1.5, 3.5, 9, 0.5); panel(2.2, 2.2, 4.5, 4.5, 8, 2.2);
  const maker = new THREE.PMREMGenerator(gl);
  world.environment = maker.fromScene(room, 0.025).texture; world.environmentIntensity = 0.8; maker.dispose();
}
const key = new THREE.DirectionalLight(color("--text"), 1.7), rim = new THREE.DirectionalLight(color("--text"), 2.4);
key.position.set(-1.1, 1.6, 3.2); rim.position.set(1.8, 1.4, -2.2); world.add(key, rim);

const deck = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { base: { value: color("--bg") }, lift: { value: color("--border") }, pool: { value: 0.5 }, at: { value: new THREE.Vector2(0, 0) } },
  vertexShader: "varying vec3 p; void main(){ vec4 w = modelMatrix * vec4(position,1.); p = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
  fragmentShader: "varying vec3 p; uniform vec3 base, lift; uniform float pool; uniform vec2 at; float grain(){ return (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233)))*43758.5453)-.5)/110.; } void main(){ float d = length((p.xz-at)*vec2(.42,.6)); float glow = exp(-d*d*1.4)*pool; float far = smoothstep(1.,7.,length(p.xz)); gl_FragColor = vec4(mix(base, lift, glow*.75) + grain()*min(1.,glow*3.), mix(.80, .985, far)); }",
}));
deck.rotation.x = -Math.PI / 2; deck.position.y = FLOOR; floor.add(deck);

// -- pictures and recordings ---------------------------------------------------------------------------

const bitmaps = new Map();
function bitmap(url) {
  if (!bitmaps.has(url)) {
    bitmaps.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error(`No picture at ${url}`); return r.blob(); })
      .then((b) => Promise.all([createImageBitmap(b, { imageOrientation: "flipY", premultiplyAlpha: "none" }), createImageBitmap(b)]))
      .then(([up, plain]) => ({ up, plain })));
    if (bitmaps.size > 90) { const [k, v] = bitmaps.entries().next().value; bitmaps.delete(k); if (!keep.has(k)) v.then((x) => { x.up.close(); x.plain.close(); }).catch(() => {}); }
  }
  return bitmaps.get(url);
}
const keep = new Set();
/** A still that stays loaded: { tex, img }. */
const stills = new Map();
export async function still(url) {
  if (!stills.has(url)) stills.set(url, (async () => { keep.add(url); const b = await bitmap(url), tex = new THREE.Texture(b.up); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.flipY = false; tex.needsUpdate = true; return { tex, img: b.plain }; })());
  return stills.get(url);
}
/** A recorded page. set(t) loads the frame for a time and holds the last one after the end. */
export function clip(name, count, { from = 0, speed = 1 } = {}) {
  const tex = new THREE.Texture(); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.flipY = false; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter;
  const url = (n) => `/media/clips/${name}/${String(n).padStart(4, "0")}.jpg`, at = (t) => Math.min(count - 1, Math.max(0, Math.round((from + t * speed) * FPS)));
  const c = { tex, img: null, last: -1, async set(t) {
    const n = at(t);
    for (let k = 1; k <= 4; k++) bitmap(url(Math.min(count - 1, n + k)));
    if (n === c.last) return;
    const b = await bitmap(url(n)); tex.image = b.up; tex.needsUpdate = true; c.img = b.plain; c.last = n;
  } };
  return c;
}

// -- solids -------------------------------------------------------------------------------------------------

export const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; };
export const group = (...kids) => { const o = new THREE.Group(); if (kids.length) o.add(...kids.flat()); return o; };
export function plate(w, h, r) {
  const s = new THREE.Shape(), x = w / 2, y = h / 2;
  s.moveTo(-x + r, -y).lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0).lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2).lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI).lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5 - 0.03);
  return s;
}
export function block(w, h, d, mat, r = 0.05, x = 0, y = 0, z = 0) {
  const b = Math.min(0.02, d / 2.1, r * 0.5), geo = new THREE.ExtrudeGeometry(plate(w, h, r), { depth: d - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 4, curveSegments: 20 });
  geo.translate(0, 0, -(d - 2 * b) / 2);
  return mesh(geo, mat, x, y, z);
}
export const tube = (r, h, mat, x = 0, y = 0, z = 0, r2 = r) => mesh(new THREE.CylinderGeometry(r2, r, h, 48), mat, x, y, z);
export const glow = (name, a = 1) => new THREE.MeshBasicMaterial({ color: color(name), transparent: a < 1, opacity: a, toneMapped: false });
export const word3d = (text, depth = 0.16, mat = mats.gold) => { const o = letters({ kit, glyphs, materials: mats }, text, depth, mat, 0.016), b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()); o.children.forEach((k) => k.position.sub(c)); return Object.assign(group(o), { size: s }); };
export const object = (id, tone = "bone") => build(id, { kit, glyphs, materials: mats }, tone);
export const canvasTexture = (w, h, paint) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"), tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; const o = { tex, paint: (...a) => { x.clearRect(0, 0, w, h); paint(x, ...a); tex.needsUpdate = true; } }; o.paint(0); return o; };

/** A screen standing in the room: a page or a picture, with an edge and a stand-off from the floor. */
export function screen(tex, w = 3.2, h = w * 9 / 16) {
  const face = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), geo = new THREE.ShapeGeometry(plate(w, h, 0.05), 20), uv = geo.attributes.uv, p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5);
  return Object.assign(group(block(w + 0.05, h + 0.05, 0.05, mats.ink, 0.07, 0, 0, -0.03), mesh(geo, face, 0, 0, 0.001)), { face, w, h });
}

/** An artist's disc: their own cover art on a CD that catches the light. lit(p) takes it from dark to on. */
export function cd(tex, r = 0.5) {
  const ring = (a, b, m, z) => { const geo = new THREE.RingGeometry(a * r, b * r, 96, 1), uv = geo.attributes.uv, p = geo.attributes.position; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / (2 * r) + 0.5, p.getY(i) / (2 * r) + 0.5); return mesh(geo, m, 0, 0, z); };
  const silver = new THREE.MeshPhysicalMaterial({ color: color("--text-muted"), metalness: 1, roughness: 0.24, iridescence: 0.45, iridescenceIOR: 1.6, iridescenceThicknessRange: [380, 420] });
  const label = new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.42, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.08 });
  const back = silver.clone(); back.side = THREE.BackSide;
  const face = group(ring(0.3, 0.97, label, 0.012), ring(0.13, 0.295, silver, 0.011), ring(0.97, 1, silver, 0.011), ring(0.13, 1, back, -0.012), mesh(new THREE.CylinderGeometry(r, r, 0.024, 96, 1, true).rotateX(Math.PI / 2), silver));
  const o = group(face), full = { l: label.color.clone(), s: silver.color.clone() };
  return Object.assign(o, { face, r, lit(p) { const k = 0.05 + 0.95 * p; label.color.copy(full.l).multiplyScalar(k); silver.color.copy(full.s).multiplyScalar(0.12 + 0.88 * p); back.color.copy(silver.color); label.envMapIntensity = 0.15 + 0.6 * p; silver.envMapIntensity = 0.2 + 1.1 * p; label.clearcoat = p; } });
}

/** The searchlight. aim(x, power) points it at a place on the floor line. */
export function beam(height = 3.1) {
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { c: { value: color("--gold") }, power: { value: 1 } },
    vertexShader: "varying float v; varying vec3 n, e; void main(){ v = uv.y; vec4 q = modelViewMatrix*vec4(position,1.); n = normalize(normalMatrix*normal); e = normalize(-q.xyz); gl_Position = projectionMatrix*q; }",
    fragmentShader: "varying float v; varying vec3 n, e; uniform vec3 c; uniform float power; float grain(){ return (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233)))*43758.5453)-.5)/110.; } void main(){ float edge = pow(abs(dot(n,e)), 1.6); float a = edge * power * mix(.05,.42, v*v); gl_FragColor = vec4(c, a + grain()*min(1.,a*20.)); }" });
  const cone = mesh(new THREE.CylinderGeometry(0.1, 0.78, height, 64, 1, true).translate(0, -height / 2, 0), m), lamp = group(tube(0.13, 0.26, mats.ink, 0, 0.13, 0, 0.1), mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.02, 40), glow("--gold"), 0, 0, 0));
  const pool = mesh(new THREE.CircleGeometry(0.8, 64).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { c: { value: color("--gold") }, power: m.uniforms.power }, vertexShader: "varying vec2 u; void main(){ u = uv-.5; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }", fragmentShader: "varying vec2 u; uniform vec3 c; uniform float power; float grain(){ return (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233)))*43758.5453)-.5)/110.; } void main(){ float a = smoothstep(.5,.0,length(u))*.30*power; gl_FragColor = vec4(c, a + grain()*min(1.,a*20.)); }" }), 0, FLOOR + 0.004, 0);
  const o = group(cone, lamp, pool), top = FLOOR + height;
  return Object.assign(o, { aim(x, power = 1, z = 0) { m.uniforms.power.value = power; lamp.position.set(x * 0.55, top, z); lamp.rotation.z = Math.atan2(x * 0.45, height); cone.position.copy(lamp.position); cone.rotation.z = lamp.rotation.z; pool.position.set(x, FLOOR + 0.004, z); } });
}

// -- type ----------------------------------------------------------------------------------------------------

/** Headings in the kit's display face, reading sizes in its body face. One face when a kit has one. */
export const face = (size, weight = 500) => `${weight} ${size}px "${size >= 44 ? kit.font : BODY}"`;
/** Lines of text that fit a width. */
export function wrap(x, text, size, weight, max, track = 0) {
  x.font = face(size, weight); x.letterSpacing = `${track * size}px`;
  const lines = [];
  for (const para of String(text).split("\n")) { let cur = ""; for (const w of para.split(" ")) { const next = cur ? `${cur} ${w}` : w; if (cur && max && x.measureText(next).width > max) { lines.push(cur); cur = w; } else cur = next; } lines.push(cur); }
  return lines;
}
/** Draw text. `in` is when it arrives (seconds), `t` is now; each line rises as it comes. Returns the height used. */
export function type(x, text, px, py, { size = 36, weight = 500, ink = "--text", a = 1, align = "left", max = 0, track = size > 60 ? -0.025 : 0, line = size > 60 ? 1.06 : 1.35, t = 9, at = 0, gap = 0.07, upper = false } = {}) {
  const lines = wrap(x, upper ? String(text).toUpperCase() : text, size, weight, max, track);
  x.textAlign = align; x.textBaseline = "alphabetic";
  lines.forEach((l, i) => { const p = ramp(t, at + i * gap, 0.5); if (p <= 0) return; x.globalAlpha = a * p; x.fillStyle = C(ink); x.fillText(l, px, py + size * 0.78 + i * size * line + (1 - p) * 26); });
  x.globalAlpha = 1; x.letterSpacing = "0px"; x.textAlign = "left";
  return lines.length * size * line;
}
export const label = (x, text, px, py, o = {}) => type(x, text, px, py, { size: 24, weight: 700, ink: "--gold-tan", track: 0.16, upper: true, ...o });
export function rule(x, px, py, w, a = 1, ink = "--border") { x.globalAlpha = a; x.fillStyle = C(ink); x.fillRect(px, py, w, 2); x.globalAlpha = 1; }
export function card(x, px, py, w, h, a = 1, r = 22) { x.globalAlpha = a; x.fillStyle = C("--surface-1"); x.strokeStyle = C("--border"); x.lineWidth = 2; x.beginPath(); x.roundRect(px, py, w, h, r); x.fill(); x.stroke(); x.globalAlpha = 1; }

// -- shots ------------------------------------------------------------------------------------------------------

/** The camera for shots that don't set their own: a slow drift. */
export function drift(t, d, { x = 0, y = 0.12, z = 5.2, look = [0, 0, 0], push = 0.35, slide = 0.25 } = {}) {
  const p = d ? t / d : 0;
  eye.position.set(x + slide * (p - 0.5), y + 0.03 * Math.sin(t * 0.4), z - push * p); eye.lookAt(...look);
}

let show = null, shots = [], live = null;
const clips = {};

export async function load(job) {
  show = job; Object.assign(clips, job.clips);
  const board = await import(job.boardUrl || `./boards/${job.board}.js`);
  shots = board.default(job).map((s, i, all) => ({ ...s, i, start: when(s.at), end: i + 1 < all.length ? when(all[i + 1].at) : job.seconds }));
  shots.forEach((s) => { if (s.end - s.start < 0.7) throw new Error(`Shot ${s.i} (${s.at}) lasts ${(s.end - s.start).toFixed(2)} s`); });
  return shots.map((s) => ({ at: s.at, name: s.name || s.type || "", start: s.start, end: s.end }));
}

/** "3.5" is the start of chapter 3 line 5, "3.5~broski" the moment that word is said, "3.5>" its end; "+1.2" shifts it. */
export function when(ref) {
  if (typeof ref === "number") return ref;
  const m = /^(\d+)\.(\d+)(>|~[^+-]+)?([+-][\d.]+)?$/.exec(ref);
  if (!m) throw new Error(`What time is ${ref}?`);
  const l = show.lines.find((r) => r.c === +m[1] && r.l === +m[2]);
  if (!l) throw new Error(`There is no line ${ref}`);
  let t = l.start;
  if (m[3] === ">") t = l.end;
  else if (m[3]) { const w = m[3].slice(1).toLowerCase().split("|").map((s) => l.words.find((k) => k[0].startsWith(s))).find(Boolean); if (!w) throw new Error(`"${m[3].slice(1)}" was not heard in line ${m[1]}.${m[2]}: ${l.words.map((k) => k[0]).join(" ")}`); t = w[1]; }
  return t + (m[4] ? +m[4] : 0);
}

const clear = (o) => { o.traverse((k) => { if (k.geometry) k.geometry.dispose(); }); root.remove(o); };
async function open(s) {
  if (live && live.shot === s) return live;
  if (live) { clear(live.g3); live = null; }
  const g3 = new THREE.Group(); root.add(g3);
  const make = s.make || TYPES[s.type]; if (!make) throw new Error(`No shot type ${s.type}`);
  const at = (ref) => when(ref) - s.start;            // a cue in this shot's own seconds
  deck.visible = true; deck.material.uniforms.pool.value = 0.5; deck.material.uniforms.at.value.set(0, 0);
  live = { shot: s, g3, ...(await make({ s, g3, at, d: s.end - s.start, clip: (n, o) => clip(n, clips[n], o), deck: deck.material.uniforms })) };
  return live;
}

/** The recording behind everything, out of focus: it lights the room in the page's own colours. */
const blur = document.createElement("canvas"); blur.width = 32; blur.height = 18;
export function wash(img, a = 0.3) { if (!img) return; const b = blur.getContext("2d"); b.drawImage(img, 0, 0, 32, 18); g.globalAlpha = a; g.imageSmoothingQuality = "high"; g.drawImage(blur, -120, -80, W + 240, H + 160); g.globalAlpha = 1; }

export async function frame(n) {
  const T = n / FPS, s = shots.find((k) => T < k.end) || shots[shots.length - 1], t = Math.max(0, T - s.start), d = s.end - s.start, L = await open(s);
  g.globalAlpha = 1; g.fillStyle = C("--bg"); g.fillRect(0, 0, W, H);
  drift(t, d);
  if (L.before) await L.before(t, d, T);
  if (L.back) {
    L.back(g, t, d);
    if (!L.flat && L.floor !== false) { // the glow fades out above the horizon, or the floor would cut it off in a straight line
      const y = (1 - new THREE.Vector3(eye.position.x, FLOOR, -19).project(eye).y) * H / 2, q = g.createLinearGradient(0, y - 420, 0, y);
      q.addColorStop(0, C("--bg", 0)); q.addColorStop(1, C("--bg", 1)); g.fillStyle = q; g.fillRect(0, y - 420, W, H);
    }
  }
  if (!L.flat) {
    gl.clear();
    if (L.floor !== false) { root.scale.y = -1; root.position.y = 2 * FLOOR; root.updateMatrixWorld(true); gl.render(world, eye); gl.render(floor, eye); gl.clearDepth(); }
    root.scale.y = 1; root.position.y = 0; root.updateMatrixWorld(true); gl.render(world, eye);
    g.drawImage(gl.domElement, 0, 0);
  }
  if (L.shade) L.shade(g, t, d);
  if (L.front) L.front(g, t, d, T);
  // A cut goes through a few dark frames instead of a hard jump.
  const dip = Math.min(1, Math.min(t, s.i === shots.length - 1 ? 9 : d - t) / 0.12 + 0.25);
  if (dip < 1) { g.globalAlpha = 1 - dip; g.fillStyle = C("--bg"); g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
  furniture(T, s);
}

/** The logo without the empty space around it, so it lines up with the margin. */
const mark = (() => {
  const img = kit.logo.img, w = 1200, h = Math.round(w * img.height / img.width), a = Object.assign(document.createElement("canvas"), { width: w, height: h }), x = a.getContext("2d", { willReadFrequently: true });
  x.drawImage(img, 0, 0, w, h);
  const px = x.getImageData(0, 0, w, h).data; let l = w, r = 0, u = h, b = 0;
  for (let i = 3, n = 0; i < px.length; i += 4, n++) if (px[i] > 8) { const cx = n % w, cy = n / w | 0; l = Math.min(l, cx); r = Math.max(r, cx); u = Math.min(u, cy); b = Math.max(b, cy); }
  const c = Object.assign(document.createElement("canvas"), { width: (r - l + 1) >> 1, height: (b - u + 1) >> 1 }), y = c.getContext("2d"); y.imageSmoothingQuality = "high";
  y.drawImage(a, l, u, r - l + 1, b - u + 1, 0, 0, c.width, c.height); return c;
})();

function furniture(T, s) {
  if (s.bare) return;
  const top = g.createLinearGradient(0, 0, 0, 150); top.addColorStop(0, C("--bg", 0.72)); top.addColorStop(1, C("--bg", 0)); g.fillStyle = top; g.fillRect(0, 0, W, 150);
  const bot = g.createLinearGradient(0, H - 190, 0, H); bot.addColorStop(0, C("--bg", 0)); bot.addColorStop(1, C("--bg", 0.86)); g.fillStyle = bot; g.fillRect(0, H - 190, W, 190);
  const lw = 112, lh = lw * mark.height / mark.width;
  g.drawImage(mark, M, 40, lw, lh);
  type(g, show.show.title, M + lw + 24, 40 + lh / 2 - 13, { size: 24, weight: 700, ink: "--text-muted" });
  type(g, show.show.notice, W - M, 40 + lh / 2 - 13, { size: 24, weight: 500, ink: "--text-muted", align: "right" });
  const c = [...show.chapters].reverse().find((k) => T >= k.start) || show.chapters[0];
  if (!s.card) type(g, c.title, M, H - 84, { size: 26, weight: 700, ink: "--text" });
  // Who is talking, and how loudly.
  const n = Math.round(T * FPS), line = show.lines.find((l) => T >= l.start - 0.05 && T < l.end + 0.05), who = show.show.hosts.map((h) => [...h]);
  let x = W - M;
  for (const [id, name] of who.reverse()) {
    const on = line && line.who === id;
    g.font = face(26, 700); const w = g.measureText(name).width;
    type(g, name, x, H - 84, { size: 26, weight: 700, ink: on ? "--text" : "--text-ghost", align: "right" }); x -= w + 18;
    for (let i = 0; i < 5; i++) { const v = on ? (show.level[Math.max(0, n - Math.abs(i - 2) * 2)] || 0) : 0, h = 5 + v * (30 - Math.abs(i - 2) * 8); g.fillStyle = C(on ? "--text" : "--text-ghost"); g.beginPath(); g.roundRect(x - 5, H - 72 - h / 2, 5, h, 2.5); g.fill(); x -= 10; }
    x -= 34;
  }
  g.fillStyle = C("--border"); g.fillRect(0, H - 6, W, 6); g.fillStyle = C("--text-dim"); g.fillRect(0, H - 6, W * T / show.seconds, 6);
}

// -- shot types an episode can use as they are ----------------------------------------------------------------------

/** Words beside or under something: label, title, then lines that arrive on their cues. */
export function copy(x, s, at, t, { px, max, top, align = "left" }) {
  let y = top; const a0 = s.textAt ? at(s.textAt) : 0.25;
  if (s.label) { y += label(x, s.label, px, y, { t, at: a0, align }) + 14; }
  if (s.title) y += type(x, s.title, px, y, { size: s.size || 76, weight: 800, max, t, at: a0 + 0.08, align }) + 22;
  for (const [cue, text, ink] of s.lines || []) y += type(x, text, px, y, { size: 36, weight: 500, ink: ink || "--text-muted", max, t, at: cue ? at(cue) : a0 + 0.3, align }) + 12;
  if (s.source) type(x, s.source, px, H - 172, { size: 24, ink: "--text-dim", max, t, at: a0 + 0.4, align });
  return y;
}

export const TYPES = {
  /** A recorded page or a photo on a screen in the room. side: where the words go. */
  async site({ s, g3, at, d, clip }) {
    const src = s.clip ? clip(s.clip, { from: s.from, speed: s.speed }) : null, pic = s.photo ? await still(s.photo) : null;
    const words = s.title || s.label || s.lines, ratio = pic ? pic.img.width / pic.img.height : 16 / 9, side = words ? (s.side || "left") : "none";
    const w = pic ? Math.min(3, 1.8 * ratio) * (words && ratio > 1.3 ? 0.86 : 1) : words ? 2.6 : 3.0, scr = screen(src ? src.tex : pic.tex, w, w / ratio);
    const dir = side === "left" ? 1 : side === "right" ? -1 : 0;
    scr.position.set(dir * (words ? 0.9 : 0), Math.max(FLOOR + scr.h / 2 + 0.1, 0), 0); g3.add(scr);
    return {
      async before(t) {
        if (src) await src.set(t);
        const p = ramp(t, 0, 1.1); scr.rotation.y = -dir * (0.2 - 0.07 * t / d) + (dir ? 0 : 0.1 * (0.5 - t / d)); scr.position.z = (1 - p) * -0.5;
        drift(t, d, { z: words ? 5.0 : 4.75, slide: 0.35, push: 0.4 });
      },
      back(x) { wash(src ? src.img : pic.img, 0.26); },
      shade(x) { if (!words) return; const q = x.createLinearGradient(dir > 0 ? 0 : W, 0, dir > 0 ? 900 : W - 900, 0); q.addColorStop(0, C("--bg", 0.88)); q.addColorStop(0.6, C("--bg", 0.55)); q.addColorStop(1, C("--bg", 0)); x.fillStyle = q; x.fillRect(0, 0, W, H); },
      front(x, t) { if (words) copy(x, s, at, t, { px: dir > 0 ? M : W - M - 640, max: 640, top: s.top || 300 }); },
    };
  },
  /** Words on their own, with an object from the kit if there is one. */
  async say({ s, g3, at, d }) {
    const o = s.object ? object(s.object, s.gold ? "gold" : "bone") : null;
    if (o) { o.group.scale.setScalar(s.big || 1.75); o.group.position.set(1.25, FLOOR + 0.08 + o.foot * (s.big || 1.75), 0); g3.add(o.group); }
    return { floor: !!o, flat: !o,
      before(t) { if (o) { o.act(t, d); o.pose.rotation.y = 0.35 * Math.sin(t * 0.5) - 0.25; } drift(t, d, { z: 5.1 }); },
      front(x, t) { copy(x, s, at, t, { px: M, max: o ? 980 : 1500, top: s.top || 330 }); } };
  },
  /** One figure in solid type, with what it counts. */
  async figure({ s, g3, at, d }) {
    const n = word3d(s.value, 0.2), k = Math.min(3.9 / n.size.x, 1.35 / n.size.y); n.scale.setScalar(k); n.position.y = FLOOR + n.size.y * k / 2 + 0.03; g3.add(n);
    const hit = s.cue ? at(s.cue) : 0.1;
    return { before(t) { const p = ramp(t, hit - 0.1, 0.8); n.visible = p > 0; n.rotation.x = (1 - p) * -1.1; n.rotation.y = 0.16 * Math.sin(t * 0.45) - 0.08; n.position.z = (1 - p) * -1.4; drift(t, d, { y: 0.25, z: 5.3, look: [0, -0.12, 0] }); },
      front(x, t) { if (s.label) label(x, s.label, W / 2, 190, { t, at: 0.1, align: "center" }); if (s.title) type(x, s.title, W / 2, 232, { size: 54, weight: 700, align: "center", max: 1400, t, at: s.after ? hit + 0.5 : 0.18 }); if (s.source) type(x, s.source, W / 2, 316, { size: 24, ink: "--text-dim", align: "center", t, at: hit + 0.4 }); } };
  },
};

// -- the browser end of render.py ------------------------------------------------------------------------------------

window.stage = {
  load,
  async still(n) { await frame(n); return out.toDataURL("image/jpeg", 0.88); },
  /** Frames [a, b) as raw H.264, posted back in pieces. The first frame of every run is a key frame, so runs join up. */
  async run(a, b, name) {
    const parts = []; let bad = null, sent = Promise.resolve(), order = 0;
    const flush = () => { if (!parts.length) return; const body = new Blob(parts.splice(0)), k = order++; sent = sent.then(() => fetch(`/part/${name}/${k}`, { method: "POST", body })); };
    const enc = new VideoEncoder({ output: (c) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); parts.push(d); }, error: (e) => { bad = e; } });
    enc.configure({ codec: "avc1.640033", width: W, height: H, framerate: FPS, bitrate: 11e6, bitrateMode: "variable", hardwareAcceleration: "prefer-hardware", latencyMode: "quality", avc: { format: "annexb" } });
    const began = performance.now();
    for (let n = a; n < b; n++) {
      if (bad) throw bad;
      await frame(n);
      const f = new VideoFrame(out, { timestamp: Math.round((n - a) * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
      enc.encode(f, { keyFrame: (n - a) % 60 === 0 }); f.close();
      while (enc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 2));
      if (parts.length > 90) flush();
    }
    await enc.flush(); flush(); await sent;
    return { frames: b - a, seconds: (performance.now() - began) / 1000 };
  },
};
window.ready = true;
