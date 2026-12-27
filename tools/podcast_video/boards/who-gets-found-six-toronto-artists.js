/* "Who gets found?" Every fact on screen is in the episode's articles. The artists' photos and pages are shown as they
   are: cropped by a frame, never redrawn. */
import { C, FLOOR, H, M, THREE, TAU, W, beam, block, canvasTexture, card, cd, clamp, clip as _c, color, copy, drift, ease, eye, face, glow, group, label, mats, mesh, mix, object,
  plate, ramp, rule, screen, smooth, still, swing, tube, type, wash, word3d } from "../stage.js";

const A = (slug, file) => `/journal/articles/${slug}/media/${file}`;
const G = "grayski-lil-grayski-grayils-mixtape", Y = "aerys-yhn-drexz-until-forever", S = "swavy-mississauga-rapper-independent", F = "freem-live-autotune-rockwood-ontario", P = "paper-skies-greyscale-78-98-fm", D = "dom-vallie-been-himma-late-curfew";
const ART = { dom: ["Dom Vallie", A(D, "see-you-when-i-see-you-cover.jpg")], swavy: ["Swavy", "/media/clips/swavy_home/0120.jpg", [40, 70, 800]], grayski: ["Grayski", A(G, "grayils-cover.jpg")],
  aerys: ["aerys", A(Y, "until-forever-cover.jpg")], freem: ["Freem", A(F, "freem-studio.jpg")], paper: ["Paper Skies", A(P, "greyscale-cover.jpg")] };
const ALL = Object.keys(ART), TEST = "One question each, December 27, 2026. Claude's web search, US results.";

/** A square crop for a disc: the middle of the picture, or the part given as [x, y, side]. Nobody's face goes under the hole. */
const square = new Map();
async function art(id) {
  if (!square.has(id)) square.set(id, (async () => { const { img } = await still(ART[id][1]), m = Math.min(img.width, img.height), [x0, y0, k] = ART[id][2] || [(img.width - m) / 2, (img.height - m) / 2, m]; return canvasTexture(768, 768, (x) => x.drawImage(img, x0, y0, k, k, 0, 0, 768, 768)).tex; })());
  return square.get(id);
}
const project = (o, up = 0) => { const v = new THREE.Vector3(o.position.x, o.position.y + up, o.position.z).project(eye); return [(v.x + 1) * W / 2, (1 - v.y) * H / 2]; };

/** Discs standing in a row under the searchlight. on: { id: [cue, caption] } lights one; beamPath: [[cue, x, power], ...]. */
function discs({ ids = ALL, r = 0.36, gap = 0.78, on = {}, off = {}, path = [], start = 0, title, cap, source, z = 5.75, names = true, y = 0.16 }) {
  return async ({ g3, at, d }) => {
    const row = await Promise.all(ids.map(async (id, i) => { const o = cd(await art(id), r); o.position.set((i - (ids.length - 1) / 2) * gap, FLOOR + r + 0.02, 0); g3.add(o); return { id, o, at: on[id] ? at(on[id][0]) : off[id] ? at(off[id][0]) : 99 }; }));
    const lamp = beam(3.0); g3.add(lamp);
    const way = path.map(([c, x, p = 1]) => [typeof c === "number" ? c : at(c), typeof x === "string" ? row.find((k) => k.id === x).o.position.x : x, p]);
    return {
      before(t) {
        let x = start, p = way.length ? 0 : 0.8;
        for (let i = 0; i < way.length; i++) { const [c, to, pw] = way[i], q = swing(t, c, i ? 0.8 : 0.5); x = mix(i ? x : to, to, q); p = mix(p, pw, q); }
        lamp.aim(x, p);
        row.forEach(({ id, o, at: c }, i) => { const near = clamp(1 - Math.abs(o.position.x - x) / 0.6) * p; o.lit(on[id] ? Math.max(ramp(t, c, 0.7), near * 0.5) : near * 0.16); o.rotation.y = -0.34 + 0.1 * Math.sin(t * 0.6 + i); o.face.rotation.z = 0.12 * Math.sin(t * 0.7 + i); });
        drift(t, d, { y, z, look: [0, -0.3, 0], slide: 0.3 });
      },
      front(x, t) {
        if (title) type(x, title, W / 2, 190, { size: 76, weight: 800, align: "center", max: 1500, t, at: 0.1 });
        if (cap) type(x, cap, W / 2, title ? 290 : 200, { size: 36, ink: "--text-muted", align: "center", max: 1300, t, at: 0.3 });
        for (const { id, o, at: c } of row) {
          const [px, py] = project(o, -r - 0.1), hit = on[id] || off[id];
          if (names) type(x, ART[id][0], px, py + 26, { size: 30, weight: 700, align: "center", ink: on[id] && t >= c ? "--text" : "--text-dim", t, at: 0.15 });
          if (hit && hit[1]) type(x, hit[1], px, py + 68, { size: 24, align: "center", ink: "--text-muted", max: 270, t, at: c, line: 1.25 });
        }
        if (source) type(x, source, W / 2, 158, { size: 24, ink: "--text-dim", align: "center", t, at: 0.5 });
      },
    };
  };
}

/** A chapter opening: one disc, large, and the scene's name. */
const chapter = (id, title, sub) => async ({ g3, d }) => {
  const o = cd(await art(id), 0.95); o.position.set(1.15, FLOOR + 0.97, 0); g3.add(o); const lamp = beam(3.0); g3.add(lamp);
  return { before(t) { o.lit(ramp(t, 0.15, 1.2)); o.rotation.y = -0.55 + 0.12 * t / d; o.face.rotation.z = -0.1 + 0.1 * t / d; lamp.aim(1.15, ramp(t, 0, 1) * 0.8, -0.25); drift(t, d, { z: 5.3, slide: 0.4 }); },
    front(x, t) { type(x, title, M, 400, { size: 116, weight: 800, max: 900, t, at: 0.15 }); if (sub) type(x, sub, M, 560, { size: 36, ink: "--text-muted", max: 760, t, at: 0.5 }); } };
};

// -- made for this story -----------------------------------------------------------------------------------------------

function walkie() {
  const holes = group(...Array.from({ length: 30 }, (_, i) => mesh(new THREE.CircleGeometry(0.022, 16), mats.pitch, -0.15 + (i % 6) * 0.06, -0.16 - Math.floor(i / 6) * 0.06, 0.152)));
  const led = mesh(new THREE.SphereGeometry(0.03, 24, 16), glow("--gold"), 0.17, 0.42, 0.14), face2 = canvasTexture(256, 128, (x) => { x.fillStyle = C("--surface-2"); x.fillRect(0, 0, 256, 128); x.fillStyle = C("--text-muted"); x.font = face(64, 700); x.textAlign = "center"; x.fillText("CH 1", 128, 86); });
  const g = group(block(0.62, 1.06, 0.28, mats.ink, 0.1), block(0.5, 0.42, 0.03, mats.coal, 0.05, 0, -0.28, 0.135), holes, mesh(new THREE.PlaneGeometry(0.4, 0.2), new THREE.MeshBasicMaterial({ map: face2.tex, toneMapped: false }), -0.02, 0.2, 0.144),
    tube(0.045, 0.72, mats.pitch, -0.2, 0.86, 0, 0.032), tube(0.06, 0.1, mats.steel, 0.02, 0.57), tube(0.06, 0.1, mats.steel, 0.2, 0.57), block(0.07, 0.3, 0.16, mats.steel, 0.03, -0.33, 0.12), led);
  return Object.assign(g, { led });
}
const radio = (marks) => async ({ s, g3, at, d }) => {
  const w = walkie(); w.scale.setScalar(1.12); w.position.set(1.0, FLOOR + 0.6, 0); g3.add(w);
  const hoops = [0, 1, 2].map(() => { const h = mesh(new THREE.TorusGeometry(1, 0.006, 12, 120), glow("--gold", 0.99), 1.0, FLOOR + 1.1, 0.1); h.material = h.material.clone(); h.material.transparent = true; g3.add(h); return h; });
  const calls = marks.map((c) => (typeof c === "number" ? c : at(c)));
  return { before(t) {
      const c = [...calls].reverse().find((k) => t >= k), since = c === undefined ? 99 : t - c;
      w.led.material.color.copy(color("--gold")).multiplyScalar(since < 1.6 ? 0.55 + 0.45 * Math.cos(t * 22) ** 2 : 0.1);
      w.rotation.set(0, -0.42 + 0.1 * Math.sin(t * 0.4), since < 0.9 ? 0.012 * Math.sin(t * 70) * (1 - since) : 0);
      hoops.forEach((h, i) => { const p = clamp((since - i * 0.22) / 1.5); h.visible = p > 0 && p < 1; h.scale.setScalar(0.25 + p * 1.2); h.material.opacity = (1 - p) * 0.7; });
      drift(t, d, { z: 5.2, slide: 0.5, push: 0.7 }); },
    shade(x) { const q = x.createRadialGradient(1300, 560, 200, 1300, 560, 1100); q.addColorStop(0, C("--bg", 0)); q.addColorStop(1, C("--bg", 0.75)); x.fillStyle = q; x.fillRect(0, 0, W, H); },
    front(x, t) { copy(x, s, at, t, { px: M, max: 800, top: s.top || 400 }); } };
};

