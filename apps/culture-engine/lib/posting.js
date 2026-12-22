// Culture Engine — posting an approved graphic to a social account.
//
// The owner's decision of 2026-12-21: the app may post, and only a person
// starts it. Nothing here runs on a timer, from the pipeline, from the Chat
// tab or from the MCP server: the one way in is POST /api/posts from the app
// window (server/server.mjs refuses any other caller).
//
// What can be posted: a graphic a person approved, with its caption, to the
// accounts connected for its own desk. Networks today, both through Meta's
// Graph API:
//
//   instagram   POST /<ig user>/media (image_url, caption) -> container
//               POST /<ig user>/media_publish (creation_id) -> post
//               a carousel is one container per slide, then one over them
//   facebook    POST /<page>/photos (url, caption), or for several slides
//               unpublished photos attached to one POST /<page>/feed
//
// Instagram does not take an upload: it fetches a JPEG from a public address.
// So a graphic posts from where the desk's journal serves it, which the
// article's export recorded (lib/articles.js). No journal page, no post. The
// app reads that address itself first and stops if the image is not there.
//
// Accounts live in <data dir>/posting.json, written by the owner (README →
// Posting), never in the repo:
//
//   { "apiVersion": "v27.0",
//     "desks": { "<desk id>": {
//       "instagram": { "igUserId": "1784…", "accessToken": "…", "handle": "name" },
//       "facebook":  { "pageId": "1020…",  "accessToken": "…", "name": "Page name" } } } }
//
// A token is read by the local server only, sent only to graph.facebook.com in
// an Authorization header, never stored with a post, never sent to the page
// and never put in an error.

import { readFileSync } from "node:fs";
import path from "node:path";
import { dataDir } from "./paths.js";
import * as store from "./store.js";
import { CultureError } from "./store.js";
import { safeFetch } from "./vendor/ssrfGuard.js";

export const NETWORKS = [
  { key: "instagram", name: "Instagram" },
  { key: "facebook", name: "Facebook" }
];
export const NETWORK_KEYS = NETWORKS.map((n) => n.key);
export const GRAPH_HOST = "https://graph.facebook.com";
export const DEFAULT_API_VERSION = "v27.0";
/** Meta's limits for an Instagram caption and carousel. */
export const INSTAGRAM_LIMITS = { caption: 2200, hashtags: 30, mentions: 20, slides: 20 };
/** The most graphics one request posts: well inside Meta's 50 posts a day. */
export const MAX_POSTS_PER_REQUEST = 25;
const TIMEOUT_MS = 30_000;
const MAX_IMAGE_BYTES = 8_000_000;
const HOW = "See the README's Posting section.";

const nameOf = (network) => NETWORKS.find((n) => n.key === network)?.name || network;
const fail = (code, message, status = 400, field) => new CultureError(code, message, status, field);

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

const isId = (value) => /^\d{5,25}$/.test(String(value || ""));

/** A desk's accounts as saved, checked: { apiVersion, instagram?, facebook? }. Tokens included: server side only. */
export function postingAccounts(deskId, { file = path.join(dataDir(), "posting.json") } = {}) {
  const saved = (file && readJson(file)) || {};
  const desk = (saved.desks && typeof saved.desks === "object" && saved.desks[String(deskId)]) || {};
  const apiVersion = /^v\d{2,3}\.\d$/.test(String(saved.apiVersion || "")) ? String(saved.apiVersion) : DEFAULT_API_VERSION;
  const out = { apiVersion };
  const ig = desk.instagram || {};
  if (isId(ig.igUserId) && String(ig.accessToken || "").trim()) {
    out.instagram = { id: String(ig.igUserId), accessToken: String(ig.accessToken).trim(), label: ig.handle ? `@${String(ig.handle).replace(/^@/, "").slice(0, 60)}` : `account ${ig.igUserId}` };
  }
  const fb = desk.facebook || {};
  if (isId(fb.pageId) && String(fb.accessToken || "").trim()) {
    out.facebook = { id: String(fb.pageId), accessToken: String(fb.accessToken).trim(), label: fb.name ? String(fb.name).slice(0, 80) : `Page ${fb.pageId}` };
  }
  return out;
}

