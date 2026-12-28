// The Chat tab: Claude on this Mac's Claude sign-in through the Agent SDK.
// No test starts Claude Code: `query` and the SDK are fakes, and the history
// runs against real SQL (PGlite, every migration).

import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { applySchema } from "../lib/db.js";
import {
  CHAT_TOOLS,
  __resetChatStatusForTests,
  chatAllowedTools,
  chatEnv,
  chatOptions,
  chatStatus,
  chatSystemPrompt,
  isSubscription,
  runChatTurn
} from "../lib/chat.js";
import { CHAT_DESK_TOOLS, CHAT_WRITE_TOOLS, DESK_SERVER, DESK_TOOL_TIMEOUT_MS, callDeskTool, deskMcpServer, deskToolName, deskTools } from "../lib/chatTools.js";
import { TOOLS } from "../mcp/tools.mjs";
import { cultureSettingsForTenant } from "../lib/settings.js";
import * as store from "../lib/store.js";
import { dgtlGroupProfile } from "../profiles/dgtl-group.js";

const scratch = mkdtempSync(path.join(os.tmpdir(), "culture-chat-"));
const noTokenFile = path.join(scratch, "missing-token.txt");
// Keep the chat folder and the token-file lookup off the real ~/.culture-engine.
process.env.CULTURE_DATA_DIR = scratch;

const db = new PGlite();
await applySchema(db);
store.__setCultureDbForTests(db);
after(() => store.__setCultureDbForTests(null));

const settings = cultureSettingsForTenant(dgtlGroupProfile);

async function collect(iterable) {
  const events = [];
  for await (const event of iterable) events.push(event);
  return events;
}

/** A fake `query`: records what it was called with and replays `messages`. */
function fakeQuery(messages, { onCall, hang = false } = {}) {
  const calls = [];
  const fn = ({ prompt, options }) => {
    calls.push({ prompt, options });
    onCall?.({ prompt, options });
    const gen = (async function* () {
      for (const message of messages) yield message;
      if (hang) {
        await new Promise((resolve, reject) => {
          if (options.abortController.signal.aborted) return reject(new Error("aborted"));
          options.abortController.signal.addEventListener("abort", () => reject(new Error("Claude Code process aborted by user")), { once: true });
        });
      }
    })();
    gen.close = () => {
      fn.closed = (fn.closed || 0) + 1;
    };
    return gen;
  };
  fn.calls = calls;
  return fn;
}

