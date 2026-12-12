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
    brand: { watermark: "spark" }
  }
});
