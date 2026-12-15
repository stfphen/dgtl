// Culture Engine — the advisor: an editorial gate in front of scoring.
//
// Scoring answers "how good is this story for the desk?". The advisor answers
// the question before it: "is this a story for this desk at all?". It reads
// each item by itself, never by where it came from:
//
//   format   sponsored posts, shopping and gift guides, newsletter roundups,
//            event and session listings, and a publisher's news about itself
//            are not stories: filtered out. Podcast episodes wait for a person.
//   lane     the item's own title and lede must name the desk's topics. The
//            topics come from the desk's own categories and scoring keywords,
//            so every desk, imported ones included, is covered with no setup.
//            Words that fit any story ("new", "price", "launch") and place
//            names alone never put a story in the lane.
//   tags     an item's categories come from its own text. They used to be
//            copied from its source, so everything a business feed tagged
//            "toronto" brought in scored and routed as a Toronto story.
//   cluster  the same story from a second source is filtered out and linked
//            to the first.
//
// Verdicts: pass (a run may package it), hold (waits for a person; a run never
// packages it) and reject (filtered out of the feed's picks). Nothing is
// deleted, and a person can keep any story. The gate is rules, not a model, so
// it works with no AI key; when a model scores, it may hold a story the rules
// passed, never pass one they filtered.
//
// The source audit (auditSource) reads the same verdicts back per source, with
// what Review approved and rejected, and suggests which feeds to pause.

import { DEFAULT_CULTURE_SETTINGS } from "./settings.js";

export const GATE_VERSION = 1;
export const VERDICTS = ["pass", "hold", "reject"];
export const FORMATS = ["story", "sponsored", "deal", "roundup", "listing", "housekeeping", "podcast"];

export const FORMAT_LABELS = Object.freeze({
  sponsored: "Sponsored or paid content",
  deal: "Shopping, deals or a gift guide",
  roundup: "A newsletter or roundup, not one story",
  listing: "An event, session or webinar listing",
  housekeeping: "The publisher's news about itself",
  podcast: "A podcast episode"
});

// What a filtered or held story is filed under, for the feed and the audit.
export const REASON_LABELS = Object.freeze({
  ...FORMAT_LABELS,
  off_lane: "Off the desk's topics",
  weak_fit: "Too little on the desk's topics",
  duplicate: "Same story as one already in the feed",
  blocked: "Names a term the desk blocks",
  model: "Held by the model",
  short_post: "Too short to carry a post",
  kept: "Kept by you"
});

// ---------------------------------------------------------------------------
// Vocabulary
// ---------------------------------------------------------------------------

// Words that turn up in stories on any subject. Scoring still counts them; they
// never put a story in a desk's lane on their own. A desk that does mean one
// lists it in culture.gate.laneTerms.
export const GENERIC_TERMS = Object.freeze([
  "new", "first", "best", "worst", "top", "why", "how", "how to", "what", "who", "data", "report", "study", "survey",
  "update", "updates", "feature", "features", "launch", "launches", "launched", "rollout", "open", "opens", "opening",
  "now open", "sale", "sales", "price", "prices", "record", "records", "deadline", "apply", "applications", "award",
  "awards", "prize", "advice", "practice", "funding", "edition", "acquire", "acquisition", "commission", "studio",
  "print", "plan", "level", "setup", "loss", "risk", "lesson", "learn", "mistake", "emotion", "chart", "score", "points",
  "city", "fit", "style", "travel", "hotel", "destination", "collab", "capsule", "drop", "culture", "viral", "trend",
  "trends", "fans", "community", "moment", "brand", "growth", "campaign", "audience", "engagement", "future", "should",
  "debate", "vs", "dead", "rank", "comeback", "goat", "young", "compete", "rookie", "discipline", "patience",
  "psychology", "strategy", "playbook", "visual", "video", "photo", "design", "packaging", "subscriber", "followers",
  "entrepreneur", "opportunit", "call to", "call for", "calls for", "submission", "workshop", "mentorship",
  "professional development", "emerging", "portfolio", "sold for", "buyer", "the open", "release", "news", "story",
  "people", "world", "life", "family", "money", "business", "company", "companies", "industry", "market", "deal",
  "deals", "today", "live", "official", "event", "events", "local", "ad", "ads", "plus", "pro", "platform", "platforms",
  "content", "creative", "social", "economy", "economic"
]);

