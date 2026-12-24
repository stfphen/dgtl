// Culture Engine — Chat: Claude on this Mac's own Claude sign-in.
//
// The Chat tab talks to Claude through the Claude Agent SDK, which runs the
// Claude Code binary it bundles. That binary signs in the way `claude` in a
// terminal does: the claude.ai login saved by `claude` → /login (a Pro, Max,
// Team or Enterprise plan), or CLAUDE_CODE_OAUTH_TOKEN from `claude
// setup-token`. Turns count against that plan's usage limits; no API key and
// no per-token bill.
//
// Subscription only, never a key. The pipeline's API key (lib/ai.js) is
// stripped from the binary's environment, and a turn that still reports an
// API-key source is stopped before it answers. Nothing here falls back to a
// key: no sign-in means no chat.
//
// Personal use on one Mac only. Anthropic does not allow third-party products
// to offer claude.ai login or its rate limits to their users, so this path must
// never move into platform/, a hosted server or anything a tenant uses. Here it
// is one person's own sign-in, on their own Mac, behind the 127.0.0.1 guard.
//
// Locked down to conversation, web search and the open desk's own tools:
//   - the only built-in tool is WebSearch (it searches on Anthropic's side; no
//     file, shell or fetch tool on this Mac), and anything else is denied
//   - one MCP server, in this process: the desk tools (lib/chatTools.js), pinned
//     to the chat's desk. They can make graphics and send them to Review; they
//     cannot approve, export or post. No other MCP server, no settings files, no
//     CLAUDE.md, no skills, no hooks
//   - a turn whose Claude Code reports any other tool or server stops before it
//     answers, as one on an API key does
//   - prompts go in verbatim: no slash commands, no @file expansion
//   - it runs in ~/.culture-engine/chat, an empty folder, so its sessions sit
//     apart from your other Claude Code projects
// Each chat is one Claude Code session; the next turn resumes it by id.

import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { CHAT_DESK_TOOLS, CHAT_WRITE_TOOLS, DESK_SERVER, deskMcpServer, deskToolName, isDeskTool, shortToolName } from "./chatTools.js";
import { APP_ROOT, dataDir, isPortable } from "./paths.js";

/** Claude Code's own tools the chat may use. The desk tools come on top, through DESK_SERVER. */
export const CHAT_TOOLS = ["WebSearch"];
export const CHAT_MAX_PROMPT = 20_000;
// Room for a search, an import, a look at the graphics and a caption rewrite in one turn.
const MAX_AGENT_TURNS = 24;
const STATUS_TTL_MS = 10 * 60_000;

// Variables that would move the binary off the subscription: an API key or
// bearer token outranks the login, a base URL would send the login's token to
// another host, and the provider switches route to a cloud account.
const OFF_SUBSCRIPTION = /^(ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|ANTHROPIC_BASE_URL|CLAUDE_CODE_USE_[A-Z0-9_]+)$/;
// Other services' keys the server reads from .env: the chat has no use for them.
const OTHER_KEYS = /^(INSTAGRAM_ACCESS_TOKEN|UNSPLASH_ACCESS_KEY)$/;

function appVersion() {
  try {
    return JSON.parse(readFileSync(path.join(APP_ROOT, "package.json"), "utf8")).version || "0";
  } catch {
    return "0";
  }
}

function readTokenFile(file) {
  try {
    return readFileSync(file, "utf8").split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith("#")) || "";
  } catch {
    return "";
  }
}

/**
 * The environment for the Claude Code binary: this process's, minus anything
 * that would sign in with something other than the subscription. A token from
 * `claude setup-token` can sit in ~/.culture-engine/oauth-token.txt for a Mac
 * where `claude` is not signed in; the saved login is used otherwise.
 */
export function chatEnv(base = process.env, { tokenFile = path.join(dataDir(), "oauth-token.txt") } = {}) {
  const env = {};
  for (const [key, value] of Object.entries(base)) if (!OFF_SUBSCRIPTION.test(key) && !OTHER_KEYS.test(key)) env[key] = value;
  if (!env.CLAUDE_CODE_OAUTH_TOKEN) {
    const token = tokenFile ? readTokenFile(tokenFile) : "";
    if (token) env.CLAUDE_CODE_OAUTH_TOKEN = token;
  }
  // Names this app in Claude Code's User-Agent.
  return { ...env, CLAUDE_AGENT_SDK_CLIENT_APP: `culture-engine/${appVersion()}` };
}

/** The empty folder chats run in. */
export function chatDir() {
  const dir = path.join(dataDir(), "chat");
  mkdirSync(dir, { recursive: true });
  return dir;
}

