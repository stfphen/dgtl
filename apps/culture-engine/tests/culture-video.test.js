// Video links (lib/video.js): a pasted YouTube, TikTok, Instagram Reel or Vimeo
// link is read as a video, becomes a story with its creator credited, and is
// packaged into the desk's formats. The cover frame is drawn only when asked
// for, with its own credit and rights note. Every platform answer is canned:
// no DNS, no network.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test, { after, beforeEach } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const tmp = await mkdtemp(path.join(os.tmpdir(), "culture-video-"));
process.env.CULTURE_DATA_DIR = tmp;
process.env.CULTURE_AI = "mock";

const { applySchema } = await import("../lib/db.js");
const { forgetVideoCovers, photoAttribution, photoCredit } = await import("../lib/media.js");
const { importLink, packageItem, videoCoverFor } = await import("../lib/pipeline.js");
const { renderAsset, svgToPng } = await import("../lib/render.js");
const { cultureSettingsForTenant } = await import("../lib/settings.js");
const store = await import("../lib/store.js");
const { cleanVideoText, clock, forgetVideoReads, plainCount, readVideo, recogniseVideo, shortNumber, videoContext, videoNoun, videoViewsStat } = await import("../lib/video.js");
const { PORT, __setMediaDepsForTests, handler } = await import("../server/server.mjs");
const { dgtlGroupProfile } = await import("../profiles/dgtl-group.js");

const db = new PGlite();
await applySchema(db);
store.__setCultureDbForTests(db);
after(async () => {
  store.__setCultureDbForTests(null);
  __setMediaDepsForTests(null);
  await db.close();
  await rm(tmp, { recursive: true, force: true });
});
beforeEach(() => {
  forgetVideoReads();
  forgetVideoCovers();
});

const settings = cultureSettingsForTenant(dgtlGroupProfile);
const lookup = async () => [{ address: "93.184.216.34", family: 4 }];
const codeOf = (code) => (error) => error?.code === code;
// A real 8x10 JPEG (the same fixture as culture-media.test.js).
const JPEG = Buffer.from("/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAACKADAAQAAAABAAAACgAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgACgAIAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMABAQEBAQEBgQEBgkGBgYJDAkJCQkMDwwMDAwMDxIPDw8PDw8SEhISEhISEhUVFRUVFRkZGRkZHBwcHBwcHBwcHP/bAEMBBAUFBwcHDAcHDB0UEBQdHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHf/dAAQAAf/aAAwDAQACEQMRAD8A4WiiivzM/oY//9k=", "base64");

const jsonRes = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const htmlRes = (body) => new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
const imgRes = () => new Response(JPEG, { status: 200, headers: { "content-type": "image/jpeg", "content-length": String(JPEG.length) } });

/** A canned web: `routes` maps origin + path to an answer; anything else is a 404. */
function web(routes, calls = []) {
  return async (url) => {
    calls.push(String(url));
    const u = new URL(url);
    const route = routes[`${u.origin}${u.pathname}`];
    return route ? route(u) : new Response("not found", { status: 404 });
  };
}

// ---------------------------------------------------------------------------
// What each platform answers
// ---------------------------------------------------------------------------

const YT = "Ab3dEfGh1jK";
const YT_SHORT = "Zy9xWv8uTs7";
const youtubePage = (id, description) => `<!doctype html><html><head>
<meta property="og:title" content="How a print shop runs">
<meta property="og:description" content="The og description.">
<meta property="og:image" content="https://i.ytimg.com/vi/${id}/hqdefault.jpg">
</head><body><div itemscope itemtype="http://schema.org/VideoObject">
<meta itemprop="identifier" content="${id}">
<meta itemprop="duration" content="PT3M34S">
<meta itemprop="datePublished" content="2025-10-24T23:57:33-07:00">
<div itemprop="interactionStatistic" itemscope itemtype="https://schema.org/InteractionCounter"><meta itemprop="interactionType" content="https://schema.org/WatchAction"><meta itemprop="userInteractionCount" content="1846894132"></div>
<div itemprop="interactionStatistic" itemscope itemtype="https://schema.org/InteractionCounter"><meta itemprop="interactionType" content="https://schema.org/LikeAction"><meta itemprop="userInteractionCount" content="19541425"></div>
</div><script>var ytInitialPlayerResponse = ${JSON.stringify({ videoDetails: { videoId: id, shortDescription: description } })};</script></body></html>`;

const YT_DESCRIPTION = [
  "Studio North prints every poster by hand in a shop that opened in 1998.",
  "The team printed 42 editions last year and sold out of 30 of them.",
  "",
  "Subscribe: https://www.youtube.com/@studionorth?sub_confirmation=1",
  "Instagram: https://instagram.com/studionorth",
  "This video is sponsored by Inkwell. Use code NORTH for 10% off.",
  "",
  "0:00 Opening the shop",
  "1:10 Mixing the ink",
  "2:30 The first pull",
  "",
  "#printmaking #posters"
].join("\n");

