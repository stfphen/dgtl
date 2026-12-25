// The DGTL Software store: the hero of the home page. Take a box off a shelf and its tape goes into the
// player, and the television shows what the app does. The room is made of the same brick, walnut, concrete and
// neon as the studio at dgtlmedia.io, which links here from its shelf.
// The page works without this file: the words, the links and a still picture of the room are in index.html.
import * as T from './three.min.js';
import {painted, canvas, brick, concrete, wood, place, box, cyl, ring, plane, rod, contact, glow, bake, Mirror} from './kit.js';
import {Broadcast} from './programs.js';

const find = q => document.querySelector(q), url = f => new URL(f, import.meta.url).href;
const store = find('#store'), view = find('#store-view'), root = document.documentElement;
const still = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t;
const ease = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2, part = (t, a, b) => ease(clamp((t - a) / (b - a), 0, 1));
const css = n => getComputedStyle(root).getPropertyValue(n).trim();
const GOLD = css('--gold'), TEAL = '#5ac8b4', std = o => new T.MeshStandardMaterial(o);

// The apps are read from the list further down the page, so each name and line is written once.
const apps = Array.from(document.querySelectorAll('#apps .app-row')).map((li, i) => ({
  slug: li.id, vol: String(i + 1).padStart(2, '0'), name: li.querySelector('h3').textContent.trim(), kind: li.dataset.kind,
  tag: li.dataset.tag, href: li.querySelector('a').href, accent: li.id === 'oction-studio' ? TEAL : ''
}));
const games = ['dgtl-camera', 'paint-up', 'k6-convoy'], shells = ['#e3b62e', '#b3200f', '#5c636c'];

// ---- Boxes: eight fronts and spines on one sheet, 440 and 106 wide, 713 tall, four to a row.
const SHEET = [2184, 1426], CELL = 546, FRONT = 440, TALL = 713, BW = .365, BH = BW * TALL / FRONT, BD = BW * 106 / FRONT;
function carton(i) {
  const g = new T.BoxGeometry(BW, BH, BD), uv = g.attributes.uv, x = (i % 4) * CELL, y = Math.floor(i / 4) * TALL;
  const fit = (face, x0, x1, y0 = y + 2, y1 = y + TALL - 2) => { for (let k = face * 4; k < face * 4 + 4; k++) uv.setXY(k, (x0 + uv.getX(k) * (x1 - x0)) / SHEET[0], 1 - (y0 + (1 - uv.getY(k)) * (y1 - y0)) / SHEET[1]); };
  const front = [x + 2, x + FRONT - 1], spine = [x + FRONT + 1, x + CELL - 2];
  fit(0, ...spine); fit(1, ...spine); fit(4, ...front); fit(5, ...front); for (const f of [2, 3]) fit(f, x + 200, x + 210, y + 6, y + 12);
  return g;
}

