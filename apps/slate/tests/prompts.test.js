// Prompt packs: assembled from the bible, the same every time, and hashed so an
// image knows whether it is still current.

import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { sha256Hex } from "../lib/shared/hash.js";
import { boardStatus, compilePack, frameState, matchAssets, packText, projectPacks, recipeFor } from "../lib/shared/prompts.js";
import { sampleProject } from "./helpers.js";

const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
const by = (project, id) => project.nodes.find((n) => n.id === id);
const assetFrom = (pack, id = HASH_A) => ({ id, name: "frame.png", recipe: recipeFor(pack, "2026-01-01T00:00:00.000Z") });

test("the page's SHA-256 matches node:crypto", () => {
  for (const input of ["", "abc", "Night Shift", "é—✓ 🎬", "x".repeat(55), "x".repeat(56), "x".repeat(64), "x".repeat(1000), JSON.stringify(["a", "", []])]) {
    assert.equal(sha256Hex(input), crypto.createHash("sha256").update(input, "utf8").digest("hex"), JSON.stringify(input.slice(0, 20)));
  }
});

test("a shot's pack is the bible, word for word, in a fixed order", () => {
  const pack = compilePack(sampleProject(), "n_board", "sh_one1");
  assert.equal(
    pack.prompt,
    [
      "STYLE: 35mm film still, teal and amber.",
      "LOCATION — The mill: Gutted textile mill, shafts of late sun.",
      "CHARACTER — Mara: Shaved head, scar through the left eyebrow. Wardrobe: Charcoal bomber.",
      "SHOT: She steps in from the rain.",
      "CAMERA: Wide, low angle.",
      "FORMAT: 16:9 frame."
    ].join("\n")
  );
  assert.equal(pack.negative, "text, watermarks");
  assert.equal(pack.kind, "shot");
  assert.equal(pack.key, "n_board:sh_one1");
  assert.deepEqual(pack.subjects, ["n_mara", "n_mill", "n_style"]);
  assert.deepEqual(pack.missing, []);
  assert.match(packText(pack), /\nAVOID: text, watermarks$/);
});

test("the same project always compiles to the same pack and hash", () => {
  const a = compilePack(sampleProject(), "n_board", "sh_one1");
  const b = compilePack(sampleProject(), "n_board", "sh_one1");
  assert.deepEqual(a, b);
  assert.match(a.hash, /^[a-f0-9]{64}$/);
});

test("changing a character's look changes every pack that shows them, and no other", () => {
  const before = projectPacks(sampleProject());
  const project = sampleProject();
  by(project, "n_mara").data.look = "Shaved head, scar through the left eyebrow, star tattoo";
  const after = projectPacks(project);
  for (const key of ["n_mara", "n_board:sh_one1", "n_board:sh_two2"]) assert.notEqual(after.get(key).hash, before.get(key).hash, key);
  for (const key of ["n_ode", "n_mill", "n_style"]) assert.equal(after.get(key).hash, before.get(key).hash, key);
});

test("writing that is not in the picture does not disturb a pack", () => {
  const before = compilePack(sampleProject(), "n_board", "sh_one1").hash;
  const project = sampleProject();
  by(project, "n_brief").data.body = "A completely different brief.";
  by(project, "n_mara").data.description = "Grew up above the mill.";
  by(project, "n_mara").data.voice = "Dry, few words.";
  by(project, "n_board").data.shots[1].action = "She looks down";
  assert.equal(compilePack(project, "n_board", "sh_one1").hash, before);
});

