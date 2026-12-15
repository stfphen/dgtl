// The Yang desk: Lhymon "Yang" Fontanilla, day trader first, hooper and dresser
// second. Built from the two Oction deliverables of 9 December 2026: the YANG
// RAZOR brand kit (v1.0, the "Razor" direction Yang approved on the 9 December
// call) and the Yang x Oction campaign hub (content strategy, calendar, rules).
// Neither file is in the repo; the facts used here are quoted from them below.
//
// What carries over:
//   - the brand: black ground, white hand-cut slash wordmark, one volt accent,
//     Anton / Archivo / JetBrains Mono, the slash bar, highlight and 8-degree
//     skew (template pack "slash_bar"), the logo files (assets/brand/yang-*)
//   - the strategy: "Yang showed me it's possible". Three worlds, The Desk
//     (trading, 50%), The Court (basketball, 30%), The Fit and The Road (20%);
//     the free Telegram is the call to action everywhere
//   - the hard rules (blueprint section 10) as desk rules, risk keywords and a
//     disclaimer on every trading package
//
// Open, and why some of this is a proposal:
//   - Anton is vendored (assets/fonts/anton/, added for DMTV on 2026-12-14), so
//     headlines draw in it. Archivo is not vendored yet, so body copy and labels
//     draw in Manrope until its files are in assets/fonts (or
//     ~/.culture-engine/fonts, then Refresh fonts). JetBrains Mono is vendored in
//     Regular only, so the data text (dates, handle, numbers) draws Regular, not Bold.
//   - Market Take and Setup Sunday are the strategy's own formats (the daily X
//     market take, the Sunday watchlist stream). The Desk, The Court and Fit
//     and Road are the three worlds used as news streams: proposals, not series
//     Yang has agreed to.
//   - The hub wants Telegram joins tracked per source with separate invite
//     links. The sign-off uses the public link until those exist.
//   - "#daytrader" is a placeholder base hashtag: the kit names none.

const CLEAN = ["arrest", "shooting", "killed", "died", "dies", "passed away", "death", "lawsuit", "allegation", "leaked", "rumor", "rumour", "assault", "explicit", "scam", "fraud", "racist", "harass"];
// Blueprint section 10 as keywords. Substring matches: "token" also catches
// "tokens" and "tokenized", so plenty of crypto news will wait for a person.
// That is the intent: coins and tokens are never this desk's content.
const COINS = ["memecoin", "meme coin", "token", "airdrop", "presale", "pre-sale", "altcoin", "nft", "pump and dump", "rug pull"];
const PROMISES = ["guaranteed", "easy money", "get rich", "passive income", "copy my trades", "signals group"];
const GAMBLING = ["betting", "sportsbook", "parlay", "casino", "gambling", "prop bet"];
// No broker names until legal signs off. Brokers in a story push it to review.
const BROKERS = ["robinhood", "webull", "etoro", "interactive brokers", "td ameritrade", "schwab", "tastytrade", "thinkorswim", "ninjatrader", "plus500", "oanda"];

// Whole-ish phrases where a short word would match inside another ("dow" in
// "down", "gold" in "Golden State", "suit" in "lawsuit", "fit" in "profit").
const DESK = ["stocks", "stock market", "s&p", "nasdaq", "dow jones", "futures", "premarket", "the open", "rally", "selloff", "sell-off", "volatility", "fed ", "fomc", "rate cut", "rate hike", "cpi", "inflation", "jobs report", "payrolls", "yields", "treasury", "earnings", "forex", "dollar", "yen", "gold price", "crude", "bitcoin", "traders", "day trad", "chart"];
const COURT = ["nba", "basketball", "hoop", "hooper", "dunk", "crossover", "buzzer", "all-star", "playoff", "mvp", "rookie", "triple-double", "1-on-1", "one-on-one", "gilas", "pba", "filipino", "pinoy"];
const FIT_ROAD = ["outfit", "fit check", "tailored", "tailoring", "menswear", "streetwear", "style", "sneaker", "kicks", "colorway", "collab", "capsule", "wardrobe", "travel", "destination", "colombia", "medellin", "bogota", "hotel"];

