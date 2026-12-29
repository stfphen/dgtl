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
import { applyModelRead, feedStanding, findCluster, finishedGate, reviewItem } from "./advisor.js";
import { FINISHED_SOURCE } from "./finished.js";
import { scoreItem, summarizeItem } from "./analyze.js";
import { isSocialPost, personNames } from "./social.js";
import { canonicalizeUrl, contentHash } from "./normalize.js";
import { generatePackage } from "./package.js";
import { assetPhotos, photoAttribution, photoOnDisk, saveVideoCover } from "./media.js";
import { SOURCES } from "./photoSources.js";
import { layoutList, packFor, templateKeyFor } from "./render.js";
import { FETCHED_SOURCE_TYPES, fetchForSource, fetchManual } from "./sources.js";
import * as store from "./store.js";
import { isSocialVideo, readVideo, recogniseVideo, videoCoverPhoto, videoDraft, videoRecord } from "./video.js";

const PACKAGE_RECOMMENDATIONS = new Set(["generate", "draft"]);

/**
 * The rights note for a graphic: what it uses and how to credit it. `photo` is
 * the cover's; `slidePhotos` the later frames' own (a carousel whose every
 * frame carries a photo), each credited with its slide number.
 */
export function rightsNotesFor(item, asset, photo = asset?.photo, slidePhotos = asset?.slide_photos) {
  const all = assetPhotos({ photo, slide_photos: slidePhotos });
  const several = all.length > 1;
  const notes = [];
  if (!all.length) notes.push("Original typographic graphic in house style: no third-party imagery.");
  for (const { slide, photo: p } of all.filter((x) => x.photo.license === "owned")) {
    // A photo from ClipVault is whatever file sat in a folder it watches: a client's shoot and a
    // download are in there with the desk's own work, and nobody has written down who is in it.
    if (p.provider === "clipvault") {
      notes.push(
        `${several ? `Slide ${slide} uses` : "Uses"} a photo from ClipVault ("${p.title}"): no credit is drawn. ClipVault does not record whose a photo is or who is pictured: confirm it is ${p.source}'s to use and that everyone in it has agreed before it goes out.`
      );
      continue;
    }
    notes.push(
      `${several ? `Slide ${slide} uses` : "Uses"} ${p.source}'s own footage ("${p.title}"): no credit needed.` +
        (p.pictured ? ` It shows ${p.pictured}. Use it behind ${p.source}'s own stories, never as if that person were the subject of someone else's news.` : "")
    );
  }
  // A video's own cover frame (lib/video.js), which the person importing the link asked for.
  const frames = all.filter((x) => x.photo.license === "source");
  for (const { slide, photo: p } of frames) {
    notes.push(
      `${several ? `Slide ${slide} uses` : "Uses"} the cover frame of ${p.creator ? `${p.creator}'s` : "the"} ${p.source} video. ` +
        "It is the creator's, not a licensed photo: publish it only if the video is yours or its creator has agreed, and keep the credit on the graphic."
    );
  }
  const stock = all.filter((x) => x.photo.license !== "owned" && x.photo.license !== "source");
  // A museum's or NASA's image is public domain, not stock: say which it is.
  // An archive image under CC BY (Wellcome's) is licensed, not public domain.
  const archive = (p) => SOURCES[p.provider]?.kind === "archive";
  const kinds = new Set(stock.map((x) => (!archive(x.photo) ? "stock" : x.photo.license === "by" ? "licensed" : "archive")));
  const noun =
    kinds.has("archive") && kinds.size > 1
      ? ["licensed or public-domain image", "licensed and public-domain images"]
      : kinds.has("archive")
        ? ["public-domain image", "public-domain images"]
        : kinds.has("licensed")
          ? ["licensed image", "licensed images"]
          : ["licensed stock photo", "licensed stock photos"];
  if (stock.length === 1 && !several) notes.push(`Uses a ${noun[0]}. Credit it when you post: ${photoAttribution(stock[0].photo)}`);
  else if (stock.length) {
    notes.push(`Uses ${stock.length} ${noun[stock.length === 1 ? 0 : 1]}, each on its own slide. Credit every one when you post: ${stock.map(({ slide, photo: p }) => `slide ${slide}: ${photoAttribution(p)}`).join(" ")}`);
  }
  const from = (...keys) => stock.some((x) => keys.includes(x.photo.provider));
  if (from("openverse")) notes.push("Openverse does not verify licences: check each photo's source page before publishing.");
  if (from("pexels", "pixabay")) notes.push("Pexels and Pixabay photos: never show a recognisable person in a bad light or as if they endorse the post, and keep any brand or logo in the frame from looking like a sponsor.");
  if (from("smithsonian", "cleveland", "met", "wellcome")) notes.push("A museum image shows a historical artwork, object or record: never let it pass for the work, place or person the story is about.");
  if (from("wellcome")) {
    const ccBy = stock.some((x) => x.photo.provider === "wellcome" && x.photo.license === "by");
    notes.push(
      "Wellcome Collection images can show real patients, bodies and medical procedures, and some carry the attitudes of their time: never let a patient stand for someone else's illness or story, keep anyone identifiable out of anything promotional, and read the work's catalogue page before posting." +
        (ccBy ? " Its CC BY images must carry their credit wherever they are posted: that is a condition of the licence." : "")
    );
  }
  if (from("nasa")) notes.push("NASA imagery: never imply NASA endorses the post, and keep NASA's logos and identifiable NASA staff out of anything promotional.");
  if (stock.length) notes.push(`${kinds.has("stock") ? "A stock photo" : "An archive image"} is matched by keywords: check that no one pictured passes for a person the story names.`);
  if (item.source_name) notes.push(`Attribute ${item.source_name} in the caption.`);
  if (item.thumbnail_url && !frames.length) notes.push("The source's image is kept as reference only and is not cleared to publish.");
  if (asset.quote_unverified) notes.push("The model offered a direct quote that is not verbatim in the source: shown as a paraphrase. Check it.");
  if (item.source_type === "social_tracker" || isSocialPost(item.original_url)) notes.push(frames.length ? "Social post: commentary and a link, never the video itself." : "Social post: commentary and link reference only, never repost the media.");
  return notes.join(" ");
}

