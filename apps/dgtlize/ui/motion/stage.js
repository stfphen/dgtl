/* The stage: draws any frame of a motion project. The window's preview and the export are this same
   code, and a frame depends only on its number, so they match and frames can come in any order.

   A frame is built in layers on one 2D canvas: the ground, type that sits behind the object, the 3D
   layer (three.js on a canvas of its own), type and figures in front, then the furniture (lockup,
   scene count, source line). All 2D work is in the format's own pixels (1080 wide); `scale` only
   changes how many real pixels that is.

   A scene with a `place` has that place where its ground would be, and a scene with a `cast` has them
   where its object would be. world.js draws both, on a canvas of its own; `ready` waits for it.

   A project's `look` says how its sentences arrive (captions.js), how things move (the kit's `movements`)
   and what is done to a picture of a place (pictures.js). Left alone, none of the three changes a pixel. */
import * as THREE from "./vendor/three.module.min.js";
import { clamp, loadKit, mix, OWN, smooth } from "./kit.js";
import { loadGlyphs } from "./glyphs.js";
import { build, letters, materials } from "./assets.js";
import { draw, font, layout, measure, run, words } from "./type.js";
import { cueItems, cueWords, said, sceneEnd } from "./timing.js";
import { loadPack, makeWorld, turn } from "./world.js";
import { CAPTIONS, lots, paced } from "./captions.js";
import { makePictures } from "./pictures.js";

const TAU = Math.PI * 2;
const UNIT = 1000;                          // canvas pixels to one 3D unit
const FOV = 24;
const canvasOf = (w, h) => { const c = document.createElement("canvas"); c.width = Math.round(w); c.height = Math.round(h); return c; };
const inOut = (p) => { p = clamp(p); return p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2; };

/** The DGTL Universe, built once a page the first time a scene asks for it, and shared by every stage on it. Null when it isn't on this Mac. */
let opening = null;
export function openUniverse(base) {
  opening ||= loadPack(base).then((pack) => pack && makeWorld(base, pack));
  const mine = opening;
  mine.then((w) => { if (!w && opening === mine) opening = null; }, () => { if (opening === mine) opening = null; });
  return mine;
}

/** Let the one that is open go, so the next scene that needs it finds the newer one. */
export function closeUniverse() {
  if (opening) opening.then((w) => { if (w) w.dispose(); }, () => {});
  opening = null;
}

export function figure(v, item = {}) {
  const d = item.decimals ?? (Number.isInteger(item.value) ? 0 : Math.min(2, (String(item.value).split(".")[1] || "").length));
  return `${item.prefix || ""}${Number(v).toLocaleString("en-CA", { minimumFractionDigits: d, maximumFractionDigits: d })}${item.suffix || ""}`;
}

