// Connected accounts — the Postgres store.
//
// Creators, their connected accounts, what they agreed to, and the posts and
// numbers read from those accounts. Postgres only, like DGTL Pass: the JSON
// file store has no transactions, and connecting and disconnecting depend on
// them.
//
// Rules this file keeps:
//   - Every read and write is scoped by team. A row from another team does
//     not exist, whatever id is asked for.
//   - A token goes in sealed (vault.js) and comes out in one place only,
//     withConnectionToken(). No view this file returns carries a token, sealed
//     or not.
//   - A connection is never recorded without the consent that allowed it, in
//     the same transaction.
//   - Disconnecting deletes the token and everything read with it. The
//     connection row and the consent stay, as the record of what happened.

import crypto from "node:crypto";
import pg from "pg";
import { normalizeGrants } from "./capabilities.js";
import { cleanMetrics } from "./metrics.js";
import { PROVIDER_KEYS } from "./providers/index.js";
import { hashLinkToken, INVITE_DAYS_DEFAULT, INVITE_DAYS_MAX, isLinkToken, newLinkToken } from "./flow.js";
import { needsReseal, openToken, sealToken } from "./vault.js";

const { Pool } = pg;

export class ConnectionError extends Error {
  constructor(code, message, status = 400, field = undefined) {
    super(message);
    this.name = "ConnectionError";
    this.code = code;
    this.status = status;
    this.field = field;
  }
}

let pool = null;
let testDb = null;

// Tests hand in a PGlite instance ({ query, transaction }).
export function __setConnectionsDbForTests(db) {
  testDb = db;
}

export function connectionsDatabaseAvailable() {
  return Boolean(testDb || process.env.DATABASE_URL);
}

function getPool() {
  if (!process.env.DATABASE_URL) throw new ConnectionError("database_required", "Connected accounts need Postgres (DATABASE_URL).", 503);
  if (!pool) pool = new Pool({ connectionString: process.env.DATABASE_URL });
  return pool;
}

// Scripts and tests that own the process close the pool before exiting.
export async function closeConnectionsPool() {
  const current = pool;
  pool = null;
  if (current) await current.end();
}

async function query(text, params) {
  return testDb ? testDb.query(text, params) : getPool().query(text, params);
}