const DESK_TOOL_BRIEF = [
  "",
  "You can also work the desk with its own tools:",
  "- culture_desk, culture_items and culture_graphics read the desk, its stories and its review queue; culture_view_graphic shows you a graphic.",
  "- culture_import_link brings a story in from a link and makes graphics for it; culture_package_item makes graphics for a story already on the desk; culture_edit_captions rewrites the captions on a graphic that is still in Review.",
  "- On a desk with a journal, culture_articles reads its articles and culture_write_article saves a long-form article about one story. Before you write one: read the story, then search the web for what else is known and read what you find. State only what a source supports, name every source, and never invent a figure, a quote or a name. A desk with no journal refuses the tool; say so and offer graphics instead.",
  "- Everything you make waits in Review for the editor. You cannot approve, reject, export, publish or post, so never say a graphic or an article is approved, scheduled, published or posted.",
  "- Bring in a link only when the editor gave it to you or agreed to it, never one you came across in a search on your own.",
  "- After you make or change graphics or an article, say what you made (the series and titles, or the headline) and that it is waiting in Review."
];

/** The desk's brief, so answers fit its lane, audience and voice. */
export function chatSystemPrompt(settings, { deskTools = false } = {}) {
  const lines = [
    "You are the research and writing assistant inside the Culture Engine, a local Mac app an editor uses to find culture stories in a desk's lane and turn the best of them into social graphics.",
    "You are talking with that editor in the app's chat. Help them check what happened, find angles, draft hooks, captions and headlines, and think through what to post.",
    "Use web search when an answer depends on recent events, and name the outlets you relied on. Say so when you are not sure; never invent a quote, a number or a source.",
    "Write plain text for a terminal-style window: short paragraphs and simple '-' lists, no tables, no headings."
  ];
  if (settings) {
    const desk = settings.brand?.name || settings.desk || "this desk";
    lines.push("", `The editor is working on the ${desk} desk.`);
    if (settings.lane) lines.push(`Lane: ${settings.lane}`);
    if (settings.audience) lines.push(`Audience: ${settings.audience}`);
    if (settings.voice) lines.push(`Voice: ${settings.voice}`);
    if (settings.categories?.length) lines.push(`Categories: ${settings.categories.join(", ")}`);
    if (settings.brand?.handle) lines.push(`Handle: ${settings.brand.handle}`);
  }
  if (deskTools) lines.push(...DESK_TOOL_BRIEF);
  return lines.join("\n");
}

/** Every tool name a turn may use: WebSearch, plus the desk tools when the turn has its desk server. */
export function chatAllowedTools({ desk = false } = {}) {
  return [...CHAT_TOOLS, ...(desk ? CHAT_DESK_TOOLS.map(deskToolName) : [])];
}

/** Every option a chat turn runs with. Pure, so the tests can pin the lockdown. */
export function chatOptions({ model, systemPrompt, resume, abortController, deskServer, env = chatEnv(), cwd = chatDir() } = {}) {
  return {
    cwd,
    env,
    ...(model && model !== "default" ? { model } : {}),
    ...(resume ? { resume } : {}),
    ...(abortController ? { abortController } : {}),
    systemPrompt,
    tools: [...CHAT_TOOLS],
    allowedTools: chatAllowedTools({ desk: Boolean(deskServer) }),
    // Anything not pre-approved above is denied; nobody is asked.
    permissionMode: "dontAsk",
    permissionPrompts: "none",
    settingSources: [],
    settings: { disableAllHooks: true, disableSkillShellExecution: true },
    skills: [],
    mcpServers: deskServer ? { [DESK_SERVER]: deskServer } : {},
    strictMcpConfig: true,
    verbatimPrompts: true,
    includePartialMessages: true,
    maxTurns: MAX_AGENT_TURNS
  };
}

const NOT_INCLUDED = "Chat isn't included in this copy of the Culture Engine. Everything else works without it.";

// The portable copy never loads the SDK, even if one can be found: this chat is for the
// owner's own sign-in on the owner's own Mac, never for an app given to someone else.
const loadSdk = async () => {
  if (isPortable()) throw new Error(NOT_INCLUDED);
  return import("@anthropic-ai/claude-agent-sdk");
};

// ---------------------------------------------------------------------------
// Sign-in status
// ---------------------------------------------------------------------------

let statusCache = null;

/**
 * Who Claude Code is signed in as, and the models that sign-in can use. Asking
 * starts the binary without sending a prompt (no usage), which takes a few
 * seconds, so the answer is kept for ten minutes unless `refresh` is set.
 */