/**
 * The advisor's call on a draft before it is stored: is it a story, is it on
 * this desk's topics, has another source already brought it in. `recent` is
 * the desk's picks of the last few days (lib/advisor.js findCluster).
 */
export function gateDraft(source, draft, settings, { recent = [], manual = false, standing = null } = {}) {
  const sourceNames = [source?.name, source?.defaultAttribution].filter(Boolean);
  const cluster = settings.gate?.enabled === false ? null : findCluster(draft, recent, { hours: settings.gate?.clusterHours ?? 72 });
  // A followed person's feed is judged by whether it is theirs, not by how often it fits.
  const t = source?.tracks;
  const tracks = t ? { ...t, platform: source.platform, names: t.person ? personNames(t.person, t.aliases) : [] } : null;
  const own = tracks ? null : standing;
  return reviewItem(draft, settings, { cluster, manual, tracks, trusted: own === "trusted", doubted: own === "doubted", sourceNames, sourceTags: source?.categoryTags || [] });
}

/**
 * Normalize one raw draft and insert it unless the tenant already has it.
 * With `review.settings` the advisor reads it first: its categories come from
 * the story's own words (plus any a person typed in), never from the feed's tags.
 */
export async function ingestDraft({ teamId, tenantId }, source, draft, review = null) {
  const canonical_url = canonicalizeUrl(draft.original_url);
  const hash = contentHash({ title: draft.title, canonical_url, raw_excerpt: draft.raw_excerpt });
  const gate = review?.settings ? gateDraft(source, { ...draft, canonical_url }, review.settings, review) : null;
  const tags = gate ? [...new Set([...(review.manual ? draft.category_tags || [] : []), ...gate.categories])] : draft.category_tags || source?.categoryTags || [];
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
      category_tags: tags,
      region: (source?.regionTags || [])[0] || null,
      gate,
      cluster_id: gate?.clusterOf?.id || null
    }
  });
}