// A desk's lane lines are its plainest statement of what it covers, so their
// words count as topics too, less these (and the generic words above).
const LANE_STOP = new Set(("and or the a an of to in on for with at by from as its it is are be into about their his her them they " +
  "what why how who where when which that this these those then than there here first worth ones one new big up us we our you your " +
  "moved moves sets set week weeks changes things people working work works build building start see doing made makes spirit " +
  "playful upcoming news headlines reported advised angle planning families family business industry scene games game york " +
  "more most other others every each across between through without within shared shares sneak peeks peek community moving access strength internationally mobile spot cycle cycles job jobs " +
  "threshold thresholds closure closures sets").split(" "));

// Places set where a story happens, not what it is about. They tag a story
// (a Toronto category) and add to a fit that is already there, but a story that
// only names a place is not on the desk's topics. A desk whose every topic is a
// place (a city desk) gets them back as topics.
export const PLACE_TERMS = Object.freeze([
  "toronto", "gta", "ontario", "canada", "canadian", "canadians", "quebec", "montreal", "vancouver", "calgary", "ottawa",
  "edmonton", "winnipeg", "halifax", "6ix", "the 6", "the six", "scarborough", "mississauga", "brampton", "etobicoke",
  "north york", "markham", "downtown", "new york", "nyc", "brooklyn", "los angeles", "london", "paris", "tokyo",
  "berlin", "miami", "chicago", "atlanta", "houston", "philippines", "filipino", "pinoy", "manila", "colombia",
  "medellin", "bogota", "dubai", "uae", "portugal", "europe", "european", "asia", "africa", "america", "american",
  "usa", "uk", "global", "international"
]);

// Topic words for the engine's default categories (lib/settings.js). A desk
// that files stories under its own categories gets its words from its own
// scoring keywords instead; culture.gate.categoryTerms replaces either.
export const DEFAULT_CATEGORY_TERMS = Object.freeze({
  creator_economy: ["creator", "creators", "influencer", "youtuber", "streamer", "tiktoker", "content creator", "ugc", "monetiz", "creator fund", "brand deal", "patreon", "substack", "twitch", "mrbeast"],
  influencer_marketing: ["influencer", "creator marketing", "creator partnership", "brand ambassador", "affiliate", "ugc", "creator campaign", "brand deal"],
  brand_campaigns: ["ad campaign", "advertising campaign", "brand campaign", "marketing campaign", "rebrand", "brand partnership", "collaboration", "commercial", "activation", "super bowl ad", "marketing stunt", "mascot", "sponsorship", "brands", "super bowl", "brand refresh", "campaign trail", "tagline"],
  social_platforms: ["tiktok", "instagram", "youtube", "google", "threads", "snapchat", "facebook", "meta", "linkedin", "pinterest", "reddit", "bluesky", "twitter", "algorithm", "reels", "shorts", "social media", "social platform"],
  ai_tech: ["ai", "artificial intelligence", "generative", "genai", "openai", "chatgpt", "anthropic", "claude", "gemini", "llm", "agentic", "ai agent", "machine learning", "copilot"],
  marketing_industry: ["marketing", "marketer", "cmo", "advertis", "adtech", "ad tech", "programmatic", "media buying", "ad spend", "agency", "agencies", "wpp", "omnicom", "publicis", "dentsu", "havas", "retail media", "martech", "ad business", "ad revenue", "ad sales", "ad market", "advertiser"],
  music_business: ["music", "musician", "album", "mixtape", "record label", "streaming", "spotify", "apple music", "tour", "rapper", "singer", "songwriter", "grammy", "billboard chart"],
  entertainment: ["film", "movie", "tv", "netflix", "hollywood", "celebrity", "box office", "disney", "hbo", "oscar", "emmy", "streaming service", "series"],
  design_creative: ["designer", "graphic design", "typography", "typeface", "logo", "visual identity", "brand identity", "creative director", "art direction", "illustration", "illustrator", "packaging design", "rebrand", "artist"],
  streetwear_fashion: ["streetwear", "fashion", "sneaker", "menswear", "womenswear", "runway", "colorway", "apparel", "luxury", "capsule collection", "nike", "adidas", "supreme"],
  internet_culture: ["meme", "internet", "online", "fandom", "gen z", "aesthetic", "trending", "discourse", "lore", "aura"],
  toronto: ["toronto", "gta", "ontario", "canada", "canadian", "6ix"],
  startups_growth: ["startup", "startups", "founder", "founders", "funding round", "raises", "raised", "series a", "series b", "seed round", "venture capital", "vc", "ipo", "acquires", "valuation", "unicorn", "accelerator", "scale-up"]
});

