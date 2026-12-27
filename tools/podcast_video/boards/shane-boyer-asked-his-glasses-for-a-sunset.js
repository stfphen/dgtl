/* "Shane Boyer asked his glasses for a sunset." Every fact on screen is in the episode's article.
   One idea holds it together: a dotted gold arc is the sunset he was told not to expect, and it only fills in at the end.
   No frame of a labelled brand film is used. The scenes are drawn, the skateboard stands in for him, and he is never drawn.
   His Niagara film (no paid label seen) and four of his own pictures are shown as they are, from the creator library.
   Before drawing, in dist/podcast/<slug>/video/: copy those pictures from ~/.dgtl-studio/creators/shane-boyer/stills into stills/, and cut
   films/2026-07-31-dji-osmo-pocket-4p-niagara.mp4 into clips/niagara/0000.jpg onward at 30 a second, 1280 wide. The .clips.json records the page. */
import { C, FLOOR, H, M, THREE, TAU, TYPES, W, beam, block, canvasTexture, card, clamp, color, copy, drift, eye, face, glow, group, label, mats, mesh, mix,
  plate, ramp, rule, screen, smooth, still, swing, tube, type, wash, word3d } from "../stage.js";

const STILL = (name) => `/media/stills/${name}.jpg`;
const READ = "Read on his TikTok, December 27, 2026";
const PAID = { meta25: "The film: Ray-Ban Meta, August 2025. A paid partnership", polaroid: "The film: Polaroid, November 2024. A paid partnership", goose: "The film: Canada Goose, March 2025. A paid partnership",
  samsung: "The film: Samsung, May 2026. A paid partnership", house: "The film: Ray-Ban Meta, June 2026. A paid partnership", home: "The film: Ray-Ban Meta, December 2025. A paid partnership" };

// -- small tools ---------------------------------------------------------------------------------------------------

/** A token as the plain numbers a shader or a sky needs, dimmed. shade() is the same for a lit material. */
const tint = (name, v = 1) => color(name).convertLinearToSRGB().multiplyScalar(v);
const shade = (v, name = "--text") => tint(name, v).convertSRGBToLinear();
const rnd = (i, k = 0) => { const v = Math.sin(i * 127.1 + k * 311.7 + 3.3) * 43758.5453; return v - Math.floor(v); };
const matte = (v, name = "--text", rough = 0.85) => new THREE.MeshStandardMaterial({ color: shade(v, name), roughness: rough, metalness: 0, envMapIntensity: 0.5 });
const look = (x, y, z, a, b, c) => { eye.position.set(x, y, z); eye.lookAt(a, b, c); };
const spot = (x, y, z) => { const v = new THREE.Vector3(x, y, z).project(eye); return [(v.x + 1) * W / 2, (1 - v.y) * H / 2]; };
const NOISE = `float h1(vec2 q){ return fract(sin(dot(q, vec2(127.1,311.7)))*43758.5453); }
  float ns(vec2 q){ vec2 i = floor(q), f = fract(q); f = f*f*(3.-2.*f); return mix(mix(h1(i),h1(i+vec2(1.,0.)),f.x), mix(h1(i+vec2(0.,1.)),h1(i+vec2(1.,1.)),f.x), f.y); }
  float fbm(vec2 q){ float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a*ns(q); q = q*2.03+17.; a *= .5; } return v; }`;
const VERT = "varying vec2 u; varying vec3 p; void main(){ u = uv; vec4 w = modelMatrix*vec4(position,1.); p = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }";
const paintMat = (vars, body, uniforms, o = {}) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms, vertexShader: VERT, fragmentShader: `varying vec2 u; varying vec3 p; ${vars} ${NOISE} void main(){ ${body} }`, ...o });
/** A sky in screen space: colours by height, [0..1, token, strength]. */
function sky(x, stops, y1 = H) { const q = x.createLinearGradient(0, 0, 0, y1); for (const [k, name, a] of stops) q.addColorStop(k, C(name, a)); x.fillStyle = q; x.fillRect(0, 0, W, H); }
const side = (x, a = 0.8, w = 1100) => { const q = x.createLinearGradient(0, 0, w, 0); q.addColorStop(0, C("--bg", a)); q.addColorStop(0.55, C("--bg", a * 0.6)); q.addColorStop(1, C("--bg", 0)); x.fillStyle = q; x.fillRect(0, 0, W, H); };
const words = (s, at, o = {}) => (x, t) => copy(x, s, at, t, { px: M, max: 760, top: 300, ...o, ...(s.max ? { max: s.max } : {}) });

// -- weather ---------------------------------------------------------------------------------------------------------

/** Falling rain in a box of air. */
function rain(n = 900, { w = 9, h = 4.6, z0 = -5, z1 = 2.6, speed = 7.5, len = 0.2, a = 0.42, wide = 0.0035, cx = 0, top = 2.6 } = {}) {
  const pos = new Float32Array(n * 12), seed = new Float32Array(n * 16), idx = new Uint32Array(n * 6), q = [[-1, 0], [1, 0], [1, 1], [-1, 1]];
  for (let i = 0; i < n; i++) { const s = [cx + (rnd(i) - 0.5) * w, z0 + rnd(i, 1) * (z1 - z0), rnd(i, 2), rnd(i, 3)]; for (let k = 0; k < 4; k++) { pos.set([q[k][0], q[k][1], 0], (i * 4 + k) * 3); seed.set(s, (i * 4 + k) * 4); } idx.set([0, 1, 2, 0, 2, 3].map((k) => i * 4 + k), i * 6); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("seed", new THREE.BufferAttribute(seed, 4)); geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const u = { t: { value: 0 }, a: { value: a }, c: { value: tint("--text") } };
  const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: u,
    vertexShader: `attribute vec4 seed; varying float k; varying float v; uniform float t; void main(){ float y = ${top.toFixed(3)} - mod(seed.z*${h.toFixed(3)} + t*${speed.toFixed(3)}*(.82+.36*seed.w), ${h.toFixed(3)}); vec4 q = viewMatrix*modelMatrix*vec4(seed.x + y*.05 + position.y*${(len * 0.05).toFixed(4)}, y + position.y*${len.toFixed(4)}, seed.y, 1.); q.x += position.x*${wide.toFixed(4)}; v = position.y; k = .35+.65*seed.w; gl_Position = projectionMatrix*q; }`,
    fragmentShader: "varying float k; varying float v; uniform float a; uniform vec3 c; void main(){ gl_FragColor = vec4(c, a*k*mix(1.,.15,v)); }" }));
  m.frustumCulled = false;
  return Object.assign(m, { set(t, p = 1) { u.t.value = t; u.a.value = a * p; m.visible = p > 0.01; } });
}

/** Brick with water on it: joints that catch light, and rings where the drops land. */
function brick(w = 15, d = 11, { wet = 1, dim = 1 } = {}) {
  const u = { t: { value: 0 }, go: { value: 0 }, wet: { value: wet }, dim: { value: dim }, c: { value: tint("--text") } };
  const m = mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), paintMat("uniform float t, go, wet, dim; uniform vec3 c;", `
    vec2 b = vec2(p.x+go, p.z)*vec2(2.1,4.6); b.x += .5*mod(floor(b.y),2.); vec2 id = floor(b), f = fract(b);
    float joint = min(min(f.x,1.-f.x)*2.2, min(f.y,1.-f.y)); float line = smoothstep(.07,.02,joint), tone = .35+.65*h1(id);
    float ring = 0.; for (int k = 0; k < 3; k++) { float l = float(k); vec2 g = (p.xz+vec2(go,0.))*(1.5+l*.45)+l*7.3; vec2 i = floor(g); float s = h1(i+l*3.), q = t*(.9+.35*s)+s*9., ph = fract(q); vec2 e = .25+.5*vec2(h1(i+floor(q)*1.7), h1(i+floor(q)*2.9+5.)); float r = length((fract(g)-e)*vec2(1.,1.25)); ring += smoothstep(.028,.0,abs(r-ph*.24))*(1.-ph)*(1.-ph); }
    float far = exp(-dot(p.xz*vec2(.27,.34),p.xz*vec2(.27,.34)));
    gl_FragColor = vec4(c, dim*far*(line*.05 + (1.-line)*tone*.15 + ring*.6*wet));`, u, { blending: THREE.AdditiveBlending }), 0, FLOOR + 0.004, -0.6);
  return Object.assign(m, { set(t, go = 0) { u.t.value = t; u.go.value = go; } });
}

/** A sheet of fog that drifts. */
function mist(w, h, x, y, z, { a = 0.5, v = 0.34, s = 1, speed = 1, name = "--text" } = {}) {
  const u = { t: { value: 0 }, a: { value: a }, c: { value: tint(name, v) }, k: { value: rnd(z * 7 + x, 4) * 20 } };
  const m = mesh(new THREE.PlaneGeometry(w, h), paintMat("uniform float t, a, k; uniform vec3 c;", `vec2 q = u*vec2(${(4 * s).toFixed(2)},${(1.7 * s).toFixed(2)})+k; float n = fbm(q+vec2(t*.06,0.)+fbm(q*1.4-t*.035));
    float e = smoothstep(0.,.22,u.x)*smoothstep(1.,.78,u.x)*smoothstep(0.,.3,u.y)*smoothstep(1.,.5,u.y); gl_FragColor = vec4(c, a*e*smoothstep(.22,.85,n)*1.6);`, u), x, y, z);
  return Object.assign(m, { set(t, p = 1) { u.t.value = t * speed; u.a.value = a * p; } });
}

// -- his things ---------------------------------------------------------------------------------------------------------

function skateboard(wheel = mats.bone, top = null) {
  const bend = (geo) => { const p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const k = Math.max(0, Math.abs(p.getX(i)) - 0.52); p.setY(i, p.getY(i) + 1.15 * k * k + 0.16 * k); } geo.computeVertexNormals(); return geo; };
  const slab = (w, d, h) => { const s = plate(w, d, d / 2 - 0.001), geo = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 3, curveSegments: 36 }); geo.rotateX(-Math.PI / 2); return bend(geo); };
  const grip = top || matte(0.13, "--text", 0.95), wood = matte(0.62, "--gold-tan", 0.55), o = group(mesh(slab(1.5, 0.4, 0.022), wood), mesh(slab(1.47, 0.375, 0.012), grip, 0, 0.022, 0)), spin = [];
  for (const x of [-0.44, 0.44]) {
    o.add(block(0.16, 0.05, 0.15, mats.steel, 0.02, x, -0.035, 0), tube(0.017, 0.36, mats.steel, x, -0.085, 0).rotateX(Math.PI / 2), block(0.07, 0.07, 0.1, mats.steel, 0.02, x, -0.07, 0));
    for (const z of [-0.17, 0.17]) { const w = group(tube(0.062, 0.062, wheel).rotateX(Math.PI / 2), tube(0.026, 0.066, mats.steel).rotateX(Math.PI / 2), block(0.012, 0.05, 0.068, mats.ink, 0.004, 0, 0.04, 0)); w.position.set(x, -0.092, z); o.add(w); spin.push(w); }
  }
  return Object.assign(o, { up: 0.155, roll(m) { spin.forEach((w) => { w.rotation.z = -m / 0.062; }); } });
}

/** A plain pair of glasses with a light in the corner of the frame. No maker's shape or name. */
function glasses(frame = new THREE.MeshPhysicalMaterial({ color: shade(0.34), roughness: 0.24, clearcoat: 1, clearcoatRoughness: 0.1, envMapIntensity: 1.5 })) {
  const lens = new THREE.MeshPhysicalMaterial({ color: shade(0.07), roughness: 0.05, metalness: 0.1, clearcoat: 1, transparent: true, opacity: 0.82, envMapIntensity: 1.3 }), o = group(), led = mesh(new THREE.SphereGeometry(0.016, 20, 14), new THREE.MeshBasicMaterial({ color: color("--text"), toneMapped: false }), 0.565, 0.145, 0.032);
  for (const k of [-1, 1]) {
    const s = plate(0.56, 0.42, 0.15), hole = new THREE.Path(plate(0.46, 0.32, 0.12).getPoints(30)); s.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelOffset: -0.012, bevelSegments: 4, curveSegments: 26 }); geo.translate(0, 0, -0.015);
    const arm = block(0.032, 0.07, 0.95, frame, 0.012, k * 0.63, 0.12, -0.5); arm.rotation.y = -k * 0.05;
    const tip = block(0.032, 0.06, 0.28, frame, 0.012, k * 0.607, 0.04, -1.06); tip.rotation.x = -0.6;
    o.add(mesh(geo, frame, k * 0.335, 0, 0), mesh(new THREE.ShapeGeometry(plate(0.47, 0.33, 0.12), 26), lens, k * 0.335, 0, 0.002), arm, tip);
  }
  o.add(block(0.16, 0.06, 0.05, frame, 0.02, 0, 0.08, 0), led);
  return Object.assign(o, { led, lens });
}

/** An instant camera of no make. print(p) sends the picture up out of the top; flash(p) fires it. */
function instant(tex) {
  const ringed = (r, d, m, z) => tube(r, d, m, 0, 0, z).rotateX(Math.PI / 2), bulb = mesh(new THREE.PlaneGeometry(0.24, 0.13), glow("--text"), -0.33, 0.27, 0.262), base = bulb.material.color.clone();
  const pic = photo(tex, 0.62), o = group(pic, block(1.05, 0.86, 0.5, mats.bone, 0.13), block(0.96, 0.3, 0.03, mats.coal, 0.06, 0, 0.27, 0.245), block(0.8, 0.03, 0.12, mats.pitch, 0.01, 0, 0.425, 0),
    group(ringed(0.27, 0.1, mats.ink, 0.28), ringed(0.2, 0.14, mats.steel, 0.29), ringed(0.165, 0.15, mats.pitch, 0.3), mesh(new THREE.SphereGeometry(0.15, 40, 24, 0, TAU, 0, 0.9).rotateX(Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: shade(0.05), roughness: 0.03, clearcoat: 1, envMapIntensity: 1.6 }), 0, 0, 0.27)).translateY(-0.12),
    tube(0.05, 0.05, mats.gold, 0.36, 0.44, 0.1), block(0.16, 0.11, 0.02, mats.pitch, 0.02, 0.33, 0.27, 0.262), bulb);
  return Object.assign(o, { pic, print(p) { pic.position.set(0, -0.05 + p * 0.86, 0); pic.visible = p > 0.01; }, flash(p) { bulb.material.color.copy(base).multiplyScalar(0.12 + 0.88 * p); } });
}

/** A picture with a white border. */
function photo(tex, w = 0.8) {
  const paper = new THREE.MeshStandardMaterial({ color: shade(0.93), roughness: 0.6, envMapIntensity: 0.55 }), m = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  return Object.assign(group(block(w, w * 1.2, 0.014, paper, w * 0.025), mesh(new THREE.PlaneGeometry(w * 0.87, w * 0.87), m, 0, w * 0.095, 0.0085)), { face: m });
}

function tripod(top = null) {
  const o = group(tube(0.026, 0.62, mats.steel, 0, 1.02, 0), block(0.16, 0.05, 0.12, mats.ink, 0.02, 0, 1.36, 0), tube(0.05, 0.08, mats.ink, 0, 0.98, 0));
  for (let k = 0; k < 3; k++) { const a = k * TAU / 3 + 0.5, leg = tube(0.017, 1.12, mats.ink, 0, -0.5, 0, 0.024), arm = group(leg); arm.position.set(0, 1.0, 0); arm.rotation.set(0.42 * Math.cos(a), 0, 0.42 * Math.sin(a)); o.add(arm); }
  if (top) { top.position.y = 1.36 + 0.2; o.add(top); }
  return o;
}

// -- pictures on the prints and slabs: scenes in the kit's greys, painted from what the article says is in the film ------------

