// Culture Engine — per-tenant settings, read from the tenant config's `culture` block.
//
// The engine researches a tenant's lane, scores what it finds for that tenant's
// audience, writes copy in that tenant's voice and renders graphics in that
// tenant's brand. Every one of those is config. The defaults below are DGTL's
// (the default brand), and a tenant only needs `culture: { enabled: true }` to
// inherit them. A tenant with its own lane carries its own block in
// profiles/<slug>.js, so nothing in lib/ names a client.
//
// The engine is opt-in: a tenant without `culture.enabled === true` is off.
// That flag is the toggle.

import { PACK_KEYS, sourcesForPacks } from "./sourcePacks.js";
import { DGTL_TOKENS, ensureContrast, isHex, readableForeground } from "./vendor/brandKit.js";

// What one story can become. stat_card and brief are made only when the source
// supports them (a real figure; three self-contained points), so a package
// holds three to five assets.
export const ASSET_TYPES = ["post", "quote_card", "carousel", "stat_card", "brief"];
// What a desk gets unless its culture block opts in to more: the stat card and
// the brief need layouts a template pack may not have (the flyer pack does not).
const DEFAULT_ASSET_TYPES = ["post", "quote_card", "carousel"];
export const CAPTION_PLATFORMS = ["instagram", "linkedin", "tiktok", "youtube_shorts", "x", "story"];
export const TEMPLATE_PACKS = ["dgtl_editorial", "flyer_square", "atlas_editorial", "slash_bar", "gallery_wall", "grain_poster", "neon_block"];
export const SIGNALS = ["sends", "saves", "comments"];

// Where a desk's Auto photo looks, in order (the picker opens on the first one
// that is ready). Every source can still be searched by hand in Add photo;
// this list only decides what Auto photo searches unasked. Stock first: its
// photos are made for this. The archives (a museum's artworks, the
// Smithsonian's collections, Wellcome Collection's medical history, NASA's
// imagery) only suit some lanes, so a desk gets them when its lane is about
// art, health and medicine, or science, or when its culture block lists them
// (culture.photoSources).
export const PHOTO_SOURCES = ["unsplash", "pexels", "pixabay", "openverse", "smithsonian", "cleveland", "met", "wellcome", "nasa"];
const STOCK_PHOTO_SOURCES = ["unsplash", "pexels", "pixabay", "openverse"];
const ARCHIVE_LANES = [
  { pattern: /\b(art|arts|artwork|artworks|gallery|galleries|museum|museums|exhibition|exhibitions|painting|paintings|sculpture|collectors?|auction|art history|fine art)\b/i, sources: ["cleveland", "met", "smithsonian"] },
  // Health and medicine, not wellness, fitness or beauty: Wellcome's pictures are
  // clinical and historical (engravings of surgery, hospital wards, patients).
  { pattern: /\b(health|healthcare|medicine|medical|medics?|doctors?|nurses?|nursing|hospitals?|patients|clinical|clinics?|surgery|surgeons?|anatomy|pharmacy|pharmaceuticals?|vaccines?|vaccination|epidemics?|pandemics?|diseases?|psychiatry|biomedical)\b/i, sources: ["wellcome"] },
  { pattern: /\b(space|spaceflight|astronomy|astronaut|astronauts|nasa|rockets?|planets?|science|scientific|climate|earth science)\b/i, sources: ["nasa", "smithsonian"] }
];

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
// `original: true` marks a series that is the desk's own read: only a model
// writes into it, so a heuristic package (lifted source text) never wears it.
const DGTL_FRANCHISES = [
  { key: "the_signal", name: "The Signal", signal: "sends", cats: ["social_platforms", "ai_tech", "marketing_industry", "entertainment"], blurb: "Fast, factual: what just moved and why it matters." },
  { key: "dgtl_take", name: "DGTL Take", signal: "comments", original: true, cats: ["brand_campaigns", "marketing_industry", "internet_culture"], blurb: "An original read on what a move means for brands." },
  { key: "creator_watch", name: "Creator Watch", signal: "saves", cats: ["creator_economy", "influencer_marketing"], blurb: "Creator-economy moves worth studying." },
  { key: "campaign_breakdown", name: "Campaign Breakdown", signal: "saves", cats: ["brand_campaigns", "design_creative", "streetwear_fashion"], blurb: "How a campaign or drop was built, piece by piece." },
  { key: "platform_shift", name: "Platform Shift", signal: "saves", cats: ["social_platforms", "ai_tech"], blurb: "A platform change and what to do about it." },
  { key: "built_in_toronto", name: "Built in Toronto", signal: "comments", cats: ["toronto", "startups_growth", "music_business"], blurb: "Toronto business and creative scene." }
];

