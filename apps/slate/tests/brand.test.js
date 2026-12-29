// Brand rules: the token layer and the shell are pinned copies of the
// platform's, the app's own code uses tokens only, gold is rationed, and the
// fonts ship with their licence.
//
// The pins compare against the dgtl monorepo. Inside it they find it by path;
// in the standalone repo set DGTL_REPO to a dgtl checkout, or they are skipped.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dgtl = process.env.DGTL_REPO ? path.resolve(process.env.DGTL_REPO) : path.resolve(root, "../..");
const canonical = { tokens: path.join(dgtl, "platform/app/dgtl-tokens.css"), core: path.join(dgtl, "platform/app/(core)/core.css") };
const skip = (file) => (existsSync(file) ? false : "no dgtl checkout here: set DGTL_REPO to one to run this");
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const read = (file) => readFile(path.join(root, file), "utf8");

async function sources() {
  const files = [];
  for (const dir of ["lib", "lib/shared", "server", "ui"]) {
    for (const name of await readdir(path.join(root, dir))) if (/\.(m?js|jsx|html)$/.test(name)) files.push(path.join(dir, name));
  }
  return files;
}

test("the app's copy of the token layer matches platform/app/dgtl-tokens.css", { skip: skip(canonical.tokens) }, async () => {
  assert.equal(await read("ui/dgtl-tokens.css"), await readFile(canonical.tokens, "utf8"), "re-copy platform/app/dgtl-tokens.css into ui/dgtl-tokens.css");
});

test("the app's copy of the shell matches platform/app/(core)/core.css", { skip: skip(canonical.core) }, async () => {
  assert.equal(await read("ui/core.css"), await readFile(canonical.core, "utf8"), "re-copy platform/app/(core)/core.css into ui/core.css");
});

test("the gold token is the brand gold, and the typeface is Manrope", async () => {
  assert.match(await read("ui/dgtl-tokens.css"), /--gold:\s*#F0CF50;/i);
  assert.match(stripComments(await read("ui/slate.css")), /--font-manrope:\s*"Manrope"/);
});

test("slate.css carries no colour by value: tokens only", async () => {
  const css = stripComments(await read("ui/slate.css"));
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/i);
  assert.doesNotMatch(css, /\b(rgba?|hsla?|oklch|oklab|lab|lch)\(\s*[\d.]/i, "a colour written out by value");
});

test("no component, page or export template hardcodes a colour", async () => {
  for (const file of await sources()) {
    const src = await read(file);
    assert.doesNotMatch(src, /#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})\b(?![\w-])/i, `${file} has a hex colour`);
    assert.doesNotMatch(src, /\brgba?\(\s*\d/i, `${file} has an rgb colour`);
  }
});

test("gold is rationed: the primary action, the focus ring and brand moments only", async () => {
  const css = stripComments(await read("ui/slate.css"));
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, , body]) => /var\(--(gold|core-accent)/.test(body)).map(([, selector]) => selector.trim());
  const allowed = [/focus-visible$/, /^\.core-button\.is-primary/];
  assert.deepEqual(rules.filter((selector) => !allowed.some((rule) => rule.test(selector))), [], "states use the functional palette (--success/--warning/--error/--info), never gold");
});

test("node status and image state are drawn from the functional palette", async () => {
  const css = stripComments(await read("ui/slate.css"));
  for (const token of ["--success", "--warning", "--info"]) assert.match(css, new RegExp(`var\\(${token}\\b`), token);
});

test("the UI loads the tokens before its own stylesheet, and Manrope ships with its licence", async () => {
  const main = await read("ui/main.jsx");
  const order = ["@xyflow/react/dist/base.css", "dgtl-tokens.css", "core.css", "slate.css"].map((name) => main.indexOf(name));
  assert.ok(order.every((at) => at > -1), "all four stylesheets are imported");
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "the canvas base, then tokens, then the shell, then Slate's own");
  for (const weight of ["400Regular", "500Medium", "600SemiBold", "700Bold", "800ExtraBold"]) {
    assert.ok(existsSync(path.join(root, `assets/fonts/manrope/Manrope_${weight}.ttf`)), weight);
  }
  assert.match(await read("assets/fonts/manrope/OFL.txt"), /SIL OPEN FONT LICENSE/i);
});

test("nothing under lib/, server/ or ui/ imports from platform/ or reaches outside the app", async () => {
  for (const file of await sources()) {
    const src = await read(file);
    assert.doesNotMatch(src, /from\s+["'][^"']*platform\//, `${file} imports from platform/`);
    for (const [, spec] of src.matchAll(/(?:from|import)\s*\(?\s*["'](\.[^"']+)["']/g)) {
      const target = path.resolve(root, path.dirname(file), spec);
      assert.ok(target.startsWith(root + path.sep), `${file} imports ${spec}, which is outside the app`);
    }
  }
});

test("the app makes no network call of its own and ships no key", async () => {
  // The chat is Claude Code on this Mac's sign-in; nothing else leaves the machine.
  // Two files may open a connection, both to 127.0.0.1 and nowhere else: lib/universe.js talks to
  // DGTL Studio, and lib/clipvault.js reads ClipVault (the owner allowed the second on 2026-12-28).
  const LOCAL = ["lib/universe.js", "lib/clipvault.js"];
  const seen = [];
  for (const file of (await sources()).filter((f) => !f.startsWith("ui/"))) {
    const src = await read(file);
    assert.doesNotMatch(src, /\bfetch\s*\(|node:https|require\(["']https["']\)|new WebSocket/, `${file} makes a network call`);
    if (LOCAL.includes(file)) seen.push(file);
    // ClipVault is only ever read: every request that file can send is a GET.
    if (file === "lib/clipvault.js") assert.deepEqual([...new Set([...src.matchAll(/\bmethod: ("[A-Z]+"|[A-Za-z]+)/g)].map((m) => m[1]))], ['"GET"'], `${file} sends something other than a GET`);
    if (!LOCAL.includes(file)) assert.doesNotMatch(src, /\brequest\s*[({,}].*node:http|http\.(request|get)\s*\(|node:(net|tls|dgram|http2)/, `${file} opens a connection`);
    else assert.deepEqual([...src.matchAll(/\bhost: ([^,]+),/g)].map((m) => m[1]).concat(src.match(/const HOST = (.+);/)[1]), ["HOST", '"127.0.0.1"']);
    assert.doesNotMatch(src, /sk-ant-[A-Za-z0-9_-]{8,}/, `${file} carries a key`);
  }
  assert.deepEqual(seen.sort(), [...LOCAL].sort(), "both files are still where this test looks for them");
  for (const file of (await sources()).filter((f) => f.startsWith("ui/"))) {
    assert.doesNotMatch(await read(file), /https?:\/\/(?!www\.w3\.org)[a-z0-9.-]+\.[a-z]{2,}/i, `${file} names an outside host`);
  }
  const ignore = await read(".gitignore");
  for (const rule of ["node_modules", ".slate", "ui/dist", "api-key.txt", ".env"]) assert.ok(ignore.includes(rule), `.gitignore should cover ${rule}`);
});
