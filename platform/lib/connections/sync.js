// Connected accounts — one read of one account.
//
// Opens the connection's token, asks its provider for the account, its posts
// and their numbers, and stores the day's snapshot. Read-only: the provider
// contract has no call that writes.
//
// No route or timer calls this yet. When one does, it is the only place a
// token is in memory outside the vault, so it keeps three rules:
//   - the token is never inside a database transaction while the network is
//     being called;
//   - a provider's failure is stored in our words with the token scrubbed out;
//   - an answer for a different account than the one connected stores nothing.

import { grantsAllow } from "./capabilities.js";
import { getProvider, ProviderError } from "./providers/index.js";
import { grantsInForce, markConnectionStatus, saveSync, withConnectionToken } from "./store.js";
import { vaultConfig } from "./vault.js";

const DEFAULT_MEDIA_LIMIT = 25;

/**
 * Returns { ok: true, connection, capturedOn, media } or, when the provider
 * refused or failed, { ok: false, status: "expired" | "error", error }.
 * Throws for anything that is ours: an unknown connection, a broken vault.
 *
 *   deps { vault, now, mediaLimit, provider }   all optional; tests pass them
 */
export async function syncConnection({ teamId, connectionId }, deps = {}) {
  const vault = deps.vault || vaultConfig();
  const now = deps.now ? deps.now() : new Date();
  const grants = await grantsInForce({ teamId, connectionId });

  let read;
  try {
    read = await withConnectionToken({ teamId, connectionId }, vault, async (token, connection) => {
      const provider = deps.provider || getProvider(connection.provider);
      try {
        const account = await provider.fetchAccount({ token, now });
        if (String(account?.id || "") !== connection.providerAccountId) {
          throw new ProviderError("bad_response", "The network answered for a different account than the one connected.");
        }
        const media = grantsAllow(grants, "content.read")
          ? await provider.fetchMedia({ token, now, limit: deps.mediaLimit || DEFAULT_MEDIA_LIMIT })
          : [];
        const insights = grantsAllow(grants, "insights.read");
        const accountMetrics = insights ? await provider.fetchAccountInsights({ token, now }) : {};
        const mediaMetrics = insights && media.length ? await provider.fetchMediaInsights({ token, now, mediaIds: media.map((m) => m.id) }) : {};
        return {
          account: { username: account.username, metrics: accountMetrics },
          media: media.map((item) => ({ ...item, metrics: mediaMetrics?.[item.id] || {} }))
        };
      } catch (error) {
        if (!(error instanceof ProviderError)) throw error;
        // The message is the provider's; make sure the token is not in it.
        throw new ProviderError(error.kind, String(error.message || "The network refused.").split(token).join("[token]"));
      }
    });
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    const status = error.kind === "token" ? "expired" : "error";
    await markConnectionStatus({ teamId, connectionId, status, error: error.message });
    return { ok: false, status, error: error.message };
  }

  const saved = await saveSync({ teamId, connectionId, capturedOn: now, ...read });
  return { ok: true, ...saved };
}
