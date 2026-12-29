// Slate — the API. Everything here sits behind server.mjs's guard (Host, Origin
// and the per-launch session cookie).
//
//   GET    /api/state                              version, kinds, node types, projects
//   POST   /api/projects                           { title, kind }
//   GET    /api/projects/:id                       the project, its library, the latest undo
//   PATCH  /api/projects/:id                       { title, logline }
//   DELETE /api/projects/:id                       moves it to the trash folder
//   POST   /api/projects/:id/nodes                 PATCH | DELETE …/nodes/:nodeId
//   POST   /api/projects/:id/edges                 DELETE …/edges/:edgeId
//   POST   /api/projects/:id/arrange               { sets: [{ ids, group? }] } order and group on the board
//   POST   /api/projects/:id/tidy                  the freeform view, back into stage columns
//   POST   /api/projects/:id/assets[?node=&shot=&recipe=1]   an image's bytes (x-filename)
//   GET    /api/projects/:id/assets/:assetId/file
//   PATCH  | DELETE /api/projects/:id/assets/:assetId
//   POST   /api/projects/:id/attach | detach       { assetId, nodeId, shotId?, recipe? }
//   GET    /api/projects/:id/pack?node=&shot=      a prompt pack
//   POST   /api/projects/:id/export                { nodeId? }
//   POST   /api/projects/:id/undo                  { undoId }
//   POST   /api/exports                            opens the exports folder
//   GET    /api/universe                           is DGTL Studio on this Mac, and is it running
//   POST   /api/universe/start                     starts it
//   *      /api/universe/…                         passed to it (lib/universe.js lists what may)
//   GET    /api/clipvault                          is ClipVault on this Mac, and is it open
//   GET    /api/clipvault/search?q=&page=          a page of its photos, by id (lib/clipvault.js, read-only)
//   GET    /api/clipvault/thumb/:photoId           the preview ClipVault made of one
//   POST   /api/projects/:id/assets/clipvault      { photoId } copies that photo into the library
//   chat: see the Chat section below

import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import * as assets from "../lib/assets.js";
import { clipvaultStatus, clipvaultThumbnail, readClipvaultPhoto, searchClipvault } from "../lib/clipvault.js";
import { CHAT_MAX_PROMPT, chatStatus, chatSystemPrompt, loadSdk, runChatTurn } from "../lib/chat.js";
import { TOOL_SERVER, allowedToolNames, buildToolServer } from "../lib/chatTools.js";
import { SlateError } from "../lib/errors.js";
import { exportProject } from "../lib/export.js";
import { activeProvider } from "../lib/generate.js";
import { APP_ROOT, exportDir } from "../lib/paths.js";
import { ASPECTS, LIMITS, NODE_TYPES, PROJECT_KINDS, STAGES, STATUSES } from "../lib/shared/model.js";
import { compilePack } from "../lib/shared/prompts.js";
import * as store from "../lib/store.js";
import { relay, startStudio, studioHome, studioStatus } from "../lib/universe.js";
import { json, openFolder, readBytes, readJson, reveal } from "./http.mjs";

const VERSION = JSON.parse(await readFile(path.join(APP_ROOT, "package.json"), "utf8")).version;

async function state() {
  return {
    version: VERSION,
    projects: await store.listProjects(),
    kinds: PROJECT_KINDS,
    stages: STAGES,
    nodeTypes: NODE_TYPES,
    statuses: STATUSES,
    aspects: ASPECTS,
    limits: { ...LIMITS, imageBytes: assets.MAX_IMAGE_BYTES },
    exportDir: exportDir(),
    universe: Boolean(studioHome()),
    generator: { id: activeProvider().id, available: activeProvider().available }
  };
}

/** What the page needs to draw a project. */
async function projectPayload(id) {
  return { project: await store.getProject(id), assets: await assets.listAssets(id), undoId: await store.latestSnapshot(id) };
}

const rev = async (id) => (await store.getProject(id)).rev;

