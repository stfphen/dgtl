// Copied from the studio at dgtlmedia.io (room/kit.js), so both rooms are made of the same things.
// Building blocks for the studio: painted textures, simple solids and the wet-looking floor.
// three.min.js is three.js r188 cut down with esbuild to the classes exported at its end (MIT licence).
import * as T from './three.min.js';

export const rand = (seed => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646)(9631);
const between = (a, b) => a + (b - a) * rand();

export function canvas(w, h, paint) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  return c;
}
export function painted(w, h, paint, {color = true, repeat} = {}) {
  const t = new T.CanvasTexture(canvas(w, h, paint));
  if (color) t.colorSpace = T.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(...repeat); }
  t.anisotropy = 8;
  return t;
}
function speckle(g, w, h, n, lo, hi, alpha, size = 2) {
  for (let i = 0; i < n; i++) {
    const v = Math.round(between(lo, hi));
    g.fillStyle = `rgba(${v},${v},${v},${rand() * alpha})`;
    const s = 1 + rand() * size;
    g.fillRect(rand() * w, rand() * h, s, s);
  }
}
function clouds(g, w, h, n, tone, alpha, big) {
  for (let i = 0; i < n; i++) {
    const r = between(big * .3, big), x = rand() * w, y = rand() * h, a = alpha * rand();
    // Drawn at every wrap so the tile has no seams.
    for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) {
      if (x + ox + r < 0 || x + ox - r > w || y + oy + r < 0 || y + oy - r > h) continue;
      const f = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      f.addColorStop(0, `rgba(${tone},${a})`); f.addColorStop(1, `rgba(${tone},0)`);
      g.fillStyle = f; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
}
// Painted brick, 8 courses by 4 bricks to a tile. Returns colour and height.
export function brick(repeat) {
  const W = 1024, H = 1024, rows = 16, cols = 5, bh = H / rows, bw = W / cols, m = 5;
  const bricks = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c <= cols; c++) bricks.push([c * bw - (r % 2 ? bw / 2 : 0), r * bh, rand()]);
  const color = painted(W, H, g => {
    g.fillStyle = '#1b1b1d'; g.fillRect(0, 0, W, H);
    for (const [x, y, v] of bricks) {
      const t = Math.round(42 + v * 20);
      g.fillStyle = `rgb(${t},${t},${t + 2})`;
      g.fillRect(x + m, y + m, bw - 2 * m, bh - 2 * m);
    }
    clouds(g, W, H, 60, '0,0,0', .35, 200); clouds(g, W, H, 40, '120,115,110', .07, 170);
    speckle(g, W, H, 9000, 10, 90, .35);
  }, {repeat});
  const height = painted(W, H, g => {
    g.fillStyle = '#3a3a3a'; g.fillRect(0, 0, W, H);
    for (const [x, y, v] of bricks) {
      const t = Math.round(165 + v * 60);
      g.fillStyle = `rgb(${t},${t},${t})`;
      g.beginPath(); g.roundRect(x + m, y + m, bw - 2 * m, bh - 2 * m, 7); g.fill();
    }
    clouds(g, W, H, 260, '0,0,0', .3, 46); clouds(g, W, H, 200, '255,255,255', .2, 40);
    speckle(g, W, H, 16000, 0, 255, .3, 3);
  }, {color: false, repeat});
  return {color, height};
}
export function concrete(repeat) {
  const W = 1024;
  const color = painted(W, W, g => {
    g.fillStyle = '#4a4947'; g.fillRect(0, 0, W, W);
    clouds(g, W, W, 90, '20,20,22', .35, 280); clouds(g, W, W, 80, '150,146,140', .16, 220);
    speckle(g, W, W, 14000, 20, 150, .22);
    g.strokeStyle = '#16161799'; g.lineWidth = 3; g.strokeRect(0, 0, W, W);
    g.strokeStyle = '#1a1a1a55'; g.lineWidth = 1.2;
    for (let i = 0; i < 5; i++) {
      let x = rand() * W, y = rand() * W, a = rand() * 6.3;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 34; k++) { a += between(-.5, .5); x += Math.cos(a) * 11; y += Math.sin(a) * 11; g.lineTo(x, y); }
      g.stroke();
    }
  }, {repeat});
  const rough = painted(512, 512, g => {
    g.fillStyle = '#7a7a7a'; g.fillRect(0, 0, 512, 512);
    clouds(g, 512, 512, 90, '255,255,255', .5, 120); clouds(g, 512, 512, 90, '0,0,0', .5, 110);
  }, {color: false, repeat});
  return {color, rough};
}
export function wood(base, dark, repeat = [1, 1], w = 1024, h = 256) {
  return painted(w, h, g => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 150; i++) {
      const y = rand() * h, amp = between(1, 7), len = between(160, 500), ph = rand() * 9;
      g.strokeStyle = dark; g.globalAlpha = between(.05, .3); g.lineWidth = between(.6, 2.6);
      g.beginPath();
      for (let x = 0; x <= w; x += 16) g.lineTo(x, y + Math.sin(x / len * 6.28 + ph) * amp);
      g.stroke();
    }
    g.globalAlpha = 1;
    speckle(g, w, h, 3500, 0, 60, .2, 5);
  }, {repeat});
}
export const fabricHeight = repeat => painted(128, 128, g => {
  g.fillStyle = '#808080'; g.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 4) for (let x = 0; x < 128; x += 4) {
    const v = (x / 4 + y / 4) % 2 ? 160 : 90;
    g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, y, 3, 3);
  }
  speckle(g, 128, 128, 1500, 0, 255, .4);
}, {color: false, repeat});

