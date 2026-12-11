// Culture Engine — shared route plumbing: error shape, team/tenant scoping, audit.

import { timingSafeEqual } from "node:crypto";
import { logAudit } from "../audit.js";
import { PermissionError, permissionDeniedResponse } from "../permissions.js";
import { getRenderableTenantConfig, getSessionTeamId, getTenantByIdOrSlug, listTenants, upsertTenantConfig } from "../store.js";
import { CODE_CULTURE_BLOCKS } from "../tenants/cultureBlocks.js";
import { CultureConfigError, cultureSettingsForTenant } from "./settings.js";
import { CultureError, cultureDatabaseAvailable, storedTenantKeys } from "./store.js";

export function cultureErrorResponse(error, request) {
  if (error instanceof PermissionError) return permissionDeniedResponse(error, request);
  if (error instanceof CultureError) {
    return Response.json({ error: error.message, code: error.code, ...(error.field ? { field: error.field } : {}) }, { status: error.status });
  }
  if (error instanceof CultureConfigError) return Response.json({ error: error.message, code: "culture_config_invalid" }, { status: 500 });
  if (error?.name === "SsrfBlockedError") return Response.json({ error: "That URL is not reachable from here.", code: "url_blocked" }, { status: 400 });
  throw error;
}

export function requireCultureReady() {
  if (!cultureDatabaseAvailable()) throw new CultureError("database_required", "The Culture Engine needs Postgres (DATABASE_URL).", 503);
}

const isBlock = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/**
 * A tenant's culture block: the stored config's, else the code-side default
 * for its slug (lib/tenants/cultureBlocks.js), else none.
 *
 * Read from the stored config, not the published snapshot: like telephony it is
 * an operating setting, not funnel copy, so it does not wait on a publish.
 */
export function cultureBlockFor(tenant) {
  if (isBlock(tenant?.culture)) return tenant.culture;
  return CODE_CULTURE_BLOCKS[tenant?.slug] || null;
}

/** The config the engine reads: the published brand plus the stored culture block. */
export function liveTenantConfig(tenant) {
  const live = getRenderableTenantConfig(tenant, "published");
  const block = cultureBlockFor(tenant);
  return block ? { ...live, culture: block } : { ...live, culture: undefined };
}

/**
 * Switch the engine on or off for a tenant. Writes the whole block into the
 * stored config (and into any draft or published snapshot, so a later publish
 * cannot bring an old value back). A tenant with no block yet gets
 * `{ enabled }` and the DGTL defaults in its own brand.
 */
export async function setCultureEnabled({ teamId, tenant, enabled }) {
  const stored = await storedTenantKeys(teamId);
  if (!stored.has(tenant.id) && !stored.has(tenant.slug)) {
    throw new CultureError(
      "tenant_not_stored",
      `${tenant.brand?.name || tenant.slug} is defined in code only. Save it once in the Tenant Builder first: switching it here would copy its whole code config into the database.`,
      409,
      "tenantId"
    );
  }
  // Only the culture key changes: base, draft and published keep everything
  // else as stored, so a switch never publishes an unreviewed draft.
  const block = { ...(cultureBlockFor(tenant) || {}), enabled: enabled === true };
  const withBlock = (snapshot) => (isBlock(snapshot) ? { ...snapshot, culture: block } : snapshot);
  await upsertTenantConfig(
    { ...tenant, culture: block, draftConfig: withBlock(tenant.draftConfig), publishedConfig: withBlock(tenant.publishedConfig) },
    { teamId }
  );
  return block;
}

/**
 * The tenant, if it belongs to the session's team and its engine is on.
 * Another team's tenant is a 404, indistinguishable from one that does not
 * exist; a tenant with the engine off is a 409 that says how to turn it on.
 */
