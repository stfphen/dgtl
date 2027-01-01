// Connected accounts — the mock provider.
//
// Fixture data behind the provider contract (providers/index.js), so the
// store, the sync, the pages and the tests all run with no network and no
// account. Everything is worked out from the account id, so the same account
// gives the same posts on every call and on every machine; only the numbers
// drift upward with the date, the way a real account's do.
//
// A mock token is "mock.<accountId>.<nonce>". Two account ids misbehave on
// purpose, to exercise the failure paths:
//   an id starting "expired"  -> the token is refused (sign in again)
//   an id starting "down"     -> the network is unavailable
//
// It signs in without leaving the app: "authorizing" goes straight back to the
// callback with the handle as the code. It is offered only when
// CONNECTIONS_MOCK_PROVIDER=true, and never in production.
//
// Its links point at social.example, which is reserved and resolves nowhere.

import crypto from "node:crypto";
import { ProviderError } from "./errors.js";

const SCOPES = Object.freeze({
  "content.read": ["mock.content"],
  "insights.read": ["mock.insights"],
  "insights.share": []
});
const KINDS = ["reel", "post", "carousel", "reel", "video"];
const CAPTIONS = [
  "Studio day. New one soon.",
  "Behind the scenes from last week's shoot.",
  "Three takes, one keeper.",
  "Asked for a rooftop, got a parking garage. Works.",
  "Thank you for 10 years of this.",
  "Tour dates in the link.",
  "What we made with one light and a tarp."
];
const DAY_MS = 86_400_000;

/** A token for the mock account, as a sign-in would return one. */
export function mockToken(accountId) {
  return `mock.${accountId}.${crypto.randomBytes(6).toString("hex")}`;
}

function accountIdOf(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3 || parts[0] !== "mock" || !/^[a-z0-9_-]{3,40}$/i.test(parts[1])) {
    throw new ProviderError("token", "The mock network does not recognise this sign-in.");
  }
  if (parts[1].startsWith("expired")) throw new ProviderError("token", "The mock network says this sign-in has expired.");
  if (parts[1].startsWith("down")) throw new ProviderError("unavailable", "The mock network is not answering.");
  return parts[1];
}

/** A repeatable number in [0, 1) for a key. */
function chance(...key) {
  return crypto.createHash("sha256").update(key.join(":")).digest().readUInt32BE(0) / 2 ** 32;
}

const between = (low, high, ...key) => Math.round(low + (high - low) * chance(...key));
const dayNumber = (now) => Math.floor(now.getTime() / DAY_MS);

function posts(accountId, now, limit) {
  // One post in every two-day slot since the epoch, on its first or second
  // day. Slots are fixed, so a post keeps its id and date as time passes.
  const out = [];
  for (let slot = Math.floor(dayNumber(now) / 2); out.length < limit && slot > 0; slot -= 1) {
    const day = slot * 2 + between(0, 1, accountId, "gap", slot);
    const id = `m${slot}${between(100, 999, accountId, "id", slot)}`;
    const postedAt = day * DAY_MS + between(0, DAY_MS - 1, accountId, "time", id);
    if (postedAt > now.getTime()) continue;   // not posted yet
    out.push({
      id,
      kind: KINDS[between(0, KINDS.length - 1, accountId, "kind", id)],
      caption: CAPTIONS[between(0, CAPTIONS.length - 1, accountId, "caption", id)],
      permalink: `https://social.example/${accountId}/p/${id}`,
      postedAt: new Date(postedAt).toISOString(),
      day
    });
  }
  return out;
}