const g2 = (x, a, b, k, h = 512) => { const q = x.createLinearGradient(0, 0, 0, h); q.addColorStop(0, C("--text", a)); q.addColorStop(k, C("--text", b)); q.addColorStop(1, C("--text", a * 0.4)); x.fillStyle = C("--bg"); x.fillRect(0, 0, 512, 512); x.fillStyle = q; x.fillRect(0, 0, 512, 512); };
const dark = (x, a = 0.9) => { x.fillStyle = C("--bg", a); };
const poly = (x, ...pts) => { x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.closePath(); x.fill(); };
const fir = (x, cx, y, h) => { for (let k = 0; k < 6; k++) { const w = h * (0.1 + 0.055 * k), t = y - h + k * h * 0.15; poly(x, [cx, t], [cx - w, t + h * 0.26], [cx + w, t + h * 0.26]); } };
const PIC = {
  trestle(x) { g2(x, 0.62, 0.46, 0.6); for (let i = 0; i < 9; i++) { dark(x, 0.12 + 0.04 * i); fir(x, 20 + i * 62 - (i % 2) * 14, 330 + (i % 3) * 14, 150 + 60 * rnd(i)); } dark(x, 0.72); poly(x, [236, 300], [276, 300], [420, 512], [92, 512]); for (let i = 0; i < 9; i++) { const k = (i / 9) ** 1.8, y = 304 + k * 210, w = 22 + k * 170; x.fillStyle = C("--text", 0.16 + 0.2 * k); x.fillRect(256 - w, y, 2 * w, 3 + 13 * k); } x.strokeStyle = C("--text", 0.75); x.lineWidth = 5; for (const s of [-1, 1]) { x.beginPath(); x.moveTo(256 + s * 13, 300); x.lineTo(256 + s * 112, 512); x.stroke(); } },
  falls(x) { g2(x, 0.3, 0.2, 0.5); dark(x, 0.75); poly(x, [0, 90], [180, 130], [196, 512], [0, 512]); poly(x, [512, 70], [330, 120], [312, 512], [512, 512]); for (let i = 0; i < 90; i++) { x.fillStyle = C("--text", 0.2 + 0.6 * rnd(i, 7)); const px = 182 + rnd(i) * 146; x.fillRect(px, 118 + rnd(i, 2) * 40, 1.5 + rnd(i, 3) * 4, 330 + rnd(i, 4) * 60); } const q = x.createRadialGradient(256, 480, 20, 256, 480, 220); q.addColorStop(0, C("--text", 0.75)); q.addColorStop(1, C("--text", 0)); x.fillStyle = q; x.fillRect(0, 260, 512, 252); },
  truck(x) { g2(x, 0.55, 0.42, 0.55); for (let i = 0; i < 8; i++) { dark(x, 0.25); fir(x, i * 72, 300, 170 + 70 * rnd(i, 3)); } dark(x, 0.55); x.fillRect(0, 296, 512, 216); for (let i = 0; i < 160; i++) { x.fillStyle = C("--text", 0.12 + 0.2 * rnd(i)); x.fillRect(rnd(i, 1) * 512, 330 + rnd(i, 2) * 180, 2, 10 + 12 * rnd(i, 3)); } x.fillStyle = C("--text-dim"); x.beginPath(); x.roundRect(96, 288, 330, 74, 16); x.fill(); x.beginPath(); x.roundRect(214, 218, 122, 90, 20); x.fill(); dark(x, 0.85); x.beginPath(); x.roundRect(232, 234, 88, 48, 8); x.fill(); x.fillRect(100, 296, 104, 10); for (const k of [166, 356]) { dark(x, 1); x.beginPath(); x.arc(k, 366, 36, 0, TAU); x.fill(); x.fillStyle = C("--text", 0.55); x.beginPath(); x.arc(k, 366, 14, 0, TAU); x.fill(); } },
  forest(x) { g2(x, 0.42, 0.3, 0.5); for (let i = 0; i < 13; i++) { const px = i * 42 + rnd(i) * 20, w = 12 + rnd(i, 1) * 26; dark(x, 0.35 + 0.4 * rnd(i, 2)); x.fillRect(px, 0, w, 512); } for (let i = 0; i < 26; i++) { const px = rnd(i, 5) * 512, y = rnd(i, 6) * 240, l = 40 + rnd(i, 7) * 120; for (let k = 0; k < 9; k++) { x.fillStyle = C("--text", 0.16 + 0.3 * rnd(i + k, 8)); x.fillRect(px + k * 5, y + 8 * Math.sin(k * 0.8), 2, l * (0.4 + 0.6 * rnd(k, i))); } } },
  sign(x) { PIC.forest(x); dark(x, 0.45); x.fillRect(0, 0, 512, 512); x.fillStyle = C("--text-dim"); x.fillRect(128, 330, 20, 182); x.fillRect(364, 330, 20, 182); x.fillStyle = C("--text"); x.beginPath(); x.roundRect(48, 142, 416, 206, 18); x.fill(); x.fillStyle = C("--surface-2"); x.beginPath(); x.roundRect(60, 154, 392, 182, 12); x.fill(); x.fillStyle = C("--text"); x.textAlign = "center"; x.font = face(44, 700); x.fillText("The City of", 256, 206); x.font = face(68, 800); x.fillText("Forks", 256, 266); x.font = face(36, 700); x.fillText("Welcomes You", 256, 314); x.textAlign = "left"; },
  roof(x) { g2(x, 0.5, 0.62, 0.62); for (let i = 0; i < 24; i++) { dark(x, 0.22 + 0.4 * rnd(i, 2)); const h = 90 + rnd(i) * 190, w = 20 + rnd(i, 1) * 30; x.fillRect(i * 22 - 6, 390 - h, w, h + 40); } dark(x, 0.85); x.fillRect(0, 400, 512, 112); },
  street(x) { g2(x, 0.34, 0.2, 0.4); dark(x, 0.8); poly(x, [0, 60], [512, 150], [512, 210], [0, 150]); for (const k of [90, 400]) x.fillRect(k, 120, 26, 250); for (let r = 0; r < 9; r++) for (let i = 0; i < 12; i++) { x.fillStyle = C("--text", 0.08 + 0.16 * rnd(i, r)); const y = 330 + r * r * 2.6, s = 26 + r * 7; x.fillRect((i - 6) * s + 256 + (r % 2) * s / 2, y, s - 3, 4 + r * 3); } for (let i = 0; i < 130; i++) { x.fillStyle = C("--text", 0.15 + 0.4 * rnd(i, 3)); x.fillRect(rnd(i) * 512, rnd(i, 1) * 500, 1.6, 22 + 24 * rnd(i, 2)); } },
  bowl(x) { g2(x, 0.12, 0.5, 0.36); dark(x, 0.86); x.fillRect(0, 190, 512, 130); for (let i = 0; i < 150; i++) { x.fillStyle = C("--text", 0.3 + 0.6 * rnd(i, 3)); x.fillRect(rnd(i) * 512, 196 + rnd(i, 1) ** 2 * 80, 2.4, 2.4); } x.fillStyle = C("--text-ghost"); x.beginPath(); x.ellipse(256, 560, 420, 290, 0, 0, TAU); x.fill(); dark(x, 0.55); x.beginPath(); x.ellipse(256, 560, 330, 200, 0, 0, TAU); x.fill(); },
  lenses(x) { g2(x, 0.2, 0.14, 0.5); [[130, 256], [256, 256], [382, 256]].forEach(([a, b], i) => { x.fillStyle = C("--text", 0.3 + 0.2 * i); x.beginPath(); x.arc(a, b, 54, 0, TAU); x.fill(); dark(x, 0.9); x.beginPath(); x.arc(a, b, 38, 0, TAU); x.fill(); x.fillStyle = C("--text", 0.6); x.beginPath(); x.arc(a - 12, b - 12, 8, 0, TAU); x.fill(); }); },
  window(x) { g2(x, 0.16, 0.12, 0.5); x.fillStyle = C("--text", 0.85); poly(x, [150, 90], [330, 120], [330, 330], [150, 300]); dark(x, 0.8); poly(x, [236, 100], [244, 102], [244, 320], [236, 318]); poly(x, [150, 192], [330, 222], [330, 230], [150, 200]); x.fillStyle = C("--text", 0.2); poly(x, [150, 300], [330, 330], [470, 512], [210, 512]); for (let i = 0; i < 40; i++) { x.fillStyle = C("--text", 0.1 + 0.3 * rnd(i, 3)); x.beginPath(); x.ellipse(rnd(i) * 512, rnd(i, 1) * 512, 5 + 12 * rnd(i, 2), 3 + 6 * rnd(i, 4), rnd(i, 5) * 3, 0, TAU); x.fill(); } },
  road(x) { g2(x, 0.2, 0.55, 0.5); for (let i = 0; i < 16; i++) { dark(x, 0.6); const c = 1 - Math.abs(i - 8) / 9; x.fillRect(150 + i * 14, 262 - 100 * c * (0.5 + 0.5 * rnd(i)), 11, 130); } dark(x, 0.88); poly(x, [0, 262], [512, 262], [512, 512], [0, 512]); x.fillStyle = C("--text", 0.2); poly(x, [240, 264], [272, 264], [470, 512], [42, 512]); x.fillStyle = C("--text", 0.8); for (let i = 0; i < 6; i++) { const k = (i / 6) ** 2; x.fillRect(254 - 4 * k, 276 + k * 230, 4 + 9 * k, 8 + 40 * k); } },
  water(x) { g2(x, 0.4, 0.5, 0.42); dark(x, 0.7); x.fillRect(0, 230, 512, 282); for (let i = 0; i < 90; i++) { x.fillStyle = C("--text", 0.1 + 0.4 * rnd(i, 3)); const y = 240 + rnd(i, 1) ** 1.4 * 270; x.fillRect(rnd(i) * 512, y, 14 + (y - 230) * 0.25, 2 + (y - 230) * 0.012); } },
};
const pics = new Map();
const pic = (name) => { if (!pics.has(name)) pics.set(name, canvasTexture(512, 512, (x) => PIC[name](x)).tex); return pics.get(name); };

// -- the arc: how likely the sunset looks ----------------------------------------------------------------------------------------

function arc(x = 0, y = 0, z = -9, r = 2.2, n = 27, size = 0.042) {
  const im = new THREE.InstancedMesh(new THREE.SphereGeometry(size, 18, 12), new THREE.MeshBasicMaterial({ toneMapped: false, fog: false, transparent: true, depthWrite: false }), n), m = new THREE.Matrix4(), c = new THREE.Color(), gold = color("--gold"), off = shade(0.8, "--gold-tan");
  /** draw: how much of it is there; hope: how much is lit, from the ends up to the top; a: overall strength. */
  return Object.assign(im, { set(draw, hope = 0, a = 1) { for (let i = 0; i < n; i++) { const w = Math.PI * (1 - i / (n - 1)), k = clamp(draw * n - i), end = Math.min(i, n - 1 - i) / ((n - 1) / 2), lit = clamp((hope - end * 0.9) / 0.1); m.makeScale(k, k, k).setPosition(x + r * Math.cos(w), y + r * Math.sin(w), z); im.setMatrixAt(i, m); im.setColorAt(i, c.copy(off).lerp(gold, lit)); } im.material.opacity = a; im.visible = a > 0.01 && draw > 0; im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; } });
}

// -- places -------------------------------------------------------------------------------------------------------------------------

/** Towers. haze is the colour the far ones fade into; lit is how many windows are on. */
function city(n = 230, { seed = 0, z0 = -4, z1 = -20, wide = 15, base = -5, tall = 4.6, far = 21, haze = tint("--text", 0.4), body = 0.15, gap = 0 } = {}) {
  const u = { base: { value: tint("--text", body) }, haze: { value: haze }, lamp: { value: tint("--gold-tan", 1) }, lit: { value: 0 }, far: { value: far } }, geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), ids = new Float32Array(n);
  const im = new THREE.InstancedMesh(geo, new THREE.ShaderMaterial({ uniforms: u, vertexShader: "attribute float seed; varying vec3 p, n; varying float id; void main(){ id = seed; vec4 w = modelMatrix*instanceMatrix*vec4(position,1.); p = w.xyz; n = normal; gl_Position = projectionMatrix*viewMatrix*w; }",
    fragmentShader: `varying vec3 p, n; varying float id; uniform vec3 base, haze, lamp; uniform float lit, far; ${NOISE} void main(){ float s = abs(n.x) > .5 ? p.z : p.x; vec2 g = vec2(s*5.5+id*31., p.y*6.5), f = fract(g); float win = step(.24,f.x)*step(f.x,.76)*step(.28,f.y)*step(f.y,.72)*step(abs(n.y),.5);
      vec3 c = base*(n.y > .5 ? 1.7 : abs(n.x) > .5 ? .62 : 1.)*(.7+.6*id); c = mix(c, c*.62, win); float d = smoothstep(3.,far,-p.z); c = mix(c, haze, d*.93); c += lamp*win*step(1.-lit*.42, h1(floor(g)+id*7.))*(1.-d*.7)*(.35+.65*h1(floor(g)+3.)); gl_FragColor = vec4(c,1.); }` }), n), m = new THREE.Matrix4(), q = new THREE.Quaternion();
  for (let i = 0; i < n; i++) { const z = mix(z0, z1, rnd(i, seed + 1) ** 0.8), x = (rnd(i, seed) - 0.5) * wide * (1 + 0.05 * (z0 - z)), c = Math.exp(-(((x - 1.4) / (wide * 0.2)) ** 2)), h = -base + (-2.2 + tall * (0.12 + 0.88 * c) * (0.35 + 0.75 * rnd(i, seed + 2))) * (Math.abs(x) < gap ? 0.4 : 1), w = 0.34 + 0.55 * rnd(i, seed + 3); m.compose(new THREE.Vector3(x, base, z), q, new THREE.Vector3(w, h, w * (0.7 + 0.6 * rnd(i, seed + 4)))); im.setMatrixAt(i, m); ids[i] = rnd(i, seed + 5); }
  geo.setAttribute("seed", new THREE.InstancedBufferAttribute(ids, 1)); im.frustumCulled = false;
  return Object.assign(im, { lit(v) { u.lit.value = v; }, haze: u.haze.value });
}

function apple() {
  const p = [[0, -0.085], [0.05, -0.1], [0.1, -0.07], [0.125, 0], [0.118, 0.06], [0.08, 0.098], [0.035, 0.09], [0, 0.07]].map(([a, b]) => new THREE.Vector2(a, b));
  return group(mesh(new THREE.LatheGeometry(new THREE.SplineCurve(p).getPoints(40).map((v) => new THREE.Vector2(Math.max(0, v.x), v.y)), 48), new THREE.MeshPhysicalMaterial({ color: shade(0.78), roughness: 0.35, clearcoat: 0.6, side: THREE.DoubleSide })), (() => { const s = tube(0.007, 0.07, mats.ink, 0.008, 0.11, 0); s.rotation.z = -0.25; return s; })());
}

/** The roof under a grey sky: a ledge, the towers and the arc where a sunset would be. o: { x, look, arcAt, hope, dusk, storm } */
const roof = (o = {}) => async ({ s, g3, at, d }) => {
  const dusk = o.dusk ? 1 : 0, haze = dusk ? tint("--gold-tan", 0.42) : tint("--text", 0.4), town = city(260, { haze, body: dusk ? 0.09 : 0.15, seed: o.seed || 0, z0: -7, z1: -23, tall: 4.1, wide: 13 }), ring = arc(o.arcX === undefined ? 1.6 : o.arcX, -0.7, -24, 6.3, 31, 0.125); town.lit(dusk ? 0.8 : 0.03);
  const ledge = block(14, 0.6, 0.85, matte(dusk ? 0.12 : 0.24), 0.03, 0, -1.06, 1.35), clouds = [mist(26, 5, 0, 3.0, -17, { a: 0.55, v: dusk ? 0.22 : 0.62, s: 1.1, speed: 1.4 }), mist(20, 2.4, 1, 0.5, -10, { a: 0.4, v: dusk ? 0.3 : 0.52, name: dusk ? "--gold-tan" : "--text" })], fruit = apple(), pair = glasses();
  fruit.position.set(0.52, -0.64, 1.3); pair.scale.setScalar(0.36); pair.position.set(0.0, -0.665, 1.35); pair.rotation.y = -0.45; g3.add(town, ledge, ...clouds, ring); if (!dusk) g3.add(fruit, pair);
  const storm = o.storm ? rain(700, { z0: -7, z1: 1, a: 0.34, w: 12 }) : null; if (storm) g3.add(storm);
  const begin = o.arcAt ? at(o.arcAt) : null, fades = o.hope ? o.hope.map(([c, v]) => [at(c), v]) : [], bolts = (o.bolts || []).map((c) => at(c)), wet = o.storm ? at(o.storm) : 0;
  const flash = (t) => bolts.reduce((a, b) => { const k = t - b; return Math.max(a, k < 0 ? 0 : Math.exp(-k * 5) * (0.55 + 0.45 * Math.cos(k * 46))); }, 0);
  return { floor: false,
    before(t) { const k = t / d, [x0, x1] = o.x || [-0.35, 0.35]; look(mix(x0, x1, k), 0.12 + 0.05 * Math.sin(t * 0.3) + (o.rise || 0) * k, mix(o.z || 5.2, (o.z || 5.2) - 0.45, k), mix(x0, x1, k) * 0.4 + 0.15, o.look || 0.22, -6); clouds.forEach((c) => c.set(t + 11)); if (storm) storm.set(t, ramp(t, wet, 1.2));
      let hope = o.start || 0; for (const [c, v] of fades) hope = mix(hope, v, ramp(t, c, 1.6)); ring.set(begin === null ? 1 : smooth((t - begin) / 1.8), hope, o.arcAt === false ? 0 : 0.95); fruit.rotation.y = t * 0.1; },
    back(x, t) { const f = flash(t); if (dusk) sky(x, [[0, "--text", 0.05], [0.45, "--gold-tan", 0.2], [0.66, "--gold-tan", 0.5], [1, "--gold-tan", 0.2]]); else sky(x, [[0, "--text", 0.2 + 0.5 * f], [0.62, "--text", 0.42 + 0.4 * f], [1, "--text", 0.3]]); },
    shade(x, t) { if (s.title || s.label || s.lines) side(x, dusk ? 0.6 : 0.78, 1150); const f = flash(t); if (f > 0.02) { x.globalAlpha = 0.22 * f; x.fillStyle = C("--text"); x.fillRect(0, 0, W, H); x.globalAlpha = 1; } if (o.bolts) bolts.forEach((b, i) => { const a = clamp(1 - (t - b) / 0.32) * (t >= b); if (a > 0) bolt(x, 1180 + i * 260, 120, 560, a, i); }); },
    front(x, t) { if (o.front) o.front(x, t, at, s); else words(s, at, { top: s.top || 330 })(x, t); } };
};
function bolt(x, px, y0, y1, a, k) { x.strokeStyle = C("--text"); x.lineJoin = "round"; for (const [w, q] of [[16, 0.12], [7, 0.3], [2.6, 1]]) { x.globalAlpha = a * q; x.lineWidth = w; x.beginPath(); x.moveTo(px, y0); let cx = px; for (let i = 1; i <= 13; i++) { cx += (rnd(i, k + 20) - 0.46) * 74; x.lineTo(cx, y0 + (y1 - y0) * i / 13); } x.stroke(); } x.globalAlpha = 1; }

