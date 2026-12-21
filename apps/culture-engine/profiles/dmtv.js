// The DMTV profile: its Culture Engine block, ported from the original
// stfphen/dmtv-culture-engine (via the platform's tenant config, which no longer
// carries it).
//
// Kept as config so DMTV can be switched on from Settings once its own engine is
// finished. It is OFF (`enabled: false`): DGTL is the desk the engine runs for
// today. What is preserved from the original:
//   - the lane (Toronto hip-hop, nightlife, streetwear, creative scene),
//   - its 18 categories, keyword lexicons and score weights (category_fit is
//     the best of hip-hop/music, nightlife/events and streetwear/visual),
//   - the eight-franchise slate, post formats and caption platforms,
//   - the approved-source list (feeds that the platform cannot pull yet are
//     kept inactive with a note, so nothing is lost).
//
// The graphics follow DMTV's own posts from 2026 (seven reference posts the
// owner sent on 2026-12-14), not the original engine's 1080x1080 flyers:
//   - 1080x1350 "grain_poster": one big condensed question in white capitals,
//     centred, on a textured ground (black grain, charcoal denim twill, a pale
//     blue painted wall), "Let us know in the comments" and a speech bubble
//     under it, the wordmark small in the top-left corner;
//   - carousels open on the question, run FAQ-style pages (a big title
//     top-left, heading and answer stacked down the left) and close on
//     "Follow" beside the DM mark over a photo;
//   - posts are questions to the audience (hookStyle "question"), with the
//     story as one line above.
//   - Anton for every capital (OFL, assets/fonts/anton/), chosen from four free
//     condensed faces as the closest to the posts' headline face; Geist 500 for
//     "Follow".
//   - photos are in colour now (the posts use full-colour street portraits).
//
// Logo slots, empty until DMTV sends the files (never redrawn from a screenshot):
//   - brand.mark: the "digital music" wordmark for the top-left corner. Until
//     it arrives, the corner carries the DM mark.
//   - a franchise's `mark`: a series' own logo under its posts (e.g. "A Minute
//     of Music"), as /assets/brand/<file>.png or .svg.
//
// The mark and palette come from DMTV's own site, stfphen/dmtv-site at ff5af00
// (2026-09-28), not from the original engine, whose gold and Helvetica/Poppins
// were never DMTV's:
//   - the DM mark: public/assets/brand/dm-logo-white.png, resized to 960px wide
//     into assets/brand/dmtv-culture-logo.png. White on ink, never recoloured.
//   - the monotone palette (styles.css, components/showcase/Showcase.module.css):
//     ink #0A0A0B and paper #F4F4F2. Every other tone below is paper laid over
//     ink at the site's own alphas (4, 8, 12, 24, 56, 90%). The type stays ink
//     and paper; colour comes only from the grounds and the photos.
//   - Geist, the site's body face (app/fonts.css), vendored under assets/fonts/.
//   - a library of its own footage for the photo picker: the three hero frames
//     the site's share-card script marks as clean plates (assets/media/dmtv/,
//     provenance in SOURCE.md there).
//
// Not finished, and why this stays off: YouTube search and event adapters were
// never ported, and the source list needs re-verifying.

const HIP_HOP = ["rap", "hip-hop", "hip hop", "mixtape", "verse", "bars", "freestyle", "drill", "producer", "beat"];
const TORONTO = ["toronto", "the 6", "the six", "ovo", "drake", "6ix", "ontario", "scarborough", "416", "tdot"];
const NIGHTLIFE = ["club", "nightlife", "party", "dj", "venue", "rave", "afterparty", "promoter", "door", "guestlist"];
const STREETWEAR = ["streetwear", "sneaker", "drop", "collab", "fashion", "fit", "outfit", "capsule", "grail", "hypebeast"];
const MUSIC = ["album", "single", "ep", "release", "rollout", "video", "tour", "feature", "label", "stream"];
const EVENT = ["event", "show", "concert", "festival", "tonight", "weekend", "tickets", "lineup", "date"];

