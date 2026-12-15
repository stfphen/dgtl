// Projects on disk: nodes and links, the image library, undo snapshots and
// exports. Everything runs against a throwaway folder, never ~/.slate.

import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { png, scratchHome } from "./helpers.js";

const ROOT = scratchHome("store");
const store = await import("../lib/store.js");
const assets = await import("../lib/assets.js");
const { exportProject, safeName } = await import("../lib/export.js");
const { compilePack, frameState } = await import("../lib/shared/prompts.js");
const { dataDir, exportDir } = await import("../lib/paths.js");

test.after(() => rm(ROOT, { recursive: true, force: true }));

const onDisk = (id, file = "project.json") => JSON.parse(readFileSync(path.join(store.projectDir(id), file), "utf8"));
const byType = (project, type) => project.nodes.find((n) => n.type === type);

test("the scratch folder is in use, not the real one", () => {
  assert.ok(dataDir().startsWith(ROOT));
  assert.ok(exportDir().startsWith(ROOT));
});

test("a new project is seeded from its kind and saved", async () => {
  const project = await store.createProject({ title: "  Night   Shift ", kind: "music-video" });
  assert.equal(project.title, "Night Shift");
  assert.match(project.id, /^p_[a-f0-9]{10}$/);
  assert.deepEqual(project.nodes.map((n) => n.type).sort(), ["brief", "character", "location", "moodboard", "storyboard", "style", "treatment"]);
  assert.ok(project.edges.length >= 6);
  assert.deepEqual(onDisk(project.id).nodes.map((n) => n.id), project.nodes.map((n) => n.id));
  const row = (await store.listProjects()).find((p) => p.id === project.id);
  assert.equal(row.nodeCount, 7);
  assert.equal((await store.createProject({ kind: "nonsense" })).kind, "blank");
});

test("a project id that is not an id never reaches the disk", async () => {
  for (const id of ["../../etc", "p_../x", "", "p_ZZZZZZZZZZ", "p_0123456789/.."]) {
    assert.throws(() => store.projectDir(id), { code: "project_not_found" }, id);
    await assert.rejects(store.getProject(id), { code: "project_not_found" });
  }
});

test("every change bumps the rev, and a refused change keeps nothing", async () => {
  const project = await store.createProject({ title: "Revs", kind: "blank" });
  const start = project.rev;
  const node = await store.addNode(project.id, { type: "character", title: "Mara", data: { look: "Shaved head" } });
  assert.equal((await store.getProject(project.id)).rev, start + 1);
  assert.equal(node.status, "idea");

  await assert.rejects(store.updateNode(project.id, node.id, { status: "finished", title: "Renamed" }), { code: "status_invalid" });
  const after = await store.getProject(project.id);
  assert.equal(after.rev, start + 1, "a refusal is not a change");
  assert.equal(after.nodes.find((n) => n.id === node.id).title, "Mara");

  await assert.rejects(store.addNode(project.id, { type: "spreadsheet" }), { code: "type_invalid" });
  await assert.rejects(store.updateNode(project.id, "n_0000000000", { title: "x" }), { code: "node_not_found" });
});

test("links are stored once, never to itself, and go when a node goes", async () => {
  const project = await store.createProject({ title: "Links", kind: "blank" });
  const brief = await store.addNode(project.id, { type: "brief", title: "Brief" });
  const treatment = await store.addNode(project.id, { type: "treatment", title: "Treatment", linkFrom: [brief.id] });
  let current = await store.getProject(project.id);
  assert.equal(current.edges.length, 1);
  const again = await store.addEdge(project.id, { from: brief.id, to: treatment.id });
  assert.equal(again.id, current.edges[0].id, "the same link is not drawn twice");
  await assert.rejects(store.addEdge(project.id, { from: brief.id, to: brief.id }), { code: "edge_invalid" });
  await assert.rejects(store.removeEdge(project.id, { from: treatment.id, to: brief.id }), { code: "edge_not_found" });

  await store.removeNode(project.id, treatment.id);
  current = await store.getProject(project.id);
  assert.deepEqual(current.edges, []);
  assert.equal(current.nodes.some((n) => n.id === treatment.id), false);
  assert.equal(current.nodes.some((n) => n.id === brief.id), true);
});

