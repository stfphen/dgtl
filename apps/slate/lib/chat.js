// Slate — Chat: Claude on this Mac's own Claude sign-in.
//
// The chat talks to Claude through the Claude Agent SDK, which runs the Claude
// Code binary it bundles. That binary signs in the way `claude` in a terminal
// does: the claude.ai login saved by `claude` → /login (a Pro, Max, Team or
// Enterprise plan), or CLAUDE_CODE_OAUTH_TOKEN from `claude setup-token`. Turns
// count against that plan's usage limits; no API key and no per-token bill.
//
// Subscription only, never a key. Every variable that would sign in another
// way is stripped from the binary's environment, and a turn that still reports
// an API-key source is stopped before it answers. Nothing here falls back to a
// key: no sign-in means no chat.
//
// Personal use on one Mac only. Anthropic does not allow third-party products
// to offer claude.ai login or its rate limits to their users, so this path must
// never move into platform/, a hosted server or anything a tenant uses. Here it
// is one person's own sign-in, on their own Mac, behind the 127.0.0.1 guard.
// (The same rule, and the same code, as the Culture Engine's lib/chat.js.)
//
// Locked down to conversation, web search and the open project:
//   - the only built-in tool is WebSearch (it searches on Anthropic's side; no
//     file, shell or fetch tool on this Mac)
//   - the only other tools are Slate's own (lib/chatTools.js): in-process
//     functions that read and write the one project the chat belongs to.
//     Anything not on that list is denied; nobody is asked
//   - no outside MCP servers, no settings files, no CLAUDE.md, no skills, no hooks
//   - prompts go in verbatim: no slash commands, no @file expansion
//   - it runs in ~/.slate/chat, an empty folder, so its sessions sit apart from
//     your other Claude Code projects
// Each chat is one Claude Code session; the next turn resumes it by id.

import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { APP_ROOT, dataDir, isPortable } from "./paths.js";
import { groupNames } from "./shared/layout.js";
import { NODE_TYPES, PROJECT_KINDS, summarize } from "./shared/model.js";

export const CHAT_BUILTIN_TOOLS = ["WebSearch"];
export const CHAT_MAX_PROMPT = 40_000; // a brain dump can be long
const MAX_AGENT_TURNS = 40; // a first draft of a whole project is many tool calls
const STATUS_TTL_MS = 10 * 60_000;
const DIGEST_MAX = 14_000;

// Variables that would move the binary off the subscription: an API key or
// bearer token outranks the login, a base URL would send the login's token to
// another host, and the provider switches route to a cloud account.
const OFF_SUBSCRIPTION = /^(ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|ANTHROPIC_BASE_URL|CLAUDE_CODE_USE_[A-Z0-9_]+)$/;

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
 * `claude setup-token` can sit in ~/.slate/oauth-token.txt for a Mac where
 * `claude` is not signed in; the saved login is used otherwise.
 */
export function chatEnv(base = process.env, { tokenFile = path.join(dataDir(), "oauth-token.txt") } = {}) {
  const env = {};
  for (const [key, value] of Object.entries(base)) if (!OFF_SUBSCRIPTION.test(key)) env[key] = value;
  if (!env.CLAUDE_CODE_OAUTH_TOKEN) {
    const token = tokenFile ? readTokenFile(tokenFile) : "";
    if (token) env.CLAUDE_CODE_OAUTH_TOKEN = token;
  }
  // Names this app in Claude Code's User-Agent.
  return { ...env, CLAUDE_AGENT_SDK_CLIENT_APP: `slate/${appVersion()}` };
}

/** The empty folder chats run in. */
export function chatDir() {
  const dir = path.join(dataDir(), "chat");
  mkdirSync(dir, { recursive: true });
  return dir;
}

// ---------------------------------------------------------------------------
// What Claude is told
// ---------------------------------------------------------------------------

const clip = (value, max) => {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};

/**
 * The project in a page: every node as one line, and the bible's looks in
 * full enough to write against. This is the whole standing context of a turn.
 * It is rebuilt each time, so it is always current, and it stays small because
 * a node's full text is fetched with read_node only when it is needed.
 */
