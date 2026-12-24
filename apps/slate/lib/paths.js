// Where the app's files and data live. Nothing resolves against process.cwd():
// a Finder-launched app runs with cwd "/", so every path is anchored here.

import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The checkout the server runs from (apps/slate in dgtl, or the repo root upstream). */
export const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function resolveDir(value, fallback) {
  if (!value) return fallback;
  const expanded = value.replace(/^~(?=$|\/)/, os.homedir());
  return path.isAbsolute(expanded) ? expanded : path.resolve(APP_ROOT, expanded);
}

/** ~/.slate by default: every project, its library and its chats. */
export const dataDir = () => resolveDir(process.env.SLATE_DATA_DIR, path.join(os.homedir(), ".slate"));

/** ~/Documents/Slate by default: where exported treatments, scripts and boards land. */
export const exportDir = () => resolveDir(process.env.SLATE_EXPORT_DIR, path.join(os.homedir(), "Documents", "Slate"));

/**
 * The self-contained copy from native/build-dmg.sh, made to give to someone else. Its UI is
 * already built, its bundle is signed and may be read-only, and it has no Claude chat.
 */
export const isPortable = () => process.env.SLATE_PORTABLE === "1";
