import { requireCoreWrite } from "../../../../../lib/permissions";
import { buildExportZip } from "../../../../../lib/culture/export";
import { auditCulture, cultureErrorResponse, cultureTenantForSession, readJson, tenantIdFrom } from "../../../../../lib/culture/http";
import { CultureError, getItem, listAssets, markExported } from "../../../../../lib/culture/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/core/culture/export · { tenantId, ids? } · a ZIP of PNGs + captions + manifest.
// No ids: every approved asset. With ids: those, if approved or already exported.
// Exported assets leave the Approved tab. Posting stays manual.
export async function POST(request) {
  try {
    const session = await requireCoreWrite();
    const body = await readJson(request);
    const ctx = await cultureTenantForSession(session, tenantIdFrom(request, body), { allowDisabled: true });
    const scope = { teamId: ctx.teamId, tenantId: ctx.tenantId };
    const ids = Array.isArray(body.ids) ? body.ids.map(String).slice(0, 200) : null;
    const assets = ids
      ? (await listAssets({ ...scope, ids })).filter((a) => a.status === "approved" || a.status === "exported")
      : await listAssets({ ...scope, status: "approved" });
    if (!assets.length) throw new CultureError("nothing_to_export", "Nothing approved to export yet.", 400);
    // Oldest first, so the numbering in the ZIP follows the order they were made.
    assets.reverse();

    const items = new Map();
    for (const itemId of new Set(assets.map((a) => a.itemId))) items.set(itemId, await getItem({ ...scope, id: itemId }));
    const exportedAt = new Date();
    const { buffer, files } = buildExportZip(assets, { settings: ctx.settings, items, tenantSlug: ctx.tenant.slug, exportedAt });
    await markExported({ ...scope, ids: assets.map((a) => a.id) });
    await auditCulture(session, "culture.export", ctx.tenantId, { assets: assets.length, files: files.length });

    const name = `culture-${ctx.tenant.slug}-${exportedAt.toISOString().slice(0, 10)}.zip`;
    return new Response(buffer, {
      headers: {
        "content-type": "application/zip",
        "content-disposition": `attachment; filename="${name}"`,
        "cache-control": "no-store",
        "x-export-count": String(assets.length)
      }
    });
  } catch (error) {
    return cultureErrorResponse(error, request);
  }
}
