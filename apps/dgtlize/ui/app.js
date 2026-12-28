/* DGTLize panel. No framework and no build step: the server's state is long-polled and
   the DOM is patched in place, so a scrubber in your hand is never redrawn under you.
   In the native app, file pickers and drops come from Swift as real paths
   (window.DGTLize.picked / dropped); in a browser they are uploaded instead. */
"use strict";

const $ = (id) => document.getElementById(id);
const native = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.dgtlize;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

let S = null;                 // the server's last state
let view = "clips";
let advanced = null;          // every tool, or the simple screen (simple.js); null until the first state
let song = null;              // beat map for the current song
let songLoading = null;
const rows = new Map();       // clip id -> row
const keep = new Map();       // `${job}-${variation}` -> export it?
const cards = new Map();      // `${job}-${variation}` -> card
let songDrag = null;          // song window start while it is in hand

// -- helpers ---------------------------------------------------------------------------

async function api(method, url, body) {
  const headers = { "X-DGTLize": "1" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const r = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `${r.status} ${r.statusText}`);
  return data;
}

function fail(e) { toast(e.message || String(e)); }

let toastTimer = 0;
function toast(text, ms = 4200) {
  const t = $("toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

function setText(el, text) { if (el.textContent !== text) el.textContent = text; }
function setHidden(el, hidden) { if (el.hidden !== hidden) el.hidden = hidden; }

function fmt(t, precise = false) {
  if (!isFinite(t)) return "–";
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  const ss = precise ? s.toFixed(1).padStart(4, "0") : String(Math.floor(s)).padStart(2, "0");
  return `${m}:${ss}`;
}

function css(name) { return getComputedStyle(document.body).getPropertyValue(name).trim(); }

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  for (const kid of kids) el.append(kid);
  return el;
}

function svg(markup) {
  const t = document.createElement("template");
  t.innerHTML = markup.trim();
  return t.content.firstChild;
}

/** object-position that centres a cover-fit image on (cx, cy) of the source. */
function coverPosition(srcW, srcH, boxW, boxH, cx, cy) {
  const scale = Math.max(boxW / srcW, boxH / srcH);
  const W = srcW * scale, H = srcH * scale;
  const px = W > boxW + 0.5 ? clamp((cx * W - boxW / 2) / (W - boxW), 0, 1) : 0.5;
  const py = H > boxH + 0.5 ? clamp((cy * H - boxH / 2) / (H - boxH), 0, 1) : 0.5;
  return `${(px * 100).toFixed(1)}% ${(py * 100).toFixed(1)}%`;
}

// -- state -----------------------------------------------------------------------------

async function poll() {
  let since = 0;
  for (;;) {
    try {
      const r = await fetch(`/api/state?since=${since}`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const s = await r.json();
      since = s.version;
      apply(s);
    } catch {
      setText($("topStatus"), "Reconnecting to DGTLize…");
      await sleep(1200);
    }
  }
}

function apply(s) {
  const prev = S;
  S = s;
  if (advanced === null || (prev && prev.settings.advanced !== s.settings.advanced && advanced !== s.settings.advanced)) setAdvanced(s.settings.advanced);
  const jobStarted = s.job && s.job.kind === "draft" && s.job.state === "running" && (!prev || !prev.job || prev.job.id !== s.job.id);
  renderHeader();
  renderClips();
  renderSong();
  renderPaces();
  renderLengths();
  renderProject();
  renderControls();
  renderDrafts();
  if (window.Transition) window.Transition.render(prev, s);
  if (window.Edit) window.Edit.render(prev, s);
  if (window.Motion) window.Motion.render(prev, s);
  if (window.Footage) window.Footage.render(prev, s);
  window.Simple.render(prev, s);
  if (jobStarted && advanced) setView("drafts");
  if (prev && prev.job && s.job && prev.job.id === s.job.id && prev.job.state === "running" && s.job.state !== "running") {
    if (s.job.state === "done" && (s.job.kind === "export" || s.job.kind === "edit")) toast(`Exported to ${s.job.folder.split("/").pop()}`);
    if (s.job.state === "cancelled") toast("Cancelled.");
  }
}

// -- header ------------------------------------------------------------------------------

function renderHeader() {
  const ready = S.clips.filter((c) => c.status === "ready").length;
  const parts = [];
  if (S.clips.length) parts.push(`${ready} clip${ready === 1 ? "" : "s"} ready`);
  if (S.audio && S.audio.status === "ready") parts.push(`${S.audio.bpm} BPM`);
  setText($("topStatus"), MODE[view] === "motion" ? "Motion graphics from the brand kit" : MODE[view] === "footage" ? "Films and clips that are free to use" : parts.length ? parts.join(" · ") : "Reels and TikToks cut to the beat");
}

// -- clips -----------------------------------------------------------------------------

const CAMERA = {
  static: ["Locked off", "M2 8h12"], handheld: ["Handheld", "M2 9c2-3 3 3 6 0s4-3 6 0"],
  "pan-left": ["Pan left", "M13 8H3m4-4L3 8l4 4"], "pan-right": ["Pan right", "M3 8h10m-4-4 4 4-4 4"],
  "tilt-up": ["Tilt up", "M8 13V3M4 7l4-4 4 4"], "tilt-down": ["Tilt down", "M8 3v10m-4-4 4 4 4-4"],
  "push-in": ["Push in", "M3 3l4 4M13 3 9 7M3 13l4-4m6 4-4-4"], "pull-out": ["Pull out", "M7 7 3 3m6 4 4-4M7 9l-4 4m6-4 4 4"],
  roll: ["Roll", "M13 8a5 5 0 1 1-2-4m2-1v3h-3"],
};
const SCALE = { close: "Close", medium: "Medium", wide: "Wide" };

function speedLabel(m) { return m < 0.2 ? "Still" : m < 0.45 ? "Moving" : "Fast"; }

function renderClips() {
  const list = $("clipList");
  const clips = S.clips;
  setHidden($("emptyClips"), clips.length > 0);
  setHidden($("clearClips"), clips.length === 0 || view !== "clips");
  setText($("clipCount"), `${clips.length} / ${S.limits.clips}`);
  const seen = new Set();
  clips.forEach((c, i) => {
    seen.add(c.id);
    let r = rows.get(c.id);
    if (!r) { r = makeRow(c); rows.set(c.id, r); }
    if (list.children[i] !== r.el) list.insertBefore(r.el, list.children[i] || null);
    updateRow(r, c);
  });
  for (const [id, r] of rows) if (!seen.has(id)) { r.el.remove(); rows.delete(id); }
}

function makeRow(c) {
  const r = { id: c.id, data: c, start: c.start, dragging: false, hover: false };
  r.img = h("img", { alt: "", draggable: "false" });
  r.thumb = h("div", { class: "thumb" }, r.img);
  r.name = h("span", { class: "clip-name" });
  r.facts = h("span", { class: "clip-facts" });
  r.window = h("span", { class: "clip-window" });
  r.curve = svg(`<svg class="track-curve" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points=""/></svg>`);
  r.dimL = h("div", { class: "track-dim left" });
  r.dimR = h("div", { class: "track-dim right" });
  r.win = h("div", { class: "track-win", tabindex: "0", role: "slider", "aria-label": `5 second window of ${c.name}` });
  r.track = h("div", { class: "track" }, r.curve, r.dimL, r.dimR, r.win);
  r.chips = h("div", { class: "chips" });
  r.remove = h("button", { class: "icon-btn clip-remove", "aria-label": `Remove ${c.name}`, title: "Remove" }, "×");
  r.el = h("li", { class: "clip" }, r.thumb,
    h("div", { class: "clip-main" }, h("div", { class: "clip-line" }, r.name, r.facts, r.window), r.track, r.chips),
    r.remove);
  r.remove.addEventListener("click", () => api("DELETE", `/api/clips/${r.id}`).catch(fail));
  bindScrubber(r);
  r.el.addEventListener("mouseenter", () => { r.hover = true; previewWindow(r, true); });
  r.el.addEventListener("mouseleave", () => { r.hover = false; if (!r.dragging) previewWindow(r, false); });
  return r;
}

function updateRow(r, c) {
  r.data = c;
  const ready = c.status === "ready";
  r.el.classList.toggle("is-error", c.status === "error");
  r.el.classList.toggle("is-missing", c.status === "missing");
  setText(r.name, c.name);
  setText(r.facts, ready ? `${fmt(c.duration)} · ${c.width}×${c.height} · ${Math.round(c.fps)} fps` : "");

  if (!ready) {
    if (!r.thumb.querySelector(".spinner") && (c.status === "queued" || c.status === "preparing")) r.thumb.append(h("div", { class: "spinner" }));
    if (c.status !== "queued" && c.status !== "preparing") r.thumb.querySelector(".spinner")?.remove();
    r.track.style.backgroundImage = "";
    r.track.classList.toggle("pulse", c.status === "queued" || c.status === "preparing");
    setHidden(r.win, true); setHidden(r.dimL, true); setHidden(r.dimR, true);
    r.chips.replaceChildren(c.status === "error" || c.status === "missing"
      ? h("span", { class: "clip-error" }, c.error || "Couldn't read this clip.")
      : h("span", { class: "chip chip-dim" }, c.status === "queued" ? "Waiting" : "Making a proxy and filmstrip…"));
    setText(r.window, "");
    return;
  }
  r.thumb.querySelector(".spinner")?.remove();
  r.track.classList.remove("pulse");
  setHidden(r.win, false); setHidden(r.dimL, false); setHidden(r.dimR, false);
  const strip = `url("${c.strip}")`;
  if (r.stripUrl !== c.strip) { r.stripUrl = c.strip; r.track.style.backgroundImage = strip; }
  if (r.curveFor !== c.id && c.interest && c.interest.length > 1) {
    r.curveFor = c.id;
    const n = c.interest.length;
    r.curve.firstChild.setAttribute("points",
      c.interest.map((v, i) => `${(i / (n - 1) * 100).toFixed(2)},${(96 - clamp(v, 0, 1) * 62).toFixed(2)}`).join(" "));
  }
  if (!r.dragging && !r.pending) r.start = c.start;
  placeWindow(r);
  if (!r.hover && !r.dragging) setThumb(r);
  renderChips(r, c);
}

function vaultChips(v) {
  if (!v) return [];
  const bits = [v.time_of_day, v.setting].filter(Boolean).map((x) => x.replace(/_/g, " "));
  const title = [v.summary, (v.tags || []).map((x) => x.replace(/_/g, " ")).join(", ")].filter(Boolean).join("\n");
  const out = [h("span", { class: "chip chip-vault", title: title || "Known to ClipVault" },
    ["ClipVault", ...bits].join(" · "))];
  if (v.favorite) out.push(h("span", { class: "chip", title: "A favourite in ClipVault" }, "♥"));
  if (v.rating) out.push(h("span", { class: "chip", title: "ClipVault rating" }, "★".repeat(v.rating)));
  for (const f of v.flags || []) out.push(h("span", { class: "chip chip-warn", title: "ClipVault flagged this file; it is used less" }, f.replace(/_/g, " ")));
  return out;
}

function renderChips(r, c) {
  const key = JSON.stringify([c.read, c.warm, c.vault]);
  if (r.chipKey === key) return;
  r.chipKey = key;
  if (!c.read) {
    r.chips.replaceChildren(h("span", { class: "chip chip-dim" }, c.warm === "reading" ? "Reading the window…" : "Queued to read"), ...vaultChips(c.vault));
    return;
  }
  const a = c.read;
  const [label, path] = CAMERA[a.camera] || [a.camera, "M2 8h12"];
  const out = [
    h("span", { class: "chip", title: "Camera move" }, svg(`<svg viewBox="0 0 16 16"><path d="${path}"/></svg>`), label),
    h("span", { class: "chip", title: "Shot size" }, SCALE[a.scale] || a.scale),
    h("span", { class: "chip", title: "On-screen motion" }, speedLabel(a.motion)),
  ];
  if (a.faces) out.push(h("span", { class: "chip", title: "A face is in frame" }, "Face"));
  if (a.cuts) out.push(h("span", { class: "chip chip-dim", title: "The window crosses an edit in the source" }, "Has a cut"));
  const score = h("span", { class: "chip chip-score", title: "Sharpness, exposure, composition and stability" }, "Score ");
  score.append(h("b", {}, String(Math.round(a.quality * 100))));
  out.push(score);
  r.chips.replaceChildren(...out, ...vaultChips(c.vault));
}

function windowOf(c) { return Math.min(S.limits.window, c.duration || 0); }

function placeWindow(r) {
  const c = r.data;
  const dur = c.duration || 1;
  const win = windowOf(c);
  const left = (r.start / dur) * 100;
  const width = (win / dur) * 100;
  r.win.style.left = `${left}%`;
  r.win.style.width = `${width}%`;
  r.dimL.style.width = `${left}%`;
  r.dimR.style.width = `${Math.max(0, 100 - left - width)}%`;
  r.track.classList.toggle("is-fixed", dur - win < 0.05);
  r.win.setAttribute("aria-valuemin", "0");
  r.win.setAttribute("aria-valuemax", (dur - win).toFixed(1));
  r.win.setAttribute("aria-valuenow", r.start.toFixed(1));
  r.win.setAttribute("aria-valuetext", `${fmt(r.start, true)} to ${fmt(r.start + win, true)}`);
  setText(r.window, `${fmt(r.start, true)} – ${fmt(r.start + win, true)}`);
}

function setThumb(r) {
  const c = r.data;
  const url = `/api/clips/${c.id}/frame?t=${r.start.toFixed(2)}`;
  if (r.img.dataset.src !== url) { r.img.dataset.src = url; r.img.src = url; }
  fitThumb(r, r.img);
}

function fitThumb(r, el) {
  const c = r.data;
  if (!c.width || !c.height) return;
  const cx = c.read ? c.read.crop_x : 0.5, cy = c.read ? c.read.crop_y : 0.5;
  el.style.objectFit = "cover";
  el.style.objectPosition = coverPosition(c.width, c.height, 50, 89, cx, cy);
}

/** Hovering a row plays its window in the thumbnail, looped; leaving puts the still back. */
function previewWindow(r, on) {
  if (r.data.status !== "ready") return;
  if (on) {
    if (!r.video) {
      r.video = h("video", { muted: "", playsinline: "", preload: "auto" });
      r.video.muted = true;
      r.video.src = r.data.proxy;
      r.video.addEventListener("timeupdate", () => {
        if (!r.dragging && r.video.currentTime >= r.start + windowOf(r.data) - 0.05) r.video.currentTime = r.start;
      });
      fitThumb(r, r.video);
      r.thumb.append(r.video);
      r.img.hidden = true;
    }
    r.video.currentTime = r.start;
    if (!r.dragging) r.video.play().catch(() => {});
  } else if (r.video) {
    r.video.pause();
    r.video.removeAttribute("src");
    r.video.load();
    r.video.remove();
    r.video = null;
    r.img.hidden = false;
    setThumb(r);
  }
}

function bindScrubber(r) {
  let grab = 0, rect = null, raf = 0, commitTimer = 0;
  const startFrom = (clientX) => {
    const dur = r.data.duration || 1;
    const win = windowOf(r.data);
    return clamp(((clientX - rect.left) / rect.width) * dur - grab, 0, Math.max(0, dur - win));
  };
  const seek = () => {
    raf = 0;
    if (r.video) r.video.currentTime = r.start;
  };
  const commit = () => {
    r.pending = true;
    api("PATCH", `/api/clips/${r.id}`, { start: Number(r.start.toFixed(2)) })
      .catch(fail).finally(() => { r.pending = false; });
  };
  r.track.addEventListener("pointerdown", (e) => {
    if (r.data.status !== "ready" || e.button !== 0) return;
    const dur = r.data.duration || 1;
    const win = windowOf(r.data);
    if (dur - win < 0.05) return;
    rect = r.track.getBoundingClientRect();
    const at = ((e.clientX - rect.left) / rect.width) * dur;
    grab = e.target === r.win ? at - r.start : win / 2;
    r.dragging = true;
    r.track.classList.add("is-dragging");
    r.track.setPointerCapture(e.pointerId);
    previewWindow(r, true);
    r.video && r.video.pause();
    r.start = startFrom(e.clientX);
    placeWindow(r);
    if (!raf) raf = requestAnimationFrame(seek);
    e.preventDefault();
  });
  r.track.addEventListener("pointermove", (e) => {
    if (!r.dragging) return;
    r.start = startFrom(e.clientX);
    placeWindow(r);
    if (!raf) raf = requestAnimationFrame(seek);
  });
  const end = () => {
    if (!r.dragging) return;
    r.dragging = false;
    r.track.classList.remove("is-dragging");
    commit();
    if (r.hover) previewWindow(r, true); else previewWindow(r, false);
  };
  r.track.addEventListener("pointerup", end);
  r.track.addEventListener("pointercancel", end);
  r.win.addEventListener("keydown", (e) => {
    const dur = r.data.duration || 1, win = windowOf(r.data);
    const step = e.shiftKey ? 1 : 0.1;
    let next = r.start;
    if (e.key === "ArrowLeft") next -= step;
    else if (e.key === "ArrowRight") next += step;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = dur - win;
    else return;
    e.preventDefault();
    r.start = clamp(next, 0, Math.max(0, dur - win));
    placeWindow(r);
    setThumb(r);
    clearTimeout(commitTimer);
    commitTimer = setTimeout(commit, 450);
  });
}

// -- song ------------------------------------------------------------------------------

function songStart() {
  if (songDrag !== null) return songDrag;
  if (S.settings.audio_start !== null && S.settings.audio_start !== undefined) return S.settings.audio_start;
  const sug = S.audio && S.audio.suggested;
  return sug ? sug[String(S.settings.length)] || 0 : 0;
}

function renderSong() {
  const a = S.audio;
  setText($("pickAudio"), a ? "Change" : "Choose song");
  setHidden($("songEmpty"), !!a);
  setHidden($("songBody"), !a);
  renderForge();
  if (!a) { song = null; return; }
  setText($("songName"), a.name);
  const wave = $("wave");
  if (a.status === "error") {
    setText($("songFacts"), a.error || "Couldn't read this file.");
    setHidden(wave, true); setText($("waveHint"), "");
    return;
  }
  setHidden($("sound"), a.status === "error");
  renderSound();
  if (a.status !== "ready") {
    if (a.bpm && song) {   // a new sound is being made: keep the old one on screen meanwhile
      setText($("songFacts"), "Making the new sound…");
      return;
    }
    setText($("songFacts"), "Finding the tempo, the beats and the drop…");
    setHidden(wave, true); setText($("waveHint"), "");
    return;
  }
  setText($("songFacts"), a.looped
    ? `${a.bpm} BPM · Sample Forge loop, repeated to ${fmt(a.duration)}`
    : `${a.bpm} BPM · ${fmt(a.duration)} · drop at ${fmt(a.drop, true)}`);
  setHidden(wave, false);
  if (!song || song.id !== a.id) {
    if (songLoading !== a.id) {
      songLoading = a.id;
      api("GET", "/api/audio").then((d) => { song = d; songLoading = null; drawSong(); }).catch((e) => { songLoading = null; fail(e); });
    }
    return;
  }
  drawSong();
}

function drawSong() {
  if (!song || !S.audio || S.audio.status !== "ready") return;
  const canvas = $("waveCanvas");
  const box = $("wave");
  const dpr = window.devicePixelRatio || 1;
  const W = box.clientWidth, H = box.clientHeight;
  if (!W) return;
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
  }
  const g = canvas.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  const dur = song.duration || 1;
  const len = S.settings.length;
  const start = songStart();
  const x0 = (start / dur) * W, x1 = ((start + len) / dur) * W;

  const peaks = song.peaks || [];
  const step = 3, n = Math.floor(W / step);
  const dim = css("--text-ghost"), lit = css("--text-primary"), tick = css("--border-strong");
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i / n) * peaks.length), b = Math.max(a + 1, Math.floor(((i + 1) / n) * peaks.length));
    let p = 0;
    for (let j = a; j < b; j++) p = Math.max(p, peaks[j] || 0);
    const x = i * step + 1;
    const hgt = Math.max(1.5, p * (H - 16));
    g.fillStyle = x >= x0 && x <= x1 ? lit : dim;
    g.fillRect(x, (H - hgt) / 2, 2, hgt);
  }
  g.fillStyle = tick;
  for (const d of song.downbeats || []) {
    if (d < start || d > start + len) continue;
    const x = (d / dur) * W;
    g.fillRect(x, H - 6, 1, 4);
  }
  if (song.drop) {
    const x = (song.drop / dur) * W;
    g.fillStyle = css("--text-secondary");
    g.beginPath(); g.moveTo(x - 4, 2); g.lineTo(x + 4, 2); g.lineTo(x, 8); g.fill();
  }
  if (playing) {
    g.fillStyle = lit;
    g.fillRect((songAudio().currentTime / dur) * W, 0, 1.5, H);
  }
  const win = $("waveWindow");
  win.style.left = `${(start / dur) * 100}%`;
  win.style.width = `${Math.min(100, (len / dur) * 100)}%`;
  win.setAttribute("aria-valuemax", Math.max(0, dur - len).toFixed(1));
  win.setAttribute("aria-valuenow", start.toFixed(1));
  win.setAttribute("aria-valuetext", `${fmt(start, true)} to ${fmt(start + len, true)}`);

  const bar = 240 / (song.bpm || 120);
  const auto = S.settings.audio_start === null || S.settings.audio_start === undefined;
  const dropIn = song.drop >= start && song.drop < start + len;
  const hint = [`${fmt(start, true)} – ${fmt(start + len, true)}`, `${Math.round(len / bar)} bars`];
  hint.push(dropIn ? `drop ${(song.drop - start).toFixed(1)} s in` : "no drop in this section");
  if (auto && songDrag === null) hint.push("picked for you");
  setText($("waveHint"), hint.join(" · "));
}

