import { PermissionError, canApproveCore, requireCoreWrite, requireSession } from "../../../../../lib/permissions";
import { auditCulture, cultureErrorResponse, cultureTenantForSession, readJson, tenantIdFrom } from "../../../../../lib/culture/http";
import { ASSET_STATUSES, CultureError, listAssets, updateAsset } from "../../../../../lib/culture/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/core/culture/assets?tenantId=&status=needs_review
export async function GET(request) {
  try {
    const session = await requireSession();
    const ctx = await cultureTenantForSession(session, tenantIdFrom(request), { allowDisabled: true });
    const status = new URL(request.url).searchParams.get("status") || undefined;
    if (status && !ASSET_STATUSES.includes(status)) throw new CultureError("invalid_status", `Status must be one of ${ASSET_STATUSES.join(", ")}.`, 400, "status");
    return Response.json({ assets: await listAssets({ teamId: ctx.teamId, tenantId: ctx.tenantId, status }) });
  } catch (error) {
    return cultureErrorResponse(error, request);
  }
}

const BULK = { approve: "approved", reject: "rejected", reset: "needs_review" };

// POST /api/core/culture/assets · { tenantId, action: approve|reject|reset, ids: [...] } · bulk review.
// Approving is an owner/admin decision; rejecting or resetting is any Core writer's.
export async function POST(request) {
  try {
    const session = await requireCoreWrite();
    const body = await readJson(request);
    const status = BULK[body.action];
    if (!status) throw new CultureError("invalid_action", "Action must be approve, reject or reset.", 400, "action");
    if (status === "approved" && !canApproveCore(session)) throw new PermissionError("Only an owner or admin can approve graphics.", 403);
    const ids = Array.isArray(body.ids) ? [...new Set(body.ids.map(String))].slice(0, 200) : [];
    if (!ids.length) throw new CultureError("invalid_ids", "Pick at least one asset.", 400, "ids");
    const ctx = await cultureTenantForSession(session, tenantIdFrom(request, body), { allowDisabled: true });
    const userId = session.user?.id || session.userId || null;
    const updated = [];
    for (const id of ids) {
      const asset = await updateAsset({ teamId: ctx.teamId, tenantId: ctx.tenantId, id, status, userId });
      if (asset) updated.push(asset);
    }
    await auditCulture(session, `culture.assets.${body.action}`, ctx.tenantId, { count: updated.length });
    return Response.json({ updated: updated.length, assets: updated });
  } catch (error) {
    return cultureErrorResponse(error, request);
  }
}