// The advisor's words for this desk (lib/advisor.js): the team and market
// names the scoring keywords leave out, and which words file a story where.
const NBA_TEAMS = ["hawks", "celtics", "nets", "hornets", "bulls", "cavaliers", "cavs", "mavericks", "mavs", "nuggets", "pistons", "warriors", "rockets", "pacers", "clippers", "lakers", "grizzlies", "heat", "bucks", "timberwolves", "wolves", "pelicans", "knicks", "thunder", "magic", "76ers", "sixers", "suns", "trail blazers", "blazers", "kings", "spurs", "raptors", "jazz", "wizards", "nba cup", "wnba"];
const FX = ["forex", "fx", "eur/usd", "gbp/usd", "usd/jpy", "aud/usd", "usd/cad", "nzd/usd", "usd/chf", "pound sterling", "sterling", "euro", "yen", "us dollar", "currency", "currencies"];
const MACRO = ["fed ", "fomc", "federal reserve", "powell", "rate cut", "rate hike", "interest rate", "cpi", "inflation", "jobs report", "payrolls", "nonfarm", "gdp", "pce", "treasury", "yields", "ecb", "bank of england", "bank of japan"];
const MARKETS = ["stocks", "stock market", "s&p", "nasdaq", "dow jones", "russell 2000", "premarket", "the open", "wall street", "selloff", "sell-off", "rally", "volatility", "vix", "shares"];
const FUTURES = ["futures", "e-mini", "es futures", "nq futures", "index futures", "crude", "gold price", "oil price"];
const EARNINGS = ["earnings", "quarterly results", "guidance", "revenue beat", "eps"];
const SPOT_CRYPTO = ["bitcoin", "btc", "ether", "ethereum", "crypto market", "crypto etf"];
const PSYCHOLOGY = ["discipline", "trading psychology", "risk management", "stop loss", "position size", "patience", "overtrading", "drawdown"];

