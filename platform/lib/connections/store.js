// Connected accounts — the Postgres store (migration 017).
//
// Rules this file keeps:
//   - Every read and write is scoped by team_id. A row from another team does
//     not exist as far as a caller can tell.
//   - A token leaves this file only through withConnectionToken(), which hands
//     it to one function and returns that function's result. No view, list or
//     error ever carries a token or its sealed form.
//   - Revoking a connection deletes its token and everything read through it
//     (profile, posts and numbers) in one transaction. What stays is the
//     creator's name, the account id and the consent row, marked withdrawn:
//     the proof of who agreed to what.
//   - The platform keeps links, captions and numbers. Never a creator's media.

import crypto from "node:crypto";
import pg from "pg";
import { normalizeGrants } from "./capabilities.js";
import { cleanMetrics } from "./metrics.js";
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

export const STORED_PROVIDERS = Object.freeze(["mock", "tiktok", "instagram"]);
export const REVOKE_REASONS = Object.freeze(["creator", "staff", "provider", "deletion_request"]);
const MEDIA_KINDS = ["post", "carousel", "video", "reel", "story"];
const MAX_MEDIA_PER_SYNC = 200;
// A token this close to its expiry is refreshed before it is used.
const REFRESH_WITHIN_MS = 5 * 60 * 1000;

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
const text = (value, max) => String(value ?? "").replace(/\u0000/g, "").trim().slice(0, max);
const iso = (value) => (value ? new Date(value).toISOString() : null);
const notFound = (what) => new ConnectionError("not_found", `${what} not found.`, 404);

function slugify(value) {
  return text(value, 80).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}

function dateOnly(value, now = new Date()) {
  const day = value ? String(value) : now.toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) throw new ConnectionError("bad_date", "capturedOn must be a date like 2027-01-31.", 400, "capturedOn");
  return day;
}

/** A funnel source label: short, lower case, letters, digits and dashes. */
export function cleanSource(value) {
  const label = text(value, 60).toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return label || null;
}

function cleanProfile(raw) {
  const out = {};
  const bio = text(raw?.bio, 600);
  if (bio) out.bio = bio;
  if (typeof raw?.verified === "boolean") out.verified = raw.verified;
  const url = text(raw?.profileUrl, 300);
  if (/^https:\/\/[^\s]+$/.test(url)) out.profileUrl = url;
  return out;
}

const mapCreator = (row) => ({
  id: row.id,
  teamId: row.team_id,
  tenantId: row.tenant_id,
  slug: row.slug,
  name: row.name,
  email: row.email || null,
  status: row.status,
  origin: row.origin,
  source: row.source || null,
  createdAt: iso(row.created_at)
});

// What the rest of the app may see of a connection. No token, no sealed value.
const mapConnection = (row) => ({
  id: row.id,
  teamId: row.team_id,
  tenantId: row.tenant_id,
  creatorId: row.creator_id,
  provider: row.provider,
  providerAccountId: row.provider_account_id,
  username: row.username || null,
  displayName: row.display_name || null,
  profile: row.profile || {},
  scopes: row.scopes || [],
  status: row.status,
  hasToken: Boolean(row.token_sealed),
  tokenExpiresAt: iso(row.token_expires_at),
  lastSyncedAt: iso(row.last_synced_at),
  lastError: row.last_error || null,
  connectedAt: iso(row.connected_at),
  revokedAt: iso(row.revoked_at),
  revokeReason: row.revoke_reason || null
});

// ---------------------------------------------------------------------------
// Tenants and creators
// ---------------------------------------------------------------------------

/** The tenant a join page belongs to: { id, teamId, slug, name } or null. Active tenants with a team only. */
export async function getJoinTenant(slug) {
  const { rows } = await query(
    `select id, team_id, slug, config from tenants where slug = $1 and status = 'active' and team_id is not null limit 1`,
    [text(slug, 80)]
  );
  const row = rows[0];
  if (!row) return null;
  const config = row.config || {};
  return { id: row.id, teamId: row.team_id, slug: row.slug, name: text(config.brand?.name || config.name || row.slug, 80) };
}

/** A team's tenants that can have a join page: active rows in the database. */
export async function listJoinTenants({ teamId }) {
  const { rows } = await query(`select id, slug, config from tenants where team_id = $1 and status = 'active' order by created_at`, [teamId]);
  return rows.map((row) => ({ id: row.id, slug: row.slug, name: text(row.config?.brand?.name || row.config?.name || row.slug, 80) }));
}