/** The driveway: a tarp, a wooden frame, a hose of water and his dad's lights. */
const driveway = async ({ s, g3, at, d, deck }) => {
  const fill = at("2.3~fills"), on = at("2.5"), base = FLOOR + 0.02, wood = mats.bone.clone(); wood.color = color("--gold-tan").lerp(color("--border"), 0.55).multiplyScalar(0.5); wood.roughness = 0.95; wood.metalness = 0; wood.envMapIntensity = 0.35;
  const beamX = (len, x, z, turn) => { const b = block(len, 0.1, 0.09, wood, 0.02, x, base + 0.05, z); b.rotation.y = turn; return b; };
  const planks = [beamX(3.3, 0, 0.8, 0), beamX(3.3, 0, -1.0, 0), beamX(1.8, -1.62, -0.1, Math.PI / 2), beamX(1.8, 1.62, -0.1, Math.PI / 2)]; g3.add(...planks);
  const u = { t: { value: 0 }, up: { value: 0 }, lamp: { value: 0 }, dark: { value: color("--surface-2") }, tint: { value: color("--info") }, warm: { value: color("--gold") }, pale: { value: color("--text") } };
  const water = mesh(new THREE.PlaneGeometry(3.2, 1.72, 1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms: u, vertexShader: "varying vec3 p; void main(){ vec4 w = modelMatrix*vec4(position,1.); p = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }",
    fragmentShader: `varying vec3 p; uniform float t, up, lamp; uniform vec3 dark, tint, warm, pale;
      vec2 slope(vec2 q){ vec2 s = vec2(0.); float f = 5., a = .055; for (int i = 0; i < 5; i++) { float k = float(i); vec2 dir = vec2(cos(k*2.4+.6), sin(k*2.4+.6)); s += dir*a*cos(dot(q,dir)*f + t*(1.1+k*.35)); f *= 1.55; a *= .72; } return s; }
      void main(){ vec2 s = slope(p.xz)*up; vec3 n = normalize(vec3(-s.x, 1., -s.y)), v = normalize(cameraPosition-p), r = reflect(-v, n);
        vec3 c = mix(dark*.5, mix(dark*.35, tint, .07), up); float fres = pow(1.-max(dot(n,v),0.), 4.); c += tint*fres*.10*up;
        vec3 a = normalize(vec3(-1.28,-.2,-1.45)-p), b = normalize(vec3(1.28,-.2,-1.45)-p);
        c += lamp*(warm*pow(max(dot(r,a),0.), mix(12.,90.,up))*1.6 + pale*pow(max(dot(r,b),0.), mix(12.,90.,up))*1.5) * mix(.15,1.,up);
        gl_FragColor = vec4(pow(c, vec3(1./2.2)), 1.); }` }), 0, base + 0.03, -0.1); g3.add(water);
  const stand = (x, name) => { const head = mesh(new THREE.CircleGeometry(0.17, 48), glow(name), 0, 0, 0.09), h = group(tube(0.19, 0.16, mats.ink).rotateX(Math.PI / 2), head); h.position.set(x, -0.2, -1.45); h.lookAt(0, -1.2, 0.4); g3.add(h, tube(0.018, 0.8, mats.steel, x, FLOOR + 0.4, -1.5)); return head.material; };
  const l = [stand(-1.28, "--gold"), stand(1.28, "--text")], full = l.map((m) => m.color.clone());
  return { before(t) { u.t.value = t; u.up.value = smooth((t - fill) / 3); const p = ramp(t, on, 0.35); u.lamp.value = 0.12 + p; l.forEach((m, i) => m.color.copy(full[i]).multiplyScalar(0.06 + 0.94 * p)); deck.pool.value = 0.35 + 0.4 * p;
      planks.forEach((b, i) => { const q = ramp(t, at("2.3~wood") + i * 0.16, 0.4); b.visible = q > 0; b.position.y = base + 0.05 + (1 - q) * 0.5; }); const k = t / d; eye.position.set(-0.9 + 1.8 * k, 0.7 - 0.2 * k, 5.2 - 0.5 * k); eye.lookAt(0, -0.36, -0.2); },
    front(x, t) { copy(x, s, at, t, { px: M, max: 700, top: 210 }); type(x, "$16", W - M, 190, { size: 190, weight: 800, ink: "--gold", align: "right", t, at: at("2.3~$16") }); type(x, "for the tarp", W - M, 392, { size: 36, ink: "--text-muted", align: "right", t, at: at("2.3~$16") + 0.2 }); } };
};

/** A sung line snapping to the nearest notes. */
const pitch = async ({ s, at, d }) => {
  const raw = (u) => 0.5 + 0.23 * Math.sin(u * 5.1) + 0.12 * Math.sin(u * 11.7 + 1) + 0.035 * Math.sin(u * 47) + 0.03 * Math.sin(u * 83), steps = 9;
  return { flat: true, front(x, t) {
    const x0 = M, x1 = W - M, y0 = 420, y1 = 850, snap = ramp(t, at("2.7~already"), 0.9), head = clamp(t / 4.2);
    copy(x, s, at, t, { px: M, max: 1600, top: 170 });
    for (let i = 0; i <= steps; i++) rule(x, x0, y1 - (i / steps) * (y1 - y0), x1 - x0, 0.7);
    const trace = (f, ink, width, a) => { x.globalAlpha = a; x.strokeStyle = C(ink); x.lineWidth = width; x.lineJoin = "round"; x.lineCap = "round"; x.beginPath(); for (let i = 0; i <= 700 * head; i++) { const u = i / 700, y = y1 - f(u * 3 + t * 0.12) * (y1 - y0); i ? x.lineTo(x0 + u * (x1 - x0), y) : x.moveTo(x0, y); } x.stroke(); x.globalAlpha = 1; };
    trace(raw, "--text-dim", 4, 0.75);
    if (snap > 0) trace((u) => mix(raw(u), Math.round((0.5 + 0.23 * Math.sin(u * 5.1) + 0.12 * Math.sin(u * 11.7 + 1)) * steps) / steps, snap), "--gold", 9, snap);
    type(x, "What he sings", x0, 880, { size: 26, weight: 700, ink: "--text-dim", t, at: 0.6 }); type(x, "What the room hears", x1, 880, { size: 26, weight: 700, ink: "--gold", align: "right", t, at: at("2.7~already") });
  } };
};

const views = async ({ g3, s, at, d }) => {
  const rows = [["2.9~87", 87336, "The lesson", "87,336", mats.gold], ["2.9~next", 1500, "His next most watched, a song", "about 1,500", mats.steel]], hit = rows.map((r) => at(r[0]));
  const bars = rows.map(([, v, , , m], i) => { const b = mesh(new THREE.BoxGeometry(0.62, 1, 0.62).translate(0, 0.5, 0), m, i ? 1.3 : 0.3, FLOOR + 0.005, 0); b.high = Math.max(0.028, 1.5 * v / 87336); g3.add(b); return b; });
  return { before(t) { bars.forEach((b, i) => { const p = ramp(t, hit[i], 1.2); b.visible = p > 0; b.scale.y = Math.max(0.001, b.high * p); }); drift(t, d, { y: 0.35, z: 5.7, look: [0.1, -0.2, 0], slide: 0.15 }); },
    front(x, t) { copy(x, s, at, t, { px: M, max: 560, top: 250 }); rows.forEach(([, , name, n], i) => { const [px, py] = project({ position: new THREE.Vector3(bars[i].position.x, FLOOR + bars[i].high * ramp(t, hit[i], 1.2), 0.3) }); type(x, n, px, py - 78, { size: 54, weight: 800, align: "center", t, at: hit[i] + 0.2 }); const [qx, qy] = project({ position: new THREE.Vector3(bars[i].position.x, FLOOR, 0.35) }); type(x, name, qx, qy + 16, { size: 26, ink: "--text-muted", align: "center", max: 270, line: 1.2, t, at: hit[i] + 0.3 }); }); } };
};

