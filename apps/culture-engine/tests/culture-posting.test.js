// Culture Engine: posting. An approved graphic goes to the desk's own social
// account from the address the journal serves it at, once, and only when a
// person asks from the app window. Meta is always a fake here: no test posts.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "culture-posting-"));
process.env.CULTURE_DATA_DIR = dataDir;

const { applySchema } = await import("../lib/db.js");
const store = await import("../lib/store.js");
const { cleanArticle, journalFolder } = await import("../lib/articles.js");
const { INSTAGRAM_LIMITS, NETWORK_KEYS, assertLive, captionFor, hostedUrls, postAsset, postFacebook, postInstagram, postingAccounts, postingStatus } = await import("../lib/posting.js");
const { cultureSettingsForTenant } = await import("../lib/settings.js");
const { influenceJournalProfile } = await import("../profiles/influence-journal.js");
const { isPostingRoute, refuse } = await import("../server/server.mjs");
const { TOOLS } = await import("../mcp/tools.mjs");
const { CHAT_DESK_TOOLS } = await import("../lib/chatTools.js");

const db = new PGlite();
await applySchema(db);
store.__setCultureDbForTests(db);
after(() => {
  store.__setCultureDbForTests(null);
  rmSync(dataDir, { recursive: true, force: true });
});

const scope = { teamId: "local", tenantId: "influence-journal" };
const settings = cultureSettingsForTenant(influenceJournalProfile);
const TOKEN = "EAAB-secret-token-0123456789";
const accounts = {
  apiVersion: "v27.0",
  instagram: { id: "17840000000000001", accessToken: TOKEN, label: "@journal" },
  facebook: { id: "102000000000001", accessToken: TOKEN, label: "Journal Page" }
};
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const lookup = async () => [{ address: "157.240.1.1", family: 4 }];
const reply = (body, status = 200, type = "application/json") => new Response(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body), { status, headers: { "content-type": type } });

/** A fake internet: the journal serves JPEGs, Meta answers by path. Every call is kept. */
function net({ live = true, meta = {} } = {}) {
  const calls = [];
  const fetchImpl = async (raw, init = {}) => {
    const url = new URL(raw);
    const params = init.body ? Object.fromEntries(new URLSearchParams(init.body)) : Object.fromEntries(url.searchParams);
    calls.push({ method: init.method || "GET", host: url.host, path: url.pathname, params, auth: init.headers?.authorization, redirect: init.redirect, raw: String(raw) });
    if (url.host === "dgtlinfluence.com") return live ? reply(JPEG, 200, "image/jpeg") : reply("not found", 404, "text/html");
    assert.equal(url.host, "graph.facebook.com", "a token goes to Meta's Graph host and nowhere else");
    const name = url.pathname.replace("/v27.0/", "");
    const answer = meta[`${init.method || "GET"} ${name}`] ?? meta[name];
    if (typeof answer === "function") return answer(params, calls);
    if (answer !== undefined) return answer instanceof Response ? answer : reply(answer);
    if (name.endsWith("/media")) return reply({ id: `container${calls.filter((c) => c.path.endsWith("/media")).length}` });
    if (name.endsWith("/media_publish")) return reply({ id: "ig_post_1" });
    if (name.endsWith("/photos")) return reply({ id: `photo${calls.filter((c) => c.path.endsWith("/photos")).length}`, post_id: "page_post_1" });
    if (name.endsWith("/feed")) return reply({ id: "page_post_2" });
    if (params.fields === "status_code") return reply({ status_code: "FINISHED" });
    if (params.fields === "permalink") return reply({ permalink: "https://www.instagram.com/p/abc/" });
    if (params.fields === "permalink_url") return reply({ permalink_url: "https://www.facebook.com/1/posts/2" });
    return reply({ error: { message: "unexpected call", code: 1 } }, 400);
  };
  return { calls, deps: { fetchImpl, lookup, wait: async () => {} } };
}

