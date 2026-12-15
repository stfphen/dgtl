// Culture Engine: following people and searches (lib/social.js, lib/follow.js).
// Bluesky and Mastodon posts have no title; Google News results carry
// " - Publisher" and a redirect link. Fixtures below are shaped like the real
// feeds as fetched on 2026-12-12. No network: fetch is injected.

import assert from "node:assert/strict";
import test, { after } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { applySchema } from "../lib/db.js";
import { reviewItem } from "../lib/advisor.js";
import { followSources } from "../lib/follow.js";
import { runPull } from "../lib/pipeline.js";
import { cultureSettingsForTenant } from "../lib/settings.js";
import { feedUrlFor, isSocialPost, newsSearchUrl, personNames, resolveFeed } from "../lib/social.js";
import { headlineFromPost, parseFeed } from "../lib/sources.js";
import { __setCultureDbForTests, listItems, listSources, updateSource } from "../lib/store.js";
import { dgtlGroupProfile } from "../profiles/dgtl-group.js";

process.env.CULTURE_AI = "mock";
const db = new PGlite();
await applySchema(db);
__setCultureDbForTests(db);
after(() => __setCultureDbForTests(null));

const settings = cultureSettingsForTenant(dgtlGroupProfile);
const now = new Date().toUTCString();

const BLUESKY = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>
  <title>@kaicenat.bsky.social - Kai Cenat</title><link>https://bsky.app/profile/kaicenat.bsky.social</link>
  <item><link>https://bsky.app/profile/kaicenat.bsky.social/post/3aaa</link><description>Signed a new streaming deal today, details soon. Thank you to everyone who has been here since day one.</description><pubDate>${now}</pubDate><guid>a</guid></item>
  <item><link>https://bsky.app/profile/kaicenat.bsky.social/post/3bbb</link><description>lol 😭 [contains quote post or other embedded content]</description><pubDate>${now}</pubDate><guid>b</guid></item>
</channel></rss>`;

const MASTODON = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Studio</title>
  <item><guid>https://mastodon.social/@studio/117717532634152564</guid><link>https://mastodon.social/@studio/117717532634152564</link><pubDate>${now}</pubDate>
  <description>&lt;p&gt;We finally released &lt;a href="https://mastodon.social/tags/Mastodon" class="mention hashtag"&gt;#&lt;span&gt;Mastodon&lt;/span&gt;&lt;/a&gt; 5.0! Read it here: &lt;a href="https://example.org/notes"&gt;&lt;span class="invisible"&gt;https://&lt;/span&gt;&lt;span class="ellipsis"&gt;example.org/no&lt;/span&gt;&lt;span class="invisible"&gt;tes&lt;/span&gt;&lt;/a&gt;&lt;/p&gt;</description></item>
</channel></rss>`;

const NEWS = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>"Kai Cenat" - Google News</title>
  <item><title>Kai Cenat signs a streaming deal with Amazon - The Verge</title><link>https://news.google.com/rss/articles/CBMiAAA</link><pubDate>${now}</pubDate>
    <description>&lt;a href="https://news.google.com/rss/articles/CBMiAAA"&gt;Kai Cenat signs a streaming deal with Amazon&lt;/a&gt;&amp;nbsp;&lt;font color="#6f6f6f"&gt;The Verge&lt;/font&gt;</description><source url="https://www.theverge.com">The Verge</source></item>
  <item><title>Streamers react to a big week for Twitch - Dexerto</title><link>https://news.google.com/rss/articles/CBMiBBB</link><pubDate>${now}</pubDate><description>x</description><source url="https://www.dexerto.com">Dexerto</source></item>
  <item><title>Ucha! (1999) by Takashi Murakami - For Sale - Artsy</title><link>https://news.google.com/rss/articles/CBMiCCC</link><pubDate>${now}</pubDate><description>x</description><source url="https://www.artsy.net">Artsy</source></item>
