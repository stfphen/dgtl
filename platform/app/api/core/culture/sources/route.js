import { requireCoreWrite, requireSession } from "../../../../../lib/permissions";
import { auditCulture, cultureErrorResponse, cultureTenantForSession, readJson, tenantIdFrom } from "../../../../../lib/culture/http";
import { createSource, listSources, loadStarterSources } from "../../../../../lib/culture/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/core/culture/sources?tenantId=
export async function GET(request) {
  try {
    const session = await requireSession();
    const ctx = await cultureTenantForSession(session, tenantIdFrom(request), { allowDisabled: true });
    return Response.json({ sources: await listSources({ teamId: ctx.teamId, tenantId: ctx.tenantId }) });
  } catch (error) {
    return cultureErrorResponse(error, request);
  }
}

// POST /api/core/culture/sources · { tenantId, ...source } adds one;
// { tenantId, starters: true } loads the tenant's starter list (skipping names it already has).
export async function POST(request) {
  try {
    const session = await requireCoreWrite();
    const body = await readJson(request);
    const ctx = await cultureTenantForSession(session, tenantIdFrom(request, body));
    const scope = { teamId: ctx.teamId, tenantId: ctx.tenantId };
    if (body.starters === true) {
      const result = await loadStarterSources({ ...scope, starters: ctx.settings.starterSources });
      await auditCulture(session, "culture.sources.starters", ctx.tenantId, result);
      return Response.json({ ...result, sources: await listSources(scope) });
    }
    const source = await createSource({ ...scope, input: body });
    await auditCulture(session, "culture.source.create", source.id, { name: source.name });
    return Response.json({ source }, { status: 201 });
  } catch (error) {
    return cultureErrorResponse(error, request);
  }
}
