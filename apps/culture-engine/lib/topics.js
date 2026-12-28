// Culture Engine — podcast topics: what a desk's own feeds could make an episode of.
//
// The desk already pulls, clusters and scores stories for graphics. This reads the
// same stories as leads for something longer: each topic is one story, with every
// outlet that carried it (on this desk or any other), what else the desk has on
// the subject, a template to tell it in, and what still stands between it and a
// script. No model: it works on a Mac with no key and no sign-in.
//
// A topic is a lead, never a script. The order is always topic, pages read in
// full, article, a person's yes, then the script (lib/research.js, lib/shows.js),
// because an episode may only say what its articles say.

import { sameStory, titleTokens } from "./advisor.js";
import { MIN_SOURCES } from "./factCheck.js";
import { hostOf, linkKey, siteOf } from "./readPage.js";

/** The podcast tool's templates, by the kind of story each one tells. */
export const FORMATS = ["story", "breakdown", "briefing"];
const FORMAT_WORDS = {
  breakdown: /\b(campaign|collab|collaboration|partnership|partners? with|launch|launches|drop|drops|rebrand|ad|ads|commercial|sponsor|activation|merch|capsule|tour|rollout|billboard|stunt|viral)\b/i,
  briefing: /\b(how|why|pay|pays|paid|payout|rates?|pricing|rights|contracts?|licens\w*|royalt\w*|algorithm|rules?|policy|law|lawsuit|sues?|tax|fees?|guide|report|study|survey|data|benchmarks?|update|feature|tools?|ban|bans)\b/i
};

/** A first guess at the template, which the editor can change. */
export function formatFor(title) {
  if (FORMAT_WORDS.breakdown.test(title)) return "breakdown";
  return FORMAT_WORDS.briefing.test(title) ? "briefing" : "story";
}

const HOUR = 3_600_000;
const timeOf = (item) => Date.parse(item.published_at || item.discoveredAt || "") || 0;
const urlOf = (item) => item.canonical_url || item.original_url || item.url || "";

/** Rare words weigh more, so two headlines are matched on what they are about (lib/advisor.js sameStory). */
function weights(lists) {
  const df = new Map();
  for (const words of lists) for (const w of words) df.set(w, (df.get(w) || 0) + 1);
  return { df, weight: (w) => Math.log((lists.length + 1) / ((df.get(w) || 0) + 1)) + 1 };
}

const story = (item, desk) => ({ id: item.id, title: item.title, source: item.source_name || hostOf(urlOf(item)), url: urlOf(item), published: item.published_at || null, ...(desk ? { desk } : {}) });

// What the scorer wrote about the story. The keyword scorer fills the same fields with series names
// and boilerplate, which would read as an editorial angle and is not one.
function modelNotes(item) {
  const a = item.analysis;
  if (!a || !a.model || /heuristic|mock/i.test(a.model)) return { angle: "", why: "" };
  return { angle: String(a.summary?.angles?.[0] || ""), why: String(a.summary?.why_it_matters || "") };
}

/** Where a topic stands, and the one thing to do next. */
export function stageOf({ research, article, used = [], inShow = false, viaJournal = false }) {
  if (used.length) return { stage: "episode", next: "It is in an episode." };
  if (inShow) return { stage: "in_show", next: "Write the script." };
  if (article?.status === "approved" || article?.status === "exported") return { stage: "approved", next: viaJournal ? "Publish the article on the journal. The show reads it from there." : "Add the article to the show." };
  if (article?.status === "needs_review") return { stage: "in_review", next: "Read the article in Review, then approve it." };
  if (research) {
    const have = (research.sites || []).filter((s) => s.counts).length;
    if (have >= MIN_SOURCES) return { stage: "researched", next: "Write the article." };
    return { stage: "needs_sources", next: `Find ${MIN_SOURCES - have} more separate source${MIN_SOURCES - have === 1 ? "" : "s"}.` };
  }
  return { stage: "new", next: "Read its sources." };
}

/**
 * The desk's topics, best first.
 *   items       the desk's stories (store.listItems)
 *   headlines   every desk's recent stories (store.recentHeadlines): a second outlet is often on another desk
 *   research    store.listResearch, articles  store.listArticles
 *   usedIn      { article slug: [episode slugs] }, inShow  Set of article slugs the show holds
 *   viaJournal  the show takes its articles from the desk's published journal
 */
