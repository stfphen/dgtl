// Culture Engine — per-tenant settings, read from the tenant config's `culture` block.
//
// The engine researches a tenant's lane, scores what it finds for that tenant's
// audience, writes copy in that tenant's voice and renders graphics in that
// tenant's brand. Every one of those is config. The defaults below are DGTL's
// (the default brand), and a tenant only needs `culture: { enabled: true }` to
// inherit them. A tenant with its own lane (DMTV: Toronto hip-hop, nightlife,
// streetwear) carries its own block in lib/tenants/<slug>.js, so nothing in
// lib/culture/ names a client.
//
// The engine is opt-in: a tenant without `culture.enabled === true` is off.
// That flag is the toggle — DMTV's block ships with `enabled: false` until its
// own engine is finished.

import { DGTL_TOKENS, ensureContrast, isHex, readableForeground } from "./vendor/brandKit.js";

export const ASSET_TYPES = ["post", "quote_card", "carousel"];
export const CAPTION_PLATFORMS = ["instagram", "linkedin", "tiktok", "youtube_shorts", "x", "story"];
export const TEMPLATE_PACKS = ["dgtl_editorial", "flyer_square", "atlas_editorial"];
export const SIGNALS = ["sends", "saves", "comments"];

// Scoring dimension kinds. "keywords" is the general case; the rest are fixed
// signals every lane needs (how fresh, how safe, how clear the rights are).
export const DIMENSION_KINDS = ["keywords", "freshness", "brand_safety", "rights_safety", "max_of"];

const DGTL_LANE = [
  "creator economy and influencer marketing",
  "brand campaigns and brand-culture collaborations",
  "social platform changes (algorithms, features, monetization)",
  "short-form content, UGC and creative trends",
  "marketing and advertising industry moves",
  "AI in creative and marketing work",
  "music and entertainment business (rollouts, artist marketing)",
  "Toronto and Canadian business, startups and the creative scene"
];

const DGTL_CATEGORIES = [
  "creator_economy",
  "influencer_marketing",
  "brand_campaigns",
  "social_platforms",
  "ai_tech",
  "marketing_industry",
  "music_business",
  "entertainment",
  "design_creative",
  "streetwear_fashion",
  "internet_culture",
  "toronto",
  "startups_growth"
];

// Weights sum to 100 (validated). Keyword lists are lower-case substrings.
const DGTL_DIMENSIONS = [
  {
    key: "culture_fit",
    label: "Culture fit",
    weight: 15,
    base: 4,
    hitWeight: 1,
    keywords: ["culture", "viral", "trend", "fans", "community", "moment", "collab", "drop", "launch"],
    categories: ["internet_culture", "entertainment", "streetwear_fashion", "music_business"],
    categoryBoost: 2
  },
  {
    key: "audience_fit",
    label: "Audience fit (founders, marketers, brands, creators)",
    weight: 15,
    base: 4,
    hitWeight: 1,
    keywords: ["brand", "marketing", "creator", "growth", "campaign", "audience", "engagement", "agency", "startup"],
    categories: ["brand_campaigns", "marketing_industry", "creator_economy", "startups_growth"],
    categoryBoost: 2
  },
  {
    key: "brand_marketing",
    label: "Brand and marketing relevance",
    weight: 10,
    base: 3,
    hitWeight: 1.5,
    keywords: ["campaign", "brand", "ad ", "ads", "advertis", "sponsor", "partnership", "rebrand", "commercial", "activation"],
    categories: ["brand_campaigns", "marketing_industry"],
    categoryBoost: 3
  },
  {
    key: "creator_economy",
    label: "Creator economy relevance",
    weight: 10,
    base: 3,
    hitWeight: 1.5,
    keywords: ["creator", "influencer", "ugc", "tiktok", "youtube", "instagram", "monetiz", "subscriber", "followers", "podcast"],
    categories: ["creator_economy", "influencer_marketing"],
    categoryBoost: 3
  },
  {
    key: "platform_tech",
    label: "Platform and tech shift",
    weight: 10,
    base: 3,
    hitWeight: 1.5,
    keywords: ["algorithm", "feature", "update", "rollout", " ai", "reels", "threads", "meta", "google", "openai", "launches"],
    categories: ["social_platforms", "ai_tech"],
    categoryBoost: 3
  },
  {
    key: "local_relevance",
    label: "Toronto and Canada relevance",
    weight: 5,
    base: 2,
    hitWeight: 2,
    keywords: ["toronto", "canada", "canadian", "ontario", "the 6", "6ix", "montreal", "vancouver"],
    categories: ["toronto"],
    categoryBoost: 3
  },
  { key: "freshness", label: "Freshness", weight: 10, kind: "freshness" },
  {
    key: "visual_potential",
    label: "Visual potential",
    weight: 5,
    base: 4,
    hitWeight: 1,
    keywords: ["design", "visual", "campaign", "video", "photo", "logo", "rebrand", "packaging"],
    categories: ["design_creative", "streetwear_fashion"],
    categoryBoost: 2,
    thumbnailBonus: 1
  },
  {
    key: "conversation_potential",
    label: "Conversation potential",
    weight: 5,
    base: 4,
    hitWeight: 1,
    keywords: ["debate", "backlash", "controvers", "vs", "why", "should", "future", "dead", "record"],
    categories: ["internet_culture", "social_platforms"],
    categoryBoost: 1
  },
  {
    key: "originality_opportunity",
    label: "Room for an original take",
    weight: 5,
    base: 5,
    hitWeight: 1,
    keywords: ["strategy", "lesson", "playbook", "how ", "why ", "data", "report", "study"],
    categories: ["marketing_industry", "creator_economy"],
    categoryBoost: 1
  },
  { key: "brand_safety", label: "Brand safety", weight: 5, kind: "brand_safety" },
  { key: "rights_safety", label: "Rights safety", weight: 5, kind: "rights_safety" }
];

