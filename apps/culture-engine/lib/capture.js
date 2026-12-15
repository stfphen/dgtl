// Culture Engine — the browser extension's way in (extension/).
//
// The extension reads what the person is looking at (a story, a post, a thread,
// a picked section, a selection or an image) and sends it here. It becomes a
// story in a desk's feed through the same importLink as a pasted link, so it is
// scored, gated and packaged like everything else, and lands in Review.
//
// The extension cannot hold the window's session cookie (SameSite=Strict, new
// every launch) or read the MCP token (0600, new every launch), so it pairs once
// with a token of its own, kept in the data dir (0600) and shown only in the app
// window (Settings > Browser extension). That token opens the two capture routes
// and nothing else: no chat, no approving, no export, no sources.

import crypto from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { dataDir } from "./paths.js";
import { CultureError } from "./store.js";

/** Chrome, Edge, Brave and Arc all give an extension this origin. */
export const EXTENSION_ORIGIN = /^chrome-extension:\/\/[a-p]{32}$/;

/** The only routes the extension's token opens. */
export function isCaptureRoute(method, url) {
  const pathname = String(url || "").split(/[?#]/)[0];
  return (method === "GET" && pathname === "/api/capture/desks") || (method === "POST" && pathname === "/api/capture");
}

/** The route that shows or replaces the pairing code: the app window's only. */
export function isPairingRoute(url) {
  return String(url || "").split(/[?#]/)[0] === "/api/capture/pairing";
}

// ---------------------------------------------------------------------------
// The pairing token
// ---------------------------------------------------------------------------

const TOKEN_FILE = () => path.join(dataDir(), "capture-token.txt");
const TOKEN_SHAPE = /^[0-9a-f]{64}$/;
let cached; // undefined: not read yet; null: there is none

function writeToken(token) {
  mkdirSync(dataDir(), { recursive: true });
  writeFileSync(TOKEN_FILE(), `${token}\n`, { mode: 0o600 });
  chmodSync(TOKEN_FILE(), 0o600);
  cached = token;
  return token;
}

/**
 * The extension's token, or null when it was never paired. It outlives a
 * restart on purpose: a per-launch token would unpair the extension every time
 * the app reopens. `create` makes one the first time the window asks for it.
 */
export function captureToken({ create = false } = {}) {
  if (cached === undefined) {
    try {
      const token = readFileSync(TOKEN_FILE(), "utf8").trim();
      cached = TOKEN_SHAPE.test(token) ? token : null;
    } catch {
      cached = null;
    }
  }
  if (!cached && create) return writeToken(crypto.randomBytes(32).toString("hex"));
  return cached;
}

/** A new token: the extension has to be paired again, and the old code stops working. */
export function rotateCaptureToken() {
  return writeToken(crypto.randomBytes(32).toString("hex"));
}

/** Forget what was read (tests point CULTURE_DATA_DIR somewhere else). */
export function resetCaptureTokenCache() {
  cached = undefined;
}

/** One string to paste into the extension: which port, and the token. */
export const pairingCode = (port, token) => `ce1-${port}-${token}`;

// ---------------------------------------------------------------------------
// What the extension sends
// ---------------------------------------------------------------------------

export const CAPTURE_KINDS = ["article", "post", "thread", "video", "image", "selection", "section", "page", "link"];
export const CAPTURE_PLATFORMS = ["web", "reddit", "x", "instagram", "tiktok", "youtube", "linkedin", "threads", "bluesky", "facebook", "mastodon"];
// Posts by people on social networks: commentary and a link only, never their
// media (the rights note and the rights score treat social_tracker items so).
const SOCIAL = new Set(["reddit", "x", "instagram", "tiktok", "linkedin", "threads", "bluesky", "facebook", "mastodon"]);

const MAX_URL = 2048;
const str = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
// Keeps the paragraphs: the heuristic reads sentences, and line breaks are where they end.
const text = (value, max) =>
  String(value ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);

function httpUrl(value) {
  const raw = String(value ?? "").trim();
  if (!raw || raw.length > MAX_URL) return "";
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
}

function pastOrNow(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  // A clock a little ahead is fine; a date next year is a parsing mistake.
  return date.getTime() > Date.now() + 86_400_000 ? null : date.toISOString();
}

/**
 * The capture body, checked, as importLink's input. The page's own words win:
 * when the extension sends the text, the server does not fetch the page again
 * (a login-walled page answers with its login screen, and its og:image is the
 * network's logo).
 */
export function captureInput(body, settings) {
  const url = httpUrl(body?.url);
  if (!url) throw new CultureError("invalid_url", "The capture needs the page's public http(s) link.", 400, "url");
  const kind = CAPTURE_KINDS.includes(body.kind) ? body.kind : "page";
  const platform = CAPTURE_PLATFORMS.includes(body.platform) ? body.platform : "web";
  const title = str(body.title, 300);
  const raw = text(body.text, 20_000);
  const image = httpUrl(body.image);
  if (kind === "image" && !image) throw new CultureError("invalid_image", "That image has no public http(s) address, so it cannot be kept as a reference.", 400, "image");
  const categories = Array.isArray(body.category_tags) ? body.category_tags.map(String).filter((c) => settings.categories.includes(c)) : [];
  return {
    generate: body.generate !== false,
    input: {
      url,
      title,
      raw_text: raw,
      author: str(body.author, 120),
      source_name: str(body.site, 120),
      published_at: pastOrNow(body.published_at),
      // The source's own image: reference only, never drawn into a graphic.
      thumbnail_url: image || null,
      category_tags: categories,
      social: SOCIAL.has(platform),
      fetchPage: !raw
    }
  };
}

/** What the extension shows after a send: no raw text, no scores it cannot use. */
export function captureResult(result, deskName) {
  const { item, duplicate, packaged, recommendation } = result;
  return {
    desk: deskName,
    duplicate: duplicate === true,
    item: item ? { id: item.id, title: item.title, status: item.status, score: item.analysis?.finalScore ?? null } : null,
    packaged: packaged ? { franchise: packaged.franchise, graphics: packaged.assets.length } : null,
    recommendation: recommendation || item?.analysis?.recommendation || null
  };
}