export async function api(req, res, url) {
  let parts;
  try {
    parts = url.pathname.split("/").filter(Boolean).slice(1).map(decodeURIComponent);
  } catch {
    throw new SlateError("bad_path", "Not found.", 404);
  }
  const [resource, id, sub, subId, action] = parts;
  const method = req.method;

  if (resource === "state" && !id && method === "GET") return json(res, 200, await state());
  if (resource === "exports" && !id && method === "POST") return json(res, 200, { ok: await openFolder(exportDir()), path: exportDir() });
  if (resource === "chat" && id === "status" && method === "GET") {
    const status = await chatStatus({ refresh: url.searchParams.get("refresh") === "1", ...(testHooks.sdk ? { sdk: testHooks.sdk } : {}) });
    return json(res, 200, { ...status, busy: Boolean(activeChat) });
  }
  if (resource === "chat" && id === "stop" && method === "POST") return json(res, 200, { stopped: stopActiveChat() });

  if (resource === "universe") {
    if (!id && method === "GET") return json(res, 200, await studioStatus());
    if (id === "start" && !sub && method === "POST") return json(res, 200, await startStudio());
    if (id) return relay(res, method, parts.slice(1).join("/"), { body: method === "GET" || method === "DELETE" ? undefined : await readJson(req), range: req.headers.range });
  }

  // ClipVault, the owner's footage library: reads only, and only by id. A photo comes in through
  // POST /api/projects/:id/assets/clipvault below.
  if (resource === "clipvault" && method === "GET") {
    if (!id) return json(res, 200, await clipvaultStatus());
    if (id === "search" && !sub) return json(res, 200, await searchClipvault({ q: url.searchParams.get("q"), page: url.searchParams.get("page") }));
    if (id === "thumb" && sub && !subId) {
      const thumb = await clipvaultThumbnail(sub);
      res.writeHead(200, { "content-type": thumb.mime, "content-length": thumb.buffer.length, "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff" });
      return res.end(thumb.buffer);
    }
  }

  if (resource !== "projects") return json(res, 404, { error: "Not found.", code: "not_found" });

  if (!id) {
    if (method === "GET") return json(res, 200, { projects: await store.listProjects() });
    if (method === "POST") {
      const project = await store.createProject(await readJson(req));
      return json(res, 201, await projectPayload(project.id));
    }
    return json(res, 405, { error: "Method not allowed.", code: "method_not_allowed" });
  }

  if (!sub) {
    if (method === "GET") return json(res, 200, await projectPayload(id));
    if (method === "PATCH") return json(res, 200, { project: await store.updateProject(id, await readJson(req)) });
    if (method === "DELETE") {
      if (activeChat?.projectId === id) throw new SlateError("chat_busy", "Claude is still working in this project. Stop it first.", 409);
      await store.trashProject(id);
      return json(res, 200, { deleted: true });
    }
  }

  if (sub === "nodes") {
    if (!subId && method === "POST") return json(res, 201, { node: await store.addNode(id, await readJson(req)), rev: await rev(id) });
    if (subId && method === "PATCH") return json(res, 200, { node: await store.updateNode(id, subId, await readJson(req)), rev: await rev(id) });
    if (subId && method === "DELETE") {
      await store.removeNode(id, subId);
      return json(res, 200, await projectPayload(id)); // its links and every mention of it went too
    }
  }

  if (sub === "edges") {
    if (!subId && method === "POST") return json(res, 201, { edge: await store.addEdge(id, await readJson(req)), rev: await rev(id) });
    if (subId && method === "DELETE") {
      await store.removeEdge(id, { edgeId: subId });
      return json(res, 200, { deleted: true, rev: await rev(id) });
    }
  }

  if (sub === "arrange" && method === "POST") {
    await store.arrange(id, (await readJson(req)).sets);
    return json(res, 200, await projectPayload(id));
  }

  if (sub === "tidy" && method === "POST") {
    await store.tidy(id);
    return json(res, 200, await projectPayload(id));
  }

  if (sub === "assets") {
    if (!subId && method === "POST") return upload(req, res, url, id);
    if (subId === "clipvault" && !action && method === "POST") return fromClipvault(req, res, id);
    if (subId && action === "file" && (method === "GET" || method === "HEAD")) {
      const { asset, file, size } = await assets.assetFile(id, subId);
      // Named by content hash, so it can be cached for good. nosniff: the type is ours, from the magic bytes.
      res.writeHead(200, { "content-type": asset.mime, "content-length": size, "cache-control": "private, max-age=31536000, immutable", "x-content-type-options": "nosniff" });
      if (method === "HEAD") return res.end();
      return createReadStream(file).pipe(res);
    }
    if (subId && !action && method === "PATCH") return json(res, 200, { asset: await assets.updateAsset(id, subId, await readJson(req)) });
    if (subId && !action && method === "DELETE") {
      await assets.removeAsset(id, subId);
      return json(res, 200, await projectPayload(id));
    }
    if (subId && action === "reveal" && method === "POST") {
      const { file } = await assets.assetFile(id, subId);
      return json(res, 200, { ok: await reveal(file) });
    }
  }

  if (sub === "attach" && method === "POST") {
    const body = await readJson(req);
    const node = await store.attachAsset(id, body);
    const asset = body.recipe ? await assets.stampRecipe(id, body.assetId, body) : await assets.findAsset(id, body.assetId);
    return json(res, 200, { node, asset, rev: await rev(id) });
  }
  if (sub === "detach" && method === "POST") return json(res, 200, { node: await store.detachAsset(id, await readJson(req)), rev: await rev(id) });

  if (sub === "pack" && method === "GET") {
    const pack = compilePack(await store.getProject(id), url.searchParams.get("node") || "", url.searchParams.get("shot") || undefined);
    if (!pack) throw new SlateError("no_pack", "There is no prompt pack for that.", 404);
    return json(res, 200, { pack });
  }

  if (sub === "export" && method === "POST") {
    const body = await readJson(req);
    const result = await exportProject(id, body.nodeId || undefined);
    await reveal(result.files[0] || result.dir);
    return json(res, 201, result);
  }

  if (sub === "undo" && method === "POST") {
    if (activeChat?.projectId === id) throw new SlateError("chat_busy", "Claude is still working. Stop it first.", 409);
    const { undoId } = await readJson(req);
    await store.restoreSnapshot(id, String(undoId || ""));
    await store.markUndone(id, String(undoId));
    return json(res, 200, await projectPayload(id));
  }

  if (sub === "chat") return chatApi(req, res, id, subId, action);

  return json(res, 404, { error: "Not found.", code: "not_found" });
}

