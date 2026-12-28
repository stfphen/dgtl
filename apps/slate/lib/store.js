// The store: every project is a folder under <data dir>/projects/<id>.
//
//   project.json   the canvas: nodes, edges, and a rev that bumps on every change
//   assets.json    the image library's index (the files sit in assets/, see lib/assets.js)
//   chats.json     the chats the window shows (the conversation Claude reads is
//                  Claude Code's own session, resumed by id)
//   undo/          the project as it was before each chat turn that changed it
//
// Plain JSON, written atomically and one write at a time per file. Every change
// goes through `mutate`, which works on a copy: a change that fails validation
// leaves the project exactly as it was.

import crypto from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { SlateError } from "./errors.js";
import { dataDir } from "./paths.js";
import {
  LIMITS,
  NODE_TYPES,
  PROJECT_KINDS,
  PROJECT_VERSION,
  STATUSES,
  cleanCover,
  cleanData,
  cleanShot,
  isAssetId,
  isId,
  line,
  nextPosition,
  pruneReferences,
  text
} from "./shared/model.js";
import { tidyPositions } from "./shared/layout.js";
import { seedFor } from "./templates.js";

export const MAX_UNDO = 20;
const PROJECT_ID = /^p_[a-f0-9]{10}$/;

export const newId = (prefix) => `${prefix}_${crypto.randomBytes(5).toString("hex")}`;
const now = () => new Date().toISOString();

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

const indexFile = () => path.join(dataDir(), "projects.json");
export function projectDir(id) {
  // The id becomes a folder name, so it is checked before it ever touches a path.
  if (!PROJECT_ID.test(String(id))) throw new SlateError("project_not_found", "Project not found.", 404);
  return path.join(dataDir(), "projects", id);
}
const projectFile = (id) => path.join(projectDir(id), "project.json");
const assetsFile = (id) => path.join(projectDir(id), "assets.json");
const chatsFile = (id) => path.join(projectDir(id), "chats.json");
const undoDir = (id) => path.join(projectDir(id), "undo");

const queues = new Map();
/** Atomic and serialised per file: write a temp file, then rename over the old one. */
function writeJson(file, value) {
  const snapshot = JSON.stringify(value);
  const next = (queues.get(file) || Promise.resolve())
    .catch(() => {})
    .then(async () => {
      await mkdir(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      await writeFile(tmp, snapshot);
      await rename(tmp, file);
    });
  queues.set(file, next);
  return next;
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return fallback;
  }
}

let index = null;
const open = new Map(); // id -> { project, assets, chats }

/** Tests point the data dir somewhere new and start empty. */
export function resetForTests() {
  index = null;
  open.clear();
  queues.clear();
}

async function loadIndex() {
  if (!index) {
    const parsed = await readJson(indexFile(), []);
    index = Array.isArray(parsed) ? parsed.filter((p) => p && PROJECT_ID.test(String(p.id))) : [];
  }
  return index;
}

async function entryFor(id) {
  const dir = projectDir(id);
  if (open.has(id)) return open.get(id);
  const project = await readJson(path.join(dir, "project.json"), null);
  if (!project || project.id !== id || !Array.isArray(project.nodes)) throw new SlateError("project_not_found", "Project not found.", 404);
  if (!Array.isArray(project.edges)) project.edges = [];
  const assets = await readJson(assetsFile(id), []);
  const chats = await readJson(chatsFile(id), null);
  const entry = {
    project,
    assets: Array.isArray(assets) ? assets : [],
    chats: { threads: Array.isArray(chats?.threads) ? chats.threads : [], messages: Array.isArray(chats?.messages) ? chats.messages : [] }
  };
  open.set(id, entry);
  return entry;
}

function cover(project) {
  for (const node of project.nodes) {
    const d = node.data;
    const found = d.shots?.find((s) => s.frameAssetId)?.frameAssetId || d.assetIds?.[0] || d.refAssetIds?.[0];
    if (found) return found;
  }
  return null;
}

