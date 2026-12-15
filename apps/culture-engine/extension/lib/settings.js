// Culture Engine Capture — what the extension remembers (chrome.storage.local):
// the app's port and the paired token, the desk last sent to, and whether to
// make graphics straight away. Nothing else is stored, and nothing leaves this
// browser except to 127.0.0.1.

import { DEFAULT_PORT } from "./pairing.js";

const DEFAULTS = { port: DEFAULT_PORT, token: "", deskId: "", generate: true };

export async function getSettings() {
  return { ...DEFAULTS, ...(await chrome.storage.local.get(Object.keys(DEFAULTS))) };
}

export async function saveSettings(patch) {
  const clean = Object.fromEntries(Object.entries(patch).filter(([key]) => key in DEFAULTS));
  await chrome.storage.local.set(clean);
  return getSettings();
}

const RECENT = "recent";
const MAX_RECENT = 6;

export async function recentSends() {
  return (await chrome.storage.local.get(RECENT))[RECENT] || [];
}

export async function rememberSend(entry) {
  const list = [entry, ...(await recentSends())].slice(0, MAX_RECENT);
  await chrome.storage.local.set({ [RECENT]: list });
  return list;
}
