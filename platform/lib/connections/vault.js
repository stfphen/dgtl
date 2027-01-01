// Connected accounts — the token vault.
//
// A creator's sign-in returns an access token. That token is the creator's
// account in our hands, so it is never stored as it arrives. It is sealed with
// AES-256-GCM under a key that lives only in the environment:
//
//   sealed = "v1.<keyId>.<iv>.<ciphertext>.<tag>"        (base64url parts)
//
// Consequences:
//   - A database dump alone yields no usable token. An attacker needs the dump
//     plus CONNECTION_TOKEN_KEYS.
//   - The seal is bound to its row and its purpose (connection id + provider +
//     access or refresh, as GCM's additional data), so a sealed value copied
//     onto another row or into the other column does not open.
//   - Rotation is adding a key, making it active, and re-sealing: old rows keep
//     opening under their own key id until they are re-sealed (needsReseal).
//
// Nothing here logs, and no error carries a token or a key.

import crypto from "node:crypto";

const VERSION = "v1";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_ID = /^[a-z0-9_-]{1,16}$/i;
// A network's token is a few hundred characters. Anything far past that is a mistake.
const MAX_TOKEN_CHARS = 8192;

export class VaultError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "VaultError";
    this.code = code;
  }
}

/** "<keyId>:<base64 of 32 bytes>", comma separated. Returns Map(keyId -> Buffer). */
export function parseTokenKeys(raw) {
  const keys = new Map();
  for (const entry of String(raw || "").split(",").map((part) => part.trim()).filter(Boolean)) {
    const sep = entry.indexOf(":");
    if (sep <= 0) throw new VaultError("bad_keys", "CONNECTION_TOKEN_KEYS entries must look like <keyId>:<base64>.");
    const keyId = entry.slice(0, sep).trim();
    const key = Buffer.from(entry.slice(sep + 1).trim(), "base64");
    if (!KEY_ID.test(keyId)) throw new VaultError("bad_keys", `Invalid token key id "${keyId}".`);
    if (key.length !== KEY_BYTES) throw new VaultError("bad_keys", `Token key "${keyId}" must be exactly ${KEY_BYTES} bytes (openssl rand -base64 32).`);
    if (keys.has(keyId)) throw new VaultError("bad_keys", `Duplicate token key id "${keyId}".`);
    keys.set(keyId, key);
  }
  return keys;
}

/** The vault as configured: { keys, activeKeyId }. Throws when it is not set up. */
export function vaultConfig(env = process.env) {
  const keys = parseTokenKeys(env.CONNECTION_TOKEN_KEYS);
  if (!keys.size) throw new VaultError("not_configured", "Connected accounts need CONNECTION_TOKEN_KEYS to store a token.");
  const activeKeyId = String(env.CONNECTION_TOKEN_ACTIVE_KEY || "").trim() || (keys.size === 1 ? [...keys.keys()][0] : "");
  if (!activeKeyId) throw new VaultError("not_configured", "Set CONNECTION_TOKEN_ACTIVE_KEY: more than one token key is configured.");
  if (!keys.has(activeKeyId)) throw new VaultError("not_configured", `CONNECTION_TOKEN_ACTIVE_KEY "${activeKeyId}" is not in CONNECTION_TOKEN_KEYS.`);
  return { keys, activeKeyId };
}

export function vaultConfigured(env = process.env) {
  try {
    vaultConfig(env);
    return true;
  } catch {
    return false;
  }
}

const PURPOSES = ["access", "refresh"];

function bindingFor({ connectionId, provider, purpose = "access" }) {
  if (!connectionId || !provider) throw new VaultError("bad_binding", "A sealed token is bound to a connection id and a provider.");
  if (!PURPOSES.includes(purpose)) throw new VaultError("bad_binding", "A sealed token is an access token or a refresh token.");
  // "access" keeps the first binding, so nothing sealed before refresh tokens existed changes.
  const suffix = purpose === "access" ? "" : `:${purpose}`;
  return Buffer.from(`dgtl-connection:${VERSION}:${provider}:${connectionId}${suffix}`, "utf8");
}

/** Seal a token for one connection row. Returns { sealed, keyId }. */
export function sealToken({ token, connectionId, provider, purpose, keys, activeKeyId }) {
  const text = String(token ?? "");
  if (!text.trim()) throw new VaultError("empty_token", "There is no token to store.");
  if (text.length > MAX_TOKEN_CHARS) throw new VaultError("token_too_long", "That token is longer than any network issues.");
  const key = keys?.get?.(activeKeyId);
  if (!key) throw new VaultError("unknown_key", `No token key configured for "${activeKeyId}".`);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(bindingFor({ connectionId, provider, purpose }));
  const ciphertext = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  const parts = [iv, ciphertext, cipher.getAuthTag()].map((part) => part.toString("base64url"));
  return { sealed: [VERSION, activeKeyId, ...parts].join("."), keyId: activeKeyId };
}

function splitSealed(sealed) {
  const parts = String(sealed || "").split(".");
  if (parts.length !== 5 || parts[0] !== VERSION || !KEY_ID.test(parts[1])) throw new VaultError("bad_seal", "The stored token is not in a format this vault reads.");
  const [, keyId, iv, ciphertext, tag] = parts;
  return { keyId, iv: Buffer.from(iv, "base64url"), ciphertext: Buffer.from(ciphertext, "base64url"), tag: Buffer.from(tag, "base64url") };
}

/** Open a sealed token for the row it was sealed for. Throws VaultError otherwise. */
export function openToken({ sealed, connectionId, provider, purpose, keys }) {
  const { keyId, iv, ciphertext, tag } = splitSealed(sealed);
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw new VaultError("bad_seal", "The stored token is not in a format this vault reads.");
  const key = keys?.get?.(keyId);
  if (!key) throw new VaultError("unknown_key", `The stored token was sealed with key "${keyId}", which is not configured.`);
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(bindingFor({ connectionId, provider, purpose }));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    // Wrong key bytes, a changed value, or a value moved from another row: all the same answer.
    throw new VaultError("seal_broken", "The stored token could not be opened.");
  }
}

/** The key a sealed value was sealed under, without opening it. */
export function sealedKeyId(sealed) {
  return splitSealed(sealed).keyId;
}

export function needsReseal(sealed, activeKeyId) {
  return sealedKeyId(sealed) !== activeKeyId;
}
