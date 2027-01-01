// Connected accounts — one sync of one connection.
//
// Reads the account, its numbers and its recent posts through the provider and
// saves them (store.saveSync). The token is opened for the length of this
// function and is never held across a database transaction.
//
// A provider failure is not thrown: it is written on the connection, so the
// page can say "sign in again" or "try later", and returned.

import { getProvider, ProviderError } from "./providers/index.js";
import { markConnectionStatus, saveSync, withConnectionToken } from "./store.js";
import { vaultConfig } from "./vault.js";

const DEFAULT_MEDIA_LIMIT = 40;

/** Returns { ok: true, connection, capturedOn, media } or { ok: false, status, error }. */
export async function syncConnection({ teamId, connectionId }, deps = {}) {
  const { vault = vaultConfig(), now = () => new Date(), mediaLimit = DEFAULT_MEDIA_LIMIT, provider: override, ...providerDeps } = deps;
  let provider = null;
  try {
    return await withConnectionToken({ teamId, connectionId }, vault, async (token, connection) => {
      provider = override || getProvider(connection.provider);
      const ask = { token, scopes: connection.scopes, now: now() };
      const account = await provider.fetchAccount(ask, providerDeps);
      if (String(account.id) !== connection.providerAccountId) throw new ProviderError("bad_response", "The network answered for a different account.");
      const accountMetrics = await provider.fetchAccountInsights(ask, providerDeps);
      const media = await provider.fetchMedia({ ...ask, limit: mediaLimit }, providerDeps);
      const missing = media.filter((item) => !item.metrics).map((item) => item.id);
      const insights = missing.length && provider.fetchMediaInsights ? await provider.fetchMediaInsights({ ...ask, mediaIds: missing }, providerDeps) : {};
      const saved = await saveSync({
        teamId,
        connectionId,
        account,
        accountMetrics,
        media: media.map((item) => ({ ...item, metrics: item.metrics || insights[item.id] || {} }))
      }, { now });
      return { ok: true, ...saved };
    }, {
      now,
      refresh: async ({ provider: key, refreshToken }) => {
        const source = override || getProvider(key);
        if (!source.refresh) throw new ProviderError("token", "This sign-in has expired. The creator needs to sign in again.");
        return source.refresh({ refreshToken }, { ...providerDeps, now });
      }
    });
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    const status = error.kind === "token" ? "expired" : "error";
    await markConnectionStatus({ teamId, connectionId, status, error: error.message });
    return { ok: false, status, error: error.message };
  }
}