const DGTL_RISK_KEYWORDS = [
  "arrest", "shooting", "killed", "died", "death", "lawsuit", "allegation", "leaked", "rumor", "rumour",
  "assault", "explicit", "scam", "fraud", "racist", "harass"
];

// The recurring series a package is routed into. `signal` is the engagement
// job the series is built for: sends (shareable), saves (reference), comments.
const DGTL_FRANCHISES = [
  { key: "the_signal", name: "The Signal", signal: "sends", cats: ["social_platforms", "ai_tech", "marketing_industry", "entertainment"], blurb: "Fast, factual: what just moved and why it matters." },
  { key: "dgtl_take", name: "DGTL Take", signal: "comments", cats: ["brand_campaigns", "marketing_industry", "internet_culture"], blurb: "An original read on what a move means for brands." },
  { key: "creator_watch", name: "Creator Watch", signal: "saves", cats: ["creator_economy", "influencer_marketing"], blurb: "Creator-economy moves worth studying." },
  { key: "campaign_breakdown", name: "Campaign Breakdown", signal: "saves", cats: ["brand_campaigns", "design_creative", "streetwear_fashion"], blurb: "How a campaign or drop was built, piece by piece." },
  { key: "platform_shift", name: "Platform Shift", signal: "saves", cats: ["social_platforms", "ai_tech"], blurb: "A platform change and what to do about it." },
  { key: "built_in_toronto", name: "Built in Toronto", signal: "comments", cats: ["toronto", "startups_growth", "music_business"], blurb: "Toronto business and creative scene." }
];

// Post layouts the package step may pick. Each maps onto a template in the
// pack (lib/culture/templates): "Take" is the opinion layout, anything else
// the news layout.
const DGTL_POST_FORMATS = ["Signal", "Take"];

const DGTL_HASHTAGS = {
  base: ["#DGTL"],
  byCategory: {
    creator_economy: "#creatoreconomy",
    influencer_marketing: "#influencermarketing",
    brand_campaigns: "#branding",
    social_platforms: "#socialmedia",
    ai_tech: "#ai",
    marketing_industry: "#marketing",
    music_business: "#musicbusiness",
    design_creative: "#design",
    streetwear_fashion: "#streetwear",
    toronto: "#toronto",
    startups_growth: "#startups"
  }
};

