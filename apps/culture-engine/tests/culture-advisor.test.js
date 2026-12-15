// Culture Engine: the advisor (lib/advisor.js). It reads every story before
// it is scored: is it a story at all, is it on this desk's topics, has another
// source already brought it in. The headlines below are the kinds that flooded
// the live feeds before it: sponsored posts, gift guides, newsletters, session
// listings, a publisher's own news, and general-feed stories that only looked
// on-lane because the feed was tagged that way.

import assert from "node:assert/strict";
import test from "node:test";
import {
  auditSource,
  applyModelRead,
  deskVocabulary,
  detectFormat,
  findCluster,
  keepItem,
  laneFit,
  laneWords,
  reviewItem,
  feedStanding,
  termPattern,
  trustedSource
} from "../lib/advisor.js";
import { CultureConfigError, cultureSettingsForTenant } from "../lib/settings.js";
import { buildDeskProfile, draftBrain } from "../lib/designSystems.js";
import { pickCandidates } from "../lib/pipeline.js";
import { heuristicSubscores, heuristicSummary, computeFinal } from "../lib/analyze.js";
import { dgtlGroupProfile } from "../profiles/dgtl-group.js";
import { yangProfile } from "../profiles/yang.js";

const dgtl = cultureSettingsForTenant(dgtlGroupProfile);
const yang = cultureSettingsForTenant(yangProfile);

// An imported desk with its own scoring, like an artist's blog: shows, tips for
// emerging artists, collectors, its own studio news.
const art = cultureSettingsForTenant(
  buildDeskProfile({
    name: "Northwall",
    desk: "Studio Desk",
    colors: { background: "#FFFFFF", text: "#191916", accent: "#191916" },
    scheme: "light",
    lane: [
      "Upcoming art shows, exhibitions and installations: Toronto first",
      "Tips for upcoming visual artists: open calls, grants, residencies",
      "Northwall news and sneak peeks from the studio",
      "For art buyers and collectors: new work and what the market is doing"
    ],
    audience: "Emerging visual artists, art buyers and collectors",
    categories: ["shows", "tips", "collectors", "studio"],
    dimensions: [
      { key: "show_fit", kind: "keywords", label: "A show worth seeing", weight: 0, base: 1, keywords: ["exhibition", "on view", "solo show", "retrospective", "installation", "biennale", "art fair", "gallery", "museum", "mural"], hitWeight: 1.5, categories: ["shows"], categoryBoost: 3 },
      { key: "artist_help", kind: "keywords", label: "Help for upcoming artists", weight: 0, base: 1, keywords: ["open call", "residenc", "grant", "fellowship", "prize", "emerging", "portfolio"], hitWeight: 1.5, categories: ["tips"], categoryBoost: 4 },
      { key: "collector_use", kind: "keywords", label: "Useful to collectors", weight: 0, base: 1, keywords: ["collector", "collecting", "auction", "sold for", "art market", "edition"], hitWeight: 1.5, categories: ["collectors"], categoryBoost: 3 },
      { key: "lane_fit", kind: "max_of", label: "Fits a topic", base: 3, maxOf: ["show_fit", "artist_help", "collector_use"], weight: 40 },
      { key: "work_fit", kind: "keywords", label: "The work", weight: 10, base: 2, keywords: ["artist", "painting", "sculpture", "canvas"], hitWeight: 1 },
      { key: "freshness", kind: "freshness", label: "Freshness", weight: 30 },
      { key: "brand_safety", kind: "brand_safety", label: "Brand safety", weight: 10 },
      { key: "rights_safety", kind: "rights_safety", label: "Rights safety", weight: 10 }
    ]
  })
);

const story = (title, extra = {}) => ({ title, raw_excerpt: "", original_url: "https://news.example.com/story", published_at: new Date().toISOString(), ...extra });
const review = (settings, title, extra = {}, opts = {}) => reviewItem(story(title, extra), settings, opts);

test("not a story: sponsored posts, deals, roundups, listings and a publisher's own news are filtered out", () => {
  const cases = [
    ["sponsored", "How retail media is changing what brands spend on creators", { original_url: "https://digiday.com/sponsored/retail-media-creators/" }],
    ["sponsored", "Toronto's best new patio for brand launches", { original_url: "https://nowtoronto.com/sponsored-content/patio/" }],
    ["sponsored", "Why every brand needs a creator strategy", { raw_excerpt: "This article is sponsored by Acme Social." }],
    ["deal", "15 tech gifts for the creator in your life"],
    ["deal", "Where to buy the Switch 2 microSD card that sold out"],
    ["deal", "This smart alarm clock is a must-have for remote workers"],
    ["roundup", "Briefing: TikTok, Meta and the week in ad tech"],
    ["roundup", "Have you heard? Five music stories from this week"],
    ["roundup", "This Week's Top Stories in Influencer Marketing"],
    ["listing", "Watch every session from the Creator Economy Summit"]
  ];
  for (const [code, title, extra] of cases) {
    const gate = review(dgtl, title, extra);
    assert.equal(gate.verdict, "reject", title);
    assert.equal(gate.code, code, title);
    assert.ok(gate.reasons[0].length > 10, "a reason a person can read");
  }
  const own = review(dgtl, "BetaKit founder transitions to editor-at-large", {}, { sourceNames: ["BetaKit"] });
  assert.equal(own.verdict, "reject");
  assert.equal(own.code, "housekeeping");
  const podcast = review(dgtl, "Podcast: how creators negotiate brand deals", {}, {});
  assert.equal(podcast.verdict, "hold", "a podcast waits for a person; it is not thrown out");
  assert.equal(podcast.code, "podcast");
});