const youtube = (calls) =>
  web(
    {
      "https://www.youtube.com/oembed": (u) =>
        jsonRes({
          title: new URL(u.searchParams.get("url")).pathname.startsWith("/shorts/") ? "One pull, three colours #shorts #printmaking" : "How a print shop runs",
          author_name: "Studio North",
          author_url: "https://www.youtube.com/@studionorth",
          thumbnail_url: `https://i.ytimg.com/vi/${YT}/hqdefault.jpg`
        }),
      "https://www.youtube.com/watch": (u) => htmlRes(youtubePage(u.searchParams.get("v"), YT_DESCRIPTION)),
      [`https://www.youtube.com/shorts/${YT_SHORT}`]: () => htmlRes(youtubePage(YT_SHORT, "Three colours in one pass.")),
      // An old upload has no maxres still: the next size answers.
      [`https://i.ytimg.com/vi/${YT}/hq720.jpg`]: () => imgRes(),
      [`https://i.ytimg.com/vi/${YT_SHORT}/oardefault.jpg`]: () => imgRes()
    },
    calls
  );

const TT = "7676868860749827342";
const TT_URL = `https://www.tiktok.com/@nasa/video/${TT}`;
const tiktokPage = (detail) => `<!doctype html><html><body><script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: { "webapp.video-detail": detail } })}</script></body></html>`;
const TT_DETAIL = {
  statusCode: 0,
  itemInfo: {
    itemStruct: {
      id: TT,
      desc: "The Moon understood the assignment. 🌕 #moon #nasa",
      createTime: "1755890000",
      author: { nickname: "NASA", uniqueId: "nasa" },
      stats: { playCount: 1846894, diggCount: 265000, commentCount: 2147, shareCount: 9100 },
      video: { duration: 28, cover: "https://p16.tiktokcdn.example/cover.jpeg", originCover: "https://p16.tiktokcdn.example/origin.jpeg" },
      challenges: [{ title: "moon" }, { title: "space" }]
    }
  }
};
const tiktok = (calls, { cover = true } = {}) =>
  web(
    {
      // From here oEmbed answers with the player alone: no caption, no creator.
      "https://www.tiktok.com/oembed": () => jsonRes({ version: "1.0", type: "video", html: "<blockquote class=\"tiktok-embed\"></blockquote>" }),
      [TT_URL]: () => htmlRes(tiktokPage(TT_DETAIL)),
      "https://vm.tiktok.com/ZMabc123/": () => htmlRes(tiktokPage(TT_DETAIL)),
      "https://www.tiktok.com/@nasa/video/1111111111111111111": () => htmlRes(tiktokPage({ statusCode: 10204, statusMsg: "item doesn't exist" })),
      ...(cover ? { "https://p16.tiktokcdn.example/origin.jpeg": () => imgRes() } : {})
    },
    calls
  );

const vimeo = (calls) =>
  web(
    {
      "https://vimeo.com/api/oembed.json": () =>
        jsonRes({ title: "Print day", author_name: "Studio North", author_url: "https://vimeo.com/studionorth", description: "A short film about a print shop.\nMore at https://studionorth.example", duration: 62, thumbnail_url: "https://i.vimeocdn.example/1_1280.jpg", upload_date: "2025-03-04 14:08:29" }),
      "https://i.vimeocdn.example/1_1280.jpg": () => imgRes()
    },
    calls
  );

const REEL = "https://www.instagram.com/reel/CxYz123AbC/";
const instagramShell = () => web({ [REEL]: () => htmlRes("<!doctype html><html><head><title>Instagram</title></head><body></body></html>") });
const instagramOpen = () =>
  web({
    [REEL]: () =>
      htmlRes(`<html><head>
<meta property="og:title" content="Studio North on Instagram: &quot;Print day at the shop. Three colours, one pass.&quot;">
<meta property="og:description" content="1,204 likes, 37 comments - studionorth on March 4, 2025: &quot;Print day at the shop. Three colours, one pass.&quot;.">
<meta property="og:image" content="https://scontent.cdninstagram.example/reel.jpg">
</head></html>`)
  });

// ---------------------------------------------------------------------------
// Recognising a link
// ---------------------------------------------------------------------------

