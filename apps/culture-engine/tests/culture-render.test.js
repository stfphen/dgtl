// Culture Engine: graphics and ingestion without a database.
// Fonts (vendored Manrope only), every template to SVG and PNG, gold rationing
// on the DGTL pack, logo embedding, and RSS / Atom / RDF parsing.

import assert from "node:assert/strict";
import test from "node:test";
import { Resvg } from "@resvg/resvg-js";
import { cultureFontFiles, fitText, fontFilesFor, measureText, renderableText, resolveFamily, vendoredFamilies, wrapText } from "../lib/fonts.js";
import { PACKS, brandFamilies, fieldsFor, listTemplates, renderAsset, svgToPng, templateKeyFor } from "../lib/render.js";
import { cultureSettingsForTenant } from "../lib/settings.js";
import { canonicalizeUrl, contentHash, leadSentences, stripHtml, trimBoilerplate } from "../lib/normalize.js";
import { parseFeed, fetchFeed, fetchManual, stripSiteSuffix } from "../lib/sources.js";
import { findQuote } from "../lib/package.js";
import { heuristicPackage } from "../lib/package.js";
import { heuristicSummary } from "../lib/analyze.js";
import { loadLogo } from "../lib/templates/common.js";
import { dgtlGroupProfile as dgtlGroupTenant } from "../profiles/dgtl-group.js";
import { dmtvProfile as dmtvTenant } from "../profiles/dmtv.js";
import { henleyPartnersProfile as henleyTenant } from "../profiles/henley-partners.js";

const dgtl = cultureSettingsForTenant(dgtlGroupTenant);
const dmtv = cultureSettingsForTenant(dmtvTenant);
const henley = cultureSettingsForTenant(henleyTenant);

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
    { heading: "What happened", body: "Instagram changed how Reels reach non-followers." },
    { heading: "The detail", body: "Original content is prioritised over reposts." },
    { heading: "Who it affects", body: "Creators and brand teams." }
  ],
  cta: "Save this for your next campaign"
};

const pngSize = (png) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

test("only the vendored fonts are loaded, and weights measure differently", () => {
  const files = cultureFontFiles();
  assert.deepEqual(vendoredFamilies(), ["EB Garamond", "Manrope", "Roboto"]);
  assert.equal(files.length, 10);
  assert.equal(files.filter((f) => /\/manrope\/Manrope_\d00\w+\.ttf$/.test(f)).length, 5, "Manrope stays the default, all five weights");
  assert.ok(files.every((f) => /\/assets\/fonts\/[a-z-]+\/[A-Za-z]+_\d00\w+\.ttf$/.test(f)), "every file is a vendored static TTF");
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
  assert.deepEqual(fields.slides[0], { heading: "Launch", body: "Go" });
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
  assert.deepEqual(listTemplates(dgtl).map((t) => t.key), ["dgtl_signal", "dgtl_take", "dgtl_quote", "dgtl_carousel"]);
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
    ["dgtl_carousel", "direct", [1, 0, 0, 0, 1]]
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
  assert.equal(templateKeyFor(dgtl, "carousel", "Signal"), "dgtl_carousel");
});

test("a desk's own families are measured and drawn: a serif stack is not Manrope", () => {
  assert.equal(resolveFamily("EB Garamond, Garamond, Georgia, serif"), "EB Garamond");
  assert.equal(resolveFamily("'Roboto', Arial"), "Roboto");
  assert.equal(resolveFamily("Helvetica Neue, Helvetica, Arial"), "Manrope", "a stack with nothing vendored falls back to the default");
  const serif = measureText("Global access for global careers.", { size: 132, weight: 500, family: "EB Garamond" });
  const sans = measureText("Global access for global careers.", { size: 132, weight: 500 });
  assert.ok(serif < sans * 0.92, `Garamond (${serif.toFixed(0)}) sets narrower than Manrope (${sans.toFixed(0)})`);
  const italic = measureText("careers.", { size: 132, weight: 400, family: "EB Garamond", italic: true });
  const upright = measureText("careers.", { size: 132, weight: 500, family: "EB Garamond" });
  assert.ok(italic < upright, "the italic accent never needs more room than the upright it was measured as");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="5000" height="200"><text x="0" y="150" font-family="EB Garamond" font-size="132" font-weight="500">Global access for global careers.</text></svg>`;
  const box = new Resvg(svg, { font: { fontFiles: cultureFontFiles(), loadSystemFonts: false, defaultFontFamily: "Manrope" } }).getBBox();
  assert.ok(serif >= box.width - 2 && serif < box.width * 1.1, `measured ${serif.toFixed(0)} vs drawn ${box.width.toFixed(0)}: Garamond metrics, not Manrope's`);
});

test("text is cleaned against the desk's own families, so one glyph never pulls a run into another font", () => {
  assert.equal(renderableText("Naira ₦ falls", brandFamilies(dgtl.brand)), "Naira falls", "Manrope has no ₦, so a DGTL headline drops it");
  assert.equal(renderableText("Naira ₦ falls", brandFamilies(henley.brand)), "Naira ₦ falls", "EB Garamond and Roboto both draw it");
  assert.equal(renderableText("A ⅓ share", brandFamilies(henley.brand)), "A share", "Roboto lacks ⅓: kept, it would turn a Roboto line into Garamond");
  assert.equal(fieldsFor({ payload: { hook: "Naira ₦ falls" } }, { families: brandFamilies(dgtl.brand) }).headline, "Naira falls");
  const dgtlAsset = { assetType: "post", payload: { hook: "Naira ₦ falls", format: "Signal" } };
  assert.doesNotMatch(renderAsset(dgtlAsset, { settings: dgtl }).slides[0], /₦/, "renderAsset cleans with the desk's families");
  assert.ok(fontFilesFor(brandFamilies(dgtl.brand)).every((f) => f.includes("/manrope/")), "a DGTL render loads only Manrope");
  assert.equal(fontFilesFor(brandFamilies(henley.brand)).length, 10, "Henley loads its two families plus the default");
});

