// Culture Engine: graphics and ingestion without a database.
// Fonts (vendored Manrope only), every template to SVG and PNG, gold rationing
// on the DGTL pack, logo embedding, and RSS / Atom / RDF parsing.

import assert from "node:assert/strict";
import test from "node:test";
import { Resvg } from "@resvg/resvg-js";
import { cultureFontFiles, fitText, measureText, renderableText, wrapText } from "../lib/fonts.js";
import { PACKS, fieldsFor, listTemplates, renderAsset, svgToPng, templateKeyFor } from "../lib/render.js";
import { cultureSettingsForTenant } from "../lib/settings.js";
import { canonicalizeUrl, contentHash, leadSentences, stripHtml, trimBoilerplate } from "../lib/normalize.js";
import { parseFeed, fetchFeed, fetchManual, stripSiteSuffix } from "../lib/sources.js";
import { findFigure, findQuote, heuristicPackage, isStockHeading } from "../lib/package.js";
import { heuristicSummary } from "../lib/analyze.js";
import { loadLogo } from "../lib/templates/common.js";
import { dgtlGroupProfile as dgtlGroupTenant } from "../profiles/dgtl-group.js";
import { dmtvProfile as dmtvTenant } from "../profiles/dmtv.js";

const dgtl = cultureSettingsForTenant(dgtlGroupTenant);
const dmtv = cultureSettingsForTenant(dmtvTenant);

const FIELDS = {
  kicker: "The Signal",
  date: "11 DEC 2026",
  category: "social platforms",
  source: "Social Media Today",
  headline: "Instagram changes how Reels reach non-followers",
  body: "Instagram is rolling out an update to how Reels are recommended. Creators and brand marketers say it will reshape campaign planning.",
  quote: "We are prioritizing original content",
  quoteKind: "direct",
  attribution: "via Social Media Today",
  coverHook: "What the Reels change means for brands",
  slides: [
    { kind: "beat", heading: "Reels now favour original posts", body: "Instagram changed how Reels reach non-followers." },
    { kind: "stat", heading: "400", body: "The survey covered 400 brand marketers." },
    { kind: "quote", heading: "We are prioritizing original content", body: "via Social Media Today" },
    { kind: "beat", heading: "", body: "Accounts that mostly repost will see less reach from non-followers." }
  ],
  stat: "400",
  points: ["Reels now favour original posts.", "Reposts lose reach from non-followers.", "The survey covered 400 brand marketers."],
  cta: "Save this for your next campaign"
};

// Six stories with different shapes: a quote, a figure, a one-liner, a long
// read with several figures, a story with no figure at all, a percentage.
const STORIES = [
  { title: "Instagram changes how Reels reach non-followers", raw_text: "Instagram is rolling out an algorithm update for Reels. Creators and brand marketers say it will reshape campaign planning across the creator economy. \"We are prioritizing original content,\" the head of Instagram said. Accounts that mostly repost will see less reach from non-followers.", source_name: "Social Media Today", category_tags: ["social_platforms"] },
  { title: "Brand partnership budgets shift toward UGC", raw_text: "Marketing teams are moving budget from polished ads to creator-made UGC, an agency survey found. Influencer marketing spend keeps growing. The survey covered 400 brand marketers in North America.", source_name: "Marketing Dive", category_tags: ["marketing_industry"] },
  { title: "YouTube expands creator monetization", raw_text: "YouTube launches tools that connect creators and brands for sponsorship campaigns, a big update for the creator economy.", source_name: "Tubefilter", category_tags: ["creator_economy"] },
  { title: "Toronto startup raises $12 million for indie music tools", raw_text: "A Toronto music-tech startup has raised $12 million in a Series A round. The company makes AI tools that help independent artists plan releases. It says 3,000 artists used the beta in its first six months. The round was led by a Canadian venture fund.", source_name: "BetaKit", category_tags: ["toronto", "startups_growth"] },
  { title: "Streetwear label swaps its logo for a typeface", raw_text: "The label unveiled a rebrand built around one custom typeface instead of a logo mark. Packaging, store signage and the website all moved to the new system at once. Early fan reaction on social has been split.", source_name: "Hypebeast", category_tags: ["streetwear_fashion", "brand_campaigns", "internet_culture"] },
  { title: "Most brand deals now ask for usage rights", raw_text: "A creator survey found 73% of brand deals now include a request for paid usage rights. In 2024 that share was much lower, according to the report. Creators say the requests often arrive without extra pay.", source_name: "Digiday", category_tags: ["creator_economy", "influencer_marketing"] }
];

const pngSize = (png) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

