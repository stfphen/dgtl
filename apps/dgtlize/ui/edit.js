/* The Edit tab: a drafted variation as a timeline. It uses app.js's helpers ($, api, h, setText,
   setHidden, fmt, clamp, toast, fail, svg, coverPosition) and its state S; app.js calls Edit.render
   after every state and Edit.shown when the tab changes.

   Playback is instant because nothing is rendered: the song is the clock, and a few <video>
   elements holding the clips' proxies take turns, the next ones already seeked to their in points. */
"use strict";

window.Edit = (() => {
  const POOL = 4;              // the shot on screen, the next two, and one to spare for scrubbing
  const TRACK_H = 74;
  let E = null;                // the open edit, as the server last sent it
  let on = false, built = false;
  let sel = null;              // the selected shot's key
  let tool = "move";
  let zoom = 1;
  let frame = 0;               // the playhead, in output frames
  let playing = false, raf = 0, clock = 0;
  let drag = null;             // what the pointer is doing on the timeline
  let snap = true;
  let wave = null, waveFor = "";
  let bin = "board";
  const pool = [];
  const blocks = new Map();
  const lib = { q: "", items: [], seq: 0, loaded: false, more: false, offset: 0, note: "" };
  let lastError = null;

  const song = () => $("edSong");
  const segs = () => E.segments;
  const seg = (key = sel) => (E ? segs().find((s) => s.key === key) : null);
  const clipOf = (s) => E.clips[s.clip];
  const need = (s) => ((s.f1 - s.f0) / E.fps) * s.rate;
  const at = (f) => segs().find((s) => f >= s.f0 && f < s.f1) || segs()[segs().length - 1];
  const secs = (f) => f / E.fps;
  const stamp = (f) => `${fmt(secs(f), true)}`;

  async function op(body, keepSel = true) {
    if (!E) return null;
    try {
      const next = await api("POST", `/api/edits/${E.id}/ops`, body);
      E = next;
      if (!keepSel || !seg()) sel = at(frame).key;
      draw();
      return next;
    } catch (e) { fail(e); draw(); return null; }
  }

  // -- the player --------------------------------------------------------------------------

  function makePool() {
    for (let i = 0; i < POOL; i++) {
      const v = h("video", { muted: "", playsinline: "", preload: "auto", "aria-hidden": "true" });
      v.muted = true;
      $("edMedia").prepend(v);
      pool.push({ v, clip: null, key: null, want: 0 });
    }
  }

  function fit(p, s) {
    const c = clipOf(s), box = $("edMedia");
    p.v.style.objectPosition = coverPosition(c.width, c.height, box.clientWidth || 9, box.clientHeight || 16, s.crop_x, s.crop_y);
  }

  /** Give a shot a video element, loaded and waiting at a time. */
  function ready(s, t, busy) {
    let p = pool.find((x) => x.key === s.key && x.clip === s.clip);
    if (!p) {
      p = pool.find((x) => !busy.has(x) && x.clip === s.clip) || pool.find((x) => !busy.has(x));
      if (!p) return null;
      p.key = s.key;
      if (p.clip !== s.clip) { p.clip = s.clip; p.v.src = clipOf(s).proxy; }
      p.want = -1;
    }
    busy.add(p);
    if (Math.abs(p.want - t) > 0.004) { p.want = t; p.v.currentTime = t; }
    return p;
  }

  function paint(f = frame) {
    if (!E) return;
    const s = at(f), i = segs().indexOf(s);
    const t = s.src + ((f - s.f0) / E.fps) * s.rate;
    const busy = new Set();
    const now = pool.find((x) => x.key === s.key && x.clip === s.clip);
    if (now) busy.add(now);
    let p = now;
    if (!playing || !p) p = ready(s, t, busy);
    if (p) {
      fit(p, s);
      if (playing) {
        p.v.playbackRate = s.rate;
        if (p.v.paused) p.v.play().catch(() => {});
        if (Math.abs(p.v.currentTime - t) > 0.12) p.v.currentTime = t;
        p.want = -1;
      } else if (!p.v.paused) p.v.pause();
      for (const x of pool) {
        x.v.classList.toggle("is-on", x === p);
        if (x !== p && !x.v.paused) x.v.pause();
      }
    }
    for (const nxt of [segs()[i + 1], segs()[i + 2]]) if (nxt) ready(nxt, nxt.src, busy);
    placeHead();
    setText($("edTime"), `${stamp(f)} / ${stamp(E.frames)}`);
  }

  function play(yes = !playing) {
    if (!E || yes === playing) return;
    const a = song();
    if (!yes) {
      playing = false;
      cancelAnimationFrame(raf);
      a.pause();
      paint();
      renderPlay();
      return;
    }
    if (frame >= E.frames - 1) frame = 0;
    loadSong();
    const from = E.start + secs(frame);
    playing = true;
    renderPlay();
    const go = () => {
      clock = performance.now() - secs(frame) * 1000;
      const tick = () => {
        if (!playing) return;
        const t = a.paused ? (performance.now() - clock) / 1000 : a.currentTime - E.start;
        frame = clamp(Math.floor(t * E.fps + 0.25), 0, E.frames - 1);
        if (t >= E.length - 0.02) { a.pause(); playing = false; frame = 0; paint(); renderPlay(); return; }
        paint();
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    };
    const start = () => { a.currentTime = from; a.play().then(go, go); };
    if (a.readyState >= 1) start(); else a.addEventListener("loadedmetadata", start, { once: true });
  }

  /** Loaded as soon as the edit opens, so pressing play is instant. */
  function loadSong() {
    const a = song();
    if (a.dataset.src !== E.song) { a.dataset.src = E.song; a.src = E.song; }
  }

  function seek(f) {
    frame = clamp(Math.round(f), 0, E.frames - 1);
    if (playing) { song().currentTime = E.start + secs(frame); clock = performance.now() - secs(frame) * 1000; }
    paint();
  }

  function renderPlay() {
    $("edPlay").innerHTML = playing
      ? '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 3h3v10H4zM9 3h3v10H9z"/></svg>'
      : '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z"/></svg>';
    $("edPlay").setAttribute("aria-label", playing ? "Pause" : "Play");
    $("edMedia").classList.toggle("is-playing", playing);
  }

  // -- the timeline --------------------------------------------------------------------------

  const width = () => Math.max(200, ($("edScroll").clientWidth - 2) * zoom);
  const px = () => width() / E.frames;                      // pixels a frame

  function nearestBeat(f, reach = 10) {
    let best = null, gap = reach / px();
    for (const b of [...E.beats, ...(E.drop === null ? [] : [E.drop])]) {
      const g = Math.abs(b - f);
      if (g < gap) { gap = g; best = b; }
    }
    return best;
  }

  function placeHead() { $("edHead").style.transform = `translateX(${(frame * px()).toFixed(1)}px)`; }

  function drawRuler() {
    const c = $("edRuler"), W = width(), H = 22, dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    c.style.width = `${W}px`;
    const g = c.getContext("2d");
    g.scale(dpr, dpr);
    const k = px(), downs = new Set(E.downbeats);
    g.fillStyle = css("--text-ghost");
    if (E.beats.length > 1 && (E.beats[1] - E.beats[0]) * k > 3) for (const b of E.beats) if (!downs.has(b)) g.fillRect(b * k, H - 5, 1, 5);
    g.fillStyle = css("--text-dim");
    for (const b of E.downbeats) g.fillRect(b * k, H - 9, 1, 9);
    g.font = `600 10px ${css("--font-sans")}`;
    const step = [1, 2, 5, 10, 20].find((s) => s * E.fps * k > 46) || 30;
    for (let s = 0; s < E.length; s += step) g.fillText(fmt(s), s * E.fps * k + 3, 10);
    if (E.drop !== null) {
      const x = E.drop * k;
      g.fillStyle = css("--text-primary");
      g.beginPath(); g.moveTo(x - 4, 1); g.lineTo(x + 4, 1); g.lineTo(x, 8); g.fill();
    }
  }

  function drawWave() {
    const c = $("edWave"), W = width(), H = 34, dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    c.style.width = `${W}px`;
    if (!wave) return;
    const g = c.getContext("2d");
    g.scale(dpr, dpr);
    g.fillStyle = css("--text-ghost");
    const n = Math.floor(W / 3);
    for (let i = 0; i < n; i++) {
      let p = 0;
      for (let j = Math.floor((i / n) * wave.length); j < Math.max(Math.floor((i / n) * wave.length) + 1, ((i + 1) / n) * wave.length); j++) p = Math.max(p, wave[j] || 0);
      const y = Math.max(1, p * (H - 6));
      g.fillRect(i * 3, (H - y) / 2, 2, y);
    }
  }

  function makeBlock(key) {
    const b = { key, thumbs: h("div", { class: "ed-thumbs" }), label: h("span", { class: "ed-label" }), n: h("span", { class: "ed-num" }) };
    b.edge = h("div", { class: "ed-edge", title: "Drag to move this cut" });
    b.el = h("div", { class: "ed-block", role: "button", tabindex: "-1", "data-key": key }, b.thumbs, b.n, b.label, b.edge);
    b.el.addEventListener("pointerdown", (e) => startDrag(e, key));
    return b;
  }

  function drawThumbs(b, s, w) {
    const c = clipOf(s);
    const one = TRACK_H * 0.72;
    const n = clamp(Math.round(w / one), 1, 6);
    const want = [];
    for (let i = 0; i < n; i++) want.push(`/api/clips/${s.clip}/frame?t=${(s.src + need(s) * ((i + 0.5) / n)).toFixed(2)}`);
    const key = want.join();
    if (b.thumbKey === key) return;
    b.thumbKey = key;
    b.thumbs.replaceChildren(...want.map((u) => {
      const i = h("img", { alt: "", draggable: "false", loading: "lazy", src: u });
      i.style.objectPosition = coverPosition(c.width, c.height, one, TRACK_H, s.crop_x, s.crop_y);
      return i;
    }));
  }

  function drawBlocks() {
    const k = px(), box = $("edShots"), seen = new Set();
    box.style.width = `${width()}px`;
    segs().forEach((s, i) => {
      seen.add(s.key);
      let b = blocks.get(s.key);
      if (!b) { b = makeBlock(s.key); blocks.set(s.key, b); box.append(b.el); }
      const w = (s.f1 - s.f0) * k;
      b.el.style.left = `${s.f0 * k}px`;
      b.el.style.width = `${w}px`;
      b.el.classList.toggle("is-sel", s.key === sel);
      b.el.classList.toggle("is-drop", !!s.drop);
      b.el.classList.toggle("is-wait", !!E.pending[s.key]);
      b.el.title = `${s.name}\n${(need(s) / s.rate).toFixed(2)} s${s.rate === 1 ? "" : ` at ${s.rate}×`}`;
      setText(b.n, String(i + 1));
      setText(b.label, w > 86 ? s.name : "");
      setHidden(b.edge, i === 0);
      if (!drag) drawThumbs(b, s, w);
    });
    for (const [key, b] of blocks) if (!seen.has(key)) { b.el.remove(); blocks.delete(key); }
    placeHead();
  }

  function select(key, move = true) {
    sel = key;
    const s = seg();
    if (s && move && !playing && (frame < s.f0 || frame >= s.f1)) seek(s.f0);
    drawBlocks();
    renderShot();
    renderBin();
  }

  // One pointer handler: what a drag does depends on where it started and the tool in hand.
  function startDrag(e, key) {
    if (e.button !== 0 || !E) return;
    const s = seg(key), i = segs().indexOf(s);
    const edge = tool === "move" && e.target.classList.contains("ed-edge");
    const box = $("edShots").getBoundingClientRect();
    const f = (e.clientX - box.left) / px();
    e.preventDefault();
    if (tool === "split") {
      const b = snap && !e.altKey ? nearestBeat(f, 14) : null;
      select(key, false);
      op({ op: "split", key, f: Math.round(b !== null && b > s.f0 && b < s.f1 ? b : f) });
      return;
    }
    select(key, !edge);
    if (playing && (edge || tool === "slip")) play(false);
    drag = { kind: edge ? "roll" : tool === "slip" ? "slip" : "move", key, i, x: e.clientX, f0: s.f0, src: s.src,
             moved: false, before: edge ? { ...segs()[i - 1] } : null, was: { ...s } };
    $("edShots").setPointerCapture(e.pointerId);
    $("edShots").classList.add(`is-${drag.kind}`);
  }

  function onDrag(e) {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 4) return;
    drag.moved = true;
    const s = seg(drag.key), k = px();
    if (drag.kind === "roll") {
      const a = segs()[drag.i - 1];
      let f = drag.f0 + dx / k;
      const b = snap && !e.altKey ? nearestBeat(f) : null;
      f = clamp(Math.round(b === null ? f : b), a.f0 + E.minFrames, s.f1 - E.minFrames);
      s.src = Math.max(0, drag.src + ((f - drag.f0) / E.fps) * s.rate);
      a.f1 = s.f0 = f;
      drag.to = f;
      frame = f;
      drawBlocks();
      paint(f);
    } else if (drag.kind === "slip") {
      s.src = clamp(drag.src - (dx / k / E.fps) * s.rate, 0, Math.max(0, clipOf(s).duration - need(s)));
      paint(s.f0);
      frame = s.f0;
      placeHead();
      renderShot();
      setText(blocks.get(s.key).label, fmt(s.src, true));
    } else {
      const el = blocks.get(drag.key).el;
      el.classList.add("is-held");
      el.style.transform = `translateX(${dx}px)`;
      const x = (e.clientX - $("edShots").getBoundingClientRect().left) / k;
      const over = at(clamp(x, 0, E.frames - 1));
      drag.over = over.key === drag.key ? null : over.key;
      drag.insert = e.shiftKey;
      for (const b of blocks.values()) b.el.classList.toggle("is-target", b.key === drag.over);
    }
  }

  function endDrag() {
    if (!drag) return;
    const d = drag, s = seg(d.key);
    drag = null;
    $("edShots").classList.remove("is-roll", "is-slip", "is-move");
    for (const b of blocks.values()) { b.el.classList.remove("is-held", "is-target"); b.el.style.transform = ""; }
    if (!d.moved || !s) { drawBlocks(); return; }
    if (d.kind === "roll") {
      const to = d.to;
      Object.assign(s, { src: d.was.src, f0: d.was.f0 });
      Object.assign(segs()[d.i - 1], { f1: d.before.f1 });
      if (to !== undefined && to !== d.f0) op({ op: "roll", key: d.key, f: to }); else drawBlocks();
    } else if (d.kind === "slip") op({ op: "slip", key: d.key, src: Number(s.src.toFixed(3)) });
    else if (d.over) {
      if (d.insert) op({ op: "move", key: d.key, to: segs().findIndex((x) => x.key === d.over) });
      else op({ op: "swap", key: d.key, with: d.over });
    } else drawBlocks();
  }

  function bindScrub() {
    const el = $("edScrub");
    let held = false;
    const go = (e) => seek(((e.clientX - el.getBoundingClientRect().left) / width()) * E.frames);
    el.addEventListener("pointerdown", (e) => { if (e.button !== 0 || !E) return; held = true; el.setPointerCapture(e.pointerId); go(e); e.preventDefault(); });
    el.addEventListener("pointermove", (e) => { if (held) go(e); });
    const end = () => { if (!held) return; held = false; if (E) select(at(frame).key, false); };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  }

  // -- the selected shot ---------------------------------------------------------------------

  const slip = { dragging: false, grab: 0 };

  function renderShot() {
    const s = seg();
    setHidden($("edShotBlock"), !s);
    if (!s) return;
    const c = clipOf(s), i = segs().indexOf(s), n = need(s);
    setText($("edShotTitle"), `Shot ${i + 1} of ${segs().length}`);
    setText($("edShotName"), s.name);
    setText($("edShotFacts"), `${((s.f1 - s.f0) / E.fps).toFixed(2)} s · ${fmt(s.src, true)} – ${fmt(s.src + n, true)} of ${fmt(c.duration, true)}`);
    const tr = $("edSlip"), win = $("edSlipWin");
    if (tr.dataset.for !== s.clip) { tr.dataset.for = s.clip; tr.style.backgroundImage = `url("${c.strip}")`; }
    const left = (s.src / c.duration) * 100, w = Math.min(100, (n / c.duration) * 100);
    win.style.left = `${left}%`;
    win.style.width = `max(6px, ${w}%)`;
    $("edSlipL").style.width = `${left}%`;
    $("edSlipR").style.width = `${Math.max(0, 100 - left - w)}%`;
    win.setAttribute("aria-valuemin", "0");
    win.setAttribute("aria-valuemax", Math.max(0, c.duration - n).toFixed(2));
    win.setAttribute("aria-valuenow", s.src.toFixed(2));
    win.setAttribute("aria-valuetext", `${fmt(s.src, true)} to ${fmt(s.src + n, true)}`);

    const speeds = $("edSpeed");
    if (!speeds.children.length) for (const r of [0.5, 1, 1.5, 2]) {
      const b = h("button", { role: "radio", "data-r": String(r) }, `${r}×`);
      b.addEventListener("click", () => op({ op: "set", key: sel, rate: r }));
      speeds.append(b);
    }
    for (const b of speeds.children) {
      const r = Number(b.dataset.r);
      b.setAttribute("aria-checked", String(Math.abs(s.rate - r) < 0.01));
      b.disabled = !c.rates.includes(r);
      b.title = b.disabled ? "Half speed needs a clip shot at 50 frames a second or more" : "";
    }
    const wide = c.width / c.height > 9 / 16 + 0.01, tall = c.width / c.height < 9 / 16 - 0.01;
    setHidden($("edFrameRow"), !wide && !tall);
    const input = $("edFrame");
    input.dataset.axis = wide ? "crop_x" : "crop_y";
    if (document.activeElement !== input || !input.matches(":active")) input.value = String(wide ? s.crop_x : s.crop_y);
    setText($("edWhy"), (s.why || []).slice(0, 2).join(" · "));
    $("edRemove").disabled = segs().length < 2;
  }

  function bindSlip() {
    const tr = $("edSlip"), win = $("edSlipWin");
    let timer = 0;
    const set = (x) => {
      const s = seg(), r = tr.getBoundingClientRect(), c = clipOf(s);
      s.src = clamp(((x - r.left) / r.width) * c.duration - slip.grab, 0, Math.max(0, c.duration - need(s)));
      frame = s.f0;
      paint();
      renderShot();
    };
    const commit = () => { const s = seg(); if (s) op({ op: "slip", key: s.key, src: Number(s.src.toFixed(3)) }); };
    tr.addEventListener("pointerdown", (e) => {
      const s = seg();
      if (!s || e.button !== 0) return;
      play(false);
      const r = tr.getBoundingClientRect(), t = ((e.clientX - r.left) / r.width) * clipOf(s).duration;
      slip.grab = e.target === win ? t - s.src : need(s) / 2;
      slip.dragging = true;
      tr.setPointerCapture(e.pointerId);
      tr.classList.add("is-dragging");
      set(e.clientX);
      e.preventDefault();
    });
    tr.addEventListener("pointermove", (e) => { if (slip.dragging) set(e.clientX); });
    const end = () => { if (!slip.dragging) return; slip.dragging = false; tr.classList.remove("is-dragging"); commit(); };
    tr.addEventListener("pointerup", end);
    tr.addEventListener("pointercancel", end);
    win.addEventListener("keydown", (e) => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!step) return;
      e.preventDefault();
      e.stopPropagation();
      nudge(step * (e.shiftKey ? 10 : 1));
    });
    slip.nudge = (frames) => {
      const s = seg();
      if (!s) return;
      play(false);
      s.src = clamp(s.src + (frames / E.fps) * s.rate, 0, Math.max(0, clipOf(s).duration - need(s)));
      frame = s.f0;
      paint();
      renderShot();
      clearTimeout(timer);
      timer = setTimeout(commit, 400);
    };
  }
  const nudge = (n) => slip.nudge(n);

  // -- clips to put in ---------------------------------------------------------------------------

  function renderBin() {
    for (const b of $("edBinTabs").children) b.setAttribute("aria-checked", String(b.dataset.bin === bin));
    setHidden($("edSearch"), bin !== "vault");
    const s = seg(), i = s ? segs().indexOf(s) + 1 : 0;
    setText($("edBinHint"), s ? `Click a clip to put it in shot ${i}, or drag it onto any shot.` : "Select a shot, then click a clip to put it there.");
    const grid = $("edGrid");
    if (bin === "vault") {
      if (!lib.loaded) { lib.loaded = true; loadVault(true); }
      return;
    }
    const list = S.clips.filter((c) => c.status === "ready");
    const key = `board:${list.map((c) => `${c.id}@${c.start}`).join()}:${s ? s.clip : ""}`;
    if (grid.dataset.key === key) return;
    grid.dataset.key = key;
    grid.replaceChildren(...list.map((c) => tile({ name: c.name, facts: `${fmt(c.duration)} · ${Math.round(c.fps)} fps`,
      img: `/api/clips/${c.id}/frame?t=${(c.start || 0).toFixed(2)}`, body: { clip: c.id }, here: s && s.clip === c.id })));
    if (!list.length) grid.append(h("p", { class: "muted" }, "The board is empty. Pick from ClipVault, or choose a file."));
  }

  function tile({ name, facts, img, body, here, off }) {
    const t = h("button", { class: `ed-tile${here ? " is-here" : ""}${off ? " is-off" : ""}`, title: name },
      h("span", { class: "ed-tile-img" }), h("span", { class: "ed-tile-name" }, name), h("span", { class: "ed-tile-facts" }, facts));
    if (img) t.firstChild.style.backgroundImage = `url("${img}")`;
    if (off) { t.disabled = true; return t; }
    let from = null, ghost = null;
    t.addEventListener("pointerdown", (e) => { if (e.button === 0) { from = { x: e.clientX, y: e.clientY }; t.setPointerCapture(e.pointerId); } });
    const over = (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const b = el && el.closest && el.closest(".ed-block");
      return b ? b.dataset.key : null;
    };
    t.addEventListener("pointermove", (e) => {
      if (!from) return;
      if (!ghost && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 6) return;
      if (!ghost) { ghost = h("div", { class: "ed-ghost" }); ghost.style.backgroundImage = t.firstChild.style.backgroundImage; document.body.append(ghost); }
      ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      const key = over(e);
      for (const b of blocks.values()) b.el.classList.toggle("is-target", b.key === key);
    });
    const end = (e) => {
      if (!from) return;
      from = null;
      const key = ghost ? over(e) : sel;
      if (ghost) ghost.remove();
      ghost = null;
      for (const b of blocks.values()) b.el.classList.remove("is-target");
      if (e.type === "pointerup" && key) replace(key, body);
      else if (e.type === "pointerup") toast("Select a shot first.");
    };
    t.addEventListener("pointerup", end);
    t.addEventListener("pointercancel", end);
    t.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && sel) { e.preventDefault(); e.stopPropagation(); replace(sel, body); } });
    return t;
  }

  function replace(key, body) {
    play(false);
    select(key);
    return op({ op: "replace", key, ...body });
  }

  async function loadVault(reset) {
    const seq = ++lib.seq, grid = $("edGrid");
    if (reset) { lib.items = []; lib.offset = 0; }
    grid.dataset.key = "";
    if (reset) grid.replaceChildren(h("p", { class: "muted" }, "Looking in ClipVault…"));
    try {
      const q = new URLSearchParams({ connected: "1", offset: String(lib.offset) });
      if (lib.q) q.set("q", lib.q);
      const r = await api("GET", `/api/clipvault/assets?${q}`);
      if (seq !== lib.seq || bin !== "vault") return;
      lib.items.push(...r.items);
      lib.offset += 60;
      lib.more = r.has_more;
      const more = h("button", { class: "btn btn-small ed-more" }, "Load more");
      more.addEventListener("click", () => loadVault(false));
      grid.replaceChildren(...lib.items.map((it) => tile({ name: it.name, off: !it.online, img: it.thumb, body: { asset: it.id },
        facts: [it.duration ? fmt(it.duration) : "", ...(it.tags || []).slice(0, 2).map((t) => t.replace(/_/g, " "))].filter(Boolean).join(" · ") })),
        ...(lib.more ? [more] : []));
      if (!lib.items.length) grid.append(h("p", { class: "muted" }, lib.q ? "No clips match." : "ClipVault has no videos on this Mac now."));
    } catch (e) {
      if (seq === lib.seq && bin === "vault") grid.replaceChildren(h("p", { class: "muted" }, e.message));
    }
  }

  // -- the whole tab ---------------------------------------------------------------------------------

  function build() {
    if (built) return;
    built = true;
    makePool();
    renderPlay();
    $("edPlay").addEventListener("click", () => play());
    $("edMedia").addEventListener("click", () => play());
    for (const b of $("edTools").children) b.addEventListener("click", () => setTool(b.dataset.tool));
    $("edUndo").addEventListener("click", () => op({ op: "undo" }));
    $("edRedo").addEventListener("click", () => op({ op: "redo" }));
    $("edRemove").addEventListener("click", () => sel && op({ op: "remove", key: sel }, false));
    $("edSnap").addEventListener("click", () => { snap = !snap; $("edSnap").setAttribute("aria-pressed", String(snap)); });
    $("edZoomOut").addEventListener("click", () => setZoom(zoom / 1.5));
    $("edZoomIn").addEventListener("click", () => setZoom(zoom * 1.5));
    $("edShots").addEventListener("pointermove", onDrag);
    $("edShots").addEventListener("pointerup", endDrag);
    $("edShots").addEventListener("pointercancel", endDrag);
    bindScrub();
    bindSlip();
    let t = 0;
    const f = $("edFrame");
    f.addEventListener("input", () => {
      const s = seg();
      s[f.dataset.axis] = Number(f.value);
      paint(clamp(frame, s.f0, s.f1 - 1));
      clearTimeout(t);
      t = setTimeout(() => op({ op: "set", key: s.key, [f.dataset.axis]: Number(f.value) }), 350);
    });
    for (const b of $("edBinTabs").children) b.addEventListener("click", () => { bin = b.dataset.bin; lib.loaded = false; $("edGrid").dataset.key = ""; renderBin(); });
    let st = 0;
    $("edSearch").addEventListener("input", (e) => { clearTimeout(st); st = setTimeout(() => { lib.q = e.target.value.trim(); loadVault(true); }, 280); });
    $("edFile").addEventListener("click", () => { if (!sel) return toast("Select a shot first."); wantFile = sel; pick("clips"); });
    $("edName").addEventListener("change", (e) => patch({ name: e.target.value }));
    $("edPick").addEventListener("change", (e) => open({ id: e.target.value }));
    $("edDelete").addEventListener("click", () => {
      if (confirm(`Delete the edit "${E.name}"? Its clips and any exports stay.`)) api("DELETE", `/api/edits/${E.id}`).then(() => setView(S.draft ? "drafts" : "clips")).catch(fail);
    });
    $("edOverlay").addEventListener("change", (e) => op({ op: "overlay", on: e.target.checked }));
    $("edExport").addEventListener("click", () => { play(false); api("POST", "/api/jobs", { kind: "edit", edit: E.id }).catch(fail); });
    $("edJobCancel").addEventListener("click", () => S.job && api("POST", `/api/jobs/${S.job.id}/cancel`).catch(fail));
    new ResizeObserver(() => { if (on && E) layout(); }).observe($("edScroll"));
    window.addEventListener("keydown", keys);
  }

  let wantFile = null;

  function patch(body) { api("PATCH", `/api/edits/${E.id}`, body).then((e) => { E = e; draw(); }).catch((e) => { fail(e); draw(); }); }

  function setTool(t) {
    tool = t;
    for (const b of $("edTools").children) b.setAttribute("aria-checked", String(b.dataset.tool === t));
    $("edShots").dataset.tool = t;
    setText($("edHint"), { move: "Drag a shot onto another to swap them. Hold Shift to insert it there instead. Drag an edge to move the cut.",
      slip: "Drag a shot to slide its clip under the slot. The cut stays on the beat.",
      split: "Click a shot to cut it there." }[t]);
  }

  function setZoom(z) {
    zoom = clamp(z, 1, 12);
    layout();
    $("edScroll").scrollLeft = Math.max(0, frame * px() - $("edScroll").clientWidth / 2);
  }

  function keys(e) {
    if (!on || !E || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== "range") return;
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (onButton(e)) return;
    const s = seg(), i = s ? segs().indexOf(s) : 0;
    let hit = true;
    if (mod && k === "z") op({ op: e.shiftKey ? "redo" : "undo" });
    else if (mod) return;
    else if (k === " ") play();
    else if (!advanced && "vsbn".includes(k)) return;
    else if (k === "v") setTool("move");
    else if (k === "s") setTool("slip");
    else if (k === "b") setTool("split");
    else if (k === "n") $("edSnap").click();
    else if (k === ",") nudge(-1);
    else if (k === ".") nudge(1);
    else if (k === "<") nudge(-10);
    else if (k === ">") nudge(10);
    else if (k === "backspace" || k === "delete") { if (s) op({ op: "remove", key: s.key }, false); }
    else if (k === "arrowleft" || k === "arrowright") {
      const d = k === "arrowleft" ? -1 : 1;
      if (e.altKey && s) { if (segs()[i + d]) op({ op: "swap", key: s.key, with: segs()[i + d].key }); }
      else if (e.shiftKey) seek(frame + d);
      else { const n = segs()[clamp(i + d, 0, segs().length - 1)]; play(false); seek(n.f0); select(n.key); }
    } else hit = false;
    if (hit) e.preventDefault();
  }

  function layout() { drawRuler(); drawWave(); drawBlocks(); paint(); }

  function draw() {
    if (!E || !on) return;
    if (!seg()) sel = segs()[0].key;
    const key = `${E.id}`;
    loadSong();
    if (waveFor !== key) {
      waveFor = key;
      wave = null;
      api("GET", `/api/edits/${E.id}/wave`).then((r) => { if (waveFor === key) { wave = r.peaks; drawWave(); } }).catch(fail);
    }
    $("edUndo").disabled = !E.undo;
    $("edRedo").disabled = !E.redo;
    if (!drag && !slip.dragging) layout();
    renderShot();
    renderBin();
    renderSide();
  }

  function renderSide() {
    const name = $("edName");
    if (document.activeElement !== name) name.value = E.name;
    const list = S.edits || [], p = $("edPick");
    const key = JSON.stringify(list.map((x) => [x.id, x.name]));
    if (p.dataset.key !== key) { p.dataset.key = key; p.replaceChildren(...list.map((x) => h("option", { value: x.id }, x.name))); }
    p.value = E.id;
    setHidden(p, list.length < 2);
    const avg = E.length / segs().length;
    setText($("edFacts"), `${segs().length} shots · ${E.length} s · ${Math.round(E.bpm)} BPM · ${avg.toFixed(1)} s a shot`);
    $("edOverlay").checked = !!E.overlay;
    const job = S.job, running = !!job && job.state === "running", mine = running && job.kind === "edit";
    const waiting = Object.values(E.pending);
    const b = $("edExport");
    b.disabled = running || waiting.length > 0;
    setText(b, mine ? `Exporting… ${Math.round(job.progress * 100)}%` : "Export at 1080×1920");
    setText($("edBusy"), waiting.length ? `Preparing ${waiting.join(", ")}…` : running && !mine ? "Another render is running." : "");
    setHidden($("edJob"), !mine);
    if (mine) { $("edJobFill").style.width = `${Math.round(job.progress * 100)}%`; setText($("edJobLabel"), job.label); }
    const err = job && job.kind === "edit" && job.state === "error" ? job.error : "";
    setHidden($("edError"), !err);
    setText($("edError"), err || "");
  }

  async function open(body) {
    try {
      play(false);
      const e = await api("POST", "/api/edits", body);
      if (!E || E.id !== e.id) { frame = 0; sel = null; }
      E = e;
      setView("edit");
    } catch (e) { fail(e); }
  }

  return {
    open,
    render(prev, s) {
      const had = E && E.id;
      if (!drag && !slip.dragging) E = s.edit;
      setHidden($("tabEdit"), !s.edits.length);
      if (s.editError && s.editError.id !== lastError) { if (lastError !== null || prev) toast(s.editError.text); }
      lastError = s.editError ? s.editError.id : lastError || "";
      if (!E) { if (on) setView(s.draft ? "drafts" : "clips"); return; }
      if (had !== E.id) { frame = 0; sel = null; }
      if (on) draw();
    },
    shown(yes) {
      on = yes;
      if (!yes) { if (built) play(false); return; }
      build();
      if (!E && S.edits.length) { open({ id: S.edits[0].id }); return; }
      if (!advanced && !snap) $("edSnap").click();
      setTool(advanced ? tool : "move");          // the simple screen has no tool buttons, so it is always the same one
      if (E) requestAnimationFrame(draw);
    },
    /** A file picked while a shot was waiting for one: true when it was for the edit. */
    picked(paths) {
      const key = wantFile;
      wantFile = null;
      if (!on || !key || !paths.length) return false;
      replace(key, { path: paths[0] });
      return true;
    },
  };
})();
