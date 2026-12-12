// Culture Engine — the store, on a local PGlite database (lib/db.js opens it).
//
// PGlite is Postgres compiled to WASM, so the queries are the ones the platform
// ran and tested, unchanged. Every read and write is still scoped by team AND
// tenant: the team is the constant LOCAL_TEAM and the tenant is the profile id,
// so one profile's desk never sees another's sources, items or drafts.

import crypto from "node:crypto";

export const LOCAL_TEAM = "local";

export class CultureError extends Error {
  constructor(code, message, status = 400, field = undefined) {
    super(message);
    this.name = "CultureError";
    this.code = code;
    this.status = status;
    this.field = field;
  }
}

let db = null;

/** lib/db.js hands in the opened database; tests hand in an in-memory one. */
export function setCultureDb(next) {
  db = next;
}
export const __setCultureDbForTests = setCultureDb;

export function cultureDatabaseAvailable() {
  return Boolean(db);
}

async function query(text, params) {
  if (!db) throw new CultureError("database_required", "The Culture Engine database is not open.", 503);
  const result = await db.query(text, params);
  // pg reports rowCount, PGlite affectedRows: the callers read rowCount.
  return { ...result, rowCount: result.rowCount ?? result.affectedRows ?? 0 };
}

export const newId = (prefix) => `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
const json = (value) => JSON.stringify(value ?? null);
const iso = (value) => (value instanceof Date ? value.toISOString() : value || null);

function scope(teamId, tenantId) {
  if (!teamId || !tenantId) throw new CultureError("scope_required", "A team and tenant are required.", 400);
  return [String(teamId), String(tenantId)];
}

// ---------------------------------------------------------------------------
// Row mappers
// ---------------------------------------------------------------------------

function mapSource(row) {
  if (!row) return null;
  return {
    id: row.id,
    teamId: row.team_id,
    tenantId: row.tenant_id,
    name: row.name,
    sourceType: row.source_type,
    url: row.url,
    platform: row.platform,
    categoryTags: row.category_tags || [],
    regionTags: row.region_tags || [],
    priorityScore: row.priority_score,
    reliabilityScore: row.reliability_score,
    rightsRiskLevel: row.rights_risk_level,
    defaultAttribution: row.default_attribution,
    notes: row.notes,
    isActive: row.is_active,
    lastCheckedAt: iso(row.last_checked_at),
    lastError: row.last_error,
    createdAt: iso(row.created_at)
  };
}

function mapItem(row) {
  if (!row) return null;
  const item = {
    id: row.id,
    teamId: row.team_id,
    tenantId: row.tenant_id,
    sourceId: row.source_id,
    source_name: row.source_name,
    source_type: row.source_type,
    original_url: row.original_url,
    canonical_url: row.canonical_url,
    title: row.title,
    author_or_channel: row.author_or_channel,
    published_at: iso(row.published_at),
    discoveredAt: iso(row.discovered_at),
    raw_excerpt: row.raw_excerpt,
    raw_text: row.raw_text,
    thumbnail_url: row.thumbnail_url,
    category_tags: row.category_tags || [],
    region: row.region,
    status: row.status,
    errorMessage: row.error_message
  };
  if (row.final_score !== undefined && row.final_score !== null) {
    item.analysis = {
      finalScore: row.final_score,
      recommendation: row.recommendation,
      subscores: row.subscores || {},
      summary: row.summary || {},
      explanation: row.scoring_explanation,
      model: row.ai_model_used
    };
  }
  if (row.asset_count !== undefined) item.assetCount = Number(row.asset_count || 0);
  return item;
}

function mapAsset(row) {
  if (!row) return null;
  return {
    id: row.id,
    teamId: row.team_id,
    tenantId: row.tenant_id,
    itemId: row.item_id,
    packageId: row.package_id,
    idx: row.idx,
    assetType: row.asset_type,
    templateKey: row.template_key,
    franchise: row.franchise,
    targetSignal: row.target_signal,
    title: row.title,
    hook: row.hook,
    payload: row.payload || {},
    captions: row.captions || {},
    rightsNotes: row.rights_notes,
    status: row.status,
    decidedBy: row.decided_by,
    decidedAt: iso(row.decided_at),
    model: row.ai_model_used,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    ...(row.item_title !== undefined ? { itemTitle: row.item_title, itemUrl: row.item_url, sourceName: row.item_source_name } : {})
  };
}

function mapRun(row) {
  if (!row) return null;
  return {
    id: row.id,
    trigger: row.trigger,
    status: row.status,
    startedAt: iso(row.started_at),
    finishedAt: iso(row.finished_at),
    sourcesChecked: row.sources_checked,
    itemsFound: row.items_found,
    itemsCreated: row.items_created,
    itemsScored: row.items_scored,
    packagesGenerated: row.packages_generated,
    errors: row.errors || []
  };
}

// ---------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------

const SOURCE_TYPES = ["rss", "manual", "social_tracker"];
const RISK = ["low", "medium", "high"];
const int10 = (value, fallback) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 10 ? n : fallback;
};
const tags = (value) => (Array.isArray(value) ? value.map((t) => String(t).trim()).filter(Boolean).slice(0, 20) : []);

export function cleanSourceInput(input = {}, { partial = false } = {}) {
  const out = {};
  if (!partial || "name" in input) {
    const name = String(input.name || "").trim().slice(0, 120);
    if (!name) throw new CultureError("invalid_source", "A source needs a name.", 400, "name");
    out.name = name;
  }
  if (!partial || "source_type" in input || "sourceType" in input) {
    const type = String(input.source_type ?? input.sourceType ?? "rss");
    if (!SOURCE_TYPES.includes(type)) throw new CultureError("invalid_source", `Source type must be one of ${SOURCE_TYPES.join(", ")}.`, 400, "source_type");
    out.source_type = type;
  }
  if (!partial || "url" in input) {
    const url = input.url ? String(input.url).trim() : null;
    if (url && !/^https?:\/\//i.test(url)) throw new CultureError("invalid_source", "A source URL must be http(s).", 400, "url");
    if (out.source_type === "rss" && !url) throw new CultureError("invalid_source", "An RSS source needs a feed URL.", 400, "url");
    out.url = url;
  }
  if (!partial || "category_tags" in input || "categoryTags" in input) out.category_tags = tags(input.category_tags ?? input.categoryTags);
  if (!partial || "region_tags" in input || "regionTags" in input) out.region_tags = tags(input.region_tags ?? input.regionTags);
  if (!partial || "priority_score" in input || "priorityScore" in input) out.priority_score = int10(input.priority_score ?? input.priorityScore, 5);
  if (!partial || "reliability_score" in input || "reliabilityScore" in input) out.reliability_score = int10(input.reliability_score ?? input.reliabilityScore, 5);
  if (!partial || "rights_risk_level" in input || "rightsRiskLevel" in input) {
    const risk = String(input.rights_risk_level ?? input.rightsRiskLevel ?? "low");
    out.rights_risk_level = RISK.includes(risk) ? risk : "low";
  }
  if (!partial || "platform" in input) out.platform = input.platform ? String(input.platform).slice(0, 60) : null;
  if (!partial || "default_attribution" in input || "defaultAttribution" in input) out.default_attribution = String(input.default_attribution ?? input.defaultAttribution ?? "").slice(0, 120) || null;
  if (!partial || "notes" in input) out.notes = input.notes ? String(input.notes).slice(0, 1000) : null;
  if (!partial || "is_active" in input || "isActive" in input) out.is_active = (input.is_active ?? input.isActive ?? true) !== false;
  return out;
}

export async function listSources({ teamId, tenantId, activeOnly = false }) {
  const params = scope(teamId, tenantId);
  const { rows } = await query(
    `select * from culture_sources where team_id = $1 and tenant_id = $2 ${activeOnly ? "and is_active = true" : ""}
      order by is_active desc, priority_score desc, name`,
    params
  );
  return rows.map(mapSource);
}

export async function getSource({ teamId, tenantId, id }) {
  const { rows } = await query(`select * from culture_sources where team_id = $1 and tenant_id = $2 and id = $3`, [...scope(teamId, tenantId), String(id)]);
  return mapSource(rows[0]);
}

export async function createSource({ teamId, tenantId, input }) {
  const s = cleanSourceInput(input);
  try {
    const { rows } = await query(
      `insert into culture_sources (id, team_id, tenant_id, name, source_type, url, platform, category_tags, region_tags,
         priority_score, reliability_score, rights_risk_level, default_attribution, notes, is_active)
       values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10, $11, $12, $13, $14, $15) returning *`,
      [newId("csrc"), ...scope(teamId, tenantId), s.name, s.source_type, s.url, s.platform, json(s.category_tags), json(s.region_tags),
        s.priority_score, s.reliability_score, s.rights_risk_level, s.default_attribution, s.notes, s.is_active]
    );
    return mapSource(rows[0]);
  } catch (error) {
    if (error?.code === "23505") throw new CultureError("duplicate_source", "This tenant already has a source with that name.", 409, "name");
    throw error;
  }
}

const SOURCE_COLUMNS = ["name", "source_type", "url", "platform", "category_tags", "region_tags", "priority_score", "reliability_score", "rights_risk_level", "default_attribution", "notes", "is_active", "last_checked_at", "last_error"];

export async function updateSource({ teamId, tenantId, id, patch }) {
  const keys = Object.keys(patch).filter((k) => SOURCE_COLUMNS.includes(k));
  if (!keys.length) return getSource({ teamId, tenantId, id });
  const sets = keys.map((k, i) => `${k} = $${i + 4}${k.endsWith("_tags") ? "::jsonb" : ""}`).join(", ");
  const values = keys.map((k) => (k.endsWith("_tags") ? json(patch[k]) : patch[k]));
  try {
    const { rows } = await query(
      `update culture_sources set ${sets}, updated_at = now() where team_id = $1 and tenant_id = $2 and id = $3 returning *`,
      [...scope(teamId, tenantId), String(id), ...values]
    );
    return mapSource(rows[0]);
  } catch (error) {
    if (error?.code === "23505") throw new CultureError("duplicate_source", "This tenant already has a source with that name.", 409, "name");
    throw error;
  }
}

export async function deleteSource({ teamId, tenantId, id }) {
  const { rowCount } = await query(`delete from culture_sources where team_id = $1 and tenant_id = $2 and id = $3`, [...scope(teamId, tenantId), String(id)]);
  return rowCount > 0;
}

/** Load the tenant's starter sources. Existing names are skipped, so it is safe to repeat. */
export async function loadStarterSources({ teamId, tenantId, starters }) {
  let added = 0;
  for (const starter of starters || []) {
    const s = cleanSourceInput(starter);
    const { rowCount } = await query(
      `insert into culture_sources (id, team_id, tenant_id, name, source_type, url, platform, category_tags, region_tags,
         priority_score, reliability_score, rights_risk_level, default_attribution, notes, is_active)
       values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10, $11, $12, $13, $14, $15)
       on conflict (tenant_id, name) do nothing`,
      [newId("csrc"), ...scope(teamId, tenantId), s.name, s.source_type, s.url, s.platform, json(s.category_tags), json(s.region_tags),
        s.priority_score, s.reliability_score, s.rights_risk_level, s.default_attribution, s.notes, s.is_active]
    );
    added += rowCount;
  }
  return { added, total: (starters || []).length };
}

// ---------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------

export async function findDuplicate({ teamId, tenantId, canonicalUrl, contentHash }) {
  const { rows } = await query(
    `select * from culture_items where team_id = $1 and tenant_id = $2 and ((canonical_url is not null and canonical_url = $3) or (content_hash is not null and content_hash = $4)) limit 1`,
    [...scope(teamId, tenantId), canonicalUrl || null, contentHash || null]
  );
  return mapItem(rows[0]);
}

/** Insert an item unless the tenant already has it (same canonical URL or content hash). */
export async function createItem({ teamId, tenantId, item }) {
  const existing = await findDuplicate({ teamId, tenantId, canonicalUrl: item.canonical_url, contentHash: item.content_hash });
  if (existing) return { item: existing, duplicate: true };
  try {
    const { rows } = await query(
      `insert into culture_items (id, team_id, tenant_id, source_id, source_name, source_type, original_url, canonical_url, title,
         author_or_channel, published_at, raw_excerpt, raw_text, thumbnail_url, category_tags, region, content_hash, status)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16, $17, 'fetched') returning *`,
      [newId("citm"), ...scope(teamId, tenantId), item.source_id || null, item.source_name || null, item.source_type || null,
        item.original_url || null, item.canonical_url || null, String(item.title || "").slice(0, 500) || null, item.author_or_channel || null,
        item.published_at || null, item.raw_excerpt || null, item.raw_text || null, item.thumbnail_url || null,
        json(item.category_tags || []), item.region || null, item.content_hash || null]
    );
    return { item: mapItem(rows[0]), duplicate: false };
  } catch (error) {
    // A concurrent pull inserted the same story first.
    if (error?.code === "23505") {
      const dup = await findDuplicate({ teamId, tenantId, canonicalUrl: item.canonical_url, contentHash: item.content_hash });
      if (dup) return { item: dup, duplicate: true };
    }
    throw error;
  }
}

export async function getItem({ teamId, tenantId, id }) {
  const { rows } = await query(
    `select i.*, a.final_score, a.recommendation, a.subscores, a.summary, a.scoring_explanation, a.ai_model_used
       from culture_items i left join culture_item_analyses a on a.item_id = i.id
      where i.team_id = $1 and i.tenant_id = $2 and i.id = $3`,
    [...scope(teamId, tenantId), String(id)]
  );
  return mapItem(rows[0]);
}

export async function setItemStatus({ teamId, tenantId, id, status, error = null }) {
  await query(`update culture_items set status = $4, error_message = $5, updated_at = now() where team_id = $1 and tenant_id = $2 and id = $3`, [
    ...scope(teamId, tenantId),
    String(id),
    status,
    error
  ]);
}

export async function listItems({ teamId, tenantId, status, minScore, limit = 100 }) {
  const params = [...scope(teamId, tenantId)];
  const where = ["i.team_id = $1", "i.tenant_id = $2"];
  if (status) {
    params.push(String(status));
    where.push(`i.status = $${params.length}`);
  }
  if (Number.isFinite(Number(minScore))) {
    params.push(Number(minScore));
    where.push(`a.final_score >= $${params.length}`);
  }
  params.push(Math.min(Math.max(Number(limit) || 100, 1), 500));
  const { rows } = await query(
    `select i.*, a.final_score, a.recommendation, a.subscores, a.summary, a.scoring_explanation, a.ai_model_used,
            (select count(*) from culture_assets x where x.item_id = i.id) as asset_count
       from culture_items i left join culture_item_analyses a on a.item_id = i.id
      where ${where.join(" and ")}
      order by coalesce(a.final_score, -1) desc, i.discovered_at desc
      limit $${params.length}`,
    params
  );
  return rows.map(mapItem);
}

export async function saveAnalysis({ teamId, tenantId, itemId, summary, score, model }) {
  await query(
    `insert into culture_item_analyses (item_id, team_id, tenant_id, summary, subscores, final_score, recommendation, scoring_explanation, ai_model_used)
     values ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8, $9)
     on conflict (item_id) do update set summary = excluded.summary, subscores = excluded.subscores, final_score = excluded.final_score,
       recommendation = excluded.recommendation, scoring_explanation = excluded.scoring_explanation, ai_model_used = excluded.ai_model_used, updated_at = now()`,
    [String(itemId), ...scope(teamId, tenantId), json(summary), json(score.subscores), score.final_score, score.recommendation, score.explanation, model]
  );
}

// ---------------------------------------------------------------------------
// Assets (the review queue)
// ---------------------------------------------------------------------------

export const ASSET_STATUSES = ["needs_review", "approved", "rejected", "exported"];

export async function createAssets({ teamId, tenantId, itemId, packageId, assets }) {
  const out = [];
  for (const [idx, a] of assets.entries()) {
    const { rows } = await query(
      `insert into culture_assets (id, team_id, tenant_id, item_id, package_id, idx, asset_type, template_key, franchise, target_signal,
         title, hook, payload, captions, rights_notes, status, ai_model_used)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14::jsonb, $15, 'needs_review', $16) returning *`,
      [newId("cast"), ...scope(teamId, tenantId), String(itemId), packageId, idx + 1, a.asset_type, a.template_key, a.franchise || null,
        a.target_signal || null, String(a.title || "").slice(0, 300), String(a.hook || "").slice(0, 500), json(a.payload), json(a.captions || {}),
        a.rights_notes || null, a.model || null]
    );
    out.push(mapAsset(rows[0]));
  }
  return out;
}

export async function listAssets({ teamId, tenantId, status, itemId, ids, limit = 200 }) {
  const params = [...scope(teamId, tenantId)];
  const where = ["x.team_id = $1", "x.tenant_id = $2"];
  if (status) {
    params.push(String(status));
    where.push(`x.status = $${params.length}`);
  }
  if (itemId) {
    params.push(String(itemId));
    where.push(`x.item_id = $${params.length}`);
  }
  if (Array.isArray(ids)) {
    params.push(ids.map(String));
    where.push(`x.id = any($${params.length}::text[])`);
  }
  params.push(Math.min(Math.max(Number(limit) || 200, 1), 1000));
  const { rows } = await query(
    `select x.*, i.title as item_title, i.original_url as item_url, i.source_name as item_source_name
       from culture_assets x join culture_items i on i.id = x.item_id
      where ${where.join(" and ")}
      order by x.created_at desc, x.package_id, x.idx
      limit $${params.length}`,
    params
  );
  return rows.map(mapAsset);
}

export async function getAsset({ teamId, tenantId, id }) {
  const { rows } = await query(
    `select x.*, i.title as item_title, i.original_url as item_url, i.source_name as item_source_name
       from culture_assets x join culture_items i on i.id = x.item_id
      where x.team_id = $1 and x.tenant_id = $2 and x.id = $3`,
    [...scope(teamId, tenantId), String(id)]
  );
  return mapAsset(rows[0]);
}

export async function getAssetForTeam({ teamId, id }) {
  const { rows } = await query(`select * from culture_assets where team_id = $1 and id = $2`, [String(teamId), String(id)]);
  return mapAsset(rows[0]);
}

/** Approve / reject / reopen, and edit captions. Approval records who decided. */
export async function updateAsset({ teamId, tenantId, id, status, captions, userId }) {
  const sets = [];
  const params = [...scope(teamId, tenantId), String(id)];
  if (status !== undefined) {
    if (!ASSET_STATUSES.includes(status)) throw new CultureError("invalid_status", `Status must be one of ${ASSET_STATUSES.join(", ")}.`, 400, "status");
    params.push(status);
    sets.push(`status = $${params.length}`);
    params.push(status === "needs_review" ? null : userId || null);
    sets.push(`decided_by = $${params.length}`, status === "needs_review" ? "decided_at = null" : "decided_at = now()");
  }
  if (captions !== undefined) {
    if (!captions || typeof captions !== "object" || Array.isArray(captions)) throw new CultureError("invalid_captions", "Captions must be an object.", 400, "captions");
    const clean = Object.fromEntries(Object.entries(captions).map(([k, v]) => [String(k).slice(0, 40), String(v ?? "").slice(0, 5000)]));
    params.push(json(clean));
    sets.push(`captions = captions || $${params.length}::jsonb`);
  }
  if (!sets.length) return getAsset({ teamId, tenantId, id });
  const { rows } = await query(`update culture_assets set ${sets.join(", ")}, updated_at = now() where team_id = $1 and tenant_id = $2 and id = $3 returning *`, params);
  if (!rows[0]) return null;
  return getAsset({ teamId, tenantId, id });
}

/**
 * Set or clear an asset's photo. The rights note changes with it, and an
 * approved graphic goes back to review: the approval covered the old picture.
 */
export async function setAssetPhoto({ teamId, tenantId, id, photo, rightsNotes }) {
  const { rows } = await query(
    `update culture_assets
        set payload = case when $4::jsonb is null then payload - 'photo' else jsonb_set(payload, '{photo}', $4::jsonb) end,
            rights_notes = $5,
            status = case when status = 'approved' then 'needs_review' else status end,
            decided_by = case when status = 'approved' then null else decided_by end,
            decided_at = case when status = 'approved' then null else decided_at end,
            updated_at = now()
      where team_id = $1 and tenant_id = $2 and id = $3 and status <> 'exported'
      returning id`,
    [...scope(teamId, tenantId), String(id), photo ? json(photo) : null, rightsNotes || null]
  );
  if (!rows[0]) return null;
  return getAsset({ teamId, tenantId, id });
}

export async function markExported({ teamId, tenantId, ids }) {
  if (!ids.length) return 0;
  const { rowCount } = await query(
    `update culture_assets set status = 'exported', updated_at = now() where team_id = $1 and tenant_id = $2 and id = any($3::text[]) and status = 'approved'`,
    [...scope(teamId, tenantId), ids.map(String)]
  );
  return rowCount;
}

// ---------------------------------------------------------------------------
// Runs + overview
// ---------------------------------------------------------------------------

export async function createRun({ teamId, tenantId, trigger = "manual" }) {
  const { rows } = await query(`insert into culture_runs (id, team_id, tenant_id, trigger) values ($1, $2, $3, $4) returning *`, [
    newId("crun"),
    ...scope(teamId, tenantId),
    trigger
  ]);
  return mapRun(rows[0]);
}

export async function finishRun({ teamId, tenantId, id, result }) {
  const { rows } = await query(
    `update culture_runs set status = $4, finished_at = now(), sources_checked = $5, items_found = $6, items_created = $7,
        items_scored = $8, packages_generated = $9, errors = $10::jsonb
      where team_id = $1 and tenant_id = $2 and id = $3 returning *`,
    [...scope(teamId, tenantId), String(id), result.status, result.sourcesChecked, result.itemsFound, result.itemsCreated, result.itemsScored, result.packagesGenerated, json(result.errors || [])]
  );
  return mapRun(rows[0]);
}

// A run still marked running after this long is assumed dead (the server
// restarted mid-run) and no longer blocks a new one.
export const RUN_STALE_MINUTES = 30;

export async function activeRun({ teamId, tenantId }) {
  const { rows } = await query(
    `select * from culture_runs where team_id = $1 and tenant_id = $2 and status = 'running'
        and started_at > now() - ($3 || ' minutes')::interval order by started_at desc limit 1`,
    [...scope(teamId, tenantId), String(RUN_STALE_MINUTES)]
  );
  return mapRun(rows[0]);
}

export async function listRuns({ teamId, tenantId, limit = 10 }) {
  const { rows } = await query(`select * from culture_runs where team_id = $1 and tenant_id = $2 order by started_at desc limit $3`, [
    ...scope(teamId, tenantId),
    Math.min(Math.max(Number(limit) || 10, 1), 100)
  ]);
  return rows.map(mapRun);
}

export async function overview({ teamId, tenantId }) {
  const params = scope(teamId, tenantId);
  const [sources, items, assets] = await Promise.all([
    query(`select count(*) filter (where is_active) as active, count(*) as total from culture_sources where team_id = $1 and tenant_id = $2`, params),
    query(
      `select count(*) as total, count(*) filter (where i.discovered_at > now() - interval '1 day') as today,
              count(*) filter (where a.recommendation = 'needs_human_review') as flagged
         from culture_items i left join culture_item_analyses a on a.item_id = i.id where i.team_id = $1 and i.tenant_id = $2`,
      params
    ),
    query(`select status, count(*) as n from culture_assets where team_id = $1 and tenant_id = $2 group by status`, params)
  ]);
  const byStatus = Object.fromEntries(assets.rows.map((r) => [r.status, Number(r.n)]));
  return {
    sources: { active: Number(sources.rows[0]?.active || 0), total: Number(sources.rows[0]?.total || 0) },
    items: { total: Number(items.rows[0]?.total || 0), today: Number(items.rows[0]?.today || 0), flagged: Number(items.rows[0]?.flagged || 0) },
    assets: { needs_review: byStatus.needs_review || 0, approved: byStatus.approved || 0, rejected: byStatus.rejected || 0, exported: byStatus.exported || 0 }
  };
}

// ---------------------------------------------------------------------------
// Local app state
// ---------------------------------------------------------------------------

/** Profile id -> enabled, for every profile someone has switched in Settings. */
export async function profileStates() {
  const { rows } = await query(`select profile_id, enabled from culture_profile_state`);
  return new Map(rows.map((row) => [row.profile_id, row.enabled === true]));
}

export async function setProfileState(profileId, enabled) {
  await query(
    `insert into culture_profile_state (profile_id, enabled) values ($1, $2)
     on conflict (profile_id) do update set enabled = excluded.enabled, updated_at = now()`,
    [String(profileId), enabled === true]
  );
}

// ---------------------------------------------------------------------------
// Imported desks (design systems)
// ---------------------------------------------------------------------------

const mapDesk = (row) => (row ? { ...row.profile, id: row.id, slug: row.id, imported: true, origin: row.origin || {}, createdAt: row.created_at, updatedAt: row.updated_at } : null);

export async function listDesks() {
  const { rows } = await query(`select * from culture_desks order by created_at`);
  return rows.map(mapDesk);
}

export async function getDesk(id) {
  const { rows } = await query(`select * from culture_desks where id = $1`, [String(id)]);
  return mapDesk(rows[0]);
}

/** Insert or replace an imported desk. replace: false refuses an id already taken. */
export async function saveDesk({ profile, origin = {}, replace = false }) {
  const { id, imported, origin: _o, createdAt, updatedAt, ...rest } = profile;
  const sql = replace
    ? `insert into culture_desks (id, name, profile, origin) values ($1, $2, $3::jsonb, $4::jsonb)
       on conflict (id) do update set name = excluded.name, profile = excluded.profile, origin = excluded.origin, updated_at = now() returning *`
    : `insert into culture_desks (id, name, profile, origin) values ($1, $2, $3::jsonb, $4::jsonb) on conflict (id) do nothing returning *`;
  const { rows } = await query(sql, [id, String(rest.brand?.name || id), json(rest), json(origin)]);
  if (!rows[0]) throw new CultureError("desk_exists", "A desk with that name already exists. Edit it, or pick another name.", 409, "name");
  return mapDesk(rows[0]);
}

/** Removes the desk and its switch. Its sources, stories and graphics stay in the database. */
export async function deleteDesk(id) {
  const { rowCount } = await query(`delete from culture_desks where id = $1`, [String(id)]);
  await query(`delete from culture_profile_state where profile_id = $1`, [String(id)]);
  return rowCount > 0;
}

/**
 * A desktop app is quit mid-pull. A run still "running" when the app starts
 * belonged to a process that is gone: close it so Pull now is not blocked for
 * RUN_STALE_MINUTES.
 */
export async function interruptRunningRuns() {
  const { rowCount } = await query(
    `update culture_runs set status = 'failed', finished_at = now(),
        errors = errors || '[{"stage":"run","error":"Interrupted: the app quit before the pull finished."}]'::jsonb
      where status = 'running'`
  );
  return rowCount;
}

// ---------------------------------------------------------------------------
// Chat (the Chat tab's history; the conversation itself is Claude Code's session)
// ---------------------------------------------------------------------------

function mapChatThread(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenantId: row.tenant_id,
    title: row.title,
    sessionId: row.session_id || null,
    model: row.model || null,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  };
}

function mapChatMessage(row) {
  if (!row) return null;
  return {
    id: row.id,
    threadId: row.thread_id,
    role: row.role,
    text: row.text,
    status: row.status,
    error: row.error || null,
    tools: row.tools || [],
    model: row.model || null,
    costUsd: row.cost_usd === null || row.cost_usd === undefined ? null : Number(row.cost_usd),
    durationMs: row.duration_ms ?? null,
    createdAt: iso(row.created_at)
  };
}

/** A chat's title: the first line of its first message, trimmed to fit the list. */
export function chatTitle(text) {
  const line = String(text || "").trim().split(/\r?\n/)[0].replace(/\s+/g, " ");
  return line.length > 60 ? `${line.slice(0, 59)}…` : line || "New chat";
}

export async function createChatThread({ teamId, tenantId, title, model = null }) {
  const [team, tenant] = scope(teamId, tenantId);
  const { rows } = await query(
    `insert into culture_chat_threads (id, team_id, tenant_id, title, model) values ($1, $2, $3, $4, $5) returning *`,
    [newId("chat"), team, tenant, chatTitle(title), model]
  );
  return mapChatThread(rows[0]);
}

export async function listChatThreads({ teamId, tenantId, limit = 50 }) {
  const [team, tenant] = scope(teamId, tenantId);
  const { rows } = await query(
    `select * from culture_chat_threads where team_id = $1 and tenant_id = $2 order by updated_at desc limit $3`,
    [team, tenant, Math.min(Math.max(Number(limit) || 50, 1), 200)]
  );
  return rows.map(mapChatThread);
}

export async function getChatThread({ teamId, tenantId, id }) {
  const [team, tenant] = scope(teamId, tenantId);
  const { rows } = await query(`select * from culture_chat_threads where team_id = $1 and tenant_id = $2 and id = $3`, [team, tenant, String(id)]);
  return mapChatThread(rows[0]);
}

export async function listChatMessages({ teamId, tenantId, threadId }) {
  const [team, tenant] = scope(teamId, tenantId);
  const { rows } = await query(
    `select m.* from culture_chat_messages m
       join culture_chat_threads t on t.id = m.thread_id
      where t.team_id = $1 and t.tenant_id = $2 and m.thread_id = $3
      order by m.created_at, m.id`,
    [team, tenant, String(threadId)]
  );
  return rows.map(mapChatMessage);
}

/** The Claude Code session a chat resumes (null clears it) and the model it last used. */
export async function setChatThreadSession({ teamId, tenantId, id, sessionId, model }) {
  const [team, tenant] = scope(teamId, tenantId);
  const { rows } = await query(
    `update culture_chat_threads set session_id = $4, model = coalesce($5, model), updated_at = now()
      where team_id = $1 and tenant_id = $2 and id = $3 returning *`,
    [team, tenant, String(id), sessionId || null, model || null]
  );
  return mapChatThread(rows[0]);
}

export async function addChatMessage({ teamId, tenantId, threadId, role, text, status = "done", error = null, tools = [], model = null, costUsd = null, durationMs = null }) {
  const [team, tenant] = scope(teamId, tenantId);
  const thread = await getChatThread({ teamId: team, tenantId: tenant, id: threadId });
  if (!thread) throw new CultureError("chat_not_found", "Chat not found.", 404);
  const { rows } = await query(
    `insert into culture_chat_messages (id, thread_id, role, text, status, error, tools, model, cost_usd, duration_ms)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning *`,
    [newId("msg"), thread.id, role, String(text || ""), status, error ? String(error).slice(0, 1000) : null, json(tools), model, costUsd, durationMs === null ? null : Math.round(durationMs)]
  );
  await query(`update culture_chat_threads set updated_at = now() where id = $1`, [thread.id]);
  return mapChatMessage(rows[0]);
}

export async function deleteChatThread({ teamId, tenantId, id }) {
  const [team, tenant] = scope(teamId, tenantId);
  const { rowCount } = await query(`delete from culture_chat_threads where team_id = $1 and tenant_id = $2 and id = $3`, [team, tenant, String(id)]);
  return rowCount > 0;
}