/** An image arrives as raw bytes. With ?node= it goes straight into that slot; with recipe=1 it is stamped as the pack's picture. */
async function upload(req, res, url, id) {
  await store.getProject(id);
  const bytes = await readBytes(req, assets.MAX_IMAGE_BYTES);
  let name = "";
  try {
    name = decodeURIComponent(String(req.headers["x-filename"] || ""));
  } catch {
    name = "";
  }
  const added = await assets.addAsset(id, bytes, name);
  const nodeId = url.searchParams.get("node");
  const shotId = url.searchParams.get("shot") || undefined;
  let node = null;
  let asset = added.asset;
  if (nodeId) {
    node = await store.attachAsset(id, { assetId: asset.id, nodeId, shotId });
    if (url.searchParams.get("recipe") === "1") asset = await assets.stampRecipe(id, asset.id, { nodeId, shotId });
  }
  return json(res, added.duplicate ? 200 : 201, { asset, duplicate: added.duplicate, node, rev: await rev(id) });
}

/**
 * One photo from ClipVault, copied into the library by its id: the same door as a dropped file,
 * so the same checks and the same "already here" answer. The page names the photo, never a path.
 */
async function fromClipvault(req, res, id) {
  await store.getProject(id);
  const { bytes, name } = await readClipvaultPhoto((await readJson(req)).photoId);
  const added = await assets.addAsset(id, bytes, name);
  // The tag says where the picture came from. Whose it is and who is in it, ClipVault does not record.
  const asset = added.duplicate ? added.asset : await assets.updateAsset(id, added.asset.id, { tags: ["clipvault"] });
  return json(res, added.duplicate ? 200 : 201, { asset, duplicate: added.duplicate, rev: await rev(id) });
}

// ---------------------------------------------------------------------------
// Chat: Claude on this Mac's Claude sign-in (lib/chat.js), with Slate's own
// project tools (lib/chatTools.js). One turn at a time.
//
//   GET    /api/chat/status[?refresh=1]              who Claude Code is signed in as
//   POST   /api/chat/stop                            stops the turn that is running
//   GET    /api/projects/:id/chat/threads            the project's chats
//   GET    /api/projects/:id/chat/threads/:threadId  one chat and its messages
//   DELETE /api/projects/:id/chat/threads/:threadId
//   POST   /api/projects/:id/chat/messages           { threadId?, text, model?, focusNodeId? }
//          streams NDJSON: thread, user, session, text, tool, change, limit, done
// ---------------------------------------------------------------------------

let activeChat = null; // { controller, projectId, threadId }
const testHooks = { query: null, sdk: null };

/** Tests never start Claude Code: they swap in a fake `query` and a fake SDK module. */
export function __setChatForTests({ query = null, sdk = null } = {}) {
  testHooks.query = query;
  testHooks.sdk = sdk;
}

/** Stop the turn in progress, if any. Quitting the app calls this too. */
export function stopActiveChat() {
  if (!activeChat) return false;
  activeChat.controller.abort();
  return true;
}

const CHAT_MODEL = /^[A-Za-z0-9._\-[\]]{1,64}$/;

