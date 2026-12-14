// Prompt packs: the text and reference images to hand an image generator for a
// character sheet, a location, a style frame or a storyboard shot.
//
// Nothing here is typed twice. A character's `look` is written once, on the
// character; every pack that shows them is assembled from it. So a pack is a
// pure function of the project, and its hash says whether a picture made from
// it is still current:
//   fresh     the image's recipe hash equals the pack's hash today
//   stale     it was made for this slot, and the bible has changed since
//   borrowed  it was made for another slot and reused here
//   imported  it was dropped in by hand, with no recipe
// The same hash finds pictures already in the library before a new one is made.
// Pure: the page shows packs live as you type, the server stamps recipes with them.

import { sha256Hex } from "./hash.js";
import { styleFor } from "./model.js";

const squash = (value) => String(value || "").replace(/\s+/g, " ").trim();
const sentence = (value) => {
  const text = squash(value);
  return text && !/[.!?…]$/.test(text) ? `${text}.` : text;
};

const SHEET_FORMAT = {
  character: "Full body on a plain background: front, three-quarter and profile views. The same face, proportions and outfit in every view.",
  location: "A wide establishing view with no people: the set as it should look in every scene.",
  style: "One representative frame that shows the palette, the light and the texture."
};

function finish(pack) {
  const lines = pack.lines.filter((l) => l.text);
  const prompt = lines.map((l) => `${l.label}: ${l.text}`).join("\n");
  const refAssetIds = [...new Set(pack.refAssetIds)];
  const subjects = [...new Set(pack.subjects)].sort();
  return {
    ...pack,
    key: pack.shotId ? `${pack.nodeId}:${pack.shotId}` : pack.nodeId,
    lines,
    prompt,
    refAssetIds,
    subjects,
    hash: sha256Hex(JSON.stringify([prompt, pack.negative, [...refAssetIds].sort()]))
  };
}

function bibleLine(node, missing) {
  const d = node.data;
  if (!squash(d.look)) missing.push({ nodeId: node.id, title: node.title, type: node.type });
  if (node.type === "character") {
    const look = [sentence(d.look), squash(d.wardrobe) ? `Wardrobe: ${sentence(d.wardrobe)}` : ""].filter(Boolean).join(" ");
    return { label: `CHARACTER — ${node.title}`, text: look, nodeId: node.id };
  }
  if (node.type === "location") return { label: `LOCATION — ${node.title}`, text: sentence(d.look), nodeId: node.id };
  return { label: "STYLE", text: sentence(d.look), nodeId: node.id };
}

function sheetPack(project, node) {
  const missing = [];
  const style = node.type === "style" ? null : styleFor(project, null);
  const d = node.data;
  const subject =
    node.type === "character"
      ? `Character reference sheet of ${node.title}${squash(d.role) ? `, ${squash(d.role)}` : ""}.`
      : node.type === "location"
        ? `${node.title}.`
        : `Style frame for ${project.title}.`;
  if (!squash(d.look)) missing.push({ nodeId: node.id, title: node.title, type: node.type });
  const lines = [
    { label: "SUBJECT", text: subject, nodeId: node.id },
    { label: "LOOK", text: sentence(d.look), nodeId: node.id },
    ...(node.type === "character" ? [{ label: "WARDROBE", text: sentence(d.wardrobe), nodeId: node.id }] : []),
    ...(style ? [bibleLine(style, missing)] : []),
    { label: "FORMAT", text: SHEET_FORMAT[node.type] }
  ];
  return finish({
    kind: node.type,
    nodeId: node.id,
    shotId: null,
    title: `${node.title} · ${node.type === "character" ? "character sheet" : node.type === "location" ? "establishing view" : "style frame"}`,
    lines,
    negative: squash(style?.data.negative ?? d.negative),
    refAssetIds: style ? style.data.refAssetIds : [],
    subjects: [node.id, ...(style ? [style.id] : [])],
    missing
  });
}

