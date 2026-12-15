/* The Transition tab: two of the session's clips, one designed move between them, and the
   result exported as a single clip. It uses app.js's helpers ($, api, h, setText,
   setHidden, fmt, clamp, toast, fail, coverPosition) and its state S; app.js calls
   Transition.render after every state and Transition.shown when the tab changes. */
"use strict";

window.Transition = (() => {
  // Each move's card art: [flex, height px, offset px] per bar, in the pace cards' idiom.
  const ART = {
    xray: [[2, 6], [2, 10], [2, 18], [1, 30], [3, 44], [1, 30], [2, 18], [2, 10], [2, 6]],
    ramp: [[7, 18], [5, 18], [3, 18], [2, 18], [1, 18], [1, 18], [2, 18], [3, 18], [5, 18], [7, 18]],
    mosh: [[2, 14, 0], [2, 14, -9], [2, 14, 6], [2, 14, -3], [2, 14, 10], [2, 14, -7], [2, 14, 3]],
  };
  const sides = {};
  let built = false;
  let on = false;
  let autoFilled = false;

  const T = () => S.transition;
  const ratioOf = (key) => { const f = T().formats.find((x) => x.key === key) || T().formats[0]; return f.size; };
  const secs = (t) => `${fmt(t, true)}`;

  function local(patch) {
    Object.assign(T().settings, patch);
    renderAll();
  }

  function send(patch) {
    local(patch);
    return api("PATCH", "/api/transition", patch).catch(fail);
  }

  // -- the two clips -----------------------------------------------------------------------

  function makeSide(key) {
    const s = { key, point: 0, dragging: false, pending: false, clip: null, need: 0 };
    s.select = h("select", { class: "lib-place tx-pick", "aria-label": key === "a" ? "Clip going out" : "Clip coming in" });
    s.select.addEventListener("change", () => send({ [key]: s.select.value || null }));
    s.time = h("span", { class: "clip-window" });
    s.video = h("video", { muted: "", playsinline: "", preload: "auto" });
    s.video.muted = true;
    s.thumb = h("div", { class: "thumb tx-thumb" }, s.video);
    s.dimL = h("div", { class: "track-dim left" });
    s.dimR = h("div", { class: "track-dim right" });
    s.span = h("div", { class: "tx-span" });
    s.mark = h("div", { class: "tx-mark", tabindex: "0", role: "slider",
                        "aria-label": key === "a" ? "Where A is cut" : "Where B comes in" });
    s.track = h("div", { class: "track tx-track" }, s.dimL, s.dimR, s.span, s.mark);
    s.hint = h("p", { class: "tx-hint muted" });
    s.body = h("div", { class: "tx-side-body" }, s.thumb, h("div", { class: "clip-main" }, s.track, s.hint));
    s.el = h("div", { class: "tx-side-inner" },
      h("div", { class: "clip-line tx-line" }, h("span", { class: "tx-tag" }, key.toUpperCase()),
        h("span", { class: "tx-role" }, key === "a" ? "Out of" : "Into"), s.select, s.time),
      s.body);
    $(key === "a" ? "txSideA" : "txSideB").append(s.el);
    bindMark(s);
    return s;
  }

  /** The points a side can take: A needs `need` seconds before its cut, B after its in point. */
  function bounds(s) {
    const dur = s.clip.duration || 0;
    return s.key === "a" ? [Math.min(s.need, dur), dur] : [0, Math.max(0, dur - s.need)];
  }

  function place(s) {
    const c = s.clip;
    const dur = c.duration || 1;
    const p = s.point;
    const a0 = s.key === "a" ? Math.max(0, p - s.need) : p;
    const a1 = s.key === "a" ? p : Math.min(dur, p + s.need);
    const pct = (x) => clamp(x / dur, 0, 1) * 100;
    s.dimL.style.width = `${pct(a0)}%`;
    s.dimR.style.width = `${100 - pct(a1)}%`;
    s.span.style.left = `${pct(a0)}%`;
    s.span.style.width = `${pct(a1) - pct(a0)}%`;
    s.mark.style.left = `${pct(p)}%`;
    const [lo, hi] = bounds(s);
    s.mark.setAttribute("aria-valuemin", lo.toFixed(1));
    s.mark.setAttribute("aria-valuemax", hi.toFixed(1));
    s.mark.setAttribute("aria-valuenow", p.toFixed(1));
    s.mark.setAttribute("aria-valuetext", secs(p));
    setText(s.time, s.key === "a" ? `cut at ${secs(p)}` : `in at ${secs(p)}`);
    const short = s.need > dur + 0.05;
    const shown = s.key === "a" ? T().settings.lead : T().settings.tail;
    const squeezed = s.need > shown + 0.05 ? `, played back in ${shown} s` : "";
    setText(s.hint, short
      ? `This clip is ${dur.toFixed(1)} s; the move needs ${s.need.toFixed(1)} s of it. Choose shorter handles.`
      : `Uses ${secs(a0)} – ${secs(a1)}${squeezed}`);
    s.hint.classList.toggle("tx-warn", short);
  }

  function seek(s) {
    if (!s.clip || !s.video.src) return;
    const t = s.key === "a" ? Math.max(0, s.point - 0.04) : s.point;
    if (Math.abs(s.video.currentTime - t) > 0.02) s.video.currentTime = t;
  }

  function commit(s) {
    s.pending = true;
    const key = s.key === "a" ? "a_out" : "b_in";
    T().settings[key] = Number(s.point.toFixed(3));
    api("PATCH", "/api/transition", { [key]: T().settings[key] })
      .catch(fail).finally(() => { s.pending = false; });
  }

  function bindMark(s) {
    let rect = null, raf = 0, timer = 0;
    const at = (x) => {
      const [lo, hi] = bounds(s);
      return clamp(((x - rect.left) / rect.width) * (s.clip.duration || 1), lo, Math.max(lo, hi));
    };
    const frame = () => { raf = 0; seek(s); };
    s.track.addEventListener("pointerdown", (e) => {
      if (!s.clip || e.button !== 0) return;
      rect = s.track.getBoundingClientRect();
      s.dragging = true;
      s.track.classList.add("is-dragging");
      s.track.setPointerCapture(e.pointerId);
      s.point = at(e.clientX);
      place(s);
      if (!raf) raf = requestAnimationFrame(frame);
      e.preventDefault();
    });
    s.track.addEventListener("pointermove", (e) => {
      if (!s.dragging) return;
      s.point = at(e.clientX);
      place(s);
      if (!raf) raf = requestAnimationFrame(frame);
    });
    const end = () => {
      if (!s.dragging) return;
      s.dragging = false;
      s.track.classList.remove("is-dragging");
      commit(s);
    };
    s.track.addEventListener("pointerup", end);
    s.track.addEventListener("pointercancel", end);
    s.mark.addEventListener("keydown", (e) => {
      if (!s.clip) return;
      const [lo, hi] = bounds(s);
      const step = e.shiftKey ? 1 : 0.1;
      let next = s.point;
      if (e.key === "ArrowLeft") next -= step;
      else if (e.key === "ArrowRight") next += step;
      else if (e.key === "Home") next = lo;
      else if (e.key === "End") next = hi;
      else return;
      e.preventDefault();
      s.point = clamp(next, lo, Math.max(lo, hi));
      place(s);
      seek(s);
      clearTimeout(timer);
      timer = setTimeout(() => commit(s), 450);
    });
  }

  function renderSide(s, ready, id, point, need, ratio) {
    const optKey = JSON.stringify([ready.map((c) => [c.id, c.name]), id]);
    if (s.optKey !== optKey) {
      s.optKey = optKey;
      s.select.replaceChildren(h("option", { value: "" }, "Choose a clip…"),
        ...ready.map((c) => h("option", { value: c.id }, c.name)));
    }
    if (s.select.value !== (id || "")) s.select.value = id || "";
    const c = ready.find((x) => x.id === id) || null;
    s.clip = c;
    s.need = need;
    setHidden(s.body, !c);
    if (!c) { setText(s.time, ""); return; }
    if (s.stripUrl !== c.strip) { s.stripUrl = c.strip; s.track.style.backgroundImage = `url("${c.strip}")`; }
    const boxH = 128, boxW = Math.round(boxH * ratio[0] / ratio[1]);
    s.thumb.style.width = `${boxW}px`;
    s.video.style.objectFit = "cover";
    s.video.style.objectPosition = coverPosition(c.width, c.height, boxW, boxH,
      c.read ? c.read.crop_x : 0.5, c.read ? c.read.crop_y : 0.5);
    if (s.videoFor !== c.id) {
      s.videoFor = c.id;
      s.video.src = c.proxy;
      s.video.addEventListener("loadedmetadata", () => seek(s), { once: true });
    }
    if (!s.dragging && !s.pending && point !== null && point !== undefined) {
      const [lo, hi] = bounds(s);
      s.point = clamp(point, lo, Math.max(lo, hi));
    }
    place(s);
    if (!s.dragging) seek(s);
  }

  // -- the panel -----------------------------------------------------------------------------

  function build() {
    if (built) return;
    built = true;
    sides.a = makeSide("a");
    sides.b = makeSide("b");
    const box = $("txStyles");
    for (const st of T().styles) {
      const art = h("div", { class: "pace-art tx-art", "aria-hidden": "true" });
      for (const [flex, height, dy] of ART[st.key] || [[1, 18]]) {
        const i = h("i");
        i.style.flex = String(flex);
        i.style.height = `${height}px`;
        if (dy) i.style.transform = `translateY(${dy}px)`;
        art.append(i);
      }
      const b = h("button", { class: "pace", role: "radio", "data-style": st.key, "aria-checked": "false" },
        art, h("div", {}, h("div", { class: "pace-name" }, st.name), h("div", { class: "pace-tag" }, st.tagline)));
      b.addEventListener("click", () => send({ style: st.key }));
      box.append(b);
    }
    for (const [id, key] of [["txLead", "lead"], ["txTail", "tail"]]) {
      for (const v of T().handles) {
        const b = h("button", { role: "radio", "data-v": String(v), "aria-checked": "false" }, `${v}s`);
        b.addEventListener("click", () => send({ [key]: v }));
        $(id).append(b);
      }
    }
    for (const f of T().formats) {
      const b = h("button", { role: "radio", "data-v": f.key, "aria-checked": "false" }, f.key);
      b.addEventListener("click", () => send({ format: f.key }));
      $("txFormat").append(b);
    }
    $("txAudio").addEventListener("change", (e) => send({ audio: e.target.checked }));
    $("txSwap").addEventListener("click", () => api("PATCH", "/api/transition", { swap: true }).catch(fail));
    $("txPreview").addEventListener("click", () => start(true));
    $("txExport").addEventListener("click", () => start(false));
    $("txJobCancel").addEventListener("click", () => S.job && api("POST", `/api/jobs/${S.job.id}/cancel`).catch(fail));
    window.addEventListener("resize", () => { if (on) fitPlayer(); });
  }

  async function start(preview) {
    if (!preview) $("txVideo").pause();
    try { await api("POST", "/api/jobs", { kind: "transition", preview }); } catch (e) { fail(e); }
  }

  function renderControls() {
    const t = T(), st = t.settings, job = S.job;
    for (const b of $("txStyles").children) b.setAttribute("aria-checked", String(b.dataset.style === st.style));
    for (const b of $("txLead").children) b.setAttribute("aria-checked", String(Number(b.dataset.v) === st.lead));
    for (const b of $("txTail").children) b.setAttribute("aria-checked", String(Number(b.dataset.v) === st.tail));
    for (const b of $("txFormat").children) b.setAttribute("aria-checked", String(b.dataset.v === st.format));
    $("txAudio").checked = !!st.audio;

    const running = !!job && job.state === "running";
    const mine = running && job.kind === "transition";
    const why = t.blocker;
    const fresh = !!t.preview && !t.preview.stale;
    const [w, hh] = ratioOf(st.format);
    const preview = $("txPreview"), exp = $("txExport");
    preview.disabled = exp.disabled = !!why || running;
    preview.classList.toggle("btn-primary", !fresh);
    exp.classList.toggle("btn-primary", fresh);
    setText(preview, mine && job.preview ? "Previewing…" : fresh ? "Preview again" : "Preview");
    setText(exp, mine && !job.preview ? `Exporting… ${Math.round(job.progress * 100)}%` : `Export at ${w}×${hh}`);
    const style = t.styles.find((x) => x.key === st.style);
    setText($("txWhy"), mine ? "" : why || (running ? "Another render is running."
      : `${style ? style.name : st.style} · ${st.lead + st.tail} s · ${st.format}`));
    setHidden($("txJob"), !mine);
    if (mine) {
      $("txJobFill").style.width = `${Math.round(job.progress * 100)}%`;
      setText($("txJobLabel"), `${job.label} · ${Math.round(job.progress * 100)}%`);
    }
    const err = job && job.kind === "transition" && job.state === "error" ? job.error : "";
    setHidden($("txError"), !err);
    setText($("txError"), err || "");
  }

  /** The player is as tall as the tab allows and as wide as the format makes it. */
  function fitPlayer() {
    const [w, hh] = ratioOf(T().settings.format);
    const tall = $("viewTransition").clientHeight - 36 - 70;
    if (tall <= 0) return;
    $("txPlayer").style.width = `${Math.round(clamp(tall * w / hh, 200, 560))}px`;
    $("txMedia").style.setProperty("--tx-ratio", `${w} / ${hh}`);
  }

  function renderPlayer() {
    const t = T(), pv = t.preview, job = S.job;
    fitPlayer();
    const busy = !!job && job.kind === "transition" && job.state === "running" && job.preview;
    const v = $("txVideo");
    if (pv && v.dataset.src !== pv.video) {
      v.dataset.src = pv.video;
      v.poster = pv.poster || "";
      v.src = pv.video;
      if (on) v.play().catch(() => {});
    }
    setHidden(v, !pv);
    setHidden($("txSpin"), !busy);
    setHidden($("txMediaEmpty"), !!pv || busy);
    const style = pv && t.styles.find((x) => x.key === pv.style);
    setText($("txFacts"), pv ? `${style ? style.name : pv.style} · ${pv.length.toFixed(1)} s · cut at ${pv.cut.toFixed(2)} s · `
      + `${Math.round(pv.fps)} fps · preview at half size` : "");
    setHidden($("txStale"), !(pv && pv.stale));
    setText($("txNotes"), pv && pv.notes ? pv.notes.join(" ") : "");
  }

  function renderExports() {
    const box = $("txExports");
    const key = JSON.stringify(T().exports);
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.replaceChildren(...T().exports.map((e) => {
      const open = h("button", { class: "link" }, "Show in Finder");
      open.addEventListener("click", () => api("POST", "/api/reveal", { path: e.file }).catch(fail));
      return h("div", { class: "export-row" }, h("span", { class: "ok" }, "Saved"),
        h("span", { title: e.file }, `${e.made} · ${e.file.split("/").pop()}`), open);
    }));
  }

  function renderAll() {
    if (!S || !S.transition) return;
    build();
    const t = T(), st = t.settings;
    const ready = S.clips.filter((c) => c.status === "ready");
    const ratio = ratioOf(st.format);
    renderSide(sides.a, ready, st.a, st.a_out, t.need.a, ratio);
    renderSide(sides.b, ready, st.b, st.b_in, t.need.b, ratio);
    setHidden($("txEmpty"), ready.length >= 2);
    $("txSwap").disabled = !st.a && !st.b;
    renderControls();
    renderPlayer();
    renderExports();
    // The first time there are two clips and neither slot is filled, fill both in order.
    if (on && !autoFilled && !st.a && !st.b && ready.length >= 2) {
      autoFilled = true;
      send({ a: ready[0].id, b: ready[1].id });
    }
  }

  return {
    render(prev, s) {
      renderAll();
      const was = prev && prev.job, now = s.job;
      if (was && now && was.id === now.id && was.state === "running" && now.state === "done" && now.kind === "transition" && !now.preview) {
        toast(`Saved ${now.file.split("/").pop()}`);
      }
    },
    shown(v) {
      on = v;
      if (!v) $("txVideo").pause();
      else renderAll();
    },
  };
})();
