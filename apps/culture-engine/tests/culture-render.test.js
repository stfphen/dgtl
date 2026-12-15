// Culture Engine: graphics and ingestion without a database.
// Fonts (vendored families only, Manrope the fallback), every template to SVG
// and PNG, accent rationing on the DGTL and slash-bar packs, DMTV's monotone
// brand, logo embedding, and RSS / Atom / RDF parsing.

import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { Resvg } from "@resvg/resvg-js";
import { APP_ROOT } from "../lib/paths.js";
import { capHeight, cultureFontFiles, fitText, fontFilesFor, hasFamily, measureText, renderableText, resolveFamily, vendoredFamily, wrapText } from "../lib/fonts.js";
import { PACKS, brandFamilies, fieldsFor, listTemplates, renderAsset, svgToPng, templateKeyFor } from "../lib/render.js";
import { cultureSettingsForTenant } from "../lib/settings.js";
import { canonicalizeUrl, contentHash, leadSentences, stripHtml, trimBoilerplate } from "../lib/normalize.js";
import { parseFeed, fetchFeed, fetchManual, stripSiteSuffix } from "../lib/sources.js";
import { findFigure, findQuote, heuristicPackage, isStockHeading, packageSystem, withCompliance } from "../lib/package.js";
import { heuristicSummary } from "../lib/analyze.js";
import { loadLogo } from "../lib/templates/common.js";
import { dgtlGroupProfile as dgtlGroupTenant } from "../profiles/dgtl-group.js";
import { dmtvProfile as dmtvTenant } from "../profiles/dmtv.js";
import { henleyPartnersProfile as henleyTenant } from "../profiles/henley-partners.js";
import { yangProfile } from "../profiles/yang.js";

const dgtl = cultureSettingsForTenant(dgtlGroupTenant);
const dmtv = cultureSettingsForTenant(dmtvTenant);
const henley = cultureSettingsForTenant(henleyTenant);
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

