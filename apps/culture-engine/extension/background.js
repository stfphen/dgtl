// Culture Engine Capture — the service worker.
//
//   right-click menu   send this page / the selection / an image / a link, or
//                      pick a section; the capture opens in the popup to check
//   Alt+Shift+S        pick a section of the page
//   messages           the popup asks it to read the tab, start the picker,
//                      list the desks and send; the picker hands back its pick
//
// Every call to the app goes from here (lib/api.js). A send keeps going if the
// popup closes; its outcome waits in session storage for the popup to show,
// and the toolbar badge says how it went.

import { CaptureError, call, reply } from "./lib/api.js";
import { getSettings, rememberSend, saveSettings } from "./lib/settings.js";
import { readError, readTab, startPicker, unreadable } from "./lib/tab.js";
import { pickerPalette, resolveTokens } from "./lib/tokens.js";

const MENUS = [
  { id: "ce-page", title: "Send this page to Culture Engine", contexts: ["page"] },
  { id: "ce-selection", title: "Send selection to Culture Engine", contexts: ["selection"] },
  { id: "ce-image", title: "Send image to Culture Engine", contexts: ["image"] },
  { id: "ce-link", title: "Send link to Culture Engine", contexts: ["link"] },
  { id: "ce-section", title: "Pick a section to capture…", contexts: ["page", "selection", "image", "link"] }
];
const MODES = { "ce-page": "page", "ce-selection": "selection", "ce-image": "image", "ce-link": "link" };

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.contextMenus.removeAll();
  for (const menu of MENUS) chrome.contextMenus.create(menu);
  const { token } = await getSettings();
  if (!token) chrome.runtime.openOptionsPage();
});

// ---------------------------------------------------------------------------
// Brand values for the places a stylesheet cannot reach
// ---------------------------------------------------------------------------

let tokensPromise = null;
const fileText = async (path) => (await fetch(chrome.runtime.getURL(path))).text();
const tokens = () => (tokensPromise ||= fileText("styles/dgtl-tokens.css").then(resolveTokens));

async function badge(tabId, text, token) {
  const color = (await tokens())[token];
  await chrome.action.setBadgeText({ tabId, text }).catch(() => {});
  if (color) await chrome.action.setBadgeBackgroundColor({ tabId, color }).catch(() => {});
  if (color && chrome.action.setBadgeTextColor) await chrome.action.setBadgeTextColor({ tabId, color: (await tokens())["--bg"] || color }).catch(() => {});
}

// ---------------------------------------------------------------------------
// Captures waiting for the popup
// ---------------------------------------------------------------------------

const pendingKey = (tabId) => `pending:${tabId}`;
const lastKey = (tabId) => `last:${tabId}`;

async function hold(tabId, capture, mode) {
  await chrome.storage.session.set({ [pendingKey(tabId)]: { capture, mode, at: Date.now() } });
  await badge(tabId, "1", "--gold");
  await showPopup(tabId);
}

/** The popup, or a small window holding it when Chrome will not open the popup from here. */
async function showPopup(tabId) {
  try {
    await chrome.action.openPopup();
  } catch {
    await chrome.windows.create({ url: chrome.runtime.getURL(`popup/popup.html?tab=${tabId}`), type: "popup", width: 440, height: 720 });
  }
}

async function pick(tabId) {
  const [css, all] = await Promise.all([fileText("content/picker.css"), tokens()]);
  await startPicker(tabId, css, pickerPalette(all));
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab?.id) return;
  try {
    if (unreadable(tab.url)) throw new Error("Chrome doesn't let extensions read this page.");
    if (info.menuItemId === "ce-section") return await pick(tab.id);
    const mode = MODES[info.menuItemId];
    if (!mode) return;
    const capture = await readTab(tab.id, mode, { srcUrl: info.srcUrl || "", linkUrl: info.linkUrl || "", selectionText: info.selectionText || "" });
    await hold(tab.id, capture, mode);
  } catch (error) {
    await chrome.storage.session.set({ [lastKey(tab.id)]: { state: "error", error: readError(error), at: Date.now() } });
    await badge(tab.id, "!", "--error");
  }
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== "capture-section" || !tab?.id || unreadable(tab.url)) return;
  await pick(tab.id).catch(async (error) => {
    await chrome.storage.session.set({ [lastKey(tab.id)]: { state: "error", error: readError(error), at: Date.now() } });
    await badge(tab.id, "!", "--error");
  });
});

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

