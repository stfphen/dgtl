// Where the app's files, data and tools live. Nothing resolves against
// process.cwd(): a Finder-launched app runs with cwd "/", so every path is
// anchored here.

import { accessSync, constants } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The checkout the server runs from. */
export const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function resolveDir(value, fallback) {
  if (!value) return fallback;
  const expanded = value.replace(/^~(?=$|\/)/, os.homedir());
  return path.isAbsolute(expanded) ? expanded : path.resolve(APP_ROOT, expanded);
}

/** ~/.dgtl-remix by default: tracks, their stems, the Demucs model and the library file. */
export const dataDir = () => resolveDir(process.env.DGTL_REMIX_DATA_DIR, path.join(os.homedir(), ".dgtl-remix"));

/** ~/Music/DGTL Remix by default: where finished mashups land. */
export const exportDir = () => resolveDir(process.env.DGTL_REMIX_EXPORT_DIR, path.join(os.homedir(), "Music", "DGTL Remix"));

const executable = (file) => {
  try {
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

/** The first executable named `name`: the env override, the usual Homebrew homes, then PATH. */
function findTool(name, override) {
  const candidates = [];
  if (override) candidates.push(override);
  candidates.push(`/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`);
  for (const dir of String(process.env.PATH || "").split(path.delimiter)) if (dir) candidates.push(path.join(dir, name));
  return candidates.find(executable) || null;
}

export const ffmpegPath = () => findTool("ffmpeg", process.env.DGTL_REMIX_FFMPEG);

/** The worker's Python: DGTL_REMIX_PYTHON, else the venv native/setup-worker.sh makes in this checkout. */
export function pythonPath() {
  const candidates = [process.env.DGTL_REMIX_PYTHON, path.join(APP_ROOT, ".venv", "bin", "python")].filter(Boolean);
  return candidates.find(executable) || null;
}

export const WORKER_DIR = path.join(APP_ROOT, "worker");
