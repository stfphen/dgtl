// Culture Engine: articles. A story written up long-form for a desk's journal
// is checked on the way in, waits in Review like a graphic, and goes out as a
// journal folder (article.json and the story's approved graphics) only after
// a person approves it.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { inflateRawSync } from "node:zlib";
import { PGlite } from "@electric-sql/pglite";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "culture-articles-"));
process.env.CULTURE_DATA_DIR = dataDir;

const { applySchema } = await import("../lib/db.js");
const store = await import("../lib/store.js");
const { ARTICLE_BLOCKS, MIN_ARTICLE_WORDS, articleSummary, cleanArticle, journalFolder, journalZip, slugify } = await import("../lib/articles.js");
const { cultureSettingsForTenant } = await import("../lib/settings.js");
const { PROFILES } = await import("../profiles/index.js");
const { influenceJournalProfile } = await import("../profiles/influence-journal.js");
const { TOOLS } = await import("../mcp/tools.mjs");

const db = new PGlite();
await applySchema(db);
store.__setCultureDbForTests(db);
after(() => {
  store.__setCultureDbForTests(null);
  rmSync(dataDir, { recursive: true, force: true });
});

const scope = { teamId: "local", tenantId: "influence-journal" };
const settings = cultureSettingsForTenant(influenceJournalProfile);
const ITEM = { title: "A platform changes its creator fund", canonical_url: "https://news.example/creator-fund", source_name: "Example News" };

const para = (n) => ({ type: "p", text: Array.from({ length: n }, (_, i) => `word${i}`).join(" ") });
const draft = (over = {}) => ({
  title: "What the new creator fund pays, and who it leaves out",
  title_accent: "who it leaves out",
  dek: "The platform rewrote its payout rules this week. Here is what changes for a mid-size creator.",
  description: "The platform's new creator fund changes who gets paid and how much. What the rules say, and what they leave out.",
  section: "Platforms",
  tags: ["Creator funds", "Payouts", "Payouts"],
  body: [para(120), { type: "h2", text: "What changed" }, para(120), { type: "quote", text: "We wanted the fund to reward watch time.", cite: "A platform spokesperson, to Example News" }, { type: "callout", title: "Key takeaways", items: ["Payouts follow watch time.", "Small accounts are excluded."] }, { type: "stat", figure: "10K", text: "The follower floor for the fund, per the platform's help page." }, para(80)],
  faq: [{ q: "Who qualifies for the fund?", a: "Accounts over the follower floor, per the platform." }],
  sources: [{ name: "Platform Help", title: "Creator fund eligibility", url: "https://help.platform.example/fund" }],
  ...over
});

test("only a desk that names a journal has one, and the journal's address ends in a slash", () => {
  assert.deepEqual(settings.journal, { name: "DGTL Influence Journal", url: "https://dgtlinfluence.com/articles/", author: "DGTL Influence", sections: ["Creator Economy", "Platforms", "Brand Deals", "Culture"] });
  for (const profile of PROFILES.filter((p) => p.id !== "influence-journal")) assert.equal(cultureSettingsForTenant(profile).journal, null, `${profile.id} has no journal`);
  const made = (journal) => cultureSettingsForTenant({ brand: { name: "Acme" }, culture: { journal } }).journal;
  assert.equal(made({ url: "javascript:alert(1)" }), null);
  assert.equal(made({ name: "No address" }), null);
  assert.deepEqual(made({ url: "https://acme.example/blog" }), { name: "Acme", url: "https://acme.example/blog/", author: "Acme", sections: [] });
});

test("a clean article keeps its words, dedupes its tags and always cites the story itself", () => {
  const a = cleanArticle(draft(), { item: ITEM, sections: settings.journal.sections });
  assert.equal(a.titleAccent, "who it leaves out");
  assert.deepEqual(a.tags, ["Creator funds", "Payouts"]);
  assert.equal(a.section, "Platforms");
  assert.ok(a.words >= MIN_ARTICLE_WORDS);
  assert.deepEqual(a.sources.map((s) => s.url), ["https://help.platform.example/fund", "https://news.example/creator-fund"]);
  assert.deepEqual(a.sources[1], { name: "Example News", title: ITEM.title, url: ITEM.canonical_url });
  // Naming the story's link yourself does not list it twice.
  const twice = cleanArticle(draft({ sources: [{ name: "Example News", url: "https://news.example/creator-fund/" }] }), { item: ITEM });
  assert.equal(twice.sources.length, 1);
  // No section given: the journal's first.
  assert.equal(cleanArticle(draft({ section: undefined }), { item: ITEM, sections: settings.journal.sections }).section, "Creator Economy");
  assert.deepEqual([...ARTICLE_BLOCKS], ["p", "h2", "h3", "quote", "list", "callout", "stat"]);
});