test("shots are added and changed one at a time; a change keeps what it does not name", async () => {
  const project = await store.createProject({ title: "Shots", kind: "music-video" });
  const board = byType(project, "storyboard");
  const mara = byType(project, "character");
  const first = await store.upsertShots(project.id, board.id, [{ title: "One", action: "She walks in", characterIds: [mara.id] }, { title: "Two" }]);
  assert.equal(first.node.data.shots.length, 2);
  const [one, two] = first.shotIds;

  const changed = await store.upsertShots(project.id, board.id, [{ id: one, camera: "Low wide" }]);
  const shot = changed.node.data.shots.find((s) => s.id === one);
  assert.deepEqual([shot.title, shot.action, shot.camera, shot.characterIds], ["One", "She walks in", "Low wide", [mara.id]]);
  assert.deepEqual(changed.node.data.shots.map((s) => s.id), [one, two], "order kept");

  // Deleting the character clears it from the shot.
  await store.removeNode(project.id, mara.id);
  const after = byType(await store.getProject(project.id), "storyboard");
  assert.deepEqual(after.data.shots[0].characterIds, []);

  const removed = await store.removeShots(project.id, board.id, [two]);
  assert.deepEqual(removed.data.shots.map((s) => s.id), [one]);
  await assert.rejects(store.upsertShots(project.id, byType(project, "brief").id, [{}]), { code: "node_wrong_type" });
});

test("tidy lays every card out in its stage column", async () => {
  const project = await store.createProject({ title: "Tidy", kind: "music-video" });
  for (const node of project.nodes) await store.updateNode(project.id, node.id, { x: 5000, y: -400 });
  await store.tidy(project.id);
  const { nodes } = await store.getProject(project.id);
  const spots = new Set(nodes.map((n) => `${n.x},${n.y}`));
  assert.equal(spots.size, nodes.length, "no two cards share a spot");
  assert.ok(nodes.every((n) => n.x >= 0 && n.x <= 3 * 340 && n.y >= 0));
});

// ---------------------------------------------------------------------------
// The image library
// ---------------------------------------------------------------------------

test("only real images get in, whatever the file is called", async () => {
  const project = await store.createProject({ title: "Sniff", kind: "blank" });
  await assert.rejects(assets.addAsset(project.id, new Uint8Array(0), "empty.png"), { code: "empty_file" });
  await assert.rejects(assets.addAsset(project.id, new TextEncoder().encode("<svg onload=alert(1)></svg>"), "logo.png"), { code: "not_an_image" });
  await assert.rejects(assets.addAsset(project.id, new TextEncoder().encode("#!/bin/sh\nrm -rf ~\n"), "photo.jpg"), { code: "not_an_image" });
  assert.deepEqual(assets.sniffImage(png()), { ext: "png", mime: "image/png" });
  assert.deepEqual(assets.sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), { ext: "jpg", mime: "image/jpeg" });
  assert.equal(assets.sniffImage(new Uint8Array(4)), null);
  assert.deepEqual(await assets.listAssets(project.id), []);
});

test("the same file is stored once, under its own hash", async () => {
  const project = await store.createProject({ title: "Dedupe", kind: "blank" });
  const first = await assets.addAsset(project.id, png(10, 20, 30), "../../frame one.png");
  assert.equal(first.duplicate, false);
  assert.match(first.asset.id, /^[a-f0-9]{64}$/);
  assert.equal(first.asset.name.includes("/"), false, "the name is a label, not a path");

  const second = await assets.addAsset(project.id, png(10, 20, 30), "a different name.png");
  assert.equal(second.duplicate, true);
  assert.equal(second.asset.id, first.asset.id);
  assert.equal((await assets.listAssets(project.id)).length, 1);
  assert.deepEqual(readdirSync(path.join(store.projectDir(project.id), "assets")), [`${first.asset.id}.png`]);

  const other = await assets.addAsset(project.id, png(200, 0, 0), "other.png");
  assert.notEqual(other.asset.id, first.asset.id);
  await assert.rejects(assets.findAsset(project.id, "../../project"), { code: "asset_not_found" });
});

