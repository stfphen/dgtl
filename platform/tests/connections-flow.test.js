// Connected accounts, the connect flow: invite links, the consent a creator
// agrees to, sign-in on the mock provider, and disconnect. The store runs on
// real SQL (PGlite, every migration) and the public routes are called as a
// browser would call them.

import assert from "node:assert/strict";
import test, { after } from "node:test";
import { register } from "node:module";
import { migratedPglite } from "./support/migrated-pglite.js";
import { __setSessionLoaderForTests, ALL_ROLES, ROSTER_CAPABILITIES } from "../lib/permissions.js";
import { CONSENT_LIMITS, CONSENT_VERSION, consentFor } from "../lib/connections/consent.js";
import { CONNECT_TX_COOKIE, connectStateSecret, hashLinkToken, isLinkToken, newLinkToken, providerOffered, publicBase, signConnectTx } from "../lib/connections/flow.js";
import { mockProvider } from "../lib/connections/providers/mock.js";
import { ProviderError } from "../lib/connections/providers/index.js";
import {
  __setConnectionsDbForTests,
  ConnectionError,
  createCreator,
  createInvite,
  getConnectionByManageToken,
  getInviteByToken,
  listConsents,
  listInvites,
  listMedia,
  redeemInvite,
  revokeByManageToken,
  revokeInvite
} from "../lib/connections/store.js";
import { parseTokenKeys } from "../lib/connections/vault.js";
import { __resetRateLimitForTests } from "../lib/rateLimit.js";

register("./support/next-resolve-hook.mjs", import.meta.url);

const key = (byte) => Buffer.alloc(32, byte).toString("base64");
const SECRET = "s".repeat(40);
process.env.CONNECTION_TOKEN_KEYS = `k1:${key(7)}`;
process.env.CONNECTION_TOKEN_ACTIVE_KEY = "k1";
process.env.OAUTH_STATE_SECRET = SECRET;
delete process.env.DATABASE_URL;
delete process.env.CONNECTIONS_MOCK_PROVIDER;
delete process.env.CONNECT_PUBLIC_BASE_URL;
delete process.env.PUBLIC_APP_URL;

const db = await migratedPglite();
__setConnectionsDbForTests(db);
after(() => {
  __setConnectionsDbForTests(null);
  __setSessionLoaderForTests(null);
});

await db.exec(`
  insert into teams (id, name, slug) values ('team_a', 'Agency A', 'agency-a'), ('team_b', 'Agency B', 'agency-b');
  insert into tenants (id, team_id, slug, config) values
    ('tenant_a', 'team_a', 'tenant-a', '{"brand":{"name":"North Roster"}}'::jsonb),
    ('tenant_b', 'team_b', 'tenant-b', '{}'::jsonb);
`);

const vault = { keys: parseTokenKeys(process.env.CONNECTION_TOKEN_KEYS), activeKeyId: "k1" };
const A = { teamId: "team_a" };
const GRANTS = ["content.read", "insights.read"];
const is = (code, status) => (error) => error instanceof ConnectionError && error.code === code && (status === undefined || error.status === status);
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
let n = 0;
const creator = () => createCreator({ ...A, tenantId: "tenant_a", name: `Creator ${++n}` });
const invite = async (creatorId, extra = {}) => createInvite({ ...A, creatorId, provider: "mock", grants: GRANTS, ...extra });
const signIn = (token, accountId, extra = {}) =>
  redeemInvite({ token, account: { id: accountId, username: accountId }, scopes: ["mock.content"], accessToken: `mock_${accountId}`, consent: { statement: "words", statementVersion: CONSENT_VERSION, userAgent: "test" }, ...extra }, vault);

// Loaded before the first test: an await between tests would let the file's
// after() hook run early and take the database away.
const start = (await import("../app/api/connect/start/route.js")).POST;
const callback = (await import("../app/api/connect/callback/route.js")).GET;
const disconnect = (await import("../app/api/connect/disconnect/route.js")).POST;

const STAFF = {};
for (const route of ["admin/creators", "admin/creators/invite", "admin/connections/action"]) STAFF[route] = await import(`../app/api/${route}/route.js`);

// --- the pieces -------------------------------------------------------------