export async function makeStage(canvas, { kit: kitId = OWN, base = "motion/", universe = "universe/", scale = 1 } = {}) {
  const kit = await loadKit(kitId, base);
  const glyphs = await loadGlyphs(kit.glyphs);                // outlines for solid figures, from the kit's own display face
  const k = { kit, glyphs, materials: materials(kit) };
  const g = canvas.getContext("2d", { alpha: false });

  const gl = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
  gl.toneMapping = THREE.NeutralToneMapping;
  gl.setPixelRatio(1);
  const world = new THREE.Scene();
  world.environment = studio(gl, kit);
  world.environmentIntensity = 0.9;
  const key = new THREE.DirectionalLight(new THREE.Color(kit.token("--text")), 2.1), rim = new THREE.DirectionalLight(new THREE.Color(kit.token("--text")), 2.6);
  key.position.set(-1.1, 1.5, 3.2);
  rim.position.set(1.8, 1.2, -2.2);
  world.add(key, rim);
  const eye = new THREE.PerspectiveCamera(FOV, 1, 0.1, 20);

  let U = null;                                            // the universe, once a scene has needed it
  let M = kit.motion, look = {}, pictures = null;        // how this project moves, and what else it asked for
  let P = null, F = null, S = [], bufA = null, bufB = null, tmp = null, frames = 0, grain = null, drawnScale = 0;

  // -- loading a project ----------------------------------------------------------------------------

  function drop() {
    for (const s of S) for (const o of [s.g3, ...s.solid]) { world.remove(o); o.traverse((x) => { if (x.geometry) x.geometry.dispose(); }); }
    S = [];
  }

  function load(project) {
    const were = new Map(S.map((s) => [s.sc.key, s.shot]));
    drop();
    P = project;
    look = P.look || {};
    M = { ...kit.motion, ...((kit.movements || {})[look.motion] || {}) };
    F = kit.formats[P.format || "reel"];
    frames = Math.max(1, Math.round(P.length * P.fps));
    resize(scale);
    S = P.scenes.map((sc, i) => prepare(sc, i));
    for (const s of S) {                                        // a scene being changed keeps its last picture until the new one is ready
      const was = s.want && !s.shot && s.sc.key && were.get(s.sc.key);
      if (was && was.sh.frame.w === F.w && was.sh.frame.h === F.h) { s.shot = was; s.old = true; }
    }
  }

  function resize(to) {
    scale = to;
    if (!F || drawnScale === `${scale}:${F.w}x${F.h}`) return;
    drawnScale = `${scale}:${F.w}x${F.h}`;
    const w = Math.round(F.w * scale), h = Math.round(F.h * scale);
    canvas.width = w; canvas.height = h;
    gl.setSize(w, h, false);
    eye.aspect = F.w / F.h;
    eye.position.set(0, 0, F.h / UNIT / 2 / Math.tan((FOV * Math.PI) / 360));
    eye.updateProjectionMatrix();
    bufA = canvasOf(w, h); bufB = canvasOf(w, h); tmp = canvasOf(w, h);
    grain = noise(kit);
  }

  const at3 = (o, x, y, size = null) => { o.position.set((x - F.w / 2) / UNIT, -(y - F.h / 2) / UNIT, o.position.z); if (size !== null) o.scale.setScalar(size / UNIT); return o; };

  /** The source line, on two lines when it needs them, clear of the AI label and the apps' own buttons. */
  const META = 34;
  function credit(text) {
    const g = canvas.getContext("2d"), room = F.x1 - F.x0 - (P.voice && P.voice.ai ? 170 : 0), out = [];
    g.font = font(kit, kit.type.meta, kit.type.meta.size);
    for (const w of text.split(" ")) {
      const last = out[out.length - 1];
      if (last !== undefined && g.measureText(`${last} ${w}`).width <= room) out[out.length - 1] = `${last} ${w}`; else out.push(w);
    }
    return out;
  }

  /** Everything about a scene that doesn't change with time: text laid out, objects built, cues found. */
  function prepare(sc, i) {
    const dur = sceneEnd(P, i) - sc.at, heard = said(P, i);
    const s = { sc, i, dur, heard, first: i === 0, g3: new THREE.Group(), draw: [], move: [], asset: null, solid: [] };
    s.g3.visible = false;
    world.add(s.g3);
    s.people = !!(sc.cast && sc.cast.length);
    s.credit = [...(sc.source ? credit(sc.source) : []), ...(sc.place && U ? credit(U.credit(sc.place.id)) : [])];
    const foot = (s.credit.length || (P.voice && P.voice.ai)) ? 58 + Math.max(0, s.credit.length - 1) * META + (sc.type === "keyword" ? 22 : 0) : 0;
    s.box = { x: F.x0, w: F.x1 - F.x0, top: sc.type === "end" ? F.y0 : F.y0 + 118, bot: F.y1 - foot };
    s.gold = sc.gold || "none";
    if (sc.asset && sc.asset.id && !s.people) {
      s.asset = build(sc.asset.id, k, s.gold === "asset" ? "gold" : "bone");
      s.g3.add(s.asset.group);
    }
    (SCENES[sc.type] || SCENES.statement)(s);
    if (sc.place || (s.people && s.room)) {
      const p = sc.place || {}, r = s.room || { x: 0, y: 0, w: F.w, h: F.h };
      s.want = { place: p.id || null, time: p.time || "day", weather: p.weather || "clear", light: p.light || "bright", cast: s.room ? sc.cast : [], shot: s.people ? sc.shot || "full" : sc.shot === "aerial" ? "aerial" : "establishing",
        move: sc.camera, seconds: Math.round(dur * 100) / 100, seed: 616, frame: { w: F.w, h: F.h }, box: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) }, white: kit.token("--text"), floor: kit.token("--border"), hue: kit.daylight, ...(M.travel ? { travel: M.travel } : {}), ...(M.rush ? { rush: M.rush } : {}) };
      s.shot = U && U.have(s.want);                          // nothing to wait for where it hasn't changed
    }
    return s;
  }

  /** For a picture of one scene that is changed by hand after it is loaded: `ready` loads it again if it has to open the universe. */
  const opened = async () => { U = U || await openUniverse(universe); };

  /**
   * Build the places and the cast the scenes ask for. Until then those scenes draw without them, so the window
   * can show the rest at once; an export is strict and waits, or says what is wrong. Resolves to what there is to
   * say about the shots, as [{ scene, text }].
   */
  async function ready(strict = false, tell = () => {}) {
    const mine = S, list = S.filter((s) => s.want), notes = [];
    if (!list.length) return notes;
    const known = U;
    U = await openUniverse(universe);
    if (!U && S !== mine) return notes;
    if (U && U !== known) { load(P); return ready(strict, tell); }           // the places have credits, and those take room
    if (!U) { if (strict) throw new Error("This video uses the DGTL Universe, which hasn't been brought in on this Mac."); return notes; }
    for (const s of list) {
      try {
        const done = s.shot && !s.old;
        if (!done && !strict) await turn();                  // the window gets a turn between scenes
        const shot = done ? s.shot : await U.shoot(s.want);
        if (!done && !strict && S === mine) await U.warm(shot, canvas.width, canvas.height);
        if (S !== mine) return notes;                    // the project was loaded again meanwhile
        s.shot = shot; s.old = false;
        for (const text of shot.notes) notes.push({ scene: s.i + 1, text });
      } catch (e) {
        if (strict) throw new Error(`Scene ${s.i + 1}: ${(e && e.message) || e}`);
        s.shot = null; s.old = false;
        notes.push({ scene: s.i + 1, text: String((e && e.message) || e) });
      }
      tell(s.i);
    }
    return notes;
  }

  // -- pieces the scene types share --------------------------------------------------------------------

  const enter = (s, t, cue) => (s.first ? 1 : kit.ease((t - cue) / M.enter));

  /** Text whose words land as they are said. The first scene is readable from its first frame and lights up instead. */
  function spoken(s, text, style, opt = {}) {
    const list = words(text), how = opt.cue === undefined && CAPTIONS[look.captions] ? look.captions : null;
    if (how) {
      const slow = opt.cues || s.heard.length ? null : paced(how, list.length, s.dur), cues = opt.cues || (slow ? list.map((_, i) => i * slow) : cueWords(list, s.heard, kit, s.dur));
      const made = CAPTIONS[how](caption, s, list, opt.style || style, { w: opt.w || s.box.w, cues, type: opt.type, color: opt.color, most: (s.box.bot - s.box.top) * (s.asset || s.people || s.sc.place ? 0.42 : 0.8) });
      return { ...made, lay: { lines: { length: made.lines } }, last: cues.length ? cues[cues.length - 1] : 0 };
    }
    const lay = layout(g, kit, opt.style || style, list, opt.w || s.box.w, opt.type);
    const cues = opt.cues || (opt.cue === undefined ? cueWords(list, s.heard, kit, s.dur) : list.map((_, i) => opt.cue + i * (opt.stagger ?? 0)));
    const color = kit.token(opt.color || "--text"), gold = s.gold === "text" ? kit.token("--gold") : null, dim = kit.token("--text-dim");
    const flat = [];
    lay.lines.forEach((l) => l.words.forEach((w) => flat.push(w)));
    return {
      lay, h: lay.h, w: lay.w, last: cues.length ? cues[cues.length - 1] : 0,
      paint(c, x, y, t, align) {
        draw(c, kit, lay, x, y, (w, i) => {
          if (s.first && s.heard.length && opt.cue === undefined) { const lit = clamp((t - cues[i]) / 0.12); return { a: 1, color: lit > 0.5 ? color : dim, gold: lit > 0.5 ? gold : null }; }
          const a = enter(s, t, cues[i]);
          return { a, dy: (1 - a) * M.rise, grow: 1 + (1 - a) * M.grow, color, gold };
        }, align);
      },
    };
  }
  const plain = (s, text, style, cue = 0, color = "--text", w = null) => spoken(s, text, style, { cue, color, w: w || s.box.w });

  /** What captions.js needs from here. `show` draws solid letters over what is already on the canvas. */
  const caption = {
    g, kit, k, unit: UNIT, enter, camera: (s, t) => camera(s, t), at3: (...a) => at3(...a), get M() { return M; },
    /** A clear canvas to draw on, in the format's pixels, and the way to put it over the frame. */
    sheet() { const q = tmp.getContext("2d"); q.setTransform(1, 0, 0, 1, 0, 0); q.globalCompositeOperation = "source-over"; q.globalAlpha = 1; q.clearRect(0, 0, tmp.width, tmp.height); q.setTransform(scale, 0, 0, scale, 0, 0); return q; },
    lay(c, sheet) { c.globalAlpha = 1; paste(c, sheet); },
    show(c, s, t, group) {
      for (const o of S) o.g3.visible = false;
      world.add(group);
      lens(s, t);
      gl.render(world, eye);
      world.remove(group);
      c.globalAlpha = 1;
      paste(c, gl.domElement);
    },
  };

  /** Captions for a scene that has none: what is being said, a few words at a time. */
  function aloud(s) {
    const a = s.sc.at, b = a + s.dur, heard = (P.words || []).filter((w) => w.t >= a - 0.12 && w.t < b - 0.02).map((w) => ({ t: w.t - a, d: w.d || 0.2, w: w.w }));
    const list = lots(heard, kit.motion.lead, s.dur).map((l) => ({ ...l, made: spoken(s, l.text, "headline", { cues: l.cues, type: { lines: 2 } }) }));
    if (!list.length) return null;
    const h = Math.max(...list.map((l) => l.made.h));
    return { h, paint(c, x, y, t) { const l = list.find((q) => t >= q.from && t < q.to); if (l) l.made.paint(c, x, y + h - l.made.h, t); } };
  }

  /** Put the object in the frame, let it arrive, and give it the scene's camera move. */
  function place(s, x, y, size, cue = 0, z = 0) {
    const a = s.asset;
    s.look = { x, y, r: size / 2 };
    a.group.position.z = z / UNIT;
    s.floor = y + a.foot * size;
    s.move.push((t) => {
      const e = s.first ? 1 : kit.ease((t - cue) / M.arrive), c = camera(s, t);
      at3(a.group, x + c.x, y + c.y + (1 - e) * 60, size * c.s * mix(M.from, 1, e));
      a.group.rotation.set(c.rx, c.ry, 0);
      a.group.visible = e > 0.01;
      s.fade = e;
      a.act(t - cue, s.dur - cue);
    });
  }

  /** How far through its move the camera is. Some movements make most of it at once and creep through the rest. */
  function travelled(s, t) {
    const p = clamp(t / Math.max(0.5, s.dur));
    return M.rush ? mix(p, 1 - (1 - clamp(t / 0.6)) ** 3, M.rush) : p;
  }

  function camera(s, t) {
    const p = travelled(s, t), q = mix(p, smooth(p), 0.5), c = { x: 0, y: 0, s: 1, rx: 0, ry: 0 };
    switch (s.sc.camera) {
      case "pull": c.s = mix(1.07, 0.97, q); break;
      case "drift": c.x = mix(-24, 24, q); c.ry = mix(0.1, -0.06, q); break;
      case "orbit": c.ry = mix(-0.2, 0.26, q); break;
      case "rise": c.rx = mix(0.34, 0.02, smooth(p)); c.y = mix(26, -8, q); break;
      case "still": break;
      case "crane": c.rx = mix(0.5, 0.02, smooth(p)); c.y = mix(-70, 0, smooth(p)); c.s = mix(0.88, 1.04, q); break;
      case "track": c.x = mix(-90, 90, q); c.ry = mix(0.42, -0.42, q); break;
      case "vertigo": c.ry = mix(-0.14, 0.14, q); c.fov = mix(12, 66, q); break;
      default: c.s = mix(0.96, 1.06, q); c.ry = mix(-0.04, 0.04, q);
    }
    if (M.travel) { c.x *= M.travel; c.y *= M.travel; c.rx *= M.travel; c.ry *= M.travel; c.s = 1 + (c.s - 1) * M.travel; }
    return c;
  }

  /** The lens the 3D layer is seen through. Only one move changes it: things keep their size, and their depth swells. */
  function lens(s, t) {
    const fov = camera(s, t).fov || FOV;
    if (eye.fov === fov) return;
    eye.fov = fov;
    eye.position.z = F.h / UNIT / 2 / Math.tan((fov * Math.PI) / 360);
    eye.updateProjectionMatrix();
  }

  /** Where the cast stand: the box they fill, and the floor under them. */
  function seat(s, x, y, w, h) {
    s.room = { x, y, w, h };
    s.look = { x: x + w / 2, y: y + h * 0.42, r: Math.min(w, h) / 2 };
    s.floor = y + h * 0.99;
  }

  /** Share the space between the words and the object, or the cast. */
  function arrange(s, block) {
    const y = share(s, block);
    s.words = { top: y, bot: y + block.h };
    return y;
  }

  function share(s, block) {
    const b = s.box, cx = b.x + b.w / 2, gap = 48;
    const how = s.sc.layout || "stack";
    if (s.people) {
      const h = b.bot - b.top - block.h - gap;
      if (how === "behind") {      // they stand in front of the foot of the word
        const lap = (block.h / (block.lines || 1)) * 0.36, y = b.top + 10;
        seat(s, b.x, y + block.h - lap, b.w, b.bot - (y + block.h - lap));
        s.behind = true;
        return y;
      }
      if (how === "under") { seat(s, b.x, b.top + block.h + gap, b.w, h); return b.top; }
      if (how === "side") seat(s, F.w * 0.4, b.top, F.w * 0.56, h); else seat(s, b.x, b.top, b.w, h);
      s.under = b.bot - block.h;
      return b.bot - block.h;
    }
    if (!s.asset && s.sc.place) return how === "under" ? b.top : b.bot - block.h;
    if (!s.asset) {
      const y = s.sc.type === "keyword" || how === "stack" ? b.top + (b.bot - b.top - block.h) * 0.46 : b.top;
      return y;
    }
    if (how === "behind") {
      // The object covers the foot of the word only: letters are read by their top halves.
      const size = Math.min(b.w * 0.86, (b.bot - b.top) * 0.6), lap = (block.h / (block.lines || 1)) * 0.24, y = b.top + (b.bot - b.top - block.h + lap - size) * 0.42;
      place(s, cx, y + block.h - lap + size / 2, size);
      s.behind = true;
      return y;
    }
    if (how === "side") {
      const room = b.bot - b.top - block.h - 30, size = Math.min(room, F.w * 0.95);
      place(s, F.w - size * 0.36, b.top + room - size / 2, size);          // its foot stays above the words
      s.under = b.bot - block.h;
      return b.bot - block.h;
    }
    const room = b.bot - b.top - block.h - gap, size = Math.min(b.w * 0.88, room * 0.98);
    if (how === "under") { place(s, cx, b.bot - room / 2, size); if (b.bot < F.y1) s.under = b.bot + 26; return b.top; }
    place(s, cx, b.top + room / 2, size);
    s.under = b.bot - block.h;
    return b.bot - block.h;
  }

  function eyebrow(s, x, y) {
    if (!s.sc.label) return 0;
    const l = plain(s, s.sc.label, "label", 0, "--gold-tan");
    s.draw.push((c, t) => l.paint(c, x, y, t));
    return l.h + 24;
  }

  /** A figure as a solid object, counting up to land as it is said. */
  function solidFigure(s, item, x, y, boxW, boxH, cue, tone, align = "left") {
    const full = figure(item.value, item), holder = new THREE.Group(), made = new Map();
    const mat = tone === "gold" ? k.materials.gold : k.materials.bone;
    const cast = (text) => {
      if (!made.has(text)) { const o = letters(k, text, 0.2, mat, 0.014), b = new THREE.Box3().setFromObject(o); o.userData = { w: b.max.x - b.min.x, x0: b.min.x, h: b.max.y - b.min.y, y0: b.min.y }; holder.add(o); made.set(text, o); }
      return made.get(text);
    };
    const last = cast(full), size = Math.min((boxW * 0.93) / last.userData.w, boxH / last.userData.h);   // it is turned a little, so its near edge comes out wider
    const w = last.userData.w * size, h = last.userData.h * size, left = align === "center" ? x - w / 2 : x;
    s.g3.add(holder);
    const steps = 16, from = typeof item.from === "number" ? item.from : 0;
    s.move.push((t) => {
      const pace = M.arrive / kit.motion.arrive, p = clamp((t - cue + 0.3) / (0.62 * pace)), e = kit.ease((t - cue + 0.3) / (0.4 * pace)), n = Math.round(smooth(p) * steps) / steps;
      const show = p >= 1 ? full : figure(from + (item.value - from) * n, item);
      const o = cast(show), c = camera(s, t);
      for (const other of made.values()) other.visible = other === o;
      holder.visible = t > cue - 0.3;
      const ox = align === "center" ? -(o.userData.w / 2 + o.userData.x0) : -(last.userData.w / 2 + last.userData.x0);
      o.position.set(ox, -(o.userData.y0 + last.userData.h / 2), 0);
      at3(holder, left + w / 2, y + h / 2 + (1 - e) * M.rise * 2, size * mix(0.96, 1, e));
      holder.rotation.set(-0.06, -0.16 + c.ry * 0.5 + 0.06 * smooth(t / Math.max(1, s.dur)), 0);
    });
    return { w, h };
  }

  // -- the scene types --------------------------------------------------------------------------------------

  const SCENES = {
    /** A place filling the frame. The picture does the talking; the line at the foot is optional. */
    world(s) {
      const b = s.box, t0 = s.sc.text ? spoken(s, s.sc.text, "headline", { type: { lines: 3 } }) : look.said ? aloud(s) : null, lift = s.sc.label ? 28 * 1.2 + 24 : 0, h = (t0 ? t0.h : 0) + lift, y = b.bot - h;
      if (s.people) seat(s, b.x, b.top, b.w, b.bot - b.top - (h ? h + 48 : 0));
      if (!h) return;
      s.words = { top: y, bot: b.bot };
      eyebrow(s, b.x, y);
      if (t0) s.draw.push((c, t) => t0.paint(c, b.x, y + lift, t));
    },

    statement(s) {
      const n = words(s.sc.text).length, t0 = spoken(s, s.sc.text, n <= 7 ? "display" : "headline"), lift = s.sc.label ? 28 * 1.2 + 24 : 0;
      const y = arrange(s, { h: t0.h + lift });
      eyebrow(s, s.box.x, y);
      s.draw.push((c, t) => t0.paint(c, s.box.x, y + lift, t));
    },

    keyword(s) {
      const t0 = spoken(s, s.sc.text, "keyword"), lift = s.sc.label ? 28 * 1.2 + 24 : 0;
      const y = arrange(s, { h: t0.h + lift, lines: t0.lay.lines.length });
      eyebrow(s, s.box.x, y);
      const paint = (c, t) => t0.paint(c, s.box.x, y + lift, t);
      if (s.behind) s.back = paint; else s.draw.push(paint);
    },

    number(s) {
      const b = s.box, cue = cueItems([{ value: s.sc.value }], s.heard, kit, s.dur)[0], late = Math.max(cue, s.heard.length ? 0 : 0.35);
      const t0 = spoken(s, s.sc.text, "title"), lift = s.sc.label ? 58 : 0;
      const figH = Math.min(420, (b.bot - b.top) * (s.asset ? 0.3 : 0.4)), total = figH + 44 + t0.h + lift;
      let y;
      if (s.people) { seat(s, b.x, b.top, b.w, b.bot - b.top - total - 40); y = s.under = b.bot - total; }
      else if (s.asset) { const room = b.bot - b.top - total - 40, size = Math.min(b.w * 0.8, room); place(s, b.x + b.w / 2, b.top + room / 2, size); y = s.under = b.bot - total; }
      else y = s.sc.place ? b.bot - total : b.top + (b.bot - b.top - total) * 0.46;
      s.words = { top: y, bot: y + total };
      eyebrow(s, b.x, y);
      const f = solidFigure(s, s.sc, b.x, y + lift, b.w, figH, late, s.gold === "value" ? "gold" : "bone");
      s.look = s.look || { x: b.x + b.w / 2, y: y + f.h / 2, r: f.h };
      s.draw.push((c, t) => t0.paint(c, b.x, y + lift + f.h + 44, t));
    },

    bars(s) {
      const b = s.box, items = s.sc.items, n = items.length, cues = cueItems(items, s.heard, kit, s.dur);
      const head = s.sc.text ? spoken(s, s.sc.text, "title") : null, topY = b.top + (head ? head.h + 60 : 0);
      if (head) s.draw.push((c, t) => head.paint(c, b.x, b.top, t));
      const gap = 32, colW = (b.w - gap * (n - 1)) / n, max = Math.max(...items.map((i) => i.value)) || 1;
      const labels = items.map((it, i) => plain(s, it.label, "body", i * kit.motion.stagger, "--text-muted", colW + gap * 0.6));
      const lh = Math.max(...labels.map((l) => l.h)), base = b.bot - lh - 28, tall = base - topY - 90, wide = Math.min(colW * 0.8, 190);
      items.forEach((it, i) => {
        const x = b.x + colW / 2 + i * (colW + gap), h = Math.max(14, (tall * it.value) / max), gold = s.gold === "value" && i === (s.sc.pick ?? -1);
        const m = new THREE.Mesh(column(wide, wide * 0.5), gold ? k.materials.gold : i === (s.sc.pick ?? -1) ? k.materials.bone : k.materials.coal);
        s.g3.add(m);
        const val = layout(g, kit, "title", words(it.display || figure(it.value, it)), colW + gap, { weight: 800 });
        const grow = (t) => kit.ease((t - cues[i]) / 0.6);
        s.move.push((t) => { const p = grow(t), hh = Math.max(0.001, h * p); at3(m, x, base - hh / 2); m.scale.set(1 / UNIT, hh / UNIT, 1 / UNIT); m.rotation.set(0.07, -0.34 + 0.08 * smooth(t / Math.max(1, s.dur)), 0); m.visible = p > 0.004; });
        s.draw.push((c, t) => {
          const p = grow(t);
          labels[i].paint(c, x, base + 26, t, "center");
          if (p > 0) draw(c, kit, val, x, base - h * p - 26 - val.h, () => ({ a: clamp(p * 1.6), color: kit.token("--text") }), "center");
        });
      });
      s.look = { x: b.x + b.w / 2, y: base - tall / 2, r: tall / 2 };
    },

    dots(s) {
      const b = s.box, total = clamp(Math.round(s.sc.total), 1, 200), cols = total <= 20 ? 5 : 10, rows = Math.ceil(total / cols);
      const t0 = spoken(s, s.sc.text, "headline"), room = b.bot - b.top - t0.h - 64, step = Math.min(b.w / cols, room / rows), r = step * 0.33;
      const x0 = b.x + step / 2, y0 = b.top + step / 2, y1 = b.top + step * rows + 64;
      const cue = cueItems([{ value: s.sc.lit }], s.heard, kit, s.dur)[0] || 0.4;
      const geo = new THREE.SphereGeometry(r / UNIT, 40, 28), off = new THREE.InstancedMesh(geo, k.materials.coal, total), lit = new THREE.InstancedMesh(geo, s.gold === "value" ? k.materials.gold : k.materials.bone, Math.max(1, s.sc.lit));
      s.g3.add(off, lit);
      const M4 = new THREE.Matrix4();
      const put = (mesh, slot, i, size, z) => { M4.makeScale(size, size, size); M4.setPosition((x0 + (i % cols) * step - F.w / 2) / UNIT, -(y0 + Math.floor(i / cols) * step - F.h / 2) / UNIT, z); mesh.setMatrixAt(slot, M4); };
      s.move.push((t) => {
        for (let i = 0; i < total; i++) {
          const come = s.first ? 1 : kit.ease((t - 0.012 * ((i % cols) + Math.floor(i / cols))) / 0.35), on = i < s.sc.lit ? kit.ease((t - cue - i * 0.07) / 0.35) : 0;
          put(off, i, i, Math.max(0.0001, come * (1 - on)), 0);
          if (i < s.sc.lit) put(lit, i, i, Math.max(0.0001, on * 1.22), 0.02 * on);
        }
        off.instanceMatrix.needsUpdate = lit.instanceMatrix.needsUpdate = true;
      });
      s.draw.push((c, t) => t0.paint(c, b.x, y1, t));
      s.look = { x: b.x + (step * cols) / 2, y: b.top + (step * rows) / 2, r: step * 5 };
    },

    gauge(s) {
      const b = s.box, t0 = spoken(s, s.sc.text, "headline"), room = b.bot - b.top - t0.h - 60, R = Math.min(b.w, room) / 2 - 34, cx = b.x + b.w / 2, cy = b.top + room / 2;
      const cue = cueItems([{ value: s.sc.value }], s.heard, kit, s.dur)[0], share = clamp(s.sc.value / 100), N = 160;
      const path = new (class extends THREE.Curve { getPoint(u, v = new THREE.Vector3()) { const a = Math.PI / 2 - u * TAU; return v.set(Math.cos(a) * R, Math.sin(a) * R, 0); } })();
      const track = new THREE.Mesh(new THREE.TorusGeometry(R, 24, 24, 160), k.materials.coal), mat = s.gold === "value" ? k.materials.gold : k.materials.bone;
      const arc = new THREE.Mesh(new THREE.TubeGeometry(path, N, 33, 28, false), mat), capA = new THREE.Mesh(new THREE.SphereGeometry(33, 32, 24), mat), capB = capA.clone();
      const ring = new THREE.Group(); ring.add(track, arc, capA, capB); s.g3.add(ring);
      capA.position.copy(path.getPoint(0));
      const lay = layout(g, kit, "number", words(s.sc.display || figure(s.sc.value, { suffix: "%", ...s.sc })), R * 1.45, { min: 120 });
      s.move.push((t) => { const p = kit.ease((t - cue + 0.1) / 0.8) * share, c = camera(s, t); at3(ring, cx, cy, 1); ring.scale.setScalar(1 / UNIT); ring.rotation.set(0.12, -0.24 + c.ry * 0.6, 0); arc.geometry.setDrawRange(0, Math.floor(N * p) * 28 * 6); capB.position.copy(path.getPoint(Math.floor(N * p) / N)); arc.visible = capA.visible = capB.visible = p > 0.002; });
      s.draw.push((c, t) => { const a = enter(s, t, Math.max(0, cue - 0.1)); draw(c, kit, lay, cx, cy - lay.h / 2, () => ({ a, dy: (1 - a) * M.rise, color: kit.token("--text") }), "center"); t0.paint(c, b.x, b.bot - t0.h, t); });
      s.look = { x: cx, y: cy, r: R };
    },

    /** The labels are there from the start, so the scene has something to say until its figures are said. */
    compare(s) {
      const b = s.box, items = s.sc.items, n = items.length, cues = cueItems(items, s.heard, kit, s.dur);
      const head = s.sc.text ? spoken(s, s.sc.text, "title") : null, top = b.top + (head ? head.h + 48 : 0), rowH = Math.min(330, (b.bot - top) / n), y0 = top + (b.bot - top - rowH * n) * 0.4;
      if (head) s.draw.push((c, t) => head.paint(c, b.x, b.top, t));
      const max = Math.max(...items.map((i) => Math.abs(i.value) || 0)) || 1;
      items.forEach((it, i) => {
        const y = y0 + rowH * i, gold = s.gold === "value" && i === (s.sc.pick ?? -1), size = Math.min(190, rowH * 0.56);
        const val = layout(g, kit, "number", words(it.display || figure(it.value, it)), b.w * 0.62, { size, min: 90 }), lab = plain(s, it.label, "body", i * kit.motion.stagger, "--text-muted", b.w * 0.36);
        s.draw.push((c, t) => {
          const a = enter(s, t, cues[i]), p = kit.ease((t - cues[i]) / 0.7);
          draw(c, kit, val, b.x, y + rowH * 0.42 - val.h / 2, () => ({ a, dy: (1 - a) * M.rise, color: kit.token(gold ? "--gold" : "--text") }));
          lab.paint(c, b.x + b.w - lab.w, y + rowH * 0.42 + val.size * 0.3 - lab.h, t);
          c.fillStyle = kit.token("--border"); c.fillRect(b.x, y + rowH * 0.8, b.w, 6);
          c.fillStyle = kit.token(gold ? "--gold" : "--text-dim"); c.fillRect(b.x, y + rowH * 0.8, b.w * (Math.abs(it.value) / max) * p, 6);
        });
      });
      s.look = { x: b.x + b.w / 2, y: y0 + (rowH * n) / 2, r: rowH };
    },

    formula(s) {
      const b = s.box, [p, q] = s.sc.items, all = cueItems([p, q, { ...s.sc.result }], s.heard, kit, s.dur), H = b.bot - b.top;
      const line = (it, cue, y) => {
        const val = layout(g, kit, "number", words(it.display || figure(it.value, it)), b.w * 0.66, { size: Math.min(170, H * 0.15), min: 90 }), lab = plain(s, it.label, "body", cue, "--text-muted", b.w * 0.42);
        s.draw.push((c, t) => { const a = enter(s, t, cue); draw(c, kit, val, b.x, y, () => ({ a, dy: (1 - a) * M.rise, color: kit.token("--text") })); lab.paint(c, b.x + val.w + 28, y + val.h * 0.93 - lab.h, t); });
        return val.h;
      };
      const y1 = b.top + H * 0.03, h1 = line(p, all[0], y1), ry = y1 + h1 + 44, h2 = line(q, all[1], ry + 50), opSize = 76;
      s.draw.push((c, t) => {
        const w = kit.ease((t - Math.max(0, all[1] - 0.25)) / 0.45);
        c.fillStyle = kit.token("--text-dim");
        c.fillRect(b.x, ry, (b.w - opSize - 24) * w, 6);
        c.globalAlpha = w; c.fillStyle = kit.token("--text-muted"); c.font = font(kit, { weight: 700 }, opSize); c.textBaseline = "middle"; c.textAlign = "right"; c.fillText(s.sc.op || "÷", b.x + b.w, ry + 4); c.textAlign = "left"; c.textBaseline = "alphabetic"; c.globalAlpha = 1;
      });
      const y3 = ry + 50 + h2 + 70, lab = s.sc.result.label ? plain(s, s.sc.result.label, "title", all[2]) : null, room = b.bot - y3 - (lab ? lab.h + 40 : 0);
      const f = solidFigure(s, s.sc.result, b.x, y3, b.w, Math.min(400, room), all[2], s.gold === "value" ? "gold" : "bone");
      if (lab) s.draw.push((c, t) => lab.paint(c, b.x, y3 + f.h + 40, t));
      s.look = { x: b.x + f.w / 2, y: y3 + f.h / 2, r: f.h };
    },

    steps(s) {
      const b = s.box, items = s.sc.items, cues = cueItems(items, s.heard, kit, s.dur), head = s.sc.text ? spoken(s, s.sc.text, "headline") : null;
      const rows = items.map((it, i) => plain(s, it.label, "title", cues[i], "--text", b.w - 96)), gap = 40, listH = rows.reduce((n, r) => n + r.h + gap * 2, 0), total = listH + (head ? head.h + 56 : 0);
      let y = b.bot - total;
      if (s.asset) { const room = b.bot - b.top - total - 40; if (room > 200) place(s, b.x + b.w / 2, b.top + room / 2, Math.min(b.w * 0.8, room)); else s.asset.group.visible = false; s.under = y; }
      else y = s.sc.place ? b.bot - total : b.top + (b.bot - b.top - total) * 0.46;
      s.words = { top: y, bot: y + total };
      if (head) { const hy = y; s.draw.push((c, t) => head.paint(c, b.x, hy, t)); y += head.h + 56; }
      rows.forEach((r, i) => {
        const ry = y; y += r.h + gap * 2;
        s.draw.push((c, t) => {
          const a = enter(s, t, cues[i]), pick = s.gold === "value" && i === (s.sc.pick ?? -1);
          c.fillStyle = kit.token("--border"); c.fillRect(b.x, ry, b.w * kit.ease((t - cues[i] + 0.1) / 0.5), 2);
          c.globalAlpha = a; c.fillStyle = kit.token(pick ? "--gold" : "--text-dim"); c.font = font(kit, { weight: 800 }, 56); c.fillText(String(i + 1), b.x, ry + gap + 56 * 0.93 + (1 - a) * M.rise); c.globalAlpha = 1;
          r.paint(c, b.x + 96, ry + gap, t);
        });
      });
    },

    quote(s) {
      const b = s.box, t0 = spoken(s, s.sc.text, "headline", { type: { lines: 7 } }), nm = plain(s, s.sc.name, "title", 0.3), rl = s.sc.role ? plain(s, s.sc.role, "label", 0.4, "--gold-tan") : null;
      const total = t0.h + 56 + nm.h + (rl ? rl.h + 14 : 0), y = b.top + (b.bot - b.top - total) * 0.42;
      s.draw.push((c, t) => { t0.paint(c, b.x, y, t); nm.paint(c, b.x, y + t0.h + 56, t); if (rl) rl.paint(c, b.x, y + t0.h + 56 + nm.h + 14, t); });
    },

    end(s) {
      const page = kit.pages[P.page] || kit.pages[kit.defaultPage], b = s.box, cx = F.w / 2, who = s.sc.name || page.handle, name = plain(s, who, "title", 0.12);
      const lockH = kit.px("--sc-lockup-h") * 2, chipText = s.sc.cta, size = kit.px("--sc-cta") * 1.35, under = lockH + (who ? 56 + name.h : 0), total = under + (chipText ? 72 + size * 2.5 : 0), y = F.h / 2 - total * 0.55;
      s.bare = true;
      s.draw.push((c, t) => {
        const a = enter(s, t, 0);
        c.globalAlpha = a; lockup(c, cx, y + (1 - a) * M.rise, 2, page.descriptor, F.w - kit.px("--sc-margin") * 2, true); c.globalAlpha = 1;
        name.paint(c, cx, y + lockH + 56, t, "center");
        if (!chipText) return;                                    // a brand with no address yet ends on its logo
        const p = enter(s, t, 0.24), cy = y + under + 72 + (1 - p) * M.rise;
        c.font = font(kit, { weight: 700 }, size);
        const w = c.measureText(chipText).width + size * 2.5, h = size * 2.4;
        c.globalAlpha = p; c.fillStyle = kit.token("--gold"); c.beginPath(); c.roundRect(cx - w / 2, cy, w, h, h / 2); c.fill();
        c.fillStyle = kit.token("--bg"); c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(chipText, cx, cy + h / 2 + size * 0.04); c.textAlign = "left"; c.textBaseline = "alphabetic"; c.globalAlpha = 1;
      });
    },
  };

  /** A bar of unit height, standing in pixels across and deep. */
  function column(w, d) { const o = new THREE.BoxGeometry(w, 1, d, 1, 1, 1); return o; }

  // -- grounds and furniture ------------------------------------------------------------------------------------

  function ground(c, s, t) {
    const look = s.look || { x: F.w / 2, y: F.h * 0.42, r: 360 }, p = clamp(t / Math.max(0.5, s.dur));
    const glow = (x, y, r, name, a) => { const q = c.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, kit.ink(name, a)); q.addColorStop(0.55, kit.ink(name, a * 0.32)); q.addColorStop(1, kit.ink(name, 0)); c.fillStyle = q; c.fillRect(0, 0, F.w, F.h); };
    c.fillStyle = kit.token("--bg");
    c.fillRect(0, 0, F.w, F.h);
    const kind = s.sc.ground || "black";
    if (kind === "black") {
      glow(F.w / 2, -F.h * 0.12, F.h * 0.55, "--text", 0.07);
      const h = 1500, w = (h * kit.spark.box[2]) / kit.spark.box[3];
      c.save(); c.globalAlpha = kit.px("--sc-watermark-opacity"); c.translate(F.w * 0.92, F.h * 0.5 - 20 * p); c.rotate((-12 * Math.PI) / 180); c.drawImage(kit.spark.img, -w / 2, -h / 2, w, h); c.restore();
    } else if (kind === "coal") {
      const q = c.createLinearGradient(0, 0, 0, F.h); q.addColorStop(0, kit.token("--border")); q.addColorStop(0.75, kit.token("--surface-2")); c.fillStyle = q; c.fillRect(0, 0, F.w, F.h);
      glow(F.w * 0.25, F.h * 0.1, F.h * 0.7, "--text-ghost", 0.35);
    } else if (kind === "spot") {
      glow(look.x, look.y, Math.max(520, look.r * 2.5), "--text-ghost", 0.62);
    } else if (kind === "stage") {
      const y = s.floor || F.h * 0.62;
      glow(look.x, y - 40, F.w * 0.95, "--text-ghost", 0.55);
      const q = c.createLinearGradient(0, y, 0, F.h); q.addColorStop(0, kit.token("--border")); q.addColorStop(0.5, kit.token("--surface-1")); q.addColorStop(1, kit.token("--bg")); c.fillStyle = q; c.globalAlpha = 0.8; c.fillRect(0, y - 26, F.w, F.h - y + 26); c.globalAlpha = 1;
      const f = c.createLinearGradient(0, y - 150, 0, y + 40); f.addColorStop(0, kit.ink("--bg", 0)); f.addColorStop(0.65, kit.ink("--bg", 0.55)); f.addColorStop(1, kit.ink("--bg", 0)); c.fillStyle = f; c.fillRect(0, y - 150, F.w, 190);
    } else if (kind === "grid") {
      glow(look.x, look.y, 900, "--border", 0.75);
      c.fillStyle = kit.token("--border");
      const step = F.w / 10, off = (step * p * 0.5) % step;
      for (let x = 0; x <= F.w; x += step) c.fillRect(x, 0, 1.5, F.h);
      for (let y = -off; y <= F.h; y += step) c.fillRect(0, y, F.w, 1.5);
      const q = c.createRadialGradient(look.x, look.y, 200, look.x, look.y, F.h * 0.62); q.addColorStop(0, kit.ink("--bg", 0)); q.addColorStop(1, kit.ink("--bg", 0.92)); c.fillStyle = q; c.fillRect(0, 0, F.w, F.h);
    } else if (kind === "rings") {
      glow(look.x, look.y, 700, "--border", 0.8);
      c.lineWidth = 2;
      for (let i = 1; i < 8; i++) { const r = i * 150 + 40 * p; c.strokeStyle = kit.ink("--text-dim", 0.42 * (1 - i / 8)); c.beginPath(); c.arc(look.x, look.y, r, 0, TAU); c.stroke(); }
    }
    c.save(); c.globalAlpha = 0.022; c.fillStyle = c.createPattern(grain, "repeat"); c.fillRect(0, 0, F.w, F.h); c.restore();   // breaks up banding in the dark
  }

  function across(c, size, descriptor) {
    const [, , cw, ch] = kit.logoCrop, w = (kit.px("--sc-lockup-h") * size * cw) / ch, d = kit.px("--sc-descriptor") * size;
    c.font = font(kit, { weight: 700 }, d);
    return descriptor ? w + kit.px("--sc-lockup-gap") * size * 2 + 1 + measure(c, descriptor, d, 0.18) - 0.18 * d : w;
  }

  /** The logo and the page's name, no wider than `room`: a brand whose logo is its whole name is drawn smaller rather than off the frame. */
  function lockup(c, x, y, size, descriptor, room, centred = false) {
    if (kit.logoSays) descriptor = "";                                // the logo spells the name already
    const h0 = kit.px("--sc-lockup-h") * size, wide = across(c, size, descriptor);
    if (wide > room) { size *= room / wide; y += (h0 - kit.px("--sc-lockup-h") * size) / 2; }
    const h = kit.px("--sc-lockup-h") * size, [cx, cy, cw, ch] = kit.logoCrop, b = kit.logo.box, w = (h * cw) / ch, gap = kit.px("--sc-lockup-gap") * size, rule = kit.px("--sc-lockup-rule") * size, d = kit.px("--sc-descriptor") * size;
    if (centred) x -= across(c, size, descriptor) / 2;
    const k1 = kit.logo.img.naturalWidth / b[2];
    c.drawImage(kit.logo.img, (cx - b[0]) * k1, (cy - b[1]) * k1, cw * k1, ch * k1, x, y, w, h);
    if (!descriptor) return;
    c.font = font(kit, { weight: 700 }, d);
    c.fillStyle = kit.token("--border-strong"); c.fillRect(x + w + gap, y + h / 2 - rule / 2, Math.max(1.5, size), rule);
    c.fillStyle = kit.token("--text"); c.textBaseline = "alphabetic"; run(c, descriptor, x + w + gap * 2 + 1, y + h / 2 + d * 0.36, d, 0.18);
  }

  function furniture(c, s) {
    if (s.bare) return;
    const page = kit.pages[P.page] || kit.pages[kit.defaultPage], meta = kit.type.meta;
    lockup(c, F.x0, F.y0, 1, page.descriptor, F.x1 - F.x0 - meta.size * 3.2);     // clear of the count
    c.font = font(kit, meta, meta.size); c.fillStyle = kit.token("--text-dim"); c.textBaseline = "alphabetic";
    if (s.sc.place) c.fillStyle = kit.token("--text-muted");           // the darkest grey is lost on a picture
    c.textAlign = "right"; c.fillText(`${s.i + 1}/${S.length}`, F.x1, F.y0 + 40 + meta.size * 0.36);
    if (P.voice && P.voice.ai) c.fillText("AI voices", F.x1, F.y1 - 4);
    c.textAlign = "left";
    s.credit.forEach((l, i) => c.fillText(l, F.x0, F.y1 - 4 - (s.credit.length - 1 - i) * META));
  }

  // -- places and people ----------------------------------------------------------------------------------------

  /** The dark that lets type be read over a picture: under the lockup, behind the words, and at the foot. A chart gets the whole frame dimmed. */
  function scrim(c, s) {
    const w = s.words, chart = !w && s.sc.type !== "world", low = w && w.top > F.h * 0.4, parts = [[-1, F.h + 1, chart ? 0.74 : 0.08, chart ? 0.74 : 0.08]];      // [from, to, dark at the one, dark at the other]
    if (!chart) {
      parts.push([0, F.y0 + 80, 0.7, 0.58], [F.y0 + 80, F.y0 + 250, 0.58, 0]);          // enough for the lockup on a white wall
      if (w && !low && !s.behind) parts.push([F.y0 - 60, F.y0 + 60, 0, 0.6], [F.y0 + 60, w.bot + 60, 0.6, 0.6], [w.bot + 60, w.bot + 260, 0.6, 0]);
      if (low) parts.push([w.top - (s.people ? 130 : 260), w.top + 30, 0, 0.74], [w.top + 30, F.h, 0.74, 0.9]);
      else parts.push([F.y1 - 260, F.h, 0, 0.86]);
    }
    const dark = (y) => 1 - parts.reduce((left, [y0, y1, a0, a1]) => (y < y0 || y >= y1 ? left : left * (1 - (a0 + (a1 - a0) * (y - y0) / (y1 - y0)))), 1);
    const q = c.createLinearGradient(0, 0, 0, F.h), n = 64;
    for (let i = 0; i <= n; i++) q.addColorStop(i / n, kit.ink("--bg", dark(Math.min(F.h - 0.01, (i / n) * F.h))));
    c.fillStyle = q;
    c.fillRect(-2, -2, F.w + 4, F.h + 4);
  }

  /** The whole frame, drawn a little large as a scene lands and settling. 1 for every movement but the punchy one. */
  let hit = 1;
  const framed = (c, k) => c.setTransform(k * hit, 0, 0, k * hit, (canvas.width * (1 - hit)) / 2, (canvas.height * (1 - hit)) / 2);
  const paste = (c, pic, dy = 0) => { framed(c, 1); c.drawImage(pic, 0, dy); framed(c, scale); };

  /** A picture of the universe as this project wants its pictures. */
  function treated(s, t, pic) {
    if (!look.picture || look.picture === "plain") return pic;
    pictures ||= makePictures(gl, kit);
    return pictures.treat(pic, look.picture, { w: F.w, h: F.h, scale, frame: Math.round((s.sc.at + t) * P.fps), focus: s.people && s.room ? s.room.y + s.room.h * 0.45 : F.h * 0.56 });
  }

  /** What stands on the studio floor, again, upside down and fading. */
  function reflect(c, s, pic) {
    const w = canvas.width, h = canvas.height, q = tmp.getContext("2d"), y = s.floor * scale;
    q.setTransform(1, 0, 0, 1, 0, 0); q.globalCompositeOperation = "source-over"; q.clearRect(0, 0, w, h);
    q.setTransform(1, 0, 0, -1, 0, 2 * y); q.drawImage(pic, 0, 0);
    q.setTransform(1, 0, 0, 1, 0, 0); q.globalCompositeOperation = "destination-in";
    const far = s.under ? clamp(s.under - s.floor - 8, 40, 330) : 330;     // never through the words
    const f = q.createLinearGradient(0, y, 0, y + far * scale); f.addColorStop(0, kit.ink("--bg", 0.34)); f.addColorStop(1, kit.ink("--bg", 0)); q.fillStyle = f; q.fillRect(0, 0, w, h);
    framed(c, 1); c.save(); c.beginPath(); c.rect(0, y, w, h - y); c.clip(); c.globalAlpha = s.fade ?? 1; c.drawImage(tmp, 0, 0); c.restore();
    framed(c, scale);
  }

  /** The cast on the kit's own ground. Cut off below the frame of a closer shot, they fade out instead of ending. */
  function people(c, s, t) {
    let pic = treated(s, t, U.draw(s.shot, t, canvas.width, canvas.height));
    const e = s.first ? 1 : kit.ease(t / M.arrive), r = s.room;
    s.fade = e;
    if (["medium", "close"].includes(s.want.shot)) {
      const q = tmp.getContext("2d"), y = (r.y + r.h) * scale, f = q.createLinearGradient(0, y - 230 * scale, 0, y + 16 * scale);
      q.setTransform(1, 0, 0, 1, 0, 0); q.globalCompositeOperation = "source-over"; q.clearRect(0, 0, tmp.width, tmp.height); q.drawImage(pic, 0, 0);
      f.addColorStop(0, kit.ink("--bg", 1)); f.addColorStop(1, kit.ink("--bg", 0));
      q.globalCompositeOperation = "destination-in"; q.fillStyle = f; q.fillRect(0, 0, tmp.width, tmp.height);
      pic = tmp;
    } else if (s.sc.ground === "stage") reflect(c, s, pic);
    c.globalAlpha = e;
    paste(c, pic, (1 - e) * 60 * scale);
    c.globalAlpha = 1;
  }

  // -- a frame ------------------------------------------------------------------------------------------------------

  function layer3(s, t) {
    if (!s.g3.children.length) return false;
    for (const o of S) o.g3.visible = o === s;
    for (const m of s.move) m(t);
    lens(s, t);
    gl.render(world, eye);
    return true;
  }

  function scene(ctx, s, t) {
    const c = ctx;
    hit = M.hit && !s.bare ? 1 + M.hit * (1 - kit.ease(t / 0.32)) : 1;
    framed(c, scale);
    c.globalAlpha = 1;
    if (s.shot && s.sc.place) {
      paste(c, treated(s, t, U.draw(s.shot, t, canvas.width, canvas.height)));
      scrim(c, s);
      if (s.back) { s.back(c, t); if (s.people) paste(c, treated(s, t, U.over(s.shot))); }
    } else {
      ground(c, s, t);
      if (s.back) s.back(c, t);
      if (s.shot) people(c, s, t);
    }
    c.globalAlpha = 1;
    if (layer3(s, t)) {
      if (s.sc.ground === "stage" && s.floor && !s.sc.place) reflect(c, s, gl.domElement);
      c.globalAlpha = 1;
      paste(c, gl.domElement);
    }
    for (const d of s.draw) { c.globalAlpha = 1; d(c, t); }
    c.globalAlpha = 1;
    furniture(c, s);
  }

  function seek(n) {
    if (!P || !S.length) return;
    const t = clamp(n, 0, frames - 1) / P.fps + 1e-6;
    let i = 0;
    while (i + 1 < S.length && S[i + 1].sc.at <= t) i++;
    const on = (x) => (M.every ? Math.floor((x * P.fps) / M.every + 1e-6) * (M.every / P.fps) : x);        // held for a few frames at a time, counted from the scene's own start
    const s = S[i], lt = on(t - s.sc.at), kind = s.sc.in || "cut", T = M.transition;
    if (!i || kind === "cut" || lt >= T) { scene(g, s, lt); return; }
    const A = bufA.getContext("2d", { alpha: false }), B = bufB.getContext("2d", { alpha: false }), prev = S[i - 1], w = canvas.width, h = canvas.height, p = inOut(lt / T);
    scene(A, prev, on(t - prev.sc.at));
    scene(B, s, lt);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    if (kind === "push") { g.drawImage(bufA, 0, -h * p); g.drawImage(bufB, 0, h * (1 - p)); }
    else if (kind === "panel") {
      const lead = clamp(p * 2), tail = clamp(p * 2 - 1);
      g.drawImage(tail > 0 ? bufB : bufA, 0, 0);
      if (tail > 0) { g.save(); g.beginPath(); g.rect(0, 0, w, h * (1 - tail)); g.clip(); }
      g.fillStyle = kit.token("--border"); g.fillRect(0, h * (1 - lead), w, h);
      if (tail > 0) g.restore();
    } else if (kind === "disc") {
      const o = prev.look || { x: F.w / 2, y: F.h * 0.45 }, x = o.x * scale, y = o.y * scale, r = Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) * p;
      g.drawImage(bufA, 0, 0);
      g.save(); g.beginPath(); g.arc(x, y, r, 0, TAU); g.clip(); g.drawImage(bufB, 0, 0); g.restore();
      g.strokeStyle = kit.token("--text-dim"); g.lineWidth = 3 * scale; g.beginPath(); g.arc(x, y, Math.max(0, r), 0, TAU); g.stroke();
    }
  }

  return {
    kit, canvas, load, ready, seek, resize,
    get frames() { return frames; },
    /** Whether every place and person this project shows is ready to draw. */
    get settled() { return S.every((s) => !s.want || (s.shot && !s.old)); },
    get format() { return F; },
    /** A frame that shows what a scene is about: late, once everything has landed. */
    keyFrame(i) { const s = S[i]; return Math.min(frames - 1, Math.round((s.sc.at + Math.max(0, s.dur - 0.2)) * P.fps)); },
    /** One asset on its own, for the picker. */
    portrait(id, tone = "gold") {
      const sc = { at: 0, type: "keyword", text: "", ground: "spot", camera: "still", layout: "behind", gold: tone === "gold" ? "asset" : "none", asset: { id } };
      load({ fps: 30, length: 4, format: "square", page: kit.defaultPage, scenes: [sc, { at: 3.9, type: "end", cta: "" }] });
      const s = S[0]; s.bare = true; s.move = []; place(s, F.w / 2, F.h / 2, F.w * 0.72);
      scene(g, s, 2.2);
    },
    /** One of the cast on their own, for the picker. */
    async face(who) {
      await opened();
      const sc = { at: 0, type: "world", ground: "spot", camera: "still", shot: "close", gold: "none", cast: [{ who, do: "stand", mood: "calm", face: "camera" }] };
      load({ fps: 30, length: 4, format: "square", page: kit.defaultPage, scenes: [sc, { at: 3.9, type: "end", cta: "" }] });
      const s = S[0]; s.bare = true; s.want.box = { x: 60, y: 70, w: F.w - 120, h: F.h - 150 }; s.room = { x: 0, y: 0, w: F.w, h: F.h + 240 };
      await ready(true);
      scene(g, s, 2.2);
    },
    /** A caption style half way through a line, for the picker. */
    sample(id) {
      const words = ["Say", "it", "loud"].map((w, i) => ({ t: i * 0.3, d: 0.25, w }));
      load({ fps: 30, length: 4, format: "square", page: kit.defaultPage, look: { captions: id }, words, scenes: [{ at: 0, type: "statement", text: id === "stack" ? "Say it | *loud*" : "Say it *loud*", ground: "coal", camera: id === "solid" ? "orbit" : "still", gold: "text" }, { at: 3.9, type: "end", cta: "" }] });
      const s = S[0]; s.bare = true; s.first = id === "light";
      scene(g, s, { light: 0.5, plate: 0.5, outline: 0.5, type: 0.72, solid: 0.68 }[id] || 0.8);
    },
    /** A picture style, on somewhere (and somebody) from the video itself. */
    async pictured(id, { place, cast, shot }) {
      await opened();
      load({ fps: 30, length: 4, format: "square", page: kit.defaultPage, look: { picture: id }, scenes: [{ at: 0, type: "world", camera: "still", gold: "none", place, cast, shot }, { at: 3.9, type: "end", cta: "" }] });
      const s = S[0];
      if (cast && cast.length) { s.want.box = { x: 60, y: 90, w: F.w - 120, h: F.h - 130 }; s.shot = null; }
      await ready(true);
      hit = 1;
      paste(g, treated(s, 1, U.draw(s.shot, 1, canvas.width, canvas.height)));
    },
    /** One place, empty, for the picker. */
    async view(id, time) {
      await opened();
      load({ fps: 30, length: 4, format: "square", page: kit.defaultPage, scenes: [{ at: 0, type: "world", camera: "still", gold: "none", place: { id, time } }, { at: 3.9, type: "end", cta: "" }] });
      const s = S[0];
      await ready(true);
      paste(g, U.draw(s.shot, 2, canvas.width, canvas.height));
    },
    dispose() { drop(); if (pictures) pictures.dispose(); gl.dispose(); },
  };
}