let seq = 0;
/** A story with an exported article and graphics: an approved post, an approved three-slide carousel, and one still in Review. */
async function story() {
  seq += 1;
  const { item } = await store.createItem({ ...scope, item: { title: `Story ${seq}`, canonical_url: `https://news.example/s${seq}`, content_hash: `post-${seq}`, source_name: "Example News" } });
  const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");
  const payload = cleanArticle({ title: `A story worth posting ${seq}`, dek: "What changed.", description: "What changed and why it matters to creators.", section: "Platforms", body: [{ type: "p", text: words(170) }, { type: "p", text: words(170) }], sources: [{ name: "Example News", url: `https://news.example/s${seq}` }] }, { item, sections: settings.journal.sections });
  const { article } = await store.saveArticle({ ...scope, itemId: item.id, slug: `story-${seq}`, payload });
  const made = await store.createAssets({
    ...scope,
    itemId: item.id,
    packageId: `pkg_${seq}`,
    assets: [
      { asset_type: "post", template_key: "dgtl_signal", franchise: "the_signal", title: "Post", hook: "The fund pays for watch time now", payload: { hook: "The fund pays for watch time now", franchise_name: "The Signal" }, captions: { instagram: "Watch time is the new metric.", linkedin: "For LinkedIn and Facebook.", hashtags: "#creators #platforms" } },
      { asset_type: "carousel", template_key: "dgtl_carousel", franchise: "the_signal", title: "Carousel", hook: "Three things changed", payload: { hook: "Three things changed", slides: [{ heading: "One", body: "First." }, { heading: "Two", body: "Second." }], franchise_name: "The Signal" }, captions: { instagram: "Swipe for the three changes." } },
      { asset_type: "post", template_key: "dgtl_signal", franchise: "the_signal", title: "Waiting", hook: "Not signed off", payload: { hook: "Not signed off" }, captions: { instagram: "Not yet." } }
    ]
  });
  await store.updateAsset({ ...scope, id: made[0].id, status: "approved", userId: "local" });
  await store.updateAsset({ ...scope, id: made[1].id, status: "approved", userId: "local" });
  const assets = (await store.listAssets({ ...scope, itemId: item.id })).reverse();
  await store.setArticleStatus({ ...scope, id: article.id, status: "approved", userId: "local" });
  const folder = journalFolder(await store.getArticle({ ...scope, id: article.id }), { journal: settings.journal, settings, item, assets });
  const exported = await store.markArticleExported({ ...scope, id: article.id, media: folder.media });
  const fresh = (id) => store.getAsset({ ...scope, id });
  return { item, article: exported, folder, post: await fresh(made[0].id), carousel: await fresh(made[1].id), waiting: await fresh(made[2].id) };
}

test("accounts are read per desk from posting.json, and the page is told who but never the token", () => {
  const file = path.join(dataDir, "posting.json");
  assert.deepEqual(postingStatus("influence-journal", { file }).map((n) => [n.key, n.ready]), [["instagram", false], ["facebook", false]]);
  writeFileSync(file, JSON.stringify({ desks: { "influence-journal": { instagram: { igUserId: "17840000000000001", accessToken: TOKEN, handle: "@journal" }, facebook: { pageId: "not-a-number", accessToken: TOKEN } }, other: { instagram: { igUserId: "17840000000000002", accessToken: "x" } } } }));
  const saved = postingAccounts("influence-journal", { file });
  assert.equal(saved.apiVersion, "v27.0");
  assert.deepEqual(saved.instagram, { id: "17840000000000001", accessToken: TOKEN, label: "@journal" });
  assert.equal(saved.facebook, undefined, "a page id that is not a number is not an account");
  const status = postingStatus("influence-journal", { file });
  assert.deepEqual(status[0], { key: "instagram", name: "Instagram", ready: true, account: "@journal" });
  assert.match(status[1].reason, /Facebook is not connected for this desk/);
  assert.ok(!JSON.stringify(status).includes(TOKEN));
  assert.equal(postingAccounts("dgtl-group", { file }).instagram, undefined, "one desk never posts as another");
  rmSync(file);
});

test("the caption is the graphic's own for the network, with its hashtags, inside Instagram's limits", async () => {
  const s = await story();
  assert.equal(captionFor(s.post, "instagram"), "Watch time is the new metric.\n\n#creators #platforms");
  assert.equal(captionFor(s.post, "facebook"), "For LinkedIn and Facebook.\n\n#creators #platforms");
  assert.equal(captionFor(s.carousel, "facebook"), "Swipe for the three changes.");
  assert.throws(() => captionFor({ captions: { linkedin: "Only LinkedIn." } }, "instagram"), (e) => e.code === "no_caption");
  assert.throws(() => captionFor({ captions: { instagram: "x".repeat(INSTAGRAM_LIMITS.caption + 1) } }, "instagram"), (e) => e.code === "caption_too_long");
  assert.throws(() => captionFor({ captions: { instagram: Array.from({ length: 31 }, (_, i) => `#tag${i}`).join(" ") } }, "instagram"), (e) => e.code === "too_many_hashtags");
  assert.throws(() => captionFor({ captions: { instagram: Array.from({ length: 21 }, (_, i) => `@name${i}`).join(" ") } }, "instagram"), (e) => e.code === "too_many_mentions");
});