test("only the vendored Manrope is loaded, and weights measure differently", () => {
  const files = cultureFontFiles();
  assert.equal(files.length, 5);
  assert.ok(files.every((f) => /Manrope_\d00\w+\.ttf$/.test(f)));
  const bold = measureText("DGTL Culture", { size: 96, weight: 800 });
  const regular = measureText("DGTL Culture", { size: 96, weight: 400 });
  assert.ok(bold > regular, "800 is wider than 400");
  // The measurement errs wide of what resvg actually draws, so text never overflows.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="200"><text x="0" y="120" font-family="Manrope" font-size="96" font-weight="800">DGTL Culture</text></svg>`;
  const box = new Resvg(svg, { font: { fontFiles: files, loadSystemFonts: false, defaultFontFamily: "Manrope" } }).getBBox();
  assert.ok(box && box.width > 400, "text renders with the vendored fonts");
  assert.ok(bold >= box.width - 2, `measured ${bold.toFixed(0)} vs drawn ${box.width.toFixed(0)}`);
  // With no fonts there is no text at all: the reason svgToPng refuses to run without them.
  const empty = new Resvg(svg, { font: { fontFiles: [], loadSystemFonts: false } }).getBBox();
  assert.equal(empty, undefined);
});

test("characters the font cannot draw are dropped before layout, so no tofu boxes", () => {
  assert.equal(renderableText("Beyoncé’s “Cowboy Carter” tour 🔥 sells out — again"), "Beyoncé’s “Cowboy Carter” tour sells out — again");
  assert.equal(renderableText("Big news 👨‍👩‍👧!"), "Big news!", "ZWJ sequences go whole");
  assert.equal(renderableText("❤️ Ça va, Jalapeño"), "Ça va, Jalapeño", "variation selector goes with its emoji");
  assert.equal(renderableText("Plain text stays exactly as it was "), "Plain text stays exactly as it was ");
  const fields = fieldsFor({ payload: { hook: "Fire 🔥 drop", angle: "✨ Body", slides: [{ heading: "🚀 Launch", body: "Go 🔥" }] } }, { item: { source_name: "Feed 📰" } });
  assert.equal(fields.headline, "Fire drop");
  assert.equal(fields.body, "Body");
  assert.equal(fields.source, "Feed");
  assert.deepEqual(fields.slides[0], { kind: "beat", heading: "Launch", body: "Go" });
});

test("wrapping and fitting keep text inside its box, ending in an ellipsis when it must", () => {
  const { lines, overflow } = wrapText("one two three four five six seven eight nine ten", { width: 300, size: 48, weight: 800, maxLines: 2 });
  assert.equal(lines.length, 2);
  assert.equal(overflow, true);
  assert.match(lines[1], /…$/);
  for (const line of lines) assert.ok(measureText(line, { size: 48, weight: 800 }) <= 300 + 1);
  const fit = fitText("A short line", { width: 900, sizes: [120, 80], weight: 800, maxLines: 2 });
  assert.equal(fit.size, 120);
  assert.equal(fit.overflow, false);
});

test("every DGTL template renders to a valid 1080x1350 PNG", () => {
  assert.deepEqual(listTemplates(dgtl).map((t) => t.key), ["dgtl_signal", "dgtl_take", "dgtl_question", "dgtl_quote", "dgtl_stat", "dgtl_brief", "dgtl_carousel"]);
  for (const { key } of listTemplates(dgtl)) {
    const slides = PACKS.dgtl_editorial.render(key, dgtl.brand, FIELDS);
    assert.equal(slides.length, key === "dgtl_carousel" ? FIELDS.slides.length + 2 : 1);
    for (const svg of slides) {
      assert.match(svg, /^<svg[^>]+width="1080" height="1350"/);
      const png = svgToPng(svg, { width: 1080 });
      assert.deepEqual(pngSize(png), { width: 1080, height: 1350 }, key);
    }
  }
});

test("gold is rationed: one accent moment per graphic at most, besides the 5% watermark", () => {
  const accent = dgtl.brand.colors.accent;
  const moments = (svg) =>
    svg.split("\n").filter((line) => line.includes(accent) && !line.includes("fill-opacity=\"0.05\"")).length;
  const cases = [
    ["dgtl_signal", "direct", [1]],
    ["dgtl_take", "direct", [1]],
    ["dgtl_quote", "direct", [1]],
    ["dgtl_quote", "paraphrase", [0]],
    ["dgtl_quote", "house_line", [1]],
    ["dgtl_question", "direct", [1]],
    ["dgtl_stat", "direct", [1]],
    ["dgtl_brief", "direct", [1]],
    // cover, beat, stat (the figure), quote (the mark), statement, CTA (the arrow)
    ["dgtl_carousel", "direct", [1, 0, 1, 1, 0, 1]]
  ];
  for (const [key, quoteKind, expected] of cases) {
    const slides = PACKS.dgtl_editorial.render(key, dgtl.brand, { ...FIELDS, quoteKind });
    assert.deepEqual(slides.map(moments), expected, `${key} (${quoteKind})`);
    for (const svg of slides) {
      const watermark = svg.match(/fill-opacity="0.05"/g) || [];
      assert.ok(watermark.length <= 1, "the spark watermark is a ghost, not a second accent");
    }
  }
});