test("a link token is 32 random bytes and only its hash is ever stored", async () => {
  const token = newLinkToken();
  assert.ok(isLinkToken(token));
  assert.notEqual(token, newLinkToken());
  assert.equal(hashLinkToken(token).length, 64);
  for (const bad of ["", "short", `${token}x`, `${token.slice(0, 42)}/`, null]) assert.equal(isLinkToken(bad), false);

  const made = await invite((await creator()).id);
  const row = await one("select * from creator_invites where id = $1", [made.invite.id]);
  assert.equal(row.token_hash, hashLinkToken(made.token));
  assert.ok(!JSON.stringify(row).includes(made.token), "the link itself is not in the row");
  assert.ok(!JSON.stringify(made.invite).includes(made.token), "nor in the view");
});

test("the mock network is offered in development and tests, and in production only when asked for", () => {
  assert.equal(providerOffered("mock", { NODE_ENV: "development" }), true);
  assert.equal(providerOffered("mock", { NODE_ENV: "production" }), false);
  assert.equal(providerOffered("mock", { NODE_ENV: "production", CONNECTIONS_MOCK_PROVIDER: "true" }), true);
  assert.equal(providerOffered("mock", { NODE_ENV: "development", CONNECTIONS_MOCK_PROVIDER: "false" }), false);
  assert.equal(providerOffered("instagram", { NODE_ENV: "development" }), false, "not built yet");
  assert.equal(providerOffered("tiktok", {}), false);
});

test("links that leave the app use the deployment's public address, else the request's own", () => {
  assert.equal(publicBase("http://localhost:3000/api/x", {}), "http://localhost:3000");
  assert.equal(publicBase("http://localhost:3000/api/x", { PUBLIC_APP_URL: "https://app.example.com/anything" }), "https://app.example.com");
  assert.equal(publicBase("http://localhost:3000/api/x", { CONNECT_PUBLIC_BASE_URL: "https://c.example.com", PUBLIC_APP_URL: "https://app.example.com" }), "https://c.example.com");
  assert.equal(publicBase("http://localhost:3000/api/x", { PUBLIC_APP_URL: "not a url" }), "http://localhost:3000");
  assert.equal(connectStateSecret({ OAUTH_STATE_SECRET: "short" }), null);
});

test("the consent says what is allowed, what never is, and names the tenant, not a fixed brand", () => {
  const consent = consentFor({ tenantName: "North Roster", providerName: "Mock network", grants: ["insights.read", "content.read"] });
  assert.deepEqual(consent.allowed.map((item) => item.key), ["content.read", "insights.read"]);
  assert.match(consent.statement, /North Roster/);
  assert.doesNotMatch(consent.statement, /DGTL/);
  for (const line of CONSENT_LIMITS) assert.ok(consent.statement.includes(line));
  assert.ok(CONSENT_LIMITS.some((line) => /post/i.test(line)) && CONSENT_LIMITS.some((line) => /messages/i.test(line)) && CONSENT_LIMITS.some((line) => /ads/i.test(line)));
  assert.equal(consentFor({ tenantName: "", providerName: "", grants: ["content.read"] }).who, "This company");
  assert.throws(() => consentFor({ tenantName: "x", grants: [] }));
  assert.notEqual(consent.statement, consentFor({ tenantName: "North Roster", providerName: "Mock network", grants: ["content.read"] }).statement);
});

test("the mock sign-in hands back a token only for a well-formed code", async () => {
  assert.equal(mockProvider.authorizeUrl({ state: "a b" }), "/connect/mock-signin?state=a%20b");
  const signedIn = await mockProvider.exchangeCode({ code: "mockcode.ava-stone", grants: ["content.read"] });
  assert.deepEqual(signedIn.account, { id: "ava-stone", username: "ava-stone" });
  assert.deepEqual(signedIn.scopes, ["mock.content"]);
  for (const bad of ["", "ava-stone", "mockcode.", "mockcode.a.b", "other.ava-stone", "mockcode.a b c"]) {
    await assert.rejects(mockProvider.exchangeCode({ code: bad, grants: GRANTS }), (error) => error instanceof ProviderError && error.kind === "bad_response");
  }
});

// --- invites in the store ---------------------------------------------------