const norm = (term) => String(term || "").replace(/[’‘]/g, "'").trim().toLowerCase();
const escapeRe = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const patterns = new Map();

/**
 * A term matches at the start of a word ("advertis" finds "advertising"; "gallery"
 * finds "galleries"). Short terms, terms ending in a digit and terms written with
 * a trailing space ("fed ") match whole words only ("ai" is not "aim").
 * `inflect`: the whole word or its plural only, for words lifted from the lane's
 * prose ("call" finds "calls", never "called").
 */
export function termPattern(raw, { inflect = false } = {}) {
  const key = `${raw}\u0000${inflect ? 1 : 0}`;
  let pattern = patterns.get(key);
  if (pattern) return pattern;
  const term = norm(raw);
  const whole = inflect || term.length <= 3 || /\s$/.test(String(raw)) || /\d$/.test(term);
  let body = term.length > 4 && term.endsWith("y") ? `(?:${escapeRe(term)}|${escapeRe(term.slice(0, -1))}ies)` : escapeRe(term);
  if (inflect && !body.startsWith("(?:")) body = `${body}(?:s|es)?`;
  const start = /^[a-z0-9]/.test(term) ? "\\b" : "";
  const end = whole && /[a-z0-9]$/.test(term) ? "\\b" : "";
  pattern = new RegExp(`${start}${body}${end}`, "i");
  patterns.set(key, pattern);
  return pattern;
}

const hit = (text, term, vocab = null) => termPattern(term, { inflect: Boolean(vocab?.wordOnly?.has(term)) }).test(text);

const usesDefaultDimensions = (settings) =>
  settings.dimensions.map((d) => d.key).join() === DEFAULT_CULTURE_SETTINGS.dimensions.map((d) => d.key).join();

const vocabCache = new WeakMap();

/**
 * The words this desk is about, from its own config:
 *   categories  category -> terms that file a story under it
 *   topics      terms that put a story in the lane
 *   places      place names (they add to a fit, never make one)
 *   block       terms that filter a story out
 */
export function deskVocabulary(settings) {
  const cached = vocabCache.get(settings);
  if (cached) return cached;
  const gate = settings.gate || DEFAULT_CULTURE_SETTINGS.gate;
  const strong = new Set((gate.laneTerms || []).map(norm));
  const generic = new Set(GENERIC_TERMS.map(norm));
  const places = new Set(PLACE_TERMS.map(norm));
  const keep = (term) => term && (strong.has(term) || !generic.has(term));

  // A scoring dimension's keywords file a story under the first category it lists.
  const derived = {};
  if (!usesDefaultDimensions(settings)) {
    for (const d of settings.dimensions) {
      if (d.kind !== "keywords" || !d.categories?.length || !d.keywords?.length) continue;
      (derived[d.categories[0]] ||= []).push(...d.keywords);
    }
  }
  const categories = {};
  for (const cat of settings.categories) {
    const own = gate.categoryTerms?.[cat];
    const terms = own?.length ? own : [...(DEFAULT_CATEGORY_TERMS[cat] || []), ...(derived[cat] || [])];
    categories[cat] = [...new Set(terms.map(norm).filter(keep))];
  }

  // The lane: every category's terms, the keywords of weighted dimensions that
  // name no category (a desk's "the work and the artist"), the desk's own extra
  // terms and its name.
  const fed = new Set(settings.dimensions.filter((d) => d.kind === "max_of" && d.weight > 0).flatMap((d) => d.maxOf));
  const lane = new Set(Object.values(categories).flat());
  for (const d of settings.dimensions) {
    if (d.kind !== "keywords" || d.categories?.length) continue;
    if (d.weight >= 10 || fed.has(d.key)) for (const k of d.keywords) lane.add(norm(k));
  }
  for (const term of gate.laneTerms || []) lane.add(norm(term));
  // Words from the lane's prose match as whole words only; a configured term
  // keeps its prefix match.
  const wordOnly = new Set();
  for (const word of laneWords(settings.lane)) {
    if (!lane.has(word)) wordOnly.add(word);
    lane.add(word);
  }
  const all = [...lane].filter(keep);
  let topics = all.filter((t) => !places.has(t));
  let placeTerms = all.filter((t) => places.has(t));
  if (!topics.length) [topics, placeTerms] = [placeTerms, []];
  // The desk's own name in a story is its own news. Short names ("Yang") are
  // too often someone else's to count.
  const name = norm(settings.brand?.name);
  const own = name.length >= 5 && !generic.has(name) ? [name] : [];

  const vocab = { categories, topics, places: placeTerms, own, wordOnly, block: (gate.blockTerms || []).map(norm).filter(Boolean) };
  vocabCache.set(settings, vocab);
  return vocab;
}

