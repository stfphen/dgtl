// Culture Engine — reading a whole page for research.
//
// A feed gives a paragraph. An article has to be written from the page itself,
// read in full, so this fetches a public page through the SSRF guard and keeps
// its words: the article's own paragraphs, headings and quotes, without the
// menus, forms and "read next" cards around them.
//
// It says plainly what it could not read. A page that refuses the request, sits
// behind a paywall or carries only a few lines is kept with the reason, and does
// not count as a source. It never tries to get round any of those.

import { fetchText, metaContent, stripSiteSuffix } from "./sources.js";
import { decodeEntities, stripHtml } from "./normalize.js";

/** Fewer words than this is a stub, a teaser or a page the words never loaded on. */
export const MIN_PAGE_WORDS = 150;
export const MAX_PAGE_TEXT = 40_000;

// The page is an app or a player: its HTML holds none of what the person sees.
const NOT_PAGES = /(^|\.)(youtube\.com|youtu\.be|tiktok\.com|instagram\.com|threads\.(net|com)|x\.com|twitter\.com|facebook\.com|linkedin\.com|open\.spotify\.com|podcasts\.apple\.com)$/i;
// A Google News link opens Google's own redirect page, not the story.
const REDIRECTS = /^news\.google\.com$/i;

// Suffixes where a site's own name is the third label, not the second.
const TWO_PART = /\.(co|com|org|net|gov|ac|edu)\.[a-z]{2}$|\.(on|bc|qc|ab|gc)\.ca$/i;
// Hosts that give each writer a subdomain: two newsletters there are two sources.
const SHARED_HOSTS = /\.(substack|wordpress|blogspot|tumblr|medium|beehiiv|ghost|github)\.(com|io)$/i;

export function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** Who publishes a page, for telling two sources apart: "news.site.com" and "site.com" are one. */
export function siteOf(url) {
  const host = hostOf(url);
  const labels = host.split(".");
  const keep = TWO_PART.test(host) || SHARED_HOSTS.test(host) ? 3 : 2;
  return labels.slice(-keep).join(".");
}

/** One address in one form, so a link given twice is read once. */
export function linkKey(url) {
  try {
    const u = new URL(url);
    for (const key of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|mc_|ref$|ref_)/i.test(key)) u.searchParams.delete(key);
    return `${u.hostname.toLowerCase().replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}${u.search}`.toLowerCase();
  } catch {
    return "";
  }
}

const DROPPED = ["script", "style", "noscript", "template", "svg", "nav", "header", "footer", "aside", "form", "button", "select", "iframe", "dialog"];

/** The inside of the element that opens at `from`, its nested namesakes counted. */
function inside(html, tag, from) {
  const tags = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
  tags.lastIndex = from;
  let depth = 0;
  let start = -1;
  for (let m = tags.exec(html); m; m = tags.exec(html)) {
    depth += m[1] ? -1 : 1;
    if (start < 0) start = tags.lastIndex;
    if (depth === 0) return { text: html.slice(start, m.index), end: tags.lastIndex };
  }
  return { text: html.slice(Math.max(start, from)), end: html.length };
}

function drop(html, tag) {
  const open = new RegExp(`<${tag}\\b[^>]*>`, "i");
  let out = "";
  let rest = html;
  for (let m = open.exec(rest); m; m = open.exec(rest)) {
    out += `${rest.slice(0, m.index)} `;
    rest = rest.slice(inside(rest, tag, m.index).end);
  }
  return out + rest;
}

function longest(html, tag) {
  const open = new RegExp(`<${tag}\\b[^>]*>`, "gi");
  let best = "";
  for (let m = open.exec(html); m; m = open.exec(html)) {
    const found = inside(html, tag, m.index);
    if (found.text.length > best.length) best = found.text;
    open.lastIndex = found.end;
  }
  return best;
}

const words = (text) => String(text || "").split(/\s+/).filter(Boolean).length;

// Where the story ends and the site starts selling the next one. A figure from another story's
// headline must not vouch for one in this story, so nothing after this heading is kept.
const AFTER_THE_STORY = /^(related|trending|more (from|on|stories|like)|read (next|more)|recommended|most (popular|read)|latest (news|stories|from)|you (may|might) also|up next|don.t miss|sign up|newsletter)\b/i;