test("a real story is a story, even when it names a deal, a gift or a newsletter in passing", () => {
  for (const title of [
    "Instagram changes how Reels reach non-followers",
    "Brand deals now ask creators for usage rights, survey finds",
    "Substack's newsletter business passes 5 million paid subscriptions",
    "Unilever moves half its ad budget to creators"
  ]) {
    assert.equal(detectFormat({ title, url: "https://news.example.com/x" }).format, "story", title);
  }
});

test("lane fit comes from the story's own words: a general feed's tags no longer put a story in the lane", () => {
  // BetaKit was tagged toronto/startups: every story from it used to get the boost.
  const crypto = review(dgtl, "Cloudflare outage knocks crypto exchanges offline", { raw_excerpt: "Several exchanges were down for an hour." }, { sourceTags: ["toronto", "startups_growth"] });
  assert.equal(crypto.verdict, "reject");
  assert.ok(["off_lane", "weak_fit"].includes(crypto.code));
  assert.ok(!crypto.categories.includes("toronto"), "the source's tag is not copied onto it");

  const reels = review(dgtl, "Instagram changes how Reels reach non-followers", { raw_excerpt: "Creators and brand marketers say it will reshape campaign planning." });
  assert.equal(reels.verdict, "pass");
  assert.ok(reels.terms.includes("instagram"));
  assert.ok(reels.categories.includes("social_platforms"));
});

test("a place alone is not a fit, and generic words never are", () => {
  const place = review(dgtl, "Toronto Pearson adds a new terminal lounge", { raw_excerpt: "The airport says the lounge opens in spring." });
  assert.equal(place.verdict, "reject");
  assert.equal(place.code, "off_lane");
  const generic = review(dgtl, "Why content and platforms matter to the economy", { raw_excerpt: "A look at the digital economy." });
  assert.equal(generic.verdict, "reject", "content, platform, economy: words every story uses");
});

test("an art desk keeps art and drops a design magazine's off-topic stories", () => {
  const off = review(art, "FDA moves to ban supplements with hidden ingredients", { raw_excerpt: "The agency says the products were sold online." }, { sourceTags: ["shows"] });
  assert.equal(off.verdict, "reject");
  const show = review(art, "Kerry James Marshall retrospective opens at the AGO", { raw_excerpt: "The exhibition brings 70 paintings to Toronto." });
  assert.equal(show.verdict, "pass");
  assert.ok(show.categories.includes("shows"));
  const call = review(art, "Open call: a paid residency for emerging painters", { raw_excerpt: "Applications close in March." });
  assert.equal(call.verdict, "pass");
  assert.ok(call.categories.includes("tips"));
  const own = review(art, "Northwall: a first look at the new studio series", {});
  assert.equal(own.verdict, "pass", "the desk's own name is a full fit");
});

test("a word lifted from the lane's prose matches whole: an art desk's 'open calls' is not 'called'", () => {
  assert.ok(termPattern("call", { inflect: true }).test("Open calls for painters"));
  assert.ok(!termPattern("call", { inflect: true }).test("It is called pord"));
  const temp = review(art, "The internet has invented a third temperature, and it's called 'pord'", { raw_excerpt: "Neither hot nor cold." });
  assert.equal(temp.verdict, "reject");
});

test("a feed that nearly always fits gets the benefit of the doubt on a one-topic story, never on none", () => {
  assert.equal(trustedSource({ checked: 12, passed: 9 }), true);
  assert.equal(trustedSource({ checked: 12, passed: 5 }), false);
  assert.equal(trustedSource({ checked: 4, passed: 4 }), false, "too few to know");
  const one = ["A View From the Easel: Craig Doiron", { raw_excerpt: "The artist talks about her week." }];
  assert.equal(review(art, ...one).verdict, "reject");
  const trusted = review(art, ...one, { trusted: true });
  assert.equal(trusted.verdict, "pass");
  assert.match(trusted.reasons.join(" "), /nearly always fits/);
  assert.equal(review(art, "Toronto council approves a data centre pause", {}, { trusted: true }).verdict, "reject", "no topic word at all");
});

