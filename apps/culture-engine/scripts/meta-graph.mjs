// One Meta Graph API call, for posting-connect.mjs and posting-check.mjs. The
// token rides in a header, only to graph.facebook.com, and no error repeats it.

import { DEFAULT_API_VERSION, GRAPH_HOST } from "../lib/posting.js";

const TIMEOUT_MS = 30_000;

export async function graphCall({ token, method = "GET", path, params = {}, apiVersion = DEFAULT_API_VERSION }, fetchImpl = fetch) {
  const url = new URL(`${GRAPH_HOST}/${apiVersion}/${path}`);
  // No redirects: a hop to another host would carry the token with it.
  const init = { method, redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: "application/json", authorization: `Bearer ${token}` } };
  if (method === "GET") for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  else init.body = new URLSearchParams(params);
  let response;
  let body;
  try {
    response = await fetchImpl(url, init);
    body = await response.json();
  } catch {
    throw new Error("Meta could not be reached, or its answer could not be read.");
  }
  if (!response.ok || !body || body.error) {
    const e = body?.error || {};
    const said = String(e.error_user_msg || e.message || `HTTP ${response.status}`).split(token).join("[token]").slice(0, 300);
    throw new Error(`Meta said: ${said}${e.code ? ` (code ${e.code}${e.error_subcode ? `/${e.error_subcode}` : ""})` : ""}`);
  }
  return body;
}
