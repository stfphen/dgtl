// Connected accounts: the token vault. A sealed token opens only with its key
// and only for the row it was sealed for, and no error carries a token or key.

import assert from "node:assert/strict";
import test from "node:test";
import { needsReseal, openToken, parseTokenKeys, sealedKeyId, sealToken, vaultConfig, vaultConfigured, VaultError } from "../lib/connections/vault.js";

const key = (byte) => Buffer.alloc(32, byte).toString("base64");
const keys = parseTokenKeys(`k1:${key(1)},k2:${key(2)}`);
const TOKEN = "EAAB-secret-access-token-0123456789";
const row = { connectionId: "cxn_a", provider: "instagram" };

test("a sealed token opens for its own row and says nothing of the token", () => {
  const { sealed, keyId } = sealToken({ token: TOKEN, ...row, keys, activeKeyId: "k1" });
  assert.equal(keyId, "k1");
  assert.match(sealed, /^v1\.k1\.[\w-]+\.[\w-]+\.[\w-]+$/);
  assert.ok(!sealed.includes(TOKEN) && !sealed.includes(Buffer.from(TOKEN).toString("base64url")), "the token is not readable in the sealed value");
  assert.equal(openToken({ sealed, ...row, keys }), TOKEN);
  assert.equal(sealedKeyId(sealed), "k1");
});

test("the same token seals differently every time", () => {
  const a = sealToken({ token: TOKEN, ...row, keys, activeKeyId: "k1" }).sealed;
  const b = sealToken({ token: TOKEN, ...row, keys, activeKeyId: "k1" }).sealed;
  assert.notEqual(a, b);
});

test("a sealed token does not open for another row, another provider, another key or after a change", () => {
  const { sealed } = sealToken({ token: TOKEN, ...row, keys, activeKeyId: "k1" });
  const broken = (input) => assert.throws(() => openToken(input), (error) => error instanceof VaultError && error.code === "seal_broken" && !error.message.includes(TOKEN));
  broken({ sealed, connectionId: "cxn_b", provider: "instagram", keys });
  broken({ sealed, connectionId: "cxn_a", provider: "mock", keys });
  broken({ sealed, ...row, keys: parseTokenKeys(`k1:${key(9)}`) });
  const parts = sealed.split(".");
  const flipped = Buffer.from(parts[3], "base64url");
  flipped[0] ^= 1;
  broken({ sealed: [...parts.slice(0, 3), flipped.toString("base64url"), parts[4]].join("."), ...row, keys });
  assert.throws(() => openToken({ sealed: sealed.replace("v1.k1.", "v1.k3."), ...row, keys }), (error) => error.code === "unknown_key");
  assert.throws(() => openToken({ sealed: "not-a-seal", ...row, keys }), (error) => error.code === "bad_seal");
  assert.throws(() => openToken({ sealed: TOKEN, ...row, keys }), (error) => error.code === "bad_seal" && !error.message.includes(TOKEN));
});

test("rotation: an old seal still opens, and says it wants re-sealing", () => {
  const { sealed } = sealToken({ token: TOKEN, ...row, keys, activeKeyId: "k1" });
  assert.equal(needsReseal(sealed, "k1"), false);
  assert.equal(needsReseal(sealed, "k2"), true);
  const again = sealToken({ token: openToken({ sealed, ...row, keys }), ...row, keys, activeKeyId: "k2" });
  assert.equal(again.keyId, "k2");
  assert.equal(openToken({ sealed: again.sealed, ...row, keys }), TOKEN);
});

test("nothing is sealed without a token, a row and a known key", () => {
  assert.throws(() => sealToken({ token: "  ", ...row, keys, activeKeyId: "k1" }), (error) => error.code === "empty_token");
  assert.throws(() => sealToken({ token: "x".repeat(9000), ...row, keys, activeKeyId: "k1" }), (error) => error.code === "token_too_long");
  assert.throws(() => sealToken({ token: TOKEN, ...row, keys, activeKeyId: "k9" }), (error) => error.code === "unknown_key");
  assert.throws(() => sealToken({ token: TOKEN, provider: "instagram", keys, activeKeyId: "k1" }), (error) => error.code === "bad_binding");
});

test("keys are exactly 32 bytes, uniquely named, and the active one must exist", () => {
  assert.equal(parseTokenKeys("").size, 0);
  assert.throws(() => parseTokenKeys("k1"), /look like/);
  assert.throws(() => parseTokenKeys(`k1:${Buffer.alloc(16).toString("base64")}`), /exactly 32 bytes/);
  assert.throws(() => parseTokenKeys(`k1:${Buffer.alloc(48).toString("base64")}`), /exactly 32 bytes/);
  assert.throws(() => parseTokenKeys(`k1:${key(1)},k1:${key(2)}`), /Duplicate/);
  assert.throws(() => parseTokenKeys(`bad id:${key(1)}`), /Invalid token key id/);

  assert.equal(vaultConfigured({}), false);
  assert.throws(() => vaultConfig({}), (error) => error.code === "not_configured");
  assert.equal(vaultConfig({ CONNECTION_TOKEN_KEYS: `k1:${key(1)}` }).activeKeyId, "k1", "one key is the active key");
  assert.throws(() => vaultConfig({ CONNECTION_TOKEN_KEYS: `k1:${key(1)},k2:${key(2)}` }), /CONNECTION_TOKEN_ACTIVE_KEY/);
  assert.throws(() => vaultConfig({ CONNECTION_TOKEN_KEYS: `k1:${key(1)}`, CONNECTION_TOKEN_ACTIVE_KEY: "k2" }), /not in CONNECTION_TOKEN_KEYS/);
  assert.equal(vaultConfig({ CONNECTION_TOKEN_KEYS: `k1:${key(1)},k2:${key(2)}`, CONNECTION_TOKEN_ACTIVE_KEY: "k2" }).activeKeyId, "k2");
  const message = (() => { try { parseTokenKeys(`k1:${Buffer.alloc(16, 7).toString("base64")}`); } catch (error) { return error.message; } })();
  assert.ok(!message.includes(Buffer.alloc(16, 7).toString("base64")), "a bad key is never echoed");
});