test("an invite is scoped to its team, needs a real ask, and expires within 30 days", async () => {
  const c = await creator();
  await assert.rejects(createInvite({ teamId: "team_b", creatorId: c.id, provider: "mock", grants: GRANTS }), is("not_found", 404));
  await assert.rejects(invite(c.id, { provider: "tiktok" }), is("unknown_provider", 400));
  await assert.rejects(invite(c.id, { grants: [] }), is("grants_required", 400));
  await assert.rejects(invite(c.id, { grants: ["posts.write"] }), is("bad_grants", 400));
  await assert.rejects(invite(c.id, { grants: ["insights.share"] }), is("bad_grants", 400));

  const short = await invite(c.id);
  const long = await invite(c.id, { days: 900 });
  const days = (view) => Math.round((new Date(view.expiresAt) - new Date(view.createdAt)) / 86400000);
  assert.equal(days(short.invite), 7);
  assert.equal(days(long.invite), 30);
  assert.equal(short.invite.state, "open");
  assert.equal((await listInvites({ ...A, creatorId: c.id })).length, 2);
  assert.deepEqual(await listInvites({ teamId: "team_b", creatorId: c.id }), []);

  await db.query("update creators set status = 'archived' where id = $1", [c.id]);
  await assert.rejects(invite(c.id), is("creator_archived", 409));
  assert.equal((await getInviteByToken(short.token)).creatorActive, false);
});

test("an invite works once: it records the connection, the consent it asked for, and a manage link", async () => {
  const c = await creator();
  const made = await invite(c.id, { grants: ["content.read"] });
  assert.equal(await getInviteByToken(newLinkToken()), null);
  assert.equal(await getInviteByToken("nonsense"), null);
  assert.equal((await getInviteByToken(made.token)).creatorName, c.name);

  // The invite decides the grants. What the caller passes is ignored.
  const done = await signIn(made.token, "flow-one", { consent: { statement: "words", statementVersion: CONSENT_VERSION, grants: ["content.read", "insights.read", "insights.share"] } });
  assert.equal(done.connection.status, "active");
  assert.ok(isLinkToken(done.manageToken));
  const consents = await listConsents({ ...A, connectionId: done.connection.id });
  assert.deepEqual(consents[0].grants, ["content.read"]);

  const row = await one("select * from creator_connections where id = $1", [done.connection.id]);
  assert.equal(row.manage_token_hash, hashLinkToken(done.manageToken));
  assert.ok(!row.token_sealed.includes("mock_flow-one"), "the access token is sealed");
  const used = await getInviteByToken(made.token);
  assert.equal(used.state, "used");
  assert.equal(used.connectionId, done.connection.id);

  await assert.rejects(signIn(made.token, "flow-one"), is("invite_used", 410));
  await assert.rejects(signIn(newLinkToken(), "flow-one"), is("not_found", 404));
});

test("an expired or cancelled invite connects nothing", async () => {
  const c = await creator();
  const old = await invite(c.id);
  await db.query("update creator_invites set expires_at = now() - interval '1 minute' where id = $1", [old.invite.id]);
  assert.equal((await getInviteByToken(old.token)).state, "expired");
  await assert.rejects(signIn(old.token, "flow-two"), is("invite_expired", 410));

  const cancelled = await invite(c.id);
  await assert.rejects(revokeInvite({ teamId: "team_b", inviteId: cancelled.invite.id }), is("not_found", 404));
  assert.equal((await revokeInvite({ ...A, inviteId: cancelled.invite.id })).state, "revoked");
  await assert.rejects(signIn(cancelled.token, "flow-two"), is("invite_revoked", 410));
  assert.equal((await one("select count(*)::int as n from creator_connections where creator_id = $1", [c.id])).n, 0);
});

test("a sign-in that fails leaves the invite open to try again", async () => {
  const first = await creator();
  const second = await creator();
  await signIn((await invite(first.id)).token, "flow-shared");
  const made = await invite(second.id);
  // The same account cannot be connected for two creators of one tenant.
  await assert.rejects(signIn(made.token, "flow-shared"), is("account_taken"));
  assert.equal((await getInviteByToken(made.token)).state, "open");
  assert.equal((await signIn(made.token, "flow-own")).connection.creatorId, second.id);
});