export function findTopics({ items = [], headlines = [], research = [], articles = [], usedIn = {}, inShow = new Set(), viaJournal = false, now = Date.now(), days = 30, limit = 40 } = {}) {
  const byItem = (rows) => new Map(rows.map((r) => [r.itemId, r]));
  const researched = byItem(research);
  const written = byItem(articles);
  const started = (item) => researched.has(item.id) || written.has(item.id);

  // Leads: what the advisor passed or a person kept. A copy of another story's report is a source for
  // it, not a lead of its own, and finished graphics imported as files are not stories.
  const known = new Set(items.map((i) => i.id));
  const leads = items.filter((i) => {
    if (i.status === "archived" || !i.title || i.source_type === "finished") return false;
    if (started(i)) return true;
    if (i.clusterId && known.has(i.clusterId)) return false;
    return i.gate?.verdict !== "reject" && now - timeOf(i) <= days * 24 * HOUR;
  });

  const pool = [...items.map((i) => ({ item: i, desk: null })), ...headlines.filter((h) => !known.has(h.id)).map((h) => ({ item: h, desk: h.tenantId }))].map((p) => ({ ...p, words: titleTokens(p.item.title), at: timeOf(p.item) }));
  const { df, weight } = weights(pool.map((p) => p.words));
  const holding = new Map();
  pool.forEach((p, i) => p.words.forEach((w) => holding.set(w, [...(holding.get(w) || []), i])));

  const taken = new Set();
  const topics = [];
  const order = [...leads].sort((a, b) => Number(started(b)) - Number(started(a)) || (b.analysis?.finalScore ?? 0) - (a.analysis?.finalScore ?? 0) || timeOf(b) - timeOf(a));
  for (const lead of order) {
    if (taken.has(lead.id)) continue;
    const mine = titleTokens(lead.title);
    const at = timeOf(lead);
    const near = (words) => [...new Set(words.flatMap((w) => holding.get(w) || []))].map((i) => pool[i]).filter((p) => p.item.id !== lead.id && urlOf(p.item) && linkKey(urlOf(p.item)) !== linkKey(urlOf(lead)));
    const matches = (words, p) => Math.abs(at - p.at) <= 96 * HOUR && sameStory(words, p.words, weight);
    const first = near(mine).filter((p) => p.item.clusterId === lead.id || matches(mine, p));
    // Two outlets can headline one story with little in common, and a third with both. One step
    // through that third, and no further, so a chain of loose matches never joins two stories.
    const same = [...new Set([...first, ...first.flatMap((f) => near(f.words).filter((p) => matches(f.words, p)))])];
    // Two rare words in common: the same person, brand or case on another day.
    const related = near(mine).filter((p) => !p.desk && !same.includes(p) && Math.abs(at - p.at) <= days * 24 * HOUR && mine.filter((w) => p.words.includes(w) && df.get(w) <= 4 && w.length > 3).length >= 2);
    for (const p of same) if (!p.desk && !started(p.item)) taken.add(p.item.id);

    const stories = [story(lead)];
    const seen = new Set([linkKey(urlOf(lead))]);
    for (const p of same) {
      if (seen.has(linkKey(urlOf(p.item)))) continue; // the same page, pulled by two desks
      seen.add(linkKey(urlOf(p.item)));
      stories.push(story(p.item, p.desk));
    }
    const r = researched.get(lead.id) || null;
    const a = written.get(lead.id) || null;
    const live = a && a.status !== "rejected" ? a : null;
    const outlets = new Set(stories.map((s) => siteOf(s.url)).filter(Boolean)).size;
    const age = Math.max(0, (now - at) / (24 * HOUR));
    const score = lead.analysis?.finalScore ?? null;
    const notes = modelNotes(lead);
    topics.push({
      id: lead.id,
      title: r?.title || lead.title,
      headline: lead.title,
      score,
      // The desk's own score, a lift for each further outlet, and a slow fade over a month.
      rank: Math.round((score ?? 50) + Math.min(outlets - 1, 3) * 8 + Math.min(related.length, 2) * 3 - Math.min(age, 30) * 0.5),
      format: r?.format || formatFor(lead.title),
      angle: r?.angle || notes.angle,
      why: notes.why,
      published: lead.published_at || null,
      stories,
      related: related.slice(0, 4).map((p) => story(p.item)),
      outlets,
      research: r ? { sites: r.sites, links: r.links, sources: r.sites.filter((s) => s.counts).length, updatedAt: r.updatedAt } : null,
      article: live ? { id: live.id, slug: live.slug, status: live.status, title: live.title } : null,
      ...stageOf({ research: r, article: live, used: live ? usedIn[live.slug] || [] : [], inShow: Boolean(live) && inShow.has(live.slug), viaJournal })
    });
  }
  // Work already started stays on top; then the best leads.
  const begun = (t) => Number(Boolean(t.research || t.article) && t.stage !== "episode");
  topics.sort((a, b) => begun(b) - begun(a) || b.rank - a.rank);
  return topics.slice(0, limit);
}