async function freeSlug(db, tenantId, wanted) {
  const base = slugify(wanted) || "creator";
  const { rows } = await db.query(`select slug from creators where tenant_id = $1 and (slug = $2 or slug like $3)`, [tenantId, base, `${base}-%`]);
  const taken = new Set(rows.map((row) => row.slug));
  if (!taken.has(base)) return base;
  for (let n = 2; n < 500; n += 1) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
  return `${base}-${crypto.randomBytes(3).toString("hex")}`;
}

async function insertCreator(db, { teamId, tenantId, name, slug, email, origin, source, createdBy }) {
  const cleanName = text(name, 120);
  if (!cleanName) throw new ConnectionError("name_required", "A creator needs a name.", 400, "name");
  const cleanEmail = text(email, 200).toLowerCase() || null;
  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) throw new ConnectionError("bad_email", "That email address does not look right.", 400, "email");
  const tenant = await db.query(`select 1 from tenants where id = $1 and team_id = $2`, [tenantId, teamId]);
  if (!tenant.rows[0]) throw notFound("Tenant");
  const { rows } = await db.query(
    `insert into creators (id, team_id, tenant_id, slug, name, email, origin, created_by, source)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning *`,
    [newId("crt"), teamId, tenantId, await freeSlug(db, tenantId, slug || cleanName), cleanName, cleanEmail, origin === "self" ? "self" : "staff", createdBy || null, cleanSource(source)]
  );
  return mapCreator(rows[0]);
}

export async function createCreator(input) {
  return withTransaction((tx) => insertCreator(tx, input));
}

export async function getCreator({ teamId, creatorId }) {
  const { rows } = await query(`select * from creators where id = $1 and team_id = $2`, [creatorId, teamId]);
  return rows[0] ? mapCreator(rows[0]) : null;
}

/** A team's creators, newest first, each with its connections (no tokens) and latest account numbers. */
export async function listCreators({ teamId, tenantId }) {
  const creators = await query(
    `select * from creators where team_id = $1 and ($2::text is null or tenant_id = $2) and status = 'active' order by created_at desc limit 500`,
    [teamId, tenantId || null]
  );
  if (!creators.rows.length) return [];
  const connections = await listConnections({ teamId });
  const byCreator = new Map();
  for (const connection of connections) {
    if (!byCreator.has(connection.creatorId)) byCreator.set(connection.creatorId, []);
    byCreator.get(connection.creatorId).push(connection);
  }
  return creators.rows.map((row) => ({ ...mapCreator(row), connections: byCreator.get(row.id) || [] }));
}

// ---------------------------------------------------------------------------
// Connections
// ---------------------------------------------------------------------------

const LATEST_ACCOUNT_METRICS = `(select s.metrics from creator_metric_snapshots s
   where s.connection_id = c.id and s.media_id is null order by s.captured_on desc limit 1)`;

/** Connections for a team or one creator, live ones first. Each carries its newest account numbers as `metrics`. */
export async function listConnections({ teamId, creatorId }) {
  const { rows } = await query(
    `select c.*, ${LATEST_ACCOUNT_METRICS} as latest_metrics from creator_connections c
      where c.team_id = $1 and ($2::text is null or c.creator_id = $2)
      order by (c.status = 'revoked'), c.connected_at desc`,
    [teamId, creatorId || null]
  );
  return rows.map((row) => ({ ...mapConnection(row), metrics: row.latest_metrics || null }));
}

export async function getConnection({ teamId, connectionId }) {
  const { rows } = await query(`select * from creator_connections where id = $1 and team_id = $2`, [connectionId, teamId]);
  return rows[0] ? mapConnection(rows[0]) : null;
}

/** The live connection for a network account in a tenant, if one exists: how a returning creator is recognised. */
export async function findLiveConnection({ tenantId, provider, providerAccountId }) {
  const { rows } = await query(
    `select * from creator_connections where tenant_id = $1 and provider = $2 and provider_account_id = $3 and status <> 'revoked' limit 1`,
    [tenantId, provider, String(providerAccountId)]
  );
  return rows[0] ? mapConnection(rows[0]) : null;
}

