// Culture Engine — articles: a story written up long-form for a desk's journal.
//
// Any desk can carry one article per story. A desk that names a journal
// (culture.journal in its profile) publishes them there; on any other desk they
// are the desk's own, and what its podcast is made from (articleHome). The
// article is written by Claude, in the Podcast tab (lib/research.js), in the
// Chat tab on a desk with a journal, or through the MCP server; this module only
// checks what arrives, keeps it for Review and writes the approved one out.
//
// What goes out is a folder for a static journal:
//
//   <slug>/article.json            the manifest: every word of the article, as data
//   <slug>/media/social/NN-….png   the story's approved graphics, feed size
//
// The journal renders its own page from article.json, so no HTML is written
// here and none is accepted: text is plain, with **bold**, *italic* and
// [text](https://link) as its only marks. An article names its sources or it
// is refused, and the story's own link is always one of them.
//
// Like a graphic, an article only leaves the Mac after a person approves it.

import { isFinished } from "./finished.js";
import { brandFamilies, renderAsset, svgToJpeg } from "./render.js";
import { CultureError } from "./store.js";
import { zip } from "./vendor/zip.js";

export const ARTICLE_STATUSES = ["needs_review", "approved", "rejected", "exported"];
/** The body blocks an article is written in. (A journal may render more; these need no media.) */
export const ARTICLE_BLOCKS = ["p", "h2", "h3", "quote", "list", "callout", "stat"];
export const MIN_ARTICLE_WORDS = 300;
const MAX_BLOCKS = 80;

