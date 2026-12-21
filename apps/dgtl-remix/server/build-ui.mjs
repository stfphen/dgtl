// Bundle the page (ui/main.jsx, React + lucide-react + the CSS, and the pure
// planner in lib/mixplan.js the decks preview with) into ui/dist with esbuild. The server runs this on start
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
const LIB = path.join(ROOT, "lib");
const ENGINE = path.join(LIB, "engine");
export const DIST = path.join(UI, "dist");
const OUTPUTS = ["app.js", "app.css"];

function newest(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .reduce((latest, entry) => Math.max(latest, statSync(path.join(dir, entry.name)).mtimeMs), 0);
}

export function uiIsStale() {
  try {
    const built = Math.min(...OUTPUTS.map((file) => statSync(path.join(DIST, file)).mtimeMs));
    return Math.max(newest(UI), newest(LIB), newest(ENGINE)) > built;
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
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildUi();
  console.log(`Built ${path.relative(process.cwd(), DIST)}`);
}
