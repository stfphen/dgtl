// Culture Engine Capture — the popup: see what was captured, fix it, send it.
//
// Opens on the tab's page as read by content/extract.js, or on what the
// right-click menu or the section picker captured. Every field can be edited
// before sending; the service worker does the sending (background.js).

import { parsePairing } from "../lib/pairing.js";
import { getSettings, recentSends, saveSettings } from "../lib/settings.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

const KIND = { article: "article", post: "post", thread: "thread", video: "video", image: "image", selection: "selection", section: "section", page: "page", link: "link" };
const NETWORK = { reddit: "Reddit", x: "X", instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", linkedin: "LinkedIn", threads: "Threads", bluesky: "Bluesky", facebook: "Facebook", mastodon: "Mastodon" };

const state = {
  tab: null,
  settings: null,
  desks: [],
  captures: {}, // mode -> capture
  drafts: {}, // mode -> { title, site, text, image, comments }
  mode: "page",
  shown: null, // the mode whose draft the form holds right now
  categories: new Set(),
  testCopy: false, // paired with a copy that keeps its own data (npm run dev), not the app
  sending: false
};

const ask = (type, extra = {}) => chrome.runtime.sendMessage({ type, ...extra });
const cap = (word) => word.charAt(0).toUpperCase() + word.slice(1);

function notice(tone, html) {
  const el = $("notice");
  el.hidden = !html;
  el.dataset.tone = tone || "info";
  el.innerHTML = html || "";
}

const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function status(state_, text) {
  $("dot").dataset.state = state_;
  $("status").textContent = text;
}

// ---------------------------------------------------------------------------
// Connection and desks
// ---------------------------------------------------------------------------

async function connect() {
  status("wait", "Connecting…");
  const answer = await ask("ce:desks");
  if (!answer?.ok) {
    state.desks = [];
    state.testCopy = false;
    $("pair").hidden = !["unpaired", "wrong_copy"].includes(answer?.code);
    if (answer?.code === "unpaired") status("off", "Not paired");
    else if (answer?.code === "wrong_copy") status("off", `Paired copy not running (port ${state.settings.port})`);
    else if (answer?.code === "offline") status("off", `App not open (port ${state.settings.port})`);
    else status("off", "Not connected");
    if (answer?.code !== "unpaired") notice("error", `${escape(answer?.error || "Could not reach the app.")} <a href="#" id="retry">Try again</a>`);
    $("retry")?.addEventListener("click", (e) => {
      e.preventDefault();
      notice();
      connect();
    });
    renderSend();
    return;
  }
  $("pair").hidden = true;
  state.desks = answer.desks || [];
  state.testCopy = answer.testCopy === true;
  const count = state.desks.length ? `${state.desks.length} desk${state.desks.length === 1 ? "" : "s"}` : "no desk is on";
  status(state.testCopy ? "test" : "on", state.testCopy ? `Test copy · ${count}` : `Connected · ${count}`);
  if (state.testCopy) {
    notice("warning", `Paired with a test copy on port ${escape(state.settings.port)}. What you send goes to its own database and won't show in the Culture Engine app. <a href="#" id="repair">Pair with the app</a>`);
    $("repair")?.addEventListener("click", (e) => {
      e.preventDefault();
      $("pair").hidden = false;
      $("pairCode").focus();
    });
  } else if (!state.desks.length) notice("warning", "No desk is switched on. Switch one on in Culture Engine > Settings.");
  const select = $("desk");
  select.replaceChildren(...state.desks.map((d) => new Option(d.name, d.id)));
  if (state.desks.some((d) => d.id === state.settings.deskId)) select.value = state.settings.deskId;
  renderCategories();
  renderSend();
}

function renderCategories() {
  const desk = state.desks.find((d) => d.id === $("desk").value);
  const list = desk?.categories || [];
  state.categories = new Set([...state.categories].filter((c) => list.includes(c)));
  $("categoriesRow").hidden = !list.length;
  $("categories").replaceChildren(
    ...list.map((key) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = key.replace(/_/g, " ");
      button.setAttribute("aria-pressed", String(state.categories.has(key)));
      button.addEventListener("click", () => {
        state.categories.has(key) ? state.categories.delete(key) : state.categories.add(key);
        button.setAttribute("aria-pressed", String(state.categories.has(key)));
      });
      return button;
    })
  );
}

function renderSend() {
  const capture = state.captures[state.mode];
  $("sendPanel").hidden = !capture;
  const ready = Boolean(state.desks.length && capture && /^https?:/.test(capture.url || ""));
  $("send").disabled = !ready || state.sending;
}

// ---------------------------------------------------------------------------
// The capture
// ---------------------------------------------------------------------------

function kindLabel(capture) {
  const network = NETWORK[capture.platform];
  const kind = KIND[capture.kind] || "page";
  if (capture.picked && capture.picked !== "Section") return capture.picked;
  return network && !["selection", "section", "image", "link"].includes(kind) ? `${network} ${kind}` : cap(kind);
}

