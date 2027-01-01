import { CONSENT_VERSION, consentFor } from "../../../../lib/connections/consent";
import { CONNECT_TX_COOKIE, CONNECT_TX_PATH, connectStateSecret, providerOffered, verifyConnectTx } from "../../../../lib/connections/flow";
import { seeOther } from "../../../../lib/connections/http";
import { getProvider, ProviderError } from "../../../../lib/connections/providers";
import { ConnectionError, connectionsDatabaseAvailable, getInviteByToken, redeemInvite, tenantDisplayName } from "../../../../lib/connections/store";
import { syncConnection } from "../../../../lib/connections/sync";
import { vaultConfig, vaultConfigured } from "../../../../lib/connections/vault";
import { safeEqual } from "../../../../lib/oauth/state";
import { clientIpFromRequest, consumeRateLimit } from "../../../../lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CLEAR = `${CONNECT_TX_COOKIE}=; Path=${CONNECT_TX_PATH}; HttpOnly; SameSite=Lax; Max-Age=0`;
const problem = () => seeOther("/connect/problem", [CLEAR]);

function cookieValue(request, name) {
  for (const part of String(request.headers.get("cookie") || "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return "";
}

// GET /api/connect/callback?state=…&code=… (or &error=…) · public
// Where the network sends the creator back. The signed cookie from "start" is
// the authority: it names the invite, and its state must match the one in the
// address. Then, all or nothing: the invite is used up, the token is sealed,
// the consent is recorded and the creator gets their manage link.
export async function GET(request) {
  const rate = consumeRateLimit(`connect-callback:${clientIpFromRequest(request)}`, { limit: 30, windowMs: 60000 });
  if (!rate.allowed) return problem();
  const secret = connectStateSecret();
  if (!connectionsDatabaseAvailable() || !vaultConfigured() || !secret) return problem();

  const url = new URL(request.url);
  const tx = verifyConnectTx(cookieValue(request, CONNECT_TX_COOKIE), secret);
  if (!tx || !tx.inviteToken || !safeEqual(tx.state, url.searchParams.get("state"))) return problem();
  const back = (notice) => seeOther(`/connect/${tx.inviteToken}${notice ? `?notice=${notice}` : ""}`, [CLEAR]);
  // The words changed between the page and now: the creator agrees to the new ones first.
  if (tx.consentVersion !== CONSENT_VERSION) return back("expired");
  if (url.searchParams.get("error")) return back("declined");

  const invite = await getInviteByToken(tx.inviteToken);
  if (!invite) return problem();
  if (invite.state !== "open" || !invite.creatorActive) return back("");
  if (!providerOffered(invite.provider)) return back("unavailable");

  const provider = getProvider(invite.provider);
  let connected;
  try {
    const signedIn = await provider.exchangeCode({ code: url.searchParams.get("code"), redirectUri: tx.redirectUri, grants: invite.grants });
    const consent = consentFor({ tenantName: await tenantDisplayName(invite.tenantId), providerName: provider.name, grants: invite.grants });
    connected = await redeemInvite(
      {
        token: tx.inviteToken,
        account: signedIn.account,
        scopes: signedIn.scopes,
        accessToken: signedIn.token,
        tokenExpiresAt: signedIn.expiresAt,
        consent: { statement: consent.statement, statementVersion: consent.version, userAgent: request.headers.get("user-agent") || "" }
      },
      vaultConfig()
    );
  } catch (error) {
    if (error instanceof ProviderError) return back("failed");
    if (error instanceof ConnectionError) return back(error.code === "account_taken" ? "taken" : error.code.startsWith("invite_") ? "" : "failed");
    throw error;
  }

  // A first read, so the account is not empty when staff look. The connection
  // stands whether or not this works; syncConnection records a failure itself.
  await syncConnection({ teamId: connected.connection.teamId, connectionId: connected.connection.id }).catch(() => {});
  return seeOther(`/connect/manage/${connected.manageToken}?notice=connected`, [CLEAR]);
}