function nearestDownbeat(t) {
  const d = (song && song.downbeats) || [];
  let best = t, gap = Infinity;
  for (const x of d) { const g = Math.abs(x - t); if (g < gap) { gap = g; best = x; } }
  return best;
}

function bindSong() {
  const box = $("wave"), win = $("waveWindow");
  let grab = 0, rect = null, dragging = false;
  const startAt = (clientX) => {
    const dur = song.duration, len = S.settings.length;
    return clamp(((clientX - rect.left) / rect.width) * dur - grab, 0, Math.max(0, dur - len));
  };
  box.addEventListener("pointerdown", (e) => {
    if (!song || e.button !== 0) return;
    rect = box.getBoundingClientRect();
    const at = ((e.clientX - rect.left) / rect.width) * song.duration;
    grab = e.target === win ? at - songStart() : S.settings.length / 2;
    dragging = true;
    box.classList.add("is-dragging");
    box.setPointerCapture(e.pointerId);
    songDrag = startAt(e.clientX);
    drawSong();
    e.preventDefault();
  });
  box.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    songDrag = startAt(e.clientX);
    drawSong();
  });
  const end = (e) => {
    if (!dragging) return;
    dragging = false;
    box.classList.remove("is-dragging");
    const len = S.settings.length;
    let t = e && e.altKey ? songDrag : nearestDownbeat(songDrag);
    t = clamp(t, 0, Math.max(0, song.duration - len));
    S.settings.audio_start = t;
    songDrag = null;
    drawSong();
    if (playing) playSong(true);
    api("PATCH", "/api/settings", { audio_start: Number(t.toFixed(3)) }).catch(fail);
  };
  box.addEventListener("pointerup", end);
  box.addEventListener("pointercancel", () => end(null));
  win.addEventListener("keydown", (e) => {
    if (!song) return;
    const d = song.downbeats || [];
    const cur = songStart();
    let next = null;
    if (e.key === "ArrowRight") next = d.find((x) => x > cur + 0.05);
    else if (e.key === "ArrowLeft") next = [...d].reverse().find((x) => x < cur - 0.05);
    else return;
    e.preventDefault();
    if (next === undefined || next === null) return;
    next = clamp(next, 0, Math.max(0, song.duration - S.settings.length));
    S.settings.audio_start = next;
    drawSong();
    api("PATCH", "/api/settings", { audio_start: Number(next.toFixed(3)) }).catch(fail);
  });
  window.addEventListener("resize", drawSong);
}

