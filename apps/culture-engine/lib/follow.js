// Culture Engine — follow a person or a search (the Sources tab, the MCP).
//
// A person becomes one source per public feed they have (lib/social.js), each
// tagged with who it follows, so the advisor reads their posts as theirs and a
// news search for them as about them. Every feed is read once before it is
// saved: a handle that has no feed is reported, never saved broken.

import { CultureError, createSource } from "./store.js";
import { SOCIAL_PLATFORMS, UNSUPPORTED_PLATFORMS, resolveFeed } from "./social.js";

const today = () => new Date().toISOString().slice(0, 10);

/**
 * input: { person, aliases?, accounts: { bluesky?, mastodon?, substack?, medium?, youtube?, instagram?… }, mentions? }
 *    or: { search }
 * Returns { added: [source], errors: [{ platform, error }] }.
 */
export async function followSources({ teamId, tenantId, input = {}, deps = {} }) {
  const added = [];
  const errors = [];
  const save = async (platform, label, raw, tracks, name) => {
    try {
      const feed = await resolveFeed(platform, raw, deps);
      const reach = feed.profile?.followers != null ? ` (${feed.profile.followers.toLocaleString("en-US")} followers)` : "";
      const note = `Follows ${tracks.person || `"${tracks.query}"`} on ${label}${reach}. Checked ${today()}: ${feed.items} ${platform === "news" ? "results" : "posts"} in the feed.`;
      added.push(await createSource({
        teamId,
        tenantId,
        input: {
          name,
          source_type: platform === "instagram" ? "instagram" : "rss",
          url: feed.url,
          platform,
          tracks,
          notes: note,
          priority_score: 6,
          reliability_score: platform === "news" ? 5 : 6,
          // A post's media is its owner's: commentary and a link only.
          ...(platform === "instagram" ? { rights_risk_level: "medium", default_attribution: `@${feed.profile.username} on Instagram` } : {})
        }
      }));
    } catch (error) {
      errors.push({ platform, error: error.message });
    }
  };

  const search = String(input.search || "").trim();
  if (search) {
    await save("news", "Google News", search, { kind: "search", query: search }, `News: ${search}`.slice(0, 120));
    return { added, errors };
  }

  const person = String(input.person || "").trim().slice(0, 80);
  if (person.length < 2) throw new CultureError("invalid_person", "Give the person's name.", 400, "person");
  const aliases = (Array.isArray(input.aliases) ? input.aliases : String(input.aliases || "").split(","))
    .map((a) => String(a).trim())
    .filter(Boolean)
    .slice(0, 8);
  const accounts = input.accounts && typeof input.accounts === "object" ? input.accounts : {};
  for (const [platform, raw] of Object.entries(accounts)) {
    if (!String(raw || "").trim()) continue;
    const key = platform.toLowerCase();
    if (UNSUPPORTED_PLATFORMS[key]) {
      errors.push({ platform: key, error: UNSUPPORTED_PLATFORMS[key] });
      continue;
    }
    if (!SOCIAL_PLATFORMS[key] || key === "news") {
      errors.push({ platform: key, error: `${platform} is not a platform here. Use ${Object.keys(SOCIAL_PLATFORMS).filter((p) => p !== "news").join(", ")}.` });
      continue;
    }
    const label = SOCIAL_PLATFORMS[key].label.replace(" or newsletter", "");
    await save(key, label, raw, { kind: "account", person, ...(aliases.length ? { aliases } : {}) }, `${person} (${label})`.slice(0, 120));
  }
  if (input.mentions !== false) {
    await save("news", "Google News", person, { kind: "mentions", person, ...(aliases.length ? { aliases } : {}) }, `${person} (news)`.slice(0, 120));
  }
  if (!added.length && !errors.length) throw new CultureError("invalid_person", "Give at least one account, or leave news mentions on.", 400, "accounts");
  return { added, errors };
}