/** The street in the rain: brick, water and the raised roadway overhead. */
const street = (o = {}) => async ({ s, g3, at, d, deck }) => {
  const wet = rain(1150), ground = brick(), bd = skateboard(), steel = matte(0.07, "--text", 0.6), fog = [mist(18, 4.4, 0, 0.3, -4.4, { a: 0.95, v: 0.42 }), mist(12, 2, 1, -0.4, -1.8, { a: 0.3, v: 0.36 })], pair = o.glasses ? glasses() : null; deck.pool.value = 0.75;
  const way = group(block(15, 0.42, 2.0, steel, 0.02, 0, 1.55, -3.0), block(15, 0.12, 0.12, steel, 0.02, 0, 1.9, -2.0)); for (let i = -4; i <= 4; i++) { const px = i * 1.75; way.add(block(0.16, 2.5, 0.16, steel, 0.02, px, 0.25, -2.2), block(0.16, 2.5, 0.16, steel, 0.02, px, 0.25, -3.8), (() => { const b = block(0.07, 1.0, 0.07, steel, 0.02, px + 0.38, 1.05, -2.2); b.rotation.z = -0.8; return b; })(), (() => { const b = block(0.07, 1.0, 0.07, steel, 0.02, px - 0.38, 1.05, -2.2); b.rotation.z = 0.8; return b; })()); }
  bd.position.set(0, FLOOR + bd.up, 0); g3.add(way, ground, wet, ...fog, bd); if (pair) { pair.position.set(0.95, -0.12, 0); pair.scale.setScalar(1.0); g3.add(pair); bd.visible = false; way.position.z = -1.4; }
  const stop = o.stop ? at(o.stop) : 1e3, go = (t) => { const v = 0.95, q = Math.max(0, t - stop); return v * (Math.min(t, stop) + (q > 0 ? 0.9 * (1 - Math.exp(-q / 0.9)) : 0)); };
  return { before(t) { const m = go(t) + (o.from || 0), k = t / d; wet.set(t + 5); ground.set(t, m); fog.forEach((f) => f.set(t)); way.position.x = -(m % 1.75); bd.roll(m); bd.rotation.z = 0.004 * Math.sin(t * 31) * (t < stop);
      if (pair) { pair.rotation.set(0.1 + 0.02 * Math.sin(t * 0.7), -0.5 + 0.22 * k, 0.02); pair.led.material.color.copy(color("--text")).multiplyScalar(0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * 3.2))); look(0.1 - 0.15 * k, 0.12, 4.9 - 0.35 * k, 0.1, -0.02, 0); }
      else look(-1.5 + 1.2 * k, -0.42 + 0.22 * k, 3.7 + 0.5 * k, 0.1 - 0.05 * k, -0.42 + 0.1 * k, -0.6); },
    back(x) { sky(x, [[0, "--text", 0.1], [0.5, "--text", 0.36], [0.7, "--text", 0.2], [1, "--bg", 1]]); },
    shade(x) { if (s.title || s.label) side(x, 0.62, 1000); }, front(x, t) { words(s, at, { top: s.top || (pair ? 320 : 230) })(x, t); } };
};

/** A railway bridge in fog. */
const trestle = (o = {}) => async ({ s, g3, at, d }) => {
  const grey = 0.27, air = shade(grey), wood = matte(0.17, "--text", 0.95), iron = mats.steel, scene = g3.parent.parent; scene.fog = new THREE.Fog(air, 3.2, 15);
  for (let i = 0; i < 34; i++) g3.add(block(1.9 + 0.12 * rnd(i), 0.12, 0.24, wood, 0.02, 0.05 * (rnd(i, 2) - 0.5), -0.98, 3.2 - i * 0.52)); for (const k of [-0.5, 0.5]) g3.add(block(0.07, 0.09, 19, iron, 0.015, k, -0.88, -5.6)); for (const k of [-0.86, 0.86]) g3.add(block(0.2, 0.2, 19, wood, 0.02, k, -1.12, -5.6));
  for (let i = 0; i < 6; i++) for (const k of [-1, 1]) { const leg = block(0.16, 4, 0.16, wood, 0.02, k * 1.3, -3.0, 1.6 - i * 2.4); leg.rotation.z = k * 0.16; g3.add(leg); }
  const cone = new THREE.ConeGeometry(0.5, 1, 7).translate(0, 0.5, 0), firs = new THREE.InstancedMesh(cone, matte(0.07), 210), m = new THREE.Matrix4(), q = new THREE.Quaternion(); let n = 0;
  for (let i = 0; i < 70; i++) { const k = i % 2 ? 1 : -1, x = k * (2.6 + rnd(i) * 7), z = 1 - rnd(i, 1) * 15, h = 2.6 + 2.6 * rnd(i, 2), y = -3.4 + 0.12 * Math.abs(x); for (let j = 0; j < 3; j++) { const w = h * (0.42 - 0.1 * j); m.compose(new THREE.Vector3(x, y + h * 0.27 * j, z), q, new THREE.Vector3(w, h * 0.5, w)); firs.setMatrixAt(n++, m); } } firs.frustumCulled = false; g3.add(firs);
  const sheets = [0.6, -1.6, -3.8, -6, -9].map((z, i) => mist(13 + i * 3, 3.4 + i * 0.5, (i % 2 ? 0.8 : -0.8), -0.5 + 0.18 * i, z, { a: 0.34 + 0.08 * i, v: 0.36, speed: 1.5 })); g3.add(...sheets);
  return { floor: false, before(t) { sheets.forEach((c, i) => c.set(t + i * 3)); const k = t / d; look(0.24 * Math.sin(t * 0.18) + (o.x || 0), -0.18 + 0.1 * k, 4.7 - 1.3 * k, 0, -0.42, -4); }, back(x) { sky(x, [[0, "--text", grey * 0.7], [0.6, "--text", grey * 1.12], [1, "--text", grey * 0.8]]); }, shade(x) { side(x, 0.55, 1000); },
    front(x, t) { if (o.timer) { const a = at(o.timer); type(x, "self timer", W / 2, 430, { size: 150, weight: 800, align: "center", t, at: a }); } words(s, at, { top: 210 })(x, t); } };
};

/** A room with the paint coming off. o.sun is when light comes through the window; o.prop builds what stands in it. */
const room = (o = {}) => async ({ s, g3, at, d, deck }) => {
  const u = { t: { value: 0 }, sun: { value: 0 }, peel: { value: 0.5 }, paint: { value: tint("--text", 0.36) }, under: { value: tint("--gold-tan", 0.17) }, light: { value: tint("--text", 0.42) } }; deck.pool.value = 0.3;
  const wall = mesh(new THREE.PlaneGeometry(13, 5), paintMat("uniform float t, sun, peel; uniform vec3 paint, under, light;", `vec2 q = p.xy*vec2(1.05,.95); float f = fbm(q*1.5+4.)+.28*fbm(q*6.)-.10*p.y; float e = f-peel; float on = smoothstep(.0,.012,e), lip = smoothstep(.05,.0,abs(e-.012))*step(0.,e), low = smoothstep(-.07,.0,e)*(1.-on);
      vec3 c = mix(under*(.7+.6*fbm(q*9.)), paint*(.82+.3*fbm(q*3.)), on); c += lip*.10; c *= 1.-low*.62; float vig = exp(-dot(p.xy*vec2(.2,.32),p.xy*vec2(.2,.32))); c *= .28+.72*vig;
      vec2 w = vec2(p.x-1.55+(p.y-.3)*.32, p.y-.28); float in1 = smoothstep(.72,.69,abs(w.x))*smoothstep(.86,.83,abs(w.y)), bar = smoothstep(.03,.045,abs(w.x))*smoothstep(.03,.045,abs(w.y+.08)); c += sun*in1*bar*light*(.55+.75*on)*(.85+.15*fbm(p.xy*2.+t*.1)); gl_FragColor = vec4(c,1.);`, u, { transparent: false, depthWrite: true }), 0, 1.45, -1.7);
  const shaft = mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { a: u.sun, c: { value: tint("--text") }, t: u.t }, vertexShader: "varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }", fragmentShader: `varying vec2 u; uniform float a, t; uniform vec3 c; ${NOISE} void main(){ float e = smoothstep(0.,.25,u.y)*smoothstep(1.,.75,u.y)*smoothstep(0.,.5,u.x)*smoothstep(1.,.9,u.x); gl_FragColor = vec4(c, a*e*.13*(.6+.8*fbm(u*vec2(2.,6.)+t*.08))); }` }), 2.6, 0.9, -0.6); shaft.scale.set(4.2, 1.7, 1); shaft.rotation.z = 0.42;
  const n = 90, chips = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.075, 0.055, 3, 1), new THREE.MeshStandardMaterial({ color: shade(0.5), roughness: 0.9, side: THREE.DoubleSide, envMapIntensity: 0.6 }), n), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(); { const p = chips.geometry.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, 0.35 * p.getX(i) ** 2 / 0.075); } chips.frustumCulled = false;
  g3.add(wall, shaft, chips); const prop = o.prop ? o.prop() : null; if (prop) { prop.position.y += FLOOR; g3.add(prop); } const lit = o.sun ? at(o.sun) : 1e3;
  return { before(t, _, T) { u.t.value = t; u.sun.value = 1.0 * smooth((t - lit) / 2.4); u.peel.value = (o.peel || 0.5) + 0.0035 * t; deck.pool.value = 0.3 + 0.3 * u.sun.value;
      for (let i = 0; i < n; i++) { const c = 4 + 4 * rnd(i, 3), w = ((T + rnd(i, 4) * c) % c) / c, y = mix(2.3, FLOOR + 0.02, clamp(w * 1.35)); e.set(w * 11 + i, w * 7 * rnd(i, 5), w * 9); if (w * 1.35 >= 1) e.set(-Math.PI / 2, 0, i); m.compose(new THREE.Vector3((rnd(i) - 0.5) * 7 + 0.18 * Math.sin(w * 9 + i), y, -1.5 + 2.6 * rnd(i, 1)), q.setFromEuler(e), new THREE.Vector3(1, 1, 1).multiplyScalar(0.6 + 0.8 * rnd(i, 6))); chips.setMatrixAt(i, m); } chips.instanceMatrix.needsUpdate = true;
      const k = t / d; look(-0.45 + 0.6 * k + (o.cx || 0), 0.05, 4.9 - 0.5 * k, 0.1 + (o.cx || 0) * 0.5, 0.0, -1); if (prop && prop.tick) prop.tick(t, d, at); },
    shade(x) { if (s.title || s.label || s.lines) side(x, 0.8, 1100); }, front(x, t) { words(s, at, { top: s.top || 300, max: 720 })(x, t); } };
};

/** The bowl over the city. Everything is dark until o.lights and o.sun; then the arc fills and the sky goes with it. */
const PROFILE = new THREE.SplineCurve([[0.001, -1.12], [1.1, -1.1], [2.0, -0.92], [2.6, -0.5], [2.86, -0.02], [2.9, 0.06]].map(([a, b]) => new THREE.Vector2(a, b)));
const bowl = (o = {}) => async ({ s, g3, at, d, T0 }) => {
  const art = canvasTexture(2048, 512, (x) => { x.fillStyle = C("--text-dim"); x.fillRect(0, 0, 2048, 512); x.lineCap = "round"; x.lineJoin = "round"; for (let i = 0; i < 400; i++) { x.fillStyle = C(i % 2 ? "--text-ghost" : "--text-muted", 0.25); x.fillRect(rnd(i) * 2048, rnd(i, 1) * 512, 30 + 90 * rnd(i, 2), 3 + 8 * rnd(i, 3)); }
    for (let i = 0; i < 30; i++) { const px = (i + 0.5 * rnd(i)) * 68, py = 70 + (i % 3) * 105 + 30 * rnd(i, 1), n = 3 + Math.floor(3 * rnd(i, 2)), path = () => { x.beginPath(); x.moveTo(px - 74, py + 34); for (let k = 0; k < n; k++) { const q = px - 74 + (k + 1) * 150 / n, up = k % 2 ? 1 : -1; x.bezierCurveTo(q - 60, py + up * (46 + 20 * rnd(i, 5 + k)), q + 14, py + up * 40, q, py - up * (24 + 20 * rnd(i, 9 + k))); } x.stroke(); }; x.strokeStyle = C("--bg", 0.92); x.lineWidth = 34; path(); x.strokeStyle = C(["--text", "--text-muted", "--text-ghost", "--text", "--gold-tan"][i % 5]); x.lineWidth = 19; path(); } }).tex; art.wrapS = THREE.RepeatWrapping; art.repeat.set(3, 1);
  const shell = mesh(new THREE.LatheGeometry(PROFILE.getPoints(60), 128), new THREE.MeshStandardMaterial({ map: art, color: shade(0.6), roughness: 0.92, side: THREE.DoubleSide, envMapIntensity: 0.35 })), lip = mesh(new THREE.RingGeometry(2.9, 3.35, 128).rotateX(-Math.PI / 2), matte(0.2), 0, 0.06, 0), hill = mesh(new THREE.CylinderGeometry(3.35, 7, 3, 64, 1, true), matte(0.05), 0, -1.45, 0);
  const n = 2600, pos = new Float32Array(n * 3), sd = new Float32Array(n); for (let i = 0; i < n; i++) { const z = -7 - 34 * rnd(i, 1) ** 0.75; pos.set([(rnd(i) - 0.5) * (18 - z * 1.25), -1.0 + 0.12 * rnd(i, 2), z], i * 3); sd[i] = rnd(i, 3); }
  const pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.BufferAttribute(pos, 3)); pg.setAttribute("seed", new THREE.BufferAttribute(sd, 1)); const pu = { on: { value: 0 }, t: { value: 0 }, a: { value: tint("--text") }, b: { value: tint("--gold-tan", 1.15) } };
  const lamps = new THREE.Points(pg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: pu, vertexShader: "attribute float seed; varying float s; void main(){ s = seed; vec4 q = modelViewMatrix*vec4(position,1.); gl_PointSize = (22.+40.*seed)/max(4.,-q.z)*3.8; gl_Position = projectionMatrix*q; }", fragmentShader: "varying float s; uniform float on, t; uniform vec3 a, b; void main(){ float r = length(gl_PointCoord-.5); float k = smoothstep(.5,.05,r)*smoothstep(s, s+.12, on*1.12)*(.72+.28*sin(t*2.+s*60.)); gl_FragColor = vec4(mix(b,a,step(.6,fract(s*7.))), k*.9); }" })); lamps.frustumCulled = false;
  const land = mesh(new THREE.PlaneGeometry(120, 60).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: shade(0.028), fog: false }), 0, -1.08, -36), ridge = (() => { const sh = new THREE.Shape(); sh.moveTo(-40, -3); for (let i = 0; i <= 90; i++) { const x = -40 + i * 80 / 90; sh.lineTo(x, -1.05 + 0.42 * Math.sin(i * 0.31) + 0.24 * Math.sin(i * 0.83 + 1) + 0.1 * rnd(i)); } sh.lineTo(40, -3); return mesh(new THREE.ShapeGeometry(sh), new THREE.MeshBasicMaterial({ color: shade(0.05) }), 0, 1.0, -42); })();
  const su = { rise: { value: 0 }, gold: { value: tint("--gold") }, warm: { value: tint("--warning") }, white: { value: tint("--text") } }, sun = mesh(new THREE.PlaneGeometry(70, 34), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: su, vertexShader: VERT, fragmentShader: "varying vec2 u; varying vec3 p; uniform float rise; uniform vec3 gold, warm, white; float g(){ return (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233)))*43758.5453)-.5)/90.; } void main(){ vec2 q = vec2(p.x-2.2, p.y-.45); float r = length(q); float band = exp(-max(0.,q.y+.4)*.16/(.35+.65*rise)); float disc = smoothstep(2.62,2.56,r); float halo = exp(-r*.17); vec3 c = mix(warm*.92, gold, clamp(.25+halo*1.1,0.,1.)); float a = rise*clamp(band*.72+halo*.6,0.,1.); c = mix(c, mix(gold,white,.35), disc*rise); a = max(a, disc*smoothstep(.25,.8,rise)); gl_FragColor = vec4(c, clamp(a+g(),0.,1.)); }" }), 0, 4, -43.5);
  const ring = arc(2.2, 0.45, -42.8, 5.4, 33, 0.125), bd = skateboard(mats.bone, mats.gold); bd.scale.setScalar(0.5); g3.add(sun, ring, ridge, land, lamps, hill, shell, lip, bd);
  bd.visible = !o.people; if (o.people) for (const [px, lean] of [[-1.5, 0.05], [-1.12, -0.06], [-0.74, 0.03], [0.5, -0.04]]) { const b = skateboard(); b.scale.setScalar(0.46); b.rotation.set(-Math.PI / 2, Math.PI / 2 - lean, 0, "YXZ"); const up = group(b); b.rotation.set(0, 0, Math.PI / 2 + lean); up.rotation.y = -Math.PI / 2 + 0.25; up.position.set(px, 0.06 + 0.36, -Math.sqrt(3.1 ** 2 - px * px)); g3.add(up); }
  const pair = o.glasses ? glasses() : null; if (pair) { pair.scale.setScalar(0.62); pair.position.set(0.2, 0.47, 3.0); g3.add(pair); }
  const val = (list, t, first = 0) => { let v = first; for (const [c, x, dur = 2.5] of list || []) v = mix(v, x, smooth((t - (typeof c === "number" ? c : at(c))) / dur)); return v; }, pts = PROFILE.getPoints(300), level = (r) => pts[Math.max(0, pts.findIndex((v) => v.x >= r))].y;
  return { floor: false,
    before(t, _, T) { const k = t / d, sunny = val(o.sun, t, o.sun0 || 0), c = o.cam; su.rise.value = sunny; pu.on.value = val(o.lights, t, o.lights0 || 0); pu.t.value = T; ring.set(1, val(o.hope, t, o.hope0 || 0), o.arc === undefined ? 0.95 : o.arc);
      shell.material.color.copy(shade(0.55)).lerp(shade(1.0, "--gold-tan"), 0.5 * sunny); const bx = 1.75 * Math.sin(T * 0.8), bz = -2.05, r = Math.hypot(bx, bz), y = level(r), s1 = Math.atan2(level(Math.min(2.88, r + 0.05)) - y, 0.05); bd.position.set(bx, y + 0.06, bz + 0.05); bd.rotation.set(s1, 0, 0.3 * Math.sin(s1) * bx / 1.75); bd.roll(bx / 0.42);
      look(mix(c[0], c[3], k), mix(c[1], c[4], k), mix(c[2], c[5], k), 0.15, o.aim === undefined ? 0.3 : o.aim, -6); if (pair) { pair.rotation.set(0.12, -0.42 + 0.1 * k, 0); pair.led.material.color.copy(color("--text")).multiplyScalar(0.12); } },
    back(x) { sky(x, [[0, "--text", 0.015], [0.5, "--text", 0.17], [1, "--text", 0.07]]); }, shade(x) { if (s.title || s.label || s.lines) side(x, 0.62, 1050); }, front(x, t) { if (o.front) o.front(x, t, at, s); else words(s, at, { top: s.top || 240 })(x, t); } };
};

