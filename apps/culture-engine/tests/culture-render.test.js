// Culture Engine: graphics and ingestion without a database.
// Fonts (vendored families only, Manrope the fallback), every template to SVG
// and PNG, accent rationing on the DGTL and slash-bar packs, logo embedding,
// and RSS / Atom / RDF parsing.

import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { cultureFontFiles, familyAvailable, fitText, measureText, renderableText, resolveFamily, svgFamily, wrapText } from "../lib/fonts.js";
import { PACKS, fieldsFor, listTemplates, renderAsset, svgToPng, templateKeyFor } from "../lib/render.js";
import { cultureSettingsForTenant } from "../lib/settings.js";
import { canonicalizeUrl, contentHash, leadSentences, stripHtml, trimBoilerplate } from "../lib/normalize.js";
import { parseFeed, fetchFeed, fetchManual, stripSiteSuffix } from "../lib/sources.js";
import { findQuote } from "../lib/package.js";
import { heuristicPackage, withCompliance } from "../lib/package.js";
import { heuristicSummary } from "../lib/analyze.js";
import { loadLogo } from "../lib/templates/common.js";
import { dgtlGroupProfile as dgtlGroupTenant } from "../profiles/dgtl-group.js";
import { dmtvProfile as dmtvTenant } from "../profiles/dmtv.js";
import { yangProfile } from "../profiles/yang.js";

const dgtl = cultureSettingsForTenant(dgtlGroupTenant);
const dmtv = cultureSettingsForTenant(dmtvTenant);
const yang = cultureSettingsForTenant(yangProfile);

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

test("only vendored fonts are loaded, Manrope first, and weights measure differently", () => {
  const files = cultureFontFiles();
  assert.ok(files.slice(0, 5).every((f) => /manrope\/Manrope_\d00\w+\.ttf$/.test(f)), "the fallback family leads");
  assert.ok(files.every((f) => f.includes(`${path.sep}assets${path.sep}fonts${path.sep}`)), "nothing outside assets/fonts");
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

test("a family stack resolves to its first vendored face, else Manrope", () => {
  assert.equal(resolveFamily("JetBrains Mono, monospace"), "JetBrains Mono");
  assert.equal(resolveFamily("Not A Vendored Face, Impact"), "Manrope", "never a system font");
  assert.equal(familyAvailable("JetBrains Mono"), true);
  assert.equal(familyAvailable("Not A Vendored Face"), false);
  assert.equal(svgFamily("JetBrains Mono"), "'JetBrains Mono', Manrope", "the fallback is always last");
  assert.equal(svgFamily("Manrope"), "Manrope");
  const mono = measureText("09:30 ET", { size: 40, weight: 700, family: "JetBrains Mono" });
  const sans = measureText("09:30 ET", { size: 40, weight: 700 });
  assert.ok(Math.abs(mono - sans) > 5, "the mono is measured with its own advances");
  // The mono draws in its own face: its measured width matches what resvg lays out.
  const files = cultureFontFiles();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="100"><text x="0" y="60" font-family="${svgFamily("JetBrains Mono")}" font-size="40" font-weight="700">09:30 ET</text></svg>`;
  const box = new Resvg(svg, { font: { fontFiles: files, loadSystemFonts: false, defaultFontFamily: "Manrope" } }).getBBox();
  assert.ok(Math.abs(box.width - mono) < 30, `measured ${mono.toFixed(0)} vs drawn ${box.width.toFixed(0)}`);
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

test("every slash-bar template renders to a valid 1080x1350 PNG in the desk's palette", () => {
  assert.deepEqual(listTemplates(yang).map((t) => t.key), ["slash_news", "slash_take", "slash_quote", "slash_carousel"]);
  const fields = { ...FIELDS, disclaimer: "Not financial advice. Trading involves risk of loss." };
  for (const { key } of listTemplates(yang)) {
    const slides = PACKS.slash_bar.render(key, yang.brand, fields);
    assert.equal(slides.length, key === "slash_carousel" ? FIELDS.slides.length + 2 : 1);
    for (const svg of slides) {
      assert.match(svg, /^<svg[^>]+width="1080" height="1350"/);
      assert.deepEqual(pngSize(svgToPng(svg, { width: 1080 })), { width: 1080, height: 1350 }, key);
      assert.doesNotMatch(svg, /Gradient|filter=|rx=|stdDeviation/, `${key}: no gradients, glows or rounded corners`);
      assert.doesNotMatch(svg, /#F0CF50|#E8C24A/i, `${key}: no other desk's accent`);
      assert.match(svg, /font-size="22"[^>]*>Not financial advice\. Trading involves risk of loss\.</, `${key}: the disclaimer on every slide, 22px`);
    }
  }
  assert.equal(templateKeyFor(yang, "post", "Market Take"), "slash_take");
  assert.equal(templateKeyFor(yang, "post", "News"), "slash_news");
  assert.equal(templateKeyFor(yang, "quote_card", "News"), "slash_quote");
});