const init = (fields = {}) => ({ type: "system", subtype: "init", session_id: "sess-1", model: "claude-opus-5-5", apiKeySource: "none", tools: ["WebSearch"], ...fields });
const delta = (text) => ({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } });
const blockStart = (type = "text") => ({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_start", index: 0, content_block: { type } } });
const success = (fields = {}) => ({ type: "result", subtype: "success", is_error: false, result: "done", session_id: "sess-1", total_cost_usd: 0.012, duration_ms: 1234, ...fields });

// ---------------------------------------------------------------------------
// Never an API key
// ---------------------------------------------------------------------------

test("the Claude Code environment drops every way off the subscription and keeps the rest", () => {
  const env = chatEnv(
    {
      PATH: "/usr/bin",
      HOME: "/Users/me",
      ANTHROPIC_API_KEY: "sk-ant-api03-x",
      ANTHROPIC_AUTH_TOKEN: "bearer",
      ANTHROPIC_BASE_URL: "https://proxy.example",
      CLAUDE_CODE_USE_BEDROCK: "1",
      CLAUDE_CODE_USE_VERTEX: "1",
      INSTAGRAM_ACCESS_TOKEN: "EAAx",
      UNSPLASH_ACCESS_KEY: "unsplash",
      CULTURE_MODEL: "claude-opus-5-5"
    },
    { tokenFile: noTokenFile }
  );
  for (const key of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "INSTAGRAM_ACCESS_TOKEN", "UNSPLASH_ACCESS_KEY"]) {
    assert.ok(!(key in env), `${key} must not reach Claude Code`);
  }
  assert.equal(env.PATH, "/usr/bin");
  assert.equal(env.HOME, "/Users/me");
  assert.equal(env.CULTURE_MODEL, "claude-opus-5-5");
  assert.match(env.CLAUDE_AGENT_SDK_CLIENT_APP, /^culture-engine\//);
  assert.ok(!("CLAUDE_CODE_OAUTH_TOKEN" in env));
});

test("a setup-token in the data folder signs in when the environment has none, and never overrides one", () => {
  const tokenFile = path.join(scratch, "oauth-token.txt");
  writeFileSync(tokenFile, "# from claude setup-token\nsk-ant-oat01-file\n");
  assert.equal(chatEnv({ PATH: "/usr/bin" }, { tokenFile }).CLAUDE_CODE_OAUTH_TOKEN, "sk-ant-oat01-file");
  assert.equal(chatEnv({ CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-env" }, { tokenFile }).CLAUDE_CODE_OAUTH_TOKEN, "sk-ant-oat01-env");
});

test("isSubscription: a Claude plan yes; an API key, a cloud provider or nothing at all no", () => {
  assert.equal(isSubscription({ email: "me@example.com", subscriptionType: "Claude Team", apiProvider: "firstParty" }), true);
  assert.equal(isSubscription({ tokenSource: "CLAUDE_CODE_OAUTH_TOKEN" }), true);
  assert.equal(isSubscription({ email: "me@example.com", apiKeySource: "/login managed key" }), false);
  assert.equal(isSubscription({ apiProvider: "bedrock" }), false);
  assert.equal(isSubscription({}), false);
  assert.equal(isSubscription(null), false);
});

// ---------------------------------------------------------------------------
// Locked down: conversation and web search, nothing on this Mac
// ---------------------------------------------------------------------------

test("without a desk, a turn has web search only: no permission bypass, no settings, hooks, skills or MCP, prompts verbatim", () => {
  const options = chatOptions({ systemPrompt: "x", env: {}, cwd: scratch });
  assert.deepEqual(CHAT_TOOLS, ["WebSearch"]);
  assert.deepEqual(options.tools, ["WebSearch"]);
  assert.deepEqual(options.allowedTools, ["WebSearch"]);
  assert.equal(options.permissionMode, "dontAsk");
  assert.equal(options.permissionPrompts, "none");
  assert.ok(!("allowDangerouslySkipPermissions" in options));
  assert.ok(!("canUseTool" in options));
  assert.deepEqual(options.settingSources, []);
  assert.deepEqual(options.skills, []);
  assert.deepEqual(options.mcpServers, {});
  assert.equal(options.strictMcpConfig, true);
  assert.equal(options.settings.disableAllHooks, true);
  assert.equal(options.settings.disableSkillShellExecution, true);
  assert.equal(options.verbatimPrompts, true);
  assert.equal(options.includePartialMessages, true);
  assert.equal(options.cwd, scratch);
  assert.ok(options.maxTurns > 0);
  // "default" means Claude Code's own default model; a named one is passed through.
  assert.ok(!("model" in options));
  assert.equal(chatOptions({ model: "sonnet", env: {}, cwd: scratch }).model, "sonnet");
  assert.equal(chatOptions({ resume: "sess-9", env: {}, cwd: scratch }).resume, "sess-9");
});

test("the brief carries the open desk's lane, audience and voice", () => {
  const prompt = chatSystemPrompt(settings);
  assert.match(prompt, new RegExp(settings.brand.name));
  assert.ok(prompt.includes(settings.lane.slice(0, 40)));
  assert.ok(prompt.includes(settings.voice.slice(0, 40)));
  assert.match(prompt, /never invent a quote/i);
  assert.doesNotMatch(chatSystemPrompt(), /Lane:/);
});

// ---------------------------------------------------------------------------
// One turn
// ---------------------------------------------------------------------------

test("a turn streams the session, the answer and its web searches, then a done with the totals", async () => {
  const query = fakeQuery([
    init(),
    { type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "tool_use", id: "t1", name: "WebSearch", input: { query: "hip-hop news this week" } }] } },
    // A subagent's text is not the answer.
    { type: "stream_event", parent_tool_use_id: "t1", event: { type: "content_block_delta", delta: { type: "text_delta", text: "IGNORED" } } },
    blockStart(),
    delta("Drake "),
    delta("led Wrapped."),
    blockStart(),
    delta("Source: Billboard."),
    { type: "rate_limit_event", rate_limit_info: { status: "allowed_warning", rateLimitType: "five_hour", utilization: 0.91, resetsAt: 1_800_000_000 } },
    success()
  ]);
  const events = await collect(runChatTurn({ prompt: "  what moved?  ", settings, query }));

  assert.deepEqual(events.map((e) => e.type), ["session", "tool", "text", "text", "text", "text", "limit", "done"]);
  assert.equal(events[0].sessionId, "sess-1");
  assert.deepEqual(events[1], { type: "tool", name: "WebSearch", query: "hip-hop news this week" });
  const done = events.at(-1);
  assert.equal(done.ok, true);
  assert.equal(done.text, "Drake led Wrapped.\n\nSource: Billboard.");
  assert.equal(done.costUsd, 0.012);
  assert.equal(done.durationMs, 1234);
  assert.equal(done.model, "claude-opus-5-5");
  assert.deepEqual(done.tools, [{ name: "WebSearch", query: "hip-hop news this week" }]);
  assert.equal(events[6].window, "five_hour");

  const [call] = query.calls;
  assert.equal(call.prompt, "what moved?");
  assert.ok(!("resume" in call.options));
  assert.ok(!("ANTHROPIC_API_KEY" in call.options.env));
  assert.match(call.options.systemPrompt, /Lane:/);
});

test("a later turn resumes the chat's Claude Code session and keeps its id", async () => {
  const query = fakeQuery([init({ session_id: "sess-1" }), delta("Billboard."), success()]);
  const events = await collect(runChatTurn({ prompt: "which outlet?", sessionId: "sess-1", model: "opus", query }));
  assert.equal(query.calls[0].options.resume, "sess-1");
  assert.equal(query.calls[0].options.model, "opus");
  assert.ok(!events.some((e) => e.type === "session"), "an unchanged session is not announced again");
  assert.equal(events.at(-1).sessionId, "sess-1");
});

test("if Claude Code still reports an API key, the turn stops before it answers", async () => {
  const query = fakeQuery([init({ apiKeySource: "ANTHROPIC_API_KEY" }), delta("should never show"), success()]);
  const events = await collect(runChatTurn({ prompt: "hi", query }));
  const done = events.at(-1);
  assert.equal(done.type, "done");
  assert.equal(done.ok, false);
  assert.match(done.error, /API key/);
  assert.ok(!events.some((e) => e.type === "text"));
  assert.equal(query.closed, 1, "the Claude Code process is closed");
});

test("Stop aborts the turn, keeps what had streamed and closes Claude Code", async () => {
  const controller = new AbortController();
  const query = fakeQuery([init(), delta("Partial ")], { hang: true });
  const events = [];
  for await (const event of runChatTurn({ prompt: "write ten captions", signal: controller.signal, query })) {
    events.push(event);
    if (event.type === "text") controller.abort();
  }
  const done = events.at(-1);
  assert.equal(done.stopped, true);
  assert.equal(done.ok, false);
  assert.equal(done.error, "");
  assert.equal(done.text, "Partial ");
  assert.equal(query.closed, 1);
});

test("a failed turn says why in plain words; a lost session is flagged so the next turn starts fresh", async () => {
  const limited = await collect(runChatTurn({
    prompt: "hi",
    query: fakeQuery([init(), { type: "assistant", parent_tool_use_id: null, error: "rate_limit", message: { content: [] } }, { type: "result", subtype: "error_during_execution", is_error: true, errors: [], session_id: "sess-1" }])
  }));
  assert.match(limited.at(-1).error, /usage limit/);

  const lost = await collect(runChatTurn({
    prompt: "hi",
    sessionId: "gone",
    query: fakeQuery([{ type: "result", subtype: "error_during_execution", is_error: true, errors: ["No conversation found"], startup_failure_reason: "resume_target_not_found" }])
  }));
  assert.equal(lost.at(-1).resumeLost, true);
  assert.match(lost.at(-1).error, /starts it fresh/);

  const crashed = await collect(runChatTurn({ prompt: "hi", query: () => { throw new Error("spawn ENOENT"); } }));
  assert.match(crashed.at(-1).error, /did not start/);
});

test("an empty message never starts Claude Code", async () => {
  const query = fakeQuery([success()]);
  const events = await collect(runChatTurn({ prompt: "   ", query }));
  assert.equal(events.length, 1);
  assert.match(events[0].error, /Type a message/);
  assert.equal(query.calls.length, 0);
});

// ---------------------------------------------------------------------------
// Sign-in status
// ---------------------------------------------------------------------------

function fakeSdk(account, models = [{ value: "default", displayName: "Default (recommended)", description: "Opus 5.5" }]) {
  const sdk = async () => ({
    query: ({ options }) => {
      sdk.options = options;
      return {
        accountInfo: async () => account,
        supportedModels: async () => models,
        close: () => {
          sdk.closed = (sdk.closed || 0) + 1;
        }
      };
    }
  });
  return sdk;
}

test("status: a Claude plan is ready to chat; the check sends no prompt and closes Claude Code", async () => {
  __resetChatStatusForTests();
  const sdk = fakeSdk({ email: "me@example.com", organization: "Example", subscriptionType: "Claude Team", apiProvider: "firstParty" });
  const status = await chatStatus({ sdk });
  assert.equal(status.available, true);
  assert.equal(status.signedIn, true);
  assert.equal(status.account.plan, "Claude Team");
  assert.deepEqual(status.models, [{ value: "default", name: "Default (recommended)", description: "Opus 5.5" }]);
  assert.equal(sdk.closed, 1);
  assert.equal(sdk.options.persistSession, false);
  assert.ok(!("ANTHROPIC_API_KEY" in sdk.options.env));
  // Cached until refreshed.
  const other = fakeSdk({});
  assert.equal((await chatStatus({ sdk: other })).signedIn, true);
  assert.equal((await chatStatus({ sdk: other, refresh: true })).signedIn, false);
});

test("status: signed in with an API key, or not at all, is not ready, and says how to fix it", async () => {
  __resetChatStatusForTests();
  const keyed = await chatStatus({ refresh: true, sdk: fakeSdk({ email: "me@example.com", apiKeySource: "/login managed key" }) });
  assert.equal(keyed.signedIn, false);
  assert.match(keyed.error, /API key/);
  const none = await chatStatus({ refresh: true, sdk: fakeSdk({}) });
  assert.equal(none.signedIn, false);
  assert.match(none.error, /\/login/);
  const missing = await chatStatus({ refresh: true, sdk: async () => { throw new Error("Cannot find package"); } });
  assert.equal(missing.available, false);
  assert.match(missing.error, /npm install/);
});

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

test("chat history: threads are per desk, keep their session, and delete with their messages", async () => {
  const desk = { teamId: store.LOCAL_TEAM, tenantId: "dgtl-group" };
  const other = { teamId: store.LOCAL_TEAM, tenantId: "dmtv" };
  const thread = await store.createChatThread({ ...desk, title: "  What moved in\nToronto this week?", model: "default" });
  assert.equal(thread.title, "What moved in");
  assert.equal(thread.sessionId, null);

  await store.addChatMessage({ ...desk, threadId: thread.id, role: "user", text: "What moved?" });
  await store.addChatMessage({ ...desk, threadId: thread.id, role: "assistant", text: "Drake.", tools: [{ name: "WebSearch", query: "q" }], model: "claude-opus-5-5", costUsd: 0.0123, durationMs: 1800.4 });
  const withSession = await store.setChatThreadSession({ ...desk, id: thread.id, sessionId: "sess-1", model: "opus" });
  assert.equal(withSession.sessionId, "sess-1");
  assert.equal(withSession.model, "opus");

  const messages = await store.listChatMessages({ ...desk, threadId: thread.id });
  assert.deepEqual(messages.map((m) => m.role), ["user", "assistant"]);
  assert.equal(messages[1].costUsd, 0.0123);
  assert.equal(messages[1].durationMs, 1800);
  assert.deepEqual(messages[1].tools, [{ name: "WebSearch", query: "q" }]);

  // Another desk sees none of it.
  assert.deepEqual(await store.listChatThreads(other), []);
  assert.equal(await store.getChatThread({ ...other, id: thread.id }), null);
  assert.deepEqual(await store.listChatMessages({ ...other, threadId: thread.id }), []);
  await assert.rejects(store.addChatMessage({ ...other, threadId: thread.id, role: "user", text: "x" }), /Chat not found/);
  assert.equal(await store.deleteChatThread({ ...other, id: thread.id }), false);

  assert.equal((await store.listChatThreads(desk)).length, 1);
  assert.equal(await store.deleteChatThread({ ...desk, id: thread.id }), true);
  assert.deepEqual(await store.listChatMessages({ ...desk, threadId: thread.id }), []);
  const { rows } = await db.query("select count(*)::int as n from culture_chat_messages where thread_id = $1", [thread.id]);
  assert.equal(rows[0].n, 0);
});

test("a long first message makes a short title", () => {
  assert.equal(store.chatTitle("x".repeat(100)).length, 60);
  assert.equal(store.chatTitle("   "), "New chat");
});

// ---------------------------------------------------------------------------
// Desk tools: make graphics and send them to Review, never past it
// ---------------------------------------------------------------------------

// An article has the same gate as a graphic: the chat writes it, a person approves and publishes it.
const REVIEW_GATE = ["culture_review", "culture_export", "culture_review_article", "culture_publish_article"];
const NEVER_FROM_CHAT = [
  ...REVIEW_GATE,
  "culture_set_desk_enabled",
  "culture_add_sources",
  "culture_update_source",
  "culture_import_design_system",
  "culture_preview_design_system",
  "culture_design_system_draft",
  "culture_remove_design_system",
  "culture_refresh_fonts",
  "culture_pull"
];

test("with a desk, a turn adds exactly the desk tools: no approve, export, sources, design systems or pull", () => {
  const fakeServer = { type: "sdk", name: DESK_SERVER, instance: {} };
  const options = chatOptions({ systemPrompt: "x", env: {}, cwd: scratch, deskServer: fakeServer });
  assert.deepEqual(options.tools, ["WebSearch"], "Claude Code's own tools stay WebSearch only");
  assert.deepEqual(options.allowedTools, ["WebSearch", ...CHAT_DESK_TOOLS.map(deskToolName)]);
  assert.deepEqual(Object.keys(options.mcpServers), [DESK_SERVER]);
  assert.equal(options.mcpServers[DESK_SERVER], fakeServer);
  assert.equal(options.strictMcpConfig, true);
  assert.equal(options.permissionMode, "dontAsk");
  assert.deepEqual(chatAllowedTools(), ["WebSearch"]);
  for (const name of NEVER_FROM_CHAT) assert.ok(!CHAT_DESK_TOOLS.includes(name), `${name} stays out of the chat`);
  for (const name of CHAT_DESK_TOOLS) assert.ok(TOOLS.some((t) => t.name === name), `${name} is an MCP server tool`);
  assert.deepEqual([...CHAT_WRITE_TOOLS].sort(), ["culture_edit_captions", "culture_import_link", "culture_package_item", "culture_write_article"]);
  // The whole list, pinned: widening it is the owner's decision (articles were added on 2026-12-21).
  assert.deepEqual([...CHAT_DESK_TOOLS], ["culture_desk", "culture_items", "culture_graphics", "culture_view_graphic", "culture_import_link", "culture_package_item", "culture_edit_captions", "culture_articles", "culture_write_article"]);
});

test("the desk server loads its tools up front and outlasts a slow import", () => {
  const sdk = fakeDeskSdk();
  const server = deskMcpServer(sdk, "dgtl-group");
  assert.equal(sdk.server.name, DESK_SERVER);
  assert.equal(sdk.server.alwaysLoad, true, "no tool search in the chat to find deferred tools");
  assert.ok(server.timeout >= 300_000 && server.timeout === DESK_TOOL_TIMEOUT_MS);
  assert.deepEqual(sdk.server.tools.map((t) => t.name), [...CHAT_DESK_TOOLS]);
  for (const t of sdk.server.tools) {
    assert.ok(!("desk" in t.shape), `${t.name} takes no desk: it is pinned`);
  }
  assert.ok(!("save_dir" in sdk.server.tools.find((t) => t.name === "culture_view_graphic").shape), "a graphic is never written to a folder from the chat");
});

function fakeDeskSdk() {
  const sdk = {
    createSdkMcpServer: (options) => {
      sdk.server = options;
      return { type: "sdk", name: options.name, instance: {} };
    },
    tool: (name, description, shape, handler) => ({ name, description, shape, handler })
  };
  return sdk;
}

/** A stand-in for the app's API, reached the way the tools reach the real one: <data dir>/mcp.json and the bearer token. */
async function fakeApp() {
  const token = "t".repeat(40);
  const calls = [];
  const assets = {
    "dgtl-group": [
      { id: "a-review", itemId: "i1", status: "needs_review", assetType: "post", title: "In review", captions: { instagram: "old" } },
      { id: "a-approved", itemId: "i1", status: "approved", assetType: "post", title: "Approved", captions: { instagram: "signed off" } }
    ],
    dmtv: [{ id: "a-dmtv", itemId: "i9", status: "needs_review", assetType: "post", title: "Another desk" }]
  };
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const url = new URL(req.url, "http://127.0.0.1");
    calls.push({ method: req.method, path: url.pathname, tenantId: url.searchParams.get("tenantId"), auth: req.headers.authorization, body: body ? JSON.parse(body) : undefined });
    const send = (status, data) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(data));
    };
    if (req.headers.authorization !== `Bearer ${token}`) return send(401, { error: "no" });
    const tenant = url.searchParams.get("tenantId");
    if (req.method === "GET" && url.pathname === "/api/desks") {
      return send(200, { desks: [{ id: "dgtl-group", name: "DGTL Group", enabled: true }, { id: "dmtv", name: "DMTV", enabled: true }] });
    }
    if (url.pathname === "/api/articles") {
      if (req.method === "GET") return send(200, { journal: tenant === "dgtl-group" ? { name: "The Journal", url: "https://j.example/", sections: [] } : null, articles: [] });
      return send(201, { created: true, url: "https://j.example/a/", check: null, article: { id: "r1", slug: "a", status: "needs_review", title: "A", payload: { words: 400, sources: [{}] } } });
    }
    if (req.method === "GET" && url.pathname === "/api/assets") return send(200, { assets: assets[tenant] || [] });
    if (req.method === "POST" && url.pathname === "/api/items") {
      return send(201, { recommendation: "package", item: { id: "i2", title: "Imported", status: "draft_ready" }, packaged: { franchise: "Signal", assets: [{ id: "n1", status: "needs_review", assetType: "post" }, { id: "n2", status: "needs_review", assetType: "carousel" }] } });
    }
    const patch = /^\/api\/assets\/([^/]+)$/.exec(url.pathname);
    if (req.method === "PATCH" && patch) return send(200, { asset: { ...assets[tenant].find((a) => a.id === patch[1]), captions: JSON.parse(body).captions } });
    const render = /^\/api\/assets\/([^/]+)\/render$/.exec(url.pathname);
    if (req.method === "GET" && render) {
      res.writeHead(200, { "content-type": "image/png", "x-slide-count": "1" });
      return res.end(Buffer.from("png"));
    }
    return send(404, { error: `no route ${req.method} ${url.pathname}` });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  writeFileSync(path.join(scratch, "mcp.json"), JSON.stringify({ port: server.address().port, token }));
  return { calls, close: () => new Promise((resolve) => server.close(resolve)) };
}

