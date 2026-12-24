// Where the app's files and data live. Nothing resolves against process.cwd():
// a Finder-launched app runs with cwd "/", so every path is anchored here.

import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** apps/culture-engine — the checkout the server runs from. */
export const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** ~/.culture-engine by default (like ClipVault's ~/.clipvault). Holds the database and the key file. */
export function dataDir() {
  const dir = process.env.CULTURE_DATA_DIR;
  if (dir) return dir.replace(/^~(?=$|\/)/, os.homedir());
  return path.join(os.homedir(), ".culture-engine");
}

/**
 * A copy that keeps its data somewhere other than ~/.culture-engine: `npm run dev` (8792), a test,
 * a second checkout. What reaches it never shows in the everyday app, so the browser extension
 * warns when it is paired with one.
 */
export function isTestCopy() {
  return path.resolve(dataDir()) !== path.join(os.homedir(), ".culture-engine");
}

/**
 * The self-contained copy from native/build-dmg.sh, made to give to someone else. Its UI is
 * already built, its bundle is signed and may be read-only, and it has no Claude chat.
 */
export const isPortable = () => process.env.CULTURE_PORTABLE === "1";