test("a graphic has a public address only from its story's exported article", async () => {
  const s = await story();
  assert.deepEqual(hostedUrls(s.post, s.article), [`https://dgtlinfluence.com/articles/${s.article.slug}/media/social/01-post.jpg`]);
  assert.equal(hostedUrls(s.carousel, s.article).length, s.folder.media.filter((m) => m.assetId === s.carousel.id).length);
  assert.ok(hostedUrls(s.carousel, s.article).length > 1);
  assert.deepEqual(hostedUrls(s.waiting, s.article), [], "a graphic that was not approved at export is not hosted");
  assert.deepEqual(hostedUrls(s.post, { ...s.article, status: "approved" }), []);
  assert.deepEqual(hostedUrls(s.post, null), []);
});

test("the address must answer with a JPEG before anything is sent", async () => {
  await assertLive(["https://dgtlinfluence.com/a.jpg"], net().deps);
  await assert.rejects(assertLive(["https://dgtlinfluence.com/a.jpg"], net({ live: false }).deps), (e) => e.code === "not_live" && /answered 404/.test(e.message));
  const html = { fetchImpl: async () => reply("<html>", 200, "text/html"), lookup };
  await assert.rejects(assertLive(["https://dgtlinfluence.com/a.jpg"], html), (e) => e.code === "not_live");
  const local = { fetchImpl: async () => reply(JPEG, 200, "image/jpeg") };
  await assert.rejects(assertLive(["http://127.0.0.1:8791/a.jpg"], local), (e) => e.code === "not_live", "a private address is never read");
});

test("Instagram: one image is a container, then a publish; the token rides in a header to Meta only", async () => {
  const { calls, deps } = net();
  const out = await postInstagram({ account: accounts.instagram, apiVersion: "v27.0", urls: ["https://dgtlinfluence.com/a.jpg"], caption: "Hello" }, deps);
  assert.deepEqual(out, { remoteId: "ig_post_1", permalink: "https://www.instagram.com/p/abc/" });
  assert.deepEqual(calls.map((c) => `${c.method} ${c.path}`), [
    "POST /v27.0/17840000000000001/media",
    "GET /v27.0/container1",
    "POST /v27.0/17840000000000001/media_publish",
    "GET /v27.0/ig_post_1"
  ]);
  assert.deepEqual(calls[0].params, { image_url: "https://dgtlinfluence.com/a.jpg", caption: "Hello" });
  assert.deepEqual(calls[2].params, { creation_id: "container1" });
  for (const call of calls) {
    assert.equal(call.auth, `Bearer ${TOKEN}`);
    assert.ok(!call.raw.includes(TOKEN), "the token is never in a URL");
    assert.equal(call.redirect, "manual");
  }
});

test("Instagram: a carousel is one container per slide, then one over them, and waits for each", async () => {
  let asked = 0;
  const { calls, deps } = net({ meta: { container1: () => reply({ status_code: (asked += 1) < 3 ? "IN_PROGRESS" : "FINISHED" }) } });
  const urls = [1, 2, 3].map((n) => `https://dgtlinfluence.com/c-${n}.jpg`);
  await postInstagram({ account: accounts.instagram, apiVersion: "v27.0", urls, caption: "Swipe" }, deps);
  const posts = calls.filter((c) => c.method === "POST");
  assert.deepEqual(posts.slice(0, 3).map((c) => c.params), urls.map((image_url) => ({ image_url, is_carousel_item: "true" })));
  assert.deepEqual(posts[3].params, { media_type: "CAROUSEL", children: "container1,container2,container3", caption: "Swipe" });
  assert.deepEqual(posts[4].params, { creation_id: "container4" });
  assert.equal(asked, 3, "the first slide was asked about until Meta had fetched it");
  await assert.rejects(postInstagram({ account: accounts.instagram, apiVersion: "v27.0", urls: Array.from({ length: 21 }, (_, i) => `https://dgtlinfluence.com/${i}.jpg`), caption: "x" }, deps), (e) => e.code === "too_many_slides");
});

