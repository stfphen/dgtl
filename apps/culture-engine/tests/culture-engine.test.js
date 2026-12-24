// Culture Engine end to end against real SQL (PGlite, every migration):
// sources -> pull (feeds injected, no network) -> dedupe -> score -> package
// -> review -> export, plus manual import, tenant isolation and the AI seam.
// Runs in heuristic mode (CULTURE_AI=mock) except where a test injects a model.

import assert from "node:assert/strict";
import test, { after } from "node:test";
import { inflateRawSync } from "node:zlib";
import { PGlite } from "@electric-sql/pglite";
import { applySchema } from "../lib/db.js";
import { cultureSettingsForTenant } from "../lib/settings.js";
import { dgtlGroupProfile as dgtlGroupTenant } from "../profiles/dgtl-group.js";
import { dmtvProfile as dmtvTenant } from "../profiles/dmtv.js";
import { importLink, packageItem, regateItems, runPull } from "../lib/pipeline.js";
import { keepItem } from "../lib/advisor.js";
import { generatePackage, heuristicPackage, isStockHeading, verifyQuote, findQuote } from "../lib/package.js";
import { scoreItem, summarizeItem } from "../lib/analyze.js";
import { buildExportZip } from "../lib/export.js";
import {
  __setCultureDbForTests,
  activeRun,
  createRun,
  createItem,
  createSource,
  getAsset,
  getAssetForTeam,
  getItem,
  listAssets,
  listItems,
  listSources,
  loadStarterSources,
  markExported,
  overview,
  setItemGate,
  sourceRecords,
  updateAsset,
  updateSource
} from "../lib/store.js";

process.env.CULTURE_AI = "mock";

const db = new PGlite();
await applySchema(db);
__setCultureDbForTests(db);
after(() => __setCultureDbForTests(null));


const settings = cultureSettingsForTenant(dgtlGroupTenant);
const dmtvSettings = cultureSettingsForTenant(dmtvTenant);
const A = { teamId: "team_a", tenantId: "tenant_dgtl" };
const now = new Date();
const daysAgo = (n) => new Date(now.getTime() - n * 86_400_000).toUTCString();

// A public address for every host, and canned feed bodies: no DNS, no network.
const lookup = async () => [{ address: "93.184.216.34", family: 4 }];
const FEEDS = {
  "https://feeds.example.com/marketing.xml": `<?xml version="1.0"?>
    <rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>Marketing Wire</title>
      <item>
        <title>Instagram changes how Reels reach non-followers as creators rethink campaign strategy</title>
        <link>https://news.example.com/reels-reach?utm_source=rss&amp;utm_medium=feed</link>
        <description><![CDATA[<p>Instagram is rolling out an algorithm update for Reels. Creators and brand marketers say it will reshape campaign planning across the creator economy. "We are prioritizing original content," the head of Instagram said.</p>]]></description>
        <pubDate>${daysAgo(0)}</pubDate>
        <media:content url="https://img.example.com/reels.jpg" medium="image"/>
      </item>
      <item>
        <title>Brand partnership budgets shift toward UGC and creator-led ads</title>
        <link>https://news.example.com/ugc-budgets</link>
        <description>Marketing teams are moving budget from polished ads to creator-made UGC, an agency survey found. Influencer marketing spend keeps growing.</description>
        <pubDate>${daysAgo(1)}</pubDate>
      </item>
      <item>
        <title>Celebrity arrested after alleged assault, lawsuit leaked</title>
        <link>https://news.example.com/arrest</link>
        <description>An allegation and a leaked lawsuit, rumor says.</description>
        <pubDate>${daysAgo(0)}</pubDate>
      </item>
      <item>
        <title>Local weather update for the weekend</title>
        <link>https://news.example.com/weather</link>
        <description>Rain.</description>
        <pubDate>${daysAgo(40)}</pubDate>
      </item>
    </channel></rss>`,
  "https://feeds.example.com/atom.xml": `<?xml version="1.0"?>
    <feed xmlns="http://www.w3.org/2005/Atom"><title>Creator Desk</title>
      <entry>
        <title>YouTube expands creator monetization with new brand deal tools</title>
        <link rel="alternate" href="https://creators.example.com/yt-brand-deals"/>
        <updated>${now.toISOString()}</updated>
        <summary>YouTube launches tools that connect creators and brands for sponsorship campaigns, a big update for the creator economy and influencer marketing.</summary>
      </entry>
      <entry>
        <title>Instagram changes how Reels reach non-followers as creators rethink campaign strategy</title>
        <link rel="alternate" href="https://news.example.com/reels-reach"/>
        <updated>${now.toISOString()}</updated>
        <summary>Same story, syndicated.</summary>
      </entry>
    </feed>`
};
const fetchImpl = async (url) => {
  if (url === "https://feeds.example.com/broken.xml") return new Response("nope", { status: 500 });
  const body = FEEDS[url];
  if (body) return new Response(body, { status: 200, headers: { "content-type": "application/rss+xml" } });
  if (url.startsWith("https://article.example.com/")) {
    return new Response(
      `<html><head><title>fallback</title><meta property="og:title" content="TikTok tests a creator fund for Canadian brands in Toronto"><meta property="og:description" content="TikTok is testing a fund that pays creators for brand campaigns, starting with Toronto and Canadian marketers."><meta property="og:site_name" content="Article Site"><meta property="og:image" content="https://img.example.com/tt.jpg"></head><body></body></html>`,
      { status: 200, headers: { "content-type": "text/html" } }
    );
  }
  return new Response("not found", { status: 404 });
};
const deps = { fetchImpl, lookup };