test("what a journal cannot print is refused with the field that is wrong", () => {
  const refuses = (over, pattern, ctx = { item: ITEM, sections: settings.journal.sections }) => assert.throws(() => cleanArticle(draft(over), ctx), (e) => e.code === "invalid_article" && pattern.test(e.message), String(pattern));
  const long = [para(160), para(160)];
  refuses({ body: [para(40)] }, /at least 300/);
  refuses({ body: [para(400)] }, /keep it under 1800/);
  refuses({ body: [{ type: "h2", text: "No lead" }, ...long] }, /open with a paragraph/);
  refuses({ body: [...long, { type: "figure", src: "media/x.png" }] }, /type "figure"/);
  refuses({ body: [...long, { type: "quote", text: "Words nobody is named for." }] }, /cite is required/);
  refuses({ body: [...long, { type: "p", text: "Fine <script>alert(1)</script>" }] }, /contains HTML/);
  refuses({ title: "Hi" }, /too short/);
  refuses({ title_accent: "words not in it" }, /taken from the title/);
  refuses({ section: "Gossip" }, /section must be one of/);
  refuses({ sources: [{ name: "X", url: "ftp://x.example/a" }] }, /http\(s\) link/);
  refuses({ sources: [{ name: "X", url: 'https://x.example/"><script>' }] }, /http\(s\) link/);
  // A story with no link of its own, and no sources given: nothing to stand on.
  refuses({ sources: [] }, /names where its facts came from/, { item: { title: "Typed in" } });
});

test("slugs are plain, bounded and never empty", () => {
  assert.equal(slugify("What the Creator Fund Pays — and Who It Leaves Out!"), "what-the-creator-fund-pays-and-who-it-leaves-out");
  assert.equal(slugify("Café déjà vu: it's back"), "cafe-deja-vu-its-back");
  assert.equal(slugify("???"), "article");
  assert.ok(slugify("a ".repeat(200)).length <= 70);
});

test("an article waits in Review, locks once approved, and keeps its address through a rewrite", async () => {
  const { item } = await store.createItem({ ...scope, item: { ...ITEM, content_hash: "art-1" } });
  const payload = cleanArticle(draft(), { item, sections: settings.journal.sections });
  const first = await store.saveArticle({ ...scope, itemId: item.id, slug: slugify(payload.title), payload, writtenBy: "chat" });
  assert.equal(first.created, true);
  assert.equal(first.article.status, "needs_review");
  assert.equal(first.article.slug, "what-the-new-creator-fund-pays-and-who-it-leaves-out");
  assert.equal(first.article.writtenBy, "chat");

  // A rewrite with a new headline: same row, same slug.
  const next = cleanArticle(draft({ title: "The creator fund, rewritten: who gets paid now" , title_accent: undefined }), { item });
  const second = await store.saveArticle({ ...scope, itemId: item.id, slug: slugify(next.title), payload: next, writtenBy: "mcp" });
  assert.equal(second.created, false);
  assert.equal(second.article.id, first.article.id);
  assert.equal(second.article.slug, first.article.slug);
  assert.equal(second.article.title, "The creator fund, rewritten: who gets paid now");

  const approved = await store.setArticleStatus({ ...scope, id: first.article.id, status: "approved", userId: "local" });
  assert.equal(approved.status, "approved");
  assert.equal(approved.decidedBy, "local");
  await assert.rejects(store.saveArticle({ ...scope, itemId: item.id, slug: "x", payload: next }), (e) => e.code === "article_locked" && e.status === 409);
  await assert.rejects(store.setArticleStatus({ ...scope, id: first.article.id, status: "exported" }), /needs_review, approved or rejected/);

  // Another desk never sees it.
  assert.equal(await store.getArticle({ teamId: "local", tenantId: "dgtl-group", id: first.article.id }), null);
  assert.deepEqual(await store.listArticles({ teamId: "local", tenantId: "dgtl-group" }), []);
  assert.equal((await store.listArticles({ ...scope, status: ["approved", "exported"] })).length, 1);
  assert.equal(articleSummary(approved).sources, 2);

  // A second story with the same headline gets its own address.
  const { item: other } = await store.createItem({ ...scope, item: { title: "Another story", canonical_url: "https://news.example/other", content_hash: "art-2", source_name: "Example News" } });
  const clash = await store.saveArticle({ ...scope, itemId: other.id, slug: first.article.slug, payload });
  assert.equal(clash.article.slug, `${first.article.slug}-2`);
});