const byName = (tenantId) => Object.fromEntries(deskTools(tenantId).map((t) => [t.name, t]));

test("desk tools are pinned: every call goes to the chat's desk, whatever desk Claude names", async () => {
  const app = await fakeApp();
  try {
    const tools = byName("dgtl-group");
    const result = await callDeskTool(tools.culture_import_link, { url: "https://example.com/story", desk: "dmtv" });
    assert.ok(!result.isError, result.content[0].text);
    const imported = JSON.parse(result.content[0].text);
    assert.equal(imported.desk, "dgtl-group");
    assert.equal(imported.graphics.length, 2);
    const post = app.calls.find((c) => c.method === "POST" && c.path === "/api/items");
    assert.equal(post.tenantId, "dgtl-group");
    assert.equal(post.body.url, "https://example.com/story");
    assert.ok(app.calls.every((c) => c.auth === `Bearer ${"t".repeat(40)}`), "through the app's API with its token");
    assert.ok(!app.calls.some((c) => c.tenantId === "dmtv"), "never the other desk");
  } finally {
    await app.close();
  }
});

test("every desk can hold articles, but the chat still writes them only on a desk with a journal", async () => {
  const app = await fakeApp();
  try {
    const refused = await callDeskTool(byName("dmtv").culture_write_article, { item_id: "i9", title: "x" });
    assert.equal(refused.isError, true);
    assert.match(refused.content[0].text, /no journal.*Podcast tab/);
    assert.ok(!app.calls.some((c) => c.method === "POST"), "nothing was written");
    const saved = await callDeskTool(byName("dgtl-group").culture_write_article, { item_id: "i1", title: "x" });
    assert.ok(!saved.isError, saved.content[0].text);
    assert.equal(app.calls.find((c) => c.method === "POST").body.writtenBy, "chat");
  } finally {
    await app.close();
  }
});

