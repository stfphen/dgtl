import { connectionsStatus } from "../../../../../lib/connections/config";
import { CONSENT_VERSION, consentStatement, grantsFor } from "../../../../../lib/connections/consent";
import { joinPath, seeOther } from "../../../../../lib/connections/http";
import { getProvider, ProviderError } from "../../../../../lib/connections/providers/index";
import { CONNECT_TX_COOKIE, cookieFrom, creatorCookie, sessionSecret, signCreatorSession, verifyConnectTx } from "../../../../../lib/connections/session";
import { ConnectionError, getJoinTenant, recordConnection } from "../../../../../lib/connections/store";
import { syncConnection } from "../../../../../lib/connections/sync";
import { vaultConfig } from "../../../../../lib/connections/vault";
import { safeEqual } from "../../../../../lib/oauth/state";
import { clientIpFromRequest, consumeRateLimit } from "../../../../../lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function done(response) {
  response.cookies.set(CONNECT_TX_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/api/connect", maxAge: 0 });
  return response;
}

// Step 2: the network sends the creator back. Check the state against the
// signed cookie, trade the code for tokens, store the account with the consent
// they gave, read their profile and posts once, and sign them in to their page.
// Public by design; everything it trusts comes from the signed cookie.
export async function GET(request, { params }) {
  const { provider: key } = await params;
  const url = new URL(request.url);
  const rate = consumeRateLimit(`connect-callback:${clientIpFromRequest(request)}`, { limit: 30, windowMs: 60000 });
  if (!rate.allowed) return seeOther("/join?error=rate_limited");
  if (!connectionsStatus().ready) return seeOther("/join?error=unavailable");

  const tx = verifyConnectTx(cookieFrom(request, CONNECT_TX_COOKIE), sessionSecret());
  if (!tx || tx.provider !== key) return done(seeOther("/join?error=try_again"));
  const back = (error) => done(seeOther(joinPath(tx.tenantSlug, { error, from: tx.from })));

  if (!safeEqual(url.searchParams.get("state") || "", tx.state)) return back("try_again");
  if (url.searchParams.get("error")) return back("denied");
  const code = url.searchParams.get("code");
  if (!code) return back("try_again");

  const tenant = await getJoinTenant(tx.tenantSlug);
  if (!tenant) return back("unavailable");

  try {
    const provider = getProvider(key);
    const grants = grantsFor({ share: tx.share });
    const exchanged = await provider.exchangeCode({ code, redirectUri: tx.redirectUri, grants });
    const account = await provider.fetchAccount({ token: exchanged.tokens.token, scopes: exchanged.scopes });
    if (String(account.id) !== String(exchanged.accountId)) throw new ProviderError("bad_response", "The network answered for a different account.");

    const saved = await recordConnection({
      teamId: tenant.teamId,
      tenantId: tenant.id,
      creatorId: tx.creatorId || undefined,
      provider: key,
      account,
      tokens: exchanged.tokens,
      scopes: exchanged.scopes,
      source: tx.from,
      consent: {
        grants,
        statement: consentStatement({ brand: tenant.name, grants }),
        statementVersion: CONSENT_VERSION,
        userAgent: request.headers.get("user-agent") || ""
      }
    }, vaultConfig());

    // Read their profile and recent posts now, so their page is full when it
    // opens. A failure here is written on the connection, not shown as a
    // failed sign-in: the account is connected either way.
    await syncConnection({ teamId: tenant.teamId, connectionId: saved.connection.id }).catch(() => null);

    const response = seeOther(`/creator?${saved.createdCreator ? "welcome=1" : "connected=1"}`);
    const session = creatorCookie(signCreatorSession({ creatorId: saved.creator.id, teamId: tenant.teamId, tenantSlug: tenant.slug }, sessionSecret()));
    response.cookies.set(session.name, session.value, session.options);
    return done(response);
  } catch (error) {
    if (error instanceof ConnectionError && error.code === "account_taken") return back("account_taken");
    if (error instanceof ProviderError || error instanceof ConnectionError) return back(error.kind === "unavailable" || error.kind === "rate" ? "network_down" : "try_again");
    console.error("[connect] sign-in failed:", error?.name || "Error");
    return back("try_again");
  }
}
