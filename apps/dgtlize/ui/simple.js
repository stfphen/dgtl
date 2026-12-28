/* The simple screen: what to make from, how many, the videos, and a chat that can do all of it.
   It uses app.js's helpers and its state S; app.js calls Simple.render after every state and
   Simple.shown when the view changes ("" while Advanced is on).

   Buttons that start something say it in the chat, as the line you could have typed. So the chat is
   the whole history, and pressing a button teaches the command. */
"use strict";

window.Simple = (() => {
  let where = "";                       // simple | library | edit, or "" when it isn't showing
  let built = false;
  let kind = "montage";
  let blocked = "";                     // why Make can't be pressed
  let mix = false;                      // every pace, shared out: not a pace of its own, so it lives here
  let sel = null, chosen = false;       // the video in the player, and whether a person put it there
  let want = null;                      // a video asked for before the state that has it arrived
  const picked = new Set();             // numbers ticked for finishing
  const tiles = new Map(), groups = new Map(), thumbs = new Map(), said = new Map();
  let rev = -1, cleared = 0, reading = false;
  let commands = [], sources = null, looks = null;
  let past = -1;

  const NEXT = 3;                       // of a batch still waiting, the ones shown
  const items = () => (S ? S.made.items.filter((x) => x.state !== "cancelled" || x.ready) : []);        // cancelled before it was made: nothing to show
  const item = (n = sel) => items().find((x) => x.n === n) || null;
  const s1 = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const quote = (t) => (/["\\$`!]/.test(t) ? `'${t.replace(/'/g, `'\\''`)}'` : `"${t}"`);         // reads the same here and in a terminal
  const open = (x) => x.state === "waiting" || x.state === "running";
  const isQuick = (x) => x.state === "done" && x.have === "quick";

  // -- the chat ------------------------------------------------------------------------------

  async function say(text) {
    try { await api("POST", "/api/chat", { text }); return true; } catch (e) { fail(e); return false; }
  }

  async function hear() {
    if (reading) return;
    reading = true;
    try {
      while (S.chat.rev !== rev) {
        const d = await api("GET", `/api/chat?after=${S.chat.cleared !== cleared ? 0 : Math.max(0, rev)}`);
        const first = rev < 0;
        if (d.cleared !== cleared) { cleared = d.cleared; said.clear(); $("siLog").replaceChildren(); }
        const log = $("siLog"), low = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
        rev = d.rev;
        for (const m of d.messages) put(m);
        if (low || first || d.messages.some((m) => m.who === "person")) log.scrollTop = log.scrollHeight;
        if (d.rev === S.chat.rev) break;
      }
    } catch (e) { fail(e); }
    reading = false;
    renderChat();
  }

  /** What a command wants the window to open. */
  function act(show) {
    if (show.video) { setView("simple"); choose(show.video, true); }
    else if (show.editor) setView("edit");
    else if (show.view) setMode(show.view);
  }

  function put(m) {
    const old = said.get(m.id), el = h("div", { class: `si-m si-${m.who}` });
    if (m.who === "command") {
      const mine = m.by !== "claude", lines = (m.text || "").split("\n"), most = mine && !/^(edit |shot |undo|redo)/.test(m.line) ? 12 : 1;       // the timeline shows the shots
      if (!mine) el.append(h("code", {}, m.line));
      if (m.state === "running") el.append(h("span", { class: "si-dots", "aria-label": "Working" }, h("i"), h("i"), h("i")));
      else {
        const p = h("p", { class: m.state === "failed" ? "is-bad" : "" }, lines.slice(0, most).join("\n"));
        el.append(p);
        if (lines.length > most) {
          const b = h("button", { class: "link", type: "button" }, `Show ${s1(lines.length - most, "more line")}`);
          b.addEventListener("click", () => { p.textContent = m.text; b.remove(); });
          el.append(b);
        }
      }
    } else el.append(h("p", {}, m.text));
    if (old) old.replaceWith(el); else $("siLog").append(el);
    said.set(m.id, el);
  }

  function renderChat() {
    const c = S.chat, empty = !said.size;
    let dots = $("siThinking");
    if (c.thinking && !dots) {
      dots = h("div", { class: "si-m si-thinking", id: "siThinking" }, h("span", { class: "si-dots", "aria-label": "Claude is working" }, h("i"), h("i"), h("i")));
      $("siLog").append(dots);
    } else if (!c.thinking && dots) dots.remove();
    else if (dots && dots !== $("siLog").lastChild) $("siLog").append(dots);
    if (c.thinking) $("siLog").scrollTop = $("siLog").scrollHeight;
    const typed = $("siText").value.trim();
    setText($("siSend"), c.thinking && !typed ? "Stop" : "Send");
    $("siSend").disabled = !c.thinking && !typed;
    $("siText").placeholder = c.claude ? "Say what to make" : "Type a command";
    setHidden($("siClear"), empty || c.busy);
    setHidden($("siIdeas"), !empty);
    const key = String(c.claude);
    if ($("siIdeas").dataset.key !== key) {
      $("siIdeas").dataset.key = key;
      const ideas = c.claude ? ["Make 5 in each pace from my clips", "Find 10 night clips in ClipVault and add them", "Make a motion video from the newest podcast episode", "Find free old film of city traffic"]
        : ["make 5", "make 9 --pace all", "clips find night", "help"];
      $("siIdeas").replaceChildren(h("p", { class: "muted" }, c.claude ? "Ask for anything DGTLize can do. For example:" : "Claude isn't set up on this Mac, so the chat takes commands. For example:"),
        ...ideas.map((t) => h("button", { class: "si-idea", type: "button", onclick: () => { $("siText").value = t; grow(); $("siText").focus(); renderChat(); hint(); } }, t)));
    }
    hint();
  }

  /** As a command is typed, how it is used. */
  function hint() {
    const t = $("siText").value.trim().replace(/^\//, "").toLowerCase(), w = t.split(/\s+/);
    const c = t && (commands.find((x) => x.name === w.slice(0, 2).join(" ")) || commands.find((x) => x.name === w[0]));
    setText($("siHint"), c ? c.use : S.chat.claude ? "Commands run at once. Type help to see them." : "Type help to see every command.");
    $("siHint").classList.toggle("is-use", !!c);
  }

  function grow() { const t = $("siText"); t.style.height = "auto"; t.style.height = `${Math.min(140, t.scrollHeight + 2)}px`; }

  async function send() {
    const t = $("siText"), text = t.value.trim();
    if (!text) { if (S.chat.thinking) api("POST", "/api/chat/stop", {}).catch(fail); return; }
    t.value = "";
    past = -1;
    grow();
    if (!await say(text) && !t.value) { t.value = text; grow(); }
    renderChat();
  }

  /** The up arrow brings back what was typed before, as a terminal does. */
  function recall(step) {
    const old = Array.from($("siLog").querySelectorAll(".si-person p")).map((p) => p.textContent).reverse();
    const to = clamp(past + step, -1, old.length - 1);
    if (to === past) return;
    past = to;
    $("siText").value = past < 0 ? "" : old[past];
    grow(); renderChat();
  }

  // -- what to make from ------------------------------------------------------------------------

  function renderFrom() {
    const montage = kind === "montage";
    for (const b of $("siKind").children) b.setAttribute("aria-checked", String(b.dataset.kind === kind));
    setHidden($("siMontage"), !montage);
    setHidden($("siMotion"), montage);
    setHidden($("siLooks"), montage);
    setHidden($("siOpts"), !montage);
    const st = S.settings, strip = $("siStrip");
    const now = new Set();
    S.clips.forEach((c, i) => {
      now.add(c.id);
      let t = thumbs.get(c.id);
      if (!t) {
        t = { img: h("img", { alt: "", draggable: "false" }), url: "" };
        t.x = h("button", { class: "si-x", type: "button" }, "×");
        t.x.addEventListener("click", () => command(`clips remove ${S.clips.findIndex((x) => x.id === c.id) + 1}`).then((r) => r && toast("Clip taken off. Type clips undo in the chat to put it back.")));
        t.el = h("li", {}, t.img, t.x);
        thumbs.set(c.id, t);
      }
      const bad = c.status === "error" || c.status === "missing", url = c.status === "ready" ? `/api/clips/${c.id}/frame?t=${(c.start || 0).toFixed(2)}` : "";
      if (url && t.url !== url) { t.url = url; t.img.src = url; }
      setHidden(t.img, !url);
      t.el.classList.toggle("pulse", !url && !bad);
      t.el.classList.toggle("is-bad", bad);
      t.el.title = bad ? `${c.name}: ${c.error}` : c.name;
      t.x.setAttribute("aria-label", `Take off ${c.name}`);
      if (strip.children[i] !== t.el) strip.insertBefore(t.el, strip.children[i] || null);
    });
    for (const [id, t] of thumbs) if (!now.has(id)) { t.el.remove(); thumbs.delete(id); }
    setHidden(strip, !S.clips.length);
    setText($("siClipCount"), S.clips.length ? s1(S.clips.length, "clip") : "No clips yet");

    const a = S.audio;
    setText($("siSong"), !a ? "Add a song" : a.status === "ready" ? `${a.name.replace(/\.[^.]+$/, "")} · ${Math.round(a.bpm)} BPM` : a.status === "error" ? `${a.name}: can't be used` : `${a.name}: finding the beat`);
    setHidden($("siSongOff"), !a);

    if (document.activeElement !== $("siCount")) $("siCount").value = st.count;
    choices($("siPace"), [...S.paces.map((p) => [p.key, p.name]), ["all", "Mix"]], mix ? "all" : st.pace, (v) => { mix = v === "all"; if (mix) draw(); else setting({ pace: v }); });
    choices($("siLength"), S.lengths.map((n) => [String(n), `${n}s`]), String(st.length), (v) => setting({ length: Number(v) }));
    for (const b of $("siQuality").children) b.setAttribute("aria-checked", String(b.dataset.quality === st.quality));

    let why = "", go;
    if (montage) {
      const good = S.clips.filter((c) => c.status !== "error" && c.status !== "missing").length;
      why = good < 2 && !a ? "Add at least two clips and a song." : good < 2 ? "Add at least two clips." : !a ? "Add a song." : a.status === "error" ? a.error : mix && st.count < S.paces.length ? `Mix needs at least ${S.paces.length} videos.` : "";
      go = `Make ${s1(st.count, "video")}`;
    } else {
      const src = $("siSource").value;
      why = src === "script" ? ($("siScript").value.trim() ? "" : "Write what the video says.") : src ? "" : sources ? "Choose what to make it from." : "Looking in the Journal…";
      go = "Make video";
    }
    setText($("siGo"), go);
    $("siGo").disabled = !!why;
    blocked = why;
  }

  function choices(box, list, now, pickOne) {
    const key = list.map((x) => x.join("=")).join("|");
    if (box.dataset.key !== key) {
      box.dataset.key = key;
      box.replaceChildren(...list.map(([v, name]) => h("button", { role: "radio", type: "button", "data-value": v, onclick: () => pickOne(v) }, name)));
    }
    for (const b of box.children) b.setAttribute("aria-checked", String(b.dataset.value === now));
  }

  function count(v) {
    const n = clamp(Math.round(Number(v)) || 1, 1, 100);
    $("siCount").value = n;
    if (n !== S.settings.count) setting({ count: n });
  }

  /** What a motion video can be made from and in. Asked for each time, so a new episode or a kit made since is there; what was chosen stays. */
  async function loadMotion() {
    try {
      const [a, cat] = await Promise.all([api("GET", "/api/motion/sources"), fetch("motion/catalogue.json").then((r) => r.json())]);
      const options = (el, ...rows) => { const was = el.value; el.replaceChildren(...rows); if ([...el.options].some((o) => o.value === was)) el.value = was; };
      sources = a.sources; looks = cat.looks;
      const group = (k, label) => { const rows = sources.filter((x) => x.kind === k); return rows.length ? [h("optgroup", { label }, ...rows.map((x) => h("option", { value: `${k}:${x.ref}` }, x.title)))] : []; };
      options($("siSource"), h("option", { value: "" }, "Choose a podcast or article"), h("option", { value: "script" }, "A script of my own"), ...group("podcast", "Podcast episodes"), ...group("article", "Journal articles"));
      const fill = (el, what, set) => options(el, ...Object.entries(set).map(([k, v]) => h("option", { value: k, title: v.what }, `${what}: ${v.name}`)));
      fill($("siCaptions"), "Captions", looks.captions); fill($("siMoves"), "Movement", looks.motion);
      options($("siKit"), ...a.kits.map((k) => h("option", { value: k.id }, `Brand: ${k.name}`)));     // the app's own is first
      setHidden($("siKit"), a.kits.length < 2);
    } catch (e) { fail(e); }
    if (S) draw();
  }

  function draw() { renderFrom(); renderQueue(); renderVideos(); }

  function make() {
    const st = S.settings;
    if (kind === "montage") return say(`make ${st.count} --pace ${mix ? "all" : st.pace} --length ${st.length} --${st.quality}`);
    const src = $("siSource").value, text = $("siScript").value.trim(), brand = $("siKit").selectedIndex > 0 ? ` --kit ${$("siKit").value}` : "";
    return say(`motion make ${src === "script" ? `--script ${quote(text)}` : src}${brand} --captions ${$("siCaptions").value} --motion ${$("siMoves").value}`);
  }

  /** A command whose result shows on the screen by itself, so it isn't worth a line in the chat. */
  async function command(line) {
    try { const r = await api("POST", "/api/command", { line }); if (!r.ok) toast(r.text); return r.ok ? r : null; } catch (e) { fail(e); return null; }
  }

  async function songMenu(on = $("siSongPop").hidden) {
    setHidden($("siSongPop"), !on);
    $("siSong").setAttribute("aria-expanded", String(on));
    if (!on) return;
    setText($("siForgeNote"), "Looking for Sample Forge loops…");
    try {
      const r = await api("GET", "/api/sampleforge"), rows = r.exports || [];
      setText($("siForgeNote"), rows.length ? "Or a loop from Sample Forge" : "Loops you export from Sample Forge show up here.");
      $("siForge").replaceChildren(...rows.map((x) => h("button", { class: "forge-item", type: "button", onclick: () => { songMenu(false); api("POST", "/api/sampleforge/use", { file: x.file }).catch(fail); } },
        h("span", { class: "forge-name" }, x.name), h("span", { class: "forge-facts muted" }, [x.tempo ? `${Math.round(x.tempo)} BPM` : "", x.mood].filter(Boolean).join(" · ")))));
    } catch (e) { setText($("siForgeNote"), e.message); }
  }

  // -- the videos ----------------------------------------------------------------------------------

  function renderQueue() {
    const m = S.made, n = m.running + m.waiting, mine = S.job && S.job.state === "running" && !m.running;
    const left = m.left ? `, about ${m.left < 60 ? "a minute" : s1(Math.round(m.left / 60), "minute")} left` : "";
    const held = m.items.find((x) => x.state === "waiting" && x.label);
    setText($("siQueue"), m.paused ? `Paused, ${m.waiting} waiting` : m.running ? `Making ${m.running}${m.waiting ? `, ${m.waiting} waiting` : ""}${left}` : n && mine ? "Waiting for a render in Advanced to end" : n && held ? held.label : blocked);
    setHidden($("siPause"), !n && !m.paused);
    setText($("siPause"), m.paused ? "Resume" : "Pause");
    setHidden($("siCancelAll"), n < 2);
  }

  function status(x) {
    return x.state === "running" ? `${Math.round(x.progress * 100)}%` : x.state === "waiting" ? "Waiting" : x.state === "failed" ? "Failed" : x.state === "cancelled" ? "Cancelled" : x.gone ? "File moved" : x.have === "quick" ? "Quick look" : "Full size";
  }

  function renderVideos() {
    const list = items();
    setHidden($("siVideos"), !list.length);
    setHidden($("siEmpty"), !!list.length);
    if (!list.length) {
      setText($("siEmptyHead"), kind === "motion" ? "Make a motion graphics video" : S.clips.length ? "Ready when you are" : "Drop clips and a song here");
      setText($("siEmptyText"), kind === "motion" ? "Choose an episode, an article or your own script above, then press Make. Claude writes the storyboard and DGTLize draws it."
        : "Then press Make, or tell the chat what you want. DGTLize cuts the videos to the beat, and you keep the ones you like.");
      return;
    }
    // newest batch first, each batch in its own order, so nothing moves while it is being made
    const by = new Map();
    for (const x of list) { if (!by.has(x.group)) by.set(x.group, []); by.get(x.group).unshift(x); }
    const now = new Set();
    let gi = 0;
    for (const [id, rows] of by) {
      let g = groups.get(id);
      if (!g) { if (groups.size) $("siGroups").scrollTop = 0; g = { name: h("h3"), more: h("p", { class: "muted si-more" }), list: h("ul", { class: "si-grid" }) }; g.el = h("section", {}, g.name, g.list, g.more); groups.set(id, g); }
      setText(g.name, rows[0].batch || "");
      g.name.title = rows[0].batch || "";
      g.el.classList.toggle("is-one", rows.length === 1);
      if ($("siGroups").children[gi] !== g.el) $("siGroups").insertBefore(g.el, $("siGroups").children[gi] || null);
      gi += 1;
      let next = 0;
      const seen = rows.filter((x) => x.state !== "waiting" || x.ready || next++ < NEXT);
      setHidden(g.more, next <= NEXT);
      setText(g.more, `and ${next - NEXT} more waiting`);
      seen.forEach((x, i) => { now.add(x.n); const t = tile(x); if (g.list.children[i] !== t.el) g.list.insertBefore(t.el, g.list.children[i] || null); });
    }
    for (const [id, g] of groups) if (!by.has(id)) { g.el.remove(); groups.delete(id); }
    for (const [n, t] of tiles) if (!now.has(n)) { t.el.remove(); tiles.delete(n); picked.delete(n); }

    const quick = list.filter(isQuick);
    for (const n of picked) if (!quick.some((x) => x.n === n)) picked.delete(n);
    setText($("siMade"), `${list.filter((x) => x.state === "done").length} made`);
    setHidden($("siFinish"), !quick.length);
    setText($("siFinish"), picked.size ? `Finish ${picked.size} picked` : quick.length === 1 ? "Finish 1 quick look" : `Finish all ${quick.length} quick looks`);

    if (want && item(want)) { sel = want; want = null; }
    if (!item() || (!chosen && !item().ready)) { const first = list.filter((x) => x.ready).pop() || list[list.length - 1]; const latest = list.find((x) => x.ready); sel = (latest || first).n; }
    renderPlayer();
    for (const [n, t] of tiles) { const on = n === sel; t.open.classList.toggle("is-on", on); if (on) t.open.setAttribute("aria-current", "true"); else t.open.removeAttribute("aria-current"); }
  }

  function tile(x) {
    let t = tiles.get(x.n);
    if (!t) {
      t = { img: h("img", { alt: "", draggable: "false" }), num: h("span", { class: "si-n" }, String(x.n)), st: h("span", { class: "si-st" }), bar: h("span", { class: "si-bar" }, h("i")), url: "" };
      t.open = h("button", { class: "si-open", type: "button", onclick: () => choose(x.n, true) }, t.img, t.num, t.st, t.bar);
      t.box = h("input", { type: "checkbox", "aria-label": `Pick video ${x.n} to finish` });
      t.box.addEventListener("change", () => pickVideo(x.n, t.box.checked));
      t.pick = h("label", { class: "si-pick", title: "Pick it to finish at full size (P)" }, t.box);
      t.el = h("li", {}, t.open, t.pick);
      tiles.set(x.n, t);
    }
    const url = x.ready ? `/api/made/${x.n}/still?s=${x.stamp}` : "";
    if (url && t.url !== url) { t.url = url; t.img.src = url; }
    setHidden(t.img, !url);
    const st = status(x);
    setText(t.st, st);
    t.open.setAttribute("aria-label", `Video ${x.n}, ${x.name}, ${st}`);
    t.open.classList.toggle("is-bad", x.state === "failed");
    t.open.classList.toggle("is-full", x.state === "done" && x.have === "full");
    setHidden(t.bar, x.state !== "running");
    t.bar.firstChild.style.width = `${Math.round(x.progress * 100)}%`;
    setHidden(t.pick, !isQuick(x));
    t.box.checked = picked.has(x.n);
    return t;
  }

  function pickVideo(n, on) { if (on) picked.add(n); else picked.delete(n); renderVideos(); }

  function choose(n, play) {
    chosen = true;
    if (!item(n)) { want = n; return; }
    sel = n;
    renderVideos();
    const t = tiles.get(n);
    if (t) t.open.scrollIntoView({ block: "nearest" });
    if (play && item().ready) $("siVideo").play().catch(() => {});
  }

  function renderPlayer() {
    const x = item(), v = $("siVideo");
    if (!x) return;
    const url = x.ready ? `/api/made/${x.n}/video?s=${x.stamp}` : "";
    if ((v.dataset.url || "") !== url) {
      const going = url && !v.paused && v.dataset.n === String(x.n), t = v.currentTime;
      v.dataset.url = url; v.dataset.n = x.n;
      if (url) { v.poster = `/api/made/${x.n}/still?s=${x.stamp}`; v.src = url; if (going) { v.currentTime = t; v.play().catch(() => {}); } } else { v.pause(); v.removeAttribute("src"); v.load(); }
    }
    setHidden(v, !url);
    setHidden($("siWait"), !!url);
    $("siFill").style.width = `${Math.round(x.progress * 100)}%`;
    setText($("siWaitText"), x.error || (x.state === "waiting" ? x.label || "Waiting its turn" : x.state === "running" ? `${x.label} · ${Math.round(x.progress * 100)}%` : x.gone ? "The file has been moved or deleted." : "Cancelled."));
    setHidden($("siWait").firstChild, x.state !== "running");
    setText($("siName"), `${x.n}. ${x.name}`);
    const len = x.seconds || x.length;
    setText($("siFacts"), [x.kind === "motion" ? "Motion graphics" : x.kind === "transition" ? "Transition" : x.kind === "edit" ? "Edit" : "", len ? `${Math.round(len)} s` : "", x.cuts ? s1(x.cuts, "shot") : "",
      x.state === "running" && url ? `full size ${Math.round(x.progress * 100)}%` : status(x).toLowerCase()].filter(Boolean).join(" · "));
    const does = [];
    if (isQuick(x)) does.push(["Finish full size", () => say(`finish ${x.n}`)]);
    if (x.state === "done" && x.have === "full" && !x.gone) does.push(["Show in Finder", () => command(`folder ${x.n}`)]);
    if (x.kind === "montage" && x.have) does.push(["Edit", () => say(`edit ${x.n}`)]);
    if (x.kind === "edit" && x.of) does.push(["Edit", () => window.Edit.open({ id: x.of })]);
    if (x.kind === "motion" && x.of && !open(x)) does.push(["Open in Motion", () => { setView("motion"); window.Motion.open(x.of); }]);
    if (open(x)) does.push(["Cancel", () => say(`cancel ${x.n}`)]);
    if (x.state === "failed" || x.state === "cancelled") does.push(["Try again", () => say(`retry ${x.n}`)]);
    const key = `${x.n}:${does.map((d) => d[0]).join()}`;
    if ($("siDo").dataset.key !== key) { $("siDo").dataset.key = key; $("siDo").replaceChildren(...does.map(([name, fn]) => h("button", { class: "btn btn-small", type: "button", onclick: fn }, name))); }
  }

  /** In the order they are on the screen. */
  function step(d) {
    const all = Array.from($("siGroups").querySelectorAll(".si-open")), i = all.findIndex((b) => b.classList.contains("is-on")), to = all[clamp(i + d, 0, all.length - 1)];
    if (!to || i === clamp(i + d, 0, all.length - 1)) return;
    const typing = $("siGroups").contains(document.activeElement);
    to.click();
    if (typing) to.focus();
  }

  function keys(e) {
    if (!where) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); $("siText").focus(); return; }
    if (e.key === "Escape" && !$("siSongPop").hidden) { songMenu(false); $("siSong").focus(); return; }
    if (where !== "simple" || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|SELECT|TEXTAREA|VIDEO)$/.test(e.target.tagName) || onButton(e) && !e.target.classList.contains("si-open")) return;
    const x = item();
    if (e.key === " " && x && x.ready) { const v = $("siVideo"); if (v.paused) v.play().catch(() => {}); else v.pause(); }
    else if (e.key === "ArrowRight" || e.key === "ArrowDown") step(1);
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") step(-1);
    else if (e.key.toLowerCase() === "p" && x && isQuick(x)) pickVideo(x.n, !picked.has(x.n));
    else return;
    e.preventDefault();
  }

  // -- wiring --------------------------------------------------------------------------------------

  function build() {
    built = true;
    for (const b of $("siKind").children) b.addEventListener("click", () => { kind = b.dataset.kind; if (kind === "motion") loadMotion(); draw(); });
    for (const b of $("siQuality").children) b.addEventListener("click", () => setting({ quality: b.dataset.quality }));
    $("siLess").addEventListener("click", () => count(S.settings.count - 1));
    $("siMore").addEventListener("click", () => count(S.settings.count + 1));
    $("siCount").addEventListener("change", (e) => count(e.target.value));
    $("siCount").addEventListener("focus", (e) => e.target.select());
    $("siSource").addEventListener("change", () => { setHidden($("siScript"), $("siSource").value !== "script"); draw(); });
    $("siScript").addEventListener("input", draw);
    $("siGo").addEventListener("click", make);
    $("siSong").addEventListener("click", () => songMenu());
    $("siSongOff").addEventListener("click", () => { songMenu(false); api("DELETE", "/api/audio").catch(fail); });
    $("siSongPop").querySelector("[data-pick]").addEventListener("click", () => songMenu(false));
    document.addEventListener("pointerdown", (e) => { if (!$("siSongPop").hidden && !$("siSong").parentElement.contains(e.target)) songMenu(false); });
    $("siPause").addEventListener("click", () => say(S.made.paused ? "queue resume" : "queue pause"));
    $("siCancelAll").addEventListener("click", () => say("cancel all"));
    $("siFinish").addEventListener("click", () => { const ns = [...picked].sort((a, b) => a - b); picked.clear(); say(`finish ${ns.length ? ns.join(" ") : "all"}`); });
    $("siBack").addEventListener("click", () => setView("simple"));
    $("siTools").addEventListener("click", () => { const v = where; setAdvanced(true); setting({ advanced: true }); setView(v); });
    $("siExport").addEventListener("click", async () => { if (await say("export")) { chosen = false; setView("simple"); } });
    $("siSay").addEventListener("submit", (e) => { e.preventDefault(); send(); });
    $("siClear").addEventListener("click", () => api("POST", "/api/chat/clear", {}).catch(fail));
    const t = $("siText");
    t.addEventListener("input", () => { past = -1; grow(); renderChat(); });
    t.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
      else if (e.key === "ArrowUp" && (!t.value || past >= 0)) { e.preventDefault(); recall(1); }
      else if (e.key === "ArrowDown" && past >= 0) { e.preventDefault(); recall(-1); }
      else if (e.key === "Escape") t.blur();
    });
    window.addEventListener("keydown", keys);
    api("POST", "/api/command", { line: "help" }).then((r) => { commands = r.data.commands; hint(); }).catch(fail);
  }

  return {
    render(prev, s) {
      if (prev && s.show.seq > prev.show.seq) act(s.show);         // first, because it may bring this screen back
      if (!where) return;
      if (prev && prev.settings.pace !== s.settings.pace) mix = false;
      if (where === "simple") draw();
      setText($("siSheetName"), where === "edit" && s.edit ? s.edit.name : "");
      $("siExport").disabled = !s.edit || Object.keys(s.edit.pending || {}).length > 0;
      if (s.chat.rev !== rev || s.chat.cleared !== cleared) hear(); else renderChat();
    },
    shown(v) {
      where = v;
      if (!v) { $("siVideo").pause(); return; }
      if (!built) build();
      setHidden($("siHome"), v !== "simple");
      setHidden($("siSheet"), v === "simple");
      setHidden($("siExport"), v !== "edit");
      setHidden($("siTools"), v !== "edit");
      if (v !== "simple") $("siVideo").pause();
      if (S) this.render(S, S);
    },
  };
})();