function fromLine(capture) {
  const parts = [capture.site || hostOf(capture.url)];
  if (capture.published_at) parts.push(new Date(capture.published_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }));
  const s = capture.stats || {};
  if (s.score != null) parts.push(`${compact(s.score)} upvotes`);
  if (s.likes != null) parts.push(`${compact(s.likes)} likes`);
  if (s.views != null) parts.push(`${compact(s.views)} views`);
  if (s.comments != null) parts.push(`${compact(s.comments)} comments`);
  return parts.filter(Boolean).join(" · ");
}

const compact = (n) => (typeof n === "number" ? new Intl.NumberFormat(undefined, { notation: "compact" }).format(n) : String(n));

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

// Keeps what the person typed when they switch between Page, Selection and the
// rest. Only the draft the form is showing: before anything is shown the form is
// empty, and saving it then would blank the capture.
function saveDraft() {
  if (!state.shown || !state.drafts[state.shown]) return;
  state.drafts[state.shown] = { ...state.drafts[state.shown], title: $("title").value, site: $("site").value, text: $("text").value, comments: $("comments").checked };
}

function show(mode) {
  saveDraft();
  state.mode = mode;
  const capture = state.captures[mode];
  for (const tab of document.querySelectorAll(".ce-modes [data-mode]")) tab.setAttribute("aria-selected", String(tab.dataset.mode === mode));
  $("capture").hidden = !capture;
  if (!capture) {
    state.shown = null;
    return renderSend();
  }
  const draft = (state.drafts[mode] ||= { title: capture.title, site: capture.site, text: capture.text, image: capture.image || "", comments: false });
  state.shown = mode;
  $("kind").textContent = kindLabel(capture);
  $("from").textContent = fromLine(capture);
  $("title").value = draft.title || "";
  $("site").value = draft.site || "";
  $("text").value = draft.text || "";
  $("commentsRow").hidden = !capture.comments?.length;
  $("comments").checked = Boolean(draft.comments);
  renderImages(capture, draft);
  $("notes").replaceChildren(...(capture.notes || []).map((note) => Object.assign(document.createElement("li"), { textContent: note })));
  countWords();
  renderSend();
}

function renderImages(capture, draft) {
  const list = capture.images || [];
  $("imagesRow").hidden = !list.length;
  const choose = (url) => {
    draft.image = url;
    for (const b of $("images").children) b.setAttribute("aria-checked", String(b.dataset.url === url));
  };
  const buttons = list.slice(0, 7).map((image) => {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("role", "radio");
    button.dataset.url = image.url;
    button.title = image.alt || image.url;
    const img = document.createElement("img");
    img.src = image.url;
    img.alt = image.alt || "";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => {
      button.classList.add("is-broken");
      button.textContent = "No preview";
    });
    button.append(img);
    button.addEventListener("click", () => choose(image.url));
    return button;
  });
  const none = document.createElement("button");
  none.type = "button";
  none.setAttribute("role", "radio");
  none.dataset.url = "";
  none.textContent = "None";
  none.addEventListener("click", () => choose(""));
  $("images").replaceChildren(...buttons, none);
  choose(draft.image ?? "");
}

function countWords() {
  const words = $("text").value.trim().split(/\s+/).filter(Boolean).length;
  $("count").textContent = words ? `(${words} words)` : "";
}

function withSelection(page) {
  if (!page?.selection?.text) return null;
  return {
    ...page,
    kind: "selection",
    text: page.selection.text,
    images: [...page.selection.images, ...page.images].filter((image, i, all) => all.findIndex((x) => x.url === image.url) === i),
    image: page.selection.images[0]?.url || page.image,
    notes: ["The highlighted words are the text; the page is the link."]
  };
}

function setCaptures({ page, picked, pickedMode }) {
  if (page) {
    state.captures.page = page;
    const selection = withSelection(page);
    if (selection) state.captures.selection = selection;
    $("modeSelection").hidden = !selection;
  }
  if (picked) {
    const slot = pickedMode === "image" ? "image" : "section";
    state.captures[slot] = picked;
    const button = slot === "image" ? $("modeImage") : $("modeSection");
    button.hidden = false;
    button.textContent = slot === "image" ? "Image" : pickedMode === "link" ? "Link" : picked.picked || "Section";
  }
}

