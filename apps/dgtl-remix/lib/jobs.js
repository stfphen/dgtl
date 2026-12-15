// Background jobs: separating stems, fetching a link, rendering a mix,
// updating yt-dlp. Each kind runs one at a time (Demucs takes every core it is
// given, and two at once would only make both slower), in arrival order.
// The page follows them over /api/events (server-sent events).

import crypto from "node:crypto";

export const KINDS = ["separate", "fetch", "render", "update"];
const KEEP_FINISHED = 40;

const jobs = new Map();
const queues = Object.fromEntries(KINDS.map((k) => [k, { running: null, waiting: [] }]));
const listeners = new Set();

const publicJob = (job) => ({
  id: job.id,
  kind: job.kind,
  label: job.label,
  trackId: job.trackId || null,
  status: job.status, // queued | running | done | error | cancelled
  stage: job.stage,
  progress: job.progress,
  error: job.error || null,
  result: job.status === "done" ? job.result ?? null : null,
  createdAt: job.createdAt
});

/** Something changed: tell every open page. */
export function broadcast(event, data) {
  for (const listener of listeners) listener(event, data);
}

const changed = (job) => broadcast("job", publicJob(job));

/** Subscribe to events; returns the unsubscribe function. */
export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const list = () => [...jobs.values()].map(publicJob);
export const get = (id) => jobs.get(id) || null;

/** Jobs of a kind for a track that are still queued or running. */
export const activeFor = (kind, trackId) => [...jobs.values()].find((j) => j.kind === kind && j.trackId === trackId && (j.status === "queued" || j.status === "running")) || null;

function prune() {
  const finished = [...jobs.values()].filter((j) => !["queued", "running"].includes(j.status));
  for (const job of finished.slice(0, Math.max(0, finished.length - KEEP_FINISHED))) jobs.delete(job.id);
}

async function pump(kind) {
  const queue = queues[kind];
  if (queue.running || !queue.waiting.length) return;
  const job = queue.waiting.shift();
  queue.running = job;
  job.status = "running";
  job.stage = "starting";
  changed(job);
  const report = ({ stage, progress }) => {
    if (stage) job.stage = stage;
    if (Number.isFinite(progress)) job.progress = Math.max(0, Math.min(1, progress));
    changed(job);
  };
  try {
    job.result = await job.work({ report, signal: job.controller.signal, job });
    job.status = job.controller.signal.aborted ? "cancelled" : "done";
    job.progress = 1;
  } catch (error) {
    job.status = job.controller.signal.aborted ? "cancelled" : "error";
    job.error = error?.message || String(error);
    if (!error?.code) console.error(`[remix] ${kind} job failed:`, error);
  } finally {
    queue.running = null;
    changed(job);
    try {
      await job.after?.(job);
    } catch (error) {
      console.error("[remix] after-job hook failed:", error);
    }
    prune();
    pump(kind);
  }
}

/**
 * Queue work. `work({report, signal, job})` does it and returns the result;
 * `after(job)` runs once it has finished either way.
 */
export function enqueue(kind, { label = kind, trackId = null, work, after }) {
  if (!KINDS.includes(kind)) throw new Error(`Unknown job kind ${kind}`);
  const job = {
    id: crypto.randomBytes(6).toString("hex"),
    kind,
    label,
    trackId,
    status: "queued",
    stage: "queued",
    progress: 0,
    createdAt: new Date().toISOString(),
    controller: new AbortController(),
    work,
    after
  };
  jobs.set(job.id, job);
  queues[kind].waiting.push(job);
  changed(job);
  queueMicrotask(() => pump(kind));
  return publicJob(job);
}

/** Cancel a queued or running job. Returns false if it had already finished. */
export function cancel(id) {
  const job = jobs.get(id);
  if (!job || !["queued", "running"].includes(job.status)) return false;
  const queue = queues[job.kind];
  if (job.status === "queued") {
    queue.waiting = queue.waiting.filter((j) => j !== job);
    job.status = "cancelled";
    changed(job);
    job.after?.(job);
    return true;
  }
  job.controller.abort();
  return true;
}

/** Wait for a job to finish (tests, and the link fetch that hands over to analysis). */
export function settled(id) {
  return new Promise((resolve) => {
    const check = () => {
      const job = jobs.get(id);
      if (!job || !["queued", "running"].includes(job.status)) {
        unsubscribe();
        resolve(job ? publicJob(job) : null);
      }
    };
    const unsubscribe = subscribe((event, data) => event === "job" && data.id === id && check());
    check();
  });
}

/** Tests start from nothing. */
export function resetForTests() {
  for (const job of jobs.values()) job.controller.abort();
  jobs.clear();
  for (const kind of KINDS) queues[kind] = { running: null, waiting: [] };
}