test("captions change only on a graphic still in Review, and only on this desk", async () => {
  const app = await fakeApp();
  try {
    const tools = byName("dgtl-group");
    const approved = await callDeskTool(tools.culture_edit_captions, { id: "a-approved", captions: { instagram: "sneaky" } });
    assert.equal(approved.isError, true);
    assert.match(approved.content[0].text, /approved/);
    const foreign = await callDeskTool(tools.culture_edit_captions, { id: "a-dmtv", captions: { instagram: "x" } });
    assert.equal(foreign.isError, true);
    assert.match(foreign.content[0].text, /not on this desk/);
    assert.ok(!app.calls.some((c) => c.method === "PATCH"), "nothing was written");

    const ok = await callDeskTool(tools.culture_edit_captions, { id: "a-review", captions: { instagram: "new" } });
    assert.ok(!ok.isError, ok.content[0].text);
    const write = app.calls.find((c) => c.method === "PATCH");
    assert.equal(write.path, "/api/assets/a-review");
    assert.equal(write.tenantId, "dgtl-group");
    assert.deepEqual(write.body, { captions: { instagram: "new" } });
  } finally {
    await app.close();
  }
});

test("Claude can look at this desk's graphics, not another desk's, and never saves them to disk", async () => {
  const app = await fakeApp();
  try {
    const tools = byName("dgtl-group");
    const foreign = await callDeskTool(tools.culture_view_graphic, { id: "a-dmtv" });
    assert.equal(foreign.isError, true);
    assert.ok(!app.calls.some((c) => c.path.endsWith("/render")));
    const seen = await callDeskTool(tools.culture_view_graphic, { id: "a-review", save_dir: scratch });
    assert.ok(!seen.isError, seen.content[0].text);
    assert.equal(seen.content[1].type, "image");
    assert.equal(JSON.parse(seen.content[0].text).saved, undefined, "save_dir is dropped");
  } finally {
    await app.close();
  }
});

