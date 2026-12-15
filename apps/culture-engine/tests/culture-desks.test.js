// Culture Engine: the Oction demo desks and the source library they start from.
//
// The Oction desks are brand-kit demos: each is drawn in its own design system
// (type roles, palette, lockup), so the checks here are the kit's own rules as
// they land on a graphic, not pixel snapshots.

import assert from "node:assert/strict";
import test from "node:test";
import { contrastRatio } from "../lib/vendor/brandKit.js";
import { PACKS } from "../lib/render.js";
import { DEFAULT_CULTURE_SETTINGS, cultureSettingsForTenant } from "../lib/settings.js";
import { PACK_KEYS, SOURCE_LIBRARY, SOURCE_PACKS, sourcesForPacks, suggestPacks } from "../lib/sourcePacks.js";
import { PROFILES } from "../profiles/index.js";
import { dmtvProfile } from "../profiles/dmtv.js";
import { octionAgencyProfile } from "../profiles/oction-agency.js";
import { octionLabsProfile } from "../profiles/oction-labs.js";

const FIELDS = {
  kicker: "The Read",
  date: "11 DEC 2026",
  category: "social platforms",
  source: "Social Media Today",
  headline: "Instagram changes how Reels reach non-followers",
  body: "Instagram is rolling out an update to how Reels are recommended.",
  quote: "We are prioritizing original content",
  quoteKind: "direct",
  attribution: "via Social Media Today",
  coverHook: "What the Reels change means for brands",
  slides: [{ heading: "What happened", body: "Instagram changed how Reels reach non-followers." }],
  cta: "Save this for your next campaign"
};

function renderAll(settings) {
  const pack = PACKS[settings.templatePack];
  return pack.TEMPLATES.flatMap((t) => pack.render(t.key, settings.brand, FIELDS));
}

