// Culture Engine — the pipeline.
//
//   pull:     active sources -> fetch -> canonicalize + dedupe -> summarize -> score
//   package:  the best-scoring items (up to maxPackagesPerRun) -> post, quote card,
//             carousel, stat card and brief (each one the source can support)
//   review:   every asset lands in the queue as needs_review; nothing publishes itself
//
// One failing source or item never stops a run; its error is logged on the run.
// Bulk volume is bounded on purpose: each item is three AI calls (summary,
// score, package, however many assets the package holds), so a run packages at
// most `maxPackagesPerRun` items and the rest wait in the feed.

import crypto from "node:crypto";
import { scoreItem, summarizeItem } from "./analyze.js";
import { canonicalizeUrl, contentHash } from "./normalize.js";
import { generatePackage } from "./package.js";
import { photoAttribution } from "./media.js";
import { templateKeyFor } from "./render.js";
import { fetchForSource, fetchManual } from "./sources.js";
import * as store from "./store.js";

const PACKAGE_RECOMMENDATIONS = new Set(["generate", "draft"]);

export function rightsNotesFor(item, asset, photo = asset?.photo) {
  const notes = !photo
    ? ["Original typographic graphic in house style: no third-party imagery."]
    : photo.license === "owned"
      ? [
          `Uses ${photo.source}'s own footage ("${photo.title}"): no credit needed.` +
            (photo.pictured ? ` It shows ${photo.pictured}. Use it behind ${photo.source}'s own stories, never as if that person were the subject of someone else's news.` : "")
        ]
      : [`Uses a licensed stock photo. Credit it when you post: ${photoAttribution(photo)}`];
  if (photo?.provider === "openverse") notes.push("Openverse does not verify licences: check the photo's source page before publishing.");
  if (item.source_name) notes.push(`Attribute ${item.source_name} in the caption.`);
  if (item.thumbnail_url) notes.push("The source's image is kept as reference only and is not cleared to publish.");
  if (asset.quote_unverified) notes.push("The model offered a direct quote that is not verbatim in the source: shown as a paraphrase. Check it.");
  if (item.source_type === "social_tracker") notes.push("Social post: commentary and link reference only, never repost the media.");
  return notes.join(" ");
}

/** Normalize one raw draft and insert it unless the tenant already has it. */
export async function ingestDraft({ teamId, tenantId }, source, draft) {
  const canonical_url = canonicalizeUrl(draft.original_url);
  const hash = contentHash({ title: draft.title, canonical_url, raw_excerpt: draft.raw_excerpt });
  return store.createItem({
    teamId,
    tenantId,
    item: {
      ...draft,
      source_id: source?.id || null,
      source_name: draft.source_name || source?.defaultAttribution || source?.name || null,
      source_type: source?.sourceType || "manual",
      canonical_url,
      content_hash: hash,
      category_tags: draft.category_tags || source?.categoryTags || [],
      region: (source?.regionTags || [])[0] || null
    }
  });
}

export async function analyzeItem({ teamId, tenantId }, item, settings, deps = {}) {
  const { summary, model: summaryModel } = await summarizeItem(item, settings, deps);
  const score = await scoreItem(item, summary, settings, deps);
  const model = summaryModel === score.model ? score.model : `${summaryModel} / ${score.model}`;
  await store.saveAnalysis({ teamId, tenantId, itemId: item.id, summary, score, model });
  await store.setItemStatus({ teamId, tenantId, id: item.id, status: score.recommendation === "needs_human_review" ? "needs_review" : "scored" });
  return { summary, score };
}

/**
 * Build one package for an item: every configured asset type, captioned, in
 * the review queue. Analyzes the item first if it has not been.
 */
