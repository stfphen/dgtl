// Connected accounts — what a creator can agree to.
//
// A capability is named for what the platform may do, not for a network's
// permission. Each provider maps capabilities to its own scopes
// (providers/*.js), and a consent row stores the capability keys the creator
// ticked. This phase is read-only: nothing here posts, messages or advertises.

export const CAPABILITIES = Object.freeze({
  "content.read": "See the account's public profile (name, handle, bio) and posts: links, captions and dates.",
  "insights.read": "See the account's numbers, such as followers, views, likes, comments and shares.",
  "insights.share": "Show those numbers to a brand in a report."
});

export const CAPABILITY_KEYS = Object.freeze(Object.keys(CAPABILITIES));

// Sharing is a use of numbers the platform has read, so it needs the read too.
const REQUIRES = Object.freeze({ "insights.share": "insights.read" });

/** Clean, ordered, unique capability keys. Throws on an unknown key or a grant without its prerequisite. */
export function normalizeGrants(grants) {
  const asked = new Set((Array.isArray(grants) ? grants : []).map((key) => String(key || "").trim()).filter(Boolean));
  for (const key of asked) {
    if (!CAPABILITY_KEYS.includes(key)) throw new Error(`Unknown capability "${key}".`);
    if (REQUIRES[key] && !asked.has(REQUIRES[key])) throw new Error(`"${key}" needs "${REQUIRES[key]}" as well.`);
  }
  return CAPABILITY_KEYS.filter((key) => asked.has(key));
}

export function grantsAllow(grants, capability) {
  return Array.isArray(grants) && grants.includes(capability);
}
