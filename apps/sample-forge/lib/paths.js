// Where the app's files and data live. Nothing resolves against process.cwd():
// a Finder-launched app runs with cwd "/", so every path is anchored here.

import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** apps/sample-forge — the checkout the server runs from. */
export const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function resolveDir(value, fallback) {
  if (!value) return fallback;
  const expanded = value.replace(/^~(?=$|\/)/, os.homedir());
  return path.isAbsolute(expanded) ? expanded : path.resolve(APP_ROOT, expanded);
}

/** ~/.sample-forge by default: the library (references and sample recipes). */
export const dataDir = () => resolveDir(process.env.SAMPLE_FORGE_DATA_DIR, path.join(os.homedir(), ".sample-forge"));

/** ~/Music/Sample Forge by default: where exported WAVs land, ready to drag into a DAW. */
export const exportDir = () => resolveDir(process.env.SAMPLE_FORGE_EXPORT_DIR, path.join(os.homedir(), "Music", "Sample Forge"));
