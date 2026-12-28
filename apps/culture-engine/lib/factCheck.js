// Culture Engine — holding an article to the pages it was written from.
//
// Pure text, no model: every figure, month and quotation in the article is looked
// up in the pages the app read. The number reading follows the podcast tool's
// (tools/journal_podcast.py in the DGTL repo), which later holds the episode to
// the article the same way, so a figure is traced twice: page to article, article
// to script.

import { linkKey, siteOf } from "./readPage.js";

/** Sites that must each have carried the story, in their own words, before it is written up. */
export const MIN_SOURCES = 3;
/** The most of an article that may repeat a page word for word (runs of nine words). */
export const MAX_COPIED = 0.15;
/** Two pages sharing this much are one report printed twice. */
const SAME_REPORT = 0.5;

const ONES = Object.fromEntries("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ").map((w, i) => [w, i]));
const TENS = Object.fromEntries("twenty thirty forty fifty sixty seventy eighty ninety".split(" ").map((w, i) => [w, (i + 2) * 10]));
const SCALE = { hundred: 100, thousand: 1e3, million: 1e6, billion: 1e9, k: 1e3, m: 1e6, b: 1e9 };
const WORD = [...Object.keys(ONES), ...Object.keys(TENS), "hundred"].join("|");
const NUMBER = new RegExp(
  `([$£€])?\\s?(\\d[\\d,]*(?:\\.\\d+)?|\\b(?:${WORD})\\b(?:[ -](?:${WORD})\\b)*)(?:\\s?(hundred|thousand|million|billion|[KMB](?!\\w)))?(\\s?%|\\s?per ?cent\\b)?`,
  "gi"
);
const MONTHS = ["January", "February", "March", "April", "June", "July", "August", "September", "October", "November", "December"]; // "may" is mostly a verb

const spoken = (words) => words.toLowerCase().split(/[ -]/).reduce((n, w) => (w === "hundred" ? n * 100 : n + (ONES[w] ?? TENS[w] ?? 0)), 0);

/** Every figure in a text as { value, percent, shown }. One to ten in words is counting, not a claim. */
export function figures(text) {
  const out = [];
  for (const m of String(text || "").matchAll(NUMBER)) {
    const digits = /^\d/.test(m[2]);
    let value = digits ? Number(m[2].replace(/,/g, "")) : spoken(m[2]);
    if (m[3]) value *= SCALE[m[3].toLowerCase()];
    if (!digits && !m[3] && !m[4] && !m[1] && value <= 10) continue;
    out.push({ value: Math.round(value * 1e4) / 1e4, percent: Boolean(m[4]), shown: m[0].trim() });
  }
  return out;
}

const plain = (text) =>
  String(text || "")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1")
    .replace(/\*+/g, "");