test("the journal folder is article.json plus the story's approved graphics, and nothing unapproved", async () => {
  const [article] = await store.listArticles({ ...scope, status: "approved" });
  const item = await store.getItem({ ...scope, id: article.itemId });
  const made = await store.createAssets({
    ...scope,
    itemId: item.id,
    packageId: "pkg_art",
    assets: [
      { asset_type: "post", template_key: "dgtl_signal", franchise: "the_signal", title: "Post", hook: "The fund pays for watch time now", payload: { hook: "The fund pays for watch time now", franchise_name: "The Signal" }, captions: { instagram: "Watch time is the new metric.", hashtags: "#creators" } },
      { asset_type: "quote_card", template_key: "dgtl_quote", franchise: "the_signal", title: "Quote", hook: "q", payload: { quote: "We wanted the fund to reward watch time.", quote_kind: "paraphrase", franchise_name: "The Signal" }, captions: { linkedin: "Only LinkedIn copy." } },
      { asset_type: "post", template_key: "dgtl_signal", franchise: "the_signal", title: "Unapproved", hook: "Not signed off", payload: { hook: "Not signed off" }, captions: {} }
    ]
  });
  await store.updateAsset({ ...scope, id: made[0].id, status: "approved", userId: "local" });
  await store.updateAsset({ ...scope, id: made[1].id, status: "approved", userId: "local" });
  const assets = (await store.listAssets({ ...scope, itemId: item.id })).reverse();

  const now = new Date("2026-12-21T14:03:11.123Z");
  const folder = journalFolder(article, { journal: settings.journal, settings, item, assets, now });
  assert.equal(folder.url, `https://dgtlinfluence.com/articles/${article.slug}/`);
  assert.deepEqual(Object.keys(folder.files).sort(), ["article.json", "media/social/01-post.jpg", "media/social/02-quote-card.jpg"]);
  for (const name of Object.keys(folder.files).filter((n) => n.endsWith(".jpg"))) assert.equal(folder.files[name].subarray(0, 3).toString("hex"), "ffd8ff", name);
  assert.deepEqual(folder.media.map((m) => [m.assetId, m.url]), [
    [made[0].id, `https://dgtlinfluence.com/articles/${article.slug}/media/social/01-post.jpg`],
    [made[1].id, `https://dgtlinfluence.com/articles/${article.slug}/media/social/02-quote-card.jpg`]
  ]);

  const manifest = JSON.parse(folder.files["article.json"].toString("utf8"));
  assert.deepEqual(manifest, folder.manifest);
  assert.equal(manifest.slug, article.slug);
  assert.equal(manifest.status, "published");
  assert.equal(manifest.datePublished, "2026-12-21T14:03:11+00:00");
  assert.equal(manifest.dateModified, manifest.datePublished);
  assert.equal(manifest.author, "DGTL Influence");
  assert.ok(!("words" in manifest), "the word count is the app's own bookkeeping");
  assert.deepEqual(manifest.origin, { engine: "culture-engine", desk: "influence-journal", itemId: item.id, articleId: article.id });
  assert.deepEqual(manifest.social.map((s) => [s.file, s.type, s.caption]), [
    ["media/social/01-post.jpg", "post", "Watch time is the new metric."],
    ["media/social/02-quote-card.jpg", "quote_card", "Only LinkedIn copy."]
  ]);
  assert.equal(manifest.social[0].hashtags, "#creators");
  // Only keys the journal's builder reads or ignores by contract.
  assert.deepEqual(Object.keys(manifest).sort(), ["author", "body", "dateModified", "datePublished", "dek", "description", "faq", "origin", "section", "slug", "social", "sources", "status", "tags", "title"]);

  // A re-export keeps the first date and moves the modified one.
  const exported = await store.markArticleExported({ ...scope, id: article.id, at: now });
  assert.equal(exported.status, "exported");
  const later = journalFolder(exported, { journal: settings.journal, settings, item, assets: [], publishedAt: exported.publishedAt, now: new Date("2026-12-24T09:00:00Z") });
  assert.equal(later.manifest.datePublished, "2026-12-21T14:03:11+00:00");
  assert.equal(later.manifest.dateModified, "2026-12-24T09:00:00+00:00");
  assert.deepEqual(Object.keys(later.files), ["article.json"]);

  // The window's download is the same folder under its slug.
  const zipped = journalZip(folder);
  assert.equal(zipped.subarray(0, 2).toString("latin1"), "PK");
  assert.ok(zipped.includes(Buffer.from(`${article.slug}/article.json`)));
  assert.ok(zipped.includes(Buffer.from(`${article.slug}/media/social/01-post.jpg`)));
  assert.equal(typeof inflateRawSync, "function");

  assert.throws(() => journalFolder(article, { journal: null, settings, item, assets }), (e) => e.code === "no_journal");
});

