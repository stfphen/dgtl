// Culture Engine: Instagram through Meta's Business Discovery API (lib/instagram.js).
// No network: fetch is injected with answers shaped like Meta's documented ones
// (graph.facebook.com/v27.0, business_discovery, IG Media fields, 2026-12-13).

import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { applySchema } from "../lib/db.js";
import { followSources } from "../lib/follow.js";
import { discoveryUrl, fetchInstagram, instagramCredentials, instagramStatus, instagramUsername } from "../lib/instagram.js";
import { runPull, rightsNotesFor } from "../lib/pipeline.js";
import { cultureSettingsForTenant } from "../lib/settings.js";
import { isSocialPost } from "../lib/social.js";
import { __setCultureDbForTests, listItems, listSources, updateSource } from "../lib/store.js";
import { dgtlGroupProfile } from "../profiles/dgtl-group.js";

process.env.CULTURE_AI = "mock";
const db = new PGlite();
await applySchema(db);
__setCultureDbForTests(db);
after(() => __setCultureDbForTests(null));

const settings = cultureSettingsForTenant(dgtlGroupProfile);
const TOKEN = "EAAtesttoken123";
const credentials = { accessToken: TOKEN, igUserId: "17841400000000001", apiVersion: "v27.0" };
const now = new Date().toISOString();

const MEDIA = [
  { id: "1", caption: "New sculpture series opens Friday at the gallery downtown. Thank you to everyone who helped build it.", media_type: "IMAGE", media_product_type: "FEED", media_url: "https://scontent.cdninstagram.com/a.jpg", permalink: "https://www.instagram.com/p/AAA111/", timestamp: now, like_count: 5120, comments_count: 88 },
  { id: "2", caption: "🔥🔥", media_type: "VIDEO", media_product_type: "REELS", thumbnail_url: "https://scontent.cdninstagram.com/b.jpg", permalink: "https://www.instagram.com/reel/BBB222/", timestamp: now, like_count: 900, comments_count: 4 },
  { id: "3", caption: "#ad Partnered with a sparkling water brand for this one, use my code for 20% off.", media_type: "IMAGE", media_product_type: "FEED", media_url: "https://scontent.cdninstagram.com/c.jpg", permalink: "https://www.instagram.com/p/CCC333/", timestamp: now }
];

const requests = [];
const meta = (handler) => async (url) => {
  requests.push(url);
  const { status = 200, body } = handler(new URL(url));
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
};
const discovery = meta((url) => {
  const fields = url.searchParams.get("fields");
  const name = /business_discovery\.username\(([^)]+)\)/.exec(fields)?.[1];
  if (name === "studio.artist") return { body: { business_discovery: { username: "studio.artist", name: "Studio Artist", followers_count: 48210, media_count: 312, media: { data: MEDIA } }, id: credentials.igUserId } };
  if (name === "expired") return { status: 400, body: { error: { message: "Error validating access token: Session has expired", type: "OAuthException", code: 190 } } };
  return { status: 400, body: { error: { message: "Invalid user id", type: "OAuthException", code: 110, error_subcode: 2207013 } } };
});
const deps = { fetchImpl: discovery, lookup: async () => [{ address: "157.240.1.1", family: 4 }], credentials };

test("Instagram is set up from ~/.culture-engine/instagram.json or the environment, and the page never sees the token", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "ce-ig-"));
  const file = path.join(dir, "instagram.json");
  assert.equal(instagramCredentials({ env: {}, file }), null, "nothing set up");
  assert.equal(instagramStatus({ env: {}, file }).ready, false);
  assert.match(instagramStatus({ env: {}, file }).reason, /instagram\.json/);
  await writeFile(file, JSON.stringify({ accessToken: TOKEN, igUserId: "17841400000000001" }));
  assert.deepEqual(instagramCredentials({ env: {}, file }), { accessToken: TOKEN, igUserId: "17841400000000001", apiVersion: "v27.0" });
  const status = instagramStatus({ env: {}, file });
  assert.equal(status.ready, true);
  assert.doesNotMatch(JSON.stringify(status), /EAA/, "the status carries no token");
  assert.equal(instagramCredentials({ env: { INSTAGRAM_ACCESS_TOKEN: "EAAenv", INSTAGRAM_USER_ID: "17841400000000002" }, file }).igUserId, "17841400000000002", "the environment wins");
  assert.equal(instagramCredentials({ env: { INSTAGRAM_ACCESS_TOKEN: "x", INSTAGRAM_USER_ID: "not-an-id" }, file: null }), null);
});