function sealed(vault, connectionId, provider, tokens) {
  const access = sealToken({ token: tokens.token, connectionId, provider, keys: vault.keys, activeKeyId: vault.activeKeyId });
  const refresh = tokens.refreshToken
    ? sealToken({ token: tokens.refreshToken, connectionId, provider, purpose: "refresh", keys: vault.keys, activeKeyId: vault.activeKeyId })
    : null;
  return { access, refresh };
}

/**
 * Store a sign-in: the account, its token and what the creator agreed to.
 *
 * With `creatorId` the account is linked to that creator. Without it, a
 * returning account signs back in to its own creator, and a new account gets a
 * new creator (origin 'self'). An account already linked to someone else in
 * this tenant is refused.
 *
 * vault = { keys, activeKeyId } from vaultConfig().
 * Returns { creator, connection, consentId, createdCreator, reconnected }.
 */
export async function recordConnection(input, vault) {
  const { teamId, tenantId, provider, account = {}, tokens = {}, consent = {} } = input;
  if (!STORED_PROVIDERS.includes(provider)) throw new ConnectionError("unknown_provider", "That network is not supported.", 400, "provider");
  const accountId = text(account.id, 120);
  if (!accountId) throw new ConnectionError("account_required", "The network did not say which account signed in.", 502);
  let grants;
  try {
    grants = normalizeGrants(consent.grants);
  } catch (error) {
    throw new ConnectionError("bad_consent", error.message, 400, "consent");
  }
  const statement = text(consent.statement, 8000);
  const statementVersion = text(consent.statementVersion, 40);
  if (!grants.length || !statement || !statementVersion) throw new ConnectionError("consent_required", "A connection needs the creator's consent and the words they agreed to.", 400, "consent");
  const scopes = [...new Set((Array.isArray(input.scopes) ? input.scopes : []).map((scope) => text(scope, 80)).filter(Boolean))].slice(0, 40);
  const username = text(account.username, 120) || null;
  const displayName = text(account.name, 120) || null;
  const profile = cleanProfile(account.profile);

  return withTransaction(async (tx) => {
    const live = await tx.query(
      `select * from creator_connections where tenant_id = $1 and provider = $2 and provider_account_id = $3 and status <> 'revoked' for update`,
      [tenantId, provider, accountId]
    );
    const existing = live.rows[0] || null;
    if (existing && existing.team_id !== teamId) throw notFound("Tenant");
    if (existing && input.creatorId && existing.creator_id !== input.creatorId) {
      throw new ConnectionError("account_taken", "That account is already connected to another creator here.", 409);
    }

    let creator;
    let createdCreator = false;
    // Someone who disconnected and comes back is the same creator, not a second one.
    const past = existing || input.creatorId ? null : (await tx.query(
      `select c.creator_id from creator_connections c join creators k on k.id = c.creator_id and k.status = 'active'
        where c.tenant_id = $1 and c.team_id = $2 and c.provider = $3 and c.provider_account_id = $4
        order by c.revoked_at desc nulls last limit 1`,
      [tenantId, teamId, provider, accountId]
    )).rows[0];
    const creatorId = input.creatorId || existing?.creator_id || past?.creator_id || null;
    if (creatorId) {
      const found = await tx.query(`select * from creators where id = $1 and team_id = $2 and tenant_id = $3 and status = 'active'`, [creatorId, teamId, tenantId]);
      if (!found.rows[0]) throw notFound("Creator");
      creator = mapCreator(found.rows[0]);
    } else {
      creator = await insertCreator(tx, { teamId, tenantId, name: displayName || username || "New creator", slug: username || displayName, origin: "self", source: input.source });
      createdCreator = true;
    }

    const connectionId = existing?.id || newId("cxn");
    const seal = sealed(vault, connectionId, provider, tokens);
    const values = [
      username, displayName, JSON.stringify(profile), JSON.stringify(scopes),
      seal.access.sealed, seal.access.keyId, tokens.expiresAt ? new Date(tokens.expiresAt) : null,
      seal.refresh?.sealed || null, tokens.refreshExpiresAt ? new Date(tokens.refreshExpiresAt) : null
    ];
    let row;
    if (existing) {
      row = (await tx.query(
        `update creator_connections set username = $1, display_name = $2, profile = $3::jsonb, scopes = $4::jsonb,
                token_sealed = $5, token_key_id = $6, token_expires_at = $7, refresh_sealed = $8, refresh_expires_at = $9,
                status = 'active', last_error = null, connected_at = now(), updated_at = now()
          where id = $10 returning *`,
        [...values, connectionId]
      )).rows[0];
    } else {
      row = (await tx.query(
        `insert into creator_connections
           (username, display_name, profile, scopes, token_sealed, token_key_id, token_expires_at, refresh_sealed, refresh_expires_at,
            id, team_id, tenant_id, creator_id, provider, provider_account_id)
         values ($1, $2, $3::jsonb, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) returning *`,
        [...values, connectionId, teamId, tenantId, creator.id, provider, accountId]
      )).rows[0];
    }

    const consentId = newId("cns");
    await tx.query(
      `insert into creator_consents (id, team_id, tenant_id, creator_id, connection_id, grants, statement_version, statement_sha256, user_agent)
       values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9)`,
      [consentId, teamId, tenantId, creator.id, connectionId, JSON.stringify(grants), statementVersion,
        crypto.createHash("sha256").update(statement, "utf8").digest("hex"), text(consent.userAgent, 300) || null]
    );
    return { creator, connection: mapConnection(row), consentId, createdCreator, reconnected: Boolean(existing) };
  });
}

