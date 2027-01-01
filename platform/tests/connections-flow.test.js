// Connected accounts: the sign-in flow end to end through the real route
// handlers, with the mock network and PGlite. Join page posts to start, the
// "network" sends the browser to the callback, the creator is signed in with a
// full summary, and they can disconnect. Also: the ways it must refuse.

import assert from "node:assert/strict";
import crypto from "node:crypto";
import test, { after } from "node:test";
import { register } from "node:module";
import { migratedPglite } from "./support/migrated-pglite.js";

register("./support/next-resolve-hook.mjs", import.meta.url);

process.env.CONNECTION_TOKEN_KEYS = `k1:${crypto.randomBytes(32).toString("base64")}`;
process.env.CONNECTION_TOKEN_ACTIVE_KEY = "k1";
process.env.CREATOR_SESSION_SECRET = crypto.randomBytes(32).toString("hex");
process.env.CONNECTIONS_MOCK_PROVIDER = "true";
process.env.NODE_ENV = "test";
delete process.env.TIKTOK_CLIENT_KEY;

const { __setConnectionsDbForTests, listConnections, listCreators, listMedia } = await import("../lib/connections/store.js");
const { CONNECT_TX_COOKIE, CREATOR_COOKIE, verifyCreatorSession } = await import("../lib/connections/session.js");
const { __resetRateLimitForTests } = await import("../lib/rateLimit.js");
const start = await import("../app/api/connect/[provider]/start/route.js");
const callback = await import("../app/api/connect/[provider]/callback/route.js");
const disconnect = await import("../app/api/connect/disconnect/route.js");
const signout = await import("../app/api/connect/signout/route.js");

const db = await migratedPglite();
__setConnectionsDbForTests(db);
after(() => __setConnectionsDbForTests(null));
await db.exec(`
  insert into teams (id, name, slug) values ('team_a', 'Agency A', 'agency-a');
  insert into tenants (id, team_id, slug, status, config) values ('tenant_a', 'team_a', 'brand-a', 'active', '{"brand":{"name":"Brand A"}}'::jsonb);
`);

const origin = "http://localhost:8088";
const mock = { params: Promise.resolve({ provider: "mock" }) };
const setCookies = (response) => Object.fromEntries(response.headers.getSetCookie().map((line) => {
  const [pair] = line.split(";");
  return [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)];
}));
const jar = (cookies) => Object.entries(cookies).map(([name, value]) => `${name}=${value}`).join("; ");

