// Draws the browser extension's icons (extension/icons/) from the app's own
// icon (assets/brand/app-icon.svg): the toolbar sizes crop the margin so the
// mark reads at 16px; 128 keeps it, as the Chrome Web Store expects.
//
//   node scripts/extension-icons.mjs

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { APP_ROOT } from "../lib/paths.js";

const svg = readFileSync(path.join(APP_ROOT, "assets", "brand", "app-icon.svg"), "utf8");
const cropped = svg.replace(/viewBox="[^"]*"/, 'viewBox="92.16 92.16 839.68 839.68"');

for (const size of [16, 32, 48, 128]) {
  const source = size === 128 ? svg : cropped;
  const png = new Resvg(source, { fitTo: { mode: "width", value: size } }).render().asPng();
  const file = path.join(APP_ROOT, "extension", "icons", `icon-${size}.png`);
  writeFileSync(file, png);
  console.log(`${path.relative(APP_ROOT, file)}  ${png.length} bytes`);
}