// Post layouts the package step may pick. Each maps onto a template in the
// pack (lib/templates): "Take" is the opinion layout, "Question" the open
// question, anything else the news layout. The first is the one a heuristic
// package uses: Take and Question need writing, which only a model does.
const DGTL_POST_FORMATS = ["Signal", "Take", "Question"];

// The last line of a carousel and the closing line of a caption, by the
// engagement job the asset is built for. A package picks one per asset from a
// stable hash of the story, so neighbouring posts never all end the same way.
// Invitations, never commands (see ctaStyle). These defaults name no audience
// and no brand: a desk sets its own (`ctaLines`, `captionClosers`) in its
// culture block, as the DGTL Group profile does.
const DEFAULT_CTA_LINES = {
  sends: ["Send this to someone who should see it.", "Pass this along.", "Share it with someone who'd care.", "One to forward."],
  saves: ["Save this for later.", "Keep this one handy.", "Worth a save.", "Bookmark this one."],
  comments: ["What's your take?", "Where do you stand on this?", "Tell us what you think.", "Agree or not?"]
};

// How a desk writes its post and carousel-cover hooks: "headline" (the story,
// in the desk's words) or "question" (one open question to its followers, the
// story as a line of context). `questions` holds the lines a desk asks when no
// model is writing, by category with a "default" list; they must stand on their
// own beside the story line ("Where do you stand on this one?").
export const HOOK_STYLES = ["headline", "question"];

function cleanQuestions(raw, categories) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  for (const [key, lines] of Object.entries(raw)) {
    if (key !== "default" && !categories.includes(key)) continue;
    const clean = list(lines, [], { max: 12, map: (x) => String(x).trim().slice(0, 90) });
    if (clean.length) out[key] = clean;
  }
  return out;
}

const DEFAULT_CAPTION_CLOSERS = {
  sends: ["Pass it on.", "Know someone who should see this?", "Worth a share."],
  saves: ["Save it for later.", "One to keep.", "Worth coming back to."],
  comments: ["What do you think?", "Where are you on this?", "Tell us below."]
};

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

// The default desk starts from every pack in the source library (lib/sourcePacks.js)
// but art: marketing, business, tech, music, hip-hop, labels, Toronto,
// streetwear, newsletters. Art is for art desks (its stories are off DGTL's lane).
// A profile or an imported design system names its own packs (culture.sourcePacks).
const DGTL_SOURCE_PACKS = ["marketing_creator", "business", "tech_ai", "music_industry", "hiphop", "labels", "toronto", "streetwear_design", "newsletters"];

// The advisor (lib/advisor.js): the editorial gate a story passes before a run
// may package it. Brand-free: a desk tunes it in culture.gate.
//   reject / hold    item formats filtered out, or kept for a person
//   minFit           how much of the desk's topics the headline and opening
//                    must name (a headline word counts 2, an opening word 1)
//   laneTerms        extra words that count as the desk's topics (and words
//                    the engine treats as generic that this desk does mean)
//   blockTerms       a story that names one is filtered out
//   categoryTerms    category -> words that file a story under it
//   perSourcePerRun  most packages one source may get in one run
//   clusterHours     how far apart two headlines can be and still be one story
export const GATE_FORMATS = ["sponsored", "deal", "roundup", "listing", "housekeeping", "podcast"];
const DEFAULT_GATE = Object.freeze({
  enabled: true,
  reject: Object.freeze(["sponsored", "deal", "roundup", "listing", "housekeeping"]),
  hold: Object.freeze(["podcast"]),
  minFit: 2,
  laneTerms: Object.freeze([]),
  blockTerms: Object.freeze([]),
  categoryTerms: Object.freeze({}),
  perSourcePerRun: 2,
  clusterHours: 72
});