async function readPage() {
  const answer = await ask("ce:read", { tabId: state.tab.id, mode: "page" });
  if (answer?.ok) return answer.capture;
  // Chrome's own pages cannot be read; a public page that refused can still go as a link.
  if (/^https?:/.test(state.tab.url || "")) {
    return { ok: true, kind: "link", platform: "web", url: state.tab.url, title: state.tab.title || "", text: "", site: hostOf(state.tab.url), images: [], comments: [], notes: [`${answer?.error || "The page could not be read."} It can still go as a link: the app reads its title and description.`] };
  }
  notice("info", escape(answer?.error || "This page can't be captured."));
  return null;
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

function payload() {
  saveDraft();
  const capture = state.captures[state.mode];
  const draft = state.drafts[state.mode];
  let text = draft.text.trim();
  if (draft.comments && capture.comments?.length) text = [text, ...capture.comments.map((c) => `${c.author}: ${c.text}`)].filter(Boolean).join("\n\n");
  return {
    tenantId: $("desk").value,
    url: capture.url,
    kind: state.mode === "selection" ? "selection" : capture.kind,
    platform: capture.platform,
    title: draft.title.trim(),
    text,
    author: capture.author || "",
    site: draft.site.trim(),
    published_at: capture.published_at || null,
    image: draft.image || "",
    category_tags: [...state.categories],
    generate: $("generate").checked
  };
}

function sendingView(on, title) {
  state.sending = on;
  $("send").innerHTML = on ? '<span class="ce-spin" aria-hidden="true"></span> Sending…' : "Send to Culture Engine";
  if (on) notice("info", `Sending <strong>${escape(title || "the capture")}</strong>. With Claude on, scoring and packaging take a minute; you can close this.`);
  renderSend();
}

function resultView(last) {
  if (!last) return;
  if (last.state === "sending") return sendingView(true, last.title);
  sendingView(false);
  if (last.state === "done") {
    const desk = `<a href="http://127.0.0.1:${state.settings.port}/" target="_blank" rel="noreferrer">Open the desk</a>`;
    const where = state.testCopy ? ` It went to the test copy on port ${escape(state.settings.port)}, not the Culture Engine app.` : "";
    notice(state.testCopy ? "warning" : last.said.tone, `${escape(last.said.text)}${where} ${desk}`);
  } else if (last.state === "error") {
    notice("error", escape(last.error));
    if (last.code === "unpaired" || last.code === "wrong_copy") $("pair").hidden = false;
  }
}

async function send() {
  const body = payload();
  sendingView(true, body.title);
  await saveSettings({ deskId: body.tenantId, generate: body.generate });
  const answer = await ask("ce:send", { tabId: state.tab.id, payload: body });
  resultView(answer?.ok ? { state: "done", said: answer.said } : { state: "error", error: answer?.error || "The send failed.", code: answer?.code });
  renderRecent();
}

async function renderRecent() {
  const list = await recentSends();
  $("recentPanel").hidden = !list.length;
  $("recent").replaceChildren(
    ...list.map((entry) => {
      const li = document.createElement("li");
      li.dataset.tone = entry.tone;
      const link = Object.assign(document.createElement("a"), { href: entry.url, target: "_blank", rel: "noreferrer", textContent: entry.title || entry.url });
      const said = Object.assign(document.createElement("span"), { textContent: `${entry.desk} · ${entry.text}` });
      li.append(link, said);
      return li;
    })
  );
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

async function start() {
  if (params.get("tab")) document.body.classList.add("is-window");
  state.settings = await getSettings();
  $("generate").checked = state.settings.generate !== false;
  state.tab = params.get("tab") ? await chrome.tabs.get(Number(params.get("tab"))) : (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  renderRecent();

  const connecting = connect();
  const held = await ask("ce:pending", { tabId: state.tab.id });
  const pending = held?.pending;
  if (held?.last && Date.now() - held.last.at < 10 * 60_000 && (!pending || held.last.state === "sending")) resultView(held.last);

  if (pending?.mode === "page" || pending?.mode === "selection") {
    setCaptures({ page: pending.capture });
    show(pending.mode === "selection" && state.captures.selection ? "selection" : "page");
  } else {
    if (pending) {
      setCaptures({ picked: pending.capture, pickedMode: pending.mode });
      show(pending.mode === "image" ? "image" : "section");
    }
    const page = await readPage();
    setCaptures({ page });
    if (!pending) show("page");
  }
  await connecting;
  renderSend();
}

$("desk").addEventListener("change", () => {
  renderCategories();
  saveSettings({ deskId: $("desk").value });
});
$("text").addEventListener("input", countWords);
$("send").addEventListener("click", send);
$("settings").addEventListener("click", () => chrome.runtime.openOptionsPage());
for (const tab of document.querySelectorAll(".ce-modes [data-mode]")) tab.addEventListener("click", () => show(tab.dataset.mode));
$("pick").addEventListener("click", async () => {
  const answer = await ask("ce:pick", { tabId: state.tab.id });
  if (!answer?.ok) return notice("error", escape(answer?.error || "The picker could not start on this page."));
  if (params.get("tab")) await chrome.windows.update(state.tab.windowId, { focused: true });
  window.close();
});
$("pairForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const pairing = parsePairing($("pairCode").value);
  if (!pairing) return notice("error", "That isn't a pairing code. Copy it from Culture Engine > Settings > Browser extension.");
  state.settings = await saveSettings({ token: pairing.token, ...(pairing.port ? { port: pairing.port } : {}) });
  notice();
  $("pairCode").value = "";
  await connect();
  if (state.desks.length && !state.testCopy) notice("success", "Paired. Pick a desk and send.");
});
chrome.storage.session.onChanged?.addListener((changes) => {
  const change = changes[`last:${state.tab?.id}`];
  if (change?.newValue && !state.sending) resultView(change.newValue);
});

start().catch((error) => notice("error", escape(error?.message || error)));
