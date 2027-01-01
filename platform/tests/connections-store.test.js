// Connected accounts: the store, the vault and a sync against real SQL
// (PGlite, every migration). Sign-in creates a creator; tokens are sealed and
// bound to their row; teams are separate; a disconnect deletes what was read
// and keeps the consent.

import assert from "node:assert/strict";
import crypto from "node:crypto";
import test, { after } from "node:test";
import { migratedPglite } from "./support/migrated-pglite.js";
import { normalizeGrants } from "../lib/connections/capabilities.js";
import { CONSENT_VERSION, consentStatement, grantsFor } from "../lib/connections/consent.js";
import { mockProvider, mockToken } from "../lib/connections/providers/mock.js";
import {
  __setConnectionsDbForTests,
  accountTrend,
  activeGrants,
  ConnectionError,
  findLiveConnection,
  getConnection,
  getJoinTenant,
  listConnections,
  listConsents,
  listCreators,
  listMedia,
  recordConnection,
  resealConnectionToken,
  revokeByProviderAccount,
  revokeConnection,
  withConnectionToken
} from "../lib/connections/store.js";
import { disconnectAccount } from "../lib/connections/disconnect.js";
import { summarize } from "../lib/connections/summary.js";
import { syncConnection } from "../lib/connections/sync.js";
import { openToken, parseTokenKeys, sealToken, VaultError } from "../lib/connections/vault.js";

const db = await migratedPglite();
__setConnectionsDbForTests(db);
after(() => __setConnectionsDbForTests(null));

await db.exec(`
  insert into teams (id, name, slug) values ('team_a', 'Agency A', 'agency-a'), ('team_b', 'Agency B', 'agency-b');
  insert into tenants (id, team_id, slug, status, config) values
    ('tenant_a', 'team_a', 'brand-a', 'active', '{"brand":{"name":"Brand A"}}'::jsonb),
    ('tenant_b', 'team_b', 'brand-b', 'active', '{}'::jsonb),
    ('tenant_off', 'team_a', 'brand-off', 'draft', '{}'::jsonb);
`);

const key = (id) => `${id}:${crypto.randomBytes(32).toString("base64")}`;
const vault = { keys: parseTokenKeys(key("k1")), activeKeyId: "k1" };
const grants = grantsFor({ share: false });
const consent = (brand = "Brand A", g = grants) => ({ grants: g, statement: consentStatement({ brand, grants: g }), statementVersion: CONSENT_VERSION, userAgent: "test" });

const signIn = (handle, extra = {}) => recordConnection({
  teamId: "team_a", tenantId: "tenant_a", provider: "mock",
  account: { id: handle, username: handle, name: handle, profile: { bio: "hi", profileUrl: `https://social.example/${handle}` } },
  tokens: { token: mockToken(handle), refreshToken: `refresh-${handle}`, expiresAt: null },
  scopes: ["mock.profile", "mock.insights"], consent: consent(), ...extra
}, vault);

test("the vault seals a token to its row and its purpose", () => {
  const sealed = sealToken({ token: "secret-token", connectionId: "cxn_1", provider: "mock", ...vault });
  assert.ok(!sealed.sealed.includes("secret-token"));
  assert.equal(openToken({ sealed: sealed.sealed, connectionId: "cxn_1", provider: "mock", keys: vault.keys }), "secret-token");
  assert.throws(() => openToken({ sealed: sealed.sealed, connectionId: "cxn_2", provider: "mock", keys: vault.keys }), VaultError);
  assert.throws(() => openToken({ sealed: sealed.sealed, connectionId: "cxn_1", provider: "tiktok", keys: vault.keys }), VaultError);
  assert.throws(() => openToken({ sealed: sealed.sealed, connectionId: "cxn_1", provider: "mock", purpose: "refresh", keys: vault.keys }), VaultError);
});

test("consent: sharing needs reading, and unknown capabilities are refused", () => {
  assert.deepEqual(grantsFor({ share: true }), normalizeGrants(["content.read", "insights.read", "insights.share"]));
  assert.throws(() => normalizeGrants(["insights.share"]));
  assert.throws(() => normalizeGrants(["post.publish"]));
  assert.match(consentStatement({ brand: "Brand A", grants }), /never post/);
});