/** What a creator has agreed to for a connection, newest first. */
export async function listConsents({ teamId, creatorId }) {
  const { rows } = await query(
    `select * from creator_consents where team_id = $1 and creator_id = $2 order by granted_at desc, id desc`,
    [teamId, creatorId]
  );
  return rows.map((row) => ({
    id: row.id,
    connectionId: row.connection_id,
    grants: row.grants || [],
    statementVersion: row.statement_version,
    statementSha256: row.statement_sha256,
    grantedAt: iso(row.granted_at),
    withdrawnAt: iso(row.withdrawn_at)
  }));
}

/** The capabilities in force for a connection: its newest consent that has not been withdrawn. */
export async function activeGrants({ teamId, connectionId }) {
  const { rows } = await query(
    `select grants from creator_consents where team_id = $1 and connection_id = $2 and withdrawn_at is null order by granted_at desc, id desc limit 1`,
    [teamId, connectionId]
  );
  return rows[0]?.grants || [];
}

/**
 * Run `fn(token, connection)` with an active connection's access token and
 * return what it returns. When the token is about to expire and the network
 * gave a refresh token, `refresh({ refreshToken })` is called first and the new
 * pair is stored. The token never leaves through any other path.
 */
export async function withConnectionToken({ teamId, connectionId }, vault, fn, { refresh = null, now = () => new Date() } = {}) {
  const { rows } = await query(`select * from creator_connections where id = $1 and team_id = $2`, [connectionId, teamId]);
  const row = rows[0];
  if (!row) throw notFound("Connection");
  if (row.status === "revoked" || !row.token_sealed) throw new ConnectionError("not_connected", "This account is not connected.", 409);
  const binding = { connectionId: row.id, provider: row.provider, keys: vault.keys };
  let token = openToken({ sealed: row.token_sealed, ...binding });
  let current = row;

  const expiring = row.token_expires_at && new Date(row.token_expires_at).getTime() - now().getTime() < REFRESH_WITHIN_MS;
  if (expiring && row.refresh_sealed && refresh) {
    const fresh = await refresh({ provider: row.provider, refreshToken: openToken({ sealed: row.refresh_sealed, purpose: "refresh", ...binding }) });
    // A network may rotate the refresh token or keep it: keep ours when it sends none.
    const seal = sealed(vault, row.id, row.provider, { token: fresh.token, refreshToken: fresh.refreshToken || null });
    const updated = await query(
      `update creator_connections set token_sealed = $1, token_key_id = $2, token_expires_at = $3,
              refresh_sealed = coalesce($4, refresh_sealed), refresh_expires_at = coalesce($5, refresh_expires_at), updated_at = now()
        where id = $6 and team_id = $7 and status <> 'revoked' returning *`,
      [seal.access.sealed, seal.access.keyId, fresh.expiresAt ? new Date(fresh.expiresAt) : null,
        seal.refresh?.sealed || null, fresh.refreshExpiresAt ? new Date(fresh.refreshExpiresAt) : null, row.id, teamId]
    );
    if (!updated.rows[0]) throw new ConnectionError("not_connected", "This account is not connected.", 409);
    token = fresh.token;
    current = updated.rows[0];
  }
  return fn(token, mapConnection(current));
}