async function chatApi(req, res, projectId, resource, threadId) {
  const method = req.method;
  await store.getProject(projectId);
  if (resource === "messages" && method === "POST") return chatTurn(res, projectId, await readJson(req));
  if (resource === "threads" && !threadId && method === "GET") return json(res, 200, { threads: await store.listThreads(projectId) });
  if (resource === "threads" && threadId) {
    if (method === "GET") {
      const thread = await store.getThread(projectId, threadId);
      if (!thread) throw new SlateError("chat_not_found", "Chat not found.", 404);
      return json(res, 200, { thread, messages: await store.listMessages(projectId, threadId) });
    }
    if (method === "DELETE") {
      if (activeChat?.threadId === threadId) throw new SlateError("chat_busy", "Claude is still answering in this chat. Stop it first.", 409);
      if (!(await store.deleteThread(projectId, threadId))) throw new SlateError("chat_not_found", "Chat not found.", 404);
      return json(res, 200, { deleted: true });
    }
  }
  return json(res, 404, { error: "Not found.", code: "not_found" });
}

async function chatTurn(res, projectId, body) {
  const text = String(body.text || "").trim();
  if (!text) throw new SlateError("empty_message", "Type a message first.");
  if (text.length > CHAT_MAX_PROMPT) throw new SlateError("message_too_long", `Keep a message under ${CHAT_MAX_PROMPT.toLocaleString()} characters.`);
  if (body.model !== undefined && body.model !== null && !CHAT_MODEL.test(String(body.model))) throw new SlateError("invalid_model", "Pick a model from the list.");
  const model = body.model ? String(body.model) : null;
  if (activeChat) throw new SlateError("chat_busy", "Claude is still answering. Stop it first.", 409);

  const controller = new AbortController();
  activeChat = { controller, projectId, threadId: null };
  try {
    let thread = null;
    if (body.threadId) {
      thread = await store.getThread(projectId, String(body.threadId));
      if (!thread) throw new SlateError("chat_not_found", "Chat not found.", 404);
    } else {
      thread = await store.createThread(projectId, { title: text, model });
    }
    activeChat.threadId = thread.id;
    const userMessage = await store.addMessage(projectId, thread.id, { role: "user", text });

    res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
    const send = (event) => {
      if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(event)}\n`);
    };
    // Closing the window (or the page's Stop) ends the turn and the Claude Code process with it.
    res.on("close", () => {
      if (!res.writableFinished) controller.abort();
    });
    send({ type: "thread", thread });
    send({ type: "user", message: userMessage });

    // The turn is one undo step: the project is saved as it was ahead of the first change.
    let undoId = null;
    const changes = [];
    const beforeWrite = async () => {
      if (!undoId) undoId = await store.takeSnapshot(projectId);
    };
    const onChange = (change) => {
      changes.push(change);
      send({ type: "change", change });
    };

    try {
      const sdk = testHooks.sdk ? await testHooks.sdk() : await loadSdk();
      const tools = buildToolServer({ sdk, projectId, onChange, beforeWrite });
      const systemPrompt = chatSystemPrompt({
        project: await store.getProject(projectId),
        assets: await assets.listAssets(projectId),
        focusNodeId: typeof body.focusNodeId === "string" ? body.focusNodeId : null
      });
      let final = null;
      for await (const event of runChatTurn({
        prompt: text,
        sessionId: thread.sessionId,
        model: model || thread.model,
        systemPrompt,
        mcpServers: { [TOOL_SERVER]: tools },
        toolNames: allowedToolNames(),
        signal: controller.signal,
        ...(testHooks.query ? { query: testHooks.query } : {})
      })) {
        if (event.type === "done") {
          final = event;
          break;
        }
        if (event.type === "session") thread = await store.setThreadSession(projectId, thread.id, { sessionId: event.sessionId, model });
        send(event);
      }
      thread = await store.setThreadSession(projectId, thread.id, { sessionId: final.resumeLost ? null : final.sessionId || thread.sessionId, model });
      const message = await store.addMessage(projectId, thread.id, {
        role: "assistant",
        text: final.text,
        status: final.ok ? "done" : final.stopped ? "stopped" : "error",
        error: final.error || null,
        tools: final.tools,
        changes,
        undoId,
        revAfter: await rev(projectId),
        model: final.model || null,
        durationMs: final.durationMs
      });
      send({ type: "done", message, thread, undoId: await store.latestSnapshot(projectId) });
    } catch (error) {
      console.error("[slate] chat turn failed:", error);
      send({ type: "error", error: "The chat stopped unexpectedly. The server log has the details." });
    }
    res.end();
  } finally {
    activeChat = null;
  }
}