export async function chatStatus({ refresh = false, sdk = loadSdk } = {}) {
  if (!refresh && statusCache && Date.now() - statusCache.at < STATUS_TTL_MS) return statusCache.value;
  const value = await readStatus(sdk);
  statusCache = { at: Date.now(), value };
  return value;
}

export function __resetChatStatusForTests() {
  statusCache = null;
}

/** Signed in to a Claude plan, not to an API key or a cloud provider. */
export function isSubscription(account) {
  if (!account) return false;
  if (account.apiKeySource && account.apiKeySource !== "none") return false;
  if (account.apiProvider && account.apiProvider !== "firstParty") return false;
  return Boolean(account.subscriptionType || account.tokenSource || account.email);
}

async function readStatus(sdk) {
  let mod;
  try {
    mod = await sdk();
  } catch {
    return { available: false, signedIn: false, error: isPortable() ? NOT_INCLUDED : "The Claude Agent SDK is not installed. Run npm install in apps/culture-engine." };
  }
  let release;
  const idle = (async function* () {
    await new Promise((resolve) => (release = resolve));
  })();
  const q = mod.query({ prompt: idle, options: { ...chatOptions({ systemPrompt: chatSystemPrompt() }), persistSession: false } });
  try {
    const account = await withTimeout(q.accountInfo(), 30_000, "Claude Code did not answer.");
    const models = await withTimeout(q.supportedModels(), 30_000, "Claude Code did not list its models.").catch(() => []);
    const signedIn = isSubscription(account);
    return {
      available: true,
      signedIn,
      account: {
        email: account.email || "",
        organization: account.organization || "",
        plan: account.subscriptionType || "",
        tokenSource: account.tokenSource || "",
        apiKeySource: account.apiKeySource || "",
        provider: account.apiProvider || ""
      },
      models: (models || []).map((m) => ({ value: m.value, name: m.displayName, description: m.description || "" })),
      error: signedIn ? "" : notSignedInMessage(account)
    };
  } catch (error) {
    return { available: true, signedIn: false, error: friendly(error?.message) };
  } finally {
    try {
      q.close();
    } catch {
      // already gone
    }
    release?.();
  }
}

function notSignedInMessage(account) {
  if (account?.apiKeySource && account.apiKeySource !== "none") {
    return `Claude Code is signed in with an API key (${account.apiKeySource}), not a Claude plan. In Terminal run claude, then /login and choose your Claude account.`;
  }
  if (account?.apiProvider && account.apiProvider !== "firstParty") {
    return `Claude Code is set up for ${account.apiProvider}, not a Claude plan. Chat only runs on a Claude subscription.`;
  }
  return "Claude Code is not signed in on this Mac. In Terminal run claude, then /login and choose your Claude account.";
}

function withTimeout(promise, ms, message) {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
      timer.unref?.();
    })
  ]);
}

const ERRORS = {
  authentication_failed: "Claude Code's sign-in failed. In Terminal run claude, then /login.",
  oauth_org_not_allowed: "Your organization does not allow this sign-in to use Claude Code.",
  account_on_hold: "Your Claude account is on hold.",
  verification_required: "Your Claude account needs verifying. Open claude.ai.",
  billing_error: "Your Claude plan has a billing problem. Open claude.ai.",
  rate_limit: "You have hit your Claude plan's usage limit. It resets on its own; try again later.",
  overloaded: "Claude is overloaded right now. Try again in a minute.",
  model_not_found: "Your plan does not include that model. Pick another one.",
  server_error: "Claude had a server error. Try again.",
  max_output_tokens: "The answer hit the length limit and stopped."
};

function friendly(message) {
  const text = String(message || "").trim();
  if (!text) return "Claude Code stopped without saying why.";
  if (/ENOENT|spawn/i.test(text)) return "The Claude Code binary did not start. Run npm install in apps/culture-engine.";
  return text.slice(0, 400);
}

// ---------------------------------------------------------------------------
// One turn
// ---------------------------------------------------------------------------

function describeTool(block) {
  const input = block.input || {};
  if (isDeskTool(block.name)) {
    const name = shortToolName(block.name);
    return { name, desk: true, query: deskToolDetail(name, input).slice(0, 200) };
  }
  return { name: block.name, query: String(input.query || input.url || "").slice(0, 200) };
}

