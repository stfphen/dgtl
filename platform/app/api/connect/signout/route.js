import { clearCreatorCookie, seeOther } from "../../../../lib/connections/http";
import { readCreatorSession } from "../../../../lib/connections/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Clears the caller's own creator session. Nothing else changes.
export async function POST(request) {
  const session = await readCreatorSession(request);
  return clearCreatorCookie(seeOther(session?.tenantSlug ? `/join/${encodeURIComponent(session.tenantSlug)}` : "/join"));
}