const deskInit = (fields = {}) => init({ tools: ["WebSearch", ...CHAT_DESK_TOOLS.map(deskToolName)], mcp_servers: [{ name: DESK_SERVER, status: "connected" }], ...fields });

test("a turn with a desk: Claude imports a link, the log shows it, and done says the desk changed", async () => {
  const sdk = fakeDeskSdk();
  const query = fakeQuery([
    deskInit(),
    { type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "tool_use", id: "u1", name: deskToolName("culture_import_link"), input: { url: "https://example.com/story" } }] } },
    { type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "u1", content: [{ type: "text", text: JSON.stringify({ desk: "dgtl-group", graphics: [{ id: "n1" }, { id: "n2" }] }) }] }] } },
    blockStart(),
    delta("Made two graphics. They are waiting in Review."),
    success()
  ]);
  const events = await collect(runChatTurn({ prompt: "make posts from https://example.com/story", settings, tenantId: "dgtl-group", query, sdk }));

  const [call] = query.calls;
  assert.deepEqual(Object.keys(call.options.mcpServers), [DESK_SERVER]);
  assert.deepEqual(call.options.allowedTools, ["WebSearch", ...CHAT_DESK_TOOLS.map(deskToolName)]);
  assert.match(call.options.systemPrompt, /waits in Review/);
  assert.match(call.options.systemPrompt, /cannot approve, reject, export, publish or post/);
  assert.match(call.options.systemPrompt, /culture_write_article saves a long-form article[\s\S]*never invent a figure, a quote or a name/);
  assert.ok(call.options.maxTurns >= 16, "room for search, import, look and edit in one turn");

  const tool = events.find((e) => e.type === "tool");
  assert.deepEqual(tool, { type: "tool", name: "culture_import_link", desk: true, query: "https://example.com/story" });
  const result = events.find((e) => e.type === "tool_result");
  assert.deepEqual(result, { type: "tool_result", index: 0, ok: true, result: "2 graphics waiting in Review" });
  const done = events.at(-1);
  assert.equal(done.ok, true);
  assert.equal(done.deskChanged, true);
  assert.deepEqual(done.tools, [{ name: "culture_import_link", desk: true, query: "https://example.com/story", ok: true, result: "2 graphics waiting in Review" }]);
});

