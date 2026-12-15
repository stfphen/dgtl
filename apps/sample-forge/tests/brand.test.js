// Brand rules: the token layer is a pinned copy of the platform's, the app's
// stylesheet uses tokens only, gold is rationed, and the fonts ship with their licence.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

// Where dgtl's canonical tokens live. DGTL_REPO names a dgtl checkout; without
// it, the folder two levels up is tried, which is the monorepo when this runs
// in dgtl's mirror at apps/sample-forge. In a plain clone of
// stfphen/sample-forge neither exists and the drift test skips. A DGTL_REPO
// that doesn't hold the tokens fails, so a typo can't pass as a skip.
const dgtlRepo = process.env.DGTL_REPO?.trim();
const dgtlRoot = dgtlRepo ? path.resolve(dgtlRepo.replace(/^~(?=$|\/)/, process.env.HOME || "~")) : path.resolve(root, "../..");
const canonical = path.join(dgtlRoot, "platform/app/dgtl-tokens.css");
const driftSkip = dgtlRepo || existsSync(canonical) ? false : "needs dgtl's canonical tokens: set DGTL_REPO to a dgtl checkout";

test("the app's copy of the token layer matches dgtl's platform/app/dgtl-tokens.css", { skip: driftSkip }, async () => {
  assert.ok(existsSync(canonical), `DGTL_REPO=${dgtlRepo} has no platform/app/dgtl-tokens.css`);
  const [ours, theirs] = await Promise.all([readFile(path.join(root, "ui/dgtl-tokens.css"), "utf8"), readFile(canonical, "utf8")]);
  assert.equal(ours, theirs, "re-copy dgtl's platform/app/dgtl-tokens.css into ui/dgtl-tokens.css");
});

test("the gold token is the brand gold", async () => {
  const css = await readFile(path.join(root, "ui/dgtl-tokens.css"), "utf8");
  assert.match(css, /--gold:\s*#F0CF50;/i);
});

test("forge.css carries no hex literals: tokens only", async () => {
  const css = stripComments(await readFile(path.join(root, "ui/forge.css"), "utf8"));
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/i);
  assert.doesNotMatch(css, /rgba?\(\s*240\s*,\s*207\s*,\s*80/i, "gold written out by value");
});

test("gold is rationed: the primary action, the focus ring, the playhead and the eyebrow", async () => {
  const css = stripComments(await readFile(path.join(root, "ui/forge.css"), "utf8"));
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, , body]) => /var\(--(gold|core-accent)/.test(body)).map(([, selector]) => selector.trim());
  const allowed = [/^html \.core-shell$/, /focus-visible$/, /^\.core-button\.is-primary/];
  const stray = rules.filter((selector) => !allowed.some((rule) => rule.test(selector)));
  assert.deepEqual(stray, [], "gold marks the primary action and brand moments; states use the functional palette");
});

test("the UI loads the tokens before its own stylesheet, and Manrope ships with its licence", async () => {
  const main = await readFile(path.join(root, "ui/main.jsx"), "utf8");
  assert.ok(main.indexOf("dgtl-tokens.css") > -1 && main.indexOf("dgtl-tokens.css") < main.indexOf("forge.css"));
  for (const weight of ["400Regular", "500Medium", "600SemiBold", "700Bold", "800ExtraBold"]) {
    assert.ok(existsSync(path.join(root, `assets/fonts/manrope/Manrope_${weight}.ttf`)), weight);
  }
  assert.match(await readFile(path.join(root, "assets/fonts/manrope/OFL.txt"), "utf8"), /SIL OPEN FONT LICENSE/i);
});

test("nothing under lib/, server/ or ui/ imports from platform/", async () => {
  const { readdir } = await import("node:fs/promises");
  const files = [];
  for (const dir of ["lib", "lib/engine", "server", "ui"]) {
    for (const name of await readdir(path.join(root, dir))) if (/\.(m?js|jsx)$/.test(name)) files.push(path.join(dir, name));
  }
  for (const file of files) {
    const src = await readFile(path.join(root, file), "utf8");
    assert.doesNotMatch(src, /from\s+["'][^"']*platform\//, `${file} imports from platform/`);
  }
});
