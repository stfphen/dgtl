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
 * The one origin creators sign in at (CONNECTIONS_PUBLIC_URL, else
 * PUBLIC_APP_URL), or "". Never taken from a request's Host header.
 */
export function publicOrigin(env = process.env) {
  try {
    return new URL(String(env.CONNECTIONS_PUBLIC_URL || env.PUBLIC_APP_URL || "").trim()).origin;
  } catch {
    return "";
  }
}

/**
 * The callback address for a provider. A network only sends people back to an
 * address registered with it. In development the request's own origin is used
 * when it is local.
 */
export function callbackUrl(provider, requestUrl, env = process.env) {
  let origin = publicOrigin(env);
  const asked = new URL(requestUrl);
  if (env.NODE_ENV !== "production" && ["localhost", "127.0.0.1"].includes(asked.hostname)) origin = asked.origin;
  if (!origin) throw new Error("Set CONNECTIONS_PUBLIC_URL to the address creators sign in at.");
  return `${origin}/api/connect/${provider}/callback`;
}

/**
 * The app answers on several hosts, but the sign-in cookie belongs to the host
 * it was set on and the network always returns to publicOrigin(). So sign-in
 * has to start there: this is where to send a join page opened on any other
 * host, or null when it is already in the right place. Off outside production.
 */
export function canonicalJoinUrl(host, path, env = process.env) {
  const origin = publicOrigin(env);
  if (env.NODE_ENV !== "production" || !origin) return null;
  return new URL(origin).host === String(host || "").toLowerCase() ? null : `${origin}${path}`;
}

/** A join link staff can copy: absolute in production, relative in development. */
export function joinLink(slug, env = process.env) {
  const path = `/join/${encodeURIComponent(slug)}`;
  return env.NODE_ENV === "production" ? `${publicOrigin(env)}${path}` : path;
}
