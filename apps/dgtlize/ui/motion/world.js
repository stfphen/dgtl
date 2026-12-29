/* The DGTL Universe on the stage: the 3D cast, and the places they stand in.

   The characters and the places are DGTL Camera's own code, brought into the data folder by
   dgtlize/motion/universe.py. This file is what turns a scene's `cast` and `place` into a picture:
   it builds the place, stands the cast in it, finds a camera that can see their faces, and draws any
   moment. It has a renderer, a scene and a camera of its own, in metres, and hands the stage a
   canvas to lay under the type.

   Like everything on the stage, a moment depends only on the shot and the time in it. The games this
   comes from are not like that (walkers walk on, weather drifts, clocks run), so whatever they keep
   between frames is set again here for every frame, and the two things they read from outside, chance
   and the clock, are held still while their code runs and put back at once. */

const PI = Math.PI, TAU = PI * 2;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), lerp = (a, b, k) => a + (b - a) * k, ease = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const facing = (x, z) => Math.atan2(x, -z);                    // a figure looks along -z at yaw 0

const DAYLIGHT = ["morning", "day", "afternoon"];
/** Hours the stage sets for itself. The game's own golden hour is still mid-afternoon to a camera. */
const HOURS = { golden: 0.716 };
const DOES = { stand: "idle" };

/** Which part of a person fills the box, as shares of their height, and how high the lens is. */
const SHOTS = {
  wide: { from: 0, to: 1.05, lens: 0.72, part: 0.62 },
  full: { from: -0.01, to: 1.05, lens: 0.62, part: 1 },
  medium: { from: 0.5, to: 1.07, lens: 0.84, part: 1 },
  close: { from: 0.76, to: 1.07, lens: 0.9, part: 1 },
  low: { from: -0.01, to: 1.05, lens: 0.16, part: 1 },
};
const CARRY = { walk: 1, run: 1 };
const HOLDS = ["prop", "propAt"];
const YAW = { left: -1.25, right: 1.25 };

/** Let the window do something else for a moment. A timer would wait a whole second each time while the window is covered. */
const gate = new MessageChannel(), queue = [];
gate.port1.onmessage = () => queue.shift()();
export const turn = () => new Promise((go) => { queue.push(go); gate.port2.postMessage(0); });

export async function loadPack(base) {
  const r = await fetch(new URL(`${base}current.json`, document.baseURI).href, { cache: "no-store" });
  if (!r.ok) return null;
  const pack = await r.json();
  return pack && pack.commit ? pack : null;
}

