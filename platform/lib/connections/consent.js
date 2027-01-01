// Connected accounts — the words a creator agrees to.
//
// The consent page shows these lines and the store keeps a SHA-256 of the
// statement built from them, so what was agreed to can be shown again exactly.
// Change any wording here and bump CONSENT_VERSION: an old consent then still
// names the version it was given under.

import { CAPABILITIES, normalizeGrants } from "./capabilities.js";

export const CONSENT_VERSION = "2027-01";

// What this phase never does, said to the creator in plain words.
export const CONSENT_LIMITS = Object.freeze([
  "Post, edit or delete anything on your account.",
  "Read or send your messages.",
  "Run ads from your account.",
  "Keep copies of your photos or videos."
]);

export const CONSENT_RIGHTS = "You can disconnect at any time with the link you are given after connecting. Disconnecting deletes what was read from your account.";

/** { version, allowed: [{ key, line }], limits, rights, statement } for a set of capability keys. */
export function consentFor({ tenantName, providerName, grants }) {
  const keys = normalizeGrants(grants);
  if (!keys.length) throw new Error("A consent needs at least one capability.");
  const who = String(tenantName || "").trim() || "This company";
  const where = String(providerName || "").trim() || "your account";
  const allowed = keys.map((key) => ({ key, line: CAPABILITIES[key] }));
  const statement = [
    `Consent ${CONSENT_VERSION}. ${who} and ${where}.`,
    "Allowed:",
    ...allowed.map((item) => `- ${item.line}`),
    "Not allowed:",
    ...CONSENT_LIMITS.map((line) => `- ${line}`),
    CONSENT_RIGHTS
  ].join("\n");
  return { version: CONSENT_VERSION, who, where, allowed, limits: CONSENT_LIMITS, rights: CONSENT_RIGHTS, statement };
}
