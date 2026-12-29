// The Influence Journal profile: the desk that writes for dgtlinfluence.com,
// DGTL Influence's publication on the creator economy.
//
// It is the one desk with a journal (culture.journal), so it is the one desk
// with articles: a story here can be written up long-form (lib/articles.js),
// approved in Review, and published to the journal's repository as
// articles/<slug>/, where its graphics are hosted beside it.
//
// The look is DGTL's (the dgtl_editorial pack, the DGTL logo and tokens), and
// scoring, series and categories are the engine's defaults, which are DGTL's.
// What differs from the DGTL Group desk is the lane and the reader: DGTL Group
// speaks to brands planning content; the Journal reports for creators and the
// people who hire them. The sections are the Journal's own.
//
// handle: the footer line on every graphic, the Journal's address.

export const influenceJournalProfile = Object.freeze({
  id: "influence-journal",
  slug: "influence-journal",
  brand: { name: "Influence Journal", logoText: "DGTL", logo: "/assets/brand/dgtl-logo.svg", primaryColor: "#F0CF50" },
  culture: {
    enabled: true,
    desk: "Journal Desk",
    handle: "dgtlinfluence.com",
    brand: { watermark: "spark" },
    // DGTL's own desk: the photo picker also offers the owner's own photos from ClipVault.
    clipvault: true,
    lane: [
      "creator economy: how creators earn, grow and get paid",
      "influencer marketing and brand deals",
      "social platform changes (algorithms, features, monetization, creator funds)",
      "short-form video, UGC and creative trends",
      "creator businesses: products, agencies, management and tools",
      "music and entertainment marketing through creators",
      "Toronto and Canadian creators"
    ],
    audience: "creators, talent managers and the brand and agency teams who hire them",
    voice:
      "A trade journal, not a hype feed. Report the move first, then what it changes for a creator's income or a brand's next campaign. Name the platform, the number and its source. Plain language, no fake slang, no invented numbers, never a rumour as fact.",
    ctaStyle: "A pointer to the full story, never a command (\"The full breakdown is on the Journal\", \"What would this change for you?\").",
    assetTypes: ["post", "quote_card", "carousel", "stat_card", "brief"],
    sourcePacks: ["marketing_creator", "newsletters", "tech_ai"],
    ctaLines: {
      sends: ["Send this to a creator who needs it.", "One for your manager's inbox.", "Know someone negotiating a deal right now?"],
      saves: ["Save this before your next brand deal.", "Keep this for your next rate conversation.", "Bookmark it for the next platform change."],
      comments: ["Has this changed how you work?", "Would you take this deal?", "What would this change for you?"]
    },
    captionClosers: {
      sends: ["The full story is on the Journal: dgtlinfluence.com", "Worth passing to a creator you work with."],
      saves: ["The full breakdown is on the Journal: dgtlinfluence.com", "One to keep for your next negotiation."],
      comments: ["Read the full piece on the Journal, then tell us where you land.", "How would you play it?"]
    },
    journal: {
      name: "DGTL Influence Journal",
      url: "https://dgtlinfluence.com/articles/",
      author: "DGTL Influence",
      sections: ["Creator Economy", "Platforms", "Brand Deals", "Culture"]
    },
    // The Journal's podcast is the podcast tool's own first show, in the journal's repository.
    podcast: { show: "journal" }
  }
});