test("a join page exists only for an active tenant with a team", async () => {
  assert.deepEqual(await getJoinTenant("brand-a"), { id: "tenant_a", teamId: "team_a", slug: "brand-a", name: "Brand A" });
  assert.equal(await getJoinTenant("brand-off"), null);
  assert.equal(await getJoinTenant("nope"), null);
});

test("a first sign-in creates the creator, the connection and the consent; no view carries a token", async () => {
  const saved = await signIn("ada", { source: "Pitch Page!" });
  assert.equal(saved.createdCreator, true);
  assert.equal(saved.creator.origin, "self");
  assert.equal(saved.creator.source, "pitch-page");
  assert.equal(saved.connection.status, "active");
  assert.equal(saved.connection.hasToken, true);
  assert.doesNotMatch(JSON.stringify(saved), /mock\.ada\.|refresh-ada|v1\.k1\./);

  const row = (await db.query("select token_sealed, refresh_sealed from creator_connections where id = $1", [saved.connection.id])).rows[0];
  assert.match(row.token_sealed, /^v1\.k1\./);
  assert.ok(row.refresh_sealed && row.refresh_sealed !== row.token_sealed);

  const consents = await listConsents({ teamId: "team_a", creatorId: saved.creator.id });
  assert.equal(consents.length, 1);
  assert.equal(consents[0].statementSha256, crypto.createHash("sha256").update(consentStatement({ brand: "Brand A", grants })).digest("hex"));
  assert.deepEqual(await activeGrants({ teamId: "team_a", connectionId: saved.connection.id }), grants);
});

test("signing in again is the same creator; the account cannot be linked to someone else", async () => {
  const first = await findLiveConnection({ tenantId: "tenant_a", provider: "mock", providerAccountId: "ada" });
  const again = await signIn("ada");
  assert.equal(again.createdCreator, false);
  assert.equal(again.reconnected, true);
  assert.equal(again.connection.id, first.id);
  assert.equal(again.creator.id, first.creatorId);

  const other = await signIn("grace");
  await assert.rejects(signIn("ada", { creatorId: other.creator.id }), (error) => error instanceof ConnectionError && error.code === "account_taken");
  // The same creator can add a second account.
  const second = await signIn("ada-two", { creatorId: again.creator.id });
  assert.equal(second.creator.id, again.creator.id);
  assert.equal((await listConnections({ teamId: "team_a", creatorId: again.creator.id })).length, 2);
});

test("a connection needs consent and a known network", async () => {
  await assert.rejects(signIn("nobody", { consent: { grants: [], statement: "", statementVersion: "" } }), (error) => error.code === "consent_required");
  await assert.rejects(signIn("nobody", { provider: "myspace" }), (error) => error.code === "unknown_provider");
});

test("another team cannot see or use a connection", async () => {
  const mine = await findLiveConnection({ tenantId: "tenant_a", provider: "mock", providerAccountId: "ada" });
  assert.equal(await getConnection({ teamId: "team_b", connectionId: mine.id }), null);
  await assert.rejects(withConnectionToken({ teamId: "team_b", connectionId: mine.id }, vault, () => "x"), (error) => error.status === 404);
  await assert.rejects(revokeConnection({ teamId: "team_b", connectionId: mine.id }), (error) => error.status === 404);
  assert.deepEqual(await listCreators({ teamId: "team_b" }), []);
  await assert.rejects(recordConnection({ teamId: "team_b", tenantId: "tenant_a", provider: "mock", account: { id: "eve" }, tokens: { token: mockToken("eve") }, consent: consent() }, vault), (error) => error.status === 404);
});

