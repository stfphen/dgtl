import { clearCreatorCookie, sameSite, seeOther } from "../../../../lib/connections/http";
import { getProvider } from "../../../../lib/connections/providers/index";
import { readCreatorSession } from "../../../../lib/connections/session";
import { getConnection, listConnections, revokeConnection, withConnectionToken } from "../../../../lib/connections/store";
import { vaultConfig } from "../../../../lib/connections/vault";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A creator disconnects one of their own accounts. Authenticated by the
// creator's session (never a staff session): the connection must be theirs.
// The network is told to end the sign-in, then the token, the posts and the
// numbers are deleted here whether or not the network answered.
export async function POST(request) {
  const session = await readCreatorSession(request);
  if (!session) return seeOther("/join?error=signed_out");
  if (!sameSite(request)) return seeOther("/creator?error=try_again");
  const form = await request.formData().catch(() => new FormData());
  const connectionId = String(form.get("connectionId") || "");
  const connection = await getConnection({ teamId: session.teamId, connectionId });
  if (!connection || connection.creatorId !== session.creatorId) return seeOther("/creator?error=not_found");

  if (connection.hasToken) {
    const provider = getProvider(connection.provider);
    if (provider.revoke) {
      await withConnectionToken({ teamId: session.teamId, connectionId }, vaultConfig(), (token) => provider.revoke({ token })).catch(() => null);
    }
  }
  await revokeConnection({ teamId: session.teamId, connectionId, reason: "creator" });

  const left = (await listConnections({ teamId: session.teamId, creatorId: session.creatorId })).filter((item) => item.status !== "revoked");
  // Nothing connected means nothing to sign in with: end the session too.
  return left.length ? seeOther("/creator?disconnected=1") : clearCreatorCookie(seeOther(`/join/${encodeURIComponent(session.tenantSlug || "")}?notice=disconnected`));
}