let playing = false, playRaf = 0;
function songAudio() { return $("songAudio"); }

function playSong(restart = false) {
  const el = songAudio();
  if (playing && !restart) { stopSong(); return; }
  if (!el.src.endsWith("/api/audio/file") || el.dataset.for !== (S.audio && S.audio.id)) {
    el.src = "/api/audio/file";
    el.dataset.for = S.audio.id;
  }
  const start = songStart(), end = start + S.settings.length;
  el.currentTime = start;
  el.play().then(() => {
    playing = true;
    $("songPlay").innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 3h3v10H4zM9 3h3v10H9z"/></svg>';
    $("songPlay").setAttribute("aria-label", "Stop");
    const tick = () => {
      if (!playing) return;
      if (el.currentTime >= end || el.ended) { stopSong(); return; }
      drawSong();
      playRaf = requestAnimationFrame(tick);
    };
    cancelAnimationFrame(playRaf);
    playRaf = requestAnimationFrame(tick);
  }).catch(fail);
}

function stopSong() {
  playing = false;
  cancelAnimationFrame(playRaf);
  songAudio().pause();
  $("songPlay").innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z"/></svg>';
  $("songPlay").setAttribute("aria-label", "Play the selected section");
  drawSong();
}

// -- sound: Sample Forge's post controls, run on the song --------------------------------