function deskToolDetail(name, input) {
  if (name === "culture_import_link") return String(input.url || "");
  if (name === "culture_package_item") return String(input.item_id || "");
  if (name === "culture_edit_captions") return Object.keys(input.captions || {}).join(", ");
  if (name === "culture_write_article") return String(input.title || "");
  if (name === "culture_view_graphic") return Number(input.slide) > 1 ? `slide ${input.slide}` : "";
  if (name === "culture_items" || name === "culture_graphics") return String(input.status || "");
  return "";
}

const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** A desk tool's result in a few words for the chat log; the full result went to Claude. */
function deskResultSummary(name, block) {
  const content = block.content;
  const text = typeof content === "string" ? content : (Array.isArray(content) ? content.find((c) => c?.type === "text")?.text : "") || "";
  if (block.is_error) return text.split("\n")[0].slice(0, 200) || "It failed.";
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    return "";
  }
  if (name === "culture_import_link") {
    if (data.duplicate) return "already on the desk";
    const n = data.graphics?.length || 0;
    return n ? `${plural(n, "graphic")} waiting in Review` : data.recommendation ? `scored: ${data.recommendation}` : "";
  }
  if (name === "culture_package_item") return `${plural(data.graphics?.length || 0, "graphic")} waiting in Review`;
  if (name === "culture_edit_captions") return "captions saved";
  if (name === "culture_write_article") return `article waiting in Review (${data.article?.words || 0} words, ${plural(data.article?.sources || 0, "source")})`;
  if (name === "culture_articles") return data.article ? "read an article" : plural(data.count ?? 0, "article");
  if (name === "culture_items") return plural(data.total ?? data.items?.length ?? 0, "story");
  if (name === "culture_graphics") return plural(data.total ?? data.graphics?.length ?? 0, "graphic");
  return "";
}

/**
 * Run one turn and yield what the page shows, in order:
 *   { type: "session", sessionId }           the Claude Code session (new or resumed)
 *   { type: "text", text }                   a piece of the answer
 *   { type: "tool", name, query, desk? }     a web search, or a desk tool it called
 *   { type: "tool_result", index, ok, result } how that desk tool went (index into tools)
 *   { type: "limit", status, … }             the plan's usage limit is near or hit
 *   { type: "done", ok, text, deskChanged, … } always last
 * With a tenantId the turn gets that desk's tools. `query` and `sdk` are
 * injectable so the tests never start the binary.
 */