function post(path, fields, cookies = {}, headers = {}) {
  return new Request(`${origin}${path}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "sec-fetch-site": "same-origin", cookie: jar(cookies), ...headers }, body: new URLSearchParams(fields).toString() });
}

async function begin(fields, cookies = {}) {
  __resetRateLimitForTests();
  const response = await start.POST(post("/api/connect/mock/start", { tenant: "brand-a", agree: "on", ...fields }, cookies), mock);
  return { response, location: response.headers.get("location"), cookies: setCookies(response) };
}

test("join -> network -> callback signs a new creator in, with their posts already read", async () => {
  const started = await begin({ handle: "nova", from: "pitch-page", share: "on" });
  assert.equal(started.response.status, 303);
  const back = new URL(started.location);
  assert.equal(back.origin + back.pathname, `${origin}/api/connect/mock/callback`);
  assert.ok(started.cookies[CONNECT_TX_COOKIE]);

  const finished = await callback.GET(new Request(started.location, { headers: { cookie: jar(started.cookies), "user-agent": "flow-test" } }), mock);
  assert.equal(finished.status, 303);
  assert.equal(finished.headers.get("location"), "/creator?welcome=1");
  const cookies = setCookies(finished);
  assert.equal(cookies[CONNECT_TX_COOKIE], "", "the one-time cookie is cleared");
  const session = verifyCreatorSession(decodeURIComponent(cookies[CREATOR_COOKIE]), process.env.CREATOR_SESSION_SECRET);
  assert.equal(session.teamId, "team_a");

  const [creator] = await listCreators({ teamId: "team_a" });
  assert.equal(creator.id, session.creatorId);
  assert.deepEqual([creator.origin, creator.source, creator.name], ["self", "pitch-page", "Nova"]);
  const [connection] = creator.connections;
  assert.equal(connection.status, "active");
  assert.ok(connection.lastSyncedAt, "the first read happens during sign-in");
  assert.ok(connection.metrics.followers > 0);
  assert.ok((await listMedia({ teamId: "team_a", connectionId: connection.id })).length > 0);
  const consent = (await db.query("select grants, user_agent from creator_consents where connection_id = $1", [connection.id])).rows[0];
  assert.deepEqual(consent, { grants: ["content.read", "insights.read", "insights.share"], user_agent: "flow-test" });

  // Signing in again later is the same creator, not a second one.
  const again = await begin({ handle: "nova" });
  const second = await callback.GET(new Request(again.location, { headers: { cookie: jar(again.cookies) } }), mock);
  assert.equal(second.headers.get("location"), "/creator?connected=1");
  assert.equal((await listCreators({ teamId: "team_a" })).length, 1);

  // A signed-in creator adding a network links it to their own record.
  const creatorCookies = { [CREATOR_COOKIE]: cookies[CREATOR_COOKIE] };
  const adding = await begin({ handle: "nova-alt" }, creatorCookies);
  await callback.GET(new Request(adding.location, { headers: { cookie: jar({ ...creatorCookies, ...adding.cookies }) } }), mock);
  assert.equal((await listCreators({ teamId: "team_a" })).length, 1);
  assert.equal((await listConnections({ teamId: "team_a", creatorId: creator.id })).length, 2);
});

test("start refuses without consent, for an unknown brand, an unknown network and a cross-site post", async () => {
  const noConsent = await begin({ agree: "" });
  assert.equal(noConsent.location, "/join/brand-a?error=consent");
  assert.equal(noConsent.cookies[CONNECT_TX_COOKIE], undefined);
  assert.equal((await begin({ tenant: "nope" })).location, "/join?error=unknown");
  __resetRateLimitForTests();
  const tiktok = await start.POST(post("/api/connect/tiktok/start", { tenant: "brand-a", agree: "on" }), { params: Promise.resolve({ provider: "tiktok" }) });
  assert.equal(tiktok.headers.get("location"), "/join/brand-a?error=unavailable", "TikTok is not offered until its keys are set");
  const cross = await start.POST(post("/api/connect/mock/start", { tenant: "brand-a", agree: "on" }, {}, { "sec-fetch-site": "cross-site" }), mock);
  assert.equal(cross.headers.get("location"), "/join/brand-a?error=try_again");
});

test("the callback refuses a missing cookie, a wrong state, another network's cookie and a cancel", async () => {
  const before = (await listCreators({ teamId: "team_a" })).length;
  const started = await begin({ handle: "mallory" });
  const call = (url, cookies, params = mock) => callback.GET(new Request(url, { headers: { cookie: jar(cookies) } }), params);

  assert.equal((await call(started.location, {})).headers.get("location"), "/join?error=try_again");
  const wrongState = new URL(started.location);
  wrongState.searchParams.set("state", "forged");
  assert.equal((await call(wrongState, started.cookies)).headers.get("location"), "/join/brand-a?error=try_again");
  assert.equal((await call(started.location.replace("/mock/", "/tiktok/"), started.cookies, { params: Promise.resolve({ provider: "tiktok" }) })).headers.get("location"), "/join?error=try_again");
  const cancelled = new URL(started.location);
  cancelled.searchParams.delete("code");
  cancelled.searchParams.set("error", "access_denied");
  assert.equal((await call(cancelled, started.cookies)).headers.get("location"), "/join/brand-a?error=denied");
  assert.equal((await listCreators({ teamId: "team_a" })).length, before, "nothing was created");
});

test("a creator can disconnect only their own account; the last one signs them out", async () => {
  const [creator] = await listCreators({ teamId: "team_a" });
  const { signCreatorSession } = await import("../lib/connections/session.js");
  const cookieFor = (creatorId) => ({ [CREATOR_COOKIE]: encodeURIComponent(signCreatorSession({ creatorId, teamId: "team_a", tenantSlug: "brand-a" }, process.env.CREATOR_SESSION_SECRET)) });
  const [first, second] = (await listConnections({ teamId: "team_a", creatorId: creator.id })).filter((item) => item.status === "active");

  const anonymous = await disconnect.POST(post("/api/connect/disconnect", { connectionId: first.id }));
  assert.equal(anonymous.headers.get("location"), "/join?error=signed_out");
  const stranger = await disconnect.POST(post("/api/connect/disconnect", { connectionId: first.id }, cookieFor("crt_someone_else")));
  assert.equal(stranger.headers.get("location"), "/creator?error=not_found");
  const crossSite = await disconnect.POST(post("/api/connect/disconnect", { connectionId: first.id }, cookieFor(creator.id), { "sec-fetch-site": "cross-site" }));
  assert.equal(crossSite.headers.get("location"), "/creator?error=try_again");
  assert.equal((await listConnections({ teamId: "team_a", creatorId: creator.id })).filter((item) => item.status === "active").length, 2);

  const one = await disconnect.POST(post("/api/connect/disconnect", { connectionId: first.id }, cookieFor(creator.id)));
  assert.equal(one.headers.get("location"), "/creator?disconnected=1");
  assert.deepEqual(await listMedia({ teamId: "team_a", connectionId: first.id }), []);
  const last = await disconnect.POST(post("/api/connect/disconnect", { connectionId: second.id }, cookieFor(creator.id)));
  assert.equal(last.headers.get("location"), "/join/brand-a?notice=disconnected");
  assert.equal(setCookies(last)[CREATOR_COOKIE], "", "signed out with nothing left connected");

  const out = await signout.POST(post("/api/connect/signout", {}, cookieFor(creator.id)));
  assert.equal(out.headers.get("location"), "/join/brand-a");
  assert.equal(setCookies(out)[CREATOR_COOKIE], "");
});
