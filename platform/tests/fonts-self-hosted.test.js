import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Known issue P-11: `next/font/google` downloads every face from Google Fonts at
// build time and crashes (loader.js:122) whenever Google answers with a font
// URL that has no file extension. That turned the release gate red on main
// from 2026-12-12 with no change of ours. The platform now serves its fonts
// from assets/fonts/ with `next/font/local`; these tests keep it that way.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function sourceFiles(dir) {
  const out = [];
  for (const entry of await readdir(path.join(root, dir), { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await sourceFiles(rel)));
    else if (/\.(jsx?|mjs|tsx?)$/.test(entry.name)) out.push(rel);
  }
  return out;
}

test("no platform code fetches fonts from Google at build time", async () => {
  const files = [...(await sourceFiles("app")), ...(await sourceFiles("components")), ...(await sourceFiles("lib"))];
  for (const file of files) {
    const code = await readFile(path.join(root, file), "utf8");
    assert.doesNotMatch(code, /from\s+["']next\/font\/google["']/, `${file} imports next/font/google: use next/font/local and assets/fonts/ (P-11)`);
  }
});

test("every self-hosted face points at a real woff2 with its licence beside it", async () => {
  const modules = ["app/layout.jsx", "lib/fonts.js"];
  let faces = 0;
  for (const module of modules) {
    const code = await readFile(path.join(root, module), "utf8");
    assert.match(code, /from "next\/font\/local"/, `${module} loads its faces with next/font/local`);
    for (const [, rel] of code.matchAll(/path:\s*"([^"]+)"/g)) {
      const file = path.resolve(root, path.dirname(module), rel);
      assert.ok(file.startsWith(path.join(root, "assets", "fonts") + path.sep), `${rel} lives under assets/fonts/`);
      const bytes = await readFile(file);
      assert.equal(bytes.subarray(0, 4).toString("latin1"), "wOF2", `${rel} is a woff2 file`);
      const licence = await readFile(path.join(path.dirname(file), "OFL.txt"), "utf8");
      assert.match(licence, /SIL OPEN FONT LICENSE Version 1\.1/, `${rel} ships with its OFL licence`);
      faces += 1;
    }
  }
  // 20 in the root layout (seven families) + 5 in the shared Manrope instance.
  assert.equal(faces, 25, "every weight the layouts use is accounted for");
});
