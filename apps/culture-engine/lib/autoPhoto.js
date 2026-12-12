// Culture Engine — pick the best licensed stock photo for a graphic, unattended.
//
// The manual picker (Review → Add photo) stays. This is the one-click path:
//
//   1. photoQueries   a ladder of searches built from the post: its title's
//                     content words (3, then 2, then 1), then its category.
//                     Photo search matches every word, so news headlines often
//                     find nothing until the ladder gets broader.
//   2. search         every provider that is ready: Openverse always (no key),
//                     Unsplash only when an access key is set. Photographs at
//                     medium or large size only, so logos and scans stay out.
//   3. rankPhotos     a pure score per candidate: search relevance, words in
//                     its title and tags, how much of it survives the crop to
//                     the template's frame, licence and source, scaled down
//                     when it would have to be blown up to fill the frame
//                     (Openverse's Flickr files are 1024px: soft at 1080x1350).
//                     The ladder keeps climbing until a few sharp ones are in.
//                     No AI, no key.
//   4. fetchPhoto     the best few, in order, through the same guarded download
//                     the picker uses. One that cannot be fetched or drawn is
//                     passed over for the next; a rate limit stops the run.
//
// Progress goes to onProgress({stage, label, pct}) so the server can stream it.
// Saving to the asset and rendering stay in the server, as for a manual pick.

import { fetchPhoto, mediaProviders, searchRecords } from "./media.js";
import { CultureError } from "./store.js";

const MIN_POOL = 12; // enough to rank...
const MIN_SHARP = 3; // ...once this many of them can fill the frame without being blown up
const SHARP_SCALE = 1.25; // at most this much upscaling still reads as sharp
const TRY_TOP = 4; // candidates to try before giving up
const MAX_PASSED = 10; // earlier auto picks remembered, so "Try another" moves on

const STOP = new Set([
  "about", "after", "again", "against", "also", "back", "been", "before", "being", "could", "does", "doing", "down", "during", "each", "every",
  "first", "from", "gets", "have", "here", "into", "just", "like", "made", "make", "makes", "many", "more", "most", "much", "need", "news",
  "next", "only", "over", "says", "said", "show", "shows", "some", "still", "such", "take", "than", "that", "their", "them", "then", "there",
  "these", "they", "this", "those", "through", "today", "under", "until", "very", "want", "week", "what", "when", "where", "which", "while",
  "will", "with", "would", "year", "years", "your", "yours", "should", "because", "really", "thing", "things", "means", "mean", "were",
  // Headline verbs and filler adjectives: they make a photo search match a word, not a subject.
  "adds", "announce", "announces", "brings", "debut", "debuts", "drop", "drops", "gets", "goes", "hits", "joins", "launch", "launches", "partners",
  "release", "releases", "returns", "reveal", "reveals", "share", "shares", "take", "takes", "test", "tests", "testing", "teams", "unveil", "unveils",
  "wins", "best", "bigger", "biggest", "latest", "longer", "major", "official", "huge"
]);