function mediaMetrics(accountId, post, now) {
  const age = Math.max(0, dayNumber(now) - post.day);
  const ceiling = between(2_000, 90_000, accountId, "ceiling", post.id);
  // Most of a post's reach arrives in its first days, then it flattens.
  const reach = Math.round(ceiling * (1 - Math.exp(-(age + 0.5) / 3)));
  const likes = Math.round(reach * (0.03 + 0.05 * chance(accountId, "likes", post.id)));
  const comments = Math.round(likes * (0.02 + 0.06 * chance(accountId, "comments", post.id)));
  const shares = Math.round(likes * (0.05 + 0.1 * chance(accountId, "shares", post.id)));
  const saves = Math.round(likes * (0.04 + 0.12 * chance(accountId, "saves", post.id)));
  const reposts = Math.round(shares * 0.2);
  const metrics = { reach, views: Math.round(reach * 1.35), likes, comments, shares, saves, reposts, interactions: likes + comments + shares + saves + reposts };
  if (post.kind === "reel" || post.kind === "video") metrics.avgWatchMs = between(2_500, 14_000, accountId, "watch", post.id);
  return metrics;
}

function share(total, weights) {
  const sum = weights.reduce((a, [, w]) => a + w, 0);
  return Object.fromEntries(weights.map(([label, w]) => [label, Math.round((total * w) / sum)]));
}

export const mockProvider = Object.freeze({
  key: "mock",
  name: "Mock network",

  configured(env = process.env) {
    return env.CONNECTIONS_MOCK_PROVIDER === "true" && env.NODE_ENV !== "production";
  },

  scopesFor(grants) {
    return [...new Set((grants || []).flatMap((key) => SCOPES[key] || []))];
  },

  authorizeUrl({ redirectUri, state, handle }) {
    const url = new URL(redirectUri);
    url.searchParams.set("code", /^[a-z0-9_-]{3,40}$/i.test(String(handle || "")) ? handle : "demo-creator");
    url.searchParams.set("state", state);
    return url.toString();
  },

  async exchangeCode({ code, grants }) {
    const token = mockToken(code);
    return { tokens: { token, expiresAt: null, refreshToken: null, refreshExpiresAt: null }, accountId: accountIdOf(token), scopes: this.scopesFor(grants || ["content.read", "insights.read"]) };
  },

  async fetchAccount({ token }) {
    const id = accountIdOf(token);
    return {
      id,
      username: id,
      name: id.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
      profile: { bio: "Fixture account from the mock network.", verified: false, profileUrl: `https://social.example/${id}` }
    };
  },

  async fetchMedia({ token, limit = 25, now = new Date() }) {
    const id = accountIdOf(token);
    return posts(id, now, Math.max(1, Math.min(100, limit))).map(({ day, ...post }) => post);
  },

  async fetchAccountInsights({ token, now = new Date() }) {
    const id = accountIdOf(token);
    const followers = between(4_000, 240_000, id, "followers") + dayNumber(now) % 400;
    const recent = posts(id, now, 12).map((post) => mediaMetrics(id, post, now));
    const sum = (name) => recent.reduce((total, m) => total + (m[name] || 0), 0);
    return {
      followers,
      following: between(80, 900, id, "following"),
      posts: between(40, 600, id, "posts"),
      reach: sum("reach"),
      views: sum("views"),
      interactions: sum("interactions"),
      likes: sum("likes"),
      comments: sum("comments"),
      shares: sum("shares"),
      saves: sum("saves"),
      reposts: sum("reposts"),
      audience: {
        age: share(followers, [["18-24", 31], ["25-34", 38], ["35-44", 18], ["45-54", 9], ["55+", 4]]),
        gender: share(followers, [["women", 52], ["men", 45], ["undisclosed", 3]]),
        country: share(followers, [["CA", 58], ["US", 27], ["GB", 6], ["AU", 4], ["DE", 5]]),
        city: share(followers, [["Toronto", 34], ["Montreal", 9], ["Vancouver", 8], ["New York", 7], ["London", 4]])
      }
    };
  },

  async fetchMediaInsights({ token, mediaIds, now = new Date() }) {
    const id = accountIdOf(token);
    const known = new Map(posts(id, now, 100).map((post) => [post.id, post]));
    const out = {};
    for (const mediaId of mediaIds || []) {
      const post = known.get(String(mediaId));
      if (post) out[post.id] = mediaMetrics(id, post, now);
    }
    return out;
  }
});