const pct = (v) => (v ? `${Math.round(v * 100)}%` : "off");
const SOUND = [
  { key: "pitch", label: "Pitch", min: -12, max: 12, step: 1,
    show: (v) => (v === 0 ? "as recorded" : `${v > 0 ? "+" : "−"}${Math.abs(v)} st · ${(2 ** (v / 12)).toFixed(2)}× speed`) },
  { key: "tone", label: "Tone", min: -1, max: 1, step: 0.05,
    show: (v) => (v === 0 ? "flat" : `${v < 0 ? "darker" : "brighter"} ${Math.round(Math.abs(v) * 100)}%`) },
  { key: "space", label: "Space", min: 0, max: 1, step: 0.05, show: pct },
  { key: "echo", label: "Echo", min: 0, max: 1, step: 0.05, show: pct },
  { key: "drive", label: "Drive", min: 0, max: 1, step: 0.05, show: pct },
  { key: "crush", label: "Crush", min: 0, max: 1, step: 0.05, show: pct },
  { key: "width", label: "Width", min: 0, max: 2, step: 0.05, show: (v) => (v === 1 ? "as recorded" : `${Math.round(v * 100)}%`) },
];
const SOUND_NEUTRAL = { pitch: 0, tone: 0, space: 0, echo: 0, drive: 0, crush: 0, width: 1 };
const SOUND_PRESETS = { sped: { ...SOUND_NEUTRAL, pitch: 3 }, slowed: { ...SOUND_NEUTRAL, pitch: -3, space: 0.35 } };
let soundDraft = null, soundTimer = 0;

function soundNow() { return soundDraft || S.settings.sound || SOUND_NEUTRAL; }

function renderSound() {
  const grid = $("soundGrid");
  if (!grid.children.length) {
    for (const c of SOUND) {
      const input = h("input", { type: "range", min: String(c.min), max: String(c.max), step: String(c.step),
        id: `sound-${c.key}`, "data-sound": c.key, "aria-describedby": `sound-${c.key}-v` });
      input.addEventListener("input", () => {
        soundDraft = { ...soundNow(), [c.key]: Number(input.value) };
        renderSound();
        clearTimeout(soundTimer);
        soundTimer = setTimeout(commitSound, 450);
      });
      grid.append(h("label", { class: "sound-row", for: `sound-${c.key}` },
        h("span", { class: "sound-label" }, c.label), input,
        h("output", { class: "sound-value", id: `sound-${c.key}-v` })));
    }
  }
  const s = soundNow();
  for (const c of SOUND) {
    const input = $(`sound-${c.key}`);
    const v = Number(s[c.key] ?? SOUND_NEUTRAL[c.key]);
    if (document.activeElement !== input && Number(input.value) !== v) input.value = String(v);
    setText($(`sound-${c.key}-v`), c.show(v));
    input.closest(".sound-row").classList.toggle("is-set", v !== SOUND_NEUTRAL[c.key]);
  }
  const neutral = SOUND.every((c) => Number(s[c.key]) === SOUND_NEUTRAL[c.key]);
  setHidden($("soundReset"), neutral);
  setText($("soundNow"), neutral ? "as recorded" : SOUND.filter((c) => Number(s[c.key]) !== SOUND_NEUTRAL[c.key]).map((c) => c.label.toLowerCase()).join(", "));
}

function commitSound() {
  clearTimeout(soundTimer);
  if (!soundDraft) return;
  const next = soundDraft;
  S.settings.sound = next;
  soundDraft = null;
  api("PATCH", "/api/settings", { sound: next }).catch(fail);
}

function setSound(next) {
  soundDraft = { ...next };
  renderSound();
  commitSound();
}

// -- Sample Forge: its exported loops as songs (read-only) ----------------------------

const forge = { open: false, items: null, available: true, loading: false };

async function loadForge() {
  forge.loading = true;
  renderForge();
  try {
    const r = await api("GET", "/api/sampleforge");
    forge.items = r.exports || [];
    forge.available = r.available;
  } catch (e) { fail(e); }
  forge.loading = false;
  renderForge();
}

function renderForge() {
  $("forgeToggle").setAttribute("aria-expanded", String(forge.open));
  setHidden($("forge"), !forge.open);
  if (!forge.open) return;
  const list = $("forgeList");
  let note = "Its exported loops. DGTLize repeats a loop to fill the cut and cuts on its exact tempo.";
  if (forge.loading && !forge.items) note = "Looking in Sample Forge's export folder…";
  else if (!forge.available) note = "Sample Forge hasn't exported anything on this Mac yet. Export a loop in Sample Forge, then come back.";
  else if (forge.items && !forge.items.length) note = "No exported loops yet. Export one in Sample Forge, then come back.";
  setText($("forgeNote"), note);
  const current = S.audio && S.audio.source;
  const key = (forge.items || []).map((it) => it.path).join("|") + "#" + current;
  if (list.dataset.key !== key) {
    list.dataset.key = key;
    list.replaceChildren(...(forge.items || []).map((it) => {
      const facts = [it.tempo ? `${it.tempo} BPM` : "", it.mood, it.key, it.seconds ? `${it.seconds} s loop` : ""]
        .filter(Boolean).join(" · ");
      const b = h("button", { class: "forge-item", role: "listitem", title: it.file },
        h("span", { class: "forge-name" }, it.name), h("span", { class: "forge-facts muted" }, facts));
      if (current === it.path) b.setAttribute("aria-current", "true");
      b.addEventListener("click", () => {
        api("POST", "/api/sampleforge/use", { file: it.file }).then(() => { forge.open = false; renderForge(); }).catch(fail);
      });
      return b;
    }));
  }
  setText($("forgeOpen"), S.audio ? "Send this song to Sample Forge" : "Open Sample Forge");
  setHidden($("forgeOpenHint"), !S.audio);
}

