/* Motion: a voice or a script as scenes from a brand kit. It uses app.js's helpers ($, api, h,
   setText, setHidden, fmt, clamp, toast, fail, pick) and its state S.

   The picture is drawn here, live, by motion/stage.js: the same code the export runs, so there is no
   preview to wait for. The project is a file on disk that an agent may be writing too, so every save
   carries the stamp of the version it started from, and a newer one on disk is loaded, not overwritten. */
"use strict";

window.Motion = (() => {
  const FIELDS = ["name", "page", "format", "length", "brief", "script", "voice", "music", "sound", "look", "scenes", "words"];
  let on = false, built = false;
  let info = null;                       // what this Mac can do, and the saved projects
  let cat = null, kit = null;            // the catalogue and the kit's own file
  let V = null, P = null;                // the open project as the server last sent it, and its live copy
  let stage = null, small = null;        // the preview, and a second one for thumbnails
  let sel = 0, frame = 0, zoom = 1, side = "board";
  let playing = false, raf = 0, clock = 0;
  let undo = [], redo = [], dirty = false, saving = null, saveTimer = 0, drawTimer = 0;
  let peaks = [], peaksFor = "", rev = 0, sceneFor = "";
  let from = "podcast", sources = null, piece = null, range = null, musicWanted = null, draft = { audio: "", script: "", music: "", name: "" };
  const thumbs = new Map(), objects = new Map(), styles = new Map();
  let turnOf = Promise.resolve(), showing = false;      // whose turn it is with the small stage; whether a new style should be played once it is drawn
  let thumbRun = 0, closeUniverse = null;
  let settling = 0, shots = [];          // the places and people being built, and what there was to say about them

  const scenes = () => P.scenes;
  const end = (i) => (i + 1 < scenes().length ? scenes()[i + 1].at : P.length);
  const total = () => Math.max(1, Math.round(P.length * P.fps));
  const at = (f) => { let i = 0; while (i + 1 < scenes().length && scenes()[i + 1].at * P.fps <= f + 0.01) i++; return i; };
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const busy = () => S && S.job && S.job.state === "running" && S.job.kind === "motion" && P && S.job.project === P.id ? S.job : null;
  const locked = () => { const j = busy(); return !!j && !["video", "universe"].includes(j.task); };
  const away = (s) => !!(s.place || s.cast);                // this scene is drawn by the DGTL Universe
  const universe = () => (info && info.universe) || { here: false };
  const problems = () => [...V.problems, ...shots.filter((x) => x.scene <= scenes().length)];
  const field = (tag, attrs, value) => { const el = h(tag, { class: "field", ...attrs }); el.value = value ?? ""; return el; };

  // -- changing the project ------------------------------------------------------------------------

  const snap = () => JSON.stringify(Object.fromEntries(FIELDS.map((k) => [k, P[k]])));

  /** Every change goes through here: one undo step (or one per burst of typing), a redraw, a save. */
  let lastTag = "", lastWhen = 0;
  function edit(fn, { tag = "", keep = false } = {}) {
    if (locked()) { toast("Wait for this to finish, or cancel it."); return; }
    const now = Date.now(), before = snap();
    if (!tag || tag !== lastTag || now - lastWhen > 1500) { undo.push(before); if (undo.length > 80) undo.shift(); }
    lastTag = tag; lastWhen = now; redo = [];
    fn(P);
    if (!keep) rev += 1;
    changed();
  }
  function changed() {
    dirty = true;
    sel = clamp(sel, 0, Math.max(0, scenes().length - 1));
    frame = clamp(frame, 0, total() - 1);
    clearTimeout(drawTimer);
    drawTimer = setTimeout(reload, 60);
    renderAll();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 450);
  }
  function step(a, b) {
    if (!a.length || locked()) return;
    b.push(snap());
    Object.assign(P, JSON.parse(a.pop()));
    lastTag = ""; rev += 1;
    changed();
  }

  async function save() {
    clearTimeout(saveTimer);
    if (saving) { await saving; if (dirty) return save(); return; }
    if (!dirty || !P) return;
    dirty = false;
    const sent = snap(), body = { stamp: V.stamp, ...Object.fromEntries(FIELDS.map((k) => [k, P[k]])) }, id = P.id;
    saving = (async () => {
      try {
        const v = await api("PUT", `/api/motion/projects/${id}`, body);
        if (!P || P.id !== id) return;
        const keep = P;
        V = v;
        if (dirty || snap() !== sent) P = keep;    // typed or dragged on while it saved: the next save carries that
        else { P = copy(v.project); if (P.scenes.length !== keep.scenes.length || P.words.length !== keep.words.length) rev += 1; }
        renderAll();
        loadWave();
      } catch (e) {
        fail(e);
        if (P && P.id === id) await open(id, true);
      }
    })();
    await saving;
    saving = null;
  }

  async function open(id, quiet = false) {
    try {
      play(false);
      const v = await api("GET", `/api/motion/projects/${id}`);
      if (!P || P.id !== id) { undo = []; redo = []; sel = 0; frame = 0; zoom = 1; side = "board"; $("moNote").value = ""; thumbs.clear(); }
      V = v; P = copy(v.project); dirty = false; rev += 1;
      piece = null;
      if (!quiet) renderAll();
      await ready();
      reload();
      renderAll();
      loadWave();
    } catch (e) { fail(e); if (!P) renderAll(); }
  }
  async function close() {
    play(false);
    if (dirty) await save();
    P = V = null; musicWanted = null;
    await overview();
    renderAll();
  }

  // -- the picture -------------------------------------------------------------------------------------

  async function ready() {
    if (stage && kit.id === P.kit) return;                // a stage is built for one brand kit; another kit gets its own
    setHidden($("moSpin"), false);
    try {
      if (!cat) cat = await (await fetch("motion/catalogue.json")).json();
      const { makeStage, closeUniverse: shut } = await import("./motion/stage.js");
      closeUniverse = shut;
      const made = await makeStage($("moCanvas"), { kit: P.kit, scale: 0.4 }), little = await makeStage(document.createElement("canvas"), { kit: P.kit, scale: 0.16 });
      for (const old of [stage, small]) if (old) old.dispose();
      stage = made; small = little; kit = made.kit;
      thumbs.clear(); $("moPage").replaceChildren();
    } finally { setHidden($("moSpin"), true); }
  }

  /** Draw this project in another brand kit. The page and the end card's address become that kit's, on the server. */
  async function setKit(id) {
    if (!P || id === P.kit) return;
    if (locked()) { toast("Wait for this to finish, or cancel it."); renderPanel(); return; }
    try {
      play(false);
      if (dirty) await save();
      await api("PUT", `/api/motion/projects/${P.id}`, { stamp: V.stamp, kit: id });
      undo = []; redo = [];
      await open(P.id);
    } catch (e) { fail(e); renderPanel(); }
  }

  function reload() {
    if (!stage || !P) return;
    if (!scenes().length) { const c = $("moCanvas"); c.getContext("2d").clearRect(0, 0, c.width, c.height); return; }
    try {
      const box = $("moCanvas").parentElement.clientHeight * (window.devicePixelRatio || 1), f = kit.formats[P.format];
      stage.resize(clamp(Math.round((box / f.h) * 20) / 20, 0.25, 0.7));
      stage.load(P);
      stage.seek(frame);
      settle().then(() => { if (showing) { showing = false; demo(); } });
      drawThumbs();
    } catch (e) { console.error(e); }                 // a scene halfway through being typed: the check says what it needs
  }

  /** The first time a video goes somewhere, the place has to be built. Until then its scenes show their words alone. */
  async function settle() {
    const run = ++settling;
    if (!scenes().some(away) || !universe().here) { shots = []; return; }
    const wait = stage.settled ? 0 : setTimeout(() => { if (run === settling) setHidden($("moSpin"), false); }, 0);
    if (wait) await sleep(40);                                 // building a street holds the window for a few seconds: let it say so first
    try {
      const got = run === settling && P ? await stage.ready() : null;
      if (!got || run !== settling || !P) return;
      shots = got.map((x) => ({ level: "warning", ...x }));
      if (!playing) stage.seek(frame);
      renderPanel(); renderBlocks(); renderBoard();
    } catch (e) { console.error(e); } finally { clearTimeout(wait); if (run === settling) setHidden($("moSpin"), true); }
  }

  /** Chosen, for the eye and for a screen reader. */
  const picked = (el, on, say = "aria-pressed") => { el.classList.toggle("is-sel", on); el.setAttribute(say, String(on)); };

  /** What the small stage is showing, kept. */
  function still(c = null) {
    c = c || h("canvas", { "aria-hidden": "true" });
    c.width = small.canvas.width; c.height = small.canvas.height;
    c.getContext("2d").drawImage(small.canvas, 0, 0);
    return c;
  }

  const thumbKey = (i) => JSON.stringify([scenes()[i], end(i), P.format, P.page, P.look, !!(P.voice && P.voice.ai), scenes().length, i, P.words.filter((w) => w.t >= scenes()[i].at - 0.2 && w.t < end(i)).length]);
  /** The small stage holds one project at a time, so the ones who draw with it take turns. */
  const alone = (work) => (turnOf = turnOf.then(work).catch((e) => console.error(e)));

  /** One frame a scene, drawn a few at a time so typing stays smooth. */
  async function drawThumbs() {
    const run = ++thumbRun;
    await sleep(120);
    if (run === thumbRun) alone(() => thumbnails(run));
  }
  async function thumbnails(run) {
    if (run !== thumbRun || !P || !on) return;
    let loaded = false, built = !universe().here;
    const order = scenes().map((_, i) => i).sort((a, b) => away(scenes()[a]) - away(scenes()[b]) || a - b);       // the quick ones first
    for (const i of order) {
      const key = thumbKey(i), id = scenes()[i].key, have = thumbs.get(id);
      if (have && have.key === key) continue;
      try {
        if (!loaded) { small.load(P); loaded = true; }
        if (!built && away(scenes()[i])) { await small.ready(); built = true; if (run !== thumbRun || !P) return; }
        small.seek(small.keyFrame(i));
        thumbs.set(id, { key, c: still(have && have.c) });
      } catch (e) { continue; }
      renderBoard();
      await sleep(8);
      if (run !== thumbRun || !P) return;
    }
  }

  // -- playing ---------------------------------------------------------------------------------------------

  const sound = () => $("moSound");
  const hasSound = () => !!(P.voice || P.music || P.sound.fx);

  async function play(go = !playing) {
    if (go) showing = false;
    if (!go) {
      playing = false;
      cancelAnimationFrame(raf);
      sound().pause();
      if (P) renderPlay();
      return;
    }
    if (!P || !scenes().length) return;
    if (dirty) await save();
    if (frame >= total() - 2) frame = 0;
    const a = sound(), src = `/api/motion/projects/${P.id}/sound?k=${V.sound}`;
    playing = true;
    renderPlay();
    if (hasSound()) {
      try {
        if (!a.src.endsWith(src)) {
          setHidden($("moSpin"), false);
          a.src = src;
          await new Promise((ok, no) => { a.oncanplay = ok; a.onerror = () => no(new Error("The sound could not be mixed.")); a.load(); });
        }
        a.currentTime = frame / P.fps;
        await a.play();
      } catch (e) { playing = false; renderPlay(); if (e.name !== "AbortError") fail(e); return; } finally { setHidden($("moSpin"), true); }
    } else clock = performance.now() - (frame / P.fps) * 1000;
    const turn = () => {
      if (!playing || !P) return;
      const t = hasSound() ? a.currentTime : (performance.now() - clock) / 1000;
      frame = Math.min(total() - 1, Math.floor(t * P.fps));
      if (frame >= total() - 1 || (hasSound() && a.ended)) { play(false); }
      stage.seek(frame);
      follow();
      raf = requestAnimationFrame(turn);
    };
    turn();
  }
  /** Play the scene in hand once, without its sound, so a new style is seen moving. */
  function demo() {
    if (!P || playing || !scenes().length || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const i = sel, from = scenes()[i].at, until = Math.min(end(i) - 0.1, from + 4), started = performance.now(), back = Math.min(stage.keyFrame(i), total() - 1);
    playing = "demo";
    renderPlay();
    const turn = () => {
      if (playing !== "demo" || !P) return;
      const t = from + (performance.now() - started) / 1000;
      frame = t < until ? Math.floor(t * P.fps) : back;
      stage.seek(frame); follow();
      if (t < until) raf = requestAnimationFrame(turn); else { playing = false; renderPlay(); }
    };
    turn();
  }
  function seek(f, pickScene = true) {
    frame = clamp(Math.round(f), 0, total() - 1);
    if (playing) { if (hasSound()) sound().currentTime = frame / P.fps; else clock = performance.now() - (frame / P.fps) * 1000; }
    if (stage) stage.seek(frame);
    const i = at(frame);
    if (pickScene && i !== sel) { sel = i; renderScene(); renderBoard(); }
    follow();
  }
  function select(i, move = true) {
    sel = clamp(i, 0, scenes().length - 1);
    if (move && stage) { play(false); frame = Math.min(stage.keyFrame(sel), total() - 1); stage.seek(frame); }
    renderScene(); renderBoard(); renderBlocks(); follow();
  }

  // -- the timeline -----------------------------------------------------------------------------------------------

  const width = () => Math.max(200, Math.round(($("moScroll").clientWidth - 2) * zoom));
  const px = (t) => (t / P.length) * width();

  function follow() {
    if (!P) return;
    setText($("moTime"), `${fmt(frame / P.fps, true)} / ${fmt(P.length, true)}`);
    const x = px(frame / P.fps), box = $("moScroll");
    $("moHead").style.transform = `translateX(${x}px)`;
    if (playing && (x < box.scrollLeft + 20 || x > box.scrollLeft + box.clientWidth - 60)) box.scrollLeft = x - 80;
  }

  function canvas(id, height) {
    const c = $(id), dpr = window.devicePixelRatio || 1, W = width(), g = c.getContext("2d");
    c.style.width = `${W}px`; c.style.height = `${height}px`;
    c.width = Math.round(W * dpr); c.height = Math.round(height * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, height);
    return [g, W];
  }

  function drawLine() {
    const [g, W] = canvas("moRuler", 22);
    g.font = "600 10px Manrope"; g.fillStyle = css("--text-dim");
    const every = [1, 2, 5, 10, 15, 30].find((s) => px(s) > 46) || 60;
    for (let t = 0; t <= P.length; t += every) { const x = px(t); g.fillRect(x, 16, 1, 6); if (x < W - 24) g.fillText(fmt(t), x + 4, 13); }
    const [w] = canvas("moWave", 52);
    const n = peaks.length;
    w.fillStyle = css("--text-ghost");
    if (n) for (let x = 0; x < W; x += 3) { const v = peaks[Math.min(n - 1, Math.floor((x / W) * n))] || 0, hh = Math.max(1, v * 26); w.fillRect(x, 14 - hh / 2 + 1, 2, hh); }
    w.font = "600 11px Manrope"; w.fillStyle = css("--text-secondary");
    let last = -99;
    for (const x of P.words) { const a = px(x.t); if (a < last + 5) continue; w.fillText(x.w, a, 44); last = a + w.measureText(x.w).width; }
  }

  function renderBlocks() {
    const box = $("moBlocks");
    box.style.width = `${width()}px`;
    box.replaceChildren(...scenes().map((s, i) => {
      const b = h("button", { class: `mo-block${i === sel ? " is-sel" : ""}`, "data-i": String(i), "aria-current": String(i === sel), "aria-label": `Scene ${i + 1}, ${name(s)}` },
        h("strong", {}, String(i + 1)), h("span", {}, says(s)));
      b.style.left = `${px(s.at)}px`; b.style.width = `${Math.max(3, px(end(i) - s.at) - 2)}px`;
      if (wrong(i)) b.classList.add(`is-${wrong(i)}`);
      b.append(h("i", { class: "mo-edge", "data-edge": String(i + 1), title: i + 1 < scenes().length ? "Drag to change when the next scene starts" : "Drag to change the length" }));
      return b;
    }));
  }

  const name = (s) => (cat && cat.scenes[s.type] ? cat.scenes[s.type].name : s.type);
  const flat = (t) => String(t || "").replace(/[*|]/g, " ").replace(/\s+/g, " ").trim();
  function says(s) {
    if (s.type === "number" || s.type === "gauge") return `${s.prefix || ""}${s.value ?? ""}${s.suffix || (s.type === "gauge" ? "%" : "")} ${flat(s.text)}`;
    if (s.type === "end") return flat(s.cta);
    if (s.type === "world" && !s.text) return s.label || (s.place ? placeName(s.place.id) : "");
    return flat(s.text) || (s.items || []).map((x) => x.label).join(", ");
  }
  const placeName = (id) => ((universe().places || []).find((p) => p.id === id) || { name: id }).name;
  const castName = (id) => ((universe().cast || []).find((c) => c.id === id) || { name: id }).name;
  const wrong = (i) => { const p = problems().filter((x) => x.scene === i + 1); return p.some((x) => x.level === "error") ? "error" : p.length ? "warning" : ""; };

  function bindLine() {
    const time = (e) => { const r = $("moBlocks").getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1) * P.length; };
    const stick = (t, e) => {
      if (e.altKey) return t;
      const marks = [...(V.phrases || []).map((x) => x.at), ...P.words.map((w) => w.t)], near = marks.reduce((b, m) => (Math.abs(m - t) < Math.abs(b - t) ? m : b), 1e9);
      return Math.abs(px(near) - px(t)) < 7 ? near : Math.round(t * P.fps) / P.fps;
    };
    let scrub = false;
    const s = $("moScrub");
    s.addEventListener("pointerdown", (e) => { scrub = true; s.setPointerCapture(e.pointerId); play(false); seek(time(e) * P.fps); });
    s.addEventListener("pointermove", (e) => { if (scrub) seek(time(e) * P.fps); });
    s.addEventListener("pointerup", () => { scrub = false; });
    let edge = null;
    const box = $("moBlocks");
    box.addEventListener("pointerdown", (e) => {
      const g = e.target.closest(".mo-edge");
      if (!g || locked()) return;
      e.preventDefault();
      play(false);
      edge = { i: Number(g.dataset.edge), before: snap(), moved: false };
      box.setPointerCapture(e.pointerId);
    });
    box.addEventListener("pointermove", (e) => {
      if (!edge) return;
      const i = edge.i, n = scenes().length, lo = scenes()[i - 1].at + 0.3;
      if (i < n) {
        const t = clamp(stick(time(e), e), lo, end(i) - 0.3);
        scenes()[i].at = Number(t.toFixed(3));
        frame = Math.round(t * P.fps);
      } else {
        const r = box.getBoundingClientRect();
        P.length = Number(clamp(((e.clientX - r.left) / r.width) * P.length, Math.max(1, lo), 180).toFixed(2));
      }
      edge.moved = true;
      renderBlocks(); drawLine(); follow(); renderScene();
      clearTimeout(drawTimer);
      drawTimer = setTimeout(reload, 60);
    });
    const up = () => {
      if (!edge) return;
      const e = edge;
      edge = null;
      if (e.moved) { undo.push(e.before); redo = []; lastTag = ""; changed(); }
    };
    box.addEventListener("pointerup", up);
    box.addEventListener("pointercancel", up);
    box.addEventListener("click", (e) => { const b = e.target.closest(".mo-block"); if (b && !e.target.closest(".mo-edge")) select(Number(b.dataset.i)); });
  }

  function split() {
    const t = frame / P.fps, i = at(frame), s = scenes()[i];
    if (s.type === "end") { toast("The end card stays last. Move the playhead to another scene."); return; }
    if (t - s.at < 0.3 || end(i) - t < 0.3) { toast("Move the playhead further into the scene first."); return; }
    edit((p) => {
      const said = P.words.filter((w) => w.t >= t - 0.05 && w.t < end(i)).map((w) => w.w).join(" ");
      p.scenes.splice(i + 1, 0, { key: Math.random().toString(16).slice(2, 10), type: "statement", at: Number(t.toFixed(3)), text: said.split(" ").slice(0, 18).join(" ") || "New scene",
        ground: s.ground === "spot" ? "coal" : "spot", camera: "push", in: "cut", gold: "none" });
      sel = i + 1;
    });
  }
  function remove() {
    if (scenes().length < 2 || scenes()[sel].type === "end") { toast("The end card stays."); return; }
    edit((p) => { p.scenes.splice(sel, 1); if (p.scenes.length) p.scenes[0].at = 0; });
  }

  // -- the board and the objects ------------------------------------------------------------------------------

  function renderBoard() {
    const box = $("moBoard");
    if (!P || side !== "board") return;
    const f = kit ? kit.formats[P.format] : { w: 9, h: 16 }, old = new Map([...box.children].map((el) => [el.dataset.key, el]));
    const list = scenes().map((s, i) => {
      let el = old.get(s.key);
      if (!el) {
        el = h("button", { class: "mo-tile", "data-key": s.key }, h("span", { class: "mo-tile-img" }), h("span", { class: "mo-tile-name" }), h("span", { class: "muted mo-tile-time" }));
        el.addEventListener("click", () => select(scenes().findIndex((x) => x.key === s.key)));
      }
      const img = el.firstChild, t = thumbs.get(s.key);
      img.style.aspectRatio = `${f.w} / ${f.h}`;
      if (t && img.firstChild !== t.c) img.replaceChildren(t.c);
      setText(el.children[1], `${i + 1}. ${name(s)}`);
      setText(el.children[2], `${fmt(s.at, true)} · ${(end(i) - s.at).toFixed(1)} s`);
      picked(el, i === sel, "aria-current");
      el.classList.toggle("is-error", wrong(i) === "error");
      el.classList.toggle("is-warning", wrong(i) === "warning");
      return el;
    });
    if (list.length !== box.children.length || list.some((el, i) => box.children[i] !== el)) box.replaceChildren(...list);
    if (!list.length) box.replaceChildren(h("p", { class: "muted" }, "No scenes yet. Write the storyboard with Claude, or start from a plain draft."));
  }

  async function renderObjects() {
    const box = $("moObjects"), s = scenes()[sel], can = s && cat && cat.scenes[s.type].asset;
    if (!cat) return;
    if (!box.childElementCount) {
      const none = h("button", { class: "mo-tile mo-obj", "data-id": "" }, h("span", { class: "mo-tile-img" }), h("span", { class: "mo-tile-name" }, "None"));
      box.append(none, ...Object.entries(cat.assets).map(([id, a]) => {
        const el = h("button", { class: "mo-tile mo-obj", "data-id": id, title: a.words.join(", ") }, h("span", { class: "mo-tile-img" }), h("span", { class: "mo-tile-name" }, a.name));
        objects.set(id, el);
        return el;
      }));
      box.addEventListener("click", (e) => {
        const el = e.target.closest(".mo-obj"), now = scenes()[sel];
        if (!el || !now || !cat.scenes[now.type].asset) return;
        edit((p) => {
          const x = p.scenes[sel];
          if (el.dataset.id) { x.asset = { id: el.dataset.id }; x.layout = x.layout || "stack"; delete x.cast; if (!x.place) delete x.shot; }
          else { delete x.asset; delete x.layout; if (x.gold === "asset") x.gold = "none"; }
        });
      });
      alone(async () => {
        for (const [id, el] of objects) {
          if (!small) break;
          small.portrait(id, "gold");
          el.firstChild.append(still());
          await sleep(4);
        }
      });
    }
    for (const el of box.children) picked(el, !!s && el.dataset.id === ((s.asset && s.asset.id) || ""));
    box.classList.toggle("is-off", !can); box.inert = !can;
    setText($("moSideHint"), can ? `For scene ${sel + 1}` : s ? `${name(s)} scenes have no object` : "");
  }

  // -- the look of the whole video ----------------------------------------------------------------------------------

  const LOOKS = { captions: ["Captions", "How the words arrive"], motion: ["Movement", "How everything moves"], picture: ["Picture", "How places and people look"] };
  const lookOf = (k) => cat.looks[k][P.look[k]];
  function setLook(k, v) {
    if (P.look[k] === v) { play(false); demo(); return; }
    play(false);
    showing = true;
    edit((p) => { p.look = { ...p.look, [k]: v }; }, { keep: true });
  }
  const goTo = (which) => { side = which; renderSide(); $("moSide").querySelector(`[data-side="${which}"]`).focus({ preventScroll: true }); };

  /** The three choices, always in reach beside the video. The Style tab shows what each looks like. */
  function renderLook() {
    const box = $("moLook");
    if (!cat) return;
    if (!box.childElementCount) {
      const all = h("button", { class: "link" }, "See them all");
      all.addEventListener("click", () => goTo("style"));
      box.append(h("div", { class: "block-head" }, h("h3", {}, "Style"), all),
        h("div", { class: "mo-trio" }, ...Object.entries(LOOKS).map(([k, [name]]) => { const el = choice(name, P.look[k], Object.entries(cat.looks[k]).map(([v, x]) => [v, x.name, x.what]), (v) => setLook(k, v)); el.lastChild.dataset.look = k; return el; })));
    }
    for (const el of box.querySelectorAll("[data-look]")) { const k = el.dataset.look; el.value = P.look[k]; el.title = lookOf(k).what; }
  }

  function renderStyle() {
    const box = $("moStyle"), u = universe();
    if (!cat || !P) return;
    if (!box.childElementCount) {
      const said = h("input", { type: "checkbox", id: "moSaid" });
      said.addEventListener("change", () => { showing = true; edit((p) => { p.look = { ...p.look, said: said.checked }; }, { keep: true }); });
      for (const [k, [name, about]] of Object.entries(LOOKS)) {
        const what = h("p", { class: "muted ed-hint", id: `moWhat-${k}` }), group = h("div", { class: `mo-looks${k === "motion" ? " is-text" : ""}`, role: "radiogroup", "aria-label": `${name}. ${about}`, "aria-describedby": what.id, "data-look": k });
        const tell = (id) => setText(what, `${cat.looks[k][id].name}: ${cat.looks[k][id].what}`);
        for (const [id, x] of Object.entries(cat.looks[k])) {
          const el = h("button", { class: "mo-tile mo-look", role: "radio", "data-id": id, "aria-label": `${x.name}. ${x.what}` }, ...(k === "motion" ? [h("span", { class: "mo-tile-name" }, x.name), h("span", { class: "muted" }, x.what)] : [h("span", { class: "mo-tile-img" }), h("span", { class: "mo-tile-name" }, x.name)]));
          el.addEventListener("click", () => setLook(k, id));
          for (const ev of ["pointerenter", "focus"]) el.addEventListener(ev, () => tell(id));
          group.append(el);
          styles.set(`${k}.${id}`, el);
        }
        group.addEventListener("pointerleave", () => tell(P.look[k]));
        const parts = [h("h4", {}, name, h("span", { class: "muted" }, ` ${about}`)), group];
        if (k !== "motion") parts.push(what);
        if (k === "captions") parts.push(h("label", { class: "switch" }, said, h("span", { class: "switch-track", "aria-hidden": "true" }, h("span", {})), h("span", {}, "Caption what is said over places with no words of their own")));
        if (k === "picture") parts.push(h("p", { class: "muted ed-hint", id: "moPictureNote" }));
        box.append(...parts);
      }
    }
    for (const group of box.querySelectorAll("[data-look]")) {
      const k = group.dataset.look;
      for (const el of group.children) { const mine = el.dataset.id === P.look[k]; el.setAttribute("aria-checked", String(mine)); el.classList.toggle("is-sel", mine); }
      const what = $(`moWhat-${k}`);
      if (what && !group.matches(":hover, :focus-within")) setText(what, `${lookOf(k).name}: ${lookOf(k).what}`);
    }
    $("moSaid").checked = !!P.look.said;
    $("moSaid").disabled = !P.words.length;
    $("moSaid").parentElement.title = P.words.length ? "" : "This needs a voice with its words timed.";
    setText($("moPictureNote"), u.here ? (scenes().some(away) ? "" : "No scene has a place or people yet. Add one from Cast or Places and this shows.") : "These change the DGTL Universe's places and people. Bring them in from Cast or Places first.");
    setText($("moSideHint"), "For the whole video");
    drawStyles();
  }

  /** The tiles: a line in each caption style, and somewhere from this video in each picture style. */
  function drawStyles() {
    if (!small || !P) return;
    for (const id of Object.keys(cat.looks.captions)) {
      const el = styles.get(`captions.${id}`);
      if (el.dataset.drawn) continue;
      el.dataset.drawn = "1";
      alone(async () => { small.sample(id); el.firstChild.replaceChildren(still()); await sleep(4); });
    }
    if (!universe().here) return;
    const own = scenes().find((s) => s.place) || scenes().find((s) => s.cast), first = universe().places.find((p) => p.kind === "town");
    const at = { place: (own && own.place) || { id: first.id, time: "golden", weather: "clear", light: "bright" }, cast: (own && own.cast) || [], shot: own ? own.shot : "establishing" }, key = JSON.stringify(at);
    for (const id of Object.keys(cat.looks.picture)) {
      const el = styles.get(`picture.${id}`);
      if (el.dataset.drawn === key) continue;
      el.dataset.drawn = key;
      alone(async () => { if (el.dataset.drawn !== key) return; await small.pictured(id, at); el.firstChild.replaceChildren(still()); await sleep(4); });
    }
  }

  // -- the cast and the places ------------------------------------------------------------------------------------

  function tile(id, label, picture, title = "") {
    const img = h("span", { class: "mo-tile-img" });
    if (picture) img.append(h("img", { src: picture, alt: "", loading: "lazy" }));
    return h("button", { class: "mo-tile mo-obj", "data-id": id, title }, img, h("span", { class: "mo-tile-name" }, label));
  }

  /** They come from a DGTL Camera checkout on this Mac, once. Returns true when there is nothing to choose from yet. */
  function missing(box) {
    const u = universe(), j = busy(), working = j && j.task === "universe";
    if (u.here) return false;
    const go = h("button", { class: "btn btn-primary" }, working ? "Bringing them in…" : "Bring them in");
    go.disabled = !!j;
    go.addEventListener("click", () => run("universe"));
    box.classList.remove("is-off"); box.inert = false;
    box.replaceChildren(h("p", { class: "muted" }, u.from ? "The DGTL Universe's cast and places come from DGTL Camera, which is on this Mac. Copying them takes about a minute, once." : "The DGTL Universe's cast and places come from a DGTL Camera checkout, and there isn't one on this Mac."),
      ...(u.from ? [h("div", {}, go)] : []));
    delete box.dataset.pack;
    return true;
  }

  function renderCast() {
    const box = $("moCast"), s = scenes()[sel], can = s && cat && cat.scenes[s.type].cast, u = universe();
    if (!cat) return;
    if (missing(box)) { setText($("moSideHint"), ""); return; }
    if (box.dataset.pack !== u.commit) {
      box.dataset.pack = u.commit;
      const of = (kind) => u.cast.filter((c) => c.kind === kind).map((c) => tile(c.id, c.name, c.picture, c.role));
      box.replaceChildren(h("h4", {}, "People"), ...of("person"), h("h4", {}, "Monsters"), ...of("monster"),
        h("p", { class: "muted ed-hint" }, "The people are drawn from real ones. Get their yes before a video with them in it is posted."));
      box.onclick = (e) => {
        const el = e.target.closest(".mo-obj"), now = scenes()[sel];
        if (!el || !now || !cat.scenes[now.type].cast) return;
        const id = el.dataset.id, list = now.cast || [], inIt = list.some((c) => c.who === id);
        if (!inIt && list.length >= cat.cast.most) { toast(`A scene holds ${cat.cast.most} people at most.`); return; }
        edit((p) => {
          const x = p.scenes[sel], monster = u.cast.find((c) => c.id === id).kind === "monster";
          x.cast = inIt ? list.filter((c) => c.who !== id) : [...list, { who: id, do: monster ? "loom" : "stand", mood: "calm", face: "camera" }];
          if (!x.cast.length) { delete x.cast; if (!x.place) delete x.shot; return; }
          delete x.asset;
          if (x.gold === "asset") x.gold = "none";
          if (!x.shot || ["establishing", "aerial"].includes(x.shot)) x.shot = "full";
          if (["statement", "keyword"].includes(x.type)) x.layout = x.layout || "stack";
        });
      };
    }
    const chosen = new Set(((s && s.cast) || []).map((c) => c.who));
    for (const el of box.querySelectorAll(".mo-obj")) picked(el, chosen.has(el.dataset.id));
    box.classList.toggle("is-off", !can); box.inert = !can;
    setText($("moSideHint"), can ? `For scene ${sel + 1}` : s ? `${name(s)} scenes have no people` : "");
  }

  const GROUPS = { town: "Toronto", room: "Shops and rooms", home: "Homes", tower: "DGTL Tower", rent: "DGTL Rent" };
  function renderPlaces() {
    const box = $("moPlaces"), s = scenes()[sel], can = s && cat && cat.scenes[s.type].place, u = universe();
    if (!cat) return;
    if (missing(box)) { setText($("moSideHint"), ""); return; }
    if (box.dataset.pack !== u.commit) {
      box.dataset.pack = u.commit;
      const again = h("button", { class: "link" }, "Bring in again");
      again.addEventListener("click", () => run("universe"));
      box.replaceChildren(...Object.entries(GROUPS).flatMap(([k, title], i) => [h("h4", {}, title), ...(i ? [] : [tile("", "None")]), ...u.places.filter((p) => p.kind === k).map((p) => tile(p.id, p.name.replace(/^DGTL (Tower|Rent|Studios), (the )?/, ""), p.picture, p.name))]),
        h("div", { class: "mo-row-end" }, h("span", { class: "muted ed-hint" }, `From DGTL Camera as it was on ${u.dated}.`), ...(u.from ? [again] : [])));
      box.onclick = (e) => {
        const el = e.target.closest(".mo-obj"), now = scenes()[sel];
        if (!el || !now || !cat.scenes[now.type].place) return;
        if (!el.dataset.id && now.type === "world") { toast("A place scene needs a place. Change its type first."); return; }
        edit((p) => {
          const x = p.scenes[sel], was = x.place, P2 = u.places.find((q) => q.id === el.dataset.id);
          if (!P2) { delete x.place; if (!x.cast) delete x.shot; return; }
          x.place = { id: P2.id, time: was ? was.time : ["tower", "rent"].includes(P2.kind) ? "dusk" : "day", weather: P2.sky && was ? was.weather : "clear", light: was && !P2.open ? was.light : "bright" };
          if (x.shot === "aerial" && !(P2.kind === "town" && P2.open)) x.shot = "establishing";
          if (!x.shot) x.shot = x.cast ? "full" : "establishing";
        });
      };
    }
    for (const el of box.querySelectorAll(".mo-obj")) picked(el, !!s && el.dataset.id === ((s.place && s.place.id) || ""));
    box.classList.toggle("is-off", !can); box.inert = !can;
    setText($("moSideHint"), can ? `For scene ${sel + 1}` : s ? `${name(s)} scenes have no place` : "");
  }

  // -- the scene in hand --------------------------------------------------------------------------------------------

  const GOLD = { text: "A phrase", asset: "Object", value: "Figure", chip: "Button", none: "None" };
  function goldFor(s) {
    if (s.type === "end") return ["chip", "none"];
    const out = [];
    if (["statement", "keyword", "world", "quote", "compare", "number", "dots", "gauge", "steps", "bars"].includes(s.type)) out.push("text");
    if (["number", "bars", "dots", "gauge", "compare", "formula", "steps"].includes(s.type)) out.push("value");
    if (s.asset) out.push("asset");
    return [...out, "none"];
  }
  const bare = (t) => String(t || "").replace(/\*/g, "");
  function star(t) {
    if (String(t).includes("*")) return t;
    const w = String(t || "").split(" ");
    if (!w[0]) return t;
    let i = 0;
    w.forEach((x, n) => { if (x.replace(/\W/g, "").length >= w[i].replace(/\W/g, "").length) i = n; });
    w[i] = `*${w[i]}*`;
    return w.join(" ");
  }

  /** The same scene as another type: keep what carries over, fill in what the new one needs. */
  function reshape(s, type) {
    const spec = cat.scenes[type], n = { key: s.key, at: s.at, type, ground: s.ground, camera: s.camera, in: s.in, gold: s.gold };
    for (const k of ["text", "label", "source"]) if (s[k]) n[k] = s[k];
    if (spec.asset && s.asset) { n.asset = s.asset; n.layout = s.layout; }
    if (spec.cast && s.cast) { n.cast = s.cast; if (s.layout) n.layout = s.layout; }
    if (spec.place && s.place) n.place = s.place;
    if (type === "world" && !n.place && universe().here) n.place = { id: universe().places[0].id, time: "day", weather: "clear", light: "bright" };
    if ((n.place || n.cast) && s.shot) n.shot = s.shot;
    if (n.place && !n.cast && n.shot !== "aerial") n.shot = "establishing";
    const found = /\d[\d,]*(\.\d+)?/.exec(flat(s.text)), value = s.value ?? (found ? Number(found[0].replace(/,/g, "")) : 50);
    if (type === "number" || type === "gauge") { n.value = value; if (s.prefix) n.prefix = s.prefix; if (s.suffix) n.suffix = s.suffix; }
    if (type === "dots") { n.total = 100; n.lit = clamp(Math.round(value), 0, 100); }
    if (spec.items) {
      const two = [{ label: "First", value: 2 }, { label: "Second", value: 1 }];
      n.items = (s.items && s.items.length ? s.items : two).slice(0, spec.most || 5).map((x) => ({ ...x, value: x.value ?? 1 }));
      if (type === "formula") { n.items = n.items.slice(0, 2); while (n.items.length < 2) n.items.push({ label: "Second", value: 1 }); n.op = s.op || "÷"; n.result = s.result || { value: 2, label: "" }; }
      else n.pick = s.pick ?? 0;
    }
    if (type === "quote") n.name = s.name || "";
    if (type === "end") { const to = kit.pages[P.page].link || kit.pages[P.page].handle; n.cta = to ? `${to} →` : ""; }
    const ok = goldFor(n);
    if (!ok.includes(n.gold)) n.gold = ok.includes("value") ? "value" : ok[0];
    if (n.text) n.text = n.gold === "text" ? star(n.text) : bare(n.text);
    return n;
  }

  function choice(label, value, options, set) {
    const el = h("select", { class: "lib-place", "aria-label": label });
    el.append(...options.map(([v, text, title]) => h("option", { value: v, title: title || "" }, text)));
    el.value = value;
    el.addEventListener("change", () => set(el.value));
    return h("label", {}, label, el);
  }
  const title = (k) => k[0].toUpperCase() + k.slice(1).replace(/-/g, " ");
  const words = (o) => Object.keys(o).map((k) => [k, k[0].toUpperCase() + k.slice(1), typeof o[k] === "string" ? o[k] : ""]);

  function renderScene() {
    const box = $("moScene");
    if (!P || !cat || !kit) return;
    const s = scenes()[sel];
    if (!s) { sceneFor = ""; box.replaceChildren(h("h3", {}, "Scene"), h("p", { class: "muted" }, "No scenes yet.")); return; }
    const key = `${s.key}|${s.type}|${rev}`;
    const time = `${fmt(s.at, true)} to ${fmt(end(sel), true)}, ${(end(sel) - s.at).toFixed(1)} s`;
    if (key === sceneFor) { const t = box.querySelector(".mo-when"); if (t) setText(t, time); return; }
    sceneFor = key;
    const put = (fn, tag) => edit((p) => fn(p.scenes[sel]), { tag, keep: !!tag });
    const text = (label, k, opt = {}) => {
      const el = field(opt.area ? "textarea" : "input", { maxlength: String(opt.max || 200), placeholder: opt.hint || "", "aria-label": label, spellcheck: "true" }, s[k]);
      if (opt.area) el.rows = 2;
      el.addEventListener("input", () => put((x) => { if (el.value) x[k] = el.value; else delete x[k]; if (k === "text") { const n = el.value.includes("*"); if (n) x.gold = "text"; else if (x.gold === "text") x.gold = "none"; const g = box.querySelector("[data-gold]"); if (g) for (const b of g.children) b.setAttribute("aria-checked", String(b.dataset.v === x.gold)); } }, `${s.key}.${k}`));
      return h("label", { class: "mo-field" }, h("span", {}, label), el);
    };
    const num = (o, k, label, tag, blank = false) => {
      const el = field("input", { inputmode: "decimal", "aria-label": label, placeholder: label }, o()[k]);
      el.addEventListener("input", () => { const v = el.value.trim().replace(/,/g, ""); if (v === "" ? blank : Number.isFinite(Number(v))) put(() => { if (v === "") delete o()[k]; else o()[k] = Number(v); }, `${tag}.${k}`); });
      return el;
    };
    const str = (o, k, label, tag, max = 60) => {
      const el = field("input", { "aria-label": label, placeholder: label, maxlength: String(max) }, o()[k]);
      el.addEventListener("input", () => put(() => { if (el.value) o()[k] = el.value; else delete o()[k]; }, `${tag}.${k}`));
      return el;
    };
    const cur = () => scenes()[sel], spec = cat.scenes[s.type], out = [];
    out.push(h("div", { class: "block-head" }, h("h3", {}, `Scene ${sel + 1}`), h("span", { class: "muted mo-when" }, time)));
    const kinds = s.type === "end" ? ["end"] : Object.keys(cat.scenes).filter((k) => k !== "end" && (k !== "world" || s.type === k || universe().here));
    out.push(h("div", { class: "mo-pair" },
      choice("Type", s.type, kinds.map((k) => [k, cat.scenes[k].name, cat.scenes[k].what]), (v) => edit((p) => { p.scenes[sel] = reshape(p.scenes[sel], v); })),
      choice("Arrives with", s.in, words(cat.transitions), (v) => put((x) => { x.in = v; }))));
    if (s.type === "end") out.push(text("Call to action", "cta", { max: 40 }), text("Name under the logo", "name", { max: 60, hint: kit.pages[P.page].handle }));
    else if (s.type !== "formula") out.push(text(s.type === "bars" || s.type === "compare" || s.type === "steps" ? "Heading" : "Words", "text", { area: true, max: 400, hint: "Mark the gold phrase *like this*" }));
    if (s.type === "quote") out.push(h("div", { class: "mo-pair" }, text("Who said it", "name", { max: 60 }), text("Their role", "role", { max: 60 })));
    if (["statement", "keyword", "number", "world"].includes(s.type)) out.push(text("Small label above", "label", { max: 48 }));
    if (s.type === "number" || s.type === "gauge") out.push(h("div", { class: "mo-figure" }, str(cur, "prefix", "Before", s.key, 6), num(cur, "value", "Figure", s.key), str(cur, "suffix", "After", s.key, 12)));
    if (s.type === "dots") out.push(h("div", { class: "mo-figure is-two" }, num(cur, "lit", "Lit", s.key), num(cur, "total", "Out of", s.key)));
    if (spec.items) {
      const figures = spec.items.includes("value"), rows = s.items.map((it, i) => {
        const get = () => cur().items[i], tag = `${s.key}.${i}`, row = h("div", { class: `mo-item${figures ? "" : " is-text"}` });
        if (s.type !== "formula") {
          const pickIt = h("button", { class: "mo-pick", "aria-pressed": String(s.pick === i), title: "Make this the gold one", "aria-label": `Make item ${i + 1} the gold one` });
          pickIt.addEventListener("click", () => put((x) => { x.pick = i; x.gold = "value"; x.text = bare(x.text); if (!x.text) delete x.text; }));
          row.append(pickIt);
        }
        row.append(str(get, "label", "Label", tag, 120));
        if (figures) row.append(num(get, "value", "Figure", tag), str(get, "suffix", "After", tag, 12));
        if (s.type !== "formula" && s.items.length > 2) { const x = h("button", { class: "icon-btn", "aria-label": `Remove item ${i + 1}` }, "×"); x.addEventListener("click", () => put((z) => { z.items.splice(i, 1); z.pick = Math.min(z.pick ?? 0, z.items.length - 1); })); row.append(x); }
        return row;
      });
      out.push(h("div", { class: "mo-items" }, ...rows));
      if (s.type === "formula") {
        const res = () => cur().result;
        out.push(h("div", { class: "mo-pair" }, choice("Sign", s.op, ["÷", "×", "+", "−", "="].map((x) => [x, x]), (v) => put((x) => { x.op = v; })), h("label", {}, "Answer", num(res, "value", "Answer", `${s.key}.r`))),
          h("div", { class: "mo-pair" }, h("label", {}, "After it", str(res, "suffix", "%", `${s.key}.r`, 12)), h("label", {}, "What it is", str(res, "label", "Optional", `${s.key}.r`))));
      } else if (s.items.length < (spec.most || 5)) { const add = h("button", { class: "link" }, "Add a row"); add.addEventListener("click", () => put((x) => { x.items.push(figures ? { label: "", value: 1 } : { label: "" }); })); out.push(add); }
    }
    if (spec.source || s.source) out.push(text("Source line", "source", { max: 100, hint: "Source: Name, year" }));
    const gold = h("div", { class: "seg", "data-gold": "", role: "radiogroup", "aria-label": "What is gold" }, ...goldFor(s).map((g) => {
      const b = h("button", { role: "radio", "data-v": g, "aria-checked": String(s.gold === g) }, GOLD[g]);
      b.addEventListener("click", () => put((x) => { x.gold = g; if (x.text) x.text = g === "text" ? star(x.text) : bare(x.text); }));
      return b;
    }));
    out.push(h("div", { class: "mo-field" }, h("span", {}, "In gold"), gold));
    if (s.type !== "end") {
      const open = (label, what, which) => { const b = h("button", { class: "btn btn-small" }, what); b.addEventListener("click", () => { side = which; renderSide(); }); return h("label", {}, label, b); };
      const camera = choice("Camera", s.camera, words(cat.cameras), (v) => put((x) => { x.camera = v; })), list = (o) => (Array.isArray(o) ? o.map((k) => [k, title(k)]) : Object.entries(o).map(([k, v]) => [k, title(k), v]));
      const where = s.place && (universe().places || []).find((p) => p.id === s.place.id);
      if (s.place) {
        const set = (k) => (v) => put((x) => { x.place = { ...x.place, [k]: v }; });
        out.push(h("div", { class: "mo-pair" }, open("Place", placeName(s.place.id), "places"), choice("Time", s.place.time, list(cat.place.times), set("time"))));
        const extra = where && where.sky ? choice("Weather", s.place.weather, list(cat.place.weathers), set("weather")) : where && !where.open ? choice("Light", s.place.light, list(cat.place.lights), set("light")) : h("span", {});
        out.push(h("div", { class: "mo-pair" }, extra, camera));
      } else out.push(h("div", { class: "mo-pair" }, choice("Ground", s.ground, words(cat.grounds), (v) => put((x) => { x.ground = v; })), camera));
      if (away(s)) {
        const fits = Object.keys(cat.shots).filter((k) => (["establishing", "aerial"].includes(k) ? !s.cast && (k !== "aerial" || (where && where.kind === "town" && where.open)) : !!s.cast));
        const shot = fits.includes(s.shot) ? s.shot : fits[0];
        out.push(h("div", { class: "mo-pair" }, choice("Shot", s.cast && !s.shot ? "full" : shot, fits.map((k) => [k, title(k), cat.shots[k]]), (v) => put((x) => { x.shot = v; })),
          s.cast && ["statement", "keyword"].includes(s.type) ? choice("People stand", s.layout || "stack", [["stack", "Above the words"], ["under", "Under the words"], ["behind", "In front of the word"], ["side", "At the right"]], (v) => put((x) => { x.layout = v; })) : h("span", {})));
      }
      for (const [i, c] of (s.cast || []).entries()) {
        const person = (universe().cast || []).find((q) => q.id === c.who), does = cat.cast[person && person.kind === "monster" ? "monsters" : "people"], x = h("button", { class: "icon-btn", "aria-label": `Take ${castName(c.who)} out` }, "×");
        x.addEventListener("click", () => put((z) => { z.cast.splice(i, 1); if (!z.cast.length) { delete z.cast; if (z.place) z.shot = "establishing"; else delete z.shot; } }));
        const pickOne = (label, k, options) => { const el = choice(label, c[k], options, (v) => put((z) => { z.cast[i] = { ...z.cast[i], [k]: v }; })); return el; };
        out.push(h("div", { class: "mo-person" }, h("div", { class: "mo-person-head" }, castName(c.who), x),
          h("div", { class: "mo-trio" }, pickOne("Does", "do", list(does)), pickOne("Mood", "mood", list(cat.cast.moods)), pickOne("Faces", "face", list(cat.cast.faces)))));
      }
      if (spec.cast && !s.cast && !s.asset && universe().here) out.push(h("div", { class: "mo-pair" }, open("People", "Choose", "cast"), !s.place && spec.place ? open("Place", "Choose", "places") : h("span", {})));
      else if (spec.place && !s.place && universe().here) out.push(h("div", { class: "mo-pair" }, open("Place", "Choose", "places"), h("span", {})));
      if (spec.asset && !s.cast) {
        const b = h("button", { class: "btn btn-small" }, s.asset ? cat.assets[s.asset.id].name : "Choose");
        b.addEventListener("click", () => { side = "objects"; renderSide(); });
        out.push(h("div", { class: "mo-pair" }, h("label", {}, "3D object", b),
          s.asset && ["statement", "keyword"].includes(s.type) ? choice("Object sits", s.layout || "stack", [["stack", "Above the words"], ["under", "Under the words"], ["behind", "In front of the word"], ["side", "At the right"]], (v) => put((x) => { x.layout = v; })) : h("span", {})));
      }
    }
    const mine = problems().filter((x) => x.scene === sel + 1);
    out.push(h("ul", { class: "mo-check", "data-scene": "" }, ...mine.map(problem)));
    box.replaceChildren(...out);
  }

  const problem = (x) => {
    const li = h("li", { class: `is-${x.level}` }, h("span", {}, x.scene ? `Scene ${x.scene}: ${x.text}` : x.text));
    if (x.scene) { li.classList.add("is-link"); li.addEventListener("click", () => select(x.scene - 1)); }
    return li;
  };

  // -- the rest of the panel ------------------------------------------------------------------------------------------

  function renderPlay() {
    $("moPlay").innerHTML = playing ? '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5h3v11H4zM9 2.5h3v11H9z"/></svg>' : '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z"/></svg>';
    $("moPlay").setAttribute("aria-label", playing ? "Pause" : "Play");
  }
  function renderSide() {
    for (const b of $("moSide").children) b.setAttribute("aria-checked", String(b.dataset.side === side));
    setHidden($("moBoard"), side !== "board");
    setHidden($("moStyle"), side !== "style");
    setHidden($("moObjects"), side !== "objects");
    setHidden($("moCast"), side !== "cast");
    setHidden($("moPlaces"), side !== "places");
    setHidden($("moScript"), side !== "script");
    if (side === "board") { setText($("moSideHint"), ""); renderBoard(); }
    if (side === "style") renderStyle();
    if (side === "objects") renderObjects();
    if (side === "cast") renderCast();
    if (side === "places") renderPlaces();
    if (side === "script") {
      setText($("moSideHint"), "");
      const t = $("moScriptText");
      if (document.activeElement !== t && t.value !== P.script) t.value = P.script;
      const timed = P.words.length;
      setText($("moScriptHint"), !P.voice ? "No voice: the words on screen carry it." : timed ? `${timed} words timed to the voice.` : "Changed since the words were timed.");
      setHidden($("moListen"), !P.voice);
      $("moListen").disabled = !!busy();
    }
  }

  function renderPanel() {
    const j = busy(), other = S && S.job && S.job.state === "running" && !j;
    if (document.activeElement !== $("moName")) $("moName").value = P.name;
    if (!$("moFormat").childElementCount) $("moFormat").append(...[["reel", "Reel or TikTok"], ["story", "Story"], ["feed", "Feed 4:5"], ["square", "Square"]].map(([v, t]) => h("option", { value: v }, t)));
    if (kit && !$("moPage").childElementCount) $("moPage").append(...Object.entries(kit.pages).map(([k, p]) => h("option", { value: k }, p.descriptor[0] + p.descriptor.slice(1).toLowerCase())));
    $("moFormat").value = P.format; $("moPage").value = P.page;
    const brands = (info && info.kits) || [];           // the picker is only there when there is a choice
    let pick = $("moKit");
    if (!pick && brands.length > 1) {
      pick = h("select", { class: "lib-place", id: "moKit" });
      pick.addEventListener("change", (e) => setKit(e.target.value));
      $("moFormat").parentElement.before(h("label", { style: "grid-column: 1 / -1" }, "Brand kit", pick));
    }
    if (pick) {
      if (pick.dataset.kits !== brands.map((k) => k.id).join()) { pick.replaceChildren(...brands.map((k) => h("option", { value: k.id }, k.name))); pick.dataset.kits = brands.map((k) => k.id).join(); }
      pick.value = P.kit;
      setHidden(pick.parentElement, brands.length < 2);
    }
    setText($("moVoiceName"), P.voice ? `${V.names.voice || "Recording"}${P.voice.ai ? " (AI voices, said on screen)" : ""}` : "None");
    setText($("moMusicName"), P.music ? V.names.music || "Music" : "None");
    setText($("moMusicPick"), P.music ? "Change" : "Choose");
    setHidden($("moMusicOff"), !P.music);
    setHidden($("moLevelRow"), !(P.music && P.voice));
    if (kit) $("moLevel").value = P.sound.music ?? kit.sound.music;
    $("moFx").checked = P.sound.fx;
    const errors = V.problems.filter((x) => x.level === "error");
    const all = problems();
    $("moCheck").replaceChildren(...(all.length ? all.map(problem) : [h("li", { class: "is-ok" }, h("span", {}, "Nothing to fix. It fits the kit."))]));
    const inScene = $("moScene").querySelector("[data-scene]");
    if (inScene) inScene.replaceChildren(...all.filter((x) => x.scene === sel + 1).map(problem));
    const can = info ? info.can : {};
    setHidden($("moWrite"), !can.write);
    $("moWrite").disabled = $("moDraft").disabled = !!j || !!other;
    setText($("moWrite"), j && j.task === "write" ? "Writing…" : "Write with Claude");
    setHidden($("moNote"), !can.write);
    const drawing = j && j.task === "video", f = kit && kit.formats[P.format];
    $("moRender").disabled = !!j || !!other || errors.length > 0 || !scenes().length || can.draw === false || V.missing.length > 0;
    setText($("moRender"), drawing ? `Rendering… ${Math.round(j.progress * 100)}%` : f ? `Render at ${f.w}×${f.h}` : "Render");
    setText($("moWhy"), can.draw === false ? "Rendering needs Google Chrome on this Mac." : V.missing.length ? `${V.missing[0]} has moved or been deleted.` : other ? "Another render is running." : errors.length ? `${errors.length} thing${errors.length > 1 ? "s" : ""} to fix first.` : "");
    setHidden($("moJob"), !j);
    if (j) { $("moJobFill").style.width = `${Math.round(j.progress * 100)}%`; setText($("moJobLabel"), j.label); $("moJob").classList.toggle("is-open", j.task !== "video"); }
    const err = S && S.job && S.job.kind === "motion" && S.job.project === P.id && S.job.state === "error" ? S.job.error : "";
    setHidden($("moError"), !err); setText($("moError"), err || "");
    $("moRenders").replaceChildren(...V.renders.map((r) => { const b = h("button", { class: "link" }, r.name); b.addEventListener("click", () => api("POST", "/api/reveal", { path: r.file }).catch(fail)); return b; }));
    $("moUndo").disabled = !undo.length; $("moRedo").disabled = !redo.length;
    $("viewMotion").classList.toggle("is-locked", locked());
  }

  function renderAll() {
    if (!built) return;
    setHidden($("moStart"), !!P); setHidden($("moOpen"), !P);
    setHidden($("moIdle"), !!P); setHidden($("moPanel"), !P);
    if (!P) { renderStart(); return; }
    const f = kit ? kit.formats[P.format] : { w: 9, h: 16 };
    $("moCanvas").style.aspectRatio = `${f.w} / ${f.h}`;
    renderPlay(); renderSide(); renderBlocks(); drawLine(); renderLook(); renderScene(); renderPanel(); follow();
  }

  async function loadWave() {
    if (!P || peaksFor === `${P.id}${V.sound}` || !on) return;
    const want = `${P.id}${V.sound}`;
    peaksFor = want;
    if (!hasSound()) { peaks = []; drawLine(); return; }
    try { const r = await api("GET", `/api/motion/projects/${P.id}/wave`); if (P && peaksFor === want) { peaks = r.peaks; drawLine(); } } catch (e) { peaksFor = ""; }
  }

  // -- starting one ------------------------------------------------------------------------------------------------------

  async function overview() { info = await api("GET", "/api/motion"); }

  function renderStart() {
    if (!info) return;
    $("moSaved").replaceChildren(...(info.projects.length ? info.projects.map((p) => {
      const b = h("button", { class: "mo-saved-row" }, h("strong", {}, p.name), h("span", { class: "muted" }, `${p.scenes} scenes · ${fmt(p.length)}${p.from.kind ? ` · from the ${p.from.kind}` : ""}`));
      b.addEventListener("click", () => open(p.id));
      return b;
    }) : [h("p", { class: "muted" }, "Nothing here yet.")]));
    if (!info.can.journal && (from === "podcast" || from === "article")) from = "audio";
    for (const b of $("moFrom").children) { b.setAttribute("aria-checked", String(b.dataset.from === from)); setHidden(b, !info.can.journal && ["podcast", "article"].includes(b.dataset.from)); }
    renderNew();
  }

  async function renderNew() {
    const box = $("moNew"), was = from;
    if (from === "podcast" || from === "article") {
      if (!sources) {
        box.replaceChildren(h("p", { class: "muted" }, "Reading the journal…"));
        try { sources = (await api("GET", "/api/motion/sources")).sources; } catch (e) { box.replaceChildren(h("p", { class: "muted" }, e.message)); return; }
        if (from !== was || P) return;
      }
      if (piece && piece.kind === from) return renderPiece(box);
      const list = sources.filter((s) => s.kind === from);
      box.replaceChildren(...list.map((s) => {
        const b = h("button", { class: "mo-saved-row" }, h("strong", {}, s.title), h("span", { class: "muted" }, `${s.date} · ${s.about}`));
        b.addEventListener("click", async () => { try { piece = await api("GET", `/api/motion/sources/${s.kind}/${s.ref}`); range = null; renderNew(); } catch (e) { fail(e); } });
        return b;
      }));
      if (!list.length) box.replaceChildren(h("p", { class: "muted" }, "Nothing published yet."));
      return;
    }
    const nameIt = field("input", { placeholder: "Name", maxlength: "80", "aria-label": "Name" }, draft.name), text = field("textarea", { rows: "7", "aria-label": "Script", placeholder: from === "audio" ? (info.can.listen ? "What is said, if you have it written down. Leave it empty and DGTLize writes down what it hears." : "What is said, word for word") : "The words of the video, in the order they come" }, draft.script);
    nameIt.addEventListener("input", () => { draft.name = nameIt.value; }); text.addEventListener("input", () => { draft.script = text.value; });
    const rows = [nameIt];
    const file = (label, k) => { const b = h("button", { class: "btn btn-small" }, draft[k] ? "Change" : "Choose file"); b.addEventListener("click", () => { musicWanted = (p) => { draft[k] = p; renderNew(); }; pick("audio"); }); return h("div", { class: "mo-track" }, h("span", { class: "muted" }, label), h("span", { class: "mo-file" }, draft[k] ? draft[k].split("/").pop() : "None"), b); };
    if (from === "audio") rows.push(file("Recording", "audio"));
    rows.push(text, file("Music", "music"));
    const go = h("button", { class: "btn btn-primary" }, "Make it");
    go.addEventListener("click", () => {
      if (from === "audio" && !draft.audio) { toast("Choose the recording first."); return; }
      if (from === "script" && !draft.script.trim()) { toast("Write the script first."); return; }
      make({ name: draft.name || (from === "audio" ? draft.audio.split("/").pop().replace(/\.[^.]+$/, "") : draft.script.trim().split(/\s+/).slice(0, 6).join(" ")), script: draft.script, music: draft.music, ...(from === "audio" ? { voice: draft.audio } : {}) }, go, from === "audio");
    });
    rows.push(h("div", { class: "mo-row-end" }, go));
    box.replaceChildren(...rows);
  }

  function renderPiece(box) {
    const back = h("button", { class: "link" }, piece.kind === "podcast" ? "All episodes" : "All articles");
    back.addEventListener("click", () => { piece = null; $("moVoice").pause(); renderNew(); });
    const go = h("button", { class: "btn btn-primary" }, "Make it"), foot = h("div", { class: "mo-row-end mo-stick" });
    if (piece.kind === "article") {
      const about = field("textarea", { rows: "3", maxlength: "2000", "aria-label": "What the video should cover", placeholder: "What should the video cover? Leave it empty to let the storyboard choose." });
      go.addEventListener("click", () => make({ name: piece.title, source: `article:${piece.ref}`, brief: about.value }, go));
      foot.append(go);
      box.replaceChildren(back, h("h2", {}, piece.title), h("p", { class: "muted" }, piece.about), about, h("h3", {}, "Facts it can use"), h("ul", { class: "mo-facts" }, ...piece.facts.map((f) => h("li", {}, f))), foot);
      return;
    }
    const n = piece.lines.length, a = range ? range[0] : -1, b = range ? range[1] : -1;
    const lines = piece.lines.map((l, i) => {
      const el = h("button", { class: `mo-lineof${i >= a && i <= b ? " is-on" : ""}`, "aria-pressed": String(i >= a && i <= b) }, h("span", { class: "muted" }, fmt(l.start)), h("span", {}, h("strong", {}, `${l.who} `), l.text));
      el.addEventListener("click", () => { range = !range || range[0] !== range[1] ? [i, i] : [Math.min(range[0], i), Math.max(range[1], i)]; const y = box.scrollTop; renderPiece(box); box.scrollTop = y; });
      return el;
    });
    const long = range ? piece.lines[b].end - piece.lines[a].start : 0, listen = h("button", { class: "btn btn-small" }, "Listen");
    listen.disabled = go.disabled = !range;
    listen.addEventListener("click", () => {
      const v = $("moVoice"), stop = piece.lines[b].end;
      if (!v.paused) { v.pause(); return; }
      const src = `/api/motion/sources/podcast/${piece.ref}/voice`;
      if (!v.src.endsWith(src)) v.src = src;
      v.currentTime = piece.lines[a].start;
      v.ontimeupdate = () => { if (v.currentTime >= stop) v.pause(); };
      v.play().catch(fail);
    });
    go.addEventListener("click", () => { $("moVoice").pause(); make({ name: piece.title, source: `podcast:${piece.ref}`, lines: `${a + 1}-${b + 1}` }, go, info.can.listen); });
    foot.append(h("span", { class: "muted" }, range ? `${b - a + 1} line${b > a ? "s" : ""}, ${long.toFixed(0)} seconds${long > 75 ? ". Under a minute works best." : ""}` : "Click the first line, then the last."), listen, go);
    box.replaceChildren(back, h("h2", {}, piece.title), h("p", { class: "muted" }, `${n} lines. Pick a stretch that makes sense on its own.`), h("div", { class: "mo-lines" }, ...lines), foot);
  }

  async function make(body, button, listen = false) {
    button.disabled = true;
    try {
      const v = await api("POST", "/api/motion/projects", body);
      draft = { audio: "", script: "", music: "", name: "" };
      piece = null; range = null;
      await open(v.project.id);
      if (listen) run("words");
    } catch (e) { fail(e); button.disabled = false; }
  }

  async function run(task, extra = {}) {
    try { play(false); if (dirty) await save(); await api("POST", "/api/jobs", { kind: "motion", task, project: P.id, ...extra }); } catch (e) { fail(e); }
  }

  // -- wiring -------------------------------------------------------------------------------------------------------------------

  function keys(e) {
    if (!on || !P || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement ? document.activeElement.tagName : "")) return;
    const cmd = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (onButton(e)) return;
    if (cmd && k === "z") { if (e.shiftKey) step(redo, undo); else step(undo, redo); }
    else if (cmd) return;
    else if (e.key === " ") play();
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") { play(false); seek(frame + (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 10 : 1)); }
    else if (k === "b") split();
    else if (e.key === "Backspace" || e.key === "Delete") remove();
    else return;
    e.preventDefault();
  }

  function build() {
    built = true;
    bindLine();
    for (const b of $("moFrom").children) b.addEventListener("click", () => { from = b.dataset.from; piece = null; renderStart(); });
    for (const b of $("moSide").children) b.addEventListener("click", () => { side = b.dataset.side; renderSide(); });
    $("moPlay").addEventListener("click", () => play());
    $("moCanvas").addEventListener("click", () => play());
    $("moUndo").addEventListener("click", () => step(undo, redo));
    $("moRedo").addEventListener("click", () => step(redo, undo));
    $("moAdd").addEventListener("click", split);
    $("moRemove").addEventListener("click", remove);
    const z = (k) => { zoom = clamp(zoom * k, 1, 12); renderBlocks(); drawLine(); follow(); };
    $("moZoomIn").addEventListener("click", () => z(1.5));
    $("moZoomOut").addEventListener("click", () => z(1 / 1.5));
    $("moClose").addEventListener("click", close);
    $("moName").addEventListener("input", (e) => edit((p) => { p.name = e.target.value; }, { tag: "name", keep: true }));
    $("moFormat").addEventListener("change", (e) => edit((p) => { p.format = e.target.value; }));
    $("moPage").addEventListener("change", (e) => edit((p) => { p.page = e.target.value; }));
    $("moScriptText").addEventListener("input", (e) => edit((p) => { p.script = e.target.value; p.words = []; }, { tag: "script", keep: true }));
    $("moListen").addEventListener("click", () => run("words"));
    $("moDraft").addEventListener("click", async () => {
      if (scenes().length && !confirm("Start the storyboard again from the script? You can undo it.")) return;
      try { if (dirty) await save(); const before = snap(), v = await api("POST", `/api/motion/projects/${P.id}/draft`); undo.push(before); redo = []; V = v; P = copy(v.project); rev += 1; sel = 0; frame = 0; reload(); renderAll(); } catch (e) { fail(e); }
    });
    $("moWrite").addEventListener("click", () => run("write", { note: $("moNote").value.trim() }));
    $("moMusicPick").addEventListener("click", () => { musicWanted = (path) => edit((p) => { p.music = { path, start: 0 }; }); pick("audio"); });
    $("moMusicOff").addEventListener("click", () => edit((p) => { p.music = null; }));
    $("moLevel").addEventListener("change", (e) => edit((p) => { p.sound.music = Number(e.target.value); }));
    $("moFx").addEventListener("change", (e) => edit((p) => { p.sound.fx = e.target.checked; }));
    $("moRender").addEventListener("click", () => run("video"));
    $("moJobCancel").addEventListener("click", () => S.job && api("POST", `/api/jobs/${S.job.id}/cancel`).catch(fail));
    $("moCopy").addEventListener("click", async () => { try { if (dirty) await save(); const v = await api("POST", `/api/motion/projects/${P.id}/copy`); await open(v.project.id); toast("Duplicated."); } catch (e) { fail(e); } });
    $("moDelete").addEventListener("click", async () => {
      if (!confirm(`Delete “${P.name}”? Videos already rendered from it stay in your folder.`)) return;
      try { play(false); clearTimeout(saveTimer); dirty = false; await api("DELETE", `/api/motion/projects/${P.id}`); P = V = null; await overview(); renderAll(); } catch (e) { fail(e); }
    });
    new ResizeObserver(() => { if (on && P) { renderBlocks(); drawLine(); follow(); } }).observe($("moScroll"));
    window.addEventListener("keydown", keys);
    window.addEventListener("beforeunload", () => { if (dirty) save(); });
    setInterval(watch, 2000);
  }

  /** An agent may be writing the same file: pick its version up. */
  async function watch() {
    if (!on || !P || dirty || saving || document.hidden) return;
    try {
      const id = P.id, v = await api("GET", `/api/motion/projects/${id}?stamp=${V.stamp}`);
      if (v.same || !P || P.id !== id || dirty || saving) return;
      undo.push(snap()); redo = [];
      V = v; P = copy(v.project); rev += 1;
      reload(); renderAll(); loadWave();
    } catch (e) { /* the next look will do */ }
  }

  async function shown(v) {
    if (v === on) return;
    on = v;
    if (!v) { musicWanted = null; if (built) { play(false); $("moVoice").pause(); if (dirty) save(); } return; }
    if (!built) build();
    if (!cat) cat = await (await fetch("motion/catalogue.json")).json();
    try { await overview(); } catch (e) { fail(e); return; }
    renderAll();
    if (P) { reload(); loadWave(); }
  }

  function render(prev, s) {
    if (!built || !P) return;
    const was = prev && prev.job, now = s.job;
    const ended = was && now && was.id === now.id && was.state === "running" && now.state !== "running" && now.kind === "motion" && now.project === P.id;
    if (ended && now.state === "done") {
      if (now.task === "video") toast(`Rendered to ${now.folder.split("/").pop()}`);
      if (now.task === "universe") {
        overview().then(() => { if (closeUniverse) closeUniverse(); thumbs.clear(); $("moCast").dataset.pack = $("moPlaces").dataset.pack = ""; if (P) { rev += 1; reload(); renderAll(); } toast("The cast and the places are here."); }).catch(fail);
        return;
      }
      const before = snap();
      open(P.id, true).then(() => { if (now.task !== "video" && P) { undo.push(before); renderPanel(); if (now.task === "write") toast("The storyboard is written. Undo brings the old one back."); } });
    }
    if (on) { renderPanel(); renderSide(); }
  }

  /** Dropped on the tab: a sound file is this video's, never the montage's song. True when it was dealt with. */
  function dropped(paths) {
    if (!on) return false;
    const file = (paths || []).find((p) => /\.(mp3|wav|m4a|aac|flac|aif|aiff|ogg|opus)$/i.test(p));
    if (!file) toast("Motion takes a recording or music. Add clips in Montage.");
    else if (P) { edit((p) => { p.music = { path: file, start: 0 }; }); toast("Music added."); }
    else { from = "audio"; piece = null; draft.audio = file; renderStart(); }
    return true;
  }

  return { shown, render, open, dropped, picked(paths) { if (!on || !musicWanted) return false; const f = musicWanted; musicWanted = null; f(paths[0]); return true; } };
})();
