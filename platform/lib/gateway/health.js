// ============================================================================
// DGTL Gateway — bounded, server-only health aggregator.
//
// The whole point of this file is to show a few honest dots WITHOUT becoming
// an SSRF primitive. Three independent guards, in order:
//
//   1. ALLOWLIST. The only probeable URLs are the `healthCheck` values already
//      written into lib/gateway/destinations.js. `probe()` takes a URL and
//      rejects anything not in that frozen set — there is no code path that
//      accepts a caller-supplied target, not even an internal one.
//   2. SSRF GUARD. Allowlisted URLs still go through the platform's existing
//      safeFetch (lib/enrichment/ssrfGuard.js), which re-resolves DNS on every
//      hop and refuses private, loopback, link-local and metadata addresses.
//      A registry entry that later starts resolving to 169.254.169.254 is
//      blocked even though it is allowlisted.
//   3. NO CREDENTIALS. HEAD, no cookies, no Authorization, no referrer. These
//      are cross-origin requests from the server; nothing about the operator's
//      session may ride along.
//
// And two availability guards, because a status dot must never cost the page:
//   - every probe is individually timed out and the whole sweep is capped;
//   - failure resolves to "unknown", never "offline". We cannot tell a dead
//     host from blocked egress, and a launcher that cries downtime gets
//     ignored — exactly the failure mode that let the ESCOTT photos rot.
//
// This module is server-only. It must never be imported by a client component.
// ============================================================================

import { healthCheckAllowlist } from "./destinations.js";
import { safeFetch } from "../enrichment/ssrfGuard.js";

export const PROBE_TIMEOUT_MS = 3500;
export const SWEEP_BUDGET_MS = 9000;
export const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CONCURRENCY = 6;

export class NotAllowlistedError extends Error {
  constructor(url) {
    super(`Refusing to probe a URL that is not in the gateway registry: ${url}`);
    this.name = "NotAllowlistedError";
  }
}

/** Frozen at module load from the registry. Not configurable, not extendable. */
const ALLOWLIST = new Set(healthCheckAllowlist());

export function isAllowlisted(url) {
  return ALLOWLIST.has(String(url));
}

/**
 * Map a transport result onto the status vocabulary the registry uses.
 * Deliberately conservative — see the header note on "offline".
 */
export function classifyResponse(status) {
  if (status >= 200 && status < 400) return "live";
  // A login wall or a token gate is the correct, healthy answer for an
  // internal surface — it means the thing is up and refusing strangers.
  if (status === 401 || status === 403) return "internal";
  // 404/410 on a root usually means "no index document", not "host is down";
  // 5xx may be a deploy in flight. Neither is worth a red dot.
  return "unknown";
}

async function probeOne(url, { fetchImpl, lookup } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const response = await safeFetch(
      url,
      {
        method: "HEAD",
        signal: controller.signal,
        // No cookies, no auth header, no referrer: this must not leak session
        // state cross-origin, and the remote must not be able to correlate it
        // with the operator.
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: { "user-agent": "DGTL-Gateway-HealthCheck/1.0" },
      },
      { maxRedirects: 3, fetchImpl, lookup }
    );
    return { status: classifyResponse(response.status), code: response.status };
  } catch {
    // Fail closed, and fail QUIET: timeouts, DNS failures, TLS errors, and
    // SsrfBlockedError all land here and all resolve to "unknown".
    return { status: "unknown", code: null };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Probe ONE allowlisted URL. Throws NotAllowlistedError for anything else —
 * this is the function the SSRF test drives.
 */
export async function probe(url, options = {}) {
  if (!isAllowlisted(url)) throw new NotAllowlistedError(url);
  return probeOne(url, options);
}

async function pooled(urls, worker, limit = MAX_CONCURRENCY) {
  const results = new Map();
  const queue = [...urls];
  const runners = Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) {
      const url = queue.shift();
      results.set(url, await worker(url));
    }
  });
  await Promise.all(runners);
  return results;
}

let cache = { at: 0, results: {} };

/** Test seam — resets the module-level cache. */
export function __resetHealthCacheForTests() {
  cache = { at: 0, results: {} };
}

/**
 * Sweep every allowlisted URL. Cached for CACHE_TTL_MS. Whatever finishes
 * inside SWEEP_BUDGET_MS is reported; anything still in flight stays "unknown"
 * and gets another chance on the next sweep.
 */
export async function collectHealth({ now = Date.now(), fetchImpl, lookup, force = false } = {}) {
  if (!force && cache.at && now - cache.at < CACHE_TTL_MS) {
    return { checkedAt: cache.at, cached: true, results: cache.results };
  }

  const urls = [...ALLOWLIST];
  const seeded = Object.fromEntries(urls.map((url) => [url, { status: "unknown", code: null }]));

  const sweep = pooled(urls, (url) => probeOne(url, { fetchImpl, lookup }));
  const budget = new Promise((resolve) => setTimeout(resolve, SWEEP_BUDGET_MS));
  const finished = await Promise.race([sweep, budget]);

  const results = seeded;
  if (finished instanceof Map) {
    for (const [url, value] of finished) results[url] = value;
  }

  cache = { at: now, results };
  return { checkedAt: now, cached: false, results };
}