// -- chapter 1 ------------------------------------------------------------------------------------------------------------------------

const fifteen = async ({ s, g3, at, d, deck }) => {
  const n = word3d("15", 0.26, mats.bone), k = 1.3 / n.size.y, wet = rain(1000, { a: 0.5 }), ground = brick(); n.scale.setScalar(k); n.position.set(0, FLOOR + 0.68, 0); g3.add(n, wet, ground); deck.pool.value = 0.7;
  return { before(t) { wet.set(t + 20); ground.set(t); const p = ramp(t, 0.05, 0.9); n.rotation.set((1 - p) * -1.1, 0.14 * Math.sin(t * 0.5) - 0.1, 0); drift(t, d, { y: 0.2, z: 5.4, look: [0, -0.15, 0] }); }, front(x, t) { type(x, "Another 15 minutes, he's told", W / 2, 170, { size: 60, weight: 800, align: "center", t, at: 0.2 }); } };
};
const TITLE = (x, t, at) => { const a = 0.3; type(x, "Shane Boyer", M, 330, { size: 128, weight: 800, t, at: a }); type(x, "asked his glasses", M, 466, { size: 128, weight: 800, t, at: a + 0.25 }); const w = (() => { x.font = face(128, 800); x.letterSpacing = `${-0.025 * 128}px`; const v = x.measureText("for a ").width; x.letterSpacing = "0px"; return v; })(); type(x, "for a ", M, 602, { size: 128, weight: 800, t, at: a + 0.5 }); type(x, "sunset", M + w, 602, { size: 128, weight: 800, ink: "--gold", t, at: a + 1.0 }); };

/** The two voices, as what they are: sound. */
const voices = (job) => async ({ at }) => ({ flat: true, front(x, t, d, T) {
  const n = Math.round(T * 30), line = job.lines.find((l) => T >= l.start - 0.05 && T < l.end + 0.05);
  [["host", "Host", 620], ["reporter", "Reporter", 1300]].forEach(([id, name, cx], i) => { const on = line && line.who === id, v = on ? job.level[Math.max(0, n)] || 0 : 0, p = ramp(t, 0.1 + i * 0.12, 0.6); x.globalAlpha = p; for (let k = 0; k < 72; k++) { const a = k / 72 * TAU - Math.PI / 2, w = on ? 0.35 + 0.65 * (job.level[Math.max(0, n - (k * 7) % 11)] || 0) : 0.12, r0 = 118, r1 = r0 + 12 + 92 * w * (0.5 + 0.5 * rnd(k, i)); x.strokeStyle = C(on ? "--text" : "--text-ghost"); x.lineWidth = 5; x.lineCap = "round"; x.beginPath(); x.moveTo(cx + r0 * Math.cos(a), 470 + r0 * Math.sin(a)); x.lineTo(cx + r1 * Math.cos(a), 470 + r1 * Math.sin(a)); x.stroke(); } x.globalAlpha = 1; type(x, "AI voice", cx, 448, { size: 40, weight: 800, align: "center", ink: on ? "--text" : "--text-dim", t, at: 0.2 }); type(x, name, cx, 716, { size: 30, weight: 700, align: "center", ink: "--text-dim", t, at: 0.25 }); });
  type(x, "The music and background sound are made with AI too", W / 2, 822, { size: 36, align: "center", ink: "--text-muted", t, at: at("1.4~music") });
} });

const payers = async ({ g3, at, d }) => {
  const wet = rain(1000, { a: 0.5 }), on = at("1.4~weather"), rows = [["1.4~polaroid", "Polaroid"], ["1.4~canada", "Canada Goose"], ["1.4~american", "American Express"]]; g3.add(wet);
  return { floor: false, before(t) { wet.set(t + 3, ramp(t, on, 1.6)); drift(t, d); }, back(x, t) { sky(x, [[0, "--text", 0.14 * ramp(t, on, 1.6)], [1, "--bg", 1]]); },
    front(x, t) { label(x, "They have all paid for his films", M, 236, { t, at: at("1.4~paid|have") }); rows.forEach(([c, n], i) => type(x, n, M, 300 + i * 168, { size: 142, weight: 800, t, at: at(c) })); type(x, "And the weather keeps walking into them", M, 830, { size: 40, weight: 700, ink: "--text-muted", t, at: on }); } };
};

/** A viewfinder on a grey sky, waiting for something that isn't coming. */
const finder = async ({ s, at, d }) => ({ flat: true, front(x, t) {
  sky(x, [[0, "--text", 0.1], [0.65, "--text", 0.24], [1, "--text", 0.1]]); const x0 = 460, y0 = 190, w = 1000, h = 640; x.strokeStyle = C("--text"); x.lineWidth = 5; for (const [a, b, i, j] of [[x0, y0, 1, 1], [x0 + w, y0, -1, 1], [x0, y0 + h, 1, -1], [x0 + w, y0 + h, -1, -1]]) { x.beginPath(); x.moveTo(a + i * 90, b); x.lineTo(a, b); x.lineTo(a, b + j * 90); x.stroke(); }
  const cx = W / 2, cy = 640, r = 250, n = 27; for (let i = 0; i < n; i++) { const a = Math.PI * (1 - i / (n - 1)), p = clamp((t * 1.4 - i * 0.03) / 0.3); x.globalAlpha = p * 0.7; x.fillStyle = C("--gold-tan"); x.beginPath(); x.arc(cx + r * Math.cos(a), cy - r * Math.sin(a), 6, 0, TAU); x.fill(); } x.globalAlpha = 1; x.fillStyle = C("--text", 0.5); x.fillRect(x0 + 40, cy + 6, w - 80, 2);
  x.fillStyle = C("--error"); if (t % 1.1 < 0.65) { x.beginPath(); x.arc(x0 + 44, y0 + 44, 11, 0, TAU); x.fill(); } type(x, "Not getting the shot", cx, 700, { size: 64, weight: 800, align: "center", t, at: at("1.8~not") });
} });

/** Thirteen films as slabs. mode picks what the light says about them. */
const FILMS = [["trestle", "Polaroid"], ["road", "Canada Goose"], ["water", "Ray-Ban Meta"], ["street", "Ray-Ban Meta"], ["roof", "Ray-Ban Meta"], ["bowl", "Ray-Ban Meta"], ["lenses", "Samsung"], ["forest", ""], ["window", "Ray-Ban Meta"], ["water", ""], ["falls", ""], ["roof", "Ray-Ban Meta"], ["street", "Marriott, American Express"]];
const slabs = (mode) => async ({ s, g3, at, d, deck }) => {
  deck.pool.value = 0.45; const only = mode === "six" ? FILMS.map((f, i) => i).filter((i) => FILMS[i][1] === "Ray-Ban Meta") : FILMS.map((f, i) => i), gap = mode === "six" ? 0.66 : 0.51, w = mode === "six" ? 0.54 : 0.4, wall2 = mode !== "six", place = (k) => (wall2 ? [((k % 7) - (k < 7 ? 3 : 2.5)) * gap, FLOOR + w * 0.86 + 0.02 + (k < 7 ? w * 1.72 + 0.08 : 0)] : [(k - (only.length - 1) / 2) * gap, FLOOR + w * 0.86 + 0.02]);
  const row = only.map((id, k) => { const [name] = FILMS[id], m = new THREE.MeshBasicMaterial({ map: pic(name), toneMapped: false }), geo = new THREE.ShapeGeometry(plate(w * 0.92, w * 1.64, w * 0.08), 12), uv = geo.attributes.uv, p = geo.attributes.position; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / (w * 1.64) + 0.5, p.getY(i) / (w * 1.64) + 0.5); const body = block(w, w * 1.72, 0.04, mats.ink.clone(), w * 0.1, 0, 0, -0.022), o = group(body, mesh(geo, m, 0, 0, 0.0)); o.position.set(...place(k), 0); g3.add(o); return { id, o, m, body, k }; });
  const stops = [0, 1, 2, 3, 4, 5, 6, 12, 11, 10]; const cue = mode === "watched" ? { count: at("1.9~13"), } : mode === "ten" ? { ten: at("6.19~ten"), groups: [["6.19~polaroid", [0]], ["6.19~canada", [1]], ["6.19~samsung", [6]], ["6.19~marriott", [12]], ["6.19~six", [2, 3, 4, 5, 8, 11]]].map(([c, l]) => [at(c), l]) } : {};
  return { before(t) { row.forEach(({ id, o, m, body, k }) => { let v = 0.16, g = 0; if (mode === "watched") v = 0.14 + 0.86 * ramp(t, cue.count - 0.4 + k * 0.09, 0.5); if (mode === "scan") { const p = clamp((t - 1.6) / 6) * (stops.length - 1), n = stops.indexOf(id); v = n < 0 ? 0.13 : 0.13 + 0.87 * clamp(1 - Math.abs(p - n) * 1.1); } if (mode === "ten") { const paid = !!FILMS[id][1]; v = paid ? 0.2 + 0.3 * ramp(t, cue.ten, 0.5) : 0.13; for (const [c, l] of cue.groups) if (l.includes(id)) { v = mix(v, 1, ramp(t, c + l.indexOf(id) * 0.13, 0.4)); if (l.length > 1) g = ramp(t, c + l.indexOf(id) * 0.13, 0.4); } o.position.z = 0.22 * g; } if (mode === "six") { const p = ramp(t, 0.1 + k * 0.42, 0.6); v = 0.1 + 0.9 * p; g = p; o.position.z = (1 - p) * -0.8; } m.color.setScalar(v); body.material.color.copy(color("--border")).lerp(color("--gold"), g); o.rotation.y = -0.16 + 0.05 * Math.sin(t * 0.5 + k * 0.4); }); drift(t, d, { y: wall2 ? 0.1 : 0.3, z: mode === "six" ? 5.1 : 6.2, look: [0, wall2 ? 0 : -0.28, 0], slide: 0.4, push: 0.3 }); },
    front(x, t) { if (mode === "ten") { label(x, "13 films, December 27, 2026", W / 2, 176, { t, at: 0.1, align: "center" }); type(x, "Ten are labelled as paid partnerships", W / 2, 222, { size: 64, weight: 800, align: "center", t, at: 0.2 }); const name = [["6.19~polaroid", "Polaroid: one"], ["6.19~canada", "Canada Goose: one"], ["6.19~samsung", "Samsung: one"], ["6.19~marriott", "The Marriott card from American Express: one"], ["6.19~six", "Ray-Ban Meta: six, across 15 months"]].map(([c, n]) => [at(c), n]).filter(([c]) => t >= c).pop(); if (name) type(x, name[1], W / 2, 318, { size: 40, weight: 700, align: "center", ink: name[1].includes("six") ? "--gold" : "--text-muted", t, at: name[0] }); type(x, "The other three name a DJI camera. We saw no paid label on them", W / 2, 912, { size: 28, align: "center", ink: "--text-muted", t, at: at("6.19~six") + 2.2 }); }
      else if (mode === "six") { label(x, "Ray-Ban Meta, July 2025 to October 2026", W / 2, 176, { t, at: 0.1, align: "center" }); type(x, "There kept being another one", W / 2, 222, { size: 72, weight: 800, align: "center", t, at: 0.2 }); type(x, "How that was contracted, we don't know", W / 2, 322, { size: 36, align: "center", ink: "--text-muted", t, at: at("6.21~contracted") - 0.6 }); }
      else { type(x, s.title, W / 2, 200, { size: 76, weight: 800, align: "center", t, at: cue.count }); type(x, s.sub, W / 2, 300, { size: 36, align: "center", ink: "--text-muted", max: 1300, t, at: 0.4 }); } } };
};

/** Weather gets the spotlight. */
const actor = async ({ s, g3, at, d }) => {
  const m = matte(0.62, "--text", 1), puff = group(...[[0, 0, 0, 0.42], [-0.44, -0.08, 0.05, 0.3], [0.46, -0.06, 0, 0.32], [-0.2, 0.2, -0.05, 0.3], [0.24, 0.22, 0, 0.27], [-0.72, -0.16, 0, 0.18], [0.76, -0.15, 0, 0.19]].map(([x, y, z, r]) => mesh(new THREE.SphereGeometry(r, 48, 32), m, x, y, z)), block(1.7, 0.24, 0.42, m, 0.12, 0, -0.24, 0)), lamp = beam(3.2), wet = rain(170, { w: 1.5, z0: -0.25, z1: 0.3, h: 1.35, top: 0.32, a: 0.8, speed: 3.4, len: 0.12, cx: 0.9, wide: 0.004 }); puff.position.set(0.9, 0.42, 0); g3.add(puff, lamp, wet);
  return { before(t) { const on = ramp(t, at("1.11") - 0.2, 0.5); lamp.aim(0.9, 0.1 + 0.9 * on, -0.1); puff.position.y = 0.42 + 0.03 * Math.sin(t * 1.4); puff.rotation.y = 0.12 * Math.sin(t * 0.6); wet.set(t, 1); m.color.copy(shade(0.25 + 0.42 * on)); drift(t, d, { z: 5.4 }); },
    front(x, t) { const b = at("1.11"); type(x, "Weather as", M, 360, { size: 100, weight: 800, t, at: 0.05 }); type(x, "the problem", M, 470, { size: 100, weight: 800, t, at: 0.15, a: 1 - 0.75 * ramp(t, b, 0.3) }); type(x, "the other actor", M, 580, { size: 100, weight: 800, ink: "--gold", t, at: b }); } };
};

// -- chapter 2 --------------------------------------------------------------------------------------------------------------------------

/** The board on its own, large. o.pass sends it left to right with the sound of the wheels. */
const deckShot = (o = {}) => async ({ s, g3, at, d, deck }) => {
  const bd = skateboard(o.gold ? mats.gold : mats.bone), ground = brick(15, 11, { wet: 0, dim: 0.9 }); bd.scale.setScalar(1.35); g3.add(bd, ground); deck.pool.value = 0.7;
  return { before(t) { const y = FLOOR + bd.up * 1.35; if (o.pass) { const p = t / d, x = mix(-4.6, 4.4, clamp(p * 1.05) ** 0.9); bd.position.set(x, y, 0.3); bd.rotation.y = -0.12; bd.roll(x / 1.35); ground.set(t, 0); look(-0.2 + 0.4 * p, -0.35, 4.4, mix(-0.5, 0.5, p), -0.6, 0); } else { const m = t * 1.5; bd.position.set(o.at || 0.95, y + 0.004 * Math.sin(t * 30), 0.1); bd.rotation.y = -0.5 + 0.12 * t / d; bd.roll(m / 1.35); ground.set(t, m); drift(t, d, { x: 0.1, y: 0.12, z: 4.9, look: [0.1, -0.35, 0] }); } },
    shade(x) { if (s.title && !o.pass) side(x, 0.6, 1000); }, front(x, t) { if (o.big) type(x, s.title, M, 350, { size: 132, weight: 800, t, at: 0.25 }); else words(s, at, { top: s.top || 250 })(x, t); } };
};

