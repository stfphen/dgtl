// Running the two outside tools: ffmpeg (decode, stretch, mix, master) and the
// Python worker (Demucs, yt-dlp). Always execFile-style argv, never a shell,
// so a file name or a link can't become a command.

import { spawn } from "node:child_process";
import { ffmpegPath, isPortable, pythonPath, WORKER_DIR, dataDir } from "./paths.js";
import path from "node:path";

export class ToolError extends Error {
  constructor(code, message, status = 500) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const children = new Set();

/** Stop every tool still running (the server is shutting down). */
export function killAll() {
  for (const child of children) child.kill("SIGTERM");
}

/**
 * Run a command. Resolves { code, stdout (Buffer), stderr (string) }; rejects
 * only when it can't start. `onLine` sees each stdout line as it arrives.
 * `signal` (an AbortSignal) stops it.
 */
export function run(command, args, { onLine, env, signal, maxStdout = 2 * 1024 * 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    children.add(child);
    const out = [];
    let outSize = 0;
    let err = "";
    let pending = "";
    child.stdout.on("data", (chunk) => {
      if (onLine) {
        pending += chunk.toString("utf8");
        let nl;
        while ((nl = pending.indexOf("\n")) >= 0) {
          const line = pending.slice(0, nl);
          pending = pending.slice(nl + 1);
          if (line.trim()) onLine(line);
        }
        return;
      }
      outSize += chunk.length;
      if (outSize > maxStdout) return child.kill("SIGTERM");
      out.push(chunk);
    });
    child.stderr.on("data", (chunk) => {
      err += chunk.toString("utf8");
      if (err.length > 64_000) err = err.slice(-32_000);
    });
    const abort = () => child.kill("SIGTERM");
    signal?.addEventListener("abort", abort, { once: true });
    child.on("error", (error) => {
      children.delete(child);
      reject(error);
    });
    child.on("close", (code) => {
      children.delete(child);
      signal?.removeEventListener("abort", abort);
      if (onLine && pending.trim()) onLine(pending);
      resolve({ code, stdout: Buffer.concat(out), stderr: err });
    });
  });
}

// ---------------------------------------------------------------------------
// ffmpeg
// ---------------------------------------------------------------------------

const DAMAGED = "Part of DGTL Remix is missing. Drag a fresh copy from the disk image to Applications.";

export function ffmpeg() {
  const bin = ffmpegPath();
  if (!bin && isPortable()) throw new ToolError("ffmpeg_missing", DAMAGED, 503);
  if (!bin) throw new ToolError("ffmpeg_missing", "ffmpeg isn't installed. Install it with Homebrew (brew install ffmpeg), then reopen the app.", 503);
  return bin;
}

/** The last meaningful line of ffmpeg's stderr, for an error message. */
const ffmpegReason = (stderr) =>
  stderr
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(-3)
    .join(" ")
    .slice(0, 300);

export async function runFfmpeg(args, options) {
  const result = await run(ffmpeg(), ["-hide_banner", "-nostdin", "-y", ...args], options);
  if (result.code !== 0) throw new ToolError("ffmpeg_failed", `ffmpeg failed: ${ffmpegReason(result.stderr)}`);
  return result;
}

/** Decode any audio file to 44.1 kHz stereo 16-bit WAV (what Demucs and the mixer read). */
export const decodeToWav = (input, output) => runFfmpeg(["-i", input, "-vn", "-map", "0:a:0", "-ac", "2", "-ar", "44100", "-c:a", "pcm_s16le", output]);

/** Mono float samples at `rate` Hz, mixed from one or more files, for the analysis. */
export async function decodeMono(inputs, rate = 22050) {
  const files = Array.isArray(inputs) ? inputs : [inputs];
  const args = [];
  for (const file of files) args.push("-i", file);
  if (files.length > 1) args.push("-filter_complex", `${files.map((_, i) => `[${i}:a]`).join("")}amix=inputs=${files.length}:normalize=0`);
  args.push("-vn", "-ac", "1", "-ar", String(rate), "-f", "f32le", "-");
  const { stdout } = await runFfmpeg(args);
  const copy = new Uint8Array(stdout.length - (stdout.length % 4));
  copy.set(stdout.subarray(0, copy.length));
  return new Float32Array(copy.buffer);
}

/** Integrated loudness (LUFS) and true peak (dBTP) of a file, from ffmpeg's EBU R128 meter. */
export async function measureLoudness(file, { signal } = {}) {
  const { stderr } = await runFfmpeg(["-nostats", "-i", file, "-af", "ebur128=peak=true", "-f", "null", "-"], { signal });
  const summary = stderr.slice(stderr.lastIndexOf("Summary:"));
  const integrated = Number(/I:\s+(-?[\d.]+|-inf) LUFS/.exec(summary)?.[1]);
  const truePeak = Number(/Peak:\s+(-?[\d.]+|-inf) dBFS/.exec(summary)?.[1]);
  return { integrated: Number.isFinite(integrated) ? integrated : -Infinity, truePeak: Number.isFinite(truePeak) ? truePeak : -Infinity };
}

/** Does this ffmpeg have a filter? (rubberband is optional in some builds.) */
export async function hasFilter(name) {
  const bin = ffmpegPath();
  if (!bin) return false;
  const { stdout } = await run(bin, ["-hide_banner", "-filters"]);
  return new RegExp(`\\s${name}\\s`).test(stdout.toString("utf8"));
}

// ---------------------------------------------------------------------------
// The Python worker
// ---------------------------------------------------------------------------

export function python() {
  const bin = pythonPath();
  if (!bin && isPortable()) throw new ToolError("worker_missing", DAMAGED, 503);
  if (!bin)
    throw new ToolError(
      "worker_missing",
      "The stem separator isn't set up yet. Run  bash native/setup-worker.sh  in the DGTL Remix folder (or rebuild the app), then reopen it.",
      503
    );
  return bin;
}

/**
 * Run `python -m remix_worker <args>`. Calls onProgress({stage, progress})
 * for each progress line; resolves the final {done: true, ...} object, or
 * throws ToolError with the worker's own message.
 */
export async function runWorker(args, { onProgress, signal } = {}) {
  let final = null;
  let error = null;
  const ffmpegDir = ffmpegPath() ? path.dirname(ffmpegPath()) : "";
  const result = await run(python(), ["-m", "remix_worker", ...args], {
    signal,
    env: {
      PYTHONPATH: WORKER_DIR,
      PYTHONUNBUFFERED: "1",
      // In a signed bundle: write nothing, and don't pick up packages from this person's own Python.
      ...(isPortable() ? { PYTHONDONTWRITEBYTECODE: "1", PYTHONNOUSERSITE: "1" } : {}),
      // Demucs downloads its model once, into the app's own data folder
      // (DGTL_REMIX_MODEL_DIR overrides it, so tests can share a cache).
      TORCH_HOME: process.env.DGTL_REMIX_MODEL_DIR || path.join(dataDir(), "models"),
      PATH: [ffmpegDir, process.env.PATH].filter(Boolean).join(path.delimiter)
    },
    onLine(line) {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        return;
      }
      if (message.error) error = message.error;
      else if (message.done) final = message;
      else if (onProgress && Number.isFinite(message.progress)) onProgress(message);
    }
  });
  if (signal?.aborted) throw new ToolError("cancelled", "Cancelled.", 409);
  if (error || result.code !== 0 || !final) {
    const tail = result.stderr.trim().split("\n").slice(-2).join(" ").slice(0, 300);
    throw new ToolError("worker_failed", error || tail || `The worker stopped (exit ${result.code}).`);
  }
  return final;
}
