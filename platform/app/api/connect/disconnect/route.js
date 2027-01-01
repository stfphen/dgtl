import { isLinkToken } from "../../../../lib/connections/flow";
import { seeOther } from "../../../../lib/connections/http";
import { connectionsDatabaseAvailable, revokeByManageToken } from "../../../../lib/connections/store";
import { clientIpFromRequest, consumeRateLimit } from "../../../../lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/connect/disconnect · form: token, confirm=yes · public
// The creator's own disconnect. Their manage token is the authority. It
// deletes the stored sign-in and everything read with it.
export async function POST(request) {
  const form = await request.formData().catch(() => null);
  const token = String(form?.get("token") || "");
  if (!isLinkToken(token)) return Response.json({ error: "Not found." }, { status: 404 });
  const back = (notice) => seeOther(`/connect/manage/${token}?notice=${notice}`);

  const rate = consumeRateLimit(`connect-disconnect:${clientIpFromRequest(request)}`, { limit: 20, windowMs: 60000 });
  if (!rate.allowed) return back("slow");
  if (!connectionsDatabaseAvailable()) return back("unavailable");
  if (form.get("confirm") !== "yes") return back("confirm");

  const done = await revokeByManageToken(token);
  if (!done) return Response.json({ error: "Not found." }, { status: 404 });
  return back("disconnected");
}
