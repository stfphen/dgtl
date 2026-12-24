// Copy the npm packages the server needs at runtime, and what they depend on,
// into the self-contained app. Used by build-dmg.sh.
//
//   node native/copy-deps.mjs <dest node_modules> <package> [package…]
//
// Walks each package.json's "dependencies" the way Node resolves them, so a new
// dependency of a dependency comes along by itself. Source maps and type
// declarations stay behind.

import { cpSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [dest, ...roots] = process.argv.slice(2);
if (!dest || !roots.length) throw new Error("usage: copy-deps.mjs <dest> <package>…");

/** The folder Node would load `name` from, starting in `from`. */
function locate(name, from) {
  for (let dir = from; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, "node_modules", name);
    if (existsSync(path.join(candidate, "package.json"))) return candidate;
    if (dir === ROOT || dir === path.dirname(dir)) throw new Error(`${name} is not installed (needed from ${from}). Run npm ci.`);
  }
}

const seen = new Set();
const queue = roots.map((name) => [name, ROOT]);
while (queue.length) {
  const [name, from] = queue.shift();
  const dir = locate(name, from);
  if (seen.has(dir)) continue;
  seen.add(dir);
  const target = path.join(dest, path.relative(path.join(ROOT, "node_modules"), dir));
  cpSync(dir, target, {
    recursive: true,
    // Nested node_modules are copied by the walk, when something needs them.
    filter: (file) => !/\.(map|d\.[cm]?ts)$/.test(file) && !path.relative(dir, file).split(path.sep).includes("node_modules")
  });
  const pkg = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8"));
  for (const dep of Object.keys(pkg.dependencies || {})) queue.push([dep, dir]);
}
console.log(`Copied ${seen.size} packages.`);
