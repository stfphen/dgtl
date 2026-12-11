import { requireCoreWrite, requireSession } from "../../../../../../lib/permissions";
import { auditCulture, cultureErrorResponse, cultureTenantForSession, readJson, tenantIdFrom } from "../../../../../../lib/culture/http";
import { packageItem } from "../../../../../../lib/culture/pipeline";
import { CultureError, getItem, listAssets, setItemStatus } from "../../../../../../lib/culture/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function itemOr404(ctx, id) {
  const item = await getItem({ teamId: ctx.teamId, tenantId: ctx.tenantId, id });
  if (!item) throw new CultureError("item_not_found", "Item not found.", 404);
  return item;
}

// GET /api/core/culture/items/:id?tenantId= · the item, its analysis and its assets.
export async function GET(request, { params }) {
  try {
    const session = await requireSession();
    const { id } = await params;
    const ctx = await cultureTenantForSession(session, tenantIdFrom(request), { allowDisabled: true });
    const item = await itemOr404(ctx, id);
    const assets = await listAssets({ teamId: ctx.teamId, tenantId: ctx.tenantId, itemId: item.id });
    return Response.json({ item, assets });
  } catch (error) {
    return cultureErrorResponse(error, request);
  }
}

// POST /api/core/culture/items/:id · { tenantId } · build a package (post, quote card, carousel) now.
export async function POST(request, { params }) {
  try {
    const session = await requireCoreWrite();
    const body = await readJson(request);
    const { id } = await params;
    const ctx = await cultureTenantForSession(session, tenantIdFrom(request, body));
    await itemOr404(ctx, id);
    const pkg = await packageItem({ teamId: ctx.teamId, tenantId: ctx.tenantId }, id, ctx.settings);
    await auditCulture(session, "culture.package.generate", String(id), { packageId: pkg.packageId, assets: pkg.assets.length });
    return Response.json(pkg, { status: 201 });
  } catch (error) {
    return cultureErrorResponse(error, request);
  }
}

// PATCH /api/core/culture/items/:id · { tenantId, status: "archived" | "scored" } · archive or restore.
export async function PATCH(request, { params }) {
  try {
    const session = await requireCoreWrite();
    const body = await readJson(request);
    const { id } = await params;
    if (!["archived", "scored"].includes(body.status)) throw new CultureError("invalid_status", "Status must be archived or scored.", 400, "status");
    const ctx = await cultureTenantForSession(session, tenantIdFrom(request, body), { allowDisabled: true });
    await itemOr404(ctx, id);
    // Restoring an item that was packaged puts it back as draft_ready.
    const packaged = body.status === "scored" && (await listAssets({ teamId: ctx.teamId, tenantId: ctx.tenantId, itemId: id, limit: 1 })).length > 0;
    await setItemStatus({ teamId: ctx.teamId, tenantId: ctx.tenantId, id, status: packaged ? "draft_ready" : body.status });
    await auditCulture(session, `culture.item.${body.status === "archived" ? "archive" : "restore"}`, String(id));
    return Response.json({ item: await getItem({ teamId: ctx.teamId, tenantId: ctx.tenantId, id }) });
  } catch (error) {
    return cultureErrorResponse(error, request);
  }
}