/** Letters and digits only, so a curly quote or a dash never hides a match. */
const flat = (text) => ` ${plain(text).toLowerCase().replace(/[’‘']/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

const runs = (text, n = 9) => {
  const w = flat(text).trim().split(" ");
  return w.length < n ? [] : w.slice(0, w.length - n + 1).map((_, i) => w.slice(i, i + n).join(" "));
};
const shared = (a, b) => (a.length ? a.filter((r) => b.has(r)).length / a.length : 0);

/**
 * Which pages count as separate sources: read in full, one per site, and not the
 * same report printed again elsewhere. Adds { counts, why } to each page.
 */
export function weighPages(pages) {
  const kept = [];
  return pages.map((page) => {
    if (page.status !== "read") return { ...page, counts: false, why: page.note };
    const mine = runs(page.text);
    const twin = kept.find((k) => k.site === siteOf(page.url)) || null;
    if (twin) return { ...page, counts: false, why: `same site as "${twin.title}"` };
    const copy = kept.find((k) => Math.max(shared(mine, k.set), shared(k.list, new Set(mine))) >= SAME_REPORT);
    if (copy) return { ...page, counts: false, why: `the same report as ${copy.name}` };
    kept.push({ site: siteOf(page.url), title: page.title, name: page.site, list: mine, set: new Set(mine) });
    return { ...page, counts: true, why: "" };
  });
}

export const countSources = (pages) => pages.filter((p) => p.counts).length;

const partsOf = (article) => [
  ["title", article.title],
  ["dek", article.dek],
  ["description", article.description],
  ...article.body.flatMap((b, i) => [
    [`block ${i + 1}`, [b.title, b.text, ...(b.items || [])].filter(Boolean).join("\n")],
    ...(b.figure ? [[`block ${i + 1}`, b.figure]] : [])
  ]),
  ...(article.faq || []).map((f, i) => [`FAQ ${i + 1}`, `${f.q}\n${f.a}`])
];

/** "[we] did it … twice" is checked in pieces: what stands between the edits must be the page's words. */
const pieces = (quote) => quote.split(/…|\.\.\.|\[[^\]]*\]/).map((s) => flat(s)).filter((s) => s.trim().split(" ").length >= 2);

/**
 * What stands inside quotation marks, a paragraph at a time. Straight marks look the
 * same open and closed, so they are paired from the start of the paragraph: between
 * "DHL" and "Cayendo" is not a quotation.
 */
export function quoted(text) {
  return String(text || "").split("\n").flatMap((line) => [...[...line.matchAll(/“([^”]*)”/g)].map((m) => m[1]), ...line.split('"').slice(0, -1).filter((_, i) => i % 2)]);
}

/**
 * Everything in an article its pages do not bear out, as plain sentences. An
 * empty list means every figure, month and quotation was found in a page that was
 * read, and enough separate sources are named. It cannot tell whether a sentence
 * is fair: that is what the person reading it in Review is for.
 *   ownUrl   the story's own link, which joins the sources by itself
 */
export function articleFaults(article, pages, { ownUrl = "" } = {}) {
  const read = pages.filter((p) => p.status === "read");
  const corpus = read.map((p) => `${p.title}\n${p.text}\n${p.published ? new Date(p.published).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" }) : ""}`).join("\n");
  const known = figures(corpus);
  const values = new Set(known.map((f) => f.value));
  const percents = new Set(known.filter((f) => f.percent).map((f) => f.value));
  const flatCorpus = read.map((p) => flat(`${p.title} ${p.text}`)).join("|");
  const out = [];
  for (const [at, raw] of partsOf(article)) {
    const text = plain(raw);
    for (const f of figures(text)) if (!(f.percent ? percents : values).has(f.value)) out.push(`${at}: ${f.shown} is not in any page that was read.`);
    for (const month of MONTHS) if (new RegExp(`\\b${month}\\b`).test(text) && !new RegExp(`\\b${month}\\b`).test(corpus)) out.push(`${at}: ${month} is not in any page that was read.`);
    for (const words of quoted(text)) {
      if (words.trim().split(/\s+/).length < 4) continue; // a title or a term, not somebody's sentence
      if (!pieces(words).every((p) => flatCorpus.includes(p))) out.push(`${at}: no page has these words: “${words.trim().slice(0, 90)}”.`);
    }
  }
  article.body.forEach((b, i) => {
    if (b.type === "quote" && !pieces(b.text.replace(/^[“"]|[”"]$/g, "")).every((p) => flatCorpus.includes(p))) out.push(`block ${i + 1}: no page has this quote: “${b.text.slice(0, 90)}”.`);
  });

  const byKey = new Map(pages.map((p) => [linkKey(p.url), p]));
  const own = linkKey(ownUrl);
  for (const s of article.sources) {
    const page = byKey.get(linkKey(s.url));
    if (page?.status !== "read" && linkKey(s.url) !== own) out.push(`sources: ${s.name} was not read (${s.url}).`);
  }
  for (const m of article.body.flatMap((b) => [b.text, ...(b.items || [])]).filter(Boolean).join("\n").matchAll(/\]\((https?:\/\/[^\s)]+)\)/g)) {
    if (byKey.get(linkKey(m[1]))?.status !== "read") out.push(`a link goes to a page that was not read: ${m[1]}`);
  }
  const cited = article.sources.filter((s) => byKey.get(linkKey(s.url))?.counts).length;
  if (cited < MIN_SOURCES) out.push(`sources: ${cited} separate ${cited === 1 ? "source is" : "sources are"} named, and a story needs ${MIN_SOURCES}.`);

  const mine = runs(article.body.filter((b) => b.type !== "quote").map((b) => [b.text, ...(b.items || [])].filter(Boolean).join(" ")).join(" ").replace(/[“"][^”"]*[”"]/g, " "));
  const copied = shared(mine, new Set(read.flatMap((p) => runs(p.text))));
  if (copied > MAX_COPIED) out.push(`${Math.round(copied * 100)}% of the article repeats a page word for word. Tell it in the desk's own words.`);
  return [...new Set(out)];
}