test("a sync reads the account and its posts, and the summary is arithmetic on them", async () => {
  const connection = await findLiveConnection({ tenantId: "tenant_a", provider: "mock", providerAccountId: "ada" });
  const now = () => new Date("2027-01-01T12:00:00Z");
  const result = await syncConnection({ teamId: "team_a", connectionId: connection.id }, { vault, now });
  assert.equal(result.ok, true);
  assert.ok(result.media > 0);
  // A second sync the same day replaces the first: still one snapshot per subject.
  await syncConnection({ teamId: "team_a", connectionId: connection.id }, { vault, now });
  const media = await listMedia({ teamId: "team_a", connectionId: connection.id, limit: 200 });
  assert.equal(media.length, result.media);
  const trend = await accountTrend({ teamId: "team_a", connectionId: connection.id });
  assert.equal(trend.length, 1);
  assert.equal(trend[0].day, "2027-01-01");

  const [listed] = (await listConnections({ teamId: "team_a", creatorId: connection.creatorId })).filter((item) => item.id === connection.id);
  const summary = summarize({ connection: listed, media, trend, now: now() });
  const views = media.map((item) => item.metrics.views);
  assert.equal(summary.followers, listed.metrics.followers);
  assert.equal(summary.averageViews, Math.round(views.reduce((a, b) => a + b, 0) / views.length));
  assert.equal(summary.sample.withViews, media.length);
  assert.ok(summary.engagementRate > 0);
  assert.equal(summary.topPosts[0].metrics.views, Math.max(...views));
  assert.equal(summary.followerChange, null, "one day of numbers is not a trend");
});

test("a refused token marks the connection expired instead of throwing", async () => {
  const saved = await signIn("expired-eli");
  const result = await syncConnection({ teamId: "team_a", connectionId: saved.connection.id }, { vault });
  assert.deepEqual([result.ok, result.status], [false, "expired"]);
  assert.equal((await getConnection({ teamId: "team_a", connectionId: saved.connection.id })).status, "expired");
  // Signing in again clears it.
  assert.equal((await signIn("expired-eli")).connection.status, "active");
});

test("a token near its expiry is refreshed and the rotated pair is stored", async () => {
  const saved = await signIn("rotating", { tokens: { token: mockToken("rotating"), refreshToken: "refresh-1", expiresAt: new Date(Date.now() + 60_000).toISOString() } });
  const seen = [];
  const used = await withConnectionToken({ teamId: "team_a", connectionId: saved.connection.id }, vault, (token) => token, {
    refresh: async ({ provider, refreshToken }) => {
      seen.push([provider, refreshToken]);
      return { token: mockToken("rotating"), refreshToken: "refresh-2", expiresAt: new Date(Date.now() + 7_200_000).toISOString() };
    }
  });
  assert.deepEqual(seen, [["mock", "refresh-1"]]);
  assert.match(used, /^mock\.rotating\./);
  // Not expiring any more, so the next use does not refresh; the stored refresh token is the new one.
  await withConnectionToken({ teamId: "team_a", connectionId: saved.connection.id }, vault, () => null, { refresh: async () => assert.fail("refreshed twice") });
  const row = (await db.query("select refresh_sealed from creator_connections where id = $1", [saved.connection.id])).rows[0];
  assert.equal(openToken({ sealed: row.refresh_sealed, connectionId: saved.connection.id, provider: "mock", purpose: "refresh", keys: vault.keys }), "refresh-2");
});

test("rotating the key re-seals tokens under the new one", async () => {
  const connection = await findLiveConnection({ tenantId: "tenant_a", provider: "mock", providerAccountId: "grace" });
  const rotated = { keys: new Map([...vault.keys, ...parseTokenKeys(key("k2"))]), activeKeyId: "k2" };
  assert.equal(await resealConnectionToken({ teamId: "team_a", connectionId: connection.id }, rotated), true);
  assert.equal(await resealConnectionToken({ teamId: "team_a", connectionId: connection.id }, rotated), false);
  const token = await withConnectionToken({ teamId: "team_a", connectionId: connection.id }, rotated, (value) => value);
  assert.match(token, /^mock\.grace\./);
});

