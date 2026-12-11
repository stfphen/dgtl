import { requireCoreWrite } from "../../../../../../lib/permissions";
import { auditCulture, cultureErrorResponse, cultureTenantForSession, readJson, tenantIdFrom } from "../../../../../../lib/culture/http";
import { CultureError, cleanSourceInput, deleteSource, updateSource } from "../../../../../../lib/culture/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// PATCH /api/core/culture/sources/:id · { tenantId, ...fields }
export async function PATCH(request, { params }) {
  try {
    const session = await requireCoreWrite();
    const body = await readJson(request);
    const { id } = await params;
    const ctx = await cultureTenantForSession(session, tenantIdFrom(request, body), { allowDisabled: true });
    const patch = cleanSourceInput(body, { partial: true });
    const source = await updateSource({ teamId: ctx.teamId, tenantId: ctx.tenantId, id, patch });
    if (!source) throw new CultureError("source_not_found", "Source not found.", 404);
    await auditCulture(session, "culture.source.update", source.id, { fields: Object.keys(patch) });
    return Response.json({ source });
  } catch (error) {
    return cultureErrorResponse(error, request);
  }
}

// DELETE /api/core/culture/sources/:id?tenantId= · items already pulled from it stay.
export async function DELETE(request, { params }) {
  try {
    const session = await requireCoreWrite();
    const { id } = await params;
    const ctx = await cultureTenantForSession(session, tenantIdFrom(request), { allowDisabled: true });
    const removed = await deleteSource({ teamId: ctx.teamId, tenantId: ctx.tenantId, id });
    if (!removed) throw new CultureError("source_not_found", "Source not found.", 404);
    await auditCulture(session, "culture.source.delete", String(id));
    return Response.json({ deleted: true });
  } catch (error) {
    return cultureErrorResponse(error, request);
  }
}