async function touchIndex(project) {
  const list = await loadIndex();
  const row = {
    id: project.id,
    title: project.title,
    kind: project.kind,
    logline: project.logline,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    nodeCount: project.nodes.length,
    coverAssetId: cover(project)
  };
  const at = list.findIndex((p) => p.id === project.id);
  if (at >= 0) list[at] = row;
  else list.push(row);
  await writeJson(indexFile(), list);
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

export async function listProjects() {
  return [...(await loadIndex())].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export async function createProject({ title, kind } = {}) {
  const kindId = PROJECT_KINDS.some((k) => k.id === kind) ? kind : "blank";
  const stamp = now();
  const project = {
    v: PROJECT_VERSION,
    id: `p_${crypto.randomBytes(5).toString("hex")}`,
    title: line(title, LIMITS.title) || "Untitled project",
    kind: kindId,
    logline: "",
    rev: 1,
    createdAt: stamp,
    updatedAt: stamp,
    nodes: [],
    edges: []
  };
  const seed = seedFor(kindId);
  const ids = new Map();
  for (const spec of seed.nodes) {
    const node = buildNode(project, spec);
    ids.set(spec.key, node.id);
    project.nodes.push(node);
  }
  for (const [from, to] of seed.edges) project.edges.push({ id: newId("e"), from: ids.get(from), to: ids.get(to) });
  open.set(project.id, { project, assets: [], chats: { threads: [], messages: [] } });
  await writeJson(projectFile(project.id), project);
  await touchIndex(project);
  return project;
}

export async function getProject(id) {
  return (await entryFor(id)).project;
}

export async function updateProject(id, patch = {}) {
  return mutate(id, (project) => {
    if (patch.title !== undefined) {
      const title = line(patch.title, LIMITS.title);
      if (!title) throw new SlateError("title_required", "Give the project a name.");
      project.title = title;
    }
    if (patch.logline !== undefined) project.logline = text(patch.logline, LIMITS.logline).trim();
    return project;
  });
}

/** Deleting moves the folder to <data dir>/trash: nothing is destroyed from the app. */
export async function trashProject(id) {
  const dir = projectDir(id);
  await entryFor(id);
  await Promise.all([queues.get(projectFile(id)), queues.get(assetsFile(id)), queues.get(chatsFile(id))].map((p) => p?.catch(() => {})));
  const trash = path.join(dataDir(), "trash");
  await mkdir(trash, { recursive: true });
  const target = path.join(trash, `${id}-${Date.now()}`);
  await rename(dir, target);
  open.delete(id);
  const list = await loadIndex();
  index = list.filter((p) => p.id !== id);
  await writeJson(indexFile(), index);
  return target;
}

/**
 * Run a change against a copy of the project, tidy dangling references, bump
 * the rev and save. `change` may throw a SlateError to refuse; nothing is kept.
 */
async function mutate(id, change) {
  const entry = await entryFor(id);
  const draft = structuredClone(entry.project);
  const result = change(draft, entry);
  pruneReferences(draft, new Set(entry.assets.map((a) => a.id)));
  draft.rev = entry.project.rev + 1;
  draft.updatedAt = now();
  entry.project = draft;
  await writeJson(projectFile(id), draft);
  await touchIndex(draft);
  return result;
}

// ---------------------------------------------------------------------------
// Nodes and edges
// ---------------------------------------------------------------------------

const number = (value, fallback) => (Number.isFinite(Number(value)) ? Math.round(Math.min(100_000, Math.max(-100_000, Number(value)))) : fallback);

function buildNode(project, input) {
  const type = String(input?.type || "");
  if (!NODE_TYPES[type]) throw new SlateError("type_invalid", `There is no "${type}" node. Types: ${Object.keys(NODE_TYPES).join(", ")}.`);
  const spot = nextPosition(project, type);
  const stamp = now();
  return {
    id: newId("n"),
    type,
    title: line(input.title, LIMITS.title) || NODE_TYPES[type].label,
    status: STATUSES.includes(input.status) ? input.status : "idea",
    x: number(input.x, spot.x),
    y: number(input.y, spot.y),
    ...(typeof input.group === "string" ? { group: line(input.group, LIMITS.group) } : {}),
    data: cleanData(type, input.data, null, newId),
    createdAt: stamp,
    updatedAt: stamp
  };
}

function find(project, nodeId, type) {
  const node = project.nodes.find((n) => n.id === nodeId);
  if (!node) throw new SlateError("node_not_found", "That node is not on the canvas any more.", 404);
  if (type && node.type !== type) throw new SlateError("node_wrong_type", `"${node.title}" is a ${node.type}, not a ${type}.`);
  return node;
}

function link(project, from, to) {
  if (from === to) throw new SlateError("edge_invalid", "A node can't feed itself.");
  find(project, from);
  find(project, to);
  const existing = project.edges.find((e) => e.from === from && e.to === to);
  if (existing) return existing;
  if (project.edges.length >= LIMITS.edges) throw new SlateError("too_many_edges", "This canvas has too many connections.");
  const edge = { id: newId("e"), from, to };
  project.edges.push(edge);
  return edge;
}

export async function addNode(id, input = {}) {
  return mutate(id, (project) => {
    if (project.nodes.length >= LIMITS.nodes) throw new SlateError("too_many_nodes", `A project holds up to ${LIMITS.nodes} nodes.`);
    const node = buildNode(project, input);
    project.nodes.push(node);
    for (const from of Array.isArray(input.linkFrom) ? input.linkFrom.filter(isId).slice(0, 20) : []) link(project, from, node.id);
    return node;
  });
}

export async function updateNode(id, nodeId, patch = {}) {
  return mutate(id, (project) => {
    const node = find(project, nodeId);
    if (patch.title !== undefined) node.title = line(patch.title, LIMITS.title) || NODE_TYPES[node.type].label;
    if (patch.status !== undefined) {
      if (!STATUSES.includes(patch.status)) throw new SlateError("status_invalid", `Status is one of: ${STATUSES.join(", ")}.`);
      node.status = patch.status;
    }
    if (patch.x !== undefined) node.x = number(patch.x, node.x);
    if (patch.y !== undefined) node.y = number(patch.y, node.y);
    // The board sorts itself: `group` names this card's group ("" keeps it out of any, null goes back to working it out).
    if (patch.group === null) delete node.group;
    else if (patch.group !== undefined) node.group = line(patch.group, LIMITS.group);
    if (patch.cover !== undefined) {
      const cover = cleanCover(patch.cover);
      if (cover) node.cover = cover;
      else delete node.cover;
    }
    if (patch.data !== undefined) node.data = cleanData(node.type, patch.data, node.data, newId);
    // Moving a card is not an edit to what it says.
    if (patch.title !== undefined || patch.status !== undefined || patch.data !== undefined) node.updatedAt = now();
    return node;
  });
}

export async function removeNode(id, nodeId) {
  return mutate(id, (project) => {
    const node = find(project, nodeId);
    project.nodes = project.nodes.filter((n) => n.id !== nodeId);
    return node; // pruneReferences drops its edges and every mention of it
  });
}

export async function addEdge(id, { from, to } = {}) {
  return mutate(id, (project) => link(project, String(from || ""), String(to || "")));
}

export async function removeEdge(id, { edgeId, from, to } = {}) {
  return mutate(id, (project) => {
    const edge = project.edges.find((e) => (edgeId ? e.id === edgeId : e.from === from && e.to === to));
    if (!edge) throw new SlateError("edge_not_found", "Those two nodes are not connected.", 404);
    project.edges = project.edges.filter((e) => e !== edge);
    return edge;
  });
}

/**
 * Group cards and put them in order on the board. Each set is { ids, group? }:
 * the cards take that order, and that group when one is named. Cards left out keep
 * what they have. Nothing here is a position: the board works those out.
 */
export async function arrange(id, sets) {
  return mutate(id, (project) => {
    const list = (Array.isArray(sets) ? sets : []).slice(0, 100);
    if (!list.some((set) => Array.isArray(set?.ids) && set.ids.length)) throw new SlateError("arrange_empty", "Say which cards to arrange.");
    for (const set of list) {
      const nodes = [...new Set(Array.isArray(set?.ids) ? set.ids : [])].map((nodeId) => find(project, nodeId));
      nodes.forEach((node, i) => {
        node.order = i;
        if (typeof set.group === "string") node.group = line(set.group, LIMITS.group);
      });
    }
    return project;
  });
}

/** Freeform: put every card back on the grid, in its stage's columns, groups together. */
export async function tidy(id) {
  return mutate(id, (project) => {
    const spots = tidyPositions(project);
    for (const node of project.nodes) Object.assign(node, spots.get(node.id));
    return project;
  });
}

// ---------------------------------------------------------------------------
// Scenes and shots (the chat edits these one at a time instead of resending a whole node)
// ---------------------------------------------------------------------------

export async function setScenes(id, scriptId, scenes, mode = "replace") {
  return mutate(id, (project) => {
    const node = find(project, scriptId, "script");
    const incoming = Array.isArray(scenes) ? scenes : [];
    node.data = cleanData("script", { scenes: mode === "append" ? [...node.data.scenes, ...incoming] : incoming }, node.data, newId);
    node.updatedAt = now();
    return node;
  });
}

export async function upsertShots(id, boardId, shots, mode = "append") {
  return mutate(id, (project) => {
    const node = find(project, boardId, "storyboard");
    const incoming = Array.isArray(shots) ? shots : [];
    const before = new Map(node.data.shots.map((s) => [s.id, s]));
    const merged = incoming.map((s) => cleanShot(s, newId, before.get(s?.id) || {}));
    const touched = new Set(merged.map((s) => s.id));
    const next = mode === "replace" ? merged : [...node.data.shots.map((s) => (touched.has(s.id) ? merged.find((m) => m.id === s.id) : s)), ...merged.filter((s) => !before.has(s.id))];
    if (next.length > LIMITS.shots) throw new SlateError("too_many_shots", `A storyboard holds up to ${LIMITS.shots} shots.`);
    node.data = { ...node.data, shots: next };
    node.updatedAt = now();
    return { node, shotIds: merged.map((s) => s.id) };
  });
}

export async function removeShots(id, boardId, shotIds) {
  return mutate(id, (project) => {
    const node = find(project, boardId, "storyboard");
    const drop = new Set(Array.isArray(shotIds) ? shotIds : []);
    node.data = { ...node.data, shots: node.data.shots.filter((s) => !drop.has(s.id)) };
    node.updatedAt = now();
    return node;
  });
}

// ---------------------------------------------------------------------------
// Images in slots (the files and the index are lib/assets.js's)
// ---------------------------------------------------------------------------

/** The library index, and a way to save it. lib/assets.js owns what goes in it. */
export async function libraryOf(id) {
  return (await entryFor(id)).assets;
}
export async function saveLibrary(id) {
  const entry = await entryFor(id);
  await writeJson(assetsFile(id), entry.assets);
}

/** Put an image from the library where a node shows it: a reference, a board tile or a shot's frame. */
export async function attachAsset(id, { assetId, nodeId, shotId } = {}) {
  return mutate(id, (project, entry) => {
    if (!isAssetId(assetId) || !entry.assets.some((a) => a.id === assetId)) throw new SlateError("asset_not_found", "That image is not in this project's library.", 404);
    const node = find(project, nodeId);
    const d = node.data;
    if (node.type === "storyboard") {
      const shot = d.shots.find((s) => s.id === shotId);
      if (!shot) throw new SlateError("shot_not_found", "That shot is not on the board any more.", 404);
      shot.frameAssetId = assetId;
    } else if (NODE_TYPES[node.type].bible) {
      if (d.refAssetIds.length >= LIMITS.refs && !d.refAssetIds.includes(assetId)) throw new SlateError("too_many_refs", `An entry holds up to ${LIMITS.refs} reference images.`);
      d.refAssetIds = [...new Set([...d.refAssetIds, assetId])];
    } else if (node.type === "moodboard") {
      d.assetIds = [...new Set([...d.assetIds, assetId])].slice(0, LIMITS.board);
    } else {
      throw new SlateError("no_slot", `A ${node.type} doesn't hold images.`);
    }
    node.updatedAt = now();
    return node;
  });
}

export async function detachAsset(id, { assetId, nodeId, shotId } = {}) {
  return mutate(id, (project) => {
    const node = find(project, nodeId);
    const d = node.data;
    if (node.type === "storyboard") {
      const shot = d.shots.find((s) => s.id === shotId);
      if (shot && shot.frameAssetId === assetId) shot.frameAssetId = null;
    } else if (d.refAssetIds) d.refAssetIds = d.refAssetIds.filter((a) => a !== assetId);
    else if (d.assetIds) d.assetIds = d.assetIds.filter((a) => a !== assetId);
    node.updatedAt = now();
    return node;
  });
}

/** After the library changes: drop frames and references that point at images no longer there. */
export async function pruneAfterLibraryChange(id) {
  return mutate(id, (project) => project);
}

// ---------------------------------------------------------------------------
// Undo: the project as it was before a chat turn changed it
// ---------------------------------------------------------------------------

async function undoIds(id) {
  try {
    return (await readdir(undoDir(id)))
      .filter((name) => /^\d{13}-\d+\.json$/.test(name))
      .map((name) => name.slice(0, -5))
      .sort();
  } catch {
    return [];
  }
}

/** Save the project as it is now. Returns the id to hand back to `restoreSnapshot`. */
export async function takeSnapshot(id) {
  const { project } = await entryFor(id);
  const undoId = `${Date.now()}-${project.rev}`;
  await writeJson(path.join(undoDir(id), `${undoId}.json`), project);
  const ids = await undoIds(id);
  await Promise.all(ids.slice(0, Math.max(0, ids.length - MAX_UNDO)).map((old) => rm(path.join(undoDir(id), `${old}.json`), { force: true })));
  return undoId;
}

export async function latestSnapshot(id) {
  const ids = await undoIds(id);
  return ids[ids.length - 1] || null;
}

/**
 * Put the project back to a snapshot. Only the newest can be restored: undoing
 * an older turn would silently discard the turns after it. What is replaced is
 * kept in undo/replaced/, so even an undo can be recovered by hand.
 */
export async function restoreSnapshot(id, undoId) {
  const ids = await undoIds(id);
  if (!ids.includes(String(undoId))) throw new SlateError("undo_gone", "That change can't be undone any more.", 409);
  if (ids[ids.length - 1] !== undoId) throw new SlateError("undo_not_latest", "Only the latest change can be undone.", 409);
  const file = path.join(undoDir(id), `${undoId}.json`);
  const saved = await readJson(file, null);
  if (!saved || saved.id !== id || !Array.isArray(saved.nodes)) throw new SlateError("undo_gone", "That change can't be undone any more.", 409);
  const entry = await entryFor(id);
  await writeJson(path.join(undoDir(id), "replaced", `${Date.now()}-${entry.project.rev}.json`), entry.project);
  const project = await mutate(id, (draft) => {
    for (const key of Object.keys(draft)) if (!["id", "rev", "createdAt"].includes(key)) delete draft[key];
    Object.assign(draft, { ...saved, id: draft.id, createdAt: draft.createdAt });
    return draft;
  });
  await rm(file, { force: true });
  return project;
}

// ---------------------------------------------------------------------------
// Chats (what the window shows)
// ---------------------------------------------------------------------------

/** A chat's title: the first line of its first message, trimmed to fit the list. */
export function chatTitle(value) {
  const first = String(value || "").split("\n").map((l) => l.trim()).find(Boolean) || "";
  return first.length > 60 ? `${first.slice(0, 59)}…` : first || "New chat";
}

const saveChats = async (id) => writeJson(chatsFile(id), (await entryFor(id)).chats);

export async function listThreads(id) {
  const { chats } = await entryFor(id);
  return [...chats.threads].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export async function getThread(id, threadId) {
  const { chats } = await entryFor(id);
  return chats.threads.find((t) => t.id === threadId) || null;
}

export async function listMessages(id, threadId) {
  const { chats } = await entryFor(id);
  return chats.messages.filter((m) => m.threadId === threadId);
}

export async function createThread(id, { title, model = null } = {}) {
  const { chats } = await entryFor(id);
  const stamp = now();
  const thread = { id: newId("chat"), title: chatTitle(title), sessionId: null, model, createdAt: stamp, updatedAt: stamp };
  chats.threads.push(thread);
  await saveChats(id);
  return thread;
}

/** The Claude Code session a chat resumes (null clears it) and the model it last used. */
export async function setThreadSession(id, threadId, { sessionId, model } = {}) {
  const thread = await getThread(id, threadId);
  if (!thread) throw new SlateError("chat_not_found", "Chat not found.", 404);
  thread.sessionId = sessionId || null;
  if (model) thread.model = model;
  thread.updatedAt = now();
  await saveChats(id);
  return thread;
}

export async function addMessage(id, threadId, fields = {}) {
  const { chats } = await entryFor(id);
  const thread = chats.threads.find((t) => t.id === threadId);
  if (!thread) throw new SlateError("chat_not_found", "Chat not found.", 404);
  const message = {
    id: newId("m"),
    threadId,
    role: fields.role === "user" ? "user" : "assistant",
    text: String(fields.text || ""),
    status: ["done", "stopped", "error"].includes(fields.status) ? fields.status : "done",
    error: fields.error || null,
    tools: Array.isArray(fields.tools) ? fields.tools : [],
    // What the turn changed on the canvas, and the snapshot that undoes it.
    changes: Array.isArray(fields.changes) ? fields.changes : [],
    undoId: fields.undoId || null,
    // The project's rev when the turn ended: if it has moved on, undoing also discards later edits.
    revAfter: fields.revAfter ?? null,
    undone: false,
    model: fields.model || null,
    durationMs: fields.durationMs ?? null,
    createdAt: now()
  };
  chats.messages.push(message);
  thread.updatedAt = message.createdAt;
  await saveChats(id);
  return message;
}

export async function markUndone(id, undoId) {
  const { chats } = await entryFor(id);
  const message = chats.messages.find((m) => m.undoId === undoId);
  if (!message) return null;
  message.undone = true;
  await saveChats(id);
  return message;
}

export async function deleteThread(id, threadId) {
  const { chats } = await entryFor(id);
  const before = chats.threads.length;
  chats.threads = chats.threads.filter((t) => t.id !== threadId);
  chats.messages = chats.messages.filter((m) => m.threadId !== threadId);
  await saveChats(id);
  return chats.threads.length !== before;
}
