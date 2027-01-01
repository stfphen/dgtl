// Connected accounts — the creator's session and the sign-in transaction.
//
// A creator is not a staff user: signing in with a network gives them one
// thing, their own page (/creator). So their session is its own cookie, it
// names a creator and never a user, and no staff guard reads it. It is a
// signed value (HMAC-SHA256), not a database row: the page loads the creator
// on every request, so an archived creator or a wrong team is simply signed out.
//
// The sign-in transaction is the same idea for the ten minutes between "start"
// and "callback": state, tenant, what was ticked, and where to go back to.

import crypto from "node:crypto";

export const CREATOR_COOKIE = "dgtl_creator";
export const CONNECT_TX_COOKIE = "dgtl_connect_tx";
export const CREATOR_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const CONNECT_TX_TTL_MS = 10 * 60 * 1000;

function key(secret, purpose) {
  const raw = Buffer.from(String(secret || ""), "utf8");
  if (raw.length < 32) throw new Error("CREATOR_SESSION_SECRET (or OAUTH_STATE_SECRET) must be at least 32 characters.");
  // One configured secret, a separate key per purpose: a transaction value can never pass as a session.
  return crypto.createHmac("sha256", raw).update(`dgtl-creator:${purpose}`).digest();
}

function sign(payload, secret, purpose, ttlMs, now) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: now + ttlMs })).toString("base64url");
  return `${body}.${crypto.createHmac("sha256", key(secret, purpose)).update(body).digest("base64url")}`;
}

function verify(value, secret, purpose, now) {
  const [body, signature, extra] = String(value || "").split(".");
  if (!body || !signature || extra !== undefined) return null;
  const expected = Buffer.from(crypto.createHmac("sha256", key(secret, purpose)).update(body).digest("base64url"));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return payload && typeof payload.exp === "number" && payload.exp > now ? payload : null;
  } catch {
    return null;
  }
}

export function sessionSecret(env = process.env) {
  return String(env.CREATOR_SESSION_SECRET || env.OAUTH_STATE_SECRET || "");
}

export function sessionConfigured(env = process.env) {
  return Buffer.byteLength(sessionSecret(env), "utf8") >= 32;
}

export const signCreatorSession = ({ creatorId, teamId, tenantSlug }, secret, now = Date.now()) =>
  sign({ creatorId, teamId, tenantSlug }, secret, "session", CREATOR_SESSION_TTL_MS, now);
export const verifyCreatorSession = (value, secret, now = Date.now()) => {
  const payload = verify(value, secret, "session", now);
  return payload?.creatorId && payload?.teamId ? payload : null;
};

export const signConnectTx = (payload, secret, now = Date.now()) => sign(payload, secret, "connect", CONNECT_TX_TTL_MS, now);
export const verifyConnectTx = (value, secret, now = Date.now()) => verify(value, secret, "connect", now);

export function creatorCookie(value) {
  return {
    name: CREATOR_COOKIE,
    value,
    options: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: CREATOR_SESSION_TTL_MS / 1000 }
  };
}

/** One cookie's value out of a request's Cookie header, or "". */
export function cookieFrom(request, name) {
  const part = String(request?.headers?.get?.("cookie") || "").split(/;\s*/).find((item) => item.startsWith(`${name}=`));
  if (!part) return "";
  try {
    return decodeURIComponent(part.slice(name.length + 1));
  } catch {
    return "";
  }
}

/**
 * The signed-in creator's session payload, or null. A route passes its
 * request; a page passes nothing and the cookie comes from next/headers.
 */
export async function readCreatorSession(request) {
  if (!sessionConfigured()) return null;
  if (request) return verifyCreatorSession(cookieFrom(request, CREATOR_COOKIE), sessionSecret());
  const { cookies } = await import("next/headers");
  return verifyCreatorSession((await cookies()).get(CREATOR_COOKIE)?.value, sessionSecret());
}