test("a manage link shows the connection and disconnects it; signing in again retires the old link", async () => {
  const c = await creator();
  const first = await signIn((await invite(c.id)).token, "flow-manage");
  const view = await getConnectionByManageToken(first.manageToken);
  assert.equal(view.connection.id, first.connection.id);
  assert.equal(view.creatorName, c.name);
  assert.deepEqual(view.grants, GRANTS);
  assert.ok(!JSON.stringify(view).includes("mock_flow-manage"), "no token in what the page gets");
  assert.equal(await getConnectionByManageToken(newLinkToken()), null);
  assert.equal(await revokeByManageToken(newLinkToken()), null);

  const again = await signIn((await invite(c.id)).token, "flow-manage");
  assert.equal(again.connection.id, first.connection.id, "the same account renews its connection");
  assert.equal(await getConnectionByManageToken(first.manageToken), null, "the old link no longer works");

  const gone = await revokeByManageToken(again.manageToken);
  assert.equal(gone.connection.status, "revoked");
  const row = await one("select token_sealed, revoke_reason from creator_connections where id = $1", [first.connection.id]);
  assert.equal(row.token_sealed, null);
  assert.equal(row.revoke_reason, "creator");
  assert.deepEqual((await getConnectionByManageToken(again.manageToken)).grants, [], "the consent is withdrawn");
});

// --- the public routes, as a browser calls them ------------------------------

const post = (path, fields) => new Request(`http://localhost:3000${path}`, { method: "POST", body: new URLSearchParams(fields), headers: { "content-type": "application/x-www-form-urlencoded" } });
const cookieOf = (response) => (response.headers.get("set-cookie") || "").split(";")[0];
const back = (query, cookie) => new Request(`http://localhost:3000/api/connect/callback?${new URLSearchParams(query)}`, { headers: cookie ? { cookie } : {} });
const locationOf = (response) => response.headers.get("location") || "";

async function begin(creatorId, extra) {
  __resetRateLimitForTests();
  const made = await invite(creatorId, extra);
  const response = await start(post("/api/connect/start", { token: made.token, agree: "yes" }));
  assert.equal(response.status, 303);
  const to = new URL(locationOf(response), "http://localhost:3000");
  assert.equal(to.pathname, "/connect/mock-signin");
  return { ...made, state: to.searchParams.get("state"), cookie: cookieOf(response), setCookie: response.headers.get("set-cookie") };
}

test("start: no agreement, no sign-in; an unknown link is a 404; the cookie is locked down", async () => {
  __resetRateLimitForTests();
  const c = await creator();
  const made = await invite(c.id);
  assert.equal((await start(post("/api/connect/start", { token: "nope" }))).status, 404);
  assert.equal((await start(post("/api/connect/start", { token: newLinkToken(), agree: "yes" }))).status, 404);

  const unticked = await start(post("/api/connect/start", { token: made.token }));
  assert.equal(locationOf(unticked), `/connect/${made.token}?notice=agree`);
  assert.equal(unticked.headers.get("set-cookie"), null);

  const begun = await begin(c.id);
  assert.match(begun.setCookie, new RegExp(`^${CONNECT_TX_COOKIE}=`));
  assert.match(begun.setCookie, /HttpOnly/);
  assert.match(begun.setCookie, /SameSite=Lax/);
  assert.match(begun.setCookie, /Path=\/api\/connect/);
  assert.ok(!begun.state.includes(begun.token), "the invite token is not in the address sent to the network");
});

