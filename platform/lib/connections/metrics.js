// Connected accounts — provider-neutral metric names.
//
// Every provider translates its own numbers into these before they are stored,
// so a page or a report never needs to know which network a row came from.
// cleanMetrics() is the gate: anything a provider returns that is not a known
// name holding a sane number is dropped, never stored.

export const ACCOUNT_METRICS = Object.freeze(["followers", "following", "posts", "reach", "views", "interactions", "likes", "comments", "shares", "saves", "reposts"]);
export const MEDIA_METRICS = Object.freeze(["reach", "views", "interactions", "likes", "comments", "shares", "saves", "reposts", "avgWatchMs", "durationMs"]);
export const AUDIENCE_BREAKDOWNS = Object.freeze(["age", "gender", "country", "city"]);
// Networks return only their top entries for a breakdown (Instagram: 45).
const MAX_BREAKDOWN_ENTRIES = 45;
const MAX_LABEL_CHARS = 80;

const isCount = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0;

function cleanAudience(raw) {
  const out = {};
  for (const breakdown of AUDIENCE_BREAKDOWNS) {
    const rows = raw?.[breakdown];
    if (!rows || typeof rows !== "object" || Array.isArray(rows)) continue;
    const kept = Object.entries(rows)
      .filter(([label, value]) => label && label.length <= MAX_LABEL_CHARS && isCount(value))
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_BREAKDOWN_ENTRIES);
    if (kept.length) out[breakdown] = Object.fromEntries(kept);
  }
  return out;
}

/** Keep the known numbers of an "account" or "media" metrics object. */
export function cleanMetrics(subject, raw) {
  const names = subject === "account" ? ACCOUNT_METRICS : MEDIA_METRICS;
  const out = {};
  for (const name of names) {
    if (isCount(raw?.[name])) out[name] = Math.round(raw[name]);
  }
  if (subject === "account") {
    const audience = cleanAudience(raw?.audience);
    if (Object.keys(audience).length) out.audience = audience;
  }
  return out;
}