/** Gray + broski. */
const naming = async ({ at }) => ({ flat: true, front(x, t) {
  const big = 230, y = 430, lil = at("3.1~lil"), taken = at("3.1~somebody"), bro = at("3.1~broski"), move = at("3.3~sticks"), done = at("3.4"), x0 = 300;
  const w = (s) => { x.font = face(big, 800); x.letterSpacing = `${-0.025 * big}px`; const k = x.measureText(s).width; x.letterSpacing = "0px"; return k; };
  label(x, "Finding a name", M, 200, { t, at: 0.1 });
  const wl = w("Lil "), wg = w("Gray"), wb = w("bro"), p = swing(t, move, 0.9), lift = ramp(t, done, 0.6);
  type(x, "Lil ", x0, y, { size: big, weight: 800, ink: "--text", t, at: lil, track: -0.025 }); type(x, "Gray", x0 + wl, y, { size: big, weight: 800, ink: "--text", t, at: at("3.1~gray"), track: -0.025 });
  const q = ramp(t, taken, 0.5) * (1 - ramp(t, bro + 1.2, 0.5)); if (q > 0) { x.fillStyle = C("--text-dim"); x.fillRect(x0, y + big * 0.45, (wl + wg) * q, 10); type(x, "taken", x0 + wl + wg + 40, y + 120, { size: 54, weight: 700, ink: "--text-dim", a: q, t, at: taken + 0.2 }); }
  if (t > bro) { const bx = x0 + wl, by = y + 270, a = 1 - ramp(t, move, 0.5) * 0.82; type(x, "bro", bx, by, { size: big, weight: 800, ink: "--text-dim", a, t, at: bro, track: -0.025 });
    type(x, "ski", mix(bx + wb, x0 + wl + wg, p), mix(by, y, p) - Math.sin(p * Math.PI) * 60, { size: big, weight: 800, ink: "--gold", t, at: bro, track: -0.025 }); type(x, "from a friend, by text", bx + wb + w("ski") + 46, by + 122, { size: 36, ink: "--text-muted", a: 1 - ramp(t, move, 0.5), t, at: bro + 0.3 }); }
} });

/** Drop the Lil, keep the songs. */
const dropped = async ({ at }) => ({ flat: true, front(x, t) {
  const fall = at("3.7~lil"), big = 230, a = 1 - ramp(t, fall + 0.25, 0.8), y = 250, tr = at("3.7~mixtape"), nine = at("3.7~nine");
  x.font = face(big, 800); x.letterSpacing = `${-0.025 * big}px`; const wl = x.measureText("Lil ").width; x.letterSpacing = "0px";
  const slide = swing(t, fall + 0.5, 0.8); if (a > 0) type(x, "Lil ", M, y + ramp(t, fall + 0.1, 0.9) * 260, { size: big, weight: 800, ink: "--text-dim", a, track: -0.025 }); type(x, "Grayski", M + wl * (1 - slide), y, { size: big, weight: 800, track: -0.025 });
  type(x, "GRA(Y)ILS, November 2026. Eleven songs.", M, 560, { size: 40, weight: 700, ink: "--text-muted", t, at: tr });
  for (let i = 0; i < 11; i++) { const p = ramp(t, tr + 0.2 + i * 0.05, 0.4), old = i < 9, k = old ? ramp(t, nine + i * 0.06, 0.3) : 0; if (p <= 0) continue; x.globalAlpha = p; x.fillStyle = C(old ? "--border" : "--gold"); x.beginPath(); x.roundRect(M + i * 156, 660 + (1 - p) * 30, 136, 136, 14); x.fill(); if (k > 0) { x.globalAlpha = k; x.fillStyle = C("--text-dim"); x.beginPath(); x.roundRect(M + i * 156, 660, 136, 136, 14); x.fill(); } x.globalAlpha = 1; }
  type(x, "Nine were already out as Lil Grayski", M, 826, { size: 34, ink: "--text-muted", t, at: nine }); type(x, "Two new", M + 9 * 156, 826, { size: 34, weight: 700, ink: "--gold", t, at: nine + 0.3 });
} });

/** Two records and the line at the bottom that says who owns them. */
const print = (rows, head) => async ({ at }) => ({ flat: true, front(x, t) {
  label(x, "The small print", M, 190, { t, at: 0.1 }); type(x, head, M, 232, { size: 68, weight: 800, max: 1650, t, at: 0.15 });
  rows.forEach(([cue, song, date, owner, gold], i) => { const a = at(cue), p = ramp(t, a, 0.5), px = M + i * 884; if (p <= 0) return; card(x, px, 470 + (1 - p) * 30, 844, 360, p); type(x, song, px + 44, 512, { size: 44, weight: 700, max: 760, t, at: a }); type(x, date, px + 44, 580, { size: 30, ink: "--text-dim", max: 760, t, at: a }); rule(x, px + 44, 660, 756, p); type(x, "Who owns the recording", px + 44, 684, { size: 26, ink: "--text-dim", t, at: a + 0.2 }); type(x, owner, px + 44, 726, { size: 60, weight: 800, ink: gold ? "--gold" : "--text", t, at: a + (gold ? 0.5 : 0.35) }); });
} });

/** The radio with a station that isn't there. */
const dial = async ({ s, g3, at, d }) => {
  const scale = canvasTexture(1024, 256, (x, v = 0) => { x.fillStyle = C("--surface-1"); x.fillRect(0, 0, 1024, 256); x.font = face(44, 700); x.textAlign = "center"; for (let f = 76; f <= 108; f += 1) { const px = 60 + (f - 76) / 32 * 904, big = f % 4 === 0; x.fillStyle = C("--text-dim"); x.fillRect(px - 1.5, 150, 3, big ? 50 : 26); if (big) x.fillText(f, px, 126); } x.fillStyle = C("--gold"); x.fillRect(60 + (mix(103, 78.98, v) - 76) / 32 * 904 - 4, 60, 8, 160); });
  const knob = () => { const k = group(tube(0.13, 0.12, mats.steel).rotateX(Math.PI / 2), block(0.02, 0.1, 0.02, mats.gold, 0.008, 0, 0.06, 0.065)); return k; }, k1 = knob(), k2 = knob(); k1.position.set(0.42, -0.3, 0.3); k2.position.set(0.85, -0.3, 0.3);
  const holes = group(...Array.from({ length: 110 }, (_, i) => [(i % 11) * 0.07 - 0.35, Math.floor(i / 11) * 0.07 - 0.32]).filter(([a, b]) => a * a + b * b < 0.13).map(([a, b]) => mesh(new THREE.CircleGeometry(0.02, 14), mats.pitch, a - 0.62, b - 0.1, 0.302)));
  const box = group(block(2.4, 1.3, 0.56, mats.ink, 0.13), block(0.95, 0.95, 0.03, mats.coal, 0.1, -0.62, -0.06, 0.28), holes, mesh(new THREE.PlaneGeometry(1.12, 0.3), new THREE.MeshBasicMaterial({ map: scale.tex, toneMapped: false }), 0.52, 0.26, 0.292), k1, k2, (() => { const a = tube(0.014, 1.2, mats.steel, 0.95, 1.12, -0.1); a.rotation.z = -0.35; return a; })());
  box.position.set(0.95, FLOOR + 0.6, 0); box.scale.setScalar(0.86); g3.add(box); const find = at("4.3~station");
  return { before(t) { const hunt = 0.5 + 0.5 * Math.sin(t * 0.55) * Math.exp(-Math.max(0, t - find) * 2), v = t > find ? mix(hunt, 1, ramp(t, find, 1)) : hunt * 0.8; scale.paint(v); k2.rotation.z = -v * 5; box.rotation.y = -0.34 + 0.06 * Math.sin(t * 0.35); drift(t, d, { z: 5.2, slide: 0.5 }); }, front(x, t) { copy(x, s, at, t, { px: M, max: 700, top: 300 }); } };
};

