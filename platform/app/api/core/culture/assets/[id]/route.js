import { PermissionError, canApproveCore, requireCoreWrite } from "../../../../../../lib/permissions";
import { auditCulture, cultureErrorResponse, cultureTenantForSession, readJson, tenantIdFrom } from "../../../../../../lib/culture/http";
import { CultureError, updateAsset } from "../../../../../../lib/culture/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Exported is set by the export itself, never by hand.
const SETTABLE = ["needs_review", "approved", "rejected"];

// PATCH /api/core/culture/assets/:id · { tenantId, status?, captions? }
export async function PATCH(request, { params }) {
  try {
    const session = await requireCoreWrite();
    const body = await readJson(request);
    const { id } = await params;
    if (body.status !== undefined && !SETTABLE.includes(body.status)) {
      throw new CultureError("invalid_status", `Status must be one of ${SETTABLE.join(", ")}.`, 400, "status");
    }
    if (body.status === "approved" && !canApproveCore(session)) throw new PermissionError("Only an owner or admin can approve graphics.", 403);
    const ctx = await cultureTenantForSession(session, tenantIdFrom(request, body), { allowDisabled: true });
    const asset = await updateAsset({
      teamId: ctx.teamId,
      tenantId: ctx.tenantId,
      id,
      status: body.status,
      captions: body.captions,
      userId: session.user?.id || session.userId || null
    });
    if (!asset) throw new CultureError("asset_not_found", "Asset not found.", 404);
    await auditCulture(session, body.status ? `culture.asset.${body.status}` : "culture.asset.edit", asset.id, {
      ...(body.captions ? { captions: Object.keys(body.captions) } : {})
    });
    return Response.json({ asset });
  } catch (error) {
    return cultureErrorResponse(error, request);
  }
}
