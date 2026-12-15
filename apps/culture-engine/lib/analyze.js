// Culture Engine — summarize and score one item for one tenant's lane.
//
// Two separate single-purpose steps (never one mega-prompt): the summary is
// written first, then scored. Scoring dimensions come from the tenant's
// settings; the host computes the weighted final score and the
// recommendation, so a model can never talk an item past the safety gate.

import { runCultureStep } from "./ai.js";
import { excerpt, leadSentences } from "./normalize.js";
import { deskRulesBlock } from "./settings.js";
import { videoContext, videoFacts } from "./video.js";

const clamp10 = (n) => Math.max(0, Math.min(10, Math.round(Number(n) || 0)));

function itemText(item, summary) {
  return ` ${item.title || ""} ${item.raw_excerpt || ""} ${item.raw_text || ""} ${(item.category_tags || []).join(" ")} ${summary?.short_summary || ""} `.toLowerCase();
}

function hits(text, words) {
  let n = 0;
  for (const word of words) if (word && text.includes(word)) n += 1;
  return n;
}

const humanize = (key) => String(key || "").replace(/_/g, " ");

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

export const SUMMARY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["short_summary", "key_points", "why_it_matters", "visual_notes", "quote_candidates", "angles", "risk_notes", "time_sensitive"],
  properties: {
    short_summary: { type: "string" },
    key_points: { type: "array", items: { type: "string" } },
    why_it_matters: { type: "string" },
    visual_notes: { type: "string" },
    quote_candidates: { type: "array", items: { type: "string" } },
    angles: { type: "array", items: { type: "string" } },
    risk_notes: { type: "string" },
    time_sensitive: { type: "boolean" }
  }
};

export function summarySystem(settings) {
  return `You are a junior editor on ${settings.brand.name}'s ${settings.desk}. The desk covers: ${settings.lane.join("; ")}. Its audience: ${settings.audience}.
Summarize ONE item for a social editor: what happened, who is involved, why this audience should care, what could carry a graphic, whether it is time-sensitive, and any risks.
Be concise and factual. Never invent facts, numbers, names or quotes that are not in the source. quote_candidates are exact lines from the source only (empty if none). Mark uncertainty plainly.${deskRulesBlock(settings)}`;
}

export function heuristicSummary(item, settings) {
  const title = item.title || "Untitled item";
  const body = leadSentences(item.raw_text || item.raw_excerpt || "", 240);
  const cats = (item.category_tags || []).map(humanize);
  return {
    short_summary: body ? `${title}. ${body}`.slice(0, 320) : title,
    key_points: [title, item.video?.platform ? videoContext(item.video, item) : item.source_name ? `Reported by ${item.source_name}` : "Imported manually", cats.length ? `Lane: ${cats.join(", ")}` : "Untagged"].filter(Boolean),
    why_it_matters: whyItMatters(item, cats, settings),
    visual_notes: "Typographic card in house style. The source's own image is reference only and never published.",
    quote_candidates: [],
    angles: settings.franchises.slice(0, 3).map((f) => f.name),
    risk_notes: "Heuristic summary (no AI configured). Verify facts and attribution before publishing.",
    time_sensitive: false
  };
}

// Without a model, say what actually ties the story to the desk: the words the
// advisor matched, not a category name copied from the source's tags.
function whyItMatters(item, cats, settings) {
  const terms = (item.gate?.terms || []).slice(0, 3);
  if (item.gate?.verdict === "pass" && terms.length) {
    return `Names ${terms.map((t) => `"${t}"`).join(", ")}, which ${settings.brand.name}'s desk covers${cats.length ? ` (${cats.slice(0, 2).join(", ")})` : ""}. Read the original before packaging it.`;
  }
  return cats.length
    ? `A ${cats[0]} story for ${settings.brand.name}'s audience. Read the original before packaging it.`
    : `Possible fit for ${settings.brand.name}'s lane. Read the original before packaging it.`;
}