/** A crowd as points of light; each cue lights more of it. */
const crowd = (total, marks) => async ({ s, g3, at, d }) => {
  const im = new THREE.InstancedMesh(new THREE.SphereGeometry(0.03, 12, 10), new THREE.MeshBasicMaterial({ toneMapped: false }), total), m = new THREE.Matrix4(), dim = color("--border"), warm = color("--gold"), white = color("--text"), c = new THREE.Color(); g3.add(im);
  const spots = Array.from({ length: total }, (_, i) => { const r = 0.32 + 0.085 * Math.sqrt(i) * 1.02, a = i * 2.39996; return [r * Math.cos(a) * 1.25, r * Math.sin(a) * 0.62 - 0.2]; });
  const steps = marks.map(([cue, n, big, sub]) => [at(cue), n, big, sub]);
  return { before(t) { let lit = 0; for (const [a, n] of steps) lit = mix(lit, n, ramp(t, a, 1.4)); spots.forEach(([x, z], i) => { m.makeTranslation(x, FLOOR + 0.05 + 0.02 * Math.max(0, Math.sin(t * 3 + i)), z); im.setMatrixAt(i, m); im.setColorAt(i, i < lit ? c.copy(i % 7 ? white : warm).multiplyScalar(0.75) : dim); }); im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; eye.position.set(0.5 * Math.sin(t * 0.15), 1.15, 4.7 - 0.4 * t / d); eye.lookAt(0, -0.5, 0); },
    front(x, t) { const cur = [...steps].reverse().find(([a]) => t >= a); copy(x, s, at, t, { px: M, max: 760, top: 190 }); if (cur) { type(x, cur[2], W - M, 200, { size: 200, weight: 800, align: "right", t, at: cur[0] }); type(x, cur[3], W - M, 412, { size: 34, ink: "--text-muted", align: "right", t, at: cur[0] + 0.15 }); } } };
};

/** Ten dates, by distance and direction from Toronto. */
const CITY = [["Salt Lake City", 40.76, -111.89, "Jan 23", 0], ["Brooklyn", 40.68, -73.94, "Jan 29", 1], ["Abbotsford", 49.05, -122.3, "Feb 13", 1], ["San Francisco", 37.77, -122.42, "Feb 27", -1], ["Atlanta", 33.75, -84.39, "Mar 13", -1], ["Charlotte", 35.23, -80.84, "Apr 2", 1], ["Boston", 42.36, -71.06, "Apr", 1], ["Indianapolis", 39.77, -86.16, "Apr", -1], ["Virginia Beach", 36.85, -75.98, "Apr 10", 1]];
const tour = async ({ s, at }) => ({ flat: true, front(x, t) {
  const cx = 1390, cy = 490, K = 9, rad = Math.PI / 180, la = 43.65, lo = -79.38, go = at("4.11~ten"), careful = at("4.13");
  const spot = (lat, lon) => { const p1 = la * rad, p2 = lat * rad, dl = (lon - lo) * rad, c = Math.acos(Math.sin(p1) * Math.sin(p2) + Math.cos(p1) * Math.cos(p2) * Math.cos(dl)), b = Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)), km = c * 6371, r = K * Math.sqrt(km); return [cx + r * Math.sin(b) * 1.02, cy - r * Math.cos(b)]; };
  for (const km of [500, 1000, 2000, 4000]) { const r = K * Math.sqrt(km); x.strokeStyle = C("--border"); x.lineWidth = 2; x.beginPath(); x.arc(cx, cy, r, 0, TAU); x.stroke(); if (cy - r > 130) type(x, `${km.toLocaleString("en-CA")} km`, cx + 10, cy - r + 8, { size: 22, ink: "--text-ghost", t, at: 0.3 }); }
  CITY.forEach(([name, lat, lon, date, side], i) => { const a = go + i * 0.32, p = swing(t, a, 0.9); if (p <= 0) return; const [px, py] = spot(lat, lon), mx = (cx + px) / 2, my = (cy + py) / 2 - 60, q = (u) => [(1 - u) ** 2 * cx + 2 * u * (1 - u) * mx + u * u * px, (1 - u) ** 2 * cy + 2 * u * (1 - u) * my + u * u * py]; x.strokeStyle = C("--gold", 0.75); x.lineWidth = 3; x.beginPath(); for (let u = 0; u <= p; u += 0.02) x.lineTo(...q(u)); x.stroke(); x.fillStyle = C("--text"); x.beginPath(); x.arc(...q(p), 7, 0, TAU); x.fill(); type(x, name, side ? px + side * 18 : px, side ? py - 14 : py + 16, { size: 26, weight: 700, align: side > 0 ? "left" : side < 0 ? "right" : "center", t, at: a + 0.6 }); });
  x.fillStyle = C("--gold"); x.beginPath(); x.arc(cx, cy, 13 + 4 * Math.sin(t * 3), 0, TAU); x.fill(); type(x, "Toronto", cx - 26, cy - 16, { size: 30, weight: 800, align: "right" });
  const q = x.createLinearGradient(0, 0, 640, 0); q.addColorStop(0, C("--bg", 0.95)); q.addColorStop(0.8, C("--bg", 0.8)); q.addColorStop(1, C("--bg", 0)); x.fillStyle = q; x.fillRect(0, 150, 640, H - 350);
  copy(x, s, at, t, { px: M, max: 500, top: 270 });
} });

/** The words of the question, and what came back. */
const ask = (parts, foot) => async ({ s, at }) => ({ flat: true, front(x, t) {
  if (s.label) label(x, s.label, M, 190, { t, at: 0.1 }); let y = 260;
  for (const [cue, who, text, ink] of parts) { const a = cue ? at(cue) : 0.2, p = ramp(t, a, 0.5), size = parts.length > 2 ? 42 : 54; x.font = face(size, 700); const n = type(document.createElement("canvas").getContext("2d"), text, 0, 0, { size, weight: 700, max: 1400 }); const h = n + 116; if (p > 0) { card(x, M, y + (1 - p) * 30, W - 2 * M, h, p); type(x, who, M + 48, y + 34, { size: 26, weight: 700, ink: "--text-dim", t, at: a }); type(x, text, M + 48, y + 74, { size, weight: 700, max: 1560, ink: ink || "--text", t, at: a + 0.1, line: 1.28 }); } y += h + 26; }
  if (foot) type(x, foot, M, H - 172, { size: 24, ink: "--text-dim", t, at: 0.6 });
} });

/** Short lines, each on its own cue, with an object beside them. */
const list = (id, rows, { gold = false, big = 1.45, turn = 0 } = {}) => async ({ s, g3, at, d }) => {
  const o = object(id, gold ? "gold" : "bone"); o.group.scale.setScalar(big); o.group.position.set(1.32, FLOOR + 0.1 + o.foot * big, 0); g3.add(o.group);
  return { before(t) { o.act(t, d); o.pose.rotation.y = turn - 0.3 + 0.25 * Math.sin(t * 0.45); drift(t, d, { z: 5.2 }); }, front(x, t) { let y = 180; if (s.label) y += label(x, s.label, M, y, { t, at: 0.1 }) + (s.title ? 14 : 40); if (s.title) y += type(x, s.title, M, y, { size: 68, weight: 800, max: 1050, t, at: 0.15 }) + 34;
    rows.forEach(([cue, text, sub], i) => { const a = cue ? at(cue) : 0.3; if (t > a) { x.globalAlpha = ramp(t, a, 0.4); x.fillStyle = C("--text-ghost"); x.fillRect(M, y + 4, 4, sub ? 84 : 44); x.globalAlpha = 1; } type(x, text, M + 34, y, { size: 42, weight: 700, max: 1080, t, at: a }); if (sub) type(x, sub, M + 34, y + 54, { size: 28, ink: "--text-muted", max: 1020, t, at: a + 0.12 }); y += sub ? 122 : 82; }); if (s.source) type(x, s.source, M, H - 172, { size: 24, ink: "--text-dim", t, at: 0.5 }); } };
};

/** Where the three good answers came from. */
const sources = async ({ at }) => {
  const pics = await Promise.all(["dom", "swavy", "grayski"].map(async (id) => (await art(id)).image));
  return { flat: true, front(x, t) { label(x, "Where the answers came from", M, 180, { t, at: 0.1 });
    [["6.2~junos", "Dom Vallie", ["JUNO Awards", "CTV News", "Wikipedia"]], ["6.2~swavy", "Swavy", ["AllHipHop", "1202 Magazine", "HipHopCanada"]], ["6.2~grayski|gray", "Grayski", ["One page of music data"]]].forEach(([cue, name, from], i) => {
      const y = 320 + i * 172, a = at(cue.includes("|") ? "6.2~one" : cue) - (cue.includes("|") ? 0.5 : 0); x.save(); x.globalAlpha = ramp(t, 0.15 + i * 0.1, 0.5); x.beginPath(); x.arc(M + 62, y, 62, 0, TAU); x.clip(); x.drawImage(pics[i], M, y - 62, 124, 124); x.restore(); x.globalAlpha = 1; type(x, name, M + 156, y - 26, { size: 44, weight: 700, t, at: 0.2 + i * 0.1 });
      from.forEach((f, k) => { const p = ramp(t, a + k * 0.55, 0.5); if (p <= 0) return; const px = 700 + k * 372, w = from.length > 1 ? 346 : 520; card(x, px + (1 - p) * 60, y - 50, w, 100, p, 16); type(x, f, px + w / 2, y - 21, { size: 32, weight: 700, align: "center", t, at: a + k * 0.55 }); }); });
    type(x, "None of these is the artist's own page.", M, 806, { size: 44, weight: 700, ink: "--gold", t, at: at("6.2~none") }); } };
};