test("the MCP server has the four article tools, and only two of them write an article's words", () => {
  const names = TOOLS.map((t) => t.name);
  for (const name of ["culture_articles", "culture_write_article", "culture_review_article", "culture_publish_article"]) assert.ok(names.includes(name), name);
  const write = TOOLS.find((t) => t.name === "culture_write_article");
  assert.deepEqual(write.inputSchema.required, ["item_id", "title", "dek", "description", "body", "sources"]);
  assert.deepEqual(write.inputSchema.properties.body.items.properties.type.enum, [...ARTICLE_BLOCKS]);
  assert.match(TOOLS.find((t) => t.name === "culture_publish_article").description, /Nothing is uploaded or posted/);
});

test("a graphic's words are rewritten only in Review, and the tool list keeps that out of the chat", async () => {
  const { item } = await store.createItem({ ...scope, item: { title: "Copy story", canonical_url: "https://news.example/copy", content_hash: "copy-1", source_name: "Example News" } });
  const [post, carousel] = await store.createAssets({
    ...scope,
    itemId: item.id,
    packageId: "pkg_copy",
    assets: [
      { asset_type: "post", template_key: "dgtl_signal", title: "Post", hook: "Lifted headline", payload: { hook: "Lifted headline", angle: "Lifted line.", franchise_name: "The Signal" }, captions: { instagram: "c" } },
      { asset_type: "carousel", template_key: "dgtl_carousel", title: "Carousel", hook: "Lifted", payload: { cover_hook: "Lifted", slides: [{ kind: "beat", heading: "", body: "Lifted." }], cta: "Old?" }, captions: {} }
    ]
  });
  const next = await store.updateAssetCopy({ ...scope, id: post.id, copy: { hook: "Our own headline", angle: "Our own line." } });
  assert.equal(next.payload.hook, "Our own headline");
  assert.equal(next.payload.angle, "Our own line.");
  assert.equal(next.payload.franchise_name, "The Signal", "fields not given stay");
  assert.equal(next.hook, "Our own headline");
  assert.equal(next.status, "needs_review");
  const deck = await store.updateAssetCopy({ ...scope, id: carousel.id, copy: { cover_hook: "New cover", slides: [{ heading: "One", body: "First." }, { kind: "stat", heading: "10", body: "Creators." }] } });
  assert.deepEqual(deck.payload.slides, [{ kind: "beat", heading: "One", body: "First." }, { kind: "stat", heading: "10", body: "Creators." }]);
  assert.equal(deck.payload.cta, "Old?");
  assert.equal(deck.hook, "New cover");

  await store.updateAsset({ ...scope, id: post.id, status: "approved", userId: "local" });
  await assert.rejects(store.updateAssetCopy({ ...scope, id: post.id, copy: { hook: "After approval" } }), (e) => e.code === "copy_locked" && e.status === 409);
  assert.equal((await store.getAsset({ ...scope, id: post.id })).payload.hook, "Our own headline");
  assert.equal(await store.updateAssetCopy({ teamId: "local", tenantId: "dgtl-group", id: post.id, copy: { hook: "Other desk" } }), null);
  await assert.rejects(store.updateAssetCopy({ ...scope, id: carousel.id, copy: { title: "x" } }), (e) => e.code === "invalid_copy");

  const { CHAT_DESK_TOOLS } = await import("../lib/chatTools.js");
  assert.ok(TOOLS.some((t) => t.name === "culture_edit_copy"));
  assert.ok(!CHAT_DESK_TOOLS.includes("culture_edit_copy"), "widening the chat is the owner's call");
});