/** For the page: which networks this desk can post to, and as whom. Never a token. */
export function postingStatus(deskId, options) {
  const accounts = postingAccounts(deskId, options);
  return NETWORKS.map(({ key, name }) =>
    accounts[key]
      ? { key, name, ready: true, account: accounts[key].label }
      : { key, name, ready: false, reason: `${name} is not connected for this desk. ${HOW}` }
  );
}

/** The caption that goes out on a network: the graphic's own for it, with its hashtags. */
export function captionFor(asset, network) {
  const captions = asset.captions || {};
  const order = network === "facebook" ? ["facebook", "linkedin", "instagram"] : ["instagram"];
  const text = String(order.map((key) => captions[key]).find((value) => String(value || "").trim()) || "").trim();
  const tags = String(captions.hashtags || "").trim();
  const caption = tags && !text.includes(tags) ? `${text}\n\n${tags}`.trim() : text;
  if (!caption) throw fail("no_caption", `This graphic has no ${nameOf(network)} caption. Write one in Review, approve it again, then post.`, 409, "caption");
  if (network === "instagram") {
    if (caption.length > INSTAGRAM_LIMITS.caption) throw fail("caption_too_long", `Instagram takes ${INSTAGRAM_LIMITS.caption} characters; this caption has ${caption.length}.`, 409, "caption");
    const hashtags = (caption.match(/#[\p{L}\p{N}_]+/gu) || []).length;
    if (hashtags > INSTAGRAM_LIMITS.hashtags) throw fail("too_many_hashtags", `Instagram takes ${INSTAGRAM_LIMITS.hashtags} hashtags; this caption has ${hashtags}.`, 409, "caption");
    const mentions = (caption.match(/(^|[^\w@])@[\w.]+/g) || []).length;
    if (mentions > INSTAGRAM_LIMITS.mentions) throw fail("too_many_mentions", `Instagram takes ${INSTAGRAM_LIMITS.mentions} mentions; this caption has ${mentions}.`, 409, "caption");
  }
  return caption;
}

/** Where a graphic's slides are served, from its story's exported article. [] when it has no public address. */
export function hostedUrls(asset, article) {
  if (!article || article.status !== "exported") return [];
  return (article.media || []).filter((m) => m.assetId === asset.id && /^https:\/\//.test(String(m.url || ""))).map((m) => m.url);
}

async function timed(run) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await run(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

/** Read each address the way a network will: it must answer 200 with a JPEG no larger than Meta takes. */
export async function assertLive(urls, { fetchImpl, lookup } = {}) {
  for (const url of urls) {
    let response;
    try {
      response = await timed((signal) => safeFetch(url, { headers: { accept: "image/jpeg", "user-agent": "CultureEngine/0.2 (local desktop app)" }, signal }, { fetchImpl, lookup }));
    } catch {
      throw fail("not_live", `${url} could not be read. Check the connection, and that the journal has published this article.`, 409);
    }
    const type = String(response.headers?.get?.("content-type") || "");
    if (response.status !== 200 || !type.startsWith("image/jpeg")) {
      throw fail("not_live", `This graphic is not on the journal yet: ${url} answered ${response.status}${response.status === 200 ? ` (${type || "no type"})` : ""}. Publish the article's folder, wait for the site to deploy, then post.`, 409);
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > MAX_IMAGE_BYTES || bytes.subarray(0, 3).toString("hex") !== "ffd8ff") throw fail("not_live", `${url} is not a JPEG Meta accepts.`, 409);
  }
}

/** Meta's error in our words, never with a token in it. */
function graphError(body, status, network, token) {
  const e = body?.error || {};
  const said = String(e.error_user_msg || e.message || `HTTP ${status}`).split(token).join("[token]").slice(0, 300);
  const code = e.code ? ` (code ${e.code}${e.error_subcode ? `/${e.error_subcode}` : ""})` : "";
  if (e.code === 190) return fail("posting_token", `${nameOf(network)}'s access token has expired or was revoked. Put a new one in posting.json. ${HOW}`, 502);
  if ([4, 17, 32, 613].includes(e.code) || e.code === 9 || status === 429) return fail("posting_rate_limited", `Meta's limit is used up for now. Meta said: ${said}${code}`, 429);
  if (e.code === 10 || e.code === 200 || status === 403) return fail("posting_permission", `Meta refused: the token is missing a permission to publish. Meta said: ${said}${code}. ${HOW}`, 502);
  return fail("post_failed", `${nameOf(network)} did not take the post. Meta said: ${said}${code}`, 502);
}

/** One Graph API call. The token rides in a header, so it is never in a URL or a log line. */
async function graph(account, apiVersion, network, method, pathname, params, { fetchImpl, lookup } = {}) {
  const url = new URL(`${GRAPH_HOST}/${apiVersion}/${pathname}`);
  const init = { method, headers: { accept: "application/json", authorization: `Bearer ${account.accessToken}`, "user-agent": "CultureEngine/0.2 (local desktop app)" } };
  if (method === "GET") for (const [key, value] of Object.entries(params || {})) url.searchParams.set(key, value);
  else {
    init.headers["content-type"] = "application/x-www-form-urlencoded";
    init.body = new URLSearchParams(params || {}).toString();
  }
  let response;
  let text;
  try {
    // No redirects: a hop to another host would carry the token with it.
    response = await timed((signal) => safeFetch(url.toString(), { ...init, signal }, { fetchImpl, lookup, maxRedirects: 0 }));
    text = await response.text();
  } catch (error) {
    if (error instanceof CultureError) throw error;
    // Sent or not, nobody knows: the caller leaves the post "posting" for a person to check.
    throw Object.assign(fail("post_unknown", `${nameOf(network)} did not answer in time.`, 504), { unknown: method !== "GET" });
  }
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  if (response.status >= 300 || !body || body.error) throw graphError(body, response.status, network, account.accessToken);
  return body;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Wait until Meta has fetched a container's image. */
async function containerReady(account, apiVersion, id, { wait = sleep, tries = 20, everyMs = 3000, ...net }) {
  for (let i = 0; i < tries; i += 1) {
    const { status_code: code } = await graph(account, apiVersion, "instagram", "GET", id, { fields: "status_code" }, net);
    if (code === "FINISHED") return;
    if (code === "ERROR" || code === "EXPIRED") throw fail("post_failed", `Instagram could not use the image (${code}). Check that it is a JPEG between 4:5 and 1.91:1.`, 502);
    await wait(everyMs);
  }
  throw fail("post_failed", "Instagram was still fetching the image after a minute. Nothing was posted; try again.", 504);
}

export async function postInstagram({ account, apiVersion, urls, caption }, deps = {}) {
  if (urls.length > INSTAGRAM_LIMITS.slides) throw fail("too_many_slides", `Instagram takes ${INSTAGRAM_LIMITS.slides} slides; this graphic has ${urls.length}.`, 409);
  const call = (method, pathname, params) => graph(account, apiVersion, "instagram", method, pathname, params, deps);
  let container;
  if (urls.length === 1) {
    container = (await call("POST", `${account.id}/media`, { image_url: urls[0], caption })).id;
  } else {
    const children = [];
    for (const url of urls) {
      const child = (await call("POST", `${account.id}/media`, { image_url: url, is_carousel_item: "true" })).id;
      await containerReady(account, apiVersion, child, deps);
      children.push(child);
    }
    container = (await call("POST", `${account.id}/media`, { media_type: "CAROUSEL", children: children.join(","), caption })).id;
  }
  await containerReady(account, apiVersion, container, deps);
  // Everything before this line made nothing public. This call does.
  const { id } = await call("POST", `${account.id}/media_publish`, { creation_id: container });
  let permalink = null;
  try {
    permalink = (await call("GET", id, { fields: "permalink" })).permalink || null;
  } catch {
    permalink = null; // posted all the same: the link is a convenience
  }
  return { remoteId: String(id), permalink };
}

export async function postFacebook({ account, apiVersion, urls, caption }, deps = {}) {
  const call = (method, pathname, params) => graph(account, apiVersion, "facebook", method, pathname, params, deps);
  let id;
  if (urls.length === 1) {
    const photo = await call("POST", `${account.id}/photos`, { url: urls[0], caption });
    id = photo.post_id || photo.id;
  } else {
    const attached = {};
    for (const [i, url] of urls.entries()) {
      const photo = await call("POST", `${account.id}/photos`, { url, published: "false" });
      attached[`attached_media[${i}]`] = JSON.stringify({ media_fbid: String(photo.id) });
    }
    id = (await call("POST", `${account.id}/feed`, { message: caption, ...attached })).id;
  }
  let permalink = null;
  try {
    permalink = (await call("GET", id, { fields: "permalink_url" })).permalink_url || null;
  } catch {
    permalink = null;
  }
  return { remoteId: String(id), permalink };
}

const SENDERS = { instagram: postInstagram, facebook: postFacebook };

/**
 * Post one approved graphic to one network. Returns the stored post. Throws a
 * CultureError before anything is sent when the graphic cannot go out; once
 * the network has been called, the outcome is on the post (posted or failed).
 */
export async function postAsset({ teamId, tenantId, asset, network, userId, retry = false, accounts, deps = {} }) {
  if (!NETWORK_KEYS.includes(network)) throw fail("unknown_network", `Posting goes to ${NETWORK_KEYS.join(" or ")}.`, 400, "networks");
  if (!asset) throw fail("not_found", "Graphic not found.", 404);
  if (asset.status !== "approved" && asset.status !== "exported") throw fail("not_approved", "Only an approved graphic can be posted. Approve it in Review first.", 409);
  const saved = accounts || postingAccounts(tenantId);
  const account = saved[network];
  if (!account) throw fail("posting_not_set_up", `${nameOf(network)} is not connected for this desk. ${HOW}`, 409);
  const caption = captionFor(asset, network);
  const article = await store.getArticleForItem({ teamId, tenantId, itemId: asset.itemId });
  const urls = hostedUrls(asset, article);
  if (!urls.length) {
    throw fail("not_hosted", "This graphic has no public address yet. A network fetches the image from the journal, so write the story's article, approve it, publish its folder with this graphic approved, and post once the site has deployed.", 409);
  }
  await assertLive(urls, deps);

  const claim = await store.claimPost({ teamId, tenantId, assetId: asset.id, network, account: account.label, caption, imageUrls: urls, userId, retry });
  if (claim.taken) {
    const t = claim.taken;
    if (t.status === "posted") throw fail("already_posted", `This graphic is already on ${nameOf(network)}${t.permalink ? `: ${t.permalink}` : ""}.`, 409);
    throw fail("post_in_doubt", `An earlier post of this graphic to ${nameOf(network)} did not finish, so it may or may not be public. Look at ${t.account || "the account"} first; if it is not there, post again.`, 409);
  }
  try {
    const sent = await SENDERS[network]({ account, apiVersion: saved.apiVersion, urls, caption }, deps);
    return await store.finishPost({ teamId, tenantId, id: claim.id, status: "posted", ...sent });
  } catch (error) {
    // No answer to a call that may have published: leave it "posting", for a person to check.
    if (error.unknown) return { ...claim, error: `${error.message} It may or may not be public: look at ${account.label} before posting again.` };
    return await store.finishPost({ teamId, tenantId, id: claim.id, status: "failed", error: error instanceof CultureError ? error.message : "The post failed." });
  }
}

/** A post as the window shows it. */
export const postView = (p) => ({ id: p.id, assetId: p.assetId, network: p.network, status: p.status, account: p.account, permalink: p.permalink, error: p.error, postedAt: p.postedAt, updatedAt: p.updatedAt });