test("every atlas template renders to 1080x1350 in the desk's own colours and families", () => {
  assert.equal(henley.templatePack, "atlas_editorial");
  assert.deepEqual(listTemplates(henley).map((t) => t.key), ["atlas_statement", "atlas_brief", "atlas_question", "atlas_carousel"]);
  for (const { key } of listTemplates(henley)) {
    const slides = PACKS.atlas_editorial.render(key, henley.brand, FIELDS);
    assert.equal(slides.length, key === "atlas_carousel" ? FIELDS.slides.length + 2 : 1);
    for (const svg of slides) {
      assert.deepEqual(pngSize(svgToPng(svg, { width: 1080 })), { width: 1080, height: 1350 }, key);
      assert.match(svg, /CONCEPT BY OCTION/, "the concept tag is on every slide");
      assert.doesNotMatch(svg, /#F0CF50|#E8C24A/i, "never another desk's accent");
      assert.doesNotMatch(svg, /font-family="Manrope/, "the desk's families, not the default");
      assert.doesNotMatch(svg, /→/, "arrows are drawn, never typeset in a font that may lack them");
    }
  }
  assert.equal(templateKeyFor(henley, "post", "Statement"), "atlas_statement");
  assert.equal(templateKeyFor(henley, "post", "Advisory Note"), "atlas_brief");
  assert.equal(templateKeyFor(henley, "quote_card", "Statement"), "atlas_question");
});

test("atlas spends one accent per graphic: the italic last word, or a verified quote's mark", () => {
  const accentItalics = (svg) => (svg.match(/font-style="italic"/g) || []).length;
  const [statement] = PACKS.atlas_editorial.render("atlas_statement", henley.brand, FIELDS);
  assert.equal(accentItalics(statement), 1);
  assert.match(statement, new RegExp(`font-style="italic" font-weight="400" fill="${henley.brand.colors.accent}">non-followers</tspan>`));
  const [brief] = PACKS.atlas_editorial.render("atlas_brief", henley.brand, FIELDS);
  assert.match(brief, new RegExp(`fill="${henley.brand.colors.paper}"`), "the brief sits on paper");
  assert.match(brief, new RegExp(`font-style="italic" font-weight="400" fill="${henley.brand.colors.inkAccent}"`), "on paper the accent is the ink accent");
  const [direct] = PACKS.atlas_editorial.render("atlas_question", henley.brand, FIELDS);
  assert.equal(accentItalics(direct), 0, "a direct quote spends its accent on the mark");
  assert.match(direct, new RegExp(`fill="${henley.brand.colors.accent}">“`));
  const [paraphrase] = PACKS.atlas_editorial.render("atlas_question", henley.brand, { ...FIELDS, quoteKind: "paraphrase", attribution: "Social Media Today" });
  assert.match(paraphrase, /PARAPHRASING SOCIAL MEDIA TODAY/);
  assert.doesNotMatch(paraphrase, /“<\/text>/);
  const carousel = PACKS.atlas_editorial.render("atlas_carousel", henley.brand, FIELDS);
  assert.deepEqual(carousel.map(accentItalics), [1, 0, 0, 0, 1], "cover and close carry the accent; value slides do not");
  assert.match(carousel.at(-1), /Make an enquiry<\/text><path d="M/, "the close has the desk's button, its arrow drawn");
  assert.equal((statement.match(/<ellipse /g) || []).length, 7, "the globe device is drawn");
  const plain = PACKS.atlas_editorial.render("atlas_statement", { ...henley.brand, watermark: "none", tag: "" }, FIELDS)[0];
  assert.doesNotMatch(plain, /<ellipse |CONCEPT BY/, "device and tag are the desk's choice, not the pack's");
});

test("a long line shrinks to fit: nothing in an atlas graphic runs into the footer", () => {
  const long = "TikTok has become a go-to destination for women's sports, where athletes are growing communities, connecting with fans and inspiring the next generation of players everywhere";
  const cases = [
    ["atlas_question", { ...FIELDS, quote: long, quoteKind: "direct", attribution: "via Tubefilter", source: "Tubefilter" }],
    ["atlas_statement", { ...FIELDS, headline: long }],
    ["atlas_brief", { ...FIELDS, headline: long, body: long }],
    ["atlas_carousel", { ...FIELDS, coverHook: long, cta: long }]
  ];
  for (const [key, fields] of cases) {
    for (const svg of PACKS.atlas_editorial.render(key, henley.brand, fields)) {
      const footRule = Number(/<rect x="96" y="(\d+)" width="888" height="2"/.exec(svg)[1]);
      const body = svg.slice(0, svg.indexOf(`<rect x="96" y="${footRule}"`));
      const baselines = [...body.matchAll(/<(?:tspan|text) x="\d+" y="([\d.]+)"/g)].map((m) => Number(m[1]));
      assert.ok(Math.max(...baselines) < footRule - 30, `${key}: lowest baseline ${Math.max(...baselines)} clears the footer rule at ${footRule}`);
    }
  }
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
