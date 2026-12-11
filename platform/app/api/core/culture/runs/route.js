import { requireCoreWrite, requireSession } from "../../../../../lib/permissions";
import { auditCulture, cultureErrorResponse, cultureTenantForSession, readJson, tenantIdFrom } from "../../../../../lib/culture/http";
import { runPull } from "../../../../../lib/culture/pipeline";
import { CultureError, activeRun, createRun, listRuns } from "../../../../../lib/culture/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/core/culture/runs?tenantId=
export async function GET(request) {
  try {
    const session = await requireSession();
    const ctx = await cultureTenantForSession(session, tenantIdFrom(request), { allowDisabled: true });
    return Response.json({ runs: await listRuns({ teamId: ctx.teamId, tenantId: ctx.tenantId, limit: 20 }) });
  } catch (error) {
    return cultureErrorResponse(error, request);
  }
}

// POST /api/core/culture/runs · { tenantId, sourceIds?, wait? } · pull now.
// Answers 202 with the run and keeps pulling; the page polls GET /api/core/culture.
// `wait: true` holds the response until the run finishes (scripts and tests).
export async function POST(request) {
  try {
    const session = await requireCoreWrite();
    const body = await readJson(request);
    const ctx = await cultureTenantForSession(session, tenantIdFrom(request, body));
    const scope = { teamId: ctx.teamId, tenantId: ctx.tenantId };
    if (await activeRun(scope)) throw new CultureError("run_in_progress", "A pull is already running for this tenant.", 409);
    const sourceIds = Array.isArray(body.sourceIds) ? body.sourceIds.map(String) : null;
    const run = await createRun({ ...scope, trigger: "manual" });
    await auditCulture(session, "culture.run.start", run.id, { sources: sourceIds?.length ?? "all" });
    const pull = runPull({ ...scope, settings: ctx.settings, sourceIds, run });
    if (body.wait === true) return Response.json({ run: await pull });
    pull.catch((error) => console.error("[culture] background pull failed:", error?.message || error));
    return Response.json({ run }, { status: 202 });
  } catch (error) {
    return cultureErrorResponse(error, request);
  }
}
