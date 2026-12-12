// The Henley & Partners desk: a pitch concept, not a client desk yet.
//
// Built from Oction's social asset concept for the Sports and Entertainment
// Advisory Group (pitch.oction.dev/henley-partners-social, version
// 20261208-004344-8210), which read its look from henleyglobal.com:
//   - colour: deep slate #16202A, slate #405363, silver #C1C5C8, paper #F7F7F7,
//     ink #212529, body grey #565B61
//   - type: EB Garamond headlines (standing in for the site's Garamond) over
//     Roboto labels and body; the accent is an italic word in silver (on dark)
//     or slate (on paper)
//   - device: a fine-line globe cropped off the edge, in place of stock photography
//   - wordmark: typeset. The official logo drops in from Henley & Partners' own
//     files (brand.logo, an svg or png under assets/brand/) once they send it.
// Every graphic carries "Concept by Oction" (brand.tag) until Henley &
// Partners approves the system: these are samples, not published content.
//
// The lane is the advisory group's: residence and citizenship planning for
// internationally mobile talent (athletes, entertainers, creators) and their
// families, plus the index, report and policy news the firm is known for.
// Sources were checked on 2026-12-11; dead or stale ones are kept inactive
// with a dated note, as in the DMTV desk.
//
// Facts the concept page used, all from henleyglobal.com (quote them, never
// round them up): 25+ years leading the sector, 70+ offices worldwide
// (including Los Angeles, New York, London and Dubai), 30,000+ clients served,
// USD 15 bn foreign direct investment raised; the five-step process
// (consultation, programme selection, documentation and submission,
// acquisition, ongoing support); who the group advises (Olympians, F1
// drivers, footballers, golfers, musicians, actors, filmmakers, digital
// creators).

const MOBILITY = [
  "residence", "residency", "citizenship", "passport", "visa", "golden visa", "investor visa", "second passport",
  "naturalisation", "naturalization", "relocat", "mobility", "migration", "global talent", "talent visa", "nomad visa", "permit"
];
const TALENT = [
  "athlete", "olympi", "footballer", "football", "soccer", "golf", "formula 1", " f1 ", "tennis", "nba", "nfl", "cricket",
  "musician", "artist", "actor", "filmmaker", "creator", "influencer", "tour", "transfer", "agent", "manager"
];
const WEALTH = [
  "wealth", "millionaire", "high-net-worth", "hnwi", "family office", "private client", "estate", "legacy",
  "succession", "inheritance", "tax residen", "investment", "philanthrop"
];
const POLICY = [
  "programme", "program", "scheme", "rule", "policy", "law", "minister", "government", "introduces", "threshold",
  "minimum investment", "quota", "deadline", "reform", "eu ", "parliament"
];
const DATA = ["index", "ranking", "ranked", "report", "study", "data", "survey", "research", "analysis", "record", "forecast"];
const GLOBAL = [
  "international", "global", "cross-border", "abroad", "overseas", "europe", "uae", "dubai", "portugal", "greece",
  "malta", "italy", "caribbean", "singapore", "switzerland", "monaco", "london", "new york", "los angeles"
];