test("every form of a video's link is one video, with one address", () => {
  const watch = `https://www.youtube.com/watch?v=${YT}`;
  const same = [
    `https://youtu.be/${YT}?si=tracking`,
    `https://www.youtube.com/watch?v=${YT}&t=42s&list=PLx`,
    `https://m.youtube.com/watch?feature=share&v=${YT}`,
    `https://music.youtube.com/watch?v=${YT}`,
    `https://www.youtube.com/embed/${YT}?start=5`,
    `https://www.youtube-nocookie.com/embed/${YT}`,
    `https://www.youtube.com/live/${YT}`
  ];
  for (const link of same) assert.deepEqual(recogniseVideo(link), { platform: "youtube", kind: "video", id: YT, url: watch }, link);
  assert.deepEqual(recogniseVideo(`https://youtube.com/shorts/${YT_SHORT}?feature=share`), { platform: "youtube", kind: "short", id: YT_SHORT, url: `https://www.youtube.com/shorts/${YT_SHORT}` });

  assert.deepEqual(recogniseVideo(`${TT_URL}?is_from_webapp=1&sender_device=pc`), { platform: "tiktok", kind: "video", id: TT, handle: "@nasa", url: TT_URL });
  assert.deepEqual(recogniseVideo("https://vm.tiktok.com/ZMabc123/"), { platform: "tiktok", kind: "video", id: null, short: true, url: "https://vm.tiktok.com/ZMabc123/" });
  assert.equal(recogniseVideo("https://www.tiktok.com/t/ZTabc123/").url, "https://www.tiktok.com/t/ZTabc123/");

  for (const link of ["https://www.instagram.com/reel/CxYz123AbC/?igsh=abc", "https://instagram.com/reels/CxYz123AbC", "https://www.instagram.com/studionorth/reel/CxYz123AbC/", "https://www.instagram.com/tv/CxYz123AbC/"]) {
    assert.deepEqual(recogniseVideo(link), { platform: "instagram", kind: "reel", id: "CxYz123AbC", url: REEL }, link);
  }

  assert.equal(recogniseVideo("https://vimeo.com/76979871").url, "https://vimeo.com/76979871");
  assert.equal(recogniseVideo("https://player.vimeo.com/video/76979871?h=abc").url, "https://vimeo.com/76979871");
  assert.equal(recogniseVideo("https://vimeo.com/channels/staffpicks/76979871").id, "76979871");
  assert.equal(recogniseVideo("https://vimeo.com/76979871/8272103f6e").url, "https://vimeo.com/76979871/8272103f6e", "an unlisted video keeps its key");
});

test("what is not a single video is left to the ordinary link reader", () => {
  const not = [
    "https://www.youtube.com/@studionorth",
    "https://www.youtube.com/playlist?list=PLx",
    "https://www.youtube.com/watch?v=tooshort",
    "https://www.youtube.com/feeds/videos.xml?channel_id=UCx",
    "https://www.tiktok.com/@nasa",
    "https://www.tiktok.com/@nasa/photo/7676868860749827342",
    "https://www.instagram.com/p/CxYz123AbC/",
    "https://www.instagram.com/studionorth/",
    "https://www.instagram.com/reels/audio/123456789/",
    "https://vimeo.com/studionorth",
    "https://example.com/watch?v=Ab3dEfGh1jK",
    "https://notyoutube.com.evil.example/watch?v=Ab3dEfGh1jK",
    "ftp://youtu.be/Ab3dEfGh1jK",
    "not a link",
    ""
  ];
  for (const link of not) assert.equal(recogniseVideo(link), null, link);
});

// ---------------------------------------------------------------------------
// Cleaning a caption
// ---------------------------------------------------------------------------

test("a description keeps what the video is about and sets aside its housekeeping", () => {
  const cleaned = cleanVideoText(YT_DESCRIPTION);
  assert.equal(cleaned.text, "Studio North prints every poster by hand in a shop that opened in 1998. The team printed 42 editions last year and sold out of 30 of them.");
  assert.deepEqual(cleaned.hashtags, ["#printmaking", "#posters"]);
  assert.deepEqual(cleaned.chapters, [
    { at: 0, label: "0:00", title: "Opening the shop" },
    { at: 70, label: "1:10", title: "Mixing the ink" },
    { at: 150, label: "2:30", title: "The first pull" }
  ]);
});

test("what a video is stays, even when it opens like an instruction", () => {
  const kept = cleanVideoText("Get ready with me for the launch\nWatch how we built the set in two days\nOur sponsorship of the youth league starts in May");
  assert.equal(kept.text, "Get ready with me for the launch. Watch how we built the set in two days. Our sponsorship of the youth league starts in May.");

  const dropped = cleanVideoText("New single out now 🔥\nFollow @studionorth for more\nLink in bio\nSubscribe for weekly videos\n@ann @bo @cy\n➡ https://example.com/shop\n0:45 the drop\nShot at 2:15 in the morning 🌙 #latenight");
  assert.equal(dropped.text, "Shot at 2:15 in the morning.", "a time inside a sentence is part of it");
  assert.deepEqual(dropped.hashtags, ["#latenight"]);
  assert.deepEqual(dropped.chapters, [], "one timestamp line is a mention, not a chapter list");

  // A hashtag inside a sentence is a word of it; a closing run is tags.
  const mixed = cleanVideoText("We tried the #viral pasta so you do not have to #food #pasta");
  assert.equal(mixed.text, "We tried the viral pasta so you do not have to.");
  assert.deepEqual(mixed.hashtags, ["#food", "#pasta", "#viral"]);
});

// ---------------------------------------------------------------------------
// Reading each platform
// ---------------------------------------------------------------------------

