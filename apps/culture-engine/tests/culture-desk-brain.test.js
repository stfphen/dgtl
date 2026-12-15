// An imported desk that brings its own brain: the categories it files stories
// under, the keywords it scores them by, the series they run in, its
// thresholds and hashtags. Without an AI model the keywords are the whole of
// the scoring, so they decide what a pull drafts.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const tmp = await mkdtemp(path.join(os.tmpdir(), "culture-brain-"));
process.env.CULTURE_DATA_DIR = tmp;
process.env.CULTURE_AI = "mock";

const { applySchema } = await import("../lib/db.js");
const { computeFinal, heuristicSubscores } = await import("../lib/analyze.js");
const { buildDeskProfile, deskWarnings, draftBrain, validateDesk } = await import("../lib/designSystems.js");
const { routeFranchise } = await import("../lib/package.js");
const store = await import("../lib/store.js");
const { PORT, handler } = await import("../server/server.mjs");

after(async () => {
  store.__setCultureDbForTests(null);
  await rm(tmp, { recursive: true, force: true });
});

const LOOK = {
  name: "Studio Blog",
  handle: "@studioblog",
  scheme: "light",
  colors: { background: "#FFFFFF", surfaceRaised: "#FFFFFF", line: "#D8D6CD", text: "#191916", textMuted: "#5E5C54", accent: "#191916", rule: "#191916" }
};

const BRAIN = {
  desk: "Blog",
  categories: ["exhibitions", "artist_tips", "toronto_art"],
  dimensions: [
    { key: "shows", label: "Upcoming shows", weight: 40, base: 2, hitWeight: 2, keywords: ["exhibition", "opens"], categories: ["exhibitions"], categoryBoost: 2 },
    { key: "tips", label: "Help for artists", weight: 30, base: 2, hitWeight: 2, keywords: ["open call", "residency"], categories: ["artist_tips"], categoryBoost: 2 },
    { key: "freshness", label: "Freshness", weight: 10, kind: "freshness" },
    { key: "brand_safety", label: "Brand safety", weight: 10, kind: "brand_safety" },
    { key: "rights_safety", label: "Rights safety", weight: 10, kind: "rights_safety" }
  ],
  franchises: [
    { key: "toronto_scene", name: "Toronto Scene", signal: "comments", cats: ["toronto_art"], blurb: "The city's galleries and artists." },
    { key: "on_view", name: "On View", signal: "saves", cats: ["exhibitions"] },
    { key: "studio_notes", name: "Studio Notes", signal: "saves", cats: ["artist_tips"] }
  ],
  thresholds: { generate: 75, draft: 60, watchlist: 40 },
  riskKeywords: ["Lawsuit"],
  hashtags: { base: ["#StudioBlog", "not a tag!"], byCategory: { exhibitions: "#artexhibition", toronto_art: "torontoart", "Bad-Key": "#x", artist_tips: "#oops!" } }
};

const now = Date.parse("2026-12-12T12:00:00Z");
const story = (title, tags) => ({ title, raw_excerpt: "", category_tags: tags, published_at: new Date(now - 3_600_000).toISOString(), source_type: "rss" });
const scored = (item, settings) => computeFinal(heuristicSubscores(item, null, settings, { now }), settings);

test("an imported desk scores, files and tags stories by its own brain", () => {
  const settings = validateDesk(buildDeskProfile({ ...LOOK, ...BRAIN }));
  assert.equal(settings.desk, "Blog");
  assert.deepEqual(settings.categories, BRAIN.categories);
  assert.deepEqual(settings.franchises.map((f) => f.name), ["Toronto Scene", "On View", "Studio Notes"]);
  assert.deepEqual(settings.thresholds, BRAIN.thresholds);
  assert.deepEqual(settings.riskKeywords, ["lawsuit"]);
  assert.deepEqual(settings.hashtags.base, ["#StudioBlog"], "a tag that cannot be one is dropped");
  assert.deepEqual(settings.hashtags.byCategory, { exhibitions: "#artexhibition", toronto_art: "#torontoart" });
  assert.deepEqual(deskWarnings(settings).filter((w) => /categor/.test(w)), []);

  // The series a story runs in follows its tags; a tie goes to the first series.
  assert.equal(routeFranchise(story("x", ["exhibitions"]), settings).name, "On View");
  assert.equal(routeFranchise(story("x", ["exhibitions", "toronto_art"]), settings).name, "Toronto Scene");

  // Its keywords draft what the default scoring would not, and leave the rest.
  const show = story("A new exhibition opens on Queen West", ["exhibitions"]);
  assert.equal(scored(show, settings).recommendation, "draft");
  assert.equal(scored(story("A sneaker drop sells out", []), settings).recommendation, "watchlist");
  const plain = validateDesk(buildDeskProfile(LOOK));
  assert.ok(scored(show, plain).final_score < scored(show, settings).final_score);
  assert.equal(scored(story("Studio sued: lawsuit filed", ["exhibitions"]), settings).final_score < scored(show, settings).final_score, true);
});

