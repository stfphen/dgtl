// Culture Engine: per-tenant settings, the brand graphics are drawn in, and
// the tenant toggle. DGTL is the default (and the tenant it runs for); DMTV's
// original engine is kept as config, switched off.

import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DGTL_TOKENS } from "../lib/passes/brandKit.js";
import {
  CultureConfigError,
  DEFAULT_CULTURE_SETTINGS,
  cultureSettingsForTenant,
  resolveCultureBrand,
  validateDimensions
} from "../lib/culture/settings.js";
import { cultureBlockFor, cultureCronAuthorized, liveTenantConfig } from "../lib/culture/http.js";
import { CODE_CULTURE_BLOCKS } from "../lib/tenants/cultureBlocks.js";
import { dgtlGroupTenant } from "../lib/tenants/dgtlGroup.js";
import { dmtvTenant } from "../lib/tenants/dmtv.js";
import { heuristicSubscores, computeFinal, heuristicSummary } from "../lib/culture/analyze.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("DGTL Group has the engine on, with the DGTL defaults and its own logo", () => {
  const s = cultureSettingsForTenant(dgtlGroupTenant);
  assert.equal(s.enabled, true);
  assert.equal(s.templatePack, "dgtl_editorial");
  assert.equal(s.brand.name, "DGTL Group");
  assert.equal(s.brand.logo, "/assets/brand/dgtl-logo.svg");
  assert.equal(s.brand.watermark, "spark");
  assert.equal(s.brand.handle, "dgtlgroup.io");
  assert.deepEqual(s.franchises.map((f) => f.key), DEFAULT_CULTURE_SETTINGS.franchises.map((f) => f.key));
  assert.ok(s.captionPlatforms.includes("linkedin"), "DGTL sells to brands: LinkedIn captions");
});

test("DGTL graphics take every colour from the DGTL tokens, never a second palette", () => {
  const { colors } = resolveCultureBrand(dgtlGroupTenant);
  assert.equal(colors.background, DGTL_TOKENS["--bg"]);
  assert.equal(colors.accent, DGTL_TOKENS["--gold"]);
  assert.equal(colors.text, DGTL_TOKENS["--text"]);
  assert.equal(colors.line, DGTL_TOKENS["--border"]);
  assert.equal(colors.kicker, DGTL_TOKENS["--gold-tan"]);
});

test("DMTV keeps its original engine as config, switched off", () => {
  const s = cultureSettingsForTenant(dmtvTenant);
  assert.equal(s.enabled, false);
  assert.equal(s.templatePack, "flyer_square");
  assert.equal(s.brand.name, "DMTV");
  assert.equal(s.brand.handle, "@dmtv");
  assert.equal(s.brand.watermark, "none", "DGTL's spark is never inherited");
  assert.equal(s.brand.colors.accent, "#E8C24A");
  assert.equal(s.franchises.length, 8);
  assert.ok(s.franchises.some((f) => f.name === "Who Ran The City"));
  assert.ok(s.dimensions.some((d) => d.kind === "max_of" && d.maxOf.length === 3), "category_fit is the best of three lanes");
  assert.equal(s.dimensions.reduce((sum, d) => sum + d.weight, 0), 100);
  assert.ok(s.starterSources.length >= 20);
});

test("the original DMTV test item still scores as a strong fit under DMTV's config", () => {
  const s = cultureSettingsForTenant(dmtvTenant);
  const item = {
    title: "Artist X announces new project with visual campaign",
    raw_text: "Toronto rapper Artist X announced a new mixtape with a streetwear capsule drop and a release party at a downtown club this weekend.",
    category_tags: ["hip_hop", "toronto", "streetwear", "nightlife"],
    published_at: new Date().toISOString()
  };
  const sub = heuristicSubscores(item, heuristicSummary(item, s), s);
  const { final_score, recommendation } = computeFinal(sub, s);
  assert.ok(final_score >= 60, `scored ${final_score}`);
  assert.notEqual(recommendation, "needs_human_review");
});

test("a tenant with an empty block inherits the defaults in its own brand", () => {
  const s = cultureSettingsForTenant({ brand: { name: "Acme", primaryColor: "#3366FF", logo: "https://cdn.example.com/logo.png" }, culture: { enabled: true } });
  assert.equal(s.enabled, true);
  assert.equal(s.brand.name, "Acme");
  assert.equal(s.brand.colors.accent, "#3366FF", "the tenant's primary colour is its accent");
  assert.equal(s.brand.logo, "", "a remote logo is never fetched by the renderer");
  assert.equal(s.templatePack, "dgtl_editorial");
});

test("no tenant block means the engine is off", () => {
  assert.equal(cultureSettingsForTenant({ brand: { name: "X" } }).enabled, false);
  assert.equal(cultureSettingsForTenant({ culture: { enabled: "yes" } }).enabled, false, "only a literal true turns it on");
});

test("bad scoring config fails loudly, not halfway through a run", () => {
  const dims = DEFAULT_CULTURE_SETTINGS.dimensions;
  assert.throws(() => cultureSettingsForTenant({ culture: { dimensions: dims.slice(1) } }), CultureConfigError, "weights must sum to 100");
  const noSafety = dims.filter((d) => d.kind !== "rights_safety").map((d) => (d.key === "culture_fit" ? { ...d, weight: d.weight + 5 } : d));
  assert.throws(() => cultureSettingsForTenant({ culture: { dimensions: noSafety } }), /rights_safety/);
  assert.throws(
    () => validateDimensions([{ key: "a", weight: 100, kind: "max_of", maxOf: ["missing"] }, { key: "b", weight: 0, kind: "brand_safety", maxOf: [] }, { key: "c", weight: 0, kind: "rights_safety", maxOf: [] }]),
    /unknown dimension/
  );
  assert.throws(() => cultureSettingsForTenant({ culture: { franchises: [{ key: "Bad Key" }] } }), /franchise/);
});

