// The browser extension (extension/): asks for as little as it can, keeps the
// brand in tokens, and its page reader's helpers do what the popup relies on.
// The DOM readers themselves run in a real browser; see extension/README.md.

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { APP_ROOT } from "../lib/paths.js";
import { parsePairing, validPort } from "../extension/lib/pairing.js";
import { offlineError } from "../extension/lib/api.js";
import { isTestCopy } from "../lib/paths.js";
import os from "node:os";
import { pickerPalette, resolveTokens } from "../extension/lib/tokens.js";

const EXT = path.join(APP_ROOT, "extension");
const read = (...parts) => readFileSync(path.join(EXT, ...parts), "utf8");
const files = (dir, ext) => readdirSync(path.join(EXT, dir), { recursive: true }).filter((f) => f.endsWith(ext)).map((f) => path.join(dir, f));

test("the manifest asks for the active tab and the app on 127.0.0.1, nothing more", () => {
  const manifest = JSON.parse(read("manifest.json"));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual([...manifest.permissions].sort(), ["activeTab", "contextMenus", "scripting", "storage"]);
  assert.deepEqual(manifest.host_permissions, ["http://127.0.0.1/*", "http://localhost/*"]);
  assert.ok(!manifest.content_scripts, "no page is read until the person asks");
  assert.ok(!manifest.optional_host_permissions);
  assert.ok(!manifest.web_accessible_resources, "pages cannot see into the extension");
  assert.ok(!JSON.stringify(manifest).includes("<all_urls>"));
  for (const icon of Object.values(manifest.icons)) assert.ok(readFileSync(path.join(EXT, icon)).length > 100, icon);
});