test("a direct quote carries the gold mark; a paraphrase says so", () => {
  const [direct] = PACKS.dgtl_editorial.render("dgtl_quote", dgtl.brand, FIELDS);
  assert.match(direct, new RegExp(`fill="${dgtl.brand.colors.accent}">“`));
  const [paraphrase] = PACKS.dgtl_editorial.render("dgtl_quote", dgtl.brand, { ...FIELDS, quoteKind: "paraphrase", attribution: "Social Media Today" });
  assert.match(paraphrase, /PARAPHRASING SOCIAL MEDIA TODAY/);
  assert.doesNotMatch(direct, /SOURCE · SOCIAL MEDIA TODAY/, "credited once, by the attribution");
  const [house] = PACKS.dgtl_editorial.render("dgtl_quote", dgtl.brand, { ...FIELDS, quoteKind: "house_line", attribution: "" });
  assert.match(house, /SOURCE · SOCIAL MEDIA TODAY/, "an unattributed line still names its source");
  assert.doesNotMatch(paraphrase, new RegExp(`fill="${dgtl.brand.colors.accent}">“`));
});

test("the desk logo is embedded from the app's assets/, never fetched", () => {
  const svgLogo = loadLogo("/assets/brand/dgtl-logo.svg");
  assert.match(svgLogo.href, /^data:image\/svg\+xml;base64,/);
  assert.ok(svgLogo.aspect > 1.5 && svgLogo.aspect < 3.5, `trimmed to the wordmark (aspect ${svgLogo.aspect.toFixed(2)})`);
  const pngLogo = loadLogo("/assets/brand/dmtv-culture-logo.png");
  assert.match(pngLogo.href, /^data:image\/png;base64,/);
  assert.equal(loadLogo("/../package.json"), null, "no escaping the app root");
  assert.equal(loadLogo("/assets/brand/missing.svg"), null);
  const [svg] = PACKS.dgtl_editorial.render("dgtl_signal", dgtl.brand, FIELDS);
  assert.match(svg, /<image[^>]+href="data:image\/svg\+xml;base64,/);
  assert.doesNotMatch(svg, /href="https?:/);
});

test("the DMTV flyer pack still renders its six layouts at 1080x1080", () => {
  for (const { key } of listTemplates(dmtv)) {
    for (const svg of PACKS.flyer_square.render(key, dmtv.brand, FIELDS)) {
      assert.deepEqual(pngSize(svgToPng(svg, { width: 1080 })), { width: 1080, height: 1080 }, key);
      assert.match(svg, /#E8C24A/i, "DMTV gold, from its tenant block");
      assert.doesNotMatch(svg, /#F0CF50/i, "never DGTL's gold");
    }
  }
  assert.equal(templateKeyFor(dmtv, "post", "DMTV Take"), "core_take");
  assert.equal(templateKeyFor(dmtv, "post", "Scene Watch"), "core_scene");
  assert.equal(templateKeyFor(dgtl, "post", "Take"), "dgtl_take");
  assert.equal(templateKeyFor(dgtl, "post", "Question"), "dgtl_question");
  assert.equal(templateKeyFor(dgtl, "carousel", "Signal"), "dgtl_carousel");
  assert.equal(templateKeyFor(dgtl, "stat_card", "Signal"), "dgtl_stat");
  assert.equal(templateKeyFor(dgtl, "brief", "Signal"), "dgtl_brief");
  assert.deepEqual(dmtv.assetTypes, ["post", "quote_card", "carousel"], "the flyer desk keeps its original three assets");
});

test("carousel headings come from the story: no stock labels, no desk notes, no two carousels alike", () => {
  const sequences = [];
  for (const item of STORIES) {
    const pkg = heuristicPackage(item, heuristicSummary(item, dgtl), dgtl);
    const carousel = pkg.assets.find((a) => a.asset_type === "carousel");
    if (!carousel) continue;
    assert.ok(carousel.slides.length >= 2, item.title);
    const headings = carousel.slides.map((s) => s.heading).filter(Boolean);
    assert.equal(new Set(headings).size, headings.length, `headings are unique within ${item.title}`);
    for (const slide of carousel.slides) {
      assert.ok(!isStockHeading(slide.heading), `"${slide.heading}" is a stock label`);
      assert.notEqual(slide.body.toLowerCase(), `${dgtl.audience}.`, "the desk's audience brief is not slide copy");
      assert.doesNotMatch(slide.body, /Verify before you act|Full story via/, "editor notes stay off the graphic");
      // Lifted, never written: every heading and body is in the source (a
      // clause split off a sentence only gains a capital letter).
      const source = item.raw_text.replace(/["“”]/g, "").toLowerCase();
      for (const text of [slide.heading, slide.body.replace(/^via .*/, "")]) {
        assert.ok(!text || source.includes(text.replace(/[.…]$/, "").toLowerCase()), `"${text}" is in the source`);
      }
    }
    sequences.push(carousel.slides.map((s) => `${s.kind}:${s.heading}`).join("|"));
  }
  assert.ok(sequences.length >= 4, "most stories carry a carousel");
  assert.equal(new Set(sequences).size, sequences.length, "no two carousels share a slide outline");
  // The one-line story is too thin for a carousel, and gets none rather than a padded one.
  const thin = heuristicPackage(STORIES[2], heuristicSummary(STORIES[2], dgtl), dgtl);
  assert.ok(!thin.assets.some((a) => a.asset_type === "carousel"));
});

test("a stat is a figure lifted verbatim, never a year, a date or part of a name", () => {
  assert.equal(findFigure("The survey covered 400 brand marketers."), "400");
  assert.equal(findFigure("It raised $4.2 billion last year."), "$4.2 billion");
  assert.equal(findFigure("A survey found 73% of deals ask for it."), "73%");
  assert.equal(findFigure("Views grew 2.5x after the change."), "2.5x");
  assert.equal(findFigure("It has 1,200 creators on the roster."), "1,200");
  assert.equal(findFigure("In 2024 the share was lower."), "", "a year");
  assert.equal(findFigure("The update lands Dec 10 for everyone."), "", "a date");
  assert.equal(findFigure("It runs on H100 chips and ships at 10am."), "", "a name and a time");
  assert.equal(findFigure("Its area code is 616, which fans will know."), "", "a bare number that counts nothing");
  assert.equal(findFigure("More than 10,000 Canadian businesses use it."), "10,000");
  // From a live pull (2026-12-11).
  assert.equal(findFigure("Larger cards now retail for around $300, at a minimum."), "$300", "a comma after a number is punctuation");
  assert.equal(findFigure("Edgecom has raised an $8-million Series A round."), "$8 million");
  assert.equal(findFigure("Adult tees cost ¥1,990 JPY in Japan."), "¥1,990");
  assert.equal(findFigure("Breguet unveiled the Classique 7155 Year of the Goat Edition."), "", "a model number");
  assert.equal(findFigure("The case is 18K Breguet gold."), "", "a karat grade");
  for (const item of STORIES) {
    const stat = heuristicPackage(item, heuristicSummary(item, dgtl), dgtl).assets.find((a) => a.asset_type === "stat_card");
    if (stat) {
      assert.ok(item.raw_text.includes(stat.stat), `${stat.stat} is in the source`);
      assert.ok(item.raw_text.includes(stat.hook), "its line is a sentence of the source");
    }
  }
  const noFigure = heuristicPackage(STORIES[4], heuristicSummary(STORIES[4], dgtl), dgtl);
  assert.ok(!noFigure.assets.some((a) => a.asset_type === "stat_card"), "no figure, no stat card");
  // From a live pull: a sentence that names its own source stands alone.
  const named = { title: "TikTok's 2027 forecast", raw_text: "TikTok released its yearly trend report this week. According to TikTok Next, 68% of the app’s users want brands to connect more deeply with consumers by diving into comment sections.", source_name: "Marketing Brew", category_tags: ["social_platforms"] };
  assert.equal(heuristicPackage(named, heuristicSummary(named, dgtl), dgtl).assets.find((a) => a.asset_type === "stat_card")?.stat, "68%");
});

test("a heuristic package never wears the desk's opinion: no Take franchise, no Take or Question layout", () => {
  // Brand-campaign and internet-culture categories are the DGTL Take's lane.
  const item = STORIES[4];
  const pkg = heuristicPackage(item, heuristicSummary(item, dgtl), dgtl);
  assert.notEqual(pkg.franchise_key, "dgtl_take");
  assert.equal(pkg.assets.find((a) => a.asset_type === "post").format, "Signal");
});

test("a paraphrase card carries whole sentences, never one cut mid-thought", () => {
  for (const item of STORIES.filter((s) => !findQuote(s.raw_text))) {
    const card = heuristicPackage(item, heuristicSummary(item, dgtl), dgtl).assets.find((a) => a.asset_type === "quote_card");
    assert.equal(card.quote_kind, "paraphrase");
    assert.match(card.quote, /[.!?]$/, card.quote);
    assert.ok(item.raw_text.includes(card.quote), "lifted whole from the source");
  }
});

test("captions and CTAs vary: no two assets of a package close the same way, and packages differ", () => {
  const ctas = new Set();
  for (const item of STORIES) {
    const pkg = heuristicPackage(item, heuristicSummary(item, dgtl), dgtl);
    const closers = pkg.assets.map((a) => a.captions.instagram.split("\n\n").slice(-2, -1)[0]);
    assert.equal(new Set(closers).size, closers.length, `closers repeat in ${item.title}`);
    const carousel = pkg.assets.find((a) => a.asset_type === "carousel");
    if (carousel) ctas.add(carousel.cta);
  }
  assert.ok(ctas.size >= 2, "carousel CTAs are not one line on every package");

  // Each desk signs off in its own voice: DMTV never inherits DGTL's B2B lines.
  const dgtlLines = new Set([...Object.values(dgtl.ctaLines), ...Object.values(dgtl.captionClosers)].flat());
  for (const item of STORIES) {
    const pkg = heuristicPackage(item, heuristicSummary(item, dmtv), dmtv);
    for (const asset of pkg.assets) {
      assert.ok(!dgtlLines.has(asset.cta), `DMTV CTA "${asset.cta}"`);
      assert.ok(!dgtlLines.has(asset.captions.instagram.split("\n\n").slice(-2, -1)[0]), "DMTV closer");
    }
  }

  // A desk that sets none of these gets neutral lines and the three assets
  // every pack can draw: nothing of DGTL's is assumed.
  const bare = cultureSettingsForTenant({ id: "new-desk", slug: "new-desk", brand: { name: "New Desk" }, culture: { enabled: true } });
  assert.deepEqual(bare.assetTypes, ["post", "quote_card", "carousel"]);
  for (const line of [...Object.values(bare.ctaLines), ...Object.values(bare.captionClosers)].flat()) {
    assert.ok(!dgtlLines.has(line), `default line "${line}" is DGTL's`);
  }
  assert.deepEqual(dgtl.assetTypes, ["post", "quote_card", "carousel", "stat_card", "brief"], "the DGTL desk opts in to all five");
});

test("the flyer pack marks a quote slide as a quotation, with its source", () => {
  const quoteSlide = FIELDS.slides.find((sl) => sl.kind === "quote");
  const svgs = PACKS.flyer_square.render("core_carousel", dmtv.brand, FIELDS).join("\n");
  assert.ok(svgs.includes(`“${quoteSlide.heading.split(" ").slice(0, 3).join(" ")}`), "opening mark on the quote");
  assert.ok(svgs.includes(`— ${quoteSlide.body}`), "source credited under it");
});

test("an excerpt-only story with its figure in the headline still gets a stat card", () => {
  const item = { title: "Creators drive $1B in sales on TikTok Shop during Black Friday campaign", raw_text: "Multiple new brands and retailers have flocked to the app this year.", source_name: "Marketing Dive", category_tags: ["creator_economy"] };
  const stat = heuristicPackage(item, heuristicSummary(item, dgtl), dgtl).assets.find((a) => a.asset_type === "stat_card");
  assert.equal(stat?.stat, "$1B");
  assert.match(stat.hook, /^Creators drive \$1B in sales/);
  const noFigure = { title: "SpaceX is building a 64-foot wall around its data center", raw_text: "The data centers have been the target of lawsuits.", source_name: "TechCrunch", category_tags: ["ai_tech"] };
  assert.ok(!heuristicPackage(noFigure, heuristicSummary(noFigure, dgtl), dgtl).assets.some((a) => a.asset_type === "stat_card"), "a measurement is not a stat");
});

test("the Take keeps its read under a long hook, and the Brief prints every point whole", () => {
  const long = "Usage rights are the new rate card, and most creators are still underpricing them badly";
  const [take] = PACKS.dgtl_editorial.render("dgtl_take", dgtl.brand, { ...FIELDS, headline: long, body: "Price the licence separately from the post and put an end date on it." });
  assert.match(take, />Price the licence/, "the read is drawn");
  const [brief] = PACKS.dgtl_editorial.render("dgtl_brief", dgtl.brand, FIELDS);
  for (const point of FIELDS.points) assert.ok(brief.includes(point.split(" ")[0]), point);
  assert.doesNotMatch(brief, /…/, "no point is cut short");
  // Ghost numbers count beats only: 01 and 02 here, around a stat and a quote.
  const slides = PACKS.dgtl_editorial.render("dgtl_carousel", dgtl.brand, FIELDS);
  const ghosts = slides.map((svg) => /stroke-width="2">(\d\d)</.exec(svg)?.[1] || "");
  assert.deepEqual(ghosts, ["", "01", "", "", "02", ""]);
});

test("a heuristic package renders end to end from a stored-asset shape", () => {
  const item = { title: "YouTube expands creator monetization", raw_text: "YouTube launched brand deal tools for creators. Sponsorship campaigns get easier.", source_name: "Creator Desk", category_tags: ["creator_economy"], published_at: "2026-12-10T10:00:00Z" };
  const pkg = heuristicPackage(item, heuristicSummary(item, dgtl), dgtl);
  for (const asset of pkg.assets) {
    // Captions are public copy: the source's words and the hook, never a desk note or a placeholder.
    for (const [platform, caption] of Object.entries(asset.captions)) {
      assert.doesNotMatch(caption, /Read the original|before packaging|One line that carries|DGTL Group's audience/, `${asset.asset_type} ${platform}`);
      assert.doesNotMatch(caption, /\n\n\n|\.\./, `${asset.asset_type} ${platform} is tidy`);
    }
    assert.match(asset.captions.instagram, /YouTube launched brand deal tools/, `${asset.asset_type} carries the source's lead`);
    const stored = { assetType: asset.asset_type, templateKey: templateKeyFor(dgtl, asset.asset_type, asset.format), payload: { ...asset, franchise_name: "Creator Watch" }, createdAt: "2026-12-11T00:00:00Z" };
    const rendered = renderAsset(stored, { settings: dgtl, item });
    assert.ok(rendered.slides.length >= 1);
    assert.match(rendered.slides[0], /CREATOR WATCH/);
    // Single graphics are dated from the story; a carousel numbers its slides instead.
    assert.match(rendered.slides[0], asset.asset_type === "carousel" ? />1\/\d</ : /10 DEC 2026/);
  }
});

test("RSS 2.0, Atom and RDF all parse into the same draft shape", () => {
  const rss = parseFeed(`<?xml version="1.0"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>Feed</title>
    <item><title>Hello &amp; world</title><link>https://example.com/a?utm_source=x</link><description><![CDATA[<p>Body <b>text</b></p>]]></description><pubDate>Thu, 10 Dec 2026 10:00:00 GMT</pubDate><media:content url="https://example.com/i.jpg" medium="image"/></item>
    <item><title>Enclosure</title><link>https://example.com/b</link><enclosure url="https://example.com/e.jpg" type="image/jpeg"/></item>
    <item><title>Inline image</title><link>https://example.com/c</link><description><![CDATA[<img src="https://example.com/in.png"> text]]></description></item>
  </channel></rss>`, { limit: 10 });
  assert.equal(rss.length, 3);
  assert.equal(rss[0].title, "Hello & world");
  assert.equal(rss[0].raw_text, "Body text");
  assert.equal(rss[0].published_at, "2026-12-10T10:00:00.000Z");
  assert.equal(rss[0].thumbnail_url, "https://example.com/i.jpg");
  assert.equal(rss[0].author_or_channel, "Feed");
  assert.equal(rss[1].thumbnail_url, "https://example.com/e.jpg");
  assert.equal(rss[2].thumbnail_url, "https://example.com/in.png");

  const atom = parseFeed(`<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>A</title>
    <entry><title type="html">Atom &lt;i&gt;one&lt;/i&gt;</title><link rel="alternate" href="https://example.com/a1"/><link rel="enclosure" href="https://example.com/x.mp3"/><updated>2026-12-10T10:00:00Z</updated><summary>Sum</summary><author><name>Ann</name></author></entry>
  </feed>`);
  assert.equal(atom[0].title, "Atom one");
  assert.equal(atom[0].original_url, "https://example.com/a1");
  assert.equal(atom[0].author_or_channel, "Ann");

  const rdf = parseFeed(`<?xml version="1.0"?><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/"><channel><title>R</title></channel>
    <item><title>RDF item</title><link>https://example.com/r1</link><description>D</description></item></rdf:RDF>`);
  assert.equal(rdf[0].title, "RDF item");
  assert.equal(rdf[0].original_url, "https://example.com/r1");

  assert.throws(() => parseFeed("<html>not a feed</html>"), /Not an RSS or Atom feed/);
  assert.equal(parseFeed(`<rss><channel>${"<item><title>x</title><link>https://e.com/1</link></item>".repeat(30)}</channel></rss>`, { limit: 5 }).length, 5);
});

test("feeds are fetched through the SSRF guard", async () => {
  const fetchImpl = async () => new Response(`<rss><channel><item><title>T</title><link>https://example.com/t</link></item></channel></rss>`, { status: 200 });
  const drafts = await fetchFeed({ url: "https://feeds.example.com/rss", name: "Feed" }, { fetchImpl, lookup: async () => [{ address: "93.184.216.34", family: 4 }] });
  assert.equal(drafts.length, 1);
  await assert.rejects(fetchFeed({ url: "https://feeds.example.com/rss" }, { fetchImpl, lookup: async () => [{ address: "127.0.0.1", family: 4 }] }), { name: "SsrfBlockedError" });
  await assert.rejects(fetchFeed({ url: "http://169.254.169.254/latest/meta-data" }, { fetchImpl }), { name: "SsrfBlockedError" });
});

test("URLs are canonicalized so the same story is caught twice", () => {
  assert.equal(
    canonicalizeUrl("https://WWW.Example.com/story/?utm_source=x&b=2&fbclid=y&a=1#top"),
    canonicalizeUrl("https://www.example.com/story?a=1&b=2")
  );
  assert.equal(contentHash({ title: "A", canonical_url: "u", raw_excerpt: "e" }), contentHash({ title: "A", canonical_url: "u", raw_excerpt: "e" }));
  assert.equal(stripHtml("<p>One&nbsp;<b>two</b></p>"), "One two");
  assert.equal(leadSentences("First sentence here. Second one is longer and goes on. Third.", 40), "First sentence here.");
});

test("publisher boilerplate is trimmed from excerpts (seen on the live feeds)", () => {
  assert.equal(trimBoilerplate("He said it should be the way. Continue reading this article on digiday.com . Sign up for Digiday"), "He said it should be the way.");
  assert.equal(trimBoilerplate("See the photos above. Read more at Hypebeast"), "See the photos above.");
  assert.equal(trimBoilerplate("Shared by Trapstar London (@trapstarlondon) Click here to view full gallery at Hypebeast"), "Shared by Trapstar London (@trapstarlondon)");
  assert.equal(trimBoilerplate("It named a new head of marketing. Source"), "It named a new head of marketing.");
  assert.equal(trimBoilerplate("You can sign […]"), "You can sign…");
  assert.equal(trimBoilerplate("Big launch. The post Big launch appeared first on Some Blog."), "Big launch.");
  const keep = "What would you like to read more of in this newsletter?";
  assert.equal(trimBoilerplate(keep), keep, "lower-case prose is left alone");
  const [draft] = parseFeed(`<rss><channel><item><title>T</title><link>https://e.com/1</link><description>Real text here. Continue reading this article on e.com</description></item></channel></rss>`);
  assert.equal(draft.raw_text, "Real text here.");
});

test("a page title loses its site-name suffix; an editor's own headline always wins", async () => {
  assert.equal(stripSiteSuffix("TikTok revealed the songs of 2026 - Tubefilter", { url: "https://www.tubefilter.com/x" }), "TikTok revealed the songs of 2026");
  assert.equal(stripSiteSuffix("Story | The Verge", { site: "The Verge", url: "https://www.theverge.com/x" }), "Story");
  assert.equal(stripSiteSuffix("Jay-Z - The Interview", { site: "Pitchfork", url: "https://pitchfork.com/x" }), "Jay-Z - The Interview", "a dash that is part of the headline stays");
  const fetchImpl = async () => new Response(`<html><head><meta property="og:title" content="Page Title | Example News"><meta property="og:site_name" content="Example News"></head></html>`, { status: 200 });
  const lookup = async () => [{ address: "93.184.216.34", family: 4 }];
  assert.equal((await fetchManual({ url: "https://news.example.com/a" }, { fetchImpl, lookup })).title, "Page Title");
  assert.equal((await fetchManual({ url: "https://news.example.com/a", title: "My headline" }, { fetchImpl, lookup })).title, "My headline");
});

test("only a sentence someone said becomes a direct quote card, never a quoted fragment", () => {
  assert.equal(findQuote("TikTok will release a “new in-app year-end experience” this month."), "", "a quoted phrase is not a quote");
  assert.equal(findQuote('It is a "new in-app year-end experience", then "We are prioritizing original content," she said.'), "We are prioritizing original content");
});

test("what live feeds carry: newsletter housekeeping stays off, and a comma never splits a heading", () => {
  // Shaped like a newsletter item from a real pull (2026-12-11).
  const item = {
    title: "The weekly briefing",
    raw_text: "Team Desk is meeting in person today to plan out our coverage. What would you like to read more of in this newsletter? Any stories you think we should be covering? Jim Ruane, svp of marketing at the brand, thinks the appetite for live events never went away. The brand threw a party in Grand Rapids last night for 2,000 fans. What do you do? Even more so when in Miami. Watch the video below to find out what it is. Visit Desk Weekly for more great stories.",
    source_name: "Desk Weekly",
    category_tags: ["brand_campaigns"]
  };
  const pkg = heuristicPackage(item, heuristicSummary(item, dgtl), dgtl);
  const printed = pkg.assets.flatMap((a) => [a.hook, a.quote, a.stat, ...a.points, ...a.slides.flatMap((sl) => [sl.heading, sl.body])]).filter(Boolean);
  for (const text of printed) assert.doesNotMatch(text, /newsletter|our coverage|we should be covering|video below|more great stories/i, text);
  const carousel = pkg.assets.find((a) => a.asset_type === "carousel");
  assert.ok(carousel.slides.every((sl) => sl.heading !== "Jim Ruane, svp of marketing at the brand"), "no heading cut at an appositive comma");
  const brief = pkg.assets.find((a) => a.asset_type === "brief");
  if (brief) for (const point of brief.points) assert.doesNotMatch(point, /\?$|^Even\b/, "points are statements that stand alone");
  assert.equal(pkg.assets.find((a) => a.asset_type === "stat_card").stat, "2,000");
});

test("what live feature articles carry: fragments, first person and link gaps never start a slide or a point", () => {
  // Sentences seen on a live pull (2026-12-11), with the gaps stripped links leave.
  const item = {
    title: "Artists open their process to fans in Miami",
    raw_text: "Doing something “for the gram” has come to be a kind of proverbial shorthand. Even more so when in Miami . The gallery invited a dozen artists to show their sketches next to the finished work. Imagine you’re a beauty creator in Toronto. Favourite (or least favourite) segments? I got the chance to experience the show firsthand. And from those sessions, I felt like I got an answer. The show runs through the end of the month at the brand’s studio space.",
    source_name: "Hypebeast",
    category_tags: ["design_creative"]
  };
  const pkg = heuristicPackage(item, heuristicSummary(item, dgtl), dgtl);
  const carousel = pkg.assets.find((a) => a.asset_type === "carousel");
  assert.ok(carousel, "the story still has a carousel");
  for (const slide of carousel.slides) {
    assert.doesNotMatch(slide.heading || slide.body, /^(Even|Imagine|And|Favourite|I )/, `"${slide.heading || slide.body}" leans on what came before`);
    assert.doesNotMatch(`${slide.heading} ${slide.body}`, /\bI\b|\byou’re\b/, "no narrator's voice on a slide");
  }
  // A fragment joins the sentence it leans on instead of being dropped mid-thought.
  assert.equal(carousel.slides[0].body, "Doing something “for the gram” has come to be a kind of proverbial shorthand. Even more so when in Miami.");
  const printed = pkg.assets.flatMap((a) => [a.hook, a.quote, ...a.points, ...a.slides.flatMap((sl) => [sl.heading, sl.body])]).filter(Boolean);
  for (const text of printed) assert.doesNotMatch(text, /\s[.,;:!?]/, `no gap before punctuation in "${text}"`);
  const brief = pkg.assets.find((a) => a.asset_type === "brief");
  if (brief) for (const point of brief.points) assert.doesNotMatch(point, /\bI\b|^(Even|Imagine|And)\b/, point);
});

test("what live news articles carry: section labels, asides, shop blocks and teasers never print", () => {
  // Sentences seen on a live pull (2026-12-11).
  const item = {
    title: "Edgecom raises a Series A",
    raw_text: [
      "Summary Edgecom raises a Series A.Funding goes to its platform.Expands south of the border.",
      "Energy platform Edgecom has raised a Series A round to build out its flagship product.",
      "The news: Toronto-based Edgecom announced the raise Thursday, with a venture fund leading the round.",
      "Investors, however, want to see the platform scale before the next round.",
      "Sadly, like most hardware plays, they are now more expensive to run.",
      "Number one, that hasn’t changed.",
      "“A lot of the capacity the grid needs already sits inside factories, warehouses, and office towers.",
      "That’s where we come in,” the CEO said.",
      "The following interview has been edited for clarity and length.",
      "Final thought: Data centres have proven to be a boon for the company.",
      "Samsung microSD Express Card Where to Buy: $59.99 at Amazon.",
      "Swipe above for a closer look at the key looks shown during the show."
    ].join(" "),
    source_name: "BetaKit",
    category_tags: ["startups_growth"]
  };
  const pkg = heuristicPackage(item, heuristicSummary(item, dgtl), dgtl);
  const printed = pkg.assets.flatMap((a) => [a.quote, ...a.points, ...a.slides.flatMap((sl) => [sl.heading, sl.body])]).filter(Boolean);
  assert.ok(printed.length > 3, "the story still prints");
  for (const text of printed) {
    assert.doesNotMatch(text, /^(Summary|The news|Final thought)\b|SS27\.|Funding goes to|Where to Buy|Swipe|edited for clarity/, `"${text}" is a label or housekeeping`);
    assert.doesNotMatch(text, /^(Investors, however|Sadly, like|Number one, that)/, `"${text}" leans on what came before`);
    assert.doesNotMatch(text, /^“A lot of the capacity/, `"${text}" opens a quote it never closes`);
  }
  // The label is dropped; the sentence it introduced stays.
  assert.ok(printed.some((text) => text.startsWith("Toronto-based Edgecom announced the raise Thursday")));

  // A round-up's teaser is no line to send: no quote card at all.
  const roundUp = { title: "The week's round-up", raw_text: "The biggest headlines from the past few days...", source_name: "Music Desk", category_tags: ["music_business"] };
  assert.ok(!heuristicPackage(roundUp, heuristicSummary(roundUp, dgtl), dgtl).assets.some((a) => a.asset_type === "quote_card"));
});