export async function analyzeItem({ teamId, tenantId }, item, settings, deps = {}) {
  const { summary, model: summaryModel } = await summarizeItem(item, settings, deps);
  const score = await scoreItem(item, summary, settings, deps);
  const model = summaryModel === score.model ? score.model : `${summaryModel} / ${score.model}`;
  await store.saveAnalysis({ teamId, tenantId, itemId: item.id, summary, score, model });
  await store.setItemStatus({ teamId, tenantId, id: item.id, status: score.recommendation === "needs_human_review" ? "needs_review" : "scored" });
  // A model that reads a pick as not a story, or off the lane, holds it for a person.
  const gate = applyModelRead(item.gate || null, score.read);
  if (gate && gate !== item.gate) await store.setItemGate({ teamId, tenantId, id: item.id, gate, clusterId: item.clusterId || null });
  return { summary, score, gate };
}

/**
 * Build one package for an item: every configured asset type, captioned, in
 * the review queue. Analyzes the item first if it has not been. `assetTypes`
 * narrows the package to some of the desk's types (an import that asked for
 * only a carousel, say). A story from a video link whose cover frame was asked
 * for gets it on every graphic that has a photo slot.
 */
export async function packageItem({ teamId, tenantId }, itemId, settings, deps = {}, { assetTypes = null } = {}) {
  let item = await store.getItem({ teamId, tenantId, id: itemId });
  if (!item) throw new store.CultureError("item_not_found", "Item not found.", 404);
  // Finished graphics came in as made: there is no story text to write new ones from.
  if (item.source_type === FINISHED_SOURCE) throw new store.CultureError("finished_story", "These graphics were imported finished, so the engine does not make new ones for them.", 409);
  if (!item.analysis) {
    await analyzeItem({ teamId, tenantId }, item, settings, deps);
    item = await store.getItem({ teamId, tenantId, id: itemId });
  }
  const wanted = Array.isArray(assetTypes) ? settings.assetTypes.filter((type) => assetTypes.includes(type)) : [];
  const pkg = await generatePackage(item, item.analysis.summary, wanted.length ? { ...settings, assetTypes: wanted } : settings, deps);
  const packageId = `pkg_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const cover = item.video?.useCover ? videoCoverPhoto(item) : null;
  // The cover goes where a template's standard layout takes a photo. A card
  // whose photo is an opt-in layout (a quote's backdrop, a slash_bar split)
  // stays typographic; Use video cover on the card still puts it there.
  const pack = packFor(settings);
  const coverTemplate = (key) => pack.PHOTO_TEMPLATES.includes(key) && layoutList(pack, key)[0].photo !== "none";
  const assets = pkg.assets.map((a) => {
    const template_key = templateKeyFor(settings, a.asset_type, a.format);
    const photo = cover && coverTemplate(template_key) ? cover : null;
    return {
      asset_type: a.asset_type,
      template_key,
      franchise: pkg.franchise.key,
      target_signal: a.target_signal,
      title: a.title,
      hook: a.hook || a.cover_hook || a.quote,
      // "auto": the graphic's layout rotates among its template's layouts (lib/render.js resolveLayout).
      payload: { ...a, captions: undefined, franchise_name: pkg.franchise.name, hero_angle: pkg.hero_angle, layout: "auto", ...(photo ? { photo } : {}) },
      captions: { ...a.captions, hashtags: a.hashtags.join(" ") },
      rights_notes: rightsNotesFor(item, a, photo),
      model: pkg.model
    };
  });
  const created = await store.createAssets({ teamId, tenantId, itemId, packageId, assets });
  await store.setItemStatus({ teamId, tenantId, id: itemId, status: "draft_ready" });
  return { packageId, franchise: pkg.franchise.name, heroAngle: pkg.hero_angle, assets: created };
}

function emptyTally() {
  return { sourcesChecked: 0, itemsFound: 0, itemsCreated: 0, itemsScored: 0, itemsFiltered: 0, packagesGenerated: 0, errors: [] };
}

// ctx: { recent } the desk's picks so far (grows during the run, so two feeds
// carrying the same story in one pull still cluster), { analysed } AI reads
// spent, { records } each source's record with the advisor (lib/store.js sourceRecords).
async function pullSource(scopeIds, source, settings, tally, candidates, deps, ctx = { recent: [], analysed: 0, records: {} }) {
  const standing = feedStanding(ctx.records?.[source.id]);
  tally.sourcesChecked += 1;
  try {
    const drafts = await fetchForSource({ url: source.url, name: source.name, source_type: source.sourceType }, { limit: settings.maxItemsPerSource, ...deps });
    tally.itemsFound += drafts.length;
    for (const draft of drafts) {
      try {
        const { item, duplicate } = await ingestDraft(scopeIds, source, draft, { settings, recent: ctx.recent, standing });
        if (duplicate) continue;
        tally.itemsCreated += 1;
        const picked = !item.gate || item.gate.verdict === "pass";
        // Only a pick spends an AI read; whatever the advisor held or filtered
        // out is scored by the heuristic, so it can still be looked at.
        const budget = picked && ctx.analysed < settings.maxAnalysedPerRun ? deps : { ...deps, mode: "mock" };
        if (budget === deps) ctx.analysed += 1;
        const { score, gate } = await analyzeItem(scopeIds, { ...item, rights_risk_level: source.rightsRiskLevel }, settings, budget);
        tally.itemsScored += 1;
        const still = picked && (!gate || gate.verdict === "pass");
        if (!still) tally.itemsFiltered += 1;
        if (still && item.gate) ctx.recent.push({ id: item.id, title: item.title, source_name: item.source_name, published_at: item.published_at, discoveredAt: item.discoveredAt });
        if (still && PACKAGE_RECOMMENDATIONS.has(score.recommendation)) candidates.push({ id: item.id, score: score.final_score, sourceId: source.id });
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

/**
 * The run's best picks, at most `gate.perSourcePerRun` from any one feed, so a
 * busy feed cannot fill the review queue on its own.
 */
export function pickCandidates(candidates, settings, limit = settings.maxPackagesPerRun) {
  const cap = settings.gate?.enabled === false ? Infinity : settings.gate?.perSourcePerRun ?? Infinity;
  const perSource = new Map();
  const best = [];
  for (const c of [...candidates].sort((a, b) => b.score - a.score)) {
    if (best.length >= limit) break;
    const key = c.sourceId || c.id;
    if ((perSource.get(key) || 0) >= cap) continue;
    perSource.set(key, (perSource.get(key) || 0) + 1);
    best.push(c);
  }
  return best;
}

async function packageCandidates(scopeIds, candidates, settings, tally, deps, limit = settings.maxPackagesPerRun) {
  const best = pickCandidates(candidates, settings, limit);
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
    const [recent, records] = await Promise.all([store.recentPicks({ teamId, tenantId, hours: settings.gate?.clusterHours ?? 72 }), store.sourceRecords({ teamId, tenantId })]);
    const ctx = { recent, analysed: 0, records };
    for (const source of sources.filter((s) => FETCHED_SOURCE_TYPES.includes(s.sourceType))) {
      await pullSource(scopeIds, source, settings, tally, candidates, deps, ctx);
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
 * A video link as a story draft (lib/video.js). The platform is read once,
 * unless the browser extension already sent what the page showed. A video
 * nothing could be read from still imports when the person typed its headline
 * or its text; with neither there is no story, and the reason is the error.
 */
async function videoStory(ref, input, deps) {
  if (input.fetchPage === false) {
    const draft = await fetchManual({ ...input, url: ref.short ? input.url : ref.url }, deps);
    return { draft: { ...draft, video: videoRecord(ref, { author: input.author }) }, social: input.social === true || isSocialVideo(ref), video: null };
  }
  const video = await readVideo(ref, deps);
  const typed = Boolean(String(input.title || "").trim() || String(input.raw_text || "").trim());
  if (!video.readable && !typed) throw new store.CultureError("video_unreadable", video.note || "That video could not be read. Paste its caption as the text.", 422, "text");
  return { draft: videoDraft(video, input), social: isSocialVideo(video), video };
}

/**
 * The cover frame of a story's video as the photo for one graphic, asked for
 * after the import: fetched now when the story does not hold it (it came in
 * without it, or the file was lost). Whether later packages draw it is not
 * changed. Returns { item, photo }.
 */
export async function videoCoverFor({ teamId, tenantId }, item, deps = {}) {
  if (!item?.video?.platform) throw new store.CultureError("not_a_video", "This story did not come from a video link.", 409);
  const held = videoCoverPhoto(item);
  if (held && photoOnDisk(held)) return { item, photo: held };
  const ref = recogniseVideo(item.video.url || item.original_url);
  const video = ref ? await readVideo(ref, deps) : null;
  const saved = video?.coverUrls?.length ? await saveVideoCover(`${item.video.platform}-${item.video.id || item.id}`, video.coverUrls, deps) : null;
  if (!saved) throw new store.CultureError("cover_unavailable", video?.note || "The video's cover frame could not be fetched.", 502);
  const updated = (await store.setItemVideo({ teamId, tenantId, id: item.id, video: { ...item.video, cover: saved } })) || item;
  return { item: updated, photo: videoCoverPhoto(updated) };
}

/**
 * One pasted link. Packaged straight away unless the safety gate flags it, in
 * which case it waits in the feed for a person to decide. The advisor still
 * reads it (its notes show in the feed) but never filters out what a person
 * chose to bring in.
 *
 * A link to a video is read as one. `input.use_cover` asks for its cover frame
 * on the graphics, and `assetTypes` for only some of the desk's formats.
 * `notes` says what a person should know about the read (a description the
 * platform did not show, a cover that could not be fetched).
 */
export async function importLink({ teamId, tenantId, settings, input, generate = true, assetTypes = null, deps = {} }) {
  const scopeIds = { teamId, tenantId };
  const ref = recogniseVideo(input.url);
  const { draft, social, video } = ref ? await videoStory(ref, input, deps) : { draft: await fetchManual(input, deps), social: input.social === true, video: null };
  // A person's social post (a TikTok, a Reel, or one captured by the browser
  // extension) keeps the social rights treatment: commentary and a link only.
  const manualSource = { sourceType: social ? "social_tracker" : "manual", categoryTags: Array.isArray(input.category_tags) ? input.category_tags : [] };
  const ingested = await ingestDraft(scopeIds, manualSource, {
    ...draft,
    source_name: input.source_name || draft.source_name || draft.author_or_channel || hostOf(input.url),
    category_tags: manualSource.categoryTags
  }, { settings, manual: true, recent: await store.recentPicks({ teamId, tenantId, hours: settings.gate?.clusterHours ?? 72 }) });
  if (ingested.duplicate) return { item: ingested.item, duplicate: true, packaged: null };
  let item = ingested.item;
  const notes = [];
  if (video?.note) notes.push(video.note);
  if (input.use_cover === true && item.video) {
    // Fetched now, while the platform's address for it is fresh, and kept with
    // the story: the graphics may be made later, from the Feed.
    const saved = video?.coverUrls?.length ? await saveVideoCover(`${item.video.platform}-${item.video.id || item.id}`, video.coverUrls, deps) : null;
    if (saved) item = (await store.setItemVideo({ ...scopeIds, id: item.id, video: { ...item.video, cover: saved, useCover: true } })) || item;
    else notes.push("The video's cover frame could not be fetched, so the graphics are typographic.");
  }
  const { score } = await analyzeItem(scopeIds, item, settings, deps);
  let packaged = null;
  if (generate && score.recommendation !== "needs_human_review") packaged = await packageItem(scopeIds, item.id, settings, deps, { assetTypes });
  return { item: await store.getItem({ ...scopeIds, id: item.id }), duplicate: false, packaged, recommendation: score.recommendation, ...(notes.length ? { notes } : {}) };
}

/**
 * Run the advisor again over everything a desk already holds: after the
 * advisor itself changed, or the desk's topics did. Oldest first, so the first
 * source to carry a story keeps it and later copies cluster under it.
 *
 * - A person's call stands: anything kept, and anything archived, keeps its status.
 * - A story already packaged keeps its graphics and its score.
 * - A story the heuristic scored is scored again, since its categories changed.
 * - Nothing is deleted or archived: filtered-out stories stay in the feed's
 *   "Filtered out" view, a click from being kept.
 */
export async function regateItems({ teamId, tenantId, settings, deps = {} }) {
  const items = await store.itemsForReview({ teamId, tenantId });
  const recent = [];
  const counts = { checked: 0, pass: 0, hold: 0, reject: 0, kept: 0, rescored: 0, changed: 0 };
  const sources = new Map((await store.listSources({ teamId, tenantId })).map((s) => [s.id, s]));
  // A story with no feed behind it (a pasted link, a capture from the browser
  // extension) was picked by a person: it is read the way importLink read it.
  const sourceOf = (item) => sources.get(item.sourceId) || (!item.sourceId ? { sourceType: item.source_type || "manual" } : null);
  // First read, without trust or clustering: how much of each feed fits.
  const records = {};
  for (const item of items) {
    if (!item.sourceId || item.source_type === "manual") continue;
    const first = item.gate?.override ? { verdict: "pass" } : gateDraft(sourceOf(item), item, settings);
    const r = (records[item.sourceId] ||= { checked: 0, passed: 0 });
    r.checked += 1;
    if (first.verdict === "pass") r.passed += 1;
  }
  for (const item of items) {
    counts.checked += 1;
    if (item.source_type === FINISHED_SOURCE) {
      // Finished graphics are the person's own: never judged, only marked as kept.
      if (!item.gate?.override) await store.setItemGate({ teamId, tenantId, id: item.id, gate: finishedGate(), categoryTags: item.category_tags || [], clusterId: null });
      counts.kept += 1;
      counts.pass += 1;
      continue;
    }
    if (item.gate?.override) {
      counts.kept += 1;
      counts.pass += 1;
      recent.push(item);
      continue;
    }
    const manual = !item.sourceId;
    const gate = gateDraft(sourceOf(item), item, settings, { recent, manual, standing: feedStanding(records[item.sourceId]) });
    const tags = [...new Set([...(manual ? item.category_tags || [] : []), ...gate.categories])];
    if (gate.verdict === "pass") recent.push(item);
    counts[gate.verdict] += 1;
    if (item.gate?.verdict !== gate.verdict) counts.changed += 1;
    await store.setItemGate({ teamId, tenantId, id: item.id, gate, categoryTags: tags, clusterId: gate.clusterOf?.id || null });
    const heuristic = !item.analysis || /heuristic|mock/.test(String(item.analysis.model || ""));
    if (heuristic && !Number(item.assetCount || 0)) {
      await analyzeItem({ teamId, tenantId }, { ...item, category_tags: tags, gate }, settings, { ...deps, mode: "mock" }).catch(() => null);
      if (item.status === "archived") await store.setItemStatus({ teamId, tenantId, id: item.id, status: "archived" });
      counts.rescored += 1;
    }
  }
  return counts;
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}
