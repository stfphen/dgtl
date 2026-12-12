// Culture Engine — the AI seam.
//
// Claude through the Messages API with an Anthropic API key, read server-side
// only: ANTHROPIC_API_KEY, else ~/.culture-engine/api-key.txt, else
// apps/culture-engine/api-key.txt (git-ignored). The key never reaches the UI.
// With no key, or with CULTURE_AI=mock, every step uses its deterministic
// heuristic instead, so the whole engine runs offline and in tests. A provider
// failure also falls back to the heuristic and is recorded on the row
// (ai_model_used says "heuristic").
//
// These pipeline steps run on an API key only. The Chat tab is the one part of
// the app on a Claude subscription: lib/chat.js, through the Claude Agent SDK.

import { readFileSync } from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { APP_ROOT, dataDir } from "./paths.js";

const DEFAULT_MODEL = "claude-opus-5-5";

function readKeyFile(file) {
  try {
    const line = readFileSync(file, "utf8").split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith("#"));
    return line || "";
  } catch {
    return "";
  }
}

export function cultureApiKey() {
  return (
    String(process.env.ANTHROPIC_API_KEY || "").trim() ||
    readKeyFile(path.join(dataDir(), "api-key.txt")) ||
    readKeyFile(path.join(APP_ROOT, "api-key.txt"))
  );
}

export function cultureAiMode() {
  if (String(process.env.CULTURE_AI || "").toLowerCase() === "mock") return "mock";
  return cultureApiKey() ? "apiKey" : "mock";
}

// Unset = claude-opus-5-5. Each package is several calls, so a cheaper model is a
// reasonable CULTURE_MODEL for big pulls; that trade is the operator's call.
export function cultureModel() {
  return String(process.env.CULTURE_MODEL || "").trim() || DEFAULT_MODEL;
}

function parseJsonText(text) {
  const clean = String(text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
  return JSON.parse(clean);
}

/** One structured-output call. Returns the parsed object (the caller validates it). */
export async function generateJson({ system, prompt, schema, model }) {
  const client = new Anthropic({ apiKey: cultureApiKey() });
  const response = await client.beta.messages.create({
    model: model || cultureModel(),
    max_tokens: 16000,
    thinking: { type: "adaptive" },
    output_config: { format: { type: "json_schema", schema } },
    // On a policy decline the API re-runs the call on a fallback model itself.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system,
    messages: [{ role: "user", content: prompt }]
  });
  if (response.stop_reason === "refusal") throw new Error("The model declined the request.");
  const text = response.content.filter((block) => block.type === "text").map((block) => block.text).join("");
  return parseJsonText(text);
}

/**
 * Run one single-purpose step. Returns { data, model, mode, error? }.
 * `mock()` must return data of the same shape the schema describes.
 */
export async function runCultureStep({ system, prompt, schema, mock, generate = generateJson, mode: forced }) {
  // A run past its AI budget passes mode "mock" for the rest of its items.
  const mode = forced === "mock" ? "mock" : cultureAiMode();
  if (mode === "mock") return { data: mock(), model: "heuristic", mode: "mock" };
  try {
    const data = await generate({ system, prompt, schema, model: cultureModel() });
    if (!data || typeof data !== "object") throw new Error("The model returned no JSON object.");
    return { data, model: cultureModel(), mode };
  } catch (error) {
    console.warn("[culture] AI step failed, using the heuristic:", error?.message);
    return { data: mock(), model: "heuristic", mode: "mock_fallback", error: String(error?.message || error).slice(0, 300) };
  }
}
