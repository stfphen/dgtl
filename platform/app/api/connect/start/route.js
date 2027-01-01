import { CONSENT_VERSION } from "../../../../lib/connections/consent";
import { CONNECT_TX_COOKIE, CONNECT_TX_PATH, connectStateSecret, isLinkToken, providerOffered, publicBase, signConnectTx } from "../../../../lib/connections/flow";
import { seeOther } from "../../../../lib/connections/http";
import { getProvider } from "../../../../lib/connections/providers";
import { connectionsDatabaseAvailable, getInviteByToken } from "../../../../lib/connections/store";
import { vaultConfigured } from "../../../../lib/connections/vault";
import { OAUTH_TX_TTL_MS, randomToken } from "../../../../lib/oauth/state";
import { clientIpFromRequest, consumeRateLimit } from "../../../../lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/connect/start · form: token, agree=yes · public
// A creator has no login: the invite token in the form is the authority. This
// checks the invite and the ticked consent, then sends the creator to the
// network to sign in, carrying the transaction in a signed 10-minute cookie.
export async function POST(request) {
  const form = await request.formData().catch(() => null);
  const token = String(form?.get("token") || "");
  if (!isLinkToken(token)) return Response.json({ error: "Not found." }, { status: 404 });
  const back = (notice) => seeOther(`/connect/${token}?notice=${notice}`);

  const rate = consumeRateLimit(`connect-start:${clientIpFromRequest(request)}`, { limit: 20, windowMs: 60000 });
  if (!rate.allowed) return back("slow");
  const secret = connectStateSecret();
  if (!connectionsDatabaseAvailable() || !vaultConfigured() || !secret) return back("unavailable");

  const invite = await getInviteByToken(token);
  if (!invite) return Response.json({ error: "Not found." }, { status: 404 });
  // The page shows a used, expired or cancelled invite for what it is.
  if (invite.state !== "open" || !invite.creatorActive) return seeOther(`/connect/${token}`);
  if (!providerOffered(invite.provider)) return back("unavailable");
  if (form.get("agree") !== "yes") return back("agree");

  const state = randomToken();
  const redirectUri = `${publicBase(request.url)}/api/connect/callback`;
  const cookie = [
    `${CONNECT_TX_COOKIE}=${signConnectTx({ state, inviteToken: token, consentVersion: CONSENT_VERSION, redirectUri }, secret)}`,
    `Path=${CONNECT_TX_PATH}`,
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${OAUTH_TX_TTL_MS / 1000}`,
    ...(process.env.NODE_ENV === "production" ? ["Secure"] : [])
  ].join("; ");
  return seeOther(getProvider(invite.provider).authorizeUrl({ state, redirectUri, grants: invite.grants }), [cookie]);
}
