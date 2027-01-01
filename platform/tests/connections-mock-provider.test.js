// Connected accounts: the mock provider and the gates in front of what a
// provider returns (capabilities and metric names).

import assert from "node:assert/strict";
import test from "node:test";
import { CAPABILITY_KEYS, grantsAllow, normalizeGrants } from "../lib/connections/capabilities.js";
import { cleanMetrics } from "../lib/connections/metrics.js";
import { getProvider, PROVIDER_KEYS, providerAvailable, ProviderError } from "../lib/connections/providers/index.js";
import { mockProvider, mockToken } from "../lib/connections/providers/mock.js";

const now = new Date("2027-01-01T12:00:00Z");
const later = new Date("2027-01-09T12:00:00Z");

test("the registry has the mock, and names instagram without pretending to have it", () => {
  assert.deepEqual(PROVIDER_KEYS, ["mock", "instagram"]);
  assert.equal(getProvider("mock"), mockProvider);
  assert.equal(providerAvailable("instagram"), false);
  assert.throws(() => getProvider("instagram"), (error) => error instanceof ProviderError && error.kind === "unavailable");
});

test("the contract is read-only: a provider has no call that writes", () => {
  // Two calls sign a creator in and four read. Adding a call that posts,
  // messages or advertises is a decision for the owner, and it fails here first.
  const calls = Object.keys(mockProvider).filter((name) => typeof mockProvider[name] === "function");
  assert.deepEqual(calls.sort(), ["authorizeUrl", "exchangeCode", "fetchAccount", "fetchAccountInsights", "fetchMedia", "fetchMediaInsights", "scopesFor"]);
});

test("the same account gives the same posts, and a post keeps its id and date as days pass", async () => {
  const token = mockToken("ava-stone");
  const first = await mockProvider.fetchMedia({ token, now, limit: 10 });
  assert.equal(first.length, 10);
  assert.deepEqual(await mockProvider.fetchMedia({ token: mockToken("ava-stone"), now, limit: 10 }), first, "another sign-in, same posts");
  const week = await mockProvider.fetchMedia({ token, now: later, limit: 14 });
  for (const post of first) assert.deepEqual(week.find((p) => p.id === post.id), post);
  assert.ok(week.some((p) => !first.find((f) => f.id === p.id)), "new posts appear");
  assert.notDeepEqual((await mockProvider.fetchMedia({ token: mockToken("ben-okoro"), now, limit: 10 })).map((p) => p.id), first.map((p) => p.id));
  for (const post of first) {
    assert.ok(Date.parse(post.postedAt) <= now.getTime(), "nothing is posted in the future");
    assert.match(post.permalink, /^https:\/\/social\.example\/ava-stone\/p\//);
    assert.ok(["post", "carousel", "video", "reel"].includes(post.kind));
  }
  assert.deepEqual(first.map((p) => p.postedAt), [...first.map((p) => p.postedAt)].sort().reverse(), "newest first");
});

test("numbers only grow, and every one of them survives the metric gate", async () => {
  const token = mockToken("ava-stone");
  const media = await mockProvider.fetchMedia({ token, now, limit: 8 });
  const ids = media.map((m) => m.id);
  const then = await mockProvider.fetchMediaInsights({ token, now, mediaIds: [...ids, "not-a-post"] });
  const after = await mockProvider.fetchMediaInsights({ token, now: later, mediaIds: ids });
  assert.deepEqual(Object.keys(then).sort(), [...ids].sort(), "an unknown post is left out");
  for (const id of ids) {
    assert.ok(after[id].reach >= then[id].reach);
    assert.deepEqual(cleanMetrics("media", then[id]), then[id]);
    assert.equal(then[id].interactions, then[id].likes + then[id].comments + then[id].shares + then[id].saves + then[id].reposts);
  }
  const account = await mockProvider.fetchAccountInsights({ token, now });
  assert.deepEqual(cleanMetrics("account", account), account);
  assert.deepEqual(Object.keys(account.audience), ["age", "gender", "country", "city"]);
  assert.equal((await mockProvider.fetchAccount({ token })).name, "Ava Stone");
});

test("the two failing accounts fail the way a network does", async () => {
  await assert.rejects(mockProvider.fetchAccount({ token: mockToken("expired-casey") }), (error) => error instanceof ProviderError && error.kind === "token");
  await assert.rejects(mockProvider.fetchMedia({ token: mockToken("down-casey"), now }), (error) => error.kind === "unavailable");
  for (const token of ["", "mock.only-two", "real.ava-stone.abc", "mock.a b.abc"]) {
    await assert.rejects(mockProvider.fetchAccount({ token }), (error) => error.kind === "token" && !error.message.includes(token || "\u0000"));
  }
});

test("capabilities: unknown keys are refused and sharing needs reading", () => {
  assert.deepEqual(CAPABILITY_KEYS, ["content.read", "insights.read", "insights.share"]);
  assert.deepEqual(normalizeGrants(["insights.read", "content.read", "content.read"]), ["content.read", "insights.read"]);
  assert.deepEqual(normalizeGrants(null), []);
  assert.throws(() => normalizeGrants(["content.publish"]), /Unknown capability/);
  assert.throws(() => normalizeGrants(["insights.share"]), /needs "insights.read"/);
  assert.equal(grantsAllow(["content.read"], "insights.read"), false);
  assert.deepEqual(mockProvider.scopesFor(["content.read", "insights.read", "insights.share"]), ["mock.content", "mock.insights"]);
});

test("the metric gate drops what it does not know", () => {
  assert.deepEqual(
    cleanMetrics("media", { reach: 10.6, likes: -1, views: "12", saves: Number.NaN, followers: 5, avgWatchMs: 4000, access_token: "x" }),
    { reach: 11, avgWatchMs: 4000 }
  );
  const many = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`City ${i}`, i]));
  const cleaned = cleanMetrics("account", { followers: 100, avgWatchMs: 1, audience: { city: many, age: { "18-24": "lots" }, income: { high: 1 } } });
  assert.equal(cleaned.followers, 100);
  assert.equal("avgWatchMs" in cleaned, false);
  assert.equal(Object.keys(cleaned.audience.city).length, 45);
  assert.equal(Object.keys(cleaned.audience.city)[0], "City 59", "the largest are the ones kept");
  assert.deepEqual(Object.keys(cleaned.audience), ["city"]);
  assert.deepEqual(cleanMetrics("account", null), {});
});
