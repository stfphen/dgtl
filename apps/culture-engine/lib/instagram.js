// Culture Engine — Instagram, through Meta's Business Discovery API.
//
// Instagram has no public feed. Meta's Instagram Graph API lets your own
// Instagram professional account read another professional (Business or
// Creator) account's recent public posts by username:
//
//   GET https://graph.facebook.com/<version>/<your IG user id>
//       ?fields=business_discovery.username(<name>){…,media.limit(n){…}}
//
// It needs, from the Meta app you set up (README → Instagram):
//   accessToken  a Facebook user access token with instagram_basic,
//                instagram_manage_insights and pages_read_engagement
//   igUserId     your own Instagram professional account's id (the one asking)
//   apiVersion   optional, default v27.0
// in <data dir>/instagram.json (preferred: chmod 600, never in the repo) or as
// INSTAGRAM_ACCESS_TOKEN / INSTAGRAM_USER_ID / INSTAGRAM_API_VERSION in .env.
// The token is read by the local server only: it is never stored with a
// source, never sent to the page, and never put in an error message.
//
// Personal and age-gated accounts return nothing: Meta serves professional
// accounts only. A post's media belongs to its owner: the engine keeps the
// link and the caption for commentary and never draws the image.

import { readFileSync } from "node:fs";
import path from "node:path";
import { dataDir } from "./paths.js";
import { CultureError } from "./store.js";
import { safeFetch } from "./vendor/ssrfGuard.js";
import { excerpt } from "./normalize.js";
import { headlineFromPost } from "./sources.js";

export const GRAPH_HOST = "https://graph.facebook.com";
export const DEFAULT_API_VERSION = "v27.0";
const TIMEOUT_MS = 15_000;
const MAX_BYTES = 2_000_000;
const MEDIA_FIELDS = "id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count";

const notReady = (message) => new CultureError("instagram_not_set_up", message, 400, "instagram");

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** The Meta credentials, or null when Instagram is not set up. Environment first, then the data folder. */
export function instagramCredentials({ env = process.env, file = path.join(dataDir(), "instagram.json") } = {}) {
  const saved = (file && readJson(file)) || {};
  const accessToken = String(env.INSTAGRAM_ACCESS_TOKEN || saved.accessToken || "").trim();
  const igUserId = String(env.INSTAGRAM_USER_ID || saved.igUserId || "").trim();
  const apiVersion = String(env.INSTAGRAM_API_VERSION || saved.apiVersion || DEFAULT_API_VERSION).trim();
  if (!accessToken || !/^\d{5,25}$/.test(igUserId) || !/^v\d{2,3}\.\d$/.test(apiVersion)) return null;
  return { accessToken, igUserId, apiVersion };
}

/** For the page: whether Instagram can be followed, and what is missing if not. Never the token. */
export function instagramStatus(options) {
  const creds = instagramCredentials(options);
  if (creds) return { ready: true, apiVersion: creds.apiVersion };
  return { ready: false, reason: "Instagram needs a Meta app: an access token and your own Instagram professional account's id in ~/.culture-engine/instagram.json. See the README's Instagram section." };
}

/** A username from what a person types: name, @name or the profile link. */
export function instagramUsername(raw) {
  const value = String(raw || "").trim();
  let name = value.replace(/^@/, "");
  if (/^https?:\/\//i.test(value)) {
    let url;
    try {
      url = new URL(value);
    } catch {
      url = null;
    }
    if (!url || !/(^|\.)instagram\.com$/i.test(url.hostname)) throw new CultureError("invalid_handle", "An Instagram account is its @name or its instagram.com profile link.", 400, "handle");
    name = url.pathname.split("/").filter(Boolean)[0] || "";
  }
  if (!/^[a-z0-9._]{1,30}$/i.test(name) || ["p", "reel", "reels", "stories", "explore"].includes(name.toLowerCase())) {
    throw new CultureError("invalid_handle", "An Instagram account is its @name or its instagram.com profile link.", 400, "handle");
  }
  return name.toLowerCase();
}

export const profileUrl = (username) => `https://www.instagram.com/${username}/`;

/** The request for one account's profile and recent posts. The token is not part of it. */
export function discoveryUrl(username, { igUserId, apiVersion = DEFAULT_API_VERSION }, limit = 12) {
  const n = Math.max(1, Math.min(50, Number(limit) || 12));
  const fields = `business_discovery.username(${username}){username,name,followers_count,media_count,media.limit(${n}){${MEDIA_FIELDS}}}`;
  return `${GRAPH_HOST}/${apiVersion}/${igUserId}?fields=${encodeURIComponent(fields)}`;
}