export async function cultureTenantForSession(session, tenantId, { allowDisabled = false } = {}) {
  requireCultureReady();
  const teamId = getSessionTeamId(session);
  const tenant = tenantId ? await getTenantByIdOrSlug(String(tenantId), { teamId }) : null;
  if (!tenant || tenant.teamId !== teamId) throw new CultureError("tenant_not_found", "Tenant not found.", 404, "tenantId");
  const live = liveTenantConfig(tenant);
  const settings = cultureSettingsForTenant(live);
  if (!settings.enabled && !allowDisabled) {
    throw new CultureError("culture_disabled", `The Culture Engine is off for ${live.brand?.name || tenant.slug}. An owner or admin can switch it on in Culture > Settings.`, 409, "tenantId");
  }
  return { teamId, tenantId: tenant.id, tenant: live, settings };
}

/**
 * Every tenant of the team, for the page's switcher: those with a culture
 * block first (on, then off), then the rest, which can be switched on.
 */
export async function cultureTenantsForTeam(teamId) {
  const tenants = (await listTenants({ teamId })).filter((t) => t.teamId === teamId);
  let stored = null;
  try {
    stored = await storedTenantKeys(teamId);
  } catch {
    stored = null; // no database: nothing can be switched anyway
  }
  const out = [];
  for (const tenant of tenants) {
    const live = liveTenantConfig(tenant);
    let settings = null;
    let error = null;
    try {
      settings = cultureSettingsForTenant(live);
    } catch (e) {
      error = e.message;
    }
    out.push({
      id: tenant.id,
      slug: tenant.slug,
      name: live.brand?.name || tenant.slug,
      configured: Boolean(live.culture),
      enabled: Boolean(settings?.enabled),
      stored: Boolean(stored && (stored.has(tenant.id) || stored.has(tenant.slug))),
      settings,
      error
    });
  }
  return out.sort(
    (a, b) => Number(b.enabled) - Number(a.enabled) || Number(b.configured) - Number(a.configured) || a.name.localeCompare(b.name)
  );
}

export async function auditCulture(session, action, targetId, metadata = {}) {
  await logAudit({
    userId: session.user?.id || session.userId,
    action,
    targetType: "culture",
    targetId,
    metadata: { teamId: getSessionTeamId(session), ...metadata }
  });
}

/** Bearer CULTURE_CRON_TOKEN, compared in constant time. Unset = cron disabled. */
export function cultureCronAuthorized(header) {
  const expected = String(process.env.CULTURE_CRON_TOKEN || "");
  if (expected.length < 24) return false;
  const match = /^Bearer\s+(.+)$/i.exec(String(header || ""));
  if (!match) return false;
  const a = Buffer.from(match[1].trim());
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function readJson(request) {
  try {
    const body = await request.json();
    return body && typeof body === "object" ? body : {};
  } catch {
    return {};
  }
}

/** The tenant a request is about: ?tenantId= or the JSON body's tenantId. */
export function tenantIdFrom(request, body = {}) {
  return new URL(request.url).searchParams.get("tenantId") || body.tenantId || "";
}

/** What the workspace shows of a tenant's resolved settings. */
export function settingsView(settings) {
  if (!settings) return null;
  return {
    enabled: settings.enabled,
    desk: settings.desk,
    lane: settings.lane,
    audience: settings.audience,
    voice: settings.voice,
    categories: settings.categories,
    dimensions: settings.dimensions.map((d) => ({ key: d.key, label: d.label, weight: d.weight, kind: d.kind })),
    thresholds: settings.thresholds,
    franchises: settings.franchises,
    postFormats: settings.postFormats,
    assetTypes: settings.assetTypes,
    captionPlatforms: settings.captionPlatforms,
    hashtags: settings.hashtags,
    templatePack: settings.templatePack,
    starterSourceCount: settings.starterSources.length,
    maxItemsPerSource: settings.maxItemsPerSource,
    maxAnalysedPerRun: settings.maxAnalysedPerRun,
    maxPackagesPerRun: settings.maxPackagesPerRun,
    brand: { name: settings.brand.name, handle: settings.brand.handle, logo: settings.brand.logo, accent: settings.brand.colors.accent }
  };
}
