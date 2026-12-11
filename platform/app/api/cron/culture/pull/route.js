import { NextResponse } from "next/server";
import { cultureCronAuthorized, liveTenantConfig } from "../../../../../lib/culture/http";
import { runPull } from "../../../../../lib/culture/pipeline";
import { cultureSettingsForTenant } from "../../../../../lib/culture/settings";
import { activeRun, cultureDatabaseAvailable } from "../../../../../lib/culture/store";
import { listTenants } from "../../../../../lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The scheduled Culture Engine pull. NOT session-authed (called by cron, not
 * a browser): authenticated with a bearer CULTURE_CRON_TOKEN (24+ chars),
 * compared in constant time; unset means the cron is off. Pulls every tenant
 * whose engine is on, one after another, skipping any with a run in progress.
 *
 * Trigger example (host crontab, 7am daily):
 *   0 7 * * * curl -fsS -XPOST -H "Authorization: Bearer $CULTURE_CRON_TOKEN" \
 *     https://<app-host>/api/cron/culture/pull
 */
export async function POST(request) {
  if (!cultureCronAuthorized(request.headers.get("authorization") || "")) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  if (!cultureDatabaseAvailable()) {
    return NextResponse.json({ error: "The Culture Engine needs Postgres (DATABASE_URL).", code: "database_required" }, { status: 503 });
  }

  const results = [];
  for (const tenant of await listTenants()) {
    let settings;
    try {
      settings = cultureSettingsForTenant(liveTenantConfig(tenant));
    } catch (error) {
      results.push({ tenant: tenant.slug, skipped: "config_invalid", error: error.message });
      continue;
    }
    if (!settings.enabled) continue;
    const scope = { teamId: tenant.teamId, tenantId: tenant.id };
    if (await activeRun(scope)) {
      results.push({ tenant: tenant.slug, skipped: "run_in_progress" });
      continue;
    }
    const run = await runPull({ ...scope, settings, trigger: "cron" });
    results.push({ tenant: tenant.slug, run: { id: run.id, status: run.status, itemsCreated: run.itemsCreated, packagesGenerated: run.packagesGenerated } });
  }
  return NextResponse.json({ ok: true, results });
}