// Meta answers errors as { error: { message, code, error_subcode } }. Say what to
// do about the common ones; never echo the request (it carries the token).
function graphError(status, body, username) {
  const e = body?.error || {};
  const code = Number(e.code);
  if (code === 190 || status === 401) return new CultureError("instagram_token", "Meta refused the Instagram access token: it is invalid, expired or revoked. Make a new one (README → Instagram) and save it in ~/.culture-engine/instagram.json.", 502, "instagram");
  if ([4, 17, 32, 613].includes(code) || status === 429) return new CultureError("instagram_rate_limited", "Meta's rate limit for this app is used up. Each Instagram source fails until Meta resets it; pull again later.", 429, "instagram");
  if (code === 10 || code === 200 || status === 403) return new CultureError("instagram_permission", `Meta refused the request: the token is missing a permission (instagram_basic, instagram_manage_insights, pages_read_engagement). Meta said: ${String(e.message || status).slice(0, 200)}`, 502, "instagram");
  // Meta does not document an error for a personal or missing account, so its own
  // words come first: the same answer may be a request this app got wrong.
  return new CultureError("handle_not_found", `Instagram: @${username} could not be read. Meta said: ${String(e.message || `HTTP ${status}`).slice(0, 200)}${e.code ? ` (code ${e.code}${e.error_subcode ? `/${e.error_subcode}` : ""})` : ""}. If the name is right, the account may be personal or age-gated: only public Business and Creator accounts can be followed.`, 404, "handle");
}

/** One post as a raw item draft. The media URL is kept as reference only (lib/render.js never draws it). */
export function draftFromMedia(media, profile) {
  const caption = String(media.caption || "");
  const kind = media.media_product_type === "REELS" ? "Reel" : media.media_type === "VIDEO" ? "Video" : media.media_type === "CAROUSEL_ALBUM" ? "Carousel" : "Post";
  const who = profile.name ? `${profile.name} (@${profile.username})` : `@${profile.username}`;
  const counts = [media.like_count != null ? `${media.like_count} likes` : "", media.comments_count != null ? `${media.comments_count} comments` : ""].filter(Boolean).join(", ");
  return {
    original_url: media.permalink || profileUrl(profile.username),
    title: headlineFromPost(caption) || `${kind} by @${profile.username}`,
    author_or_channel: who,
    published_at: media.timestamp ? new Date(media.timestamp).toISOString() : null,
    raw_excerpt: excerpt(caption, 400),
    raw_text: excerpt(`${caption}${counts ? `\n\n${kind} on Instagram, ${counts}.` : ""}`, 4000),
    thumbnail_url: (media.media_type === "VIDEO" ? media.thumbnail_url : media.media_url) || null,
    post: true
  };
}

/**
 * Read one account through Business Discovery.
 * Returns { profile: { username, name, followers, posts }, drafts }.
 */
export async function fetchInstagram(rawUsername, { limit = 12, credentials, fetchImpl, lookup } = {}) {
  const username = instagramUsername(rawUsername);
  // credentials: given (tests, a caller that already read them), false (treat as not set up), or read here.
  const creds = credentials === false ? null : credentials || instagramCredentials();
  if (!creds) throw notReady(instagramStatus().reason);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response;
  let body;
  try {
    response = await safeFetch(
      `${discoveryUrl(username, creds, limit)}&access_token=${encodeURIComponent(creds.accessToken)}`,
      { headers: { accept: "application/json", "user-agent": "CultureEngine/0.1 (local desktop app)" }, signal: controller.signal },
      { fetchImpl, lookup }
    );
    const text = await response.text();
    if (text.length > MAX_BYTES) throw new CultureError("instagram_unavailable", "Meta's answer was too large.", 502, "instagram");
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  } catch (error) {
    if (error instanceof CultureError) throw error;
    throw new CultureError("instagram_unavailable", error?.name === "AbortError" ? "Meta did not answer in time." : "Could not reach Meta's API.", 502, "instagram");
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok || body?.error) throw graphError(response.status, body, username);
  const bd = body?.business_discovery;
  if (!bd?.username) throw graphError(404, body, username);
  const profile = { username: bd.username, name: bd.name || "", followers: bd.followers_count ?? null, posts: bd.media_count ?? null };
  const media = Array.isArray(bd.media?.data) ? bd.media.data : [];
  return { profile, drafts: media.filter((m) => m?.permalink).map((m) => draftFromMedia(m, profile)).slice(0, limit) };
}