export async function summarizeItem(item, settings, deps = {}) {
  const prompt = `ITEM
Title: ${item.title || ""}
Source: ${item.source_name || ""} (${item.source_type || ""})
URL: ${item.original_url || ""}
Published: ${item.published_at || "unknown"}
Categories: ${(item.category_tags || []).join(", ")}${item.video?.platform ? `\nFormat: a video. ${videoFacts(item.video, item)} The body is what its creator wrote under it; what is on screen and what is said in it are not known.` : ""}
Body:
${excerpt(item.raw_text || item.raw_excerpt || "", 2500)}`;
  const result = await runCultureStep({
    system: summarySystem(settings),
    prompt,
    schema: SUMMARY_SCHEMA,
    mock: () => heuristicSummary(item, settings),
    ...deps
  });
  const fallback = heuristicSummary(item, settings);
  const data = result.data || {};
  const summary = {};
  for (const key of Object.keys(fallback)) {
    const value = data[key];
    summary[key] = Array.isArray(fallback[key]) ? (Array.isArray(value) ? value.map(String).slice(0, 8) : fallback[key]) : typeof fallback[key] === "boolean" ? Boolean(value) : String(value ?? fallback[key]);
  }
  return { summary, model: result.model };
}

// ---------------------------------------------------------------------------
// Score
// ---------------------------------------------------------------------------

// Dimensions the model scores. Freshness comes from the date and max_of from
// other dimensions, so neither is asked of the model.
const modelScored = (settings) => settings.dimensions.filter((d) => d.kind !== "freshness" && d.kind !== "max_of");

export function scoreSchema(settings) {
  const properties = Object.fromEntries(modelScored(settings).map((d) => [d.key, { type: "integer", minimum: 0, maximum: 10 }]));
  return {
    type: "object",
    additionalProperties: false,
    required: ["subscores", "explanation"],
    properties: {
      subscores: { type: "object", additionalProperties: false, required: Object.keys(properties), properties },
      explanation: { type: "string" },
      // The advisor's second opinion (lib/advisor.js applyModelRead): it can only hold a pick back.
      story_type: { type: "string", enum: ["story", "sponsored", "deal", "roundup", "listing", "housekeeping", "podcast"] },
      on_lane: { type: "boolean" }
    }
  };
}

export function scoreSystem(settings) {
  const lines = modelScored(settings).map((d) => `- ${d.key}: ${d.label}`).join("\n");
  return `You score how well ONE content item fits ${settings.brand.name}'s ${settings.desk} (lane: ${settings.lane.join("; ")}; audience: ${settings.audience}).
Give each dimension an integer 0-10:
${lines}
brand_safety and rights_safety are 10 when clean and LOW when there is risk (crime, tragedy, allegations, rumours, explicit content, harassment; content the desk could not legally show).
Do not reward hype. If safety is low, say so plainly in the explanation. The host computes the final score and the recommendation.
Also say what the item is (story_type): story (news, a feature, an interview), sponsored, deal (a gift guide or shopping pick), roundup (a newsletter or digest), listing (an event or session listing), housekeeping (the publisher's news about itself) or podcast; and on_lane: false when it is not about the desk's lane at all.${settings.rules?.length ? `\nbrand_safety is LOW (4 or under) when the item would break one of these desk rules:${deskRulesBlock(settings).replace(/^\n[^\n]*/, "")}` : ""}`;
}

function freshness(item, now) {
  if (!item.published_at) return 5;
  const days = (now - new Date(item.published_at).getTime()) / 86_400_000;
  if (!Number.isFinite(days)) return 5;
  return days <= 2 ? 10 : days <= 7 ? 8 : days <= 14 ? 6 : days <= 30 ? 4 : 2;
}

