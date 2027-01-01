import { requireRosterCapability } from "../../../../../lib/permissions";
import { inviteUrl, providerOffered, publicBase } from "../../../../../lib/connections/flow";
import { auditRoster, connectionErrorResponse, requireConnectionsReady } from "../../../../../lib/connections/http";
import { ConnectionError, createInvite } from "../../../../../lib/connections/store";
import { getSessionTeamId } from "../../../../../lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/creators/invite · { creatorId, provider, grants, days? } · roster.connect
// Makes the link a creator connects with. The link is in this one response and
// nowhere else: only its hash is stored.
export async function POST(request) {
  try {
    const session = await requireRosterCapability("roster.connect");
    // The vault is checked now, so a creator is never sent a link that cannot finish.
    requireConnectionsReady({ vault: true });
    const body = await request.json().catch(() => ({}));
    const provider = String(body.provider || "");
    if (!providerOffered(provider)) {
      throw new ConnectionError("provider_unavailable", "That network is not available on this server yet.", 503, "provider");
    }
    const { invite, token } = await createInvite({
      teamId: getSessionTeamId(session),
      creatorId: String(body.creatorId || ""),
      provider,
      grants: body.grants,
      days: body.days,
      createdBy: session.user?.id || null
    });
    await auditRoster(session, "roster.invite.create", "creator", invite.creatorId, { inviteId: invite.id, provider, grants: invite.grants });
    return Response.json({ invite, url: inviteUrl(publicBase(request.url), token) }, { status: 201 });
  } catch (error) {
    return connectionErrorResponse(error, request);
  }
}