/** A page writing itself: the four things only the artist can keep right. */
const own = async ({ g3, at, d }) => {
  const rows = [["6.6~who", "Who I am", "Name, city, what I make"], ["6.6~what", "What I used to be called", "Every old name"], ["6.6~been", "What I've been up for", "Releases, nominations, shows, with dates"], ["6.6~accounts", "Which accounts are really me", "A link to each one"]].map(([c, ...r]) => [at(c), ...r]);
  const page = canvasTexture(1200, 900, (x, t = 0) => { x.fillStyle = C("--surface-2"); x.fillRect(0, 0, 1200, 900); x.fillStyle = C("--border"); x.fillRect(0, 0, 1200, 84); for (let i = 0; i < 3; i++) { x.fillStyle = C("--text-ghost"); x.beginPath(); x.arc(48 + i * 40, 42, 11, 0, TAU); x.fill(); } x.fillStyle = C("--surface-1"); x.beginPath(); x.roundRect(190, 20, 820, 44, 22); x.fill(); type(x, "yourname.com", 600, 29, { size: 26, weight: 700, ink: "--gold", align: "center" }); rows.forEach(([a, h, sub], i) => { type(x, h, 70, 140 + i * 184, { size: 60, weight: 800, t, at: a }); type(x, sub, 70, 216 + i * 184, { size: 36, ink: "--text-muted", t, at: a + 0.15 }); }); });
  const scr = screen(page.tex, 2.35, 2.35 * 0.75); scr.position.set(0, FLOOR + scr.h / 2 + 0.06, 0); g3.add(scr);
  return { before(t) { page.paint(t); scr.rotation.y = 0.16 - 0.3 * t / d; drift(t, d, { z: 5.1, y: 0.05, look: [0, 0.02, 0] }); } };
};

/** One site, twelve services: the hub. */
const HUB = ["Spotify", "Apple Music", "YouTube", "Instagram", "TikTok", "Snapchat", "X", "SoundCloud", "Audiomack", "TIDAL", "Deezer", "Shazam"];
const hub = async ({ g3, at, d, clip, s }) => {
  const src = clip("swavy_links"), scr = screen(src.tex, 1.62); scr.position.set(0, -0.1, 0); g3.add(scr); const lines = [];
  const nodes = HUB.map((n, i) => { const a = -Math.PI / 2 + (i + 0.5) / 12 * TAU, tag = canvasTexture(420, 110, (x) => { x.fillStyle = C("--surface-2"); x.strokeStyle = C("--text-ghost"); x.lineWidth = 3; x.beginPath(); x.roundRect(4, 4, 412, 102, 51); x.fill(); x.stroke(); type(x, n, 210, 36, { size: 44, weight: 700, align: "center" }); }), m = mesh(new THREE.PlaneGeometry(0.62, 0.1624), new THREE.MeshBasicMaterial({ map: tag.tex, transparent: true, toneMapped: false }), 1.72 * Math.cos(a), -0.1 + 0.73 * Math.sin(a), 0.12); const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, -0.1), new THREE.Vector3(m.position.x, m.position.y, 0.05)]), new THREE.LineBasicMaterial({ color: color("--gold-tan"), transparent: true })); g3.add(l, m); lines.push(l); return m; });
  return { floor: false, async before(t) { await src.set(t); nodes.forEach((m, i) => { const p = ramp(t, 0.35 + i * 0.13, 0.5); m.material.opacity = p; m.scale.setScalar(0.7 + 0.3 * p); lines[i].material.opacity = p * 0.7; }); g3.rotation.y = 0.12 * Math.sin(t * 0.35); drift(t, d, { z: 4.7, y: 0.02, look: [0, 0.0, 0] }); }, back(x) { wash(src.img, 0.35); }, front(x, t) { const [c, w] = s.also[0], k = at(c); type(x, "12 services, one page", W / 2, 128, { size: 46, weight: 800, align: "center", t, at: 0.2, a: 1 - ramp(t, k - 0.3, 0.3) }); type(x, w, W / 2, 128, { size: 46, weight: 800, align: "center", t, at: k }); } };
};

/** AEO and GEO turn out to be SEO. */
const letters3 = async ({ g3, s, at, d }) => {
  const o = ["AEO", "GEO"].map((w, i) => { const n = word3d(w, 0.2, mats.steel); n.scale.setScalar(0.72); n.home = i ? 0.98 : -0.98; g3.add(n); return n; }), seo = word3d("SEO", 0.24); seo.scale.setScalar(1.05); g3.add(seo); const hit = at("6.12~still"), a = [at("6.10~aeo"), at("6.10~geo")], y = FLOOR + 0.31;
  return { before(t) { const p = swing(t, hit - 0.5, 0.7), q = ramp(t, hit, 0.6); o.forEach((n, i) => { const k = ramp(t, a[i], 0.6); n.visible = k > 0 && p < 1; n.position.set(n.home * (1 - p), y + (1 - k) * 0.6, 0); n.rotation.y = (1 - k) * 1.2 + p * (i ? -1.4 : 1.4); }); seo.visible = q > 0; seo.position.set(0, FLOOR + 0.34, 0); seo.scale.setScalar(0.9); seo.rotation.y = (1 - q) * -1.3 + 0.12 * Math.sin(t * 0.5); drift(t, d, { z: 5.2, y: 0.3, look: [0, -0.05, 0] }); },
    front(x, t) { type(x, "Answer engine optimization", W / 2 - 330, 620 - 330, { size: 34, ink: "--text-muted", align: "center", max: 420, t, at: at("6.12"), a: 1 - swing(t, hit - 0.5, 0.5) }); type(x, "Generative engine optimization", W / 2 + 330, 620 - 330, { size: 34, ink: "--text-muted", align: "center", max: 460, t, at: at("6.12~generative"), a: 1 - swing(t, hit - 0.5, 0.5) });
      [["6.12~special", "No special files. No special code."], ["6.12~list", "Google has to be able to list the page"], ["6.12~setting", "One setting to check in Search Console"], ["6.12~promises", "After that, nothing is guaranteed"]].forEach(([c, w], i) => type(x, w, W / 2, 200 + i * 62, { size: 42, weight: 700, align: "center", ink: i === 3 ? "--text-dim" : "--text", t, at: at(c) })); type(x, "Google's guide to AI features in Search, updated December 2, 2026", W / 2, 462, { size: 24, ink: "--text-dim", align: "center", t, at: at("6.12~google") }); } };
};

/** Every site at once, and then the lights. */
const wall = (names, { out: dark, hot = [], title } = {}) => async ({ g3, at, d, clip }) => {
  const n = names.length, cols = n > 3 ? 3 : n, w = n > 3 ? 1.38 : 1.5, src = names.map((k) => clip(k.split("@")[0], { speed: +(k.split("@")[1] || 1) })), scr = src.map((c, i) => { const q = screen(c.tex, w), col = i % cols - (cols - 1) / 2, row = Math.floor(i / cols); q.position.set(col * (w + 0.12), (n > 3 ? 0.55 : 0.05) - row * (w * 9 / 16 + 0.12), -Math.abs(col) * -0.16); q.rotation.y = -col * 0.2; g3.add(q); return q; });
  const off = dark ? at(dark) : 1e9, cues = hot.map((c) => at(c));
  return { floor: n <= 3, async before(t) { for (const c of src) await c.set(t); scr.forEach((q, i) => { const p = cues.length ? Math.max(0.22, ramp(t, cues[i], 0.4)) : 1, k = p * (1 - 0.93 * ramp(t, off + i * 0.05, 0.25)); q.face.color.setScalar(k); }); drift(t, d, { z: n > 3 ? 5.3 : 5.75, y: 0.05, slide: 0.4, look: [0, n > 3 ? 0.16 : 0.04, 0] }); }, front(x, t) { if (title) type(x, title, W / 2, 170, { size: 60, weight: 800, align: "center", t, at: 0.2 }); } };
};