test("a feed that rarely fits needs one topic word more", () => {
  assert.equal(feedStanding({ checked: 12, passed: 1 }), "doubted");
  assert.equal(feedStanding({ checked: 12, passed: 5 }), null);
  assert.equal(feedStanding({ checked: 5, passed: 0 }), null, "too few to know");
  const job = ["The entry-level job market is getting worse", { raw_excerpt: "Early-career workers and new graduates face the hardest market in years." }];
  assert.equal(review(art, ...job, { doubted: true }).verdict, "reject");
  const show = ["Kerry James Marshall retrospective opens at the AGO", { raw_excerpt: "The exhibition brings 70 paintings to Toronto." }];
  assert.equal(review(art, ...show, { doubted: true }).verdict, "pass", "a clear fit passes from any feed");
});

test("an imported desk brings its own advisor settings, checked against its categories", () => {
  const base = { name: "Northwall", colors: { background: "#FFFFFF", text: "#191916", accent: "#191916" }, scheme: "light", lane: ["Contemporary art shows and open calls for visual artists"], categories: ["shows", "tips"] };
  const profile = buildDeskProfile({ ...base, gate: { blockTerms: ["musician"], laneTerms: ["printmaking"], categoryTerms: { tips: ["open call", "residency"] } } });
  const settings = cultureSettingsForTenant(profile);
  assert.deepEqual(settings.gate.blockTerms, ["musician"]);
  const call = review(settings, "Call for musicians: apply to perform at the airport", { raw_excerpt: "Artists can apply until March." });
  assert.equal(call.verdict, "reject");
  assert.equal(call.code, "blocked");
  assert.ok(review(settings, "Open call: a printmaking residency in Montreal", {}).categories.includes("tips"));
  assert.deepEqual(draftBrain(profile).gate, profile.culture.gate, "a re-import keeps it");
  assert.throws(() => buildDeskProfile({ ...base, gate: { categoryTerms: { nope: ["x"] } } }), CultureConfigError);
});

test("a desk's own terms: Yang's NBA teams and sneaker brands count, its gate config is validated", () => {
  const lakers = review(yang, "Lakers rally past the Celtics in overtime", { raw_excerpt: "LeBron scored 31." });
  assert.equal(lakers.verdict, "pass");
  assert.ok(lakers.categories.includes("nba"));
  const shoe = review(yang, "New Balance drops a 990v6 in grey suede", { raw_excerpt: "The release is limited." });
  assert.equal(shoe.verdict, "pass");
  assert.ok(shoe.categories.includes("sneakers"));
  // A forex feed's own tag stays only when the story is on the lane anyway.
  const euro = review(yang, "EUR/USD slides as the dollar firms before the Fed", { raw_excerpt: "Traders priced in a hold." }, { sourceTags: ["forex"] });
  assert.equal(euro.verdict, "pass");

  assert.throws(() => cultureSettingsForTenant({ ...yangProfile, culture: { ...yangProfile.culture, gate: { categoryTerms: { not_a_category: ["x"] } } } }), CultureConfigError);
  const loose = cultureSettingsForTenant({ ...yangProfile, culture: { ...yangProfile.culture, gate: { minFit: 99, perSourcePerRun: 0 } } });
  assert.equal(loose.gate.minFit, 2, "out of range falls back to the default");
  assert.equal(loose.gate.perSourcePerRun, 2);
  assert.deepEqual(yang.gate.reject, ["sponsored", "deal", "roundup", "listing", "housekeeping"]);
});

test("term matching: word starts, short words whole, plurals of -y words", () => {
  assert.ok(termPattern("creator").test("Creators say"));
  assert.ok(!termPattern("ai").test("said the chair"), "two letters match a whole word only");
  assert.ok(termPattern("ai").test("AI tools"));
  assert.ok(termPattern("agency").test("agencies cut fees"));
  assert.ok(!termPattern("art").test("a startup party"), "word start, not inside a word");
  assert.deepEqual(laneWords(["Sneakers and streetwear (never coins or tokens)"]).filter((w) => /coin|token/.test(w)), [], "a negation in the lane is not a topic");
  const vocab = deskVocabulary(dgtl);
  const fit = laneFit({ title: "TikTok Shop sales jump", lede: "" }, vocab, { minFit: 2 });
  assert.ok(fit.topical >= 2, "a term in the headline counts double");
});

