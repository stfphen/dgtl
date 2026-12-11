import { requireCoreWrite, requireSession } from "../../../../../lib/permissions";
import { auditCulture, cultureErrorResponse, cultureTenantForSession, readJson, tenantIdFrom } from "../../../../../lib/culture/http";
import { importLink } from "../../../../../lib/culture/pipeline";
import { CultureError, listItems } from "../../../../../lib/culture/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ITEM_STATUSES = ["fetched", "scored", "needs_review", "draft_ready", "archived", "failed"];

// GET /api/core/culture/items?tenantId=&status=&minScore=
export async function GET(request) {
  try {
    const session = await requireSession();
    const ctx = await cultureTenantForSession(session, tenantIdFrom(request), { allowDisabled: true });
    const search = new URL(request.url).searchParams;
    const status = search.get("status");
    if (status && !ITEM_STATUSES.includes(status)) throw new CultureError("invalid_status", `Status must be one of ${ITEM_STATUSES.join(", ")}.`, 400, "status");
    const minScore = search.get("minScore");
    const items = await listItems({ teamId: ctx.teamId, tenantId: ctx.tenantId, status, minScore: minScore === null ? undefined : minScore, limit: 200 });
    return Response.json({ items });
  } catch (error) {
    return cultureErrorResponse(error, request);
  }
}

// POST /api/core/culture/items · { tenantId, url, title?, text?, category_tags?, generate? }
// Imports one public link (or pasted text) and, unless the safety gate flags it, packages it.
export async function POST(request) {
  try {
    const session = await requireCoreWrite();
    const body = await readJson(request);
    const ctx = await cultureTenantForSession(session, tenantIdFrom(request, body));
    const url = String(body.url || "").trim();
    if (!/^https?:\/\//i.test(url)) throw new CultureError("invalid_url", "Paste a public http(s) link.", 400, "url");
    const categories = Array.isArray(body.category_tags) ? body.category_tags.map(String).filter((c) => ctx.settings.categories.includes(c)) : [];
    const result = await importLink({
      teamId: ctx.teamId,
      tenantId: ctx.tenantId,
      settings: ctx.settings,
      generate: body.generate !== false,
      input: {
        url,
        title: body.title ? String(body.title).slice(0, 300) : "",
        raw_text: body.text ? String(body.text).slice(0, 20000) : "",
        source_name: body.source_name ? String(body.source_name).slice(0, 120) : "",
        category_tags: categories
      }
    });
    await auditCulture(session, "culture.item.import", result.item?.id || "", { duplicate: result.duplicate, packaged: Boolean(result.packaged) });
    return Response.json(result, { status: result.duplicate ? 200 : 201 });
  } catch (error) {
    return cultureErrorResponse(error, request);
  }
}
