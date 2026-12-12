// The Oction Labs profile: a demo desk in the Oction Labs design system
// ("Dark by default. One point of colour."), from the Labs design-system export
// of October 2026 (oction-publish dist/artifact-exports/graphic-ads-october-2026,
// ds/oction-labs: tokens/colors.css, tokens/typography.css, components Mark and
// Logotype).
//
// The system, as it lands on a graphic:
//   - ink is home: ink ground, white type, steel secondary text, hairlines
//     derived from carbon; coral (#FF4B26) is the only structural colour and
//     the one accent moment (coral on ink is 5.8:1, so it may be text here);
//     the Take rule is steel so coral appears once.
//   - Technor Light display, Inter text, JetBrains Mono kickers in caps; nothing
//     above 500, no bold, no italics; Technor Extralight for numbers.
//   - no gradients and no tints of coral: the vignette is off.
//   - the lockup: the mark with the coral dot, "oction" Light + "labs"
//     Extralight, outlined from Technor (assets/brand/oction-labs-lockup-*.svg).
//
// Open question: the Oction Labs page for YOUTH DAY (2026-11-22) is set in the
// Agency's Signal palette, so Labs may have moved to Signal. This desk keeps the
// coral system so the two Oction looks can be compared side by side; switch
// colours.accent to Signal if coral is retired.
//
// Lane from Labs' own description: the product studio inside Oction Agency,
// building websites, web apps and tools, found by search and AI answer engines.
// Off until switched on in Settings.

import { OCTION_TYPE } from "./oction-agency.js";

const INK = "#0A0A0B";
const CARBON = "#17191D";
const GRAPHITE = "#4A4D52";
const STEEL = "#9CA0A8";
const WHITE = "#FFFFFF";
const CORAL = "#FF4B26";
const HAIRLINE_ON_DARK = "#232529";

export const octionLabsProfile = Object.freeze({
  id: "oction-labs",
  slug: "oction-labs",
  brand: { name: "Oction Labs", logoText: "oction labs", logo: "/assets/brand/oction-labs-lockup-white.svg", primaryColor: CORAL },
  culture: {
    enabled: false,
    desk: "Lab Desk",
    handle: "octionlabs.com",
    lane: [
      "AI tools, AI search and answer engines",
      "search, SEO and how businesses get found",
      "web design, websites and web apps",
      "product and software launches",
      "small business and startup growth",
      "Toronto tech, startups and local business"
    ],
    audience: "founders, small-business owners and marketing leads deciding what to build and how to be found",
    voice:
      "Plain and exact. Say what changed, who it affects and what to do about it. Sentence case, no hype, no exclamation marks, no invented numbers. Show the work: name the tool, the setting, the step.",
    ctaStyle: "A next step, not a command (\"Save this before your next site update\", \"Which would you fix first?\").",
    franchises: [
      { key: "the_brief", name: "The Brief", signal: "sends", cats: ["ai_tech", "marketing_industry", "social_platforms"], blurb: "One change in tech or search, and what it means." },
      { key: "search_shift", name: "Search Shift", signal: "saves", cats: ["ai_tech", "social_platforms", "marketing_industry"], blurb: "How search and AI answers are changing who gets found." },
      { key: "lab_notes", name: "Lab Notes", signal: "saves", cats: ["ai_tech", "design_creative"], blurb: "A tool, a build or a design pattern worth stealing." },
      { key: "build_log", name: "Build Log", signal: "comments", cats: ["startups_growth", "design_creative"], blurb: "A launch or a rebuild, and how it was made." },
      { key: "local_growth", name: "Local Growth", signal: "comments", cats: ["toronto", "startups_growth"], blurb: "Toronto businesses and what they did to grow." }
    ],
    captionPlatforms: ["instagram", "linkedin", "x"],
    hashtags: {
      base: ["#OctionLabs"],
      byCategory: {
        ai_tech: "#ai",
        startups_growth: "#smallbusiness",
        design_creative: "#webdesign",
        marketing_industry: "#seo",
        toronto: "#toronto"
      }
    },
    sourcePacks: ["tech_ai", "business", "marketing_creator", "toronto"],
    templatePack: "dgtl_editorial",
    brand: {
      scheme: "dark",
      vignette: false,
      logo: "/assets/brand/oction-labs-lockup-white.svg",
      colors: {
        background: INK,
        surface: INK,
        surfaceRaised: CARBON,
        line: HAIRLINE_ON_DARK,
        text: WHITE,
        textMuted: STEEL,
        textDim: STEEL,
        textGhost: GRAPHITE,
        kicker: STEEL,
        accent: CORAL,
        rule: STEEL
      },
      type: OCTION_TYPE
    }
  }
});
