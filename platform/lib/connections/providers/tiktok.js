// Connected accounts — TikTok (Login Kit for Web + Display API, v2).
//
// What a creator's sign-in lets the platform read, and nothing more:
//   user.info.basic     open_id, display_name                       (always)
//   user.info.profile   username, bio, verified, profile link
//   user.info.stats     followers, following, total likes, video count
//   video.list          their public videos: link, caption, date and counts
//
// TikTok's Display API has no reach, watch time, audience breakdown or
// follower history. Growth is drawn from the daily snapshots this platform
// keeps, from the day someone connects.
//
// Request shapes (developers.tiktok.com, read 2027-01-01):
//   GET  www.tiktok.com/v2/auth/authorize/      client_key, response_type=code, scope (commas), redirect_uri, state
//   POST open.tiktokapis.com/v2/oauth/token/    form: client_key, client_secret, code | refresh_token, grant_type, redirect_uri
//   POST open.tiktokapis.com/v2/oauth/revoke/   form: client_key, client_secret, token
//   GET  open.tiktokapis.com/v2/user/info/?fields=…
//   POST open.tiktokapis.com/v2/video/list/?fields=…   json: { max_count <= 20, cursor }
//
// The access token lasts hours and the refresh token months, and TikTok
// rotates the refresh token on every use: store the pair it returns each time.
// A cover image address expires in six hours and is a creator's picture, so it
// is never asked for.
//
// The client secret and every token go to TikTok's two hosts only, never into
// a URL (the client key is public and is in the authorize address by design),
// a log line or an error message.

import { ProviderError } from "./errors.js";

const AUTHORIZE_URL = "https://www.tiktok.com/v2/auth/authorize/";
const API = "https://open.tiktokapis.com";
const TIMEOUT_MS = 15_000;
const PAGE = 20;   // TikTok's most per video page

const SCOPES = Object.freeze({
  "content.read": ["user.info.basic", "user.info.profile", "video.list"],
  "insights.read": ["user.info.stats"],
  "insights.share": []
});
const VIDEO_FIELDS = "id,create_time,share_url,video_description,title,duration,like_count,comment_count,share_count,view_count";

export function tiktokConfig(env = process.env) {
  const clientKey = String(env.TIKTOK_CLIENT_KEY || "").trim();
  const clientSecret = String(env.TIKTOK_CLIENT_SECRET || "").trim();
  return { enabled: Boolean(clientKey && clientSecret), clientKey, clientSecret };
}

function requireConfig(env) {
  const config = tiktokConfig(env);
  if (!config.enabled) throw new ProviderError("unavailable", "TikTok sign-in is not set up here yet.");
  return config;
}

const scrub = (message, secrets) => secrets.filter(Boolean).reduce((out, secret) => out.split(secret).join("[secret]"), String(message || "")).slice(0, 240);

function failure(status, body, secrets) {
  const error = body?.error;
  const code = typeof error === "string" ? error : error?.code;
  const said = scrub(typeof error === "string" ? body?.error_description : error?.message, secrets) || `HTTP ${status}`;
  if (code === "access_token_invalid" || code === "invalid_grant" || status === 401 && code !== "scope_not_authorized") {
    return new ProviderError("token", "TikTok no longer accepts this sign-in. The creator needs to sign in again.");
  }
  if (code === "scope_not_authorized" || code === "scope_permission_missed") return new ProviderError("scope", `TikTok says this was not shared: ${said}`);
  if (code === "rate_limit_exceeded" || status === 429) return new ProviderError("rate", "TikTok's request limit is used up for now.");
  if (status >= 500 || code === "server_error" || code === "temporarily_unavailable" || code === "internal_error") return new ProviderError("unavailable", "TikTok is not answering right now.");
  return new ProviderError("bad_response", `TikTok refused the request: ${said}`);
}