export async function packageItem({ teamId, tenantId }, itemId, settings, deps = {}) {
  let item = await store.getItem({ teamId, tenantId, id: itemId });
  if (!item) throw new store.CultureError("item_not_found", "Item not found.", 404);
  if (!item.analysis) {
    await analyzeItem({ teamId, tenantId }, item, settings, deps);
    item = await store.getItem({ teamId, tenantId, id: itemId });
  }
  const pkg = await generatePackage(item, item.analysis.summary, settings, deps);
  const packageId = `pkg_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const assets = pkg.assets.map((a) => ({
    asset_type: a.asset_type,
    template_key: templateKeyFor(settings, a.asset_type, a.format),
    franchise: pkg.franchise.key,
    target_signal: a.target_signal,
    title: a.title,
    hook: a.hook || a.cover_hook || a.quote,
    payload: { ...a, captions: undefined, franchise_name: pkg.franchise.name, hero_angle: pkg.hero_angle },
    captions: { ...a.captions, hashtags: a.hashtags.join(" ") },
    rights_notes: rightsNotesFor(item, a),
    model: pkg.model
  }));
  const created = await store.createAssets({ teamId, tenantId, itemId, packageId, assets });
  await store.setItemStatus({ teamId, tenantId, id: itemId, status: "draft_ready" });
  return { packageId, franchise: pkg.franchise.name, heroAngle: pkg.hero_angle, assets: created };
}

function emptyTally() {
  return { sourcesChecked: 0, itemsFound: 0, itemsCreated: 0, itemsScored: 0, packagesGenerated: 0, errors: [] };
}

async function pullSource(scopeIds, source, settings, tally, candidates, deps) {
  tally.sourcesChecked += 1;
  try {
    const drafts = await fetchForSource({ url: source.url, name: source.name, source_type: source.sourceType }, { limit: settings.maxItemsPerSource, ...deps });
    tally.itemsFound += drafts.length;
    for (const draft of drafts) {
      try {
        const { item, duplicate } = await ingestDraft(scopeIds, source, draft);
        if (duplicate) continue;
        tally.itemsCreated += 1;
        const budget = tally.itemsScored < settings.maxAnalysedPerRun ? deps : { ...deps, mode: "mock" };
        const { score } = await analyzeItem(scopeIds, { ...item, rights_risk_level: source.rightsRiskLevel }, settings, budget);
        tally.itemsScored += 1;
        if (PACKAGE_RECOMMENDATIONS.has(score.recommendation)) candidates.push({ id: item.id, score: score.final_score });
      } catch (error) {
        tally.errors.push({ stage: "item", source: source.name, error: String(error?.message || error).slice(0, 300) });
      }
    }
    await store.updateSource({ ...scopeIds, id: source.id, patch: { last_checked_at: new Date().toISOString(), last_error: null } });
  } catch (error) {
    const message = String(error?.message || error).slice(0, 300);
    tally.errors.push({ stage: "fetch", source: source.name, error: message });
    await store.updateSource({ ...scopeIds, id: source.id, patch: { last_checked_at: new Date().toISOString(), last_error: message } });
  }
}

async function packageCandidates(scopeIds, candidates, settings, tally, deps, limit = settings.maxPackagesPerRun) {
  const best = candidates.sort((a, b) => b.score - a.score).slice(0, limit);
  for (const candidate of best) {
    try {
      await packageItem(scopeIds, candidate.id, settings, deps);
      tally.packagesGenerated += 1;
    } catch (error) {
      tally.errors.push({ stage: "package", item: candidate.id, error: String(error?.message || error).slice(0, 300) });
    }
  }
}

/** The daily pull for one tenant (dashboard button or cron). */
export async function runPull({ teamId, tenantId, settings, trigger = "manual", sourceIds = null, run: started = null, deps = {} }) {
  const scopeIds = { teamId, tenantId };
  // A caller that answers before the run finishes creates the run row first.
  const run = started || (await store.createRun({ teamId, tenantId, trigger }));
  const tally = emptyTally();
  const candidates = [];
  try {
    let sources = await store.listSources({ teamId, tenantId, activeOnly: true });
    if (Array.isArray(sourceIds)) sources = sources.filter((s) => sourceIds.includes(s.id));
    for (const source of sources.filter((s) => s.sourceType === "rss")) {
      await pullSource(scopeIds, source, settings, tally, candidates, deps);
    }
    await packageCandidates(scopeIds, candidates, settings, tally, deps);
  } catch (error) {
    tally.errors.push({ stage: "run", error: String(error?.message || error).slice(0, 300) });
  }
  const failedSources = tally.errors.filter((e) => e.stage === "fetch").length;
  const status = tally.errors.length === 0 ? "success" : tally.sourcesChecked > failedSources ? "partial" : "failed";
  return store.finishRun({ teamId, tenantId, id: run.id, result: { ...tally, status } });
}

/**
 * One pasted link. Packaged straight away unless the safety gate flags it, in
 * which case it waits in the feed for a person to decide.
 */
export async function importLink({ teamId, tenantId, settings, input, generate = true, deps = {} }) {
  const draft = await fetchManual(input, deps);
  const manualSource = { sourceType: "manual", categoryTags: Array.isArray(input.category_tags) ? input.category_tags : [] };
  const { item, duplicate } = await ingestDraft({ teamId, tenantId }, manualSource, {
    ...draft,
    source_name: input.source_name || draft.author_or_channel || hostOf(input.url),
    category_tags: manualSource.categoryTags
  });
  if (duplicate) return { item, duplicate: true, packaged: null };
  const { score } = await analyzeItem({ teamId, tenantId }, item, settings, deps);
  let packaged = null;
  if (generate && score.recommendation !== "needs_human_review") packaged = await packageItem({ teamId, tenantId }, item.id, settings, deps);
  return { item: await store.getItem({ teamId, tenantId, id: item.id }), duplicate: false, packaged, recommendation: score.recommendation };
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}