test("an image dropped on a pack is fresh, goes stale when the bible moves, and can be kept", async () => {
  const project = await store.createProject({ title: "Fresh", kind: "music-video" });
  const board = byType(project, "storyboard");
  const mara = byType(project, "character");
  await store.updateNode(project.id, mara.id, { data: { look: "Shaved head, scar through the left eyebrow" } });
  const { shotIds } = await store.upsertShots(project.id, board.id, [{ action: "She walks in", characterIds: [mara.id] }]);
  const { asset } = await assets.addAsset(project.id, png(1, 2, 3), "frame.png");
  await store.attachAsset(project.id, { assetId: asset.id, nodeId: board.id, shotId: shotIds[0] });
  await assets.stampRecipe(project.id, asset.id, { nodeId: board.id, shotId: shotIds[0] });

  const state = async () => frameState(compilePack(await store.getProject(project.id), board.id, shotIds[0]), await assets.findAsset(project.id, asset.id));
  assert.equal(await state(), "fresh");
  await store.updateNode(project.id, mara.id, { data: { look: "Shaved head, scar through the left eyebrow, star tattoo" } });
  assert.equal(await state(), "stale");
  await assets.stampRecipe(project.id, asset.id, { nodeId: board.id, shotId: shotIds[0] });
  assert.equal(await state(), "fresh", "keeping it marks it current without a new image");
  const saved = onDisk(project.id, "assets.json")[0].recipe;
  assert.deepEqual([saved.nodeId, saved.shotId, saved.kind], [board.id, shotIds[0], "shot"]);
  assert.match(saved.prompt, /CHARACTER — .*star tattoo/);

  await assert.rejects(store.attachAsset(project.id, { assetId: asset.id, nodeId: byType(project, "brief").id }), { code: "no_slot" });
  await assert.rejects(store.attachAsset(project.id, { assetId: "f".repeat(64), nodeId: board.id, shotId: shotIds[0] }), { code: "asset_not_found" });
});

test("removing an image takes it off every node and keeps the file in the trash", async () => {
  const project = await store.createProject({ title: "Remove", kind: "music-video" });
  const mara = byType(project, "character");
  const mood = byType(project, "moodboard");
  const { asset } = await assets.addAsset(project.id, png(9, 9, 9), "ref.png");
  await store.attachAsset(project.id, { assetId: asset.id, nodeId: mara.id });
  await store.attachAsset(project.id, { assetId: asset.id, nodeId: mood.id });
  await assets.removeAsset(project.id, asset.id);
  const after = await store.getProject(project.id);
  assert.deepEqual(byType(after, "character").data.refAssetIds, []);
  assert.deepEqual(byType(after, "moodboard").data.assetIds, []);
  assert.deepEqual(await assets.listAssets(project.id), []);
  assert.equal(readdirSync(path.join(dataDir(), "trash", "images")).some((name) => name.startsWith(project.id)), true);
});

// ---------------------------------------------------------------------------
// Undo
// ---------------------------------------------------------------------------

test("a snapshot puts the project back exactly, and only the newest can be restored", async () => {
  const project = await store.createProject({ title: "Undo", kind: "music-video" });
  const before = structuredClone(await store.getProject(project.id));
  const first = await store.takeSnapshot(project.id);
  const added = await store.addNode(project.id, { type: "character", title: "Young Nyla" });
  await store.updateNode(project.id, byType(project, "brief").id, { data: { body: "Rewritten by the chat" } });
  await new Promise((resolve) => setTimeout(resolve, 3));
  const second = await store.takeSnapshot(project.id);
  await store.removeNode(project.id, added.id);

  assert.equal(await store.latestSnapshot(project.id), second);
  await assert.rejects(store.restoreSnapshot(project.id, first), { code: "undo_not_latest" });
  await assert.rejects(store.restoreSnapshot(project.id, "1700000000000-1"), { code: "undo_gone" });

  await store.restoreSnapshot(project.id, second);
  assert.ok((await store.getProject(project.id)).nodes.some((n) => n.id === added.id), "the deleted node is back");
  assert.equal(await store.latestSnapshot(project.id), first);

  const restored = await store.restoreSnapshot(project.id, first);
  assert.deepEqual(restored.nodes, before.nodes);
  assert.deepEqual(restored.edges, before.edges);
  assert.ok(restored.rev > before.rev, "undo moves the rev forward, so the page reloads");
  assert.equal(await store.latestSnapshot(project.id), null);
  assert.equal(readdirSync(path.join(store.projectDir(project.id), "undo", "replaced")).length, 2, "what an undo replaced is kept");
});