/** Record that a sync could not use a connection. 'expired' means the creator has to sign in again. */
export async function markConnectionStatus({ teamId, connectionId, status, error }) {
  if (!["expired", "error"].includes(status)) throw new ConnectionError("bad_status", "A failed connection is expired or in error.", 400);
  const { rows } = await query(
    `update creator_connections set status = $1, last_error = $2, updated_at = now()
      where id = $3 and team_id = $4 and status <> 'revoked' returning *`,
    [status, text(error, 300) || null, connectionId, teamId]
  );
  return rows[0] ? mapConnection(rows[0]) : null;
}

/** Re-seal a connection's tokens under the active key. Returns true when anything changed. */
export async function resealConnectionToken({ teamId, connectionId }, vault) {
  const { rows } = await query(`select * from creator_connections where id = $1 and team_id = $2`, [connectionId, teamId]);
  const row = rows[0];
  if (!row?.token_sealed) return false;
  const stale = needsReseal(row.token_sealed, vault.activeKeyId) || (row.refresh_sealed && needsReseal(row.refresh_sealed, vault.activeKeyId));
  if (!stale) return false;
  const binding = { connectionId: row.id, provider: row.provider, keys: vault.keys };
  const seal = sealed(vault, row.id, row.provider, {
    token: openToken({ sealed: row.token_sealed, ...binding }),
    refreshToken: row.refresh_sealed ? openToken({ sealed: row.refresh_sealed, purpose: "refresh", ...binding }) : null
  });
  await query(
    `update creator_connections set token_sealed = $1, token_key_id = $2, refresh_sealed = $3, updated_at = now() where id = $4 and team_id = $5`,
    [seal.access.sealed, seal.access.keyId, seal.refresh?.sealed || null, row.id, teamId]
  );
  return true;
}

/**
 * Disconnect: drop the tokens and the profile, delete every post and number
 * read through the connection, and mark its consent withdrawn. Safe to repeat.
 */
export async function revokeConnection({ teamId, connectionId, reason = "staff", revokedBy = null }) {
  if (!REVOKE_REASONS.includes(reason)) throw new ConnectionError("bad_reason", "Unknown reason for disconnecting.", 400, "reason");
  return withTransaction(async (tx) => {
    const found = await tx.query(`select * from creator_connections where id = $1 and team_id = $2 for update`, [connectionId, teamId]);
    const row = found.rows[0];
    if (!row) throw notFound("Connection");
    const snapshots = await tx.query(`delete from creator_metric_snapshots where connection_id = $1`, [row.id]);
    const media = await tx.query(`delete from creator_media where connection_id = $1`, [row.id]);
    await tx.query(`update creator_consents set withdrawn_at = now() where connection_id = $1 and withdrawn_at is null`, [row.id]);
    const deleted = { media: media.rowCount ?? media.affectedRows ?? 0, snapshots: snapshots.rowCount ?? snapshots.affectedRows ?? 0 };
    if (row.status === "revoked") return { connection: mapConnection(row), deleted, already: true };
    const updated = await tx.query(
      `update creator_connections set status = 'revoked', token_sealed = null, token_key_id = null, token_expires_at = null,
              refresh_sealed = null, refresh_expires_at = null, last_error = null,
              username = null, display_name = null, profile = '{}'::jsonb, scopes = '[]'::jsonb, revoked_at = now(), revoked_by = $1, revoke_reason = $2, updated_at = now()
        where id = $3 returning *`,
      [revokedBy, reason, row.id]
    );
    return { connection: mapConnection(updated.rows[0]), deleted, already: false };
  });
}

/**
 * Disconnect every live connection of a network account, in every tenant: a
 * network's own "access removed" notice. `before` is when it was removed.
 * Notices arrive late and more than once, so a sign-in newer than that stays.
 */
export async function revokeByProviderAccount({ provider, providerAccountId, before = new Date(), reason = "provider" }) {
  const { rows } = await query(
    `select id, team_id from creator_connections where provider = $1 and provider_account_id = $2 and status <> 'revoked' and connected_at < $3`,
    [provider, String(providerAccountId), new Date(before)]
  );
  for (const row of rows) await revokeConnection({ teamId: row.team_id, connectionId: row.id, reason });
  return rows.length;
}

// ---------------------------------------------------------------------------
// Synced content and numbers
// ---------------------------------------------------------------------------