export function projectDigest(project, assets = [], focusNodeId = null) {
  const kind = PROJECT_KINDS.find((k) => k.id === project.kind)?.label || project.kind;
  const lines = [`PROJECT: ${project.title} (${kind})`];
  if (project.logline) lines.push(`LOGLINE: ${clip(project.logline, 400)}`);
  const groups = groupNames(project);
  lines.push("", "CANVAS (id · type · status · title [group]: what it holds)");
  if (!project.nodes.length) lines.push("- empty");
  for (const node of project.nodes) lines.push(`- ${node.id} · ${node.type} · ${node.status} · ${node.title}${groups.get(node.id) ? ` [${groups.get(node.id)}]` : ""}${summarize(node) ? `: ${clip(summarize(node), 150)}` : ""}`);

  const bible = project.nodes.filter((n) => NODE_TYPES[n.type].bible);
  if (bible.length) {
    lines.push("", "BIBLE (each look is reused word for word in every prompt pack that shows it)");
    for (const node of bible) {
      const d = node.data;
      const parts = [d.look ? clip(d.look, 500) : "NO LOOK WRITTEN YET"];
      if (d.wardrobe) parts.push(`wardrobe: ${clip(d.wardrobe, 200)}`);
      if (d.refAssetIds.length) parts.push(`${d.refAssetIds.length} reference image${d.refAssetIds.length === 1 ? "" : "s"}`);
      lines.push(`- ${node.title} (${node.type}, ${node.id}): ${parts.join(" | ")}`);
    }
  }

  if (project.edges.length) {
    const title = new Map(project.nodes.map((n) => [n.id, n.title]));
    lines.push("", `LINKS: ${clip(project.edges.map((e) => `${title.get(e.from)} -> ${title.get(e.to)}`).join("; "), 1200)}`);
  }
  lines.push("", `LIBRARY: ${assets.length} image${assets.length === 1 ? "" : "s"}`);
  const focus = project.nodes.find((n) => n.id === focusNodeId);
  if (focus) lines.push("", `OPEN IN THE WINDOW NOW: ${focus.title} (${focus.type}, ${focus.id}). "This" or "here" most likely means this node.`);

  const digest = lines.join("\n");
  return digest.length > DIGEST_MAX ? `${digest.slice(0, DIGEST_MAX)}\n… (cut short: call get_project for the rest)` : digest;
}

const RULES = [
  "You are the planning partner inside Slate, a local Mac app a creative director uses to take an idea from a brain dump to preproduction: content strategy, proposals, treatments, scripts, character and location bibles, moodboards and storyboards.",
  "The project is a canvas of nodes in four stages. Plan: brief, strategy, note. Write: treatment, script. Bible: character, location, style. Board: moodboard, storyboard. You change the canvas with the slate tools. What you write into the nodes is the work; your chat reply is only the commentary on it.",
  "",
  "How to work:",
  "- When they dump ideas, capture them. Put the raw material into the brief, then build what it implies: the strategy or treatment, the characters and locations, a script, a shot list. Write the first draft without asking permission; they can undo a whole turn with one click. Ask one short question only when the answer would change everything downstream.",
  "- Write real drafts: full sentences and specific images, in Markdown for document nodes. No filler and no placeholders. If something is truly unknown, say exactly what is missing.",
  "- The bible is the single source of truth. A character's, location's or style's look is copied word for word into every image prompt that shows it, so write a look as a precise visual description that would draw the same thing every time: for a person, age, build, face, hair, skin and signature clothing; for a place, architecture, materials, light and time of day; for a style, medium, palette, lighting, lens and texture. Change a look in one place only, on its bible node.",
  "- Before you add a character, location or style, check the canvas for one that already exists and update it instead. Never make a second node for the same thing.",
  "- Storyboard shots name their characters and location by title, and each shot's prompt pack is then compiled from the bible. Describe only what happens and how the camera sees it in a shot; never paste a character's description into a shot.",
  "- The list below is an index, not the content. Use read_node to see a node's full text before you edit it, and update_node to change it.",
  "- The board sorts the cards into areas by itself (Idea, Story, Look, Cast, Places), so never think about positions. Related places, characters or references go together when their names start the same way, 'Hotel, lobby' and 'Hotel, rooftop', or when you give them the same group.",
  "- Link nodes so the canvas shows what feeds what: brief -> treatment -> script -> storyboard.",
  "- You can search the web for references, facts and trends. Name the sources you relied on. Never invent a quote, a number, a credit or a source.",
  "- You cannot see or make images, open files or run anything on this Mac. To get a picture made, point them to the node's prompt pack, which they copy into a generator and drop the result back onto.",
  "",
  "Reply in plain text for a narrow chat panel: a few short sentences on what you made or changed and what you would do next. No headings, no tables, and do not repeat what you wrote into the nodes."
];

export function chatSystemPrompt({ project, assets, focusNodeId } = {}) {
  return project ? `${RULES.join("\n")}\n\n${projectDigest(project, assets, focusNodeId)}` : RULES.join("\n");
}

