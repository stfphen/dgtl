// The software floor: the hero of the home page. Click a box and it comes off the desk and opens that app's page.
// The middle monitor shows a short picture of each app in turn. The room is the web and software floor of the DGTL tower
// at dgtl.wiki, made from the same parts, and that floor links here.
// The page works without this file: the words, the links and a still picture of the room are in index.html.
import * as T from './three.min.js';
import {rand, painted, canvas, brick, concrete, wood, place, box, cyl, ball, ring, plane, pipe, rod, turned, contact, glow, bake, Mirror} from './kit.js';
import {Broadcast} from './programs.js';

const find = q => document.querySelector(q), url = f => new URL(f, import.meta.url).href;
const store = find('#store'), view = find('#store-view'), root = document.documentElement;
const still = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t;
const ease = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2, part = (t, a, b) => ease(clamp((t - a) / (b - a), 0, 1));
const css = n => getComputedStyle(root).getPropertyValue(n).trim();
const GOLD = css('--gold'), TEAL = '#5ac8b4', std = o => new T.MeshStandardMaterial(o);

// The apps are read from the list further down the page, so each name and line is written once.
const apps = Array.from(document.querySelectorAll('#apps .app-row')).map(li => ({
  slug: li.id, name: li.querySelector('h3').textContent.trim(), href: li.querySelector('a').href, accent: li.id === 'oction-studio' ? TEAL : ''
}));

// ---- Boxes: eight fronts and spines on one sheet, 440 and 106 wide, 713 tall, four to a row.
const SHEET = [2184, 1426], CELL = 546, FRONT = 440, TALL = 713, BW = .365, BH = BW * TALL / FRONT, BD = BW * 106 / FRONT;
function carton(i) {
  const g = new T.BoxGeometry(BW, BH, BD), uv = g.attributes.uv, x = (i % 4) * CELL, y = Math.floor(i / 4) * TALL;
  const fit = (face, x0, x1, y0 = y + 2, y1 = y + TALL - 2) => { for (let k = face * 4; k < face * 4 + 4; k++) uv.setXY(k, (x0 + uv.getX(k) * (x1 - x0)) / SHEET[0], 1 - (y0 + (1 - uv.getY(k)) * (y1 - y0)) / SHEET[1]); };
  const front = [x + 2, x + FRONT - 1], spine = [x + FRONT + 1, x + CELL - 2];
  fit(0, ...spine); fit(1, ...spine); fit(4, ...front); fit(5, ...front); for (const f of [2, 3]) fit(f, x + 200, x + 210, y + 6, y + 12);
  return g;
}

// Code on a monitor: a tall page of it, so the screen can scroll.
const LINES = 96, codePage = (tone, seed) => {
  let n = seed; const rnd = () => ((n = (n * 16807) % 2147483647) - 1) / 2147483646;
  const inks = [['#f0cf50', '#8fb7ff', '#e6e3da', '#7bc47f'], ['#c792ea', '#82aaff', '#d6deeb', '#ecc48d']][tone], t = painted(512, LINES * 16, (g, w, h) => {
    g.fillStyle = '#0d0f14'; g.fillRect(0, 0, w, h); let deep = 0;
    for (let i = 0; i < LINES; i++) {
      const y = i * 16 + 5; g.globalAlpha = 1; g.fillStyle = '#39404f'; g.fillRect(16, y, 14, 5); if (rnd() < .1) continue;
      deep = clamp(deep + (rnd() < .4 ? 1 : rnd() < .45 ? -1 : 0), 0, 4); g.globalAlpha = .92;
      for (let k = 0, x = 48 + deep * 20; k < 1 + rnd() * 5 && x < w - 70; k++) { const long = 14 + rnd() * 74; g.fillStyle = inks[rnd() * 4 | 0]; g.fillRect(x, y, long, 6); x += long + 9; }
    }
    g.globalAlpha = 1;
  });
  t.wrapT = T.RepeatWrapping; return t;
};

