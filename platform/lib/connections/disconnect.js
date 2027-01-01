// Connected accounts — disconnecting one account, for a creator or for staff.
//
// The network is told to end the sign-in first, while there is still a token
// to do it with. An access token lasts hours, so it is refreshed if needed:
// an expired one would be refused and the network would go on listing this app
// as connected. Then everything here is deleted whether or not the network
// answered: a creator's own data never waits on a network.

import { getProvider } from "./providers/index.js";
import { getConnection, revokeConnection, withConnectionToken } from "./store.js";
import { vaultConfig } from "./vault.js";

/** Returns revokeConnection()'s result plus `networkTold`: whether the network confirmed. */
export async function disconnectAccount({ teamId, connectionId, reason, revokedBy = null }, deps = {}) {
  const { vault = null, provider: override, ...providerDeps } = deps;
  const connection = await getConnection({ teamId, connectionId });
  let networkTold = false;
  if (connection?.hasToken) {
    try {
      const provider = override || getProvider(connection.provider);
      if (provider.revoke) {
        await withConnectionToken({ teamId, connectionId }, vault || vaultConfig(), (token) => provider.revoke({ token }, providerDeps), {
          refresh: provider.refresh ? ({ refreshToken }) => provider.refresh({ refreshToken }, providerDeps) : null
        });
        networkTold = true;
      }
    } catch {
      networkTold = false;
    }
  }
  return { ...await revokeConnection({ teamId, connectionId, reason, revokedBy }), networkTold };
}