// Every colour in an SVG, as [r, g, b].
const hexColours = (svg) => [...svg.matchAll(/#([0-9a-f]{6})\b/gi)].map(([, h]) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)));

test("only vendored fonts are loaded, each family with its licence beside it, and weights measure differently", () => {
  const vendored = cultureFontFiles().filter((f) => f.startsWith(path.join(APP_ROOT, "assets", "fonts")));
  assert.deepEqual(
    vendored.map((f) => path.relative(path.join(APP_ROOT, "assets", "fonts"), f)).sort(),
    [
      "anton/Anton-Regular.ttf",
      "bricolage-grotesque/BricolageGrotesque-400.ttf",
      "bricolage-grotesque/BricolageGrotesque-700.ttf",
      "eb-garamond/EBGaramond_400Regular.ttf",
      "eb-garamond/EBGaramond_400Regular_Italic.ttf",
      "eb-garamond/EBGaramond_500Medium.ttf",
      "geist/Geist-400.ttf",
      "geist/Geist-500.ttf",
      "geist/Geist-600.ttf",
      "inter/Inter-Regular.ttf",
      "jetbrains-mono/JetBrainsMono-Regular.ttf",
      "manrope/Manrope_400Regular.ttf",
      "manrope/Manrope_500Medium.ttf",
      "manrope/Manrope_600SemiBold.ttf",
      "manrope/Manrope_700Bold.ttf",
      "manrope/Manrope_800ExtraBold.ttf",
      "roboto/Roboto_400Regular.ttf",
      "roboto/Roboto_500Medium.ttf",
      "space-grotesk/SpaceGrotesk-500.ttf",
      "space-grotesk/SpaceGrotesk-700.ttf",
      "technor/Technor-Extralight.otf",
      "technor/Technor-Light.otf"
    ]
  );
  for (const dir of new Set(vendored.map((f) => path.dirname(f)))) {
    assert.ok(readdirSync(dir).some((name) => /^(OFL\.txt|LICENSE\.md)$/.test(name)), `${path.basename(dir)} has its licence`);
  }
  const files = vendored.filter((f) => /Manrope_\d00\w+\.ttf$/.test(f));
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

test("a family stack resolves to its first loaded face, else Manrope, and the mono measures as drawn", () => {
  assert.equal(resolveFamily("JetBrains Mono, monospace"), "JetBrains Mono");
  assert.equal(resolveFamily("Not A Vendored Face, Impact"), "Manrope", "never a system font");
  assert.equal(hasFamily("Not A Vendored Face"), false);
  assert.ok(capHeight("JetBrains Mono", 700) > 0.6 && capHeight("JetBrains Mono", 700) < 0.8, "cap height read from the face");
  assert.equal(capHeight("Not A Vendored Face", 800), capHeight("Manrope", 800), "a missing face measures as Manrope");
  const mono = measureText("09:30 ET", { size: 40, weight: 700, family: "JetBrains Mono" });
  const sans = measureText("09:30 ET", { size: 40, weight: 700 });
  assert.ok(Math.abs(mono - sans) > 5, "the mono is measured with its own advances");
  // The mono draws in its own face: its measured width matches what resvg lays out.
  const files = cultureFontFiles();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="100"><text x="0" y="60" font-family="JetBrains Mono, Manrope" font-size="40" font-weight="700">09:30 ET</text></svg>`;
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
  assert.ok(pngLogo.aspect > 1.8 && pngLogo.aspect < 2, `the DM mark from dmtv-site, not a square placeholder (aspect ${pngLogo.aspect.toFixed(2)})`);
  assert.equal(loadLogo("/../package.json"), null, "no escaping the app root");
  assert.equal(loadLogo("/assets/brand/missing.svg"), null);
  const [svg] = PACKS.dgtl_editorial.render("dgtl_signal", dgtl.brand, FIELDS);
  assert.match(svg, /<image[^>]+href="data:image\/svg\+xml;base64,/);
  assert.doesNotMatch(svg, /href="https?:/);
});

// DMTV's brand before its 2026 posts: the flyer pack stays for any desk that wants it.
const flyerDesk = cultureSettingsForTenant({
  ...dmtvTenant,
  culture: { ...dmtvTenant.culture, templatePack: "flyer_square", brand: { ...dmtvTenant.culture.brand, fontHeading: "Bricolage Grotesque", fontLabel: "Space Grotesk", type: undefined, photoFinish: "mono" } }
});

test("the flyer pack renders its six layouts at 1080x1080 in a monotone brand", () => {
  for (const { key } of listTemplates(flyerDesk)) {
    for (const svg of PACKS.flyer_square.render(key, flyerDesk.brand, FIELDS)) {
      assert.deepEqual(pngSize(svgToPng(svg, { width: 1080 })), { width: 1080, height: 1080 }, key);
      // Ink and paper only: every colour is a neutral (r, g and b within 2).
      const colours = hexColours(svg);
      assert.ok(colours.length > 3, key);
      for (const [r, g, b] of colours) assert.ok(Math.max(r, g, b) - Math.min(r, g, b) <= 2, `${key}: a hue crept in (${r}, ${g}, ${b})`);
      assert.match(svg, /font-family="Bricolage Grotesque"/, `${key}: display face`);
      assert.match(svg, /font-family="Space Grotesk"/, `${key}: label face`);
      assert.match(svg, /<image href="data:image\/png;base64,[^"]+" x="54" y="\d+" width="173"/, `${key}: the DM mark, 16% wide, 5% in`);
    }
  }
  assert.equal(templateKeyFor(flyerDesk, "post", "DMTV Take"), "core_take");
  assert.equal(templateKeyFor(flyerDesk, "post", "Scene Watch"), "core_scene");
  assert.equal(templateKeyFor(dgtl, "post", "Take"), "dgtl_take");
  assert.equal(templateKeyFor(dgtl, "post", "Question"), "dgtl_question");
  assert.equal(templateKeyFor(dgtl, "carousel", "Signal"), "dgtl_carousel");
  assert.equal(templateKeyFor(dgtl, "stat_card", "Signal"), "dgtl_stat");
  assert.equal(templateKeyFor(dgtl, "brief", "Signal"), "dgtl_brief");
  assert.deepEqual(dmtv.assetTypes, ["post", "quote_card", "carousel"], "DMTV keeps its original three assets");
});

test("the DMTV poster pack: 4:5 questions in Anton on owned grounds, FAQ pages, and Follow beside the DM mark", () => {
  const poster = PACKS.grain_poster;
  assert.equal(dmtv.templatePack, "grain_poster");
  assert.deepEqual(listTemplates(dmtv).map((t) => t.key), ["poster_post", "poster_quote", "poster_carousel"]);
  const question = { ...FIELDS, headline: "Who's had the greatest album rollout of all time?", body: "" };
  for (const { key } of listTemplates(dmtv)) {
    for (const svg of poster.render(key, dmtv.brand, key === "poster_post" ? question : FIELDS)) {
      assert.deepEqual(pngSize(svgToPng(svg, { width: 1080, families: brandFamilies(dmtv.brand) })), { width: 1080, height: 1350 }, key);
      // The type stays ink and paper: colour comes only from the ground and the photo.
      for (const [r, g, b] of hexColours(svg)) assert.ok(Math.max(r, g, b) - Math.min(r, g, b) <= 2, `${key}: a hue crept into the type (${r}, ${g}, ${b})`);
      assert.doesNotMatch(svg, /href="https?:/, "nothing is fetched");
      assert.doesNotMatch(svg, /font-family="(?!Anton"|Geist")/, `${key}: only Anton and Geist`);
    }
  }

  // A question: centred Anton capitals on a textured ground, the desk's prompt and a drawn bubble under it.
  const [post] = poster.render("poster_post", dmtv.brand, question);
  assert.match(post, /<image href="data:image\/jpeg;base64,[^"]+" x="0" y="0" width="1080" height="1350"/, "a ground from assets/textures");
  assert.match(post, /font-family="Anton" font-size="\d+" font-weight="400" text-anchor="middle"><tspan[^>]*>WHO'S HAD/);
  assert.match(post, />LET US KNOW IN THE COMMENTS<\/text><g><ellipse/, "the bubble is drawn, not an emoji");
  assert.match(post, /<image href="data:image\/png;base64,[^"]+" x="64" y="64"/, "the DM mark in the corner until DMTV's wordmark arrives");
  assert.equal(poster.render("poster_post", dmtv.brand, question)[0], post, "the same graphic always gets the same ground");
  assert.equal(new Set(Array.from({ length: 30 }, (_, i) => poster.groundFor(dmtv.brand, `hook ${i}`))).size, 3, "a feed varies its grounds");
  assert.equal(poster.groundFor({ grounds: [] }, "x"), "grain", "a desk that names none gets the grain");
  // A statement takes no prompt; a desk without a prompt line draws none.
  assert.doesNotMatch(poster.render("poster_post", dmtv.brand, { ...question, headline: "Rebel announces its lineup", cta: "" })[0], /LET US KNOW/);
  assert.doesNotMatch(poster.render("poster_post", { ...dmtv.brand, prompt: "" }, { ...question, cta: "" })[0], /LET US KNOW|<ellipse/);
  // The series mark sits under the prompt when the franchise has one.
  assert.equal((poster.render("poster_post", dmtv.brand, { ...question, seriesMark: dmtv.brand.logo })[0].match(/data:image\/png/g) || []).length, 2);

  // Carousel: the question cover, one FAQ page for four short pairs, then Follow beside the DM mark over the photo.
  const photo = { href: "data:image/jpeg;base64,AAAA", credit: "" };
  const faq = [["What is it?", "A private networking night."], ["Who should come?", "Artists, managers and producers."], ["Do I need a ticket?", "Yes, RSVP only."], ["What should I bring?", "Your work."]].map(([heading, body]) => ({ kind: "beat", heading, body }));
  const slides = poster.render("poster_carousel", dmtv.brand, { ...FIELDS, coverHook: "Who's pulling up on Friday?", slides: faq, photo });
  assert.equal(slides.length, 3);
  assert.match(slides[1], />THE SIGNAL</, "the series is the page's title");
  assert.equal((slides[1].match(/>WHAT IS IT\?<|>WHO SHOULD COME\?<|>DO I NEED A TICKET\?<|>WHAT SHOULD I BRING\?</g) || []).length, 4);
  // The fixture's stat and quote are taller: two pages, two and two.
  assert.equal(poster.render("poster_carousel", dmtv.brand, FIELDS).length, 4);
  assert.match(slides[2], /font-family="Geist" font-size="132" font-weight="500"[^>]*>Follow</);
  assert.match(slides[2], /<image href="data:image\/jpeg;base64,AAAA"[^>]+preserveAspectRatio="xMidYMid slice"\/>/);
  assert.doesNotMatch(slides[2], /filter="url\(#mono\)"/, "in colour");
  assert.match(slides[2], /<image href="data:image\/png;base64,/, "the DM mark");
  // Six long pairs need more than one page and split evenly, never five and one.
  const long = Array.from({ length: 6 }, (_, i) => ({ kind: "beat", heading: `Question number ${i + 1} about the night`, body: "A long answer that runs to a second line and then a third line when it is set in capitals." }));
  const pages = poster.render("poster_carousel", dmtv.brand, { ...FIELDS, slides: long }).slice(1, -1);
  assert.ok(pages.length > 1);
  assert.deepEqual(pages.map((p) => (p.match(/QUESTION NUMBER/g) || []).length), pages.map(() => 6 / pages.length));
});

test("a question-led desk asks: the AI is told to, and the mock asks from the desk's own lines", () => {
  assert.match(packageSystem(dmtv), /hook = ONE short open question to the desk's followers/);
  assert.match(packageSystem(dmtv), /cover_hook = ONE short open question/);
  assert.doesNotMatch(packageSystem(dgtl), /ONE short open question to the desk's followers/, "a headline desk is unchanged");
  const item = { title: 'NOCTA and Nike revive the Air Max BW in "Black" for spring 2027', raw_text: 'NOCTA and Nike are bringing back the Air Max BW in a "Black" colourway. The pair lands in spring 2027 through Nike SNKRS. It follows the Hot Step 2 run, which sold out in minutes.', source_name: "Hypebeast", category_tags: ["sneakers", "streetwear"] };
  const pkg = heuristicPackage(item, heuristicSummary(item, dmtv), dmtv);
  const post = pkg.assets.find((a) => a.asset_type === "post");
  assert.ok(dmtv.questions.sneakers.includes(post.hook), `"${post.hook}" is one of the desk's sneaker questions`);
  assert.equal(post.angle, item.title, "the story rides above the question");
  assert.equal(post.format, "Question");
  assert.equal(post.target_signal, "comments");
  const carousel = pkg.assets.find((a) => a.asset_type === "carousel");
  if (carousel) assert.ok(carousel.cover_hook.endsWith("?"), carousel.cover_hook);
  const rendered = renderAsset({ assetType: "post", franchise: pkg.franchise_key, payload: post }, { settings: dmtv, item }).slides[0];
  assert.match(rendered, /LET US KNOW IN THE COMMENTS/);
  // A desk that writes headlines keeps them.
  const plain = heuristicPackage(item, heuristicSummary(item, dgtl), dgtl).assets.find((a) => a.asset_type === "post");
  assert.equal(plain.hook, item.title);
  // A franchise's own mark reaches the pack.
  const withMark = cultureSettingsForTenant({ ...dmtvTenant, culture: { ...dmtvTenant.culture, franchises: dmtvTenant.culture.franchises.map((f) => (f.key === "best_bars" ? { ...f, mark: "/assets/brand/dmtv-culture-logo.png" } : f)) } });
  const marked = renderAsset({ assetType: "post", franchise: "best_bars", payload: { hook: "Who do y'all want to see next?" } }, { settings: withMark }).slides[0];
  assert.equal((marked.match(/data:image\/png/g) || []).length, 2, "corner mark and series mark");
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

test("every pack marks a quote slide as a quotation, with its source", () => {
  const quoteSlide = FIELDS.slides.find((sl) => sl.kind === "quote");
  const opening = quoteSlide.heading.split(" ")[0].toUpperCase();
  for (const [pack, key, brand] of [["flyer_square", "core_carousel", dmtv.brand], ["atlas_editorial", "atlas_carousel", henley.brand], ["slash_bar", "slash_carousel", yang.brand], ["dgtl_editorial", "dgtl_carousel", dgtl.brand], ["gallery_wall", "gallery_carousel", dgtl.brand]]) {
    const svgs = PACKS[pack].render(key, brand, FIELDS).join("\n").toUpperCase();
    assert.ok(svgs.includes(`“${opening}`) || svgs.includes(`>“</TEXT>`), `${pack}: opening mark on the quote`);
    assert.ok(svgs.includes(`— ${quoteSlide.body}`.toUpperCase()), `${pack}: source credited under it`);
  }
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

test("a desk's own families are measured and drawn: a serif stack is not Manrope", () => {
  assert.equal(vendoredFamily("EB Garamond, Garamond, Georgia, serif"), "EB Garamond");
  assert.equal(vendoredFamily("'Roboto', Arial"), "Roboto");
  assert.equal(vendoredFamily("Helvetica Neue, Helvetica, Arial"), "Manrope", "a stack with nothing vendored falls back to the default");
  const serif = measureText("Global access for global careers.", { size: 132, weight: 500, family: "EB Garamond" });
  const sans = measureText("Global access for global careers.", { size: 132, weight: 500 });
  assert.ok(serif < sans * 0.92, `Garamond (${serif.toFixed(0)}) sets narrower than Manrope (${sans.toFixed(0)})`);
  const italic = measureText("careers.", { size: 132, weight: 400, family: "EB Garamond", italic: true });
  const upright = measureText("careers.", { size: 132, weight: 500, family: "EB Garamond" });
  assert.ok(italic < upright, "the italic accent never needs more room than the upright it was measured as");
  const romanSameWeight = measureText("careers.", { size: 132, weight: 400, family: "EB Garamond" });
  assert.notEqual(italic, romanSameWeight, "the italic cut is found by its own OS/2 flags and measured, not the roman");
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
  assert.equal(fontFilesFor(brandFamilies(dmtv.brand)).length, 9, "DMTV loads Anton and Geist plus the default");
  assert.ok(!fontFilesFor(brandFamilies(dmtv.brand)).some((f) => /garamond|roboto/i.test(f)), "no other desk's faces");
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
  assert.deepEqual(carousel.map(accentItalics), [1, 0, 0, 0, 0, 1], "cover and close carry the accent; value slides do not");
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
    ["slash_carousel", "direct", [1, 1, 1, 1, 1, 1]]
  ];
  for (const [key, quoteKind, expected] of cases) {
    const slides = PACKS.slash_bar.render(key, yang.brand, { ...FIELDS, quoteKind });
    assert.deepEqual(slides.map(moments), expected, `${key} (${quoteKind})`);
  }
  // Highlight, band, number chip and CTA chip all carry the ink, never white.
  const [news] = PACKS.slash_bar.render("slash_news", yang.brand, FIELDS);
  assert.match(news, new RegExp(`fill="${onAccent}">[A-Z-]+</tspan>`));
  assert.equal(onAccent, "#0A0A0A", "the kit's black on volt");
  const slides = PACKS.slash_bar.render("slash_carousel", yang.brand, FIELDS);
  assert.match(slides.at(-1), /→ t\.me\/yangtrades/, "the handle keeps its case in the CTA chip");
  // The pack names Manrope after the desk's face, so a face that is not vendored still draws.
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

test("DMTV's own faces are what gets drawn, and long copy stays inside the frame", () => {
  const fontFiles = cultureFontFiles();
  const raster = (svg) => new Resvg(svg, { font: { fontFiles, loadSystemFonts: false, defaultFontFamily: "Manrope" } }).render();
  const draw = (family, weight = 700) =>
    Buffer.from(raster(`<svg xmlns="http://www.w3.org/2000/svg" width="700" height="100"><text x="10" y="80" font-family="${family}" font-weight="${weight}" font-size="64">CULTURE RADAR</text></svg>`).pixels);
  const manrope = draw("Manrope");
  for (const family of [dmtv.brand.fontHeading, dmtv.brand.fontLabel, dmtv.brand.fontBody]) {
    assert.equal(vendoredFamily(family), family, `${family} is vendored`);
    assert.ok(!draw(family).equals(manrope), `${family} is drawn, not Manrope standing in for it`);
  }
  assert.ok(!draw(dmtv.brand.fontBody, 400).equals(draw(dmtv.brand.fontBody, 600)), "static cuts: the weight is honoured");

  const long = "Toronto rapper drops a surprise mixtape with a six-city tour attached and a Scarborough listening party nobody saw coming";
  const fields = { ...FIELDS, headline: long, body: `${long}. ${long}.`, coverHook: long, cta: long, quote: `${long}, and that is the whole story.`, source: `exclaim.ca/${"x".repeat(120)}`, slides: [{ heading: long, body: `${long}. ${long}. ${long}.` }] };
  // Every text drawn by the poster pack stays inside a 48px margin: the frame
  // with its text and without it differ nowhere outside it.
  const stripped = (svg) => svg.replace(/<text[\s\S]*?<\/text>/g, "");
  const outside = (x, y) => x < 48 || x >= 1032 || y < 40 || y >= 1310;
  for (const { key } of listTemplates(dmtv)) {
    for (const svg of PACKS.grain_poster.render(key, dmtv.brand, fields)) {
      const withText = raster(svg);
      const without = raster(stripped(svg)).pixels;
      const { pixels, width, height } = withText;
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          if (!outside(x, y)) continue;
          const i = (y * width + x) * 4;
          assert.ok(pixels[i] === without[i] && pixels[i + 1] === without[i + 1] && pixels[i + 2] === without[i + 2], `${key}: text is drawn at x=${x}, y=${y}, past the margin`);
        }
      }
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
  // A removed tag must not leave a space before the punctuation after it
  // (seen live in Hypebeast and Tubefilter captions: "in Miami .").
  assert.equal(stripHtml("Even more so when in <a href=\"#\">Miami</a>. If you’ve been"), "Even more so when in Miami. If you’ve been");
  assert.equal(stripHtml("the top <em>trends of 2026</em>, as it did"), "the top trends of 2026, as it did");
  assert.equal(stripHtml("<p>It works (<i>mostly</i>)!</p>"), "It works (mostly)!");
  assert.equal(stripHtml("“<em>Quoted</em>” he said, and ‘<b>this</b>’."), "“Quoted” he said, and ‘this’.");
  assert.equal(stripHtml("back to the <b>‘90s</b> and the ’90s, rock ’n’ roll"), "back to the ‘90s and the ’90s, rock ’n’ roll", "an apostrophe that starts a word keeps its space");
  assert.equal(stripHtml("<a href=\"#\">Nike</a>’s new drop and <b>Adidas</b>'s reply"), "Nike’s new drop and Adidas's reply");
  assert.equal(stripHtml("<a href=\"#\">Canon</a> ‘s second First Cut contest"), "Canon’s second First Cut contest", "a left quote typed as an apostrophe is closed up and corrected");
  assert.equal(stripHtml("built on <b>the</b> .NET stack, see example .com and a .5 gain"), "built on the .NET stack, see example .com and a .5 gain", "a leading dot that starts a word keeps its space");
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