/**
 * Every option a chat turn runs with. Pure, so the tests can pin the lockdown.
 * `toolNames` are Slate's own tools (mcp__slate__…) served by `mcpServers`.
 */
export function chatOptions({ model, systemPrompt, resume, abortController, env = chatEnv(), cwd = chatDir(), mcpServers = {}, toolNames = [] } = {}) {
  return {
    cwd,
    env,
    ...(model && model !== "default" ? { model } : {}),
    ...(resume ? { resume } : {}),
    ...(abortController ? { abortController } : {}),
    systemPrompt,
    tools: [...CHAT_BUILTIN_TOOLS],
    allowedTools: [...CHAT_BUILTIN_TOOLS, ...toolNames],
    // Anything not pre-approved above is denied; nobody is asked.
    permissionMode: "dontAsk",
    permissionPrompts: "none",
    settingSources: [],
    settings: { disableAllHooks: true, disableSkillShellExecution: true },
    skills: [],
    mcpServers,
    strictMcpConfig: true,
    verbatimPrompts: true,
    includePartialMessages: true,
    maxTurns: MAX_AGENT_TURNS
  };
}

const NOT_INCLUDED = "Chat isn't included in this copy of Slate. Everything else works without it.";

// The portable copy never loads the SDK, even if one can be found: this chat is for the
// owner's own sign-in on the owner's own Mac, never for an app given to someone else.
export const loadSdk = async () => {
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
    return { available: false, signedIn: false, error: isPortable() ? NOT_INCLUDED : "The Claude Agent SDK is not installed. Run npm install in the Slate folder." };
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
  if (/ENOENT|spawn/i.test(text)) return "The Claude Code binary did not start. Run npm install in the Slate folder.";
  return text.slice(0, 400);
}

// ---------------------------------------------------------------------------
// One turn
// ---------------------------------------------------------------------------

/**
 * Run one turn and yield what the page shows, in order:
 *   { type: "session", sessionId }        the Claude Code session (new or resumed)
 *   { type: "text", text }                a piece of the answer
 *   { type: "tool", name, query }         a web search it ran
 *   { type: "limit", status, … }          the plan's usage limit is near or hit
 *   { type: "done", ok, text, … }         always last
 * Changes to the project do not come through here: Slate's tools run in this
 * process and report each one as it lands (lib/chatTools.js).
 * `query` is injectable so the tests never start the binary.
 */
export async function* runChatTurn({ prompt, sessionId, model, systemPrompt, mcpServers, toolNames, signal, query, options: extra } = {}) {
  const text = String(prompt || "").trim();
  const started = Date.now();
  let answer = "";
  let session = sessionId || "";
  let usedModel = "";
  const tools = [];
  const done = (fields) => ({ type: "done", ok: false, text: answer, tools, sessionId: session, model: usedModel, durationMs: Date.now() - started, ...fields });

  if (!text) {
    yield done({ error: "Type a message first." });
    return;
  }
  let run = query;
  if (!run) {
    try {
      run = (await loadSdk()).query;
    } catch {
      yield done({ error: isPortable() ? NOT_INCLUDED : "The Claude Agent SDK is not installed. Run npm install in the Slate folder." });
      return;
    }
  }

  const abortController = new AbortController();
  const onAbort = () => abortController.abort();
  if (signal) {
    if (signal.aborted) abortController.abort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  // Stopped before it began (Stop landed while the turn was being set up): never start Claude Code for it.
  if (abortController.signal.aborted) {
    yield done({ stopped: true, error: "" });
    return;
  }
  let q = null;
  let apiError = "";
  let finished = false;
  try {
    q = run({
      prompt: text,
      options: { ...chatOptions({ model, systemPrompt: systemPrompt || chatSystemPrompt(), resume: sessionId || undefined, abortController, mcpServers, toolNames }), ...extra }
    });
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
          // Web searches are shown as they run. Slate's own tools report their changes themselves.
          if (block?.type === "tool_use" && CHAT_BUILTIN_TOOLS.includes(block.name)) {
            const tool = { name: block.name, query: String(block.input?.query || "").slice(0, 200) };
            tools.push(tool);
            yield { type: "tool", ...tool };
          }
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
  if (message.subtype === "error_max_turns") return "It ran out of steps before finishing. What it made so far is on the canvas; ask it to carry on.";
  if (message.startup_failure_reason === "resume_target_not_found") return "Claude Code no longer has this chat's history. Your next message starts it fresh.";
  const errors = Array.isArray(message.errors) ? message.errors.filter(Boolean).join(" ") : "";
  return friendly(errors || (message.api_error_status ? `Claude answered with HTTP ${message.api_error_status}.` : `Claude Code stopped (${message.subtype}).`));
}