// Starting points, not an endorsement: verify each feed and its terms before
// relying on it. Loaded per tenant from the Sources tab ("Load starter sources").
const DGTL_STARTER_SOURCES = [
  { name: "Adweek", source_type: "rss", url: "https://www.adweek.com/feed/", platform: "adweek", category_tags: ["brand_campaigns", "marketing_industry"], priority_score: 8, reliability_score: 8, rights_risk_level: "low", default_attribution: "Adweek" },
  { name: "Marketing Dive", source_type: "rss", url: "https://www.marketingdive.com/feeds/news/", platform: "marketingdive", category_tags: ["marketing_industry", "brand_campaigns"], priority_score: 8, reliability_score: 8, rights_risk_level: "low", default_attribution: "Marketing Dive" },
  { name: "Digiday", source_type: "rss", url: "https://digiday.com/feed/", platform: "digiday", category_tags: ["marketing_industry", "social_platforms", "creator_economy"], priority_score: 7, reliability_score: 8, rights_risk_level: "low", default_attribution: "Digiday" },
  { name: "Social Media Today", source_type: "rss", url: "https://www.socialmediatoday.com/feeds/news/", platform: "socialmediatoday", category_tags: ["social_platforms", "creator_economy"], priority_score: 8, reliability_score: 7, rights_risk_level: "low", default_attribution: "Social Media Today" },
  { name: "Tubefilter", source_type: "rss", url: "https://www.tubefilter.com/feed/", platform: "tubefilter", category_tags: ["creator_economy", "influencer_marketing"], priority_score: 7, reliability_score: 7, rights_risk_level: "low", default_attribution: "Tubefilter" },
  { name: "TechCrunch", source_type: "rss", url: "https://techcrunch.com/feed/", platform: "techcrunch", category_tags: ["ai_tech", "startups_growth", "social_platforms"], priority_score: 6, reliability_score: 8, rights_risk_level: "low", default_attribution: "TechCrunch" },
  { name: "The Verge", source_type: "rss", url: "https://www.theverge.com/rss/index.xml", platform: "theverge", category_tags: ["ai_tech", "social_platforms", "internet_culture"], priority_score: 6, reliability_score: 8, rights_risk_level: "low", default_attribution: "The Verge" },
  { name: "Music Business Worldwide", source_type: "rss", url: "https://www.musicbusinessworldwide.com/feed/", platform: "mbw", category_tags: ["music_business", "entertainment"], priority_score: 6, reliability_score: 8, rights_risk_level: "low", default_attribution: "Music Business Worldwide" },
  { name: "Hypebeast", source_type: "rss", url: "https://hypebeast.com/feed", platform: "hypebeast", category_tags: ["streetwear_fashion", "brand_campaigns", "design_creative"], priority_score: 7, reliability_score: 8, rights_risk_level: "medium", default_attribution: "Hypebeast", notes: "Inspiration only. Never copy posts or images." },
  { name: "BetaKit", source_type: "rss", url: "https://betakit.com/feed/", platform: "betakit", category_tags: ["toronto", "startups_growth", "ai_tech"], priority_score: 6, reliability_score: 7, rights_risk_level: "low", default_attribution: "BetaKit" },
  { name: "BlogTO", source_type: "rss", url: "https://www.blogto.com/rss/", platform: "blogto", category_tags: ["toronto", "entertainment"], priority_score: 5, reliability_score: 7, rights_risk_level: "low", default_attribution: "BlogTO", notes: "Paused: BlogTO publishes no public RSS feed (404 on 2026-12-11). Import its stories as links instead.", is_active: false },
  { name: "r/marketing", source_type: "rss", url: "https://www.reddit.com/r/marketing/top/.rss?t=day", platform: "reddit", category_tags: ["marketing_industry", "internet_culture"], priority_score: 5, reliability_score: 5, rights_risk_level: "medium", default_attribution: "r/marketing", notes: "Paused: Reddit answers unauthenticated RSS with 429 (checked 2026-12-11). Needs the Reddit API before it can be switched on.", is_active: false },
  { name: "Manual import", source_type: "manual", url: null, platform: "manual", category_tags: ["internet_culture"], priority_score: 5, reliability_score: 10, rights_risk_level: "low", default_attribution: "", notes: "Paste any public link from the Desk tab for a commentary package." },
  { name: "Instagram / TikTok tracker", source_type: "social_tracker", url: null, platform: "instagram", category_tags: ["creator_economy", "internet_culture"], priority_score: 5, reliability_score: 5, rights_risk_level: "high", default_attribution: "", notes: "Social platforms are not scraped. Paste public post links as manual imports: commentary and link reference only, never reposted media.", is_active: false }
];

