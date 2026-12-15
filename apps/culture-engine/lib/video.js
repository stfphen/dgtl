// Culture Engine — video links.
//
// A pasted link to a YouTube video or Short, a TikTok, an Instagram Reel or a
// Vimeo video is read as a video, not as an article: who made it, what they
// wrote about it (the title, the caption or description, its chapters and
// hashtags), how long it runs, when it went up, how it is doing, and its cover
// frame. That becomes a story in the desk's feed, scored and packaged like any
// other, with the creator credited.
//
// What is read, and how:
//   youtube    the oEmbed endpoint, then the video page's own metadata (its
//              schema.org tags and the description).
//   tiktok     the oEmbed endpoint; when that answers without the caption, the
//              public video page's own data. No sign-in.
//   vimeo      the oEmbed endpoint.
//   instagram  the page's metadata when Instagram serves it. It usually shows a
//              reel only to signed-in visitors, and then nothing is read: the
//              person pastes the caption, or sends the reel from the browser
//              extension, which reads the page they are signed in to.
//
// One read per pasted link, asked for by a person, through the SSRF guard.
// Never a sign-in, never a crawl of an account, and never the video file. The
// cover frame is the only media fetched. It is shown in the import preview and
// drawn on a graphic only when the person ticks "use the cover frame": it is the
// creator's, so the graphic credits them and the rights note says to clear it.

import { excerpt, sentences } from "./normalize.js";
import { fetchText, metaContent } from "./sources.js";

export const VIDEO_PLATFORMS = {
  youtube: { name: "YouTube", social: false },
  tiktok: { name: "TikTok", social: true },
  instagram: { name: "Instagram", social: true },
  vimeo: { name: "Vimeo", social: false }
};

export const platformName = (platform) => VIDEO_PLATFORMS[platform]?.name || "";

/** What a video is called in a sentence: "TikTok", "Instagram Reel", "YouTube Short", "YouTube video". */
export function videoNoun(video = {}) {
  const name = platformName(video.platform) || "online";
  if (video.platform === "tiktok") return "TikTok";
  if (video.platform === "instagram") return "Instagram Reel";
  if (video.kind === "short") return `${name} Short`;
  return `${name} video`;
}

// ---------------------------------------------------------------------------
// Recognising a link
// ---------------------------------------------------------------------------

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const TIKTOK_ID = /^\d{8,25}$/;
const TIKTOK_HANDLE = /^@[A-Za-z0-9._]{1,40}$/;
const SHORT_CODE = /^[A-Za-z0-9_-]{5,40}$/;
const VIMEO_ID = /^\d{5,12}$/;

/**
 * The video a link points at, or null when it is not one this module reads.
 * Returns { platform, kind, id, url } with `url` the one address every form of
 * the link shares (so youtu.be/x, /watch?v=x&t=30s and /embed/x are one story),
 * plus `handle` where the link carries it. A TikTok share link (vm.tiktok.com)
 * has no id until it is followed: { short: true }.
 */
export function recogniseVideo(raw) {
  let url;
  try {
    url = new URL(String(raw || "").trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase().replace(/^(?:www|m|mobile|music)\./, "");
  const parts = url.pathname.split("/").filter(Boolean);

  if (host === "youtu.be") return youtube(parts[0], "video");
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (parts[0] === "watch") return youtube(url.searchParams.get("v"), "video");
    if (parts[0] === "shorts") return youtube(parts[1], "short");
    if (["live", "embed", "v"].includes(parts[0])) return youtube(parts[1], "video");
    return null;
  }

  if (host === "vm.tiktok.com" || host === "vt.tiktok.com") {
    return SHORT_CODE.test(parts[0] || "") ? { platform: "tiktok", kind: "video", id: null, short: true, url: `https://${host}/${parts[0]}/` } : null;
  }
  if (host === "tiktok.com") {
    if (parts[0] === "t" && SHORT_CODE.test(parts[1] || "")) return { platform: "tiktok", kind: "video", id: null, short: true, url: `https://www.tiktok.com/t/${parts[1]}/` };
    if (TIKTOK_HANDLE.test(parts[0] || "") && parts[1] === "video" && TIKTOK_ID.test(parts[2] || "")) {
      return { platform: "tiktok", kind: "video", id: parts[2], handle: parts[0], url: `https://www.tiktok.com/${parts[0]}/video/${parts[2]}` };
    }
    return null;
  }

  if (host === "instagram.com") {
    // /reel/<code>/, /reels/<code>/, /tv/<code>/, and the same under /<account>/.
    const at = parts.findIndex((part) => part === "reel" || part === "reels" || part === "tv");
    const code = at >= 0 && at <= 1 ? parts[at + 1] : "";
    if (!SHORT_CODE.test(code || "") || code === "audio") return null;
    return { platform: "instagram", kind: "reel", id: code, url: `https://www.instagram.com/reel/${code}/` };
  }

  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const at = parts.findIndex((part) => VIMEO_ID.test(part));
    if (at < 0) return null;
    // An unlisted video's link carries a key after its id; without it Vimeo shows nothing.
    const key = host === "vimeo.com" && /^[0-9a-f]{6,16}$/.test(parts[at + 1] || "") ? `/${parts[at + 1]}` : "";
    return { platform: "vimeo", kind: "video", id: parts[at], url: `https://vimeo.com/${parts[at]}${key}` };
  }
  return null;
}

