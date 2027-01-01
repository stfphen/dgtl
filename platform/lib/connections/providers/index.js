// Connected accounts — providers.
//
// A provider is one network behind one contract, so the store, the sync and
// the pages never name a network:
//
//   key, name
//   scopesFor(grants)                       -> the network's permission names for those capabilities
//   authorizeUrl({ state, redirectUri, grants }) -> where the creator signs in
//   exchangeCode({ code, redirectUri, grants })  -> { token, account: { id, username }, scopes, expiresAt }
//   fetchAccount({ token })                 -> { id, username, name }
//   fetchMedia({ token, limit })            -> [{ id, kind, caption, permalink, postedAt }]
//   fetchAccountInsights({ token })         -> metrics (lib/connections/metrics.js names)
//   fetchMediaInsights({ token, mediaIds }) -> { [mediaId]: metrics }
//
// A provider throws ProviderError and nothing else, and never puts a token in
// a message. Read-only in this phase: the contract has no call that writes.
//
// Only the mock is registered today. The migration already accepts
// 'instagram' so the real provider can land without a schema change.

import { ProviderError } from "./errors.js";
import { mockProvider } from "./mock.js";

export { ProviderError };

const PROVIDERS = new Map([[mockProvider.key, mockProvider]]);

export const PROVIDER_KEYS = Object.freeze(["mock", "instagram"]);

export function providerAvailable(key) {
  return PROVIDERS.has(key);
}

export function getProvider(key) {
  const provider = PROVIDERS.get(key);
  if (!provider) throw new ProviderError("unavailable", `The "${key}" provider is not available in this build.`);
  return provider;
}