test("only the last twenty snapshots are kept", async () => {
  const project = await store.createProject({ title: "Many undos", kind: "blank" });
  const brief = await store.addNode(project.id, { type: "brief", title: "Brief" });
  for (let i = 0; i < store.MAX_UNDO + 3; i++) {
    await store.updateNode(project.id, brief.id, { data: { body: `v${i}` } });
    await store.takeSnapshot(project.id);
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  const kept = readdirSync(path.join(store.projectDir(project.id), "undo")).filter((name) => name.endsWith(".json"));
  assert.equal(kept.length, store.MAX_UNDO);
});

test("a project survives a restart: what is on disk is what loads", async () => {
  const project = await store.createProject({ title: "Reload", kind: "music-video" });
  const { asset } = await assets.addAsset(project.id, png(4, 5, 6), "kept.png");
  const thread = await store.createThread(project.id, { title: "First idea\nsecond line" });
  await store.addMessage(project.id, thread.id, { role: "user", text: "First idea" });
  store.resetForTests();
  const loaded = await store.getProject(project.id);
  assert.equal(loaded.title, "Reload");
  assert.equal(loaded.nodes.length, 7);
  assert.deepEqual((await assets.listAssets(project.id)).map((a) => a.id), [asset.id]);
  assert.deepEqual((await store.listThreads(project.id)).map((t) => t.title), ["First idea"]);
  assert.equal((await store.listMessages(project.id, thread.id)).length, 1);
});

test("deleting a project moves it to the trash", async () => {
  const project = await store.createProject({ title: "Gone", kind: "blank" });
  const target = await store.trashProject(project.id);
  assert.ok(existsSync(path.join(target, "project.json")));
  assert.equal((await store.listProjects()).some((p) => p.id === project.id), false);
  await assert.rejects(store.getProject(project.id), { code: "project_not_found" });
});

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

test("an export writes Markdown for words and one self-contained sheet for a board", async () => {
  const project = await store.createProject({ title: "Night Shift: the/video", kind: "music-video" });
  const board = byType(project, "storyboard");
  const mara = byType(project, "character");
  await store.updateNode(project.id, byType(project, "brief").id, { data: { body: "## The idea\n\nA night in the mill." } });
  await store.updateNode(project.id, mara.id, { title: "Mara <script>", data: { look: "Shaved head" } });
  const { shotIds } = await store.upsertShots(project.id, board.id, [{ title: "Arrival", action: "She steps in <b>from the rain</b>", characterIds: [mara.id] }]);
  const { asset } = await assets.addAsset(project.id, png(7, 7, 7), "frame.png");
  await store.attachAsset(project.id, { assetId: asset.id, nodeId: board.id, shotId: shotIds[0] });

  const result = await exportProject(project.id);
  assert.ok(result.dir.startsWith(exportDir()));
  assert.equal(path.basename(result.dir).includes("/"), false);
  assert.ok(result.files.length >= 7);
  assert.ok(result.files.every((file) => file.startsWith(result.dir) && existsSync(file)));

  const brief = readFileSync(result.files.find((f) => /brief/i.test(path.basename(f)) && f.endsWith(".md")), "utf8");
  assert.match(brief, /A night in the mill\./);

  const sheet = readFileSync(result.files.find((f) => f.endsWith(".html") && /storyboard/i.test(path.basename(f))), "utf8");
  assert.match(sheet, /src="data:image\/png;base64,/, "the frame is inlined");
  assert.doesNotMatch(sheet, /<script/i, "no script in the sheet, and none smuggled in through a title");
  assert.doesNotMatch(sheet, /<b>from the rain<\/b>/, "text is escaped");
  assert.match(sheet, /She steps in &lt;b&gt;from the rain&lt;\/b&gt;/);
  assert.doesNotMatch(sheet, /(src|href)="https?:/, "nothing is loaded from the network");

  // Exporting again never overwrites.
  const again = await exportProject(project.id, board.id);
  assert.equal(again.files.length >= 1, true);
  assert.equal(again.files.some((file) => result.files.includes(file)), false);
  await assert.rejects(exportProject(project.id, "n_0000000000"), { code: "node_not_found" });
});

test("a file name made from a title stays a file name", () => {
  assert.equal(safeName("Night Shift: the/video"), safeName("Night Shift: the/video"));
  for (const title of ["../../etc/passwd", "a/b\\c", "..", ".hidden", "con:\u0000", ""]) {
    const name = safeName(title);
    assert.ok(name.length > 0, JSON.stringify(title));
    assert.doesNotMatch(name, /[\/\\:\u0000]/, JSON.stringify(title));
    assert.doesNotMatch(name, /^\./, JSON.stringify(title));
  }
});
