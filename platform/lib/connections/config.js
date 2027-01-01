// Connected accounts — is creator sign-in on, and where does a network send people back?

import { vaultConfigured } from "./vault.js";
import { sessionConfigured } from "./session.js";
import { connectionsDatabaseAvailable } from "./store.js";
import { signInProviders } from "./providers/index.js";

/**
 * What is and is not set up. The join page shows a creator nothing but
 * "not open yet" when `ready` is false; staff see `missing` on their page.
 */
export function connectionsStatus(env = process.env) {
  const missing = [];
  if (!connectionsDatabaseAvailable()) missing.push("DATABASE_URL");
  if (!vaultConfigured(env)) missing.push("CONNECTION_TOKEN_KEYS");
  if (!sessionConfigured(env)) missing.push("CREATOR_SESSION_SECRET");
  const providers = signInProviders(env);
  if (!providers.length) missing.push("a network (TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET)");
  return { ready: !missing.length, missing, providers };
}

/**
 * The callback address for a provider. A network only sends people back to an
 * address registered with it, so this comes from configuration
 * (CONNECTIONS_PUBLIC_URL, else PUBLIC_APP_URL), never from the request's Host
 * header. In development the request's own origin is used when it is local.
 */
export function callbackUrl(provider, requestUrl, env = process.env) {
  const configured = String(env.CONNECTIONS_PUBLIC_URL || env.PUBLIC_APP_URL || "").trim();
  let origin = "";
  try {
    origin = configured ? new URL(configured).origin : "";
  } catch {
    origin = "";
  }
  const asked = new URL(requestUrl);
  if (env.NODE_ENV !== "production" && ["localhost", "127.0.0.1"].includes(asked.hostname)) origin = asked.origin;
  if (!origin) throw new Error("Set CONNECTIONS_PUBLIC_URL to the address creators sign in at.");
  return `${origin}/api/connect/${provider}/callback`;
}