// The room is the web and software floor of the DGTL tower (dgtl.wiki, wiki/web.js): dark brick, a long oak desk, code on the
// monitors and a rack of servers. Wide windows get the boxes in a row on the desk, tall ones on a shelf unit under the monitors.
function furnish({tall, small, load}) {
  const scene = new T.Scene(); scene.background = new T.Color('#050506'); scene.fog = new T.FogExp2('#07080b', .03);
  const room = new T.Group(); scene.add(room);
  const lens = (color, o = {}) => new T.MeshBasicMaterial({color, toneMapped: false, ...o});
  const lamp = (light, x, y, z, to) => { light.position.set(x, y, z); scene.add(light); if (to) { light.target.position.set(...to); scene.add(light.target); } return light; };
  const wallBrick = brick([14.7, 3.9]), slab = concrete([4.6, 3.4]), waits = [], BACK = -2.4;
  const M = {
    wall: std({map: wallBrick.color, bumpMap: wallBrick.height, bumpScale: 3, roughness: .74, color: '#8d909c'}),
    black: std({color: '#121214', roughness: .52, metalness: .2}), rubber: std({color: '#0b0b0c', roughness: .86}), steel: std({color: '#4a4c53', metalness: .6, roughness: .5}),
    chrome: std({color: '#d5d7dc', metalness: 1, roughness: .16}), alu: std({color: '#a9abb1', metalness: .95, roughness: .34}), oak: std({map: wood('#8a633c', '#3d2411'), roughness: .56}),
    back: std({color: '#17181c', roughness: .8}), duct: std({color: '#6d7076', metalness: .85, roughness: .42}), leather: std({color: '#1c1613', roughness: .42}),
    shade: std({color: '#0f0f11', roughness: .3, metalness: .4, side: T.DoubleSide}), leaf: std({color: '#2f5136', roughness: .55, side: T.DoubleSide}), pot: std({color: '#77736b', roughness: .85}), paper: std({color: '#d9d7d1', roughness: .7})
  };
  const words = (w, h, paint) => { // painted once the font is in
    const c = canvas(w, h, () => {}), t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
    waits.push(Promise.resolve(document.fonts?.load('800 60px Manrope')).catch(() => {}).then(() => { const g = c.getContext('2d'); g.clearRect(0, 0, w, h); paint(g); t.needsUpdate = true; })); return t;
  };

  // ---- Shell
  const mirror = small ? null : new Mirror(1024), floorMat = std({map: slab.color, roughnessMap: slab.rough, roughness: .92}); if (mirror) { mirror.dress(floorMat); mirror.uniforms.wet.value = 1.5; }
  const floor = plane(22, 15, floorMat); floor.receiveShadow = true; place(floor, scene, 0, 0, 5.1, -Math.PI / 2);
  const wall = plane(22, 5.8, M.wall); wall.receiveShadow = true; place(wall, room, 0, 2.9, BACK); place(box(22, .13, .03, M.black, .004), room, 0, .065, BACK + .02);
  place(cyl(.24, 22, M.duct, .24, 32), room, 0, 3.72, BACK + .5, 0, 0, Math.PI / 2); for (let x = -9.4; x < 10; x += 1.5) place(ring(.243, .012, M.duct, 32), room, x, 3.72, BACK + .5, 0, Math.PI / 2);
  for (const x of tall ? [-1.25] : [-2.7, 2.75]) { place(box(.05, 5.8, .24, M.steel, 0), room, x, 2.9, BACK + .22); for (const z of [.1, .34]) place(box(.26, 5.8, .025, M.steel, 0), room, x, 2.9, BACK + z); }
  scene.add(new T.HemisphereLight('#7283b8', '#3a2c20', .5));

  // ---- The servers, with their cables up to the duct
  const leds = ['#6dffa0', '#6dffa0', '#6dffa0', '#6dffa0', '#ffc94a', '#6db4ff'].map((c, i) => ({m: lens(c), c: new T.Color(c), f: 1.3 + i * .83, p: i * 1.7}));
  const rack = (x, z, n, high = 1, way = -1) => {
    const g = new T.Group();
    for (let k = 0; k < n; k++) {
      const cx = (k - (n - 1) / 2) * .88; place(box(.8, 2.24, .86, M.black, .012), g, cx, 1.14, 0); place(box(.7, 2.1, .02, M.rubber, .004), g, cx, 1.14, .43);
      for (let r = 0; r < 15; r++) {
        const y = .24 + r * .131, light = r % 5 === 4; place(box(.68, light ? .118 : .108, .016, light ? M.steel : M.black, .004), g, cx, y, .445);
        for (let q = 0; q < 9; q++) place(box(.022, .05, .004, M.rubber, 0), g, cx - .28 + q * .03, y, .4545);
        for (let q = 0; q < 4; q++) place(plane(.02, .02, leds[rand() * leds.length | 0].m), g, cx + .12 + q * .046, y, .4555);
      }
    }
    g.scale.y = high; place(g, room, x, 0, z); contact(room, n * .88 + .9, 1.9, x, .005, z + .2, .9);
    ['#d94530', '#e7c24b', '#5f8fd6', '#6dbf7a'].map(c => std({color: c, roughness: .5})).forEach((m, i) => { for (const o of [0, .24]) { const a = x - .3 + i * .06 + o, t = 2.27 * high; place(pipe([[a, t, z], [a + way * .06, t + .4, z - .05], [a + way * .22, t + .85, z - .16], [a + way * .8, 3.6 + i * .012, BACK + .3]], .012, m, 26), room); } });
    glow(scene, '#5ce0a0', [n * 1.25, 2.8], x, 1.25, z + .6, .18); lamp(new T.PointLight('#6fe7ae', tall ? 4 : 7, 4.5, 1.7), x, 1.4, z + 1.1);
  };
  tall ? rack(.95, -1.7, 1, 1.1, 1) : rack(3.95, -1.55, 2, 1.06);

  // ---- Monitors. The one in the middle shows the apps, the others are full of code.
  const program = new Broadcast(GOLD), map = new T.CanvasTexture(program.canvas); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 4; map.repeat.y = .8333; map.offset.y = .0667;
  const pages = [], monitor = (x, y, z, w, h, ry, tone) => {
    const g = new T.Group(); place(box(w + .03, h + .03, .028, M.black, .008), g); place(box(w * .5, h * .5, .05, M.black, .01), g, 0, 0, -.03);
    let face = map; if (tone >= 0) { face = codePage(tone, 91 + pages.length * 37); const shown = h / w * 32; face.repeat.y = shown / LINES; pages.push({t: face, every: .5 + pages.length * .17, from: pages.length * 11}); }
    const s = place(plane(w, h, lens(tone >= 0 ? '#dcdcdc' : '#fff', {map: face})), g, 0, 0, .0152); s.userData.live = true; return place(g, room, x, y, z, 0, ry);
  };

  // ---- The furniture, and where each box stands on it
  const slots = [], turns = [], SC = tall ? 1 : 1.24, tagged = words(1024, 512, g => { g.fillStyle = '#ece9e1'; g.fillRect(0, 0, 1024, 512); g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillStyle = '#111113'; g.letterSpacing = '-2px'; g.font = '700 74px Manrope, Arial'; apps.forEach((p, i) => g.fillText(p.name, 256 + (i % 2) * 512, 68 + Math.floor(i / 2) * 128)); }), slipMat = std({map: tagged, roughness: .7});
  const slip = (i, x, y, z) => { const m = plane(.3, .075, slipMat), uv = m.geometry.attributes.uv; for (let k = 0; k < 4; k++) uv.setXY(k, (i % 2 + uv.getX(k)) / 2, 1 - (Math.floor(i / 2) + 1 - uv.getY(k)) / 4); place(m, room, x, y, z); };
  const mug = (x, y, z, c) => { const m = std({color: c, roughness: .35}); place(cyl(.036, .085, m, .038, 20), room, x, y + .0425, z); place(ring(.024, .006, m, 16), room, x + .042, y + .045, z); };
  let screenAt;
  if (tall) {
    const w = 1.86, rows = [.14, .86], high = 1.52; contact(room, w + .6, 1.2, 0, .004, .1, .85);
    place(box(w, high - .1, .02, M.back, .003), room, 0, high / 2 + .05, -.33);
    for (const x of [-1, 1]) for (const z of [-.3, .13]) place(box(.04, high, .04, M.black, .004), room, x * (w / 2 + .01), high / 2, z);
    for (const y of [...rows, high]) { place(box(w + .06, .04, .5, M.oak, .006), room, 0, y - .005, -.08); place(box(w + .02, .02, .02, M.black, .003), room, 0, y - .035, .14); }
    for (const y of [rows[1] - .028, high - .028]) place(plane(w - .08, .014, lens('#ffe6bf')), room, 0, y, .1, Math.PI / 2 + .5);
    for (let i = 0; i < 8; i++) { const x = (i % 4 - 1.5) * .452, y = rows[i < 4 ? 1 : 0]; slots[i] = new T.Vector3(x, y + .016 + BH / 2, -.05); turns[i] = .12; slip(i, x, y - .024, .1755); }
    const top = high + .016; place(box(.3, .014, .2, M.alu, .004), room, -.3, top + .007, -.12); place(box(.05, .2, .03, M.alu, .004), room, -.3, top + .1, -.16); monitor(-.3, top + .43, -.1, .96, .6, .06, -1);
    place(box(.24, .014, .18, M.alu, .004), room, .56, top + .007, -.12); place(box(.05, .2, .03, M.alu, .004), room, .56, top + .1, -.16); monitor(.56, top + .43, -.08, .4, .64, -.2, 0);
    screenAt = [-.3, top + .43, -.1, 1, .64];
  } else {
    const w = 5.3, top = .8, d = .95; contact(room, w + .8, d + .9, 0, .004, 0, .85);
    place(box(w, .05, d, M.oak, .008), room, 0, top - .025, 0); place(box(w - .2, .4, .02, M.black, .004), room, 0, .55, -d / 2 + .08);
    for (const x of [-1, 0, 1]) { for (const z of [-1, 1]) place(box(.05, top - .05, .05, M.black, .004), room, x * (w / 2 - .07), top / 2 - .025, z * (d / 2 - .07)); place(box(.04, .04, d - .18, M.black, .003), room, x * (w / 2 - .07), .12, 0); }
    for (let i = 0; i < 8; i++) { const x = (i - 3.5) * .605; slots[i] = new T.Vector3(x, top + BH * SC / 2 + .001, .1); turns[i] = .1 - x * .05; contact(room, .62, .3, x, top + .002, .1, .7); }
    place(box(4.5, .045, .045, M.black, .006), room, 0, 1.98, -.4); for (const x of [-2.1, -.85, .85, 2.1]) place(box(.045, 1.2, .045, M.black, .006), room, x, 1.4, -.4);
    monitor(0, 1.99, -.3, 1.14, .7125, 0, -1); monitor(-1.09, 1.98, -.26, .94, .6, .14, 0); monitor(1.09, 1.98, -.26, .94, .6, -.14, 1); monitor(-1.93, 1.99, -.14, .46, .74, .3, 1); monitor(1.93, 1.99, -.14, .46, .74, -.3, 0);
    screenAt = [0, 1.99, -.3, 1.2, .75]; mug(-2.5, top, .12, '#c9a23a'); mug(2.52, top, .2, '#36507e');
    for (const [x, c] of [[-1.55, '#8fb7ff'], [1.2, '#6dffa0']]) { place(box(.22, .46, .46, M.black, .012), room, x, .24, -.02); place(plane(.008, .34, lens(c)), room, x - .07, .25, .2105); place(plane(.05, .05, lens(c)), room, x + .04, .4, .2105); }
    const chair = (x, z, ry) => {
      const c = new T.Group(); for (let i = 0; i < 5; i++) { const a = i * 1.2566; place(rod([0, .1, 0], [Math.cos(a) * .3, .06, Math.sin(a) * .3], .018, M.alu, .012), c, Math.cos(a) * .15, .08, Math.sin(a) * .15); place(ball(.028, M.rubber, 12), c, Math.cos(a) * .3, .028, Math.sin(a) * .3); }
      place(cyl(.024, .36, M.chrome), c, 0, .28, 0); place(box(.5, .09, .48, M.leather, .04, 4), c, 0, .49, 0); place(box(.46, .56, .08, M.leather, .038, 4), c, 0, .9, .25, .16); place(rod([0, 0, 0], [0, .34, .03], .016, M.alu), c, 0, .6, .29);
      for (const s of [-.28, .28]) { place(box(.05, .03, .26, M.leather, .013), c, s, .7, .02); place(rod([0, 0, 0], [0, .2, 0], .011, M.alu), c, s, .6, .06); } contact(room, .95, .95, x, .005, z, .85); place(c, room, x, 0, z, 0, ry);
    };
    chair(-3.05, -.1, -2.3); chair(3.0, .15, 2.5);
    // A site being drawn on the whiteboard
    const drawn = painted(900, 560, (g, a, b) => {
      g.fillStyle = '#e9e7e0'; g.fillRect(0, 0, a, b); g.lineCap = g.lineJoin = 'round'; const pen = c => { g.strokeStyle = c; g.lineWidth = 5; }, sketch = (x, y, p, q) => { g.beginPath(); g.moveTo(x + 2, y - 3); g.lineTo(x + p, y + 2); g.lineTo(x + p - 2, y + q + 2); g.lineTo(x - 2, y + q); g.closePath(); g.stroke(); };
      pen('#22252c'); sketch(50, 60, 340, 430); sketch(74, 116, 292, 150); g.beginPath(); g.moveTo(74, 116); g.lineTo(366, 266); g.moveTo(366, 116); g.lineTo(74, 266); g.stroke(); for (let i = 0; i < 3; i++) sketch(74 + i * 102, 350, 86, 112); sketch(560, 62, 150, 286); for (let i = 0; i < 4; i++) sketch(576, 206 + i * 32, 118, 20);
      pen('#c0341f'); g.beginPath(); g.ellipse(220, 192, 92, 56, -.1, 0, 7); g.stroke(); g.beginPath(); g.moveTo(312, 176); g.quadraticCurveTo(420, 120, 520, 150); g.moveTo(498, 132); g.lineTo(522, 150); g.lineTo(496, 166); g.stroke();
      ['#f0cf50', '#f0cf50', '#8fc1ee', '#f3a0b4', '#f0cf50'].forEach((c, i) => { g.fillStyle = c; g.fillRect(600 + (i % 3) * 92, 400 + (i / 3 | 0) * 76, 72, 64); });
    }), easel = new T.Group();
    place(box(1.9, 1.2, .03, M.alu, .006), easel, 0, 1.45, 0); place(plane(1.84, 1.14, std({map: drawn, roughness: .4, color: '#b9bcc6'})), easel, 0, 1.45, .0165); for (const x of [-.98, .98]) { place(box(.04, 2, .04, M.alu, .004), easel, x, 1.05, 0); place(box(.04, .04, .6, M.alu, .004), easel, x, .06, 0); }
    place(easel, room, -4.05, 0, -1.5, 0, .34); contact(room, 2.4, 1, -4.05, .005, -1.5, .7);
    // A plant between the desk and the servers
    const plant = new T.Group(); place(turned([[0, 0], [.16, 0], [.21, .34], [.19, .36], [.18, .32], [0, .32]], M.pot, 32), plant);
    for (let i = 0; i < 15; i++) { const long = .55 + rand() * .4, geo = new T.PlaneGeometry(.1, long, 2, 7), q = geo.attributes.position, lean = .25 + rand() * .7; for (let k = 0; k < q.count; k++) { const u = q.getY(k) / long + .5, taper = Math.sin(Math.min(1, u * .8 + .18) * Math.PI); q.setXYZ(k, q.getX(k) * taper, u * long * Math.cos(u * lean), u * long * Math.sin(u * lean) + Math.abs(q.getX(k)) * .3); } geo.computeVertexNormals(); const m = new T.Mesh(geo, M.leaf); m.castShadow = true; place(m, plant, 0, .32, 0, 0, i * 2.4 + rand() * .5); }
    plant.scale.setScalar(1.3); place(plant, room, -2.7, 0, -1.55);
    for (const x of [-3.05, 3.1]) { const p = new T.Group(); place(turned([[.03, .2], [.045, .19], [.09, .12], [.2, 0], [.196, -.006]], M.shade, 40), p); place(ball(.045, lens('#ffe1b0'), 16), p, 0, .035, 0); place(rod([0, 0, 0], [0, 2.4, 0], .005, M.rubber), p, 0, 1.4, 0); place(p, room, x, 2.5, -.2); glow(scene, '#ffb36b', .95, x, 2.48, -.2, .5); }
  }

  // ---- Neon: the studio's sign, with Software in this floor's blue
  const S = tall ? .0014 : .00138, sx = tall ? 0 : -.8, sy = tall ? 2.83 : 2.76, sz = tall ? -.5 : -.42, sign = new T.Group();
  const letters = [
    [[221.8, 304.6], [152, 304.6], [117, 436.6], [177, 436.6], [222, 430], [254, 409], [276, 376], [280, 344], [262, 314], [221.8, 304.6]],
    [[482, 327], [462, 309], [424, 302], [384, 304], [345, 330], [322, 364], [316, 398], [328, 426], [352, 440], [390, 441], [430, 432], [450, 418], [462, 376], [398, 376]],
    [[516, 304.6], [648, 304.6]], [[582, 304.6], [545, 446]], [[696, 296], [656, 436.6], [769, 436.6]]
  ], tube = lens('#fff6e0'), bolt = lens(GOLD);
  const neon = (pts, mat) => {
    const curve = new T.CatmullRomCurve3(pts.map(([x, y]) => new T.Vector3((x - 570) * S, (374 - y) * S, 0)), false, 'catmullrom', pts.length > 6 && pts.length !== 14 ? .5 : .06);
    const m = new T.Mesh(new T.TubeGeometry(curve, pts.length * 14, .0105, 10), mat); m.userData.live = true; sign.add(m); place(new T.Mesh(new T.TubeGeometry(curve, pts.length * 14, .02, 8), M.black), sign, 0, 0, -.04);
  };
  letters.forEach(l => neon(l, tube)); neon([[952, 372], [1024, 372], [826, 566], [955, 190], [764, 372], [838, 372]], bolt); place(sign, room, sx, sy, sz);
  const blue = '#7fa8ff', text = words(1300, 300, g => { // letters bent from one tube
    const set = k => Object.assign(k, {textBaseline: 'middle', textAlign: 'center', lineJoin: 'round', font: '700 190px Manrope, Arial', letterSpacing: '10px'});
    const line = canvas(1300, 300, k => { set(k); k.lineWidth = 13; k.strokeStyle = '#fff'; k.strokeText('Software', 655, 158); k.globalCompositeOperation = 'destination-out'; k.fillText('Software', 655, 158); });
    const inked = c => canvas(1300, 300, k => { k.drawImage(line, 0, 0); k.globalCompositeOperation = 'source-in'; k.fillStyle = c; k.fillRect(0, 0, 1300, 300); });
    g.shadowColor = blue; for (const b of [50, 26, 12]) { g.shadowBlur = b; g.drawImage(inked(blue), 0, 0); } g.shadowBlur = 0; g.drawImage(inked('#dfe8ff'), 0, 0);
  });
  const tw = tall ? 1.16 : 1.94, tx = tall ? 0 : .72, tyy = tall ? sy - .36 : sy, softly = lens('#fff', {map: text, transparent: true, depthWrite: false});
  place(plane(tw, tw * 3 / 13, softly), room, tx, tyy, sz).userData.live = true;
  if (!tall) { place(box(3.7, .03, .03, M.black, .004), room, 0, sy - .33, sz - .06); for (const x of [-1.7, 1.7]) place(rod([0, 0, 0], [0, 2.4, 0], .006, M.steel), room, x, sy + .85, sz - .06); }
  glow(scene, '#ffc42e', [.9, 1.1], sx + .45, sy, sz + .05, .42); glow(scene, blue, [tw * 1.3, .9], tx, tyy, sz + .05, .3);
  lamp(new T.PointLight('#ffd070', 3, 4, 1.7), sx + .3, sy, sz + .5); lamp(new T.PointLight(blue, tall ? 3 : 7, 5.5, 1.7), tx + .2, tyy, sz + .5);

  // ---- Light: warm on the desk, blue from the left, the glow of the screens on the boxes
  const key = lamp(new T.SpotLight('#ffd9a8', tall ? 56 : 92, 12, tall ? .5 : .62, .9, 1.7), 0, 4.4, 3.4, [0, .9, 0]); key.castShadow = true; key.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048); Object.assign(key.shadow.camera, {near: .5, far: 14}); Object.assign(key.shadow, {bias: -.0006, normalBias: .02, radius: 4});
  lamp(new T.SpotLight('#86a3ff', tall ? 70 : 150, 14, .62, .85, 1.6), -6.4, 4, 2.6, [-2.4, .8, -1.2]);
  if (!tall) lamp(new T.SpotLight('#ffd3a0', 26, 7, .8, .9, 1.7), 3.1, 3.3, .8, [3.1, 0, .2]);
  const spill = lamp(new T.PointLight('#cfdcff', 1.6, 3, 1.6), screenAt[0], screenAt[1], .75);
  bake(room);

  // ---- The boxes you can pick up
  const card = std({map: load('boxes.webp'), roughness: .42, metalness: .05}); Object.assign(card, {emissive: new T.Color('#fff'), emissiveMap: card.map, emissiveIntensity: .55}); const spots = [];
  const boxes = apps.map((a, i) => {
    const g = new T.Group(), own = card.clone(), m = new T.Mesh(carton(i), own); m.castShadow = m.receiveShadow = true; g.add(m); g.scale.setScalar(SC); g.userData = {what: {box: i}, home: slots[i], turn: turns[i], own};
    g.position.copy(slots[i]); g.rotation.y = turns[i]; scene.add(g); spots.push(g); return g;
  });
  const [ax, ay, az, aw, ah] = screenAt, screenHit = new T.Mesh(new T.BoxGeometry(aw, ah, .08)); screenHit.position.set(ax, ay, az); screenHit.updateMatrixWorld(); screenHit.userData.what = {screen: true}; spots.push(screenHit);
  const live = t => { for (const {m, c, f, p} of leds) m.color.copy(c).multiplyScalar(Math.sin(t * f + p) > -.3 ? 1 : .15); for (const {t: page, every, from} of pages) page.offset.y = 1 - page.repeat.y - (Math.floor(t / every) + from) % LINES / LINES; };
  live(0); return {scene, floor, mirror, boxes, spots, program, map, spill, waits, live};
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
  let ratio = Math.min(devicePixelRatio || 1, small ? 1.75 : 2), W = 0, H = 0, tall = null, s, clock = 0, lookX = 0, lookY = 0, toX = 0, toY = 0, dive = 0;
  const words = find('.store-words'); let raf = 0, then = 0, seen = true, slow = 0, count = 0, drawn = 0, shown = -1;
  const eye = new T.Vector3(), aim = new T.Vector3(), V = new T.Vector3(), A = new T.Vector3();

  function resize() {
    W = store.clientWidth; H = store.clientHeight; if (!W || !H) return;
    const now = matchMedia('(max-width: 800px), (max-aspect-ratio: 1)').matches;
    if (now !== tall) { tall = now; s = furnish({tall, small, load}); s.scene.environment = around; s.scene.environmentIntensity = .42; }
    renderer.setPixelRatio(ratio); renderer.setSize(W, H, false); camera.aspect = W / H;
    if (s.mirror) renderer.getDrawingBufferSize(s.mirror.uniforms.screen.value);
    // The room fills the window down to the words, which sit over the empty floor.
    const k = Math.tan(T.MathUtils.degToRad(17)) * 2; let d = Math.max(4.6 / k, 7.2 / (k * W / H)); aim.set(0, 1.06, 0);
    if (tall) { // everything from the sign to the lowest shelf fits between the menu and the words
      const top = 84, end = H - words.offsetHeight - 14, px = Math.min((end - top) / 3.06, W / 2.12);
      d = H / px / k; aim.y = 1.6 + ((top + end) / 2 - H / 2) / px;
    }
    eye.set(0, tall ? 1.75 : 1.5, d);
    renderer.shadowMap.needsUpdate = true; wake();
  }

  // ---- The middle monitor changes app by itself, or shows the box under the pointer. on: the app, since: when it came on.
  const FADE = .3, STAY = 9; let on = 0, since = -FADE, hot = -1, picked = -1;
  function show(i) { if (i === on) return; on = i; since = clock; wake(); }
  function point(i) { if (i === hot) return; hot = i; if (i >= 0) show(i); }

  // ---- Picking a box: it comes off the shelf, turns once in front of you, and its page opens.
  const TAKE = .85;
  function take(i) {
    if (picked >= 0) return; const {href} = apps[i];
    if (still.matches) { location.assign(href); return; }
    picked = i; dive = clock; store.classList.add('leaving'); wake(); setTimeout(() => location.assign(href), TAKE * 1000 + 100);
  }
  addEventListener('pageshow', e => { if (e.persisted) { picked = hot = -1; store.classList.remove('leaving'); s?.boxes.forEach(b => { b.position.copy(b.userData.home); b.rotation.y = b.userData.turn; }); wake(); } });
  function move(dt) {
    const k = still.matches ? 1 : 1 - Math.exp(-dt * 7);
    s.boxes.forEach((b, i) => {
      const {home, own, turn} = b.userData;
      if (i === picked) {
        const f = part(clock - dive, 0, TAKE); camera.getWorldDirection(A).multiplyScalar(tall ? 2 : 1.9).add(camera.position);
        b.position.lerpVectors(home, A, f); b.position.z += Math.sin(f * Math.PI) * .3; b.rotation.y = mix(turn, Math.PI * 2, f);
      } else { V.copy(home); if (i === hot) { V.z += .12; V.y += .02; } b.position.lerp(V, k); }
      own.emissiveIntensity += ((i === picked ? 1.1 : i === hot ? .85 : .55) - own.emissiveIntensity) * k;
    });
  }

  // ---- Pointer. The page keeps its own scrolling; the room only looks and clicks.
  const ray = new T.Raycaster(), spot = new T.Vector2();
  const under = e => { const r = view.getBoundingClientRect(); spot.set((e.clientX - r.left) / W * 2 - 1, 1 - (e.clientY - r.top) / H * 2); ray.setFromCamera(spot, camera); let o = ray.intersectObjects(s.spots, true)[0]?.object; while (o && !o.userData.what) o = o.parent; return o?.userData.what; };
  store.addEventListener('pointermove', e => { if (e.pointerType === 'touch') return; toX = e.clientX / W * 2 - 1; toY = e.clientY / H * 2 - 1; if (e.target === view) { const w = under(e); point(w?.box ?? -1); view.style.cursor = w ? 'pointer' : ''; } wake(); });
  store.addEventListener('pointerleave', () => { toX = toY = 0; point(-1); wake(); });
  view.addEventListener('click', e => { const w = under(e); if (!w) return; take(w.screen ? on : w.box); });

  // ---- Frame
  function wake() { if (!raf && seen && !document.hidden && s) { then = performance.now(); raf = requestAnimationFrame(frame); } }
  function frame(t) {
    raf = 0; const gap = (t - then) / 1000, dt = clamp(gap, .001, .05); then = t; clock += dt;
    if (!still.matches && picked < 0 && hot < 0 && clock - since > FADE + STAY) show((on + 1) % apps.length);
    const soft = still.matches ? 1 : 1 - Math.exp(-dt * 4); lookX += (toX - lookX) * soft; lookY += (toY - lookY) * soft;
    const sway = still.matches ? 0 : tall ? .1 : .5; camera.position.set(eye.x + lookX * sway, eye.y - lookY * sway * .3, eye.z); V.copy(aim);
    camera.lookAt(V); camera.updateProjectionMatrix(); camera.updateMatrixWorld(); move(dt);
    if ((drawn < 5 || clock - shown > .038 || clock < shown)) { shown = clock; s.program.draw(apps[on], still.matches ? 7 : clock - since - FADE, still.matches); s.map.needsUpdate = true; if (!still.matches) s.live(clock); }
    if (picked >= 0 || hot >= 0 || drawn < 5 || drawn % 30 === 0) renderer.shadowMap.needsUpdate = true;
    s.mirror?.render(renderer, s.scene, camera, s.floor); renderer.render(s.scene, camera); drawn++;
    if (gap < .2) { slow += gap; count++; }
    if (count === 50) { // can't keep up: fewer pixels first, then no reflection
      const mean = slow / count; slow = count = 0;
      if (mean > .04) { if (ratio > 1) { ratio = Math.max(1, ratio * .78); resize(); } else if (s.mirror) { s.mirror.uniforms.wet.value = 0; s.mirror = null; } else if (ratio > .7) { ratio = .7; resize(); } }
    }
    const settling = Math.abs(toX - lookX) + Math.abs(toY - lookY) > .004 || drawn < 8 || hot >= 0 || s.boxes.some(b => b.position.distanceToSquared(b.userData.home) > 1e-6);
    if (!raf && seen && !document.hidden && (settling || !still.matches)) raf = requestAnimationFrame(frame);
  }
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; root.classList.toggle('in-store', e.intersectionRatio > .12); if (seen) wake(); else { cancelAnimationFrame(raf); raf = 0; } }, {threshold: [0, .12, .2]}).observe(store);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else wake(); });
  view.addEventListener('webglcontextlost', e => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; s = null; root.classList.remove('store-live'); root.classList.add('store-flat'); });
  const fit = new ResizeObserver(() => { const h = words.offsetHeight; if (store.clientWidth !== W || store.clientHeight !== H || h !== wordsH) { wordsH = h; resize(); } });
  let wordsH = words.offsetHeight; for (const el of [store, words]) fit.observe(el);

  resize();
  Promise.all([Promise.race([Promise.all([pictures, ...s.waits, renderer.compileAsync(s.scene, camera).catch(() => {})]), new Promise(r => setTimeout(r, 9000))])]).then(() => { if (!s) return; drawn = 0; wake(); requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('store-live'))); });
  // For checking by hand: dgtlStore.step(3) runs three seconds at once, dgtlStore.show(4) changes the middle monitor.
  window.dgtlStore = {show, step: secs => { for (let i = 0; i < secs * 25; i++) { cancelAnimationFrame(raf); slow = count = 0; then = 0; frame(40); } root.classList.add('store-live'); }, get state() { return {on, clock, picked, hot, seen, ratio, tall, mirror: !!s?.mirror, raf}; }};
}
try { open(); } catch (e) { console.warn('The store stays a picture:', e); root.classList.remove('store-live'); root.classList.add('store-flat'); }