async function withTransaction(fn) {
  if (testDb) return testDb.transaction((tx) => fn(tx));
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

const newId = (prefix) => `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
const fail = (code, message, status, field) => new ConnectionError(code, message, status, field);
const notFound = (what) => fail("not_found", `${what} not found.`, 404);
const iso = (value) => (value ? new Date(value).toISOString() : null);

const MEDIA_KINDS = ["post", "carousel", "video", "reel", "story"];
const REVOKE_REASONS = ["creator", "staff", "provider", "deletion_request"];
const MAX_MEDIA_PER_SYNC = 200;
const MAX_CAPTION_CHARS = 2200;
const MAX_ERROR_CHARS = 300;

export function slugify(text) {
  return String(text || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function creatorView(row) {
  return { id: row.id, teamId: row.team_id, tenantId: row.tenant_id, slug: row.slug, name: row.name, email: row.email || null, status: row.status, createdAt: iso(row.created_at) };
}

/** A connection as anything outside this file sees it. Never a token. */
function connectionView(row) {
  return {
    id: row.id,
    teamId: row.team_id,
    tenantId: row.tenant_id,
    creatorId: row.creator_id,
    provider: row.provider,
    providerAccountId: row.provider_account_id,
    username: row.username || null,
    scopes: Array.isArray(row.scopes) ? row.scopes : [],
    status: row.status,
    hasToken: Boolean(row.token_sealed),
    tokenExpiresAt: iso(row.token_expires_at),
    lastSyncedAt: iso(row.last_synced_at),
    lastError: row.last_error || null,
    connectedAt: iso(row.connected_at),
    revokedAt: iso(row.revoked_at),
    revokeReason: row.revoke_reason || null
  };
}

// ---------------------------------------------------------------------------
// Creators
// ---------------------------------------------------------------------------

export async function createCreator({ teamId, tenantId, name, slug, email, createdBy }) {
  const cleanName = String(name || "").trim().slice(0, 120);
  if (!cleanName) throw fail("name_required", "A creator needs a name.", 400, "name");
  const cleanSlug = slugify(slug || cleanName);
  if (!cleanSlug) throw fail("slug_required", "That name has no letters or numbers to make an address from.", 400, "name");
  const cleanEmail = String(email || "").trim().toLowerCase() || null;
  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) throw fail("bad_email", "That email address does not look right.", 400, "email");
  const tenant = await query("select 1 from tenants where id = $1 and team_id = $2", [tenantId, teamId]);
  if (!tenant.rows[0]) throw notFound("Tenant");
  try {
    const { rows } = await query(
      `insert into creators (id, team_id, tenant_id, slug, name, email, created_by)
       values ($1, $2, $3, $4, $5, $6, $7) returning *`,
      [newId("crt"), teamId, tenantId, cleanSlug, cleanName, cleanEmail, createdBy || null]
    );
    return creatorView(rows[0]);
  } catch (error) {
    if (error?.code === "23505") throw fail("slug_taken", `This tenant already has a creator at "${cleanSlug}".`, 409, "slug");
    throw error;
  }
}

export async function getCreator({ teamId, creatorId }) {
  const { rows } = await query("select * from creators where id = $1 and team_id = $2", [creatorId, teamId]);
  if (!rows[0]) throw notFound("Creator");
  return creatorView(rows[0]);
}

/** A tenant's creators with their live connections, newest first. */
export async function listCreators({ teamId, tenantId }) {
  const creators = await query("select * from creators where team_id = $1 and tenant_id = $2 order by created_at desc, id", [teamId, tenantId]);
  const connections = await query(
    "select * from creator_connections where team_id = $1 and tenant_id = $2 and status <> 'revoked' order by connected_at desc, id",
    [teamId, tenantId]
  );
  return creators.rows.map((row) => ({
    ...creatorView(row),
    connections: connections.rows.filter((c) => c.creator_id === row.id).map(connectionView)
  }));
}

// ---------------------------------------------------------------------------
// Connections
// ---------------------------------------------------------------------------

/**
 * Record a sign-in: the sealed token and the consent that allowed it, together.
 * Signing in again with the same account renews that connection in place.
 *
 *   input  { teamId, creatorId, provider, account: { id, username }, scopes, token, tokenExpiresAt,
 *            consent: { grants, statementVersion, statement, userAgent } }
 *   vault  { keys, activeKeyId }                                   (vault.js vaultConfig())
 */
export function recordConnection(input, vault) {
  return recordConnectionIn(withTransaction, input, vault);
}

// `run` supplies the transaction: its own, or one the caller is already inside.
async function recordConnectionIn(run, input, vault) {
  const { teamId, creatorId, provider, account, scopes, token, tokenExpiresAt, consent } = input || {};
  if (!PROVIDER_KEYS.includes(provider)) throw fail("unknown_provider", "That network is not one this platform connects to.", 400, "provider");
  const accountId = String(account?.id || "").trim();
  if (!accountId || accountId.length > 120) throw fail("account_required", "The sign-in did not say which account it was for.", 400, "account");
  let grants;
  try {
    grants = normalizeGrants(consent?.grants);
  } catch (error) {
    throw fail("bad_consent", error.message, 400, "consent");
  }
  if (!grants.length) throw fail("consent_required", "An account is connected only with the creator's consent.", 400, "consent");
  const statement = String(consent?.statement || "").trim();
  const statementVersion = String(consent?.statementVersion || "").trim().slice(0, 40);
  if (!statement || !statementVersion) throw fail("consent_required", "The consent has to record the words the creator agreed to.", 400, "consent");
  const cleanScopes = [...new Set((Array.isArray(scopes) ? scopes : []).map((s) => String(s || "").trim()).filter(Boolean))].slice(0, 40);
  const expiresAt = tokenExpiresAt ? new Date(tokenExpiresAt) : null;
  if (expiresAt && Number.isNaN(expiresAt.getTime())) throw fail("bad_expiry", "The token's expiry is not a date.", 400, "tokenExpiresAt");

  return run(async (tx) => {
    const creator = (await tx.query("select * from creators where id = $1 and team_id = $2", [creatorId, teamId])).rows[0];
    if (!creator) throw notFound("Creator");
    if (creator.status !== "active") throw fail("creator_archived", "This creator is archived. Restore them before connecting an account.", 409);

    const live = (
      await tx.query(
        `select * from creator_connections
          where tenant_id = $1 and provider = $2 and provider_account_id = $3 and status <> 'revoked'
          for update`,
        [creator.tenant_id, provider, accountId]
      )
    ).rows[0];
    if (live && live.creator_id !== creator.id) {
      throw fail("account_taken", "That account is already connected for another creator in this tenant.", 409, "account");
    }

    const id = live?.id || newId("cxn");
    const { sealed, keyId } = sealToken({ token, connectionId: id, provider, keys: vault?.keys, activeKeyId: vault?.activeKeyId });
    const username = String(account?.username || "").replace(/^@/, "").trim().slice(0, 80) || null;
    const values = [id, username, JSON.stringify(cleanScopes), sealed, keyId, expiresAt];
    const row = live
      ? (
          await tx.query(
            `update creator_connections
                set username = $2, scopes = $3::jsonb, token_sealed = $4, token_key_id = $5, token_expires_at = $6,
                    status = 'active', last_error = null, updated_at = now()
              where id = $1 returning *`,
            values
          )
        ).rows[0]
      : (
          await tx.query(
            `insert into creator_connections
               (id, username, scopes, token_sealed, token_key_id, token_expires_at, team_id, tenant_id, creator_id, provider, provider_account_id)
             values ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9, $10, $11) returning *`,
            [...values, teamId, creator.tenant_id, creator.id, provider, accountId]
          )
        ).rows[0];

    const consentId = newId("cns");
    await tx.query(
      `insert into creator_consents (id, team_id, tenant_id, creator_id, connection_id, grants, statement_version, statement_sha256, user_agent)
       values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9)`,
      [consentId, teamId, creator.tenant_id, creator.id, id, JSON.stringify(grants), statementVersion,
       crypto.createHash("sha256").update(statement, "utf8").digest("hex"), String(consent?.userAgent || "").slice(0, 300) || null]
    );
    return { connection: connectionView(row), consentId, grants, renewed: Boolean(live) };
  });
}

async function connectionRow(db, { teamId, connectionId }, lock = "") {
  const { rows } = await db.query(`select * from creator_connections where id = $1 and team_id = $2 ${lock}`, [connectionId, teamId]);
  if (!rows[0]) throw notFound("Connection");
  return rows[0];
}

export async function getConnection({ teamId, connectionId }) {
  return connectionView(await connectionRow({ query }, { teamId, connectionId }));
}

/** What the creator agreed to for this connection, newest first. */
export async function listConsents({ teamId, connectionId }) {
  const { rows } = await query(
    "select * from creator_consents where team_id = $1 and connection_id = $2 order by granted_at desc, id desc",
    [teamId, connectionId]
  );
  return rows.map((row) => ({
    id: row.id,
    grants: Array.isArray(row.grants) ? row.grants : [],
    statementVersion: row.statement_version,
    statementSha256: row.statement_sha256,
    grantedAt: iso(row.granted_at),
    withdrawnAt: iso(row.withdrawn_at)
  }));
}

/** The capabilities in force for a connection: its newest consent that has not been withdrawn. */
export async function grantsInForce({ teamId, connectionId }) {
  const current = (await listConsents({ teamId, connectionId })).find((consent) => !consent.withdrawnAt);
  return current ? current.grants : [];
}

/**
 * The one way a token leaves the vault: fn(token, connection) runs with it and
 * its result is returned. The token is not held in a transaction and is not
 * part of anything this returns unless fn puts it there, which it must not.
 */
export async function withConnectionToken({ teamId, connectionId }, vault, fn) {
  const row = await connectionRow({ query }, { teamId, connectionId });
  // "error" is a failed sync, which the next sync may clear. "expired" needs a new sign-in.
  if (!["active", "error"].includes(row.status) || !row.token_sealed) {
    throw fail("not_active", row.status === "revoked" ? "This account was disconnected." : "This account needs to be connected again.", 409);
  }
  const token = openToken({ sealed: row.token_sealed, connectionId: row.id, provider: row.provider, keys: vault?.keys });
  return fn(token, connectionView(row));
}

/** Note that the network refused the token ("expired") or a sync failed ("error"). */
export async function markConnectionStatus({ teamId, connectionId, status, error }) {
  if (!["expired", "error"].includes(status)) throw fail("bad_status", "A connection can be marked expired or error here.", 400);
  const { rows } = await query(
    `update creator_connections set status = $3, last_error = $4, updated_at = now()
      where id = $1 and team_id = $2 and status <> 'revoked' returning *`,
    [connectionId, teamId, status, String(error || "").slice(0, MAX_ERROR_CHARS) || null]
  );
  if (!rows[0]) throw notFound("Connection");
  return connectionView(rows[0]);
}

/** Seal the token again under the active key, if it is under an older one. Returns whether it changed. */
export async function resealConnectionToken({ teamId, connectionId }, vault) {
  return withTransaction(async (tx) => {
    const row = await connectionRow(tx, { teamId, connectionId }, "for update");
    if (!row.token_sealed || !needsReseal(row.token_sealed, vault.activeKeyId)) return false;
    const token = openToken({ sealed: row.token_sealed, connectionId: row.id, provider: row.provider, keys: vault.keys });
    const { sealed, keyId } = sealToken({ token, connectionId: row.id, provider: row.provider, keys: vault.keys, activeKeyId: vault.activeKeyId });
    await tx.query("update creator_connections set token_sealed = $2, token_key_id = $3, updated_at = now() where id = $1", [row.id, sealed, keyId]);
    return true;
  });
}

/**
 * Disconnect: the token goes, everything read with it goes, and the consent is
 * marked withdrawn. Safe to call twice.
 */
export async function revokeConnection({ teamId, connectionId, reason = "staff", revokedBy }) {
  if (!REVOKE_REASONS.includes(reason)) throw fail("bad_reason", `A disconnect is recorded as one of: ${REVOKE_REASONS.join(", ")}.`, 400, "reason");
  return withTransaction(async (tx) => {
    const row = await connectionRow(tx, { teamId, connectionId }, "for update");
    const snapshots = await tx.query("delete from creator_metric_snapshots where connection_id = $1", [row.id]);
    const media = await tx.query("delete from creator_media where connection_id = $1", [row.id]);
    await tx.query("update creator_consents set withdrawn_at = now() where connection_id = $1 and withdrawn_at is null", [row.id]);
    const deleted = { media: media.rowCount ?? media.affectedRows ?? 0, snapshots: snapshots.rowCount ?? snapshots.affectedRows ?? 0 };
    if (row.status === "revoked") return { connection: connectionView(row), deleted, alreadyRevoked: true };
    const { rows } = await tx.query(
      `update creator_connections
          set status = 'revoked', token_sealed = null, token_key_id = null, token_expires_at = null,
              revoked_at = now(), revoked_by = $2, revoke_reason = $3, last_error = null, updated_at = now()
        where id = $1 returning *`,
      [row.id, revokedBy || null, reason]
    );
    return { connection: connectionView(rows[0]), deleted, alreadyRevoked: false };
  });
}

// ---------------------------------------------------------------------------
// What a sync read
// ---------------------------------------------------------------------------

function dayOf(value) {
  const text = value instanceof Date ? value.toISOString().slice(0, 10) : String(value || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(`${text}T00:00:00Z`))) throw fail("bad_day", "A snapshot's day is YYYY-MM-DD.", 400, "capturedOn");
  return text;
}

async function saveSnapshot(tx, { teamId, tenantId, connectionId, mediaId, capturedOn, metrics }) {
  await tx.query(
    `insert into creator_metric_snapshots (id, team_id, tenant_id, connection_id, media_id, captured_on, metrics)
     values ($1, $2, $3, $4, $5, $6::date, $7::jsonb)
     on conflict (connection_id, (coalesce(media_id, '')), captured_on)
     do update set metrics = excluded.metrics, updated_at = now()`,
    [newId("cms"), teamId, tenantId, connectionId, mediaId, capturedOn, JSON.stringify(metrics)]
  );
}

/**
 * Store one read of an account: its numbers for the day, its posts, and each
 * post's numbers. A second sync on the same day replaces that day's numbers.
 *
 *   { teamId, connectionId, capturedOn, account: { username, metrics },
 *     media: [{ id, kind, caption, permalink, postedAt, metrics }] }
 */
export async function saveSync({ teamId, connectionId, capturedOn, account, media }) {
  const day = dayOf(capturedOn || new Date());
  const items = Array.isArray(media) ? media : [];
  if (items.length > MAX_MEDIA_PER_SYNC) throw fail("too_many_media", `A sync stores at most ${MAX_MEDIA_PER_SYNC} posts.`, 400, "media");
  return withTransaction(async (tx) => {
    const row = await connectionRow(tx, { teamId, connectionId }, "for update");
    if (row.status === "revoked") throw fail("not_active", "This account was disconnected.", 409);
    const scope = { teamId, tenantId: row.tenant_id, connectionId: row.id };
    await saveSnapshot(tx, { ...scope, mediaId: null, capturedOn: day, metrics: cleanMetrics("account", account?.metrics) });

    let stored = 0;
    for (const item of items) {
      const providerMediaId = String(item?.id || "").trim();
      if (!providerMediaId || providerMediaId.length > 120) continue;
      const permalink = /^https:\/\/[^\s]+$/.test(String(item.permalink || "")) ? String(item.permalink).slice(0, 500) : null;
      const postedAt = item.postedAt && !Number.isNaN(Date.parse(item.postedAt)) ? new Date(item.postedAt) : null;
      const saved = await tx.query(
        `insert into creator_media (id, team_id, tenant_id, connection_id, provider_media_id, kind, caption, permalink, posted_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         on conflict (connection_id, provider_media_id)
         do update set kind = excluded.kind, caption = excluded.caption, permalink = excluded.permalink, posted_at = excluded.posted_at, updated_at = now()
         returning id`,
        [newId("cmd"), teamId, row.tenant_id, row.id, providerMediaId, MEDIA_KINDS.includes(item.kind) ? item.kind : "post",
         String(item.caption || "").slice(0, MAX_CAPTION_CHARS), permalink, postedAt]
      );
      await saveSnapshot(tx, { ...scope, mediaId: saved.rows[0].id, capturedOn: day, metrics: cleanMetrics("media", item.metrics) });
      stored += 1;
    }

    const username = String(account?.username || "").replace(/^@/, "").trim().slice(0, 80) || row.username;
    const updated = await tx.query(
      `update creator_connections
          set username = $2, last_synced_at = now(), last_error = null,
              status = case when status = 'error' then 'active' else status end, updated_at = now()
        where id = $1 returning *`,
      [row.id, username]
    );
    return { connection: connectionView(updated.rows[0]), capturedOn: day, media: stored };
  });
}

/** A connection's posts, newest first, each with its latest numbers. */
export async function listMedia({ teamId, connectionId, limit = 50 }) {
  const { rows } = await query(
    `select m.*,
            (select s.metrics from creator_metric_snapshots s where s.media_id = m.id order by s.captured_on desc limit 1) as metrics,
            (select s.captured_on::text from creator_metric_snapshots s where s.media_id = m.id order by s.captured_on desc limit 1) as metrics_on
       from creator_media m
      where m.team_id = $1 and m.connection_id = $2
      order by m.posted_at desc nulls last, m.id
      limit $3`,
    [teamId, connectionId, Math.max(1, Math.min(200, Number(limit) || 50))]
  );
  return rows.map((row) => ({
    id: row.id,
    providerMediaId: row.provider_media_id,
    kind: row.kind,
    caption: row.caption,
    permalink: row.permalink || null,
    postedAt: iso(row.posted_at),
    metrics: row.metrics || {},
    metricsOn: row.metrics_on || null
  }));
}

/** The account's own numbers by day, oldest first. */
export async function accountTrend({ teamId, connectionId, days = 90 }) {
  const { rows } = await query(
    `select captured_on::text as day, metrics from creator_metric_snapshots
      where team_id = $1 and connection_id = $2 and media_id is null
      order by captured_on desc limit $3`,
    [teamId, connectionId, Math.max(1, Math.min(730, Number(days) || 90))]
  );
  return rows.reverse().map((row) => ({ day: row.day, metrics: row.metrics || {} }));
}

// ---------------------------------------------------------------------------
// Invites and manage links: how a creator with no login connects and disconnects
// ---------------------------------------------------------------------------

function inviteState(row, now = new Date()) {
  if (row.revoked_at) return "revoked";
  if (row.used_at) return "used";
  if (new Date(row.expires_at).getTime() <= now.getTime()) return "expired";
  return "open";
}

function inviteView(row, now) {
  return {
    id: row.id,
    teamId: row.team_id,
    tenantId: row.tenant_id,
    creatorId: row.creator_id,
    provider: row.provider,
    grants: Array.isArray(row.grants) ? row.grants : [],
    state: inviteState(row, now),
    expiresAt: iso(row.expires_at),
    usedAt: iso(row.used_at),
    connectionId: row.connection_id || null,
    createdAt: iso(row.created_at)
  };
}

/**
 * Make an invite link for one creator, one network and a set of capabilities.
 * Returns { invite, token }. The token is returned this once and never stored.
 */
export async function createInvite({ teamId, creatorId, provider, grants, days = INVITE_DAYS_DEFAULT, createdBy }) {
  if (!PROVIDER_KEYS.includes(provider)) throw fail("unknown_provider", "That network is not one this platform connects to.", 400, "provider");
  let asked;
  try {
    asked = normalizeGrants(grants);
  } catch (error) {
    throw fail("bad_grants", error.message, 400, "grants");
  }
  if (!asked.length) throw fail("grants_required", "An invite has to say what the creator is being asked for.", 400, "grants");
  const span = Math.max(1, Math.min(INVITE_DAYS_MAX, Math.round(Number(days) || INVITE_DAYS_DEFAULT)));
  const creator = (await query("select * from creators where id = $1 and team_id = $2", [creatorId, teamId])).rows[0];
  if (!creator) throw notFound("Creator");
  if (creator.status !== "active") throw fail("creator_archived", "This creator is archived. Restore them before inviting them.", 409);
  const token = newLinkToken();
  const { rows } = await query(
    `insert into creator_invites (id, team_id, tenant_id, creator_id, provider, grants, token_hash, expires_at, created_by)
     values ($1, $2, $3, $4, $5, $6::jsonb, $7, now() + ($8 || ' days')::interval, $9) returning *`,
    [newId("inv"), teamId, creator.tenant_id, creator.id, provider, JSON.stringify(asked), hashLinkToken(token), String(span), createdBy || null]
  );
  return { invite: inviteView(rows[0]), token };
}

export async function listInvites({ teamId, creatorId }) {
  const { rows } = await query("select * from creator_invites where team_id = $1 and creator_id = $2 order by created_at desc, id", [teamId, creatorId]);
  return rows.map((row) => inviteView(row));
}

/** Cancel an invite that has not been used. Returns the invite. */
export async function revokeInvite({ teamId, inviteId }) {
  const { rows } = await query(
    `update creator_invites set revoked_at = coalesce(revoked_at, now())
      where id = $1 and team_id = $2 and used_at is null returning *`,
    [inviteId, teamId]
  );
  if (!rows[0]) throw notFound("Invite");
  return inviteView(rows[0]);
}

/**
 * The invite behind a link, for the page the creator lands on. The token is
 * the authority here, so there is no team to scope by. Null for a token that
 * matches nothing; a used, expired or cancelled invite is returned with its state.
 */
export async function getInviteByToken(token, { now = new Date() } = {}) {
  if (!isLinkToken(token)) return null;
  const { rows } = await query(
    `select i.*, c.name as creator_name, c.status as creator_status
       from creator_invites i join creators c on c.id = i.creator_id
      where i.token_hash = $1`,
    [hashLinkToken(token)]
  );
  if (!rows[0]) return null;
  return { ...inviteView(rows[0], now), creatorName: rows[0].creator_name, creatorActive: rows[0].creator_status === "active" };
}

/**
 * Finish a sign-in that began from an invite: use the invite up, record the
 * connection with its consent, and mint the creator's manage link, all or
 * nothing. Returns { connection, manageToken, renewed, grants }.
 *
 *   input { token, account, scopes, accessToken, tokenExpiresAt, consent: { statement, statementVersion, userAgent } }
 */
export async function redeemInvite(input, vault, { now = new Date() } = {}) {
  const { token, account, scopes, accessToken, tokenExpiresAt, consent } = input || {};
  if (!isLinkToken(token)) throw notFound("Invite");
  return withTransaction(async (tx) => {
    const invite = (await tx.query("select * from creator_invites where token_hash = $1 for update", [hashLinkToken(token)])).rows[0];
    if (!invite) throw notFound("Invite");
    const state = inviteState(invite, now);
    if (state !== "open") throw fail(`invite_${state}`, state === "used" ? "This link has already been used." : "This link is no longer valid. Ask for a new one.", 410);
    const recorded = await recordConnectionIn((fn) => fn(tx), {
      teamId: invite.team_id,
      creatorId: invite.creator_id,
      provider: invite.provider,
      account,
      scopes,
      token: accessToken,
      tokenExpiresAt,
      consent: { ...consent, grants: invite.grants }
    }, vault);
    // A new manage link each time: signing in again retires the old one.
    const manageToken = newLinkToken();
    await tx.query("update creator_connections set manage_token_hash = $2 where id = $1", [recorded.connection.id, hashLinkToken(manageToken)]);
    await tx.query("update creator_invites set used_at = now(), connection_id = $2 where id = $1", [invite.id, recorded.connection.id]);
    return { ...recorded, manageToken };
  });
}

async function rowByManageToken(token) {
  if (!isLinkToken(token)) return null;
  const { rows } = await query(
    `select x.*, c.name as creator_name from creator_connections x join creators c on c.id = x.creator_id
      where x.manage_token_hash = $1`,
    [hashLinkToken(token)]
  );
  return rows[0] || null;
}

/** The connection behind a creator's manage link, or null. Never a token. */
export async function getConnectionByManageToken(token) {
  const row = await rowByManageToken(token);
  if (!row) return null;
  const connection = connectionView(row);
  const grants = await grantsInForce({ teamId: row.team_id, connectionId: row.id });
  return { connection, creatorName: row.creator_name, grants };
}

/** The creator disconnects with their manage link. Null for a link that matches nothing. */
export async function revokeByManageToken(token) {
  const row = await rowByManageToken(token);
  if (!row) return null;
  return revokeConnection({ teamId: row.team_id, connectionId: row.id, reason: "creator" });
}

/** A tenant's display name, for the pages a creator sees. */
export async function tenantDisplayName(tenantId) {
  const { rows } = await query("select slug, config -> 'brand' ->> 'name' as name from tenants where id = $1", [tenantId]);
  return String(rows[0]?.name || "").trim() || rows[0]?.slug || "";
}