/** A send can outlast the worker's idle timeout; a heartbeat keeps it awake. */
function keepAwake() {
  const timer = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20_000);
  return () => clearInterval(timer);
}

function outcome(result) {
  if (result.duplicate) return { tone: "info", text: `Already in ${result.desk}'s feed.` };
  if (result.packaged) return { tone: "success", text: `In Review: ${result.packaged.graphics} graphic${result.packaged.graphics === 1 ? "" : "s"} as ${result.packaged.franchise}.` };
  if (result.recommendation === "needs_human_review") return { tone: "warning", text: "In the Feed, flagged for a person: not packaged." };
  return { tone: "success", text: `Added to ${result.desk}'s Feed.` };
}

async function send(tabId, payload) {
  await chrome.storage.session.set({ [lastKey(tabId)]: { state: "sending", title: payload.title, at: Date.now() } });
  await badge(tabId, "…", "--gold");
  const awake = keepAwake();
  try {
    const result = await call("/api/capture", { method: "POST", body: payload });
    const said = outcome(result);
    await chrome.storage.session.set({ [lastKey(tabId)]: { state: "done", result, said, url: payload.url, at: Date.now() } });
    await chrome.storage.session.remove(pendingKey(tabId));
    await rememberSend({ at: Date.now(), title: result.item?.title || payload.title, desk: result.desk, url: payload.url, tone: said.tone, text: said.text });
    await saveSettings({ deskId: payload.tenantId, generate: payload.generate !== false });
    await badge(tabId, result.duplicate ? "=" : "✓", said.tone === "warning" ? "--warning" : "--success");
    return { result, said };
  } catch (error) {
    await chrome.storage.session.set({ [lastKey(tabId)]: { state: "error", error: error.message, code: error.code, at: Date.now() } });
    await badge(tabId, "!", "--error");
    throw error;
  } finally {
    awake();
  }
}

// ---------------------------------------------------------------------------
// Messages from the popup, the options page and the picker
// ---------------------------------------------------------------------------

const HANDLERS = {
  "ce:read": ({ tabId, mode, options }) => readTab(tabId, mode, options).then((capture) => ({ capture })).catch((error) => { throw new CaptureError("unreadable", readError(error)); }),
  "ce:pick": async ({ tabId }) => {
    await pick(tabId).catch((error) => { throw new CaptureError("unreadable", readError(error)); });
    return {};
  },
  "ce:pending": async ({ tabId }) => {
    const key = pendingKey(tabId);
    const { [key]: pending, [lastKey(tabId)]: last } = await chrome.storage.session.get([key, lastKey(tabId)]);
    if (pending) await chrome.storage.session.remove(key);
    await chrome.action.setBadgeText({ tabId, text: "" }).catch(() => {});
    return { pending: pending || null, last: last || null };
  },
  "ce:desks": async ({ settings }) => call("/api/capture/desks", { settings }),
  "ce:send": ({ tabId, payload }) => send(tabId, payload)
};

// The popup and options page are extension pages (the popup may sit in a window
// of its own, which gives it a tab); the picker is a content script on the page.
const fromExtensionPage = (sender) => sender.id === chrome.runtime.id && String(sender.url || "").startsWith(chrome.runtime.getURL(""));

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type === "ce:picked" && sender.tab?.id && !fromExtensionPage(sender)) {
    const capture = message.capture;
    if (capture?.ok) hold(sender.tab.id, capture, "section");
    else chrome.storage.session.set({ [lastKey(sender.tab.id)]: { state: "error", error: capture?.error || "That section could not be read.", at: Date.now() } });
    return false;
  }
  const handler = HANDLERS[message?.type];
  if (!handler || !fromExtensionPage(sender)) return false;
  reply(() => handler(message)).then(respond);
  return true;
});