test("a new reference image or a new style changes the pack", () => {
  const before = compilePack(sampleProject(), "n_board", "sh_one1");
  const withRef = sampleProject();
  by(withRef, "n_mara").data.refAssetIds = [HASH_A];
  const pack = compilePack(withRef, "n_board", "sh_one1");
  assert.deepEqual(pack.refAssetIds, [HASH_A]);
  assert.notEqual(pack.hash, before.hash);

  const restyled = sampleProject();
  restyled.nodes.push({ id: "n_ink", type: "style", title: "Ink", data: { look: "Ink wash", negative: "", description: "", refAssetIds: [] } });
  by(restyled, "n_board").data.styleId = "n_ink";
  assert.match(compilePack(restyled, "n_board", "sh_one1").prompt, /^STYLE: Ink wash\./);
});

test("a bible entry has a sheet pack, and says what is missing", () => {
  const project = sampleProject();
  const sheet = compilePack(project, "n_mara");
  assert.equal(sheet.kind, "character");
  assert.match(sheet.prompt, /^SUBJECT: Character reference sheet of Mara, Lead\.\nLOOK: Shaved head, scar through the left eyebrow\.\nWARDROBE: Charcoal bomber\.\nSTYLE: 35mm film still, teal and amber\.\nFORMAT: /);
  by(project, "n_mara").data.look = "";
  assert.deepEqual(compilePack(project, "n_board", "sh_one1").missing, [{ nodeId: "n_mara", title: "Mara", type: "character" }]);
  assert.equal(compilePack(project, "n_brief"), null, "a brief has no pack");
  assert.equal(compilePack(project, "n_board", "sh_nope"), null);
  assert.equal(compilePack(project, "n_missing"), null);
});

test("an image is fresh until the bible moves, then stale", () => {
  const project = sampleProject();
  const pack = compilePack(project, "n_board", "sh_one1");
  const asset = assetFrom(pack);
  assert.equal(frameState(pack, null), "none");
  assert.equal(frameState(pack, { id: HASH_B, recipe: null }), "imported");
  assert.equal(frameState(pack, asset), "fresh");

  by(project, "n_mill").data.look = "Gutted textile mill at night, sodium light";
  const moved = compilePack(project, "n_board", "sh_one1");
  assert.equal(frameState(moved, asset), "stale");
  // The same image sitting on another shot was not made for it.
  assert.equal(frameState(compilePack(project, "n_board", "sh_two2"), asset), "borrowed");
});

test("the library is searched before anything is made again", () => {
  const project = sampleProject();
  const one = compilePack(project, "n_board", "sh_one1");
  const two = compilePack(project, "n_board", "sh_two2");
  const frame = assetFrom(one);
  const unrelated = { id: HASH_B, name: "ode.png", recipe: recipeFor(compilePack(project, "n_ode")) };
  const library = [frame, unrelated, { id: "c".repeat(64), name: "dropped.png", recipe: null }];

  assert.deepEqual(matchAssets(one, library), { exact: [frame], near: [] });
  // Shot two shows the same cast in the same place and style: a near match, offered before generating.
  assert.deepEqual(matchAssets(two, library), { exact: [], near: [frame] });
  // An older sheet of the same character is a near match for that character's sheet.
  const sheet = compilePack(project, "n_ode");
  by(project, "n_ode").data.look = "Tall, silver braids, gold tooth";
  assert.deepEqual(matchAssets(compilePack(project, "n_ode"), library), { exact: [], near: [unrelated] });
  assert.deepEqual(matchAssets(sheet, library).exact, [unrelated]);
});

test("a storyboard counts its frames by state", () => {
  const project = sampleProject();
  const board = by(project, "n_board");
  const frame = assetFrom(compilePack(project, "n_board", "sh_one1"));
  board.data.shots[0].frameAssetId = frame.id;
  const library = new Map([[frame.id, frame]]);
  assert.deepEqual(boardStatus(project, board, library), { shots: 2, none: 1, fresh: 1, stale: 0, borrowed: 0, imported: 0 });
  by(project, "n_mara").data.wardrobe = "Red raincoat";
  assert.deepEqual(boardStatus(project, board, library), { shots: 2, none: 1, fresh: 0, stale: 1, borrowed: 0, imported: 0 });
});
