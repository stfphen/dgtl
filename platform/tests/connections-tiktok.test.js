// Connected accounts: the TikTok provider against a fake fetch, the webhook
// signature, and the creator's session. No network is touched.

import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { ProviderError } from "../lib/connections/providers/errors.js";
import { tiktokProvider, verifyTiktokWebhook } from "../lib/connections/providers/tiktok.js";
import { signConnectTx, signCreatorSession, verifyConnectTx, verifyCreatorSession } from "../lib/connections/session.js";
import { callbackUrl } from "../lib/connections/config.js";

const env = { TIKTOK_CLIENT_KEY: "ck_test", TIKTOK_CLIENT_SECRET: "cs_super_secret" };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const ok = (data) => json({ data, error: { code: "ok", message: "", log_id: "x" } });

function fake(handler) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init);
  };
  return { calls, fetchImpl };
}

test("the authorize address carries the key, the scopes and the state, and never the secret", () => {
  const url = new URL(tiktokProvider.authorizeUrl({ redirectUri: "https://os.example/api/connect/tiktok/callback", state: "st4te", grants: ["content.read", "insights.read"] }, { env }));
  assert.equal(url.origin + url.pathname, "https://www.tiktok.com/v2/auth/authorize/");
  assert.equal(url.searchParams.get("client_key"), "ck_test");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("scope"), "user.info.basic,user.info.profile,video.list,user.info.stats");
  assert.equal(url.searchParams.get("state"), "st4te");
  assert.ok(!url.toString().includes("cs_super_secret"));
  assert.throws(() => tiktokProvider.authorizeUrl({ redirectUri: "https://x", state: "s", grants: [] }, { env: {} }), ProviderError);
  // Read-only: no scope that writes is ever asked for.
  assert.ok(!tiktokProvider.scopesFor(["content.read", "insights.read", "insights.share"]).some((scope) => /upload|publish|manage/.test(scope)));
});

test("the code is traded for tokens in a form body sent to TikTok only", async () => {
  const { calls, fetchImpl } = fake(() => json({ access_token: "act.1", expires_in: 7200, refresh_token: "rft.1", refresh_expires_in: 15552000, open_id: "open_1", scope: "user.info.basic,video.list", token_type: "Bearer" }));
  const now = () => new Date("2027-01-01T00:00:00Z");
  const result = await tiktokProvider.exchangeCode({ code: "c0de", redirectUri: "https://os.example/cb" }, { env, fetchImpl, now });
  assert.deepEqual(result, {
    tokens: { token: "act.1", expiresAt: "2027-01-01T02:00:00.000Z", refreshToken: "rft.1", refreshExpiresAt: "2027-06-30T00:00:00.000Z" },
    accountId: "open_1",
    scopes: ["user.info.basic", "video.list"]
  });
  assert.equal(calls[0].url, "https://open.tiktokapis.com/v2/oauth/token/");
  assert.equal(calls[0].init.redirect, "error");
  const body = new URLSearchParams(calls[0].init.body);
  assert.deepEqual([body.get("grant_type"), body.get("client_secret"), body.get("code")], ["authorization_code", "cs_super_secret", "c0de"]);
  assert.ok(!calls[0].url.includes("cs_super_secret"));
});

test("a refresh returns the rotated pair", async () => {
  const { calls, fetchImpl } = fake(() => json({ access_token: "act.2", expires_in: 7200, refresh_token: "rft.2", refresh_expires_in: 100, open_id: "open_1", scope: "" }));
  const tokens = await tiktokProvider.refresh({ refreshToken: "rft.1" }, { env, fetchImpl });
  assert.deepEqual([tokens.token, tokens.refreshToken], ["act.2", "rft.2"]);
  assert.equal(new URLSearchParams(calls[0].init.body).get("grant_type"), "refresh_token");
});