test("YouTube: the oEmbed answer and the page's own metadata, read once", async () => {
  const calls = [];
  const deps = { fetchImpl: youtube(calls), lookup };
  const video = await readVideo(recogniseVideo(`https://youtu.be/${YT}`), deps);
  assert.equal(video.readable, true);
  assert.equal(video.note, "");
  assert.equal(video.title, "How a print shop runs");
  assert.equal(video.creator, "Studio North");
  assert.equal(video.handle, "@studionorth");
  assert.equal(video.duration, 214);
  assert.equal(video.published_at, "2025-10-25T06:57:33.000Z");
  assert.deepEqual(video.stats, { views: 1846894132, likes: 19541425, comments: null, shares: null });
  assert.match(video.text, /^Studio North prints every poster by hand/);
  assert.doesNotMatch(video.text, /Subscribe|sponsored|https?:|Instagram/);
  assert.equal(video.chapters.length, 3);
  assert.deepEqual(video.coverUrls.slice(0, 2), [`https://i.ytimg.com/vi/${YT}/maxresdefault.jpg`, `https://i.ytimg.com/vi/${YT}/hq720.jpg`]);

  // The import that follows a preview reuses the read: the platform is asked once.
  const asked = calls.length;
  assert.equal(await readVideo(recogniseVideo(`https://www.youtube.com/watch?v=${YT}&t=9s`), deps), video);
  assert.equal(calls.length, asked);
  forgetVideoReads();
  await readVideo(recogniseVideo(`https://youtu.be/${YT}`), deps);
  assert.ok(calls.length > asked);
  assert.ok(calls.every((url) => /^https:\/\/www\.youtube\.com\/(?:oembed|watch)\?/.test(url)), "the page and the oEmbed answer, never the video file");
});

test("YouTube: a Short's title loses its closing hashtags, which become tags", async () => {
  const video = await readVideo(recogniseVideo(`https://www.youtube.com/shorts/${YT_SHORT}`), { fetchImpl: youtube([]), lookup });
  assert.equal(video.kind, "short");
  assert.equal(video.title, "One pull, three colours");
  assert.deepEqual(video.hashtags, ["#shorts", "#printmaking"]);
  assert.equal(videoNoun(video), "YouTube Short");
  assert.deepEqual(video.coverUrls.slice(0, 1), [`https://i.ytimg.com/vi/${YT_SHORT}/oardefault.jpg`], "the vertical still");
});

test("YouTube: behind a consent wall the title still reads, and the note says what is missing", async () => {
  const fetchImpl = web({
    "https://www.youtube.com/oembed": () => jsonRes({ title: "How a print shop runs", author_name: "Studio North", author_url: "https://www.youtube.com/@studionorth" }),
    "https://www.youtube.com/watch": () => htmlRes("<html><head><title>Before you continue to YouTube</title></head></html>")
  });
  const video = await readVideo(recogniseVideo(`https://youtu.be/${YT}`), { fetchImpl, lookup });
  assert.equal(video.readable, true);
  assert.equal(video.text, "");
  assert.equal(video.duration, null);
  assert.match(video.note, /description, length and view count are missing/);

  const gone = await readVideo(recogniseVideo(`https://youtu.be/${YT_SHORT}`), { fetchImpl: web({}), lookup });
  assert.equal(gone.readable, false);
  assert.match(gone.note, /no public video at that link/);
});

test("TikTok: when oEmbed answers with the player alone, the public page's own data is read", async () => {
  const calls = [];
  const video = await readVideo(recogniseVideo(TT_URL), { fetchImpl: tiktok(calls), lookup });
  assert.equal(video.readable, true);
  assert.equal(video.title, "", "a TikTok has no title");
  assert.equal(video.text, "The Moon understood the assignment.");
  assert.equal(video.creator, "NASA");
  assert.equal(video.handle, "@nasa");
  assert.equal(video.creatorUrl, "https://www.tiktok.com/@nasa");
  assert.equal(video.duration, 28);
  assert.equal(video.published_at, "2025-08-22T19:13:20.000Z");
  assert.deepEqual(video.stats, { views: 1846894, likes: 265000, comments: 2147, shares: 9100 });
  assert.deepEqual(video.hashtags, ["#moon", "#nasa", "#space"]);
  assert.deepEqual(video.coverUrls, ["https://p16.tiktokcdn.example/origin.jpeg", "https://p16.tiktokcdn.example/cover.jpeg"]);
  assert.equal(calls.length, 2);
});

test("TikTok: a share link is followed to the video's own address, and a removed video says so", async () => {
  const shared = await readVideo(recogniseVideo("https://vm.tiktok.com/ZMabc123/"), { fetchImpl: tiktok([]), lookup });
  assert.equal(shared.url, TT_URL);
  assert.equal(shared.id, TT);
  assert.equal(shared.creator, "NASA");

  const gone = await readVideo(recogniseVideo("https://www.tiktok.com/@nasa/video/1111111111111111111"), { fetchImpl: tiktok([]), lookup });
  assert.equal(gone.readable, false);
  assert.match(gone.note, /private or removed/);
});

test("Vimeo: the oEmbed answer carries the lot", async () => {
  const video = await readVideo(recogniseVideo("https://vimeo.com/76979871"), { fetchImpl: vimeo([]), lookup });
  assert.equal(video.title, "Print day");
  assert.equal(video.creator, "Studio North");
  assert.equal(video.text, "A short film about a print shop.");
  assert.equal(video.duration, 62);
  assert.equal(video.published_at, "2025-03-04T14:08:29.000Z");
  assert.deepEqual(video.coverUrls, ["https://i.vimeocdn.example/1_1280.jpg"]);
});