test("Instagram: an image Meta cannot use stops before the publish call", async () => {
  const { calls, deps } = net({ meta: { container1: { status_code: "ERROR" } } });
  await assert.rejects(postInstagram({ account: accounts.instagram, apiVersion: "v27.0", urls: ["https://dgtlinfluence.com/a.jpg"], caption: "x" }, deps), (e) => e.code === "post_failed");
  assert.ok(!calls.some((c) => c.path.endsWith("/media_publish")));
});

test("Facebook: one photo with its caption; several slides are unpublished photos on one feed post", async () => {
  const one = net();
  assert.deepEqual(await postFacebook({ account: accounts.facebook, apiVersion: "v27.0", urls: ["https://dgtlinfluence.com/a.jpg"], caption: "Hello" }, one.deps), { remoteId: "page_post_1", permalink: "https://www.facebook.com/1/posts/2" });
  assert.deepEqual(one.calls[0].params, { url: "https://dgtlinfluence.com/a.jpg", caption: "Hello" });
  const many = net();
  const out = await postFacebook({ account: accounts.facebook, apiVersion: "v27.0", urls: ["https://dgtlinfluence.com/a.jpg", "https://dgtlinfluence.com/b.jpg"], caption: "Two" }, many.deps);
  assert.equal(out.remoteId, "page_post_2");
  const posts = many.calls.filter((c) => c.method === "POST");
  assert.deepEqual(posts.map((c) => c.path), ["/v27.0/102000000000001/photos", "/v27.0/102000000000001/photos", "/v27.0/102000000000001/feed"]);
  assert.equal(posts[0].params.published, "false");
  assert.deepEqual(posts[2].params, { message: "Two", "attached_media[0]": '{"media_fbid":"photo1"}', "attached_media[1]": '{"media_fbid":"photo2"}' });
});

test("a graphic is posted once: the second ask is refused with the link", async () => {
  const s = await story();
  const { calls, deps } = net();
  const post = await postAsset({ ...scope, asset: s.post, network: "instagram", userId: "local", accounts, deps });
  assert.equal(post.status, "posted");
  assert.equal(post.account, "@journal");
  assert.equal(post.permalink, "https://www.instagram.com/p/abc/");
  assert.equal(post.postedBy, "local");
  assert.deepEqual(post.imageUrls, hostedUrls(s.post, s.article));
  assert.equal(calls[0].host, "dgtlinfluence.com", "the address is read before Meta is called");
  const before = calls.length;
  await assert.rejects(postAsset({ ...scope, asset: s.post, network: "instagram", accounts, deps }), (e) => e.code === "already_posted" && /instagram\.com\/p\/abc/.test(e.message));
  await assert.rejects(postAsset({ ...scope, asset: s.post, network: "instagram", retry: true, accounts, deps }), (e) => e.code === "already_posted", "retry never posts a posted graphic again");
  assert.ok(!calls.slice(before).some((c) => c.host === "graph.facebook.com"));
  // The other network is its own slot.
  assert.equal((await postAsset({ ...scope, asset: s.post, network: "facebook", accounts, deps })).status, "posted");
  assert.deepEqual((await store.listPosts({ ...scope, assetIds: [s.post.id] })).map((p) => p.network).sort(), ["facebook", "instagram"]);
  assert.deepEqual(await store.listPosts({ teamId: "local", tenantId: "dgtl-group" }), []);
});

test("nothing is sent for a graphic that is not approved, not connected, not hosted or not live", async () => {
  const s = await story();
  const { calls, deps } = net();
  const meta = () => calls.filter((c) => c.host === "graph.facebook.com").length;
  await assert.rejects(postAsset({ ...scope, asset: s.waiting, network: "instagram", accounts, deps }), (e) => e.code === "not_approved");
  await assert.rejects(postAsset({ ...scope, asset: s.post, network: "instagram", accounts: { apiVersion: "v27.0" }, deps }), (e) => e.code === "posting_not_set_up");
  await assert.rejects(postAsset({ ...scope, asset: s.post, network: "instagram", deps }), (e) => e.code === "posting_not_set_up", "with no posting.json there is no account");
  await assert.rejects(postAsset({ ...scope, asset: s.post, network: "threads", accounts, deps }), (e) => e.code === "unknown_network");
  await assert.rejects(postAsset({ ...scope, asset: s.post, network: "instagram", accounts, deps: net({ live: false }).deps }), (e) => e.code === "not_live");
  // A story whose article was never exported has no address.
  const { item } = await store.createItem({ ...scope, item: { title: "No article", canonical_url: "https://news.example/none", content_hash: "post-none", source_name: "Example News" } });
  const [bare] = await store.createAssets({ ...scope, itemId: item.id, packageId: "pkg_none", assets: [{ asset_type: "post", template_key: "dgtl_signal", title: "Post", hook: "h", payload: { hook: "h" }, captions: { instagram: "c" } }] });
  await store.updateAsset({ ...scope, id: bare.id, status: "approved", userId: "local" });
  await assert.rejects(postAsset({ ...scope, asset: await store.getAsset({ ...scope, id: bare.id }), network: "instagram", accounts, deps }), (e) => e.code === "not_hosted");
  assert.equal(meta(), 0);
  assert.deepEqual(await store.listPosts({ ...scope, assetIds: [s.post.id, s.waiting.id, bare.id] }), []);
});