function bindSound() {
  for (const b of document.querySelectorAll("[data-preset]")) {
    b.addEventListener("click", () => setSound(SOUND_PRESETS[b.dataset.preset]));
  }
  $("soundReset").addEventListener("click", () => setSound(SOUND_NEUTRAL));
  $("forgeToggle").addEventListener("click", () => {
    forge.open = !forge.open;
    if (forge.open) loadForge();
    renderForge();
  });
  $("forgeOpen").addEventListener("click", () => {
    api("POST", "/api/sampleforge/open")
      .then((r) => toast(r.sent ? "Sent to Sample Forge as a reference. If it can't take it, Sample Forge says why." : "Sample Forge is open."))
      .catch(fail);
  });
}

// -- pace, length, variations, project -------------------------------------------------

/** Cut lengths over one stretch of music, drawn as blocks: the pace's rhythm at a glance. */
const RHYTHM = { drive: [2, 2, 1, 2, 1, 1, 3, 2], flow: [3, 4, 3, 5], slow: [7, 9] };

function renderPaces() {
  const box = $("paces");
  if (!box.children.length) {
    for (const p of S.paces) {
      const art = h("div", { class: "pace-art", "aria-hidden": "true" });
      for (const w of RHYTHM[p.key] || [3, 3, 3]) { const i = h("i"); i.style.flex = String(w); art.append(i); }
      const b = h("button", { class: "pace", role: "radio", "data-pace": p.key, "aria-checked": "false" },
        art, h("div", {}, h("div", { class: "pace-name" }, p.name), h("div", { class: "pace-tag" }, p.tagline)));
      b.addEventListener("click", () => setting({ pace: p.key }));
      box.append(b);
    }
  }
  for (const b of box.children) b.setAttribute("aria-checked", String(b.dataset.pace === S.settings.pace));
}

function renderProject() {
  const input = $("project");
  if (document.activeElement !== input) input.value = S.settings.project || "";
  const name = S.settings.project;
  setText($("projectHint"), name ? `Exports go to ${S.exportDir}/${name}` : `Exports go to ${S.exportDir}`);
}

function renderLengths() {
  const box = $("lengths");
  if (!box.children.length) {
    for (const L of S.lengths) {
      const b = h("button", { role: "radio", "data-length": String(L), "aria-checked": "false" }, `${L}s`);
      b.addEventListener("click", () => setting({ length: L, audio_start: null }));
      box.append(b);
    }
  }
  for (const b of box.children) b.setAttribute("aria-checked", String(Number(b.dataset.length) === S.settings.length));
}

function setting(patch) {
  Object.assign(S.settings, patch);
  renderPaces(); renderLengths(); renderProject(); renderControls(); drawSong();
  api("PATCH", "/api/settings", patch).catch(fail);
}

// -- go, job ---------------------------------------------------------------------------

function blocker() {
  const ready = S.clips.filter((c) => c.status === "ready").length;
  const busy = S.clips.filter((c) => c.status === "queued" || c.status === "preparing").length;
  if (!S.clips.length) return "Add your clips to start.";
  if (!S.audio) return "Choose a song.";
  if (S.audio.status === "error") return "That song couldn't be read. Choose another.";
  if (S.audio.status !== "ready") return "Finding the beat…";
  if (busy) return `Preparing ${busy} clip${busy === 1 ? "" : "s"}…`;
  if (ready < 2) return "Add at least two clips.";
  return "";
}

function renderControls() {
  setText($("varCount"), String(S.settings.variations));
  $("varLess").disabled = S.settings.variations <= 1;
  $("varMore").disabled = S.settings.variations >= 5;
  $("overlay").checked = !!S.settings.overlay;

  const job = S.job;
  const running = job && job.state === "running";
  const why = blocker();
  const go = $("go");
  go.disabled = !!why || running;
  const fresh = S.draft && !S.draft.stale;
  go.classList.toggle("btn-primary", !(view === "drafts" && fresh));
  setText(go, running && job.kind === "draft" ? "Directing…" : fresh ? "DGTLize again" : "DGTLize");
  const ready = S.clips.filter((c) => c.status === "ready").length;
  setText($("goWhy"), running ? "" : why || `${ready} clips · ${S.settings.length}s · ${S.settings.variations} variation${S.settings.variations === 1 ? "" : "s"}`);

  setHidden($("job"), !running);
  if (running) {
    $("jobFill").style.width = `${Math.round(job.progress * 100)}%`;
    setText($("jobLabel"), `${job.label} · ${Math.round(job.progress * 100)}%`);
  }
  const err = job && job.state === "error" && (job.kind === "draft" || job.kind === "export") ? job.error : "";
  setHidden($("jobError"), !err);
  setText($("jobError"), err || "");
  setHidden($("clipActions"), view !== "clips");
  if (view === "library" && lib.opened) refreshLibraryFlags();
}

async function startDraft() {
  stopSong();
  try { await api("POST", "/api/jobs", { kind: "draft" }); } catch (e) { fail(e); }
}

// -- drafts ----------------------------------------------------------------------------

function draftSource() {
  const job = S.job;
  if (job && job.kind === "draft" && (job.state === "running" || (job.state !== "done" && !S.draft))) {
    return { job: job.id, running: job.state === "running", expected: job.expected, variations: job.variations, pace: S.settings.pace, length: S.settings.length };
  }
  if (S.draft) return { job: S.draft.job, running: false, expected: S.draft.variations.length, variations: S.draft.variations, pace: S.draft.pace, length: S.draft.length, seed: S.draft.seed, stale: S.draft.stale };
  return null;
}

function renderDrafts() {
  const d = draftSource();
  setHidden($("tabDrafts"), !d);
  if (!d && view === "drafts") setView("clips");
  if (!d) return;
  setText($("draftCount"), String(d.variations.length || d.expected || ""));
  const pace = S.paces.find((p) => p.key === d.pace);
  setText($("draftTitle"), `${pace ? pace.name : d.pace} drafts`);
  const bpm = S.audio && S.audio.bpm ? ` · ${S.audio.bpm} BPM` : "";
  setText($("draftMeta"), d.running ? "Directing and rendering previews…" : `${d.length}s${bpm} · hard cuts, each a different order and opener · previews are 540×960`);
  setHidden($("draftStale"), !d.stale);

  const box = $("variations");
  const want = [];
  for (let v = 1; v <= Math.max(d.expected, d.variations.length); v++) want.push(v);
  const byV = new Map(d.variations.map((x) => [x.variation, x]));
  const keys = new Set();
  want.forEach((v, i) => {
    const key = `${d.job}-${v}`;
    keys.add(key);
    let card = cards.get(key);
    if (!card) { card = makeCard(key, v); cards.set(key, card); }
    if (box.children[i] !== card.el) box.insertBefore(card.el, box.children[i] || null);
    updateCard(card, byV.get(v));
  });
  for (const [key, card] of cards) if (!keys.has(key)) { card.video.pause(); card.el.remove(); cards.delete(key); }

  const chosen = d.variations.filter((x) => keep.get(`${d.job}-${x.variation}`) !== false).map((x) => x.variation);
  const job = S.job;
  const running = job && job.state === "running";
  const exportBtn = $("exportBtn");
  exportBtn.disabled = d.running || running || !chosen.length || !S.draft;
  setText(exportBtn, running && job.kind === "export"
    ? `Exporting… ${Math.round(job.progress * 100)}%`
    : d.running || !chosen.length ? "Export" : `Export ${chosen.length} at 1080×1920`);
  exportBtn.classList.toggle("btn-primary", !d.stale);
  $("shuffle").disabled = running || !!blocker();
  renderExports();
}

