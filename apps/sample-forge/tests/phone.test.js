// The phone layout: the page and the stylesheet agree on what a phone is, and
// the Mac window can never be narrow enough to get it.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFile(path.join(root, file), "utf8");
const phoneQuery = async () => (await read("ui/util.js")).match(/const PHONE = "([^"]+)"/)?.[1];

test("the page and forge.css use the same phone breakpoint", async () => {
  const query = await phoneQuery();
  assert.ok(query);
  assert.ok((await read("ui/forge.css")).includes(`@media ${query} {`));
});

test("the phone breakpoint stays under the Mac window's minimum width", async () => {
  const min = Number((await read("native/SampleForgeApp.swift")).match(/minSize = NSSize\(width: (\d+)/)?.[1]);
  const widths = [...(await phoneQuery()).matchAll(/max-width: (\d+)px/g)].map((m) => Number(m[1]));
  assert.ok(min > 0 && widths.length > 0);
  assert.ok(Math.max(...widths) < min);
});
