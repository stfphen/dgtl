// Connected accounts — the words a creator agrees to.
//
// The join page shows exactly this text, and a consent row stores its version
// and the SHA-256 of what consentStatement() returns for the boxes that were
// ticked. Change a word here and bump CONSENT_VERSION: an old row then still
// points at the words its creator actually saw (kept in git history).
//
// Plain language on purpose, and it names what is NOT done: this phase reads,
// and never posts, messages or advertises.

import { CAPABILITIES, normalizeGrants } from "./capabilities.js";

export const CONSENT_VERSION = "2027-01-01.3";

export const CONSENT_INTRO = "You are connecting your account so {brand} can see your public profile, your public posts and your numbers.";
export const CONSENT_LIMITS = [
  "We read. We never post, message, comment or run ads from your account.",
  "We keep links, captions and numbers. We never keep copies of your videos or photos.",
  "You can disconnect at any time. Your profile, posts and numbers are then deleted. We keep your name and the record of what you agreed to."
];

// The base a sign-in always includes, and the one optional extra.
export const BASE_GRANTS = Object.freeze(["content.read", "insights.read"]);
export const OPTIONAL_GRANTS = Object.freeze(["insights.share"]);

/** The grants for a sign-in: the base, plus the optional ones that were ticked. */
export function grantsFor({ share = false } = {}) {
  return normalizeGrants([...BASE_GRANTS, ...(share ? OPTIONAL_GRANTS : [])]);
}

/** The full text a creator agreed to, for these grants and this brand. */
export function consentStatement({ brand, grants }) {
  const lines = [
    CONSENT_INTRO.replace("{brand}", String(brand || "this team")),
    ...normalizeGrants(grants).map((key) => `Agreed: ${CAPABILITIES[key]}`),
    ...CONSENT_LIMITS
  ];
  return lines.join("\n");
}
