// Shared Claude transport for all AI features: the Messages API
// (@anthropic-ai/sdk), billed to ANTHROPIC_API_KEY. This is the only path.
//
// The platform never runs on a Claude subscription (claude.ai login,
// CLAUDE_CODE_OAUTH_TOKEN, ANTHROPIC_AUTH_TOKEN). Anthropic does not allow
// third-party products to offer claude.ai login or its usage limits, and every
// call here serves a tenant or a hosted admin. The Agent SDK subscription path
// was removed on 2026-12-11; see brain/20-Modules/2B-AI-Backend.md.
import Anthropic from "@anthropic-ai/sdk";
import { collectCitations, extractText, parseModelJson } from "./aiParse.js";

const DEFAULT_MODEL = process.env.LEAD_RESEARCH_MODEL || "claude-opus-4-8";

let warnedIgnoredSubscriptionToken = false;

export function aiMode() {
  if (process.env.ANTHROPIC_API_KEY) return "apiKey";
  if (process.env.CLAUDE_CODE_OAUTH_TOKEN && !warnedIgnoredSubscriptionToken) {
    warnedIgnoredSubscriptionToken = true;
    console.warn(
      "[ai] CLAUDE_CODE_OAUTH_TOKEN is set but ignored: the platform runs on ANTHROPIC_API_KEY only. AI features are off until a key is set."
    );
  }
  return "off";
}

export function aiNotConfiguredError() {
  const error = new Error("AI is not configured. Set ANTHROPIC_API_KEY.");
  error.name = "AiNotConfigured";
  return error;
}

/**
 * The one way this module builds a client. The key is passed explicitly and
 * `authToken` is pinned to null, so the SDK cannot pick up a bearer token
 * (ANTHROPIC_AUTH_TOKEN) or a credential profile from the environment.
 */
export function createApiKeyClient(options = {}) {
  return new Anthropic({ ...options, apiKey: process.env.ANTHROPIC_API_KEY, authToken: null });
}

function requireApiKey() {
  if (aiMode() === "off") throw aiNotConfiguredError();
}

function refusalError() {
  const error = new Error("The model declined the request.");
  error.name = "AiRefused";
  return error;
}

const WEB_TOOLS_MAX_CONTINUATIONS = 5;

/**
 * Research with live web search. Returns { text, citations }.
 */
export async function runWebResearch({ system, prompt, model, maxWebSearches = 8 } = {}) {
  requireApiKey();
  const client = createApiKeyClient();
  const tools = [
    { type: "web_search_20260209", name: "web_search", max_uses: maxWebSearches },
    { type: "web_fetch_20260209", name: "web_fetch", max_uses: maxWebSearches }
  ];
  const messages = [{ role: "user", content: prompt }];
  let response = await client.messages.create({
    model: model || DEFAULT_MODEL,
    max_tokens: 12000,
    thinking: { type: "adaptive" },
    tools,
    system,
    messages
  });

  let continuations = 0;
  while (response.stop_reason === "pause_turn" && continuations < WEB_TOOLS_MAX_CONTINUATIONS) {
    // Resume the server-tool loop; the API auto-resumes from the trailing
    // server_tool_use block — do NOT append a "Continue." user message.
    messages.push({ role: "assistant", content: response.content });
    response = await client.messages.create({
      model: model || DEFAULT_MODEL,
      max_tokens: 12000,
      thinking: { type: "adaptive" },
      tools,
      system,
      messages
    });
    continuations += 1;
  }
  if (response.stop_reason === "refusal") throw refusalError();
  return { text: extractText(response), citations: collectCitations(response.content) };
}

function documentContentBlocks(documents) {
  const blocks = [];
  for (const doc of documents || []) {
    if (doc.mediaType === "application/pdf") {
      blocks.push({
        type: "document",
        source: { type: "base64", media_type: "application/pdf", data: doc.base64 }
      });
    } else {
      // Non-PDF docs are inlined into the prompt by the caller; if any slip
      // through, attach them as decoded text.
      blocks.push({
        type: "text",
        text: `Reference document "${doc.name}":\n${Buffer.from(doc.base64, "base64").toString("utf8")}`
      });
    }
  }
  return blocks;
}

/**
 * Generate a JSON object matching `schema`. Returns the parsed object (the
 * caller validates/sanitizes). `documents` are binary attachments (e.g. PDFs);
 * inline any text documents into `prompt` yourself.
 */
export async function generateJson({ system, prompt, schema, documents = [], model } = {}) {
  requireApiKey();
  const client = createApiKeyClient();
  const content = [{ type: "text", text: prompt }, ...documentContentBlocks(documents)];
  const response = await client.messages.create({
    model: model || DEFAULT_MODEL,
    max_tokens: 16000,
    thinking: { type: "adaptive" },
    output_config: { format: { type: "json_schema", schema } },
    system,
    messages: [{ role: "user", content }]
  });
  if (response.stop_reason === "refusal") throw refusalError();
  return parseModelJson(extractText(response));
}

/**
 * One bounded chat turn with client-defined tools (Stage 6 DGTL.chat).
 *
 * Core keeps its confirmation gate outside any model permission system; this
 * function only asks the model for the next step.
 * Bounded: explicit timeout, at most one retry (SDK-level), capped tokens.
 * Returns either { type: "tool_call", toolId, args, callId, usage } or
 * { type: "final", content, usage }. Never returns vendor response objects.
 */
export async function runChatToolTurn({ system, messages, tools, model, timeoutMs = 30_000, maxTokens = 1200 } = {}) {
  requireApiKey();
  const client = createApiKeyClient({ timeout: timeoutMs, maxRetries: 1 });
  const encodeToolId = (id) => String(id).replaceAll(".", "__");
  const decodeToolId = (name) => String(name).replaceAll("__", ".");
  const clamp = (value, cap) => { const text = String(value ?? ""); return text.length > cap ? `${text.slice(0, cap)}…` : text; };
  const providerMessages = [];
  for (const message of messages || []) {
    if (message.role === "user") providerMessages.push({ role: "user", content: clamp(message.content, 4000) });
    else if (message.role === "assistant") providerMessages.push({ role: "assistant", content: clamp(message.content, 4000) });
    else if (message.role === "assistant_tool_call") providerMessages.push({ role: "assistant", content: [{ type: "tool_use", id: message.callId, name: encodeToolId(message.toolId), input: message.args || {} }] });
    else if (message.role === "tool_result") providerMessages.push({ role: "user", content: [{ type: "tool_result", tool_use_id: message.callId, content: clamp(message.content, 6000) }] });
  }
  let response;
  try {
    response = await client.messages.create({
      model: model || process.env.CORE_CHAT_MODEL || "claude-sonnet-5",
      max_tokens: maxTokens,
      system,
      tools: (tools || []).map((tool) => ({ name: encodeToolId(tool.id), description: tool.description, input_schema: tool.inputSchema })),
      messages: providerMessages
    });
  } catch (error) {
    // Secret-safe: only a status/name reaches the caller, never headers/body.
    throw Object.assign(new Error(`Model provider error (${error?.status || error?.name || "unknown"}).`), { status: 502, code: "provider_error" });
  }
  if (response.stop_reason === "refusal") throw refusalError();
  const usage = { inputTokens: response.usage?.input_tokens ?? null, outputTokens: response.usage?.output_tokens ?? null };
  const toolUse = (response.content || []).find((block) => block.type === "tool_use");
  if (toolUse) return { type: "tool_call", toolId: decodeToolId(toolUse.name), args: toolUse.input || {}, callId: toolUse.id, usage };
  return { type: "final", content: clamp(extractText(response), 8000), usage };
}