test("disconnecting deletes the token, posts and numbers, and keeps the consent as withdrawn", async () => {
  const connection = await findLiveConnection({ tenantId: "tenant_a", provider: "mock", providerAccountId: "ada" });
  const result = await revokeConnection({ teamId: "team_a", connectionId: connection.id, reason: "creator" });
  assert.ok(result.deleted.media > 0 && result.deleted.snapshots > 0);
  const row = (await db.query("select status, token_sealed, refresh_sealed, token_key_id from creator_connections where id = $1", [connection.id])).rows[0];
  assert.deepEqual(row, { status: "revoked", token_sealed: null, refresh_sealed: null, token_key_id: null });
  assert.deepEqual(await listMedia({ teamId: "team_a", connectionId: connection.id }), []);
  assert.deepEqual(await accountTrend({ teamId: "team_a", connectionId: connection.id }), []);
  assert.deepEqual(await activeGrants({ teamId: "team_a", connectionId: connection.id }), []);
  const consents = await listConsents({ teamId: "team_a", creatorId: connection.creatorId });
  assert.ok(consents.filter((item) => item.connectionId === connection.id).every((item) => item.withdrawnAt));
  await assert.rejects(withConnectionToken({ teamId: "team_a", connectionId: connection.id }, vault, () => "x"), (error) => error.code === "not_connected");
  assert.equal((await revokeConnection({ teamId: "team_a", connectionId: connection.id })).already, true);
  // The account can sign in again afterwards, as a new connection.
  const gone = await getConnection({ teamId: "team_a", connectionId: connection.id });
  assert.deepEqual([gone.username, gone.displayName, gone.profile, gone.scopes], [null, null, {}, []], "the profile goes too");
  const back = await signIn("ada");
  assert.deepEqual([back.reconnected, back.createdCreator, back.creator.id], [false, false, connection.creatorId], "the same creator comes back, not a second one");
});

test("a network's own 'access removed' notice disconnects that account everywhere", async () => {
  await signIn("leaver");
  assert.equal(await revokeByProviderAccount({ provider: "mock", providerAccountId: "leaver" }), 1);
  assert.equal(await findLiveConnection({ tenantId: "tenant_a", provider: "mock", providerAccountId: "leaver" }), null);
  assert.equal(await revokeByProviderAccount({ provider: "mock", providerAccountId: "leaver" }), 0);
});

test("the mock network is never offered in production", () => {
  assert.equal(mockProvider.configured({ CONNECTIONS_MOCK_PROVIDER: "true", NODE_ENV: "production" }), false);
  assert.equal(mockProvider.configured({ CONNECTIONS_MOCK_PROVIDER: "true", NODE_ENV: "development" }), true);
  assert.equal(mockProvider.configured({}), false);
});

test("disconnecting with a stale access token refreshes it so the network can be told", async () => {
  const signOutOf = async (handle, overrides) => {
    const saved = await signIn(handle, { tokens: { token: "stale", refreshToken: "refresh-1", expiresAt: new Date(Date.now() - 3_600_000).toISOString() } });
    const told = [];
    const provider = { refresh: async ({ refreshToken }) => ({ token: `fresh-from-${refreshToken}`, refreshToken: "refresh-2", expiresAt: null }), revoke: async ({ token }) => { told.push(token); }, ...overrides };
    const result = await disconnectAccount({ teamId: "team_a", connectionId: saved.connection.id, reason: "creator" }, { vault, provider });
    return { told, result };
  };
  const good = await signOutOf("stale-sam");
  assert.deepEqual(good.told, ["fresh-from-refresh-1"]);
  assert.equal(good.result.networkTold, true);
  // The network being down never keeps a creator's data here.
  const down = await signOutOf("stale-sue", { revoke: async () => { throw new Error("down"); } });
  assert.deepEqual([down.result.networkTold, down.result.connection.status, down.result.connection.hasToken], [false, "revoked", false]);
});

test("a late 'access removed' notice does not undo a newer sign-in", async () => {
  await signIn("returner");
  const live = () => findLiveConnection({ tenantId: "tenant_a", provider: "mock", providerAccountId: "returner" });
  assert.equal(await revokeByProviderAccount({ provider: "mock", providerAccountId: "returner", before: new Date(Date.now() - 60_000) }), 0);
  assert.ok(await live());
  // Signing in again while still connected also counts as newer.
  await db.query("update creator_connections set connected_at = now() - interval '2 hours' where provider_account_id = 'returner'");
  await signIn("returner");
  assert.equal(await revokeByProviderAccount({ provider: "mock", providerAccountId: "returner", before: new Date(Date.now() - 3_600_000) }), 0);
  assert.equal(await revokeByProviderAccount({ provider: "mock", providerAccountId: "returner", before: new Date(Date.now() + 1000) }), 1);
});