/** Content words of a headline: past any "Label:" prefix, no possessives, no stop words. */
export function contentWords(text) {
  return String(text || "")
    .replace(/^[^:]{1,24}:\s*/, "")
    .replace(/[’']s\b/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((word) => word.length > 3 && !/^\d+$/.test(word) && !STOP.has(word.toLowerCase()));
}

const humanCategory = (tag) => String(tag || "").replace(/_/g, " ").trim();

/** The search ladder for an asset, most specific first, without repeats. */
export function photoQueries(asset = {}, item = {}) {
  const p = asset.payload || {};
  const words = contentWords(asset.title || p.title || p.hook || asset.hook || asset.itemTitle || item.title);
  const category = humanCategory((item.category_tags || asset.categoryTags || [])[0]);
  const rungs = [words.slice(0, 3), words.slice(0, 2), words.slice(0, 1), category ? [category] : [], category ? [category.split(" ")[0]] : []]
    .map((rung) => rung.join(" ").trim())
    .filter(Boolean);
  const seen = new Set();
  return rungs.filter((q) => !seen.has(q.toLowerCase()) && seen.add(q.toLowerCase()));
}

/** The words a good photo for this post would be titled or tagged with. */
export function photoTerms(asset = {}, item = {}) {
  const p = asset.payload || {};
  const text = [asset.title, p.hook, asset.hook, asset.itemTitle, item.title, ...(item.category_tags || []).map(humanCategory)].join(" ");
  return [...new Set(contentWords(text).map((w) => w.toLowerCase()))].slice(0, 16);
}

// ---------------------------------------------------------------------------
// Ranking
// ---------------------------------------------------------------------------

// Openverse sources that are curated stock photography rather than anyone's uploads.
const CURATED = new Set(["stocksnap", "rawpixel", "nappy", "pexels", "unsplash"]);
// Not a photo to put copy on, whatever the category filter let through.
const JUNK = /\b(logo|logos|icon|diagram|chart|graph|map|screenshot|flag|coat of arms|emblem|seal|infographic|clip ?art|vector|illustration|drawing|cartoon|signature|document|scan|text|svg)\b/i;

const clamp = (n, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));

/** How much a photo must be scaled to cover the frame ("slice"); Infinity when its size is unknown. */
export function coverScale(photo, width, height) {
  const w = Number(photo.width) || 0;
  const h = Number(photo.height) || 0;
  return w && h ? Math.max(width / w, height / h) : Infinity;
}
const escapeRe = (text) => String(text).replace(/[.*+?^$|()[\]{}\\]/g, "\\$&");

/**
 * Score candidates for a frame of width x height (the image is drawn with
 * "slice": scaled to cover the frame, the overflow cropped). Each candidate
 * carries `rung` (which ladder search found it, 0 = most specific) and
 * `position` (its place in that search's results). Returns a sorted copy with
 * `score` (0-1) and `why` (short reasons the UI shows).
 */
export function rankPhotos(candidates, { terms = [], width = 1080, height = 1350 } = {}) {
  const target = width / height;
  const wanted = terms.map((t) => String(t).toLowerCase()).filter(Boolean);
  return candidates
    .map((c) => {
      const why = [];
      const relevance = clamp((1 - 0.12 * (c.rung || 0)) * (1 - (c.position || 0) / 40), 0.1);

      const haystack = ` ${String(c.title || "").toLowerCase()} ${(c.tags || []).join(" ")} `;
      // A word start, so "sneaker" finds "sneakers" but "rock" does not find "brock".
      const matched = wanted.filter((t) => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(t)}`, "u").test(haystack));
      const match = wanted.length ? clamp(matched.length / Math.min(wanted.length, 3)) : 0.5;
      if (matched.length) why.push(`matches “${matched.slice(0, 2).join(", ")}”`);

      const w = Number(c.width) || 0;
      const h = Number(c.height) || 0;
      const scale = coverScale(c, width, height);
      let fit = 0.5;
      let sharp = 0.6;
      if (Number.isFinite(scale)) {
        const aspect = w / h;
        fit = Math.min(aspect, target) / Math.max(aspect, target);
        // Above 1 the photo is blown up to cover the frame and goes soft: 2x is very soft.
        sharp = scale <= 1 ? 1 : clamp(1 - (scale - 1) * 0.8);
        if (fit > 0.85) why.push(aspect < 0.95 ? "portrait" : aspect > 1.05 ? "landscape" : "square");
        if (scale <= SHARP_SCALE) why.push(`${Math.max(w, h)}px`);
        else if (scale > 1.5) why.push("small, will soften");
      }

      const licence = ["cc0", "pdm", "unsplash"].includes(c.license) ? 1 : 0.9;
      const quality = c.provider === "unsplash" ? clamp(0.9 + (Number(c.likes) || 0) / 10000) : CURATED.has(String(c.source || "").toLowerCase()) ? 0.9 : 0.75;

      // Softness scales the whole score: a blown-up photo looks worse than a
      // slightly less on-topic sharp one that the same search returned.
      let score = (0.35 * relevance + 0.3 * match + 0.2 * fit + 0.075 * licence + 0.075 * quality) * (0.5 + 0.5 * sharp);
      if (JUNK.test(haystack)) {
        score *= 0.5;
        why.push("may not be a photo");
      }
      return { ...c, score: Math.round(score * 1000) / 1000, why };
    })
    .sort((a, b) => b.score - a.score || (a.rung || 0) - (b.rung || 0) || (a.position || 0) - (b.position || 0));
}

// ---------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------

// Worth passing over for the next candidate: this file, not the provider, is the problem.
const SKIPPABLE = new Set(["photo_not_drawable", "photo_too_large", "photo_download_failed", "photo_not_image", "photo_not_found", "license_not_allowed", "photo_missing"]);
const skippable = (error) => SKIPPABLE.has(error?.code) || error?.name === "SsrfBlockedError";
// The provider itself is refusing: set it aside and carry on with the others.
const PROVIDER_DOWN = new Set(["media_rate_limited", "media_unauthorized", "media_unavailable", "media_key_missing"]);

const NAMES = { openverse: "Openverse", unsplash: "Unsplash" };
const listNames = (keys) => keys.map((k) => NAMES[k] || k).join(" and ");

/**
 * Find, rank and fetch the best photo for an asset.
 * Returns { photo, pick, considered, queries } where `photo` is what
 * fetchPhoto stored (ready for store.setAssetPhoto) plus an `autoPick` note.
 */
export async function autoPickPhoto({ asset, item = {}, width = 1080, height = 1350 }, { onProgress = () => {}, providers: only, ...deps } = {}) {
  const emit = (stage, label, pct) => onProgress({ stage, label, pct: Math.round(clamp(pct, 0, 100)) });
  emit("read", "Reading the post", 2);

  const queries = photoQueries(asset, item);
  if (!queries.length) throw new CultureError("no_photo_query", "This graphic has no words to search photos with. Use Add photo to search by hand.", 422);
  const terms = photoTerms(asset, item);
  let providers = (only || mediaProviders().filter((p) => p.ready).map((p) => p.key)).filter((k) => NAMES[k]);
  const orientation = height > width * 1.05 ? "portrait" : width > height * 1.05 ? "landscape" : "squarish";

  // Photos already used on this graphic (the current one and earlier auto picks) are passed over.
  const current = asset.payload?.photo;
  const passed = current ? [...(current.autoPick?.passed || []), `${current.provider}:${current.id}`].slice(-MAX_PASSED) : [];
  const exclude = new Set(passed);

  // A provider that refuses (rate limit, bad key, outage) is set aside and the
  // run carries on with the others: an Unsplash demo key's 50 requests an hour
  // running out must not stop a run Openverse can finish. Only when every
  // provider has failed does its error end the run (and a bulk run with it).
  const down = new Map(); // provider -> the error that took it out
  const takeDown = (provider, error) => {
    down.set(provider, error);
    providers = providers.filter((k) => k !== provider);
  };

  const pool = new Map();
  const used = [];
  for (const [rung, query] of queries.entries()) {
    if (!providers.length) break;
    used.push(query);
    emit("search", `Searching ${listNames(providers)} for “${query}”`, 5 + (35 * rung) / queries.length);
    for (const provider of [...providers]) {
      try {
        const { results } = await searchRecords({ provider, query, photosOnly: true, orientation }, deps);
        results.forEach((record, position) => {
          const key = `${provider}:${record.id}`;
          if (!exclude.has(key) && !pool.has(key)) pool.set(key, { ...record, rung, position, query });
        });
      } catch (error) {
        if (!PROVIDER_DOWN.has(error?.code)) throw error;
        takeDown(provider, error);
      }
    }
    const sharpOnes = [...pool.values()].filter((c) => coverScale(c, width, height) <= SHARP_SCALE).length;
    if (pool.size >= MIN_POOL && sharpOnes >= MIN_SHARP) break;
  }
  if (!pool.size) {
    if (down.size && !providers.length) throw down.values().next().value;
    throw new CultureError("no_photo_found", `No licensed photo matched this post (searched ${used.map((q) => `“${q}”`).join(", ")}). Use Add photo to search by hand.`, 404);
  }

  emit("rank", `Ranking ${pool.size} photo${pool.size === 1 ? "" : "s"}`, 42);
  const ranked = rankPhotos([...pool.values()], { terms, width, height });
  const tries = Math.min(TRY_TOP, ranked.length);

  let attempt = 0;
  for (const [index, candidate] of ranked.entries()) {
    if (attempt >= tries) break;
    if (down.has(candidate.provider)) continue; // its provider is refusing: try the others' photos
    attempt += 1;
    const who = candidate.creator ? ` by ${candidate.creator}` : "";
    const lead = attempt === 1 ? "Downloading the best match" : `Trying the next best (${attempt} of ${tries})`;
    emit("download", `${lead}${who}`, 45);
    let shown = "";
    try {
      const photo = await fetchPhoto(
        { provider: candidate.provider, id: candidate.id },
        {
          ...deps,
          // One event per visible change, not per network chunk (a 12 MB file is hundreds).
          onDownload: ({ received, total }) => {
            const amount = total ? `${Math.round((received / total) * 100)}%` : `${(received / 1048576).toFixed(1)} MB`;
            if (amount === shown) return;
            shown = amount;
            emit("download", `${lead}${who} · ${amount}`, total ? 45 + 40 * (received / total) : 45);
          }
        }
      );
      const pick = { provider: candidate.provider, id: candidate.id, title: candidate.title, creator: candidate.creator, licenseName: candidate.licenseName, score: candidate.score, why: candidate.why, query: candidate.query, rank: index + 1 };
      return {
        photo: { ...photo, autoPick: { score: candidate.score, why: candidate.why, query: candidate.query, considered: pool.size, passed } },
        pick,
        considered: pool.size,
        queries: used,
        ...(down.size ? { providersDown: [...down.keys()] } : {})
      };
    } catch (error) {
      if (PROVIDER_DOWN.has(error?.code)) {
        attempt -= 1; // not this photo's fault: it does not use up a try
        takeDown(candidate.provider, error);
        emit("download", `${NAMES[candidate.provider]} is refusing requests (${error.code}): trying the other photos`, 45);
        continue;
      }
      if (!skippable(error)) throw error;
      emit("download", `Passed over a photo that could not be used (${error.code || "blocked"})`, 45);
    }
  }
  // Every provider with candidates refused: that is the reason, not the photos.
  const refused = [...down.values()].at(-1);
  if (refused && !ranked.some((c) => !down.has(c.provider))) throw refused;
  throw new CultureError("no_photo_usable", `The top ${attempt} photos for this post could not be downloaded or drawn. Use Add photo to pick one by hand.`, 422);
}