// Read back our own ZIP (deflate or store), central directory first.
function unzip(buffer) {
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  const files = {};
  for (let i = 0; i < count; i += 1) {
    const method = buffer.readUInt16LE(at + 10);
    const size = buffer.readUInt32LE(at + 20);
    const nameLength = buffer.readUInt16LE(at + 28);
    const local = buffer.readUInt32LE(at + 42);
    const name = buffer.subarray(at + 46, at + 46 + nameLength).toString("utf8");
    const dataAt = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const body = buffer.subarray(dataAt, dataAt + size);
    files[name] = method === 8 ? inflateRawSync(body) : Buffer.from(body);
    at += 46 + nameLength + buffer.readUInt16LE(at + 30) + buffer.readUInt16LE(at + 32);
  }
  return files;
}

let pullRun;

test("starter sources load once per tenant, and names are unique per tenant", async () => {
  const first = await loadStarterSources({ ...A, starters: settings.starterSources });
  assert.equal(first.added, settings.starterSources.length);
  const again = await loadStarterSources({ ...A, starters: settings.starterSources });
  assert.equal(again.added, 0, "idempotent");
  await assert.rejects(createSource({ ...A, input: { name: "Adweek", source_type: "rss", url: "https://x.example.com/feed" } }), { code: "duplicate_source", status: 409 });
  await assert.rejects(createSource({ ...A, input: { name: "No URL", source_type: "rss" } }), { code: "invalid_source" });
  await assert.rejects(createSource({ ...A, input: { name: "Bad", source_type: "scraper", url: "https://x.example.com" } }), { code: "invalid_source" });
  // Only the test feeds are active from here on.
  for (const source of await listSources(A)) await updateSource({ ...A, id: source.id, patch: { is_active: false } });
});