function shotPack(project, board, shot) {
  const missing = [];
  const byId = new Map(project.nodes.map((n) => [n.id, n]));
  const style = styleFor(project, board);
  const location = shot.locationId ? byId.get(shot.locationId) : null;
  const characters = shot.characterIds.map((id) => byId.get(id)).filter(Boolean);
  const index = board.data.shots.findIndex((s) => s.id === shot.id);
  const lines = [
    ...(style ? [bibleLine(style, missing)] : []),
    ...(location ? [bibleLine(location, missing)] : []),
    ...characters.map((c) => bibleLine(c, missing)),
    { label: "SHOT", text: sentence(shot.action || shot.title), nodeId: board.id },
    { label: "CAMERA", text: sentence(shot.camera), nodeId: board.id },
    { label: "FORMAT", text: `${board.data.aspect} frame.` }
  ];
  const bible = [style, location, ...characters].filter(Boolean);
  return finish({
    kind: "shot",
    nodeId: board.id,
    shotId: shot.id,
    title: `Shot ${index + 1}${shot.title ? ` · ${shot.title}` : ""}`,
    lines,
    negative: squash(style?.data.negative),
    refAssetIds: bible.flatMap((n) => n.data.refAssetIds),
    subjects: bible.map((n) => n.id),
    missing
  });
}

/** The pack for a bible entry (no shotId) or for one shot of a storyboard. Null if there is none. */
export function compilePack(project, nodeId, shotId) {
  const node = project.nodes.find((n) => n.id === nodeId);
  if (!node) return null;
  if (node.type === "storyboard") {
    const shot = node.data.shots.find((s) => s.id === shotId);
    return shot ? shotPack(project, node, shot) : null;
  }
  if (["character", "location", "style"].includes(node.type)) return sheetPack(project, node);
  return null;
}

/** Every pack in the project, keyed "nodeId" or "nodeId:shotId". */
export function projectPacks(project) {
  const packs = new Map();
  for (const node of project.nodes) {
    if (node.type === "storyboard") {
      for (const shot of node.data.shots) packs.set(`${node.id}:${shot.id}`, shotPack(project, node, shot));
    } else if (["character", "location", "style"].includes(node.type)) {
      packs.set(node.id, sheetPack(project, node));
    }
  }
  return packs;
}

/** A pack as text to paste into a generator: the prompt, then what to keep out. */
export const packText = (pack) => [pack.prompt, pack.negative ? `AVOID: ${pack.negative}` : ""].filter(Boolean).join("\n");

/** What a pack stamps on the image made from it. */
export function recipeFor(pack, at = new Date().toISOString()) {
  return { hash: pack.hash, kind: pack.kind, nodeId: pack.nodeId, shotId: pack.shotId, subjects: pack.subjects, prompt: pack.prompt, negative: pack.negative, at };
}

/** fresh | stale | borrowed | imported | none: how an image stands against the pack of the slot it sits in. */
export function frameState(pack, asset) {
  if (!asset) return "none";
  const recipe = asset.recipe;
  if (!recipe) return "imported";
  if (pack && recipe.hash === pack.hash) return "fresh";
  if (pack && recipe.nodeId === pack.nodeId && (recipe.shotId || null) === (pack.shotId || null)) return "stale";
  return "borrowed";
}

const sameSet = (a, b) => a.length === b.length && a.every((value) => b.includes(value));

/**
 * Pictures already in the library that fit this pack: `exact` were made from
 * the identical prompt and references, `near` show the same subjects (the same
 * characters in the same place and style, or the same bible entry).
 */
export function matchAssets(pack, assets) {
  const exact = [];
  const near = [];
  for (const asset of assets) {
    const recipe = asset.recipe;
    if (!recipe) continue;
    if (recipe.hash === pack.hash) exact.push(asset);
    else if (pack.kind === "shot" ? recipe.kind === "shot" && sameSet(recipe.subjects || [], pack.subjects) && pack.subjects.length > 0 : recipe.nodeId === pack.nodeId && !recipe.shotId) near.push(asset);
  }
  return { exact, near };
}

/** Counts for a storyboard's card and header. */
export function boardStatus(project, board, assetsById) {
  const counts = { shots: board.data.shots.length, none: 0, fresh: 0, stale: 0, borrowed: 0, imported: 0 };
  for (const shot of board.data.shots) counts[frameState(shotPack(project, board, shot), shot.frameAssetId ? assetsById.get(shot.frameAssetId) : null)] += 1;
  return counts;
}
