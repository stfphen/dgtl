// Culture Engine — turn one scored item into a package of native assets.
//
// One source, many assets: a post, a quote card, a carousel, a stat card and a
// brief by default (the tenant's `assetTypes`), each tagged with the
// engagement job it is built for (sends / saves / comments) and carrying its
// own platform captions. An asset the source cannot honestly support (a stat
// card with no figure in the story, a brief with fewer than three points) is
// left out rather than padded.
// Copy rules every desk shares: never fabricate a quote, never state a rumour
// as fact, CTAs invite rather than command, and no slide wears a stock label
// ("What happened", "Who it affects"): every heading says something about the
// story it sits on.

import { runCultureStep } from "./ai.js";
import { leadSentences, sentences, stripHtml, trimBoilerplate } from "./normalize.js";
import { SIGNALS, deskRulesBlock, disclaimerFor } from "./settings.js";
import { isSocialVideo, platformName, videoContext, videoFacts, videoViewsStat } from "./video.js";

const QUOTE_KINDS = ["direct", "paraphrase", "house_line"];
export const SLIDE_KINDS = ["beat", "stat", "quote"];

const squash = (text) => String(text || "").toLowerCase().replace(/[‘’“”"']/g, "").replace(/[^a-z0-9]+/g, " ").trim();

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------

/**
 * The franchise whose categories best match the item. With allowOriginal
 * false, a series that is the desk's own read (franchise.original) is skipped:
 * lifted source text is not a take.
 */
export function routeFranchise(item, settings, { allowOriginal = true } = {}) {
  const cats = item.category_tags || [];
  const open = allowOriginal ? settings.franchises : settings.franchises.filter((f) => !f.original);
  const pool = open.length ? open : settings.franchises;
  let best = pool[0];
  let bestScore = -1;
  for (const franchise of pool) {
    const overlap = franchise.cats.filter((c) => cats.includes(c)).length;
    if (overlap > bestScore) {
      bestScore = overlap;
      best = franchise;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Copy rules shared by the model path and the heuristic
// ---------------------------------------------------------------------------

// Section labels that could sit on any story. A slide heading that is one of
// these tells the reader nothing, and on every carousel it reads as a form.
const STOCK_HEADINGS = new Set([
  "what happened", "what s happening", "the detail", "the details", "details", "who it affects", "who is affected",
  "who this affects", "read the source", "the source", "source", "key takeaway", "key takeaways", "the takeaway",
  "takeaway", "takeaways", "why it matters", "why this matters", "what it means", "what this means", "the bottom line",
  "bottom line", "the context", "context", "background", "the news", "the story", "whats next", "what s next",
  "what to know", "what you need to know", "summary", "overview", "tldr", "tl dr", "the big picture", "the impact",
  "impact", "the facts", "next steps", "in short", "the short version", "the gist"
]);

export function isStockHeading(heading) {
  const key = squash(heading);
  return Boolean(key) && STOCK_HEADINGS.has(key);
}

const MONTH = /^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?$/i;
// A number as written: digits grouped by commas only where a group follows
// ("1,990", never the "300," of "$300, at a minimum").
const NUM = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`;
const SCALE = String.raw`(?:million|billion|trillion|bn)\b`;
const FIGURE = new RegExp(
  String.raw`[$€£¥₹]\s?${NUM}(?:[\s-]?${SCALE}|[mkb]\b)?|${NUM}\s?(?:%|percent\b|per cent\b)|${NUM}[\s-]${SCALE}|\d+(?:\.\d+)?[xkm]\b|\d{1,3}(?:,\d{3})+|\d{2,}`,
  "gi"
);

/**
 * The first figure in a sentence that reads as a stat, exactly as written:
 * "400", "73%", "$4.2 billion", "2.5x". A year, a date, a time or part of a
 * name ("H100", "Q4", "10am") is not a stat.
 */
export function findFigure(sentence) {
  const text = String(sentence || "");
  for (const match of text.matchAll(FIGURE)) {
    // "$8-million" prints as "$8 million".
    const value = match[0].trim().replace(/-(?=million|billion|trillion|bn)/i, " ");
    const before = text.slice(0, match.index);
    const after = text.slice(match.index + match[0].length);
    if (/^(?:19|20)\d{2}$/.test(value)) continue;
    // A bare number counts something only when that thing follows it
    // ("400 brand marketers"); "616, which" is a label, not a stat.
    if (/^\d{1,3}(?:,\d{3})+$|^\d+$/.test(value) && !/^\s+\p{L}/u.test(after)) continue;
    if (/[\p{L}\d:.\/#-]$/u.test(before)) continue;
    if (/^[\p{L}\d]|^:\d|^\/\d/u.test(after)) continue;
    const previous = before.trimEnd().split(/\s+/).filter(Boolean);
    if (MONTH.test(previous.at(-1) || "")) continue;
    // A bare number after a capitalised word mid-sentence is part of a name:
    // "the Classique 7155", "Series 10".
    if (/^[\d,]+$/.test(value) && previous.length > 1 && /^\p{Lu}/u.test(previous.at(-1))) continue;
    // So is a "K" before one: "18K Breguet gold", "2K Sports".
    if (/^\d+(?:\.\d+)?[km]$/i.test(value) && /^\s+\p{Lu}/u.test(after)) continue;
    return value;
  }
  return "";
}

// ---------------------------------------------------------------------------
// The model path
// ---------------------------------------------------------------------------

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
          required: ["asset_type", "format", "target_signal", "title", "hook", "angle", "why_this_works", "quote", "quote_kind", "attribution", "cover_hook", "slides", "stat", "points", "cta", "captions", "hashtags"],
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
              items: {
                type: "object",
                additionalProperties: false,
                required: ["kind", "heading", "body"],
                properties: { kind: { type: "string", enum: SLIDE_KINDS }, heading: { type: "string" }, body: { type: "string" } }
              }
            },
            stat: { type: "string" },
            points: { type: "array", items: { type: "string" } },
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
  const franchises = settings.franchises
    .map((f) => `- ${f.key} = "${f.name}" (${f.signal}${f.original ? ", the desk's own read" : ""}): ${f.blurb}`)
    .join("\n");
  const formats = settings.postFormats.join(", ");
  const asks = settings.hookStyle === "question";
  // A question-led desk asks its followers something on every post and cover; the story rides above it as one line.
  const askRule = (field) =>
    `${field} = ONE short open question to the desk's followers about this item (max 12 words), asked the way the Voice asks, that they can answer from their own taste or experience (good faith, never bait, never a yes/no about a rumour). angle = the story itself in one line (max 14 words), printed above the question so it makes sense on its own.`;
  const perType = {
    post: asks
      ? `- post: format is one of ${formats}. ${askRule("hook")}`
      : `- post: format is one of ${formats}. hook = the on-graphic headline (max 12 words). angle = one or two sentences of context or the take. A "Take" format is the desk's own read; a "Question" format makes hook ONE open question the audience can answer from their own work (good faith, never bait) and angle the context they need to answer it.`,
    quote_card: `- quote_card: quote is EITHER an exact line from the source (quote_kind "direct", attribution = who said it) OR a line in the desk's own voice (quote_kind "house_line", attribution = "${settings.brand.name}"). Never put words in a real person's mouth. Use "paraphrase" only when restating a named source's point, and attribute it.`,
    carousel: `- carousel: ${asks ? `${askRule("cover_hook")} Then` : "cover_hook max 10 words;"} 3-6 slides of {kind, heading, body} that teach something specific to THIS item, and a cta (one line). Every heading is a specific statement about this item (a fact, a figure, a named move), max 8 words. Never a stock section label ("What happened", "The detail", "Who it affects", "Why it matters", "Key takeaway", "Read the source" or the like), and no two headings alike. kind "stat": heading is one figure exactly as written in the source, body says what it counts. kind "quote": heading is an exact line from the source, body says who said it or where it was reported. Otherwise kind "beat". Shape the arc to the franchise and the story, not to a fixed outline.`,
    stat_card: `- stat_card: stat = ONE figure exactly as written in the source ("400", "73%", "$4.2 billion"); hook = the sentence that gives it meaning (max 20 words). If the item holds no real figure, stat is "" and the card is dropped. Never compute, round or invent a figure.`,
    brief: `- brief: hook = a short title (max 10 words); points = exactly 3 self-contained points about this item, max 18 words each, each a different fact, in the order a reader needs them.`
  };
  return `You are ${settings.brand.name}'s ${settings.desk}. Lane: ${settings.lane.join("; ")}. Audience: ${settings.audience}.
Voice: ${settings.voice}
CTA style: ${settings.ctaStyle}

Turn ONE item into a package of distinct, native social assets, at most one of each type in this order: ${settings.assetTypes.join(", ")}.
Each asset does a different job: do not restate the same sentence across them.
Route the package into one franchise:
${franchises}

Per asset (every field is required; use "" or [] where a field does not apply to that type):
${settings.assetTypes.map((type) => perType[type]).filter(Boolean).join("\n")}
target_signal: "sends" for shareable lines, "saves" for reference value, "comments" for good-faith debate (never outrage bait).
Captions for: ${settings.captionPlatforms.join(", ")}. Attribute the source in captions. "story" is 1-2 short lines. Vary how captions open and close; no stock sign-off on every one.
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

// ---------------------------------------------------------------------------
// The heuristic: every line on a graphic is lifted from the source, never written
// ---------------------------------------------------------------------------

function hashtagsFor(item, settings) {
  const map = settings.hashtags.byCategory || {};
  const fromCats = (item.category_tags || []).map((c) => map[c]).filter(Boolean);
  return [...new Set([...settings.hashtags.base, ...fromCats])].slice(0, 6);
}

// The news layout: the first format, or one the franchise or the item names.
// Never a Take, and a Question only for a question-led desk, whose questions
// come from its own lines (questionFor).
function pickPostFormat(franchise, item, settings) {
  const formats = settings.postFormats;
  const lower = formats.map((f) => f.toLowerCase());
  const question = lower.findIndex((f) => f.includes("question"));
  if (settings.hookStyle === "question" && question >= 0) return formats[question];
  const byName = lower.indexOf(franchise.name.toLowerCase());
  if (byName >= 0 && !/take|question/.test(lower[byName])) return formats[byName];
  const cats = item.category_tags || [];
  const scene = lower.findIndex((f) => f.includes("scene"));
  if (scene >= 0 && (cats.includes("events") || cats.includes("nightlife"))) return formats[scene];
  return formats[0];
}

// A stable 32-bit hash (FNV-1a): the same story always gets the same lines.
function hash(text) {
  let h = 2166136261;
  for (const ch of String(text)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

// Line `offset` of a pool, rotated by the story: assets in one package take
// consecutive lines, so two of them never end the same way.
function lineFor(lines, seed, offset = 0) {
  if (!Array.isArray(lines) || !lines.length) return "";
  return lines[(hash(seed) + offset) % lines.length];
}

/**
 * A question-led desk's question for a story when no model is writing: a line
 * from its own list for the story's first category that has one, else its
 * default list. Empty when the desk has none (the hook stays the headline).
 */
function questionFor(item, settings, offset = 0) {
  const lists = settings.questions || {};
  const cat = (item.category_tags || []).find((c) => lists[c]?.length);
  return lineFor(cat ? lists[cat] : lists.default, item.title || item.url || "", offset);
}

function clip(text, max) {
  const value = String(text || "").trim();
  return value.length > max ? `${value.slice(0, max - 3).replace(/\s+\S*$/, "")}…` : value;
}

// A source excerpt the publisher cut mid-sentence gets an ellipsis, so no
// graphic or caption ends as if the thought were complete.
function finished(text) {
  const value = String(text || "").trim();
  return !value || /[.!?…"”'’)\]]$/.test(value) ? value : `${value}…`;
}

// Whole sentences up to `max` characters; a single longer sentence is clipped.
function upToSentences(text, max) {
  let out = "";
  for (const sentence of sentences(text)) {
    const next = out ? `${out} ${sentence}` : sentence;
    if (next.length > max) break;
    out = next;
  }
  return out || clip(text, max);
}

const capitalize = (text) => (text ? `${text.charAt(0).toUpperCase()}${text.slice(1)}` : text);
const words = (text) => String(text || "").split(/\s+/).filter(Boolean).length;

// A sentence that opens on a pronoun or a connective refers back to the one
// before it ("It says…", "Even more so…"), and one in the writer's own voice
// ("I felt…", "Imagine you're…") is narration, not news. Neither starts a
// carousel slide, a card or a point; inside a slide, after the sentence it
// leans on, it reads fine.
const REFERS_BACK = /^(?:it|this|that|they|he|she|these|those|its|their|his|her|but|and|so|also|then|even|yes|well|now|still|instead|meanwhile|however|plus|again|which|who|or|nor|yet|thus|otherwise|afterwards|later|ultimately|imagine|(?:some|many|most|all|none|one|each|both|several|few) of (?:those|these|them)|elsewhere|similarly|likewise|additionally|furthermore|moreover|separately|in addition|as a result|as such|by contrast|in contrast|on the other hand|for (?:its|their|his|her) part|according to (?:the|this|that|these|those|its|their|his|her)\b)\b/i;
// The same lean a few words in: a connective after the subject ("Gen Z,
// however, is…", "…smaller cards, though."), or a pronoun subject after an
// opening aside ("Sadly, like most storage, they are…").
const LEANS_INSIDE = [
  /^[^.]{1,60}?,\s*(?:however|though|meanwhile|instead|in turn|on the other hand|by contrast|in contrast|for (?:its|their|his|her) part)\s*,/i,
  /,\s*(?:though|too|as well|instead)[.!]?$/i,
  /^[^,]{1,40},(?:[^,]{1,60},)?\s*(?:it|they|he|she|these|those|(?:this|that)\s+(?:is|was|has|hasn['’]t|isn['’]t|wasn['’]t|will|won['’]t|would|could|can|means|makes)\b)\b/i
];
const OWN_VOICE = /\b(?:i|me|my|we|us|our|you|your)\b/i;
// A sentence that opens on a subordinate clause or a preposition ("In 2024
// that share…", "When it launched…") often leans too: fine in a slide, kept
// off cards and points, which a reader sees with nothing before them.
const OPENS_ON_CLAUSE = /^(?:if|when|while|as|after|before|because|although|though|since|unless|until|once|despite|with|without|in|on|at|by|for|from|over|under|during)\b/i;

const outsideQuotes = (sentence) => sentence.replace(/[“"][^”"]*[”"]/g, " ");
const inOwnVoice = (sentence) => OWN_VOICE.test(outsideQuotes(sentence));
const refersBack = (sentence) => REFERS_BACK.test(sentence) || LEANS_INSIDE.some((re) => re.test(sentence));
const leans = (sentence) => refersBack(sentence) || inOwnVoice(sentence);
// A quotation the sentence opens but never closes runs on into the next one.
const unbalanced = (sentence) => (sentence.match(/“/g) || []).length !== (sentence.match(/”/g) || []).length || (sentence.match(/"/g) || []).length % 2 === 1;

// A publisher talking to its own readers (newsletter housekeeping, sign-up
// prompts, sponsor lines) is not the story, so it never reaches a graphic.
const HOUSEKEEPING = /\b(?:newsletter|inbox|subscribe|sign up|signup|let us know|read on|click here|follow us|sponsored|presented by|our coverage|more great stories|(?:video|chart|gallery|images?|photos?|links?) (?:above|below)|where to buy|view this post|a post shared by|edited for (?:clarity|length)|condensed for|editor['’]s note|(?:has|have) been (?:updated|corrected))\b|^(?:watch|visit|read|click|subscribe|follow|download|listen|register|shop|join|swipe|scroll|tap|check out|updated?)\b|^use \S+ for free\b/i;
const housekeeping = (sentence) => HOUSEKEEPING.test(sentence) || (/\?$/.test(sentence) && /\b(?:we|us|our)\b/i.test(sentence));

const isQuestion = (sentence) => /\?["”’]?$/.test(sentence);

// A sentence that can stand on a card by itself: a statement (not a
// question), leaning on nothing before it.
// A teaser that trails off ("The biggest headlines from…") and a bare
// quotation with no one to say it are not statements either.
const standsAlone = (sentence) =>
  !isQuestion(sentence) && !leans(sentence) && !OPENS_ON_CLAUSE.test(sentence) &&
  !unbalanced(sentence) && words(outsideQuotes(sentence).replace(/[^\p{L}\d\s]/gu, " ")) >= 2 && !/(?:\.\.\.|…)$/.test(sentence);

/**
 * One sentence as a slide: a short sentence is the heading; a long one splits
 * at a strong break (a semicolon, a colon or a single dash) into a heading and
 * the rest; any other long sentence (or one that leans on its context) stands
 * whole as a statement. Commas never split: they sit inside names, lists and
 * asides ("Jim Ruane, svp of Smirnoff, thinks…"), and a cut there misreads.
 */
function slideFromSentence(sentence) {
  const text = sentence.replace(/\s+/g, " ").trim();
  const bare = text.replace(/\.$/, "");
  if (OPENS_ON_CLAUSE.test(text)) return { kind: "beat", heading: "", body: text };
  if (bare.length <= 72) return { kind: "beat", heading: bare, body: "" };
  // Two dashes are a parenthesis, not a break.
  const breaks = (text.match(/\s[—–]\s/g) || []).length === 1 ? /(?:;|:|\s[—–])\s+/g : /(?:;|:)\s+/g;
  let cut = -1;
  let cutLength = 0;
  for (const match of text.matchAll(breaks)) {
    const left = text.slice(0, match.index).trim();
    if (left.length > 72) break;
    // A colon inside a title ("Pokémon Legends: Z-A") is not a break.
    if (match[0].startsWith(":") && /\s\p{Lu}\S*$/u.test(left)) continue;
    if (left.length >= 24 && words(left) >= 4) {
      cut = match.index;
      cutLength = match[0].length;
    }
  }
  if (cut < 0) return { kind: "beat", heading: "", body: text };
  return { kind: "beat", heading: text.slice(0, cut).trim(), body: capitalize(text.slice(cut + cutLength).trim()) };
}

/**
 * The carousel's value slides, in story order. What the source holds decides
 * the slide: a verified quotation becomes a quote slide, the first figure a
 * stat slide, every other sentence a beat. A sentence that leans on the one
 * before it never starts a slide: it joins the beat that holds that sentence,
 * or is left out, so every slide reads with nothing before it. Up to five.
 */
function carouselSlides(pool, { quoted, sourceName }) {
  const slides = [];
  let statUsed = false;
  // The beat that holds the last sentence taken, and that sentence's index.
  let open = null;
  let lastTaken = -2;
  const canBeBody = (next) => next && next.length <= 220 && !(quoted && next.includes(quoted)) && !findFigure(next) && !inOwnVoice(next) && !isQuestion(next) && !unbalanced(next);
  for (let i = 0; i < pool.length && slides.length < 5; i += 1) {
    const sentence = pool[i];
    if (quoted && sentence.includes(quoted)) {
      slides.push({ kind: "quote", heading: quoted, body: `via ${sourceName}` });
      open = null;
      continue;
    }
    // The writer's own "I" or "you" is never the desk's to print, not even as a follow-on.
    if (inOwnVoice(sentence) || unbalanced(sentence) || sentence.length > 280) continue;
    if (leans(sentence)) {
      if (open && lastTaken === i - 1 && `${open.body} ${sentence}`.length <= 260) {
        open.body = open.body ? `${open.body} ${sentence}` : sentence;
        lastTaken = i;
      }
      continue;
    }
    const figure = statUsed || sentence.length > 220 ? "" : findFigure(sentence);
    if (figure) {
      statUsed = true;
      slides.push({ kind: "stat", heading: figure, body: sentence });
      open = null;
      continue;
    }
    const slide = slideFromSentence(sentence);
    if (slide.heading && !slide.body) {
      if (canBeBody(pool[i + 1])) {
        slide.body = pool[i + 1];
        i += 1;
      } else if (isQuestion(sentence)) {
        // A question with no answer after it is not a slide.
        continue;
      } else {
        slide.heading = "";
        slide.body = sentence;
      }
    }
    slides.push(slide);
    open = slide;
    lastTaken = i;
  }
  return slides.map((slide) => ({ ...slide, body: slide.kind === "quote" ? slide.body : finished(slide.body) }));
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

/** What every asset of one story is cut from: the source's own words, sorted. */
// A publisher's inline section label ("The news:", "The context:", a
// "Summary" box) is its own stock heading: the sentence after it is the story.
const SECTION_LABEL = /^(?:(?:the (?:news|context|details|background|big picture|bottom line|takeaway)|bottom line|why it matters|what happened|what['’]s next|zoom (?:in|out)|go deeper|key takeaways?|tl;dr|in brief)\s*[:—–]|(?:[\p{L}’'&]+\s){0,2}[\p{L}’'&]+:(?=\s+[\p{Lu}\d“"]))\s*/iu;
const unlabel = (sentence) => capitalize(sentence.replace(SECTION_LABEL, "").replace(/^summary\s+(?=\p{Lu})/iu, ""));

function storyParts(item, summary, settings) {
  const title = item.title || "This one";
  // Stripped links leave gaps before punctuation ("Miami .", "TikTok ‘s",
  // "“ curiosity ”") that would print on a graphic.
  const bodyText = trimBoilerplate(stripHtml(item.raw_text || item.raw_excerpt || ""))
    // A "Summary" box is the publisher's précis in run-together fragments
    // ahead of the article; the article says it in whole sentences.
    .replace(/^\s*summary\s+(?=\p{Lu})[^]*?[.!?](?=\s)/iu, "")
    .replace(/\s+([.,;:!?])/g, "$1")
    .replace(/\s+[‘’]s\b/g, "’s")
    .replace(/([“(])\s+/g, "$1")
    .replace(/\s+([”)])/g, "$1")
    // Bullets a feed ran together ("…for SS27.Designs feature…").
    .replace(/([\p{Ll}\d)])\.(\p{Lu}\p{Ll})/gu, "$1. $2");
  const lead = leadSentences(bodyText, 200);
  // Sentences that can carry a slide or a point: four words or more, and not
  // the headline repeated as the first line of the body.
  const pool = sentences(bodyText)
    .map(unlabel)
    .filter((s) => words(s) >= 4 && squash(s) !== squash(title) && !housekeeping(s));
  // A story from a video link (lib/video.js). A TikTok's caption is often its
  // whole text and already the headline: the context is then what the platform
  // reports about the video, not the headline said twice.
  const video = item.video?.platform ? item.video : null;
  const ownLead = video && squash(lead) === squash(title) ? "" : finished(lead);
  return {
    title,
    tags: hashtagsFor(item, settings),
    why: summary?.why_it_matters || `Worth a look for ${settings.brand.name}'s audience.`,
    context: ownLead || (video ? videoContext(video, item) : "") || title,
    pool,
    sourceName: item.source_name || "the source",
    quoted: findQuote(bodyText),
    franchise: routeFranchise(item, settings, { allowOriginal: false }),
    video
  };
}

/**
 * A line of the creator's own caption that can stand on a quote card: on a
 * TikTok or a Reel the caption is what they said about the video, so it is
 * quoted as theirs. Only the caption as read from the platform counts, never
 * text the person importing typed over it.
 */
function captionQuote(video) {
  if (!video?.caption || !video.creator || !isSocialVideo(video)) return "";
  for (const sentence of sentences(video.caption)) {
    const line = sentence.replace(/[,.]$/, "").trim();
    if (line.length >= 20 && line.length <= 180 && words(line) >= 4 && !housekeeping(line) && !unbalanced(line) && !/(?:\.\.\.|…)$/.test(line)) return line;
  }
  return "";
}

// Public copy only: a lead line, the source's own words and a closing line.
// Editor-facing notes (why_it_matters, risk notes) never reach a caption.
function heuristicCaptions({ lead, body, item, settings, tags, closer }) {
  const via = item.source_name ? ` (via ${item.source_name})` : "";
  const handle = settings.brand.handle || settings.brand.name;
  const tagLine = tags.join(" ");
  const opening = `${lead}${via}.`.replace(/([.!?…”])\.$/, "$1");
  const text = body && !squash(body).startsWith(squash(lead)) ? body : "";
  const block = (...parts) => parts.filter(Boolean).join("\n\n");
  // A desk with its own sign-off gets no other call to action: withCompliance
  // adds the sign-off, and a closer beside it would be a second ask.
  const close = settings.signoff ? "" : closer;
  const all = {
    instagram: block(opening, text, close, tagLine),
    linkedin: block(opening, text, settings.signoff ? "" : `${closer} Follow ${handle}.`.trim()),
    tiktok: `${opening} ${tagLine}`.trim(),
    youtube_shorts: `${lead} | ${settings.brand.name}`.trim(),
    x: clip(block(opening, text).replace(/\n+/g, " "), 270),
    story: `${lead}\nMore from ${handle}`
  };
  return Object.fromEntries(settings.captionPlatforms.map((p) => [p, all[p] || ""]));
}

const EMPTY = { title: "", hook: "", angle: "", why_this_works: "", quote: "", quote_kind: "house_line", attribution: "", cover_hook: "", slides: [], stat: "", points: [], cta: "" };

/** Deterministic package used when no AI is configured (and as the fallback). */
export function heuristicPackage(item, summary, settings) {
  const parts = storyParts(item, summary, settings);
  const { title, tags, context, pool, sourceName, quoted, franchise, video } = parts;
  const captionLine = quoted ? "" : captionQuote(video);
  const empty = { ...EMPTY, format: settings.postFormats[0], hashtags: tags };

  // A paraphrase card carries one whole sentence that stands on its own,
  // preferably not the lead (the post already opens on that).
  const cardLine = (s) => s.length >= 40 && s.length <= 160 && standsAlone(s) && !/[“”"]/.test(s);
  // The lead is the last resort, unless it trails off ("The biggest headlines
  // from the past few days..."): a teaser is no line to send.
  const leadLine = upToSentences(context, 160);
  const paraphrase = pool.slice(1).find(cardLine) || pool.find(cardLine) || (/(?:\.\.\.|…)$/.test(leadLine) ? "" : leadLine);
  // A feed that carries only an excerpt often puts its figure in the
  // headline ("Creators drive $1B in sales…"): the headline is the source's
  // own sentence, so it can carry the stat card when the body cannot.
  const statSentence = pool.find((s) => s.length <= 220 && standsAlone(s) && findFigure(s)) || (findFigure(title) ? title : "");
  // A video with no figure in its own words still has one the platform
  // reports: how many times it has been watched, dated to when it was read.
  const views = !statSentence && video ? videoViewsStat(video, item) : null;
  const points = pool.filter((s) => s.length <= 140 && words(s) >= 5 && standsAlone(s)).slice(0, 3);
  const slides = carouselSlides(pool, { quoted, sourceName });

  // A question-led desk asks; the story becomes the line above the question.
  const asks = settings.hookStyle === "question" ? questionFor(item, settings) : "";
  const make = {
    post: () => {
      const hook = asks || clip(title, 120);
      return {
        ...empty,
        asset_type: "post",
        format: pickPostFormat(franchise, item, settings),
        target_signal: asks ? "comments" : franchise.signal === "saves" ? "sends" : franchise.signal,
        title: `${franchise.name}: ${title}`,
        hook,
        angle: asks ? clip(title, 110) : context,
        why_this_works: "Fast and clear: first on the update, in house style.",
        lead: hook
      };
    },
    quote_card: () => captionLine ? ({
      ...empty,
      asset_type: "quote_card",
      target_signal: "sends",
      title: `Line: ${title}`,
      hook: `“${captionLine}”`,
      quote: captionLine,
      quote_kind: "direct",
      attribution: `${video.creator}, on ${platformName(video.platform)}`,
      why_this_works: "The creator's own line, credited: easy to DM.",
      lead: `“${captionLine}”`
    }) : (!quoted && !paraphrase) ? null : ({
      ...empty,
      asset_type: "quote_card",
      target_signal: "sends",
      title: `Line: ${title}`,
      hook: quoted ? `“${quoted}”` : clip(title, 120),
      // No model means no line of the desk's own: a quote found verbatim in the
      // source (checked again by verifyQuote), else one whole sentence of it,
      // labelled as a paraphrase of the source.
      ...(quoted
        ? { quote: quoted, quote_kind: "direct", attribution: `via ${sourceName}` }
        : { quote: paraphrase, quote_kind: "paraphrase", attribution: sourceName }),
      why_this_works: "One line, easy to DM.",
      lead: quoted ? `“${quoted}”` : clip(title, 120)
    }),
    carousel: () =>
      slides.length < 2
        ? null
        : {
            ...empty,
            asset_type: "carousel",
            target_signal: "saves",
            title: `Breakdown: ${title}`,
            cover_hook: asks ? questionFor(item, settings, 1) : clip(title, 90),
            ...(asks ? { angle: clip(title, 110) } : {}),
            slides,
            // The series' own job sets the last line: a Signal carousel asks
            // for a share, a Take carousel for a reply.
            cta: lineFor(settings.ctaLines?.[franchise.signal], title),
            why_this_works: "Reference value drives saves; the swipe lifts reach.",
            lead: title
          },
    stat_card: () =>
      !statSentence
        ? !views
          ? null
          : {
              ...empty,
              asset_type: "stat_card",
              target_signal: "sends",
              title: `Stat: ${title}`,
              stat: views.stat,
              hook: views.sentence,
              why_this_works: "The reach in one number, dated: built to be shared.",
              lead: views.sentence
            }
        : {
            ...empty,
            asset_type: "stat_card",
            target_signal: "sends",
            title: `Stat: ${title}`,
            stat: findFigure(statSentence),
            hook: finished(statSentence),
            why_this_works: "One number, read in a second: built to be shared.",
            lead: finished(statSentence)
          },
    brief: () =>
      points.length < 3
        ? null
        : {
            ...empty,
            asset_type: "brief",
            target_signal: "saves",
            title: `Brief: ${title}`,
            hook: clip(title, 90),
            points: points.map(finished),
            why_this_works: "The story at a glance on one card: a save, not a swipe.",
            lead: title
          }
  };

  const assets = [];
  const closersUsed = {};
  for (const type of settings.assetTypes) {
    const asset = make[type]?.();
    if (!asset) continue;
    const { lead, ...rest } = asset;
    // Assets built for the same signal take consecutive lines of its pool.
    const turn = closersUsed[rest.target_signal] || 0;
    closersUsed[rest.target_signal] = turn + 1;
    const closer = lineFor(settings.captionClosers?.[rest.target_signal], title, turn);
    const body = type === "brief" ? rest.points.map((p, i) => `${i + 1}. ${p}`).join("\n") : context;
    // A carousel's cover is clipped for the graphic; its caption gets the fuller title.
    rest.captions = withCompliance(heuristicCaptions({ lead, body, item, settings, tags, closer }), settings, franchise.key);
    assets.push(rest);
  }
  return { hero_angle: parts.why, franchise_key: franchise.key, assets };
}

// ---------------------------------------------------------------------------
// Cleaning what the model returned
// ---------------------------------------------------------------------------

// What the source said: a quote or a figure is only printed as one when it is
// in here. For a video that includes the creator's caption and what the
// platform reported (its counts, its chapters).
function sourceHaystack(item) {
  const video = item.video?.platform ? `${item.video.caption || ""} ${videoFacts(item.video, item)}` : "";
  return squash(`${item.title || ""} ${item.raw_excerpt || ""} ${item.raw_text || ""} ${video}`);
}

/**
 * The model's slides, made safe to print. A stock label or a repeated heading
 * says nothing about the story, so it is dropped and the body stands as the
 * slide. A quote or a figure is only marked as one when it is verbatim in the
 * source.
 */
export function cleanSlides(raw, item) {
  if (!Array.isArray(raw)) return [];
  const haystack = sourceHaystack(item);
  const seen = new Set();
  const out = [];
  for (const slide of raw.slice(0, 8)) {
    if (!slide) continue;
    let heading = String(slide.heading || "").trim();
    const body = String(slide.body || "").trim();
    let kind = SLIDE_KINDS.includes(slide.kind) ? slide.kind : "beat";
    if (isStockHeading(heading) || seen.has(squash(heading))) heading = "";
    if (heading) seen.add(squash(heading));
    if (kind !== "beat" && !(heading && /\w/.test(heading) && haystack.includes(squash(heading)))) kind = "beat";
    if (kind === "stat" && !/\d/.test(heading)) kind = "beat";
    if (!heading && !body) continue;
    out.push({ kind, heading, body });
  }
  return out;
}

// Whether an asset has what its graphic needs; one that does not is dropped.
function usable(asset) {
  switch (asset?.asset_type) {
    case "post":
      return Boolean(asset.hook);
    case "quote_card":
      return Boolean(asset.quote);
    case "carousel":
      return asset.slides.length >= 2;
    case "stat_card":
      return Boolean(asset.stat && asset.hook);
    case "brief":
      return asset.points.length >= 3;
    default:
      return false;
  }
}

function cleanAsset(raw, fallback, settings, item) {
  const type = fallback.asset_type;
  const haystack = sourceHaystack(item);
  // A stat the source does not hold, or a brief short of three points, is
  // replaced whole by the heuristic's (when there is one): never a model's
  // sentence under the heuristic's number.
  if (type === "stat_card") {
    const stat = String(raw?.stat || "").trim();
    if (!stat || !/\d/.test(stat) || !haystack.includes(squash(stat))) return fallback;
  }
  const points = Array.isArray(raw?.points) ? raw.points.map((p) => String(p || "").trim()).filter(Boolean).slice(0, 4) : [];
  if (type === "brief" && points.length < 3) return fallback;

  const pick = (key) => (typeof raw?.[key] === "string" && raw[key].trim() ? raw[key].trim() : fallback[key]);
  const slides = cleanSlides(raw?.slides, item);
  const captions = {};
  for (const p of settings.captionPlatforms) captions[p] = typeof raw?.captions?.[p] === "string" && raw.captions[p].trim() ? raw.captions[p].trim() : fallback.captions[p];
  return {
    asset_type: type,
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
    slides: type !== "carousel" ? [] : slides.length >= 3 || fallback.slides.length < 2 ? slides : fallback.slides,
    stat: type === "stat_card" ? pick("stat") : "",
    points: type === "brief" ? points : [],
    cta: pick("cta"),
    captions,
    hashtags: Array.isArray(raw?.hashtags) && raw.hashtags.length ? raw.hashtags.map(String).slice(0, 8) : fallback.hashtags
  };
}

/**
 * A "direct" quote must appear verbatim (ignoring case and punctuation) in
 * what the source actually said. One that does not is demoted to a
 * paraphrase and flagged, so a model can never print an invented quote in
 * quotation marks.
 */
export function verifyQuote(asset, item) {
  if (asset.asset_type !== "quote_card" || asset.quote_kind !== "direct") return asset;
  const needle = squash(asset.quote);
  if (needle && sourceHaystack(item).includes(needle)) return asset;
  return { ...asset, quote_kind: "paraphrase", quote_unverified: true };
}

// What a model is told when the item is a video: the platform's own facts, and
// the limits of what is known (the words under it, never what is on screen).
function videoBrief(item) {
  const video = item.video?.platform ? item.video : null;
  if (!video) return "";
  return `
Format: a video. ${videoFacts(video, item)}
Creator's caption: ${video.caption || "(none read)"}
Only the text above is known: never describe what is on screen or what is said in the video. A line of the caption may be quoted as the creator's own (quote_kind "direct", attribution = the creator). Credit the creator, not the platform.`;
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
Exact lines from the source: ${(summary?.quote_candidates || []).join(" | ") || "(none)"}${videoBrief(item)}`;
  const result = await runCultureStep({ system: packageSystem(settings), prompt, schema: packageSchema(settings), mock: () => fallback, ...deps });

  const raw = result.data || {};
  const chosen = settings.franchises.find((f) => f.key === raw.franchise_key) || franchise;
  // At most one asset per configured type, in order, whatever the model
  // returned. A type the model left out falls back to the heuristic's; one
  // neither can fill is left out of the package.
  const blankCaptions = fallback.assets[0]?.captions || Object.fromEntries(settings.captionPlatforms.map((p) => [p, ""]));
  const assets = [];
  for (const type of settings.assetTypes) {
    const fromModel = Array.isArray(raw.assets) ? raw.assets.find((a) => a?.asset_type === type) : null;
    const backup = fallback.assets.find((a) => a.asset_type === type) || {
      ...EMPTY,
      asset_type: type,
      format: settings.postFormats[0],
      target_signal: type === "carousel" || type === "brief" ? "saves" : "sends",
      captions: blankCaptions,
      hashtags: hashtagsFor(item, settings)
    };
    if (!fromModel && !fallback.assets.includes(backup)) continue;
    const asset = verifyQuote(cleanAsset(fromModel, backup, settings, item), item);
    if (usable(asset)) assets.push({ ...asset, captions: withCompliance(asset.captions, settings, chosen.key) });
  }
  return {
    hero_angle: String(raw.hero_angle || fallback.hero_angle),
    franchise: chosen,
    assets,
    model: result.model
  };
}