const bad = (message, field) => new CultureError("invalid_article", message, 400, field);
const text = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
const isHttp = (value) => /^https?:\/\/[^\s"<>]+$/i.test(String(value || ""));
// A manifest is data. Markup in it would print as text on the journal, so it is refused here, where the writer can fix it.
const MARKUP = /<\/?[a-z][^>]*>/i;

function line(value, field, { max, required = true } = {}) {
  const out = text(value);
  if (!out) {
    if (required) throw bad(`${field} is required.`, field);
    return "";
  }
  if (out.length > max) throw bad(`${field} is ${out.length} characters; keep it under ${max}.`, field);
  if (MARKUP.test(out)) throw bad(`${field} contains HTML. Write plain text: **bold**, *italic* and [text](https://link) are the only marks.`, field);
  return out;
}

export function slugify(value) {
  const slug = String(value || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.slice(0, 70).replace(/-+$/g, "") || "article";
}

function cleanBlock(block, i) {
  const field = `body[${i}]`;
  const type = block && typeof block === "object" ? block.type : null;
  if (!ARTICLE_BLOCKS.includes(type)) throw bad(`${field} has type ${JSON.stringify(type)}. Use one of ${ARTICLE_BLOCKS.join(", ")}.`, field);
  if (type === "list" || type === "callout") {
    const items = (Array.isArray(block.items) ? block.items : []).map((item, k) => line(item, `${field}.items[${k}]`, { max: 400 })).slice(0, 12);
    if (!items.length) throw bad(`${field} (${type}) needs items.`, field);
    if (type === "list") return { type, items, ...(block.ordered === true ? { ordered: true } : {}) };
    return { type, title: line(block.title, `${field}.title`, { max: 80, required: false }) || "Key takeaways", items };
  }
  if (type === "quote") {
    // A quote is somebody's words: it says whose, or it is a paragraph.
    return { type, text: line(block.text, `${field}.text`, { max: 500 }), cite: line(block.cite, `${field}.cite`, { max: 160 }) };
  }
  if (type === "stat") {
    return { type, figure: line(block.figure, `${field}.figure`, { max: 16 }), text: line(block.text, `${field}.text`, { max: 400 }) };
  }
  return { type, text: line(block.text, `${field}.text`, { max: type === "p" ? 1800 : 140 }) };
}

const wordsIn = (block) => [block.text, block.title, ...(block.items || [])].filter(Boolean).join(" ").split(/\s+/).filter(Boolean).length;

/**
 * An article as written, checked and trimmed to what is stored. `item` is the
 * story it is about: its link joins the sources when the writer left it out.
 * `sections` is the desk's journal sections (the first is the default).
 */
export function cleanArticle(input = {}, { item = {}, sections = [] } = {}) {
  const title = line(input.title, "title", { max: 140 });
  if (title.length < 12) throw bad("title is too short to be a headline.", "title");
  const accent = line(input.title_accent ?? input.titleAccent, "title_accent", { max: 80, required: false });
  if (accent && !title.includes(accent)) throw bad("title_accent must be words taken from the title, exactly as written there.", "title_accent");

  if (!Array.isArray(input.body) || !input.body.length) throw bad("body must be a list of blocks.", "body");
  if (input.body.length > MAX_BLOCKS) throw bad(`body has ${input.body.length} blocks; keep it under ${MAX_BLOCKS}.`, "body");
  const body = input.body.map(cleanBlock);
  if (body[0].type !== "p") throw bad("body must open with a paragraph: the lead.", "body");
  const words = body.reduce((n, block) => n + wordsIn(block), 0);
  if (words < MIN_ARTICLE_WORDS) throw bad(`The article is ${words} words. A journal article needs at least ${MIN_ARTICLE_WORDS}.`, "body");

  const sources = [];
  const seen = new Set();
  const add = (name, url, headline) => {
    const key = String(url).replace(/[#?].*$/, "").replace(/\/$/, "").toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    sources.push({ name, ...(headline ? { title: headline } : {}), url: String(url) });
  };
  (Array.isArray(input.sources) ? input.sources : []).slice(0, 30).forEach((s, i) => {
    if (!isHttp(s?.url)) throw bad(`sources[${i}].url must be an http(s) link.`, "sources");
    add(line(s.name, `sources[${i}].name`, { max: 80 }), s.url, line(s.title, `sources[${i}].title`, { max: 220, required: false }));
  });
  const storyUrl = item.canonical_url || item.original_url;
  if (isHttp(storyUrl)) add(text(item.source_name) || new URL(storyUrl).hostname.replace(/^www\./, ""), storyUrl, text(item.title).slice(0, 220));
  if (!sources.length) throw bad("sources needs at least one entry: every article names where its facts came from.", "sources");

  const faq = (Array.isArray(input.faq) ? input.faq : []).slice(0, 8).map((f, i) => ({
    q: line(f?.q, `faq[${i}].q`, { max: 160 }),
    a: line(f?.a, `faq[${i}].a`, { max: 700 })
  }));
  const tags = [...new Set((Array.isArray(input.tags) ? input.tags : []).map((t, i) => line(t, `tags[${i}]`, { max: 40 })))].slice(0, 8);
  const section = line(input.section, "section", { max: 40, required: false }) || sections[0] || "";
  if (sections.length && !sections.includes(section)) throw bad(`section must be one of ${sections.join(", ")}.`, "section");

  return {
    title,
    ...(accent ? { titleAccent: accent } : {}),
    dek: line(input.dek, "dek", { max: 320 }),
    description: line(input.description, "description", { max: 200 }),
    ...(section ? { section } : {}),
    tags,
    body,
    faq,
    sources,
    words
  };
}

/**
 * Where a desk's articles go. With a journal, its public address. Without one,
 * nowhere public: they have no address, and only the desk's podcast uses them.
 */
export function articleHome(settings) {
  if (settings.journal) return { ...settings.journal, isPublic: true };
  const name = settings.brand?.name || settings.desk;
  return { name, url: "", author: name, sections: [], isPublic: false };
}

/** The address an article will have, or null for a desk with no journal. */
export const articleUrl = (home, slug) => (home.url ? `${home.url}${slug}/` : null);

/** "2026-12-21T14:03:11+00:00": an ISO date every reader of the manifest parses. */
const stamp = (value) => new Date(value).toISOString().replace(/\.\d{3}Z$/, "+00:00");

const fileSlug = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || "graphic";

/**
 * The story's graphics as the journal carries them: feed size, in the order
 * they were made, each with the caption that goes out with it. Finished
 * graphics (imported files) are left out: the journal hosts what the engine drew.
 * They are JPEGs because that address is also where a network fetches a graphic
 * from when it is posted (lib/posting.js), and Instagram takes nothing else.
 */
export function socialFiles(assets, { settings, item = {} } = {}) {
  const files = {};
  const social = [];
  const drawn = assets.filter((a) => (a.status === "approved" || a.status === "exported") && !isFinished(a));
  drawn.forEach((asset, index) => {
    const rendered = renderAsset(asset, { settings, item });
    const base = `media/social/${String(index + 1).padStart(2, "0")}-${fileSlug(asset.assetType)}`;
    const caption = asset.captions?.instagram || Object.entries(asset.captions || {}).find(([key, value]) => key !== "hashtags" && value)?.[1] || "";
    rendered.slides.forEach((svg, k) => {
      const file = rendered.slides.length > 1 ? `${base}-${k + 1}.jpg` : `${base}.jpg`;
      files[file] = svgToJpeg(svg, { width: rendered.width, families: brandFamilies(settings.brand) });
      social.push({
        file,
        type: asset.assetType,
        size: "feed",
        ...(rendered.slides.length > 1 ? { slide: k + 1, of: rendered.slides.length } : {}),
        assetId: asset.id,
        ...(k === 0 && caption ? { caption } : {}),
        ...(k === 0 && asset.captions?.hashtags ? { hashtags: asset.captions.hashtags } : {})
      });
    });
  });
  return { files, social };
}

/**
 * The folder a journal publishes: { slug, url, manifest, files } where files
 * maps a path inside the folder to its bytes. `journal` is the desk's journal
 * block, or articleHome(settings) for a desk with none; `publishedAt` is the article's first export (kept on a re-export).
 */
export function journalFolder(article, { journal, settings, item = {}, assets = [], publishedAt, now = new Date() } = {}) {
  if (!journal) throw new CultureError("no_journal", "This desk has no journal to publish to.", 409);
  const { files, social } = socialFiles(assets, { settings, item });
  const { words, ...written } = article.payload;
  const manifest = {
    slug: article.slug,
    status: "published",
    ...written,
    datePublished: stamp(publishedAt || now),
    dateModified: stamp(now),
    author: journal.author,
    social,
    origin: { engine: "culture-engine", desk: article.tenantId, itemId: article.itemId, articleId: article.id }
  };
  files["article.json"] = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
  // media: where each graphic will be served once the journal publishes the folder. A desk with no
  // journal serves nothing, so nothing of its can be posted from an address (lib/posting.js).
  const url = articleUrl(journal, article.slug);
  const media = url ? social.map(({ file, assetId }) => ({ assetId, file, url: `${url}${file}` })) : [];
  return { slug: article.slug, url, manifest, files, media };
}

/** The same folder as one ZIP, for the window's download: <slug>/article.json, <slug>/media/… */
export function journalZip(folder) {
  return zip(Object.fromEntries(Object.entries(folder.files).map(([name, bytes]) => [`${folder.slug}/${name}`, bytes])));
}

/** An article as the window and the tools list it: the row without its body. */
export const articleSummary = (a) => ({
  id: a.id,
  itemId: a.itemId,
  slug: a.slug,
  status: a.status,
  title: a.title,
  dek: a.payload?.dek,
  section: a.payload?.section,
  words: a.payload?.words,
  sources: (a.payload?.sources || []).length,
  writtenBy: a.writtenBy,
  story: a.itemTitle,
  publishedAt: a.publishedAt,
  updatedAt: a.updatedAt
});
