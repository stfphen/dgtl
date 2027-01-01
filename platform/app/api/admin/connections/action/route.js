import { requireRosterCapability } from "../../../../../lib/permissions";
import { auditRoster, connectionErrorResponse, requireConnectionsReady } from "../../../../../lib/connections/http";
import { ConnectionError, revokeConnection, revokeInvite } from "../../../../../lib/connections/store";
import { getSessionTeamId } from "../../../../../lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/connections/action
//   { action: "disconnect", connectionId }      roster.disconnect   deletes the token and what was read
//   { action: "cancel_invite", inviteId }       roster.connect
export async function POST(request) {
  try {
    const body = await request.clone().json().catch(() => ({}));
    const action = String(body.action || "");
    // The capability depends on the action, and it is checked before anything else is.
    const session = await requireRosterCapability(action === "cancel_invite" ? "roster.connect" : "roster.disconnect");
    requireConnectionsReady();
    const teamId = getSessionTeamId(session);
    if (action === "disconnect") {
      const done = await revokeConnection({ teamId, connectionId: String(body.connectionId || ""), reason: "staff", revokedBy: session.user?.id || null });
      await auditRoster(session, "roster.connection.disconnect", "creator_connection", done.connection.id, { deleted: done.deleted, alreadyRevoked: done.alreadyRevoked });
      return Response.json(done);
    }
    if (action === "cancel_invite") {
      const invite = await revokeInvite({ teamId, inviteId: String(body.inviteId || "") });
      await auditRoster(session, "roster.invite.cancel", "creator", invite.creatorId, { inviteId: invite.id });
      return Response.json({ invite });
    }
    throw new ConnectionError("action_unsupported", "The actions are disconnect and cancel_invite.", 400, "action");
  } catch (error) {
    return connectionErrorResponse(error, request);
  }
}