test("the whole flow: agree, sign in, land on the manage page with a first read done, then disconnect", async () => {
  const c = await creator();
  const begun = await begin(c.id);
  const response = await callback(back({ state: begun.state, code: "mockcode.ava-stone" }, begun.cookie));
  assert.equal(response.status, 303);
  const match = locationOf(response).match(/^\/connect\/manage\/([A-Za-z0-9_-]{43})\?notice=connected$/);
  assert.ok(match, locationOf(response));
  assert.match(response.headers.get("set-cookie"), /Max-Age=0/, "the sign-in cookie is cleared");
  assert.equal(response.headers.get("cache-control"), "no-store");

  const view = await getConnectionByManageToken(match[1]);
  assert.equal(view.connection.creatorId, c.id);
  assert.equal(view.connection.username, "ava-stone");
  assert.ok(view.connection.lastSyncedAt, "the first read ran");
  assert.ok((await listMedia({ ...A, connectionId: view.connection.id })).length > 0);

  // The consent on record is the statement the page showed, for this tenant.
  const consent = (await listConsents({ ...A, connectionId: view.connection.id }))[0];
  const shown = consentFor({ tenantName: "North Roster", providerName: mockProvider.name, grants: GRANTS });
  const stored = await one("select statement_sha256, statement_version from creator_consents where id = $1", [consent.id]);
  const { createHash } = await import("node:crypto");
  assert.equal(stored.statement_sha256, createHash("sha256").update(shown.statement, "utf8").digest("hex"));
  assert.equal(stored.statement_version, CONSENT_VERSION);

  // The same sign-in cannot be replayed.
  const replay = await callback(back({ state: begun.state, code: "mockcode.ava-stone" }, begun.cookie));
  assert.equal(locationOf(replay), `/connect/${begun.token}`);

  __resetRateLimitForTests();
  const unconfirmed = await disconnect(post("/api/connect/disconnect", { token: match[1] }));
  assert.equal(locationOf(unconfirmed), `/connect/manage/${match[1]}?notice=confirm`);
  assert.equal((await getConnectionByManageToken(match[1])).connection.status, "active");
  assert.equal((await disconnect(post("/api/connect/disconnect", { token: newLinkToken(), confirm: "yes" }))).status, 404);

  const done = await disconnect(post("/api/connect/disconnect", { token: match[1], confirm: "yes" }));
  assert.equal(locationOf(done), `/connect/manage/${match[1]}?notice=disconnected`);
  const after = await getConnectionByManageToken(match[1]);
  assert.equal(after.connection.status, "revoked");
  assert.equal(after.connection.hasToken, false);
  assert.deepEqual(await listMedia({ ...A, connectionId: after.connection.id }), []);
});

test("callback: nothing connects without the cookie, with the wrong state, or with a forged cookie", async () => {
  const c = await creator();
  const begun = await begin(c.id);
  const connections = async () => (await one("select count(*)::int as n from creator_connections where creator_id = $1", [c.id])).n;
  const forged = `${CONNECT_TX_COOKIE}=${signConnectTx({ state: begun.state, inviteToken: begun.token, consentVersion: CONSENT_VERSION }, "x".repeat(40))}`;
  for (const request of [
    back({ state: begun.state, code: "mockcode.ava-stone" }),
    back({ state: "someone-elses-state", code: "mockcode.ava-stone" }, begun.cookie),
    back({ code: "mockcode.ava-stone" }, begun.cookie),
    back({ state: begun.state, code: "mockcode.ava-stone" }, forged),
    back({ state: begun.state, code: "mockcode.ava-stone" }, `${begun.cookie}x`)
  ]) {
    __resetRateLimitForTests();
    assert.equal(locationOf(await callback(request)), "/connect/problem");
  }
  assert.equal(await connections(), 0);
  assert.equal((await getInviteByToken(begun.token)).state, "open");
});

test("callback: a cancelled sign-in, a bad code and a changed consent each send the creator back, unconnected", async () => {
  const c = await creator();
  const begun = await begin(c.id);
  __resetRateLimitForTests();
  assert.equal(locationOf(await callback(back({ state: begun.state, error: "access_denied" }, begun.cookie))), `/connect/${begun.token}?notice=declined`);
  assert.equal(locationOf(await callback(back({ state: begun.state, code: "garbage" }, begun.cookie))), `/connect/${begun.token}?notice=failed`);

  const stale = `${CONNECT_TX_COOKIE}=${signConnectTx({ state: "st", inviteToken: begun.token, consentVersion: "2020-01" }, SECRET)}`;
  assert.equal(locationOf(await callback(back({ state: "st", code: "mockcode.ava-stone" }, stale))), `/connect/${begun.token}?notice=expired`);
  const expired = `${CONNECT_TX_COOKIE}=${signConnectTx({ state: "st", inviteToken: begun.token, consentVersion: CONSENT_VERSION }, SECRET, Date.now() - 3600000)}`;
  assert.equal(locationOf(await callback(back({ state: "st", code: "mockcode.ava-stone" }, expired))), "/connect/problem");

  assert.equal((await one("select count(*)::int as n from creator_connections where creator_id = $1", [c.id])).n, 0);
  assert.equal((await getInviteByToken(begun.token)).state, "open");
});

