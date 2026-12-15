// Culture Engine — following people and searches, not just publications.
//
// Every platform here has a public feed a pull can read like any other RSS
// source: no login, no scraping, no key.
//
//   bluesky   https://bsky.app/profile/<handle>/rss
//   mastodon  https://<instance>/@<user>.rss
//   substack  https://<name>.substack.com/feed (or a custom domain's /feed)
//   medium    https://medium.com/feed/@<user>
//   youtube   https://www.youtube.com/feeds/videos.xml?channel_id=UC… (an @handle is resolved once)
//   news      Google News search: every story that names a person or a phrase
//   instagram a Business or Creator account through Meta's Business Discovery
//             API, once the user has set up their own Meta app (lib/instagram.js)
//
// TikTok, X, Threads, Facebook and LinkedIn have no public feed. Reading them
// means a login or a scraper, which their terms forbid. They are refused with
// the reason, not half-supported. So is a personal Instagram account: Meta
// serves professional accounts only.

import { CultureError } from "./store.js";
import { fetchText, parseFeed } from "./sources.js";
import { fetchInstagram, instagramUsername, profileUrl } from "./instagram.js";

export const SOCIAL_PLATFORMS = Object.freeze({
  bluesky: { label: "Bluesky", example: "name.bsky.social" },
  mastodon: { label: "Mastodon", example: "@name@mastodon.social" },
  substack: { label: "Substack or newsletter", example: "name.substack.com" },
  medium: { label: "Medium", example: "@name" },
  youtube: { label: "YouTube", example: "@handle" },
  instagram: { label: "Instagram", example: "@name (Business or Creator accounts)" },
  news: { label: "News mentions", example: "the person's name" }
});

export const UNSUPPORTED_PLATFORMS = Object.freeze({
  tiktok: "TikTok has no public feed. Reading it needs TikTok's research API or a paid scraper.",
  x: "X has no public feed. Reading it needs a paid X API plan.",
  twitter: "X has no public feed. Reading it needs a paid X API plan.",
  threads: "Threads has no public feed yet.",
  facebook: "Facebook has no public feed for people or pages.",
  linkedin: "LinkedIn has no public feed."
});

const FEED_ACCEPT = "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5";
const bad = (message, field = "handle") => new CultureError("invalid_handle", message, 400, field);

/** Google News search feed for an exact name or a phrase. */
export function newsSearchUrl(query, { region = "US", language = "en" } = {}) {
  const q = String(query || "").trim();
  if (q.length < 3) throw bad("A search needs at least three letters.", "query");
  // A name or a phrase is searched as a phrase; a query that already uses
  // operators (OR, quotes, site:) is passed as written.
  const phrase = /["]|\bOR\b|\bsite:/.test(q) ? q : `"${q}"`;
  return `https://news.google.com/rss/search?q=${encodeURIComponent(phrase)}&hl=${language}-${region}&gl=${region}&ceid=${region}:${language}`;
}

/**
 * The feed URL for one account, from what a person would type: a handle, an
 * @handle, or the profile's link. YouTube returns null here (resolveFeed looks
 * its channel up).
 */
export function feedUrlFor(platform, raw) {
  const value = String(raw || "").trim();
  if (!value) throw bad(`Give the ${SOCIAL_PLATFORMS[platform]?.label || platform} account.`);
  if (UNSUPPORTED_PLATFORMS[platform]) throw bad(UNSUPPORTED_PLATFORMS[platform], "platform");
  let url = null;
  try {
    url = /^https?:\/\//i.test(value) ? new URL(value) : null;
  } catch {
    throw bad("That link does not parse.");
  }
  const host = url?.hostname.replace(/^www\./, "").toLowerCase();
  for (const [name, reason] of Object.entries(UNSUPPORTED_PLATFORMS)) {
    if (host && (host === `${name}.com` || host.endsWith(`.${name}.com`) || (name === "x" && host === "x.com"))) throw bad(reason, "platform");
  }
  switch (platform) {
    case "bluesky": {
      const handle = url ? url.pathname.match(/\/profile\/([^/]+)/)?.[1] : value.replace(/^@/, "");
      if (!handle || !/^[a-z0-9.-]+\.[a-z]{2,}$|^did:plc:[a-z0-9]+$/i.test(handle)) throw bad("A Bluesky handle looks like name.bsky.social.");
      return `https://bsky.app/profile/${handle.toLowerCase()}/rss`;
    }
    case "mastodon": {
      if (url) {
        const user = url.pathname.match(/^\/@([\w.]+)/)?.[1];
        if (!user) throw bad("A Mastodon profile link looks like https://mastodon.social/@name.");
        return `https://${url.hostname}/@${user}.rss`;
      }
      const m = value.match(/^@?([\w.]+)@([a-z0-9.-]+\.[a-z]{2,})$/i);
      if (!m) throw bad("A Mastodon account looks like @name@mastodon.social.");
      return `https://${m[2].toLowerCase()}/@${m[1]}.rss`;
    }
    case "substack": {
      if (url) return `${url.origin}/feed`;
      const name = value.replace(/^@/, "").replace(/\.substack\.com$/i, "");
      if (/^[a-z0-9-]+$/i.test(name)) return `https://${name.toLowerCase()}.substack.com/feed`;
      if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(name)) return `https://${name.toLowerCase()}/feed`;
      throw bad("A newsletter is its Substack name (name.substack.com) or its own domain.");
    }
    case "medium": {
      const user = url ? url.pathname.match(/^\/@([\w.-]+)/)?.[1] || url.hostname.match(/^([\w-]+)\.medium\.com$/)?.[1] : value.replace(/^@/, "");
      if (!user || !/^[\w.-]+$/.test(user)) throw bad("A Medium account looks like @name.");
      return `https://medium.com/feed/@${user}`;
    }
    case "youtube": {
      if (url) {
        const channel = url.pathname.match(/^\/channel\/(UC[\w-]{22})/)?.[1];
        if (channel) return `https://www.youtube.com/feeds/videos.xml?channel_id=${channel}`;
        if (!/^\/@[\w.-]+/.test(url.pathname)) throw bad("A YouTube channel is its @handle or its /channel/UC… link.");
      } else if (!/^@?[\w.-]{3,}$/.test(value)) {
        throw bad("A YouTube channel is its @handle or its /channel/UC… link.");
      }
      return null;
    }
    case "news":
      return newsSearchUrl(value);
    case "instagram":
      return profileUrl(instagramUsername(value));
    default:
      throw bad(`Platform must be one of ${Object.keys(SOCIAL_PLATFORMS).join(", ")}.`, "platform");
  }
}

