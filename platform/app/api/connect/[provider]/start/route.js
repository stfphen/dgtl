import { callbackUrl, connectionsStatus } from "../../../../../lib/connections/config";
import { joinPath, sameSite, seeOther } from "../../../../../lib/connections/http";
import { getProvider } from "../../../../../lib/connections/providers/index";
import { CONNECT_TX_COOKIE, CONNECT_TX_TTL_MS, readCreatorSession, sessionSecret, signConnectTx } from "../../../../../lib/connections/session";
import { cleanSource, getJoinTenant } from "../../../../../lib/connections/store";
import { randomToken } from "../../../../../lib/oauth/state";
import { clientIpFromRequest, consumeRateLimit } from "../../../../../lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Step 1 of a creator's sign-in. The join page posts here once the creator has
// ticked the consent box: mint a state, carry it with what they agreed to in a
// signed ten-minute cookie, and send the browser to the network.
// Public by design: this is how someone with no account gets one.
export async function POST(request, { params }) {
  const { provider: key } = await params;
  const form = await request.formData().catch(() => new FormData());
  const slug = String(form.get("tenant") || "");
  const from = cleanSource(form.get("from"));
  const back = (error) => seeOther(joinPath(slug, { error, from }));

  if (!sameSite(request)) return back("try_again");
  const rate = consumeRateLimit(`connect-start:${clientIpFromRequest(request)}`, { limit: 20, windowMs: 60000 });
  if (!rate.allowed) return back("rate_limited");

  const status = connectionsStatus();
  if (!status.ready || !status.providers.some((provider) => provider.key === key)) return back("unavailable");
  const tenant = await getJoinTenant(slug);
  if (!tenant) return seeOther("/join?error=unknown");
  if (form.get("agree") !== "on") return back("consent");

  // Someone already signed in here is adding a network to their own record.
  const session = await readCreatorSession(request);
  const creatorId = session && session.teamId === tenant.teamId && session.tenantSlug === tenant.slug ? session.creatorId : null;

  const state = randomToken();
  let redirectUri;
  let location;
  try {
    redirectUri = callbackUrl(key, request.url);
    location = getProvider(key).authorizeUrl({ redirectUri, state, grants: ["content.read", "insights.read"], handle: String(form.get("handle") || "") });
  } catch {
    return back("unavailable");
  }

  const response = seeOther(location);
  response.cookies.set(CONNECT_TX_COOKIE, signConnectTx({
    state, provider: key, tenantSlug: tenant.slug, share: form.get("share") === "on", from, creatorId, redirectUri
  }, sessionSecret()), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/connect",
    maxAge: CONNECT_TX_TTL_MS / 1000
  });
  return response;
}