// ---- Solids. Every helper adds to a parent and returns the mesh.
export function place(mesh, parent, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  mesh.position.set(x, y, z);
  if (rx || ry || rz || !mesh.userData.aimed) mesh.rotation.set(rx, ry, rz); // rods already point the right way
  parent.add(mesh);
  return mesh;
}
const shadowed = m => { m.castShadow = m.receiveShadow = true; return m; };
export const box = (w, h, d, mat, r = .008, seg = 2) => shadowed(new T.Mesh(r ? new T.RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.01, h / 2.01, d / 2.01)) : new T.BoxGeometry(w, h, d), mat));
export const cyl = (r, h, mat, r2 = r, seg = 28, open = false) => shadowed(new T.Mesh(new T.CylinderGeometry(r2, r, h, seg, 1, open), mat));
export const ball = (r, mat, seg = 20) => shadowed(new T.Mesh(new T.SphereGeometry(r, seg, Math.round(seg * .7)), mat));
export const ring = (r, t, mat, seg = 40) => shadowed(new T.Mesh(new T.TorusGeometry(r, t, 10, seg), mat));
export const plane = (w, h, mat) => new T.Mesh(new T.PlaneGeometry(w, h), mat);
export const pipe = (points, r, mat, seg = 40) => shadowed(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(points.map(p => new T.Vector3(...p)), false, 'catmullrom', .4), seg, r, 8), mat));
// A straight rod between two points.
export function rod(a, b, r, mat, r2 = r) {
  const A = new T.Vector3(...a), B = new T.Vector3(...b), m = cyl(r, A.distanceTo(B), mat, r2, 14);
  m.position.copy(A).add(B).multiplyScalar(.5);
  m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), B.sub(A).normalize());
  m.userData.aimed = true;
  return m;
}
export const turned = (profile, mat, seg = 40) => shadowed(new T.Mesh(new T.LatheGeometry(profile.map(p => new T.Vector2(...p)), seg), mat));

// Soft dark pool where something meets the floor or a table.
let poolTexture;
export function contact(parent, w, d, x, y, z, strength = .8) {
  poolTexture ||= painted(128, 128, (g, s) => {
    const f = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    f.addColorStop(0, 'rgba(0,0,0,1)'); f.addColorStop(.45, 'rgba(0,0,0,.72)'); f.addColorStop(.75, 'rgba(0,0,0,.22)'); f.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = f; g.fillRect(0, 0, s, s);
  });
  const m = plane(w, d, new T.MeshBasicMaterial({map: poolTexture, transparent: true, opacity: strength, depthWrite: false, toneMapped: false}));
  m.userData.live = true;
  m.layers.set(1); // left out of the floor's reflection
  m.renderOrder = 1;
  return place(m, parent, x, y, z, -Math.PI / 2);
}
let glowTexture;
export function glow(parent, color, size, x, y, z, strength = 1) {
  glowTexture ||= painted(128, 128, (g, s) => {
    const f = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    f.addColorStop(0, 'rgba(255,255,255,1)'); f.addColorStop(.18, 'rgba(255,255,255,.42)'); f.addColorStop(.5, 'rgba(255,255,255,.09)'); f.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = f; g.fillRect(0, 0, s, s);
  });
  const s = new T.Sprite(new T.SpriteMaterial({map: glowTexture, color, transparent: true, opacity: strength, blending: T.AdditiveBlending, depthWrite: false, fog: false}));
  s.scale.set(...(Array.isArray(size) ? size : [size, size]), 1);
  s.position.set(x, y, z);
  parent.add(s);
  return s;
}