test("a desk tool that fails is shown as failed and changes nothing", async () => {
  const query = fakeQuery([
    deskInit(),
    { type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "tool_use", id: "u1", name: deskToolName("culture_edit_captions"), input: { id: "a-approved", captions: { x: "y" } } }] } },
    { type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "u1", is_error: true, content: "That graphic is approved. From the chat, captions only change on graphics still in Review." }] } },
    success()
  ]);
  const events = await collect(runChatTurn({ prompt: "fix the caption", tenantId: "dgtl-group", query, sdk: fakeDeskSdk() }));
  const result = events.find((e) => e.type === "tool_result");
  assert.equal(result.ok, false);
  assert.match(result.result, /approved/);
  assert.equal(events.at(-1).deskChanged, false);
});

test("if Claude Code offers any other tool or MCP server, the turn stops before it answers", async () => {
  for (const extra of [{ tools: ["WebSearch", ...CHAT_DESK_TOOLS.map(deskToolName), "Bash"] }, { mcp_servers: [{ name: DESK_SERVER, status: "connected" }, { name: "github", status: "connected" }] }, { tools: ["WebSearch", deskToolName("culture_export")] }]) {
    const query = fakeQuery([deskInit(extra), delta("should never show"), success()]);
    const events = await collect(runChatTurn({ prompt: "hi", tenantId: "dgtl-group", query, sdk: fakeDeskSdk() }));
    const done = events.at(-1);
    assert.equal(done.ok, false);
    assert.match(done.error, /does not allow/);
    assert.ok(!events.some((e) => e.type === "text"));
    assert.equal(query.closed, 1);
  }
  // Without a desk, even the desk tools are strays.
  const query = fakeQuery([deskInit(), delta("no"), success()]);
  const events = await collect(runChatTurn({ prompt: "hi", query }));
  assert.match(events.at(-1).error, /does not allow/);
});
