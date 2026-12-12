// Culture Engine — turn one scored item into a package of native assets.
//
// One source, many assets: a post, a quote card and a carousel by default
// (the tenant's `assetTypes`), each tagged with the engagement job it is built
// for (sends / saves / comments) and carrying its own platform captions.
// Copy rules every desk shares: never fabricate a quote, never state a rumour
// as fact, CTAs invite rather than command.

import { runCultureStep } from "./ai.js";
import { leadSentences, stripHtml, trimBoilerplate } from "./normalize.js";
import { SIGNALS, deskRulesBlock, disclaimerFor } from "./settings.js";

const QUOTE_KINDS = ["direct", "paraphrase", "house_line"];

export function routeFranchise(item, settings) {
  const cats = item.category_tags || [];
  let best = settings.franchises[0];
  let bestScore = -1;
  for (const franchise of settings.franchises) {
    const overlap = franchise.cats.filter((c) => cats.includes(c)).length;
    if (overlap > bestScore) {
      bestScore = overlap;
      best = franchise;
    }
  }
  return best;
}

export function packageSchema(settings) {
  const captions = {
    type: "object",
    additionalProperties: false,
    required: settings.captionPlatforms,
    properties: Object.fromEntries(settings.captionPlatforms.map((p) => [p, { type: "string" }]))
  };
  return {
    type: "object",
    additionalProperties: false,
    required: ["hero_angle", "franchise_key", "assets"],
    properties: {
      hero_angle: { type: "string" },
      franchise_key: { type: "string", enum: settings.franchises.map((f) => f.key) },
      assets: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["asset_type", "format", "target_signal", "title", "hook", "angle", "why_this_works", "quote", "quote_kind", "attribution", "cover_hook", "slides", "cta", "captions", "hashtags"],
          properties: {
            asset_type: { type: "string", enum: settings.assetTypes },
            format: { type: "string", enum: settings.postFormats },
            target_signal: { type: "string", enum: SIGNALS },
            title: { type: "string" },
            hook: { type: "string" },
            angle: { type: "string" },
            why_this_works: { type: "string" },
            quote: { type: "string" },
            quote_kind: { type: "string", enum: QUOTE_KINDS },
            attribution: { type: "string" },
            cover_hook: { type: "string" },
            slides: {
              type: "array",
              items: { type: "object", additionalProperties: false, required: ["heading", "body"], properties: { heading: { type: "string" }, body: { type: "string" } } }
            },
            cta: { type: "string" },
            captions,
            hashtags: { type: "array", items: { type: "string" } }
          }
        }
      }
    }
  };
}

export function packageSystem(settings) {
  const franchises = settings.franchises.map((f) => `- ${f.key} = "${f.name}" (${f.signal}): ${f.blurb}`).join("\n");
  return `You are ${settings.brand.name}'s ${settings.desk}. Lane: ${settings.lane.join("; ")}. Audience: ${settings.audience}.
Voice: ${settings.voice}
CTA style: ${settings.ctaStyle}

Turn ONE item into a package of distinct, native social assets, exactly one of each type in this order: ${settings.assetTypes.join(", ")}.
Route the package into one franchise:
${franchises}

Per asset (every field is required; use "" or [] where a field does not apply to that type):
- post: format is one of ${settings.postFormats.join(", ")}. hook = the on-graphic headline (max 12 words). angle = one or two sentences of context or the take.
- quote_card: quote is EITHER an exact line from the source (quote_kind "direct", attribution = who said it) OR a line in the desk's own voice (quote_kind "house_line", attribution = "${settings.brand.name}"). Never put words in a real person's mouth. Use "paraphrase" only when restating a named source's point, and attribute it.
- carousel: cover_hook max 10 words, 4-6 slides of {heading, body} that teach something specific to THIS item, and a cta.
target_signal: "sends" for shareable lines, "saves" for reference value, "comments" for good-faith debate (never outrage bait).
Captions for: ${settings.captionPlatforms.join(", ")}. Attribute the source in captions. "story" is 1-2 short lines.
hashtags: 3-6, starting with ${settings.hashtags.base.join(" ")}.
Never state rumours as fact. Never invent numbers, quotes or details missing from the summary.${deskRulesBlock(settings)}${complianceNote(settings)}`;
}