function furnish({tall, small, load}) {
  const scene = new T.Scene(); scene.background = new T.Color('#050506'); scene.fog = new T.FogExp2('#07080b', .026);
  const room = new T.Group(); scene.add(room);
  const lens = (color, o = {}) => new T.MeshBasicMaterial({color, toneMapped: false, ...o});
  const lamp = (light, x, y, z, to) => { light.position.set(x, y, z); scene.add(light); if (to) { light.target.position.set(...to); scene.add(light.target); } return light; };
  const shadow = (l, n = small ? 1024 : 2048) => { l.castShadow = true; l.shadow.mapSize.set(n, n); l.shadow.camera.near = .5; l.shadow.camera.far = 14; l.shadow.bias = -.0006; l.shadow.normalBias = .02; l.shadow.radius = 4; };
  const wallBrick = brick([12, 3.8]), slab = concrete([4.6, 3.4]);
  const M = {
    wall: std({map: wallBrick.color, bumpMap: wallBrick.height, bumpScale: 3, roughness: .74}),
    black: std({color: '#121214', roughness: .52, metalness: .2}), rubber: std({color: '#0b0b0c', roughness: .86}), gloss: std({color: '#0b0b0d', roughness: .16, metalness: .35}),
    steel: std({color: '#4a4c53', metalness: .6, roughness: .5}), chrome: std({color: '#d5d7dc', metalness: 1, roughness: .16}), alu: std({color: '#a9abb1', metalness: .95, roughness: .34}),
    walnut: std({map: wood('#6a4429', '#1c0e06'), roughness: .46}), set: std({color: '#1f1f23', roughness: .5, metalness: .12}), back: std({color: '#1b1b1e', roughness: .8}), duct: std({color: '#6d7076', metalness: .85, roughness: .42})
  };
  const words = (w, h, paint, needs = []) => { // painted now, and again once the font and pictures are in
    const c = canvas(w, h, () => {}), t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
    const pics = needs.map(f => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = url(f); }));
    t.ready = Promise.all([Promise.all(pics), document.fonts?.load('800 60px Manrope').catch(() => {})]).then(([p]) => { const g = c.getContext('2d'); g.clearRect(0, 0, w, h); paint(g, p); t.needsUpdate = true; });
    waits.push(t.ready); return t;
  };
  const waits = [];

  // ---- Shell
  const mirror = small ? null : new Mirror(1024), floorMat = std({map: slab.color, roughnessMap: slab.rough, roughness: .9}); if (mirror) { mirror.dress(floorMat); mirror.uniforms.wet.value = 1.9; }
  const floor = plane(18, 13, floorMat); floor.receiveShadow = true; place(floor, scene, 0, 0, 5.4, -Math.PI / 2);
  const wall = plane(18, 5.6, M.wall); wall.receiveShadow = true; place(wall, room, 0, 2.8, -.4);
  place(box(18, .13, .03, M.black, .004), room, 0, .065, -.38);
  if (!tall) { place(cyl(.2, 18, M.duct, .2, 32), room, 0, 3.72, .1, 0, 0, Math.PI / 2); for (let x = -8; x < 9; x += 1.4) place(ring(.203, .012, M.duct, 32), room, x, 3.72, .1, 0, Math.PI / 2); }
  scene.add(new T.HemisphereLight('#7283b8', '#3a2c20', .42));
  const key = lamp(new T.SpotLight('#ffdcae', tall ? 52 : 46, 12, tall ? .6 : .42, .95, 1.7), 0, 4.5, 3.9, [0, .7, -.2]); shadow(key);
  if (!tall) for (const s of [-1, 1]) lamp(new T.SpotLight('#ffe0b8', 62, 8, .5, .95, 1.7), s * 1.93, 3.9, 2.5, [s * 1.93, .95, -.2]); // one on each bay
  lamp(new T.SpotLight('#86a3ff', 170, 14, .6, .8, 1.6), -6.4, 4.2, 3.4, [-1.6, .3, 0]);

  // ---- Shelves. Wide windows get two bays beside the set; tall ones get a single unit the set stands on.
  const card = std({map: load('boxes.webp'), roughness: .42, metalness: .05}), sheet = card.map; Object.assign(card, {emissive: new T.Color('#fff'), emissiveMap: sheet, emissiveIntensity: .38});
  const names = words(1024, 512, g => { g.fillStyle = '#ece9e1'; g.fillRect(0, 0, 1024, 512); g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillStyle = '#111113'; g.letterSpacing = '-2px'; g.font = '700 74px Manrope, Arial'; apps.forEach((p, i) => g.fillText(p.name, 256 + (i % 2) * 512, 68 + Math.floor(i / 2) * 128)); });
  const tag = std({map: names, roughness: .7}), strip = lens('#ffe6bf'), slots = [];
  const unit = (x, wide, rows, high, cells, spare) => {
    const g = new T.Group(); place(g, room, x, 0, -.1); contact(g, wide + .6, 1.2, 0, .004, .2, .85);
    place(box(wide, high, .03, M.back, .004), g, 0, high / 2, -.22);
    for (let i = 1; i < wide * 11; i++) place(box(.006, high - .04, .004, M.rubber, 0), g, -wide / 2 + i / 11, high / 2, -.203);
    for (const s of [-1, 1]) place(box(.04, high + .04, .5, M.walnut, .006), g, s * (wide / 2 + .02), high / 2 + .02, .03);
    place(box(wide + .08, .04, .52, M.walnut, .006), g, 0, high + .04, .03);
    rows.forEach(y => { place(box(wide, .03, .42, M.walnut, .004), g, 0, y, .02); place(box(wide, .055, .012, M.black, .003), g, 0, y - .006, .236); });
    for (const y of [...rows.slice(1).map(v => v - .017), high + .015]) place(plane(wide - .06, .014, strip), g, 0, y, .19, Math.PI / 2 + .5);
    cells.forEach(([i, cx, r]) => {
      const y = rows[r] + .016 + BH / 2, px = x + cx - (spare ? .15 : 0); slots[i] = new T.Vector3(px, y, .02);
      if (spare) for (let k = 0; k < 3; k++) { const s = new T.Mesh(carton(i), card); s.castShadow = s.receiveShadow = true; place(s, g, cx + .125 + k * (BD + .005), y, .04 - (k === 1 ? .014 : 0), 0, Math.PI / 2); }
      const slip = plane(.3, .075, tag), uv = slip.geometry.attributes.uv; for (let k = 0; k < 4; k++) uv.setXY(k, (i % 2 + uv.getX(k)) / 2, 1 - (Math.floor(i / 2) + 1 - uv.getY(k)) / 4);
      place(slip, g, px - x, rows[r] - .022, .2445);
    });
    return g;
  };
  let top, setAt;
  if (tall) {
    unit(0, 1.86, [.14, .86], 1.52, [0, 1, 2, 3, 4, 5, 6, 7].map(i => [i, (i % 4 - 1.5) * .452, i < 4 ? 1 : 0]), false);
    top = 1.58; setAt = [-.16, -.08];
  } else {
    [-1, 1].forEach((s, b) => unit(s * 1.93, 1.42, [.62, 1.34], 2.02, [0, 1, 4, 5].map((i, n) => [i + b * 2, (n % 2 - .5) * .7, n < 2 ? 1 : 0]), true));
    const c = new T.Group(); place(c, room, 0, 0, -.06); contact(c, 2.7, 1.2, 0, .004, .1, .9);
    place(box(2.3, .46, .52, M.walnut, .012), c, 0, .33, 0); place(box(2.18, .36, .03, M.black, .004), c, 0, .33, .25);
    for (let i = 0; i < 53; i++) place(box(.021, .35, .02, M.walnut, .004), c, -1.066 + i * .041, .33, .272);
    for (const x of [-1.05, 1.05]) for (const z of [-.18, .18]) place(cyl(.018, .1, M.black), c, x, .05, z);
    top = .56; setAt = [-.06, -.04];
  }

  // ---- The player and the television on it
  const deck = new T.Group(); place(deck, room, setAt[0], top, setAt[1]); const D = tall ? 1.02 : 1.22; deck.scale.setScalar(D);
  contact(deck, 1.4, .8, 0, .003, .06, .8);
  place(box(.76, .13, .46, M.gloss, .01), deck, 0, .075, 0); place(box(.77, .02, .47, M.alu, .004), deck, 0, .012, 0);
  place(box(.3, .046, .008, M.rubber, .004), deck, -.17, .098, .232); place(box(.306, .004, .01, M.alu, 0), deck, -.17, .0735, .232);
  for (let i = 0; i < 5; i++) place(box(.03, .016, .008, M.alu, .003), deck, .13 + i * .042, .042, .232);
  const read = {c: canvas(420, 84, () => {}), text: ''}; read.map = new T.CanvasTexture(read.c); read.map.colorSpace = T.SRGBColorSpace;
  read.say = text => { if (text === read.text) return; read.text = text; const g = read.c.getContext('2d'); g.fillStyle = '#0a0202'; g.fillRect(0, 0, 420, 84); g.shadowColor = '#ff3011'; g.shadowBlur = 12; g.fillStyle = '#ff5136'; g.font = '700 48px ui-monospace, Menlo, monospace'; g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillText(text, 210, 45); g.shadowBlur = 0; read.map.needsUpdate = true; };
  read.say('DGTL'); place(plane(.21, .042, lens('#fff', {map: read.map})), deck, .215, .098, .2325);
  const TW = 1.06, TH = .84, ty = .145 + TH / 2, tv = new T.Group(); place(tv, deck, 0, ty, 0);
  place(box(TW, TH, .34, M.set, .05, 4), tv, 0, 0, .05); place(box(TW * .8, TH * .78, .26, M.set, .07, 4), tv, 0, 0, -.13);
  place(box(.86, .665, .03, M.rubber, .05, 4), tv, -.055, .035, .213);
  const program = new Broadcast(GOLD), map = new T.CanvasTexture(program.canvas); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 4;
  const bulge = new T.PlaneGeometry(.8, .6, 24, 18), p = bulge.attributes.position; // the glass bows out a little
  for (let i = 0; i < p.count; i++) { const x = p.getX(i) / .4, y = p.getY(i) / .3; p.setZ(i, .026 * (1 - (x * x + y * y) / 2)); } bulge.computeVertexNormals();
  const screen = place(new T.Mesh(bulge, lens('#fff', {map})), tv, -.055, .035, .232); screen.userData.live = true;
  const shine = painted(256, 192, (g, w, h) => { const f = g.createLinearGradient(0, 0, w * .8, h); f.addColorStop(0, 'rgba(255,255,255,.17)'); f.addColorStop(.36, 'rgba(255,255,255,.035)'); f.addColorStop(.37, 'rgba(255,255,255,0)'); g.fillStyle = f; g.fillRect(0, 0, w, h); });
  const gloss = place(new T.Mesh(bulge, lens('#fff', {map: shine, transparent: true, depthWrite: false})), tv, -.055, .035, .235); gloss.userData.live = true;
  for (const [y, r] of [[.27, .032], [.17, .032]]) { place(cyl(r, .03, M.chrome, r * .9, 32), tv, .452, y, .232, Math.PI / 2); place(box(.005, r, .004, M.black, 0), tv, .452, y + r * .45, .249); }
  for (let i = 0; i < 9; i++) place(box(.07, .006, .006, M.rubber, 0), tv, .452, .06 - i * .018, .222);
  place(plane(.012, .012, lens('#ff4a28')), tv, .452, -.16, .2215); place(plane(.17, .078, new T.MeshBasicMaterial({map: load('dgtl.svg'), transparent: true, toneMapped: false, depthWrite: false})), tv, -.055, -.355, .2215);
  const spill = lamp(new T.PointLight('#fff', 3.2, 4.2, 1.6), setAt[0], top + ty, .95);

  // ---- Neon: the studio's own sign, in the same strokes, over the set
  const sign = new T.Group(), S = tall ? .0014 : .00195, sy = tall ? 3.16 : 2.63, drop = tall ? .37 : .56, sm = tall ? .74 : 1;
  const letters = [
    [[221.8, 304.6], [152, 304.6], [117, 436.6], [177, 436.6], [222, 430], [254, 409], [276, 376], [280, 344], [262, 314], [221.8, 304.6]],
    [[482, 327], [462, 309], [424, 302], [384, 304], [345, 330], [322, 364], [316, 398], [328, 426], [352, 440], [390, 441], [430, 432], [450, 418], [462, 376], [398, 376]],
    [[516, 304.6], [648, 304.6]], [[582, 304.6], [545, 446]], [[696, 296], [656, 436.6], [769, 436.6]]
  ], bolt = lens(GOLD), tube = lens('#fff6e0');
  const neon = (pts, mat) => {
    const curve = new T.CatmullRomCurve3(pts.map(([x, y]) => new T.Vector3((x - 570) * S, (374 - y) * S, 0)), false, 'catmullrom', pts.length > 6 && pts.length !== 14 ? .5 : .06);
    const m = new T.Mesh(new T.TubeGeometry(curve, pts.length * 14, .0125, 10), mat); m.userData.live = true; sign.add(m);
    place(new T.Mesh(new T.TubeGeometry(curve, pts.length * 14, .024, 8), M.black), sign, 0, 0, -.045);
  };
  letters.forEach(l => neon(l, tube)); neon([[952, 372], [1024, 372], [826, 566], [955, 190], [764, 372], [838, 372]], bolt); place(sign, room, 0, sy, -.26);
  const outlined = (text, w, size, gap, ink, halo, core) => words(w, 300, g => { // letters bent from one tube
    const set = k => Object.assign(k, {textBaseline: 'middle', textAlign: 'center', lineJoin: 'round', font: `700 ${size}px Manrope, Arial`, letterSpacing: gap + 'px'});
    const line = canvas(w, 300, k => { set(k); k.lineWidth = 13; k.strokeStyle = '#fff'; k.strokeText(text, w / 2 + gap / 2, 158); k.globalCompositeOperation = 'destination-out'; k.fillText(text, w / 2 + gap / 2, 158); });
    const inked = c => canvas(w, 300, k => { k.drawImage(line, 0, 0); k.globalCompositeOperation = 'source-in'; k.fillStyle = c; k.fillRect(0, 0, w, 300); });
    g.shadowColor = halo; for (const b of [50, 26, 12]) { g.shadowBlur = b; g.drawImage(inked(ink), 0, 0); } g.shadowBlur = 0; g.drawImage(inked(core), 0, 0);
  });
  const sub = lens('#fff', {map: outlined('Software', 1300, 190, 10, '#ffcf6a', '#ffb52e', '#fff3d6'), transparent: true, depthWrite: false});
  place(plane(1.56 * sm, .36 * sm, sub), room, 0, sy - drop, -.33).userData.live = true;
  glow(scene, '#ffe9bd', [2.7, 1.2], -.2, sy, -.2, .3); const flare = glow(scene, '#ffc42e', [1.1 * sm, 1.5 * sm], .62 * sm, sy, -.18, .5); glow(scene, '#ffc42e', [2.3 * sm, .8 * sm], 0, sy - drop, -.2, .2);
  lamp(new T.PointLight('#ffe3b0', 4, 5, 1.7), -.3, sy, .15); lamp(new T.PointLight('#ffc02a', 5, 5, 1.7), .7, sy, .2);

  // ---- The way back to the studio on the left, the arcade on the right
  const spots = [], hit = (href, x, y, z, w, h, d) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d)); m.position.set(x, y, z); m.updateMatrixWorld(); m.userData.what = {href}; spots.push(m); };
  if (!tall) {
    const door = new T.Group(); place(door, room, -3.3, 0, -.34);
    const pane = painted(256, 512, (g, w, h) => { const f = g.createLinearGradient(0, 0, 0, h); f.addColorStop(0, '#8fa6ea'); f.addColorStop(.5, '#d9b27c'); f.addColorStop(1, '#3a2f2a'); g.fillStyle = f; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(10,12,22,.5)'; for (const [x, y, a, b] of [[20, 300, 70, 160], [120, 250, 44, 210], [180, 330, 60, 130]]) { g.filter = 'blur(9px)'; g.fillRect(x, y, a, b); } g.filter = 'none'; });
    place(box(.96, 2.16, .1, M.steel, .01), door, 0, 1.08, 0); place(plane(.78, 1.98, lens('#fff', {map: pane, color: '#8c8c8c'})), door, 0, 1.06, .052);
    for (const y of [.74, 1.4]) place(box(.78, .035, .03, M.black, .004), door, 0, y, .06); place(box(.035, 1.98, .03, M.black, .004), door, 0, 1.06, .06);
    place(rod([.33, .9, .1], [.33, 1.24, .1], .012, M.chrome), door, .33, 1.07, .1);
    const plate = words(700, 150, (g, [logo]) => { g.fillStyle = '#0b0b0c'; g.fillRect(0, 0, 700, 150); if (logo) g.drawImage(logo, 78, 34, 82 * 987 / 453, 82); g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.letterSpacing = '-2px'; g.font = '700 76px Manrope, Arial'; g.fillText('Studios', 288, 79); }, ['dgtl.svg']);
    place(box(.98, .23, .12, M.black, .006), door, 0, 2.36, .02); place(plane(.94, .201, lens('#fff', {map: plate})), door, 0, 2.36, .0815);
    lamp(new T.PointLight('#a9b8ff', 5, 3.2, 1.7), -3.3, 1.2, .5); hit('https://dgtlmedia.io/', -3.3, 1.2, -.3, 1, 2.5, .2);
    const red = lens('#fff', {map: outlined('ARCADE', 1200, 200, 14, '#ff4a28', '#ff3a1c', '#ffd9c4'), transparent: true, depthWrite: false});
    place(plane(1.04, .26, red), room, 3.3, 1.72, -.33).userData.live = true; glow(scene, '#ff4a24', [1.8, .9], 3.24, 1.72, -.2, .3); lamp(new T.PointLight('#ff5a38', 7, 3.6, 1.7), 3.6, 1.6, .5);
    const plinth = new T.Group(); place(plinth, room, 3.24, 0, .02); plinth.scale.set(.84, 1, .84); place(box(1.22, .62, .46, M.black, .012), plinth, 0, .31, 0); place(box(1.26, .03, .5, M.walnut, .004), plinth, 0, .635, 0); contact(plinth, 1.8, 1, 0, .004, .05, .85);
    games.forEach((k, i) => { const g = new T.Group(), pic = load('cart-' + k + '.webp'); place(box(.36, .37, .05, std({color: shells[i], roughness: .42, metalness: i === 2 ? .5 : 0}), .02), g, 0, .185, 0); for (let n = 0; n < 5; n++) place(box(.2, .006, .004, M.rubber, 0), g, 0, .325 + n * .008, .0255); place(plane(.318, .28, std({map: pic, roughness: .5, emissive: '#fff', emissiveMap: pic, emissiveIntensity: .35})), g, 0, .165, .0262); g.scale.set(1, .84, 1); place(g, plinth, (i - 1) * .4, .65, .05, -.2); hit('https://dgtl.pics/#' + k, 3.24 + (i - 1) * .34, .84, .05, .38, .4, .16); });
    hit('https://dgtl.pics/', 3.24, 1.72, -.3, 1.3, .4, .1);
  }
  bake(room);

  // ---- The boxes you can pick up, and the tape that comes out
  const boxes = apps.map((a, i) => {
    const g = new T.Group(), own = card.clone(), m = new T.Mesh(carton(i), own); m.castShadow = m.receiveShadow = true; g.add(m); g.userData = {what: {box: i}, home: slots[i], own};
    g.position.copy(slots[i]); g.rotation.y = .14; scene.add(g); spots.push(g); return g;
  });
  const tape = new T.Group(), label = words(512, 128, () => {}), sticker = std({map: label, roughness: .6});
  place(box(.262, .036, .15, M.black, .006), tape); place(plane(.2, .024, sticker), tape, 0, 0, .0757); place(plane(.17, .08, std({color: '#e9e6dc', roughness: .7})), tape, 0, .0186, 0, -Math.PI / 2); for (const x of [-.055, .055]) place(cyl(.022, .003, M.rubber, .022, 24), tape, x, .0195, 0);
  tape.visible = false; scene.add(tape);
  const write = i => { const g = label.image.getContext('2d'); g.fillStyle = '#ece9e1'; g.fillRect(0, 0, 512, 128); g.fillStyle = apps[i].accent || GOLD; g.fillRect(0, 0, 70, 128); g.fillStyle = '#111'; g.textBaseline = 'middle'; g.font = '800 72px Manrope, Arial'; g.letterSpacing = '-2px'; g.fillText(apps[i].name, 92, 68, 400); label.needsUpdate = true; };
  const screenHit = new T.Mesh(new T.BoxGeometry(TW * D, (TH + .15) * D, .3)); screenHit.position.set(setAt[0], top + ty * D, setAt[1] + .1); screenHit.updateMatrixWorld(); screenHit.userData.what = {tv: true}; spots.push(screenHit);
  const mouth = new T.Vector3(setAt[0] - .17 * D, top + .098 * D, setAt[1] + .2 * D), stand = tall ? new T.Vector3(.7, top + BH / 2 + .002, .1) : new T.Vector3(.93, top + BH / 2 + .002, .02);
  const glass = new T.Vector3(setAt[0] - .055 * D, top + (ty + .035) * D, setAt[1] + .25 * D);
  return {scene, floor, mirror, boxes, tape, write, mouth, stand, glass, spots, program, map, read, spill, bolt, flare, key, waits};
}

function open() {
  const small = Math.min(screen.width, screen.height) < 600;
  const renderer = new T.WebGLRenderer({canvas: view, antialias: true, powerPreference: 'high-performance'});
  renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  const manager = new T.LoadingManager(), pictures = new Promise(r => { manager.onLoad = r; }), loader = new T.TextureLoader(manager), kept = {};
  const load = f => kept[f] ||= Object.assign(loader.load(url(f)), {colorSpace: T.SRGBColorSpace, anisotropy: 8});
  const around = (() => { // what the glossy things reflect
    const s = new T.Scene(), b = (w, h, c, k, ...at) => place(plane(w, h, new T.MeshBasicMaterial({color: new T.Color(c).multiplyScalar(k), side: T.DoubleSide})), s, ...at);
    s.add(new T.Mesh(new T.BoxGeometry(14, 6, 14), new T.MeshBasicMaterial({color: '#0b0b0e', side: T.BackSide})));
    for (const z of [-3, 0, 3]) b(2, 3, '#7f9bff', 2.4, -6.8, 1, z, 0, Math.PI / 2);
    b(3, .8, '#ffd27a', 5, 0, 1, -6.8); b(6, .25, '#ffe3bd', 7, 0, 2.9, -1, Math.PI / 2); b(1.4, 1.4, '#ff7a56', 5, 6.8, 0, -2, 0, -Math.PI / 2); b(6, .3, '#fff', 3, 0, 2.9, 4, Math.PI / 2);
    const p = new T.PMREMGenerator(renderer), t = p.fromScene(s, .03).texture; p.dispose(); return t;
  })();
  const camera = new T.PerspectiveCamera(34, 1, .05, 60); camera.layers.enable(1);
  let ratio = Math.min(devicePixelRatio || 1, small ? 1.75 : 2), W = 0, H = 0, tall = null, s, clock = 0, lookX = 0, lookY = 0, toX = 0, toY = 0, dive = 0, leaving = '';
  let raf = 0, then = 0, seen = true, slow = 0, count = 0, drawn = 0, shown = -1;
  const eye = new T.Vector3(), aim = new T.Vector3(), V = new T.Vector3(), A = new T.Vector3();

  function resize() {
    W = store.clientWidth; H = store.clientHeight; if (!W || !H) return;
    const now = matchMedia('(max-width: 800px), (max-aspect-ratio: 1)').matches;
    if (now !== tall) { tall = now; s = furnish({tall, small, load}); s.scene.environment = around; s.scene.environmentIntensity = .42; s.write(Math.max(0, on)); if (on >= 0) seat(on); }
    renderer.setPixelRatio(ratio); renderer.setSize(W, H, false); camera.aspect = W / H;
    if (s.mirror) renderer.getDrawingBufferSize(s.mirror.uniforms.screen.value);
    // The room fills the window down to the words, which sit over the empty floor.
    const k = Math.tan(T.MathUtils.degToRad(17)) * 2, use = tall ? {w: 2.2, h: 5.38, y: 1.17} : {w: 7.95, h: 4.72, y: 1.0};
    const d = Math.max(use.h / k, use.w / (k * W / H)); aim.set(0, use.y, 0); eye.set(0, tall ? 1.75 : 1.5, d);
    if (tall) aim.y = use.y + (d * k - use.h) * .12;
    renderer.shadowMap.needsUpdate = true; wake();
  }

  // ---- What is playing. at: when it was picked. auto: the shop changes tapes by itself until someone picks.
  let on = -1, before = -1, at = 0, auto = !still.matches, paused = still.matches, hot = -1, held = 0;
  const LOAD = 2.3, STAY = 10;
  const now = find('#store-now'), keys = find('#store-keys'), pause = find('#store-pause'), said = find('#store-said');
  const buttons = apps.map((a, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = a.vol; b.title = a.name; b.setAttribute('aria-label', 'Play ' + a.name); b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => play(i, true)); for (const [e, v] of [['pointerenter', i], ['focus', i], ['pointerleave', -1], ['blur', -1]]) b.addEventListener(e, () => { hot = v; wake(); });
    const li = document.createElement('li'); li.append(b); keys.append(li); return b;
  });
  function caption(i) {
    const a = apps[i], m = window.DGTL_SUITE?.apps.find(x => x.slug === a.slug);
    now.querySelector('.now-kind').textContent = `Vol. ${a.vol} · ${a.kind}` + (m?.version ? ` · v${m.version}` : '');
    now.querySelector('.now-name').textContent = a.name; now.querySelector('.now-tag').textContent = a.tag;
    const go = now.querySelector('.now-go'); go.href = a.href; go.firstChild.textContent = 'See ' + a.name + ' '; now.style.setProperty('--ink', a.accent || 'var(--gold)');
    buttons.forEach((b, n) => b.setAttribute('aria-pressed', String(n === i)));
  }
  document.addEventListener('dgtl-suite-ready', () => on >= 0 && caption(on));
  function seat(i) { s.boxes.forEach((b, n) => { b.position.copy(n === i ? s.stand : b.userData.home); b.rotation.set(0, n === i ? -.28 : .14, 0); }); }
  function play(i, chosen) {
    if (chosen) { auto = false; if (i === on) return; said.textContent = 'Now playing ' + apps[i].name + '. ' + apps[i].tag; }
    before = on; on = i; at = clock; s.write(i); caption(i);
    if (still.matches) { seat(i); at = clock - LOAD - 7; }
    wake();
  }
  function setPaused(v) { paused = v; pause.setAttribute('aria-pressed', String(v)); pause.setAttribute('aria-label', v ? 'Play the television' : 'Pause the television'); wake(); }
  pause.addEventListener('click', () => { if (paused) at = Math.max(at, clock - 40); setPaused(!paused); }); setPaused(paused);
  function move(dt) {
    const u = clock - at, k = 1 - Math.exp(-dt * 7);
    s.boxes.forEach((b, i) => {
      if (i === on && !still.matches) { // off the shelf, over the counter, turned to face the room
        const f = part(u, 0, 1.15); if (u > 1.5) { b.position.copy(s.stand); b.rotation.y = -.28; return; }
        V.lerpVectors(b.userData.home, s.stand, f); V.z += Math.sin(f * Math.PI) * .85; V.y += Math.sin(f * Math.PI) * .22; b.position.copy(V); b.rotation.y = mix(.14, Math.PI * 2 * Math.sign(s.stand.x - b.userData.home.x || 1) - .28, f);
      } else if (i !== on) {
        V.copy(b.userData.home); if (i === hot) { V.z += .1; V.y += .02; }
        if (still.matches) b.position.copy(V); else { if (i === before && u < .8 && b.position.distanceTo(V) > .25) V.z += .5; b.position.lerp(V, k); }
        b.rotation.y = b.rotation.y % (Math.PI * 2); b.rotation.y += (.14 - b.rotation.y) * (still.matches ? 1 : k);
      }
      b.userData.own.emissiveIntensity += ((i === hot || i === on ? .62 : .38) - b.userData.own.emissiveIntensity) * k;
    });
    s.tape.visible = !still.matches && on >= 0 && u > .85 && u < 2.2;
    if (s.tape.visible) {
      const out = part(u, .85, 1.3), go = part(u, 1.2, 1.75), put = part(u, 1.75, 2.15);
      A.copy(s.stand); A.y += mix(.1, BH / 2 + .12, out); V.copy(s.mouth); V.z += .26; s.tape.position.lerpVectors(A, V, go); s.tape.position.z += Math.sin(go * Math.PI) * .22 + (out - go) * .05 - put * .3; s.tape.rotation.set((1 - go) * 1.2, (1 - go) * -.5, 0);
    }
    s.read.say(on < 0 ? 'DGTL' : u < 1.6 ? 'LOAD' : u < LOAD ? 'TAPE IN' : paused ? 'PAUSE' : 'PLAY ' + apps[on].vol);
  }

  // ---- Leaving through the screen
  function leave(href) { if (still.matches) { location.assign(href); return; } leaving = href; dive = clock; store.classList.add('leaving'); wake(); setTimeout(() => location.assign(href), 760); }
  const plain = e => !(e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) && !e.button;
  now.querySelector('.now-go').addEventListener('click', e => { if (plain(e) && root.classList.contains('store-live') && seen) { e.preventDefault(); leave(e.currentTarget.href); } });
  addEventListener('pageshow', e => { if (e.persisted) { leaving = ''; store.classList.remove('leaving'); wake(); } });

  // ---- Pointer. The page keeps its own scrolling; the room only looks and clicks.
  const ray = new T.Raycaster(), spot = new T.Vector2();
  const under = e => { const r = view.getBoundingClientRect(); spot.set((e.clientX - r.left) / W * 2 - 1, 1 - (e.clientY - r.top) / H * 2); ray.setFromCamera(spot, camera); let o = ray.intersectObjects(s.spots, true)[0]?.object; while (o && !o.userData.what) o = o.parent; return o?.userData.what; };
  store.addEventListener('pointermove', e => { if (e.pointerType === 'touch') return; toX = e.clientX / W * 2 - 1; toY = e.clientY / H * 2 - 1; if (e.target === view) { const w = under(e); hot = w?.box ?? -1; view.style.cursor = w ? 'pointer' : ''; } wake(); });
  store.addEventListener('pointerleave', () => { toX = toY = 0; hot = -1; wake(); });
  view.addEventListener('click', e => { const w = under(e); if (!w) return; if (w.href) location.assign(w.href); else if (w.tv) on >= 0 && leave(apps[on].href); else w.box === on ? leave(apps[on].href) : play(w.box, true); });

  // ---- Frame
  function wake() { if (!raf && seen && !document.hidden && s) { then = performance.now(); raf = requestAnimationFrame(frame); } }
  function frame(t) {
    raf = 0; const gap = (t - then) / 1000, dt = clamp(gap, .001, .05); then = t; if (!paused || clock - at < LOAD || leaving) clock += dt; else held += dt;
    const u = clock - at; if (auto && !paused && !leaving && on >= 0 && u > LOAD + STAY) play((on + 1) % apps.length);
    const soft = still.matches ? 1 : 1 - Math.exp(-dt * 4); lookX += (toX - lookX) * soft; lookY += (toY - lookY) * soft;
    const sway = still.matches ? 0 : tall ? .1 : .5; camera.position.set(eye.x + lookX * sway, eye.y - lookY * sway * .3, eye.z); V.copy(aim);
    if (leaving) { const f = part(clock - dive, 0, .8); camera.position.lerp(A.copy(s.glass).setZ(s.glass.z + .75), f); V.lerp(s.glass, f); }
    camera.lookAt(V); camera.updateProjectionMatrix(); camera.updateMatrixWorld(); move(dt);
    if (on >= 0 && (drawn < 5 || clock - shown > .038 || clock < shown)) { shown = clock; s.program.draw(apps[on], still.matches ? 7 : u - LOAD, still.matches); s.map.needsUpdate = true; s.spill.intensity = 3 + Math.sin(clock * 7.3) * Math.sin(clock * 3.1) * .7; }
    if (u < 2 || drawn < 5 || drawn % 30 === 0) renderer.shadowMap.needsUpdate = true;
    s.mirror?.render(renderer, s.scene, camera, s.floor); renderer.render(s.scene, camera); drawn++;
    if (gap < .2) { slow += gap; count++; }
    if (count === 50) { // can't keep up: fewer pixels first, then no reflection
      const mean = slow / count; slow = count = 0;
      if (mean > .04) { if (ratio > 1) { ratio = Math.max(1, ratio * .78); resize(); } else if (s.mirror) { s.mirror.uniforms.wet.value = 0; s.mirror = null; } else if (ratio > .7) { ratio = .7; resize(); } }
    }
    const settling = Math.abs(toX - lookX) + Math.abs(toY - lookY) > .004 || drawn < 8 || hot >= 0 || s.boxes.some((b, i) => i !== on && b.position.distanceToSquared(b.userData.home) > 1e-6);
    if (!raf && seen && !document.hidden && (settling || !paused || leaving || u < LOAD)) raf = requestAnimationFrame(frame);
  }
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; root.classList.toggle('in-store', e.intersectionRatio > .12); if (seen) wake(); else { cancelAnimationFrame(raf); raf = 0; } }, {threshold: [0, .12, .2]}).observe(store);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else wake(); });
  view.addEventListener('webglcontextlost', e => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; s = null; root.classList.remove('store-live'); });
  new ResizeObserver(() => { if (store.clientWidth !== W || store.clientHeight !== H) resize(); }).observe(store);

  resize(); play(0); clock = LOAD + .6; at = 0; seat(0); // the first tape is already in
  Promise.all([Promise.race([Promise.all([pictures, ...s.waits, renderer.compileAsync(s.scene, camera).catch(() => {})]), new Promise(r => setTimeout(r, 9000))])]).then(() => { if (!s) return; s.write(on); drawn = 0; wake(); requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('store-live'))); });
  // For checking by hand: dgtlStore.step(3) runs three seconds at once, dgtlStore.play(4) puts a tape in.
  window.dgtlStore = {play: i => play(i, true), step: secs => { for (let i = 0; i < secs * 25; i++) { cancelAnimationFrame(raf); slow = count = 0; then = 0; frame(40); } root.classList.add('store-live'); }, get state() { return {on, clock, auto, paused, seen, ratio, tall, mirror: !!s?.mirror, raf}; }};
}
try { open(); } catch (e) { console.warn('The store stays a picture:', e); root.classList.remove('store-live'); }
