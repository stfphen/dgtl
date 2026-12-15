// Culture Engine — ingestion adapters.
//
//   rss             RSS 2.0 / Atom (also podcast feeds and YouTube channel feeds:
//                   https://www.youtube.com/feeds/videos.xml?channel_id=...;
//                   Bluesky, Mastodon, Substack and Medium accounts and Google
//                   News searches, built by lib/social.js)
//   manual          one pasted public link (title / description / og:image);
//                   a link to a video is read by lib/video.js instead
//   instagram       a public Business or Creator account, read through Meta's
//                   Business Discovery API with the user's own token (lib/instagram.js)
//   social_tracker  never fetched: a note for accounts with no feed (TikTok, X,
//                   personal Instagram); their posts come in as manual links
//
// Every outbound request goes through the platform SSRF guard: feed URLs and
// pasted links are user input, and the fetch runs inside our network.

import { XMLParser } from "fast-xml-parser";
import { safeFetch } from "./vendor/ssrfGuard.js";
import { decodeEntities, excerpt, stripHtml } from "./normalize.js";

export const FETCHED_SOURCE_TYPES = ["rss", "instagram"];
export const SOURCE_TYPES = ["rss", "instagram", "manual", "social_tracker"];

const USER_AGENT = "DGTL-Culture-Engine/1.0 (+https://dgtlgroup.io)";
const MAX_BYTES = 3_000_000;
const TIMEOUT_MS = 15_000;

export class SourceFetchError extends Error {
  constructor(message) {
    super(message);
    this.name = "SourceFetchError";
  }
}

/** GET a public URL as text, size- and time-bounded, through the SSRF guard. */
export async function fetchText(url, { accept = "*/*", fetchImpl, lookup, maxBytes = MAX_BYTES } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await safeFetch(
      url,
      { headers: { "user-agent": USER_AGENT, accept }, signal: controller.signal },
      { fetchImpl, lookup }
    );
    if (!response.ok) throw new SourceFetchError(`${response.status} from ${new URL(url).hostname}`);
    const declared = Number(response.headers?.get?.("content-length") || 0);
    if (declared > maxBytes) throw new SourceFetchError("Response too large.");
    const text = await response.text();
    if (text.length > maxBytes) throw new SourceFetchError("Response too large.");
    return text;
  } catch (error) {
    if (error?.name === "AbortError") throw new SourceFetchError(`Timed out fetching ${url}`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  // Feeds embed HTML in CDATA; keep it as text and strip it ourselves.
  cdataPropName: false,
  processEntities: true,
  htmlEntities: true,
  // Entity expansion bombs: fast-xml-parser does not expand external or
  // recursive entities; cap the document size before parsing (MAX_BYTES).
  isArray: (name) => ["item", "entry", "link", "media:content", "media:thumbnail", "category"].includes(name)
});

const asArray = (value) => (value == null ? [] : Array.isArray(value) ? value : [value]);
const textOf = (node) => {
  if (node == null) return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (typeof node === "object") return String(node["#text"] ?? "");
  return "";
};

function atomLink(links) {
  const list = asArray(links);
  const alternate = list.find((l) => typeof l === "object" && (!l["@_rel"] || l["@_rel"] === "alternate") && l["@_href"]);
  if (alternate) return alternate["@_href"];
  const first = list.find((l) => typeof l === "object" && l["@_href"]) || list.find((l) => typeof l === "string");
  return typeof first === "string" ? first : first?.["@_href"] || "";
}

function imageFrom(entry) {
  const media = [...asArray(entry["media:content"]), ...asArray(entry["media:thumbnail"]), ...asArray(entry["media:group"]?.["media:thumbnail"])];
  const fromMedia = media.find((m) => m?.["@_url"] && (!m["@_medium"] || m["@_medium"] === "image"));
  if (fromMedia) return fromMedia["@_url"];
  const enclosure = asArray(entry.enclosure).find((e) => String(e?.["@_type"] || "").startsWith("image/"));
  if (enclosure) return enclosure["@_url"];
  const html = textOf(entry["content:encoded"]) || textOf(entry.description) || textOf(entry.content);
  const img = /<img[^>]+src=["']([^"']+)["']/i.exec(html);
  return img ? decodeEntities(img[1]) : null;
}