test("the extension's token layer is the app's, and its stylesheets name no colour", () => {
  assert.equal(read("styles", "dgtl-tokens.css"), readFileSync(path.join(APP_ROOT, "ui", "dgtl-tokens.css"), "utf8"), "copy ui/dgtl-tokens.css to extension/styles/");
  for (const file of files(".", ".css").filter((f) => !f.endsWith("dgtl-tokens.css"))) {
    assert.doesNotMatch(read(file), /#[0-9a-f]{3,8}\b/i, `${file} must reference tokens`);
  }
  for (const file of files(".", ".js")) {
    assert.doesNotMatch(read(file).replace(/\/\/.*$/gm, ""), /["'`]#[0-9a-f]{3,8}["'`]/i, `${file} must take colours from the tokens`);
  }
});

test("the picker and the badge get resolved brand values from the token copy", () => {
  const tokens = resolveTokens(read("styles", "dgtl-tokens.css"));
  assert.equal(tokens["--gold"], "#F0CF50");
  assert.equal(tokens["--border"], "#2a2a2a", "the dark Core ladder, not the light admin theme");
  assert.match(tokens["--font-sans"], /^"Manrope", /, "an unset var() is dropped, not left to void the stack");
  assert.ok(tokens["--success"] && tokens["--error"] && tokens["--warning"]);
  const palette = pickerPalette(tokens);
  assert.ok(Object.values(palette).every((v) => !v.includes("var(")));
  for (const name of read("content", "picker.css").match(/var\((--[\w-]+)\)/g).map((m) => m.slice(4, -1))) assert.ok(palette[name], `${name} reaches the picker`);
});

test("a pairing code carries the port and the token; anything else is refused", () => {
  const token = "a".repeat(64);
  assert.deepEqual(parsePairing(`  ce1-8791-${token} `), { port: 8791, token });
  assert.deepEqual(parsePairing(`ce1-8792-${token.toUpperCase()}`), { port: 8792, token });
  assert.deepEqual(parsePairing(token), { port: null, token });
  for (const bad of ["", "ce1-8791-abc", `ce1-80-${token}`, `ce1-99999-${token}`, `ce2-8791-${token}`, `${token}0`]) assert.equal(parsePairing(bad), null, bad);
  assert.equal(validPort("8792"), 8792);
  assert.equal(validPort("80"), null);
});

test("a copy keeping its data outside ~/.culture-engine is a test copy", () => {
  const saved = process.env.CULTURE_DATA_DIR;
  try {
    delete process.env.CULTURE_DATA_DIR;
    assert.equal(isTestCopy(), false, "the everyday app");
    process.env.CULTURE_DATA_DIR = "~/.culture-engine/";
    assert.equal(isTestCopy(), false, "the same folder, spelled another way");
    process.env.CULTURE_DATA_DIR = ".culture-engine";
    assert.equal(isTestCopy(), true, "npm run dev");
    process.env.CULTURE_DATA_DIR = path.join(os.tmpdir(), "culture-test");
    assert.equal(isTestCopy(), true);
  } finally {
    if (saved === undefined) delete process.env.CULTURE_DATA_DIR;
    else process.env.CULTURE_DATA_DIR = saved;
  }
});

test("paired with a copy that is down, the extension looks for the app and says what to do", async () => {
  const probed = [];
  const app = async (url) => {
    probed.push(url);
    return { json: async () => ({ error: "not paired", code: "refused", app: "culture-engine" }) };
  };
  const none = async (url) => {
    probed.push(url);
    throw new TypeError("Failed to fetch");
  };

  const usual = await offlineError(8791, app);
  assert.equal(usual.code, "offline");
  assert.deepEqual(probed, [], "the app's own port: nothing else to look for");

  const wrong = await offlineError(8792, app);
  assert.equal(wrong.code, "wrong_copy");
  assert.match(wrong.message, /port 8792, which isn't running/);
  assert.match(wrong.message, /open on port 8791: pair again/);
  assert.deepEqual(probed, ["http://127.0.0.1:8791/api/capture/desks"]);

  // Another local app with the same guard refuses in the same words but is not the Culture Engine.
  const sibling = async () => ({ json: async () => ({ error: "The app restarted. Reload the window (⌘R).", code: "refused" }) });
  assert.equal((await offlineError(8792, sibling)).code, "offline");
  // A Culture Engine built before it named itself is known by its unpaired message.
  const older = async () => ({ json: async () => ({ error: "The extension is not paired with this app. Copy the pairing code from Culture Engine > Settings > Browser extension.", code: "refused" }) });
  assert.equal((await offlineError(8792, older)).code, "wrong_copy");

  const nobody = await offlineError(8792, none);
  assert.equal(nobody.code, "offline");
  assert.match(nobody.message, /Nothing is answering on port 8792/);
  assert.match(nobody.message, /pair again/);
});

// The page reader is a classic script; outside a page only its helpers load.
const context = { URL };
vm.createContext(context);
vm.runInContext(read("content", "extract.js"), context);
const h = context.CultureCapture.helpers;

test("a post with no title gets its first sentence as the headline", () => {
  assert.equal(h.headlineFrom("Just dropped the collab with @brand and it sold out in 4 minutes. Wild day. https://t.co/x #drop #soldout"), "Just dropped the collab with @brand and it sold out in 4 minutes.");
  assert.equal(h.headlineFrom("no punctuation here at all just a long run of words that keeps going well past the point where a headline should stop and so it is cut"), "no punctuation here at all just a long run of words that keeps going well past the point where a headline…");
  assert.equal(h.headlineFrom("#only #tags"), "");
});

test("a publisher's name is taken off the end of a title, and only that", () => {
  assert.equal(h.cleanTitle("Nike's new CEO plans a reset - The Verge", { site: "The Verge" }), "Nike's new CEO plans a reset");
  assert.equal(h.cleanTitle("Story | hypebeast.com", { host: "hypebeast.com" }), "Story");
  assert.equal(h.cleanTitle("Drake - Hotline Bling", { site: "Genius" }), "Drake - Hotline Bling");
});

test("Instagram's meta description gives the handle, date and caption", () => {
  assert.deepEqual({ ...h.parseInstagramMeta('15K likes, 230 comments - studio.name on December 1, 2025: "New work, up now. Link in bio.".') }, { likes: "15K", comments: "230", handle: "studio.name", date: "December 1, 2025", caption: "New work, up now. Link in bio." });
  assert.equal(h.parseInstagramMeta('someone on March 3, 2026: "No counts on this one"')?.handle, "someone");
  assert.equal(h.parseInstagramMeta("Instagram"), null);
});

test("the network is known from the address", () => {
  const cases = { "https://old.reddit.com/r/x": "reddit", "https://x.com/a/status/1": "x", "https://twitter.com/a": "x", "https://www.instagram.com/p/a/": "instagram", "https://youtu.be/abc": "youtube", "https://www.threads.com/@a/post/b": "threads", "https://bsky.app/profile/a": "bluesky", "https://www.theverge.com/x": "web", "not a url": "web" };
  for (const [url, platform] of Object.entries(cases)) assert.equal(h.platformOf(url), platform, url);
});

test("images: the largest in a srcset, the large size of a tweet's photo, no data: or javascript: addresses", () => {
  assert.equal(h.largestFromSrcset("a.jpg 320w, b.jpg 1280w, c.jpg 640w"), "b.jpg");
  assert.equal(h.largestFromSrcset("a.jpg 1x, b.jpg 2x"), "b.jpg");
  assert.equal(h.upgradeImage("https://pbs.twimg.com/media/abc?format=jpg&name=small"), "https://pbs.twimg.com/media/abc?format=jpg&name=large");
  assert.equal(h.httpUrl("data:image/png;base64,AAAA"), "");
  assert.equal(h.httpUrl("javascript:alert(1)"), "");
  assert.equal(h.httpUrl("/a.jpg", "https://example.com/story"), "https://example.com/a.jpg");
  // A lazy <img> with no address yet must not turn into the page's own URL.
  assert.equal(h.httpUrl("", "https://example.com/story"), "");
  assert.equal(h.httpUrl("   ", "https://example.com/story"), "");
});

test("the headline is one the page shows, not a JSON-LD description", () => {
  // Wikipedia: JSON-LD headline is the Wikidata summary, its name is the title.
  const shown = "Streetwear - Wikipedia Streetwear";
  assert.equal(h.pickHeadline(["style of casual clothing developed in the 1990s", "Streetwear", "Streetwear - Wikipedia"], shown), "Streetwear");
  assert.equal(h.pickHeadline(["Nike’s new CEO plans a reset", "Nike's new CEO plans a reset | The Verge"], "Nike's new CEO plans a reset | The Verge"), "Nike’s new CEO plans a reset", "curly quotes still match");
  assert.equal(h.pickHeadline(["", "Only candidate"], ""), "Only candidate", "nothing matches: the first one");
});

test("the site's name comes from the end of the title only when it names the site", () => {
  assert.equal(h.siteFromTitle("Streetwear - Wikipedia", { host: "en.wikipedia.org", publisher: "Wikimedia Foundation, Inc." }), "Wikipedia");
  assert.equal(h.siteFromTitle("Story | BBC News", { host: "www.bbc.co.uk" }), "BBC News");
  assert.equal(h.siteFromTitle("Drop day - The New York Times", { host: "www.nytimes.com", publisher: "The New York Times" }), "The New York Times");
  assert.equal(h.siteFromTitle("Guide to the drop - Part 2", { host: "example.com" }), "");
  assert.equal(h.siteFromTitle("Review: the new album", { host: "review.com" }), "", "a colon is not a separator");
});

test("page furniture is told apart by whole class names, never by a state flag", () => {
  for (const name of ["related-links", "article-comments", "newsletter-signup", "reflist", "mw-references-wrap", "navbox", "toc", "share-bar"]) assert.equal(h.isNoiseName(name), true, name);
  for (const name of ["comments-enabled", "has-social", "with-sidebar", "is-sponsored", "article-body", "story", ""]) assert.equal(h.isNoiseName(name), false, name || "(empty)");
  assert.equal(h.dropCitations("in the 1990s.[1][2] Emerging[citation needed] from"), "in the 1990s. Emerging from");
});

test("text keeps its paragraphs and loses the rest of the whitespace", () => {
  assert.equal(h.clean("  One  line.\r\n\r\n\r\n  Two\t lines.  "), "One line.\n\nTwo lines.");
  assert.equal(h.ago(1765000000), new Date(1765000000 * 1000).toISOString(), "Reddit's seconds");
  assert.equal(h.ago("not a date"), null);
  // Dates as Bluesky prints them, read in the local zone the page printed them in.
  assert.equal(h.shownDate("October 17, 2024 at 3:06 AM"), new Date(2024, 9, 17, 3, 6).toISOString());
  assert.equal(h.shownDate("3:06 AM · Oct 17, 2024"), new Date(2024, 9, 17, 3, 6).toISOString());
  assert.equal(h.shownDate("2h"), null);
  // A missing attribute (getAttribute → null) is no date, not 1 January 1970.
  for (const missing of [null, undefined, ""]) assert.equal(h.ago(missing), null, String(missing));
});