export const henleyCulture = {
  enabled: true,
  desk: "Mobility Desk",
  templatePack: "atlas_editorial",
  handle: "henleyglobal.com",
  brand: {
    colors: {
      background: "#16202A",
      surface: "#405363",
      surfaceRaised: "#1E2B37",
      line: "#2E3D4B",
      text: "#FFFFFF",
      textMuted: "#C1C5C8",
      textDim: "#A3AAB0",
      textGhost: "#75767A",
      kicker: "#C1C5C8",
      accent: "#C1C5C8",
      paper: "#F7F7F7",
      ink: "#212529",
      inkMuted: "#565B61",
      inkAccent: "#405363"
    },
    fontHeading: "EB Garamond, Garamond, Georgia, serif",
    fontLabel: "Roboto, Helvetica Neue, Arial, sans-serif",
    fontBody: "Roboto, Helvetica Neue, Arial, sans-serif",
    watermark: "globe",
    tag: "Concept by Oction",
    actionLabel: "Make an enquiry →"
  },
  lane: [
    "residence and citizenship planning for internationally mobile talent and their families",
    "investment migration: programme launches, changes, thresholds and closures",
    "passport strength and visa-free access (index releases and rankings)",
    "private wealth migration and where millionaires are moving",
    "athletes, entertainers and creators working across borders: transfers, tours, relocations",
    "sports, music, film and creator business news with a cross-border angle",
    "tax residency, estate and legacy planning headlines (reported, never advised)"
  ],
  audience:
    "internationally mobile athletes, entertainers and digital creators, the agents, managers and family offices around them, and the private-client advisers who refer them",
  voice:
    "Measured, authoritative and precise, in the register of a private-client advisory firm. Lead with the fact, then what it means for internationally mobile talent and their families. Plain British English, no hype, no slang, no exclamation marks. Never give legal, tax or immigration advice, never promise an outcome or approval, never comment on politics, and never invent a figure: every number comes from the source.",
  ctaStyle:
    "A quiet invitation (\"Speak to the advisory group\", \"Read the full report\"). Never urgency, scarcity or \"DM us\".",
  categories: [
    "investment_migration", "residence_citizenship", "passport_index", "visas_travel", "wealth_migration",
    "private_wealth", "sports_business", "athlete_mobility", "entertainment_business", "creators",
    "tax_residency", "family_legacy", "policy_regulation"
  ],
  // Weights sum to 100. Brand safety weighs double DGTL's: this lane's news is
  // full of sanctions, revocations and court rulings the firm must not front.
  dimensions: [
    { key: "mobility_fit", label: "Residence, citizenship and mobility relevance", weight: 20, base: 2, hitWeight: 1.5, keywords: MOBILITY, categories: ["investment_migration", "residence_citizenship", "passport_index", "visas_travel"], categoryBoost: 3 },
    { key: "audience_fit", label: "Talent and family-office audience fit", weight: 15, base: 3, hitWeight: 1, keywords: [...TALENT, "family office", "entrepreneur"], categories: ["sports_business", "athlete_mobility", "entertainment_business", "creators"], categoryBoost: 2 },
    { key: "wealth_fit", label: "Private wealth relevance", weight: 10, base: 3, hitWeight: 1, keywords: WEALTH, categories: ["wealth_migration", "private_wealth", "family_legacy", "tax_residency"], categoryBoost: 2 },
    { key: "policy_shift", label: "Programme or policy change", weight: 10, base: 3, hitWeight: 1, keywords: POLICY, categories: ["policy_regulation", "investment_migration"], categoryBoost: 2 },
    { key: "freshness", label: "Freshness", weight: 10, kind: "freshness" },
    { key: "reference_value", label: "Data and reference value", weight: 10, base: 3, hitWeight: 1.5, keywords: DATA, categories: ["passport_index", "wealth_migration"], categoryBoost: 2 },
    { key: "global_reach", label: "Cross-border angle", weight: 5, base: 3, hitWeight: 1, keywords: GLOBAL },
    { key: "visual_potential", label: "Carries a typographic graphic", weight: 5, base: 5, hitWeight: 1, keywords: [...DATA, "first", "new", "launch"] },
    { key: "brand_safety", label: "Brand safety", weight: 10, kind: "brand_safety" },
    { key: "rights_safety", label: "Rights safety", weight: 5, kind: "rights_safety" }
  ],
  riskKeywords: [
    "sanction", "money laundering", "laundering", "corruption", "bribery", "fraud", "scandal", "arrest", "indicted",
    "charged with", "convicted", "revoked", "revocation", "stripped of", "crackdown", "infringement", "lawsuit",
    "allegation", "deport", "asylum", "refugee", "smuggl", "golden passport", "tax evasion", "evasion", "leaked",
    "rumor", "rumour", "killed", "died", "death", "war ", "attack", "doping", "banned"
  ],
  // Heuristic scores run lower than model scores on news copy, so the
  // draft line sits at 60: a weaker fit is drafted for a person to judge.
  thresholds: { generate: 75, draft: 60, watchlist: 45 },
  franchises: [
    { key: "mobility_brief", name: "Mobility Brief", signal: "sends", cats: ["investment_migration", "residence_citizenship", "policy_regulation", "visas_travel"], blurb: "What changed in a residence or citizenship route, stated plainly." },
    { key: "passport_watch", name: "Passport Watch", signal: "saves", cats: ["passport_index", "visas_travel"], blurb: "Passport strength and visa-free access: the numbers and what moved." },
    { key: "global_talent", name: "Global Talent", signal: "sends", cats: ["sports_business", "athlete_mobility", "entertainment_business", "creators"], blurb: "Athletes, entertainers and creators building careers across borders." },
    { key: "wealth_migration", name: "Wealth Migration", signal: "saves", cats: ["wealth_migration", "private_wealth", "tax_residency"], blurb: "Where private wealth is moving, and why." },
    { key: "advisory_note", name: "Advisory Note", signal: "comments", cats: ["family_legacy", "tax_residency", "private_wealth"], blurb: "A considered read on what a move means for a family's options." }
  ],
  postFormats: ["Statement", "Advisory Note"],
  captionPlatforms: ["linkedin", "instagram", "x", "story"],
  hashtags: {
    base: ["#GlobalMobility"],
    byCategory: {
      investment_migration: "#InvestmentMigration",
      residence_citizenship: "#Citizenship",
      passport_index: "#PassportIndex",
      visas_travel: "#Visas",
      wealth_migration: "#WealthMigration",
      private_wealth: "#PrivateWealth",
      sports_business: "#SportsBusiness",
      athlete_mobility: "#Athletes",
      entertainment_business: "#Entertainment",
      creators: "#CreatorEconomy",
      tax_residency: "#TaxResidency",
      family_legacy: "#LegacyPlanning"
    }
  },
  maxItemsPerSource: 10,
  maxPackagesPerRun: 6,
  // Checked 2026-12-11 (HTTP status and newest item). Starting points, not an
  // endorsement: confirm each feed's terms before anything publishes.
  starterSources: [
    { name: "IMI Daily", source_type: "rss", url: "https://www.imidaily.com/feed/", platform: "imidaily", category_tags: ["investment_migration", "residence_citizenship", "policy_regulation"], region_tags: ["global"], priority_score: 9, reliability_score: 8, rights_risk_level: "low", default_attribution: "IMI Daily" },
    { name: "Schengen.News", source_type: "rss", url: "https://schengen.news/feed/", platform: "schengennews", category_tags: ["visas_travel", "policy_regulation", "residence_citizenship"], region_tags: ["europe"], priority_score: 7, reliability_score: 7, rights_risk_level: "low", default_attribution: "Schengen.News" },
    { name: "Spear's", source_type: "rss", url: "https://www.spearswms.com/feed/", platform: "spears", category_tags: ["private_wealth", "wealth_migration", "family_legacy"], region_tags: ["global"], priority_score: 8, reliability_score: 8, rights_risk_level: "low", default_attribution: "Spear's" },
    { name: "Private Banker International", source_type: "rss", url: "https://www.privatebankerinternational.com/feed/", platform: "pbi", category_tags: ["private_wealth", "wealth_migration"], region_tags: ["global"], priority_score: 6, reliability_score: 8, rights_risk_level: "low", default_attribution: "Private Banker International" },
    { name: "Sportico", source_type: "rss", url: "https://www.sportico.com/feed/", platform: "sportico", category_tags: ["sports_business", "athlete_mobility"], region_tags: ["global"], priority_score: 7, reliability_score: 8, rights_risk_level: "low", default_attribution: "Sportico" },
    { name: "SportsPro", source_type: "rss", url: "https://www.sportspromedia.com/feed/", platform: "sportspro", category_tags: ["sports_business", "athlete_mobility"], region_tags: ["global"], priority_score: 7, reliability_score: 8, rights_risk_level: "low", default_attribution: "SportsPro" },
    { name: "Front Office Sports", source_type: "rss", url: "https://frontofficesports.com/feed/", platform: "frontofficesports", category_tags: ["sports_business"], region_tags: ["global"], priority_score: 5, reliability_score: 7, rights_risk_level: "low", default_attribution: "Front Office Sports", notes: "High volume (50 items a day on 2026-12-11), mostly US league business: the cap per source keeps it from crowding the feed." },
    { name: "Music Business Worldwide", source_type: "rss", url: "https://www.musicbusinessworldwide.com/feed/", platform: "mbw", category_tags: ["entertainment_business"], region_tags: ["global"], priority_score: 5, reliability_score: 8, rights_risk_level: "low", default_attribution: "Music Business Worldwide" },
    { name: "Billboard Business", source_type: "rss", url: "https://www.billboard.com/c/business/feed/", platform: "billboard", category_tags: ["entertainment_business"], region_tags: ["global"], priority_score: 5, reliability_score: 8, rights_risk_level: "low", default_attribution: "Billboard" },
    { name: "Tubefilter", source_type: "rss", url: "https://www.tubefilter.com/feed/", platform: "tubefilter", category_tags: ["creators"], region_tags: ["global"], priority_score: 4, reliability_score: 7, rights_risk_level: "low", default_attribution: "Tubefilter" },
    { name: "Skift", source_type: "rss", url: "https://skift.com/feed/", platform: "skift", category_tags: ["visas_travel"], region_tags: ["global"], priority_score: 4, reliability_score: 8, rights_risk_level: "low", default_attribution: "Skift", notes: "Off by choice: the feed answered on 2026-12-11, but it is travel-industry news, mostly off-lane. Switch it on for visa and border coverage.", is_active: false },
    { name: "VisaGuide.World news", source_type: "rss", url: "https://visaguide.world/news/feed/", platform: "visaguide", category_tags: ["visas_travel", "passport_index"], region_tags: ["global"], priority_score: 5, reliability_score: 6, rights_risk_level: "low", default_attribution: "VisaGuide.World", notes: "Paused: the feed answers, but its newest item was 23 Oct 2025 when checked on 2026-12-11.", is_active: false },
    { name: "Investment Migration Council", source_type: "rss", url: "https://www.investmentmigration.org/feed/", platform: "imc", category_tags: ["investment_migration", "policy_regulation"], region_tags: ["global"], priority_score: 6, reliability_score: 8, rights_risk_level: "low", default_attribution: "Investment Migration Council", notes: "Paused: the feed answers, but its newest item was 6 Aug 2025 when checked on 2026-12-11.", is_active: false },
    { name: "Henley & Partners newsroom", source_type: "manual", url: "https://www.henleyglobal.com/newsroom", platform: "henleyglobal", category_tags: ["passport_index", "wealth_migration", "investment_migration"], region_tags: ["global"], priority_score: 9, reliability_score: 10, rights_risk_level: "low", default_attribution: "Henley & Partners", notes: "No public feed (/rss answered 404 on 2026-12-11). Paste press-release links as manual imports: the firm's own index and report releases are this desk's strongest material." }
  ]
};

export const henleyPartnersProfile = Object.freeze({
  id: "henley-partners",
  slug: "henley-partners",
  brand: { name: "Henley & Partners", logoText: "Henley & Partners", logo: "", primaryColor: "#405363" },
  culture: henleyCulture
});