function makeCard(key, v) {
  const c = { key, v };
  c.video = h("video", { playsinline: "", preload: "metadata", loop: "" });
  c.spinner = h("div", { class: "spinner" });
  c.media = h("div", { class: "variation-media" }, c.video, c.spinner,
    svg('<div class="playing-off"><svg viewBox="0 0 16 16"><path d="M4 2.5v11l9-5.5z"/></svg></div>'));
  c.name = h("span", { class: "variation-name" }, `Variation ${v}`);
  c.check = h("input", { type: "checkbox" });
  c.check.checked = keep.get(key) !== false;
  c.check.addEventListener("change", () => { keep.set(key, c.check.checked); renderDrafts(); });
  c.keepLabel = h("label", { class: "keep" }, c.check, "Export");
  c.edit = h("button", { class: "btn btn-small" }, "Edit");
  c.edit.addEventListener("click", () => window.Edit.open({ variation: v }));
  c.facts = h("p", { class: "variation-facts" }, "Rendering…");
  c.el = h("div", { class: "variation is-pending" }, c.media, h("div", { class: "variation-head" }, c.name, c.keepLabel), c.facts, c.edit);
  c.video.addEventListener("click", () => {
    if (c.video.paused) {
      for (const other of cards.values()) if (other !== c) other.video.pause();
      stopSong();
      c.video.play().catch(() => {});
    } else c.video.pause();
  });
  c.video.addEventListener("play", () => c.el.classList.add("is-playing"));
  c.video.addEventListener("pause", () => c.el.classList.remove("is-playing"));
  return c;
}

function updateCard(c, v) {
  c.el.classList.toggle("is-pending", !v);
  setHidden(c.spinner, !!v);
  setHidden(c.keepLabel, !v);
  setHidden(c.edit, !v || !S.draft || S.draft.job !== c.key.split("-")[0]);
  c.media.querySelector(".playing-off").hidden = !v;
  if (!v) return;
  if (c.src !== v.video) {
    c.src = v.video;
    c.video.poster = v.poster;
    c.video.src = v.video;
  }
  setText(c.facts, `${v.cuts} cuts · ${v.shots} shots · opens on ${v.opener}${v.drop ? " · hits the drop" : ""}`);
}

function renderExports() {
  for (const id of ["exports", "edExports"]) fillExports($(id));
}

function fillExports(box) {
  const key = JSON.stringify(S.exports);
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.replaceChildren(...S.exports.slice(0, 3).map((e) => {
    const open = h("button", { class: "link" }, "Show in Finder");
    open.addEventListener("click", () => api("POST", "/api/reveal", { path: e.folder }).catch(fail));
    return h("div", { class: "export-row" }, h("span", { class: "ok" }, "Saved"),
      h("span", { title: e.folder }, `${e.made} · ${e.folder.split("/").pop()}`), open);
  }));
}

async function exportChosen() {
  const d = draftSource();
  if (!d) return;
  const chosen = d.variations.filter((x) => keep.get(`${d.job}-${x.variation}`) !== false).map((x) => x.variation);
  for (const c of cards.values()) c.video.pause();
  try { await api("POST", "/api/jobs", { kind: "export", variations: chosen }); } catch (e) { fail(e); }
}

// -- ClipVault library -------------------------------------------------------------------
// ClipVault's API only answers its own pages, so every call goes through DGTLize's server.

const lib = { opened: false, status: null, places: null, items: [], total: 0, offset: 0, more: false,
              q: "", tags: new Set(), place: "", fav: false, connected: true, picked: new Map(), seq: 0,
              loading: false };

async function openLibrary() {
  if (lib.opened) return refreshLibraryFlags();
  lib.opened = true;
  try {
    lib.status = await api("GET", "/api/clipvault/status");
  } catch (e) { lib.status = { available: false }; }
  renderLibMode();
  if (!lib.status.available) {
    setText($("libNote"), "ClipVault isn't on this Mac, or its library hasn't been made yet. Open ClipVault, add a folder, then come back.");
    return;
  }
  setText($("libNote"), lib.status.mode === "live" ? "" : "ClipVault is closed, so DGTLize is reading its library directly. Open ClipVault for its search and newest tags.");
  loadLibrary(true);
  // ClipVault counts its tags slowly on a big library: let the grid come first.
  api("GET", "/api/clipvault/places").then((places) => { lib.places = places; renderPlaces(); }).catch(fail);
  api("GET", "/api/clipvault/facets").then((f) => renderFacets(f.groups || [])).catch(fail);
}

function renderLibMode() {
  const s = lib.status;
  setText($("libraryMode"), !s ? "" : s.mode === "live" ? "live" : s.mode === "index" ? "offline" : "off");
}

function renderPlaces() {
  const sel = $("libPlace");
  const P = lib.places || { projects: [], folders: [] };
  const opts = [h("option", { value: "" }, "All videos")];
  if (P.projects.length) {
    const g = h("optgroup", { label: "Projects" });
    for (const p of P.projects) {
      g.append(h("option", { value: `project:${p.id}`, "data-name": p.name }, `${p.name} (${p.count})`));
      for (const c of p.collections) g.append(h("option", { value: `collection:${c.id}`, "data-name": p.name }, `  ${p.name} / ${c.name} (${c.count})`));
    }
    opts.push(g);
  }
  if (P.folders.length) {
    const g = h("optgroup", { label: "Folders" });
    for (const f of P.folders) g.append(h("option", { value: `folder:${f.root}` }, `${f.label}${f.online ? "" : " (not connected)"}`));
    opts.push(g);
  }
  sel.replaceChildren(...opts);
  sel.value = lib.place;
  const list = $("projectList");
  list.replaceChildren(...P.projects.map((p) => h("option", { value: p.name })));
  if (!P.projects.length) setText($("libNote"), [$("libNote").textContent,
    "ClipVault has no projects yet, so browse by folder, tag or search. Projects you make in ClipVault show up here."].filter(Boolean).join(" "));
}

function renderFacets(groups) {
  const box = $("libFacets");
  const order = ["shot_scale", "setting", "time_of_day", "lighting", "subject", "style"];
  const shown = groups.filter((g) => order.includes(g.id)).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const more = h("button", { class: "lib-chip lib-more-btn", "aria-expanded": "false" }, "More filters");
  more.addEventListener("click", () => {
    const open = box.classList.toggle("is-open");
    more.setAttribute("aria-expanded", String(open));
    setText(more, open ? "Fewer filters" : "More filters");
  });
  box.replaceChildren(...shown.map((g, i) => {
    const wrap = h("div", { class: i >= 3 ? "lib-group is-more" : "lib-group" }, h("b", {}, g.label));
    for (const o of g.options) {
      const b = h("button", { class: "lib-chip", "aria-pressed": String(lib.tags.has(o.value)) }, o.label, h("small", {}, String(o.count)));
      b.addEventListener("click", () => {
        if (lib.tags.has(o.value)) lib.tags.delete(o.value); else lib.tags.add(o.value);
        b.setAttribute("aria-pressed", String(lib.tags.has(o.value)));
        loadLibrary(true);
      });
      wrap.append(b);
    }
    return wrap;
  }), ...(shown.length > 3 ? [more] : []));
}