test("Instagram: signed out there is nothing to read, and the note says what to do", async () => {
  const walled = await readVideo(recogniseVideo(REEL), { fetchImpl: instagramShell(), lookup });
  assert.equal(walled.readable, false);
  assert.match(walled.note, /only to signed-in visitors/);
  assert.match(walled.note, /Paste its caption/);

  // When Instagram does serve the page's metadata, the caption and its author are read.
  forgetVideoReads();
  const open = await readVideo(recogniseVideo(REEL), { fetchImpl: instagramOpen(), lookup });
  assert.equal(open.readable, true);
  assert.equal(open.text, "Print day at the shop. Three colours, one pass.");
  assert.equal(open.creator, "Studio North");
  assert.equal(open.handle, "@studionorth");
  assert.equal(open.published_at, "2025-03-04T00:00:00.000Z");
  assert.deepEqual([open.stats.likes, open.stats.comments], [1204, 37]);
});

test("a platform address that resolves to this Mac is refused, not swallowed", async () => {
  const local = async () => [{ address: "127.0.0.1", family: 4 }];
  await assert.rejects(readVideo(recogniseVideo(TT_URL), { fetchImpl: tiktok([]), lookup: local }), (error) => error?.name === "SsrfBlockedError");
});

// ---------------------------------------------------------------------------
// What a video says about itself
// ---------------------------------------------------------------------------

test("counts read as they would in a sentence, and are never rounded up", () => {
  assert.equal(plainCount(1_846_894_132), "1.8 billion");
  assert.equal(plainCount(19_541_425), "19.5 million");
  assert.equal(plainCount(2_000_000), "2 million");
  assert.equal(plainCount(1_999_999), "1.9 million");
  assert.equal(plainCount(122_546), "122,546");
  assert.equal(plainCount(null), "");
  assert.equal(shortNumber(1_846_894_132), "1.8B");
  assert.equal(shortNumber(122_546), "122K");
  assert.equal(shortNumber(2_147), "2.1K");
  assert.equal(shortNumber(940), "940");
  assert.equal(clock(28), "0:28");
  assert.equal(clock(214), "3:34");
  assert.equal(clock(3725), "1:02:05");
});

test("a video's context and its view count are sentences built from what the platform reports", () => {
  const item = { published_at: "2025-08-22T19:13:20.000Z" };
  const video = { platform: "tiktok", kind: "video", creator: "NASA", duration: 28, stats: { views: 1_846_894 }, readAt: "2026-12-14T10:00:00.000Z" };
  assert.equal(videoContext(video, item), "A 28-second TikTok from NASA, posted August 22, 2025.");
  assert.equal(videoContext({ ...video, duration: 8 }, item), "An 8-second TikTok from NASA, posted August 22, 2025.");
  assert.equal(videoContext({ platform: "instagram", kind: "reel", creator: "Studio North" }, {}), "An Instagram Reel from Studio North.");
  assert.equal(videoContext({ platform: "youtube", kind: "video", creator: "Studio North", duration: 214 }, {}), "A 3-minute YouTube video from Studio North.");
  assert.deepEqual(videoViewsStat(video, item), { stat: "1.8 million", sentence: "NASA’s TikTok had passed 1.8 million views by December 14, 2026." });
  assert.equal(videoViewsStat({ ...video, stats: { views: 122_546 } }, item).sentence, "NASA’s TikTok had 122,546 views on December 14, 2026.");
  assert.equal(videoViewsStat({ ...video, stats: { views: 900 } }, item), null, "a small count is not worth a card");
  assert.equal(videoViewsStat({ ...video, stats: {} }, item), null);
});

// ---------------------------------------------------------------------------
// A link into the desk
// ---------------------------------------------------------------------------

let desk = 0;
// Each test gets a desk of its own, so one test's stories never dedupe another's.
const scopeFor = () => ({ teamId: store.LOCAL_TEAM, tenantId: `video-desk-${(desk += 1)}` });
const byType = (assets) => Object.fromEntries(assets.map((a) => [a.assetType, a]));