/** What the server actually says to a search engine. */
const robots = async ({ at }) => {
  const text = ["# Oction pages are private by link. Nothing here is for search engines.", "User-agent: *", "Disallow: /"];
  return { flat: true, front(x, t) { label(x, "The rules on the preview server", M, 190, { t, at: 0.1 }); card(x, M, 270, W - 2 * M, 330, ramp(t, 0.1, 0.4)); let left = Math.max(0, (t - 0.5) * 46); text.forEach((l, i) => { const shown = l.slice(0, Math.max(0, Math.floor(left))); left -= l.length; type(x, shown, M + 50, 320 + i * 82, { size: 40, weight: 500, ink: i === 2 ? "--gold" : i ? "--text" : "--text-dim", track: 0.01 }); });
    type(x, "In plain words: every search engine, stay out.", M, 660, { size: 54, weight: 800, max: 1600, t, at: at("6.18~stay") }); type(x, "All six sites, checked December 27, 2026. Normal while a site is being built.", M, H - 172, { size: 24, ink: "--text-dim", t, at: 0.8 }); } };
};

const words = async ({ at }) => { const rows = [["Swavy", 1308], ["aerys", 304], ["Dom Vallie", 122], ["Paper Skies", 60], ["Grayski", 50], ["Freem", 17]];
  return { flat: true, front(x, t) { label(x, "Words on the page before its code runs", M, 180, { t, at: 0.1 }); const hit = at("6.22~17"); rows.forEach(([n, v], i) => { const y = 270 + i * 92, last = i === 5, a = last ? hit - 0.2 : 0.4 + i * 0.35, p = ramp(t, a, 0.9); type(x, n, M, y + 6, { size: 38, weight: 700, ink: last && t > hit ? "--gold" : "--text", t, at: 0.2 + i * 0.05 }); x.fillStyle = C(last ? "--gold" : "--text-ghost"); x.beginPath(); x.roundRect(430, y, Math.max(8, 1180 * v / 1308) * p, 54, 8); if (p > 0) x.fill(); type(x, v.toLocaleString("en-CA"), W - M, y + 6, { size: 38, weight: 800, align: "right", t, at: a + 0.2, ink: last ? "--gold" : "--text" }); });
    type(x, "Our count, December 27, 2026. The study: Vercel and MERJ, December 2024.", M, H - 172, { size: 24, ink: "--text-dim", t, at: 0.8 }); } }; };

/** A clock that stopped in 2023. */
const stopped = async ({ s, at }) => ({ flat: true, front(x, t) { copy(x, s, at, t, { px: M, max: 760, top: 300 }); ["2022", "2023", "2024", "2025", "2026"].forEach((y, i) => { const stop = at("5.14~2023"), p = clamp((t - 0.3) * 1.1, 0, 1), now = Math.min(1, p), dist = i - mix(0, 1, now), alive = i <= 1; type(x, y, W - M - 40, (i === 1 ? 300 : 330) + dist * 140 + (i > 1 ? 30 : 0), { size: i === 1 ? 190 : 110, weight: 800, align: "right", ink: i === 1 ? "--text" : alive ? "--text-ghost" : t > stop + 1 ? "--border" : "--text-ghost", a: i === 1 ? 1 : 0.8 }); }); x.fillStyle = C("--gold"); x.fillRect(W - M - 8, 318, 8, 160); type(x, "Two projects, missing", W - M - 360, 818, { size: 34, weight: 700, ink: "--gold", align: "right", t, at: at("5.14~neither") }); } });

const title = async ({ g3, at, d, s }) => {
  const row = await Promise.all(ALL.map(async (id, i) => { const o = cd(await art(id), 0.36); g3.add(o); return o; })), lamp = beam(3); g3.add(lamp);
  return { before(t) { const p = ramp(t, 0.1, 1.8); row.forEach((o, i) => { const a = (i - 2.5) * 0.27 + (1 - p) * 0.8; o.position.set(Math.sin(a) * 2.9, FLOOR + 0.38, Math.cos(a) * 1.1 - 1.35); o.rotation.y = a * 0.7 - 0.2; o.face.rotation.z = 0.12 * Math.sin(t * 0.7 + i); o.lit(0.35 + 0.65 * Math.max(0, Math.cos(t * 0.7 - i * 0.9))); }); lamp.aim(2.1 * Math.sin(t * 0.62), 0.9 * p, -0.4); drift(t, d, { z: 5.3, y: 0.25, look: [0, 0.02, 0] }); },
    shade(x) { const q = x.createLinearGradient(0, 0, 0, 640); q.addColorStop(0, C("--bg", 0.7)); q.addColorStop(1, C("--bg", 0)); x.fillStyle = q; x.fillRect(0, 0, W, 640); },
    front(x, t) { type(x, s.head, W / 2, 210, { size: 168, weight: 800, align: "center", t, at: 0.4 }); type(x, s.sub, W / 2, 410, { size: 44, ink: "--text-muted", align: "center", max: 1300, t, at: 0.8 }); if (s.note) type(x, s.note[1], W / 2, 500, { size: 30, weight: 700, ink: "--text-muted", align: "center", max: 1500, t, at: at(s.note[0]) }); } };
};

const facts = async ({ g3, at, d }) => {
  const rows = [["aerys", "1.5~68", "68", "views on one video"], ["dom", "1.5~two", "2", "JUNO nominations"], ["paper", "1.5~dates", "2027", "dates across the States"]], row = await Promise.all(rows.map(async ([id, c], i) => { const o = cd(await art(id), 0.46); o.position.set((i - 1) * 1.5, FLOOR + 0.48, 0); g3.add(o); return [o, at(c) - 0.5]; }));
  return { before(t) { row.forEach(([o, a], i) => { o.lit(0.03 + ramp(t, a, 0.6)); o.rotation.y = -0.3 + 0.1 * Math.sin(t * 0.7 + i); o.face.rotation.z = 0.12 * Math.sin(t * 0.7 + i); }); drift(t, d, { z: 5.2, y: 0.2, look: [0, -0.1, 0] }); }, front(x, t) { rows.forEach(([, , n, w], i) => { const [px] = project(row[i][0]); type(x, n, px, 210, { size: 150, weight: 800, align: "center", t, at: row[i][1] + 0.3 }); type(x, w, px, 380, { size: 34, ink: "--text-muted", align: "center", t, at: row[i][1] + 0.4 }); }); } };
};

const end = async ({ g3, d, s }) => {
  const row = await Promise.all(ALL.map(async (id) => { const o = cd(await art(id), 0.33); g3.add(o); return o; })), lamps = [-1.55, 0, 1.55].map((x) => { const l = beam(3); g3.add(l); l.x = x; return l; });
  return { before(t) { row.forEach((o, i) => { o.position.set((i - 2.5) * 0.74, FLOOR + 0.35, 0); o.lit(ramp(t, 0.1 + i * 0.16, 0.8)); o.rotation.y = -0.3 + 0.08 * Math.sin(t * 0.6 + i); o.face.rotation.z = 0.1 * Math.sin(t * 0.7 + i); }); lamps.forEach((l, i) => l.aim(l.x, ramp(t, 0.1 + i * 0.35, 0.9) * 0.45, -0.2)); drift(t, d, { z: 5.6, y: 0.2, look: [0, -0.05, 0] }); },
    front(x, t) { type(x, s.head, W / 2, 170, { size: 104, weight: 800, align: "center", t, at: 0.5 }); [["Transcript and every source: dgtlinfluence.com", 40, "--text"], ["Voices, music and background sound are made with AI. Written from seven Journal articles, each with its sources.", 28, "--text-muted"], ["ELiXR built five of these sites. DGTL, ELiXR and Oction Agency sell sites like them.", 28, "--text-muted"], ["None of the six artists was interviewed. Their pages and photos are shown as published on their own sites.", 28, "--text-muted"]].forEach(([w, size, ink], i) => type(x, w, W / 2, 318 + (i ? 26 + i * 44 : 0), { size, weight: i ? 500 : 700, ink, align: "center", t, at: 1.6 + i * 0.35 })); } };
};

