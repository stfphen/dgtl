import { canApproveCore, requireCoreApproval, requireSession } from "../../../../lib/permissions";
import { cultureAiMode } from "../../../../lib/culture/ai";
import {
  auditCulture,
  cultureErrorResponse,
  cultureTenantForSession,
  readJson,
  setCultureEnabled,
  settingsView,
  tenantIdFrom
} from "../../../../lib/culture/http";
import { listRuns, overview } from "../../../../lib/culture/store";
import { getTenantByIdOrSlug } from "../../../../lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/core/culture?tenantId= · the desk: settings, counts, recent runs.
export async function GET(request) {
  try {
    const session = await requireSession();
    const ctx = await cultureTenantForSession(session, tenantIdFrom(request), { allowDisabled: true });
    const scope = { teamId: ctx.teamId, tenantId: ctx.tenantId };
    const [counts, runs] = await Promise.all([overview(scope), listRuns({ ...scope, limit: 10 })]);
    return Response.json({
      tenant: { id: ctx.tenantId, slug: ctx.tenant.slug, name: ctx.tenant.brand?.name || ctx.tenant.slug },
      settings: settingsView(ctx.settings),
      aiMode: cultureAiMode(),
      canApprove: canApproveCore(session),
      overview: counts,
      runs
    });
  } catch (error) {
    return cultureErrorResponse(error, request);
  }
}

// PATCH /api/core/culture · { tenantId, enabled } · owner/admin switch the engine on or off.
export async function PATCH(request) {
  try {
    const session = await requireCoreApproval();
    const body = await readJson(request);
    if (typeof body.enabled !== "boolean") {
      return Response.json({ error: "enabled must be true or false.", code: "invalid_enabled", field: "enabled" }, { status: 400 });
    }
    const ctx = await cultureTenantForSession(session, tenantIdFrom(request, body), { allowDisabled: true });
    const tenant = await getTenantByIdOrSlug(ctx.tenantId, { teamId: ctx.teamId });
    const block = await setCultureEnabled({ teamId: ctx.teamId, tenant, enabled: body.enabled });
    await auditCulture(session, body.enabled ? "culture.enable" : "culture.disable", ctx.tenantId, { tenant: ctx.tenant.slug });
    return Response.json({ tenantId: ctx.tenantId, enabled: block.enabled });
  } catch (error) {
    return cultureErrorResponse(error, request);
  }
}