function complianceNote(settings) {
  const parts = [];
  if (settings.signoff) parts.push(`the sign-off "${settings.signoff}"`);
  if (settings.disclaimer?.text) {
    const where = settings.disclaimer.franchises.length ? ` (on ${settings.disclaimer.franchises.join(", ")} packages)` : "";
    parts.push(`the line "${settings.disclaimer.text}"${where}`);
  }
  return parts.length ? `\nThe host adds ${parts.join(" and ")} to every caption itself: do not write them, and add no other call to action.` : "";
}

/**
 * Captions with the desk's sign-off and disclaimer added, whatever wrote them.
 * Added in code, not asked of the model, so no caption ships without them.
 * The sign-off goes before a closing hashtag line; X stays within 280.
 */
export function withCompliance(captions, settings, franchiseKey) {
  const disclaimer = disclaimerFor(settings, franchiseKey);
  const signoff = settings.signoff || "";
  if (!disclaimer && !signoff) return captions;
  const tail = [signoff, disclaimer].filter(Boolean).join("\n");
  const out = {};
  for (const [platform, text] of Object.entries(captions)) {
    let value = String(text || "").trim();
    if (platform === "story") {
      // One or two short lines: the graphic carries the rest.
      out[platform] = disclaimer && !value.includes(disclaimer) ? `${value}\n${disclaimer}`.trim() : value;
      continue;
    }
    if (signoff && value.includes(signoff)) value = value.replace(signoff, "").replace(/\n{3,}/g, "\n\n").trim();
    if (disclaimer && value.includes(disclaimer)) value = value.replace(disclaimer, "").replace(/\n{3,}/g, "\n\n").trim();
    if (platform === "x") {
      out[platform] = `${clip(value.replace(/\n+/g, " "), 280 - tail.length - 2)}\n\n${tail}`;
      continue;
    }
    // Hashtags stay last: a trailing run of them, in its own paragraph or at
    // the end of the last one (a TikTok caption), moves below the tail.
    const paragraphs = value.split(/\n{2,}/);
    let tags = "";
    const run = (paragraphs[paragraphs.length - 1] || "").match(/(?:^|\s)((?:#[\p{L}\p{N}_]+\s*)+)$/u);
    if (run) {
      tags = run[1].trim();
      const rest = paragraphs[paragraphs.length - 1].slice(0, run.index).trim();
      if (rest) paragraphs[paragraphs.length - 1] = rest;
      else paragraphs.pop();
    }
    out[platform] = [...paragraphs, tail, tags].filter(Boolean).join("\n\n");
  }
  return out;
}

function hashtagsFor(item, settings) {
  const map = settings.hashtags.byCategory || {};
  const fromCats = (item.category_tags || []).map((c) => map[c]).filter(Boolean);
  return [...new Set([...settings.hashtags.base, ...fromCats])].slice(0, 6);
}

function pickPostFormat(franchise, item, settings) {
  const formats = settings.postFormats;
  const lower = formats.map((f) => f.toLowerCase());
  const byName = lower.indexOf(franchise.name.toLowerCase());
  if (byName >= 0) return formats[byName];
  const cats = item.category_tags || [];
  const scene = lower.findIndex((f) => f.includes("scene"));
  if (scene >= 0 && (cats.includes("events") || cats.includes("nightlife"))) return formats[scene];
  const take = lower.findIndex((f) => f.includes("take"));
  if (take >= 0 && franchise.signal === "comments") return formats[take];
  return formats[0];
}

// Public copy only: the hook and the source's own words. Editor-facing notes
// (why_it_matters, risk notes) never reach a caption.
function heuristicCaptions({ hook, angle, item, settings, tags }) {
  const via = item.source_name ? ` (via ${item.source_name})` : "";
  const handle = settings.brand.handle || settings.brand.name;
  const tagLine = tags.join(" ");
  const lead = `${hook}${via}.`.replace(/([.!?…])\.$/, "$1");
  const body = angle && squash(angle) !== squash(hook) ? angle : "";
  const block = (...parts) => parts.filter(Boolean).join("\n\n");
  const all = {
    instagram: block(lead, body, "What would you do with this?", tagLine),
    linkedin: block(lead, body, `What's your read? Follow ${handle} for the moves that matter.`),
    tiktok: `${hook}: the quick breakdown${via}. ${tagLine}`.trim(),
    youtube_shorts: `${hook} | ${settings.brand.name}`.trim(),
    x: clip(block(lead, body).replace(/\n\n/g, " "), 270),
    story: `${hook}\nMore from ${handle}`
  };
  return Object.fromEntries(settings.captionPlatforms.map((p) => [p, all[p] || ""]));
}

/** Deterministic package used when no AI is configured (and as the fallback). */
function clip(text, max) {
  const value = String(text || "").trim();
  return value.length > max ? `${value.slice(0, max - 3).replace(/\s+\S*$/, "")}…` : value;
}

// The first quotation in the source text that reads as a line someone said:
// five words or more, starting like a sentence. A quoted fragment
// ("new in-app year-end experience") is a phrase, not a quote card, and a
// span with a link or an @handle in it is an embedded post's markup (the text
// between two quote marks that happens to wrap "pic.twitter.com/…"), not speech.
const EMBED_MARKUP = /https?:|www\.|pic\.twitter\.com|\.com\/|(^|\s|\()@\w/i;

export function findQuote(text) {
  for (const match of String(text || "").matchAll(/[“"]([^“”"]{24,180})[”"]/g)) {
    const quote = match[1].trim().replace(/[,.]$/, "");
    if (EMBED_MARKUP.test(quote)) continue;
    if (/^[\p{Lu}\d]/u.test(quote) && quote.split(/\s+/).length >= 5) return quote;
  }
  return "";
}

// A source excerpt the publisher cut mid-sentence gets an ellipsis, so no
// graphic or caption ends as if the thought were complete.
function finished(text) {
  const value = String(text || "").trim();
  return !value || /[.!?…"”'’)\]]$/.test(value) ? value : `${value}…`;
}

export function heuristicPackage(item, summary, settings) {
  const franchise = routeFranchise(item, settings);
  const title = item.title || "This one";
  const tags = hashtagsFor(item, settings);
  const why = summary?.why_it_matters || `Worth a look for ${settings.brand.name}'s audience.`;
  // Without a model, every line on a graphic is lifted from the source itself
  // (its title and its opening sentences), never written: a heuristic cannot
  // know why something matters, so it does not pretend to.
  const bodyText = trimBoilerplate(stripHtml(item.raw_text || item.raw_excerpt || ""));
  const lead = leadSentences(bodyText, 200);
  const context = finished(lead) || title;
  const detail = finished(leadSentences(bodyText.slice(lead.length).trim(), 220));
  const sourceName = item.source_name || "the source";
  const quoted = findQuote(bodyText);
  const empty = { format: settings.postFormats[0], title: "", hook: "", angle: "", why_this_works: "", quote: "", quote_kind: "house_line", attribution: "", cover_hook: "", slides: [], cta: "", hashtags: tags };

  const make = {
    post: () => {
      const format = pickPostFormat(franchise, item, settings);
      const hook = title.length > 120 ? `${title.slice(0, 117).replace(/\s+\S*$/, "")}…` : title;
      return {
        ...empty,
        asset_type: "post",
        format,
        target_signal: franchise.signal === "saves" ? "sends" : franchise.signal,
        title: `${franchise.name}: ${title}`,
        hook,
        angle: context,
        why_this_works: "Fast and clear: first on the update, in house style."
      };
    },
    quote_card: () => ({
      ...empty,
      asset_type: "quote_card",
      target_signal: "sends",
      title: `Line: ${title}`,
      hook: quoted ? `“${quoted}”` : clip(title, 120),
      // No model means no line of the desk's own: a quote found verbatim in the
      // source (checked again by verifyQuote), else the opening sentence,
      // labelled as a paraphrase of the source.
      ...(quoted
        ? { quote: quoted, quote_kind: "direct", attribution: `via ${sourceName}` }
        : { quote: clip(context, 160), quote_kind: "paraphrase", attribution: sourceName }),
      why_this_works: "One line, easy to DM."
    }),
    carousel: () => ({
      ...empty,
      asset_type: "carousel",
      target_signal: "saves",
      title: `Breakdown: ${title}`,
      cover_hook: clip(title, 90),
      slides: [
        { heading: "What happened", body: context },
        ...(detail ? [{ heading: "The detail", body: detail }] : []),
        { heading: "Who it affects", body: `${settings.audience.charAt(0).toUpperCase()}${settings.audience.slice(1)}.` },
        { heading: "Read the source", body: `Full story via ${sourceName}. Verify before you act on it.` }
      ],
      cta: "Save this for your next planning session.",
      why_this_works: "Reference value drives saves; the swipe lifts reach."
    })
  };

  const assets = settings.assetTypes.map((type) => {
    const asset = make[type]();
    // A carousel's cover is clipped for the graphic; its caption gets the fuller title.
    asset.captions = withCompliance(heuristicCaptions({ hook: asset.hook || clip(title, 120), angle: asset.angle || context, item, settings, tags }), settings, franchise.key);
    return asset;
  });
  return { hero_angle: why, franchise_key: franchise.key, assets };
}

function cleanAsset(raw, fallback, settings) {
  const pick = (key) => (typeof raw?.[key] === "string" && raw[key].trim() ? raw[key].trim() : fallback[key]);
  const slides = Array.isArray(raw?.slides)
    ? raw.slides.filter((s) => s && (s.heading || s.body)).slice(0, 8).map((s) => ({ heading: String(s.heading || "").trim(), body: String(s.body || "").trim() }))
    : [];
  const captions = {};
  for (const p of settings.captionPlatforms) captions[p] = typeof raw?.captions?.[p] === "string" && raw.captions[p].trim() ? raw.captions[p].trim() : fallback.captions[p];
  return {
    asset_type: fallback.asset_type,
    format: settings.postFormats.includes(raw?.format) ? raw.format : fallback.format,
    target_signal: SIGNALS.includes(raw?.target_signal) ? raw.target_signal : fallback.target_signal,
    title: pick("title"),
    hook: pick("hook"),
    angle: pick("angle"),
    why_this_works: pick("why_this_works"),
    quote: pick("quote"),
    quote_kind: QUOTE_KINDS.includes(raw?.quote_kind) ? raw.quote_kind : fallback.quote_kind,
    attribution: pick("attribution"),
    cover_hook: pick("cover_hook"),
    slides: fallback.asset_type === "carousel" && slides.length >= 3 ? slides : fallback.slides,
    cta: pick("cta"),
    captions,
    hashtags: Array.isArray(raw?.hashtags) && raw.hashtags.length ? raw.hashtags.map(String).slice(0, 8) : fallback.hashtags
  };
}

const squash = (text) => String(text || "").toLowerCase().replace(/[‘’“”"']/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/**
 * A "direct" quote must appear verbatim (ignoring case and punctuation) in
 * what the source actually said. One that does not is demoted to a
 * paraphrase and flagged, so a model can never print an invented quote in
 * quotation marks.
 */
export function verifyQuote(asset, item) {
  if (asset.asset_type !== "quote_card" || asset.quote_kind !== "direct") return asset;
  const haystack = squash(`${item.title || ""} ${item.raw_excerpt || ""} ${item.raw_text || ""}`);
  const needle = squash(asset.quote);
  if (needle && haystack.includes(needle)) return asset;
  return { ...asset, quote_kind: "paraphrase", quote_unverified: true };
}

export async function generatePackage(item, summary, settings, deps = {}) {
  const fallback = heuristicPackage(item, summary, settings);
  const franchise = routeFranchise(item, settings);
  const prompt = `ITEM
Title: ${item.title || ""}
Source: ${item.source_name || ""}
Categories: ${(item.category_tags || []).join(", ")}
Suggested franchise: ${franchise.key} (${franchise.name}, built for ${franchise.signal})
Summary: ${summary?.short_summary || ""}
Why it matters: ${summary?.why_it_matters || ""}
Key points: ${(summary?.key_points || []).join(" | ")}
Exact lines from the source: ${(summary?.quote_candidates || []).join(" | ") || "(none)"}`;
  const result = await runCultureStep({ system: packageSystem(settings), prompt, schema: packageSchema(settings), mock: () => fallback, ...deps });

  const raw = result.data || {};
  const chosen = settings.franchises.find((f) => f.key === raw.franchise_key) || franchise;
  // Exactly one asset per configured type, in order, whatever the model returned.
  const assets = settings.assetTypes.map((type, i) => {
    const fromModel = Array.isArray(raw.assets) ? raw.assets.find((a) => a?.asset_type === type) : null;
    const asset = verifyQuote(cleanAsset(fromModel, fallback.assets[i], settings), item);
    return { ...asset, captions: withCompliance(asset.captions, settings, chosen.key) };
  });
  return {
    hero_angle: String(raw.hero_angle || fallback.hero_angle),
    franchise: chosen,
    assets,
    model: result.model
  };
}
