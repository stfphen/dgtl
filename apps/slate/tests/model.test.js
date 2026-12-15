// The data model and the Markdown reader: pure code the server, the chat tools
// and the page all share.

import assert from "node:assert/strict";
import test from "node:test";
import { parseInline, parseMarkdown } from "../lib/shared/markdown.js";
import {
  COLUMN_WIDTH,
  LIMITS,
  NODE_TYPES,
  PROJECT_KINDS,
  ROW_HEIGHT,
  STAGES,
  assetUses,
  cleanData,
  derivedEdges,
  firstLine,
  formatSeconds,
  nextPosition,
  pruneReferences,
  runtime,
  stageIndex,
  styleFor,
  summarize
} from "../lib/shared/model.js";
import { seedFor } from "../lib/templates.js";
import { sampleProject } from "./helpers.js";

let counter = 0;
const newId = (prefix) => `${prefix}_t${String(++counter).padStart(4, "0")}`;
const HASH = "a".repeat(64);

test("every node type sits in one of the four stages", () => {
  const stages = new Set(STAGES.map((s) => s.id));
  for (const [id, type] of Object.entries(NODE_TYPES)) assert.ok(stages.has(type.stage), id);
  assert.deepEqual(STAGES.map((s) => s.id), ["plan", "write", "bible", "board"]);
});

test("a patch replaces only the fields it names", () => {
  const first = cleanData("character", { role: "  Lead  singer ", look: "Shaved head", wardrobe: "Bomber" }, null, newId);
  assert.equal(first.role, "Lead singer");
  const second = cleanData("character", { look: "Shaved head, scar" }, first, newId);
  assert.equal(second.look, "Shaved head, scar");
  assert.equal(second.wardrobe, "Bomber");
  assert.equal(second.role, "Lead singer");
  assert.deepEqual(second.refAssetIds, []);
});

test("cleaning drops what does not belong: unknown keys, bad ids, control characters", () => {
  const data = cleanData("style", { look: "Film\u0000 still\r\nline two", evil: "x", refAssetIds: [HASH, "../../etc/passwd", HASH] }, null, newId);
  assert.equal(data.look, "Film still\nline two");
  assert.equal("evil" in data, false);
  assert.deepEqual(data.refAssetIds, [HASH]);
  assert.throws(() => cleanData("spreadsheet", {}, null, newId), /Unknown node type/);
});

test("a storyboard keeps its aspect to the known list and clamps a shot's length", () => {
  const data = cleanData("storyboard", { aspect: "7:3", shots: [{ title: "A", durationSec: 9999 }, { title: "B", durationSec: "abc" }, { title: "C", durationSec: 0 }] }, null, newId);
  assert.equal(data.aspect, "16:9");
  assert.deepEqual(data.shots.map((s) => s.durationSec), [LIMITS.maxShotSeconds, LIMITS.defaultShotSeconds, LIMITS.minShotSeconds]);
  assert.ok(data.shots.every((s) => /^sh_/.test(s.id)));
});

test("a shot saved without its frame keeps the frame it has", () => {
  const before = cleanData("storyboard", { shots: [{ id: "sh_keep", title: "One", frameAssetId: HASH, characterIds: ["n_mara"] }] }, null, newId);
  // The page saves text edits without `frameAssetId`, so a save can never undo a dropped image.
  const after = cleanData("storyboard", { shots: [{ id: "sh_keep", title: "One, retitled", action: "", camera: "", durationSec: 3, characterIds: ["n_mara"], locationId: null, sceneId: null }] }, before, newId);
  assert.equal(after.shots[0].title, "One, retitled");
  assert.equal(after.shots[0].frameAssetId, HASH);
  // Saying null clears it.
  const cleared = cleanData("storyboard", { shots: [{ id: "sh_keep", frameAssetId: null }] }, after, newId);
  assert.equal(cleared.shots[0].frameAssetId, null);
  assert.equal(cleared.shots[0].title, "One, retitled");
});

test("deleting a character takes it out of every shot, and its links with it", () => {
  const project = sampleProject();
  project.edges.push({ id: "e_2", from: "n_ode", to: "n_board" });
  project.nodes.find((n) => n.id === "n_board").data.shots[0].characterIds.push("n_ode");
  project.nodes = project.nodes.filter((n) => n.id !== "n_ode");
  assert.equal(pruneReferences(project), true);
  assert.deepEqual(project.nodes.find((n) => n.id === "n_board").data.shots[0].characterIds, ["n_mara"]);
  assert.deepEqual(project.edges.map((e) => e.id), ["e_1"]);
  assert.equal(pruneReferences(project), false, "nothing left to drop");
});

test("an image that left the library is dropped from frames, references and boards", () => {
  const project = sampleProject();
  project.nodes.find((n) => n.id === "n_mara").data.refAssetIds = [HASH];
  project.nodes.find((n) => n.id === "n_board").data.shots[0].frameAssetId = HASH;
  assert.equal(pruneReferences(project, new Set([HASH])), false);
  assert.equal(pruneReferences(project, new Set()), true);
  assert.deepEqual(project.nodes.find((n) => n.id === "n_mara").data.refAssetIds, []);
  assert.equal(project.nodes.find((n) => n.id === "n_board").data.shots[0].frameAssetId, null);
});

