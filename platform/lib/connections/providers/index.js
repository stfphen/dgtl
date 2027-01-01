// Connected accounts — providers.
//
// A provider is one network behind one contract, so the store, the sync and
// the pages never name a network:
//
//   key, name
//   configured(env)                                  -> can a creator sign in with it here?
//   scopesFor(grants)                                -> the network's permission names for those capabilities
//   authorizeUrl({ redirectUri, state, grants })     -> where to send the browser
//   exchangeCode({ code, redirectUri })              -> { tokens, accountId, scopes }
//   refresh({ refreshToken })                        -> tokens            (optional)
//   revoke({ token })                                -> end the sign-in   (optional)
//   fetchAccount({ token, scopes })                  -> { id, username, name, profile }
//   fetchAccountInsights({ token, scopes })          -> metrics (lib/connections/metrics.js names)
//   fetchMedia({ token, scopes, limit })             -> [{ id, kind, caption, permalink, postedAt, metrics? }]
//   fetchMediaInsights({ token, mediaIds })          -> { [mediaId]: metrics }   (optional)
//
// tokens = { token, expiresAt, refreshToken, refreshExpiresAt }.
// A provider throws ProviderError and nothing else, and never puts a token in
// a message. Read-only in this phase: the contract has no call that writes.
//
// The migration also accepts 'instagram', so that provider can land without a
// schema change.

import { ProviderError } from "./errors.js";
import { mockProvider } from "./mock.js";
import { tiktokProvider } from "./tiktok.js";

export { ProviderError };

const PROVIDERS = new Map([[tiktokProvider.key, tiktokProvider], [mockProvider.key, mockProvider]]);

export const PROVIDER_KEYS = Object.freeze(["tiktok", "instagram", "mock"]);

export function providerAvailable(key) {
  return PROVIDERS.has(key);
}

export function getProvider(key) {
  const provider = PROVIDERS.get(key);
  if (!provider) throw new ProviderError("unavailable", `The "${key}" provider is not available in this build.`);
  return provider;
}

/** The networks a creator can sign in with here, in the order the join page shows them. */
export function signInProviders(env = process.env) {
  return [...PROVIDERS.values()].filter((provider) => provider.configured(env)).map((provider) => ({ key: provider.key, name: provider.name }));
}