/** One of his own pictures, upright, as it is. */
const picture = (name, o = {}) => async ({ s, g3, at, d }) => {
  const p = await still(STILL(name)), h = 1.92, scr = screen(p.tex, h * p.img.width / p.img.height, h), x0 = o.x === undefined ? 1.05 : o.x; scr.position.set(x0, FLOOR + h / 2 + 0.06, 0); g3.add(scr);
  return { before(t) { scr.rotation.y = -0.24 + 0.1 * t / d; scr.position.z = (1 - ramp(t, 0, 1)) * -0.5; drift(t, d, { z: 4.9, slide: 0.4 }); }, back(x) { wash(p.img, 0.24); }, shade(x) { side(x, 0.85, 1000); }, front(x, t) { words(s, at, { top: s.top || 280, max: 800 })(x, t); } };
};

/** A brick wall and a spray can: the can is drawing the arc. */
const wall = (o = {}) => async ({ s, g3, at, d }) => {
  const line = canvasTexture(1600, 800, (x, p = 0) => { x.fillStyle = C("--surface-1"); x.fillRect(0, 0, 1600, 800); for (let r = 0; r < 16; r++) for (let c = -1; c < 14; c++) { x.fillStyle = C("--text", 0.07 + 0.07 * rnd(c + 20, r)); x.fillRect(c * 120 + (r % 2) * 60 + 3, r * 50 + 3, 114, 44); } x.lineCap = "round"; for (const [w, a] of [[74, 0.1], [54, 0.22], [36, 1]]) { x.strokeStyle = C("--gold", a); x.lineWidth = w; x.beginPath(); x.arc(800, 640, 320, Math.PI, Math.PI * (1 + Math.max(0.001, p))); if (p > 0) x.stroke(); } for (let i = 0; i < 9; i++) { const q = i / 9; if (p > q + 0.05) { const a = Math.PI * (1 + q); x.fillStyle = C("--gold"); x.fillRect(800 + 320 * Math.cos(a) - 3, 640 + 320 * Math.sin(a), 6, 40 + 90 * rnd(i, 5) * clamp((p - q) * 3)); } } });
  const b = mesh(new THREE.PlaneGeometry(6.4, 3.2), new THREE.MeshBasicMaterial({ map: line.tex, toneMapped: false }), 0.4, FLOOR + 1.6, -0.6), can = group(tube(0.13, 0.5, mats.bone, 0, 0, 0), tube(0.13, 0.05, mats.steel, 0, 0.27, 0, 0.09), tube(0.045, 0.09, mats.ink, 0, 0.34, 0)); g3.add(b, can); const a0 = o.from || 0, a1 = o.to || 1;
  return { before(t) { const p = mix(a0, a1, smooth(t / d)), a = Math.PI * (1 + p); line.paint(p); can.position.set(0.4 + 1.28 * Math.cos(a) - 0.05, FLOOR + 1.6 - 0.96 - 1.28 * Math.sin(a) - 0.3, -0.12); can.rotation.set(-0.3, 0, 0.2); drift(t, d, { x: 0.3, y: 0.1, z: 5.2, look: [0.3, 0.02, 0] }); }, front(x, t) { type(x, s.title, M, H - 250, { size: 84, weight: 800, t, at: 0.1 }); } };
};

const number = (value, o = {}) => async ({ s, g3, at, d }) => {
  const n = word3d(value, 0.2, mats.bone), k = Math.min(3.5 / n.size.x, 1.2 / n.size.y), hit = o.cue ? at(o.cue) : 0.1; n.scale.setScalar(k); n.position.y = FLOOR + n.size.y * k / 2 + 0.03; g3.add(n);
  return { before(t) { const p = ramp(t, hit - 0.1, 0.8); n.visible = p > 0; n.rotation.set((1 - p) * -1.1, 0.16 * Math.sin(t * 0.45) - 0.08, 0); drift(t, d, { y: 0.25, z: 5.3, look: [0, -0.12, 0] }); }, front(x, t) { if (s.label) label(x, s.label, W / 2, 176, { t, at: 0.1, align: "center" }); if (s.title) type(x, s.title, W / 2, 214, { size: 54, weight: 800, align: "center", t, at: 0.18 }); if (s.source) type(x, s.source, M, H - 128, { size: 24, ink: "--text-muted", t, at: 0.4 }); } };
};

const twoFigures = async ({ g3, at, d }) => {
  const a = word3d("2.4M", 0.2, mats.bone), b = word3d("73.6M", 0.2, mats.bone), hit = [at("2.5~followers"), at("2.5~likes")], t0 = [at("2.5~2.4"), at("2.5~73.6")]; for (const [o, x] of [[a, -1.3], [b, 1.2]]) { o.scale.setScalar(2.0 / Math.max(a.size.x, b.size.x)); o.position.set(x, FLOOR + 0.5, 0); g3.add(o); }
  return { before(t) { [a, b].forEach((o, i) => { const p = ramp(t, t0[i] - 0.1, 0.7); o.visible = p > 0; o.rotation.set((1 - p) * -1.1, 0.1 * Math.sin(t * 0.5 + i) - 0.05, 0); }); drift(t, d, { y: 0.25, z: 5.7, look: [0, -0.2, 0] }); }, front(x, t) { label(x, READ, W / 2, 210, { t, at: 0.1, align: "center" }); [["followers", -1.3], ["likes", 1.2]].forEach(([n, px], i) => { const [cx, cy] = spot(px, FLOOR + 0.98, 0); type(x, n, cx, cy - 120, { size: 48, weight: 700, align: "center", ink: "--text-muted", t, at: hit[i] }); }); } };
};

/** A plain card as a ramp, and the board on it. */
const ramped = async ({ s, g3, at, d }) => {
  const slab = group(block(2.7, 1.7, 0.05, mats.coal, 0.12), block(0.3, 0.23, 0.02, mats.gold, 0.04, -0.85, 0.2, 0.03), block(1.5, 0.05, 0.012, mats.steel, 0.02, -0.25, -0.32, 0.028), block(0.8, 0.05, 0.012, mats.steel, 0.02, -0.6, -0.5, 0.028)); slab.rotation.x = -Math.PI / 2; const tilt = group(slab), bd = skateboard(); tilt.rotation.z = 0.26; tilt.position.set(0.75, FLOOR + 0.38, 0); bd.scale.setScalar(0.92); tilt.add(bd); g3.add(tilt);
  return { before(t) { const p = swing(t, 0.1, 1.2); bd.position.set(mix(-2.6, 0.1, p), bd.up * 0.92 + 0.03, 0.05); bd.rotation.y = 0.08; bd.roll(bd.position.x); drift(t, d, { y: 0.45, z: 5.1, look: [0.2, -0.35, 0] }); }, front(x, t) { words(s, at, { top: 260, max: 700 })(x, t); } };
};

const jobs = async ({ s, at }) => ({ flat: true, front(x, t) {
  label(x, s.label, M, 190, { t, at: 0.1 }); type(x, s.title, M, 232, { size: 76, weight: 800, t, at: 0.15 });
  s.cards.forEach(([c, n, sub], i) => { const a = at(c), p = ramp(t, a, 0.5), px = M + i * 588; if (p <= 0) return; card(x, px, 430 + (1 - p) * 30, 552, 300, p); type(x, String(i + 1), px + 40, 470, { size: 34, weight: 800, ink: "--gold-tan", t, at: a }); type(x, n, px + 40, 548, { size: 52, weight: 800, max: 470, t, at: a }); if (sub) type(x, sub, px + 40, 628, { size: 30, ink: "--text-muted", max: 470, t, at: a + 0.15 }); });
  if (s.last) type(x, s.last[1], M, 790, { size: 38, weight: 700, ink: "--text-muted", t, at: at(s.last[0]) }); if (s.source) type(x, s.source, M, H - 172, { size: 24, ink: "--text-dim", t, at: 0.5 });
} });

const onTripod = (o = {}) => async ({ s, g3, at, d }) => { const cam = o.cam ? instant(pic("trestle")) : null; if (cam) { cam.scale.setScalar(0.5); cam.print(0); cam.flash(0.1); } const tri = tripod(cam), lamp = beam(3.4); tri.position.set(0.95, FLOOR + 0.02, 0); tri.scale.setScalar(1.08); g3.add(tri, lamp); return { before(t) { lamp.aim(0.95, 0.75 * ramp(t, 0, 0.6), -0.3); tri.rotation.y = 0.3 + 0.2 * t / d; drift(t, d, { z: 5.3, y: 0.15 }); }, front(x, t) { words(s, at, { top: 380 })(x, t); } }; };

// -- chapter 3 ----------------------------------------------------------------------------------------------------------------------------

/** The camera goes off by itself and the picture comes up. */
const shutter = async ({ s, g3, at, d }) => {
  const cam = instant(pic("trestle")); cam.scale.setScalar(1.25); cam.position.set(0.35, FLOOR + 0.56, 0); g3.add(cam); const beep = [0.58, 1.6, 2.52], go = 2.95;   // when the beeps and the shutter sound in the mix
  return { before(t) { const b = beep.some((k) => t > k && t < k + 0.16) ? 0.7 : 0, f = t > go ? Math.exp(-(t - go) * 6) : 0; cam.flash(Math.max(b, f)); cam.print(clamp((t - go - 0.35) / 2.9)); cam.rotation.set(0.02, -0.32 + 0.12 * t / d, 0); drift(t, d, { y: 0.3, z: 5.4, look: [0.1, -0.05, 0] }); }, front(x, t) { const f = t > go ? Math.exp(-(t - go) * 7) : 0; if (f > 0.01) { x.globalAlpha = f * 0.85; x.fillStyle = C("--text"); x.fillRect(0, 0, W, H); x.globalAlpha = 1; } } };
};

/** The place, and the print coming up to cover it. */
const covers = async ({ s, g3, at, d }) => {
  const list = s.places.map(([c, n]) => ({ a: at(c), n })), big = list.map(({ n }) => { const m = mesh(new THREE.PlaneGeometry(9.6, 9.6), new THREE.MeshBasicMaterial({ map: pic(n), toneMapped: false }), 0, -0.35, -3.2); m.material.color.setScalar(0.36); g3.add(m); return m; }), small = list.map(({ n }) => { const o = photo(pic(n), 1.38); g3.add(o); return o; });
  return { floor: false, before(t) { const i = Math.max(0, list.findLastIndex((l) => t >= l.a)); big.forEach((b, k) => { b.visible = k === i; b.position.z = -3.2 + 0.25 * (t - list[i].a) / 4; }); small.forEach((o, k) => { const p = ramp(t, list[k].a + 0.45, 0.9), out = k < i ? 1 : 0; o.visible = k === i && p > 0 && !out; o.position.set(0.55, mix(-2.6, -0.1, p), 0.6); o.rotation.set(-0.06, -0.08 + 0.05 * Math.sin(t * 0.7), 0.05 - 0.02 * p); }); drift(t, d, { z: 5.0, slide: 0.3 }); }, shade(x) { side(x, 0.75, 1000); }, front(x, t) { words(s, at, { top: 250, max: 560 })(x, t); } };
};

/** One of three got the weather. */
const prompts = async ({ s, at }) => ({ flat: true, front(x, t) { label(x, s.label, M, 190, { t, at: 0.1 }); type(x, s.title, M, 232, { size: 76, weight: 800, t, at: 0.15 }); s.cards.forEach(([c, n, gold], i) => { const a = at(c), p = ramp(t, a, 0.5), px = M + i * 588; card(x, px, 420, 552, 360, 0.35 + 0.65 * p); if (gold && p > 0) { x.globalAlpha = p; x.strokeStyle = C("--gold"); x.lineWidth = 4; x.beginPath(); x.roundRect(px, 420, 552, 360, 22); x.stroke(); x.save(); x.beginPath(); x.roundRect(px, 420, 552, 360, 22); x.clip(); for (let k = 0; k < 70; k++) { const y = (rnd(k, 1) * 420 + t * 420 * (0.8 + 0.4 * rnd(k, 2))) % 420; x.fillStyle = C("--text", 0.1 + 0.22 * rnd(k, 3)); x.fillRect(px + rnd(k) * 552, 390 + y, 2.4, 34); } x.restore(); x.globalAlpha = 1; } type(x, gold ? "Shane Boyer" : "Another creator", px + 40, 460, { size: 28, weight: 700, ink: gold ? "--gold" : "--text-dim", t, at: a }); type(x, n, px + 40, 520, { size: 48, weight: 800, max: 470, line: 1.18, t, at: a }); }); type(x, s.source, M, H - 172, { size: 24, ink: "--text-dim", t, at: 0.5 }); } });

const beats = (rows, o = {}) => async ({ g3, at, d }) => { const wet = o.rain ? rain(1000, { a: 0.45 }) : null, on = o.rain ? at(o.rain) : 0; if (wet) g3.add(wet); return { flat: !wet, floor: false, before(t) { if (wet) wet.set(t + 7, ramp(t, on, 1.1)); drift(t, d); }, back(x, t) { if (wet) sky(x, [[0, "--text", 0.12 * ramp(t, on, 1)], [1, "--bg", 1]]); }, front(x, t) { const h = o.size || 116, y0 = (o.top || H / 2 - rows.length * h * 0.62); rows.forEach(([c, text, ink], i) => type(x, text, M, y0 + i * h * 1.22, { size: h, weight: 800, max: 1720, ink: ink || "--text", t, at: at(c) })); if (o.note) type(x, o.note[1], M, y0 + rows.length * h * 1.22 + 26, { size: 36, ink: "--text-muted", max: 1400, t, at: at(o.note[0]) }); } }; };

/** A barometer that swings to dry, then thinks again. */
const barometer = async ({ at, d }) => ({ flat: true, front(x, t) {
  const cx = W / 2, cy = 760, r = 460, dry = at("3.10~dry|3.10"), wet = at("3.11") + 0.7, a = mix(mix(0.5 + 0.04 * Math.sin(t * 2), 0.9, swing(t, dry - 0.3, 0.7)), 0.06, swing(t, wet - 0.2, 0.9)) + 0.006 * Math.sin(t * 9), ang = Math.PI * (1 - a);
  for (let i = 0; i <= 40; i++) { const k = Math.PI * (1 - i / 40), big = i % 10 === 0; x.strokeStyle = C(big ? "--text-muted" : "--text-ghost"); x.lineWidth = big ? 6 : 3; x.beginPath(); x.moveTo(cx + r * Math.cos(k), cy - r * Math.sin(k)); x.lineTo(cx + (r - (big ? 52 : 28)) * Math.cos(k), cy - (r - (big ? 52 : 28)) * Math.sin(k)); x.stroke(); }
  type(x, "Rain", cx - r - 40, cy - 60, { size: 54, weight: 800, align: "right", ink: t > wet ? "--gold" : "--text-dim", t, at: 0.1 }); type(x, "Dry", cx + r + 40, cy - 60, { size: 54, weight: 800, ink: t > dry && t < wet ? "--text" : "--text-dim", t, at: 0.1 });
  x.strokeStyle = C("--text"); x.lineWidth = 10; x.lineCap = "round"; x.beginPath(); x.moveTo(cx - 60 * Math.cos(ang), cy + 60 * Math.sin(ang)); x.lineTo(cx + (r - 80) * Math.cos(ang), cy - (r - 80) * Math.sin(ang)); x.stroke(); x.fillStyle = C("--text"); x.beginPath(); x.arc(cx, cy, 26, 0, TAU); x.fill(); type(x, "November. Where would you go?", cx, 190, { size: 54, weight: 700, align: "center", t, at: 0.15 });
} });

const signpost = async ({ s, g3, at, d }) => { const o = photo(pic("sign"), 1.44), wet = rain(900, { a: 0.4 }), m = mesh(new THREE.PlaneGeometry(9.6, 9.6), new THREE.MeshBasicMaterial({ map: pic("forest"), toneMapped: false }), 0, -0.3, -3.2); m.material.color.setScalar(0.25); g3.add(m, wet, o); return { floor: false, before(t) { const p = ramp(t, 0.1, 0.9); o.position.set(0.95, mix(-2.6, -0.08, p), 0.4); o.rotation.set(-0.04, -0.2 + 0.08 * t / d, 0.03); wet.set(t + 9, 1); drift(t, d, { z: 4.9 }); }, shade(x) { side(x, 0.8, 1050); }, front(x, t) { words(s, at, { top: 290, max: 720 })(x, t); } }; };