async function loadLibrary(reset) {
  const seq = ++lib.seq;
  if (reset) { lib.offset = 0; lib.items = []; $("libGrid").replaceChildren(); }
  const q = new URLSearchParams();
  if (lib.q) q.set("q", lib.q);
  for (const t of lib.tags) q.append("tag", t);
  if (lib.fav) q.set("favorite", "1");
  if (lib.connected) q.set("connected", "1");
  const [kind, ...rest] = lib.place.split(":");
  const val = rest.join(":");
  if (kind && val) q.set(kind, val);
  q.set("offset", String(lib.offset));
  lib.loading = true;
  setText($("libCount"), "Loading…");
  try {
    const r = await api("GET", `/api/clipvault/assets?${q}`);
    if (seq !== lib.seq) return;
    lib.items.push(...r.items);
    lib.total = r.total;
    lib.more = r.has_more;
    lib.offset += 60;
    if (r.mode && lib.status && r.mode !== lib.status.mode) { lib.status.mode = r.mode; renderLibMode(); }
    const grid = $("libGrid");
    if (reset && r.blocked) {
      const where = (r.blocked_in || []).join(", ");
      grid.append(h("p", { class: "muted lib-blocked" },
        `${r.blocked.toLocaleString()} more ${r.blocked === 1 ? "video is" : "videos are"} hidden because macOS hasn't let DGTLize open ${where || "their folders"}. ` +
        "Allow DGTLize in System Settings › Privacy & Security › Files and Folders, then reopen this tab."));
    }
    for (const it of r.items) grid.append(makeTile(it));
    if (!lib.items.length) grid.append(h("p", { class: "muted" }, "No videos match."));
  } catch (e) { if (seq === lib.seq) fail(e); }
  finally { if (seq === lib.seq) { lib.loading = false; renderLibFoot(); } }
}

function makeTile(it) {
  const img = h("div", { class: "tile-img" });
  if (it.thumb) img.style.backgroundImage = `url("${it.thumb}")`;
  const tags = (it.tags || []).filter((t) => !["blurry", "low_light", "overexposed"].includes(t)).slice(0, 3).map((t) => t.replace(/_/g, " "));
  const meta = [it.duration ? fmt(it.duration) : null, it.fps ? `${Math.round(it.fps)} fps` : null, ...tags].filter(Boolean).join(" · ");
  const el = h("button", { class: "tile", "aria-pressed": String(lib.picked.has(it.id)),
    title: [it.path, it.summary].filter(Boolean).join("\n") },
    img, h("div", { class: "tile-body" }, h("span", { class: "tile-name" }, it.name), h("span", { class: "tile-meta" }, meta || " ")));
  const OFF = { offline: "Drive not connected", missing: "Moved or deleted", blocked: "macOS blocked access" };
  if (!it.online) { el.classList.add("is-off"); el.append(h("span", { class: "tile-badge off" }, OFF[it.state] || "Can't read")); }
  else if (it.added) { el.classList.add("is-added"); el.append(h("span", { class: "tile-badge added" }, "Added")); }
  else {
    el.append(h("span", { class: "tile-check", "aria-hidden": "true" }));
    if (it.favorite || it.rating) el.append(h("span", { class: "tile-badge" }, it.favorite ? "♥" : "★".repeat(it.rating)));
  }
  el.dataset.path = (it.real || it.path).toLowerCase();
  el.addEventListener("click", () => {
    if (!it.online || el.classList.contains("is-added")) return;
    if (lib.picked.has(it.id)) lib.picked.delete(it.id);
    else if (S.clips.length + lib.picked.size < S.limits.clips) lib.picked.set(it.id, it);
    else return toast(`DGTLize takes up to ${S.limits.clips} clips.`);
    el.setAttribute("aria-pressed", String(lib.picked.has(it.id)));
    renderLibFoot();
  });
  return el;
}

function refreshLibraryFlags() {
  const have = new Set(S.clips.map((c) => c.path.toLowerCase()));
  for (const el of $("libGrid").querySelectorAll(".tile")) {
    if (have.has(el.dataset.path) && !el.classList.contains("is-added")) {
      el.classList.add("is-added");
      el.setAttribute("aria-pressed", "false");
      el.querySelector(".tile-check")?.remove();
      el.append(h("span", { class: "tile-badge added" }, "Added"));
    }
  }
}

function renderLibFoot() {
  const n = lib.picked.size;
  setText($("libCount"), lib.loading ? "Loading…" : `${lib.items.length} of ${lib.total} video${lib.total === 1 ? "" : "s"}${n ? ` · ${n} selected` : ""}`);
  setHidden($("libMore"), !lib.more);
  const add = $("libAdd");
  add.disabled = !n;
  setText(add, n ? `Add ${n} to DGTLize` : "Add to DGTLize");
}

async function importPicked() {
  const ids = [...lib.picked.keys()];
  if (!ids.length) return;
  const btn = $("libAdd");
  btn.disabled = true;
  try {
    const r = await api("POST", "/api/clipvault/import", { ids });
    lib.picked.clear();
    const sel = $("libPlace").selectedOptions[0];
    const project = sel && sel.dataset.name;
    if (project && !S.settings.project) setting({ project });
    const bits = [`Added ${r.added} clip${r.added === 1 ? "" : "s"} from ClipVault`];
    const why = {};
    for (const s of r.skipped || []) why[s.why] = (why[s.why] || 0) + 1;
    for (const [w, n] of Object.entries(why)) bits.push(`${n} skipped (${w})`);
    toast(bits.join(" · "));
    if (r.added) setView("clips");
  } catch (e) { fail(e); }
  finally { renderLibFoot(); }
}

function bindLibrary() {
  let timer = 0;
  $("libSearch").addEventListener("input", (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => { lib.q = e.target.value.trim(); loadLibrary(true); }, 280);
  });
  $("libPlace").addEventListener("change", (e) => { lib.place = e.target.value; loadLibrary(true); });
  $("libFav").addEventListener("click", (e) => {
    lib.fav = !lib.fav;
    e.currentTarget.setAttribute("aria-pressed", String(lib.fav));
    loadLibrary(true);
  });
  $("libConnected").addEventListener("click", (e) => {
    lib.connected = !lib.connected;
    e.currentTarget.setAttribute("aria-pressed", String(lib.connected));
    loadLibrary(true);
  });
  $("libMore").addEventListener("click", () => loadLibrary(false));
  $("libAdd").addEventListener("click", importPicked);
  for (const b of document.querySelectorAll("[data-view-go]")) b.addEventListener("click", () => setView(b.dataset.viewGo));
}

// -- views -----------------------------------------------------------------------------

const MODE = { transition: "transition", motion: "motion", footage: "footage" };   // every other view belongs to the montage
let montageView = "clips";

function setMode(m) { setView(m === "montage" ? montageView : m); }

/** The two screens share the ClipVault and Edit views: whichever is showing holds them. */
function setAdvanced(on) {
  advanced = on;
  $("advanced").checked = on;
  setHidden($("panel"), !on);
  setHidden($("modes"), !on);
  setHidden($("topStatus"), !on);
  setHidden($("simple"), on);
  const stage = document.querySelector(".stage");
  if (on) { stage.insertBefore($("viewLibrary"), $("viewDrafts")); stage.insertBefore($("viewEdit"), $("viewTransition")); } else $("siSheet").append($("viewLibrary"), $("viewEdit"));
  setView(on ? (view === "simple" ? montageView : view) : view === "edit" ? "edit" : "simple");
}

const SIMPLE = { simple: "simple", clips: "simple", drafts: "simple", library: "library", edit: "edit" };     // the rest need every tool

function setView(v) {
  if (!advanced) {
    if (!SIMPLE[v]) { setAdvanced(true); api("PATCH", "/api/settings", { advanced: true }).catch(fail); return setView(v); }
    v = SIMPLE[v];
  } else if (v === "simple") v = "clips";
  view = v;
  const mode = MODE[v] || "montage";
  if (mode === "montage" && v !== "simple") montageView = v;
  for (const b of document.querySelectorAll(".mode")) {
    b.classList.toggle("is-on", b.dataset.mode === mode);
    b.setAttribute("aria-pressed", String(b.dataset.mode === mode));
  }
  setHidden($("tabs"), mode !== "montage");
  for (const t of $("tabs").querySelectorAll(".tab")) {
    const on = t.dataset.view === v;
    t.classList.toggle("is-on", on);
    t.setAttribute("aria-selected", String(on));
  }
  setHidden($("viewClips"), v !== "clips");
  setHidden($("viewLibrary"), v !== "library");
  setHidden($("viewDrafts"), v !== "drafts");
  setHidden($("viewTransition"), v !== "transition");
  setHidden($("viewEdit"), v !== "edit");
  setHidden($("viewMotion"), v !== "motion");
  setHidden($("viewFootage"), v !== "footage");
  setHidden($("montageControls"), v === "edit" || mode !== "montage");
  setHidden($("editControls"), v !== "edit");
  setHidden($("txControls"), v !== "transition");
  setHidden($("moControls"), v !== "motion");
  setHidden($("ftControls"), v !== "footage");
  if (window.Transition) window.Transition.shown(v === "transition");
  if (window.Edit) window.Edit.shown(v === "edit");
  if (window.Motion) window.Motion.shown(v === "motion");
  if (window.Footage) window.Footage.shown(v === "footage");
  if (v !== "drafts") for (const c of cards.values()) c.video.pause();
  if (v === "library") openLibrary();
  window.Simple.shown(advanced ? "" : v);
  if (S) { renderHeader(); renderControls(); renderClips(); }
}