export const yangCulture = {
  enabled: true,
  desk: "Content Desk",
  templatePack: "slash_bar",
  // The footer line on every graphic: the free Telegram is the CTA everywhere.
  handle: "t.me/yangtrades",
  brand: {
    name: "Yang",
    logoText: "YANG",
    logo: "/assets/brand/yang-wordmark-white.svg",
    mark: "/assets/brand/yang-y-mark-white.svg",
    // Kit section 01. Every key set, so nothing falls back to another desk's palette.
    colors: {
      background: "#0A0A0A", // Black: the ground of every layout
      surface: "#161616", // Carbon: panels and cards
      surfaceRaised: "#262626", // Graphite: second panel step, texture lines
      line: "#333333", // Line: hairlines and borders only
      text: "#FFFFFF", // White: text on black
      textMuted: "#A3A3A3", // Ash: secondary text
      textDim: "#A3A3A3", // Ash: labels
      textGhost: "#262626",
      kicker: "#A3A3A3",
      accent: "#D4FF1F", // Volt: the only accent
      onAccent: "#0A0A0A" // black text only on volt
    },
    // Kit section 02: Anton display (uppercase, set straight; the pack slants
    // it), Archivo text, JetBrains Mono for data. Weight 800 asks for the
    // heaviest cut: Anton has one (400), which is what draws.
    type: {
      display: { family: "Anton", weight: 800, tracking: 0, leading: 0.98, case: "upper" },
      body: { family: "Archivo", weight: 500, strong: 800 },
      label: { family: "Archivo", weight: 800, quiet: 600, tracking: 0.14, case: "upper" },
      number: { family: "JetBrains Mono", weight: 700 },
      maxWeight: 900
    },
    // No gradients, glows or shadows (kit section 05).
    vignette: false,
    // The slash bar's line (kit header and the hub's bar).
    band: "Locked in / Less is more / Run it back / No excuse",
    // Blueprint 5.6: thin graphite wave-line fields behind type.
    texture: "waves"
  },
  lane: [
    "US stock, index futures and forex markets: what moved at the New York open and why",
    "macro and the economic calendar that sets up the trading week (the Fed, CPI, jobs, big earnings)",
    "spot crypto and market cycles (never coins, tokens or memecoins)",
    "trading discipline, risk and psychology",
    "the NBA and basketball culture: 1v1s, hooper culture, Filipino basketball",
    "menswear, tailored fits, sneakers and hoop style",
    "travel, and trading from a new city"
  ],
  audience: "men roughly 18 to 30 who are competitive and want to learn to trade; hoopers and sports fans; Filipino and Filipino-American viewers",
  voice:
    "Write as Yang: a day trader who also hoops and dresses well. Locked in on the chart, loud on the court, real in the story. Short sentences, heavy and plain. Confident, never a guru. Hooper and hip-hop references fit; Tagalog only where it lands naturally. Words he owns: hybrid, patience, less is more, no excuse, it's possible, run it back, locked in. Losses are shown and explained calmly. Never: guaranteed, easy money, copy my trades, safest.",
  ctaStyle: "The free Telegram is the only call to action. No broker names or links, no \"DM me\", no \"tag a friend\". Invite, never push.",
  rules: [
    "No memecoins, coins or token projects. Crypto means spot crypto and market cycles.",
    "No invented numbers: prices, P&L, records and follower counts come from the source or stay out.",
    "A news graphic never makes a trade call (no entry, target or direction to take): context and the lesson only. Yang's own trades go in his Telegram, not on this desk.",
    "No income promises or implied returns. Never \"guaranteed\" or \"easy money\".",
    "No broker names or links until the team confirms legal sign-off.",
    "No gambling or betting tie-ins. Game stakes are never money or trades.",
    "No family, partner, kids or home.",
    "No other company's characters or logos."
  ],
  signoff: "Every trade goes in the free Telegram: t.me/yangtrades",
  disclaimer: {
    text: "Not financial advice. Trading involves risk of loss.",
    franchises: ["market_take", "setup_sunday", "the_desk"]
  },
  gate: {
    laneTerms: [...NBA_TEAMS, "travel", "city guide", "fit check", "outfit"],
    categoryTerms: {
      stocks: MARKETS,
      futures_indices: FUTURES,
      forex: FX,
      spot_crypto: SPOT_CRYPTO,
      macro_fed: MACRO,
      earnings: EARNINGS,
      trading_psychology: PSYCHOLOGY,
      nba: [...COURT.filter((t) => !["filipino", "pinoy", "gilas", "pba"].includes(t)), ...NBA_TEAMS],
      filipino_hoops: ["gilas", "pba", "uaap", "ncaa philippines", "filipino basketball", "pinoy basketball"],
      menswear: ["menswear", "tailored", "tailoring", "suit", "outfit", "fit check", "wardrobe"],
      sneakers: ["sneaker", "kicks", "colorway", "jordan", "air max", "air force", "dunk low", "nike", "adidas", "new balance", "asics", "puma", "samba", "shoe"],
      streetwear: ["streetwear", "capsule", "collab", "drop"],
      travel: ["travel", "city guide", "flight", "medellin", "bogota", "colombia"]
    }
  },
  categories: [
    "stocks", "futures_indices", "forex", "spot_crypto", "macro_fed", "earnings", "trading_psychology",
    "nba", "basketball", "filipino_hoops",
    "menswear", "sneakers", "streetwear", "travel"
  ],
  // Sum 100. The three worlds feed world_fit (the best of them); the Desk also
  // scores on its own, so trading leads the mix as the strategy asks (50%).
  dimensions: [
    { key: "desk_fit", label: "The Desk: markets and trading", weight: 15, base: 2, hitWeight: 1, keywords: DESK, categories: ["stocks", "futures_indices", "forex", "spot_crypto", "macro_fed", "earnings", "trading_psychology"], categoryBoost: 3 },
    { key: "court_fit", label: "The Court: basketball", weight: 0, base: 2, hitWeight: 1, keywords: COURT, categories: ["nba", "basketball", "filipino_hoops"], categoryBoost: 4 },
    { key: "fit_road_fit", label: "The Fit and The Road", weight: 0, base: 2, hitWeight: 1, keywords: FIT_ROAD, categories: ["menswear", "sneakers", "streetwear", "travel"], categoryBoost: 4 },
    { key: "world_fit", label: "Fits one of the three worlds", weight: 15, kind: "max_of", maxOf: ["desk_fit", "court_fit", "fit_road_fit"] },
    { key: "audience_fit", label: "Audience fit (competitive 18-30, hoopers, Filipino viewers)", weight: 15, base: 4, hitWeight: 1, keywords: ["learn", "lesson", "how ", "why ", "young", "record", "compete", "rookie", "first", "filipino", "pinoy", "discipline", "patience"] },
    { key: "teachable", label: "Room for a patient trader's read (a lesson, not a call)", weight: 10, base: 4, hitWeight: 1, keywords: ["risk", "discipline", "patience", "mistake", "loss", "lesson", "plan", "psychology", "emotion", "level", "setup", "why "], categories: ["trading_psychology", "macro_fed"], categoryBoost: 2 },
    { key: "conversation_potential", label: "Conversation potential", weight: 10, base: 4, hitWeight: 1, keywords: ["vs", "debate", "record", "goat", "best", "worst", "why", "should", "rank", "comeback"], categories: ["nba"], categoryBoost: 1 },
    { key: "freshness", label: "Freshness", weight: 15, kind: "freshness" },
    { key: "visual_potential", label: "Visual potential", weight: 10, base: 4, hitWeight: 1, keywords: ["chart", "record", "score", "points", "dunk", "fit", "outfit", "sneaker", "court", "city"], categories: ["sneakers", "menswear", "nba"], categoryBoost: 2, thumbnailBonus: 1 },
    { key: "brand_safety", label: "Brand safety", weight: 5, kind: "brand_safety" },
    { key: "rights_safety", label: "Rights safety", weight: 5, kind: "rights_safety" }
  ],
  riskKeywords: [...CLEAN, ...COINS, ...PROMISES, ...GAMBLING, ...BROKERS],
  thresholds: { generate: 80, draft: 65, watchlist: 50 },
  franchises: [
    { key: "market_take", name: "Market Take", signal: "comments", cats: ["stocks", "futures_indices", "forex", "spot_crypto", "earnings"], blurb: "The daily X market take: what moved and how a patient trader reads it. Context, never a call." },
    { key: "setup_sunday", name: "Setup Sunday", signal: "saves", cats: ["macro_fed", "earnings"], blurb: "The week ahead: the events that move the open. Watchlist context for Sunday's stream, never targets." },
    { key: "the_desk", name: "The Desk", signal: "saves", cats: ["trading_psychology"], blurb: "Discipline, risk and the business of trading. Lessons, not signals." },
    { key: "the_court", name: "The Court", signal: "comments", cats: ["nba", "basketball", "filipino_hoops"], blurb: "Hoop culture through a trader's eyes: records, runs and run-it-back moments." },
    { key: "fit_and_road", name: "Fit and Road", signal: "saves", cats: ["menswear", "sneakers", "streetwear", "travel"], blurb: "Fits, drops and cities worth knowing. Tailored, never flashy: the life shown through the work, never cash or price tags." }
  ],
  // "Market Take" and any comments-led stream use the take layout (slash bar);
  // the rest the news layout (highlight).
  postFormats: ["News", "Take", "Market Take"],
  captionPlatforms: ["x", "instagram", "tiktok", "youtube_shorts", "story"],
  hashtags: {
    base: ["#daytrader"],
    byCategory: {
      stocks: "#stocks",
      futures_indices: "#futures",
      forex: "#forex",
      macro_fed: "#fomc",
      earnings: "#earnings",
      trading_psychology: "#tradingpsychology",
      nba: "#nba",
      basketball: "#hoops",
      filipino_hoops: "#gilaspilipinas",
      menswear: "#menswear",
      sneakers: "#sneakers",
      streetwear: "#streetwear",
      travel: "#travel"
    }
  },
  maxItemsPerSource: 10,
  maxAnalysedPerRun: 30,
  maxPackagesPerRun: 6,
  // Checked on 2026-12-11: every active feed answered with items. Paused ones
  // say why. Starting points, not an endorsement: check each feed's terms.
  starterSources: [
    // The Desk
    { name: "CNBC Investing", source_type: "rss", url: "https://www.cnbc.com/id/15839069/device/rss/rss.html", platform: "cnbc", category_tags: ["stocks", "earnings"], region_tags: ["us"], priority_score: 8, reliability_score: 8, rights_risk_level: "low", default_attribution: "CNBC" },
    { name: "CNBC Economy", source_type: "rss", url: "https://www.cnbc.com/id/20910258/device/rss/rss.html", platform: "cnbc", category_tags: ["macro_fed"], region_tags: ["us"], priority_score: 7, reliability_score: 8, rights_risk_level: "low", default_attribution: "CNBC" },
    { name: "MarketWatch MarketPulse", source_type: "rss", url: "https://feeds.content.dowjones.io/public/rss/mw_marketpulse", platform: "marketwatch", category_tags: ["stocks", "futures_indices"], region_tags: ["us"], priority_score: 8, reliability_score: 8, rights_risk_level: "low", default_attribution: "MarketWatch" },
    { name: "MarketWatch Top Stories", source_type: "rss", url: "https://feeds.content.dowjones.io/public/rss/mw_topstories", platform: "marketwatch", category_tags: ["stocks", "macro_fed"], region_tags: ["us"], priority_score: 7, reliability_score: 8, rights_risk_level: "low", default_attribution: "MarketWatch" },
    { name: "Federal Reserve monetary policy", source_type: "rss", url: "https://www.federalreserve.gov/feeds/press_monetary.xml", platform: "federalreserve", category_tags: ["macro_fed"], region_tags: ["us"], priority_score: 7, reliability_score: 10, rights_risk_level: "low", default_attribution: "Federal Reserve" },
    { name: "FXStreet", source_type: "rss", url: "https://www.fxstreet.com/rss/news", platform: "fxstreet", category_tags: ["forex", "macro_fed"], region_tags: ["global"], priority_score: 6, reliability_score: 7, rights_risk_level: "low", default_attribution: "FXStreet" },
    { name: "CoinDesk", source_type: "rss", url: "https://www.coindesk.com/arc/outboundfeeds/rss/", platform: "coindesk", category_tags: ["spot_crypto"], region_tags: ["global"], priority_score: 5, reliability_score: 7, rights_risk_level: "medium", default_attribution: "CoinDesk", notes: "Paused: the feed answered 429 on 2026-12-11. Most of it is token news this desk never covers; switch on only for spot crypto and market cycles.", is_active: false },
    // The Court
    { name: "ESPN NBA", source_type: "rss", url: "https://www.espn.com/espn/rss/nba/news", platform: "espn", category_tags: ["nba"], region_tags: ["us"], priority_score: 8, reliability_score: 9, rights_risk_level: "medium", default_attribution: "ESPN" },
    { name: "CBS Sports NBA", source_type: "rss", url: "https://www.cbssports.com/rss/headlines/nba/", platform: "cbssports", category_tags: ["nba"], region_tags: ["us"], priority_score: 7, reliability_score: 8, rights_risk_level: "medium", default_attribution: "CBS Sports" },
    { name: "Yahoo Sports NBA", source_type: "rss", url: "https://sports.yahoo.com/nba/rss/", platform: "yahoo", category_tags: ["nba"], region_tags: ["us"], priority_score: 6, reliability_score: 7, rights_risk_level: "medium", default_attribution: "Yahoo Sports" },
    // Basketball-only feeds: the sites' main feeds carry every sport, and a
    // source's tags are stamped on all its items (a football story became The Court).
    { name: "Tiebreaker Times: Gilas Pilipinas", source_type: "rss", url: "https://tiebreakertimes.com.ph/tag/gilas-pilipinas/feed", platform: "tiebreakertimes", category_tags: ["basketball", "filipino_hoops"], region_tags: ["philippines"], priority_score: 6, reliability_score: 7, rights_risk_level: "medium", default_attribution: "Tiebreaker Times" },
    { name: "Rappler PBA", source_type: "rss", url: "https://www.rappler.com/sports/pba/feed/", platform: "rappler", category_tags: ["basketball", "filipino_hoops"], region_tags: ["philippines"], priority_score: 5, reliability_score: 7, rights_risk_level: "medium", default_attribution: "Rappler" },
    { name: "Rappler Gilas Pilipinas", source_type: "rss", url: "https://www.rappler.com/sports/gilas-pilipinas/feed/", platform: "rappler", category_tags: ["basketball", "filipino_hoops"], region_tags: ["philippines"], priority_score: 5, reliability_score: 7, rights_risk_level: "medium", default_attribution: "Rappler" },
    { name: "SLAM", source_type: "rss", url: "https://www.slamonline.com/feed/", platform: "slam", category_tags: ["basketball", "nba"], region_tags: ["us"], priority_score: 6, reliability_score: 7, rights_risk_level: "medium", default_attribution: "SLAM", notes: "Paused: the feed answered 403 on 2026-12-11. Import its stories as links instead.", is_active: false },
    { name: "HoopsHype", source_type: "rss", url: "https://hoopshype.com/feed/", platform: "hoopshype", category_tags: ["nba"], region_tags: ["us"], priority_score: 5, reliability_score: 6, rights_risk_level: "medium", default_attribution: "HoopsHype", notes: "Paused: the feed answered 402 on 2026-12-11. Find the current feed URL before switching it on.", is_active: false },
    // The Fit and The Road
    { name: "Hypebeast", source_type: "rss", url: "https://hypebeast.com/feed", platform: "hypebeast", category_tags: ["streetwear", "sneakers", "menswear"], region_tags: ["global"], priority_score: 7, reliability_score: 8, rights_risk_level: "medium", default_attribution: "Hypebeast", notes: "Inspiration only. Never copy posts or images." },
    { name: "Highsnobiety", source_type: "rss", url: "https://www.highsnobiety.com/feed/", platform: "highsnobiety", category_tags: ["menswear", "streetwear"], region_tags: ["global"], priority_score: 6, reliability_score: 8, rights_risk_level: "medium", default_attribution: "Highsnobiety" },
    { name: "Sneaker News", source_type: "rss", url: "https://sneakernews.com/feed/", platform: "sneakernews", category_tags: ["sneakers"], region_tags: ["global"], priority_score: 6, reliability_score: 8, rights_risk_level: "low", default_attribution: "Sneaker News" },
    { name: "Nice Kicks", source_type: "rss", url: "https://www.nicekicks.com/feed/", platform: "nicekicks", category_tags: ["sneakers"], region_tags: ["global"], priority_score: 6, reliability_score: 7, rights_risk_level: "low", default_attribution: "Nice Kicks", notes: "Hoop shoes. Tagged sneakers only: a basketball tag would tie and route its stories to The Court." },
    { name: "Condé Nast Traveler", source_type: "rss", url: "https://www.cntraveler.com/feed/rss", platform: "cntraveler", category_tags: ["travel"], region_tags: ["global"], priority_score: 4, reliability_score: 8, rights_risk_level: "low", default_attribution: "Condé Nast Traveler" },
    { name: "GQ Style", source_type: "rss", url: "https://www.gq.com/feed/style/rss", platform: "gq", category_tags: ["menswear"], region_tags: ["global"], priority_score: 6, reliability_score: 8, rights_risk_level: "medium", default_attribution: "GQ", notes: "Paused: the feed URL answered 404 on 2026-12-11. Find the current feed URL before switching it on.", is_active: false },
    // Manual
    { name: "Manual import", source_type: "manual", url: null, platform: "manual", category_tags: ["stocks"], priority_score: 5, reliability_score: 10, rights_risk_level: "low", default_attribution: "", notes: "Paste any public link from the Desk tab for a package. Tag it with the world it belongs to." },
    { name: "Instagram / TikTok / X tracker", source_type: "social_tracker", url: null, platform: "instagram", category_tags: ["nba", "menswear"], priority_score: 5, reliability_score: 5, rights_risk_level: "high", default_attribution: "", notes: "Social platforms are not scraped. Paste public post links as manual imports: commentary and link reference only, never reposted media.", is_active: false }
  ]
};

export const yangProfile = Object.freeze({
  id: "yang",
  slug: "yang",
  brand: { name: "Yang", logoText: "YANG", logo: "/assets/brand/yang-wordmark-white.svg", primaryColor: "#D4FF1F" },
  culture: yangCulture
});