test("the stored block wins; a tenant without one falls back to the code-side block for its slug", () => {
  assert.deepEqual(Object.keys(CODE_CULTURE_BLOCKS).sort(), ["dgtl-group", "dmtv"]);
  // A production row seeded before the engine existed has no block.
  const { culture: _drop, ...bareRow } = dgtlGroupTenant;
  assert.equal(cultureBlockFor(bareRow).enabled, true);
  assert.equal(cultureSettingsForTenant(liveTenantConfig(bareRow)).enabled, true);
  // Once the toggle has written a block, that block is the one read.
  assert.equal(cultureBlockFor({ ...bareRow, culture: { enabled: false } }).enabled, false);
  // An unknown tenant with no block has none.
  assert.equal(cultureBlockFor({ slug: "someone-else" }), null);
  assert.equal(liveTenantConfig({ slug: "someone-else", brand: { name: "S" } }).culture, undefined);
});

test("the culture block is read from the stored config, not a stale published snapshot", () => {
  const tenant = { ...dgtlGroupTenant, culture: { enabled: false }, publishedConfig: { ...dgtlGroupTenant, culture: { enabled: true } } };
  assert.equal(cultureSettingsForTenant(liveTenantConfig(tenant)).enabled, false);
});

test("the cron token must be set, long and exact", () => {
  const saved = process.env.CULTURE_CRON_TOKEN;
  try {
    delete process.env.CULTURE_CRON_TOKEN;
    assert.equal(cultureCronAuthorized("Bearer anything"), false, "unset = cron off");
    process.env.CULTURE_CRON_TOKEN = "short";
    assert.equal(cultureCronAuthorized("Bearer short"), false, "too short to trust");
    process.env.CULTURE_CRON_TOKEN = "x".repeat(32);
    assert.equal(cultureCronAuthorized(`Bearer ${"x".repeat(32)}`), true);
    assert.equal(cultureCronAuthorized(`Bearer ${"x".repeat(31)}y`), false);
    assert.equal(cultureCronAuthorized("x".repeat(32)), false, "Bearer scheme required");
  } finally {
    if (saved === undefined) delete process.env.CULTURE_CRON_TOKEN;
    else process.env.CULTURE_CRON_TOKEN = saved;
  }
});

test("lib/culture names no client: every tenant-specific value lives in lib/tenants", async () => {
  const dir = path.join(root, "lib", "culture");
  const files = [];
  const walk = async (d) => {
    for (const entry of await readdir(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.name.endsWith(".js")) files.push(full);
    }
  };
  await walk(dir);
  const banned = /\b(dmtv|polish ?stone|elixr|on-?home|funded-growth|dgtl-group)\b/i;
  for (const file of files) {
    const code = (await readFile(file, "utf8")).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(code, banned, `${path.relative(root, file)} hardcodes a client`);
  }
});

// docker-compose passes the app container an explicit list of variables, so a
// setting the culture code reads but compose omits could never be set in
// production. Path overrides for tests/dev have correct defaults in the image.
test("compose passes every Culture Engine setting through from .env", async () => {
  const { readFile, readdir } = await import("node:fs/promises");
  const pathMod = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const root = pathMod.resolve(pathMod.dirname(fileURLToPath(import.meta.url)), "..");
  const files = [];
  const walk = async (dir) => {
    for (const entry of await readdir(pathMod.join(root, dir), { withFileTypes: true })) {
      const rel = pathMod.join(dir, entry.name);
      if (entry.isDirectory()) await walk(rel);
      else if (/\.(js|jsx|mjs)$/.test(entry.name)) files.push(rel);
    }
  };
  for (const dir of ["lib/culture", "app/api/core/culture", "app/api/cron/culture"]) await walk(dir);
  const source = (await Promise.all(files.map((f) => readFile(pathMod.join(root, f), "utf8")))).join("\n");
  const PATH_OVERRIDES = new Set(["CULTURE_FONT_DIR", "CULTURE_PUBLIC_DIR", "DATABASE_URL"]);
  const names = [...new Set([...source.matchAll(/env\.([A-Z][A-Z0-9_]+)/g)].map((m) => m[1]))].filter((n) => !PATH_OVERRIDES.has(n));
  assert.ok(names.includes("CULTURE_CRON_TOKEN") && names.includes("CULTURE_AI"), names.join(","));
  const compose = await readFile(pathMod.join(root, "docker-compose.yml"), "utf8");
  const missing = names.filter((name) => !new RegExp(`\\n\\s+${name}: \\$\\{${name}:-[^}]*\\}`).test(compose));
  assert.deepEqual(missing, [], `read by the culture code but not passed through docker-compose.yml: ${missing.join(", ")}`);
  assert.match(compose, /CULTURE_CRON_TOKEN: \$\{CULTURE_CRON_TOKEN:-\}/, "the cron token has no literal default");
});

// A feed item's summary lives on its analysis (item.analysis.summary). Reading
// item.summary crashed the whole Culture page when a Feed row was expanded
// (found in local QA, 2026-12-11); there is no JSX renderer in this suite, so
// the source is checked instead.
test("the Culture workspace reads a feed item's summary from its analysis", async () => {
  const src = await readFile(fileURLToPath(new URL("../components/culture/CultureWorkspace.jsx", import.meta.url)), "utf8");
  assert.doesNotMatch(src, /\bitem\.summary\b/, "use item.analysis.summary; item.summary is undefined");
  for (const field of ["why_it_matters", "risk_notes"]) {
    assert.match(src, new RegExp(`item\\.analysis\\.summary\\.${field}\\b`), `${field} is rendered from item.analysis.summary`);
  }
});
