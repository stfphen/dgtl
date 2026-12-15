// Culture Engine Capture — reads the page and says what it is.
//
// Injected into a tab only when the person asks (the toolbar button, the
// right-click menu, the keyboard shortcut or the section picker), never on its
// own. It returns one capture: what kind of thing this is (an article, a post,
// a thread, a video, an image, a selection, a picked section), whose it is, its
// words, when it was published, and the images on it that could serve as a
// reference. Nothing is sent from here: the popup shows the capture to the
// person, and the service worker sends what they approve.
//
// Site readers know the big networks' pages (Reddit, X, Instagram, TikTok,
// YouTube, LinkedIn, Threads, Bluesky, Mastodon, Facebook). Anything else is read
// from its JSON-LD, its Open Graph tags and its main block of paragraphs.
//
// A classic script, so it can be injected with chrome.scripting; everything
// lives on globalThis.CultureCapture in the extension's isolated world. The
// helpers that need no DOM are tested in Node (tests/capture-extension.test.js).

(() => {
  const VERSION = 1;
  if (globalThis.CultureCapture?.version === VERSION) return;

  const MAX_TEXT = 15000; // the server keeps 20,000; leave room for comments
  const MAX_IMAGES = 8;

  // -------------------------------------------------------------------------
  // Text
  // -------------------------------------------------------------------------

  /** Whitespace tidied, paragraphs kept. */
  function clean(value) {
    return String(value ?? "")
      .replace(/ /g, " ")
      .replace(/\r\n?/g, "\n")
      .replace(/[ \t\f\v]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  const oneLine = (value) => clean(value).replace(/\s+/g, " ");
  const cap = (value, max) => (value.length > max ? `${value.slice(0, max).replace(/\s+\S*$/, "")}…` : value);

  /**
   * A headline for words that have none (a post, a caption): the first
   * sentence, without links or a trailing run of hashtags, cut at a word.
   */
  function headlineFrom(value, max = 110) {
    const text = oneLine(value)
      .replace(/https?:\/\/\S+/g, "")
      .replace(/(?:\s*[#@][\p{L}\p{N}_]+)+\s*$/u, "")
      .replace(/\s{2,}/g, " ")
      .trim();
    if (!text) return "";
    const sentence = /^(.{20,}?[.!?…])(?:\s|$)/u.exec(text)?.[1] || text;
    if (sentence.length <= max) return sentence;
    const cut = sentence.slice(0, max);
    const space = cut.lastIndexOf(" ");
    return `${cut.slice(0, space > 40 ? space : max).replace(/[\s,;:–—-]+$/, "")}…`;
  }

  /** "Story - Site Name" / "Story | site.com": the publisher's tail goes. */
  function cleanTitle(title, { site = "", host = "" } = {}) {
    const value = oneLine(title);
    const match = /^(.*\S)\s+[-–—|·:]\s+([^-–—|·:]{2,60})$/.exec(value);
    if (!match) return value;
    const norm = (text) => String(text || "").toLowerCase().replace(/^www\./, "").replace(/\.[a-z]{2,}(?:\.[a-z]{2})?$/, "").replace(/[^a-z0-9]/g, "");
    const tail = norm(match[2]);
    return tail && (tail === norm(site) || tail === norm(host)) ? match[1] : value;
  }

  /** "15K likes, 230 comments - studio on December 1, 2025: "Caption"." */
  function parseInstagramMeta(description) {
    const value = oneLine(description);
    const match = /^(?:([\d.,]+[KMB]?)\s+likes?,\s*([\d.,]+[KMB]?)\s+comments?\s+-\s+)?([\w.]+)\s+on\s+([^:]{3,40}?):\s*["“]([\s\S]*?)["”]?\s*\.?\s*$/i.exec(value);
    if (!match) return null;
    return { likes: match[1] || null, comments: match[2] || null, handle: match[3], date: match[4], caption: clean(match[5]) };
  }

  const PLATFORMS = [
    [/(^|\.)reddit\.com$|^redd\.it$/, "reddit"],
    [/(^|\.)(x|twitter)\.com$/, "x"],
    [/(^|\.)instagram\.com$/, "instagram"],
    [/(^|\.)tiktok\.com$/, "tiktok"],
    [/(^|\.)youtube\.com$|^youtu\.be$/, "youtube"],
    [/(^|\.)linkedin\.com$/, "linkedin"],
    [/(^|\.)threads\.(net|com)$/, "threads"],
    [/(^|\.)bsky\.app$/, "bluesky"],
    [/(^|\.)facebook\.com$|^fb\.watch$/, "facebook"]
  ];

  function platformOf(url) {
    let host = "";
    try {
      host = new URL(url).hostname.toLowerCase();
    } catch {
      return "web";
    }
    return PLATFORMS.find(([pattern]) => pattern.test(host))?.[1] || "web";
  }

  function httpUrl(value, base) {
    // An empty value would resolve to the page itself: a lazy <img> with no
    // address yet must not become a "picture" of the page's own URL.
    const raw = String(value || "").trim();
    if (!raw) return "";
    try {
      const url = new URL(raw, base);
      return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
    } catch {
      return "";
    }
  }

  /** The largest candidate in a srcset. */
  function largestFromSrcset(srcset) {
    let best = null;
    for (const part of String(srcset || "").split(/,\s+(?=\S)/)) {
      const [url, descriptor = "1x"] = part.trim().split(/\s+/);
      const size = parseFloat(descriptor) * (descriptor.endsWith("x") ? 1000 : 1) || 0;
      if (url && (!best || size > best.size)) best = { url, size };
    }
    return best?.url || "";
  }

  /** Bigger versions where a network serves thumbnails by URL. */
  function upgradeImage(url) {
    if (/^https:\/\/pbs\.twimg\.com\/media\//.test(url)) return url.replace(/([?&]name=)[^&]+/, "$1large");
    return url;
  }

  const ago = (value) => {
    // new Date(null) is 1 January 1970: a missing attribute is no date at all.
    if (value === null || value === undefined || value === "") return null;
    const date = new Date(typeof value === "number" && value < 1e12 ? value * 1000 : value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  };

  // Letters and digits only, for comparing a title with what the page shows.
  const squash = (text) => oneLine(text).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

  /**
   * The first candidate headline the page actually shows (in its <title> or
   * its <h1>). JSON-LD "headline" is sometimes a description rather than the
   * headline (Wikipedia puts the Wikidata summary there), so a candidate that
   * appears nowhere on the page loses to one that does.
   */
  function pickHeadline(candidates, shown) {
    const list = candidates.map(oneLine).filter(Boolean);
    const page = squash(shown);
    return list.find((text) => {
      const key = squash(text).slice(0, 40);
      return key.length >= 3 && page.includes(key);
    }) || list[0] || "";
  }

  /** "Streetwear - Wikipedia" → "Wikipedia", when the tail names this site (its host or its publisher). */
  function siteFromTitle(title, { host = "", publisher = "" } = {}) {
    const match = /^(.*\S)\s+[-–—|·]\s+([^-–—|·:]{2,40})$/.exec(oneLine(title));
    if (!match || match[2].split(" ").length > 5) return "";
    const tail = squash(match[2]);
    const label = String(host).toLowerCase().replace(/^www\./, "").replace(/\.(?:co|com|org|net|gov|ac|edu)\.[a-z]{2}$/, "").replace(/\.[a-z]{2,}$/, "").split(".").pop() || "";
    const owner = squash(publisher);
    const names = [label, owner].filter((name) => name.length >= 3);
    return names.some((name) => tail.includes(name) || name.includes(tail)) ? oneLine(match[2]) : "";
  }

  // A class or id naming a block that is not the story ("related-links",
  // "article-comments", "newsletter-signup", Wikipedia's "reflist"). Whole
  // tokens only, and never a state flag on a wrapper: "comments-enabled",
  // "has-social" and "with-sidebar" do not hide the story itself.
  const NOISE_WORDS = "related|recommended|recommendations|newsletter|subscribe|subscription|promo|advert|advertisement|ads?|sponsor|sponsored|share|sharing|social|comments?|outbrain|taboola|paywall|signup|cookies?|breadcrumbs?|author-bio|more-stories|read-more|tags|tag-list|caption|references|reflist|footnotes?|navbox|toc|sidebar|editsection";
  const NOISE = new RegExp(`^(?!(?:has|is|with|no|show|enable|enabled|js)[-_])(?:[a-z0-9]+[-_])?(?:${NOISE_WORDS})(?:[-_](?:box|widget|list|module|container|wrapper|wrap|section|block|links|bar|rail|teaser|cta|area|unit|slot|banner|panel|tools|buttons|count|form))?$`, "i");
  const isNoiseName = (token) => Boolean(token) && NOISE.test(token);

  // Wikipedia-style citation marks: "1990s.[1][2] Emerging" → "1990s. Emerging".
  const dropCitations = (text) => String(text || "").replace(/\[(?:\d{1,3}|citation needed|note \d{1,3})\]/gi, "");

  /**
   * A date as a page prints it: "October 17, 2024 at 3:06 AM" (a Bluesky feed)
   * or "3:06 AM · Oct 17, 2024" (a Bluesky post). Read in the browser's own
   * time zone, which is the one the page printed it in.
   */
  function shownDate(text) {
    const value = oneLine(text).replace(" at ", " ").replace(/^(\d{1,2}:\d{2}\s*[AP]M)\s*·\s*(.+)$/i, "$2 $1");
    if (!/\b\d{4}\b/.test(value)) return null;
    return ago(Date.parse(value));
  }

  const helpers = { clean, oneLine, headlineFrom, cleanTitle, pickHeadline, shownDate, siteFromTitle, isNoiseName, dropCitations, parseInstagramMeta, platformOf, httpUrl, largestFromSrcset, upgradeImage, ago };

  // Everything below reads the DOM; in Node only the helpers above are used.
  if (typeof document === "undefined") {
    globalThis.CultureCapture = { version: VERSION, helpers };
    return;
  }

  // -------------------------------------------------------------------------
  // The page's own description of itself
  // -------------------------------------------------------------------------

  const abs = (value) => httpUrl(value, location.href);
  const host = () => location.hostname.replace(/^www\./, "");

  function metaTag(...names) {
    for (const name of names) {
      const el = document.querySelector(`meta[property="${name}"], meta[name="${name}"], meta[itemprop="${name}"]`);
      const value = el?.getAttribute("content")?.trim();
      if (value) return value;
    }
    return "";
  }

  /** Every JSON-LD object on the page, @graph and arrays flattened. */
  function jsonLd() {
    const out = [];
    const visit = (node) => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) return node.forEach(visit);
      out.push(node);
      if (node["@graph"]) visit(node["@graph"]);
    };
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        visit(JSON.parse(script.textContent));
      } catch {
        // a broken block is skipped
      }
    }
    return out;
  }

  const typesOf = (node) => [].concat(node?.["@type"] || []).map(String);
  const ARTICLE_TYPES = /^(Article|NewsArticle|ReportageNewsArticle|AnalysisNewsArticle|OpinionNewsArticle|ReviewNewsArticle|BlogPosting|LiveBlogPosting|TechArticle|ScholarlyArticle|Report|SocialMediaPosting|DiscussionForumPosting|VideoObject)$/;

  function namesOf(value) {
    return []
      .concat(value || [])
      .map((v) => (typeof v === "string" ? v : v?.name))
      .filter((v) => v && !/^https?:\/\//.test(v))
      .map(oneLine);
  }

  function imageOf(value) {
    const first = [].concat(value || [])[0];
    return typeof first === "string" ? first : first?.url || first?.contentUrl || "";
  }

  /** Is this og/canonical URL about the page we are on? Single-page apps leave stale tags behind. */
  function fresh(url, key = location.pathname) {
    if (!url) return false;
    try {
      const path = new URL(url, location.href).pathname.replace(/\/+$/, "");
      return path === location.pathname.replace(/\/+$/, "") || (key && path.includes(key));
    } catch {
      return false;
    }
  }

  function canonicalUrl() {
    const link = document.querySelector('link[rel="canonical"]')?.getAttribute("href");
    const og = metaTag("og:url");
    for (const candidate of [link, og]) {
      const url = abs(candidate);
      if (url && fresh(url)) return url;
    }
    return location.href;
  }

  // -------------------------------------------------------------------------
  // Words
  // -------------------------------------------------------------------------

  /**
   * Text of a small element (a post), with emoji drawn as images kept as their
   * alt text and line breaks where the post has them. Big blocks use innerText.
   */
  function textOf(el) {
    if (!el) return "";
    let out = "";
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) out += child.data;
        else if (child.nodeType === Node.ELEMENT_NODE) {
          const tag = child.tagName;
          if (tag === "BR") out += "\n";
          else if (tag === "IMG") {
            const alt = child.getAttribute("alt") || "";
            if (alt && alt.length <= 8) out += alt;
          } else if (!/^(SCRIPT|STYLE|NOSCRIPT|SVG|BUTTON|TEMPLATE)$/.test(tag)) {
            const block = /^(P|DIV|LI|H[1-6]|BLOCKQUOTE|SECTION|ARTICLE|FIGCAPTION|PRE|UL|OL)$/.test(tag);
            if (block) out += "\n";
            walk(child);
            if (block) out += "\n";
          }
        }
      }
    };
    walk(el);
    return clean(out);
  }

  // Page furniture: never part of a story.
  const CHROME = "nav, footer, aside, form, button, dialog, [role=navigation], [role=complementary], [role=contentinfo], [aria-hidden=true], [hidden], script, style, noscript, template";
  const noisy = (node) => [...(node.classList || []), node.id || ""].some(isNoiseName);

  /** Inside nav, footer, a form, an ad or a share bar (up to `stop`, exclusive)? */
  function isFurniture(el, stop, { names = true } = {}) {
    for (let node = el; node && node !== stop; node = node.parentElement) {
      if (node.matches?.(CHROME)) return true;
      if (names && noisy(node)) return true;
    }
    return false;
  }

  /** The element holding most of the page's paragraph text (readability's old trick). */
  function mainBlock(root = document.body) {
    const credit = new Map();
    for (const p of root.querySelectorAll("p")) {
      const length = oneLine(p.innerText).length;
      if (length < 40 || isFurniture(p, root, { names: false })) continue;
      const parent = p.parentElement;
      if (!parent) continue;
      credit.set(parent, (credit.get(parent) || 0) + length);
      if (parent.parentElement) credit.set(parent.parentElement, (credit.get(parent.parentElement) || 0) + length / 2);
    }
    let best = null;
    let most = 0;
    for (const [el, score] of credit) if (score > most) [best, most] = [el, score];
    return best;
  }

  /** The story's paragraphs, headings, quotes and list items, in order. */
  function articleText(scope) {
    if (!scope) return "";
    const blocks = [];
    let total = 0;
    for (const el of scope.querySelectorAll("p, h2, h3, blockquote, li")) {
      if (isFurniture(el, scope)) continue;
      if (el.parentElement?.closest("p, blockquote, li") && scope.contains(el.parentElement.closest("p, blockquote, li"))) continue;
      const text = oneLine(dropCitations(el.innerText));
      if (!text) continue;
      if (el.tagName === "P" && text.length < 30 && !/[.!?…”"]$/.test(text)) continue;
      if (el.tagName === "LI" && (text.length < 25 || el.closest("nav, menu"))) continue;
      const heading = /^H[23]$/.test(el.tagName);
      // A heading whose section was all furniture ("References", "External links") goes.
      if (heading && blocks.at(-1)?.heading) total -= blocks.pop().text.length;
      blocks.push({ text, heading });
      total += text.length;
      if (total > MAX_TEXT) break;
    }
    while (blocks.at(-1)?.heading) blocks.pop();
    return cap(blocks.map((block) => block.text).join("\n\n"), MAX_TEXT);
  }

  // -------------------------------------------------------------------------
  // Images: references, never drawn into a graphic
  // -------------------------------------------------------------------------

  function srcOf(img) {
    const candidates = [img.currentSrc, largestFromSrcset(img.getAttribute("srcset")), img.getAttribute("src"), img.getAttribute("data-src"), img.getAttribute("data-lazy-src"), largestFromSrcset(img.getAttribute("data-srcset"))];
    return candidates.map((value) => abs(value)).find(Boolean) || "";
  }

  function images(root = document, { first = [], limit = MAX_IMAGES } = {}) {
    const found = new Map();
    const add = (value, { width = 0, height = 0, alt = "", rank = 0 } = {}) => {
      const url = upgradeImage(abs(value));
      if (!url || found.has(url) || /\.svg(?:[?#]|$)/i.test(url) || /\/(?:emoji|profile_images|avatars?|icons?|logo)[/_-]/i.test(url)) return;
      found.set(url, { url, width: Math.round(width), height: Math.round(height), alt: cap(oneLine(alt), 200), rank });
    };
    first.forEach((url, i) => add(url, { rank: 1e9 - i }));
    for (const img of root.querySelectorAll("img")) {
      if (img.closest("nav, footer, header nav, [role=navigation]")) continue;
      const box = img.getBoundingClientRect();
      const width = Math.max(img.naturalWidth || 0, box.width);
      const height = Math.max(img.naturalHeight || 0, box.height);
      if (width < 160 || height < 120) continue;
      add(srcOf(img), { width: img.naturalWidth || box.width, height: img.naturalHeight || box.height, alt: img.alt, rank: box.width * box.height });
    }
    for (const video of root.querySelectorAll("video[poster]")) add(video.getAttribute("poster"), { width: video.videoWidth, height: video.videoHeight, rank: 1e6 });
    return [...found.values()].sort((a, b) => b.rank - a.rank).slice(0, limit).map(({ rank, ...image }) => image);
  }

  // -------------------------------------------------------------------------
  // Any page: JSON-LD, Open Graph, the main block of paragraphs
  // -------------------------------------------------------------------------

  function readGeneric() {
    const ld = jsonLd().find((node) => typesOf(node).some((t) => ARTICLE_TYPES.test(t)));
    const publisher = typeof ld?.publisher === "string" ? ld.publisher : ld?.publisher?.name || "";
    const site = oneLine(metaTag("og:site_name", "application-name") || siteFromTitle(document.title, { host: location.hostname, publisher }) || publisher || host());
    const h1 = document.querySelector("h1")?.innerText || "";
    const headline = pickHeadline([ld?.headline, ld?.name, metaTag("og:title"), metaTag("twitter:title"), h1, document.title], `${document.title} ${h1}`);
    const title = cleanTitle(headline, { site, host: location.hostname });
    const description = oneLine(metaTag("og:description", "twitter:description", "description"));
    const scope = document.querySelector("[itemprop=articleBody]") || mainBlock();
    const ldBody = typeof ld?.articleBody === "string" ? clean(ld.articleBody) : "";
    const body = ldBody.length > 500 ? cap(ldBody, MAX_TEXT) : articleText(scope);
    const authorMeta = metaTag("author", "article:author", "parsely-author", "sailthru.author");
    const authors = namesOf(ld?.author).concat(authorMeta && !/^https?:/.test(authorMeta) ? [authorMeta] : []);
    const published = ld?.datePublished || metaTag("article:published_time", "datePublished", "pubdate", "date") || document.querySelector("article time[datetime], main time[datetime]")?.getAttribute("datetime");
    const isArticle = Boolean(ld) || metaTag("og:type") === "article" || body.length > 1200;
    return {
      kind: typesOf(ld).includes("VideoObject") ? "video" : isArticle ? "article" : "page",
      platform: "web",
      url: canonicalUrl(),
      title,
      text: body.length >= 200 ? body : description || body,
      author: [...new Set(authors)].slice(0, 3).join(", "),
      site,
      published_at: ago(published),
      images: images(document, { first: [metaTag("og:image", "twitter:image"), imageOf(ld?.image)].filter(Boolean) })
    };
  }

  // -------------------------------------------------------------------------
  // Reddit
  // -------------------------------------------------------------------------

  const REDDIT = "https://www.reddit.com";
  const QUIET = new Set(["AutoModerator", "[deleted]"]);

  function redditImage(post) {
    const preview = post.preview?.images?.[0]?.source?.url;
    if (preview) return preview;
    const gallery = post.gallery_data?.items?.[0]?.media_id;
    if (gallery && post.media_metadata?.[gallery]?.s?.u) return post.media_metadata[gallery].s.u;
    return post.post_hint === "image" ? post.url_overridden_by_dest || post.url : "";
  }

  function redditFromJson(data, commentId) {
    const post = data?.[0]?.data?.children?.[0]?.data;
    if (!post?.title) return null;
    const comments = (data?.[1]?.data?.children || [])
      .filter((c) => c.kind === "t1" && c.data?.body && !c.data.stickied && !QUIET.has(c.data.author) && !/^\[(deleted|removed)\]$/.test(c.data.body))
      .map((c) => c.data);
    const focus = commentId ? comments.find((c) => c.id === commentId) : null;
    const top = comments.filter((c) => c !== focus).slice(0, 5).map((c) => ({ author: `u/${c.author}`, score: c.score, text: cap(clean(c.body), 600) }));
    const sub = post.subreddit_name_prefixed || `r/${post.subreddit}`;
    const linked = !post.is_self && post.url_overridden_by_dest && !/reddit\.com|redd\.it/.test(post.url_overridden_by_dest) ? post.url_overridden_by_dest : "";
    return {
      kind: "thread",
      platform: "reddit",
      url: focus ? `${REDDIT}${focus.permalink}` : `${REDDIT}${post.permalink}`,
      title: oneLine(post.title),
      text: focus ? clean(focus.body) : clean(post.selftext || ""),
      author: `u/${focus ? focus.author : post.author}`,
      site: `${sub} on Reddit`,
      published_at: ago(focus ? focus.created_utc : post.created_utc),
      images: [redditImage(post)].filter(Boolean).map((url) => ({ url, width: post.preview?.images?.[0]?.source?.width || 0, height: post.preview?.images?.[0]?.source?.height || 0, alt: "" })),
      stats: { score: post.score, comments: post.num_comments },
      comments: top,
      linked,
      notes: [focus ? "One comment in the thread: its words are the text." : "", post.over_18 ? "Marked NSFW on Reddit." : ""].filter(Boolean)
    };
  }

  function redditPostFromElement(el) {
    const permalink = el.getAttribute("permalink");
    if (!permalink && !el.getAttribute("post-title")) return null;
    const body = el.querySelector('[slot="text-body"], [id$="-post-rtjson-content"]');
    const image = el.querySelector('img[src*="redd.it"], img[src*="redditmedia"]');
    return {
      kind: "thread",
      platform: "reddit",
      url: permalink ? `${REDDIT}${permalink}` : location.href,
      title: oneLine(el.getAttribute("post-title") || el.querySelector('[slot="title"]')?.innerText || ""),
      text: body ? clean(body.innerText) : "",
      author: el.getAttribute("author") ? `u/${el.getAttribute("author")}` : "",
      site: el.getAttribute("subreddit-prefixed-name") ? `${el.getAttribute("subreddit-prefixed-name")} on Reddit` : "Reddit",
      published_at: ago(el.getAttribute("created-timestamp")),
      images: image ? [{ url: srcOf(image), width: image.naturalWidth, height: image.naturalHeight, alt: image.alt || "" }] : [],
      stats: { score: Number(el.getAttribute("score")) || null, comments: Number(el.getAttribute("comment-count")) || null }
    };
  }

  function redditCommentFromElement(el) {
    const body = el.querySelector('[slot="comment"], [id$="-comment-rtjson-content"]');
    if (!body) return null;
    const post = document.querySelector("shreddit-post");
    return {
      kind: "thread",
      platform: "reddit",
      url: el.getAttribute("permalink") ? `${REDDIT}${el.getAttribute("permalink")}` : location.href,
      title: oneLine(post?.getAttribute("post-title") || document.title),
      text: clean(body.innerText),
      author: el.getAttribute("author") ? `u/${el.getAttribute("author")}` : "",
      site: post?.getAttribute("subreddit-prefixed-name") ? `${post.getAttribute("subreddit-prefixed-name")} on Reddit` : "Reddit",
      published_at: ago(el.querySelector("time[datetime]")?.getAttribute("datetime")),
      images: [],
      notes: ["One comment in the thread: its words are the text."]
    };
  }

  async function readReddit() {
    const match = /^\/r\/([^/]+)\/comments\/([a-z0-9]+)(?:\/[^/]*\/([a-z0-9]+))?/i.exec(location.pathname);
    if (!match) return null;
    try {
      const path = location.pathname.replace(/\/+$/, "");
      const response = await fetch(`${location.origin}${path}.json?raw_json=1&limit=12&sort=top`, { credentials: "include", headers: { accept: "application/json" } });
      if (response.ok) {
        const post = redditFromJson(await response.json(), match[3]);
        if (post) return post;
      }
    } catch {
      // the page itself is still there to read
    }
    const el = document.querySelector("shreddit-post");
    return el ? redditPostFromElement(el) : null;
  }

  // -------------------------------------------------------------------------
  // X
  // -------------------------------------------------------------------------

  // X ships two sets of markup. The older one tags everything with
  // data-testid ("tweetText", "User-Name", <time datetime>); the newer one
  // (seen signed out, late 2026) has plain <article>s with no test ids and the
  // date only as link text ("3:50 PM · Mar 21, 2006"). Read either.
  const X_STATUS = /^\/(\w{1,15})\/status\/(\d+)$/;
  const X_MEDIA = /^https:\/\/pbs\.twimg\.com\/(?:media|ext_tw_video_thumb|amplify_video_thumb|tweet_video_thumb)\//;

  function tweetFrom(article) {
    const text = textOf(article.querySelector('[data-testid="tweetText"]') || article.querySelector("div[lang][dir], span[lang][dir]"));
    // The post's own link: the one its date is on.
    const statusLinks = [...article.querySelectorAll('a[href*="/status/"]')].filter((a) => X_STATUS.test(a.getAttribute("href")));
    const link = article.querySelector("time[datetime]")?.closest("a[href*='/status/']") || statusLinks.find((a) => /\d/.test(a.innerText)) || statusLinks[0];
    let name = "";
    let handle = "";
    const legacy = article.querySelector('[data-testid="User-Name"]');
    if (legacy) {
      const lines = legacy.innerText.split("\n").map((s) => s.trim()).filter(Boolean);
      name = lines[0] || "";
      handle = lines.find((s) => /^@\w+$/.test(s)) || "";
    } else {
      const profiles = [...article.querySelectorAll('a[href^="/"]')].filter((a) => /^\/\w{1,15}$/.test(a.getAttribute("href")));
      handle = profiles.map((a) => oneLine(a.innerText)).find((s) => /^@\w+$/.test(s)) || "";
      const own = handle ? `/${handle.slice(1).toLowerCase()}` : "";
      name = profiles.filter((a) => a.getAttribute("href").toLowerCase() === own).map((a) => oneLine(a.innerText)).find((s) => s && s !== handle) || "";
    }
    const photos = [...article.querySelectorAll('[data-testid="tweetPhoto"] img, img[src*="pbs.twimg.com/"]')].map((img) => upgradeImage(srcOf(img))).filter((url) => X_MEDIA.test(url));
    const poster = article.querySelector("video[poster]")?.getAttribute("poster");
    if (!text && !photos.length && !poster) return null;
    const time = article.querySelector("time[datetime]")?.getAttribute("datetime");
    return {
      kind: "post",
      platform: "x",
      url: link ? abs(link.getAttribute("href")).replace(/\/(?:photo|video|analytics)\/.*$/, "") : location.href,
      title: headlineFrom(text) || (name ? `${name} on X` : "A post on X"),
      text,
      author: name && handle ? `${name} (${handle})` : handle || name,
      site: handle ? `${handle} on X` : "X",
      published_at: time ? ago(time) : shownDate(link?.innerText || link?.getAttribute("aria-label") || ""),
      images: [...new Set([...photos, poster].filter(Boolean))].map((url) => ({ url, width: 0, height: 0, alt: "" }))
    };
  }

  function readX() {
    const match = /^\/([^/]+)\/status\/(\d+)/.exec(location.pathname);
    if (!match) return null;
    const articles = [...document.querySelectorAll("article")];
    // The post itself carries a link to its own status (its date); replies link theirs.
    const own = (a) => [...a.querySelectorAll('a[href*="/status/"]')].some((l) => (X_STATUS.exec(l.getAttribute("href")) || [])[2] === match[2]);
    const article = articles.find(own) || articles[0];
    return article ? tweetFrom(article) : null;
  }

  // -------------------------------------------------------------------------
  // Instagram
  // -------------------------------------------------------------------------

  const INSTAGRAM_UI = /^(like|reply|comment|share|save|follow|following|more|see translation|view all \d+ comments|add a comment…?|liked by .*|\d+[smhdw]|\d[\d,.]*[kmb]? likes?|audio is muted.*|original audio|·|edited|verified)$/i;

  function instagramFromArticle(article) {
    const link = article.querySelector('a[href*="/p/"], a[href*="/reel/"]');
    const handle = article.querySelector('header a[href^="/"]')?.getAttribute("href")?.split("/").filter(Boolean)[0] || "";
    const lines = clean(article.innerText).split("\n").map((l) => l.trim()).filter((l) => l && !INSTAGRAM_UI.test(l) && l !== handle);
    const text = clean(lines.join("\n"));
    const img = [...article.querySelectorAll("img")].filter((i) => (i.naturalWidth || 0) >= 300).sort((a, b) => b.naturalWidth - a.naturalWidth)[0];
    return {
      kind: "post",
      platform: "instagram",
      url: link ? abs(link.getAttribute("href")) : location.href,
      title: headlineFrom(text) || (handle ? `@${handle} on Instagram` : "A post on Instagram"),
      text,
      author: handle ? `@${handle}` : "",
      site: handle ? `@${handle} on Instagram` : "Instagram",
      published_at: ago(article.querySelector("time[datetime]")?.getAttribute("datetime")),
      images: img ? [{ url: srcOf(img), width: img.naturalWidth, height: img.naturalHeight, alt: img.alt || "" }] : []
    };
  }

  function readInstagram() {
    const match = /\/(p|reel|reels|tv)\/([\w-]+)/.exec(location.pathname);
    if (!match) return null;
    const code = match[2];
    const current = fresh(metaTag("og:url"), code);
    const meta = current ? parseInstagramMeta(metaTag("og:description")) : null;
    const scope = document.querySelector('div[role="dialog"] article, main article, article') || document.querySelector("main");
    const caption = oneLine(scope?.querySelector("h1")?.innerText || "") ? clean(scope.querySelector("h1").innerText) : meta?.caption || "";
    const handle = meta?.handle || scope?.querySelector('header a[href^="/"]')?.getAttribute("href")?.split("/").filter(Boolean)[0] || "";
    const posted = scope?.querySelector("time[datetime]")?.getAttribute("datetime");
    const img = [...(scope || document).querySelectorAll("img")].filter((i) => /cdninstagram|fbcdn/.test(i.currentSrc || i.src) && (i.naturalWidth || 0) >= 300).sort((a, b) => b.naturalWidth - a.naturalWidth)[0];
    const pictures = [img ? srcOf(img) : "", current ? metaTag("og:image") : ""].filter(Boolean);
    return {
      kind: match[1] === "p" ? "post" : "video",
      platform: "instagram",
      url: `https://www.instagram.com/${match[1] === "reels" ? "reel" : match[1]}/${code}/`,
      title: headlineFrom(caption) || (handle ? `@${handle} on Instagram` : "A post on Instagram"),
      text: caption,
      author: handle ? `@${handle}` : "",
      site: handle ? `@${handle} on Instagram` : "Instagram",
      published_at: ago(posted),
      images: [...new Set(pictures)].map((url) => ({ url, width: 0, height: 0, alt: img?.alt || "" })),
      stats: meta ? { likes: meta.likes, comments: meta.comments } : undefined,
      notes: caption ? [] : ["Instagram did not show the caption here. Open the post itself, or type it in."]
    };
  }

  // -------------------------------------------------------------------------
  // TikTok
  // -------------------------------------------------------------------------

  function readTikTok() {
    const match = /^\/@([\w.-]+)\/(video|photo)\/(\d+)/.exec(location.pathname);
    if (!match) return null;
    let item = null;
    try {
      const data = JSON.parse(document.getElementById("__UNIVERSAL_DATA_FOR_REHYDRATION__")?.textContent || "null");
      const struct = data?.__DEFAULT_SCOPE__?.["webapp.video-detail"]?.itemInfo?.itemStruct;
      if (struct?.id === match[3]) item = struct;
    } catch {
      item = null;
    }
    const desc = item?.desc ?? textOf(document.querySelector('[data-e2e="browse-video-desc"], [data-e2e="video-desc"]'));
    const handle = item?.author?.uniqueId || match[1];
    const cover = item?.video?.originCover || item?.video?.cover || item?.imagePost?.images?.[0]?.imageURL?.urlList?.[0] || "";
    return {
      kind: match[2] === "photo" ? "post" : "video",
      platform: "tiktok",
      url: `https://www.tiktok.com/@${handle}/${match[2]}/${match[3]}`,
      title: headlineFrom(desc) || `@${handle} on TikTok`,
      text: clean(desc),
      author: item?.author?.nickname ? `${item.author.nickname} (@${handle})` : `@${handle}`,
      site: `@${handle} on TikTok`,
      published_at: item?.createTime ? ago(Number(item.createTime)) : null,
      images: cover ? [{ url: cover, width: 0, height: 0, alt: "" }] : [],
      stats: item?.stats ? { likes: item.stats.diggCount, comments: item.stats.commentCount, views: item.stats.playCount } : undefined
    };
  }

  // -------------------------------------------------------------------------
  // YouTube
  // -------------------------------------------------------------------------

  const youtubeId = (url) => {
    try {
      const u = new URL(url, location.href);
      if (u.hostname === "youtu.be") return u.pathname.slice(1);
      return u.searchParams.get("v") || /^\/(?:shorts|live)\/([\w-]{6,})/.exec(u.pathname)?.[1] || "";
    } catch {
      return "";
    }
  };

  function youtubeVideo({ id, title, channel, description = "", shorts = false, published = null }) {
    return {
      kind: "video",
      platform: "youtube",
      url: shorts ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
      title: oneLine(title),
      text: clean(description.replace(/\n?(…|\.\.\.)?\s*(more|Show less)\s*$/i, "")),
      author: oneLine(channel),
      site: channel ? `${oneLine(channel)} on YouTube` : "YouTube",
      published_at: ago(published),
      images: [{ url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, width: 480, height: 360, alt: "" }]
    };
  }

  function readYouTube() {
    const id = youtubeId(location.href);
    if (!id) return null;
    const shorts = location.pathname.startsWith("/shorts/");
    if (shorts) {
      const active = document.querySelector("ytd-reel-video-renderer[is-active], ytd-shorts") || document;
      return youtubeVideo({
        id,
        shorts,
        title: active.querySelector("yt-shorts-video-title-view-model, h2.title, .ytShortsVideoTitleViewModelShortsVideoTitle")?.innerText || document.title.replace(/ - YouTube$/, ""),
        channel: active.querySelector("yt-reel-channel-bar-view-model a, ytd-channel-name a, .ytReelChannelBarViewModelChannelName a")?.innerText || ""
      });
    }
    const watch = document.querySelector("ytd-watch-metadata") || document;
    // The description only: the expander's own text starts with the
    // "1.3M views  3w ago" line. Expanded, the full text has its own node.
    const description = ["#description-inline-expander #expanded yt-attributed-string", "#description-inline-expander #snippet-text", "#description-inline-expander", "#description"]
      .map((selector) => watch.querySelector(selector)?.innerText || "")
      .find((text) => text.trim()) || "";
    // YouTube is a single-page app: its JSON-LD and meta tags can still describe
    // the previous video, so the date is used only from a block naming this one.
    const ld = jsonLd().find((node) => typesOf(node).includes("VideoObject") && JSON.stringify([node["@id"], node.url, node.embedUrl, node.thumbnailUrl]).includes(id));
    // Collapsed, the page holds only the description's first lines; the
    // JSON-LD for this video (when it names it) has the whole text.
    const full = typeof ld?.description === "string" && ld.description.length > description.length ? ld.description : description;
    return youtubeVideo({
      id,
      title: watch.querySelector("h1")?.innerText || document.title.replace(/ - YouTube$/, ""),
      channel: watch.querySelector("ytd-channel-name a, #owner #channel-name a")?.innerText || "",
      description: full,
      published: ld?.uploadDate || ld?.datePublished || null
    });
  }

  // -------------------------------------------------------------------------
  // LinkedIn, Bluesky, Threads, Mastodon, Facebook
  // -------------------------------------------------------------------------

  function linkedInPost(root) {
    const text = textOf(root.querySelector(".update-components-text, .feed-shared-update-v2__description, .feed-shared-inline-show-more-text, .attributed-text-segment-list__content"));
    const author = oneLine(root.querySelector(".update-components-actor__title span[aria-hidden='true'], .update-components-actor__name, .update-components-actor__title")?.innerText || "").split("\n")[0];
    const urn = (root.getAttribute?.("data-urn") || root.querySelector?.("[data-urn]")?.getAttribute("data-urn") || "").trim();
    if (!text && !author) return null;
    return {
      kind: "post",
      platform: "linkedin",
      url: /^urn:li:activity:\d+$/.test(urn) ? `https://www.linkedin.com/feed/update/${urn}/` : canonicalUrl(),
      title: headlineFrom(text) || `${author} on LinkedIn`,
      text,
      author,
      site: author ? `${author} on LinkedIn` : "LinkedIn",
      published_at: null,
      images: images(root, { limit: 4 })
    };
  }

  function readLinkedIn() {
    if (!/^\/(posts|feed\/update)\//.test(location.pathname)) return null;
    const root = document.querySelector(".feed-shared-update-v2, [data-urn^='urn:li:activity'], .main-feed-activity-card");
    const post = root ? linkedInPost(root) : null;
    if (post) return post;
    const title = metaTag("og:title");
    const text = clean(metaTag("og:description"));
    if (!text) return null;
    const author = /^(.*?) on LinkedIn/.exec(title)?.[1] || "";
    return { kind: "post", platform: "linkedin", url: canonicalUrl(), title: headlineFrom(text), text, author, site: author ? `${author} on LinkedIn` : "LinkedIn", published_at: null, images: images(document, { first: [metaTag("og:image")], limit: 4 }) };
  }

  // A feed card labels its post link with the date; a post page prints it as text.
  function blueskyDate(root) {
    const label = [...root.querySelectorAll('a[href*="/post/"][aria-label]')].map((a) => a.getAttribute("aria-label")).find((text) => /\b\d{4}\b/.test(text));
    if (label) return shownDate(label);
    const printed = [...root.querySelectorAll("div, span")].find((el) => !el.childElementCount && /[AP]M\s*·\s*\w+ \d{1,2}, \d{4}/.test(el.textContent));
    return printed ? shownDate(printed.textContent) : null;
  }

  function blueskyPost(root, url) {
    const text = textOf(root.querySelector('[data-testid="postText"]') || root.querySelector('[data-word-wrap="1"]'));
    const by = /(?:postThreadItem|feedItem)-by-(.+)$/.exec(root.getAttribute("data-testid") || "")?.[1] || "";
    if (!text) return null;
    return {
      kind: "post",
      platform: "bluesky",
      url,
      title: headlineFrom(text) || `@${by} on Bluesky`,
      text,
      author: by ? `@${by}` : "",
      site: by ? `@${by} on Bluesky` : "Bluesky",
      published_at: blueskyDate(root),
      images: images(root, { limit: 4 })
    };
  }

  function readBluesky() {
    const match = /^\/profile\/([^/]+)\/post\/([\w]+)/.exec(location.pathname);
    if (!match) return null;
    const items = [...document.querySelectorAll('[data-testid^="postThreadItem-by-"]')];
    const root = items.find((el) => el.getAttribute("data-testid").endsWith(match[1])) || items[0];
    return root ? blueskyPost(root, location.href) : null;
  }

  /** Threads, Mastodon and Facebook: their post pages describe the post in Open Graph. */
  function readMetaPost(platform, network) {
    if (!fresh(metaTag("og:url") || location.href)) return null;
    const text = clean(metaTag("og:description"));
    if (!text) return null;
    const title = oneLine(metaTag("og:title"));
    const handle = /\(@([^)]+)\)/.exec(title)?.[1] || /^\/@([^/]+)/.exec(location.pathname)?.[1] || "";
    const name = title.replace(/\s*\(@[^)]+\).*$/, "").replace(/ on (Threads|Facebook).*$/i, "");
    return {
      kind: "post",
      platform,
      url: canonicalUrl(),
      title: headlineFrom(text),
      text,
      author: handle ? `${name ? `${name} ` : ""}(@${handle})`.trim() : name,
      site: handle ? `@${handle} on ${network}` : name ? `${name} on ${network}` : network,
      published_at: ago(metaTag("article:published_time")),
      images: images(document, { first: [metaTag("og:image")], limit: 4 })
    };
  }

  const isMastodon = () => Boolean(document.getElementById("mastodon")) && /^\/@[^/]+\/\d+/.test(location.pathname);

  // -------------------------------------------------------------------------
  // What the person picked: a post inside a feed, or any block
  // -------------------------------------------------------------------------

  const CONTAINERS = [
    ["x", "article", "Post on X", (el) => tweetFrom(el)],
    ["reddit", "shreddit-comment", "Reddit comment", (el) => redditCommentFromElement(el)],
    ["reddit", "shreddit-post", "Reddit post", (el) => redditPostFromElement(el)],
    ["instagram", "article", "Instagram post", (el) => instagramFromArticle(el)],
    ["linkedin", ".feed-shared-update-v2, [data-urn^='urn:li:activity']", "LinkedIn post", (el) => linkedInPost(el)],
    ["bluesky", '[data-testid^="feedItem-by-"], [data-testid^="postThreadItem-by-"]', "Bluesky post", (el) => blueskyPost(el, abs(el.querySelector('a[href*="/post/"]')?.getAttribute("href")) || location.href)],
    ["youtube", "ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, ytd-reel-item-renderer, ytd-playlist-video-renderer, yt-lockup-view-model", "YouTube video", (el) => youtubeCard(el)],
    ["tiktok", '[data-e2e="user-post-item"], [data-e2e="recommend-list-item-container"], [id^="column-item-video-container"]', "TikTok video", (el) => tiktokCard(el)]
  ];

  function youtubeCard(el) {
    // The title link first: the thumbnail's link is the duration ("12:54").
    // (querySelector with a list returns the earliest in the page, so ask in turn.)
    const link = ["a#video-title-link", "a#video-title", "a.ytLockupMetadataViewModelTitle", "a.yt-lockup-metadata-view-model__title", 'a[href*="/watch?v="]', 'a[href*="/shorts/"]']
      .map((selector) => el.querySelector(selector))
      .find(Boolean);
    const id = link ? youtubeId(link.getAttribute("href")) : "";
    if (!id) return null;
    const heading = el.querySelector("h3");
    return youtubeVideo({
      id,
      shorts: /\/shorts\//.test(link.getAttribute("href")),
      title: link.getAttribute("title") || heading?.getAttribute("title") || el.querySelector(".ytLockupMetadataViewModelTitle, .yt-lockup-metadata-view-model__title, #video-title")?.innerText || heading?.innerText || link.innerText || "",
      channel: el.querySelector("ytd-channel-name a, ytd-channel-name, .ytContentMetadataViewModelMetadataText, .yt-content-metadata-view-model__metadata-text")?.innerText || ""
    });
  }

  function tiktokCard(el) {
    const link = el.querySelector('a[href*="/video/"], a[href*="/photo/"]');
    const match = link ? /\/@([\w.-]+)\/(video|photo)\/(\d+)/.exec(link.getAttribute("href")) : null;
    if (!match) return null;
    const desc = textOf(el.querySelector('[data-e2e="video-desc"], [data-e2e="user-post-item-desc"]')) || link.getAttribute("title") || el.querySelector("img")?.alt || "";
    return {
      kind: "video",
      platform: "tiktok",
      url: `https://www.tiktok.com/@${match[1]}/${match[2]}/${match[3]}`,
      title: headlineFrom(desc) || `@${match[1]} on TikTok`,
      text: clean(desc),
      author: `@${match[1]}`,
      site: `@${match[1]} on TikTok`,
      published_at: null,
      images: images(el, { limit: 2 })
    };
  }

  /** The post a picked element belongs to, if the page is a feed of posts. */
  function postContainer(el) {
    const platform = platformOf(location.href);
    // On a post's own page the page reader knows the post better than its <article>.
    if (platform === "instagram" && /\/(p|reel|reels|tv)\//.test(location.pathname)) return { el: el.closest("article") || el, label: "Instagram post", read: () => readInstagram() };
    for (const [network, selector, label, read] of CONTAINERS) {
      if (network !== platform) continue;
      const container = el.closest(selector);
      if (container) return { el: container, label, read };
    }
    return null;
  }

  const INLINE = /^(A|SPAN|B|STRONG|I|EM|SMALL|TIME|ABBR|CODE|SUP|SUB|MARK|LABEL|IMG|SVG|PATH|USE|PICTURE|SOURCE)$/;

  /**
   * What the picker highlights under the pointer: the whole post when the page
   * is a feed of them, else the nearest block big enough to mean something.
   */
  function snapTarget(el) {
    if (!el || el === document.documentElement || el === document.body) return null;
    const post = postContainer(el);
    if (post) return { el: post.el, label: post.label };
    let node = el;
    while (node.parentElement && node.parentElement !== document.body && (INLINE.test(node.tagName) || node.getBoundingClientRect().height < 24)) node = node.parentElement;
    const tag = node.tagName.toLowerCase();
    const label = node.querySelector?.("img") && oneLine(node.innerText).length < 40 ? "Image" : /^h[1-6]$/.test(tag) ? "Heading" : tag === "figure" ? "Figure" : "Section";
    return { el: node, label };
  }

  /** A picked block: a post if it is one, a story card if it links to one, else its words. */
  async function readElement(el) {
    const post = postContainer(el);
    if (post) {
      try {
        const read = await post.read(post.el);
        if (read) return finish({ ...read, picked: post.label });
      } catch {
        // read it as a plain section instead
      }
    }
    const page = readGeneric();
    const heading = el.matches("h1, h2, h3, h4") ? el : el.querySelector("h1, h2, h3, h4");
    const headingLink = heading?.closest("a[href]") || heading?.querySelector("a[href]");
    const story = headingLink ? abs(headingLink.getAttribute("href")) : "";
    const text = el.tagName === "IMG" ? oneLine(el.alt) : clean(el.innerText);
    // A story card on a front page: the story is the page it links to.
    if (story && story.split("#")[0] !== location.href.split("#")[0]) {
      const words = text.replace(oneLine(heading.innerText), "").trim();
      return finish({
        kind: "link",
        platform: platformOf(story),
        url: story,
        title: oneLine(heading.innerText),
        text: words.length >= 80 ? cap(words, MAX_TEXT) : "",
        author: "",
        site: page.site,
        published_at: null,
        images: el.tagName === "IMG" ? [{ url: srcOf(el), width: el.naturalWidth, height: el.naturalHeight, alt: el.alt || "" }] : images(el, { limit: 4 }),
        picked: "Story card",
        notes: words.length >= 80 ? [] : ["A link to a story: the app reads the linked page's title and description."]
      });
    }
    return finish({
      ...page,
      kind: "section",
      title: heading ? oneLine(heading.innerText) : page.title,
      text: cap(text, MAX_TEXT),
      images: el.tagName === "IMG" ? [{ url: srcOf(el), width: el.naturalWidth, height: el.naturalHeight, alt: el.alt || "" }] : images(el, { limit: 6 }),
      picked: "Section"
    });
  }

  // -------------------------------------------------------------------------
  // Selection, image, link
  // -------------------------------------------------------------------------

  function readSelection() {
    const selection = getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
    const text = clean(selection.toString());
    if (!text) return null;
    const fragment = selection.getRangeAt(0).cloneContents();
    const pictures = [...fragment.querySelectorAll("img")].map((img) => ({ url: abs(largestFromSrcset(img.getAttribute("srcset")) || img.getAttribute("src")), width: 0, height: 0, alt: img.getAttribute("alt") || "" })).filter((i) => i.url);
    return { text: cap(text, MAX_TEXT), images: pictures.slice(0, MAX_IMAGES) };
  }

  function imageContext(srcUrl) {
    const img = [...document.images].find((i) => i.currentSrc === srcUrl || i.src === srcUrl);
    if (!img) return { alt: "", caption: "", width: 0, height: 0 };
    const figure = img.closest("figure");
    return { alt: oneLine(img.alt), caption: oneLine(figure?.querySelector("figcaption")?.innerText || ""), width: img.naturalWidth, height: img.naturalHeight };
  }

  // -------------------------------------------------------------------------
  // Read
  // -------------------------------------------------------------------------

  const SITE_READERS = { reddit: readReddit, x: readX, instagram: readInstagram, tiktok: readTikTok, youtube: readYouTube, linkedin: readLinkedIn, bluesky: readBluesky };

  const FEED_HINTS = {
    reddit: "A Reddit listing: use Pick a section to choose one post.",
    x: "A timeline: use Pick a section to choose one post.",
    instagram: "A feed: use Pick a section to choose one post, or open the post.",
    tiktok: "A feed: open the video, or use Pick a section on its card.",
    youtube: "Not a video page: use Pick a section on a video's card.",
    linkedin: "A feed: use Pick a section to choose one post.",
    bluesky: "A feed: use Pick a section to choose one post."
  };

  function finish(capture) {
    const images = (capture.images || []).filter((i) => i?.url);
    return {
      ok: true,
      pageUrl: location.href,
      pageTitle: document.title,
      stats: undefined,
      comments: [],
      notes: [],
      ...capture,
      title: cap(oneLine(capture.title), 300),
      text: cap(clean(capture.text), MAX_TEXT),
      images,
      image: images[0]?.url || null
    };
  }

  async function readPage() {
    if (document.contentType?.startsWith("image/")) {
      const name = decodeURIComponent(location.pathname.split("/").pop() || "image");
      return finish({ kind: "image", platform: platformOf(location.href), url: location.href, title: name, text: "", author: "", site: host(), published_at: null, images: [{ url: location.href, width: document.images[0]?.naturalWidth || 0, height: document.images[0]?.naturalHeight || 0, alt: "" }] });
    }
    const platform = platformOf(location.href);
    const reader = SITE_READERS[platform] || (platform === "threads" ? () => readMetaPost("threads", "Threads") : platform === "facebook" ? () => readMetaPost("facebook", "Facebook") : isMastodon() ? () => readMetaPost("mastodon", "Mastodon") : null);
    if (reader) {
      try {
        const post = await reader();
        if (post) return finish(post);
      } catch {
        // fall through to the generic reader
      }
    }
    const page = readGeneric();
    return finish({ ...page, platform, notes: FEED_HINTS[platform] ? [FEED_HINTS[platform]] : [] });
  }

  /**
   * One capture of the page.
   *   mode "page"       the page, read by its site's reader or the generic one
   *   mode "selection"  the page, with the highlighted words as the text
   *   mode "image"      one image (options.srcUrl) as the reference, the page around it
   *   mode "link"       a link on the page (options.linkUrl): the app reads that page
   */
  async function read(mode = "page", options = {}) {
    // A selection inside a frame is not this document's: Chrome's menu still knows its words.
    const selection = readSelection() || (options.selectionText ? { text: cap(clean(options.selectionText), MAX_TEXT), images: [] } : null);
    if (mode === "link") {
      const url = httpUrl(options.linkUrl);
      const anchor = [...document.links].find((a) => a.href === options.linkUrl);
      const words = oneLine(anchor?.innerText || anchor?.getAttribute("aria-label") || anchor?.title || "");
      const picture = anchor?.querySelector("img");
      return finish({
        kind: "link",
        platform: platformOf(url),
        url,
        title: words.split(" ").length >= 3 ? words : "",
        text: "",
        author: "",
        site: "",
        published_at: null,
        images: picture ? [{ url: srcOf(picture), width: picture.naturalWidth, height: picture.naturalHeight, alt: picture.alt || "" }] : [],
        notes: ["The app reads the linked page's title and description."]
      });
    }
    const page = await readPage();
    if (mode === "image") {
      const src = options.srcUrl || "";
      const context = imageContext(src);
      const url = httpUrl(src);
      return finish({
        ...page,
        kind: "image",
        title: context.caption ? headlineFrom(context.caption) : page.title,
        text: [context.caption, context.alt].filter(Boolean).join("\n\n") || page.text,
        images: url ? [{ url, width: context.width, height: context.height, alt: context.alt }] : [],
        notes: url ? ["The image is kept as a reference for the story. It is never drawn into a graphic."] : ["This image has no public address (it was drawn by the page), so it cannot be kept. Send the page instead."]
      });
    }
    return { ...page, selection: selection || null, ...(mode === "selection" && selection ? { mode: "selection" } : {}) };
  }

  globalThis.CultureCapture = { version: VERSION, helpers, read, readElement, snapTarget };
})();
