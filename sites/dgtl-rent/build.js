#!/usr/bin/env node
/**
 * Produces dist/ — a plain static site that can be dropped on any host.
 *
 * Two things stand between the dev build and a deployable one:
 *
 *   1. flight.html's import map points at /three/..., which only resolves
 *      because server.js mounts node_modules at that path. On a static host
 *      it 404s and the page is blank. Here three is vendored into dist and
 *      the map is rewritten to RELATIVE paths, so the site also works from a
 *      subdirectory (example.com/floor/) without edits.
 *
 *   2. public/index.html is the tile inspector — a debug tool. Shipping it as
 *      the homepage would make a dev instrument the front door. dist/index.html
 *      is the flight; the inspector and the 4.2 MB of tiles stay out of dist
 *      and remain in the repo for reference.
 *
 * No dependencies, no bundler. `node build.js`.
 */
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const DIST = path.join(ROOT, "dist");
const VENDOR = "vendor/three";

// Exactly what flight.html imports, plus what those addons import relatively.
// LineSegments2 pulls '../lines/LineSegmentsGeometry.js' and '../lines/LineMaterial.js',
// so the directory shape has to be preserved, not flattened.
const THREE_FILES = [
  "build/three.module.js",
  "examples/jsm/lines/LineSegments2.js",
  "examples/jsm/lines/LineSegmentsGeometry.js",
  "examples/jsm/lines/LineMaterial.js",
];

const copy = (from, to) => {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
};

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

// --- the page ---------------------------------------------------------------
const src = path.join(ROOT, "public", "flight.html");
let html = fs.readFileSync(src, "utf8");

const before = html;
html = html
  .replace('"three": "/three/build/three.module.js"', `"three": "./${VENDOR}/build/three.module.js"`)
  .replace('"three/addons/": "/three/examples/jsm/"', `"three/addons/": "./${VENDOR}/examples/jsm/"`);

if (html === before) {
  console.error("✗ import map not rewritten — the paths in flight.html changed shape.");
  console.error("  Fix the replacements in build.js; shipping this would give a blank page.");
  process.exit(1);
}
// Any root-absolute URL would break a subdirectory deploy. Scope the check to
// real URL positions — a blanket scan matches regex literals like /\s+/g in the
// page's own JS, and a warning that is always wrong is a warning nobody reads.
const absolute = [...html.matchAll(/(?:href|src)\s*=\s*["'](\/(?!\/)[^"']*)/g)]
  .concat([...html.matchAll(/url\(\s*["']?(\/(?!\/)[^"')]*)/g)])
  .map((m) => m[1]);
if (absolute.length) {
  console.warn("! root-absolute URLs will break a subdirectory deploy:",
    [...new Set(absolute)].join(", "));
}

fs.writeFileSync(path.join(DIST, "index.html"), html);

// The contact form posts to /api/lead, which only exists when dist/ is served by
// serve.js. Uploading dist/ to a dumb static host leaves the walkthrough perfect
// and the form dead (it falls back to "email us instead"). That is a deliberate
// degradation, but it should never be a surprise — say it at build time.
if (!/id="join-form"/.test(html)) {
  console.error("✗ contact form not found in flight.html — the lead capture is gone.");
  process.exit(1);
}
const action = html.match(/<form[^>]*id="join-form"[^>]*action="([^"]*)"/);
if (!action || action[1] !== "/api/lead") {
  console.error(`✗ form action is ${action ? action[1] : "missing"}, expected /api/lead.`);
  process.exit(1);
}

// --- three ------------------------------------------------------------------
let missing = 0;
for (const f of THREE_FILES) {
  const from = path.join(ROOT, "node_modules", "three", f);
  if (!fs.existsSync(from)) { console.error("✗ missing", f); missing++; continue; }
  copy(from, path.join(DIST, VENDOR, f));
}
if (missing) { console.error("Run npm install first."); process.exit(1); }

// --- host niceties ----------------------------------------------------------
fs.writeFileSync(path.join(DIST, "_headers"), `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
/vendor/*
  Cache-Control: public, max-age=31536000, immutable
`);

const bytes = (d) => fs.readdirSync(d, { withFileTypes: true })
  .reduce((n, e) => n + (e.isDirectory()
    ? bytes(path.join(d, e.name))
    : fs.statSync(path.join(d, e.name)).size), 0);

console.log(`✓ dist/  ${(bytes(DIST) / 1e6).toFixed(2)} MB`);
console.log("  index.html + vendored three.");
console.log("  Serve with 'npm start' (serve.js) so POST /api/lead exists.");
console.log("  Uploaded to a static host it still renders — the form degrades to 'email us'.");
