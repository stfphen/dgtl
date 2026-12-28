// Culture Engine — work that takes minutes: Claude looking for sources, writing an
// article, or the podcast tool writing a script. A page asks for it, then watches.
//
// One at a time, in the order asked: each one keeps a Claude Code process busy, and
// a Mac that is also rendering does not need three. Kept in memory: quitting the
// app stops the work, and what it had already saved stays saved.

import { CultureError, newId } from "./store.js";

const KEEP = 40;
const jobs = [];
let chain = Promise.resolve();

export const jobView = ({ id, kind, tenantId, about, label, state, says, notes, error, result, startedAt, finishedAt }) => ({ id, kind, tenantId, about, label, state, says, notes, error, result, startedAt, finishedAt });
const live = (job) => job.state === "waiting" || job.state === "working";

export const listJobs = (tenantId) => jobs.filter((j) => j.tenantId === tenantId).map(jobView).reverse();

/**
 * Start (or queue) one. `about` is what it works on, and only one job may hold it:
 * two writers on one article would each undo the other. run({ signal, say }) returns
 * the result the page is told about.
 */
export function startJob({ kind, tenantId, about, label, run }) {
  if (jobs.some((j) => live(j) && j.tenantId === tenantId && j.about === about)) throw new CultureError("job_busy", "Something is already being made for this. Wait for it, or stop it first.", 409);
  const controller = new AbortController();
  const job = { id: newId("cjob"), kind, tenantId, about, label, state: "waiting", says: "Waiting its turn", notes: [], error: null, result: null, startedAt: new Date().toISOString(), finishedAt: null, controller };
  jobs.push(job);
  while (jobs.length > KEEP && !live(jobs[0])) jobs.shift();
  job.done = chain = chain.then(async () => {
    if (controller.signal.aborted) return;
    job.state = "working";
    job.says = label;
    try {
      job.result = (await run({ signal: controller.signal, say: (text) => { job.says = text; job.notes = [...job.notes, text].slice(-40); } })) ?? null;
      job.state = controller.signal.aborted ? "stopped" : "done";
    } catch (error) {
      if (!(error instanceof CultureError) && !controller.signal.aborted) console.error("[culture] job failed:", error);
      job.state = controller.signal.aborted ? "stopped" : "failed";
      job.error = controller.signal.aborted ? "Stopped." : error instanceof CultureError ? error.message : "Something went wrong. The server log has the details.";
    }
    job.finishedAt = new Date().toISOString();
  });
  return job;
}

export function stopJob(tenantId, id) {
  const job = jobs.find((j) => j.id === id && j.tenantId === tenantId);
  if (!job || !live(job)) return false;
  job.controller.abort();
  if (job.state === "waiting") Object.assign(job, { state: "stopped", error: "Stopped.", finishedAt: new Date().toISOString() });
  return true;
}

/** Quitting the app ends what it started: no script is written for a window nobody has open. */
export function stopAllJobs() {
  for (const job of jobs) if (live(job)) job.controller.abort();
}
