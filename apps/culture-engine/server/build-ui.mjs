// Bundle ui/main.jsx (React + lucide-react + the CSS) into ui/dist with esbuild.
// The server runs this on start when a source is newer than the bundle, so the
// app never serves a stale UI; `npm run build:ui` runs it by hand.

import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const UI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../ui");
export const DIST = path.join(UI, "dist");

function newest(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .reduce((latest, entry) => Math.max(latest, statSync(path.join(dir, entry.name)).mtimeMs), 0);
}

export function uiIsStale() {
  try {
    return newest(UI) > Math.min(statSync(path.join(DIST, "app.js")).mtimeMs, statSync(path.join(DIST, "app.css")).mtimeMs);
  } catch {
    return true;
  }
}

export async function buildUi() {
  // Loaded only when a build runs: the packaged app (native/build-dmg.sh) ships without esbuild.
  const { build } = await import("esbuild");
  await build({
    entryPoints: { app: path.join(UI, "main.jsx") },
    outdir: DIST,
    bundle: true,
    format: "esm",
    minify: true,
    jsx: "automatic",
    loader: { ".js": "jsx" },
    define: { "process.env.NODE_ENV": '"production"' },
    // Fonts are served by the app server at /fonts/, not bundled.
    external: ["/fonts/*"],
    logLevel: "warning"
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildUi();
  console.log(`Built ${path.relative(process.cwd(), DIST)}`);
}
