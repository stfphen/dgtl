// The DGTL Group profile: the desk the engine runs for. Everything its culture
// block does not set (lane, scoring, franchises, voice, starter sources) is the
// engine's default, which is DGTL's (lib/settings.js). Graphics use the
// dgtl_editorial pack, the DGTL logo and the DGTL tokens.
//
// handle: the footer line on every graphic. The domain, not an Instagram handle:
// the platform's tenant footer links instagram.com/dgtlgroup.io while the brand
// kit records instagram.com/dgtlgroup, so it stays the domain until the team
// confirms which is right.

export const dgtlGroupProfile = Object.freeze({
  id: "dgtl-group",
  slug: "dgtl-group",
  brand: { name: "DGTL Group", logoText: "DGTL", logo: "/assets/brand/dgtl-logo.svg", primaryColor: "#F0CF50" },
  culture: {
    enabled: true,
    handle: "dgtlgroup.io",
    brand: { watermark: "spark" },
    // DGTL's own desk: the photo picker also offers the owner's own photos from ClipVault.
    clipvault: true,
    // The editorial pack has a Stat and a Brief layout, so this desk opts in to
    // all five assets (the engine's default is post, quote card, carousel).
    assetTypes: ["post", "quote_card", "carousel", "stat_card", "brief"],
    // DGTL sells to brands: its sign-offs speak to the people who plan their
    // content. Other desks never inherit these.
    ctaLines: {
      sends: ["Pass this to whoever plans your content.", "Worth a share with your team.", "Know a brand that should see this?", "One for the group chat."],
      saves: ["Save this for your next planning session.", "Keep this one for the next brief.", "Bookmark it before your next campaign review.", "Save it for when the budget talk starts."],
      comments: ["Where do you land on this?", "Would you make the same call?", "What would you do differently?", "Right move? Tell us why or why not."]
    },
    captionClosers: {
      sends: ["Who on your team needs to see this?", "Useful for anyone running a brand's socials.", "Worth passing along."],
      saves: ["One to keep for your next brief.", "Save it for the next planning session.", "Bookmark-worthy if you plan campaigns."],
      comments: ["What would you do with this?", "How would you play it?", "Where do you land?"]
    }
  }
});
