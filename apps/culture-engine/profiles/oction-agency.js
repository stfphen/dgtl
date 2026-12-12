// The Oction Agency profile: a demo desk in the Oction Agency Brand Kit · Signal
// (v2.0, 2026-11-22, artifact "Oction Agency Brand Kit · Signal"). Not the
// retired v1.x kit: no periwinkle, no Rollbox / Archivo / Michroma.
//
// The system, as it lands on a graphic:
//   - white page, ink type, mist hairlines; Signal (#02CCB6) is the one live
//     colour, used once per graphic. Signal on white is 2.0:1, so it is never
//     text here: the headline's accent word (the one moment) and the eyebrow
//     are Signal Deep (#007A6D, 5.2:1). The Take rule is ink, so it does not
//     make a second moment; bright Signal stays in the mark's dot.
//   - Technor Light display in sentence case, Inter text, JetBrains Mono labels
//     in caps tracked .14em; nothing heavier than 500 (Inter 500 is not
//     vendored, so 500 draws as 400); Technor Extralight for numbers.
//   - no shadows, no gradients: the vignette is off.
//   - the lockup (mark with the Signal dot, wordmark outlined) in ink.
//
// Lane and voice from Oction's own description: growth for brands, artists and
// creators through short-form distribution, talent partnerships and campaigns
// measured in views and sales. Off until switched on in Settings.

const SIGNAL_DEEP = "#007A6D";
const INK = "#0A0A0B";
const GRAPHITE = "#4A4D52";
const STEEL = "#9CA0A8";
const MIST = "#ECEDEF";
const WHITE = "#FFFFFF";

export const OCTION_TYPE = Object.freeze({
  display: { family: "Technor, Inter", weight: 300, tracking: 0.004, leading: 1.04, case: "as_is" },
  body: { family: "Inter", weight: 400, strong: 500 },
  label: { family: "JetBrains Mono", weight: 400, quiet: 400, tracking: 0.14, case: "upper" },
  number: { family: "Technor, Inter", weight: 200 },
  maxWeight: 500
});

export const octionAgencyProfile = Object.freeze({
  id: "oction-agency",
  slug: "oction-agency",
  brand: { name: "Oction Agency", logoText: "oction agency", logo: "/assets/brand/oction-agency-lockup-ink.svg", primaryColor: SIGNAL_DEEP },
  culture: {
    enabled: false,
    desk: "Culture Desk",
    handle: "octionagency.com",
    lane: [
      "creator economy, talent and artist partnerships",
      "brand campaigns and sponsorships measured in views and sales",
      "short-form distribution, clipping and platform changes",
      "music and artist marketing (rollouts, labels, music video)",
      "hip-hop and youth culture",
      "Toronto culture, business and the creative scene"
    ],
    audience: "brand marketers, label and artist teams, talent managers and creators who buy growth",
    voice:
      "Short, confident words. Lead with what moved, then what it means for a brand, an artist or a creator. Sentence case, no hype adjectives, no exclamation marks, never \"viral\" or \"influencer\". Numbers carry their window (\"in the first week\"). Never present a rumour as fact.",
    ctaStyle: "A plain invitation (\"Save this for your next campaign\", \"What would you test first?\"). Never \"tag a friend\".",
    franchises: [
      { key: "the_read", name: "The Read", signal: "sends", cats: ["social_platforms", "ai_tech", "marketing_industry", "entertainment"], blurb: "What moved and why it matters, in one read." },
      { key: "deal_sheet", name: "Deal Sheet", signal: "saves", cats: ["brand_campaigns", "influencer_marketing", "creator_economy"], blurb: "A partnership or campaign, broken down by what it bought." },
      { key: "rollout_notes", name: "Rollout Notes", signal: "comments", cats: ["music_business", "entertainment", "streetwear_fashion"], blurb: "How an artist or label ran a release." },
      { key: "platform_notes", name: "Platform Notes", signal: "saves", cats: ["social_platforms", "creator_economy"], blurb: "A platform change and what to do about it." },
      { key: "from_toronto", name: "From Toronto", signal: "comments", cats: ["toronto", "startups_growth"], blurb: "Toronto business and the creative scene." }
    ],
    captionPlatforms: ["instagram", "linkedin", "tiktok", "x"],
    hashtags: {
      base: ["#OctionAgency"],
      byCategory: {
        creator_economy: "#creatoreconomy",
        brand_campaigns: "#brandpartnerships",
        social_platforms: "#shortform",
        music_business: "#musicmarketing",
        toronto: "#toronto",
        marketing_industry: "#marketing"
      }
    },
    sourcePacks: ["marketing_creator", "music_industry", "hiphop", "labels", "toronto"],
    templatePack: "dgtl_editorial",
    brand: {
      scheme: "light",
      vignette: false,
      logo: "/assets/brand/oction-agency-lockup-ink.svg",
      colors: {
        background: WHITE,
        surface: WHITE,
        surfaceRaised: MIST,
        line: MIST,
        text: INK,
        textMuted: GRAPHITE,
        textDim: GRAPHITE,
        textGhost: STEEL,
        kicker: SIGNAL_DEEP,
        accent: SIGNAL_DEEP,
        rule: INK
      },
      type: OCTION_TYPE
    }
  }
});