test("a pull fetches active feeds, dedupes across them, scores everything and packages the best", async () => {
  for (const [name, url, cats, priority] of [
    ["Marketing Wire", "https://feeds.example.com/marketing.xml", ["marketing_industry", "social_platforms"], 8],
    ["Creator Desk", "https://feeds.example.com/atom.xml", ["creator_economy", "influencer_marketing"], 6],
    ["Broken Feed", "https://feeds.example.com/broken.xml", ["ai_tech"], 5]
  ]) {
    // Higher priority is pulled first, so the original beats the syndicated copy.
    await createSource({ ...A, input: { name, source_type: "rss", url, category_tags: cats, priority_score: priority } });
  }
  pullRun = await runPull({ ...A, settings, trigger: "manual", deps });
  assert.equal(pullRun.status, "partial", "one source failed, the rest ran");
  assert.equal(pullRun.sourcesChecked, 3);
  assert.equal(pullRun.itemsFound, 6);
  assert.equal(pullRun.itemsCreated, 5, "the syndicated Reels story is the same canonical URL");
  assert.equal(pullRun.itemsScored, 5);
  assert.ok(pullRun.errors.some((e) => e.stage === "fetch" && e.source === "Broken Feed"));
  const broken = (await listSources(A)).find((s) => s.name === "Broken Feed");
  assert.match(broken.lastError, /500/);

  const items = await listItems(A);
  assert.equal(items.length, 5);
  for (const item of items) {
    assert.ok(Number.isInteger(item.analysis.finalScore) && item.analysis.finalScore >= 0 && item.analysis.finalScore <= 100);
    assert.equal(item.analysis.model, "heuristic");
  }
  const reels = items.find((i) => i.title.startsWith("Instagram changes"));
  assert.equal(reels.canonical_url, "https://news.example.com/reels-reach", "tracking params stripped");
  assert.equal(reels.thumbnail_url, "https://img.example.com/reels.jpg");

  const arrest = items.find((i) => i.title.startsWith("Celebrity"));
  assert.equal(arrest.analysis.recommendation, "needs_human_review", "risk gates, it does not just subtract");
  assert.equal(arrest.status, "needs_review");
  assert.equal(arrest.assetCount, 0, "a flagged story is never packaged automatically");

  const weather = items.find((i) => i.title.startsWith("Local weather"));
  assert.ok(weather.analysis.finalScore < reels.analysis.finalScore);
  assert.equal(weather.assetCount, 0);

  // The advisor read every story before it was scored.
  assert.equal(weather.gate.verdict, "reject", "off the desk's topics: filtered out");
  assert.equal(weather.gate.code, "off_lane");
  assert.equal(reels.gate.verdict, "pass");
  assert.ok(reels.gate.terms.includes("instagram"));
  assert.ok(reels.category_tags.includes("social_platforms"), "categories from the story's own words");
  assert.equal(pullRun.itemsFiltered, items.filter((i) => i.gate.verdict !== "pass").length);
  assert.deepEqual((await listItems({ ...A, verdict: "reject" })).map((i) => i.id).sort(), items.filter((i) => i.gate.verdict === "reject").map((i) => i.id).sort());

  const packaged = items.filter((i) => i.assetCount > 0);
  assert.equal(pullRun.packagesGenerated, packaged.length);
  assert.ok(packaged.length >= 1);
  for (const item of packaged) assert.ok(["generate", "draft"].includes(item.analysis.recommendation));

  const again = await runPull({ ...A, settings, trigger: "manual", deps });
  assert.equal(again.itemsCreated, 0, "a second pull finds nothing new");
  assert.equal(again.packagesGenerated, 0);
});

test("checking the feed again keeps a person's call, deletes and archives nothing, and leaves graphics alone", async () => {
  const before = await listItems(A);
  const weather = before.find((i) => i.title.startsWith("Local weather"));
  const original = weather.gate;
  await setItemGate({ ...A, id: weather.id, gate: keepItem(weather.gate), categoryTags: weather.category_tags });
  // A story pulled before the advisor existed has no gate: a check reads it.
  const reels = before.find((i) => i.title.startsWith("Instagram changes"));
  await db.query("update culture_items set gate = null where id = $1", [reels.id]);

  const counts = await regateItems({ ...A, settings });
  assert.equal(counts.checked, before.length);
  assert.equal(counts.kept, 1);
  assert.equal(counts.pass + counts.hold + counts.reject, before.length);

  const after = await listItems(A);
  assert.equal(after.length, before.length, "nothing deleted");
  assert.equal(after.find((i) => i.id === weather.id).gate.verdict, "pass", "the keep stands");
  assert.equal(after.find((i) => i.id === reels.id).gate.verdict, "pass", "the unchecked story was read");
  for (const item of after) {
    const was = before.find((b) => b.id === item.id);
    assert.equal(item.status, was.status, `${item.title}: status unchanged`);
    assert.equal(item.assetCount, was.assetCount);
  }
  const records = await sourceRecords(A);
  const wire = (await listSources(A)).find((s) => s.name === "Marketing Wire");
  assert.ok(records[wire.id].checked >= 4);
  assert.equal(records[wire.id].unchecked, 0);
  await setItemGate({ ...A, id: weather.id, gate: original, categoryTags: weather.category_tags });
});

