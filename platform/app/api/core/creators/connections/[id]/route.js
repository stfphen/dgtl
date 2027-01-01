import { NextResponse } from "next/server";
import { logAudit } from "../../../../../../lib/audit";
import { seeOther } from "../../../../../../lib/connections/http";
import { getProvider } from "../../../../../../lib/connections/providers/index";
import { ConnectionError, getConnection, revokeConnection, withConnectionToken } from "../../../../../../lib/connections/store";
import { syncConnection } from "../../../../../../lib/connections/sync";
import { vaultConfig } from "../../../../../../lib/connections/vault";
import { PermissionError, requireCoreApproval, requireCoreWrite } from "../../../../../../lib/permissions";
import { getSessionTeamId } from "../../../../../../lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Staff actions on one connection: "sync" (read the account again now) and
// "disconnect" (delete the token, posts and numbers). Sync needs a Core write
// role; disconnecting needs an approval role. Both are audited.
export async function POST(request, { params }) {
  const wantsPage = (request.headers.get("content-type") || "").includes("form");
  try {
    const session = await requireCoreWrite();
    const { id } = await params;
    const body = wantsPage ? Object.fromEntries(await request.formData()) : await request.json().catch(() => ({}));
    const action = String(body.action || "");
    const teamId = getSessionTeamId(session);
    const connection = await getConnection({ teamId, connectionId: id });
    if (!connection) throw new ConnectionError("not_found", "Connection not found.", 404);
    const page = `/creators/${encodeURIComponent(connection.creatorId)}`;

    if (action === "sync") {
      const result = await syncConnection({ teamId, connectionId: id });
      await logAudit({ userId: session.userId, action: "creator_connection.sync", targetType: "creator_connection", targetId: id, metadata: { ok: result.ok, provider: connection.provider } });
      return wantsPage ? seeOther(`${page}?${result.ok ? "synced=1" : "sync_failed=1"}`) : NextResponse.json(result.ok ? { ok: true, capturedOn: result.capturedOn, media: result.media } : { ok: false, status: result.status, error: result.error });
    }
    if (action === "disconnect") {
      await requireCoreApproval();
      if (connection.hasToken) {
        const provider = getProvider(connection.provider);
        if (provider.revoke) await withConnectionToken({ teamId, connectionId: id }, vaultConfig(), (token) => provider.revoke({ token })).catch(() => null);
      }
      const result = await revokeConnection({ teamId, connectionId: id, reason: "staff", revokedBy: session.userId });
      await logAudit({ userId: session.userId, action: "creator_connection.disconnect", targetType: "creator_connection", targetId: id, metadata: { provider: connection.provider, deletedMedia: result.deleted.media, deletedSnapshots: result.deleted.snapshots } });
      return wantsPage ? seeOther(`${page}?disconnected=1`) : NextResponse.json({ ok: true, deleted: result.deleted });
    }
    throw new ConnectionError("bad_action", "Unknown action.", 400);
  } catch (error) {
    if (error instanceof PermissionError || error instanceof ConnectionError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[creators] connection action failed:", error?.name || "Error");
    return NextResponse.json({ error: "That did not work. Try again." }, { status: 500 });
  }
}
