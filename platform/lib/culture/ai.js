// Culture Engine — the AI seam.
//
// Uses the platform's shared Claude transport (lib/ai/claudeBackend.js:
// subscription first, API key fallback). With neither configured, or with
// CULTURE_AI=mock, every step uses its deterministic heuristic instead, so the
// whole engine runs offline and in tests. A provider failure also falls back
// to the heuristic and is recorded on the row (ai_model_used says "heuristic").

import { aiMode, generateJson } from "../ai/claudeBackend.js";

export function cultureAiMode() {
  if (String(process.env.CULTURE_AI || "").toLowerCase() === "mock") return "mock";
  const mode = aiMode();
  return mode === "off" ? "mock" : mode;
}

// Unset = the shared backend's default model.
export function cultureModel() {
  return String(process.env.CULTURE_MODEL || "").trim() || undefined;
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
    return { data, model: cultureModel() || "claude", mode };
  } catch (error) {
    console.warn("[culture] AI step failed, using the heuristic:", error?.message);
    return { data: mock(), model: "heuristic", mode: "mock_fallback", error: String(error?.message || error).slice(0, 300) };
  }
}
