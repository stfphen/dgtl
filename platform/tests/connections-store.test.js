// Connected accounts: the store and one sync against real SQL (PGlite, every
// migration). Team scoping, sealed tokens, consent recorded with the
// connection, what a sync stores, and what a disconnect deletes.

import assert from "node:assert/strict";
import test, { after } from "node:test";
import { applyMigrations, migratedPglite, migrationFiles } from "./support/migrated-pglite.js";
import { ProviderError } from "../lib/connections/providers/index.js";
import { mockProvider, mockToken } from "../lib/connections/providers/mock.js";
import {
  __setConnectionsDbForTests,
  accountTrend,
  ConnectionError,
  createCreator,
  getConnection,
  getCreator,
  grantsInForce,
  listConsents,
  listCreators,
  listMedia,
  markConnectionStatus,
  recordConnection,
  resealConnectionToken,
  revokeConnection,
  saveSync,
  slugify,
  withConnectionToken
} from "../lib/connections/store.js";
import { syncConnection } from "../lib/connections/sync.js";
import { parseTokenKeys } from "../lib/connections/vault.js";

const db = await migratedPglite();
__setConnectionsDbForTests(db);
after(() => __setConnectionsDbForTests(null));

await db.exec(`
  insert into teams (id, name, slug) values ('team_a', 'Agency A', 'agency-a'), ('team_b', 'Agency B', 'agency-b');
  insert into tenants (id, team_id, slug, config) values
    ('tenant_a', 'team_a', 'tenant-a', '{}'::jsonb),
    ('tenant_a2', 'team_a', 'tenant-a2', '{}'::jsonb),
    ('tenant_b', 'team_b', 'tenant-b', '{}'::jsonb);
  insert into users (id, email, name, password_hash) values ('user_staff', 'staff@a.test', 'Staff', null);
`);

const key = (byte) => Buffer.alloc(32, byte).toString("base64");
const keys = parseTokenKeys(`k1:${key(1)},k2:${key(2)}`);
const vault = { keys, activeKeyId: "k1" };
const A = { teamId: "team_a" };
const STATEMENT = "DGTL may read my posts and my insights. It may not post, message or advertise for me.";
const consent = (grants = ["content.read", "insights.read"]) => ({ grants, statementVersion: "2027-01", statement: STATEMENT, userAgent: "test" });
const is = (code, status) => (error) => error instanceof ConnectionError && error.code === code && (status === undefined || error.status === status);
const connect = (creatorId, accountId, extra = {}) =>
  recordConnection({ ...A, creatorId, provider: "mock", account: { id: accountId, username: `@${accountId}` }, scopes: ["mock.content", "mock.insights"], token: mockToken(accountId), consent: consent(), ...extra }, vault);
const sealedOf = async (id) => (await db.query("select token_sealed, token_key_id from creator_connections where id = $1", [id])).rows[0];

let ava;
let ben;
let avaConnection;

test("migration 017 follows 016 and every migration re-runs cleanly", async () => {
  const files = await migrationFiles();
  assert.equal(files[files.indexOf("016_pass_wallet_provider.sql") + 1], "017_connected_accounts.sql");
  await applyMigrations(db);
  const { rows } = await db.query(
    `select table_name from information_schema.tables
      where table_name in ('creators','creator_connections','creator_consents','creator_media','creator_metric_snapshots')`
  );
  assert.equal(rows.length, 5);
});

test("a creator belongs to a tenant of the caller's team", async () => {
  ava = await createCreator({ ...A, tenantId: "tenant_a", name: "  Ava Stone ", email: "Ava@Example.com", createdBy: "user_staff" });
  assert.equal(ava.slug, "ava-stone");
  assert.equal(ava.email, "ava@example.com");
  ben = await createCreator({ ...A, tenantId: "tenant_a", name: "Ben Okoro" });
  await assert.rejects(createCreator({ ...A, tenantId: "tenant_a", name: "Ava Stone" }), is("slug_taken", 409));
  assert.equal((await createCreator({ ...A, tenantId: "tenant_a2", name: "Ava Stone" })).slug, "ava-stone", "another tenant may use the same address");
  await assert.rejects(createCreator({ ...A, tenantId: "tenant_b", name: "Cross Team" }), is("not_found", 404));
  await assert.rejects(createCreator({ ...A, tenantId: "tenant_a", name: "  " }), is("name_required"));
  await assert.rejects(createCreator({ ...A, tenantId: "tenant_a", name: "Dee", email: "not-an-email" }), is("bad_email"));
  await assert.rejects(getCreator({ teamId: "team_b", creatorId: ava.id }), is("not_found", 404));
  assert.equal(slugify("Élodie & the Café!"), "elodie-the-cafe");
});

