// Culture Engine — the source library: every starter source defined once,
// grouped into packs a desk starts from.
//
// A desk's starter list is a set of packs (profiles name theirs; an imported
// design system picks them on the import screen, with suggestPacks
// recommending the ones whose topics match the desk's lane). "Load starter
// sources" adds the pack sources the desk does not have yet (by name), so
// adding a source here reaches existing desks the next time it is pressed.
//
// Starting points, not an endorsement: check each feed's terms before relying
// on it. Every URL was fetched through lib/sources.js on the date in `checked`;
// a source that did not answer is kept with is_active false and a note saying
// why, so it is not lost and not pulled. Category tags use the engine's
// default vocabulary (lib/settings.js); a desk with its own categories simply
// gets no category boost from tags it does not use.

const CHECKED = "2026-12-11";

const youtube = (channelId) => `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;

/** Every source, by id. Names are what de-duplicate a desk's list: keep them stable. */
export const SOURCE_LIBRARY = Object.freeze({
  // Marketing and the creator economy
  adweek: { name: "Adweek", source_type: "rss", url: "https://www.adweek.com/feed/", platform: "adweek", category_tags: ["brand_campaigns", "marketing_industry"], priority_score: 8, reliability_score: 8, rights_risk_level: "low", default_attribution: "Adweek" },
  marketing_dive: { name: "Marketing Dive", source_type: "rss", url: "https://www.marketingdive.com/feeds/news/", platform: "marketingdive", category_tags: ["marketing_industry", "brand_campaigns"], priority_score: 8, reliability_score: 8, rights_risk_level: "low", default_attribution: "Marketing Dive" },
  digiday: { name: "Digiday", source_type: "rss", url: "https://digiday.com/feed/", platform: "digiday", category_tags: ["marketing_industry", "social_platforms", "creator_economy"], priority_score: 7, reliability_score: 8, rights_risk_level: "low", default_attribution: "Digiday" },
  social_media_today: { name: "Social Media Today", source_type: "rss", url: "https://www.socialmediatoday.com/feeds/news/", platform: "socialmediatoday", category_tags: ["social_platforms", "creator_economy"], priority_score: 8, reliability_score: 7, rights_risk_level: "low", default_attribution: "Social Media Today" },
  tubefilter: { name: "Tubefilter", source_type: "rss", url: "https://www.tubefilter.com/feed/", platform: "tubefilter", category_tags: ["creator_economy", "influencer_marketing"], priority_score: 7, reliability_score: 7, rights_risk_level: "low", default_attribution: "Tubefilter" },
  r_marketing: { name: "r/marketing", source_type: "rss", url: "https://www.reddit.com/r/marketing/top/.rss?t=day", platform: "reddit", category_tags: ["marketing_industry", "internet_culture"], priority_score: 5, reliability_score: 5, rights_risk_level: "medium", default_attribution: "r/marketing", notes: "Paused: Reddit answers unauthenticated RSS with 429 (checked 2026-12-11). Needs the Reddit API before it can be switched on.", is_active: false },

  // Business and growth
  forbes: { name: "Forbes", source_type: "rss", url: "https://www.forbes.com/business/feed/", platform: "forbes", category_tags: ["startups_growth", "marketing_industry", "entertainment"], priority_score: 7, reliability_score: 8, rights_risk_level: "low", default_attribution: "Forbes", notes: "Forbes' business feed. Its other section feeds (money, leadership, lifestyle, small business) answered 404 and media-entertainment answered empty on 2026-12-11." },
  fast_company: { name: "Fast Company", source_type: "rss", url: "https://www.fastcompany.com/latest/rss", platform: "fastcompany", category_tags: ["design_creative", "brand_campaigns", "startups_growth"], priority_score: 7, reliability_score: 8, rights_risk_level: "low", default_attribution: "Fast Company" },
  betakit: { name: "BetaKit", source_type: "rss", url: "https://betakit.com/feed/", platform: "betakit", category_tags: ["toronto", "startups_growth", "ai_tech"], priority_score: 6, reliability_score: 7, rights_risk_level: "low", default_attribution: "BetaKit" },

  // Tech and AI
  techcrunch: { name: "TechCrunch", source_type: "rss", url: "https://techcrunch.com/feed/", platform: "techcrunch", category_tags: ["ai_tech", "startups_growth", "social_platforms"], priority_score: 6, reliability_score: 8, rights_risk_level: "low", default_attribution: "TechCrunch" },
  the_verge: { name: "The Verge", source_type: "rss", url: "https://www.theverge.com/rss/index.xml", platform: "theverge", category_tags: ["ai_tech", "social_platforms", "internet_culture"], priority_score: 6, reliability_score: 8, rights_risk_level: "low", default_attribution: "The Verge" },

  // Music business and charts
  mbw: { name: "Music Business Worldwide", source_type: "rss", url: "https://www.musicbusinessworldwide.com/feed/", platform: "mbw", category_tags: ["music_business", "entertainment"], priority_score: 6, reliability_score: 8, rights_risk_level: "low", default_attribution: "Music Business Worldwide" },
  billboard: { name: "Billboard", source_type: "rss", url: "https://www.billboard.com/feed/", platform: "billboard", category_tags: ["music_business", "entertainment"], priority_score: 7, reliability_score: 8, rights_risk_level: "low", default_attribution: "Billboard" },
  rolling_stone_music: { name: "Rolling Stone Music", source_type: "rss", url: "https://www.rollingstone.com/music/feed/", platform: "rollingstone", category_tags: ["music_business", "entertainment"], priority_score: 6, reliability_score: 8, rights_risk_level: "low", default_attribution: "Rolling Stone" },

  // Hip-hop and rap
  lyrical_lemonade: { name: "Lyrical Lemonade (YouTube)", source_type: "rss", url: youtube("UCtylTUUVIGY_i5afsQYeBZA"), platform: "youtube", category_tags: ["music_business", "entertainment", "internet_culture"], region_tags: ["global"], priority_score: 7, reliability_score: 8, rights_risk_level: "medium", default_attribution: "Lyrical Lemonade", notes: "The official channel (@lyricalemonade). lyricallemonade.com has no RSS feed (404 on 2026-12-11), so the channel's uploads are the feed. Commentary and link reference only: never re-cut the videos." },
  the_fader: { name: "The FADER", source_type: "rss", url: "https://www.thefader.com/feed", platform: "thefader", category_tags: ["music_business", "entertainment", "streetwear_fashion"], priority_score: 7, reliability_score: 8, rights_risk_level: "medium", default_attribution: "The FADER" },
  xxl: { name: "XXL", source_type: "rss", url: "https://www.xxlmag.com/feed/", platform: "xxl", category_tags: ["music_business", "entertainment"], priority_score: 6, reliability_score: 7, rights_risk_level: "medium", default_attribution: "XXL" },
  hotnewhiphop: { name: "HotNewHipHop", source_type: "rss", url: "https://www.hotnewhiphop.com/feed", platform: "hotnewhiphop", category_tags: ["music_business", "entertainment", "streetwear_fashion"], priority_score: 6, reliability_score: 6, rights_risk_level: "medium", default_attribution: "HotNewHipHop" },
  hiphopcanada: { name: "HipHopCanada", source_type: "rss", url: "https://hiphopcanada.com/feed/", platform: "hiphopcanada", category_tags: ["music_business", "toronto", "entertainment"], region_tags: ["canada"], priority_score: 6, reliability_score: 7, rights_risk_level: "low", default_attribution: "HipHopCanada" },

  // Record labels: official YouTube channels (labels publish no news RSS:
  // Universal Music answered 404 and Warner Music's feed was empty on 2026-12-11).
  ovo_sound: { name: "OVO Sound (YouTube)", source_type: "rss", url: youtube("UC3rQdmWlTWyk_dGRHuV0_GA"), platform: "youtube", category_tags: ["music_business", "toronto", "entertainment"], region_tags: ["toronto"], priority_score: 7, reliability_score: 9, rights_risk_level: "medium", default_attribution: "OVO Sound", notes: "Official label channel. Releases and rollouts; commentary and link reference only." },
  def_jam: { name: "Def Jam (YouTube)", source_type: "rss", url: youtube("UCJjRC819c6wYhTHJn-gGLoQ"), platform: "youtube", category_tags: ["music_business", "entertainment"], priority_score: 6, reliability_score: 9, rights_risk_level: "medium", default_attribution: "Def Jam", notes: "Official label channel. Commentary and link reference only." },
  republic_records: { name: "Republic Records (YouTube)", source_type: "rss", url: youtube("UCE4pdOAge35Ylr-DJgvllbQ"), platform: "youtube", category_tags: ["music_business", "entertainment"], priority_score: 6, reliability_score: 9, rights_risk_level: "medium", default_attribution: "Republic Records", notes: "Official label channel. Commentary and link reference only." },
  atlantic_records: { name: "Atlantic Records (YouTube)", source_type: "rss", url: youtube("UCe4LM_eKc9ywRmVuBm5pjQg"), platform: "youtube", category_tags: ["music_business", "entertainment"], priority_score: 6, reliability_score: 9, rights_risk_level: "medium", default_attribution: "Atlantic Records", notes: "Official label channel. Commentary and link reference only." },

  // Toronto
  citynews_toronto: { name: "CityNews Toronto", source_type: "rss", url: "https://toronto.citynews.ca/feed/", platform: "citynews", category_tags: ["toronto"], region_tags: ["toronto"], priority_score: 6, reliability_score: 8, rights_risk_level: "low", default_attribution: "CityNews Toronto", notes: "General city news: crime and accidents score low on brand safety, so most of it never packages." },
  narcity_toronto: { name: "Narcity Toronto", source_type: "rss", url: "https://www.narcity.com/feeds/toronto.rss", platform: "narcity", category_tags: ["toronto", "entertainment"], region_tags: ["toronto"], priority_score: 6, reliability_score: 6, rights_risk_level: "low", default_attribution: "Narcity" },
  daily_hive_toronto: { name: "Daily Hive Toronto", source_type: "rss", url: "https://dailyhive.com/feed/toronto", platform: "dailyhive", category_tags: ["toronto", "startups_growth", "entertainment"], region_tags: ["toronto"], priority_score: 6, reliability_score: 7, rights_risk_level: "low", default_attribution: "Daily Hive" },
  now_toronto: { name: "NOW Toronto", source_type: "rss", url: "https://nowtoronto.com/feed", platform: "nowtoronto", category_tags: ["toronto", "entertainment", "music_business"], region_tags: ["toronto"], priority_score: 6, reliability_score: 6, rights_risk_level: "low", default_attribution: "NOW Toronto" },
  blogto: { name: "BlogTO", source_type: "rss", url: "https://www.blogto.com/rss/", platform: "blogto", category_tags: ["toronto", "entertainment"], region_tags: ["toronto"], priority_score: 5, reliability_score: 7, rights_risk_level: "low", default_attribution: "BlogTO", notes: "Paused: BlogTO publishes no public RSS feed (/rss/ and /feed/ answered 404 on 2026-12-11). Import its stories as links instead.", is_active: false },
  toronto_life: { name: "Toronto Life", source_type: "rss", url: "https://torontolife.com/feed/", platform: "torontolife", category_tags: ["toronto", "design_creative"], region_tags: ["toronto"], priority_score: 5, reliability_score: 8, rights_risk_level: "low", default_attribution: "Toronto Life", notes: "Paused: the feed answered 403 to the app on 2026-12-11 (it blocks non-browser readers). Import its stories as links instead.", is_active: false },
  cbc_toronto: { name: "CBC Toronto", source_type: "rss", url: "https://www.cbc.ca/webfeed/rss/rss-canada-toronto", platform: "cbc", category_tags: ["toronto"], region_tags: ["toronto"], priority_score: 5, reliability_score: 9, rights_risk_level: "low", default_attribution: "CBC News", notes: "Paused: the feed timed out from here twice on 2026-12-11. Try switching it on later.", is_active: false },

  // Streetwear and design
  // Art and culture (every feed fetched through lib/sources.js on 2026-12-12).
  // Names match the ones imported desks already use, so loading the pack adds no duplicates.
  artnews: { name: "ARTnews", source_type: "rss", url: "https://www.artnews.com/feed/", platform: "artnews", category_tags: ["design_creative", "entertainment"], priority_score: 7, reliability_score: 8, rights_risk_level: "low", default_attribution: "ARTnews" },
  artnews_market: { name: "ARTnews Market", source_type: "rss", url: "https://www.artnews.com/c/art-news/market/feed/", platform: "artnews", category_tags: ["design_creative", "startups_growth"], priority_score: 6, reliability_score: 8, rights_risk_level: "low", default_attribution: "ARTnews" },
  artnet_news: { name: "Artnet News", source_type: "rss", url: "https://news.artnet.com/feed", platform: "artnet", category_tags: ["design_creative", "entertainment"], priority_score: 7, reliability_score: 8, rights_risk_level: "low", default_attribution: "Artnet News" },
  artnet_market: { name: "Artnet Market", source_type: "rss", url: "https://news.artnet.com/market/feed", platform: "artnet", category_tags: ["design_creative", "startups_growth"], priority_score: 6, reliability_score: 8, rights_risk_level: "low", default_attribution: "Artnet News" },
  the_art_newspaper: { name: "The Art Newspaper", source_type: "rss", url: "https://www.theartnewspaper.com/rss.xml", platform: "theartnewspaper", category_tags: ["design_creative", "entertainment"], priority_score: 7, reliability_score: 9, rights_risk_level: "low", default_attribution: "The Art Newspaper" },
  hyperallergic: { name: "Hyperallergic", source_type: "rss", url: "https://hyperallergic.com/latest/rss/", platform: "hyperallergic", category_tags: ["design_creative", "entertainment"], priority_score: 7, reliability_score: 8, rights_risk_level: "low", default_attribution: "Hyperallergic" },
  hyperallergic_opportunities: { name: "Hyperallergic Opportunities", source_type: "rss", url: "https://hyperallergic.com/tag/opportunities/rss/", platform: "hyperallergic", category_tags: ["design_creative"], priority_score: 6, reliability_score: 8, rights_risk_level: "low", default_attribution: "Hyperallergic", notes: "Open calls, grants and residencies for artists." },
  artsy_news: { name: "Artsy News", source_type: "rss", url: "https://www.artsy.net/rss/news", platform: "artsy", category_tags: ["design_creative", "startups_growth"], priority_score: 6, reliability_score: 7, rights_risk_level: "low", default_attribution: "Artsy" },
  colossal: { name: "Colossal", source_type: "rss", url: "https://www.thisiscolossal.com/feed/", platform: "colossal", category_tags: ["design_creative", "internet_culture"], priority_score: 6, reliability_score: 8, rights_risk_level: "medium", default_attribution: "Colossal", notes: "Artists' work: link to it and credit the artist, never repost the images." },
  booooooom: { name: "Booooooom", source_type: "rss", url: "https://www.booooooom.com/feed/", platform: "booooooom", category_tags: ["design_creative", "internet_culture"], priority_score: 6, reliability_score: 7, rights_risk_level: "medium", default_attribution: "Booooooom", notes: "Artists' work: link to it and credit the artist, never repost the images." },
  observer_arts: { name: "Observer Arts", source_type: "rss", url: "https://observer.com/arts/feed/", platform: "observer", category_tags: ["design_creative", "entertainment"], priority_score: 5, reliability_score: 7, rights_risk_level: "low", default_attribution: "Observer" },
  creative_independent: { name: "The Creative Independent", source_type: "rss", url: "https://thecreativeindependent.com/feed.xml", platform: "creativeindependent", category_tags: ["design_creative", "creator_economy"], priority_score: 5, reliability_score: 8, rights_risk_level: "low", default_attribution: "The Creative Independent" },
  momus: { name: "Momus", source_type: "rss", url: "https://momus.ca/feed/", platform: "momus", category_tags: ["design_creative"], region_tags: ["canada"], priority_score: 5, reliability_score: 8, rights_risk_level: "low", default_attribution: "Momus" },
  akimbo: { name: "Akimbo", source_type: "rss", url: "https://akimbo.ca/feed/", platform: "akimbo", category_tags: ["design_creative", "toronto", "events"], region_tags: ["canada"], priority_score: 5, reliability_score: 7, rights_risk_level: "low", default_attribution: "Akimbo", notes: "Canadian art listings: shows, open calls and jobs." },

  // Newsletters: one writer's read on the internet, platforms and creators
  // (fetched on 2026-12-12). A person's newsletter can also be followed from
  // Sources → Follow a person.
  platformer: { name: "Platformer", source_type: "rss", url: "https://www.platformer.news/feed", platform: "newsletter", category_tags: ["social_platforms", "ai_tech"], priority_score: 7, reliability_score: 9, rights_risk_level: "low", default_attribution: "Platformer (Casey Newton)" },
  embedded: { name: "Embedded", source_type: "rss", url: "https://embedded.substack.com/feed", platform: "substack", category_tags: ["internet_culture", "social_platforms"], priority_score: 6, reliability_score: 8, rights_risk_level: "low", default_attribution: "Embedded (Kate Lindsay)" },
  garbage_day: { name: "Garbage Day", source_type: "rss", url: "https://www.garbageday.email/feed", platform: "newsletter", category_tags: ["internet_culture", "social_platforms"], priority_score: 6, reliability_score: 8, rights_risk_level: "low", default_attribution: "Garbage Day (Ryan Broderick)" },
  link_in_bio: { name: "Link in Bio", source_type: "rss", url: "https://www.milkkarten.net/feed", platform: "newsletter", category_tags: ["social_platforms", "brand_campaigns", "marketing_industry"], priority_score: 7, reliability_score: 8, rights_risk_level: "low", default_attribution: "Link in Bio (Rachel Karten)" },

  hypebeast: { name: "Hypebeast", source_type: "rss", url: "https://hypebeast.com/feed", platform: "hypebeast", category_tags: ["streetwear_fashion", "brand_campaigns", "design_creative"], priority_score: 7, reliability_score: 8, rights_risk_level: "medium", default_attribution: "Hypebeast", notes: "Inspiration only. Never copy posts or images." },

  // Always there
  manual: { name: "Manual import", source_type: "manual", url: null, platform: "manual", category_tags: ["internet_culture"], priority_score: 5, reliability_score: 10, rights_risk_level: "low", default_attribution: "", notes: "Paste any public link from the Desk tab for a commentary package." },
  social_tracker: { name: "Instagram / TikTok tracker", source_type: "social_tracker", url: null, platform: "instagram", category_tags: ["creator_economy", "internet_culture"], priority_score: 5, reliability_score: 5, rights_risk_level: "high", default_attribution: "", notes: "Social platforms are not scraped. Paste public post links as manual imports: commentary and link reference only, never reposted media. Instagram Business and Creator accounts can be followed from Sources > Follow a person once the app has a Meta token (README > Instagram).", is_active: false }
});

/**
 * The packs. `keywords` decide the recommendation (matched against a desk's
 * lane, categories and audience); `categories` count double. "basics" is in
 * every desk's list.
 */
export const SOURCE_PACKS = Object.freeze([
  { key: "basics", name: "Basics", description: "Manual link import and the social tracker note. Every desk gets these.", always: true, sources: ["manual", "social_tracker"], keywords: [], categories: [] },
  { key: "marketing_creator", name: "Marketing and creators", description: "Adweek, Marketing Dive, Digiday, Social Media Today, Tubefilter.", sources: ["adweek", "marketing_dive", "digiday", "social_media_today", "tubefilter", "r_marketing"], keywords: ["marketing", "brand", "advertis", "campaign", "creator", "influencer", "social", "platform", "agency", "ugc", "short-form", "partnership"], categories: ["marketing_industry", "brand_campaigns", "creator_economy", "influencer_marketing", "social_platforms"] },
  { key: "business", name: "Business and growth", description: "Forbes, Fast Company, BetaKit.", sources: ["forbes", "fast_company", "betakit"], keywords: ["business", "startup", "growth", "founder", "company", "companies", "entrepreneur", "small business", "funding", "industry", "sales"], categories: ["startups_growth", "marketing_industry"] },
  { key: "tech_ai", name: "Tech and AI", description: "TechCrunch, The Verge.", sources: ["techcrunch", "the_verge"], keywords: ["ai", "tech", "software", "search", "seo", "web", "app", "product", "platform", "tool", "automation"], categories: ["ai_tech", "social_platforms"] },
  { key: "music_industry", name: "Music business", description: "Music Business Worldwide, Billboard, Rolling Stone.", sources: ["mbw", "billboard", "rolling_stone_music"], keywords: ["music", "artist", "album", "label", "release", "rollout", "tour", "chart", "entertainment", "song"], categories: ["music_business", "entertainment"] },
  { key: "hiphop", name: "Hip-hop and rap", description: "Lyrical Lemonade, The FADER, XXL, HotNewHipHop, HipHopCanada.", sources: ["lyrical_lemonade", "the_fader", "xxl", "hotnewhiphop", "hiphopcanada"], keywords: ["hip-hop", "hip hop", "rap", "music video", "underground", "artist", "drill", "streetwear"], categories: ["music_business", "hip_hop", "rap_news", "underground_music", "music_videos"] },
  { key: "labels", name: "Record labels", description: "OVO Sound, Def Jam, Republic, Atlantic: official YouTube channels.", sources: ["ovo_sound", "def_jam", "republic_records", "atlantic_records"], keywords: ["label", "release", "rollout", "artist", "music video", "single", "album", "a&r"], categories: ["music_business", "music_videos"] },
  { key: "toronto", name: "Toronto", description: "CityNews, Narcity, Daily Hive, NOW Toronto (BlogTO, Toronto Life and CBC kept paused).", sources: ["citynews_toronto", "narcity_toronto", "daily_hive_toronto", "now_toronto", "blogto", "toronto_life", "cbc_toronto"], keywords: ["toronto", "canada", "canadian", "ontario", "the 6", "6ix", "local", "city", "nightlife", "events"], categories: ["toronto", "nightlife", "events", "local_business"] },
  { key: "art", name: "Art and culture", description: "ARTnews, Artnet, The Art Newspaper, Hyperallergic, Artsy, Colossal, Booooooom, Momus, Akimbo and more.", sources: ["artnews", "artnet_news", "the_art_newspaper", "hyperallergic", "colossal", "booooooom", "artsy_news", "artnews_market", "artnet_market", "hyperallergic_opportunities", "observer_arts", "creative_independent", "momus", "akimbo"], keywords: ["art", "artist", "gallery", "galleries", "museum", "exhibition", "painting", "sculpture", "collector", "auction", "curator", "fine art", "contemporary"], categories: ["design_creative", "art_design"] },
  { key: "newsletters", name: "Newsletters", description: "Platformer, Embedded, Garbage Day, Link in Bio.", sources: ["platformer", "embedded", "garbage_day", "link_in_bio"], keywords: ["internet", "online", "social media", "platform", "creator", "newsletter", "meme", "trend", "culture"], categories: ["internet_culture", "social_platforms", "creator_economy"] },
  { key: "streetwear_design", name: "Streetwear and design", description: "Hypebeast, Fast Company.", sources: ["hypebeast", "fast_company"], keywords: ["streetwear", "fashion", "sneaker", "design", "visual", "drop", "collab", "creative"], categories: ["streetwear_fashion", "design_creative", "fashion", "sneakers", "art_design"] }
]);

export const PACK_KEYS = SOURCE_PACKS.map((pack) => pack.key);

export function packByKey(key) {
  return SOURCE_PACKS.find((pack) => pack.key === key) || null;
}

/** A copy of a library source, ready for store.loadStarterSources. */
function sourceEntry(id) {
  const source = SOURCE_LIBRARY[id];
  if (!source) throw new Error(`Unknown library source ${id}.`);
  return { ...source, category_tags: [...source.category_tags], region_tags: [...(source.region_tags || ["global"])] };
}

/**
 * The starter sources for a set of packs: basics first, then each pack's
 * sources in pack order, each source once. Unknown pack keys are ignored.
 */
export function sourcesForPacks(keys = []) {
  const wanted = new Set(keys);
  const ids = [];
  for (const pack of SOURCE_PACKS) {
    if (!pack.always && !wanted.has(pack.key)) continue;
    for (const id of pack.sources) if (!ids.includes(id)) ids.push(id);
  }
  // Basics last: the list reads feeds first, the manual entries after.
  const basics = packByKey("basics").sources;
  return [...ids.filter((id) => !basics.includes(id)), ...basics].map(sourceEntry);
}

const escapeRe = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A keyword matches at the start of a word ("advertis" finds "advertising"); short ones match whole words only ("ai" is not "aim"). */
function keywordPattern(keyword) {
  const k = escapeRe(keyword.trim().toLowerCase());
  return new RegExp(keyword.trim().length <= 3 ? `\\b${k}\\b` : `\\b${k}`);
}

/**
 * Rank the packs for a desk from what it says it covers. A pack scores a
 * point per keyword found in the desk's lane and audience text, and a point
 * per category in `categories`: pass only categories a person picked for this
 * desk, never the engine's default list (it names nearly every pack's
 * categories, so it would recommend the same packs for everyone). Returns every
 * pack (basics excluded), best first, each flagged recommended or not: the top
 * three that score at least 2, else the single best that scores at all.
 */
export function suggestPacks({ lane = [], categories = [], audience = "" } = {}) {
  const text = [...(Array.isArray(lane) ? lane : [lane]), audience].join(" \n ").toLowerCase();
  const cats = new Set((categories || []).map(String));
  const order = (a, b) => b.score - a.score || PACK_KEYS.indexOf(a.key) - PACK_KEYS.indexOf(b.key);
  const scored = SOURCE_PACKS.filter((pack) => !pack.always)
    .map((pack) => {
      const keywordHits = pack.keywords.filter((k) => keywordPattern(k).test(text)).length;
      const categoryHits = pack.categories.filter((c) => cats.has(c)).length;
      return { key: pack.key, name: pack.name, description: pack.description, size: pack.sources.length, score: keywordHits + categoryHits };
    })
    .sort(order);
  let picks = scored.filter((pack) => pack.score >= 2).slice(0, 3).map((pack) => pack.key);
  if (!picks.length && scored[0]?.score > 0) picks = [scored[0].key];
  return scored.map((pack) => ({ ...pack, recommended: picks.includes(pack.key) }));
}