</channel></rss>`;

const PAGES = {
  "https://bsky.app/profile/kaicenat.bsky.social/rss": BLUESKY,
  "https://mastodon.social/@studio.rss": MASTODON,
  "https://www.youtube.com/@kaicenat": `<html><head><link rel="canonical" href="https://www.youtube.com/channel/UCvK4bOhULCpmLabd2pDMtnA"><meta property="og:title" content="Kai Cenat"></head></html>`,
  "https://www.youtube.com/feeds/videos.xml?channel_id=UCvK4bOhULCpmLabd2pDMtnA": `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Kai Cenat</title><entry><title>MAFIATHON 3 DAY 1</title><link rel="alternate" href="https://www.youtube.com/watch?v=abc"/><published>${new Date().toISOString()}</published></entry></feed>`
};
const fetchImpl = async (url) => {
  if (url.startsWith("https://news.google.com/rss/search")) return new Response(NEWS, { status: 200, headers: { "content-type": "application/rss+xml" } });
  const body = PAGES[url];
  return body ? new Response(body, { status: 200, headers: { "content-type": url.includes("youtube.com/@") ? "text/html" : "application/rss+xml" } }) : new Response("not found", { status: 404 });
};
const deps = { fetchImpl, lookup: async () => [{ address: "93.184.216.34", family: 4 }] };

test("a handle, an @handle or a profile link becomes the platform's public feed", () => {
  assert.equal(feedUrlFor("bluesky", "@KaiCenat.bsky.social"), "https://bsky.app/profile/kaicenat.bsky.social/rss");
  assert.equal(feedUrlFor("bluesky", "https://bsky.app/profile/jay.bsky.team"), "https://bsky.app/profile/jay.bsky.team/rss");
  assert.equal(feedUrlFor("mastodon", "@studio@mastodon.social"), "https://mastodon.social/@studio.rss");
  assert.equal(feedUrlFor("mastodon", "https://mastodon.art/@painter"), "https://mastodon.art/@painter.rss");
  assert.equal(feedUrlFor("substack", "garbageday"), "https://garbageday.substack.com/feed");
  assert.equal(feedUrlFor("substack", "https://www.platformer.news/"), "https://www.platformer.news/feed");
  assert.equal(feedUrlFor("medium", "@writer"), "https://medium.com/feed/@writer");
  assert.equal(feedUrlFor("youtube", "https://www.youtube.com/channel/UCvK4bOhULCpmLabd2pDMtnA"), "https://www.youtube.com/feeds/videos.xml?channel_id=UCvK4bOhULCpmLabd2pDMtnA");
  assert.equal(feedUrlFor("youtube", "@kaicenat"), null, "an @handle is looked up");
  assert.match(newsSearchUrl("Kai Cenat"), /q=%22Kai%20Cenat%22/);
  assert.match(newsSearchUrl('"open call" OR residency'), /q=%22open%20call%22%20OR%20residency/, "operators pass as written");
});

test("TikTok, X and Threads are refused with the reason; Instagram goes through Meta's API", () => {
  assert.equal(feedUrlFor("instagram", "@KaiCenat"), "https://www.instagram.com/kaicenat/", "read through Business Discovery (culture-instagram)");
  assert.throws(() => feedUrlFor("threads", "@kaicenat"), /no public feed/);
  assert.throws(() => feedUrlFor("tiktok", "@kaicenat"), /no public feed/);
  assert.throws(() => feedUrlFor("bluesky", "https://x.com/kaicenat"), /X has no public feed/);
  assert.throws(() => feedUrlFor("bluesky", "not a handle"), /bsky\.social/);
});

test("a post with no title gets its first sentence as a headline; Mastodon's split links and hashtags are put back", () => {
  const [post, short] = parseFeed(BLUESKY);
  assert.equal(post.title, "Signed a new streaming deal today, details soon.");
  assert.equal(post.post, true);
  assert.doesNotMatch(short.raw_excerpt, /contains quote post/);
  const [toot] = parseFeed(MASTODON);
  assert.equal(toot.title, "We finally released #Mastodon 5.0!");
  assert.match(toot.raw_text, /example\.org\/no…/);
  assert.equal(headlineFromPost("a ".repeat(100)).length <= 111, true);
  assert.ok(isSocialPost(post.original_url) && isSocialPost(toot.original_url));
  assert.ok(!isSocialPost("https://www.theverge.com/2026/12/1/story"));
});

test("a news search result names its publisher and drops the ' - Publisher' tail", () => {
  const [verge] = parseFeed(NEWS);
  assert.equal(verge.title, "Kai Cenat signs a streaming deal with Amazon");
  assert.equal(verge.source_name, "The Verge");
  assert.equal(verge.raw_excerpt, "");
  const artsy = parseFeed(NEWS)[2];
  assert.equal(reviewItem(artsy, settings).code, "deal", "a 'For Sale' listing is not a story");
  assert.equal(reviewItem({ title: "How To Buy the Murakami x Dodgers 'Superbloom Collection'", raw_excerpt: "" }, settings).code, "deal");
});

test("the advisor reads a followed person's posts as theirs, and a search for them as about them", () => {
  const names = personNames("Kai Cenat", ["@kaicenat"]);
  assert.deepEqual(names.sort(), ["Kai Cenat", "kaicenat"].sort(), "a short surname is not used alone");
  assert.ok(personNames("Takashi Murakami").includes("Murakami"));
  const account = { kind: "account", person: "Kai Cenat", names, platform: "bluesky" };
  const [post, short] = parseFeed(BLUESKY);
  const own = reviewItem(post, settings, { tracks: account });
  assert.equal(own.verdict, "pass", "no desk topic needed: it is his post");
  assert.match(own.reasons.join(" "), /A post by Kai Cenat/);
  assert.equal(reviewItem(short, settings, { tracks: account }).code, "short_post");
  const [video] = parseFeed(PAGES["https://www.youtube.com/feeds/videos.xml?channel_id=UCvK4bOhULCpmLabd2pDMtnA"]);
  assert.equal(reviewItem(video, settings, { tracks: { ...account, platform: "youtube" } }).verdict, "pass", "a video's short title is still its title");
  const sponsored = reviewItem({ ...post, title: "Sponsored: my favourite headphones", raw_excerpt: "" }, settings, { tracks: account });
  assert.equal(sponsored.verdict, "reject", "format rules still apply");

  const mentions = { kind: "mentions", person: "Kai Cenat", names };
  const [verge, dexerto] = parseFeed(NEWS);
  assert.equal(reviewItem(verge, settings, { tracks: mentions }).verdict, "pass");
  const other = reviewItem(dexerto, settings, { tracks: mentions });
  assert.equal(other.verdict, "reject");
  assert.match(other.reasons.join(" "), /Does not name Kai Cenat/);
});

test("following a person checks every account first, saves what reads and reports what does not", async () => {
  const T = { teamId: "team_f", tenantId: "tenant_follow" };
  const r = await followSources({
    ...T,
    deps,
    input: { person: "Kai Cenat", aliases: "kaicenat", accounts: { bluesky: "kaicenat.bsky.social", youtube: "@kaicenat", medium: "@nobody", tiktok: "@kaicenat" } }
  });
  assert.deepEqual(r.added.map((s) => s.name).sort(), ["Kai Cenat (Bluesky)", "Kai Cenat (YouTube)", "Kai Cenat (news)"]);
  assert.deepEqual(r.errors.map((e) => e.platform).sort(), ["medium", "tiktok"]);
  assert.match(r.errors.find((e) => e.platform === "tiktok").error, /no public feed/);
  const yt = r.added.find((s) => s.platform === "youtube");
  assert.equal(yt.url, "https://www.youtube.com/feeds/videos.xml?channel_id=UCvK4bOhULCpmLabd2pDMtnA");
  assert.deepEqual(yt.tracks, { kind: "account", person: "Kai Cenat", aliases: ["kaicenat"] });
  assert.equal(r.added.find((s) => s.name.endsWith("(news)")).tracks.kind, "mentions");
  assert.match(yt.notes, /Checked \d{4}-\d{2}-\d{2}: 1 posts/);

  const search = await followSources({ ...T, deps, input: { search: "creator economy" } });
  assert.equal(search.added[0].name, "News: creator economy");
  assert.deepEqual(search.added[0].tracks, { kind: "search", query: "creator economy" });

  await assert.rejects(resolveFeed("bluesky", "missing.bsky.social", deps), { code: "handle_not_found" });
});

test("a pull reads followed accounts through the advisor's person path", async () => {
  const T = { teamId: "team_f", tenantId: "tenant_follow" };
  for (const s of await listSources(T)) if (!["Kai Cenat (Bluesky)", "Kai Cenat (YouTube)", "Kai Cenat (news)"].includes(s.name)) await updateSource({ ...T, id: s.id, patch: { is_active: false } });
  const run = await runPull({ ...T, settings, deps });
  assert.equal(run.status, "success");
  const items = await listItems(T);
  const post = items.find((i) => i.title.startsWith("Signed a new streaming deal"));
  assert.equal(post.gate.verdict, "pass");
  assert.equal(items.find((i) => i.title.startsWith("lol")).gate.code, "short_post");
  assert.equal(items.find((i) => i.title === "MAFIATHON 3 DAY 1").gate.verdict, "pass", "a followed channel's upload is a pick");
  const verge = items.find((i) => i.title === "Kai Cenat signs a streaming deal with Amazon");
  assert.equal(verge.source_name, "The Verge", "attributed to the publisher, not to Google News");
  assert.equal(verge.gate.verdict, "pass");
  assert.equal(items.find((i) => i.title.startsWith("Streamers react")).gate.verdict, "reject");
});