async function upsertSnapshot(tx, { teamId, tenantId, connectionId, mediaId, capturedOn, metrics }) {
  await tx.query(
    `insert into creator_metric_snapshots (id, team_id, tenant_id, connection_id, media_id, captured_on, metrics)
     values ($1, $2, $3, $4, $5, $6::date, $7::jsonb)
     on conflict (connection_id, (coalesce(media_id, '')), captured_on)
     do update set metrics = excluded.metrics, updated_at = now()`,
    [newId("cms"), teamId, tenantId, connectionId, mediaId, capturedOn, JSON.stringify(metrics)]
  );
}

/**
 * Save one sync: the account's profile and numbers, and its recent posts with
 * theirs. One snapshot per subject per day; a second sync the same day
 * replaces the first. Numbers pass through cleanMetrics().
 */
export async function saveSync({ teamId, connectionId, account = {}, accountMetrics, media = [], capturedOn }, { now = () => new Date() } = {}) {
  const day = dateOnly(capturedOn, now());
  if (!Array.isArray(media) || media.length > MAX_MEDIA_PER_SYNC) throw new ConnectionError("too_many_media", `A sync saves at most ${MAX_MEDIA_PER_SYNC} posts.`, 400);
  return withTransaction(async (tx) => {
    const found = await tx.query(`select * from creator_connections where id = $1 and team_id = $2 for update`, [connectionId, teamId]);
    const row = found.rows[0];
    if (!row) throw notFound("Connection");
    if (row.status === "revoked") throw new ConnectionError("not_connected", "This account is not connected.", 409);
    const scope = { teamId, tenantId: row.tenant_id, connectionId: row.id };

    await upsertSnapshot(tx, { ...scope, mediaId: null, capturedOn: day, metrics: cleanMetrics("account", accountMetrics) });
    let saved = 0;
    for (const item of media) {
      const providerMediaId = text(item?.id, 120);
      if (!providerMediaId) continue;
      const permalink = text(item.permalink, 500);
      const posted = item.postedAt && !Number.isNaN(Date.parse(item.postedAt)) ? new Date(item.postedAt) : null;
      const upserted = await tx.query(
        `insert into creator_media (id, team_id, tenant_id, connection_id, provider_media_id, kind, caption, permalink, posted_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         on conflict (connection_id, provider_media_id)
         do update set kind = excluded.kind, caption = excluded.caption, permalink = excluded.permalink, posted_at = excluded.posted_at, updated_at = now()
         returning id`,
        [newId("cmd"), teamId, row.tenant_id, row.id, providerMediaId, MEDIA_KINDS.includes(item.kind) ? item.kind : "post",
          text(item.caption, 2200), /^https:\/\/[^\s]+$/.test(permalink) ? permalink : null, posted]
      );
      await upsertSnapshot(tx, { ...scope, mediaId: upserted.rows[0].id, capturedOn: day, metrics: cleanMetrics("media", item.metrics) });
      saved += 1;
    }
    const updated = await tx.query(
      `update creator_connections set username = coalesce($1, username), display_name = coalesce($2, display_name),
              profile = case when $3::jsonb = '{}'::jsonb then profile else $3::jsonb end,
              status = 'active', last_error = null, last_synced_at = $4, updated_at = now()
        where id = $5 returning *`,
      [text(account.username, 120) || null, text(account.name, 120) || null, JSON.stringify(cleanProfile(account.profile)), now(), row.id]
    );
    return { connection: mapConnection(updated.rows[0]), capturedOn: day, media: saved };
  });
}

/** A connection's posts, newest first, each with its newest numbers. */
export async function listMedia({ teamId, connectionId, limit = 50 }) {
  const { rows } = await query(
    `select m.*, (select s.metrics from creator_metric_snapshots s where s.media_id = m.id order by s.captured_on desc limit 1) as metrics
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
    permalink: row.permalink,
    postedAt: iso(row.posted_at),
    metrics: row.metrics || {}
  }));
}

/** A connection's account numbers by day, oldest first, for a trend line. */
export async function accountTrend({ teamId, connectionId, days = 90 }) {
  const { rows } = await query(
    `select captured_on::text as day, metrics from creator_metric_snapshots
      where team_id = $1 and connection_id = $2 and media_id is null
      order by captured_on desc limit $3`,
    [teamId, connectionId, Math.max(1, Math.min(366, Number(days) || 90))]
  );
  return rows.reverse().map((row) => ({ day: row.day, metrics: row.metrics || {} }));
}
