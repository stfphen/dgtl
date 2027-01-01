// Connected accounts — the connect flow's plumbing.
//
// Secret links (random token, only its hash stored), the signed cookie that
// carries one sign-in from "start" to "callback", and which providers a
// deployment offers.

import crypto from "node:crypto";
import { signTx, verifyTx } from "../oauth/state.js";
import { providerAvailable } from "./providers/index.js";

export const CONNECT_TX_COOKIE = "dgtl_connect_tx";
export const CONNECT_TX_PATH = "/api/connect";
export const INVITE_DAYS_DEFAULT = 7;
export const INVITE_DAYS_MAX = 30;

const TOKEN = /^[A-Za-z0-9_-]{43}$/;   // 32 random bytes, base64url

export function newLinkToken() {
  return crypto.randomBytes(32).toString("base64url");
}

export function isLinkToken(value) {
  return TOKEN.test(String(value || ""));
}

/** What the database stores in place of a link's token. */
export function hashLinkToken(token) {
  return crypto.createHash("sha256").update(`dgtl-connect:v1:${token}`, "utf8").digest("hex");
}

/**
 * Which providers this deployment offers a creator. The mock is a fake
 * network: on in development and tests, and in production only when
 * CONNECTIONS_MOCK_PROVIDER=true says so (a demo or staging box).
 */
export function providerOffered(key, env = process.env) {
  if (!providerAvailable(key)) return false;
  if (key !== "mock") return true;
  const flag = String(env.CONNECTIONS_MOCK_PROVIDER || "").trim().toLowerCase();
  if (flag === "true") return true;
  if (flag === "false") return false;
  return env.NODE_ENV !== "production";
}

/** The secret that signs the sign-in cookie. Null when it is not configured. */
export function connectStateSecret(env = process.env) {
  const secret = String(env.OAUTH_STATE_SECRET || "");
  return secret.length >= 32 ? secret : null;
}

export function signConnectTx(payload, secret, now) {
  return signTx(payload, secret, now);
}

export function verifyConnectTx(value, secret, now) {
  return verifyTx(value, secret, now);
}

/** Where links that leave the app point: the deployment's public address, else the request's own. */
export function publicBase(requestUrl, env = process.env) {
  for (const value of [env.CONNECT_PUBLIC_BASE_URL, env.PUBLIC_APP_URL]) {
    try {
      if (String(value || "").trim()) return new URL(String(value).trim()).origin;
    } catch {
      // fall through to the next candidate
    }
  }
  return new URL(requestUrl).origin;
}

export const inviteUrl = (base, token) => `${base}/connect/${token}`;
export const manageUrl = (base, token) => `${base}/connect/manage/${token}`;