/** 117 inches, with the water coming up behind it. */
const inches = async ({ g3, at, d }) => {
  const n = word3d("117", 0.24, mats.bone), k = 1.15 / n.size.y, hit = at("3.13~117"), wet = rain(1000, { a: 0.45 }), u = { t: { value: 0 }, c: { value: tint("--text", 0.5) } }; n.scale.setScalar(k); n.position.set(0, FLOOR + 1.02, 0);
  const water = mesh(new THREE.PlaneGeometry(14, 3.2), paintMat("uniform float t; uniform vec3 c;", "float y = u.y - .012*sin(p.x*3.+t*1.7) - .008*sin(p.x*7.-t*2.3); float a = smoothstep(.985,.97,y); float line = smoothstep(.02,.0,abs(y-.972)); gl_FragColor = vec4(c*(.45+.5*fbm(vec2(p.x*1.4,p.y*4.-t*.4)))+line*.35, a*.55);", u), 0, -3, -0.55); g3.add(n, water, wet);
  return { floor: false, before(t) { u.t.value = t; wet.set(t + 12, 1); const p = ramp(t, hit - 0.1, 0.8); n.visible = p > 0; n.rotation.set((1 - p) * -1.1, 0.12 * Math.sin(t * 0.45) - 0.06, 0); water.position.y = mix(-3.0, -1.72, swing(t, hit, 2.6)); drift(t, d, { y: 0.2, z: 5.4, look: [0, -0.1, 0] }); }, back(x) { sky(x, [[0, "--text", 0.1], [1, "--bg", 1]]); }, front(x, t) { type(x, "inches of rain a year, on average", W / 2, 790, { size: 48, weight: 700, align: "center", t, at: at("3.13~inches") }); type(x, "Forks, Washington. The Spokesman-Review, 2010", W / 2, 870, { size: 28, align: "center", ink: "--text-dim", t, at: hit + 0.6 }); } };
};

// -- chapter 4 ------------------------------------------------------------------------------------------------------------------------------

/** The clock that runs through the thirteen seconds. */
const clock = (x, t, n, name, a = 0) => { type(x, n, W - M, 190, { size: 210, weight: 800, align: "right", ink: "--text", a: 0.9, t, at: a }); if (name) type(x, name, W - M, 424, { size: 34, align: "right", ink: "--text-muted", t, at: a + 0.15 }); };

const thirteen = async ({ s, g3, at, d }) => { const n = word3d("13", 0.26, mats.bone), k = 1.2 / n.size.y, hit = at("4.1~13"); n.scale.setScalar(k); n.position.set(1.0, FLOOR + 1.12, 0); const wet = rain(1100, { a: 0.5 }), storm = at("4.1~canada"); g3.add(n, wet); return { floor: false, back(x, t) { sky(x, [[0, "--text", 0.16 * ramp(t, storm, 1.5)], [1, "--bg", 1]]); }, before(t) { wet.set(t + 4, 0.35 + 0.65 * ramp(t, storm, 1.5)); const p = ramp(t, hit - 0.1, 0.7); n.visible = p > 0; n.rotation.set((1 - p) * -1.1, -0.3 + 0.14 * Math.sin(t * 0.5), 0); drift(t, d, { z: 5.2, y: 0.2 }); }, front(x, t) { label(x, s.label, M, 300, { t, at: at("4.1~canada") }); type(x, s.title, M, 344, { size: 92, weight: 800, max: 860, t, at: at("4.1~defy") }); const [px, py] = spot(1.0, FLOOR + 0.42, 0); type(x, "seconds", px, py, { size: 60, weight: 800, align: "center", t, at: hit + 0.3 }); const go = ramp(t, at("4.1~canada") - 0.35, 0.35); if (go < 1) type(x, "Thirteen seconds", M, 420, { size: 128, weight: 800, a: 1 - go, t, at: 0.25 }); } }; };

/** Downhill toward the towers at the end of the day. */
const downhill = async ({ s, g3, at, d }) => {
  const u = { go: { value: 0 }, c: { value: tint("--text") } }, tip = 0.1, slope = group(), road = mesh(new THREE.PlaneGeometry(5.2, 40).rotateX(-Math.PI / 2), paintMat("uniform float go; uniform vec3 c;", "float x = (u.x-.5)*5.2, z = u.y*40.+go; float dash = step(abs(x),.045)*step(fract(z*.34),.5), edge = smoothstep(.05,.02,abs(abs(x)-2.3)); float g = .05+.05*fbm(vec2(x*7.,z*7.))+dash*.55+edge*.25; float far = smoothstep(0.,.9,u.y); gl_FragColor = vec4(mix(c*g, c*.26, far*far), 1.);", u, { transparent: false, depthWrite: true }), 0, 0, -16), bd = skateboard(); bd.rotation.y = Math.PI / 2; bd.position.set(0.1, bd.up, 0.6); slope.add(road, bd); slope.rotation.x = -tip; slope.position.y = -0.95; const town = city(150, { seed: 5, z0: -15, z1: -26, wide: 13, base: -7, tall: 6.4, far: 34, haze: tint("--gold-tan", 0.46), body: 0.08 }); town.lit(0.55); g3.add(town);
  for (let i = 0; i < 26; i++) { const k = i % 2 ? 1 : -1, h = 0.5 + 0.9 * rnd(i, 3), b = block(1.2, h, 0.9, matte(0.045 + 0.04 * rnd(i, 4)), 0.02, k * (3.5 + 0.8 * rnd(i, 5)), h / 2, 0); b.userData.z = -i * 0.75; slope.add(b); } for (let i = 0; i < 8; i++) { const p = tube(0.025, 2.2, matte(0.05), (i % 2 ? 1 : -1) * 2.65, 1.1, 0); p.userData.z = -i * 2.4; slope.add(p); } g3.add(slope); const wrap = slope.children.filter((k) => k.userData.z !== undefined);
  return { floor: false, before(t) { const m = 5.2 * t + 0.4 * t * t; u.go.value = m; bd.roll(m); bd.rotation.x = 0.01 * Math.sin(t * 27); wrap.forEach((b) => { b.position.z = 3 - ((((-b.userData.z - m) % 19.5) + 19.5) % 19.5); }); look(0.3 * Math.sin(t * 0.8), 0.12, 4.2, 0, -0.42, -4); }, back(x) { sky(x, [[0, "--text", 0.05], [0.42, "--gold-tan", 0.34], [0.55, "--gold-tan", 0.62], [1, "--gold-tan", 0.2]]); }, front(x, t) { words(s, at, { top: 210, max: 720 })(x, t); if (s.count) clock(x, t, s.count[1], null, at(s.count[0])); } };
};

const jet = async ({ s, g3, at, d }) => {
  const m = matte(0.13, "--text", 0.45), wing = (k) => { const sh = new THREE.Shape(); sh.moveTo(0, 0.55); sh.lineTo(k * 3.0, -0.35); sh.lineTo(k * 3.0, -0.6); sh.lineTo(0, -0.45); const w = mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: false }).rotateX(Math.PI / 2), m); w.material = m; return w; }, tail = (k) => { const w = wing(k); w.scale.setScalar(0.36); w.position.z = -2.15; return w; };
  const pod = (x) => tube(0.17, 0.62, m, x, -0.2, 0.25).rotateX(Math.PI / 2), o = group(mesh(new THREE.CapsuleGeometry(0.3, 4.2, 16, 36).rotateX(Math.PI / 2), m), wing(1), wing(-1), tail(1), tail(-1), block(0.05, 0.95, 0.6, m, 0.02, 0, 0.62, -2.1), pod(1.05), pod(-1.05), mesh(new THREE.SphereGeometry(0.06, 16, 12), glow("--text"), 1.05, -0.12, 0.62), mesh(new THREE.SphereGeometry(0.06, 16, 12), glow("--text"), -1.05, -0.12, 0.62), tube(0.03, 0.5, m, 0, -0.5, 1.3), tube(0.03, 0.5, m, 0.5, -0.5, -0.1), tube(0.03, 0.5, m, -0.5, -0.5, -0.1)); g3.add(o); const town = city(120, { seed: 9, z0: -16, z1: -26, wide: 30, base: -8, tall: 3, far: 36, haze: tint("--gold-tan", 0.4), body: 0.07 }); town.lit(0.6); g3.add(town);
  return { floor: false, before(t) { const p = t / 5.6; o.position.set(0.25 - 0.1 * p, 3.3 - 0.75 * p, -27 + 30.5 * p); o.rotation.set(0.05, 0, 0.015 * Math.sin(t * 2)); look(0, -0.6, 4.6, 0.02, 0.95 + 0.5 * smooth(p), -4); }, back(x) { sky(x, [[0, "--text", 0.07], [0.6, "--gold-tan", 0.4], [0.86, "--gold-tan", 0.6], [1, "--gold-tan", 0.25]]); }, front(x, t) { if (s.count) clock(x, t, s.count[1], null, at(s.count[0])); words(s, at, { top: 620, max: 760 })(x, t); } };
};

/** Cold water: a fall at the back, a stream at the front and rings where hands go in. */
const stream = async ({ s, g3, at, d }) => {
  const u = { t: { value: 0 }, dip: { value: 99 }, c: { value: tint("--text") } }, bed = mesh(new THREE.PlaneGeometry(16, 11).rotateX(-Math.PI / 2), paintMat("uniform float t, dip; uniform vec3 c;", `vec2 q = p.xz; float n = fbm(vec2(q.x*1.3, q.y*2.6-t*1.1)+fbm(q*1.1+t*.12)); float glint = smoothstep(.56,.78,n); float r = length((q-vec2(.9,1.15))*vec2(1.,1.5)); float ring = 0.; for (int i = 0; i < 5; i++) { float a = dip-float(i)*.42; if (a > 0.) ring += smoothstep(.05,.0,abs(r-a*.62))*exp(-a*1.1); } float far = smoothstep(-4.5,-1.5,q.y); gl_FragColor = vec4(c*(.05+.09*n+glint*.32+ring*.75)*mix(.55,1.,far), 1.);`, u, { transparent: false, depthWrite: true }), 0, FLOOR + 0.05, -1.4);
  const fall = mesh(new THREE.PlaneGeometry(3.4, 3.4), paintMat("uniform float t, dip; uniform vec3 c;", "float s = fbm(vec2(u.x*26., u.y*2.2+t*2.4)); float e = smoothstep(0.,.14,u.x)*smoothstep(1.,.86,u.x)*smoothstep(1.,.93,u.y); gl_FragColor = vec4(c*(.18+.85*s*s*1.5), e*(.5+.5*s));", u), 0.7, 0.55, -4.3), rocks = Array.from({ length: 26 }, (_, i) => { const r = 0.28 + 0.75 * rnd(i, 1), m = mesh(new THREE.IcosahedronGeometry(r, 2), matte(0.05 + 0.05 * rnd(i, 2), "--text", 0.7), (i % 2 ? 1 : -1) * (1.7 + 3.4 * rnd(i)) + 0.5, FLOOR + 0.1 + (i % 5 ? 0 : 0.6), -4.6 + 4.6 * rnd(i, 3)); m.scale.y = 0.7; return m; }), haze = [mist(6, 2.2, 0.7, -0.6, -3.9, { a: 0.7, v: 0.7, speed: 2 }), mist(12, 2.4, 0, -0.1, -3, { a: 0.22, v: 0.4 })]; g3.add(bed, fall, ...rocks, ...haze); const cue = at(s.dip);
  return { floor: false, before(t) { u.t.value = t; u.dip.value = t > cue ? t - cue : -1; haze.forEach((h) => h.set(t)); const k = t / d; look(-0.2 + 0.5 * k, 0.05 - 0.1 * k, 4.4 - 0.5 * k, 0.45, -0.45, -2); }, back(x) { sky(x, [[0, "--text", 0.04], [0.5, "--text", 0.1], [1, "--bg", 1]]); }, shade(x) { side(x, 0.6, 950); }, front(x, t) { words(s, at, { top: s.count ? 640 : 300, max: 760 })(x, t); if (s.count) clock(x, t, s.count[1], null, at(s.count[0])); } };
};

/** A footbridge with the surf going under it. */
const footbridge = async ({ s, g3, at, d }) => {
  const u = { t: { value: 0 }, c: { value: tint("--text") } }, sea = mesh(new THREE.PlaneGeometry(30, 16).rotateX(-Math.PI / 2), paintMat("uniform float t; uniform vec3 c;", "vec2 q = p.xz; float w = sin(q.y*1.7+t*1.5+fbm(q*.6)*4.); float foam = smoothstep(.45,1.,w)*smoothstep(.35,.7,fbm(q*2.2+t*.25)); float far = smoothstep(-9.,-2.,q.y); gl_FragColor = vec4(c*(.06+.07*fbm(q*1.5-t*.2)+foam*.7*mix(.3,1.,far)), 1.);", u, { transparent: false, depthWrite: true }), 0, -1.75, -3), wood = matte(0.1), g = group(block(20, 0.09, 1.0, wood, 0.02, 0, -0.52, 0)); for (let i = -14; i <= 14; i++) for (const z of [-0.46, 0.46]) g.add(tube(0.022, 0.62, wood, i * 0.7, -0.2, z)); for (const z of [-0.46, 0.46]) g.add(block(20, 0.04, 0.05, wood, 0.01, 0, 0.12, z), block(20, 0.025, 0.03, wood, 0.01, 0, -0.16, z)); for (let i = -2; i <= 2; i++) for (const z of [-0.4, 0.4]) g.add(tube(0.07, 3, wood, i * 3.1, -2, z)); g3.add(sea, g);
  return { floor: false, before(t) { u.t.value = t; const k = t / d; look(-1.7 + 1.5 * k, 0.4, 4.6, -0.7 + 1.5 * k, -0.35, -1); }, back(x) { sky(x, [[0, "--text", 0.06], [0.5, "--gold-tan", 0.42], [1, "--gold-tan", 0.2]]); }, front(x, t) { if (s.count) clock(x, t, s.count[1], null, at(s.count[0])); } };
};

/** What he says about the jacket. */
const nothing = async ({ g3, at, d }) => { const a = word3d("“", 0.2, mats.bone), b = word3d("”", 0.2, mats.bone); for (const [o, x] of [[a, -1.5], [b, 1.5]]) { o.scale.setScalar(0.85 / o.size.y); o.position.set(x, 0.1, 0); g3.add(o); } return { before(t) { a.rotation.y = 0.16 * Math.sin(t * 0.5) + 0.12; b.rotation.y = 0.16 * Math.sin(t * 0.5) - 0.12; drift(t, d, { z: 5.2 }); }, front(x, t) { type(x, "On the jacket", W / 2, 210, { size: 54, weight: 700, align: "center", t, at: 0.1 }); type(x, "Not one word", W / 2, 790, { size: 72, weight: 800, align: "center", t, at: at("4.12") }); } }; };

/** Three lenses, one shot each. */
const lenses = async ({ s, g3, at, d }) => {
  const on = [0, 1, 2].map((i) => at("4.15~three") + 0.15 + i * 0.5), each = at("4.15~every"), row = [-0.85, 0, 0.85].map((x) => { const ring = tube(0.36, 0.12, mats.steel.clone(), 0, 0, 0).rotateX(Math.PI / 2), hal = mesh(new THREE.TorusGeometry(0.345, 0.016, 16, 90), glow("--gold"), 0, 0, 0.07); const o = group(ring, tube(0.31, 0.13, mats.pitch, 0, 0, 0.004).rotateX(Math.PI / 2), tube(0.2, 0.14, mats.ink, 0, 0, 0.004).rotateX(Math.PI / 2), mesh(new THREE.SphereGeometry(0.19, 48, 28, 0, TAU, 0, 1.0).rotateX(Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: shade(0.05), roughness: 0.03, clearcoat: 1, envMapIntensity: 1.7 }), 0, 0, -0.03), hal); o.position.set(x + 0.78, 0.05, 0); g3.add(o); return { o, hal }; }), back = block(2.75, 1.05, 0.1, mats.ink, 0.42, 0.78, 0.05, -0.1); g3.add(back);
  return { before(t) { const sweep = Math.floor((t - each) / 0.8); row.forEach(({ hal }, i) => { const v = t > each ? (sweep === i || sweep > 2 ? 1 : 0.08) : 0.12 + 0.5 * ramp(t, on[i], 0.3); hal.material.color.copy(color("--gold")).multiplyScalar(v); }); g3.rotation.y = -0.2 + 0.1 * t / d; drift(t, d, { z: 5.2 }); }, front(x, t) { g3.rotation.y = 0; words(s, at, { top: 280, max: 640 })(x, t); } };
};

// -- chapter 5 --------------------------------------------------------------------------------------------------------------------------------

const steps = async ({ s, at }) => ({ flat: true, front(x, t) { label(x, s.label, M, 190, { t, at: 0.1 }); type(x, s.title, M, 232, { size: 76, weight: 800, t, at: 0.15 }); const n = s.steps.length, gap = (W - 2 * M - 300) / (n - 1); x.fillStyle = C("--border"); x.fillRect(M + 24, 556, gap * (n - 1), 4); s.steps.forEach(([c, a, b], i) => { const at0 = at(c), p = ramp(t, at0, 0.4), px = M + 24 + i * gap; if (i) { const from = at(s.steps[i - 1][0]), q = clamp((t - at0 + 0.5) / 0.5); x.fillStyle = C("--text-dim"); x.fillRect(px - gap, 556, gap * q, 4); } x.fillStyle = C(p > 0 ? (i === n - 1 ? "--gold" : "--text") : "--border"); x.beginPath(); x.arc(px, 558, 14 + 8 * p, 0, TAU); x.fill(); if (p > 0) { type(x, a, px - 20, 620, { size: 38, weight: 800, max: 330, line: 1.2, t, at: at0 }); type(x, b, px - 20, 724, { size: 28, ink: "--text-muted", max: 320, t, at: at0 + 0.12 }); } }); } });

