import crypto from "node:crypto";
import { requireSession } from "../../../../../../../lib/permissions";
import { cultureErrorResponse, cultureTenantForSession, requireCultureReady } from "../../../../../../../lib/culture/http";
import { cachedPng, renderAsset, svgToPng } from "../../../../../../../lib/culture/render";
import { CultureError, getAsset, getAssetForTeam, getItem } from "../../../../../../../lib/culture/store";
import { getSessionTeamId } from "../../../../../../../lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const slug = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "asset";

// GET /api/core/culture/assets/:id/render?slide=1&width=1080&download=1 · one slide as PNG.
// Graphics are never stored: they render from the asset's copy and the
// tenant's current brand, so a brand change shows on every graphic at once.
export async function GET(request, { params }) {
  try {
    const session = await requireSession();
    requireCultureReady();
    const { id } = await params;
    const teamId = getSessionTeamId(session);
    const found = await getAssetForTeam({ teamId, id });
    if (!found) throw new CultureError("asset_not_found", "Asset not found.", 404);
    const ctx = await cultureTenantForSession(session, found.tenantId, { allowDisabled: true });
    const asset = await getAsset({ teamId, tenantId: ctx.tenantId, id });
    const item = (await getItem({ teamId, tenantId: ctx.tenantId, id: asset.itemId })) || {};
    const rendered = renderAsset(asset, { settings: ctx.settings, item });

    const search = new URL(request.url).searchParams;
    const index = Math.min(Math.max(Number.parseInt(search.get("slide") || "1", 10) || 1, 1), rendered.slides.length) - 1;
    const width = Math.min(Math.max(Number.parseInt(search.get("width") || String(rendered.width), 10) || rendered.width, 200), rendered.width);
    const brandKey = crypto
      .createHash("sha1")
      .update(JSON.stringify([ctx.settings.templatePack, ctx.settings.brand, rendered.templateKey]))
      .digest("hex")
      .slice(0, 12);
    const png = cachedPng(`${asset.id}:${asset.updatedAt}:${brandKey}:${index}:${width}`, () => svgToPng(rendered.slides[index], { width }));

    const headers = {
      "content-type": "image/png",
      "cache-control": "private, max-age=60",
      "x-content-type-options": "nosniff",
      "x-slide-count": String(rendered.slides.length)
    };
    if (search.get("download") === "1") {
      const suffix = rendered.slides.length > 1 ? `-${index + 1}` : "";
      headers["content-disposition"] = `attachment; filename="${slug(asset.payload?.franchise_name || asset.franchise)}-${slug(asset.assetType)}${suffix}.png"`;
    }
    return new Response(png, { headers });
  } catch (error) {
    return cultureErrorResponse(error, request);
  }
}