// -- adding files ----------------------------------------------------------------------

async function addPaths(paths) {
  if (!paths || !paths.length) return;
  try {
    const r = await api("POST", "/api/clips", { paths });
    const bits = [];
    if (r.added) bits.push(`Added ${r.added} clip${r.added === 1 ? "" : "s"}`);
    if (r.audio) bits.push(`song: ${r.audio}`);
    const why = {};
    for (const s of r.skipped || []) why[s.why] = (why[s.why] || 0) + 1;
    for (const [w, n] of Object.entries(why)) bits.push(`${n} skipped (${w})`);
    if (bits.length) toast(bits.join(" · "));
    if (r.added && (MODE[view] || "montage") === "montage") setView("clips");
  } catch (e) { fail(e); }
}

async function setAudio(path) {
  try { stopSong(); await api("POST", "/api/audio", { path }); } catch (e) { fail(e); }
}

async function upload(files) {
  const out = [];
  let i = 0;
  for (const f of files) {
    i += 1;
    toast(`Copying ${i} of ${files.length}: ${f.name}`, 60000);
    const r = await fetch(`/api/upload?name=${encodeURIComponent(f.name)}`, { method: "PUT", headers: { "X-DGTLize": "1" }, body: f });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { toast(`${f.name}: ${data.error || r.statusText}`); continue; }
    out.push(data.path);
  }
  $("toast").hidden = true;
  return out;
}

function pick(kind) {
  if (native) native.postMessage({ action: "pick", kind });
  else (kind === "audio" ? $("fileAudio") : $("fileClips")).click();
}

window.DGTLize = {
  picked(kind, paths) {
    if (!paths || !paths.length) return;
    if (kind === "audio") { if (!window.Motion.picked(paths)) setAudio(paths[0]); }
    else if (!window.Edit.picked(paths)) addPaths(paths);
  },
  dropped(paths) { $("dropzone").hidden = true; if (!window.Motion.dropped(paths)) addPaths(paths); },
  dragging(on) { $("dropzone").hidden = !on; },
};

function bindDrops() {
  let depth = 0;
  const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files");
  window.addEventListener("dragenter", (e) => { if (!hasFiles(e)) return; depth += 1; $("dropzone").hidden = false; e.preventDefault(); });
  window.addEventListener("dragover", (e) => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener("dragleave", () => { depth = Math.max(0, depth - 1); if (!depth) $("dropzone").hidden = true; });
  window.addEventListener("drop", async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    $("dropzone").hidden = true;
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length) window.DGTLize.dropped(await upload(files));
  });
}

// -- the keyboard ------------------------------------------------------------------------

/** Space presses the button somebody has tabbed to. It only plays when no button is waiting for it. */
function onButton(e) { return e.key === " " && !!document.activeElement && document.activeElement.matches("button:focus-visible, a:focus-visible, summary:focus-visible"); }

/** Every row of choices and tabs works one way: Tab reaches the row, the arrows move along it. */
const CHOICE = '[role="radio"], [role="tab"]', ROW = '[role="radiogroup"], [role="tablist"]';
const choicesIn = (row) => Array.from(row.querySelectorAll(CHOICE)).filter((el) => !el.disabled && !el.hidden && el.closest(ROW) === row);
function tidyChoices() {
  for (const row of document.querySelectorAll(ROW)) {
    const all = choicesIn(row), on = all.find((el) => el.getAttribute("aria-checked") === "true" || el.getAttribute("aria-selected") === "true") || all[0];
    for (const el of all) { const want = el === on ? 0 : -1; if (el.tabIndex !== want || !el.hasAttribute("tabindex")) el.tabIndex = want; }
  }
}
function bindChoices() {
  let due = 0;
  new MutationObserver(() => { if (!due) due = requestAnimationFrame(() => { due = 0; tidyChoices(); }); }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-checked", "aria-selected", "disabled", "hidden"] });
  tidyChoices();
  document.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Home: "first", End: "last" }[e.key], el = e.target.closest && e.target.closest(CHOICE), row = el && el.closest(ROW);
    if (!step || !row || e.metaKey || e.ctrlKey || e.altKey) return;
    const all = choicesIn(row), i = all.indexOf(el), to = step === "first" ? all[0] : step === "last" ? all[all.length - 1] : all[(i + step + all.length) % all.length];
    e.preventDefault(); e.stopPropagation();                // the arrows also move the playhead, when nothing here has them
    if (!to || to === el) return;
    const key = Array.from(to.attributes).find((a) => a.name.startsWith("data-")), id = row.id;
    to.focus(); to.click();
    if (!to.isConnected && key && id) { const again = $(id) && $(id).querySelector(`[${key.name}="${CSS.escape(key.value)}"]`); if (again) again.focus(); }      // some rows are drawn again on a click
  }, true);
}

// -- wiring ----------------------------------------------------------------------------

function bind() {
  for (const b of document.querySelectorAll("[data-pick]")) b.addEventListener("click", () => pick(b.dataset.pick));
  $("addClips").addEventListener("click", () => pick("clips"));
  $("clearClips").addEventListener("click", () => {
    if (confirm(`Remove all ${S.clips.length} clips from DGTLize? The files themselves aren't touched.`)) api("DELETE", "/api/clips").catch(fail);
  });
  $("fileClips").addEventListener("change", async (e) => { const f = Array.from(e.target.files); e.target.value = ""; window.DGTLize.picked("clips", await upload(f)); });
  $("fileAudio").addEventListener("change", async (e) => { const f = Array.from(e.target.files); e.target.value = ""; window.DGTLize.picked("audio", await upload(f)); });
  $("songRemove").addEventListener("click", () => { stopSong(); api("DELETE", "/api/audio").catch(fail); });
  $("songPlay").addEventListener("click", () => playSong());
  $("varLess").addEventListener("click", () => setting({ variations: Math.max(1, S.settings.variations - 1) }));
  $("varMore").addEventListener("click", () => setting({ variations: Math.min(5, S.settings.variations + 1) }));
  $("overlay").addEventListener("change", (e) => setting({ overlay: e.target.checked }));
  $("project").addEventListener("change", (e) => setting({ project: e.target.value.trim() || null }));
  $("go").addEventListener("click", startDraft);
  $("shuffle").addEventListener("click", startDraft);
  $("exportBtn").addEventListener("click", exportChosen);
  $("jobCancel").addEventListener("click", () => S.job && api("POST", `/api/jobs/${S.job.id}/cancel`).catch(fail));
  for (const t of $("tabs").querySelectorAll(".tab")) t.addEventListener("click", () => setView(t.dataset.view));
  for (const b of document.querySelectorAll(".mode")) b.addEventListener("click", () => setMode(b.dataset.mode));
  $("advanced").addEventListener("change", (e) => { setAdvanced(e.target.checked); setting({ advanced: e.target.checked }); });
  bindSong();
  bindSound();
  bindDrops();
  bindLibrary();
  bindChoices();
}

window.addEventListener("DOMContentLoaded", () => { bind(); poll(); });