test("connecting stores the token sealed, with the consent, and never returns it", async () => {
  const token = mockToken("ava-stone");
  const made = await connect(ava.id, "ava-stone", { token });
  avaConnection = made.connection;
  assert.equal(made.renewed, false);
  assert.deepEqual(made.grants, ["content.read", "insights.read"]);
  assert.deepEqual(
    { status: avaConnection.status, hasToken: avaConnection.hasToken, username: avaConnection.username, tenantId: avaConnection.tenantId },
    { status: "active", hasToken: true, username: "ava-stone", tenantId: "tenant_a" }
  );
  assert.ok(!JSON.stringify(made).includes(token) && !("tokenSealed" in avaConnection), "no view carries the token, sealed or not");
  const row = await sealedOf(avaConnection.id);
  assert.match(row.token_sealed, /^v1\.k1\./);
  assert.ok(!row.token_sealed.includes(token), "the database holds no readable token");
  assert.equal(row.token_key_id, "k1");
  assert.equal(await withConnectionToken({ ...A, connectionId: avaConnection.id }, vault, (opened) => opened === token), true);

  const [recorded] = await listConsents({ ...A, connectionId: avaConnection.id });
  assert.equal(recorded.statementVersion, "2027-01");
  assert.match(recorded.statementSha256, /^[0-9a-f]{64}$/);
  assert.equal(recorded.withdrawnAt, null);
  assert.deepEqual(await grantsInForce({ ...A, connectionId: avaConnection.id }), ["content.read", "insights.read"]);
});

test("no connection without consent, a known provider and the creator's own team", async () => {
  await assert.rejects(connect(ben.id, "ben-okoro", { consent: { ...consent(), grants: [] } }), is("consent_required"));
  await assert.rejects(connect(ben.id, "ben-okoro", { consent: { ...consent(), statement: " " } }), is("consent_required"));
  await assert.rejects(connect(ben.id, "ben-okoro", { consent: consent(["content.publish"]) }), is("bad_consent"));
  await assert.rejects(connect(ben.id, "ben-okoro", { consent: consent(["insights.share"]) }), is("bad_consent"));
  await assert.rejects(connect(ben.id, "ben-okoro", { provider: "myspace" }), is("unknown_provider"));
  await assert.rejects(connect(ben.id, "", {}), is("account_required"));
  await assert.rejects(recordConnection({ teamId: "team_b", creatorId: ben.id, provider: "mock", account: { id: "ben-okoro" }, token: mockToken("ben-okoro"), consent: consent() }, vault), is("not_found", 404));
  await assert.rejects(connect(ben.id, "ben-okoro", { token: "" }), (error) => error.code === "empty_token");
  const { rows } = await db.query("select count(*)::int as n from creator_connections where creator_id = $1", [ben.id]);
  assert.equal(rows[0].n, 0, "a refused connection leaves nothing behind");
  assert.equal((await db.query("select count(*)::int as n from creator_consents where creator_id = $1", [ben.id])).rows[0].n, 0);
});

test("one live connection per account per tenant; signing in again renews it", async () => {
  await assert.rejects(connect(ben.id, "ava-stone"), is("account_taken", 409));
  const token = mockToken("ava-stone");
  const again = await connect(ava.id, "ava-stone", { token, consent: consent(["content.read", "insights.read", "insights.share"]) });
  assert.equal(again.renewed, true);
  assert.equal(again.connection.id, avaConnection.id, "the same row, so its history stays");
  assert.equal(await withConnectionToken({ ...A, connectionId: avaConnection.id }, vault, (opened) => opened === token), true, "the new token replaced the old");
  assert.equal((await listConsents({ ...A, connectionId: avaConnection.id })).length, 2, "each sign-in records its own consent");
  assert.deepEqual(await grantsInForce({ ...A, connectionId: avaConnection.id }), ["content.read", "insights.read", "insights.share"]);

  const other = await createCreator({ ...A, tenantId: "tenant_a2", name: "Ava at the other tenant" });
  const second = await connect(other.id, "ava-stone");
  assert.notEqual(second.connection.id, avaConnection.id, "another tenant keeps its own connection and token");
});