export async function makeWorld(base, pack) {
  const root = new URL(`${base}${pack.commit}/`, document.baseURI).href, take = (p) => import(root + p);
  const THREE = await take("game/vendor/three.module.min.js");
  const [{ makeFigure }, pose, story, cast] = await Promise.all([take("universe/cast/figure.js"), take("universe/cast/pose.js"), take("universe/engine/story.mjs"), fetch(`${root}universe/cast/cast.json`).then((r) => r.json())]);
  const { ACTIONS, STRIDE, MOODS } = pose, { TIMES, SPEED } = story;
  await Promise.all([500, 700, 800].map((w) => document.fonts.load(`${w} 40px Manrope`)));      // caps and signs have lettering

  const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, stencil: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
  r.setPixelRatio(1);
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  const cam = new THREE.PerspectiveCamera(40, 1, 0.08, 4200);
  cam.rotation.order = "YXZ";
  const hour = (time) => HOURS[time] ?? TIMES[time] ?? TIMES.day;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  // -- chance and the clock ---------------------------------------------------------------------------------

  /** Run the games' code with chance seeded and the clock at t. Only ever around code that doesn't wait. */
  function held(seed, t, fn) {
    const { random } = Math, own = Object.getOwnPropertyDescriptor(performance, "now");
    let a = (seed >>> 0) || 1;
    Math.random = () => { a = (a + 0x6d2b79f5) | 0; let q = Math.imul(a ^ (a >>> 15), 1 | a); q = (q + Math.imul(q ^ (q >>> 7), 61 | q)) ^ q; return ((q ^ (q >>> 14)) >>> 0) / 4294967296; };
    Object.defineProperty(performance, "now", { value: () => t * 1000, configurable: true, writable: true });
    try { return fn(); } finally {
      Math.random = random;
      if (own) Object.defineProperty(performance, "now", own); else delete performance.now;
    }
  }

  // -- places ---------------------------------------------------------------------------------------------------

  const places = new Map(), streets = [];
  let town = null, queue = Promise.resolve();

  /** Places are built one at a time: they share the town, and each takes its chance from a seed of its own. */
  function placeFor(id) {
    if (!places.has(id)) {
      const P = pack.places[id];
      if (!P) return Promise.reject(new Error(`There is no place called ${id} in the DGTL Universe here.`));
      const made = queue.then(() => (P.kind === "tower" ? towerPlace(P) : P.kind === "rent" ? rentPlace(P) : townPlace(P, id)));
      queue = made.catch(() => {});
      places.set(id, made);
      made.catch(() => places.delete(id));
    }
    return places.get(id);
  }

  const towerPlace = async (P) => { const { towerSet } = await take("universe/sets/tower.js"); return held(9, 0, () => towerSet(r, P)); };
  const rentPlace = async (P) => { const { rentalSet } = await take("universe/sets/rental.js"); return held(9, 0, () => rentalSet(r, P)); };

  function shade(o) {
    o.traverse((m) => { if (!m.isMesh) return; const q = Array.isArray(m.material) ? m.material[0] : m.material, see = q.transparent && !q.alphaTest; m.castShadow = !see && !q.isMeshBasicMaterial && !q.isShaderMaterial; m.receiveShadow = !see; });
  }

  async function getTown() {
    if (town) return town;
    const [w, s, p, n, c, h] = await Promise.all(["world", "sky", "props", "npcs", "cars", "home"].map((m) => take(`game/${m}.js`)));
    const scene = new THREE.Scene(), T = held(616, 0, () => {
      const world = w.buildWorld(), cars = c.buildCars(world), props = p.createProps(world, { cars: cars.cars, avoid: () => [] });
      world.outdoor.add(props.group, cars.group);
      const sky = s.createSky(scene, world.mats);
      scene.add(world.root);
      return { scene, world, cars, props, sky, WEATHER: s.WEATHER, createNPCs: n.createNPCs, createHome: h.createHome };
    });
    const st = T.props.st;
    for (let i = 0; i < 1200 && st && !st.error && !(st.ready && st.trees); i++) await new Promise((k) => setTimeout(k, 25));
    if (st && st.trees) {      // the game deals out tree kinds in the order their files arrive, which changes from run to run
      const tr = st.trees, got = Object.keys(tr.meshes), want = [...got].sort();
      if (tr.which) { tr.which.forEach((q, i) => { tr.which[i] = want[got.indexOf(q)]; }); tr.first = true; }      // a pack from before the wider city: each tree's kind is already dealt
      else if (tr.names) tr.names.sort();                   // since then the kinds are dealt when a grove first comes near, from this list
    }
    await new Promise((k) => setTimeout(k, 0));
    shade(T.world.root);
    T.world.root.traverse((o) => { if (o.isInstancedMesh) o.frustumCulled = false; });
    // the game's own rain and snow keep their drops from frame to frame; these are worked out from the time
    T.own = scene.children.filter((o) => o.isLineSegments || (o.isPoints && o.material.size === 3));
    T.fall = weather();
    scene.add(T.fall.rain, T.fall.snow);
    T.sky.st.hold = 1e9;
    return town = T;
  }

  function weather() {
    const N = 700, drops = held(77, 0, () => Array.from({ length: N }, () => [(Math.random() - 0.5) * 34, Math.random() * 26, (Math.random() - 0.5) * 34, Math.random()]));
    const line = new THREE.BufferGeometry(), dot = new THREE.BufferGeometry(), a = new Float32Array(N * 6), b = new Float32Array(N * 3);
    line.setAttribute("position", new THREE.BufferAttribute(a, 3));
    dot.setAttribute("position", new THREE.BufferAttribute(b, 3));
    const rain = new THREE.LineSegments(line, new THREE.LineBasicMaterial({ transparent: true, opacity: 0.45, fog: false, depthWrite: false }));
    const snow = new THREE.Points(dot, new THREE.PointsMaterial({ size: 0.06, sizeAttenuation: true, transparent: true, opacity: 0.9, fog: false, depthWrite: false }));
    rain.frustumCulled = snow.frustumCulled = rain.visible = snow.visible = false;
    const at = (y, speed, t) => ((y - speed * t) % 26 + 26) % 26 - 3;
    return { rain, snow, set(eye, t, wx) {
      rain.visible = wx.rain > 0.02; snow.visible = wx.snow > 0.02;
      if (rain.visible) { drops.forEach((d, i) => { const x = eye.x + d[0], y = eye.y - 3 + at(d[1], 26 + d[3] * 10, t), z = eye.z + d[2]; a.set([x, y, z, x + 0.12, y - 0.95, z + 0.05], i * 6); }); line.attributes.position.needsUpdate = true; }
      if (snow.visible) { drops.forEach((d, i) => { b.set([eye.x + d[0] * 0.6 + Math.sin(t * 0.7 + i) * 0.5, eye.y - 3 + at(d[1], 1.6 + d[3] * 1.4, t), eye.z + d[2] * 0.6 + Math.cos(t * 0.5 + i * 1.7) * 0.5], i * 3); }); dot.attributes.position.needsUpdate = true; }
    } };
  }

  const MARKS = [[-0.8, 0], [0.8, 0], [0, -1.5], [-1.3, -1.3], [1.3, -1.3], [0, 2.2], [-1.7, 2.1], [1.7, 2.1]];

  async function townPlace(P, id) {
    const T = await getTown(), { world, scene, props, cars, sky } = T;
    return held(41, 0, () => {
      let O, free, line, camOK, room = null, home = null, mine = [];
      if (P.room || P.home) {
        if (P.home) {
          const was = new Set([...world.indoor.children, ...world.outdoor.children]);
          const homes = T.createHome(world);
          home = { homes, room: homes.assign({}, P.home) };
          if (!home.room) throw new Error(`There is no home for ${P.name}.`);
          mine = [...world.indoor.children, ...world.outdoor.children].filter((o) => !was.has(o));
        }
        room = home ? home.room : world.rooms.find((q) => q.id === P.room);
        if (!room) throw new Error(`The town has no room called ${P.room}.`);
        if (room.furnish) room.furnish();
        shade(world.indoor); mine.forEach(shade);
        const R = room, y0 = R.y || 0;
        free = (x, z, q = 0.3) => Math.abs(x - R.ox) < R.W / 2 - q && Math.abs(z - R.oz) < R.D / 2 - q && R.solids.every((s) => x < s[0] - q || x > s[2] + q || z < s[1] - q || z > s[3] + q);
        line = () => false;
        camOK = (x, y, z) => y > y0 + 0.2 && y < y0 + 3.1 && Math.abs(x - R.ox) < R.W / 2 - 0.25 && Math.abs(z - R.oz) < R.D / 2 - 0.25;
        let best = null;
        for (let ix = -20; ix <= 20; ix++) for (let iz = -20; iz <= 20; iz++) for (const [dx, dz] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
          const x = R.ox + ix * R.W / 42, z = R.oz + iz * R.D / 42, at = (a, b) => [x - dz * a + dx * b, z + dx * a + dz * b];
          if (![[0, 0], [-0.8, 0], [0.8, 0], [0, -0.7]].every(([a, b]) => free(...at(a, b)))) continue;
          const reach = (way) => { let d = 0; while (d < 6 && (([a, b]) => camOK(a, y0 + 1.5, b))(at(0, way * (d + 0.4)))) d += 0.4; return d; };
          const side = [[-2.6, 0.3], [2.6, 0.3], [0, 2.2], [-1.7, 2.1], [1.7, 2.1], [-1.3, -1.3], [1.3, -1.3]].filter(([a, b]) => free(...at(a, b))).length;
          const look = R.look ? ((R.look[0] - x) * dx + (R.look[2] - z) * dz) / (Math.hypot(R.look[0] - x, R.look[2] - z) || 1) * 4 : 0, s = Math.min(reach(-1), 4.4) * 2 + Math.min(reach(1), 3) + side * 0.7 + look;
          if (!best || s > best.s) best = { s, x, z, yaw: facing(dx, dz) };
        }
        if (!best) throw new Error(`There is no room for a scene in ${P.name}.`);
        O = { ...best, y: y0 };
      } else {
        let tx, tz, spots;
        if (P.landmark) {
          const L = world.landmarks.find((q) => q.id === P.landmark);
          if (!L) throw new Error(`The town has no landmark called ${P.landmark}.`);
          tx = L.x; tz = L.z; spots = L.from.map(([a, b]) => [L.x + a, L.z + b]);
        } else {
          const x = world.cross(...P.cross);
          if (!x) throw new Error(`The town has no corner of ${P.cross.join(" and ")}.`);
          tx = x.x; tz = x.z; spots = [[0, 9], [0, -9], [9, 0], [-9, 0]].map(([a, b]) => [tx + a, tz + b]);
        }
        const trees = world.treeSet ? world.treeSet.pts : [];
        const clear = (x, z, q) => { const p = { x, z }; world.collide(p, q); cars.collide(p, q); return Math.hypot(p.x - x, p.z - z) < 0.02; };
        free = (x, z, q = 0.35) => !trees.some((k) => Math.hypot(k[0] - x, k[1] - z) < q + 0.75) && world.inBuilding(x, z) < 0 && !(props.free && !props.free(x, z, q)) && clear(x, z, q);
        line = (ax, az, bx, bz) => { const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.4); for (let i = 0; i <= n; i++) if (!free(ax + (bx - ax) * i / n, az + (bz - az) * i / n, 0.2)) return true; return false; };
        camOK = (x, y, z) => { if (y < 0.2) return false; const b = world.inBuilding(x, z); if (b >= 0 && world.B[b].h + 0.5 > y) return false; return y > 5 || clear(x, z, 0.3); };
        // stand the scene on open ground between where the game says to photograph the place from and the place itself
        let best = null;
        for (const [sx, sz] of spots) for (const k of [0, 0.12, 0.25, 0.4]) for (const j of [0, -1.5, 1.5, -3, 3, -5, 5, -7, 7, -10, 10]) {
          const D = Math.hypot(tx - sx, tz - sz) || 1, dx = (tx - sx) / D, dz = (tz - sz) / D, x = sx + dx * D * k - dz * j, z = sz + dz * D * k + dx * j, at = (a, b) => [x - dz * a + dx * b, z + dx * a + dz * b];
          if (D * (1 - k) < 4 || !free(x, z, 1.5) || ![[0, 0], [-0.8, 0], [0.8, 0], [0, -1.5]].every(([a, b]) => free(...at(a, b)))) continue;
          let back = 0; while (back < 9 && free(...at(0, -back - 0.6), 0.25)) back += 0.6;
          const s = back + MARKS.filter(([a, b]) => free(...at(a, b))).length * 0.8 - Math.abs(j) * 0.45 - k;
          if (!best || s > best.s) best = { s, x, z, yaw: facing(dx, dz) };
        }
        if (!best) throw new Error(`There is no open ground for a scene at ${P.name}.`);
        O = { ...best, y: 0 };
      }
      const indoor = !!room && !room.view, crowd = room ? null : people(T, O);
      const lights = []; scene.traverse((o) => { if (o.isLight) lights.push(o); });
      const L = { hemi: lights.find((l) => l.isHemisphereLight), sun: lights.find((l) => l.isDirectionalLight) };
      const set = {
        scene, O, free, line, camOK, indoor, inside: !!room, world, H: room ? 3.3 : 40, lights: () => L, town: true, id,
        dress(sh) {
          for (const q of streets) { q.mine.forEach((o) => { o.visible = false; }); if (q.crowd) q.crowd.group.visible = false; }
          mine.forEach((o) => { o.visible = true; });
          world.outdoor.visible = !indoor; world.indoor.visible = !!room;
          sky.setWeather(sh.weather); sky.st.hold = 1e9; sky.t = hour(sh.time);
          sky.st.wet = sh.weather === "rain" ? 1 : 0; sky.st.accum = sh.weather === "snow" ? 1 : 0;       // it has been raining or snowing a while when a scene opens
          this.night = ["night", "dusk", "dawn"].includes(sh.time);
          if (world.cull) world.cull(O.x, O.z);
          if (crowd) crowd.group.visible = true;
        },
        mine, crowd,
        keepClear(sh, eye, mid) { if (crowd) crowd.choose(sh, eye, mid); },
        update(t, eye) {
          const step = () => { sky.t = hour(this.time); sky.st.ct = t; sky.update(0, cam, indoor && room, !!(room && room.view)); };
          step(); sky.st.shade = sky.st.sunCover; step();                 // the game lets clouds drift over the sun; here the light is already where it settles
          sky.t = hour(this.time);
          for (const o of T.own) o.visible = false;
          T.fall.set(cam.position, t, indoor || (room && room.view) ? { rain: 0, snow: 0 } : sky.st.wx);
          if (home) home.homes.update(sky, true);
          if (!indoor) { props.st.treeT = 0; props.update(0, eye); }
          if (crowd) crowd.at(t, sky);
        },
      };
      streets.push(set);
      return set;
    });
  }

  /** The people in the street. The game walks them on from frame to frame; here each has a line and a pace, and where they are follows from the time. */
  function people(T, O) {
    const npcs = T.createNPCs(T.world, T.props), all = [...npcs.people], far = { position: V(O.x, 1.6, O.z) };
    T.world.outdoor.add(npcs.group);
    npcs.update(0, { x: O.x, z: O.z, yaw: O.yaw }, far, {});
    const were = all.map((p) => ({ p, t: p.t, yaw: p.yaw, s: p.s, dir: p.dir, lane: p.lane, x: p.x, z: p.z }));
    const along = (l, s) => { s = clamp(s, 0, l.len); let i = 1; while (i < l.cum.length - 1 && l.cum[i] < s) i++; const a = l.pts[i - 1], b = l.pts[i], k = (s - l.cum[i - 1]) / ((l.cum[i] - l.cum[i - 1]) || 1); return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, b[0] - a[0], b[1] - a[1]]; };
    let chosen = [];
    npcs.group.visible = false;
    return {
      group: npcs.group,
      /** Who is out: nobody on top of the cast, in front of the lens, or about to walk into a wall. */
      choose(sh, eye, mid) {
        chosen = were.filter((w) => {
          if (w.p.walk && !w.lane) return false;
          for (let t = 0; t <= sh.seconds + 0.25; t += 0.25) {
            let x = w.x, z = w.z;
            if (w.p.walk) { const s = w.s + w.dir * w.p.speed * 1.35 * t; if (s < 0.5 || s > w.lane.len - 0.5) return false; [x, z] = along(w.lane, w.s + w.dir * w.p.speed * t); if (T.world.inBuilding(x, z) >= 0) return false; }
            if (Math.hypot(x - O.x, z - O.z) > 110) return false;
            const ax = mid.x - eye.x, az = mid.z - eye.z, k = clamp(((x - eye.x) * ax + (z - eye.z) * az) / (ax * ax + az * az || 1));
            if (Math.hypot(x - mid.x, z - mid.z) < 2.4 || Math.hypot(x - eye.x - ax * k, z - eye.z - az * k) < 1.5) return false;
          }
          return true;
        });
        for (const w of were) w.p.fig.visible = false;
        npcs.people.length = 0;
        npcs.people.push(...chosen.map((w) => w.p));
      },
      at(t, sky) {
        const wet = sky.rain > 0.5 ? 1.3 : 1;
        for (const w of chosen) {
          const p = w.p;
          p.t = w.t + t; p.wait = 0; p.yaw = w.yaw;
          if (p.walk) { p.s = w.s + w.dir * p.speed * wet * t; p.dir = w.dir; p.lane = w.lane; const [x, z, dx, dz] = along(p.lane, p.s); p.x = x; p.z = z; p.yaw = facing(dx * p.dir, dz * p.dir); }
        }
        npcs.update(0, { x: O.x, z: O.z + 400, yaw: O.yaw }, cam, { night: sky.night, rain: sky.rain });
      },
    };
  }

  /** No place: the cast stand on the kit's own ground, in plain light, on nothing but their shadow. */
  function studio(light) {
    const scene = new THREE.Scene(), hemi = new THREE.HemisphereLight(light.white, light.floor, 1.25), key = new THREE.DirectionalLight(light.white, 2.5), rim = new THREE.DirectionalLight(light.white, 2.4);
    key.position.set(-2.4, 4.6, 4.2); rim.position.set(2.8, 3.4, -4.6);
    key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.normalBias = 0.02; key.shadow.bias = -0.0004;
    Object.assign(key.shadow.camera, { left: -2.6, right: 2.6, top: 3, bottom: -1.4, near: 0.5, far: 14 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.ShadowMaterial({ opacity: 0.5 }));
    floor.rotation.x = -PI / 2; floor.receiveShadow = true;
    scene.add(hemi, key, rim, floor);
    return { scene, studio: true, H: 9, O: { x: 0, z: 0, y: 0, yaw: 0 }, free: () => true, line: () => false, camOK: () => true, dress() {}, update() {}, lights: () => ({}) };
  }

  // -- a shot ------------------------------------------------------------------------------------------------------

  const fill = new THREE.PointLight(undefined, 0, 9, 1.2), kick = new THREE.PointLight(undefined, 0, 8, 1.3), torch = new THREE.SpotLight(undefined, 0, 16, 0.42, 0.5, 1), amber = new THREE.Color();
  const CAST = 2;                                        // the layer the cast are also on, for drawing them alone
  let live = null, plain = null;

  /**
   * sh: { place, time, weather, light, cast: [{ who, do, mood, face }], shot, move, seconds, seed,
   *       frame: { w, h }, box: { x, y, w, h } (where the cast belong in the frame), white, floor, hue (the kit's `daylight`) }
   */
  async function shoot(want) {
    const key = JSON.stringify(want), had = shots.get(key);
    shots.delete(key);
    const made = had || make({ ...want, cast: want.cast.map((c) => ({ ...c, do: ACTIONS[DOES[c.do] || c.do] ? DOES[c.do] || c.do : "idle" })), place: variant(want) });
    shots.set(key, made);                                    // the newest go last; the oldest are let go
    if (!had) made.then((S) => { S.key = key; }, () => {});
    if (!had) made.catch(() => shots.delete(key));
    if (shots.size > KEEP) { const [old, S] = shots.entries().next().value; shots.delete(old); fit.delete(old); S.then((q) => { if (live !== q) q.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }, () => {}); }
    return made;
  }

  /** The tower and DGTL Rent have a daytime and an after-hours set of each room. The hour and the light pick between them. */
  function variant({ place: id, time, light }) {
    const P = pack.places[id];
    if (!P || !["tower", "rent"].includes(P.kind)) return id;
    const as = light === "dark" ? `${id}-after` : DAYLIGHT.includes(time) ? `${id}-day` : id;
    return pack.places[as] ? as : id;
  }

  const shots = new Map(), KEEP = 120;
  /** Shots that have been warmed and drawn, by what was asked for: the window can have one back at once, while somebody types. */
  const fit = new Map(), have = (want) => fit.get(JSON.stringify(want)) || null;

  async function make(sh) {
    const set = sh.place ? await placeFor(sh.place) : (plain ||= studio(sh));
    const S = { sh, set, notes: [], group: new THREE.Group(), cam: null, reach: 1 };
    try { held(sh.seed, 0, () => {
      S.group.position.y = set.O.y;
      stand(S);
      wake(S);
      frame(S, 0);
      S.group.visible = true;
      choose(S);
      if (set.keepClear) { aim(S, 0); set.keepClear(sh, cam.position.clone(), S.mid); }
      S.eye = cam.clone();
    }); } finally { set.scene.remove(S.group, fill, kick, torch, torch.target); live = null; }      // one scene's people are never in another's
    return S;
  }

  // The cast wear a lot of black, and the kit's ground is black. An edge of light, as a lamp behind them would give, keeps the outline.
  const EDGE = { value: new THREE.Color(0, 0, 0) }, edged = new WeakSet();
  function edge(root) {
    root.traverse((o) => {
      if (!o.isMesh || !o.material.isMeshLambertMaterial || edged.has(o.material)) return;
      edged.add(o.material);
      o.material.onBeforeCompile = (sh) => {
        sh.uniforms.edge = EDGE;
        sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec3 edge;")
          .replace("#include <opaque_fragment>", "outgoingLight += edge * pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 2.2) * (0.55 + 0.45 * normal.y);\n#include <opaque_fragment>");
      };
      o.material.needsUpdate = true;
    });
  }
  const patch = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const g = c.getContext("2d"), q = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    q.addColorStop(0, "rgba(0,0,0,0.85)"); q.addColorStop(0.45, "rgba(0,0,0,0.4)"); q.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = q; g.fillRect(0, 0, 128, 128);
    const m = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, opacity: 0.62, polygonOffset: true, polygonOffsetFactor: -2 });
    return () => { const o = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.8), m); o.rotation.x = -PI / 2; o.renderOrder = 2; return o; };
  })();

  /** Put the cast on the floor, side by side, each on ground that is clear. */
  function stand(S) {
    const { sh, set } = S, { O } = set, R = [Math.cos(O.yaw), Math.sin(O.yaw)], D = [Math.sin(O.yaw), -Math.cos(O.yaw)], n = sh.cast.length;
    S.R = R; S.D = D;
    const to = ([a, b]) => [O.x + R[0] * a + D[0] * b, O.z + R[1] * a + D[1] * b], gap = n > 1 ? (sh.shot === "close" ? 0.62 : sh.shot === "medium" ? 0.7 : 0.86) : 0;
    const wide = sh.cast.some((c) => cast.monsters[c.who]) ? 1.25 : 1;
    S.cast = sh.cast.map((c, i) => {
      const f = makeFigure(c.who, cast), mark = [(i - (n - 1) / 2) * gap * wide, n === 3 && i === 1 ? 0.28 : 0], q = { ...c, f, i, seed: i * 1.7 + 0.4, tall: f.height };
      let [x, z] = to(mark);
      if (!set.free(x, z)) {
        let found = null;
        for (let e = 0.2; e < 4 && !found; e += 0.2) for (let k = 0; k < 16 && !found; k++) { const a = k / 16 * TAU, nx = x + Math.cos(a) * e, nz = z + Math.sin(a) * e; if (set.free(nx, nz) && !set.line(O.x, O.z, nx, nz)) found = [nx, nz]; }
        if (found) [x, z] = found; else S.notes.push(`There is no clear floor for ${pack.cast[c.who].name} here.`);
      }
      q.at = [x, z];
      edge(f.root);
      q.shade = patch();
      S.group.add(f.root, q.shade);
      if (c.do === "sit") {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.44, 0.42), new THREE.MeshLambertMaterial({ color: S.sh.hue.stool }));
        m.position.set(x, 0.21, z); m.castShadow = m.receiveShadow = true; S.group.add(m); q.stool = m;
      }
      return q;
    });
    // walkers come towards the lens, as far as the ground allows, and stop there
    for (const q of S.cast) {
      if (!CARRY[q.do]) continue;
      const want = SPEED[q.do] * (sh.seconds + 0.5), step = 0.2, way = [-D[0], -D[1]];
      let d = 0;
      if (set.studio) d = want; else while (d < want && set.free(q.at[0] + way[0] * (d + step), q.at[1] + way[1] * (d + step), 0.22)) d += step;
      const back = set.studio ? 0 : (() => { let b = 0; while (b < want - d && set.free(q.at[0] - way[0] * (b + step), q.at[1] - way[1] * (b + step), 0.22)) b += step; return b; })();
      q.from = [q.at[0] - way[0] * back, q.at[1] - way[1] * back]; q.way = way; q.path = d + back;
      if (q.path < 0.8) S.notes.push(`${pack.cast[q.who].name} has no room to ${q.do} here, so they stand.`);
    }
    const pathy = S.cast.filter((q) => q.path >= 0.8);
    if (pathy.length) { const d = Math.min(...pathy.map((q) => q.path)); pathy.forEach((q) => { q.path = d; }); }
    S.go = pathy.length ? pathy[0] : null;
  }

  const where = (q, t) => { if (!(q.path >= 0.8)) return [...q.at, 0, false]; const s = Math.min(q.path, t * SPEED[q.do]); return [q.from[0] + q.way[0] * s, q.from[1] + q.way[1] * s, s, s < q.path]; };

  /** Everybody's pose at t. */
  function frame(S, t) {
    const { set } = S, to = set.O.yaw + PI, n = S.cast.length;
    let mx = 0, mz = 0;
    for (const q of S.cast) { const [x, z] = where(q, t); mx += x / n; mz += z / n; }
    S.mid = n ? { x: mx, z: mz } : { x: set.O.x, z: set.O.z };
    for (const q of S.cast) {
      const [x, z, s, moving] = where(q, t), monster = q.f.kind === "monster", act = q.path >= 0.8 || !CARRY[q.do] ? q.do : "idle", left = q.path - s;
      const rest = monster ? (ACTIONS[act] && !CARRY[act] ? act : "loom") : CARRY[act] ? "idle" : act;
      let p = ACTIONS[rest](t + q.seed, 0);
      if (moving && !monster) { const w = ACTIONS[act](t, s); p = left < 0.35 ? pose.mix(p, w, ease(left / 0.35)) : w; for (const k of HOLDS) if (p[k] === undefined) delete p[k]; }
      const inward = n > 1 ? (S.mid.x - x) * S.R[0] + (S.mid.z - z) * S.R[1] : 0, turn = n > 1 ? clamp(-inward * 0.9, -0.42, 0.42) : (q.i % 2 ? -0.26 : 0.26);
      const other = q.face === "each-other" && n > 1 ? S.cast.filter((o) => o !== q).sort((a, b) => Math.hypot(a.at[0] - q.at[0], a.at[1] - q.at[1]) - Math.hypot(b.at[0] - q.at[0], b.at[1] - q.at[1]))[0] : null;
      let yaw, look = [0, 0], aimAt = null;
      if (moving) yaw = facing(...q.way);
      else if (other) { const [ox, oz] = where(other, t), full = facing(ox - x, oz - z); yaw = full + wrap(to - full) * 0.3; aimAt = [ox, set.O.y + other.f.eye, oz]; }
      else if (q.face === "away") yaw = set.O.yaw + turn;
      else if (YAW[q.face]) yaw = to - YAW[q.face];
      else { yaw = to - turn; aimAt = S.cam ? [cam.position.x, cam.position.y, cam.position.z] : null; }
      if (moving && q.face !== "away") aimAt = S.cam ? [cam.position.x, cam.position.y, cam.position.z] : null;
      if (aimAt && !["look-up", "phone", "sit"].includes(q.do)) { const d = Math.hypot(aimAt[0] - x, aimAt[2] - z) || 1; look = [clamp(-wrap(facing(aimAt[0] - x, aimAt[2] - z) - yaw), -0.95, 0.95), clamp(Math.atan2(aimAt[1] - set.O.y - q.f.eye, d), -0.4, 0.45)]; }
      q.f.root.position.set(x, monster && moving ? Math.sin(s * 5) * 0.02 : 0, z);
      q.f.root.rotation.y = -yaw;
      q.yaw = yaw;
      q.shade.position.set(x, 0.014, z);
      if (q.stool) q.stool.rotation.y = -yaw;
      pose.apply(q.f, p, t, { look, talk: 0, mood: MOODS[q.mood] ? q.mood : "calm", seed: q.seed });
    }
    S.group.updateMatrixWorld(true);
  }

  const low = (q) => (q.do === "sit" ? 0.41 : q.do === "crouch" ? 0.5 : 0);
  const head = (S, q, t) => { const [x, z] = where(q, t); return V(x, S.set.O.y + q.f.eye - low(q), z); };

  // -- the camera ----------------------------------------------------------------------------------------------------

  /** What the box has to hold, in metres: across, and from one height to another. */
  function subject(S) {
    const { sh } = S, T = SHOTS[sh.shot] || SHOTS.full, tall = Math.max(...S.cast.map((q) => q.tall - low(q))), all = S.cast.map((q) => q.at), rx = S.R[0], rz = S.R[1];
    const v = all.map(([x, z]) => x * rx + z * rz), arms = ["cheer", "dance", "wave", "reach", "point"], reach = S.cast.some((q) => arms.includes(q.do)) ? 0.35 : 0, big = S.cast.some((q) => q.f.kind === "monster") ? 0.5 : 0;
    const lift = S.cast.some((q) => ["cheer", "wave"].includes(q.do)) ? (T.from > 0.4 ? 0.08 : 0.16) : 0;
    return { wide: Math.max(...v) - Math.min(...v) + (sh.shot === "close" ? 0.5 : 0.78) + reach + big, y0: tall * T.from, y1: tall * T.to + lift, T, tall };
  }

  function choose(S) {
    const { sh, set } = S, { O } = set, { w: W, h: H } = sh.frame, aud = O.yaw + PI, cands = [];
    if (!S.cast.length || sh.shot === "establishing" || sh.shot === "aerial") {
      const hi = sh.shot === "aerial" && !!set.town && !set.inside, tall = H > W * 1.05;
      if (set.views) { const v = set.views[hi ? "aerial" : "establishing"] || set.views.establishing; if (v) cands.push({ ...v, sure: true }); }
      if (!cands.length && (set.inside || !set.town)) for (const a of [0, 0.3, -0.3, 0.6, -0.6, 0.95, -0.95, 1.4, -1.4]) for (const d of [6.5, 5, 4, 3, 2.4, 1.9, 1.4]) for (const y of [1.9, 1.5]) cands.push({ az: aud + a, d, y: Math.min(set.H - 0.6, y), aim: 1.35, fov: tall ? 74 : 60, cost: Math.abs(a) + (6.5 - d) * 0.3 + (1.9 - y) * 0.2, c: [O.x, O.z] });
      else if (!cands.length) for (const a of [0, 0.25, -0.25, 0.5, -0.5, 0.9, -0.9]) for (const [d, y] of hi ? [[62, 46], [50, 60], [36, 70]] : tall ? [[12, 1.9], [8, 1.8], [16, 3.2], [22, 9]] : [[15, 4.4], [10, 3.4], [20, 9], [26, 16]]) cands.push({ az: aud + a, d, y, aim: hi ? 2 : tall ? 3.6 : 4.2, fov: (hi ? 42 : 46) * (tall ? 1.4 : 1), cost: Math.abs(a) + (hi ? 0 : y * 0.09 + Math.abs(d - 15) * 0.02), c: [O.x, O.z] });
      S.open = true;
    } else {
      const m = subject(S), box = sh.box, px = Math.min(box.h / (m.y1 - m.y0), box.w / m.wide) * m.T.part, high = H / px;      // px: pixels to a metre where they stand
      const best = Math.max((m.y1 - m.y0) / 2 / Math.tan(13 * PI / 180), m.wide / 2 / Math.tan(15 * PI / 180), 1.9);
      const f0 = S.cast.length === 1 && !S.go && S.cast[0].face !== "away" ? wrap(S.cast[0].yaw - aud) : 0;
      for (let i = 0; i <= 14; i++) for (const s of [1, 0.8, 0.64, 0.5, 0.38, 1.35, 1.8, 2.5]) {
        const a = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.13, d = best * s, fov = 2 * Math.atan(high / 2 / d) * 180 / PI;
        if (fov > 82 || (set.studio && i)) continue;
        cands.push({ az: aud + a, d, px, fov, y: Math.min(m.T.lens * m.tall, set.H - 0.35), mid: (m.y0 + m.y1) / 2, box, cost: Math.abs(a - f0 * 0.3) * 1.1 + (s > 1 ? (s - 1) * 0.6 : (1 - s) * 0.8) + (fov > 64 ? 0.5 : 0) });
      }
      if (m.T.part < 1) cands.forEach((c) => { c.drop = box.h * (1 - m.T.part) / 2; });      // smaller in the box: keep them on its floor
    }
    cands.sort((a, b) => a.cost - b.cost);
    if (set.studio) { S.cam = cands[0]; return; }
    // A long move needs a long clear way. Where there isn't one, the same move goes less far.
    const long = !SHORT.has(sh.move) || !!sh.travel;
    let best = null;
    for (const reach of long ? [1, 0.55, 0.25] : [1]) { S.reach = reach; best = survey(S, cands, long); if (best) break; }
    if (!best) throw new Error(`There is no room for the camera at ${pack.places[sh.place].name}. Try another shot or place.`);
    S.cam = best.c;
    if (best.score > 0) S.notes.push(`At ${pack.places[sh.place].name}, ${best.why}. Try another shot size or fewer people.`);
  }

  /** The best of some cameras: the first that sees everybody all the way through its move, else the least bad. */
  function survey(S, cands, long) {
    const { sh, set } = S;
    let best = null, tried = 0;
    for (const c of cands) {
      S.cam = c;
      let bad = 0, why = "";
      const times = S.go || (long && !(S.open && c.sure)) ? [0, sh.seconds / 2, sh.seconds] : [0, sh.seconds];
      if (times.some((t) => { aim(S, t); return !set.camOK(cam.position.x, cam.position.y, cam.position.z, cam); })) continue;
      if (++tried > 30) break;
      for (const t of S.open && c.sure ? [] : times) {
        aim(S, t); frame(S, t); set.time = sh.time; set.update(t, cam);
        const v = sees(S, S.open ? 9 : Math.max(0.5, cam.position.distanceTo(head(S, S.cast[0], t))));
        if (v.near > (S.cast.length > 1 && !set.indoor ? 0.08 : 0.14)) { bad += v.near * 3; why = "something stands close to the lens"; }
        if (S.open) continue;
        S.cast.forEach((q, i) => {
          if (v.of[i].head < 0.84 && q.face !== "away") { bad += 1 - v.of[i].head; why = `${pack.cast[q.who].name} is hidden`; }
          else if (v.of[i].body < (set.indoor ? 0.34 : 0.55)) { bad += 0.6 - v.of[i].body; why = `${pack.cast[q.who].name} is mostly hidden`; }
        });
      }
      const score = bad ? bad + c.cost * 0.02 : -1;
      if (!best || score < best.score) best = { c, score, why };
      if (!bad) break;
    }
    return best;
  }

  /** How far through its move it is, 0 to 1. A movement with a rush makes most of it in the first half second. */
  const way = (sh, t) => { const p = ease(clamp(t / Math.max(0.5, sh.seconds))); return sh.rush ? lerp(p, 1 - (1 - clamp(t / 0.6)) ** 3, sh.rush) : p; };
  const SHORT = new Set(["push", "pull", "orbit", "rise", "drift", "still"]);

  /** The camera at t. It stays level and slides its picture instead of tilting, so walls stay upright and the cast stay in their box. */
  function aim(S, t) {
    const { sh, set, cam: c } = S, { w: W, h: H } = sh.frame, u = way(sh, t) * 2 - 1, y0 = set.O.y, far = S.open, k = S.reach * (sh.travel || 1);
    let { az, d, y, fov, aim: up = 0 } = c, slide = 0, hold = 0;
    if (sh.move === "push") d *= 1 - u * (far ? 0.09 : 0.055) * k;
    else if (sh.move === "pull") d *= 1 + u * (far ? 0.09 : 0.055) * k;
    else if (sh.move === "orbit") az += u * (far ? 0.16 : 0.13) * k;
    else if (sh.move === "rise") y += (u + 1) * (far ? 1.6 : 0.16) * k;
    else if (sh.move === "drift") slide = u * (far ? 0.7 : 0.09) * k;
    else if (sh.move === "crane") { const high = (1 - u) / 2; y = Math.min(y + high * (far ? 6 : 1.1) * k, Math.max(y, set.H - 0.3)); d *= 1 + high * 0.16 * k; up = Math.min(up, y * 0.55); }      // it lands looking along the street, not at the sky
    else if (sh.move === "track") { slide = u * (far ? 2.4 : 0.9) * k; hold = 0.88; }
    else if (sh.move === "vertigo") { const near = Math.max(0.5, 1.06 - (u + 1) * 0.23 * k); fov = 2 * Math.atan(Math.tan(fov * PI / 360) / near) * 180 / PI; d *= near; }
    cam.aspect = W / H;
    cam.fov = fov;
    const vx = Math.sin(az), vz = -Math.cos(az);
    if (far) {
      const [cx, cz] = c.c;
      cam.position.set(cx + vx * d - vz * slide, y0 + y, cz + vz * d + vx * slide);
      cam.lookAt(cx - vz * slide, y0 + up, cz + vx * slide);
      if (H > W * 1.05 && sh.shot !== "aerial") cam.setViewOffset(W, H, 0, -H * 0.06, W, H); else cam.clearViewOffset();      // a tall frame has the lockup over its top
    } else {
      let cx = S.cast.reduce((a, q) => a + q.at[0], 0) / S.cast.length, cz = S.cast.reduce((a, q) => a + q.at[1], 0) / S.cast.length;
      if (S.go) { const [x, z] = where(S.go, t); cx += x - S.go.at[0]; cz += z - S.go.at[1]; }
      cam.position.set(cx + vx * d - vz * slide, y0 + y, cz + vz * d + vx * slide);
      cam.rotation.set(0, -(az + PI), 0);
      const px = H / 2 / Math.tan(cam.fov * PI / 360) / d, bx = c.box.x + c.box.w / 2 - slide * hold * px, by = c.box.y + c.box.h / 2 + (c.drop || 0);
      cam.setViewOffset(W, H, -(bx - W / 2) , -(by - (H / 2 + (y - c.mid) * px)), W, H);
    }
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
  }

  // what a camera can really see, on a small picture: the share of each head and body nothing hides, and how much is blocked close up
  const VW = 160, ids = [], black = new THREE.MeshBasicMaterial({ color: 0, side: THREE.DoubleSide, fog: false });
  let rt = null, dots = null;
  const FULL = new THREE.Color(1, 1, 1);                 // everything the mask can hold: a number, not a colour
  const idOf = (n) => ids[n] || (ids[n] = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB((n * 30 + 30) / 255, 0, 0, THREE.LinearSRGBColorSpace), side: THREE.DoubleSide, fog: false, toneMapped: false }));
  function sees(S, gap) {
    const VH = Math.round(VW * S.sh.frame.h / S.sh.frame.w);
    if (!rt || rt.height !== VH) { if (rt) rt.dispose(); rt = new THREE.WebGLRenderTarget(VW, VH); dots = new Uint8Array(VW * VH * 4); }
    const sc = S.set.scene, off = [], swap = [], bg = sc.background, fog = sc.fog, auto = r.shadowMap.autoUpdate, tone = r.toneMapping;
    sc.background = null; sc.fog = null; r.shadowMap.autoUpdate = false; r.toneMapping = THREE.NoToneMapping;
    r.setRenderTarget(rt); r.setClearColor(0, 0);
    sc.traverse((o) => { if ((o.isMesh || o.isPoints || o.isSprite || o.isLine) && o.visible) { const m = Array.isArray(o.material) ? o.material[0] : o.material; if (m && (m.transparent || m.alphaTest || m.depthWrite === false || !o.isMesh)) { o.visible = false; off.push(o); } } });
    S.cast.forEach((q, i) => q.f.root.traverse((o) => { if (!o.isMesh) return; let h = o, top = false; while (h && h !== q.f.root) { if (h === q.f.j.head) top = true; h = h.parent; } swap.push([o, o.material]); o.material = idOf(i * 2 + (top ? 1 : 0)); }));
    const rest = sc.children.filter((o) => o !== S.group && !o.isLight && o.visible), show = (on) => rest.forEach((o) => { o.visible = on; });
    const read = () => { r.readRenderTargetPixels(rt, 0, 0, VW, VH, dots); const n = {}; for (let i = 0; i < dots.length; i += 4) if (dots[i]) { const k = Math.round((dots[i] - 30) / 30); n[k] = (n[k] || 0) + 1; } return n; };
    let all = {}, got = {};
    if (!S.open) {
      show(false); r.clear(); r.render(sc, cam); all = read(); show(true);
      S.group.visible = false; sc.overrideMaterial = black; r.clear(); r.render(sc, cam); sc.overrideMaterial = null; S.group.visible = true;
      show(false); r.autoClear = false; r.render(sc, cam); r.autoClear = true; got = read(); show(true);
    }
    const reach = cam.far;
    S.group.visible = false; cam.far = Math.max(cam.near + 0.1, gap * 0.55); cam.updateProjectionMatrix();
    r.setClearColor(FULL, 1); sc.overrideMaterial = black; r.clear(); r.render(sc, cam); r.readRenderTargetPixels(rt, 0, 0, VW, VH, dots);
    let near = 0, tot = 0;
    for (let y = Math.round(VH * 0.35); y < VH; y++) for (let x = 0; x < VW; x++) { tot++; if (!dots[(y * VW + x) * 4]) near++; }
    cam.far = reach; cam.updateProjectionMatrix(); sc.overrideMaterial = null; S.group.visible = true;
    for (const [o, m] of swap) o.material = m;
    for (const o of off) o.visible = true;
    r.setRenderTarget(null); r.setClearColor(0, 0); r.shadowMap.autoUpdate = auto; r.toneMapping = tone; sc.background = bg; sc.fog = fog;
    return { near: near / tot, of: S.cast.map((q, i) => { const h = i * 2 + 1, b = i * 2, whole = (all[b] || 0) + (all[h] || 0); return { head: all[h] ? (got[h] || 0) / all[h] : 1, body: whole ? ((got[b] || 0) + (got[h] || 0)) / whole : 1 }; }) };
  }

  // -- drawing ----------------------------------------------------------------------------------------------------------

  /** Make this the shot being drawn: its cast in the place, the place dressed for its hour. */
  function wake(S) {
    if (live) live.set.scene.remove(live.group, fill, kick, torch, torch.target);
    live = S;
    const { set, sh } = S;
    set.time = sh.time;
    set.dress({ time: sh.time, weather: sh.weather, light: sh.light });
    set.scene.add(S.group);
    EDGE.value.set(sh.white).multiplyScalar(set.studio ? 0.42 : 0.07);
    if (set.studio) { const w = Math.max(2.6, S.cast.length * 1.2), k = set.scene.children.find((o) => o.isDirectionalLight && o.castShadow); Object.assign(k.shadow.camera, { left: -w, right: w }); k.shadow.camera.updateProjectionMatrix(); return; }
    set.scene.add(fill, kick, torch, torch.target);
    torch.color.set(sh.hue.torch); amber.set(sh.hue.golden);
    if (town) { town.fall.rain.material.color.set(sh.hue.rain); town.fall.snow.material.color.set(sh.hue.snow); }
    S.group.traverse((o) => o.layers.enable(CAST));
    set.scene.traverse((o) => { if (o.isLight) o.layers.enable(CAST); });
    const { sun } = set.lights();
    if (!sun) return;
    const e = set.indoor ? 14 : S.open ? (sh.shot === "aerial" ? 150 : 80) : 34;
    sun.castShadow = true;
    if (sun.shadow.mapSize.x !== 4096) sun.shadow.mapSize.set(4096, 4096);
    Object.assign(sun.shadow.camera, { left: -e, right: e, top: e, bottom: -e, near: 1, far: 900 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.normalBias = S.open ? 0.12 : 0.03; sun.shadow.bias = -0.0004;
  }

  /** The place's own light with real shadows, a soft fill on the faces and an edge from behind. */
  function relight(S, t) {
    const { set, sh, mid } = S, { hemi, sun } = set.lights(), y = set.O.y, golden = sh.time === "golden", dark = !!set.hush || sh.light === "dark";
    if (sun) {
      const d = sun.position.clone().sub(sun.target.position).normalize();
      if (d.y < 0.12) { d.y = 0.12; d.normalize(); }
      sun.target.position.set(mid.x, y, mid.z); sun.position.copy(sun.target.position).addScaledVector(d, 420); sun.target.updateMatrixWorld();
      hemi.intensity *= set.night ? 1.9 : golden ? 2.1 : 1.75;
      if (golden) hemi.color.lerp(amber, 0.45);
      sun.intensity *= set.night ? 1.5 : golden ? 2.1 : 1.6;
    }
    const f = S.cast.length ? head(S, S.cast[0], t).lerp(head(S, S.cast[S.cast.length - 1], t), 0.5) : V(mid.x, y + 1.6, mid.z), v = cam.position.clone().sub(f).setY(0).normalize(), side = V(-v.z, 0, v.x), near = !S.open;
    fill.position.copy(f).addScaledVector(v, 1.7).addScaledVector(side, 0.9).add(V(0, 0.45, 0));
    fill.color.set(dark ? sh.hue.faceDark : set.night || golden ? sh.hue.faceWarm : sh.hue.face);
    fill.intensity = near ? (dark || set.night ? 2.6 : set.indoor ? 1.5 : golden ? 2.4 : 1.7) : 0;
    kick.position.copy(f).addScaledVector(v, -1.5).addScaledVector(side, -1.1).add(V(0, 0.7, 0));
    kick.color.set(set.night ? sh.hue.backNight : sh.hue.back);
    kick.intensity = near ? (set.night ? 3.2 : 0.7) : 0;
    if (set.tower) { fill.intensity *= dark ? 1.8 : (set.fill || 2.8) * 1.4; kick.intensity *= 2.4; if (!dark) fill.color.set(sh.hue.faceRoom); }      // the furniture there reflects its room and the cast does not
    else if (set.town && set.night) fill.intensity *= 1.8;
    const h = S.cast.find((q) => q.do === "flashlight");
    torch.intensity = h ? 34 : 0;
    if (h) { const p = h.f.j.handR.getWorldPosition(V(0, 0, 0)), yaw = h.yaw + Math.sin((t + h.seed) * 0.9) * 0.12; torch.position.copy(p); torch.target.position.set(p.x + Math.sin(yaw) * 5, p.y - 0.3, p.z - Math.cos(yaw) * 5); torch.target.updateMatrixWorld(); }
  }

  /** The cast alone, lit as they were in the frame just drawn, and still behind whatever stands in front of them. */
  const veil = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  function over(S) {
    const { scene } = S.set, bg = scene.background, auto = r.shadowMap.autoUpdate;
    scene.background = null; r.shadowMap.autoUpdate = false;
    r.setClearColor(0, 0); r.clear(); r.autoClear = false;
    S.group.visible = false; scene.overrideMaterial = veil; r.render(scene, cam);
    S.group.visible = true; scene.overrideMaterial = null;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = S.set.exposure || (S.set.tower ? 1.12 : 1);
    cam.layers.set(CAST);
    r.render(scene, cam);
    r.autoClear = true;
    cam.layers.set(0);
    scene.background = bg; r.shadowMap.autoUpdate = auto;
    return r.domElement;
  }

  let size = "";
  function ready(S, t) {
    if (live !== S) wake(S);
    const { set } = S;
    aim(S, t); frame(S, t);                                    // in this order: they look at the lens
    if (set.tower) set.update(); else set.update(t, S.eye);
    if (!set.studio) relight(S, t);
    r.toneMapping = set.studio ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = set.exposure || (set.tower ? 1.12 : 1);
    return set;
  }

  /**
   * Get a shot's shaders and pictures onto the graphics card a little at a time, for the preview. Left to the first
   * draw, WebKit stops the window while it does it (nine seconds for the tower): it asks its graphics process about
   * every uniform of every shader, one question at a time.
   */
  const asked = new WeakSet(), sent = new WeakSet();
  async function warm(S, w, h) {
    try { await prepare(S); } catch (e) { console.warn("Not warmed:", e); }      // it only saves a wait later
    draw(S, 0, w, h);
    if (shots.has(S.key)) fit.set(S.key, S);
  }
  async function prepare(S) {
    const jobs = [], scenes = new Set(), render = r.render;
    r.debug.checkShaderErrors = false;                         // an export doesn't come through here, and still checks
    held(S.sh.seed, 0, () => {
      const set = ready(S, 0);
      if (!set.tower) { scenes.add(set.scene); jobs.push(r.compileAsync(set.scene, cam)); return; }
      r.render = (scene, by) => { scenes.add(scene); jobs.push(r.compileAsync(scene, by)); };
      cam.layers.enable(1);
      try { set.shoot(r, cam); } finally { r.render = render; cam.layers.disable(1); }
    });
    await Promise.all(jobs);
    const pictures = new Set();
    for (const scene of scenes) scene.traverseVisible((o) => { for (const m of [o.material].flat()) if (m) for (const v of Object.values(m)) if (v && v.isTexture && !v.isRenderTargetTexture && !v.isVideoTexture && v.image && !sent.has(v)) pictures.add(v); });
    await slices(r.info.programs.filter((p) => !asked.has(p)), (p) => { asked.add(p); p.getUniforms(); p.getAttributes(); });
    await slices([...pictures], (p) => { sent.add(p); r.initTexture(p); });
  }
  async function slices(list, work) {
    let from = performance.now();
    for (const x of list) { work(x); if (performance.now() - from > 20) { await turn(); from = performance.now(); } }
  }

  function draw(S, t, w, h) {
    if (size !== `${w}x${h}`) { size = `${w}x${h}`; r.setSize(w, h, false); }
    held(S.sh.seed, t, () => {
      const set = ready(S, t);
      if (set.tower) { cam.layers.enable(1); set.shoot(r, cam); cam.layers.disable(1); r.setClearColor(0, 0); }
      else { r.setClearColor(0, set.studio ? 0 : 1); r.clear(); r.render(set.scene, cam); }
    });
    return r.domElement;
  }

  /** What has to be said on screen where a place is shown, or nothing. */
  const credit = (id) => { const k = (pack.places[id] || {}).credit; return k && pack.credits[k] ? pack.credits[k].screen : ""; };

  return { pack, credit, dispose: () => r.dispose(), draw, over, shoot, warm, have, canvas: r.domElement, places, info: () => ({ ...r.info.render, ...r.info.memory }), actions: Object.keys(ACTIONS), moods: Object.keys(MOODS), times: Object.keys(TIMES) };
}