test("a post Meta refuses is kept as failed, without the token, and can be tried again", async () => {
  const s = await story();
  const refused = net({ meta: { "POST 17840000000000001/media": reply({ error: { message: `Invalid OAuth access token ${TOKEN}`, code: 100 } }, 400) } });
  const failed = await postAsset({ ...scope, asset: s.post, network: "instagram", accounts, deps: refused.deps });
  assert.equal(failed.status, "failed");
  assert.match(failed.error, /Instagram did not take the post\. Meta said: Invalid OAuth access token \[token\] \(code 100\)/);
  assert.ok(!JSON.stringify(failed).includes(TOKEN));
  const expired = await postAsset({ ...scope, asset: s.post, network: "instagram", accounts, deps: net({ meta: { "POST 17840000000000001/media": reply({ error: { message: "expired", code: 190 } }, 400) } }).deps });
  assert.match(expired.error, /access token has expired or was revoked/);
  assert.equal(expired.id, failed.id, "a retry reuses the graphic's one slot");
  const again = await postAsset({ ...scope, asset: s.post, network: "instagram", accounts, deps: net().deps });
  assert.equal(again.status, "posted");
  assert.equal(again.error, null);
  assert.equal((await store.listPosts({ ...scope, assetIds: [s.post.id] })).length, 1);
});

test("a publish call with no answer leaves the post in doubt until a person says to try again", async () => {
  const s = await story();
  const silent = net({ meta: { "POST 17840000000000001/media_publish": () => { throw new Error("socket hang up"); } } });
  const doubt = await postAsset({ ...scope, asset: s.post, network: "instagram", accounts, deps: silent.deps });
  assert.equal(doubt.status, "posting");
  assert.match(doubt.error, /may or may not be public: look at @journal/);
  const { calls, deps } = net();
  await assert.rejects(postAsset({ ...scope, asset: s.post, network: "instagram", accounts, deps }), (e) => e.code === "post_in_doubt");
  assert.ok(!calls.some((c) => c.host === "graph.facebook.com"));
  assert.equal((await postAsset({ ...scope, asset: s.post, network: "instagram", retry: true, accounts, deps })).status, "posted");
});

test("posting is the window's alone: the MCP token is refused, and no tool or chat tool posts", () => {
  const PORT = 8791;
  const SESSION = "s".repeat(48);
  const MCP = "m".repeat(48);
  const req = (method, url, headers) => ({ method, url, headers: { host: `127.0.0.1:${PORT}`, ...headers } });
  const bearer = { authorization: `Bearer ${MCP}` };
  const cookie = { cookie: `ce_session_${PORT}=${SESSION}` };
  assert.deepEqual(refuse(req("POST", "/api/posts?tenantId=influence-journal", bearer), PORT, SESSION, MCP), [403, "Posting is for the app window only."]);
  assert.equal(refuse(req("POST", "/api/posts", bearer), PORT, SESSION, MCP)?.[0], 403);
  assert.equal(refuse(req("GET", "/api/posts?tenantId=influence-journal", bearer), PORT, SESSION, MCP), null, "a tool may read what was posted");
  assert.equal(refuse(req("POST", "/api/posts?tenantId=influence-journal", cookie), PORT, SESSION, MCP), null);
  assert.equal(isPostingRoute("POST", "/api/postscript"), false);
  assert.deepEqual(NETWORK_KEYS, ["instagram", "facebook"]);
  for (const name of [...TOOLS.map((t) => t.name), ...CHAT_DESK_TOOLS]) assert.ok(!/post(?!er)|publish_to|share/.test(name.replace("culture_publish_article", "")), `${name} must not post`);
});