// Joins everything that never moves into one mesh per material, so the room draws in a few dozen calls.
export function bake(root) {
  root.updateMatrixWorld(true);
  const sets = new Map(), done = [];
  (function walk(o) {
    if (o.userData.live) return;
    if (o.isMesh && !o.isInstancedMesh) {
      const key = o.material.uuid + o.castShadow + o.receiveShadow;
      if (!sets.has(key)) sets.set(key, []);
      sets.get(key).push(o);
      done.push(o);
    }
    for (const c of o.children) walk(c);
  })(root);
  for (const list of sets.values()) {
    const parts = list.map(o => {
      let g = o.geometry.clone().applyMatrix4(o.matrixWorld);
      if (g.index) g = g.toNonIndexed();
      for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
      if (!g.attributes.uv) g.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      g.morphAttributes = {}; g.clearGroups();
      return g;
    });
    const m = new T.Mesh(T.mergeGeometries(parts), list[0].material);
    m.castShadow = list[0].castShadow; m.receiveShadow = list[0].receiveShadow;
    m.userData.live = true;
    root.add(m);
    parts.forEach(p => p.dispose());
  }
  for (const o of done) { o.removeFromParent(); for (const c of [...o.children]) if (c.userData.live) root.attach(c); }
}

// Polished concrete: the room is drawn once more from under the floor, then blurred into it.
export class Mirror {
  constructor(size) {
    this.target = new T.WebGLRenderTarget(size, size, {type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter});
    this.eye = new T.PerspectiveCamera();
    this.eye.matrixAutoUpdate = this.eye.matrixWorldAutoUpdate = false;
    this.flip = new T.Matrix4().makeScale(1, -1, 1);
    this.uniforms = {mirror: {value: this.target.texture}, screen: {value: new T.Vector2(1, 1)}, wet: {value: 1}};
  }
  dress(material) {
    material.onBeforeCompile = s => {
      Object.assign(s.uniforms, this.uniforms);
      s.fragmentShader = 'uniform sampler2D mirror;uniform vec2 screen;uniform float wet;\n' + s.fragmentShader.replace('#include <opaque_fragment>', `
        vec2 at = gl_FragCoord.xy / screen; at.y = 1. - at.y;
        float rub = roughnessFactor;
        vec3 seen = vec3(0.); float sum = 0.;
        for (int i = -3; i <= 3; i++) {
          float f = float(i), w = exp(-f * f * .16);
          seen += min(textureLod(mirror, at + vec2(0., f * .011 * (.4 + rub)), 1.4 + rub * 3.2).rgb, vec3(6.)) * w; sum += w;
        }
        float graze = pow(1. - saturate(dot(normalize(vViewPosition), normal)), 3.);
        outgoingLight += seen / sum * wet * mix(.1, .75, graze) * (1.15 - rub * .8);
        #include <opaque_fragment>`);
    };
  }
  render(renderer, scene, camera, floor) {
    const e = this.eye;
    e.matrixWorld.copy(this.flip).multiply(camera.matrixWorld).multiply(this.flip);
    e.matrixWorldInverse.copy(e.matrixWorld).invert();
    e.projectionMatrix.copy(camera.projectionMatrix);
    e.projectionMatrix.elements[9] *= -1;
    e.projectionMatrixInverse.copy(e.projectionMatrix).invert();
    floor.visible = false;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, e);
    renderer.setRenderTarget(null);
    floor.visible = true;
  }
}

// A block of wall whose bricks line up with the walls around it. The wall texture covers 14 by 4.6 metres.
export function masonry(w, h, d, mat, parent, x, y, z) {
  const m = place(box(w, h, d, mat, 0), parent, x, y, z), p = m.geometry.attributes.position, n = m.geometry.attributes.normal, uv = m.geometry.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const side = Math.abs(n.getX(i)) > .5;
    uv.setXY(i, (side ? p.getZ(i) + z : p.getX(i) + x) / 14, (Math.abs(n.getY(i)) > .5 ? p.getZ(i) + z : p.getY(i) + y) / 4.6);
  }
  return m;
}