/** Paragraphs, headings, list items and quotes, in order. A block that is mostly links is a menu. */
function blocks(html) {
  const out = [];
  let read = 0;
  for (const m of html.matchAll(/<(p|h[1-4]|li|blockquote|figcaption|td)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const text = stripHtml(m[2]);
    if (!text) continue;
    if (/^h/i.test(m[1]) && read >= MIN_PAGE_WORDS && AFTER_THE_STORY.test(text)) break;
    if (/^(li|td)$/i.test(m[1]) && words(text) < 4) continue; // a tag, a share button, a menu entry
    const linked = [...m[2].matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)].map((a) => stripHtml(a[1])).join(" ");
    if (words(text) > 2 && words(linked) / words(text) > 0.7) continue;
    if (out.at(-1) === text) continue;
    out.push(text);
    read += words(text);
  }
  return out;
}

/** What the page says about itself in JSON-LD: many publishers carry the whole article there. */
function structured(html) {
  const found = { body: "", free: true, published: "" };
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(walk);
    if (typeof node.articleBody === "string" && node.articleBody.length > found.body.length) found.body = stripHtml(node.articleBody);
    if (node.isAccessibleForFree === false || String(node.isAccessibleForFree).toLowerCase() === "false") found.free = false;
    if (!found.published && typeof node.datePublished === "string") found.published = node.datePublished;
    Object.values(node).forEach(walk);
  };
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      walk(JSON.parse(m[1].trim()));
    } catch {
      // A page's broken metadata is not a reason to give up on its words.
    }
  }
  return found;
}

/** A page's words and what it says it is. Pure: the tests give it HTML. */
export function parsePage(html, url) {
  const raw = String(html || "");
  const data = structured(raw);
  let clean = raw.replace(/<!--[\s\S]*?-->/g, " ");
  for (const tag of DROPPED) clean = drop(clean, tag);
  const read = (part) => blocks(part).join("\n");
  const picks = [longest(clean, "article"), longest(clean, "main"), clean].map(read);
  // The article, unless it holds a fraction of what the page does (a card marked up as an article).
  let text = picks.find((t, i) => words(t) >= MIN_PAGE_WORDS && (i === 2 || words(t) >= words(picks[2]) * 0.3)) || picks.sort((a, b) => words(b) - words(a))[0];
  if (words(data.body) > words(text) * 1.2) text = data.body;
  const site = metaContent(raw, "property", "og:site_name") || hostOf(url);
  const title = metaContent(raw, "property", "og:title") || stripHtml((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw) || [])[1] || "");
  const when = metaContent(raw, "property", "article:published_time") || data.published;
  return {
    title: stripSiteSuffix(decodeEntities(title), { site, url }).slice(0, 220),
    site: site.slice(0, 80),
    published: when && !Number.isNaN(Date.parse(when)) ? new Date(when).toISOString() : null,
    text: text.slice(0, MAX_PAGE_TEXT),
    words: words(text),
    free: data.free
  };
}

const REFUSED = { 401: "asks for a sign-in", 402: "is behind a paywall", 403: "refused the request", 404: "is gone", 410: "is gone", 429: "refused for too many requests", 451: "is blocked for legal reasons" };

/**
 * One page, read: { url, site, title, published, text, words, status, note }.
 *   read    the whole page, usable as a source
 *   thin    there, but too few words to be the story
 *   failed  could not be opened
 * Never throws for a page's own reasons: a topic is researched from the pages that do open.
 */
export async function readPage(url, { fetchImpl, lookup } = {}) {
  const page = { url, site: hostOf(url), title: "", published: null, text: "", words: 0, status: "failed", note: "" };
  const host = hostOf(url);
  if (!host || !/^https?:/i.test(url)) return { ...page, note: "is not a web address" };
  if (REDIRECTS.test(host)) return { ...page, note: "is a Google News link, which does not open the story. Add the outlet's own link." };
  if (NOT_PAGES.test(host)) return { ...page, status: "thin", note: "is a post or a player, not a page of text. Useful as a lead, not as a source." };
  let html;
  try {
    html = await fetchText(url, { accept: "text/html,application/xhtml+xml", fetchImpl, lookup });
  } catch (error) {
    const code = Number(/^(\d{3}) from /.exec(error?.message || "")?.[1]);
    const why = error?.name === "SsrfBlockedError" ? "is not a public page" : REFUSED[code] || (code ? `answered with an error (${code})` : /Timed out/.test(error?.message || "") ? "took too long to answer" : "could not be opened");
    return { ...page, note: why };
  }
  const { free, ...found } = parsePage(html, url);
  const read = { ...page, ...found, site: found.site || page.site };
  if (!free && read.words < 400) return { ...read, status: "thin", note: "is behind a paywall: only its opening can be read" };
  if (read.words < MIN_PAGE_WORDS) return { ...read, status: "thin", note: `has only ${read.words} readable words` };
  return { ...read, status: "read" };
}
