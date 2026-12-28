/* Pictures: what can be done to a picture of the DGTL Universe before the type goes over it.

   One pass over the finished picture, on the stage's own renderer. The pattern of each is laid out in the
   format's pixels, so it is the same size in a thumbnail as in the export, and it depends only on the
   picture and the frame's number. The type, the figures and the objects are never treated: they stay the kit's. */
import * as THREE from "./vendor/three.module.min.js";

const HEAD = `
uniform sampler2D pic; uniform vec2 size; uniform float fine, frame, focus; uniform vec3 dark, light;
varying vec2 at;
vec4 see(vec2 p) { return texture2D(pic, vec2(p.x / size.x, 1.0 - p.y / size.y)); }
float grey(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
float grey(vec4 c) { return grey(c.rgb); }
float chance(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float grain(vec2 p, float cell) { return chance(floor(p / cell) + mod(frame, 97.0) * vec2(37.0, 17.0)) - 0.5; }
`;
/** Each makes `c`, the picture's own colour with its transparency taken out, into something else. `p` is where it is. */
const LOOKS = {
  mono: `
    float l = grey(c); l = mix(l, smoothstep(0.03, 0.9, l), 0.75);
    c = mix(dark, light, clamp(l + grain(p, 1.5) * 0.07, 0.0, 1.0));`,
  print: `
    float cell = max(8.5, 3.4 / fine);      // a dot under three pixels wide would beat against them, so a small picture gets bigger dots
    vec2 q = mat2(0.7071, -0.7071, 0.7071, 0.7071) * p / cell;
    float l = (grey(see(p)) * 2.0 + grey(see(p + vec2(2.0, 0.0))) + grey(see(p - vec2(2.0, 0.0))) + grey(see(p + vec2(0.0, 2.0))) + grey(see(p - vec2(0.0, 2.0)))) / 6.0 / max(a, 0.001);
    l = clamp(smoothstep(0.02, 0.86, l) * 0.96 + 0.03, 0.0, 1.0);
    float screen = (cos(q.x * 6.28318) + cos(q.y * 6.28318)) * 0.25 + 0.5, soft = clamp(1.7 / (cell * fine), 0.06, 0.5);
    c = mix(dark, light, smoothstep(-soft, soft, l - (1.0 - screen)));`,
  ink: `
    float e = 2.0, tl = grey(see(p + vec2(-e, -e))), t = grey(see(p + vec2(0.0, -e))), tr = grey(see(p + vec2(e, -e))), le = grey(see(p + vec2(-e, 0.0))), ri = grey(see(p + vec2(e, 0.0))), bl = grey(see(p + vec2(-e, e))), b = grey(see(p + vec2(0.0, e))), br = grey(see(p + vec2(e, e)));
    float gx = tr + 2.0 * ri + br - tl - 2.0 * le - bl, gy = bl + 2.0 * b + br - tl - 2.0 * t - tr, line = smoothstep(0.34, 0.78, length(vec2(gx, gy)));
    vec3 m = c; for (int i = 0; i < 8; i++) { float w = float(i) * 0.7854; m += see(p + 3.0 * vec2(cos(w), sin(w))).rgb / max(a, 0.001); } m /= 9.0;
    float l = max(grey(m), 0.001), n = pow(l, 0.8) * 4.0, flat_ = (floor(n) + smoothstep(0.42, 0.58, fract(n))) / 4.0;
    c = m * pow(max(flat_, 0.02), 1.25) / l; c = mix(vec3(grey(c)), c, 1.25);
    c = mix(clamp(c, 0.0, 1.0), dark, line);`,
  film: `
    vec3 glow = vec3(0.0); for (int i = 0; i < 12; i++) { float w = float(i) * 2.39996, r = 5.0 + float(i) * 1.8; glow += max(see(p + r * vec2(cos(w), sin(w))).rgb - 0.62, 0.0); }
    c += glow / 12.0 * vec3(1.25, 0.8, 0.45);
    c = mix(c, grey(c) * vec3(1.1, 0.98, 0.78), 0.45);
    c = c * 0.86 + vec3(0.07, 0.055, 0.04);
    vec2 v = p / size - 0.5; c *= 1.0 - smoothstep(0.32, 0.86, length(v)) * 0.62;
    c += grain(p, 2.0) * 0.12 + grain(p + 411.0, 5.0) * 0.03;
    float s = floor(frame / 2.0), x = chance(vec2(s, 7.0)) * size.x; if (chance(vec2(s, 3.0)) > 0.72) c += (1.0 - smoothstep(0.4, 1.5, abs(p.x - x))) * 0.16;
    c *= 0.97 + 0.06 * chance(vec2(s, 11.0));`,
  miniature: `
    float far = smoothstep(0.05, 0.44, abs(p.y - focus) / size.y), r = far * 15.0; vec4 sum = see(p); float n = 1.0;
    for (int i = 1; i < 44; i++) { float w = float(i) * 2.39996, k = sqrt(float(i) / 44.0) * r; vec4 q = see(p + k * vec2(cos(w), sin(w))); float heavy = 1.0 + 2.2 * smoothstep(0.75, 1.0, grey(q)) * far; sum += q * heavy; n += heavy; }
    sum /= n; a = sum.a; c = sum.rgb / max(a, 0.001);
    c = mix(vec3(grey(c)), c, 1.38); c = mix(c, smoothstep(0.0, 1.0, c), 0.4);`,
};
export const PICTURES = Object.keys(LOOKS);

/** `treat(canvas, look, …)` draws the treated picture on the renderer's own canvas and hands that back. */
export function makePictures(gl, kit) {
  const scene = new THREE.Scene(), eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), made = {}, colour = (n) => { const c = new THREE.Color(); c.setStyle(kit.token(n), THREE.LinearSRGBColorSpace); return new THREE.Vector3(c.r, c.g, c.b); };
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  sheet.frustumCulled = false;
  scene.add(sheet);
  let tex = null, had = "";
  const of = (look) => (made[look] ||= new THREE.ShaderMaterial({
    uniforms: { pic: { value: null }, size: { value: new THREE.Vector2() }, fine: { value: 1 }, frame: { value: 0 }, focus: { value: 0 }, dark: { value: colour("--bg") }, light: { value: colour("--text") } },
    vertexShader: "varying vec2 at; void main() { at = vec2(uv.x, 1.0 - uv.y); gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: `${HEAD}\nvoid main() { vec2 p = at * size; vec4 here = see(p); float a = here.a; if (a <= 0.002 && ${look === "miniature" ? "false" : "true"}) { gl_FragColor = vec4(0.0); return; } vec3 c = here.rgb / max(a, 0.001); ${LOOKS[look]} gl_FragColor = vec4(clamp(c, 0.0, 1.0) * a, a); }`,
    depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending, transparent: true,
  }));
  return {
    treat(canvas, look, { w, h, scale, frame = 0, focus = h / 2 }) {
      const key = `${canvas.width}x${canvas.height}`;
      if (!tex || key !== had) {
        if (tex) tex.dispose();
        tex = new THREE.CanvasTexture(canvas);
        tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.premultiplyAlpha = true; tex.colorSpace = THREE.NoColorSpace;
        had = key;
      }
      tex.image = canvas; tex.needsUpdate = true;
      const m = of(look), u = m.uniforms;
      u.pic.value = tex; u.size.value.set(w, h); u.fine.value = scale; u.frame.value = frame; u.focus.value = focus;
      sheet.material = m;
      gl.render(scene, eye);
      return gl.domElement;
    },
    dispose() { if (tex) tex.dispose(); for (const m of Object.values(made)) m.dispose(); sheet.geometry.dispose(); },
  };
}