test("profile, numbers and videos map onto the shared names, with no pictures asked for", async () => {
  const { calls, fetchImpl } = fake((url) => {
    if (url.includes("/v2/user/info/") && url.includes("follower_count")) return ok({ user: { follower_count: 12000, following_count: 300, likes_count: 450000, video_count: 88 } });
    if (url.includes("/v2/user/info/")) return ok({ user: { open_id: "open_1", display_name: "Ada L", username: "ada.l", bio_description: "Maker", is_verified: true } });
    return ok({ videos: [{ id: "v1", create_time: 1798761600, share_url: "https://www.tiktok.com/@ada.l/video/1", video_description: "first", duration: 21, like_count: 100, comment_count: 10, share_count: 5, view_count: 2000 }, { id: "v2", create_time: 1798675200, video_description: "", title: "second" }], has_more: false, cursor: 0 });
  });
  const ask = { token: "act.1", scopes: ["user.info.basic", "user.info.profile", "user.info.stats", "video.list"] };
  assert.deepEqual(await tiktokProvider.fetchAccount(ask, { fetchImpl }), { id: "open_1", username: "ada.l", name: "Ada L", profile: { bio: "Maker", verified: true, profileUrl: "https://www.tiktok.com/@ada.l" } });
  assert.deepEqual(await tiktokProvider.fetchAccountInsights(ask, { fetchImpl }), { followers: 12000, following: 300, likes: 450000, posts: 88 });
  const media = await tiktokProvider.fetchMedia({ ...ask, limit: 40 }, { fetchImpl });
  assert.deepEqual(media[0], { id: "v1", kind: "video", caption: "first", permalink: "https://www.tiktok.com/@ada.l/video/1", postedAt: "2027-01-01T00:00:00.000Z", metrics: { views: 2000, likes: 100, comments: 10, shares: 5, interactions: 115, durationMs: 21000 } });
  assert.deepEqual([media[1].caption, media[1].permalink, media[1].metrics.interactions], ["second", null, undefined]);

  for (const call of calls) {
    assert.ok(call.url.startsWith("https://open.tiktokapis.com/"));
    assert.equal(call.init.headers.authorization, "Bearer act.1");
    assert.ok(!call.url.includes("act.1"), "the token is never in an address");
    assert.doesNotMatch(call.url, /avatar|cover_image|embed/, "no creator pictures are requested");
  }
  assert.deepEqual(JSON.parse(calls[2].init.body), { max_count: 20 });
});

test("a scope the creator did not grant is not asked for", async () => {
  const { calls, fetchImpl } = fake(() => ok({ user: { open_id: "open_1", display_name: "Ada" } }));
  const ask = { token: "act.1", scopes: ["user.info.basic"] };
  assert.equal((await tiktokProvider.fetchAccount(ask, { fetchImpl })).username, null);
  assert.deepEqual(await tiktokProvider.fetchAccountInsights(ask, { fetchImpl }), {});
  assert.deepEqual(await tiktokProvider.fetchMedia(ask, { fetchImpl }), []);
  assert.equal(calls.length, 1);
  assert.ok(!calls[0].url.includes("username"));
});

test("videos are read page by page up to the limit", async () => {
  let page = 0;
  const { calls, fetchImpl } = fake(() => {
    page += 1;
    return ok({ videos: Array.from({ length: 20 }, (_, i) => ({ id: `p${page}-${i}`, create_time: 1798761600 - page * 100 - i })), has_more: true, cursor: 1798761600000 - page });
  });
  const media = await tiktokProvider.fetchMedia({ token: "act.1", limit: 30 }, { fetchImpl });
  assert.equal(media.length, 30);
  assert.equal(calls.length, 2);
  assert.deepEqual(JSON.parse(calls[1].init.body), { max_count: 10, cursor: 1798761599999 });
});

test("TikTok's errors become plain kinds, and no secret reaches a message", async () => {
  const kind = async (response, run = (fetchImpl) => tiktokProvider.fetchAccount({ token: "act.1" }, { fetchImpl })) => {
    try {
      await run(fake(() => response).fetchImpl);
    } catch (error) {
      assert.ok(error instanceof ProviderError);
      assert.doesNotMatch(error.message, /act\.1|cs_super_secret|c0de/);
      return error.kind;
    }
    return "none";
  };
  assert.equal(await kind(json({ error: { code: "access_token_invalid", message: "bad act.1" } }, 401)), "token");
  assert.equal(await kind(json({ error: { code: "scope_not_authorized", message: "no" } }, 401)), "scope");
  assert.equal(await kind(json({ error: { code: "rate_limit_exceeded", message: "slow" } }, 429)), "rate");
  assert.equal(await kind(json({ error: { code: "internal_error", message: "" } }, 500)), "unavailable");
  assert.equal(await kind(new Response("<html>", { status: 200 })), "bad_response");
  assert.equal(await kind(json({ error: "invalid_grant", error_description: "code c0de expired for cs_super_secret" }, 400), (fetchImpl) => tiktokProvider.exchangeCode({ code: "c0de", redirectUri: "https://x" }, { env, fetchImpl })), "token");
  assert.equal(await kind(json({ error: "invalid_request", error_description: "redirect mismatch cs_super_secret" }, 400), (fetchImpl) => tiktokProvider.exchangeCode({ code: "c0de", redirectUri: "https://x" }, { env, fetchImpl })), "bad_response");
  const thrown = async () => { throw new Error("socket hang up act.1"); };
  await assert.rejects(tiktokProvider.fetchAccount({ token: "act.1" }, { fetchImpl: thrown }), (error) => error.kind === "unavailable" && !error.message.includes("act.1"));
});