export const DEFAULT_CULTURE_SETTINGS = Object.freeze({
  enabled: false,
  desk: "Culture Desk",
  lane: DGTL_LANE,
  audience: "founders, marketers, brand teams and creators who want to know what moved in culture and what it means for growth",
  voice:
    "Confident, concise and insight-first. Lead with what happened, then what it means for brands and creators. Plain language, no hype, no fake slang, no invented numbers, never present a rumour as fact.",
  ctaStyle: "An invitation, never a command (\"What would you do with this?\", \"Save this for your next campaign\"). Never \"tag a friend\" or \"like if you agree\".",
  categories: DGTL_CATEGORIES,
  dimensions: DGTL_DIMENSIONS,
  riskKeywords: DGTL_RISK_KEYWORDS,
  thresholds: { generate: 80, draft: 65, watchlist: 50 },
  franchises: DGTL_FRANCHISES,
  postFormats: DGTL_POST_FORMATS,
  assetTypes: ASSET_TYPES,
  // DGTL sells to brands, so LinkedIn is a first-class surface.
  captionPlatforms: ["instagram", "linkedin", "tiktok", "x", "story"],
  hashtags: DGTL_HASHTAGS,
  starterSources: DGTL_STARTER_SOURCES,
  templatePack: "dgtl_editorial",
  handle: "",
  maxItemsPerSource: 12,
  // Items per run that get AI summaries and scores; the rest of a run is
  // scored by the keyword heuristic, so a big pull stays bounded in cost and
  // time. Packaging is capped separately by maxPackagesPerRun.
  maxAnalysedPerRun: 40,
  maxPackagesPerRun: 8
});

// ---------------------------------------------------------------------------
// Brand for graphics
// ---------------------------------------------------------------------------

// Graphics cannot read CSS custom properties, so the renderer needs literal
// colours. DGTL's come from DGTL_TOKENS (lib/passes/brandKit.js), which the
// brand-kit drift test pins to the three token files, so there is no second
// copy of the palette here.
const DGTL_GRAPHIC_COLORS = Object.freeze({
  background: DGTL_TOKENS["--bg"],
  surface: DGTL_TOKENS["--surface-1"],
  surfaceRaised: DGTL_TOKENS["--surface-2"],
  line: DGTL_TOKENS["--border"],
  text: DGTL_TOKENS["--text"],
  textMuted: DGTL_TOKENS["--text-muted"],
  textDim: DGTL_TOKENS["--text-dim"],
  textGhost: DGTL_TOKENS["--text-ghost"],
  kicker: DGTL_TOKENS["--gold-tan"],
  accent: DGTL_TOKENS["--gold"]
});

// Packs that alternate dark, mid and light grounds (atlas_editorial) also draw
// on a light "paper" ground. Its colours default to the same tokens inverted,
// so a desk that never sets them still gets legible text.
const PAPER_COLORS = Object.freeze({
  paper: DGTL_TOKENS["--text"],
  ink: DGTL_TOKENS["--bg"],
  inkMuted: DGTL_TOKENS["--border"],
  inkAccent: DGTL_TOKENS["--bg"]
});

// Ghost devices a pack may draw behind the copy. "spark" is DGTL's own mark,
// so it is never a default; "globe" is a fine-line globe cropped off the edge.
export const BRAND_DEVICES = ["none", "spark", "globe"];

export const CULTURE_FONT_STACK = "Manrope";

function safeHex(value, fallback) {
  return isHex(value) ? String(value).trim() : fallback;
}

/**
 * A desk's own photos, offered in the picker before stock sources: files under
 * the app's assets/media/, each with an id, a title and who is pictured.
 */
function cleanLibrary(value, brandName) {
  const items = (Array.isArray(value?.items) ? value.items : [])
    .filter((x) => x && /^[a-z0-9_-]{1,40}$/.test(String(x.id || "")))
    .filter((x) => /^assets\/media\/[A-Za-z0-9/_.-]+\.(jpe?g|png)$/i.test(String(x.file || "")) && !String(x.file).includes(".."))
    .slice(0, 60)
    .map((x) => ({
      id: String(x.id),
      file: String(x.file),
      title: String(x.title || x.id).slice(0, 80),
      pictured: String(x.pictured || "").slice(0, 200),
      tags: (Array.isArray(x.tags) ? x.tags : []).map((t) => String(t).toLowerCase().trim()).filter(Boolean).slice(0, 12)
    }));
  return items.length ? { owner: String(value.owner || brandName || "").slice(0, 60), items } : null;
}

// A logo the renderer may embed: a file under public/ (svg or png), never a
// remote URL (rendering must not fetch).
function localLogo(value) {
  const logo = String(value || "").trim();
  return /^\/[A-Za-z0-9/_.-]+\.(svg|png)$/i.test(logo) && !logo.includes("..") ? logo : "";
}

/**
 * The brand a tenant's graphics are drawn in. Precedence:
 *   culture.brand.*  ->  tenant.brand (name, logoText, logo, primaryColor)  ->  DGTL tokens
 */