test("the slash-bar pack spends its accent once per graphic, with dark ink on it", () => {
  const { accent, onAccent } = yang.brand.colors;
  const moments = (svg) => (svg.match(new RegExp(`fill="${accent}"`, "g")) || []).length;
  const cases = [
    ["slash_news", "direct", [1]],
    ["slash_take", "direct", [1]],
    ["slash_quote", "direct", [1]],
    ["slash_quote", "paraphrase", [0]],
    ["slash_quote", "house_line", [1]],
    ["slash_carousel", "direct", [1, 1, 1, 1, 1]]
  ];
  for (const [key, quoteKind, expected] of cases) {
    const slides = PACKS.slash_bar.render(key, yang.brand, { ...FIELDS, quoteKind });
    assert.deepEqual(slides.map(moments), expected, `${key} (${quoteKind})`);
  }
  // Highlight, band, number chip and CTA chip all carry the ink, never white.
  const [news] = PACKS.slash_bar.render("slash_news", yang.brand, FIELDS);
  assert.match(news, new RegExp(`fill="${onAccent}">[A-Z]+</tspan>`));
  assert.equal(onAccent, "#0A0A0A", "the kit's black on volt");
  const slides = PACKS.slash_bar.render("slash_carousel", yang.brand, FIELDS);
  assert.match(slides.at(-1), /→ t\.me\/yangtrades/, "the handle keeps its case in the CTA chip");
  // Without the desk's display face vendored, headlines fall back to Manrope by name.
  assert.match(news, /font-family="Anton, Manrope"/);
});

test("the desk's wordmark is drawn at a usable size from its own file", () => {
  const logo = loadLogo(yang.brand.logo);
  assert.match(logo.href, /^data:image\/svg\+xml;base64,/);
  const [svg] = PACKS.slash_bar.render("slash_news", yang.brand, FIELDS);
  const width = Number(/<image[^>]+width="([\d.]+)"/.exec(svg)[1]);
  assert.ok(width >= 120, `wordmark ${width}px wide, the kit's minimum is 120`);
  assert.ok(loadLogo(yang.brand.mark), "the Y mark is a local file too");
});

test("captions carry the desk's sign-off and, on trading streams only, the disclaimer", () => {
  const item = { title: "Stocks slip at the open as traders wait on the Fed", raw_text: "The S&P 500 opened lower on Thursday. Traders are waiting on next week's rate decision.", source_name: "MarketWatch", category_tags: ["stocks"], published_at: "2026-12-10T14:00:00Z" };
  const pkg = heuristicPackage(item, heuristicSummary(item, yang), yang);
  assert.equal(pkg.franchise_key, "market_take");
  for (const asset of pkg.assets) {
    for (const [platform, caption] of Object.entries(asset.captions)) {
      assert.match(caption, /Not financial advice\. Trading involves risk of loss\./, `${asset.asset_type} ${platform}`);
      if (platform !== "story") assert.match(caption, /Every trade goes in the free Telegram/, `${asset.asset_type} ${platform}`);
    }
    assert.ok(asset.captions.x.length <= 280, `X caption is ${asset.captions.x.length} characters`);
    assert.match(asset.captions.instagram, /risk of loss\.\n\n#daytrader/, "hashtags stay last");
    assert.match(asset.captions.tiktok, /risk of loss\.\n\n#daytrader[^\n]*$/, "inline hashtags move below the tail");
  }
  const court = withCompliance({ instagram: "Rookie goes off.", story: "Rookie goes off." }, yang, "the_court");
  assert.doesNotMatch(court.instagram, /financial advice/, "the disclaimer is for trading streams");
  assert.match(court.instagram, /free Telegram/);
  assert.equal(court.story, "Rookie goes off.");
  // A model that writes the lines itself does not get them twice.
  const twice = withCompliance({ instagram: `Hook.\n\n${yang.signoff}` }, yang, "market_take");
  assert.equal(twice.instagram.split(yang.signoff).length, 2);
  // A desk with neither line is left alone.
  assert.deepEqual(withCompliance({ instagram: "Hook." }, dgtl, "the_signal"), { instagram: "Hook." });
});

test("an embedded post's markup is never lifted as a quote", () => {
  const text = `The shot fell at the buzzer. "Keyonte George game-winner pic.twitter.com/Jav50VLPjd — SportsCenter (@SportsCenter) December 11, 2026" Later, the coach said "We would come back here every single year if we could."`;
  assert.equal(findQuote(text), "We would come back here every single year if we could");
  assert.equal(findQuote(`"Read the full thread at https://example.com/a/b for more"`), "");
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