/** Paint chips on the wall, and cloth that comes round to match them. */
const swatches = async ({ s, g3, at, d }) => { const tone = [0.7, 0.62, 0.5, 0.95, 0.36], cloth = [0.12, 0.9, 0.95, 0.2, 0.85], hit = at("5.6~match"), top = tone.map((v, i) => { const b = block(0.62, 0.72, 0.05, matte(v, i % 2 ? "--gold-tan" : "--text", 1), 0.03, (i - 2) * 0.76 + 0.2, 0.2, 0); g3.add(b); return b; }), low = cloth.map((v, i) => { const m = matte(v, "--text", 0.95), b = block(0.62, 0.72, 0.05, m, 0.03, (i - 2) * 0.76 + 0.2, -0.64, 0.02); g3.add(b); return b; }); return { before(t) { low.forEach((b, i) => { const p = ramp(t, hit - 0.9 + i * 0.14, 0.5); b.material.color.copy(shade(cloth[i])).lerp(shade(tone[i], i % 2 ? "--gold-tan" : "--text"), p); b.position.y = -0.66 + 0.1 * p; }); drift(t, d, { z: 5.6, y: 0.2, look: [0, -0.02, 0], slide: 0.2 }); }, front(x, t) { type(x, "He got dressed to match the paint", W / 2, 170, { size: 64, weight: 800, align: "center", t, at: 0.15 }); for (const [n, y] of [["The walls", 0.24], ["The clothes", -0.56]]) { const [px, py] = spot(-1.72, y, 0); type(x, n, px - 24, py - 14, { size: 34, weight: 700, align: "right", ink: "--text-muted", t, at: 0.2 }); } } }; };

const askGlasses = async ({ s, g3, at, d }) => { const o = glasses(), lamp = beam(3.2); o.scale.setScalar(1.15); o.position.set(0.95, -0.42, 0); g3.add(o, lamp); return { before(t) { lamp.aim(0.95, 0.35, -0.4); o.rotation.set(0.1, -0.62 + 0.2 * t / d, 0); o.led.material.color.copy(color("--text")).multiplyScalar(0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t * 4))); drift(t, d, { z: 5.0 }); }, front(x, t) { words(s, at, { top: s.top || 300, max: 760 })(x, t); } }; };

// -- chapter 6 ----------------------------------------------------------------------------------------------------------------------------------

/** One film's views as a column, and its likes at the same scale. */
const column = async ({ s, g3, at, d }) => {
  const hv = at("6.2~11.7"), hl = at("6.4"), tall = 3.4, a = mesh(new THREE.BoxGeometry(0.7, 1, 0.7).translate(0, 0.5, 0), mats.bone, 0.95, FLOOR + 0.003, 0), b = mesh(new THREE.BoxGeometry(0.7, 1, 0.7).translate(0, 0.5, 0), mats.gold, 1.95, FLOOR + 0.003, 0); g3.add(a, b);
  return { before(t) { const p = ramp(t, hv, 2.0), q = ramp(t, hl, 0.6), up = p * (1 - swing(t, hl - 0.35, 1.1)); a.visible = p > 0; a.scale.y = Math.max(0.001, tall * p); b.visible = q > 0; b.scale.y = Math.max(0.0005, tall * 16700 / 11.7e6 * q); const down = swing(t, hl - 0.35, 1.1); look(-0.2, 0.2 + 1.2 * up, mix(6.2, 3.9, down), mix(0.35, 0.95, down), mix(-0.2 + 1.2 * up, -0.6, down), 0); },
    front(x, t) { words(s, at, { top: 250, max: 700 })(x, t); type(x, "11.7M", M, 430, { size: 190, weight: 800, t, at: hv }); type(x, "views", M, 640, { size: 44, weight: 700, ink: "--text-muted", t, at: at("6.2~views") }); const [px, py] = spot(1.95, FLOOR, -0.35); type(x, "16,700 likes", px + 90, py - 150, { size: 60, weight: 800, align: "center", ink: "--gold", t, at: hl + 0.15 }); type(x, "to the same scale", px + 90, py - 70, { size: 30, align: "center", ink: "--text-muted", t, at: hl + 0.4 }); } };
};

/** Two films side by side: by views, then by likes. */
const flip = async ({ g3, at, d }) => {
  const turn = at("6.8") + 0.15, xs = [-0.95, 0.95], v = [1, 187800 / 11.7e6], l = [16700 / 21500, 1], hit = [at("6.6"), at("6.6~187|6.6~got")], tall = 1.2, bars = xs.map((x, i) => { const b = mesh(new THREE.BoxGeometry(0.85, 1, 0.85).translate(0, 0.5, 0), mats.bone.clone(), x, FLOOR + 0.003, 0); g3.add(b); return b; });
  const high = (i, t) => tall * mix(v[i] * ramp(t, hit[i], 0.9), l[i], swing(t, turn + i * 0.35, 1.1));
  return { before(t) { const q = swing(t, turn + 0.4, 0.9); bars.forEach((b, i) => { b.visible = t >= hit[i]; b.scale.y = Math.max(0.008, high(i, t)); }); bars[1].material.color.copy(color("--text")).lerp(color("--gold"), q); drift(t, d, { y: 0.4, z: 6.1, look: [0, -0.12, 0], slide: 0.3 }); },
    front(x, t) { const now = t > turn + 0.35; type(x, now ? "Now count the likes" : "Count the views", W / 2, 180, { size: 68, weight: 800, align: "center", t, at: now ? turn + 0.35 : 0.15 }); xs.forEach((px, i) => { if (t < hit[i]) return; const [cx, cy] = spot(px, FLOOR + high(i, t), 0.42), [dx, dy] = spot(px, FLOOR, 0.6); type(x, now ? ["16,700", "21,500"][i] : ["11.7M", "187,800"][i], cx, cy - 92, { size: 64, weight: 800, align: "center", ink: now && i ? "--gold" : "--text", t, at: now ? turn + 0.4 + i * 0.2 : hit[i] + 0.2 }); type(x, ["Polaroid, on the trestle", "19 seconds, July 2026"][i], dx, dy + 22, { size: 30, weight: 700, align: "center", ink: "--text-muted", t, at: hit[i] }); }); type(x, READ, W / 2, 268, { size: 26, align: "center", ink: "--text-dim", t, at: 0.4 }); } };
};

/** His Niagara film, silent, as it is. */
const niagara = (from, o = {}) => async ({ s, g3, at, d, clip }) => {
  const c = clip("niagara", { from, speed: o.speed || 1 }), w = o.w || 3.05, scr = screen(c.tex, w, w * 9 / 16); scr.position.set(o.x || 0, Math.max(FLOOR + scr.h / 2 + 0.05, -0.02), 0); g3.add(scr);
  return { async before(t) { await c.set(Math.min(t, o.hold || 99)); scr.rotation.y = (o.x ? -0.2 : 0.05) - 0.08 * t / d; drift(t, d, { z: 4.95, slide: 0.3, push: 0.3 }); }, back(x) { wash(c.img, 0.36); }, shade(x) { if (o.x) side(x, 0.85, 950); }, front(x, t) { words(s, at, { top: 300, max: 560 })(x, t); type(x, "His film, July 2026. It names a DJI camera, and we saw no paid label", M, H - 126, { size: 24, ink: "--text-muted", t, at: 0.3 }); } };
};

/** Two ways in, one number on the post. */
const inflow = async ({ at }) => ({ flat: true, front(x, t) {
  const ad = at("6.13~ad"), adds = at("6.13~adds|6.13~tiktok"), hid = at("6.13~page"), bx = 1330, by = 380, bw = 420, bh = 330; type(x, "Now, careful", M, 180, { size: 76, weight: 800, t, at: 0.1 });
  [["People who came across it", 430, 0.4, false], ["People shown it as an ad", 650, ad, true]].forEach(([n, y, a, hollow], r) => { type(x, n, M, y - 20, { size: 38, weight: 700, t, at: a, ink: hollow ? "--gold" : "--text" }); const on = r ? adds : 0.6; for (let i = 0; i < 16; i++) { const p = ((t - on) * 0.32 + i / 16) % 1; if (t < on || (t - on) * 0.32 + i / 16 < 1 - 1 + i / 16) continue; const px = mix(620, bx + 20, p), py = mix(y, by + bh / 2 + (r ? 34 : -34), smooth(p)), g = 1 - ramp(t, hid, 0.8) * smooth((p - 0.45) / 0.3); x.globalAlpha = clamp(p * 8) * clamp((1 - p) * 9) * clamp((t - on) * 2); x.fillStyle = hollow ? C("--gold", 1) : C("--text"); x.beginPath(); x.arc(px, py, 9, 0, TAU); x.fill(); if (hollow && g < 1) { x.globalAlpha *= 1 - g; x.fillStyle = C("--text"); x.fill(); } } x.globalAlpha = 1; });
  card(x, bx, by, bw, bh, ramp(t, 0.4, 0.5)); type(x, "One count", bx + bw / 2, by + 88, { size: 56, weight: 800, align: "center", t, at: 0.5 }); type(x, "on the post", bx + bw / 2, by + 166, { size: 34, align: "center", ink: "--text-muted", t, at: 0.6 }); type(x, "The page won't tell you it happened", M, 800, { size: 42, weight: 700, t, at: hid }); type(x, "TikTok, About Spark Ads, updated June 2026", M, H - 172, { size: 24, ink: "--text-dim", t, at: 0.6 });
} });

const unsure = async ({ at }) => ({ flat: true, front(x, t) { const x0 = M, w = W - 2 * M, y = 470, k = 0.5 + 0.34 * Math.sin(t * 1.3) * Math.cos(t * 0.53 + 1), a = at("6.15"); type(x, "11.7M", M, 230, { size: 170, weight: 800, t, at: 0.05 }); x.fillStyle = C("--text"); x.beginPath(); x.roundRect(x0, y, w * k - 6, 130, [20, 0, 0, 20]); x.fill(); x.fillStyle = C("--border"); x.beginPath(); x.roundRect(x0 + w * k + 6, y, w * (1 - k) - 6, 130, [0, 20, 20, 0]); x.fill(); type(x, "?", x0 + w * k, y + 150, { size: 90, weight: 800, align: "center", ink: "--gold" }); type(x, "We don't know", M, 760, { size: 76, weight: 800, t, at: a }); type(x, "Not for that one, not for any of them", M, 854, { size: 38, ink: "--text-muted", t, at: at("6.15~not") }); } });

const six = async ({ g3, at, d }) => { const n = word3d("6", 0.3), k = 1.35 / n.size.y, lamp = beam(3.4); n.scale.setScalar(k); n.position.set(0, FLOOR + 0.71, 0); g3.add(n, lamp); return { before(t) { const p = ramp(t, 0.02, 0.5); n.rotation.set((1 - p) * -0.9, -0.22 + 0.2 * t / d, 0); lamp.aim(0, 0.6 * p, -0.5); drift(t, d, { z: 5.1, y: 0.2, look: [0, -0.15, 0] }); }, front(x, t) { type(x, "A number we'd trust", W / 2, 176, { size: 54, weight: 800, align: "center", t, at: 0.15 }); } }; };

// -- chapter 7 ------------------------------------------------------------------------------------------------------------------------------------

/** The cut he didn't make. */
const strip = async ({ at }) => ({ flat: true, front(x, t) {
  const keep = at("7.5~keeps"), cut = at("7.6~cut"), nice = at("7.6~nicer"), names = ["street", "street", "roof", "roof"], w = 380, h = 380, gap = 34, x0 = (W - (4 * w + 3 * gap)) / 2, lift = swing(t, cut - 0.1, 0.5) * (1 - swing(t, nice + 0.7, 0.6));
  names.forEach((n, i) => { const last = i === 3, px = x0 + i * (w + gap), py = 370 - (last ? 90 * lift : 0), p = ramp(t, 0.05 + i * 0.12, 0.4); x.globalAlpha = p; x.fillStyle = C("--border"); x.beginPath(); x.roundRect(px - 8, py - 8, w + 16, h + 16, 18); x.fill(); const img = pic(n).image; x.save(); x.beginPath(); x.roundRect(px, py, w, h, 12); x.clip(); x.drawImage(img, i === 1 ? 60 : 0, i === 1 ? 60 : 0, i === 1 ? 392 : 512, i === 1 ? 392 : 512, px, py, w, h); x.restore(); if (last) { const q = ramp(t, keep, 0.4); if (q > 0) { x.globalAlpha = q; x.strokeStyle = C("--gold"); x.lineWidth = 7; x.beginPath(); x.roundRect(px - 8, py - 8, w + 16, h + 16, 18); x.stroke(); } } x.globalAlpha = 1; });
  type(x, "He keeps it", M, 190, { size: 92, weight: 800, t, at: keep }); type(x, "The film stops there, in the grey", x0 + 3 * (w + gap) + w, 800, { size: 34, align: "right", ink: "--text-muted", t, at: at("7.5~stops") - 0.3 });
} });

/** What to take home, with a print for each. */
const tips = async ({ s, g3, at, d }) => { const list = s.tips.map(([c, a, b, n]) => ({ a: at(c), title: a, sub: b, o: photo(pic(n), 1.2) })); list.forEach(({ o }) => g3.add(o)); return { before(t) { const i = Math.max(0, list.findLastIndex((l) => t >= l.a)); list.forEach(({ o, a }, k) => { const p = ramp(t, a, 0.7); o.visible = k <= i && p > 0; o.position.set(1.4 - 0.1 * (i - k), mix(-2.6, -0.08, p) + 0.05 * (i - k), 0.2 - 0.22 * (i - k)); o.rotation.set(-0.03, -0.24, 0.05 - 0.09 * (i - k)); }); drift(t, d, { z: 5.2 }); }, front(x, t) { label(x, s.label, M, 190, { t, at: 0.1 }); list.forEach((l, i) => { const y = 270 + i * 196; type(x, l.title, M, y, { size: 58, weight: 800, max: 980, t, at: l.a }); type(x, l.sub, M, y + 78, { size: 34, ink: "--text-muted", max: 900, t, at: l.a + 0.2 }); }); } }; };

const lines = async ({ s, at }) => ({ flat: true, front(x, t) { label(x, s.label, M, 220, { t, at: 0.1 }); let y = 280; for (const [c, text, big, ink] of s.rows) { const a = at(c); y += type(x, text, M, y, { size: big || 60, weight: big > 50 || !big ? 800 : 500, ink: ink || (big && big < 50 ? "--text-muted" : "--text"), max: 1620, t, at: a }) + (big && big < 50 ? 22 : 30); } } });

const page = async ({ s, g3, at, d, clip }) => { const c = clip("episode"), scr = screen(c.tex, 2.6); scr.position.set(0.8, -0.1, 0); g3.add(scr); return { async before(t) { await c.set(t); scr.rotation.y = -0.22 + 0.08 * t / d; drift(t, d, { z: 5.0 }); }, back(x) { wash(c.img, 0.2); }, shade(x) { side(x, 0.9, 900); }, front(x, t) { words(s, at, { top: 340, max: 560 })(x, t); } }; };

const ending = (x, t) => { const a = 7.6, q = ramp(t, a, 1.2); x.globalAlpha = 0.72 * q; x.fillStyle = C("--bg"); x.fillRect(0, 0, W, H); x.globalAlpha = 1; type(x, "Shane Boyer", M, 300, { size: 104, weight: 800, t, at: a + 0.4 }); type(x, "asked his glasses for a sunset", M, 412, { size: 104, weight: 800, max: 1700, ink: "--gold", t, at: a + 0.6 }); type(x, "The transcript and every source: dgtlinfluence.com", M, 580, { size: 42, weight: 700, t, at: a + 1.4 }); type(x, "Shane Boyer is on DGTL Influence's roster, not exclusively. He and the brands were not interviewed. The brand film scenes are drawn, not shown.", M, 680, { size: 30, ink: "--text-muted", max: 1300, t, at: a + 2.0 }); type(x, "Pictures and the Niagara film: @shaneboyerr", M, 800, { size: 30, ink: "--text-muted", t, at: a + 2.3 }); };

// -- the board ------------------------------------------------------------------------------------------------------------------------------------

/** Each shot starts with clear air, and a scene drawn from a labelled film says whose ad it was. */
const ready = (s) => ({ ...s, async make(k) { k.g3.parent.parent.fog = null; const L = await (s.make || TYPES[s.type])(k); if (!s.tag) return L; const front = L.front; return { ...L, front(x, t, d, T) { if (front) front(x, t, d, T); type(x, s.tag, M, H - 128, { size: 24, ink: "--text-muted", t, at: s.tagAt ? k.at(s.tagAt) : 0.4 }); } }; } });