/**
 * The single words of a desk's lane lines, singular, without what the line
 * rules out ("spot crypto (never coins, tokens or memecoins)" gives "spot" and
 * "crypto", not "coins").
 */
export function laneWords(lines = []) {
  const words = new Set();
  for (const line of lines) {
    const text = norm(line)
      .replace(/\((?:never|no|not)\b[^)]*\)/g, " ")
      .replace(/\b(?:never|no|not|except|without)\b[^,.;:()]*/g, " ");
    for (let word of text.split(/[^a-z0-9&'-]+/)) {
      word = word.replace(/^['-]+|['-]+$/g, "").replace(/'s$/, "");
      if (word.length < 2 || LANE_STOP.has(word)) continue;
      if (word.length > 4 && word.endsWith("ies")) word = `${word.slice(0, -3)}y`;
      else if (/(ch|sh|x|ss)es$/.test(word)) word = word.slice(0, -2);
      else if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) word = word.slice(0, -1);
      if (!LANE_STOP.has(word)) words.add(word);
    }
  }
  return [...words];
}

// Of two matched terms, the longer one wins: "public art" and "art" are one hit.
function distinct(terms) {
  return terms.filter((t) => !terms.some((o) => o !== t && o.length > t.length && o.includes(t)));
}

/**
 * How far an item's own title and lede sit inside the desk's topics, 0-10: a
 * topic in the headline counts 2, one in the opening 1. `topical` is what the
 * gate checks; a place adds 1 to `fit` for ranking, never to `topical`. The
 * desk's own name counts as a full fit.
 */
export function laneFit({ title = "", lede = "" }, vocab, { minFit = 2 } = {}) {
  const inTitle = distinct(vocab.topics.filter((t) => hit(title, t, vocab)));
  const inLede = distinct(vocab.topics.filter((t) => !inTitle.includes(t) && hit(lede, t, vocab))).filter((t) => !inTitle.some((o) => o.includes(t)));
  const places = distinct(vocab.places.filter((t) => hit(title, t, vocab) || hit(lede, t, vocab)));
  const own = (vocab.own || []).filter((t) => hit(title, t) || hit(lede, t));
  let topical = inTitle.length * 2 + inLede.length;
  if (own.length) topical = Math.max(topical, minFit);
  const fit = topical + (topical > 0 && places.length ? 1 : 0);
  return { fit: Math.min(10, fit), topical: Math.min(10, topical), terms: [...new Set([...own, ...inTitle, ...inLede])], titleTerms: inTitle, places };
}

/** The desk's categories this item's own text names. */
export function tagCategories({ title = "", lede = "" }, vocab) {
  const text = `${title}\n${lede}`;
  return Object.entries(vocab.categories)
    .filter(([, terms]) => terms.some((t) => hit(text, t)))
    .map(([cat]) => cat);
}

// ---------------------------------------------------------------------------
// Format: is it a story at all?
// ---------------------------------------------------------------------------

const URL_RULES = [
  ["sponsored", /\/(sponsored|sponsored-content|sponsor-content|partner-content|paid-post|paid-content|brandvoice|brand-voice|brand-studio|brandstudio|advertorial|promoted|branded-content|presented-by)(\/|$)/],
  ["deal", /\/(deals?|gift-guides?|gift-ideas|coupons?|promo-codes?|shopping-guides?|buying-guides?)(\/|$)/],
  ["deal", /(^|[/-])(where-to-buy|gift-guide|best-deals|deal-alert|on-sale|price-drop|promo-code|coupon-code)(-|\/|$)/],
  ["podcast", /\/(podcasts?|episodes?)(\/|$)/]
];

const TITLE_RULES = [
  ["sponsored", /^(sponsored|paid post|paid content|partner content|advertorial|promoted|presented by|brought to you by)\b/i],
  ["sponsored", /[[(]\s*(sponsored|paid post|partner content|ad)\s*[\])]/i],
  ["sponsored", /\|\s*sponsored\b/i],
  ["deal", /\bgift guide\b/i],
  ["deal", /\s[-–]\s*for sale$/i],
  ["deal", /\bgifts? (for|ideas|under|to give|to buy)\b/i],
  ["deal", /\b\d+\s+(?:[\w'-]+\s+){0,3}gifts\b/i],
  ["deal", /\bdeals? (alert|of the day)\b/i],
  ["deal", /\b(best|top) (black friday|cyber monday|prime day|holiday|boxing day) deals\b/i],
  ["deal", /\b\d{1,2}% off\b/i],
  ["deal", /\bon sale (now|for|at)\b/i],
  ["deal", /\b(?:where|how) to (?:buy|shop|cop)\b/i],
  ["deal", /\bis a must-have\b|\bmust-have (gift|gadget|accessor|item|product)/i],
  ["deal", /\b(promo|discount|coupon) codes?\b/i],
  ["deal", /\bthe (best|cheapest) .{2,60} (you can buy|to buy|for the money|you can find|is the cheapest)\b/i],
  ["listing", /\bwatch (every|all|the full|all the) (sessions?|keynotes?|panels?|talks?)\b/i],
  ["listing", /\bwebinar\b/i],
  ["listing", /\bregister (now|today|here)\b/i],
  ["listing", /\bsave the date\b/i],
  ["listing", /\blive ?blog\b/i],
  ["listing", /\bhow to watch\b/i],
  ["listing", /\btickets (are )?(on sale|available)\b/i],
  ["roundup", /\bbriefing\s*:/i],
  ["roundup", /^(the )?(daily|weekly|morning|evening|monthly|weekend) (brief|briefing|digest|round-?up|recap|newsletter|wrap(-?up)?)\b/i],
  ["roundup", /\b(this|last) week'?s (top|best|biggest)\b/i],
  ["roundup", /\bweek in review\b/i],
  ["roundup", /\bround-?up\b/i],
  ["roundup", /^have you heard\?/i],
  ["roundup", /\bwhat we'?re (reading|watching|listening to)\b/i],
  ["roundup", /^[^:]{0,40}\bnewsletter\s*[:|]/i],
  ["podcast", /^(podcast|episode \d+|ep\.?\s?\d+)\b/i],
  ["podcast", /\bpodcast\s*[:|]/i],
  ["podcast", /\|\s*podcast\b/i]
];

const LEDE_RULES = [
  ["sponsored", /\bthis (article|post|story|content|piece|series) (is|was) (sponsored|paid for|produced (by|in partnership with)|presented by|brought to you by|created in partnership with)\b/i],
  ["sponsored", /^\s*(sponsored|paid post|advertisement|partner content|sponsored content)\b/i],
  ["deal", /\b(we|our editors) (may )?(earn|receive) (a )?(commission|share of sales|affiliate)/i]
];

// A publisher's news about itself: its own name in the title next to one of these.
const SELF_NEWS = /\b(founder|co-?founder|editor|editor-at-large|editor-in-chief|editors|masthead|newsroom|joins|joined|hires|hired|appoints|appointed|steps down|stepping down|transitions|subscribe|subscription|membership|entries|nominations|tickets|webinar|newsletter|podcast)\b/i;

function selfNames(names) {
  return [...new Set(names.map((n) => norm(n).replace(/\s*\((youtube|podcast|rss|feed)\)$/i, "").trim()).filter((n) => n.length >= 4))];
}

function urlPath(url) {
  try {
    return new URL(url).pathname.toLowerCase();
  } catch {
    return "";
  }
}

const UNTITLED_PLATFORMS = ["bluesky", "mastodon", "instagram"];
const wordCount = (text) => String(text || "").split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
const quote = (text) => `“${String(text).trim().slice(0, 60)}”`;

/** What kind of item this is: "story", or the reason it is not one, with what gave it away. */
export function detectFormat({ title = "", url = "", lede = "", sourceNames = [] }) {
  const path = urlPath(url);
  for (const [format, rule] of URL_RULES) {
    const m = rule.exec(path);
    if (m) return { format, why: `the link is under ${m[0].replace(/^[-]/, "/").replace(/-$/, "")}` };
  }
  for (const [format, rule] of TITLE_RULES) {
    const m = rule.exec(title);
    if (m) return { format, why: `the headline says ${quote(m[0])}` };
  }
  const head = lede.slice(0, 400);
  for (const [format, rule] of LEDE_RULES) {
    const m = rule.exec(head);
    if (m) return { format, why: `the text says ${quote(m[0])}` };
  }
  const own = selfNames(sourceNames).find((name) => title.toLowerCase().includes(name));
  if (own && SELF_NEWS.test(title)) return { format: "housekeeping", why: `the headline is about ${own} itself` };
  return { format: "story", why: "" };
}

// ---------------------------------------------------------------------------
// Same story, second source
// ---------------------------------------------------------------------------

const STOP = new Set(("the a an and or of to in on for with at by from is are was were be been it its as this that these those how why what who " +
  "new now after before over into about your you we our their his her they more most than just will can has have had not no up out " +
  "here heres says said get gets got one two three via amid").split(" "));

const stem = (word) => (word.length > 4 ? word.replace(/(ing|ed|es|s)$/, "") : word);

/** A headline's content words, lower-case and lightly stemmed. */
export function titleTokens(title) {
  const words = String(title || "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9$%]+/g, " ").split(" ");
  return [...new Set(words.filter((w) => w.length > 1 && !STOP.has(w)).map(stem))];
}

/**
 * Two headlines about one story: at least three content words shared, carrying
 * most of the shorter headline's weight. `weight` makes a word every headline
 * in the window uses ("Fed", "weekly") count for less than a rare one
 * ("thumbnails"), so "Euro eyes weekly loss amid hawkish Fed outlook" and
 * "Gold heads for weekly loss amid hawkish Fed outlook" stay two stories, and
 * so do two headlines whose subjects differ.
 */
export function sameStory(a, b, weight = () => 1) {
  const ta = Array.isArray(a) ? a : titleTokens(a);
  const tb = Array.isArray(b) ? b : titleTokens(b);
  if (ta.length < 3 || tb.length < 3) return false;
  const shared = ta.filter((w) => tb.includes(w));
  if (shared.length < 3) return false;
  // Headlines lead with their subject: one of the first three words of each
  // must be shared, or two stories in the same words are about two things.
  if (!shared.some((w) => ta.indexOf(w) < 3 && tb.indexOf(w) < 3)) return false;
  const shorter = ta.length <= tb.length ? ta : tb;
  const sum = (words) => words.reduce((n, w) => n + weight(w), 0);
  return sum(shared) / sum(shorter) >= 0.6;
}

/** The earlier item (from `recent`) that carries the same story, if any. */
export function findCluster(item, recent, { hours = 72 } = {}) {
  const tokens = titleTokens(item.title);
  const at = Date.parse(item.published_at || "") || Date.now();
  const window = recent.filter((other) => {
    if (other.id === item.id) return false;
    const when = Date.parse(other.published_at || other.discoveredAt || "") || at;
    return Math.abs(at - when) <= hours * 3_600_000;
  });
  const lists = window.map((other) => titleTokens(other.title));
  const df = new Map();
  for (const words of [tokens, ...lists]) for (const w of words) df.set(w, (df.get(w) || 0) + 1);
  const n = lists.length + 1;
  const weight = (w) => Math.log((n + 1) / ((df.get(w) || 0) + 1)) + 1;
  for (let i = 0; i < window.length; i += 1) if (sameStory(tokens, lists[i], weight)) return window[i];
  return null;
}

// ---------------------------------------------------------------------------
// The verdict
// ---------------------------------------------------------------------------

const RANK = { pass: 0, hold: 1, reject: 2 };
const worst = (a, b) => (RANK[b] > RANK[a] ? b : a);

/** The title and the first lines of the body, as the advisor reads them. */
export function itemReading(item) {
  const clean = (text) => String(text || "").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
  const lede = clean(`${item.raw_excerpt || ""} ${String(item.raw_text || "").slice(0, 600)}`).slice(0, 1000);
  return { title: clean(item.title), lede };
}

/**
 * The advisor's call on one item for one desk. Pure: the caller stores it.
 *   cluster   an earlier item with the same story (findCluster), if any
 *   manual    a link a person imported: kept, with any warning noted
 */
/**
 * `tracks` is set for a source that follows a person (lib/social.js):
 *   { kind: "account", person, names, platform }
 *                                        their own feed: every post is theirs, so it fits;
 *                                        a Bluesky, Mastodon or Instagram post too short to say anything does not
 *   { kind: "mentions", person, names }  a news search for them: it must name them
 *   { kind: "search", query }            a news search for a phrase: the desk's topics decide
 * Format, block and duplicate rules apply to all of them.
 */
export function reviewItem(item, settings, { cluster = null, manual = false, sourceNames = [], sourceTags = [], trusted = false, doubted = false, tracks = null } = {}) {
  const gate = settings.gate || DEFAULT_CULTURE_SETTINGS.gate;
  const vocab = deskVocabulary(settings);
  const reading = itemReading(item);
  const { format, why } = detectFormat({ ...reading, url: item.original_url || item.canonical_url, sourceNames: [...sourceNames, item.source_name].filter(Boolean) });
  const fit = laneFit(reading, vocab, { minFit: gate.minFit });
  // A feed that nearly always fits the desk (feedStanding "trusted") gets the
  // benefit of the doubt on a story that names one of its topics once, never on
  // none. One that rarely fits ("doubted") needs one topic word more.
  const minFit = trusted && fit.terms.length ? Math.max(1, gate.minFit - 1) : doubted ? gate.minFit + 1 : gate.minFit;
  const person = tracks && tracks.kind !== "search" ? tracks.person : null;
  const named = person ? (tracks.names || [person]).find((n) => hit(reading.title, n) || hit(reading.lede, n)) : null;
  const followed = person && (tracks.kind === "account" || named);
  if (named && !fit.terms.includes(norm(named))) fit.terms.unshift(norm(named));
  // A source's tag stays only where the text cannot check it (a desk category
  // with no words of its own, e.g. a forex feed's "forex") and the story is in
  // the lane anyway. Any tag the text can check, it must.
  const unverifiable = fit.topical >= minFit ? sourceTags.filter((t) => vocab.categories[t] && !vocab.categories[t].length) : [];
  const categories = [...new Set([...tagCategories(reading, vocab), ...unverifiable])];
  const reasons = [];
  let verdict = "pass";
  let code = "fits";

  const flag = (v, c, text) => {
    if (RANK[v] > RANK[verdict] || (RANK[v] === RANK[verdict] && code === "fits")) code = c;
    verdict = worst(verdict, v);
    reasons.push(text);
  };

  if (gate.enabled === false) {
    return { v: GATE_VERSION, verdict: "pass", code: "fits", format, reasons: ["The advisor is off for this desk."], terms: fit.terms, places: fit.places, fit: fit.fit, categories, clusterOf: null, override: false };
  }
  const blocked = vocab.block.find((t) => hit(reading.title, t) || hit(reading.lede, t));
  if (blocked) flag("reject", "blocked", `Names ${quote(blocked)}, which this desk blocks.`);
  if (format !== "story") {
    const v = gate.reject.includes(format) ? "reject" : gate.hold.includes(format) ? "hold" : "pass";
    if (v !== "pass") flag(v, format, `${FORMAT_LABELS[format]}: ${why}.`);
  }
  // Only posts with no title of their own (Bluesky, Mastodon, Instagram) can be too short to
  // carry a graphic: a video or a newsletter issue has a title that says what it is.
  if (person && tracks.kind === "account" && UNTITLED_PLATFORMS.includes(tracks.platform) && wordCount(`${reading.lede || reading.title}`) < 8) {
    flag("reject", "short_post", `A post too short to carry a graphic (${quote(reading.title)}).`);
  } else if (person && tracks.kind === "mentions" && !named) {
    flag("reject", "off_lane", `Does not name ${person}, whom this search follows.`);
  } else if (!followed && fit.topical < minFit) {
    if (!fit.terms.length && !fit.places.length) flag("reject", "off_lane", `Off the desk's topics: nothing in the headline or opening names what ${settings.desk} covers.`);
    else if (!fit.terms.length) flag("reject", "off_lane", `Only a place (${fit.places.join(", ")}): nothing on what ${settings.desk} covers.`);
    else flag("reject", "weak_fit", `Too little on the desk's topics: only ${fit.terms.map(quote).join(", ")}${doubted ? ", from a feed that rarely fits this desk" : " in the opening"}.`);
  }
  if (cluster) flag("reject", "duplicate", `Same story as ${quote(cluster.title)}${cluster.source_name ? ` from ${cluster.source_name}` : ""}.`);
  if (verdict === "pass" && followed) {
    reasons.push(tracks.kind === "account" ? `A post by ${person}, whom this desk follows.` : `Names ${person}, whom this desk follows.`);
  } else if (verdict === "pass") {
    const lean = fit.topical < gate.minFit ? " One topic word, from a feed that nearly always fits this desk." : "";
    reasons.push(fit.terms.length ? `Fits on ${fit.terms.slice(0, 6).join(", ")}${fit.places.length ? ` (${fit.places.slice(0, 2).join(", ")})` : ""}.${lean}` : "Fits the desk.");
  }
  if (manual && verdict !== "pass") {
    reasons.unshift("Imported by you, so it stays in the picks. The advisor would have said:");
    verdict = "pass";
    code = "kept";
  }
  return {
    v: GATE_VERSION,
    verdict,
    code,
    format,
    reasons,
    terms: fit.terms,
    places: fit.places,
    fit: fit.fit,
    categories,
    clusterOf: cluster ? { id: cluster.id, title: cluster.title, source: cluster.source_name || null } : null,
    override: false
  };
}

/** A person's call on a filtered or held story: it joins the picks. */
/** Graphics imported finished (lib/finished.js) are the person's own work: the advisor does not judge them. */
export function finishedGate() {
  return { v: GATE_VERSION, format: "story", terms: [], places: [], fit: 0, categories: [], clusterOf: null, verdict: "pass", code: "kept", override: true, reasons: ["Imported as finished graphics: the advisor does not judge work made outside the engine."] };
}

export function keepItem(gate) {
  const before = gate?.reasons?.length ? ` The advisor had said: ${gate.reasons.join(" ")}` : "";
  return { ...(gate || { v: GATE_VERSION, format: "story", terms: [], places: [], fit: 0, categories: [], clusterOf: null }), verdict: "pass", code: "kept", override: true, reasons: [`Kept by you.${before}`] };
}

/** A model's read, applied after scoring: it can hold what the rules passed, never pass what they filtered. */
export function applyModelRead(gate, read) {
  if (!gate || gate.override || gate.code === "kept" || gate.verdict !== "pass" || !read) return gate;
  const notStory = read.story_type && read.story_type !== "story";
  if (!notStory && read.on_lane !== false) return gate;
  const what = notStory ? (FORMAT_LABELS[read.story_type] || "not a story").toLowerCase() : "off the desk's topics";
  return { ...gate, verdict: "hold", code: "model", reasons: [`The model read it as ${what}${read.note ? `: ${read.note}` : "."}`, ...gate.reasons] };
}

// ---------------------------------------------------------------------------
// The source audit
// ---------------------------------------------------------------------------

/**
 * One source's record on this desk, and what the advisor makes of it. Only a
 * suggestion: nothing here pauses a source.
 *   stat: { checked, passed, held, rejected, unchecked, reasons: {code: n}, approved, declined, isActive, lastError }
 */
/**
 * What a feed has shown about itself on this desk, once 8 or more of its
 * stories were read: "trusted" when 60% or more fit, "doubted" under 25%,
 * otherwise null. lib/pipeline.js passes it to reviewItem.
 */
export function feedStanding(stat) {
  if (!stat || stat.checked < 8) return null;
  const rate = stat.passed / stat.checked;
  return rate >= 0.6 ? "trusted" : rate < 0.25 ? "doubted" : null;
}

export function trustedSource(stat) {
  return feedStanding(stat) === "trusted";
}

export function auditSource(stat) {
  const checked = stat.checked || 0;
  const passed = stat.passed || 0;
  const passRate = checked ? passed / checked : null;
  const topReason = Object.entries(stat.reasons || {}).filter(([code]) => code !== "fits" && code !== "kept").sort((a, b) => b[1] - a[1])[0];
  const mostly = topReason && topReason[1] >= Math.max(3, (checked - passed) / 2) ? ` Most of the rest: ${(REASON_LABELS[topReason[0]] || topReason[0]).toLowerCase()}.` : "";
  const out = { passRate, suggestPause: false, tone: "neutral", note: "" };
  if (stat.lastError) return { ...out, tone: "error", note: `Failing when last read: ${stat.lastError}` };
  if (checked < 8) return { ...out, note: checked ? `${passed} of ${checked} fit so far: too few to judge.` : "Nothing checked yet." };
  if ((stat.declined || 0) >= 3 && !stat.approved) {
    return { ...out, tone: "warning", suggestPause: stat.isActive !== false, note: `Every graphic from it was rejected in Review (${stat.declined}). ${passed} of ${checked} stories fit.${mostly}` };
  }
  if (passRate < 0.15) {
    const active = stat.isActive !== false;
    return { ...out, tone: "warning", suggestPause: active, note: `Low fit: ${passed} of ${checked} stories fit this desk.${mostly}${active ? " Pausing it would cut the noise." : ""}` };
  }
  if (trustedSource(stat)) return { ...out, tone: "success", note: `Strong fit: ${passed} of ${checked} stories fit${stat.approved ? `, ${stat.approved} graphic${stat.approved === 1 ? "" : "s"} approved` : ""}.` };
  return { ...out, note: `${passed} of ${checked} stories fit.${mostly}` };
}