test("the same story from a second source is a duplicate; two different stories with shared words are not", () => {
  const first = { id: "a", title: "YouTube tests dynamic thumbnails that change for each viewer", source_name: "Tubefilter", published_at: new Date().toISOString() };
  const second = story("YouTube is testing dynamic thumbnails that change per viewer", { id: "b" });
  const hit = findCluster(second, [first], { hours: 72 });
  assert.equal(hit?.id, "a");
  const gate = reviewItem(second, dgtl, { cluster: hit });
  assert.equal(gate.verdict, "reject");
  assert.equal(gate.code, "duplicate");
  assert.equal(gate.clusterOf.id, "a");

  const euro = { id: "e", title: "Euro set for a weekly loss against the dollar", published_at: new Date().toISOString() };
  const gold = story("Gold set for a weekly loss as yields climb", { id: "g" });
  assert.equal(findCluster(gold, [euro], { hours: 72 }), null, "same shape, different subject");

  const old = { ...first, published_at: new Date(Date.now() - 10 * 86_400_000).toISOString() };
  assert.equal(findCluster(second, [old], { hours: 72 }), null, "outside the window it is news again");
});

test("a person's call wins: an import stays a pick, Keep overrides, the model only ever demotes", () => {
  const imported = review(dgtl, "15 tech gifts for the creator in your life", {}, { manual: true });
  assert.equal(imported.verdict, "pass");
  assert.equal(imported.code, "kept");
  assert.match(imported.reasons.join(" "), /would have said/);

  const filtered = review(dgtl, "Cloudflare outage knocks crypto exchanges offline");
  const kept = keepItem(filtered);
  assert.equal(kept.verdict, "pass");
  assert.equal(kept.override, true);
  assert.equal(applyModelRead(kept, { story_type: "roundup" }), kept, "the model cannot undo a person's keep");

  const pick = review(dgtl, "Instagram changes how Reels reach non-followers", { raw_excerpt: "Creators and brands react." });
  const held = applyModelRead(pick, { story_type: "roundup", note: "a list of links" });
  assert.equal(held.verdict, "hold");
  assert.equal(held.code, "model");
  assert.equal(applyModelRead(pick, { story_type: "story", on_lane: true }).verdict, "pass");
  assert.equal(applyModelRead(filtered, { story_type: "story", on_lane: true }).verdict, "reject", "the model never promotes");
});

test("the advisor can be switched off per desk", () => {
  const off = cultureSettingsForTenant({ ...dgtlGroupProfile, culture: { ...dgtlGroupProfile.culture, gate: { enabled: false } } });
  const gate = review(off, "15 tech gifts for the creator in your life");
  assert.equal(gate.verdict, "pass");
});

test("a run packages at most perSourcePerRun from any one feed", () => {
  const candidates = [
    { id: "1", score: 90, sourceId: "busy" },
    { id: "2", score: 89, sourceId: "busy" },
    { id: "3", score: 88, sourceId: "busy" },
    { id: "4", score: 70, sourceId: "quiet" },
    { id: "5", score: 60, sourceId: "other" }
  ];
  const picked = pickCandidates(candidates, { ...dgtl, maxPackagesPerRun: 4 });
  assert.deepEqual(picked.map((c) => c.id), ["1", "2", "4", "5"]);
  assert.deepEqual(pickCandidates(candidates, { ...dgtl, maxPackagesPerRun: 2 }).map((c) => c.id), ["1", "2"]);
});

test("the source audit suggests pausing a feed that rarely fits; it never pauses one itself", () => {
  assert.equal(auditSource({ checked: 3, passed: 0 }).suggestPause, false, "too few to judge");
  const noisy = auditSource({ checked: 12, passed: 1, reasons: { off_lane: 9, fits: 1, deal: 2 } });
  assert.equal(noisy.suggestPause, true);
  assert.equal(noisy.tone, "warning");
  assert.match(noisy.note, /1 of 12/);
  assert.match(noisy.note, /off the desk's topics/i);
  assert.equal(auditSource({ checked: 12, passed: 1, isActive: false }).suggestPause, false, "already paused");
  assert.equal(auditSource({ checked: 10, passed: 9 }).tone, "success");
  assert.equal(auditSource({ checked: 10, passed: 6, declined: 4, approved: 0 }).suggestPause, true, "every graphic rejected in Review");
  assert.equal(auditSource({ checked: 10, passed: 6, lastError: "HTTP 500" }).tone, "error");
});

test("scoring reads the story's own categories: a general feed's story no longer gets a category boost", () => {
  const item = { title: "Cloudflare outage knocks crypto exchanges offline", raw_excerpt: "Exchanges were down.", published_at: new Date().toISOString(), source_type: "rss" };
  const gate = reviewItem(item, dgtl, { sourceTags: ["toronto", "startups_growth"] });
  const before = computeFinal(heuristicSubscores({ ...item, category_tags: ["toronto", "startups_growth"] }, heuristicSummary(item, dgtl), dgtl), dgtl);
  const after = computeFinal(heuristicSubscores({ ...item, category_tags: gate.categories }, heuristicSummary(item, dgtl), dgtl), dgtl);
  assert.ok(after.final_score <= before.final_score);
});