const weights = (svgs) => [...new Set(svgs.join("").match(/font-weight="(\d+)"/g).map((m) => Number(m.match(/\d+/)[0])))];
// The first family of each stack the SVG names (a stack keeps its fallback: "Technor, Inter").
const families = (svgs) => [...new Set(svgs.join("").match(/font-family="([^"]+)"/g).map((m) => m.slice(13, -1).split(",")[0].trim()))];

test("both Oction desks are registered, off until switched on", () => {
  for (const id of ["oction-agency", "oction-labs"]) {
    const profile = PROFILES.find((p) => p.id === id);
    assert.ok(profile, `${id} is registered`);
    assert.equal(cultureSettingsForTenant(profile).enabled, false);
  }
});

test("Oction Agency is drawn in the Signal kit: white ground, Technor, Inter, JetBrains Mono, nothing over 500", () => {
  const s = cultureSettingsForTenant(octionAgencyProfile);
  const { brand } = s;
  assert.equal(brand.scheme, "light");
  assert.equal(brand.vignette, false, "the kit rules out gradients");
  assert.equal(brand.colors.background, "#FFFFFF");
  assert.equal(brand.logo, "/assets/brand/oction-agency-lockup-ink.svg");
  assert.equal(brand.handle, "octionagency.com");
  // Signal (#02CCB6) is 2.0:1 on white: it is never text. Accent and kicker are Signal Deep.
  for (const role of ["accent", "kicker", "text", "textDim"]) {
    assert.ok(contrastRatio(brand.colors[role], brand.colors.background) >= 4.5, `${role} reads on white`);
  }
  assert.equal(brand.colors.accent, "#007A6D");
  const svgs = renderAll(s);
  assert.deepEqual(families(svgs).sort(), ["Inter", "JetBrains Mono", "Technor"]);
  assert.ok(Math.max(...weights(svgs)) <= 500, `no weight over 500 (found ${weights(svgs).join(", ")})`);
  assert.doesNotMatch(svgs.join(""), /radialGradient/, "no vignette");
  assert.doesNotMatch(svgs.join(""), /#5B65A8/i, "never the retired periwinkle kit");
});

test("Oction Labs is dark with one coral accent, in the same type system", () => {
  const s = cultureSettingsForTenant(octionLabsProfile);
  const { brand } = s;
  assert.equal(brand.scheme, "dark");
  assert.equal(brand.colors.background, "#0A0A0B");
  assert.equal(brand.colors.accent, "#FF4B26");
  assert.ok(contrastRatio(brand.colors.accent, brand.colors.background) >= 4.5, "coral reads on ink");
  assert.notEqual(brand.colors.rule, brand.colors.accent, "the Take rule is not a second coral moment");
  const svgs = renderAll(s);
  assert.deepEqual(families(svgs).sort(), ["Inter", "JetBrains Mono", "Technor"]);
  assert.ok(Math.max(...weights(svgs)) <= 500);
});

test("the DGTL default look is untouched: Manrope, with the headline at 800", () => {
  const s = cultureSettingsForTenant(PROFILES.find((p) => p.id === "dgtl-group"));
  const svgs = renderAll(s);
  assert.deepEqual(families(svgs), ["Manrope"]);
  assert.ok(weights(svgs).includes(800));
});

test("every pack names library sources, every library source is in a pack, and names are unique", () => {
  const ids = Object.keys(SOURCE_LIBRARY);
  const inPacks = new Set(SOURCE_PACKS.flatMap((p) => p.sources));
  for (const id of inPacks) assert.ok(SOURCE_LIBRARY[id], `${id} is in the library`);
  for (const id of ids) assert.ok(inPacks.has(id), `${id} is in a pack`);
  const names = Object.values(SOURCE_LIBRARY).map((s) => s.name);
  assert.equal(new Set(names).size, names.length, "names de-duplicate a desk's sources, so they are unique");
  for (const source of Object.values(SOURCE_LIBRARY)) {
    if (source.source_type === "rss") assert.match(source.url, /^https:\/\//, `${source.name} has an https feed`);
    if (source.is_active === false) assert.match(source.notes || "", /Paused|tracker|scraped/i, `${source.name} says why it is off`);
  }
});

test("the new sources are in: Forbes, Lyrical Lemonade, the labels and Toronto", () => {
  const names = Object.values(SOURCE_LIBRARY).map((s) => s.name);
  for (const name of ["Forbes", "Lyrical Lemonade (YouTube)", "OVO Sound (YouTube)", "Def Jam (YouTube)", "Republic Records (YouTube)", "Atlantic Records (YouTube)", "CityNews Toronto", "Narcity Toronto", "Daily Hive Toronto", "NOW Toronto"]) {
    assert.ok(names.includes(name), name);
  }
});

test("art and newsletter packs: an art desk is pointed at the art feeds", () => {
  assert.ok(sourcesForPacks(["art"]).some((s) => s.name === "Hyperallergic Opportunities"));
  assert.ok(sourcesForPacks(["newsletters"]).some((s) => s.name === "Garbage Day"));
  const suggested = suggestPacks({ lane: "Contemporary art: artists, galleries, museum shows and collectors in Toronto", categories: [] }).map((p) => p.key);
  assert.equal(suggested[0], "art");
});

test("a set of packs gives each source once, feeds first and the manual entries last", () => {
  const list = sourcesForPacks(["streetwear_design", "business"]);
  const names = list.map((s) => s.name);
  assert.equal(new Set(names).size, names.length, "Fast Company is in both packs but listed once");
  assert.deepEqual(names.slice(-2), ["Manual import", "Instagram / TikTok tracker"]);
  assert.deepEqual(sourcesForPacks(["no_such_pack"]).map((s) => s.name), ["Manual import", "Instagram / TikTok tracker"]);
});

test("the default desk keeps every starter source it had, under the same names", () => {
  const names = DEFAULT_CULTURE_SETTINGS.sourcePacks.flatMap((k) => sourcesForPacks([k]).map((s) => s.name));
  for (const name of ["Adweek", "Marketing Dive", "Digiday", "Social Media Today", "Tubefilter", "TechCrunch", "The Verge", "Music Business Worldwide", "Hypebeast", "BetaKit", "BlogTO", "r/marketing", "Manual import", "Instagram / TikTok tracker"]) {
    assert.ok(names.includes(name), `${name} is still a starter (existing desks match it by name)`);
  }
  assert.deepEqual([...DEFAULT_CULTURE_SETTINGS.sourcePacks].sort(), PACK_KEYS.filter((k) => !["basics", "art"].includes(k)).sort(), "every pack but art, which is off DGTL's lane");
});

test("a desk's packs become its starter sources; DMTV keeps its own list, with The FADER's feed fixed", () => {
  const agency = cultureSettingsForTenant(octionAgencyProfile);
  assert.deepEqual(agency.sourcePacks, ["marketing_creator", "music_industry", "hiphop", "labels", "toronto"]);
  assert.ok(agency.starterSources.some((s) => s.name === "Lyrical Lemonade (YouTube)"));
  assert.ok(!agency.starterSources.some((s) => s.name === "TechCrunch"), "tech is not in the Agency's packs");
  const dmtv = cultureSettingsForTenant(dmtvProfile);
  assert.deepEqual(dmtv.sourcePacks, []);
  const fader = dmtv.starterSources.find((s) => s.name === "The FADER");
  assert.equal(fader.url, "https://www.thefader.com/feed");
  assert.notEqual(fader.is_active, false);
});

test("packs are recommended from what a desk covers, not from the default category list", () => {
  const picks = (args) => suggestPacks(args).filter((p) => p.recommended).map((p) => p.key);
  assert.deepEqual(picks({ lane: octionAgencyProfile.culture.lane, audience: octionAgencyProfile.culture.audience }), ["marketing_creator", "music_industry", "labels"]);
  assert.deepEqual(picks({ lane: octionLabsProfile.culture.lane, audience: octionLabsProfile.culture.audience }), ["tech_ai", "business", "toronto"]);
  assert.deepEqual(picks({ lane: dmtvProfile.culture.lane, audience: dmtvProfile.culture.audience }), ["hiphop", "streetwear_design", "music_industry"]);
  assert.deepEqual(picks({ lane: ["Toronto restaurants and nightlife"] }), ["toronto"]);
  assert.deepEqual(picks({ lane: ["sneaker drops and streetwear collabs"] }), ["streetwear_design"]);
  assert.deepEqual(picks({ lane: ["handmade chairs"], audience: "people who aim high" }), [], "no keyword, no guess ('ai' is not 'aim')");
  // The default categories name nearly every pack: they must not decide the pick.
  assert.deepEqual(picks({ lane: ["Toronto restaurants and nightlife"], categories: [] }), picks({ lane: ["Toronto restaurants and nightlife"] }));
});
