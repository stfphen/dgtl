// The local server: its guards, the page, the project API, uploads, exports
// and a chat turn end to end. Runs a real server on a free port against a
// throwaway data folder. Claude Code is never started: the chat's `query` and
// SDK are fakes that call Slate's tools the way Claude would.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import test from "node:test";
import { png, scratchHome } from "./helpers.js";

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

const PORT = await freePort();
const ROOT = scratchHome("server");
process.env.SLATE_PORT = String(PORT);
const { handler, refuse, sessionCookieForTests, cookieName } = await import("../server/server.mjs");
const { __setChatForTests } = await import("../server/api.mjs");
const { buildUi, uiIsStale } = await import("../server/build-ui.mjs");
const { __resetChatStatusForTests } = await import("../lib/chat.js");

const server = http.createServer(handler);
await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));
test.after(async () => {
  __setChatForTests();
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
  await rm(ROOT, { recursive: true, force: true });
});

const COOKIE = sessionCookieForTests();
const HOST = `127.0.0.1:${PORT}`;

/** A raw request, so Host, Origin and Cookie are exactly what the test says. */
function call(method, url, { headers = {}, body, cookie = true } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: PORT, method, path: url, headers: { host: HOST, ...(cookie ? { cookie: COOKIE } : {}), ...headers } }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const raw = Buffer.concat(chunks);
        let json = null;
        if (String(res.headers["content-type"] || "").startsWith("application/json")) json = JSON.parse(raw.toString("utf8"));
        resolve({ status: res.statusCode, headers: res.headers, raw, json });
      });
    });
    req.on("error", reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

const sendJson = (method, url, value) => call(method, url, { headers: { "content-type": "application/json" }, body: JSON.stringify(value) });
const upload = (url, bytes, name, type = "application/octet-stream") => call("POST", url, { headers: { "content-type": type, "x-filename": encodeURIComponent(name) }, body: Buffer.from(bytes) });
const ndjson = (res) => res.raw.toString("utf8").trim().split("\n").map((line) => JSON.parse(line));

async function newProject(title = "Night Shift", kind = "music-video") {
  const res = await sendJson("POST", "/api/projects", { title, kind });
  assert.equal(res.status, 201);
  const { project } = res.json;
  const of = (type) => project.nodes.find((n) => n.type === type);
  return { project, id: project.id, of, base: `/api/projects/${project.id}` };
}

// ---------------------------------------------------------------------------
// The guard
// ---------------------------------------------------------------------------

test("health check answers without a cookie", async () => {
  const res = await call("GET", "/healthz", { cookie: false });
  assert.equal(res.status, 200);
  assert.equal(res.raw.toString(), "slate");
});

test("a request for any other host is refused (DNS rebinding)", async () => {
  for (const host of ["evil.example", `evil.example:${PORT}`, "127.0.0.1:1", `127.0.0.1.evil.example:${PORT}`]) {
    const res = await call("GET", "/api/state", { headers: { host } });
    assert.equal(res.status, 421, host);
  }
  assert.equal((await call("GET", "/api/state", { headers: { host: `localhost:${PORT}` } })).status, 200);
});

test("a foreign origin is refused, even with the cookie", async () => {
  for (const origin of ["https://evil.example", "null", `http://127.0.0.1:${PORT + 1}`, `https://${HOST}.evil.example`]) {
    const res = await sendJson("POST", "/api/projects", {});
    assert.equal(res.status, 201);
    const refused = await call("POST", "/api/projects", { headers: { origin, "content-type": "application/json" }, body: "{}" });
    assert.equal(refused.status, 403, origin);
  }
  assert.equal((await call("GET", "/api/state", { headers: { origin: `http://${HOST}` } })).status, 200);
});

test("the API needs the session cookie that only loading the app sets", async () => {
  assert.equal((await call("GET", "/api/state", { cookie: false })).status, 401);
  assert.equal((await call("GET", "/api/state", { cookie: false, headers: { cookie: `${cookieName(PORT)}=${"0".repeat(48)}` } })).status, 401);
  assert.equal((await call("GET", "/api/state", { cookie: false, headers: { cookie: `${cookieName(PORT + 1)}=${COOKIE.split("=")[1]}` } })).status, 401, "another port's cookie is another app");
  assert.equal((await call("POST", "/api/chat/stop", { cookie: false })).status, 401);
  assert.equal((await call("GET", "/api/state")).status, 200);
});

test("refuse() reads the host, the origin and the cookie", () => {
  const req = (headers, url = "/api/state") => ({ headers, url });
  const cookie = `${cookieName(PORT)}=secret`;
  assert.equal(refuse(req({ host: HOST, cookie }), PORT, "secret"), null);
  assert.equal(refuse(req({ host: HOST, cookie: `other=1; ${cookie}` }), PORT, "secret"), null);
  assert.deepEqual(refuse(req({ host: HOST, cookie }), PORT, "another")?.[0], 401);
  assert.deepEqual(refuse(req({ host: HOST }), PORT, "")?.[0], 401, "an empty secret matches nothing");
  assert.deepEqual(refuse(req({ host: "example.com", cookie }), PORT, "secret")?.[0], 421);
  assert.deepEqual(refuse(req({ host: HOST, origin: "https://example.com", cookie }), PORT, "secret")?.[0], 403);
  assert.equal(refuse(req({ host: HOST, origin: `http://localhost:${PORT}` }, "/app.js"), PORT, "secret"), null);
});

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

test("the page sets the session cookie and a policy with no inline code and no outside hosts", async () => {
  const res = await call("GET", "/", { cookie: false });
  assert.equal(res.status, 200);
  assert.match(res.headers["set-cookie"][0], new RegExp(`^${cookieName(PORT)}=[a-f0-9]{48}; HttpOnly; SameSite=Strict; Path=/$`));
  assert.equal(res.headers["content-security-policy"], "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'");
  assert.equal(res.headers["x-frame-options"], "DENY");
  const html = res.raw.toString("utf8");
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, "no inline script");
  assert.doesNotMatch(html, /\sstyle=|<style/i, "no inline style");
  assert.doesNotMatch(html, /https?:\/\//, "nothing from another host");
});

test("the interface bundles, and is served with its fonts", async () => {
  if (uiIsStale()) await buildUi();
  const js = await call("GET", "/app.js", { cookie: false });
  assert.equal(js.status, 200);
  assert.match(js.headers["content-type"], /^text\/javascript/);
  assert.ok(js.raw.length > 100_000);
  const css = await call("GET", "/app.css", { cookie: false });
  assert.match(css.headers["content-type"], /^text\/css/);
  assert.match(css.raw.toString("utf8"), /--gold:\s*#F0CF50/i, "the token layer is in the bundle");

  const font = await call("GET", "/fonts/Manrope_600SemiBold.ttf", { cookie: false });
  assert.equal(font.status, 200);
  assert.equal(font.headers["content-type"], "font/ttf");
  for (const url of ["/fonts/..%2F..%2Fpackage.json", "/fonts/Manrope_600SemiBold.ttf/../../../package.json", "/package.json", "/lib/store.js", "/.slate/projects.json"]) {
    assert.equal((await call("GET", url, { cookie: false })).status, 404, url);
  }
  assert.equal((await call("POST", "/", { cookie: false })).status, 405);
});

// ---------------------------------------------------------------------------
// Projects, nodes and links
// ---------------------------------------------------------------------------

test("state lists what the page can make, and no generator", async () => {
  const { json } = await call("GET", "/api/state");
  assert.deepEqual(json.kinds.map((k) => k.id), ["campaign", "proposal", "creator", "music-video", "series", "blank"]);
  assert.deepEqual(json.stages.map((s) => s.id), ["plan", "write", "bible", "board"]);
  assert.ok(json.nodeTypes.storyboard && json.nodeTypes.character.bible);
  assert.deepEqual(json.generator, { id: "none", available: false });
  assert.ok(json.exportDir.startsWith(ROOT));
});

test("a project is created, edited node by node, and listed", async () => {
  const p = await newProject("Glasshouse");
  assert.equal(p.project.nodes.length, 7);

  const renamed = await sendJson("PATCH", p.base, { title: "Glasshouse — final" });
  assert.equal(renamed.json.project.title, "Glasshouse — final");
  assert.equal((await sendJson("PATCH", p.base, { title: "   " })).status, 400);

  const added = await sendJson("POST", `${p.base}/nodes`, { type: "character", title: "Young Nyla", data: { look: "Ten years old" } });
  assert.equal(added.status, 201);
  assert.equal(added.json.rev, renamed.json.project.rev + 1);
  const patched = await sendJson("PATCH", `${p.base}/nodes/${added.json.node.id}`, { status: "locked", data: { wardrobe: "Yellow raincoat" } });
  assert.deepEqual([patched.json.node.status, patched.json.node.data.look, patched.json.node.data.wardrobe], ["locked", "Ten years old", "Yellow raincoat"]);

  const edge = await sendJson("POST", `${p.base}/edges`, { from: added.json.node.id, to: p.of("storyboard").id });
  assert.equal(edge.status, 201);
  assert.equal((await call("DELETE", `${p.base}/edges/${edge.json.edge.id}`)).json.deleted, true);
  assert.equal((await call("DELETE", `${p.base}/edges/${edge.json.edge.id}`)).status, 404);

  const removed = await call("DELETE", `${p.base}/nodes/${added.json.node.id}`);
  assert.equal(removed.json.project.nodes.some((n) => n.id === added.json.node.id), false);
  assert.equal((await call("POST", `${p.base}/tidy`)).json.project.nodes.length, 7);

  const list = await call("GET", "/api/projects");
  assert.equal(list.json.projects.find((row) => row.id === p.id).title, "Glasshouse — final");
});

test("bad requests are refused with a reason, not a stack trace", async () => {
  const p = await newProject();
  const cases = [
    [await call("POST", `${p.base}/nodes`, { headers: { "content-type": "text/plain" }, body: "{}" }), 415, "json_required"],
    [await call("POST", `${p.base}/nodes`, { headers: { "content-type": "application/json" }, body: "{not json" }), 400, "invalid_json"],
    [await sendJson("POST", `${p.base}/nodes`, { type: "spreadsheet" }), 400, "type_invalid"],
    [await sendJson("PATCH", `${p.base}/nodes/n_0000000000`, { title: "x" }), 404, "node_not_found"],
    [await call("GET", "/api/projects/p_0000000000"), 404, "project_not_found"],
    [await call("GET", "/api/projects/..%2F..%2Fetc"), 404, "project_not_found"],
    [await call("GET", "/api/projects/%E0%A4%A"), 404, "bad_path"],
    [await call("GET", `${p.base}/pack?node=${p.of("brief").id}`), 404, "no_pack"],
    [await call("GET", "/api/nothing"), 404, "not_found"]
  ];
  for (const [res, status, code] of cases) {
    assert.deepEqual([res.status, res.json.code], [status, code]);
    assert.doesNotMatch(JSON.stringify(res.json), /\bat .*\.m?js|node:internal/, "no stack trace");
  }
});

// ---------------------------------------------------------------------------
// Images
// ---------------------------------------------------------------------------

test("an image dropped on a shot's pack is stored once, framed and stamped with its recipe", async () => {
  const p = await newProject();
  const board = p.of("storyboard");
  const mara = p.of("character");
  await sendJson("PATCH", `${p.base}/nodes/${mara.id}`, { data: { look: "Shaved head, scar through the left eyebrow" } });
  const saved = await sendJson("PATCH", `${p.base}/nodes/${board.id}`, { data: { shots: [{ title: "Arrival", action: "She steps in", characterIds: [mara.id] }] } });
  const shot = saved.json.node.data.shots[0];

  const pack = (await call("GET", `${p.base}/pack?node=${board.id}&shot=${shot.id}`)).json.pack;
  assert.match(pack.prompt, /CHARACTER — .*: Shaved head, scar through the left eyebrow\./);

  const first = await upload(`${p.base}/assets?node=${board.id}&shot=${shot.id}&recipe=1`, png(1, 2, 3), "Frame één.png", "image/png");
  assert.equal(first.status, 201);
  assert.equal(first.json.duplicate, false);
  assert.equal(first.json.asset.name, "Frame één.png");
  assert.equal(first.json.asset.recipe.hash, pack.hash);
  assert.equal(first.json.node.data.shots[0].frameAssetId, first.json.asset.id);

  // A text save from the page (no frameAssetId) must not undo the drop.
  const text = await sendJson("PATCH", `${p.base}/nodes/${board.id}`, { data: { shots: [{ id: shot.id, title: "Arrival, retitled", action: "She steps in", characterIds: [mara.id] }] } });
  assert.equal(text.json.node.data.shots[0].frameAssetId, first.json.asset.id);

  const again = await upload(`${p.base}/assets`, png(1, 2, 3), "same file.png");
  assert.deepEqual([again.status, again.json.duplicate, again.json.asset.id], [200, true, first.json.asset.id]);
  assert.equal((await call("GET", p.base)).json.assets.length, 1);

  const file = await call("GET", `${p.base}/assets/${first.json.asset.id}/file`);
  assert.equal(file.status, 200);
  assert.equal(file.headers["content-type"], "image/png");
  assert.equal(file.headers["x-content-type-options"], "nosniff");
  assert.match(file.headers["cache-control"], /immutable/);
  assert.deepEqual(new Uint8Array(file.raw), png(1, 2, 3));
  const head = await call("HEAD", `${p.base}/assets/${first.json.asset.id}/file`);
  assert.deepEqual([head.status, head.raw.length, head.headers["content-length"]], [200, 0, String(png(1, 2, 3).length)]);

  const tagged = await sendJson("PATCH", `${p.base}/assets/${first.json.asset.id}`, { name: "arrival.png", tags: ["Hero", "hero", " night "] });
  assert.equal(tagged.json.asset.name, "arrival.png");
  assert.deepEqual(tagged.json.asset.tags, ["hero", "night"]);
});

test("attach, detach and remove go through the library", async () => {
  const p = await newProject();
  const mara = p.of("character");
  const mood = p.of("moodboard");
  const { asset } = (await upload(`${p.base}/assets`, png(5, 5, 5), "sheet.png")).json;

  const attached = await sendJson("POST", `${p.base}/attach`, { assetId: asset.id, nodeId: mara.id, recipe: true });
  assert.deepEqual(attached.json.node.data.refAssetIds, [asset.id]);
  assert.equal(attached.json.asset.recipe.nodeId, mara.id);
  await sendJson("POST", `${p.base}/attach`, { assetId: asset.id, nodeId: mood.id });
  const detached = await sendJson("POST", `${p.base}/detach`, { assetId: asset.id, nodeId: mara.id });
  assert.deepEqual(detached.json.node.data.refAssetIds, []);
  assert.equal((await sendJson("POST", `${p.base}/attach`, { assetId: asset.id, nodeId: p.of("brief").id })).json.code, "no_slot");

  const removed = await call("DELETE", `${p.base}/assets/${asset.id}`);
  assert.deepEqual(removed.json.assets, []);
  assert.deepEqual(removed.json.project.nodes.find((n) => n.id === mood.id).data.assetIds, []);
  assert.equal((await call("GET", `${p.base}/assets/${asset.id}/file`)).status, 404);
});

test("what is not an image is turned away", async () => {
  const p = await newProject();
  const svg = await upload(`${p.base}/assets`, new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>"), "logo.png", "image/png");
  assert.deepEqual([svg.status, svg.json.code], [415, "not_an_image"]);
  const typed = await upload(`${p.base}/assets`, png(), "frame.png", "text/html");
  assert.deepEqual([typed.status, typed.json.code], [415, "binary_required"]);
  const empty = await upload(`${p.base}/assets`, new Uint8Array(0), "empty.png");
  assert.equal(empty.json.code, "empty_file");
  for (const id of ["..%2F..%2Fproject", "a".repeat(64), "A".repeat(64)]) assert.equal((await call("GET", `${p.base}/assets/${id}/file`)).status, 404, id);
  assert.equal((await call("GET", p.base)).json.assets.length, 0);
});

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

test("export writes the project to the exports folder and says where", async () => {
  const p = await newProject("Export me");
  const res = await sendJson("POST", `${p.base}/export`, {});
  assert.equal(res.status, 201);
  assert.ok(res.json.dir.startsWith(ROOT));
  assert.ok(res.json.files.length >= 7 && res.json.files.every((file) => file.startsWith(res.json.dir) && existsSync(file)));
  const one = await sendJson("POST", `${p.base}/export`, { nodeId: p.of("storyboard").id });
  assert.ok(one.json.files.length < res.json.files.length);
  assert.match(readFileSync(one.json.files.find((file) => file.endsWith(".html")), "utf8"), /^<!doctype html>/i);
  assert.equal((await sendJson("POST", `${p.base}/export`, { nodeId: "n_0000000000" })).status, 404);
});

// ---------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------

const fakeSdk = async () => ({
  tool: (name, description, shape, handler) => ({ name, description, shape, handler }),
  createSdkMcpServer: (config) => ({ type: "sdk", ...config }),
  // Only the sign-in status asks the SDK itself for a query; turns use the fake Claude below.
  query: () => ({ accountInfo: async () => ({ email: "owner@example.com", subscriptionType: "max", apiKeySource: "none", apiProvider: "firstParty" }), supportedModels: async () => [], close() {} })
});
const init = { type: "system", subtype: "init", session_id: "sess-1", model: "claude-opus-5-5", apiKeySource: "none" };
const delta = (text) => ({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } });
const success = { type: "result", subtype: "success", is_error: false, result: "", session_id: "sess-1", duration_ms: 900 };

/** A fake Claude: runs `script` against Slate's tools, then answers. */
function fakeClaude(script, { hang = false } = {}) {
  const calls = [];
  const query = ({ prompt, options }) => {
    calls.push({ prompt, options });
    const tools = options.mcpServers.slate.tools;
    const use = async (name, args) => {
      const result = await tools.find((t) => t.name === name).handler(args);
      return result.isError ? { error: result.content[0].text } : JSON.parse(result.content[0].text);
    };
    const gen = (async function* () {
      yield init;
      await script?.(use);
      yield delta("Built it.");
      if (hang) {
        await new Promise((resolve, reject) => {
          if (options.abortController.signal.aborted) return reject(new Error("aborted"));
          options.abortController.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        });
      }
      yield success;
    })();
    gen.close = () => {};
    return gen;
  };
  query.calls = calls;
  return query;
}

test("a chat turn writes into the project, streams each change, and can be undone", async () => {
  const p = await newProject("Glasshouse");
  const board = p.of("storyboard");
  const lead = p.of("character");
  const before = (await call("GET", p.base)).json.project;
  const query = fakeClaude(async (use) => {
    await use("update_node", { id: lead.id, title: "Nyla", look: "Mid-20s, shaved head" });
    const young = await use("create_node", { type: "character", title: "Young Nyla", look: "Ten years old" });
    await use("upsert_shots", { storyboard_id: board.id, shots: [{ title: "Fog", action: "She moves through the fog", characters: ["Nyla", young.id] }] });
    assert.match((await use("read_node", { id: "n_0000000000" })).error, /There is no node/);
  });
  __setChatForTests({ query, sdk: fakeSdk });

  const res = await sendJson("POST", `${p.base}/chat/messages`, { text: "Glasshouse is a music video for Nyla.\nBoard the first shot.", focusNodeId: board.id });
  assert.equal(res.status, 200);
  assert.match(res.headers["content-type"], /^application\/x-ndjson/);
  const events = ndjson(res);
  assert.deepEqual(events.map((e) => e.type), ["thread", "user", "session", "change", "change", "change", "text", "done"]);
  assert.equal(events[0].thread.title, "Glasshouse is a music video for Nyla.");
  assert.deepEqual(events.filter((e) => e.type === "change").map((e) => [e.change.op, e.change.title]), [["update", "Nyla"], ["create", "Young Nyla"], ["update", "Storyboard"]]);

  const done = events.at(-1);
  assert.deepEqual([done.message.text, done.message.status, done.message.changes.length, done.thread.sessionId], ["Built it.", "done", 3, "sess-1"]);
  assert.ok(done.undoId && done.message.undoId === done.undoId);

  // What Claude Code was started with: the lockdown, the project in the prompt, no API key.
  const { options, prompt } = query.calls[0];
  assert.equal(prompt, "Glasshouse is a music video for Nyla.\nBoard the first shot.");
  assert.deepEqual(options.tools, ["WebSearch"]);
  assert.deepEqual(options.allowedTools.filter((t) => !t.startsWith("mcp__slate__")), ["WebSearch"]);
  assert.deepEqual(Object.keys(options.mcpServers), ["slate"]);
  assert.equal(options.permissionMode, "dontAsk");
  assert.match(options.systemPrompt, /PROJECT: Glasshouse/);
  assert.match(options.systemPrompt, /OPEN IN THE WINDOW NOW: Storyboard/);
  assert.equal(Object.keys(options.env).some((key) => /^ANTHROPIC_(API_KEY|AUTH_TOKEN|BASE_URL)$/.test(key)), false);

  const after = (await call("GET", p.base)).json;
  assert.equal(after.project.nodes.length, 8);
  assert.equal(after.project.rev, done.message.revAfter);
  assert.equal(after.undoId, done.undoId);
  assert.equal(after.project.nodes.find((n) => n.id === board.id).data.shots.length, 1);

  const history = await call("GET", `${p.base}/chat/threads/${done.thread.id}`);
  assert.deepEqual(history.json.messages.map((m) => m.role), ["user", "assistant"]);

  const undone = await sendJson("POST", `${p.base}/undo`, { undoId: done.undoId });
  assert.equal(undone.status, 200);
  assert.deepEqual(undone.json.project.nodes, before.nodes);
  assert.deepEqual(undone.json.project.edges, before.edges);
  assert.equal(undone.json.undoId, null);
  assert.equal((await call("GET", `${p.base}/chat/threads/${done.thread.id}`)).json.messages[1].undone, true);
  assert.deepEqual([(await sendJson("POST", `${p.base}/undo`, { undoId: done.undoId })).status], [409], "an undo cannot be replayed");
});

test("a turn that only talks takes no snapshot, and the next turn resumes the session", async () => {
  const p = await newProject();
  const query = fakeClaude(async (use) => void (await use("get_project", {})));
  __setChatForTests({ query, sdk: fakeSdk });
  const first = ndjson(await sendJson("POST", `${p.base}/chat/messages`, { text: "What is missing?" }));
  const done = first.at(-1);
  assert.deepEqual([done.undoId, done.message.undoId, done.message.changes.length], [null, null, 0]);
  const second = ndjson(await sendJson("POST", `${p.base}/chat/messages`, { text: "And now?", threadId: done.thread.id, model: "claude-opus-5-5" }));
  assert.equal(second.some((e) => e.type === "session"), false, "the same session, so no new session event");
  assert.deepEqual([query.calls[1].options.resume, query.calls[1].options.model], ["sess-1", "claude-opus-5-5"]);
  assert.equal((await call("GET", `${p.base}/chat/threads`)).json.threads.length, 1);
  assert.equal((await call("DELETE", `${p.base}/chat/threads/${done.thread.id}`)).json.deleted, true);
  assert.equal((await call("GET", `${p.base}/chat/threads/${done.thread.id}`)).status, 404);
});

test("one turn at a time, and Stop ends it", async () => {
  const p = await newProject();
  __setChatForTests({ query: fakeClaude(null, { hang: true }), sdk: fakeSdk });
  const running = sendJson("POST", `${p.base}/chat/messages`, { text: "A long one" });
  // Wait until the turn is under way.
  for (let i = 0; i < 100 && !(await call("GET", "/api/chat/status")).json.busy; i++) await new Promise((resolve) => setTimeout(resolve, 10));

  const second = await sendJson("POST", `${p.base}/chat/messages`, { text: "Me too" });
  assert.deepEqual([second.status, second.json.code], [409, "chat_busy"]);
  assert.equal((await call("DELETE", p.base)).json.code, "chat_busy", "a project is not deleted under a running turn");
  assert.equal((await sendJson("POST", `${p.base}/undo`, { undoId: "x" })).json.code, "chat_busy");

  assert.equal((await call("POST", "/api/chat/stop")).json.stopped, true);
  const done = ndjson(await running).at(-1);
  // Stopped as it began or mid-answer, depending on timing: either way it ends as stopped, never as an error.
  assert.deepEqual([done.message.status, done.message.error], ["stopped", null]);
  assert.equal((await call("POST", "/api/chat/stop")).json.stopped, false);
  assert.equal((await call("GET", "/api/chat/status")).json.busy, false);
});

test("a message is checked before Claude Code is started", async () => {
  const p = await newProject();
  const query = fakeClaude();
  __setChatForTests({ query, sdk: fakeSdk });
  const cases = [
    [{ text: "   " }, 400, "empty_message"],
    [{ text: "x".repeat(40_001) }, 400, "message_too_long"],
    [{ text: "hi", model: "claude; rm -rf ~" }, 400, "invalid_model"],
    [{ text: "hi", threadId: "chat_0000000000" }, 404, "chat_not_found"]
  ];
  for (const [body, status, code] of cases) {
    const res = await sendJson("POST", `${p.base}/chat/messages`, body);
    assert.deepEqual([res.status, res.json.code], [status, code]);
  }
  assert.equal(query.calls.length, 0);
  assert.equal((await sendJson("POST", "/api/projects/p_0000000000/chat/messages", { text: "hi" })).status, 404);
});

test("the sign-in status comes from Claude Code, never from a key", async () => {
  __resetChatStatusForTests();
  __setChatForTests({ sdk: fakeSdk });
  const status = (await call("GET", "/api/chat/status?refresh=1")).json;
  assert.deepEqual([status.available, status.signedIn, status.account.plan, status.busy], [true, true, "max", false]);
  __resetChatStatusForTests();
});