/** Deterministic 0-10 subscores from the tenant's keyword config. */
export function heuristicSubscores(item, summary, settings, { now = Date.now() } = {}) {
  const text = itemText(item, summary);
  const cats = item.category_tags || [];
  const riskHits = hits(text, settings.riskKeywords);
  const sub = {};
  for (const d of settings.dimensions) {
    if (d.kind === "freshness") sub[d.key] = freshness(item, now);
    else if (d.kind === "brand_safety") sub[d.key] = clamp10(10 - riskHits * 2);
    else if (d.kind === "rights_safety") {
      sub[d.key] = item.source_type === "social_tracker" ? 5 : item.rights_risk_level === "high" ? 5 : item.thumbnail_url ? 7 : 9;
    } else if (d.kind === "keywords") {
      const categoryMatch = d.categories.some((c) => cats.includes(c));
      sub[d.key] = clamp10(d.base + hits(text, d.keywords) * d.hitWeight + (categoryMatch ? d.categoryBoost : 0) + (item.thumbnail_url ? d.thumbnailBonus : 0));
    }
  }
  for (const d of settings.dimensions) {
    if (d.kind === "max_of") sub[d.key] = Math.max(0, ...d.maxOf.map((key) => sub[key] ?? 0));
  }
  return sub;
}

/** Weighted 0-100 score and the gated recommendation. */
export function computeFinal(subscores, settings) {
  let total = 0;
  for (const d of settings.dimensions) total += (clamp10(subscores[d.key]) / 10) * d.weight;
  const final_score = Math.max(0, Math.min(100, Math.round(total)));
  // Risk gates, it never just subtracts: a low-safety item goes to a person.
  const lowSafety = settings.dimensions.some((d) => (d.kind === "brand_safety" || d.kind === "rights_safety") && clamp10(subscores[d.key]) <= 4);
  const { generate, draft, watchlist } = settings.thresholds;
  let recommendation;
  if (lowSafety) recommendation = "needs_human_review";
  else if (final_score >= generate) recommendation = "generate";
  else if (final_score >= draft) recommendation = "draft";
  else if (final_score >= watchlist) recommendation = "watchlist";
  else recommendation = "archive";
  return { final_score, recommendation, low_safety: lowSafety };
}

export async function scoreItem(item, summary, settings, deps = {}) {
  const baseline = heuristicSubscores(item, summary, settings, deps);
  const prompt = `Score this item.
Title: ${item.title || ""}
Source: ${item.source_name || ""}
Categories: ${(item.category_tags || []).join(", ")}
Summary: ${summary?.short_summary || ""}
Why it matters: ${summary?.why_it_matters || ""}
Risk notes: ${summary?.risk_notes || ""}`;
  const result = await runCultureStep({
    system: scoreSystem(settings),
    prompt,
    schema: scoreSchema(settings),
    mock: () => ({ subscores: baseline, explanation: "Heuristic score (no AI configured): keyword fit against this desk's lane, freshness and safety signals." }),
    ...deps
  });
  const fromModel = result.data?.subscores || {};
  const subscores = {};
  for (const d of settings.dimensions) {
    // Freshness and max_of are always the host's; anything missing falls back.
    const own = d.kind === "freshness" || d.kind === "max_of" ? undefined : fromModel[d.key];
    subscores[d.key] = typeof own === "number" ? clamp10(own) : baseline[d.key];
  }
  for (const d of settings.dimensions) {
    if (d.kind === "max_of") subscores[d.key] = Math.max(0, ...d.maxOf.map((key) => subscores[key] ?? 0));
  }
  const { final_score, recommendation } = computeFinal(subscores, settings);
  return {
    subscores,
    final_score,
    recommendation,
    explanation: String(result.data?.explanation || "Scored from subscores with this desk's weighting."),
    model: result.model,
    // Only a model's read: the heuristic has nothing to add to the advisor's own.
    read: result.data && (result.data.story_type || typeof result.data.on_lane === "boolean") && !/heuristic|mock/.test(String(result.model || ""))
      ? { story_type: result.data.story_type, on_lane: result.data.on_lane, note: "" }
      : null
  };
}