function isoDate(value) {
  if (!value) return null;
  const date = new Date(textOf(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

// A post with no title (Bluesky, Mastodon): Mastodon hides most of each link
// in spans and splits hashtags; put them back together before reading it.
function postText(html) {
  return String(html || "")
    .replace(/<span class="invisible">[^<]*<\/span>/gi, "")
    .replace(/<span class="ellipsis">([^<]*)<\/span>/gi, "$1…")
    .replace(/#<span>([^<]*)<\/span>/gi, "#$1")
    .replace(/<\/?(?:span|a)\b[^>]*>/gi, "")
    .replace(/\s*\[contains quote post or other embedded content\]/gi, "");
}

/** A headline for a post that has none: its first sentence, cut at a word. */
export function headlineFromPost(text, max = 110) {
  const clean = String(text || "").replace(/\s*\[contains quote post or other embedded content\]\s*/gi, " ").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const sentence = /^(.{20,}?[.!?])(?:\s|$)/.exec(clean)?.[1] || clean;
  if (sentence.length <= max) return sentence;
  const cut = sentence.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 40 ? cut.lastIndexOf(" ") : max).replace(/[\s,;:–—-]+$/, "")}…`;
}

/**
 * A Google News result: the headline carries " - Publisher" and the link is
 * Google's redirect. Name the publisher as the source, and drop the summary,
 * which is only the headline again.
 */
function newsResult(entry, draft) {
  const publisher = stripHtml(textOf(entry.source));
  if (!publisher) return draft;
  const suffix = ` - ${publisher}`;
  const title = draft.title.endsWith(suffix) ? draft.title.slice(0, -suffix.length).trim() : draft.title;
  return { ...draft, title, source_name: publisher, author_or_channel: publisher, raw_excerpt: "", raw_text: "" };
}

/** Parse an RSS 2.0 or Atom document into raw item drafts. */
export function parseFeed(xml, { limit = 25, fallbackAuthor = "" } = {}) {
  let doc;
  try {
    doc = parser.parse(String(xml || ""));
  } catch (error) {
    throw new SourceFetchError(`Not a readable feed: ${error.message}`);
  }
  const channel = doc?.rss?.channel || doc?.["rdf:RDF"]?.channel;
  const rssItems = asArray(doc?.rss?.channel?.item || doc?.["rdf:RDF"]?.item);
  const atomEntries = asArray(doc?.feed?.entry);
  if (!channel && !doc?.feed) throw new SourceFetchError("Not an RSS or Atom feed.");
  const feedTitle = stripHtml(textOf(channel?.title || doc?.feed?.title)) || fallbackAuthor;

  const drafts = [];
  for (const entry of rssItems) {
    const titled = stripHtml(textOf(entry.title));
    const rawBody = textOf(entry["content:encoded"]) || textOf(entry.description);
    const body = titled ? rawBody : postText(rawBody);
    const description = titled ? textOf(entry.description) : postText(textOf(entry.description));
    const draft = {
      original_url: textOf(asArray(entry.link)[0]) || textOf(entry.guid),
      title: titled || headlineFromPost(stripHtml(body)) || "(untitled)",
      author_or_channel: stripHtml(textOf(entry["dc:creator"]) || textOf(entry.author)) || feedTitle,
      published_at: isoDate(entry.pubDate || entry["dc:date"]),
      raw_excerpt: excerpt(description || body, 400),
      raw_text: excerpt(body, 4000),
      thumbnail_url: imageFrom(entry)
    };
    if (!titled) draft.post = true;
    drafts.push(/^https:\/\/news\.google\.com\//.test(draft.original_url) ? newsResult(entry, draft) : draft);
  }
  for (const entry of atomEntries) {
    const body = textOf(entry.content) || textOf(entry.summary) || textOf(entry["media:group"]?.["media:description"]);
    drafts.push({
      original_url: atomLink(entry.link),
      title: stripHtml(textOf(entry.title)) || "(untitled)",
      author_or_channel: stripHtml(textOf(entry.author?.name)) || feedTitle,
      published_at: isoDate(entry.published || entry.updated),
      raw_excerpt: excerpt(textOf(entry.summary) || body, 400),
      raw_text: excerpt(body, 4000),
      thumbnail_url: imageFrom(entry)
    });
  }
  return drafts.filter((d) => /^https?:\/\//i.test(d.original_url || "")).slice(0, limit);
}

export async function fetchFeed(source, { limit = 25, fetchImpl, lookup } = {}) {
  if (!source?.url) return [];
  const xml = await fetchText(source.url, { accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5", fetchImpl, lookup });
  return parseFeed(xml, { limit, fallbackAuthor: source.name });
}

/** What a source yields on a pull. Manual and tracker sources yield nothing. */
export async function fetchForSource(source, options = {}) {
  if (source.source_type === "instagram") {
    const { fetchInstagram } = await import("./instagram.js");
    return (await fetchInstagram(source.url, options)).drafts;
  }
  if (FETCHED_SOURCE_TYPES.includes(source.source_type)) return fetchFeed(source, options);
  return [];
}

// ---------------------------------------------------------------------------
// Manual import
// ---------------------------------------------------------------------------

export function metaContent(html, attr, name) {
  const patterns = [
    new RegExp(`<meta[^>]+${attr}=["']${name}["'][^>]*content=["']([^"']*)["']`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*${attr}=["']${name}["']`, "i")
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(html);
    if (match) return decodeEntities(match[1]).trim();
  }
  return "";
}

/**
 * One pasted link. Reads only the page's public metadata (title, description,
 * og:image) and never anything behind a login. Text the editor pastes wins
 * over what the page says about itself.
 */
// "Story headline - Site Name" / "Story | site.com": drop the tail when it is
// the publisher's own name, so a graphic never carries the site's branding.
export function stripSiteSuffix(title, { site = "", url = "" } = {}) {
  const value = String(title || "").trim();
  const match = /^(.*\S)\s+[-–—|·:]\s+([^-–—|·:]{2,60})$/.exec(value);
  if (!match) return value;
  const norm = (text) => String(text || "").toLowerCase().replace(/^www\./, "").replace(/\.[a-z]{2,}(?:\.[a-z]{2})?$/, "").replace(/[^a-z0-9]/g, "");
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    host = "";
  }
  const tail = norm(match[2]);
  return tail && (tail === norm(site) || tail === norm(host)) ? match[1] : value;
}

export async function fetchManual({ url, title, excerpt: pasted, raw_text, author, published_at, thumbnail_url, fetchPage = true } = {}, { fetchImpl, lookup } = {}) {
  const meta = { title: "", description: "", image: null, site: "" };
  // The browser extension (lib/capture.js) sends what the page showed, so the
  // page is not fetched again when it already sent the text.
  if (url && fetchPage) {
    try {
      const html = (await fetchText(url, { accept: "text/html,application/xhtml+xml", fetchImpl, lookup })).slice(0, 400_000);
      meta.title = metaContent(html, "property", "og:title") || stripHtml((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || "");
      meta.description = metaContent(html, "property", "og:description") || metaContent(html, "name", "description");
      meta.image = metaContent(html, "property", "og:image") || null;
      meta.site = metaContent(html, "property", "og:site_name");
    } catch (error) {
      if (error?.name === "SsrfBlockedError") throw error;
      // An unreadable page still imports, titled by its URL.
    }
  }
  const body = raw_text || pasted || meta.description || "";
  return {
    original_url: url,
    // What the editor typed wins over what the page says about itself.
    title: String(title || "").trim() || stripSiteSuffix(meta.title, { site: meta.site, url }) || url,
    author_or_channel: author || meta.site || null,
    published_at: published_at || new Date().toISOString(),
    raw_excerpt: excerpt(pasted || meta.description || body, 400),
    raw_text: excerpt(body, 4000),
    thumbnail_url: [thumbnail_url, meta.image].find((image) => image && /^https?:\/\//i.test(image)) || null
  };
}