/** Years of songs, going out. */
const gone = async ({ g3, at, d }) => {
  const n = 13 * 4, ring = new THREE.InstancedMesh(new THREE.RingGeometry(0.035, 0.125, 48), new THREE.MeshBasicMaterial({ toneMapped: false }), n), m = new THREE.Matrix4(), c = new THREE.Color(), base = color("--text-dim"), a = at("6.8~lost"), b = at("6.8~move"), hit = at("6.8~50"); g3.add(ring);
  const num = word3d("50 million", 0.2), k = 3.9 / num.size.x; num.scale.setScalar(k); num.position.y = FLOOR + num.size.y * k / 2 + 0.03; g3.add(num);
  return { before(t) { for (let i = 0; i < n; i++) { const order = (i * 37) % n / n, p = 1 - ramp(t, mix(a, b, order), 0.4), here = ramp(t, 0.05 + (i % 13) * 0.03, 0.4); m.makeRotationY(-0.35 + 0.1 * Math.sin(t + i)); m.setPosition((i % 13 - 6) * 0.31, FLOOR + 0.18 + Math.floor(i / 13) * 0.3, -0.6); ring.setMatrixAt(i, m); ring.setColorAt(i, c.copy(base).multiplyScalar(here * (0.1 + 0.9 * p) * (1 - 0.75 * ramp(t, hit - 0.6, 0.5)))); }
      ring.instanceMatrix.needsUpdate = true; ring.instanceColor.needsUpdate = true; const p = ramp(t, hit - 0.1, 0.8); num.visible = p > 0; num.rotation.set((1 - p) * -1.1, 0.16 * Math.sin(t * 0.45) - 0.08, 0); num.position.z = (1 - p) * -1.2 + 0.2; drift(t, d, { y: 0.25, z: 5.4, look: [0, -0.12, 0] }); },
    front(x, t) { label(x, "Myspace, 2019", W / 2, 180, { t, at: 0.1, align: "center" }); type(x, "Years of uploads, lost in a server move", W / 2, 222, { size: 54, weight: 700, align: "center", t, at: a }); type(x, "Songs lost, by Andy Baio's estimate. BBC, March 18, 2019.", W / 2, 306, { size: 28, ink: "--text-muted", align: "center", t, at: hit + 0.3 }); } };
};

// -- the running order ----------------------------------------------------------------------------------------------------