test("a desk without a brain keeps the defaults, and its draft carries nothing extra", () => {
  const profile = buildDeskProfile(LOOK);
  assert.deepEqual(draftBrain(profile), {}, "an old import's edit draft is unchanged");
  assert.equal(profile.culture.desk, "Culture Desk");
  assert.equal(profile.culture.dimensions, undefined);
  assert.equal(profile.culture.categories, undefined);
  assert.deepEqual(profile.culture.hashtags.base, ["#StudioBlog"]);

  const own = draftBrain(buildDeskProfile({ ...LOOK, ...BRAIN }));
  assert.equal(own.desk, "Blog");
  assert.deepEqual(own.categories, BRAIN.categories);
  assert.deepEqual(own.dimensions.map((d) => d.key), BRAIN.dimensions.map((d) => d.key));
  assert.deepEqual(own.franchises.map((f) => f.key), ["toronto_scene", "on_view", "studio_notes"]);
  assert.deepEqual(own.thresholds, BRAIN.thresholds);
  // "#StudioBlog" is what the name gives anyway, so it stays out: a rename retags the desk.
  assert.deepEqual(own.hashtags, { byCategory: { exhibitions: "#artexhibition", toronto_art: "#torontoart" } });
  assert.deepEqual(draftBrain(buildDeskProfile({ ...LOOK, ...BRAIN, hashtags: { base: ["#StudioNotes"] } })).hashtags, { base: ["#StudioNotes"] });
});

test("a brain that cannot score is refused with a reason, and a category typo is a warning", () => {
  const build = (brain) => buildDeskProfile({ ...LOOK, ...BRAIN, ...brain });
  assert.throws(() => build({ dimensions: BRAIN.dimensions.map((d) => (d.key === "shows" ? { ...d, weight: 30 } : d)) }), /sum to 100/);
  assert.throws(() => build({ dimensions: BRAIN.dimensions.filter((d) => d.key !== "rights_safety").map((d) => (d.key === "shows" ? { ...d, weight: 50 } : d)) }), /rights_safety/);
  assert.throws(() => build({ dimensions: [{ key: "Bad Key", weight: 100 }] }), /Scoring dimension 1 needs a key/);
  assert.throws(() => build({ franchises: [{ key: "on_view", name: "On View" }, { key: "on_view", name: "Again" }] }), /its own key/);
  assert.throws(() => build({ franchises: [{ name: "No key" }] }), /Series 1 needs a key/);
  assert.throws(() => build({ thresholds: { generate: 50, draft: 60, watchlist: 40 } }), /generate down to draft/);

  const typo = validateDesk(build({ franchises: [{ key: "on_view", name: "On View", cats: ["exhibition"] }] }));
  const warnings = deskWarnings(typo);
  assert.ok(warnings.some((w) => /On View series routes on exhibition, which is not one of the desk's categories/.test(w)), warnings.join(" | "));
});

function request(port, { method = "GET", path: url, cookie, body }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ port, method, path: url, headers: { host: `127.0.0.1:${PORT}`, ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) } }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString("utf8"), headers: res.headers }));
    });
    req.on("error", reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

test("the import routes keep a desk's brain through an edit, and a copy of a built-in desk starts neutral", async () => {
  const db = new PGlite();
  await applySchema(db);
  store.__setCultureDbForTests(db);
  const server = http.createServer(handler).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const port = server.address().port;
  try {
    const page = await request(port, { path: "/" });
    const cookie = String(page.headers["set-cookie"]).split(";")[0];
    const get = async (id) => JSON.parse((await request(port, { path: `/api/design-systems/${id}`, cookie })).body).draft;

    const preview = JSON.parse((await request(port, { method: "POST", path: "/api/design-systems/preview", cookie, body: { draft: { ...LOOK, ...BRAIN, franchises: [{ key: "on_view", name: "On View", cats: ["exhibition"] }] } } })).body);
    assert.ok(preview.warnings.some((w) => /On View series routes on exhibition/.test(w)), preview.warnings.join(" | "));
    assert.equal((await request(port, { method: "POST", path: "/api/design-systems", cookie, body: { draft: { ...LOOK, ...BRAIN, thresholds: { generate: 10, draft: 60, watchlist: 0 } } } })).status, 400);

    const created = await request(port, { method: "POST", path: "/api/design-systems", cookie, body: { draft: { ...LOOK, ...BRAIN } } });
    assert.equal(created.status, 201, created.body);
    const { desk } = JSON.parse(created.body);
    const back = await get(desk.id);
    assert.equal(back.desk, "Blog");
    assert.deepEqual(back.franchises.map((f) => f.name), ["Toronto Scene", "On View", "Studio Notes"]);
    assert.deepEqual(back.dimensions.map((d) => d.key), ["shows", "tips", "freshness", "brand_safety", "rights_safety"]);
    assert.deepEqual(back.categories, BRAIN.categories);

    // What the edit form sends back: the draft as read, with one field changed.
    const replaced = await request(port, { method: "POST", path: "/api/design-systems", cookie, body: { draft: { ...back, voice: "Quiet." }, replace: true } });
    assert.equal(replaced.status, 200, replaced.body);
    const again = await get(desk.id);
    assert.equal(again.voice, "Quiet.");
    assert.deepEqual(again.franchises, back.franchises);
    assert.deepEqual(again.dimensions, back.dimensions);
    assert.deepEqual(again.thresholds, BRAIN.thresholds);
    assert.deepEqual(again.hashtags, back.hashtags);

    const copy = await get("dgtl-group");
    for (const key of ["franchises", "dimensions", "categories", "hashtags", "desk"]) assert.equal(copy[key], undefined, `a copy of a built-in desk does not carry its ${key}`);
  } finally {
    server.close();
  }
});
