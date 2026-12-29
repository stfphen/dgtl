// Bundle the page (ui/main.jsx, React + lucide-react + the CSS) and the
// analysis worker into ui/dist with esbuild. The server runs this on start
// when a source is newer than the bundle, so the app never serves a stale UI;
// `npm run build:ui` runs it by hand.
//
// esbuild is loaded only when a build runs. The packaged app (native/build-dmg.sh)
// ships the built bundle and no node_modules, and imports this file for DIST.

import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const UI = path.join(ROOT, "ui");
const ENGINE = path.join(ROOT, "lib", "engine");
const THEORY = path.join(ROOT, "lib", "theory");
export const DIST = path.join(UI, "dist");
const OUTPUTS = ["app.js", "app.css", "analysis-worker.js", "pitch.js"];

function newest(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .reduce((latest, entry) => Math.max(latest, statSync(path.join(dir, entry.name)).mtimeMs), 0);
}

export function uiIsStale() {
  try {
    const built = Math.min(...OUTPUTS.map((file) => statSync(path.join(DIST, file)).mtimeMs));
    return Math.max(newest(UI), newest(ENGINE), newest(THEORY)) > built;
  } catch {
    return true;
  }
}

export async function buildUi() {
  const { build } = await import("esbuild");
  const common = { bundle: true, minify: true, logLevel: "warning", define: { "process.env.NODE_ENV": '"production"' } };
  await build({
    ...common,
    entryPoints: { app: path.join(UI, "main.jsx") },
    outdir: DIST,
    format: "esm",
    jsx: "automatic",
    loader: { ".js": "jsx" },
    // Fonts are served by the app server at /fonts/, not bundled.
    external: ["/fonts/*"]
  });
  // A classic (non-module) worker: WebKit has run those far longer than module workers.
  await build({
    ...common,
    entryPoints: { "analysis-worker": path.join(UI, "analysis-worker.js") },
    outdir: DIST,
    format: "iife"
  });
  // The note reader: TF.js and Basic Pitch's model with its weights inlined,
  // loaded by the page only when it reads a reference's notes.
  await build({
    ...common,
    entryPoints: { pitch: path.join(UI, "pitch.js") },
    outdir: DIST,
    format: "iife"
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildUi();
  console.log(`Built ${path.relative(process.cwd(), DIST)}`);
}