export async function* runChatTurn({ prompt, sessionId, model, settings, tenantId, signal, query, sdk, options: extra } = {}) {
  const text = String(prompt || "").trim();
  const started = Date.now();
  let answer = "";
  let session = sessionId || "";
  let usedModel = "";
  let deskChanged = false;
  const tools = [];
  const pending = new Map(); // tool_use id -> index in tools, for desk tools
  const done = (fields) => ({ type: "done", ok: false, text: answer, tools, deskChanged, sessionId: session, model: usedModel, costUsd: null, durationMs: Date.now() - started, ...fields });

  if (!text) {
    yield done({ error: "Type a message first." });
    return;
  }
  let mod = sdk || null;
  let run = query || mod?.query;
  if (!run || (tenantId && !mod)) {
    try {
      mod = await loadSdk();
      run = run || mod.query;
    } catch {
      if (!run) {
        yield done({ error: isPortable() ? NOT_INCLUDED : "The Claude Agent SDK is not installed. Run npm install in apps/culture-engine." });
        return;
      }
    }
  }
  let deskServer = null;
  if (tenantId && mod?.createSdkMcpServer) {
    try {
      deskServer = deskMcpServer(mod, tenantId);
    } catch (error) {
      console.error("[culture] chat desk tools unavailable:", error);
    }
  }

  const abortController = new AbortController();
  const onAbort = () => abortController.abort();
  if (signal) {
    if (signal.aborted) abortController.abort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  let q = null;
  let apiError = "";
  let finished = false;
  try {
    const options = {
      ...chatOptions({ model, systemPrompt: chatSystemPrompt(settings, { deskTools: Boolean(deskServer) }), resume: sessionId || undefined, abortController, deskServer }),
      ...extra
    };
    const allowed = new Set(options.allowedTools);
    q = run({ prompt: text, options });
    for await (const message of q) {
      if (message.type === "system" && message.subtype === "init") {
        usedModel = message.model || "";
        if (message.session_id && message.session_id !== session) {
          session = message.session_id;
          yield { type: "session", sessionId: session };
        }
        // The last line of defence: whatever the environment said, never answer on a key.
        if (message.apiKeySource && message.apiKeySource !== "none") {
          abortController.abort();
          yield done({ error: `Claude Code picked up an API key (${message.apiKeySource}) instead of your Claude plan, so the chat stopped before answering. Chat only runs on a subscription.` });
          finished = true;
          return;
        }
        // And never with a tool or server it was not given: only WebSearch and this desk's tools.
        const strayTools = Array.isArray(message.tools) ? message.tools.filter((t) => !allowed.has(t)) : [];
        const strayServers = (message.mcp_servers || []).map((s) => s?.name).filter((name) => !(deskServer && name === DESK_SERVER));
        if (strayTools.length || strayServers.length) {
          abortController.abort();
          yield done({ error: `Claude Code offered tools the chat does not allow (${[...strayTools, ...strayServers].slice(0, 6).join(", ")}), so it stopped before answering.` });
          finished = true;
          return;
        }
        continue;
      }
      if (message.type === "stream_event" && !message.parent_tool_use_id) {
        const event = message.event;
        if (event?.type === "content_block_start" && event.content_block?.type === "text" && answer && !answer.endsWith("\n")) {
          answer += "\n\n";
          yield { type: "text", text: "\n\n" };
        } else if (event?.type === "content_block_delta" && event.delta?.type === "text_delta" && event.delta.text) {
          answer += event.delta.text;
          yield { type: "text", text: event.delta.text };
        }
        continue;
      }
      if (message.type === "assistant" && !message.parent_tool_use_id) {
        if (message.error) apiError = ERRORS[message.error] || `Claude Code reported ${message.error}.`;
        for (const block of message.message?.content || []) {
          if (block?.type === "tool_use") {
            const tool = describeTool(block);
            tools.push(tool);
            if (tool.desk && block.id) pending.set(block.id, tools.length - 1);
            yield { type: "tool", ...tool };
          }
        }
        continue;
      }
      if (message.type === "user" && !message.parent_tool_use_id) {
        const content = Array.isArray(message.message?.content) ? message.message.content : [];
        for (const block of content) {
          if (block?.type !== "tool_result" || !pending.has(block.tool_use_id)) continue;
          const index = pending.get(block.tool_use_id);
          pending.delete(block.tool_use_id);
          const tool = tools[index];
          tool.ok = !block.is_error;
          const result = deskResultSummary(tool.name, block);
          if (result) tool.result = result;
          if (tool.ok && CHAT_WRITE_TOOLS.includes(tool.name)) deskChanged = true;
          yield { type: "tool_result", index, ok: tool.ok, result: tool.result || "" };
        }
        continue;
      }
      if (message.type === "rate_limit_event") {
        const info = message.rate_limit_info || {};
        if (info.status && info.status !== "allowed") {
          yield { type: "limit", status: info.status, resetsAt: info.resetsAt || null, window: info.rateLimitType || "", utilization: info.utilization ?? null };
        }
        continue;
      }
      if (message.type === "result") {
        finished = true;
        if (message.session_id) session = message.session_id;
        const ok = message.subtype === "success" && !message.is_error;
        // The streamed text is the answer; the result's own text covers a run that streamed none.
        if (ok && !answer.trim() && typeof message.result === "string") answer = message.result;
        yield done({
          ok,
          text: answer,
          costUsd: typeof message.total_cost_usd === "number" ? message.total_cost_usd : null,
          durationMs: message.duration_ms ?? Date.now() - started,
          error: ok ? "" : apiError || resultError(message),
          resumeLost: message.startup_failure_reason === "resume_target_not_found"
        });
        return;
      }
    }
    if (!finished) {
      finished = true;
      yield done({ stopped: abortController.signal.aborted, error: abortController.signal.aborted ? "" : apiError || "Claude Code ended without an answer." });
    }
  } catch (error) {
    if (!finished) {
      finished = true;
      const stopped = abortController.signal.aborted;
      yield done({ stopped, error: stopped ? "" : apiError || friendly(error?.message) });
    }
  } finally {
    signal?.removeEventListener?.("abort", onAbort);
    if (q && abortController.signal.aborted) {
      try {
        q.close?.();
      } catch {
        // already gone
      }
    }
  }
}

function resultError(message) {
  if (message.subtype === "error_max_turns") return "It ran out of steps before finishing. Ask again, more narrowly.";
  if (message.startup_failure_reason === "resume_target_not_found") return "Claude Code no longer has this chat's history. Your next message starts it fresh.";
  const errors = Array.isArray(message.errors) ? message.errors.filter(Boolean).join(" ") : "";
  return friendly(errors || (message.api_error_status ? `Claude answered with HTTP ${message.api_error_status}.` : `Claude Code stopped (${message.subtype}).`));
}