/** The light: a dark room with softboxes. Everything reflective takes its shape from these. */
function studio(gl, kit) {
  const room = new THREE.Scene(), white = new THREE.Color(kit.token("--text"));
  const wall = new THREE.Mesh(new THREE.BoxGeometry(20, 20, 20), new THREE.MeshBasicMaterial({ color: new THREE.Color(kit.token("--border")).multiplyScalar(0.9), side: THREE.BackSide }));
  room.add(wall);
  const panel = (w, h, x, y, z, power) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: white.clone().multiplyScalar(power), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m); };
  panel(5, 5, 0, 9, 2.5, 7);            // overhead
  panel(2.2, 11, -8.5, 1.5, 3, 9);      // tall strip, left
  panel(1.6, 11, 8.5, 1, -1.5, 11);     // tall strip, right and behind
  panel(9, 7, -1.5, 2.5, 9, 0.75);      // broad and dim, in front: what flat faces see
  panel(2.4, 2.4, 4.5, 4.5, 8, 2.4);    // small front key
  const maker = new THREE.PMREMGenerator(gl), map = maker.fromScene(room, 0.025).texture;
  maker.dispose();
  return map;
}

function noise(kit) {
  const c = canvasOf(256, 256), g = c.getContext("2d"), d = g.createImageData(256, 256);
  let s = 1779033703;
  for (let i = 0; i < d.data.length; i += 4) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; const v = (s >>> 16) & 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
  g.putImageData(d, 0, 0);
  return c;
}
