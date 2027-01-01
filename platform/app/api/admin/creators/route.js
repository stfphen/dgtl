import { requireRosterCapability } from "../../../../lib/permissions";
import { auditRoster, connectionErrorResponse, requireConnectionsReady } from "../../../../lib/connections/http";
import { ConnectionError, createCreator, listCreators } from "../../../../lib/connections/store";
import { getSessionTeamId } from "../../../../lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/creators?tenantId=… · roster.view
// A tenant's creators with their live connections. Never a token.
export async function GET(request) {
  try {
    const session = await requireRosterCapability("roster.view");
    requireConnectionsReady();
    const tenantId = String(new URL(request.url).searchParams.get("tenantId") || "");
    if (!tenantId) throw new ConnectionError("tenant_required", "Say which tenant's creators to list.", 400, "tenantId");
    return Response.json({ creators: await listCreators({ teamId: getSessionTeamId(session), tenantId }) });
  } catch (error) {
    return connectionErrorResponse(error, request);
  }
}

// POST /api/admin/creators · { tenantId, name, email?, slug? } · roster.connect
export async function POST(request) {
  try {
    const session = await requireRosterCapability("roster.connect");
    requireConnectionsReady();
    const body = await request.json().catch(() => ({}));
    const creator = await createCreator({
      teamId: getSessionTeamId(session),
      tenantId: String(body.tenantId || ""),
      name: body.name,
      email: body.email,
      slug: body.slug,
      createdBy: session.user?.id || null
    });
    await auditRoster(session, "roster.creator.create", "creator", creator.id, { tenantId: creator.tenantId });
    return Response.json({ creator }, { status: 201 });
  } catch (error) {
    return connectionErrorResponse(error, request);
  }
}