test("a webhook is accepted only with TikTok's signature, and only when fresh", async () => {
  const rawBody = JSON.stringify({ client_key: "ck_test", event: "authorization.removed", user_openid: "open_1", content: "{\"reason\":1}" });
  const t = 1798761600;
  const s = crypto.createHmac("sha256", "cs_super_secret").update(`${t}.${rawBody}`).digest("hex");
  const at = (seconds) => () => seconds * 1000;
  const check = (over = {}) => verifyTiktokWebhook({ header: `t=${t},s=${s}`, rawBody, clientSecret: "cs_super_secret", now: at(t + 10), ...over });
  assert.equal(await check(), true);
  assert.equal(await check({ rawBody: rawBody.replace("open_1", "open_2") }), false);
  assert.equal(await check({ clientSecret: "other" }), false);
  assert.equal(await check({ now: at(t + 74 * 3600) }), false);
  assert.equal(await check({ header: `t=${t},s=${"0".repeat(64)}` }), false);
  assert.equal(await check({ header: "" }), false);
  assert.equal(await check({ clientSecret: "" }), false);
});

test("a creator session and a sign-in transaction cannot stand in for each other", () => {
  const secret = "s".repeat(40);
  const session = signCreatorSession({ creatorId: "crt_1", teamId: "team_a", tenantSlug: "brand-a" }, secret, 1000);
  assert.equal(verifyCreatorSession(session, secret, 2000).creatorId, "crt_1");
  assert.equal(verifyCreatorSession(session, "t".repeat(40), 2000), null);
  assert.equal(verifyCreatorSession(session, secret, 1000 + 31 * 86_400_000), null, "expires");
  assert.equal(verifyConnectTx(session, secret, 2000), null, "a session is not a transaction");
  const tx = signConnectTx({ state: "abc", creatorId: "crt_1", teamId: "team_a" }, secret, 1000);
  assert.equal(verifyConnectTx(tx, secret, 2000).state, "abc");
  assert.equal(verifyCreatorSession(tx, secret, 2000), null, "a transaction is not a session");
  const [body, signature] = session.split(".");
  const forged = `${Buffer.from(JSON.stringify({ creatorId: "crt_2", teamId: "team_a", exp: 9e15 })).toString("base64url")}.${signature}`;
  assert.equal(verifyCreatorSession(forged, secret, 2000), null);
  assert.equal(verifyCreatorSession(`${body}.${signature}.x`, secret, 2000), null);
  assert.throws(() => signCreatorSession({ creatorId: "c", teamId: "t" }, "short"));
});

test("the callback address comes from configuration, never the Host header, outside local development", () => {
  assert.equal(callbackUrl("tiktok", "https://evil.example/api/connect/tiktok/start", { NODE_ENV: "production", CONNECTIONS_PUBLIC_URL: "https://os.example/x" }), "https://os.example/api/connect/tiktok/callback");
  assert.equal(callbackUrl("tiktok", "http://localhost:8088/api/connect/tiktok/start", { NODE_ENV: "development", PUBLIC_APP_URL: "https://os.example" }), "http://localhost:8088/api/connect/tiktok/callback");
  assert.equal(callbackUrl("tiktok", "http://localhost:8088/x", { NODE_ENV: "production", PUBLIC_APP_URL: "https://os.example" }), "https://os.example/api/connect/tiktok/callback");
  assert.throws(() => callbackUrl("tiktok", "https://evil.example/x", { NODE_ENV: "production" }));
});