test("checking the feed never judges finished graphics, and reads an extension capture as a person's pick", async () => {
  // A finished import from before the advisor (no gate), and a captured social post the gate would call off-lane.
  const { item: finished } = await createItem({ ...A, item: { source_type: "finished", source_name: "Imported", title: "Paint Up promo, week one", raw_excerpt: "3 finished graphics.", content_hash: "h-finished" } });
  const { item: captured } = await createItem({ ...A, item: { source_type: "social_tracker", source_name: "@someone", title: "Local weather turns cold this weekend", original_url: "https://www.instagram.com/p/XYZ/", canonical_url: "https://www.instagram.com/p/XYZ/", content_hash: "h-captured" } });
  await regateItems({ ...A, settings });
  const after = await listItems(A);
  const f = after.find((i) => i.id === finished.id);
  assert.equal(f.gate.verdict, "pass");
  assert.equal(f.gate.override, true, "marked as kept, never judged");
  assert.match(f.gate.reasons[0], /finished graphics/);
  const c = after.find((i) => i.id === captured.id);
  assert.equal(c.gate.verdict, "pass", "a person's capture is kept like a pasted link");
  await db.query("delete from culture_items where id = any($1)", [[finished.id, captured.id]]);
});

test("a package holds every asset its story supports, captioned per platform, in the review queue", async () => {
  const [item] = (await listItems(A)).filter((i) => i.assetCount > 0);
  const assets = await listAssets({ ...A, itemId: item.id });
  const expected = heuristicPackage(item, item.analysis.summary, settings).assets.map((a) => a.asset_type);
  assert.deepEqual(assets.map((a) => a.assetType).sort(), [...expected].sort());
  assert.ok(expected.includes("post") && expected.includes("quote_card"), "every story gets a post and a quote card");
  assert.equal(new Set(assets.map((a) => a.packageId)).size, 1);
  for (const asset of assets) {
    assert.equal(asset.status, "needs_review", "nothing publishes itself");
    assert.match(asset.templateKey, /^dgtl_/);
    for (const platform of settings.captionPlatforms) assert.ok(asset.captions[platform], `${asset.assetType} has a ${platform} caption`);
    assert.match(asset.captions.hashtags, /#DGTL/);
    assert.match(asset.rightsNotes, /no third-party imagery/);
    assert.ok(asset.payload.franchise_name);
  }
  // Across the pull, the richer stories got the formats a one-line story cannot fill.
  const everything = await listAssets(A);
  const carousels = everything.filter((a) => a.assetType === "carousel");
  assert.ok(carousels.length >= 1);
  for (const carousel of carousels) {
    assert.ok(carousel.payload.slides.length >= 2);
    assert.ok(carousel.payload.slides.every((s) => !isStockHeading(s.heading)), "no stock slide labels");
  }
  assert.ok(everything.some((a) => a.assetType === "brief" && a.templateKey === "dgtl_brief"));
  const quote = assets.find((a) => a.assetType === "quote_card");
  assert.ok(["direct", "paraphrase"].includes(quote.payload.quote_kind), "without a model the quote card never invents a line");
  const fresh = await getItem({ ...A, id: item.id });
  assert.equal(fresh.status, "draft_ready");
});

test("a heuristic quote card lifts a real quotation from the source, verbatim", async () => {
  const reels = (await listItems(A)).find((i) => i.title.startsWith("Instagram changes"));
  if (!reels.assetCount) await packageItem(A, reels.id, settings);
  const quote = (await listAssets({ ...A, itemId: reels.id })).find((a) => a.assetType === "quote_card");
  assert.equal(quote.payload.quote_kind, "direct");
  assert.equal(quote.payload.quote, "We are prioritizing original content");
  assert.match(quote.payload.attribution, /^via /, "attributed to where it was reported, not to the speaker by guesswork");
});

test("review: approve and reject per asset, and decisions are recorded", async () => {
  const queue = await listAssets({ ...A, status: "needs_review" });
  const [first, second] = queue;
  const approved = await updateAsset({ ...A, id: first.id, status: "approved", userId: "user_owner" });
  assert.equal(approved.status, "approved");
  assert.equal(approved.decidedBy, "user_owner");
  assert.ok(approved.decidedAt);
  const rejected = await updateAsset({ ...A, id: second.id, status: "rejected", userId: "user_owner" });
  assert.equal(rejected.status, "rejected");
  const reset = await updateAsset({ ...A, id: second.id, status: "needs_review" });
  assert.equal(reset.decidedBy, null);
  await assert.rejects(updateAsset({ ...A, id: first.id, status: "published" }), { code: "invalid_status" });
  const edited = await updateAsset({ ...A, id: first.id, captions: { instagram: "Edited caption" } });
  assert.equal(edited.captions.instagram, "Edited caption");
  assert.ok(edited.captions.linkedin, "a caption edit merges, it does not wipe the other platforms");
});

test("export: approved graphics become PNGs + captions + a manifest, then leave the approved list", async () => {
  for (const asset of (await listAssets({ ...A, status: "needs_review" })).slice(0, 3)) {
    await updateAsset({ ...A, id: asset.id, status: "approved", userId: "user_owner" });
  }
  const approved = await listAssets({ ...A, status: "approved" });
  assert.ok(approved.length >= 2);
  const items = new Map();
  for (const a of approved) items.set(a.itemId, await getItem({ ...A, id: a.itemId }));
  const { buffer, files } = buildExportZip(approved, { settings, items, tenantSlug: "dgtl-group", exportedAt: new Date("2026-12-11T12:00:00Z") });
  assert.equal(buffer.subarray(0, 4).toString("hex"), "504b0304", "a ZIP");
  assert.ok(files.includes("manifest.json"));
  const pngs = files.filter((f) => f.endsWith(".png"));
  const carousels = approved.filter((a) => a.assetType === "carousel");
  const expected = approved.length - carousels.length + carousels.reduce((n, a) => n + Math.min(a.payload.slides.length, 6) + 2, 0);
  assert.equal(pngs.length, expected, "one PNG per graphic, one per carousel slide");
  assert.equal(files.filter((f) => f.endsWith(".txt")).length, approved.length);
  const unzipped = unzip(buffer);
  assert.deepEqual(Object.keys(unzipped).sort(), [...files].sort());
  const manifest = JSON.parse(unzipped["manifest.json"].toString("utf8"));
  assert.equal(manifest.tenant, "dgtl-group");
  assert.equal(manifest.count, approved.length);
  for (const entry of manifest.assets) {
    for (const name of entry.files) {
      assert.equal(unzipped[name].subarray(1, 4).toString("latin1"), "PNG", `${name} is a PNG`);
      assert.equal(unzipped[name].readUInt32BE(16), 1080, `${name} is 1080 wide`);
    }
    assert.match(unzipped[entry.captions].toString("utf8"), /## instagram/);
    assert.ok(entry.rightsNotes);
  }

  const marked = await markExported({ ...A, ids: approved.map((a) => a.id) });
  assert.equal(marked, approved.length);
  assert.equal((await listAssets({ ...A, status: "approved" })).length, 0);
  assert.equal((await overview(A)).assets.exported, approved.length);
});

test("manual import: one pasted link is fetched through the SSRF guard, scored and packaged", async () => {
  const result = await importLink({ ...A, settings, input: { url: "https://article.example.com/tiktok-fund?utm_campaign=x" }, deps });
  assert.equal(result.duplicate, false);
  assert.equal(result.item.title, "TikTok tests a creator fund for Canadian brands in Toronto");
  assert.equal(result.item.source_name, "Article Site");
  assert.ok(result.packaged, `recommendation was ${result.recommendation}`);
  // The page gives one sentence: enough for a post and a quote card, too thin
  // for a carousel, a stat card or a brief, so none is padded out.
  assert.deepEqual(result.packaged.assets.map((a) => a.assetType), ["post", "quote_card"]);

  const dup = await importLink({ ...A, settings, input: { url: "https://article.example.com/tiktok-fund" }, deps });
  assert.equal(dup.duplicate, true);

  // A link that resolves inside our network is refused, never fetched.
  const privateLookup = async () => [{ address: "10.0.0.5", family: 4 }];
  await assert.rejects(importLink({ ...A, settings, input: { url: "https://intranet.example.com/x" }, deps: { fetchImpl, lookup: privateLookup } }), { name: "SsrfBlockedError" });
});

test("tenants and teams are isolated", async () => {
  const [asset] = await listAssets(A);
  assert.equal(await getAsset({ teamId: "team_a", tenantId: "tenant_dmtv", id: asset.id }), null, "another tenant of the same team");
  assert.equal(await getAsset({ teamId: "team_b", tenantId: "tenant_dgtl", id: asset.id }), null, "another team");
  assert.equal(await getAssetForTeam({ teamId: "team_b", id: asset.id }), null);
  assert.equal(await updateAsset({ teamId: "team_b", tenantId: "tenant_other", id: asset.id, status: "approved" }), null);
  assert.equal((await listItems({ teamId: "team_b", tenantId: "tenant_other" })).length, 0);
  // The same story may be covered by two tenants: dedupe is per tenant.
  const B = { teamId: "team_a", tenantId: "tenant_dmtv" };
  const other = await importLink({ ...B, settings: dmtvSettings, input: { url: "https://article.example.com/tiktok-fund" }, deps });
  assert.equal(other.duplicate, false);
  const flyer = (await listAssets(B)).find((a) => a.assetType === "post");
  if (flyer) assert.match(flyer.templateKey, /^poster_/, "DMTV packages use its own template pack");
});

test("a run in progress blocks a second one until it goes stale", async () => {
  const B = { teamId: "team_a", tenantId: "tenant_dmtv" };
  assert.equal(await activeRun(B), null);
  const run = await createRun({ ...B, trigger: "manual" });
  assert.equal((await activeRun(B))?.id, run.id);
  await db.query(`update culture_runs set started_at = now() - interval '2 hours' where id = $1`, [run.id]);
  assert.equal(await activeRun(B), null, "a run the server lost does not block forever");
});

test("a run past its AI budget scores the rest with the heuristic", async () => {
  const saved = { mode: process.env.CULTURE_AI, key: process.env.ANTHROPIC_API_KEY, oauth: process.env.CLAUDE_CODE_OAUTH_TOKEN };
  try {
    delete process.env.CULTURE_AI;
    delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
    process.env.ANTHROPIC_API_KEY = "test-not-a-real-key";
    let calls = 0;
    const generate = async ({ schema }) => {
      calls += 1;
      if (schema.required.includes("subscores")) {
        return { subscores: Object.fromEntries(Object.keys(schema.properties.subscores.properties).map((k) => [k, 9])), explanation: "Model score." };
      }
      if (schema.required.includes("short_summary")) {
        return { short_summary: "Model summary.", key_points: [], why_it_matters: "Model why.", visual_notes: "", quote_candidates: [], angles: [], risk_notes: "", time_sensitive: false };
      }
      throw new Error("no package from the fake model");
    };
    const C = { teamId: "team_b", tenantId: "tenant_other" };
    await createSource({ ...C, input: { name: "Marketing Wire", source_type: "rss", url: "https://feeds.example.com/marketing.xml" } });
    const run = await runPull({ ...C, settings: { ...settings, maxAnalysedPerRun: 2, maxPackagesPerRun: 1 }, deps: { ...deps, generate } });
    assert.equal(run.itemsScored, 4);
    const items = await listItems(C);
    assert.equal(items.filter((i) => i.analysis.model !== "heuristic").length, 2, "two items got the model");
    assert.equal(items.filter((i) => i.analysis.model === "heuristic").length, 2, "the rest the heuristic");
    // The package step's model call failed: it fell back, and still produced a package.
    const assets = await listAssets(C);
    const packaged = await getItem({ ...C, id: assets[0].itemId });
    assert.equal(assets.length, heuristicPackage(packaged, packaged.analysis.summary, settings).assets.length);
    assert.ok(assets.length >= 3);
    assert.ok(assets.every((a) => a.model === "heuristic"));
    assert.ok(calls >= 5);
  } finally {
    for (const [env, value] of [["CULTURE_AI", saved.mode], ["ANTHROPIC_API_KEY", saved.key], ["CLAUDE_CODE_OAUTH_TOKEN", saved.oauth]]) {
      if (value === undefined) delete process.env[env];
      else process.env[env] = value;
    }
  }
});

test("a model that reads a pick as a roundup holds it for a person; it never promotes a filtered story", async () => {
  const saved = { mode: process.env.CULTURE_AI, key: process.env.ANTHROPIC_API_KEY, oauth: process.env.CLAUDE_CODE_OAUTH_TOKEN };
  try {
    delete process.env.CULTURE_AI;
    delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
    process.env.ANTHROPIC_API_KEY = "test-not-a-real-key";
    const generate = async ({ schema, prompt }) => {
      if (schema.required.includes("subscores")) {
        const subscores = Object.fromEntries(Object.keys(schema.properties.subscores.properties).map((k) => [k, 9]));
        // The model calls everything a story on the lane, except the UGC piece.
        return { subscores, explanation: "Model score.", story_type: /UGC/.test(prompt) ? "roundup" : "story", on_lane: true };
      }
      if (schema.required.includes("short_summary")) {
        return { short_summary: "Model summary.", key_points: [], why_it_matters: "Model why.", visual_notes: "", quote_candidates: [], angles: [], risk_notes: "", time_sensitive: false };
      }
      throw new Error("no package from the fake model");
    };
    const D = { teamId: "team_d", tenantId: "tenant_model_read" };
    await createSource({ ...D, input: { name: "Marketing Wire", source_type: "rss", url: "https://feeds.example.com/marketing.xml" } });
    const run = await runPull({ ...D, settings, deps: { ...deps, generate } });
    const items = await listItems(D);
    const ugc = items.find((i) => i.title.includes("UGC"));
    assert.equal(ugc.gate.verdict, "hold");
    assert.equal(ugc.gate.code, "model");
    assert.equal(ugc.assetCount, 0, "held, so never packaged by a run");
    const weather = items.find((i) => i.title.startsWith("Local weather"));
    assert.equal(weather.gate.verdict, "reject", "the model's 'story' does not undo the advisor");
    assert.equal(run.itemsFiltered, items.filter((i) => i.gate.verdict !== "pass").length);
  } finally {
    for (const [env, value] of [["CULTURE_AI", saved.mode], ["ANTHROPIC_API_KEY", saved.key], ["CLAUDE_CODE_OAUTH_TOKEN", saved.oauth]]) {
      if (value === undefined) delete process.env[env];
      else process.env[env] = value;
    }
  }
});

test("a model's score is clamped and gated by the host, and a made-up quote is demoted", async () => {
  const saved = { mode: process.env.CULTURE_AI, key: process.env.ANTHROPIC_API_KEY };
  try {
    delete process.env.CULTURE_AI;
    process.env.ANTHROPIC_API_KEY = "test-not-a-real-key";
    const item = { title: "Brand campaign news", raw_text: "A brand launched a campaign.", category_tags: ["brand_campaigns"], published_at: now.toISOString() };
    const generate = async ({ schema }) => ({
      subscores: Object.fromEntries(Object.keys(schema.properties.subscores.properties).map((k) => [k, k === "brand_safety" ? 2 : 40])),
      explanation: "Risky."
    });
    const { summary } = await summarizeItem(item, settings, { generate: async () => { throw new Error("down"); } });
    assert.ok(summary.short_summary, "a failed summary falls back to the heuristic");
    const score = await scoreItem(item, summary, settings, { generate });
    assert.ok(score.final_score <= 100);
    assert.equal(score.recommendation, "needs_human_review", "a low safety score from the model still gates");
  } finally {
    if (saved.mode === undefined) delete process.env.CULTURE_AI;
    else process.env.CULTURE_AI = saved.mode;
    if (saved.key === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = saved.key;
  }

  const item = { title: "T", raw_text: 'The CEO said "growth is back" on Monday.' };
  assert.equal(verifyQuote({ asset_type: "quote_card", quote_kind: "direct", quote: "Growth is back" }, item).quote_kind, "direct");
  const fake = verifyQuote({ asset_type: "quote_card", quote_kind: "direct", quote: "We will triple revenue" }, item);
  assert.equal(fake.quote_kind, "paraphrase");
  assert.equal(fake.quote_unverified, true);
  assert.equal(findQuote('He said "short".'), "", "too short to be a quote card");
  assert.equal(findQuote("“This is the line that matters here,” she said."), "This is the line that matters here");
});

test("a model's package is cleaned: stock headings go, a figure or quote it cannot show in the source is dropped", async () => {
  const saved = { mode: process.env.CULTURE_AI, key: process.env.ANTHROPIC_API_KEY };
  try {
    delete process.env.CULTURE_AI;
    process.env.ANTHROPIC_API_KEY = "test-not-a-real-key";
    const item = {
      title: "Creators report most brand deals now ask for usage rights",
      raw_text: "A creator survey found 73% of brand deals now include a request for paid usage rights. Creators say the requests often arrive without extra pay. Agencies are starting to price usage as a separate line.",
      source_name: "Creator Desk",
      category_tags: ["creator_economy"]
    };
    const base = { format: "Signal", target_signal: "saves", title: "t", hook: "Usage rights are the new rate card", angle: "a", why_this_works: "w", quote: "", quote_kind: "house_line", attribution: "", cover_hook: "Usage rights, priced", slides: [], stat: "", points: [], cta: "Keep this one.", captions: {}, hashtags: ["#DGTL"] };
    const generate = async () => ({
      hero_angle: "h",
      franchise_key: "creator_watch",
      assets: [
        { ...base, asset_type: "post" },
        { ...base, asset_type: "carousel", slides: [
          { kind: "beat", heading: "What happened", body: "Most brand deals now ask to run creator posts as paid ads." },
          { kind: "stat", heading: "73%", body: "Share of deals that ask for usage rights." },
          { kind: "quote", heading: "We will never pay for usage", body: "A brand lead said." },
          { kind: "beat", heading: "Price the licence apart", body: "Charge for usage as its own line, with an end date." },
          { kind: "beat", heading: "Price the licence apart", body: "Agencies are already doing it." }
        ] },
        { ...base, asset_type: "stat_card", stat: "81%", hook: "A figure the source never gave." },
        { ...base, asset_type: "brief", hook: "Usage rights, in three lines", points: ["Most deals ask for usage.", "The ask rarely comes with pay.", "Agencies now price it apart."] }
      ]
    });
    const pkg = await generatePackage(item, { short_summary: "s" }, settings, { generate });
    const carousel = pkg.assets.find((a) => a.asset_type === "carousel");
    assert.deepEqual(carousel.slides.map((s) => s.heading), ["", "73%", "We will never pay for usage", "Price the licence apart", ""], "stock and repeated headings dropped");
    assert.equal(carousel.slides[0].body, "Most brand deals now ask to run creator posts as paid ads.", "the body stays");
    assert.deepEqual(carousel.slides.map((s) => s.kind), ["beat", "stat", "beat", "beat", "beat"], "a quote not in the source is not shown as one");
    const stat = pkg.assets.find((a) => a.asset_type === "stat_card");
    assert.equal(stat.stat, "73%", "an invented figure is replaced by the source's own");
    assert.match(stat.hook, /73% of brand deals/);
    assert.deepEqual(pkg.assets.find((a) => a.asset_type === "brief").points.length, 3);

    // A teaser the heuristic makes no quote card for, and a model quote it
    // cannot show in the source: the package is built without one, not broken.
    const roundUp = { title: "The week's round-up", raw_text: "The biggest headlines from the past few days...", source_name: "Music Desk", category_tags: ["music_business"] };
    const invented = async () => ({ hero_angle: "h", franchise_key: "creator_watch", assets: [{ ...base, asset_type: "post" }, { ...base, asset_type: "quote_card", quote: "Nobody saw this coming", quote_kind: "direct", attribution: "a source" }] });
    const thin = await generatePackage(roundUp, { short_summary: "s" }, settings, { generate: invented });
    assert.ok(thin.assets.some((a) => a.asset_type === "post"));
    for (const card of thin.assets.filter((a) => a.asset_type === "quote_card")) assert.notEqual(card.quote_kind, "direct", "an unverifiable quote is never shown as one");
  } finally {
    if (saved.mode === undefined) delete process.env.CULTURE_AI;
    else process.env.CULTURE_AI = saved.mode;
    if (saved.key === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = saved.key;
  }
});

test("the words on a graphic can be rewritten in Review only, as bounded plain text", async () => {
  const { cleanCopy } = await import("../lib/store.js");
  assert.deepEqual(cleanCopy({ hook: "  Two   spaces ", points: ["a", " ", "b"], slides: [{ heading: "H", body: "B" }, { kind: "quote", heading: "Q", body: "Who" }, {}] }), {
    hook: "Two spaces",
    points: ["a", "b"],
    slides: [{ kind: "beat", heading: "H", body: "B" }, { kind: "quote", heading: "Q", body: "Who" }]
  });
  assert.equal(cleanCopy({ hook: "x".repeat(500) }).hook.length, 200);
  for (const bad of [null, [], {}, { title: "x" }, { hook: "<b>bold</b>" }, { quote_kind: "made_up" }, { points: "one" }, { slides: Array.from({ length: 11 }, () => ({ body: "x" })) }]) {
    assert.throws(() => cleanCopy(bad), (e) => e.code === "invalid_copy", JSON.stringify(bad));
  }
});