test("an account is its @name or its profile link", () => {
  assert.equal(instagramUsername("@Studio.Artist"), "studio.artist");
  assert.equal(instagramUsername("https://www.instagram.com/studio.artist/?hl=en"), "studio.artist");
  assert.throws(() => instagramUsername("https://www.instagram.com/p/AAA111/"), /@name/);
  assert.throws(() => instagramUsername("https://example.com/studio"), /@name/);
  assert.throws(() => instagramUsername("two words"), /@name/);
  const url = discoveryUrl("studio.artist", credentials, 12);
  assert.ok(url.startsWith("https://graph.facebook.com/v27.0/17841400000000001?fields="));
  assert.match(decodeURIComponent(url), /business_discovery\.username\(studio\.artist\)\{username,name,followers_count,media_count,media\.limit\(12\)\{id,caption,/);
  assert.doesNotMatch(url, /EAA/, "the token is added only when the request is sent");
});

test("posts become stories: the caption is the headline, the post link is the source, the media is reference only", async () => {
  const { profile, drafts } = await fetchInstagram("@studio.artist", deps);
  assert.deepEqual(profile, { username: "studio.artist", name: "Studio Artist", followers: 48210, posts: 312 });
  assert.equal(drafts.length, 3);
  const [post, reel] = drafts;
  assert.equal(post.title, "New sculpture series opens Friday at the gallery downtown.");
  assert.equal(post.original_url, "https://www.instagram.com/p/AAA111/");
  assert.equal(post.author_or_channel, "Studio Artist (@studio.artist)");
  assert.match(post.raw_text, /Post on Instagram, 5120 likes, 88 comments\./);
  assert.equal(reel.thumbnail_url, "https://scontent.cdninstagram.com/b.jpg", "a video's thumbnail, not its file");
  assert.ok(isSocialPost(post.original_url) && isSocialPost(reel.original_url));
  assert.match(rightsNotesFor({ ...post, source_type: "instagram" }, {}), /never repost the media/);
  assert.match(requests.at(-1), /access_token=EAAtesttoken123/, "the token rides on the request to Meta only");
});

test("Meta's errors say what to do, and never repeat the token", async () => {
  const expired = await fetchInstagram("expired", deps).catch((e) => e);
  assert.equal(expired.code, "instagram_token");
  assert.match(expired.message, /invalid, expired or revoked/);
  const personal = await fetchInstagram("someones.personal", deps).catch((e) => e);
  assert.equal(personal.code, "handle_not_found");
  assert.match(personal.message, /only public Business and Creator accounts/i);
  for (const e of [expired, personal]) assert.doesNotMatch(e.message, /EAA/);
  const none = await fetchInstagram("studio.artist", { ...deps, credentials: false }).catch((e) => e);
  assert.equal(none.code, "instagram_not_set_up");
  assert.match(none.message, /instagram\.json/);
});

test("following an Instagram account saves a profile-link source; the pull reads it through the person path", async () => {
  const T = { teamId: "team_ig", tenantId: "tenant_ig" };
  const r = await followSources({ ...T, deps, input: { person: "Studio Artist", accounts: { instagram: "@studio.artist", tiktok: "@studio" }, mentions: false } });
  assert.deepEqual(r.added.map((s) => s.name), ["Studio Artist (Instagram)"]);
  assert.match(r.errors.find((e) => e.platform === "tiktok").error, /no public feed/);
  const [ig] = r.added;
  assert.equal(ig.sourceType, "instagram");
  assert.equal(ig.url, "https://www.instagram.com/studio.artist/");
  assert.equal(ig.rightsRiskLevel, "medium");
  assert.match(ig.notes, /48,210 followers\)\. Checked \d{4}-\d{2}-\d{2}: 3 posts/);
  assert.doesNotMatch(JSON.stringify(ig), /EAA/, "the source stores no token");
  const personal = await followSources({ ...T, deps, input: { person: "Someone", accounts: { instagram: "someones.personal" }, mentions: false } });
  assert.equal(personal.added.length, 0);
  assert.match(personal.errors[0].error, /only public Business and Creator accounts/i);

  for (const s of await listSources(T)) if (s.id !== ig.id) await updateSource({ ...T, id: s.id, patch: { is_active: false } });
  const run = await runPull({ ...T, settings, deps });
  assert.equal(run.status, "success");
  const items = await listItems(T);
  const by = (start) => items.find((i) => i.title.startsWith(start));
  assert.equal(by("New sculpture series").gate.verdict, "pass", "a followed artist's post needs no desk topic words");
  assert.equal(by("🔥").gate.code, "short_post");
  assert.equal(by("#ad").gate.verdict, "reject", "a paid post is still a paid post");
});
