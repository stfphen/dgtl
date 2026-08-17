import { requireSession, permissionDeniedResponse } from "../../../../../lib/permissions";
import { collectHealth } from "../../../../../lib/gateway/health";

export const dynamic = "force-dynamic";

// GET /api/core/gateway/health — reviewed-status enrichment for the launcher.
//
// Authenticated, and it takes NO parameters: the set of probed URLs comes from
// lib/gateway/destinations.js, never from the request. There is deliberately
// nothing here a caller can steer. The response carries statuses only — no
// bodies, no headers, no response text from the probed origins.
export async function GET(request) {
  try {
    await requireSession();
    const { checkedAt, cached, results } = await collectHealth();
    return Response.json(
      {
        checkedAt: new Date(checkedAt).toISOString(),
        cached,
        // { [healthCheckUrl]: "live" | "internal" | "unknown" }
        statuses: Object.fromEntries(
          Object.entries(results).map(([url, result]) => [url, result.status])
        ),
      },
      { headers: { "Cache-Control": "private, max-age=60" } }
    );
  } catch (error) {
    try {
      return permissionDeniedResponse(error, request);
    } catch {
      // A failing health sweep must never look like a broken app.
      return Response.json({ checkedAt: null, cached: false, statuses: {} }, { status: 200 });
    }
  }
}