test("a TikTok becomes a story with its creator credited, packaged into the desk's formats", async () => {
  const scope = scopeFor();
  const result = await importLink({ ...scope, settings, input: { url: `${TT_URL}?is_from_webapp=1` }, deps: { fetchImpl: tiktok([]), lookup } });
  assert.equal(result.duplicate, false);
  assert.equal(result.notes, undefined);
  const { item } = result;
  assert.equal(item.title, "The Moon understood the assignment");
  assert.equal(item.original_url, TT_URL);
  assert.equal(item.source_name, "NASA on TikTok");
  assert.equal(item.source_type, "social_tracker");
  assert.equal(item.author_or_channel, "NASA");
  assert.equal(item.published_at, "2025-08-22T19:13:20.000Z");
  assert.equal(item.video.platform, "tiktok");
  assert.equal(item.video.duration, 28);
  assert.equal(item.video.stats.views, 1846894);
  assert.equal(item.video.caption, "The Moon understood the assignment.");
  assert.deepEqual([item.video.cover, item.video.useCover], [null, false]);

  const assets = byType(result.packaged.assets);
  // The post's context is what the platform reports, not the caption said twice.
  assert.ok(JSON.stringify(assets.post.payload).includes("A 28-second TikTok from NASA, posted August 22, 2025."));
  // The caption is the creator's own line: a direct quote, credited to them.
  assert.equal(assets.quote_card.payload.quote, "The Moon understood the assignment");
  assert.equal(assets.quote_card.payload.quote_kind, "direct");
  assert.equal(assets.quote_card.payload.attribution, "NASA, on TikTok");
  // No figure in the caption, so the stat card carries the dated view count.
  assert.equal(assets.stat_card.payload.stat, "1.8 million");
  assert.match(assets.stat_card.hook, /^NASA’s TikTok had passed 1\.8 million views by [A-Z][a-z]+ \d{1,2}, \d{4}\.$/);

  // No cover was asked for: nothing is drawn, and the usual social rights note stands.
  for (const asset of result.packaged.assets) {
    assert.equal(asset.payload.photo, undefined, asset.assetType);
    assert.match(asset.rightsNotes, /Attribute NASA on TikTok in the caption\./);
    assert.match(asset.rightsNotes, /The source's image is kept as reference only/);
    assert.match(asset.rightsNotes, /commentary and link reference only, never repost the media/);
  }
  assert.equal(existsSync(path.join(tmp, "media", `video-tiktok-${TT}.jpg`)), false, "the cover is not kept unless asked for");
});

test("asked for, the cover frame is drawn where there is a photo slot, credited, with its own rights note", async () => {
  const scope = scopeFor();
  const calls = [];
  const result = await importLink({ ...scope, settings, input: { url: TT_URL, use_cover: true }, deps: { fetchImpl: tiktok(calls), lookup } });
  assert.equal(result.notes, undefined);
  assert.deepEqual(result.item.video.cover, { file: `video-tiktok-${TT}.jpg`, mime: "image/jpeg" });
  assert.equal(result.item.video.useCover, true);
  assert.ok(existsSync(path.join(tmp, "media", `video-tiktok-${TT}.jpg`)));
  assert.ok(calls.every((url) => !/\.mp4|\/video\/tos\//.test(url)), "the cover is the only media fetched");

  const assets = byType(result.packaged.assets);
  const photo = assets.post.payload.photo;
  assert.equal(photo.provider, "video");
  assert.equal(photo.id, `tiktok-${TT}`);
  assert.equal(photo.creator, "NASA");
  assert.equal(photo.source, "TikTok");
  assert.equal(photo.license, "source");
  assert.equal(photo.pageUrl, TT_URL);
  assert.equal(photoCredit(photo), "Video: NASA / TikTok");
  assert.match(photoAttribution(photo), /^Cover frame of NASA's TikTok video \(https:\/\/www\.tiktok\.com\/@nasa\/video\/\d+\)\. Not licensed/);
  assert.match(assets.post.rightsNotes, /^Uses the cover frame of NASA's TikTok video\. It is the creator's, not a licensed photo: publish it only if the video is yours or its creator has agreed, and keep the credit on the graphic\./);
  assert.doesNotMatch(assets.post.rightsNotes, /licensed stock photo|kept as reference only/);
  assert.match(assets.post.rightsNotes, /commentary and a link, never the video itself/);
  // A card with no photo slot stays typographic and keeps the plain note.
  assert.equal(assets.quote_card.payload.photo, undefined);
  assert.doesNotMatch(assets.quote_card.rightsNotes, /cover frame/);

  const svg = renderAsset(assets.post, { settings, item: result.item }).slides[0];
  assert.match(svg, /<image href="data:image\/jpeg;base64,/);
  assert.match(svg, /VIDEO: NASA \/ TIKTOK/);
  assert.doesNotMatch(svg, /href="https?:/, "the frame is embedded, never linked");
  assert.equal(svgToPng(svg, { width: 540 }).readUInt32BE(0), 0x89504e47);

  // Packaged again later, from the Feed: the story still holds its cover.
  const again = await packageItem(scope, result.item.id, settings);
  assert.equal(byType(again.assets).post.payload.photo.id, `tiktok-${TT}`);
});

test("a cover that cannot be fetched leaves typographic graphics and says so", async () => {
  const result = await importLink({ ...scopeFor(), settings, input: { url: TT_URL, use_cover: true }, deps: { fetchImpl: tiktok([], { cover: false }), lookup } });
  assert.deepEqual(result.notes, ["The video's cover frame could not be fetched, so the graphics are typographic."]);
  assert.equal(result.item.video.useCover, false);
  for (const asset of result.packaged.assets) assert.equal(asset.payload.photo, undefined);
});

test("a YouTube video is packaged from its description, and every form of its link is one story", async () => {
  const scope = scopeFor();
  const deps = { fetchImpl: youtube([]), lookup };
  const first = await importLink({ ...scope, settings, input: { url: `https://youtu.be/${YT}?si=abc` }, deps });
  assert.equal(first.item.title, "How a print shop runs");
  assert.equal(first.item.source_name, "Studio North on YouTube");
  assert.equal(first.item.source_type, "manual", "a YouTube video is not a social post");
  assert.equal(first.item.video.chapters.length, 3);
  const assets = byType(first.packaged.assets);
  // The description has a figure of its own, so the stat card is the creator's sentence, not the view count.
  assert.equal(assets.stat_card.payload.stat.replace(/\D/g, ""), "42");
  assert.match(assets.stat_card.hook, /42 editions/);
  assert.notEqual(assets.quote_card?.payload.quote_kind, "direct", "a description is not quoted as speech");

  const again = await importLink({ ...scope, settings, input: { url: `https://www.youtube.com/watch?v=${YT}&t=42s` }, deps });
  assert.equal(again.duplicate, true);
  assert.equal(again.item.id, first.item.id);
  assert.equal(again.packaged, null);
});

test("only the formats asked for are made", async () => {
  const result = await importLink({ ...scopeFor(), settings, input: { url: TT_URL }, assetTypes: ["stat_card", "quote_card", "not_a_format"], deps: { fetchImpl: tiktok([]), lookup } });
  assert.deepEqual(result.packaged.assets.map((a) => a.assetType).sort(), ["quote_card", "stat_card"]);
});

test("a reel that cannot be read imports from what the person typed, and is refused with nothing typed", async () => {
  const deps = { fetchImpl: instagramShell(), lookup };
  await assert.rejects(importLink({ ...scopeFor(), settings, input: { url: REEL }, deps }), (error) => error?.code === "video_unreadable" && error.status === 422 && /signed-in visitors/.test(error.message));

  const scope = scopeFor();
  const typed = await importLink({
    ...scope,
    settings,
    input: { url: "https://www.instagram.com/studionorth/reel/CxYz123AbC/?igsh=x", title: "Print day at Studio North", raw_text: "Studio North printed a three-colour poster in a single pass. The shop has run since 1998.", source_name: "Studio North" },
    deps
  });
  assert.equal(typed.item.original_url, REEL);
  assert.equal(typed.item.title, "Print day at Studio North");
  assert.equal(typed.item.source_name, "Studio North");
  assert.equal(typed.item.source_type, "social_tracker");
  assert.equal(typed.item.video.platform, "instagram");
  assert.equal(typed.item.video.caption, "", "typed text is never stored as the creator's caption");
  assert.match(typed.notes[0], /signed-in visitors/);
  // What the person typed is not quoted as the creator's own words.
  assert.notEqual(byType(typed.packaged.assets).quote_card?.payload.quote_kind, "direct");
});

test("a capture from the browser extension keeps its words and is still known as a video", async () => {
  const fetchImpl = () => {
    throw new Error("the platform must not be asked");
  };
  const result = await importLink({
    ...scopeFor(),
    settings,
    generate: false,
    input: { url: `${TT_URL}?_r=1`, title: "The Moon understood the assignment", raw_text: "The Moon understood the assignment.", author: "NASA", social: true, fetchPage: false, use_cover: true },
    deps: { fetchImpl, lookup }
  });
  assert.equal(result.item.original_url, TT_URL);
  assert.equal(result.item.video.platform, "tiktok");
  assert.equal(result.item.video.handle, "@nasa");
  assert.equal(result.item.video.useCover, false, "a captured page gives no cover to draw");
  assert.match(result.notes[0], /cover frame could not be fetched/);
});

test("the cover can be asked for after the import, and that does not change later packages", async () => {
  const scope = scopeFor();
  const deps = { fetchImpl: tiktok([]), lookup };
  const { item } = await importLink({ ...scope, settings, generate: false, input: { url: TT_URL }, deps });
  assert.equal(item.video.cover, null);
  forgetVideoReads();
  const { item: held, photo } = await videoCoverFor(scope, item, deps);
  assert.equal(photo.provider, "video");
  assert.equal(photo.file, `video-tiktok-${TT}.jpg`);
  assert.deepEqual(held.video.cover, { file: `video-tiktok-${TT}.jpg`, mime: "image/jpeg" });
  assert.equal(held.video.useCover, false);
  // Held now: asking again reads nothing.
  const offline = { fetchImpl: async () => new Response("no", { status: 500 }), lookup };
  assert.equal((await videoCoverFor(scope, held, offline)).photo.file, photo.file);
  await assert.rejects(videoCoverFor(scope, { id: "citm_x", title: "A story" }, deps), codeOf("not_a_video"));
  forgetVideoReads();
  forgetVideoCovers();
  await assert.rejects(videoCoverFor(scope, { ...item, video: { ...item.video, id: "other" } }, offline), codeOf("cover_unavailable"));
});

// ---------------------------------------------------------------------------
// Over HTTP, as the window calls it
// ---------------------------------------------------------------------------

function request(port, { method = "GET", path: url, cookie, body }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ port, method, path: url, headers: { host: `127.0.0.1:${PORT}`, ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) } }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const buffer = Buffer.concat(chunks);
        let json = null;
        try {
          json = JSON.parse(buffer.toString("utf8"));
        } catch {
          json = null;
        }
        resolve({ status: res.statusCode, headers: res.headers, body: buffer, json });
      });
    });
    req.on("error", reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

test("the window previews a link, imports it with chosen formats and its cover, and can add the cover later", async () => {
  const server = http.createServer(handler).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const port = server.address().port;
  try {
    const cookie = String((await request(port, { path: "/" })).headers["set-cookie"]).split(";")[0];
    const post = (url, body) => request(port, { method: "POST", path: url, cookie, body: { tenantId: "dgtl-group", ...body } });
    __setMediaDepsForTests({ fetchImpl: tiktok([]), lookup });

    // Not a video: the form stays as it is, and nothing is fetched.
    assert.deepEqual((await post("/api/video/preview", { url: "https://example.com/a-story" })).json, { video: null });
    assert.deepEqual((await post("/api/video/preview", { url: "javascript:alert(1)" })).json, { video: null });

    const preview = await post("/api/video/preview", { url: `${TT_URL}?lang=en` });
    assert.equal(preview.status, 200);
    assert.equal(preview.json.duplicate, false);
    assert.equal(preview.json.coverSlots, true);
    const seen = preview.json.video;
    assert.equal(seen.platformName, "TikTok");
    assert.equal(seen.noun, "TikTok");
    assert.equal(seen.creator, "NASA");
    assert.equal(seen.handle, "@nasa");
    assert.equal(seen.duration, "0:28");
    assert.equal(seen.text, "The Moon understood the assignment.");
    assert.equal(seen.words, 5);
    assert.deepEqual(seen.stats, { views: "1.8M", likes: "265K", comments: "2.1K", shares: "9.1K" });
    assert.equal(seen.cover, `tiktok-${TT}`);
    assert.equal(JSON.stringify(preview.json).includes("tiktokcdn"), false, "the page is never handed a platform address");

    // The cover comes through the server by key; a key it did not fetch itself is nothing.
    const cover = await request(port, { path: `/api/video/cover?key=${seen.cover}`, cookie });
    assert.equal(cover.status, 200);
    assert.equal(cover.headers["content-type"], "image/jpeg");
    assert.equal(cover.body.readUInt16BE(0), 0xffd8);
    assert.equal((await request(port, { path: "/api/video/cover?key=tiktok-123", cookie })).status, 404);
    assert.equal((await request(port, { path: "/api/video/cover?key=https://example.com/x.jpg", cookie })).status, 404);
    assert.equal((await request(port, { path: `/api/video/cover?key=${seen.cover}` })).status, 401, "and only for the window");

    const none = await post("/api/items", { url: TT_URL, asset_types: ["poster"] });
    assert.equal(none.status, 400);
    assert.equal(none.json.code, "invalid_formats");

    // Imported without the cover, as a post and a stat card only.
    const made = await post("/api/items", { url: TT_URL, asset_types: ["post", "stat_card"] });
    assert.equal(made.status, 201);
    assert.deepEqual(made.json.packaged.assets.map((a) => a.assetType).sort(), ["post", "stat_card"]);
    const plain = made.json.packaged.assets.find((a) => a.assetType === "post");
    assert.equal(plain.payload.photo, undefined);
    assert.equal(plain.photoCapable, true);
    assert.equal((await post("/api/video/preview", { url: TT_URL })).json.duplicate, true, "the form warns before a second import");
    assert.equal((await post("/api/items", { url: `${TT_URL}?again=1`, use_cover: true })).json.duplicate, true);

    // The review queue knows the graphic's story is a video, so it can offer the cover.
    const listed = (await request(port, { path: "/api/assets?tenantId=dgtl-group", cookie })).json.assets;
    assert.equal(listed.find((a) => a.id === plain.id).itemVideo, "tiktok");

    const set = await post(`/api/assets/${plain.id}/photo`, { provider: "video" });
    assert.equal(set.status, 200);
    assert.equal(set.json.asset.payload.photo.provider, "video");
    assert.match(set.json.asset.rightsNotes, /^Uses the cover frame of NASA's TikTok video\./);
    const png = await request(port, { path: `/api/assets/${plain.id}/render?tenantId=dgtl-group`, cookie });
    assert.equal(png.status, 200);
    assert.equal(png.body.readUInt32BE(0), 0x89504e47);

    // Taken off again, the plain note returns.
    const off = await request(port, { method: "DELETE", path: `/api/assets/${plain.id}/photo?tenantId=dgtl-group`, cookie });
    assert.equal(off.json.asset.payload.photo, undefined);
    assert.doesNotMatch(off.json.asset.rightsNotes, /cover frame/);

    // A reel Instagram will not show, with nothing typed: the form is told why.
    __setMediaDepsForTests({ fetchImpl: instagramShell(), lookup });
    const walled = await post("/api/video/preview", { url: REEL });
    assert.equal(walled.json.video.readable, false);
    assert.match(walled.json.video.note, /signed-in visitors/);
    const refused = await post("/api/items", { url: REEL });
    assert.equal(refused.status, 422);
    assert.equal(refused.json.code, "video_unreadable");
    assert.equal(refused.json.field, "text");
  } finally {
    server.close();
    __setMediaDepsForTests(null);
  }
});
