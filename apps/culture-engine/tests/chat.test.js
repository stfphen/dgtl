// The Chat tab: Claude on this Mac's Claude sign-in through the Agent SDK.
// No test starts Claude Code: `query` and the SDK are fakes, and the history
// runs against real SQL (PGlite, every migration).

import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { applySchema } from "../lib/db.js";
import {
  CHAT_TOOLS,
  __resetChatStatusForTests,
  chatEnv,
  chatOptions,
  chatStatus,
  chatSystemPrompt,
  isSubscription,
  runChatTurn
} from "../lib/chat.js";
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

test("a turn runs with web search only, no permission bypass, no settings, hooks, skills or MCP, prompts verbatim", () => {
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