export default (job) => [
  // 1. Fifteen more minutes
  { at: 0, name: "rain", make: street({ stop: "1.1~so" }), label: "New York", title: "August 2025", textAt: "1.1", tag: PAID.meta25, tagAt: "1.1" },
  { at: "1.1~wearing", name: "glasses in the rain", make: street({ glasses: true }), title: "A camera and an assistant, in the frames", size: 64, textAt: "1.1~camera", lines: [["1.1~asks", "He asks how long this will last"]], tag: PAID.meta25 },
  { at: "1.3", name: "fifteen", make: fifteen },
  { at: "1.3~roof-0.5", name: "the roof", make: roof({ arcAt: "1.3~asks", x: [-0.6, 0.1] }), lines: [["1.3~asks", "He asks them for one more thing", "--text"]], tag: PAID.meta25 },
  { at: "1.3>+0.2", name: "title", card: true, make: roof({ x: [-0.1, 0.5], start: 0.0, z: 5.6, hope: [["1.3>+2.4", 0.34]], front: TITLE }), title: " " },
  { at: "1.4", name: "two AI voices", make: voices(job) },
  { at: "1.4~today", name: "Shane Boyer", make: picture("frame-newyork"), title: "Shane Boyer", size: 112, textAt: "1.4~shane", source: "Picture: @shaneboyerr" },
  { at: "1.4~polaroid-0.15", name: "who paid", make: payers },
  { at: "1.5", name: "keep hold of the roof", make: roof({ x: [0.5, -0.2], z: 5.0 }), title: "Keep hold of that roof", max: 470, lines: [["1.7~grey", "The film ends here, in the grey"]], tag: PAID.meta25, tagAt: "1.7~labelled" },
  { at: "1.8", name: "not the shot", make: finder },
  { at: "1.9~but", name: "13 films", make: slabs("watched"), title: "13 brand and camera films", sub: "All we could open on his TikTok, December 27, 2026" },
  { at: "1.10", name: "the other actor", make: actor },
  // 2. The board
  { at: "1.11>+0.25", name: "chapter 2", card: true, make: deckShot({ pass: true, big: true }), title: "The board" },
  { at: "2.1~that's", name: "2019", make: number("2019", { cue: "2.1~famous" }), label: "Skateboarding, with his friends", title: "His TikTok starts in September", source: "Famous Birthdays, read December 27, 2026" },
  { at: "2.2", name: "skate clips", make: picture("frame-skate-subways"), title: "Skate clips, and a skit", lines: [["2.3~comedy", "One of his most viewed: getting caught spray-painting a wall"]], source: "Famous Birthdays. Picture: @shaneboyerr" },
  { at: "2.4", name: "a board and a wall", make: wall({ to: 0.62 }), title: "A board and a wall" },
  { at: "2.5", name: "followers and likes", make: twoFigures },
  { at: "2.6", name: "a good wall", make: wall({ from: 0.62, to: 0.99 }), title: "It's a good wall" },
  { at: "2.7", name: "the board never leaves", make: deckShot({ gold: true }), title: "The board never leaves", max: 540, lines: [["2.7~canada", "Canada Goose, March 2025"], ["2.7~several", "Several Ray-Ban Meta films"], ["2.7~marriott", "Marriott card, December 2026"]], source: "All paid partnerships" },
  { at: "2.8", name: "card ramp", make: ramped, title: "He took his skateboard to American Express", size: 60 },
  { at: "2.9~what", name: "what changed", make: picture("photo-slowmo", { x: 0.95 }), title: "What changed is the job", max: 640, lines: [["2.9~company", "Props runs creator campaigns for brands. This is what it says about him"]], source: "Picture: @shaneboyerr" },
  { at: "2.9~comes-0.3", name: "the job", make: jobs, label: "What changed is the job", title: "One person, three jobs", cards: [["2.9~idea", "The idea"], ["2.9~directs", "Directing it"], ["2.9~edits", "Editing it"]], last: ["2.9~team", "With a bigger team, or as a crew of one"], source: "Props, his creator profile. It is a company that runs creator campaigns, and this is its sales page. Read December 27, 2026" },
  { at: "2.10", name: "the films back it up", make: picture("frame-goodmorning"), title: "It's a sales page", lines: [["2.11~films", "But the films back it up", "--text"], ["2.11~most", "Most of the time he's in the picture, and he made the picture"]], source: "Picture: @shaneboyerr" },
  { at: "2.12", name: "who's holding it", make: onTripod(), title: "Then who's holding the camera?", size: 68 },
  // 3. Self timer
  { at: "2.12>+0.2", name: "chapter 3", make: trestle({ timer: "3.1~self" }), label: "The Pacific Northwest", textAt: "3.1", tag: PAID.polaroid, tagAt: "3.1" },
  { at: "3.1>+0.12", name: "the camera goes off", make: shutter },
  { at: "3.3", name: "prints", make: covers, places: [["3.3", "trestle"], ["3.3~waterfall", "falls"], ["3.3~truck|3.3~old", "truck"], ["3.3~forest", "forest"], ["3.3~print", "trestle"]], label: "November 2024", title: "35 seconds, with a Polaroid", size: 60, max: 480, lines: [["3.3~print", "The print keeps covering the place it came from"]], tag: PAID.polaroid },
  { at: "3.5", name: "the prompt", make: beats([["3.5~catch", "Catch real life,"], ["3.5~with", "with a Polaroid and a phone."]], { note: ["3.5~wide", "What Polaroid asked a group of creators to do in 2024"], size: 104 }) },
  { at: "3.5~banknotes-0.3", name: "three creators", make: prompts, label: "What they made", title: "Three creators, three problems", cards: [["3.5~nerves", "The nerves of stopping a stranger for a portrait"], ["3.5~showing", "Showing your art to the public"], ["3.7", "The weather, and how it gets between you and the perfect shot", true]], source: "Banknotes, published by Hashtag Paid, July 10, 2024" },
  { at: "3.8", name: "a forecast", make: beats([["3.8", "Everybody else has a fear."], ["3.8~he", "He has a forecast.", "--gold"]], { rain: "3.8~he", size: 112 }) },
  { at: "3.9", name: "barometer", make: barometer },
  { at: "3.11~welcoming-0.4", name: "Forks", make: signpost, title: "Forks, Washington", max: 600, size: 66, lines: [["3.11~calls", "It calls itself the rainiest city in the lower 48"]], tag: PAID.polaroid },
  { at: "3.13", name: "117 inches", make: inches },
  { at: "3.14", name: "its picture", make: signpost, title: "He found out where the rain lives", size: 64, lines: [["3.14~took", "And he took its picture", "--text"], ["3.15~haven't", "We haven't seen anybody say why"]] },
  // 4. Thirteen seconds
  { at: "3.15>+0.25", name: "chapter 4", make: thirteen, label: "Canada Goose, March 2025", title: "Defy the elements", tag: PAID.goose, tagAt: "4.1~canada" },
  { at: "4.2", name: "downhill", make: downhill, count: ["4.4", "1"], tag: PAID.goose },
  { at: "4.4>+0.05", name: "the plane", make: jet, count: ["4.6", "2"], title: "Right over his head", size: 64, textAt: "4.5~right", tag: PAID.goose },
  { at: "4.6>+0.05", name: "the stream", make: stream, count: ["4.8", "3"], dip: "4.7~hands", lines: [["4.7~hands", "He puts his hands in it", "--text"]], tag: PAID.goose },
  { at: "4.8>+0.05", name: "the footbridge", make: footbridge, tag: PAID.goose },
  { at: "4.9~rooftop-0.45", name: "a rooftop at dusk", make: roof({ dusk: true, arcAt: false, seed: 4, x: [0.3, -0.3] }), tag: PAID.goose },
  { at: "4.10", name: "nothing", make: nothing },
  { at: "4.13", name: "something to do", make: stream, dip: "4.13~stream", title: "Give it something to do", size: 68, textAt: "4.14", lines: [["4.14~nobody", "Then nobody has to stand there and describe it"]], tag: PAID.goose },
  { at: "4.15", name: "three lenses", make: lenses, label: "Samsung, May 2026", title: "A silent movie", textAt: "4.15~samsung", lines: [["4.15~title", "Title cards and all, on a roof by the Manhattan Bridge"], ["4.15~every", "Every lens gets one shot", "--text"]], tag: PAID.samsung },
  { at: "4.16", name: "always a roof", make: roof({ x: [-0.2, 0.2] }), title: "There's always a roof", size: 72 },
  // 5. Shedding its skin
  { at: "4.16>+0.2", name: "chapter 5", make: room(), label: "An old house", title: "Shedding its skin", textAt: "5.1", size: 84, lines: [["5.1~looks|5.1~he", "That's what he says it looks like"]], tag: PAID.house, tagAt: "5.1" },
  { at: "5.3", name: "how he works", make: steps, label: "Ray-Ban Meta, June 2026", title: "He doesn't start filming", steps: [["5.3~found", "He finds the house", "Weeks before"], ["5.3~pictures", "Takes pictures", "For reference"], ["5.3~goes|5.3~away", "Goes away again", ""], ["5.5~clothes", "Finds the clothes", "To go with the rooms"]], tag: PAID.house },
  { at: "5.6", name: "matching the paint", make: swatches },
  { at: "5.7", name: "back with a tripod", make: room({ cx: 0.2, peel: 0.53, prop: () => { const t = tripod((() => { const c = instant(pic("window")); c.scale.setScalar(0.42); c.print(0); c.flash(0); return c; })()); t.position.set(1.1, 0.02, 0.2); t.rotation.y = 0.5; return t; } }), title: "Then he comes back", size: 72, textAt: "5.7", lines: [["5.7~tripod", "With a tripod"]], tag: PAID.house },
  { at: "5.7~somewhere", name: "lead paint", make: askGlasses, title: "When was lead paint banned?", size: 68, textAt: "5.7~lead", lines: [["5.7~asks", "He stops in the middle to ask his glasses"], ["5.8~very|5.8", "In that house, a very good question"]], tag: PAID.house },
  { at: "5.9", name: "1978", make: number("1978"), title: "They tell him" },
  { at: "5.10", name: "window light", make: room({ sun: "5.11~light", cx: 0.35, peel: 0.55 }), title: "He's still in there", size: 72, lines: [["5.11~wants", "He wants a picture of that, too"], ["5.12~weather", "Finally. Weather he can use", "--text"]], tag: PAID.house },
  // 6. Nineteen seconds
  { at: "5.12>+0.2", name: "chapter 6", make: slabs("scan"), title: "Nineteen seconds", sub: "", card: true },
  { at: "6.1", name: "is anybody watching", make: beats([["6.1~rain", "Rain,"], ["6.1~fog", "fog"], ["6.1~lead", "and lead paint."]], { rain: "6.1~rain", size: 118, note: ["6.1~anybody", "Is anybody watching these?"] }) },
  { at: "6.2~polaroid", name: "11.7 million", make: column, label: READ, title: "The one on the trestle", size: 54, tag: PAID.polaroid },
  { at: "6.6", name: "views, then likes", make: flip },
  { at: "6.9>+0.2", name: "Niagara", make: niagara(2.2) },
  { at: "6.11", name: "mist", make: niagara(6.4, { x: 0.84, w: 2.6 }), title: "The mist stays in", size: 68, textAt: "6.11~mist|6.11~leaves", lines: [["6.11~ruins", "The kind that ruins a photograph"]] },
  { at: "6.11~rainbow-0.5", name: "the rainbow", make: niagara(15.0, { w: 3.15, speed: 0.55, hold: 8 }) },
  { at: "6.13", name: "careful", make: inflow },
  { at: "6.14", name: "we don't know", make: unsure },
  { at: "6.16", name: "a number to trust", make: beats([["6.16", "Then give me a number"], ["6.16~trust|6.16~you'd", "you'd trust."]], { size: 112 }) },
  { at: "6.17", name: "six", make: six },
  { at: "6.19", name: "ten of 13", make: slabs("ten") },
  { at: "6.20", name: "another one", make: slabs("six") },
  { at: "6.21~waterfall", name: "no label", make: niagara(9.2, { x: 0.84, w: 2.6 }), title: "Liked the most", size: 72, textAt: "6.22~liked", lines: [["6.22~without", "And it's one without a label"]] },
  // 7. Back on the roof
  { at: "6.22>+0.2", name: "chapter 7", make: roof({ x: [-0.7, 0.4], z: 5.5 }), title: "Back on the roof", size: 104, max: 500, textAt: "6.22>+0.7", tag: PAID.meta25, tagAt: "7.1" },
  { at: "7.1~says", name: "the question", make: roof({ x: [0.4, 0.1], z: 5.1, start: 0, hope: [["7.1~sunset", 0.62]], arcAt: "7.1~says", front(x, t, at) { type(x, "“What are the chances", M, 360, { size: 80, weight: 800, t, at: at("7.1~what") }); type(x, "of a sunset?”", M, 448, { size: 80, weight: 800, t, at: at("7.1~chances") + 0.2 }); } }), title: " ", tag: PAID.meta25 },
  { at: "7.2>+0.15", name: "not good", make: roof({ x: [0.1, -0.3], z: 5.1, start: 0.62, hope: [["7.3", 0]], storm: "7.3", bolts: ["7.2>+0.6", "7.3~thunderstorms", "7.3~hour|7.3~about"] }), title: "Not good", size: 104, textAt: "7.3", lines: [["7.3~thunderstorms", "Thunderstorms, at about that hour"]], tag: PAID.meta25 },
  { at: "7.4", name: "turned down", make: askGlasses, title: "Turned down by a pair of glasses", size: 72, lines: [["7.4~ad", "In the ad for the glasses"]], tag: PAID.meta25 },
  { at: "7.5", name: "he keeps it", make: strip },
  { at: "7.7", name: "leave it in", make: beats([["7.7~leave", "Leave the"], ["7.7~problem", "problem in.", "--gold"]], { rain: "7.7", size: 150, note: ["7.7~view|7.7", "DGTL's view, not reporting"] }) },
  { at: "7.8", name: "take home", make: tips, label: "What else to take home. DGTL's view", tips: [["7.9~look", "Look first, then come back", "He had that house weeks ahead", "window"], ["7.9~product", "Give the product a job", "A self timer, or a question it has to answer", "trestle"], ["7.9~put", "Put the likes beside the views", "And ask if the post ran as an ad", "falls"]] },
  { at: "7.10", name: "what we didn't get", make: lines, label: "What we didn't get", rows: [["7.11", "Him."], ["7.11~interview", "We didn't interview him, or any of the brands"], ["7.11~films", "This comes from the films, and from what's public", 40], ["7.11~two", "Two older Polaroid posts aren't public any more, so they're not in it", 40]] },
  { at: "7.12", name: "the tie", make: lines, label: "And there's a tie", rows: [["7.13~roster-0.6", "He's on DGTL Influence's roster"], ["7.13~puts", "So DGTL, which makes this show, puts him forward to brands", 40], ["7.13~exclusively-0.4", "Not exclusively", 40], ["7.13~journal", "And the Journal has profiled him before", 40]] },
  { at: "7.14", name: "the page", make: page, label: "The transcript and every source", title: "dgtlinfluence.com", size: 58, textAt: "7.14~transcript" },
  { at: "7.14>+0.2", name: "one more film", make: bowl({ lights: [["7.15", 0.3, 6]], cam: [-1.0, 1.2, 6.0, -0.2, 1.05, 5.5] }), label: "December 30, 2025", title: "Coming home", size: 96, textAt: "7.15~december", tag: PAID.home, tagAt: "7.15" },
  { at: "7.17", name: "the bowl", make: bowl({ lights0: 0.3, lights: [["7.17~high", 0.5, 3]], cam: [0.5, 1.5, 4.6, 0.1, 1.2, 5.0], aim: -0.35, gold: false }), lines: [["7.17~bowl", "A concrete bowl, covered in graffiti", "--text"], ["7.17~friends", "A few friends and a skateboard"]], tag: PAID.home },
  { at: "7.17~last", name: "four people", make: bowl({ people: true, lights0: 0.5, lights: [["7.17~lights", 1, 3]], sun0: 0.0, sun: [["7.17~behind", 0.7, 3.2]], hope0: 0, hope: [["7.17~behind", 1.05, 3.4]], cam: [0.35, 0.95, 5.0, 0.0, 1.0, 5.5] }), lines: [["7.17~four", "Four people, tiny against the view", "--text"]], tag: PAID.home },
  { at: "7.17>+0.1", name: "that's the sunset", make: bowl({ people: true, lights0: 1, sun0: 0.7, sun: [[0.2, 1, 2.6]], hope0: 1.05, cam: [0.0, 1.0, 5.5, -0.15, 1.06, 5.9] }), tag: PAID.home },
  { at: "7.20", name: "what did the glasses say", make: bowl({ people: true, glasses: true, lights0: 1, sun0: 1, hope0: 1.05, cam: [0.45, 0.8, 5.2, 0.3, 0.78, 5.0], aim: 0.36 }), tag: PAID.home },
  { at: "7.21", name: "nobody asked them", card: true, make: bowl({ people: true, lights0: 1, sun0: 1, sun: [[4, 0.7, 14]], hope0: 1.05, cam: [-0.15, 1.06, 5.9, -0.3, 1.2, 6.7], front: ending }) },
].map(ready);