test("a card's one line is the first thing worth reading", () => {
  assert.equal(firstLine("2D cel animation"), "2D cel animation");
  assert.equal(firstLine("## Logline\n\nA night in the mill."), "A night in the mill.");
  assert.equal(firstLine("# Only heading"), "Only heading");
  assert.equal(firstLine("- item one\n- item two"), "item one");
  assert.equal(firstLine("## Logline\n\n## Key moments\n\n- \n"), "Logline", "an empty list item is not a line");
  assert.equal(firstLine(""), "");
  assert.equal(firstLine("x".repeat(300)).length, 140);
});

test("summaries say what a node holds", () => {
  const project = sampleProject();
  const by = (id) => project.nodes.find((n) => n.id === id);
  assert.equal(summarize(by("n_mara")), "Lead · Shaved head, scar through the left eyebrow");
  assert.equal(summarize(by("n_board")), "2 shots · 0 framed · 5s");
  assert.equal(runtime(by("n_board")), 5);
  assert.equal(formatSeconds(125), "2:05");
  assert.equal(formatSeconds(9), "9s");
});

test("a storyboard draws in the style it names, else the project's first", () => {
  const project = sampleProject();
  const board = project.nodes.find((n) => n.id === "n_board");
  assert.equal(styleFor(project, board).id, "n_style");
  project.nodes.push({ id: "n_ink", type: "style", title: "Ink", data: { look: "Ink wash", negative: "", description: "", refAssetIds: [] } });
  board.data.styleId = "n_ink";
  assert.equal(styleFor(project, board).id, "n_ink");
});

test("the canvas draws what a storyboard uses without storing it", () => {
  const project = sampleProject();
  const edges = derivedEdges(project);
  assert.deepEqual(edges.map((e) => e.from).sort(), ["n_mara", "n_mill", "n_style"]);
  assert.ok(edges.every((e) => e.to === "n_board" && e.derived));
  assert.equal(edges.some((e) => e.from === "n_ode"), false, "Ode is in no shot");
});

test("where an image is used is read off the nodes", () => {
  const project = sampleProject();
  project.nodes.find((n) => n.id === "n_mara").data.refAssetIds = [HASH];
  project.nodes.find((n) => n.id === "n_board").data.shots[1].frameAssetId = HASH;
  assert.deepEqual(assetUses(project, HASH), [
    { nodeId: "n_mara", as: "reference" },
    { nodeId: "n_board", shotId: "sh_two2", as: "frame" }
  ]);
  assert.deepEqual(assetUses(project, "b".repeat(64)), []);
});

test("a new node lands in the next free row of its stage column", () => {
  const project = { nodes: [] };
  assert.deepEqual(nextPosition(project, "character"), { x: stageIndex("character") * COLUMN_WIDTH, y: 0 });
  project.nodes.push({ x: 2 * COLUMN_WIDTH, y: 0 }, { x: 2 * COLUMN_WIDTH, y: ROW_HEIGHT });
  assert.deepEqual(nextPosition(project, "location"), { x: 2 * COLUMN_WIDTH, y: 2 * ROW_HEIGHT });
  assert.deepEqual(nextPosition(project, "brief"), { x: 0, y: 0 });
});

test("every project kind seeds valid nodes, and links that run forward or down a column", () => {
  for (const kind of PROJECT_KINDS) {
    const seed = seedFor(kind.id);
    assert.ok(seed.nodes.length >= 1, kind.id);
    const types = new Map(seed.nodes.map((n) => [n.key, n.type]));
    for (const node of seed.nodes) {
      assert.ok(NODE_TYPES[node.type], `${kind.id}: ${node.type}`);
      cleanData(node.type, node.data, null, newId); // throws if the seed's data is malformed
    }
    for (const [from, to] of seed.edges) {
      assert.ok(types.has(from) && types.has(to), `${kind.id}: ${from} -> ${to}`);
      assert.ok(stageIndex(types.get(to)) >= stageIndex(types.get(from)), `${kind.id}: ${from} -> ${to} runs backwards`);
    }
  }
  assert.equal(seedFor("nonsense"), seedFor("blank"));
});

test("Markdown is read into a tree, never into HTML", () => {
  const blocks = parseMarkdown("# Title\n\nSome **bold** and *soft* `code`.\n\n- one\n- two\n\n1. first\n\n> quoted\n\n---\n\n```\nraw <b>\n```");
  assert.deepEqual(blocks.map((b) => b.type), ["heading", "paragraph", "list", "list", "quote", "rule", "code"]);
  assert.equal(blocks[0].level, 1);
  assert.deepEqual(blocks[1].inline.filter((p) => p.type !== "text").map((p) => [p.type, p.text]), [["bold", "bold"], ["italic", "soft"], ["code", "code"]]);
  assert.equal(blocks[2].ordered, false);
  assert.equal(blocks[3].ordered, true);
  assert.equal(blocks[6].text, "raw <b>");
  assert.deepEqual(parseMarkdown(""), []);
});

test("only http and https links become links", () => {
  const safe = parseInline("see [the deck](https://example.com/deck) now");
  assert.deepEqual(safe.find((p) => p.type === "link"), { type: "link", text: "the deck", href: "https://example.com/deck" });
  for (const href of ["javascript:alert(1)", "data:text/html,x", "file:///etc/passwd"]) {
    assert.equal(parseInline(`[x](${href})`).some((p) => p.type === "link"), false, href);
  }
});
