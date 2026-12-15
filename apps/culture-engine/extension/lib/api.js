// Culture Engine Capture — talking to the app on this Mac. Only the service
// worker calls these: a content script's request would carry the page's
// origin, and a popup's dies when the popup closes (with Claude on, making the
// graphics takes a while).
//
// The app answers on 127.0.0.1 only. The extension's token opens two routes:
// the desk list and the capture (lib/capture.js in the app).

import { DEFAULT_PORT } from "./pairing.js";
import { getSettings } from "./settings.js";

export class CaptureError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const TIMEOUT_MS = 5 * 60_000; // packaging with Claude can take a minute or two

export async function call(path, { method = "GET", body, settings } = {}) {
  const { port, token } = settings || (await getSettings());
  if (!token) throw new CaptureError("unpaired", "Pair the extension with the app first: paste the code from Culture Engine > Settings > Browser extension.");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response;
  try {
    response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { accept: "application/json", authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
      credentials: "omit",
      cache: "no-store"
    });
  } catch (error) {
    if (error?.name === "AbortError") throw new CaptureError("timeout", "The app took too long to answer. The story may still land in the feed: check the app.");
    throw await offlineError(port);
  } finally {
    clearTimeout(timer);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = response.status === 401 ? "unpaired" : response.status === 421 ? "wrong_port" : data.code || "error";
    throw new CaptureError(code, data.error || `The app answered ${response.status}.`);
  }
  return data;
}

/**
 * Whether a Culture Engine answers on this port. It turns away a caller with no token and names
 * itself (app: "culture-engine"); other local apps share its guard and its "refused", not its name.
 * A build from before it named itself is known by its unpaired message, which names the app.
 */
export async function appAnswers(port, fetchImpl = fetch) {
  try {
    const response = await fetchImpl(`http://127.0.0.1:${port}/api/capture/desks`, { credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(1500) });
    const data = await response.json().catch(() => ({}));
    if (data?.app === "culture-engine") return true;
    return data?.code === "refused" && /Culture Engine > Settings > Browser extension/.test(String(data.error || ""));
  } catch {
    return false;
  }
}

/**
 * The paired copy is not answering. Paired with another port than the app's usual one (the
 * `npm run dev` test copy on 8792, say), look for the app before saying what to do.
 */
export async function offlineError(port, fetchImpl = fetch) {
  if (port === DEFAULT_PORT) return new CaptureError("offline", `The Culture Engine isn't answering on port ${port}. Open the app, then try again.`);
  if (await appAnswers(DEFAULT_PORT, fetchImpl)) {
    return new CaptureError("wrong_copy", `Paired with the copy on port ${port}, which isn't running. The Culture Engine app is open on port ${DEFAULT_PORT}: pair again with the code from its Settings > Browser extension.`);
  }
  return new CaptureError("offline", `Nothing is answering on port ${port}, the copy this extension is paired with. To send to the Culture Engine app, open it and pair again with the code from its Settings > Browser extension.`);
}

/** A message reply: the data, or the error as plain fields (errors do not cross messaging). */
export async function reply(work) {
  try {
    return { ok: true, ...(await work()) };
  } catch (error) {
    return { ok: false, code: error.code || "error", error: error.message || String(error) };
  }
}
