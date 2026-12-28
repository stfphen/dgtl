/* Footage: free film libraries, one film with its moments, a YouTube link, and what was saved.
   It uses app.js's helpers and its state S. The page names a library, a film and a moment; the
   server builds every address, so nothing here ever loads a picture or a film from the internet. */
"use strict";

window.Footage = (() => {
  let on = false, info = null, loading = false;
  let tab = "archive";                          // a library's id, "link" or "saved"
  const at = {};                                // library -> { shelf, q, pd, items, total, after, error, seq, scroll }
  let film = null, reel = 0, moment = null;     // the film that is open
  let look = null, a = 0, b = 0, loop = 0;      // the stretch on show, and the part of it to keep
  let found = null, asking = false;             // what a YouTube link turned out to be
  const picked = new Set();
  const sent = new Set();                       // stretches already shown, by fetch id

  const lib = () => info && info.sources.find((s) => s.id === tab);
  const F = () => (S && S.footage) || { look: null, fetches: [], vault: "in" };
  const long = (t) => { t = Math.round(t); const hh = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = String(t % 60).padStart(2, "0"); return hh ? `${hh}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`; };
  const pic = (o) => `/api/footage/picture?${new URLSearchParams(o)}`;
  const isLink = (t) => /^(https?:\/\/)?((www|m|music)\.)?(youtube\.com|youtu\.be)\//i.test(t.trim());

  // -- opening -------------------------------------------------------------------------------------

  async function open() {
    if (loading) return;
    loading = true;
    try { info = await api("GET", "/api/footage"); renderTabs(); if (!film && lib() && !(at[tab] && at[tab].items)) await search(true); else show(); }
    catch (e) { fail(e); }
    finally { loading = false; }
  }

  function renderTabs() {
    const rows = [...info.sources.map((s) => [s.id, s.name, ""]), ...(info.youtube.state === "off" ? [] : [["link", "YouTube link", ""]]), ["saved", "Saved", info.saved.length ? String(info.saved.length) : ""]];
    $("ftTabs").replaceChildren(...rows.map(([id, name, n]) => {
      const el = h("button", { class: `tab${id === tab ? " is-on" : ""}`, role: "tab", "aria-selected": String(id === tab), "data-tab": id }, name, n ? h("span", { class: "tab-count" }, n) : "");
      el.addEventListener("click", () => go(id));
      return el;
    }));
  }

  function go(id) {
    tab = id;
    close();
    renderTabs();
    show();
    if (lib() && !(at[tab] && at[tab].items)) search(true);
    if (id === "link") $("ftUrl").focus();
  }

  function show() {
    setHidden($("ftBrowse"), !lib() || !!film);
    setHidden($("ftFilm"), !film);
    setHidden($("ftLink"), tab !== "link" || !!film);
    setHidden($("ftSaved"), tab !== "saved" || !!film);
    if (lib() && !film) renderBrowse();
    if (tab === "link") renderLink();
    if (tab === "saved") renderSaved();
    renderSide();
  }

  // -- a library ----------------------------------------------------------------------------------------

  function here() { return (at[tab] = at[tab] || { shelf: lib().shelves[0].id, q: "", pd: false, items: null, total: null, after: null, error: "", seq: 0 }); }

  async function search(fresh) {
    const id = tab, w = here(), seq = ++w.seq;
    if (fresh) { w.items = null; w.after = null; }
    w.error = ""; w.busy = true;
    show();
    try {
      const r = await api("GET", `/api/footage/search?${new URLSearchParams({ source: id, shelf: w.q ? "" : w.shelf, q: w.q, after: w.after || "", pd: w.pd ? "1" : "" })}`);
      if (seq !== w.seq) return;
      const have = new Set((w.items || []).map((x) => x.id));
      w.items = [...(w.items || []), ...r.items.filter((x) => !have.has(x.id))];
      w.total = r.total; w.after = r.after;
    } catch (e) { if (seq === w.seq) w.error = e.message; }
    finally { if (seq === w.seq) { w.busy = false; if (tab === id) show(); } }
  }

  function renderBrowse() {
    const L = lib(), w = here();
    const box = $("ftSearch");
    if (document.activeElement !== box) box.value = w.q;
    box.placeholder = `Search ${L.name}, or paste a YouTube link`;
    box.setAttribute("aria-label", `Search ${L.name}`);
    $("ftPd").setAttribute("aria-pressed", String(w.pd));
    setHidden($("ftPd"), tab === "nasa");
    $("ftShelves").replaceChildren(...L.shelves.map((s) => {
      const el = h("button", { class: "lib-chip", "aria-pressed": String(!w.q && w.shelf === s.id) }, s.name);
      el.addEventListener("click", () => { w.q = ""; box.value = ""; w.shelf = s.id; search(true); });
      return el;
    }));
    const kids = (w.items || []).map(tile);
    if (w.error) { const again = h("button", { class: "btn btn-small" }, "Try again"); again.addEventListener("click", () => search(!w.items)); kids.push(h("div", { class: "ft-ask" }, h("span", {}, w.error), again)); }
    else if (w.busy && !w.items) kids.push(h("p", { class: "muted" }, "Looking…"));
    else if (w.items && !w.items.length) kids.push(h("p", { class: "muted" }, w.pd ? "Nothing here is marked public domain. Turn that off to see films that ask for a credit." : "Nothing matches. Try fewer or simpler words."));
    $("ftGrid").replaceChildren(...kids);
    setText($("ftCount"), !w.items ? "" : w.total == null ? `${w.items.length} clips` : `${w.items.length} of ${w.total.toLocaleString()}`);
    setHidden($("ftMore"), !w.after || !!w.error);
    $("ftMore").disabled = !!w.busy;
    setText($("ftMore"), w.busy ? "Loading…" : "Load more");
  }

  function face(src) {
    const img = h("img", { src, alt: "", loading: "lazy", decoding: "async" });
    img.style.cssText = "width:100%;height:100%;object-fit:cover;display:block";
    img.addEventListener("error", () => img.remove());
    return img;
  }

  function tile(it) {
    const meta = [it.year, it.seconds ? long(it.seconds) : "", it.licence.name].filter(Boolean).join(" · ");
    const el = h("button", { class: "tile", title: [it.title, it.by].filter(Boolean).join("\n") }, h("div", { class: "tile-img" }, face(pic({ source: it.source, id: it.id }))),
      h("div", { class: "tile-body" }, h("span", { class: "tile-name" }, it.title), h("span", { class: "tile-meta" }, meta)));
    el.addEventListener("click", () => openFilm(it));
    return el;
  }

  // -- one film -----------------------------------------------------------------------------------------------

  async function openFilm(it) {
    here().scroll = $("ftGrid").scrollTop;
    film = { ...it, reels: null }; reel = 0; moment = null; look = null;
    show(); renderFilm();
    $("ftTitle").focus({ preventScroll: true });
    try {
      const f = await api("GET", `/api/footage/film?${new URLSearchParams({ source: it.source, id: it.id })}`);
      if (!film || film.id !== it.id) return;
      film = f;
      renderFilm(); renderSide();
      if (f.reels[0].seconds <= info.whole) pick(0);
    } catch (e) { if (film && film.id === it.id) { film.error = e.message; renderFilm(); } }
  }

  function close() {
    if (!film) return;
    stop();
    film = null; look = null; moment = null;
    const v = $("ftVideo"); v.removeAttribute("src"); v.load();
  }

  /** When to show pictures from: the library's own if it has them, otherwise evenly through the film. */
  function moments(r) {
    if (r.pictures.length > 5) return r.pictures;
    if (r.seconds <= info.whole) return [];
    const n = r.seconds < 240 ? 12 : 18;
    return Array.from({ length: n }, (_, i) => Math.round((r.seconds * (i + 0.5)) / n));
  }

  function renderFilm() {
    setText($("ftTitle"), film.title);
    const R = film.reels, r = R && R[reel];
    const sel = $("ftReel");
    setHidden(sel, !R || R.length < 2);
    if (R && R.length > 1) { sel.replaceChildren(...R.map((x, i) => h("option", { value: String(i) }, `${x.name} (${long(x.seconds)})`))); sel.value = String(reel); }
    const box = $("ftMoments"), key = r ? `${film.source}|${film.id}|${reel}` : "";
    if (box.dataset.key !== key) {
      box.dataset.key = key;
      box.replaceChildren(...(r ? moments(r) : []).map((t) => {
        const el = h("button", { class: "ft-moment", "data-t": String(t), "aria-label": `Open at ${long(t)}` }, face(pic({ source: film.source, id: film.id, reel: String(reel), t: String(t) })), h("span", {}, long(t)));
        el.addEventListener("click", () => pick(t));
        return el;
      }));
    }
    setHidden(document.querySelector(".ft-moments-head"), !box.children.length);
    for (const el of box.children) el.setAttribute("aria-pressed", String(moment !== null && Number(el.dataset.t) === moment));
    renderPlayer();
  }

  async function pick(t) {
    stop();
    moment = t; look = null; film.error = "";
    renderFilm(); renderSide();
    const v = $("ftVideo"); v.removeAttribute("src"); v.load();
    try { film.ask = (await api("POST", "/api/footage/stretch", { source: film.source, id: film.id, reel, at: t })).id; }
    catch (e) { film.error = e.message; }
    arrive();
  }

  /** The stretch that was asked for has come, or is on its way, or won't. */
  function arrive() {
    const L = F().look;
    if (!film || !film.ask || !L || L.id !== film.ask) return renderPlayer();
    if (L.state === "error") film.error = L.error;
    if (L.state === "done" && L.stretch && !sent.has(L.id)) {
      sent.add(L.id);
      look = L.stretch;
      const start = clamp((moment || 0) - look.from, 0, Math.max(0, look.seconds - 1));
      a = look.seconds <= 8 ? 0 : start;
      b = Math.min(look.seconds, look.seconds <= 8 ? look.seconds : a + 6);
      const v = $("ftVideo");
      v.src = `/api/footage/stretch/${look.key}.mp4`;
      $("ftTrack").style.backgroundImage = `url("/api/footage/stretch/${look.key}.jpg")`;
      v.addEventListener("loadeddata", () => { v.currentTime = a; play(); }, { once: true });
    }
    renderPlayer(); renderSide();
  }

  function renderPlayer() {
    if (!film) return;
    const L = F().look, coming = moment !== null && !look && !film.error;
    setHidden($("ftVideo"), !look);
    setHidden($("ftWait"), !!look);
    setHidden($("ftTrim"), !look);
    setHidden($("ftRetry"), !(film.error && moment !== null));
    setHidden($("ftWaitBar"), !coming);
    if (!look) {
      setText($("ftWaitText"), film.error || (!film.reels ? "Opening the film…" : coming ? (L && L.id === film.ask && L.label) || "Finding the moment" : "Pick a moment below."));
      $("ftWaitFill").style.width = `${coming && L && L.id === film.ask ? Math.max(3, L.progress * 100) : 3}%`;
      return;
    }
    const pct = (t) => `${(t / look.seconds) * 100}%`;
    $("ftDimL").style.width = pct(a); $("ftDimR").style.width = pct(look.seconds - b);
    $("ftKeepBar").style.left = pct(a); $("ftKeepBar").style.width = pct(b - a);
    for (const [id, t] of [["ftIn", a], ["ftOut", b]]) {
      const g = $(id);
      g.style.left = pct(t);
      g.setAttribute("aria-valuemin", "0"); g.setAttribute("aria-valuemax", look.seconds.toFixed(1)); g.setAttribute("aria-valuenow", t.toFixed(1));
      g.setAttribute("aria-valuetext", `${long(look.from + t)} in the film`);
    }
    setText($("ftLen"), `${(b - a).toFixed(1)} s`);
    const r = film.reels[reel];
    $("ftEarlier").disabled = look.from <= 0;
    $("ftLater").disabled = look.from + look.seconds >= r.seconds - 1;
    setHidden(document.querySelector(".ft-step"), r.seconds <= look.seconds + 1);
  }

  // -- the part to keep ---------------------------------------------------------------------------------------------

  function setEnds(na, nb, which) {
    const least = 0.5;
    if (which === "in") a = clamp(na, 0, b - least); else b = clamp(nb, a + least, look.seconds);
    $("ftVideo").currentTime = which === "in" ? a : Math.max(a, b - 0.05);
    renderPlayer(); renderSide();
  }

  function play() {
    const v = $("ftVideo");
    if (!look) return;
    if (v.currentTime < a - 0.05 || v.currentTime >= b - 0.05) v.currentTime = a;
    v.play().catch(() => {});
    cancelAnimationFrame(loop);
    const tick = () => {
      if (!look) return;
      if (v.currentTime >= b) v.currentTime = a;
      $("ftNow").style.left = `${(v.currentTime / look.seconds) * 100}%`;
      loop = requestAnimationFrame(tick);
    };
    tick(); playIcon();
  }
  function stop() { cancelAnimationFrame(loop); $("ftVideo").pause(); playIcon(); }
  function playIcon() {
    const run = !$("ftVideo").paused, el = $("ftPlay");
    if (el.dataset.run === String(run)) return;
    el.dataset.run = String(run);
    el.setAttribute("aria-label", run ? "Pause" : "Play the part you keep");
    el.replaceChildren(svg(run ? '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5h3v11H4zM9 2.5h3v11H9z"/></svg>' : '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z"/></svg>'));
  }

  function bindTrim() {
    const track = $("ftTrack");
    const time = (e) => { const r = track.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1) * look.seconds; };
    let hold = null;
    track.addEventListener("pointerdown", (e) => {
      if (!look) return;
      const t = time(e);
      hold = e.target.id === "ftIn" ? "in" : e.target.id === "ftOut" ? "out" : "now";
      if (hold === "now") { stop(); $("ftVideo").currentTime = t; $("ftNow").style.left = `${(t / look.seconds) * 100}%`; }
      else { stop(); e.target.focus(); }
      track.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    track.addEventListener("pointermove", (e) => {
      if (!hold) return;
      const t = time(e);
      if (hold === "now") { $("ftVideo").currentTime = t; $("ftNow").style.left = `${(t / look.seconds) * 100}%`; } else setEnds(t, t, hold);
    });
    const done = () => { if (hold && hold !== "now") play(); hold = null; };
    track.addEventListener("pointerup", done);
    track.addEventListener("pointercancel", done);
    for (const [id, which] of [["ftIn", "in"], ["ftOut", "out"]]) {
      $(id).addEventListener("keydown", (e) => {
        const step = { ArrowLeft: -0.1, ArrowDown: -0.1, ArrowRight: 0.1, ArrowUp: 0.1, PageDown: -2, PageUp: 2 }[e.key];
        if (!step || !look) return;
        e.preventDefault(); e.stopPropagation(); stop();
        const d = e.shiftKey ? step * 10 : step;
        setEnds(a + d, b + d, which);
      });
    }
  }

  function keys(e) {
    if (!on || !film || !look || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    const v = $("ftVideo");
    if (e.key === " " && !(e.target.closest && e.target.closest("button, a"))) { e.preventDefault(); if (v.paused) play(); else stop(); }
    else if (e.key === "i") setEnds(v.currentTime, b, "in");
    else if (e.key === "o") setEnds(a, v.currentTime, "out");
    else if (e.key === "Escape") { close(); show(); }
  }

  async function save() {
    if (!look) return;
    $("ftSave").disabled = true;
    try { await api("POST", "/api/footage/keep", { source: film.source, id: film.id, reel, key: look.key, in: a, out: b, title: `${film.title}, ${long(look.from + a)}` }); toast("Saving the clip. You can keep looking."); }
    catch (e) { fail(e); }
    renderSide();
  }

  // -- a YouTube link --------------------------------------------------------------------------------------------------

  async function lookUp(url) {
    if (asking) return;
    const said = $("ftLinkError");
    asking = true; found = null; setHidden(said, true); renderLink();
    try { found = await api("POST", "/api/footage/link", { url }); }
    catch (e) { setText(said, e.message); setHidden(said, false); }
    finally { asking = false; renderLink(); }
  }

  function renderLink() {
    const y = info.youtube, btn = $("ftLookUp"), missing = y.state === "missing";
    btn.disabled = asking || missing;
    setText(btn, asking ? "Looking…" : "Look it up");
    const tool = $("ftTool"), updating = F().fetches.some((f) => f.task === "update" && /waiting|running/.test(f.state));
    const up = h("button", { class: "link" }, missing ? "Get the downloader" : "Update the downloader");
    up.disabled = updating;
    up.addEventListener("click", () => api("POST", "/api/footage/downloader").catch(fail));
    tool.replaceChildren(missing ? "YouTube links need a small free tool, yt-dlp. " : `If a video that plays on YouTube won't download, YouTube has probably changed something. `, updating ? "Updating…" : up);
    const box = $("ftFound");
    if (!found) { box.replaceChildren(asking ? h("p", { class: "muted" }, "Asking YouTube…") : ""); return; }
    const f = F().fetches.find((x) => x.task === "youtube" && x.title === found.title && /waiting|running/.test(x.state));
    const done = found.saved || F().fetches.some((x) => x.task === "youtube" && x.title === found.title && x.state === "done");
    const get = h("button", { class: done && !f ? "btn" : "btn btn-primary" }, f ? "Downloading…" : done ? "Download again" : "Download to ClipVault");
    get.disabled = !!f;
    get.addEventListener("click", async () => { try { await api("POST", "/api/footage/youtube", { id: found.id, title: found.title }); } catch (e) { fail(e); } });
    const high = Math.min(found.width, found.height);
    const facts = [found.by, found.seconds ? long(found.seconds) : "", high ? `${high}p` : "", found.licence.name].filter(Boolean).join(" · ");
    box.replaceChildren(h("div", { class: "ft-found" }, h("img", { src: pic({ source: "youtube", id: found.id }), alt: "" }),
      h("div", {}, h("strong", {}, found.title), h("span", { class: "muted ft-small" }, facts), found.careful ? h("span", { class: "ft-warn" }, found.careful) : "", done && !f ? h("span", { class: "muted ft-small" }, "You already have this one. It's in Saved.") : "", get)));
  }

  // -- what was saved ----------------------------------------------------------------------------------------------------

  function renderSaved() {
    const have = new Set(S.clips.map((c) => c.path.toLowerCase()));
    const rows = info.saved;
    for (const p of [...picked]) if (!rows.some((r) => r.path === p)) picked.delete(p);
    $("ftSavedGrid").replaceChildren(...(rows.length ? rows.map((r) => {
      const added = have.has(r.path.toLowerCase());
      const el = h("button", { class: `tile${added ? " is-added" : ""}`, "aria-pressed": String(picked.has(r.path)), title: r.credit }, h("div", { class: "tile-img" }, face(`/api/footage/saved?${new URLSearchParams({ path: r.path })}`)),
        h("div", { class: "tile-body" }, h("span", { class: "tile-name" }, r.name), h("span", { class: "tile-meta" }, `${r.source} · ${r.licence.name}`)),
        added ? h("span", { class: "tile-badge added" }, "In the montage") : "", h("span", { class: "tile-check", "aria-hidden": "true" }));
      el.addEventListener("click", () => { if (picked.has(r.path)) picked.delete(r.path); else picked.add(r.path); el.setAttribute("aria-pressed", String(picked.has(r.path))); savedFoot(); });
      return el;
    }) : [h("p", { class: "muted" }, "Nothing saved yet. Clips you keep from a film or a YouTube link show up here, and in ClipVault.")]));
    savedFoot();
  }
  function savedFoot() {
    const n = picked.size;
    setText($("ftSavedCount"), `${info.saved.length} clip${info.saved.length === 1 ? "" : "s"}${n ? ` · ${n} selected` : ""}`);
    $("ftAdd").disabled = $("ftCredits").disabled = !n;
    setText($("ftAdd"), n ? `Add ${n} to montage` : "Add to montage");
  }

  async function add(paths) {
    try {
      const r = await api("POST", "/api/footage/add", { paths });
      const why = (r.skipped || []).map((x) => x.why);
      toast(r.added ? `Added ${r.added} clip${r.added === 1 ? "" : "s"} to the montage` : `Not added: ${why[0] || "nothing to add"}`);
      picked.clear();
      if (tab === "saved") renderSaved();
      return r.added;
    } catch (e) { fail(e); }
  }

  async function credits() {
    const lines = [...new Set(info.saved.filter((r) => picked.has(r.path)).map((r) => r.credit))];
    try { await navigator.clipboard.writeText(lines.join("\n")); toast(`Copied ${lines.length} credit${lines.length === 1 ? "" : "s"}`); }
    catch { toast("macOS didn't let DGTLize copy that. The credits are also in each export's credits.txt.", 6000); }
  }

  // -- the right-hand side ---------------------------------------------------------------------------------------------------

  const VAULT = { in: "These are in ClipVault.", busy: "ClipVault is reading the new clips.", closed: "ClipVault is closed. New clips will be there once you open it.", none: "ClipVault isn't on this Mac. Clips are kept in Movies › DGTLize › Footage." };

  function renderSide() {
    setHidden($("ftHow"), !!film || tab === "link");
    setHidden($("ftAbout"), !film);
    setHidden($("ftGo"), !film);
    if (film) {
      setText($("ftName"), film.title);
      setText($("ftBy"), [film.by, film.year].filter(Boolean).join(" · "));
      setText($("ftLic"), film.licence.name);
      const L = film.licence;
      setText($("ftLicNote"), [L.credit ? "Name its maker when you post. The credit is saved with the clip." : "No credit is needed.",
        L.share ? "A video made with it has to be shared under the same licence." : "", film.careful || "",
        film.source === "archive" ? "This is the label its uploader gave it, and public domain can differ by country. Check it before paid work." : ""].filter(Boolean).join(" "));
      setText($("ftDesc"), film.about || ""); setHidden($("ftDesc"), !film.about);
      setHidden($("ftPage"), !film.page); if (film.page) $("ftPage").href = film.page;
      $("ftSave").disabled = !look;
      setText($("ftSave"), look ? `Save ${(b - a).toFixed(1)} s clip` : "Save clip");
      setText($("ftWhy"), look ? `${look.width}×${look.height}, from ${long(look.from + a)}` : "Pick a moment first.");
    }
    renderLine();
    setText($("ftVault"), F().fetches.length || F().vault !== "in" ? VAULT[F().vault] || "" : "");
  }

  function renderLine() {
    const rows = [...F().fetches].reverse();
    setHidden($("ftLineBlock"), !rows.length);
    const key = JSON.stringify(rows.map((f) => [f.id, f.state, f.label, f.progress, f.error]));
    const box = $("ftLine");
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    const act = (label, fn) => { const x = h("button", { class: "link" }, label); x.addEventListener("click", fn); return x; };
    box.replaceChildren(...rows.map((f) => {
      const li = h("li", {}, h("b", {}, f.title || f.name));
      const drop = () => api("DELETE", `/api/footage/line/${f.id}`).catch(fail);
      if (f.state === "running" || f.state === "waiting") {
        const bar = h("div", { class: "job-bar" }, h("span", {})); bar.firstChild.style.width = `${Math.round(f.progress * 100)}%`;
        li.append(bar, h("div", { class: "job-line" }, h("span", {}, f.state === "waiting" ? "Waiting its turn" : f.label), act("Cancel", drop)));
      } else if (f.state === "done") {
        li.append(h("span", { class: "ok" }, f.task === "update" ? "Updated" : "Saved"));
        if (f.file) li.append(h("div", { class: "acts" }, act("Add to montage", () => add([f.file])), act("Show in Finder", () => api("POST", "/api/reveal", { path: f.file }).catch(fail))));
      } else li.append(h("span", { class: "bad" }, f.error || "It didn't work."), h("div", { class: "acts" }, act("Clear", drop)));
      return li;
    }));
  }

  // -- wiring -------------------------------------------------------------------------------------------------------------------

  function bind() {
    let timer = 0;
    const box = $("ftSearch");
    box.addEventListener("input", () => {
      clearTimeout(timer);
      if (isLink(box.value)) { const url = box.value; box.value = ""; return paste(url); }
      timer = setTimeout(() => { here().q = box.value.trim(); search(true); }, 550);
    });
    $("ftPd").addEventListener("click", () => { here().pd = !here().pd; search(true); });
    $("ftMore").addEventListener("click", () => search(false));
    $("ftBack").addEventListener("click", () => { close(); show(); $("ftGrid").scrollTop = here().scroll || 0; });
    $("ftReel").addEventListener("change", (e) => { stop(); reel = Number(e.target.value); moment = null; look = null; renderFilm(); renderSide(); });
    $("ftRetry").addEventListener("click", () => pick(moment));
    $("ftEarlier").addEventListener("click", () => pick(Math.max(0, look.from - look.seconds + 4)));
    $("ftLater").addEventListener("click", () => pick(look.from + look.seconds));
    $("ftPlay").addEventListener("click", () => ($("ftVideo").paused ? play() : stop()));
    for (const ev of ["play", "pause"]) $("ftVideo").addEventListener(ev, playIcon);
    $("ftSave").addEventListener("click", save);
    $("ftLinkForm").addEventListener("submit", (e) => { e.preventDefault(); if ($("ftUrl").value.trim()) lookUp($("ftUrl").value); });
    $("ftUrl").addEventListener("paste", () => setTimeout(() => { if (isLink($("ftUrl").value)) lookUp($("ftUrl").value); }));
    $("ftAdd").addEventListener("click", async () => { if (await add([...picked])) setView("clips"); });
    $("ftCredits").addEventListener("click", credits);
    $("ftFolder").addEventListener("click", () => api("POST", "/api/reveal", { path: info.folder }).catch(fail));
    window.addEventListener("keydown", keys);
    bindTrim(); playIcon();
  }

  /** A YouTube link from anywhere in the window. */
  function paste(url) {
    if (info && info.youtube.state === "off") return toast("This copy of DGTLize can't take YouTube links.");
    go("link"); $("ftUrl").value = url; lookUp(url);
  }

  bind();
  return {
    shown(yes) { on = yes; if (yes) open(); else stop(); },
    render(prev, s) {
      if (!on || !info) return;
      const was = prev && prev.footage, now = s.footage;
      const n = (x) => (x ? x.fetches.filter((f) => f.state === "done").length : 0);
      if (was && n(was) !== n(now)) api("GET", "/api/footage").then((i) => { info = i; renderTabs(); if (tab === "saved" || tab === "link") show(); }).catch(() => {});
      if (JSON.stringify(was) !== JSON.stringify(now)) { arrive(); renderSide(); if (tab === "link" && !film) renderLink(); }
    },
  };
})();