export const dmtvCulture = {
  enabled: false,
  desk: "Culture Desk",
  templatePack: "grain_poster",
  handle: "@dmtv",
  brand: {
    logo: "/assets/brand/dmtv-culture-logo.png",
    // The corner wordmark ("digital music"): empty until DMTV sends the file. The DM mark stands in.
    mark: "",
    // The closing frame of a carousel: this word beside the DM mark.
    actionLabel: "Follow",
    // Under every question.
    prompt: "Let us know in the comments",
    // The grounds a graphic is set on, one per graphic by a hash of its headline.
    grounds: ["grain", "denim", "blue_wall"],
    // Ink and paper, and paper over ink at the site's alphas. Every key is set,
    // so nothing falls back to another desk's palette.
    colors: {
      background: "#0A0A0B", // ink
      surface: "#131314", // paper 4%
      surfaceRaised: "#1D1D1E", // paper 8%
      line: "#262627", // paper 12%
      text: "#F4F4F2", // paper
      textMuted: "#DDDDDB", // paper 90%: body copy
      textDim: "#8D8D8C", // paper 56%: meta, credits
      textGhost: "#424242", // paper 24%
      kicker: "#F4F4F2",
      accent: "#F4F4F2"
    },
    fontHeading: "Anton",
    fontLabel: "Anton",
    fontBody: "Geist",
    type: {
      display: { family: "Anton", weight: 400, case: "upper" },
      label: { family: "Anton", weight: 400 },
      body: { family: "Geist", weight: 500 }
    },
    photoFinish: "colour"
  },
  // DMTV's own footage, offered in the photo picker before stock sources. Each
  // frame shows an artist DMTV filmed: the rights note says who, and to keep
  // them behind DMTV's own stories.
  mediaLibrary: {
    owner: "DMTV",
    items: [
      { id: "stage", file: "assets/media/dmtv/stage.jpg", title: "Stage", pictured: "an artist from DMTV's hero reel, mid-verse", tags: ["stage", "live", "performance", "show", "concert", "rap", "verse"] },
      { id: "artist", file: "assets/media/dmtv/artist.jpg", title: "Artist", pictured: "an artist from DMTV's hero reel, against a shutter", tags: ["artist", "portrait", "street", "streetwear", "fashion", "fit"] },
      { id: "city", file: "assets/media/dmtv/city.jpg", title: "City", pictured: "an artist from DMTV's hero reel, under an overpass", tags: ["city", "toronto", "street", "urban", "scene", "night"] }
    ]
  },
  lane: [
    "Toronto hip-hop and rap",
    "underground and emerging music",
    "nightlife, parties and events",
    "streetwear, sneakers and fashion",
    "music videos and rollouts",
    "art, design and the creative scene",
    "internet and creator culture"
  ],
  audience: "Toronto culture: rap fans, partygoers, streetwear heads, artists, DJs, promoters and creatives",
  voice:
    "Talks to Toronto like it's part of it: short, direct questions to the people who follow it (\"What are y'all thoughts on…\", \"Who's had the greatest…\", \"Who do y'all want to see…\"). Confident, concise, culture-aware, not corny. No fake slang, no overclaiming, never state rumours as facts, never fabricate quotes. Use \"DMTV take\" only for original commentary.",
  ctaStyle: "Conversation, not commands: a question, then \"Let us know in the comments\". Never \"tag a friend\".",
  // Every post and carousel cover asks the audience something (see the voice).
  hookStyle: "question",
  // The questions asked when no model is writing, by category. Each stands
  // beside the story's own line, so none names a subject of its own.
  questions: {
    default: ["What are y'all thoughts on this?", "Where do y'all stand on this one?", "How are y'all feeling about this?", "What's y'all's take on this one?"],
    hip_hop: ["What are y'all thoughts on this?", "Where does this rank for y'all?", "Who's doing it better right now?", "What's y'all's take on this one?"],
    rap_news: ["What are y'all thoughts on this?", "Where do y'all stand on this one?", "How are y'all feeling about this move?"],
    underground_music: ["Were y'all on this early?", "Who are y'all putting on next?", "What are y'all thoughts on this?"],
    music_videos: ["How are y'all rating these visuals out of 10?", "Best visuals of the year so far?", "What are y'all thoughts on this rollout?"],
    toronto: ["What does Toronto think about this?", "How are y'all feeling about this, Toronto?", "What are y'all thoughts on this?"],
    nightlife: ["Who's pulling up?", "Where are y'all spending the weekend?", "Who's going?"],
    events: ["Who's pulling up?", "Who's going?", "Who are y'all most excited to see?"],
    streetwear: ["Cop or pass?", "Would y'all wear this?", "Hit or miss?"],
    sneakers: ["Cop or pass?", "Would y'all cop these?", "Hit or miss?"],
    fashion: ["Hit or miss?", "Would y'all wear this?", "How would y'all style this?"],
    brand_drops: ["Cop or pass?", "Hit or miss?", "Would y'all cop?"],
    aesthetic_reference: ["Hit or miss?", "What stands out to y'all here?"],
    art_design: ["What stands out to y'all here?", "Hit or miss?"],
    podcast_interviews: ["Who should be on next?", "What are y'all thoughts on this conversation?"]
  },
  categories: [
    "hip_hop", "rap_news", "underground_music", "toronto", "nightlife", "streetwear", "fashion",
    "sneakers", "art_design", "internet_culture", "entertainment", "creator_culture",
    "podcast_interviews", "events", "music_videos", "brand_drops", "local_business", "aesthetic_reference"
  ],
  // The original weights (sum 100). The three zero-weight dimensions feed
  // category_fit, exactly as the original's max() did.
  dimensions: [
    { key: "culture_fit", label: "Culture fit", weight: 15, base: 4, hitWeight: 1, keywords: [...HIP_HOP, ...STREETWEAR, ...MUSIC], categories: ["hip_hop"], categoryBoost: 3 },
    { key: "audience_fit", label: "DMTV audience fit", weight: 15, base: 4, hitWeight: 1, keywords: [...HIP_HOP, ...NIGHTLIFE, ...STREETWEAR] },
    { key: "freshness", label: "Freshness", weight: 10, kind: "freshness" },
    { key: "visual_potential", label: "Visual potential", weight: 10, base: 3, hitWeight: 1, keywords: STREETWEAR, categories: ["aesthetic_reference"], categoryBoost: 3, thumbnailBonus: 2 },
    { key: "conversation_potential", label: "Conversation potential", weight: 10, base: 4, hitWeight: 1, keywords: [...HIP_HOP, ...NIGHTLIFE] },
    { key: "originality_opportunity", label: "Room for an original take", weight: 10, base: 5, hitWeight: 1, keywords: ["streetwear", "rap", "hip-hop", "hip hop", "drill"] },
    { key: "local_relevance", label: "Toronto relevance", weight: 10, base: 2, hitWeight: 2, keywords: TORONTO, categories: ["toronto"], categoryBoost: 3 },
    { key: "hiphop_music", label: "Hip-hop and music relevance", weight: 0, base: 3, hitWeight: 1, keywords: [...HIP_HOP, ...MUSIC], categories: ["rap_news"], categoryBoost: 3 },
    { key: "streetwear_visual", label: "Streetwear and visual relevance", weight: 0, base: 3, hitWeight: 2, keywords: STREETWEAR, categories: ["streetwear"], categoryBoost: 3 },
    { key: "nightlife_event", label: "Nightlife and event relevance", weight: 0, base: 2, hitWeight: 1, keywords: [...NIGHTLIFE, ...EVENT], categories: ["nightlife", "events"], categoryBoost: 3 },
    { key: "category_fit", label: "Category fit", weight: 10, kind: "max_of", maxOf: ["hiphop_music", "streetwear_visual", "nightlife_event"] },
    { key: "brand_safety", label: "Brand safety", weight: 5, kind: "brand_safety" },
    { key: "rights_safety", label: "Rights safety", weight: 5, kind: "rights_safety" }
  ],
  riskKeywords: ["arrest", "shooting", "died", "death", "lawsuit", "allegation", "leaked", "rumor", "rumour", "beef", "diss", "explicit"],
  thresholds: { generate: 80, draft: 65, watchlist: 50 },
  franchises: [
    { key: "culture_radar", name: "Culture Radar", signal: "sends", cats: ["rap_news", "brand_drops", "entertainment", "music_videos"], blurb: "Fast, factual, DMTV-first on the update." },
    { key: "dmtv_take", name: "DMTV Take", signal: "comments", original: true, cats: ["hip_hop", "rap_news", "streetwear", "entertainment"], blurb: "Original commentary on a move." },
    { key: "before_it_pops", name: "Before It Pops", signal: "saves", cats: ["underground_music", "creator_culture", "local_business"], blurb: "Emerging Toronto artist, brand or event discovery." },
    { key: "fit_check", name: "Rate This Fit", signal: "comments", cats: ["streetwear", "fashion", "sneakers"], blurb: "Streetwear and event styling spotlight." },
    { key: "who_ran_the_city", name: "Who Ran The City", signal: "saves", cats: ["nightlife", "events", "toronto"], blurb: "Weekend nightlife and event recap." },
    { key: "weekend_map", name: "Weekend Map", signal: "saves", cats: ["events", "nightlife", "toronto"], blurb: "Upcoming events guide." },
    { key: "best_bars", name: "Best Toronto Bars", signal: "comments", cats: ["hip_hop", "toronto", "music_videos"], blurb: "Local rap spotlight (permission-first)." },
    { key: "aesthetic", name: "Aesthetic Breakdown", signal: "saves", cats: ["aesthetic_reference", "streetwear", "art_design", "music_videos"], blurb: "The visual language behind a drop, video or campaign." }
  ],
  postFormats: ["Question", "Culture Radar", "DMTV Take", "Scene Watch", "Aesthetic Breakdown"],
  // The scene's own sign-offs: without these the desk would inherit DGTL's
  // B2B lines ("Bookmark it before your next campaign review").
  ctaLines: {
    sends: ["Send this to the group chat.", "Tag who needs to see this.", "Pass it to your day ones.", "Share it before it's everywhere."],
    saves: ["Save this one.", "Keep this for the weekend.", "Save it before you forget.", "One for the archive."],
    comments: ["Let us know in the comments.", "Tell us in the comments.", "Sound off in the comments.", "Drop it in the comments."]
  },
  captionClosers: {
    sends: ["Send it to the group chat.", "Tag someone who needs this.", "Pass it on."],
    saves: ["Save it for later.", "Keep this one close.", "One for the archive."],
    comments: ["Sound off in the comments.", "Where do you stand?", "Drop your take below."]
  },
  // The original engine's three assets. The poster pack has no stat or brief
  // layout, so the newer types stay off for this desk.
  assetTypes: ["post", "quote_card", "carousel"],
  captionPlatforms: ["instagram", "tiktok", "youtube_shorts", "x", "story"],
  hashtags: {
    base: ["#DMTV", "#culture"],
    byCategory: {
      hip_hop: "#hiphop",
      rap_news: "#rap",
      underground_music: "#newmusic",
      toronto: "#toronto",
      nightlife: "#torontonightlife",
      streetwear: "#streetwear",
      fashion: "#fashion",
      sneakers: "#sneakers",
      art_design: "#design",
      events: "#torontoevents",
      music_videos: "#musicvideo",
      brand_drops: "#drop"
    }
  },
  maxItemsPerSource: 12,
  maxPackagesPerRun: 8,
  // The original approved-source list. URLs are starting points: verify each
  // feed and its terms before switching DMTV on.
  starterSources: [
    { name: "Pitchfork News", source_type: "rss", url: "https://pitchfork.com/feed/feed-news/rss", platform: "pitchfork", category_tags: ["rap_news", "music_videos", "entertainment"], region_tags: ["global"], priority_score: 8, reliability_score: 9, rights_risk_level: "low", default_attribution: "Pitchfork" },
    { name: "Stereogum", source_type: "rss", url: "https://www.stereogum.com/feed/", platform: "stereogum", category_tags: ["underground_music", "rap_news", "entertainment"], region_tags: ["global"], priority_score: 7, reliability_score: 8, rights_risk_level: "low", default_attribution: "Stereogum" },
    { name: "The FADER", source_type: "rss", url: "https://www.thefader.com/feed", platform: "thefader", category_tags: ["hip_hop", "streetwear", "music_videos", "fashion"], region_tags: ["global"], priority_score: 8, reliability_score: 8, rights_risk_level: "medium", default_attribution: "The FADER", notes: "Feed moved from /rss to /feed (the new URL answered on 2026-12-11)." },
    { name: "XXL", source_type: "rss", url: "https://www.xxlmag.com/feed/", platform: "xxl", category_tags: ["hip_hop", "rap_news"], region_tags: ["global"], priority_score: 7, reliability_score: 7, rights_risk_level: "medium", default_attribution: "XXL" },
    { name: "HipHopDX", source_type: "rss", url: "https://hiphopdx.com/feed", platform: "hiphopdx", category_tags: ["hip_hop", "rap_news", "underground_music"], region_tags: ["global"], priority_score: 7, reliability_score: 7, rights_risk_level: "medium", default_attribution: "HipHopDX", notes: "Paused: the feed URL answered 410 on 2026-12-11. Find the current feed URL before switching it on.", is_active: false },
    { name: "2DOPEBOYZ", source_type: "rss", url: "https://2dopeboyz.com/feed/", platform: "2dopeboyz", category_tags: ["hip_hop", "underground_music"], region_tags: ["global"], priority_score: 6, reliability_score: 6, rights_risk_level: "medium", default_attribution: "2DOPEBOYZ", notes: "Verify feed." },
    { name: "BrooklynVegan", source_type: "rss", url: "https://www.brooklynvegan.com/feed/", platform: "brooklynvegan", category_tags: ["underground_music", "entertainment", "events"], region_tags: ["global"], priority_score: 6, reliability_score: 7, rights_risk_level: "low", default_attribution: "BrooklynVegan" },
    { name: "Hypebeast", source_type: "rss", url: "https://hypebeast.com/feed", platform: "hypebeast", category_tags: ["streetwear", "sneakers", "fashion", "brand_drops", "art_design"], region_tags: ["global"], priority_score: 9, reliability_score: 9, rights_risk_level: "medium", default_attribution: "Hypebeast", notes: "Inspiration only. Never copy posts." },
    { name: "Highsnobiety", source_type: "rss", url: "https://www.highsnobiety.com/feed/", platform: "highsnobiety", category_tags: ["streetwear", "fashion", "brand_drops", "aesthetic_reference"], region_tags: ["global"], priority_score: 8, reliability_score: 9, rights_risk_level: "medium", default_attribution: "Highsnobiety" },
    { name: "Complex Music", source_type: "rss", url: "https://www.complex.com/music/rss", platform: "complex", category_tags: ["hip_hop", "rap_news", "entertainment", "sneakers"], region_tags: ["global"], priority_score: 8, reliability_score: 8, rights_risk_level: "medium", default_attribution: "Complex", notes: "Paused: the feed URL answered 404 on 2026-12-11. Find the current feed URL before switching it on.", is_active: false },
    { name: "Sneaker News", source_type: "rss", url: "https://sneakernews.com/feed/", platform: "sneakernews", category_tags: ["sneakers", "streetwear", "brand_drops"], region_tags: ["global"], priority_score: 6, reliability_score: 8, rights_risk_level: "low", default_attribution: "Sneaker News" },
    { name: "Nice Kicks", source_type: "rss", url: "https://www.nicekicks.com/feed/", platform: "nicekicks", category_tags: ["sneakers", "streetwear"], region_tags: ["global"], priority_score: 5, reliability_score: 7, rights_risk_level: "low", default_attribution: "Nice Kicks" },
    { name: "Dazed", source_type: "rss", url: "https://www.dazeddigital.com/rss", platform: "dazed", category_tags: ["fashion", "art_design", "internet_culture", "aesthetic_reference"], region_tags: ["global"], priority_score: 6, reliability_score: 7, rights_risk_level: "medium", default_attribution: "Dazed" },
    { name: "r/hiphopheads", source_type: "rss", url: "https://www.reddit.com/r/hiphopheads/top/.rss?t=day", platform: "reddit", category_tags: ["hip_hop", "rap_news", "underground_music"], region_tags: ["global"], priority_score: 7, reliability_score: 7, rights_risk_level: "medium", default_attribution: "r/hiphopheads", notes: "Paused: Reddit answers unauthenticated RSS with 429 (checked 2026-12-11). Needs the Reddit API before it can be switched on.", is_active: false },
    { name: "r/streetwear", source_type: "rss", url: "https://www.reddit.com/r/streetwear/top/.rss?t=day", platform: "reddit", category_tags: ["streetwear", "fashion"], region_tags: ["global"], priority_score: 6, reliability_score: 6, rights_risk_level: "medium", default_attribution: "r/streetwear", notes: "Paused: Reddit answers unauthenticated RSS with 429 (checked 2026-12-11). Needs the Reddit API before it can be switched on.", is_active: false },
    { name: "r/Sneakers", source_type: "rss", url: "https://www.reddit.com/r/Sneakers/top/.rss?t=day", platform: "reddit", category_tags: ["sneakers", "streetwear"], region_tags: ["global"], priority_score: 5, reliability_score: 6, rights_risk_level: "medium", default_attribution: "r/Sneakers", notes: "Paused: Reddit answers unauthenticated RSS with 429 (checked 2026-12-11). Needs the Reddit API before it can be switched on.", is_active: false },
    { name: "r/toronto", source_type: "rss", url: "https://www.reddit.com/r/toronto/top/.rss?t=day", platform: "reddit", category_tags: ["toronto", "nightlife", "events", "local_business"], region_tags: ["toronto"], priority_score: 6, reliability_score: 6, rights_risk_level: "medium", default_attribution: "r/toronto", notes: "Paused: Reddit answers unauthenticated RSS with 429 (checked 2026-12-11). Needs the Reddit API before it can be switched on.", is_active: false },
    { name: "BlogTO", source_type: "rss", url: "https://www.blogto.com/rss/", platform: "blogto", category_tags: ["toronto", "events", "local_business", "nightlife"], region_tags: ["toronto"], priority_score: 7, reliability_score: 7, rights_risk_level: "low", default_attribution: "BlogTO", notes: "Paused: BlogTO publishes no public RSS feed (404 on 2026-12-11). Import its stories as links instead.", is_active: false },
    { name: "NOW Toronto", source_type: "rss", url: "https://nowtoronto.com/feed", platform: "nowtoronto", category_tags: ["toronto", "events", "nightlife", "entertainment"], region_tags: ["toronto"], priority_score: 6, reliability_score: 6, rights_risk_level: "low", default_attribution: "NOW Toronto", notes: "Feed answered on 2026-12-11." },
    { name: "Exclaim!", source_type: "rss", url: "https://exclaim.ca/rss", platform: "exclaim", category_tags: ["underground_music", "rap_news", "toronto", "events"], region_tags: ["toronto", "canada"], priority_score: 6, reliability_score: 7, rights_risk_level: "low", default_attribution: "Exclaim!", notes: "Paused: /rss and /feed both answered 404 on 2026-12-11. Find the current feed URL before switching it on.", is_active: false },
    { name: "Resident Advisor Toronto", source_type: "manual", url: "https://ra.co/events/ca/toronto", platform: "ra", category_tags: ["nightlife", "events"], region_tags: ["toronto"], priority_score: 7, reliability_score: 6, rights_risk_level: "medium", default_attribution: "Resident Advisor", notes: "No open feed. Paste event links as manual imports." },
    { name: "YouTube channel (set channel_id)", source_type: "rss", url: "https://www.youtube.com/feeds/videos.xml?channel_id=REPLACE_CHANNEL_ID", platform: "youtube", category_tags: ["podcast_interviews", "hip_hop", "music_videos"], region_tags: ["global"], priority_score: 5, reliability_score: 7, rights_risk_level: "medium", default_attribution: "YouTube channel", notes: "Replace REPLACE_CHANNEL_ID with a real channel id, then switch on.", is_active: false },
    { name: "Podcast (set RSS feed)", source_type: "rss", url: "https://example.com/REPLACE_WITH_PODCAST_FEED.xml", platform: "podcast", category_tags: ["podcast_interviews", "hip_hop", "creator_culture"], region_tags: ["global"], priority_score: 5, reliability_score: 6, rights_risk_level: "low", default_attribution: "Podcast", notes: "Paste a real podcast RSS feed, then switch on.", is_active: false },
    { name: "Instagram manual import", source_type: "social_tracker", url: "https://www.instagram.com/", platform: "instagram", category_tags: ["hip_hop", "streetwear", "nightlife", "aesthetic_reference"], region_tags: ["toronto"], priority_score: 6, reliability_score: 5, rights_risk_level: "high", default_attribution: "Instagram", notes: "Not scraped. Paste public post links as manual imports: commentary and link reference only, never reposted media.", is_active: false },
    { name: "6ixBuzzTV tracker", source_type: "social_tracker", url: "https://www.instagram.com/6ixbuzztv/", platform: "instagram", category_tags: ["toronto", "hip_hop", "nightlife"], region_tags: ["toronto"], priority_score: 5, reliability_score: 5, rights_risk_level: "high", default_attribution: "6ixBuzzTV", notes: "Manual import only. Commentary and reference, not reposting.", is_active: false },
    { name: "DMTV manual import", source_type: "manual", url: null, platform: "dmtv", category_tags: ["aesthetic_reference", "creator_culture"], region_tags: ["toronto"], priority_score: 5, reliability_score: 10, rights_risk_level: "low", default_attribution: "DMTV", notes: "Paste any public link for a commentary package." }
  ]
};

// DMTV's tenant brand, as its site's studio config has it (graphics read name,
// logoText and primaryColor from it; the culture block's own brand wins).
export const dmtvProfile = Object.freeze({
  id: "dmtv",
  slug: "dmtv",
  brand: { name: "DMTV", logoText: "DMTV", logo: "", primaryColor: "#f4f4f2" },
  culture: dmtvCulture
});