test("a connection stands even when the first read fails, and says why", async () => {
  const c = await creator();
  const begun = await begin(c.id);
  const response = await callback(back({ state: begun.state, code: "mockcode.expired-flow" }, begun.cookie));
  const match = locationOf(response).match(/^\/connect\/manage\/([A-Za-z0-9_-]{43})\?notice=connected$/);
  assert.ok(match, locationOf(response));
  const view = await getConnectionByManageToken(match[1]);
  assert.equal(view.connection.status, "expired");
  assert.equal(view.connection.lastSyncedAt, null);
});

test("without its settings the flow refuses to start and sends nobody to a sign-in", async () => {
  const c = await creator();
  const made = await invite(c.id);
  for (const [name, value] of [["OAUTH_STATE_SECRET", "short"], ["CONNECTION_TOKEN_KEYS", ""], ["CONNECTIONS_MOCK_PROVIDER", "false"]]) {
    __resetRateLimitForTests();
    const before = process.env[name];
    process.env[name] = value;
    try {
      const response = await start(post("/api/connect/start", { token: made.token, agree: "yes" }));
      assert.equal(locationOf(response), `/connect/${made.token}?notice=unavailable`, name);
      assert.equal(response.headers.get("set-cookie"), null);
    } finally {
      if (before === undefined) delete process.env[name];
      else process.env[name] = before;
    }
  }
});

test("the public routes are rate limited per address", async () => {
  __resetRateLimitForTests();
  const c = await creator();
  const made = await invite(c.id);
  let last;
  for (let i = 0; i < 21; i += 1) last = await start(post("/api/connect/start", { token: made.token }));
  assert.equal(locationOf(last), `/connect/${made.token}?notice=slow`);
  __resetRateLimitForTests();
});

// --- the staff routes: who may do what ---------------------------------------

const MATRIX = [
  ["admin/creators", "GET", "roster.view", {}],
  ["admin/creators", "POST", "roster.connect", {}],
  ["admin/creators/invite", "POST", "roster.connect", {}],
  ["admin/connections/action", "POST", "roster.disconnect", { action: "disconnect" }],
  ["admin/connections/action", "POST", "roster.connect", { action: "cancel_invite" }],
  ["admin/connections/action", "POST", "roster.disconnect", { action: "anything-else" }]
];

test("every staff route enforces the roster capability matrix, for every role", async () => {
  // No database here: a role that is allowed gets past the gate and then 503.
  __setConnectionsDbForTests(null);
  try {
    for (const [route, method, capability, body] of MATRIX) {
      const handler = STAFF[route][method];
      for (const role of ALL_ROLES) {
        __setSessionLoaderForTests(async () => ({ role, teamId: "team_a", user: { id: "user_x" } }));
        const headers = { accept: "application/json", "content-type": "application/json", "sec-fetch-dest": "empty" };
        const request = new Request(`http://localhost:3000/api/${route}?tenantId=tenant_a`, method === "GET" ? { headers } : { method, headers, body: JSON.stringify(body) });
        const response = await handler(request);
        const allowed = ROSTER_CAPABILITIES[capability].includes(role);
        assert.equal(response.status, allowed ? 503 : 403, `${role} ${method} /api/${route} ${JSON.stringify(body)}`);
      }
      __setSessionLoaderForTests(async () => null);
      const anonymous = await handler(new Request(`http://localhost:3000/api/${route}`, { method, headers: { accept: "application/json", "sec-fetch-dest": "empty" }, ...(method === "GET" ? {} : { body: "{}" }) }));
      assert.equal(anonymous.status, 401, `signed out ${method} /api/${route}`);
    }
  } finally {
    __setConnectionsDbForTests(db);
  }
});

test("pass-only staff hold no roster capability, and only owners and admins can disconnect or share", () => {
  for (const [capability, roles] of Object.entries(ROSTER_CAPABILITIES)) {
    assert.ok(!roles.includes("verifier") && !roles.includes("issuer"), capability);
  }
  assert.deepEqual([...ROSTER_CAPABILITIES["roster.disconnect"]].sort(), ["admin", "owner"]);
  assert.deepEqual([...ROSTER_CAPABILITIES["roster.share"]].sort(), ["admin", "owner"]);
});