export function resolveCultureBrand(tenant = {}, block = tenant?.culture || {}) {
  const brand = tenant?.brand || {};
  const own = block?.brand || {};
  const colors = Object.fromEntries(
    Object.entries(DGTL_GRAPHIC_COLORS).map(([key, fallback]) => [key, safeHex(own.colors?.[key], fallback)])
  );
  // The accent is the brand moment. A tenant's primary colour is its accent
  // unless the culture block names one.
  colors.accent = safeHex(own.colors?.accent, safeHex(brand.primaryColor, DGTL_GRAPHIC_COLORS.accent));
  colors.onAccent = readableForeground(colors.accent);
  colors.kicker = ensureContrast(colors.kicker, colors.background, 4.5);
  colors.textDim = ensureContrast(colors.textDim, colors.background, 4.5);
  // The light ground is checked against itself, not against the dark one.
  for (const [key, fallback] of Object.entries(PAPER_COLORS)) colors[key] = safeHex(own.colors?.[key], fallback);
  colors.ink = ensureContrast(colors.ink, colors.paper, 7);
  colors.inkMuted = ensureContrast(colors.inkMuted, colors.paper, 4.5);
  colors.inkAccent = ensureContrast(colors.inkAccent, colors.paper, 4.5);

  const name = String(own.name || brand.name || "DGTL");
  return {
    name,
    logoText: String(own.logoText || brand.logoText || name),
    logo: localLogo(own.logo ?? brand.logo),
    handle: String(block?.handle || own.handle || ""),
    // A ghost device behind the copy: the DGTL spark (dgtl_editorial) or a
    // fine-line globe (atlas_editorial). Off unless the desk's block asks for
    // it, so another desk never inherits DGTL's mark.
    watermark: BRAND_DEVICES.includes(own.watermark) ? own.watermark : "none",
    // A small fixed label on every graphic, e.g. who made a concept. Empty = none.
    tag: String(own.tag || "").slice(0, 60),
    // The button on a closing slide, for packs that draw one. Empty = no button.
    actionLabel: String(own.actionLabel || "").slice(0, 40),
    colors,
    fontHeading: String(own.fontHeading || CULTURE_FONT_STACK),
    // Kickers, eyebrows and handles. A desk without a label face uses its heading face.
    fontLabel: String(own.fontLabel || own.fontHeading || CULTURE_FONT_STACK),
    fontBody: String(own.fontBody || CULTURE_FONT_STACK),
    // "mono" grades a stock photo to grayscale (for a palette with no hue).
    photoFinish: own.photoFinish === "mono" ? "mono" : "colour"
  };
}

// ---------------------------------------------------------------------------
// Validation + merge
// ---------------------------------------------------------------------------

const KEY = /^[a-z][a-z0-9_]{0,40}$/;

function list(value, fallback, { max = 60, map = (x) => String(x).trim() } = {}) {
  if (!Array.isArray(value)) return [...fallback];
  const out = value.map(map).filter(Boolean).slice(0, max);
  return out.length ? out : [...fallback];
}

function cleanDimension(raw) {
  if (!raw || !KEY.test(String(raw.key || ""))) return null;
  const kind = DIMENSION_KINDS.includes(raw.kind) ? raw.kind : "keywords";
  const weight = Number(raw.weight ?? 0);
  if (!Number.isFinite(weight) || weight < 0 || weight > 100) return null;
  return {
    key: raw.key,
    label: String(raw.label || raw.key),
    weight,
    kind,
    base: Number.isFinite(Number(raw.base)) ? Number(raw.base) : 3,
    hitWeight: Number.isFinite(Number(raw.hitWeight)) ? Number(raw.hitWeight) : 1,
    keywords: Array.isArray(raw.keywords) ? raw.keywords.map((k) => String(k).toLowerCase()).filter(Boolean) : [],
    categories: Array.isArray(raw.categories) ? raw.categories.map(String) : [],
    categoryBoost: Number.isFinite(Number(raw.categoryBoost)) ? Number(raw.categoryBoost) : 0,
    thumbnailBonus: Number.isFinite(Number(raw.thumbnailBonus)) ? Number(raw.thumbnailBonus) : 0,
    maxOf: Array.isArray(raw.maxOf) ? raw.maxOf.map(String) : []
  };
}

export class CultureConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "CultureConfigError";
  }
}

