// Connected accounts — shared route plumbing: the error shape, readiness, and
// the audit line for what staff do.

import { logAudit } from "../audit.js";
import { PermissionError, permissionDeniedResponse } from "../permissions.js";
import { getSessionTeamId } from "../store.js";
import { ProviderError } from "./providers/index.js";
import { ConnectionError, connectionsDatabaseAvailable } from "./store.js";
import { vaultConfig, VaultError } from "./vault.js";

export function connectionErrorResponse(error, request) {
  if (error instanceof PermissionError) return permissionDeniedResponse(error, request);
  if (error instanceof ConnectionError) {
    return Response.json({ error: error.message, code: error.code, ...(error.field ? { field: error.field } : {}) }, { status: error.status });
  }
  if (error instanceof VaultError) {
    return Response.json({ error: "Connected accounts are not set up on this server.", code: "vault_unavailable" }, { status: 503 });
  }
  if (error instanceof ProviderError) {
    return Response.json({ error: error.message, code: `provider_${error.kind}` }, { status: error.kind === "unavailable" ? 503 : 502 });
  }
  throw error;
}

/** Connected accounts are Postgres-only. Pass { vault: true } when a token will be stored or opened. */
export function requireConnectionsReady({ vault = false } = {}) {
  if (!connectionsDatabaseAvailable()) throw new ConnectionError("database_required", "Connected accounts need Postgres (DATABASE_URL).", 503);
  return vault ? vaultConfig() : null;
}

export async function auditRoster(session, action, targetType, targetId, metadata = {}) {
  await logAudit({
    userId: session.user?.id || session.userId,
    action,
    targetType,
    targetId,
    metadata: { teamId: getSessionTeamId(session), ...metadata }
  });
}

/** 303 to a path on the host the request came in on. */
export function seeOther(location, cookies = []) {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
}
