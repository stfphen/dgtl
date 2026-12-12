// Culture Engine — URL canonicalization, content hashing (dedupe) and text cleanup.
// Ported from the standalone engine unchanged in behaviour.

import crypto from "node:crypto";

// Tracking parameters stripped before dedupe.
const TRACKING = /^(utm_|fbclid|gclid|mc_|igshid|ref$|ref_src|si$|feature$)/i;

export function canonicalizeUrl(raw) {
  if (!raw) return null;
  try {
    const url = new URL(String(raw).trim());
    url.hash = "";
    const keep = [];
    for (const [key, value] of url.searchParams.entries()) if (!TRACKING.test(key)) keep.push([key, value]);
    url.search = "";
    keep.sort(([a], [b]) => a.localeCompare(b)).forEach(([key, value]) => url.searchParams.append(key, value));
    if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "") || "/";
    return url.toString().toLowerCase();
  } catch {
    return String(raw).trim() || null;
  }
}

export function contentHash({ title, canonical_url, raw_excerpt }) {
  const basis = `${String(title || "").trim().toLowerCase()}|${canonical_url || ""}|${String(raw_excerpt || "").trim().slice(0, 200).toLowerCase()}`;
  return crypto.createHash("sha256").update(basis).digest("hex").slice(0, 32);
}

const ENTITIES = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", hellip: "…", mdash: "—", ndash: "–" };

export function decodeEntities(text) {
  return String(text || "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z0-9#]+);/gi, (match, name) => ENTITIES[name.toLowerCase()] ?? match);
}

// Tags become spaces so "<p>one</p><p>two</p>" keeps its words apart. That also
// turns "in <a>Miami</a>." into "in Miami .", "(<i>x</i>)" into "( x )" and
// "<b>Nike</b>’s" into "Nike ’s", so those spaces are dropped: after an opening
// bracket or curly quote, and before punctuation, a closing curly quote or a
// possessive 's that ends a word (a left quote typed as the apostrophe, as in
// "Canon <a></a>‘s", becomes ’). ".NET", ".com", ".5", "the ’90s" and
// "rock ’n’ roll" keep their space: the mark must end the word.
export function stripHtml(html) {
  if (!html) return "";
  return decodeEntities(
    String(html)
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\s+/g, " ")
    .replace(/([(“‘]) /g, "$1")
    .replace(/ ([.,;:!?)”’]|['’]s)(?=[\s.,;:!?)"”’]|$)/g, "$1")
    .replace(/(\w) ?‘s(?=[\s.,;:!?)"”’]|$)/g, "$1’s")
    .trim();
}

// What publishers append to every feed excerpt: "Continue reading this article
// on …", "Read more at …", "Click here to view full gallery …", WordPress's
// "The post … appeared first on …", a bare trailing "Source" link, "[…]".
// Case-sensitive on purpose: "what would you like to read more of" stays.
const BOILERPLATE_TAIL = /(?:^|\s)(?:Continue reading\b|Read more at\b|Read the full (?:story|article)\b|Click here to view\b|View full gallery\b|The post .{1,240}? appeared first on\b)[\s\S]*$/;

export function trimBoilerplate(text) {
  return String(text || "")
    .replace(BOILERPLATE_TAIL, "")
    .trim()
    .replace(/([.!?…”"])\s+(?:Source|Via)$/, "$1")
    .replace(/\s*\[(?:…|\.\.\.)\]$/, "…")
    .trim();
}

export function excerpt(text, n = 400) {
  const clean = trimBoilerplate(stripHtml(text || ""));
  return clean.length > n ? `${clean.slice(0, n).trim()}…` : clean;
}

// A period after an initial or a common abbreviation does not end a sentence.
const NOT_AN_END = /(?:\b[A-Z]|\b(?:Mr|Ms|Mrs|Dr|St|Inc|Co|Corp|Ltd|Jr|Sr|vs|etc|No|approx))\.$/;

/**
 * The sentences of a plain-text passage, in order. A sentence ends at . ! ? or
 * … (and any closing quote) followed by a space and a capital, a digit or an
 * opening quote.
 */
export function sentences(text) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const out = [];
  let start = 0;
  for (const match of clean.matchAll(/[.!?…]["”’)]?(?=\s+["“‘(]?[\p{Lu}\d])/gu)) {
    if (NOT_AN_END.test(clean.slice(start, match.index + 1))) continue;
    const end = match.index + match[0].length;
    out.push(clean.slice(start, end).trim());
    start = end;
  }
  const rest = clean.slice(start).trim();
  if (rest) out.push(rest);
  return out.filter(Boolean);
}

// First sentence(s) up to `n` characters, cut on a sentence boundary when one exists.
export function leadSentences(text, n = 240) {
  const clean = stripHtml(text || "");
  if (clean.length <= n) return clean;
  const cut = clean.slice(0, n);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return end > n * 0.4 ? cut.slice(0, end + 1) : `${cut.replace(/\s+\S*$/, "")}…`;
}