export function validateDimensions(dimensions) {
  const total = dimensions.reduce((sum, d) => sum + d.weight, 0);
  if (Math.round(total) !== 100) throw new CultureConfigError(`Culture scoring weights must sum to 100 (got ${total}).`);
  const keys = new Set(dimensions.map((d) => d.key));
  if (keys.size !== dimensions.length) throw new CultureConfigError("Culture scoring dimension keys must be unique.");
  for (const required of ["brand_safety", "rights_safety"]) {
    if (!dimensions.some((d) => d.kind === required)) throw new CultureConfigError(`Culture scoring needs a ${required} dimension: risk gates every package.`);
  }
  for (const d of dimensions) {
    for (const ref of d.maxOf) if (!keys.has(ref)) throw new CultureConfigError(`Dimension ${d.key} references unknown dimension ${ref}.`);
  }
  return dimensions;
}

function cleanFranchise(raw) {
  if (!raw || !KEY.test(String(raw.key || ""))) return null;
  return {
    key: raw.key,
    name: String(raw.name || raw.key),
    signal: SIGNALS.includes(raw.signal) ? raw.signal : "sends",
    cats: Array.isArray(raw.cats) ? raw.cats.map(String) : [],
    blurb: String(raw.blurb || "")
  };
}

function cleanThresholds(raw = {}, fallback) {
  const pick = (key) => {
    const n = Number(raw[key]);
    return Number.isInteger(n) && n >= 0 && n <= 100 ? n : fallback[key];
  };
  return { generate: pick("generate"), draft: pick("draft"), watchlist: pick("watchlist") };
}

function intBetween(value, fallback, min, max) {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}

/**
 * The resolved settings for one tenant. A missing block (or a missing field in
 * it) falls back to the DGTL defaults; anything malformed throws, so a bad
 * config is caught when the Culture page loads, not halfway through a run.
 */
export function cultureSettingsForTenant(tenant = {}) {
  const block = tenant?.culture && typeof tenant.culture === "object" ? tenant.culture : {};
  const d = DEFAULT_CULTURE_SETTINGS;

  const dimensions = Array.isArray(block.dimensions)
    ? block.dimensions.map(cleanDimension).filter(Boolean)
    : d.dimensions.map(cleanDimension);
  validateDimensions(dimensions);

  const franchises = Array.isArray(block.franchises) ? block.franchises.map(cleanFranchise).filter(Boolean) : d.franchises.map(cleanFranchise);
  if (!franchises.length) throw new CultureConfigError("Culture settings need at least one franchise.");

  const templatePack = TEMPLATE_PACKS.includes(block.templatePack) ? block.templatePack : d.templatePack;
  const assetTypes = list(block.assetTypes, d.assetTypes).filter((type) => ASSET_TYPES.includes(type));

  const hashtags = {
    base: list(block.hashtags?.base, d.hashtags.base, { max: 6 }),
    byCategory: { ...(block.hashtags?.byCategory || d.hashtags.byCategory) }
  };

  return {
    enabled: block.enabled === true,
    desk: String(block.desk || d.desk),
    lane: list(block.lane, d.lane),
    audience: String(block.audience || d.audience),
    voice: String(block.voice || d.voice),
    ctaStyle: String(block.ctaStyle || d.ctaStyle),
    categories: list(block.categories, d.categories),
    dimensions,
    riskKeywords: list(block.riskKeywords, d.riskKeywords, { map: (x) => String(x).toLowerCase().trim() }),
    thresholds: cleanThresholds(block.thresholds, d.thresholds),
    franchises,
    postFormats: list(block.postFormats, d.postFormats, { max: 12 }),
    assetTypes: assetTypes.length ? assetTypes : [...d.assetTypes],
    captionPlatforms: (() => {
      const platforms = list(block.captionPlatforms, d.captionPlatforms).filter((p) => CAPTION_PLATFORMS.includes(p));
      return platforms.length ? platforms : [...d.captionPlatforms];
    })(),
    hashtags,
    starterSources: Array.isArray(block.starterSources) ? block.starterSources : d.starterSources,
    mediaLibrary: cleanLibrary(block.mediaLibrary, tenant?.brand?.name),
    templatePack,
    maxItemsPerSource: intBetween(block.maxItemsPerSource, d.maxItemsPerSource, 1, 50),
    maxAnalysedPerRun: intBetween(block.maxAnalysedPerRun, d.maxAnalysedPerRun, 0, 500),
    maxPackagesPerRun: intBetween(block.maxPackagesPerRun, d.maxPackagesPerRun, 0, 50),
    brand: resolveCultureBrand(tenant, block)
  };
}

export function cultureEnabled(tenant) {
  return tenant?.culture?.enabled === true;
}