export default () => [
  { at: 0, name: "walkie", make: radio(["1.1~goes", "1.3~drake"]), size: 66, title: "A community centre in Mississauga", textAt: "1.1~community", lines: [["1.1~walkie", "He carries a walkie-talkie. When it goes off, it's often because somebody's been sick."], ["1.3~famous", "Around then, famous people start sharing his music."], ["1.3~drake", "One of them is Drake.", "--gold"]] },
  { at: "1.3>+0.35", name: "title", make: title, head: "Who gets found?", sub: "Six Toronto artists and one question", note: ["1.4~ai", "Both hosts are AI voices. The music and background sound are made with AI too."] },
  { at: "1.4~today", name: "six", make: discs({ path: [[0, -2.4], [1.2, 2.4, 0.9]], title: "Six artists, in and around Toronto" }) },
  { at: "1.5", type: "site", clip: "swavy_home", side: "right", label: "Mississauga", title: "Swavy", lines: [["1.5~come", "The man with the walkie-talkie"]] },
  { at: "1.5~one", name: "three facts", make: facts },
  { at: "1.5~december", name: "the question", label: "Asked six times, December 27, 2026", make: ask([["", "We asked", "Who is [name], the [rapper, singer or producer] from [place]? What has he released and what is his official website?"], ["1.5~every", "About", "Dom Vallie, Swavy, Grayski, aerys, Freem and Paper Skies"]], "Asked with Claude's web search, US results. Only the name, the job and the place changed.") },
  { at: "1.8", name: "three of six", make: discs({ on: { dom: ["1.9", "Found"], swavy: ["1.9+0.25", "Found"], grayski: ["1.9+0.5", "Found, by an old name"] }, off: { aerys: ["1.10", "Not found"], freem: ["1.10+0.2", "Not found"], paper: ["1.10+0.4", "Not found"] }, path: [[0, -2.1], ["1.9-0.2", -1.26, 1], ["1.10", 1.26, 0.7]], source: TEST }) },
  { at: "1.11", type: "site", clip: "discs", label: "Our stake in this", title: "DGTL sells artist sites", size: 66, lines: [["1.11~artists", "With ELiXR and Oction Agency"], ["1.11~six", "All six in this story are shown on this page"]] },
  { at: "1.12>+0.25", name: "chapter 2", card: true, make: chapter("freem", "A lake on the driveway") },
  { at: "2.1", type: "site", clip: "freem_home", side: "left", label: "Rockwood, Ontario", title: "Freem", lines: [["2.1~singer", "Singer, producer, engineer"]] },
  { at: "2.1~studios", type: "figure", name: "studio price", value: "$300–400", cue: "2.1~$300|300", label: "A studio with a floor like water", title: "What he says they wanted, per hour" },
  { at: "2.3", name: "driveway", make: driveway, label: "His driveway", title: "The $16 lake", textAt: "2.3~driveway", lines: [["2.5", "Lit with his dad's lights"]] },
  { at: "2.7", name: "auto-tune", make: pitch, label: "The other job", title: "Tuning a voice while it sings, live" , size: 68 },
  { at: "2.7~may", type: "site", photo: A(F, "freem-studio.jpg"), side: "left", label: "2025", title: "He shows everyone how", size: 66, lines: [["2.7~may", "May: the lesson goes on YouTube"], ["2.7~month", "June: Montréal, for Molly Santana and Swapa"]] },
  { at: "2.9", name: "views", make: views, label: "His channel", title: "One lesson, one song", size: 62, source: "YouTube, December 27, 2026" },
  { at: "2.11", type: "site", photo: A(F, "freem-opening-crowd.jpg"), side: "right", label: "His corner of the scene", title: "Next to the stage, then on it", size: 62, lines: [["2.11~march", "March 2026: Kensington Market. Sold out, he says."], ["2.11~same", "The same room as his first verse, for 10 or 15 people"]] },
  { at: "2.12", name: "freem dark", make: discs({ ids: ["freem"], r: 0.68, z: 5.2, off: { freem: ["2.13", "Not found"] }, path: [[0, -1.8], ["2.12+0.6", 0, 1]], source: TEST, y: 0.2 }) },
  { at: "3.1-0.2", name: "broski", make: naming },
  { at: "3.5", type: "site", clip: "grayski_info", side: "left", label: "Scarborough", title: "Grayski", lines: [["3.5~stupid", "He says he feels stupid each time he explains the name"]] },
  { at: "3.7", name: "drops the lil", make: dropped },
  { at: "3.9", type: "site", clip: "grayski_skins", side: "right", label: "GRA(Y)ILS", title: "On support in Toronto", size: 64, lines: [["3.9~artists", "He told a podcast that artists here don't support each other"], ["3.10", "Then look who's on the mixtape"]] },
  { at: "3.11", name: "friends", make: discs({ ids: ["grayski", "aerys"], r: 0.68, gap: 1.75, on: { grayski: ["3.11", "On two aerys songs in 2021"], aerys: ["3.11~guest", "On STRIKE, in 2026"] }, path: [[0, -0.87], ["3.11~guest", 0.87]], title: "On each other's records since 2021", y: 0.2 }) },
  { at: "3.13", name: "drexz to aerys", make: print([["3.13~single", "The single before it", "Seven weeks earlier", "drexz"], ["3.13~next", "GREEN TEXTS DONT GO AWAY", "May 8, 2026", "aerys", true]], "No announcement. One line changed.") },
  { at: "3.15", name: "old name", make: discs({ ids: ["grayski", "aerys"], r: 0.68, gap: 1.75, on: { grayski: ["3.15~finds", "Found only as Lil Grayski"] }, off: { aerys: ["3.15~nothing", "Not found. It offered a different rapper"] }, path: [[0, -0.87], ["3.15~airiss|and", 0.87, 0.8]], source: TEST, y: 0.2 }) },
  { at: "3.17", type: "site", clip: "aerys_home", side: "none" },
  { at: "3.17~game", type: "site", clip: "aerys_archive", side: "right", label: "His own website", title: "A church with an archive", size: 64, lines: [["3.17~game", "A game, five hidden rings, a confession box"], ["3.17~section", "And a section for the YHN Drexz years", "--text"]] },
  { at: "3.18", type: "site", clip: "aerys_about", side: "left", label: "On the page, in words", title: "Formerly known as YHN Drexz", size: 62 },
  { at: "3.19>+0.2", name: "chapter 4", card: true, make: chapter("paper", "The host with no notes") },
  { at: "4.1", name: "radio", make: dial, label: "On air", title: "A host with no notes", size: 72, lines: [["4.1~guest", "There's a guest in the studio. He can't say who."], ["4.3~made", "He's made up. It's how an album starts."]] },
  { at: "4.3~greyscale", type: "site", clip: "paper_home", side: "left", label: "Greyscale", title: "Paper Skies", lines: [["4.3~producer", "A producer and DJ in Toronto"]] },
  { at: "4.3~entire", type: "site", clip: "paper_radio", side: "right", label: "The entire record", title: "One show, 78.98 FM", size: 66, lines: [["4.3~station", "There is no such station"], ["4.3~hip", "Hip hop, rock, choir, Indigenous music, as he heard the city as a kid"]] },
  { at: "4.5", type: "site", photo: A(P, "greyscale-cover.jpg"), side: "left", label: "Inside the album", title: "An ad for followers", size: 72, lines: [["4.5~sells", "From a company that sells them"], ["4.5~three", "The happy customer couldn't sell three tickets"], ["4.5~still", "Still can't"]] },
  { at: "4.5~but", type: "figure", name: "fake followers", value: "2.3M", cue: "4.5~2.3", label: "The happy customer", title: "Followers now" },
  { at: "4.7", name: "mod club", make: crowd(720, [["4.7~200", 200, "200", "tickets people doubted he could sell"], ["4.7~700", 700, "700+", "came, by his own count"]]), label: "October 2026", title: "The Mod Club, his first headline show", size: 60 },
  { at: "4.8", name: "twenty people", make: crowd(720, [["4.9~20", 20, "20", "people, about"]]), label: "Four years earlier, same stage", title: "First on the bill", size: 60 },
  { at: "4.11", name: "tour", make: tour, label: "Early 2027", title: "Further than that", size: 64, lines: [["4.11~monstercat", "Music out on Monstercat"], ["4.11~label", "And on a label that belongs to UKF"], ["4.11~ten", "Ten dates on his site, January 23 to April 10", "--text"]], source: "Rings show distance from Toronto, compressed. The tenth date is in Toronto." },
  { at: "4.13", type: "site", clip: "paper_tour", from: 1.6, side: "left", label: "Early 2027", title: "Read the ticket links", size: 64, lines: [["4.13~several", "Several are somebody else's tour, with him on the bill"], ["4.14", "Still a long way from 20 people", "--text"]] },
  { at: "4.15", name: "paper dark", make: discs({ ids: ["paper"], r: 0.68, z: 5.2, off: { paper: ["4.15~suggested", "Not found. It offered a British film company"] }, path: [[0, -1.8], [0.9, 0, 1]], source: TEST, y: 0.2 }) },
  { at: "4.17", name: "asked another way", label: "The words matter", make: ask([["", "Tried first, with DJ and Greyscale in it", "It had him straight away."], ["4.18", "Asked the way a stranger would", "It didn't.", "--text-dim"]], "Two searches, December 27, 2026. Claude's web search, US results.") },
  { at: "4.19>+0.3", name: "chapter 5", card: true, make: chapter("dom", "Been himma") },
  { at: "5.1", name: "who it found", make: discs({ ids: ["dom", "swavy", "grayski"], r: 0.6, gap: 1.45, on: { dom: ["5.1~who", ""] }, path: [[0, 1.6], [0.8, -1.45]], names: true, y: 0.2 }) },
  { at: "5.2", type: "site", clip: "dom_home", side: "left", label: "Kitchener", title: "Dom Vallie", lines: [["5.2~twitch", "Live on Twitch, messing around with rhymes"]] },
  { at: "5.2~rap", name: "himma", make: async ({ at }) => ({ flat: true, front(x, t) { type(x, "If you're the best,", M, 250, { size: 84, weight: 700, ink: "--text-dim", t, at: at("5.2~best") - 0.3 }); type(x, "you're him.", M, 350, { size: 84, weight: 700, ink: "--text", t, at: at("5.2~him") - 0.5 }); type(x, "been himma", M - 8, 520, { size: 290, weight: 800, ink: "--gold", t, at: at("5.2~been") }); } }) },
  { at: "5.4", name: "juno", make: list("trophy", [["5.4~rap", "Rap Single of the Year", "Nominated, 2023, for Been Himma"]]), label: "The JUNO Awards", title: "It's a nomination" },
  { at: "5.6", type: "site", photo: A(D, "dom-vallie-portrait.jpg"), side: "right", label: "Before Grade 9", title: "Grounded for the summer", size: 66, lines: [["5.6~spends", "So he spends it getting good"], ["5.6~video", "Years later his mother is in the video, as herself"]] },
  { at: "5.8", name: "vallie inc", make: print([["5.8~album", "See You When I See You…", "Nominated in 2025, for the album", "Under licence to a label"], ["5.8~late", "Nearly all his own records", "Since November 29, 2024", "Dom Vallie Inc.", true]], "Then the line changes") },
  { at: "5.10", type: "site", photo: A(S, "swavy-portrait.jpg"), side: "left", label: "Back to Swavy", title: "A week from quitting", size: 66, lines: [["5.10~told", "He tells a friend he's finished with music"], ["5.10~manager", "About a week later, a manager gets in touch"], ["5.10~columbia", "Then Columbia Records, and PARTYNEXTDOOR on a song"]] },
  { at: "5.10~december", name: "swavy print", make: print([["5.10~december", "Fine Shyt", "August 2025", "Columbia Records"], ["5.11", "Tek Time, with Popcaan", "December 12, 2025", "Swavy", true]], "At the bottom, a different name") },
  { at: "5.13", name: "best answer", make: list("magnifier", [["5.14~label", "His label"], ["5.14~eps", "Two EPs"], ["5.14~junos", "What he'd been up for at the JUNOs"], ["5.14~born", "And two different birthplaces"]]), label: "What it had on Dom Vallie", title: "The best answer of the six", source: TEST },
  { at: "5.14~swavy", name: "stopped clock", make: stopped, label: "What it had on Swavy", title: "Right, up to 2023", size: 76 },
  { at: "6.1", name: "junos not a site", make: discs({ ids: ["dom"], r: 0.62, z: 5.2, on: { dom: [ "6.1+0.1", ""] }, path: [[0, 0, 1]], title: "Found. But not by a website.", y: 0.3 }) },
  { at: "6.2", name: "sources", make: sources },
  { at: "6.3", name: "errors", make: list("cross", [["6.4~old", "The old name", "Grayski, still Lil Grayski"], ["6.4~stopped", "The stopped clock", "Swavy, still in 2023"], ["6.4~rapper-0.3", "The wrong rapper", "Somebody else, offered for aerys"]]), label: "Other people's pages got them found", title: "Who fixes what's wrong?" },
  { at: "6.6", name: "your own page", make: own },
  { at: "6.6~swavy", name: "hub", make: hub, also: [["6.8", "For a stranger, a promoter, or a program working for one"]] },
  { at: "6.8~2019-0.2", name: "myspace", make: gone },
  { at: "6.10-0.15", name: "letters", make: letters3 },
  { at: "6.14", name: "openai", make: list("lock", [["6.14~shut", "Shut out its search crawler", "and you're not in ChatGPT's search answers"], ["6.14~plain", "Except maybe as a plain link"]]), label: "What OpenAI says", title: "Leave the door open" , source: "OpenAI's page on its crawlers, read December 27, 2026" },
  { at: "6.15", name: "all six sites", make: wall(["dom_home", "swavy_home", "grayski_skins", "aerys_home", "freem_home", "paper_home"], { out: "6.16" }) },
  { at: "6.18", name: "robots", make: robots },
  { at: "6.21-0.1", name: "locked", make: list("lock", [["6.21~door", "And the door's locked"]], { gold: true, big: 1.4 }), title: "A beautiful shop" },
  { at: "6.22", name: "17 words", make: words },
  { at: "7.1", name: "what to do", make: list("key", [["7.2~buy", "Buy your own name", "And keep it in your own account"], ["7.2~put", "Say who you are in the first line", "In words, with any old names"], ["7.2~then", "What you've done, with dates"], ["7.2~link", "A link to every account that's really yours"], ["7.3", "Ask if search engines are let in"], ["7.4~keep", "Keep getting written about"]], { gold: true }), label: "DGTL's view, and DGTL sells these" },
  { at: "7.5", name: "keep all of it", make: wall(["aerys_home@0.35", "grayski_skins", "paper_radio"], { hot: ["7.5~church", "7.5~leopard", "7.5~fake"], title: "Keep all of it" }) },
  { at: "7.7", name: "what we don't know", make: list("question", [["7.8~one", "One tool, one day, US results", "Ask it yourself and you may do better"], ["7.8~interview", "We didn't interview any of the six"], ["7.8~built", "ELiXR built five of the sites"], ["7.8~partnerships", "Oction handles Swavy's brand partnerships", "According to his site"], ["7.8~season", "Dom Vallie is part of DGTL Season 1"]]), label: "What we don't know, and who we are" },
  { at: "7.9", type: "say", name: "where the sources are", object: "document", title: "dgtlinfluence.com", size: 92, label: "Transcript and sources" },
  { at: "7.10", name: "walkie again", make: radio(["7.12~thing", "7.12~answer"]), size: 66, title: "Back at the community centre", lines: [["7.10~drake's|posted", "Drake's posted him. He's got a wall to scrub."], ["7.10~mansion", "He said people were probably picturing him in a mansion."], ["7.12", "Somebody says your name into that thing…", "--text"]] },
  { at: "7.13", name: "end", make: end, head: "Might as well be you" },
];