function youtube(id, kind) {
  if (!YOUTUBE_ID.test(String(id || ""))) return null;
  return { platform: "youtube", kind, id, url: kind === "short" ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}` };
}

// ---------------------------------------------------------------------------
// Cleaning what a creator wrote under a video
// ---------------------------------------------------------------------------

const URL_IN_TEXT = /(?:https?:\/\/|www\.)\S+/gi;
const HAS_URL = /(?:https?:\/\/|www\.)\S+/i;
const TIMESTAMP_LINE = /^[\s([>•*–-]*((?:\d{1,2}:)?\d{1,2}:\d{2})\s*[)\]]?\s*[-–—:|.]*\s*(.*)$/;
const PICTOGRAPHS = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}‍︎️⃣]/gu;
// A line that sells, sends the viewer somewhere or signs the video off. It is
// the creator's housekeeping, not what the video is about.
const PROMO_LINE = /\b(?:sponsored by|for sponsoring|sponsor of (?:this|today)|(?:video|episode) is sponsored|thanks to our sponsors?|paid (?:partnership|promotion)|affiliate links?|as an amazon associate|(?:promo|discount|coupon) code|use (?:my |the |our )?code|\d+% off|business (?:inquir|enquir)\w*|all rights reserved|copyright (?:\(c\)|\d{4})|link in (?:my |the |our )?bio|links? (?:below|above)|out now|pre-?save|pre-?order|merch|patreon|newsletter|giveaway)\b|©|℗/i;
// An instruction to the viewer. Narrow on purpose: "Watch how we built it" and
// "Get ready with me" are what the video is, not housekeeping.
const CTA_LINE = /^(?:subscribe\b|follow (?:me|us|along|for more|this link|the link)\b|follow @|join (?:me|us|my|our)\b|join the (?:discord|channel|community|club|list)\b|shop (?:the|my|our|now|here)\b|buy (?:it|now|here|tickets)\b|download (?:the app|it|now|here|my|our)\b|(?:stream|listen) (?:to it|now|here|on)\b|sign up\b|click\b|tap\b|check out (?:my|our)\b|connect with\b|contact\b|find (?:me|us)\b|visit (?:my|our)\b|learn more\b|read more\b|more (?:info|videos|from)\b|turn on\b|watch (?:more|next|the full|part \d)|get (?:it|yours|tickets)\b|don['’]t forget to\b|make sure (?:to|you) (?:subscribe|follow|like)\b|like(?:,| and) (?:comment|subscribe|share)\b)/i;
// With a link on the line, any of these openings is a pointer to it.
const POINTER_START = /^(?:subscribe|follow|join|shop|buy|download|stream|listen|watch|get|grab|order|support|donate|book|apply|enter|read|see|full|more|website|instagram|tiktok|twitter|x|facebook|youtube|spotify|apple music|linkedin|discord|twitch|threads|snapchat)\b/i;
const HASHTAG = /#[\p{L}\p{N}_]{2,}/gu;

const seconds = (stamp) => String(stamp).split(":").reduce((total, part) => total * 60 + Number(part), 0);
const wordCount = (text) => String(text || "").split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

/**
 * A caption or a description as plain prose, with what it also held set aside:
 * its hashtags, and its chapters when the creator listed three or more
 * timestamps. Links, link labels ("Instagram: https://…"), sponsor and
 * call-to-action lines, handle lists and emoji are dropped. Every kept line ends
 * as a sentence, because the lines are read as one passage afterwards.
 */
export function cleanVideoText(raw) {
  const lines = String(raw || "").replace(/\r\n?/g, "\n").split("\n");
  const hashtags = [];
  const stamps = [];
  const kept = [];
  const tag = (found) => {
    for (const one of found) if (!hashtags.some((have) => have.toLowerCase() === one.toLowerCase())) hashtags.push(one);
  };
  for (const original of lines) {
    let line = original.replace(PICTOGRAPHS, " ").replace(/\s+/g, " ").trim();
    if (!line) continue;
    const stamp = TIMESTAMP_LINE.exec(line);
    if (stamp) {
      const title = stamp[2].replace(URL_IN_TEXT, "").replace(/^[\s\-–—:|.]+|[\s\-–—:|]+$/g, "").trim();
      if (title) stamps.push({ at: seconds(stamp[1]), label: stamp[1], title: title.slice(0, 120) });
      continue;
    }
    const hadLink = HAS_URL.test(line);
    line = line.replace(URL_IN_TEXT, " ").replace(/\s+/g, " ").trim();
    // Hashtags that close a line are tags; one inside a sentence is a word of it.
    const run = /(?:^|\s)((?:#[\p{L}\p{N}_]+[\s,]*)+)$/u.exec(line);
    if (run) {
      tag(run[1].match(HASHTAG) || []);
      line = line.slice(0, run.index).trim();
    }
    tag(line.match(HASHTAG) || []);
    line = line.replace(/#(?=[\p{L}\p{N}_])/gu, "");
    line = line.replace(/^[\s\-–—•*·|>→►▶➡✅✔☑]+|[\s\-–—•*·|>→►▶➡:]+$/gu, "").trim();
    if (!line) continue;
    // What is left of "Instagram: https://…" or "➡ https://…" is a label, not a sentence.
    if (hadLink && wordCount(line) < 6) continue;
    if (/:$/.test(original.trim()) && wordCount(line) <= 6) continue;
    if (/^(?:@[\w.]+[\s,|/]*)+$/.test(line)) continue;
    if (!/[\p{L}]/u.test(line) || /^[\W_]+$/u.test(line)) continue;
    if (PROMO_LINE.test(line) || CTA_LINE.test(line) || (hadLink && POINTER_START.test(line))) continue;
    kept.push(/[.!?…"”'’)\]]$/.test(line) ? line : `${line}.`);
  }
  return {
    text: kept.join(" ").replace(/\s+([.,;:!?])/g, "$1").trim(),
    hashtags: hashtags.slice(0, 12),
    // Three timestamps is YouTube's own floor for chapters; fewer are mentions.
    chapters: stamps.length >= 3 ? stamps.slice(0, 40) : []
  };
}

const sameTag = (a, b) => a.toLowerCase() === b.toLowerCase();
const uniqueTags = (list) => list.filter((tag, at) => tag && list.findIndex((other) => sameTag(other, tag)) === at);

/**
 * A title without the hashtags that close it ("… ever seen before #shorts"):
 * they are tags, not words of the headline. A title that is only hashtags stays.
 */
function titleAndTags(raw) {
  const title = String(raw || "").replace(/\s+/g, " ").trim();
  const run = /\s((?:#[\p{L}\p{N}_]+[\s,]*)+)$/u.exec(title);
  const head = run ? title.slice(0, run.index).replace(/[\s\-–—|:,]+$/, "") : "";
  return head ? { title: head, tags: run[1].match(HASHTAG) || [] } : { title, tags: [] };
}

/** A caption's opening as a headline: its first sentence, without the full stop. */
function headlineFrom(text, max = 110) {
  const first = sentences(text)[0] || "";
  const line = first.replace(/[.\s]+$/, "");
  if (line.length <= max) return line;
  return `${line.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

// ---------------------------------------------------------------------------
// Reading each platform
// ---------------------------------------------------------------------------

const PAGE_ACCEPT = "text/html,application/xhtml+xml";

/** A page or an answer as text, or "" when it cannot be had. An SSRF refusal is never swallowed. */
async function getText(url, deps, options = {}) {
  try {
    return await fetchText(url, { ...options, fetchImpl: deps.fetchImpl, lookup: deps.lookup });
  } catch (error) {
    if (error?.name === "SsrfBlockedError") throw error;
    return "";
  }
}

async function getJson(url, deps) {
  const text = await getText(url, deps, { accept: "application/json" });
  if (!text) return null;
  try {
    const data = JSON.parse(text);
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

const count = (value) => {
  // Nothing reported is not a count of zero.
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
};
const isoDate = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const date = typeof value === "number" || /^\d{9,11}$/.test(String(value)) ? new Date(Number(value) * 1000) : new Date(String(value));
  // A clock a little ahead is fine; a date next year is a parsing mistake.
  return Number.isNaN(date.getTime()) || date.getTime() > Date.now() + 86_400_000 ? null : date.toISOString();
};
const httpUrl = (value) => (/^https?:\/\//i.test(String(value || "")) ? String(value) : "");
const unique = (list) => [...new Set(list.filter(Boolean))];

// "PT1H2M3S" as seconds.
function isoDuration(value) {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(String(value || ""));
  return match && (match[1] || match[2] || match[3]) ? Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0) : null;
}

const itemprop = (html, name) => (new RegExp(`<meta[^>]+itemprop=["']${name}["'][^>]*content=["']([^"']*)["']`, "i").exec(html) || [])[1] || "";

// A JSON string value straight out of a page's inline data, unescaped.
function jsonString(html, key) {
  const match = new RegExp(`"${key}":"((?:[^"\\\\]|\\\\.)*)"`).exec(html);
  if (!match) return "";
  try {
    return String(JSON.parse(`"${match[1]}"`));
  } catch {
    return "";
  }
}

async function readYouTube(ref, deps) {
  const [embed, html] = await Promise.all([
    getJson(`https://www.youtube.com/oembed?${new URLSearchParams({ url: ref.url, format: "json" })}`, deps),
    getText(ref.url, deps, { accept: PAGE_ACCEPT, maxBytes: 8_000_000 })
  ]);
  // A consent wall or a "sign in to confirm" page carries none of the video's own tags.
  const page = itemprop(html, "identifier") === ref.id || html.includes(`"videoId":"${ref.id}"`) ? html : "";
  const stats = {};
  for (const match of page.matchAll(/itemprop=["']interactionType["'][^>]*content=["']https?:\/\/schema\.org\/(\w+)Action["'][^>]*>\s*<meta[^>]+itemprop=["']userInteractionCount["'][^>]*content=["'](\d+)["']/gi)) {
    if (match[1] === "Watch") stats.views = count(match[2]);
    if (match[1] === "Like") stats.likes = count(match[2]);
  }
  const title = String(embed?.title || "").trim() || metaContent(page, "property", "og:title");
  const channel = String(embed?.author_name || "").trim() || (/<link[^>]+itemprop=["']name["'][^>]*content=["']([^"']*)["']/i.exec(page) || [])[1] || "";
  const handle = (/youtube\.com\/(@[^/?#]+)/i.exec(String(embed?.author_url || "")) || [])[1] || "";
  const stills = ref.kind === "short" ? ["oardefault"] : ["maxresdefault", "hq720"];
  return {
    title,
    text: jsonString(page, "shortDescription") || metaContent(page, "property", "og:description"),
    creator: channel,
    handle,
    creatorUrl: httpUrl(embed?.author_url),
    published_at: isoDate(itemprop(page, "datePublished") || itemprop(page, "uploadDate")),
    duration: isoDuration(itemprop(page, "duration")),
    stats,
    coverUrls: [...stills.map((name) => `https://i.ytimg.com/vi/${ref.id}/${name}.jpg`), httpUrl(metaContent(page, "property", "og:image")), httpUrl(embed?.thumbnail_url)],
    missing: !title ? "YouTube has no public video at that link: it may be private, removed or age-restricted." : !page ? "YouTube's page could not be read, so the description, length and view count are missing." : ""
  };
}

// The public video page's own data: what the page shows a visitor who is not signed in.
function tiktokPageData(html) {
  const match = /<script[^>]+id=["']__UNIVERSAL_DATA_FOR_REHYDRATION__["'][^>]*>([\s\S]*?)<\/script>/i.exec(html);
  if (!match) return null;
  try {
    const detail = JSON.parse(match[1])?.__DEFAULT_SCOPE__?.["webapp.video-detail"];
    return detail && typeof detail === "object" ? detail : null;
  } catch {
    return null;
  }
}

async function readTikTok(ref, deps) {
  const embed = ref.short ? null : await getJson(`https://www.tiktok.com/oembed?${new URLSearchParams({ url: ref.url })}`, deps);
  const out = {
    title: "",
    text: String(embed?.title || "").trim(),
    creator: String(embed?.author_name || "").trim(),
    handle: embed?.author_unique_id ? `@${embed.author_unique_id}` : ref.handle || "",
    creatorUrl: httpUrl(embed?.author_url),
    published_at: null,
    duration: null,
    stats: {},
    coverUrls: [httpUrl(embed?.thumbnail_url)],
    missing: ""
  };
  // oEmbed often answers with the player alone (no caption, no creator), and a share link has to be followed.
  if (!out.text || !out.creator || ref.short) {
    const detail = tiktokPageData(await getText(ref.url, deps, { accept: PAGE_ACCEPT }));
    const item = detail?.itemInfo?.itemStruct;
    if (item?.id) {
      const author = item.author || {};
      out.id = String(item.id);
      out.text = String(item.desc || "").trim() || out.text;
      out.creator = String(author.nickname || "").trim() || out.creator;
      if (author.uniqueId) out.handle = `@${author.uniqueId}`;
      out.published_at = isoDate(item.createTime);
      out.duration = count(item.video?.duration) || null;
      const s = item.stats || {};
      out.stats = { views: count(s.playCount), likes: count(s.diggCount), comments: count(s.commentCount), shares: count(s.shareCount) };
      out.tags = (Array.isArray(item.challenges) ? item.challenges : []).map((c) => String(c?.title || "").trim()).filter(Boolean).map((t) => `#${t}`);
      out.coverUrls = [httpUrl(item.video?.originCover), httpUrl(item.video?.cover), ...out.coverUrls];
    } else if (detail?.statusCode && !out.text) {
      out.missing = "TikTok has no public video at that link: it may be private or removed.";
    }
  }
  if (out.handle && !out.creatorUrl) out.creatorUrl = `https://www.tiktok.com/${out.handle}`;
  if (!out.creator && out.handle) out.creator = out.handle;
  if (!out.missing && !out.text && !out.creator) out.missing = "TikTok did not show this video's caption or creator.";
  return out;
}

async function readVimeo(ref, deps) {
  const embed = await getJson(`https://vimeo.com/api/oembed.json?${new URLSearchParams({ url: ref.url, width: "1280" })}`, deps);
  const title = String(embed?.title || "").trim();
  return {
    title,
    text: String(embed?.description || ""),
    creator: String(embed?.author_name || "").trim(),
    handle: "",
    creatorUrl: httpUrl(embed?.author_url),
    // "2013-10-15 14:08:29", in UTC.
    published_at: isoDate(embed?.upload_date ? `${String(embed.upload_date).replace(" ", "T")}Z` : null),
    duration: count(embed?.duration) || null,
    stats: {},
    coverUrls: [httpUrl(embed?.thumbnail_url)],
    missing: title ? "" : "Vimeo has no public video at that link: it may be private, or its owner has switched embedding off."
  };
}

const SHORT_NUMBER = /^([\d.,]+)\s*([KMB])?$/i;
function shortCount(value) {
  const match = SHORT_NUMBER.exec(String(value || "").trim());
  if (!match) return null;
  const n = Number(match[1].replace(/,/g, ""));
  if (!Number.isFinite(n)) return null;
  return Math.round(n * ({ k: 1e3, m: 1e6, b: 1e9 }[String(match[2] || "").toLowerCase()] || 1));
}

async function readInstagram(ref, deps) {
  const html = (await getText(ref.url, deps, { accept: PAGE_ACCEPT })).slice(0, 400_000);
  const ogTitle = metaContent(html, "property", "og:title");
  const ogDescription = metaContent(html, "property", "og:description");
  const walled = "Instagram shows a reel only to signed-in visitors, so it could not be read. Paste its caption as the text, or send the reel from the browser extension, which reads the page you are signed in to.";
  // Signed out, Instagram answers with its own shell: no post, just "Instagram".
  if (!ogDescription || !/\bon Instagram\b|\blikes?\b/i.test(`${ogTitle} ${ogDescription}`)) {
    return { title: "", text: "", creator: "", handle: "", creatorUrl: "", published_at: null, duration: null, stats: {}, coverUrls: [], missing: walled };
  }
  // og:title        NASA on Instagram: "The caption…"
  // og:description  265K likes, 2,147 comments - nasa on December 9, 2026: "The caption".
  const creator = (/^(.*?)\s+on Instagram\b/i.exec(ogTitle) || [])[1] || "";
  const by = /-\s*([A-Za-z0-9._]{1,30})\s+on\s+([A-Z][a-z]+ \d{1,2}, \d{4})\s*:/.exec(ogDescription);
  const quoted = /:\s*["“]([\s\S]*?)["”]\.?\s*$/.exec(ogDescription) || /:\s*["“]([\s\S]*?)["”]\.?\s*$/.exec(ogTitle);
  const likes = /([\d.,]+[KMB]?)\s+likes?/i.exec(ogDescription);
  const comments = /([\d.,]+[KMB]?)\s+comments?/i.exec(ogDescription);
  const handle = by ? `@${by[1]}` : "";
  return {
    title: "",
    text: quoted ? quoted[1].trim() : "",
    creator: creator.trim() || handle,
    handle,
    creatorUrl: handle ? `https://www.instagram.com/${handle.slice(1)}/` : "",
    published_at: by ? isoDate(`${by[2]} UTC`) : null,
    duration: null,
    stats: { likes: likes ? shortCount(likes[1]) : null, comments: comments ? shortCount(comments[1]) : null },
    coverUrls: [httpUrl(metaContent(html, "property", "og:image"))],
    missing: quoted ? "" : "Instagram showed who posted this reel but not its caption."
  };
}

const READERS = { youtube: readYouTube, tiktok: readTikTok, vimeo: readVimeo, instagram: readInstagram };

// A preview and the import that follows it read the same link seconds apart:
// the second one reuses the first, so the platform is asked once.
const READ_TTL_MS = 10 * 60_000;
const reads = new Map();

export function forgetVideoReads() {
  reads.clear();
}

/**
 * Read one video. Always answers: what could not be read is said in `note`,
 * and `readable` is false when there is neither a title nor a caption.
 *
 * Returns { platform, kind, id, url, title, text, creator, handle, creatorUrl,
 * published_at, duration, stats, hashtags, chapters, coverUrls, readable, note }.
 * `text` is the creator's caption or description as plain prose (cleanVideoText).
 */
export async function readVideo(ref, deps = {}) {
  if (!ref || !READERS[ref.platform]) throw new TypeError("readVideo needs a recognised video link.");
  const now = deps.now ?? Date.now();
  const cached = reads.get(ref.url);
  if (cached && now - cached.at < READ_TTL_MS) return cached.video;

  const raw = await READERS[ref.platform](ref, deps);
  const cleaned = cleanVideoText(raw.text);
  const titled = titleAndTags(raw.title);
  const id = raw.id || ref.id;
  const handle = raw.handle || ref.handle || "";
  const stats = {};
  for (const key of ["views", "likes", "comments", "shares"]) stats[key] = count(raw.stats?.[key]);
  const video = {
    platform: ref.platform,
    kind: ref.kind,
    id,
    // A followed TikTok share link becomes the video's own address.
    url: ref.short && id && handle ? `https://www.tiktok.com/${handle}/video/${id}` : ref.url,
    title: titled.title.slice(0, 300),
    text: cleaned.text.slice(0, 6000),
    creator: String(raw.creator || "").replace(/\s+/g, " ").trim().slice(0, 120),
    handle: handle.slice(0, 60),
    creatorUrl: raw.creatorUrl || "",
    published_at: raw.published_at || null,
    duration: raw.duration || null,
    stats,
    hashtags: uniqueTags([...cleaned.hashtags, ...titled.tags, ...(raw.tags || [])]).slice(0, 12),
    chapters: cleaned.chapters,
    coverUrls: unique(raw.coverUrls || []),
    note: raw.missing || ""
  };
  video.readable = Boolean(video.title || video.text);
  // Only a read that found the video is worth keeping: a failure may be passing.
  if (video.readable) {
    reads.set(ref.url, { at: now, video });
    if (reads.size > 50) reads.delete(reads.keys().next().value);
  }
  return video;
}

// ---------------------------------------------------------------------------
// A video as a story
// ---------------------------------------------------------------------------

const LONG_DATE = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const longDate = (iso) => {
  const date = new Date(iso || "");
  return Number.isNaN(date.getTime()) ? "" : LONG_DATE.format(date);
};

/** 0:28, 3:34, 1:02:05. */
export function clock(secs) {
  const total = Math.max(0, Math.round(Number(secs) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

// "28-second", "3-minute", "2-hour", with the article it takes.
function runtime(secs) {
  const total = Math.round(Number(secs) || 0);
  if (total <= 0) return null;
  const [n, unit] = total < 60 ? [total, "second"] : total < 7200 ? [Math.max(1, Math.floor(total / 60)), "minute"] : [Math.floor(total / 3600), "hour"];
  // "An 8-second", "an 11-minute", "an 18-minute", "an 80-minute".
  const an = n === 8 || n === 11 || n === 18 || (n >= 80 && n <= 89);
  return { text: `${n}-${unit}`, article: an ? "An" : "A" };
}

/**
 * A count as it reads in a sentence, never rounded up: 1,846,894,132 is
 * "1.8 billion", 19,541,425 is "19.5 million", 122,546 stays "122,546".
 */
export function plainCount(value) {
  const n = count(value);
  if (n === null) return "";
  for (const [size, word] of [[1e9, "billion"], [1e6, "million"]]) {
    if (n >= size) {
      const tenths = Math.floor(n / (size / 10)) / 10;
      return `${tenths % 1 === 0 ? tenths.toFixed(0) : tenths.toFixed(1)} ${word}`;
    }
  }
  return n.toLocaleString("en-US");
}

/** The same count short, for a label: 1.8B, 19.5M, 122.5K, 940. */
export function shortNumber(value) {
  const n = count(value);
  if (n === null) return "";
  for (const [size, letter] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) {
    if (n >= size) {
      const tenths = Math.floor(n / (size / 10)) / 10;
      return `${tenths % 1 === 0 || tenths >= 100 ? Math.floor(tenths) : tenths.toFixed(1)}${letter}`;
    }
  }
  return String(n);
}

const possessive = (name) => (/s$/i.test(name) ? `${name}’` : `${name}’s`);

/**
 * One factual sentence about the video, from what the platform reports:
 * "A 28-second TikTok from NASA, posted December 9, 2026." It stands where a
 * story's opening would when the creator wrote nothing under the video.
 */
export function videoContext(video = {}, item = {}) {
  if (!video?.platform) return "";
  const noun = videoNoun(video);
  const length = runtime(video.duration);
  const who = video.creator || item.author_or_channel || "";
  const when = longDate(item.published_at);
  const article = length ? length.article : /^[aeiou]/i.test(noun) ? "An" : "A";
  return `${article} ${length ? `${length.text} ` : ""}${noun}${who ? ` from ${who}` : ""}${when ? `, posted ${when}` : ""}.`;
}

/** The floor under which a view count is not worth a card of its own. */
export const VIEWS_WORTH_A_CARD = 10_000;

/**
 * The video's view count as a figure and the sentence that carries it, dated
 * to when it was read (a count goes stale): { stat, sentence }, or null when
 * the platform gave none or it is small.
 */
export function videoViewsStat(video = {}, item = {}) {
  const views = count(video?.stats?.views);
  if (views === null || views < VIEWS_WORTH_A_CARD) return null;
  const stat = plainCount(views);
  const who = video.creator || item.author_or_channel || "";
  const noun = videoNoun(video);
  const subject = who ? `${possessive(who)} ${noun}` : `The ${noun}`;
  const asOf = longDate(video.readAt);
  const exact = views < 1e6;
  return { stat, sentence: `${subject} ${exact ? "had" : "had passed"} ${stat} views${asOf ? ` ${exact ? "on" : "by"} ${asOf}` : ""}.` };
}

/**
 * Everything the platform reported, as sentences: for a model's prompt, and as
 * source text a figure or a name can be checked against. Not printed as is.
 */
export function videoFacts(video = {}, item = {}) {
  if (!video?.platform) return "";
  const parts = [videoContext(video, item)];
  const s = video.stats || {};
  const counts = [["views", s.views], ["likes", s.likes], ["comments", s.comments], ["shares", s.shares]].filter(([, n]) => count(n) !== null && n > 0);
  if (counts.length) {
    const asOf = longDate(video.readAt);
    parts.push(`It had ${counts.map(([label, n]) => `${plainCount(n)} ${label}`).join(", ")}${asOf ? ` when it was read on ${asOf}` : ""}.`);
  }
  if (video.chapters?.length) parts.push(`Its chapters: ${video.chapters.map((c) => c.title).join("; ")}.`);
  if (video.hashtags?.length) parts.push(`Tagged ${video.hashtags.join(" ")}.`);
  return parts.join(" ");
}

/** True for a short caption-led post on a social network: what it says is the creator's own line. */
export const isSocialVideo = (video) => Boolean(VIDEO_PLATFORMS[video?.platform]?.social);

/**
 * A read video (and what the person typed over it) as the draft the pipeline
 * ingests, with the `video` record kept on the story. What the person typed
 * wins over what the platform says, as with any pasted link.
 */
export function videoDraft(video, { title = "", raw_text = "", author = "", published_at = null, thumbnail_url = null } = {}) {
  const name = platformName(video.platform);
  const typed = String(raw_text || "").trim();
  const body = typed || video.text || "";
  const creator = String(author || "").trim() || video.creator || video.handle || "";
  // A TikTok or a Reel has no title: its caption's opening is the headline, even under pasted text.
  const headline = String(title || "").trim() || video.title || headlineFrom(video.text) || headlineFrom(typed) || (creator ? `${creator} on ${name}` : `${name} video`);
  return {
    original_url: video.url,
    title: headline.slice(0, 300),
    author_or_channel: creator || null,
    source_name: creator ? `${creator} on ${name}` : name,
    published_at: published_at || video.published_at || new Date().toISOString(),
    raw_excerpt: excerpt(body, 400),
    raw_text: excerpt(body, 6000),
    // Reference only, like any source's image, unless the person asks for the cover frame.
    thumbnail_url: [thumbnail_url, ...(video.coverUrls || [])].find((image) => image && /^https?:\/\//i.test(image)) || null,
    video: {
      platform: video.platform,
      kind: video.kind,
      id: video.id || null,
      url: video.url,
      creator: creator || null,
      handle: video.handle || null,
      creatorUrl: video.creatorUrl || null,
      duration: video.duration || null,
      stats: video.stats || {},
      hashtags: video.hashtags || [],
      chapters: video.chapters || [],
      // What the creator wrote under the video, as read from the platform. Kept
      // apart from the story's text, which the person importing may have replaced:
      // only this may be quoted as the creator's own words.
      caption: String(video.text || "").slice(0, 1200),
      // When the counts were read: they are quoted with that date.
      readAt: new Date().toISOString(),
      cover: null,
      useCover: false
    }
  };
}

/**
 * A video link recognised but not read (the browser extension already sent
 * what the page showed): the record alone, so the story is still known as a video.
 */
export function videoRecord(ref, { author = "" } = {}) {
  return {
    platform: ref.platform,
    kind: ref.kind,
    id: ref.id || null,
    url: ref.url,
    creator: String(author || "").trim() || null,
    handle: ref.handle || null,
    creatorUrl: null,
    duration: null,
    stats: {},
    hashtags: [],
    chapters: [],
    caption: "",
    readAt: new Date().toISOString(),
    cover: null,
    useCover: false
  };
}

/** The story's cover frame as the photo a graphic carries (lib/media.js draws it and credits it). */
export function videoCoverPhoto(item) {
  const video = item?.video;
  if (!video?.cover?.file) return null;
  const name = platformName(video.platform);
  return {
    provider: "video",
    id: `${video.platform}-${video.id || "link"}`.slice(0, 64),
    title: String(item.title || "").slice(0, 200),
    creator: video.creator || video.handle || name,
    creatorUrl: video.creatorUrl || null,
    pageUrl: video.url || item.original_url || null,
    source: name,
    // Not a licence: the frame is the creator's. The rights note says what that means.
    license: "source",
    licenseName: "The creator’s frame, not licensed",
    licenseUrl: null,
    file: video.cover.file,
    mime: video.cover.mime,
    pickedAt: new Date().toISOString()
  };
}