export const DEFAULT_CULTURE_SETTINGS = Object.freeze({
  enabled: false,
  desk: "Culture Desk",
  lane: DGTL_LANE,
  audience: "founders, marketers, brand teams and creators who want to know what moved in culture and what it means for growth",
  voice:
    "Confident, concise and insight-first. Open on the move itself, then what it means for brands and creators. Plain language, no hype, no fake slang, no invented numbers, never present a rumour as fact.",
  ctaStyle: "An invitation, never a command (\"What would you do with this?\", \"Save this for your next campaign\"). Never \"tag a friend\" or \"like if you agree\".",
  categories: DGTL_CATEGORIES,
  dimensions: DGTL_DIMENSIONS,
  riskKeywords: DGTL_RISK_KEYWORDS,
  thresholds: { generate: 80, draft: 65, watchlist: 50 },
  franchises: DGTL_FRANCHISES,
  postFormats: DGTL_POST_FORMATS,
  assetTypes: DEFAULT_ASSET_TYPES,
  ctaLines: DEFAULT_CTA_LINES,
  captionClosers: DEFAULT_CAPTION_CLOSERS,
  // DGTL sells to brands, so LinkedIn is a first-class surface.
  captionPlatforms: ["instagram", "linkedin", "tiktok", "x", "story"],
  hashtags: DGTL_HASHTAGS,
  sourcePacks: DGTL_SOURCE_PACKS,
  templatePack: "dgtl_editorial",
  handle: "",
  // Desk rules every AI step is told never to break (and brand safety is
  // scored against). Empty for the default desk: its voice covers it.
  rules: [],
  // A line appended to every caption (the desk's one call to action).
  signoff: "",
  // A compliance line drawn on the graphic and appended to the captions of
  // the listed franchises (every franchise when the list is empty).
  disclaimer: null,
  maxItemsPerSource: 12,
  // Items per run that get AI summaries and scores; the rest of a run is
  // scored by the keyword heuristic, so a big pull stays bounded in cost and
  // time. Packaging is capped separately by maxPackagesPerRun.
  maxAnalysedPerRun: 40,
  maxPackagesPerRun: 8,
  gate: DEFAULT_GATE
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
// on a light "paper" ground. Each paper colour defaults to one of the desk's own
// colours, inverted (paper is its text colour, ink its ground), so a desk that
// never sets them still gets legible text and never inherits DGTL's values.
const PAPER_FROM = Object.freeze({ paper: "text", ink: "background", inkMuted: "line", inkAccent: "background" });

// Ghost devices a pack may draw behind the copy. "spark" is DGTL's own mark,
// so it is never a default; "globe" is a fine-line globe cropped off the edge.
export const BRAND_DEVICES = ["none", "spark", "globe"];

export const CULTURE_FONT_STACK = "Manrope";

// How a brand sets type on its graphics, by role. The defaults are the DGTL
// editorial look (Manrope 800 headlines, tracked caps labels), so a brand that
// names nothing renders exactly as before. A design system sets its own. Families must be loaded (lib/fonts.js); an unknown one falls back to
// Manrope at render time, the same way resvg does.
//   display  headlines, quotes, CTA          tracking in em, leading in lines
//   body     reading copy; strong = handle and follow lines
//   label    kickers, source and attribution lines; quiet = date and credits
//   number   carousel numbers, the quote mark, the CTA arrow, a text logo
//   emphasis the face a headline turns to for its closing phrase, and a
//            quotation's own face (an italic serif, say); packs that have no
//            such moment ignore it. Defaults to the display face, set italic.
export const LABEL_CASES = ["upper", "as_is"];
export const DEFAULT_TYPE = Object.freeze({
  display: Object.freeze({ family: CULTURE_FONT_STACK, weight: 800, tracking: -0.025, leading: 1.06, case: "as_is" }),
  body: Object.freeze({ family: CULTURE_FONT_STACK, weight: 500, strong: 600 }),
  label: Object.freeze({ family: CULTURE_FONT_STACK, weight: 700, quiet: 600, tracking: 0.15, case: "upper" }),
  number: Object.freeze({ family: CULTURE_FONT_STACK, weight: 800 }),
  emphasis: Object.freeze({ family: CULTURE_FONT_STACK, weight: 800, italic: true, tracking: -0.025 }),
  maxWeight: 900
});

function weightOf(value, fallback) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 100 && n <= 900 ? n : fallback;
}

function numberBetween(value, fallback, min, max) {
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}

// A font stack is a comma list of family names; nothing that could break out
// of an SVG attribute.
function familyStack(value, fallback) {
  const stack = String(value || "").trim();
  return stack && /^[A-Za-z0-9 ,'"_-]{1,160}$/.test(stack) ? stack : fallback;
}

/** The brand's type roles, every weight capped at its maxWeight. */
export function resolveBrandType(own = {}) {
  const t = own.type && typeof own.type === "object" ? own.type : {};
  const d = DEFAULT_TYPE;
  // The flat fontHeading / fontLabel / fontBody fields still name the display, label and body families.
  const displayFamily = familyStack(t.display?.family ?? own.fontHeading, d.display.family);
  const bodyFamily = familyStack(t.body?.family ?? own.fontBody, d.body.family);
  const maxWeight = weightOf(t.maxWeight, d.maxWeight);
  const cap = (w) => Math.min(w, maxWeight);
  return {
    display: {
      family: displayFamily,
      weight: cap(weightOf(t.display?.weight, d.display.weight)),
      tracking: numberBetween(t.display?.tracking, d.display.tracking, -0.1, 0.3),
      leading: numberBetween(t.display?.leading, d.display.leading, 0.8, 1.6),
      case: t.display?.case === "upper" ? "upper" : "as_is"
    },
    body: {
      family: bodyFamily,
      weight: cap(weightOf(t.body?.weight, d.body.weight)),
      strong: cap(weightOf(t.body?.strong, d.body.strong))
    },
    label: {
      family: familyStack(t.label?.family ?? own.fontLabel, displayFamily === d.display.family ? d.label.family : displayFamily),
      weight: cap(weightOf(t.label?.weight, d.label.weight)),
      // Quiet labels (meta, credits) are a step lighter: by default the label weight less 100, never under 400.
      quiet: cap(weightOf(t.label?.quiet, t.label?.weight === undefined ? d.label.quiet : Math.max(400, weightOf(t.label.weight, d.label.weight) - 100))),
      tracking: numberBetween(t.label?.tracking, d.label.tracking, 0, 0.4),
      case: LABEL_CASES.includes(t.label?.case) ? t.label.case : d.label.case
    },
    number: {
      family: familyStack(t.number?.family, displayFamily),
      weight: cap(weightOf(t.number?.weight, d.number.weight))
    },
    // Unset, it is the display face at the display weight, italic. Tracking is
    // tuned per face: another family does not inherit the display face's (a
    // grotesk's -0.055 runs a serif italic's words together), it gets a light -0.02.
    emphasis: {
      family: familyStack(t.emphasis?.family, displayFamily),
      weight: cap(weightOf(t.emphasis?.weight, weightOf(t.display?.weight, d.display.weight))),
      italic: t.emphasis?.italic !== false,
      tracking: numberBetween(
        t.emphasis?.tracking,
        familyStack(t.emphasis?.family, displayFamily) === displayFamily ? numberBetween(t.display?.tracking, d.display.tracking, -0.1, 0.3) : -0.02,
        -0.1,
        0.3
      )
    },
    maxWeight
  };
}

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

// A logo the renderer may embed: a file under the app root (/assets/...) or,
// for an imported design system, under the data dir (data:/brands/...); svg or
// png, never a remote URL (rendering must not fetch).
function localLogo(value) {
  const logo = String(value || "").trim();
  return /^(data:)?\/[A-Za-z0-9/_.-]+\.(svg|png)$/i.test(logo) && !logo.includes("..") ? logo : "";
}

const TEXTURES = ["none", "waves"];
// The textured grounds a poster pack sets type on (assets/textures/, made by scripts/make-textures.mjs).
export const GROUNDS = ["grain", "denim", "blue_wall"];

/**
 * The brand a tenant's graphics are drawn in. Precedence:
 *   culture.brand.*  ->  tenant.brand (name, logoText, logo, primaryColor)  ->  DGTL tokens
 *
 * Besides colours and type, a pack may read mark (a small logo, for a corner
 * or a CTA), band (the line a slash-bar pack runs across a graphic) and
 * texture (a background field: "waves") and grounds (the textures a poster pack
 * rotates through: "grain", "denim", "blue_wall").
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
  // The ink on the accent: the brand's own when it names one that reads, else computed.
  const ownInk = safeHex(own.colors?.onAccent, "");
  colors.onAccent = ownInk && ensureContrast(ownInk, colors.accent, 4.5) === ownInk ? ownInk : readableForeground(colors.accent);
  colors.kicker = ensureContrast(colors.kicker, colors.background, 4.5);
  colors.textDim = ensureContrast(colors.textDim, colors.background, 4.5);
  // Fills (rules, bars) may be a brighter colour than accent text can be: a
  // light-ground brand whose accent fails as text sets rule to the bright one.
  colors.rule = safeHex(own.colors?.rule, colors.kicker);
  // A second accent, for a pack that fades the accent into it. Unset, it is the accent: a flat fill.
  colors.accent2 = safeHex(own.colors?.accent2, colors.accent);
  // The light ground is checked against itself, not against the dark one.
  for (const [key, from] of Object.entries(PAPER_FROM)) colors[key] = safeHex(own.colors?.[key], colors[from]);
  colors.ink = ensureContrast(colors.ink, colors.paper, 7);
  colors.inkMuted = ensureContrast(colors.inkMuted, colors.paper, 4.5);
  colors.inkAccent = ensureContrast(colors.inkAccent, colors.paper, 4.5);

  const name = String(own.name || brand.name || "DGTL");
  const type = resolveBrandType(own);
  return {
    name,
    logoText: String(own.logoText || brand.logoText || name),
    logo: localLogo(own.logo ?? brand.logo),
    mark: localLogo(own.mark),
    band: String(own.band || "").trim().slice(0, 120),
    texture: TEXTURES.includes(own.texture) ? own.texture : "none",
    grounds: [...new Set((Array.isArray(own.grounds) ? own.grounds : []).filter((g) => GROUNDS.includes(g)))],
    handle: String(block?.handle || own.handle || ""),
    // A ghost device behind the copy: the DGTL spark (dgtl_editorial) or a
    // fine-line globe (atlas_editorial). Off unless the desk's block asks for
    // it, so another desk never inherits DGTL's mark.
    watermark: BRAND_DEVICES.includes(own.watermark) ? own.watermark : "none",
    // A small fixed label on every graphic, e.g. who made a concept. Empty = none.
    tag: String(own.tag || "").slice(0, 60),
    // The button on a closing slide, for packs that draw one. Empty = no button.
    actionLabel: String(own.actionLabel || "").slice(0, 40),
    // The line under a question headline ("Let us know in the comments"), for packs that draw one. Empty = none.
    prompt: String(own.prompt || "").trim().slice(0, 60),
    // The soft radial vignette behind the copy. Off for systems that rule out gradients.
    vignette: own.vignette !== false,
    // light or dark ground: tells the import screen and the UI which way the palette runs.
    scheme: own.scheme === "light" ? "light" : "dark",
    colors,
    type,
    fontHeading: type.display.family,
    // Kickers, eyebrows and handles. A desk without a label face uses its heading face.
    fontLabel: type.label.family,
    fontBody: type.body.family,
    // "mono" grades a stock photo to grayscale (for a palette with no hue).
    photoFinish: own.photoFinish === "mono" ? "mono" : "colour"
  };
}

// ---------------------------------------------------------------------------
// Validation + merge
// ---------------------------------------------------------------------------

export const KEY = /^[a-z][a-z0-9_]{0,40}$/;

function list(value, fallback, { max = 60, map = (x) => String(x).trim() } = {}) {
  if (!Array.isArray(value)) return [...fallback];
  const out = value.map(map).filter(Boolean).slice(0, max);
  return out.length ? out : [...fallback];
}

export function cleanDimension(raw) {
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

export function cleanFranchise(raw) {
  if (!raw || !KEY.test(String(raw.key || ""))) return null;
  return {
    key: raw.key,
    name: String(raw.name || raw.key),
    signal: SIGNALS.includes(raw.signal) ? raw.signal : "sends",
    original: raw.original === true,
    cats: Array.isArray(raw.cats) ? raw.cats.map(String) : [],
    blurb: String(raw.blurb || ""),
    // The series' own logo (e.g. a show's stacked wordmark), for packs that set it under a post. Empty = none.
    mark: localLogo(raw.mark)
  };
}

// { sends: [...], saves: [...], comments: [...] }: a tenant may override one
// signal's lines and inherit the rest.
function linesBySignal(value, fallback) {
  return Object.fromEntries(SIGNALS.map((signal) => [signal, list(value?.[signal], fallback[signal], { max: 12 })]));
}

export function cleanThresholds(raw = {}, fallback) {
  const pick = (key) => {
    const n = Number(raw[key]);
    return Number.isInteger(n) && n >= 0 && n <= 100 ? n : fallback[key];
  };
  return { generate: pick("generate"), draft: pick("draft"), watchlist: pick("watchlist") };
}

/**
 * A desk's journal: where its articles are published (lib/articles.js). None
 * unless the desk names one with an http(s) address; a desk without one has
 * no articles. `url` is the folder articles live under, with a closing slash.
 */
function cleanJournal(raw, brandName) {
  if (!raw || typeof raw !== "object") return null;
  const url = String(raw.url || "").trim();
  if (!/^https?:\/\/[^\s"<>]+$/i.test(url)) return null;
  const name = String(raw.name || brandName || "Journal").trim();
  return {
    name,
    url: url.endsWith("/") ? url : `${url}/`,
    author: String(raw.author || brandName || name).trim(),
    sections: list(raw.sections, [], { max: 12 })
  };
}

function cleanDisclaimer(raw, franchises) {
  const text = String(raw?.text || "").trim();
  if (!text) return null;
  const keys = Array.isArray(raw.franchises) ? raw.franchises.map(String) : [];
  for (const key of keys) {
    if (!franchises.some((f) => f.key === key)) throw new CultureConfigError(`The disclaimer names unknown franchise ${key}.`);
  }
  return { text, franchises: keys };
}

/**
 * A desk whose podcast already exists in the podcast tool names it (culture.podcast.show). Every
 * other desk needs nothing here: its show is made from the Podcast tab and found by its desk id
 * (lib/shows.js).
 */
function cleanPodcast(raw) {
  const show = String(raw?.show || "").trim();
  return /^[a-z0-9][a-z0-9-]{1,40}$/.test(show) ? { show } : null;
}

/** The desk's hard rules, for any system prompt ("" when the desk has none). */
export function deskRulesBlock(settings) {
  if (!settings.rules?.length) return "";
  return `\nHard rules for this desk (never break one; leave out anything that would):\n${settings.rules.map((r) => `- ${r}`).join("\n")}`;
}

/** The disclaimer a package in this franchise carries ("" when none applies). */
export function disclaimerFor(settings, franchiseKey) {
  const d = settings?.disclaimer;
  if (!d?.text) return "";
  return !d.franchises.length || d.franchises.includes(franchiseKey) ? d.text : "";
}

/**
 * A desk's Auto photo sources: the ones its block lists (unknown names
 * dropped), else the stock sources plus whichever archives its lane calls for.
 * The lane words are generic (art, museum, health, medicine, space, science),
 * so no desk is named.
 */
export function cleanPhotoSources(raw, { lane = [], audience = "", categories = [] } = {}) {
  if (Array.isArray(raw)) {
    const own = [...new Set(raw.map((x) => String(x).trim().toLowerCase()))].filter((k) => PHOTO_SOURCES.includes(k));
    if (own.length) return own;
  }
  // The archives join when the lane is about that subject: its lead line, or
  // at least two of its lines, categories and audience. One passing mention
  // ("art, design and the creative scene" on a music desk) is not enough.
  const lines = [...lane, audience, ...categories].map(String);
  const out = [...STOCK_PHOTO_SOURCES];
  for (const { pattern, sources } of ARCHIVE_LANES) {
    const hits = lines.filter((line) => pattern.test(line)).length;
    if ((lane[0] && pattern.test(lane[0])) || hits >= 2) for (const key of sources) if (!out.includes(key)) out.push(key);
  }
  return out;
}

function intBetween(value, fallback, min, max) {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}

const terms = (value, max = 200) => (Array.isArray(value) ? value.map((t) => String(t).toLowerCase().replace(/\s+/g, " ").slice(0, 60)).filter((t) => t.trim()).slice(0, max) : []);

/** The desk's advisor settings: anything missing or malformed keeps the default. */
export function cleanGate(raw, categories) {
  const d = DEFAULT_GATE;
  const g = raw && typeof raw === "object" ? raw : {};
  const formats = (value, fallback) => (Array.isArray(value) ? value.map(String).filter((f) => GATE_FORMATS.includes(f)) : [...fallback]);
  const reject = formats(g.reject, d.reject);
  const categoryTerms = {};
  for (const [cat, list] of Object.entries(g.categoryTerms && typeof g.categoryTerms === "object" ? g.categoryTerms : {})) {
    if (!categories.includes(cat)) throw new CultureConfigError(`The advisor's category terms name unknown category ${cat}.`);
    const own = terms(list);
    if (own.length) categoryTerms[cat] = own;
  }
  return {
    enabled: g.enabled !== false,
    reject,
    hold: formats(g.hold, d.hold).filter((f) => !reject.includes(f)),
    minFit: intBetween(g.minFit, d.minFit, 0, 10),
    laneTerms: terms(g.laneTerms),
    blockTerms: terms(g.blockTerms),
    categoryTerms,
    perSourcePerRun: intBetween(g.perSourcePerRun, d.perSourcePerRun, 1, 50),
    clusterHours: intBetween(g.clusterHours, d.clusterHours, 0, 24 * 14)
  };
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
  const sourcePacks = Array.isArray(block.sourcePacks)
    ? block.sourcePacks.map(String).filter((key) => PACK_KEYS.includes(key))
    : Array.isArray(block.starterSources) ? [] : [...d.sourcePacks];
  const assetTypes = list(block.assetTypes, d.assetTypes).filter((type) => ASSET_TYPES.includes(type));

  const hashtags = {
    base: list(block.hashtags?.base, d.hashtags.base, { max: 6 }),
    byCategory: { ...(block.hashtags?.byCategory || d.hashtags.byCategory) }
  };

  const lane = list(block.lane, d.lane);
  const audience = String(block.audience || d.audience);
  const categories = list(block.categories, d.categories);

  return {
    enabled: block.enabled === true,
    desk: String(block.desk || d.desk),
    lane,
    audience,
    voice: String(block.voice || d.voice),
    ctaStyle: String(block.ctaStyle || d.ctaStyle),
    categories,
    dimensions,
    riskKeywords: list(block.riskKeywords, d.riskKeywords, { map: (x) => String(x).toLowerCase().trim() }),
    thresholds: cleanThresholds(block.thresholds, d.thresholds),
    franchises,
    postFormats: list(block.postFormats, d.postFormats, { max: 12 }),
    hookStyle: HOOK_STYLES.includes(block.hookStyle) ? block.hookStyle : "headline",
    questions: cleanQuestions(block.questions, list(block.categories, d.categories)),
    assetTypes: assetTypes.length ? assetTypes : [...d.assetTypes],
    ctaLines: linesBySignal(block.ctaLines, d.ctaLines),
    captionClosers: linesBySignal(block.captionClosers, d.captionClosers),
    captionPlatforms: (() => {
      const platforms = list(block.captionPlatforms, d.captionPlatforms).filter((p) => CAPTION_PLATFORMS.includes(p));
      return platforms.length ? platforms : [...d.captionPlatforms];
    })(),
    hashtags,
    // A profile either lists its starter sources outright (one that predates the
    // packs keeps its original list) or names packs from the library; neither means the default packs.
    sourcePacks,
    starterSources: Array.isArray(block.starterSources) ? block.starterSources : sourcesForPacks(sourcePacks),
    mediaLibrary: cleanLibrary(block.mediaLibrary, tenant?.brand?.name),
    // The owner's own photos from ClipVault in the photo picker (lib/clipvault.js). Off unless a
    // desk's profile says `clipvault: true`: a client's desk does not see the owner's library.
    clipvault: block.clipvault === true ? { owner: String(tenant?.brand?.name || "The desk").slice(0, 60) } : null,
    photoSources: cleanPhotoSources(block.photoSources, { lane, audience, categories }),
    templatePack,
    rules: list(block.rules, d.rules, { max: 20 }),
    signoff: String(block.signoff || d.signoff).trim(),
    disclaimer: cleanDisclaimer(block.disclaimer, franchises),
    journal: cleanJournal(block.journal, tenant?.brand?.name),
    podcast: cleanPodcast(block.podcast),
    maxItemsPerSource: intBetween(block.maxItemsPerSource, d.maxItemsPerSource, 1, 50),
    maxAnalysedPerRun: intBetween(block.maxAnalysedPerRun, d.maxAnalysedPerRun, 0, 500),
    maxPackagesPerRun: intBetween(block.maxPackagesPerRun, d.maxPackagesPerRun, 0, 50),
    gate: cleanGate(block.gate, list(block.categories, d.categories)),
    brand: resolveCultureBrand(tenant, block)
  };
}

export function cultureEnabled(tenant) {
  return tenant?.culture?.enabled === true;
}