test("another team cannot see, open, sync or disconnect a connection", async () => {
  const b = { teamId: "team_b", connectionId: avaConnection.id };
  await assert.rejects(getConnection(b), is("not_found", 404));
  await assert.rejects(withConnectionToken(b, vault, () => "opened"), is("not_found", 404));
  await assert.rejects(syncConnection(b, { vault }), is("not_found", 404));
  await assert.rejects(saveSync({ ...b, account: { metrics: {} }, media: [] }), is("not_found", 404));
  await assert.rejects(revokeConnection(b), is("not_found", 404));
  assert.deepEqual(await listMedia(b), []);
  assert.deepEqual(await listConsents(b), []);
  assert.deepEqual(await listCreators({ teamId: "team_b", tenantId: "tenant_a" }), []);
});

test("a sync stores the day's numbers and the posts as links and text; the same day replaces, the next day adds", async () => {
  const day1 = () => new Date("2027-01-01T15:00:00Z");
  const first = await syncConnection({ ...A, connectionId: avaConnection.id }, { vault, now: day1, mediaLimit: 6 });
  assert.deepEqual({ ok: first.ok, capturedOn: first.capturedOn, media: first.media }, { ok: true, capturedOn: "2027-01-01", media: 6 });
  assert.ok(first.connection.lastSyncedAt);
  const again = await syncConnection({ ...A, connectionId: avaConnection.id }, { vault, now: day1, mediaLimit: 6 });
  assert.equal(again.ok, true);
  const counts = async () => (await db.query(
    `select (select count(*)::int from creator_media where connection_id = $1) as media,
            (select count(*)::int from creator_metric_snapshots where connection_id = $1 and media_id is null) as account_days,
            (select count(*)::int from creator_metric_snapshots where connection_id = $1 and media_id is not null) as media_days`,
    [avaConnection.id]
  )).rows[0];
  assert.deepEqual(await counts(), { media: 6, account_days: 1, media_days: 6 }, "a second sync on the day replaced, it did not add");

  const media = await listMedia({ ...A, connectionId: avaConnection.id });
  assert.equal(media.length, 6);
  assert.ok(media[0].postedAt >= media[5].postedAt, "newest first");
  assert.ok(media[0].metrics.reach >= 0 && media[0].metricsOn === "2027-01-01");
  assert.match(media[0].permalink, /^https:\/\/social\.example\//);
  const columns = (await db.query("select column_name from information_schema.columns where table_name = 'creator_media'")).rows.map((r) => r.column_name);
  assert.ok(!columns.some((name) => /media_url|thumbnail|file|image|video_url/.test(name)), "there is nowhere to keep a creator's media");

  await syncConnection({ ...A, connectionId: avaConnection.id }, { vault, now: () => new Date("2027-01-04T15:00:00Z"), mediaLimit: 6 });
  const trend = await accountTrend({ ...A, connectionId: avaConnection.id });
  assert.deepEqual(trend.map((t) => t.day), ["2027-01-01", "2027-01-04"]);
  assert.ok(trend[1].metrics.followers >= trend[0].metrics.followers);
  assert.deepEqual(Object.keys(trend[0].metrics.audience).sort(), ["age", "city", "country", "gender"]);
  const listed = (await listCreators({ ...A, tenantId: "tenant_a" })).find((c) => c.id === ava.id);
  assert.equal(listed.connections.length, 1);
  assert.ok(!JSON.stringify(listed).includes("token_sealed") && !JSON.stringify(listed).includes("v1.k1."));
});

test("a sync reads only what the creator agreed to", async () => {
  const solo = await createCreator({ ...A, tenantId: "tenant_a", name: "Content Only" });
  const { connection } = await connect(solo.id, "content-only", { consent: consent(["content.read"]) });
  const calls = [];
  const watched = Object.fromEntries(Object.entries(mockProvider).map(([name, value]) =>
    [name, typeof value === "function" ? (...args) => { calls.push(name); return value(...args); } : value]));
  const result = await syncConnection({ ...A, connectionId: connection.id }, { vault, provider: watched, now: () => new Date("2027-01-01T15:00:00Z"), mediaLimit: 3 });
  assert.equal(result.ok, true);
  assert.deepEqual(calls, ["fetchAccount", "fetchMedia"], "insights were never asked for");
  assert.deepEqual((await listMedia({ ...A, connectionId: connection.id })).map((m) => m.metrics), [{}, {}, {}]);
  assert.deepEqual((await accountTrend({ ...A, connectionId: connection.id }))[0].metrics, {});
});

test("a refused token marks the connection expired; an outage marks an error the next sync clears", async () => {
  const gone = await createCreator({ ...A, tenantId: "tenant_a", name: "Expired Casey" });
  const expired = await connect(gone.id, "expired-casey");
  const refused = await syncConnection({ ...A, connectionId: expired.connection.id }, { vault });
  assert.deepEqual({ ok: refused.ok, status: refused.status }, { ok: false, status: "expired" });
  assert.equal((await getConnection({ ...A, connectionId: expired.connection.id })).status, "expired");
  await assert.rejects(syncConnection({ ...A, connectionId: expired.connection.id }, { vault }), is("not_active", 409));
  const renewed = await connect(gone.id, "expired-casey");
  assert.deepEqual({ id: renewed.connection.id, status: renewed.connection.status, lastError: renewed.connection.lastError },
    { id: expired.connection.id, status: "active", lastError: null }, "signing in again brings it back");

  const flaky = await createCreator({ ...A, tenantId: "tenant_a", name: "Flaky Fran" });
  const { connection } = await connect(flaky.id, "flaky-fran");
  let leaked;
  const down = { ...mockProvider, fetchAccount: async ({ token }) => { leaked = token; throw new ProviderError("unavailable", `Upstream said no to ${token}`); } };
  const failed = await syncConnection({ ...A, connectionId: connection.id }, { vault, provider: down });
  assert.deepEqual({ ok: failed.ok, status: failed.status }, { ok: false, status: "error" });
  const stored = await getConnection({ ...A, connectionId: connection.id });
  assert.ok(!failed.error.includes(leaked) && !stored.lastError.includes(leaked) && stored.lastError.includes("[token]"), "the token is scrubbed from a stored error");
  const ok = await syncConnection({ ...A, connectionId: connection.id }, { vault });
  assert.deepEqual({ ok: ok.ok, status: ok.connection.status, lastError: ok.connection.lastError }, { ok: true, status: "active", lastError: null });

  const wrong = { ...mockProvider, fetchAccount: async () => ({ id: "someone-else", username: "someone-else" }) };
  const mismatch = await syncConnection({ ...A, connectionId: connection.id }, { vault, provider: wrong });
  assert.equal(mismatch.status, "error");
  assert.match(mismatch.error, /different account/);
  await assert.rejects(syncConnection({ ...A, connectionId: connection.id }, { vault, provider: { ...mockProvider, fetchAccount: async () => { throw new TypeError("our bug"); } } }), TypeError);
  await assert.rejects(markConnectionStatus({ ...A, connectionId: connection.id, status: "active" }), is("bad_status"));
});

test("saveSync keeps what it is given within bounds", async () => {
  const bounds = await createCreator({ ...A, tenantId: "tenant_a", name: "Bounds" });
  const { connection } = await connect(bounds.id, "bounds");
  const saved = await saveSync({
    ...A, connectionId: connection.id, capturedOn: "2027-01-02",
    account: { username: "@renamed", metrics: { followers: 10, password: "x" } },
    media: [
      { id: "p1", kind: "hologram", caption: "c".repeat(5000), permalink: "javascript:alert(1)", postedAt: "not a date", metrics: { reach: 5, token: "x" } },
      { id: "", kind: "post" },
      { id: "p2", kind: "reel", permalink: "https://social.example/bounds/p/p2", postedAt: "2027-01-01T00:00:00Z", metrics: { avgWatchMs: 900 } }
    ]
  });
  assert.equal(saved.media, 2, "a post without an id is skipped");
  assert.equal(saved.connection.username, "renamed");
  const media = await listMedia({ ...A, connectionId: connection.id });
  const p1 = media.find((m) => m.providerMediaId === "p1");
  assert.deepEqual({ kind: p1.kind, permalink: p1.permalink, postedAt: p1.postedAt, caption: p1.caption.length, metrics: p1.metrics },
    { kind: "post", permalink: null, postedAt: null, caption: 2200, metrics: { reach: 5 } });
  assert.deepEqual((await accountTrend({ ...A, connectionId: connection.id }))[0].metrics, { followers: 10 });
  await assert.rejects(saveSync({ ...A, connectionId: connection.id, capturedOn: "01/02/2027", account: {}, media: [] }), is("bad_day"));
  await assert.rejects(saveSync({ ...A, connectionId: connection.id, account: {}, media: Array.from({ length: 201 }, (_, i) => ({ id: `x${i}` })) }), is("too_many_media"));
});

test("rotating the key re-seals a token under the new one", async () => {
  const rotated = { keys, activeKeyId: "k2" };
  assert.equal(await resealConnectionToken({ ...A, connectionId: avaConnection.id }, rotated), true);
  assert.equal((await sealedOf(avaConnection.id)).token_key_id, "k2");
  assert.equal(await resealConnectionToken({ ...A, connectionId: avaConnection.id }, rotated), false, "already under the active key");
  assert.equal((await syncConnection({ ...A, connectionId: avaConnection.id }, { vault: rotated, now: () => new Date("2027-01-04T16:00:00Z") })).ok, true);
  await assert.rejects(withConnectionToken({ ...A, connectionId: avaConnection.id }, { keys: parseTokenKeys(`k1:${key(1)}`) }, () => 1), (error) => error.code === "unknown_key");
});

test("a sealed token moved to another row does not open", async () => {
  const mover = await createCreator({ ...A, tenantId: "tenant_a", name: "Mover" });
  const { connection } = await connect(mover.id, "mover");
  const stolen = await sealedOf(avaConnection.id);
  await db.query("update creator_connections set token_sealed = $2, token_key_id = $3 where id = $1", [connection.id, stolen.token_sealed, stolen.token_key_id]);
  await assert.rejects(withConnectionToken({ ...A, connectionId: connection.id }, vault, () => 1), (error) => error.code === "seal_broken");
});

test("the database refuses an active connection with no token and a revoked one with a token", async () => {
  await assert.rejects(db.query("update creator_connections set token_sealed = null, token_key_id = null where id = $1", [avaConnection.id]), /creator_connections_active_has_token/);
  await assert.rejects(db.query("update creator_connections set status = 'revoked' where id = $1", [avaConnection.id]), /creator_connections_revoked_has_none/);
});

test("disconnecting deletes the token and everything read with it, keeps the record, and is safe to repeat", async () => {
  const before = (await listMedia({ ...A, connectionId: avaConnection.id })).length;
  assert.ok(before > 0);
  await assert.rejects(revokeConnection({ ...A, connectionId: avaConnection.id, reason: "because" }), is("bad_reason"));
  const done = await revokeConnection({ ...A, connectionId: avaConnection.id, reason: "creator", revokedBy: "user_staff" });
  assert.equal(done.alreadyRevoked, false);
  assert.equal(done.deleted.media, before);
  assert.ok(done.deleted.snapshots > before, "post numbers and the account's own days");
  assert.deepEqual(
    { status: done.connection.status, hasToken: done.connection.hasToken, reason: done.connection.revokeReason },
    { status: "revoked", hasToken: false, reason: "creator" }
  );
  assert.deepEqual(await sealedOf(avaConnection.id), { token_sealed: null, token_key_id: null });
  assert.deepEqual(await listMedia({ ...A, connectionId: avaConnection.id }), []);
  assert.deepEqual(await accountTrend({ ...A, connectionId: avaConnection.id }), []);
  const consents = await listConsents({ ...A, connectionId: avaConnection.id });
  assert.equal(consents.length, 2, "the proof of consent stays");
  assert.ok(consents.every((c) => c.withdrawnAt), "and is marked withdrawn");
  assert.deepEqual(await grantsInForce({ ...A, connectionId: avaConnection.id }), []);

  await assert.rejects(withConnectionToken({ ...A, connectionId: avaConnection.id }, vault, () => 1), is("not_active", 409));
  await assert.rejects(syncConnection({ ...A, connectionId: avaConnection.id }, { vault }), is("not_active", 409));
  await assert.rejects(saveSync({ ...A, connectionId: avaConnection.id, account: {}, media: [] }), is("not_active", 409));
  assert.equal((await revokeConnection({ ...A, connectionId: avaConnection.id })).alreadyRevoked, true);
  assert.deepEqual((await listCreators({ ...A, tenantId: "tenant_a" })).find((c) => c.id === ava.id).connections, [], "a disconnected account is not listed as connected");

  const back = await connect(ava.id, "ava-stone");
  assert.notEqual(back.connection.id, avaConnection.id, "connecting again after a disconnect is a new connection");
  assert.equal((await listMedia({ ...A, connectionId: back.connection.id })).length, 0, "and starts with nothing");
});

test("deleting a creator takes their connections, posts and numbers with them", async () => {
  const temp = await createCreator({ ...A, tenantId: "tenant_a", name: "Temp" });
  const { connection } = await connect(temp.id, "temp-account");
  await syncConnection({ ...A, connectionId: connection.id }, { vault, mediaLimit: 2 });
  await db.query("delete from creators where id = $1", [temp.id]);
  for (const table of ["creator_connections", "creator_consents", "creator_media", "creator_metric_snapshots"]) {
    const column = table === "creator_connections" ? "id" : "connection_id";
    assert.equal((await db.query(`select count(*)::int as n from ${table} where ${column} = $1`, [connection.id])).rows[0].n, 0, table);
  }
});