function youtubeHandle(raw) {
  const value = String(raw).trim();
  const fromUrl = /^https?:\/\//i.test(value) ? new URL(value).pathname.match(/^\/@([\w.-]+)/)?.[1] : null;
  return fromUrl || value.replace(/^@/, "");
}

/**
 * Check an account before it becomes a source: find its feed and read it once.
 * Returns { url, title, items } or throws a CultureError saying what failed.
 */
export async function resolveFeed(platform, raw, deps = {}) {
  let url = feedUrlFor(platform, raw);
  let title = "";
  if (platform === "instagram") {
    const { profile, drafts } = await fetchInstagram(raw, { limit: 12, ...deps });
    return { url, title: profile.name || `@${profile.username}`, items: drafts.length, profile };
  }
  if (!url) {
    const handle = youtubeHandle(raw);
    let html;
    try {
      // A channel page runs about 3 MB; it is read once, only for its canonical link.
      html = await fetchText(`https://www.youtube.com/@${encodeURIComponent(handle)}`, { accept: "text/html", maxBytes: 8_000_000, ...deps });
    } catch (error) {
      throw new CultureError("handle_not_found", `No YouTube channel @${handle} (${error.message}).`, 404, "handle");
    }
    const channel = /<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/.exec(html)?.[1] || /"externalId":"(UC[\w-]{22})"/.exec(html)?.[1];
    if (!channel) throw new CultureError("handle_not_found", `Could not find the channel behind @${handle}.`, 404, "handle");
    url = `https://www.youtube.com/feeds/videos.xml?channel_id=${channel}`;
    title = /<meta property="og:title" content="([^"]*)"/.exec(html)?.[1] || "";
  }
  let items;
  try {
    items = parseFeed(await fetchText(url, { accept: FEED_ACCEPT, ...deps }), { limit: 50 });
  } catch (error) {
    const who = SOCIAL_PLATFORMS[platform]?.label || platform;
    throw new CultureError("handle_not_found", `${who}: ${String(raw).trim()} has no readable feed (${error.message}).`, 404, "handle");
  }
  return { url, title, items: items.length };
}

/** The words that say a story is about this person: the name, its surname when distinctive, and any aliases. */
export function personNames(person, aliases = []) {
  const name = String(person || "").trim();
  const out = new Set([name, ...aliases.map((a) => String(a).trim().replace(/^@/, ""))].filter((n) => n.length >= 3));
  const parts = name.split(/\s+/);
  // "Takashi Murakami" also counts as "Murakami"; a short or common surname does not.
  if (parts.length > 1 && parts.at(-1).length >= 6) out.add(parts.at(-1));
  return [...out];
}

/** A post on a social platform (not an article): its media is the poster's, never ours to repost. */
export function isSocialPost(url) {
  try {
    const { hostname, pathname } = new URL(url);
    const host = hostname.replace(/^www\./, "");
    if (host === "bsky.app" && /^\/profile\/[^/]+\/post\//.test(pathname)) return true;
    if (host === "youtube.com" || host === "youtu.be") return true;
    if (host === "instagram.com" && /^\/(?:p|reel|reels|tv)\//.test(pathname)) return true;
    return /^\/@[\w.]+\/\d{6,}$/.test(pathname); // Mastodon: /@user/123456789
  } catch {
    return false;
  }
}