async function call(url, init, { fetchImpl = fetch, secrets = [] } = {}) {
  let response;
  let raw;
  try {
    // No redirects: a hop to another host would carry the token with it.
    response = await fetchImpl(url, { ...init, redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
    raw = await response.text();
  } catch {
    throw new ProviderError("unavailable", "TikTok could not be reached.");
  }
  let body = null;
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    body = null;
  }
  if (body === null) throw new ProviderError("bad_response", "TikTok sent an answer this app cannot read.");
  // OAuth errors are { error: "code" }; API errors are { error: { code: "ok" | … } }.
  const code = typeof body.error === "string" ? body.error : body.error?.code;
  if (response.status >= 300 || (code && code !== "ok")) throw failure(response.status, body, secrets);
  return body;
}

const form = (fields) => ({
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded", "cache-control": "no-cache", accept: "application/json" },
  body: new URLSearchParams(fields).toString()
});

const splitScopes = (value) => String(value || "").split(/[,\s]+/).map((scope) => scope.trim()).filter(Boolean);

function tokensFrom(body, now) {
  const token = String(body.access_token || "");
  if (!token) throw new ProviderError("bad_response", "TikTok did not return a sign-in.");
  const at = (seconds) => (Number(seconds) > 0 ? new Date(now().getTime() + Number(seconds) * 1000).toISOString() : null);
  return {
    token,
    expiresAt: at(body.expires_in),
    refreshToken: String(body.refresh_token || "") || null,
    refreshExpiresAt: at(body.refresh_expires_in)
  };
}

const bearer = (token) => ({ authorization: `Bearer ${token}`, accept: "application/json" });
const has = (scopes, scope) => !Array.isArray(scopes) || scopes.includes(scope);

export const tiktokProvider = Object.freeze({
  key: "tiktok",
  name: "TikTok",

  configured(env = process.env) {
    return tiktokConfig(env).enabled;
  },

  scopesFor(grants) {
    return [...new Set((grants || []).flatMap((key) => SCOPES[key] || []))];
  },

  authorizeUrl({ redirectUri, state, grants }, { env = process.env } = {}) {
    const { clientKey } = requireConfig(env);
    const url = new URL(AUTHORIZE_URL);
    url.searchParams.set("client_key", clientKey);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", this.scopesFor(grants).join(","));
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("state", state);
    return url.toString();
  },

  /** Trade the callback's code for tokens. Returns { tokens, accountId, scopes }. */
  async exchangeCode({ code, redirectUri }, { env = process.env, fetchImpl, now = () => new Date() } = {}) {
    const { clientKey, clientSecret } = requireConfig(env);
    const body = await call(`${API}/v2/oauth/token/`, form({ client_key: clientKey, client_secret: clientSecret, code, grant_type: "authorization_code", redirect_uri: redirectUri }), { fetchImpl, secrets: [clientSecret, code] });
    const accountId = String(body.open_id || "");
    if (!accountId) throw new ProviderError("bad_response", "TikTok did not say which account signed in.");
    return { tokens: tokensFrom(body, now), accountId, scopes: splitScopes(body.scope) };
  },

  async refresh({ refreshToken }, { env = process.env, fetchImpl, now = () => new Date() } = {}) {
    const { clientKey, clientSecret } = requireConfig(env);
    const body = await call(`${API}/v2/oauth/token/`, form({ client_key: clientKey, client_secret: clientSecret, grant_type: "refresh_token", refresh_token: refreshToken }), { fetchImpl, secrets: [clientSecret, refreshToken] });
    return tokensFrom(body, now);
  },

  /** Tell TikTok to end the sign-in. Best effort: the caller drops its copy either way. */
  async revoke({ token }, { env = process.env, fetchImpl } = {}) {
    const { clientKey, clientSecret } = requireConfig(env);
    await call(`${API}/v2/oauth/revoke/`, form({ client_key: clientKey, client_secret: clientSecret, token }), { fetchImpl, secrets: [clientSecret, token] });
  },

  async fetchAccount({ token, scopes }, { fetchImpl } = {}) {
    const fields = ["open_id", "display_name", ...(has(scopes, "user.info.profile") ? ["username", "bio_description", "is_verified", "profile_deep_link"] : [])];
    const body = await call(`${API}/v2/user/info/?fields=${fields.join(",")}`, { method: "GET", headers: bearer(token) }, { fetchImpl, secrets: [token] });
    const user = body.data?.user || {};
    if (!user.open_id) throw new ProviderError("bad_response", "TikTok did not say which account this is.");
    const profile = {};
    if (user.bio_description) profile.bio = String(user.bio_description);
    if (typeof user.is_verified === "boolean") profile.verified = user.is_verified;
    // The public profile page, built from the handle: the deep link TikTok returns opens its app.
    if (user.username) profile.profileUrl = `https://www.tiktok.com/@${encodeURIComponent(user.username)}`;
    return { id: String(user.open_id), username: user.username ? String(user.username) : null, name: user.display_name ? String(user.display_name) : null, profile };
  },

  async fetchAccountInsights({ token, scopes }, { fetchImpl } = {}) {
    if (!has(scopes, "user.info.stats")) return {};
    const body = await call(`${API}/v2/user/info/?fields=follower_count,following_count,likes_count,video_count`, { method: "GET", headers: bearer(token) }, { fetchImpl, secrets: [token] });
    const user = body.data?.user || {};
    return { followers: user.follower_count, following: user.following_count, likes: user.likes_count, posts: user.video_count };
  },

  /** Recent public videos, newest first, each with its own counts. */
  async fetchMedia({ token, scopes, limit = 40 }, { fetchImpl } = {}) {
    if (!has(scopes, "video.list")) return [];
    const out = [];
    let cursor;
    for (let page = 0; out.length < limit && page < 10; page += 1) {
      const body = await call(`${API}/v2/video/list/?fields=${VIDEO_FIELDS}`, {
        method: "POST",
        headers: { ...bearer(token), "content-type": "application/json" },
        body: JSON.stringify({ max_count: Math.min(PAGE, limit - out.length), ...(cursor ? { cursor } : {}) })
      }, { fetchImpl, secrets: [token] });
      for (const video of body.data?.videos || []) {
        if (!video?.id) continue;
        const likes = video.like_count;
        const comments = video.comment_count;
        const shares = video.share_count;
        const counted = [likes, comments, shares].filter((n) => typeof n === "number");
        out.push({
          id: String(video.id),
          kind: "video",
          caption: String(video.video_description || video.title || ""),
          permalink: video.share_url ? String(video.share_url) : null,
          postedAt: Number(video.create_time) > 0 ? new Date(Number(video.create_time) * 1000).toISOString() : null,
          metrics: {
            views: video.view_count,
            likes,
            comments,
            shares,
            ...(counted.length ? { interactions: counted.reduce((a, b) => a + b, 0) } : {}),
            ...(Number(video.duration) > 0 ? { durationMs: Number(video.duration) * 1000 } : {})
          }
        });
      }
      if (!body.data?.has_more || !body.data?.cursor) break;
      cursor = body.data.cursor;
    }
    return out.slice(0, limit);
  }
});

// TikTok retries a notice for 72 hours and does not say whether it signs each try
// afresh. A replay inside the window is harmless: see revokeByProviderAccount().
const WEBHOOK_WINDOW_SECONDS = 73 * 60 * 60;

/**
 * Check a TikTok webhook's signature: header "t=<ts>,s=<hex>", where the
 * signature is HMAC-SHA256 of "<t>.<raw body>" keyed with the client secret.
 * Returns true only for a valid signature no older than `toleranceSeconds`.
 */
export async function verifyTiktokWebhook({ header, rawBody, clientSecret, now = () => Date.now(), toleranceSeconds = WEBHOOK_WINDOW_SECONDS }) {
  const { createHmac, timingSafeEqual } = await import("node:crypto");
  const parts = Object.fromEntries(String(header || "").split(",").map((part) => part.trim().split("=")).filter((pair) => pair.length === 2));
  if (!clientSecret || !/^\d{1,12}$/.test(parts.t || "") || !/^[0-9a-f]{64}$/i.test(parts.s || "")) return false;
  if (Math.abs(now() / 1000 - Number(parts.t)) > toleranceSeconds) return false;
  const expected = createHmac("sha256", clientSecret).update(`${parts.t}.${rawBody}`).digest();
  const given = Buffer.from(parts.s, "hex");
  return expected.length === given.length && timingSafeEqual(expected, given);
}
