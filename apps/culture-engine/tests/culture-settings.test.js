// Culture Engine: per-desk settings, the brand graphics are drawn in, and
// the app's brand rules. DGTL is the default (and the tenant it runs for); DMTV's
// original engine is kept as config, switched off.

import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DGTL_TOKENS } from "../lib/vendor/brandKit.js";
import {
  CultureConfigError,
  DEFAULT_CULTURE_SETTINGS,
  cultureSettingsForTenant,
  disclaimerFor,
  resolveCultureBrand,
  validateDimensions
} from "../lib/settings.js";
import { dgtlGroupProfile as dgtlGroupTenant } from "../profiles/dgtl-group.js";
import { dmtvProfile as dmtvTenant } from "../profiles/dmtv.js";
import { henleyPartnersProfile as henleyTenant } from "../profiles/henley-partners.js";
import { yangProfile } from "../profiles/yang.js";
import { PROFILES } from "../profiles/index.js";
import { contrastRatio } from "../lib/vendor/brandKit.js";
import { heuristicSubscores, computeFinal, heuristicSummary, scoreSystem, summarySystem } from "../lib/analyze.js";
import { packageSystem } from "../lib/package.js";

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
  assert.equal(s.templatePack, "grain_poster");
  assert.equal(s.brand.name, "DMTV");
  assert.equal(s.brand.handle, "@dmtv");
  assert.equal(s.brand.watermark, "none", "DGTL's spark is never inherited");
  // DMTV's palette is its site's ink and paper; its type is its 2026 posts': Anton capitals, Geist.
  assert.equal(s.brand.colors.background, "#0A0A0B");
  assert.equal(s.brand.colors.accent, "#F4F4F2");
  for (const hex of Object.values(s.brand.colors)) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    assert.ok(Math.max(r, g, b) - Math.min(r, g, b) <= 2, `no hue in DMTV's palette (${hex})`);
  }
  assert.deepEqual([s.brand.fontHeading, s.brand.fontLabel, s.brand.fontBody], ["Anton", "Anton", "Geist"]);
  assert.equal(s.brand.photoFinish, "colour", "the posts use full-colour photos");
  assert.deepEqual(s.brand.grounds, ["grain", "denim", "blue_wall"]);
  assert.equal(s.brand.prompt, "Let us know in the comments");
  assert.equal(s.brand.actionLabel, "Follow");
  assert.equal(s.brand.mark, "", "the corner wordmark waits for DMTV's own file");
  // Question-led: every post and cover asks, and the mock has lines to ask with.
  assert.equal(s.hookStyle, "question");
  assert.ok(s.postFormats.includes("Question"));
  assert.ok(s.questions.default.length >= 3 && s.questions.sneakers.every((q) => q.endsWith("?")));
  assert.equal(s.franchises.length, 8);
  assert.ok(s.franchises.some((f) => f.name === "Who Ran The City"));
  assert.ok(s.dimensions.some((d) => d.kind === "max_of" && d.maxOf.length === 3), "category_fit is the best of three lanes");
  assert.equal(s.dimensions.reduce((sum, d) => sum + d.weight, 0), 100);
  assert.ok(s.starterSources.length >= 20);
});

test("hook style, question lines, grounds and a series mark are cleaned, and default to nothing", () => {
  const dgtl = cultureSettingsForTenant(dgtlGroupTenant);
  assert.equal(dgtl.hookStyle, "headline", "a desk writes headlines unless it asks for questions");
  assert.deepEqual(dgtl.questions, {});
  assert.deepEqual(dgtl.brand.grounds, []);
  assert.equal(dgtl.brand.prompt, "");
  assert.ok(dgtl.franchises.every((f) => f.mark === ""));
  const odd = cultureSettingsForTenant({
    ...dmtvTenant,
    culture: {
      ...dmtvTenant.culture,
      hookStyle: "shout",
      questions: { default: ["Why?", "", 7], not_a_category: ["Nope?"], sneakers: "Cop?" },
      brand: { ...dmtvTenant.culture.brand, grounds: ["grain", "lava", "grain"] },
      franchises: [{ key: "a", name: "A", mark: "https://example.com/x.png" }, { key: "b", name: "B", mark: "/assets/brand/../../package.json" }, { key: "c", name: "C", mark: "/assets/brand/show.svg" }]
    }
  });
  assert.equal(odd.hookStyle, "headline");
  assert.deepEqual(odd.questions, { default: ["Why?", "7"] }, "known categories only, empty lines dropped");
  assert.deepEqual(odd.brand.grounds, ["grain"], "known grounds, once each");
  assert.deepEqual(odd.franchises.map((f) => f.mark), ["", "", "/assets/brand/show.svg"], "a local file or nothing");
});

test("Yang's desk runs on the slash-bar pack in the Razor palette, with its rules", () => {
  assert.ok(PROFILES.some((p) => p.id === "yang"), "registered");
  const s = cultureSettingsForTenant(yangProfile);
  assert.equal(s.enabled, true);
  assert.equal(s.templatePack, "slash_bar");
  assert.equal(s.brand.name, "Yang");
  assert.equal(s.brand.handle, "t.me/yangtrades");
  assert.equal(s.brand.watermark, "none", "DGTL's spark is never inherited");
  assert.equal(s.brand.fontHeading, "Anton");
  assert.equal(s.brand.fontBody, "Archivo");
  assert.equal(s.brand.type.number.family, "JetBrains Mono", "data in the mono");
  assert.equal(s.brand.type.display.case, "upper");
  assert.equal(s.brand.vignette, false, "no gradients in the kit");
  assert.equal(s.brand.colors.accent, "#D4FF1F");
  assert.equal(s.brand.colors.onAccent, "#0A0A0A");
  const dgtlColors = new Set(Object.values(resolveCultureBrand(dgtlGroupTenant).colors).map((c) => c.toLowerCase()));
  for (const [key, value] of Object.entries(s.brand.colors)) {
    assert.ok(!dgtlColors.has(value.toLowerCase()) || ["#ffffff", "#0a0a0a"].includes(value.toLowerCase()), `${key} ${value} is not a DGTL token leaking through`);
  }
  assert.equal(s.dimensions.reduce((sum, d) => sum + d.weight, 0), 100);
  assert.deepEqual(s.franchises.map((f) => f.key), ["market_take", "setup_sunday", "the_desk", "the_court", "fit_and_road"]);
  assert.ok(s.rules.some((r) => /memecoins/.test(r)));
  assert.equal(disclaimerFor(s, "market_take"), "Not financial advice. Trading involves risk of loss.");
  assert.equal(disclaimerFor(s, "the_court"), "");
  assert.ok(s.starterSources.filter((src) => src.is_active !== false && src.source_type === "rss").length >= 12);
  for (const src of s.starterSources.filter((x) => x.is_active === false)) assert.ok(src.notes, `${src.name} says why it is paused`);
});

test("desk rules reach every AI step, and only the desks that have them", () => {
  const y = cultureSettingsForTenant(yangProfile);
  for (const prompt of [summarySystem(y), scoreSystem(y), packageSystem(y)]) assert.match(prompt, /No memecoins, coins or token projects/);
  assert.match(scoreSystem(y), /brand_safety is LOW \(4 or under\) when the item would break/);
  assert.match(packageSystem(y), /The host adds the sign-off/);
  const d = cultureSettingsForTenant(dgtlGroupTenant);
  for (const prompt of [summarySystem(d), scoreSystem(d), packageSystem(d)]) assert.doesNotMatch(prompt, /Hard rules|desk rules|host adds/);
  assert.throws(() => cultureSettingsForTenant({ culture: { disclaimer: { text: "x", franchises: ["nope"] } } }), /unknown franchise nope/);
  assert.equal(cultureSettingsForTenant({ culture: { disclaimer: { text: "  " } } }).disclaimer, null);
});

test("a memecoin story never clears Yang's safety gate on keywords alone", () => {
  const y = cultureSettingsForTenant(yangProfile);
  const item = { title: "New memecoin token presale promises guaranteed gains", raw_excerpt: "An airdrop for early buyers.", category_tags: ["spot_crypto"], published_at: new Date().toISOString() };
  const sub = heuristicSubscores(item, heuristicSummary(item, y), y);
  assert.ok(sub.brand_safety <= 4, `brand safety ${sub.brand_safety}`);
  assert.equal(computeFinal(sub, y).recommendation, "needs_human_review");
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

test("the Henley & Partners desk: its own lane, pack, palette and type, every graphic tagged as a concept", () => {
  assert.ok(PROFILES.includes(henleyTenant), "registered");
  const s = cultureSettingsForTenant(henleyTenant);
  assert.equal(s.enabled, true);
  assert.equal(s.templatePack, "atlas_editorial");
  assert.equal(s.brand.name, "Henley & Partners");
  assert.equal(s.brand.handle, "henleyglobal.com");
  assert.equal(s.brand.watermark, "globe");
  assert.equal(s.brand.tag, "Concept by Oction");
  assert.equal(s.brand.logo, "", "typeset wordmark until the official logo arrives");
  assert.match(s.brand.fontHeading, /^EB Garamond/);
  assert.match(s.brand.fontBody, /^Roboto/);
  assert.deepEqual(
    Object.fromEntries(["background", "surface", "accent", "paper", "ink", "inkMuted", "inkAccent"].map((k) => [k, s.brand.colors[k]])),
    { background: "#16202A", surface: "#405363", accent: "#C1C5C8", paper: "#F7F7F7", ink: "#212529", inkMuted: "#565B61", inkAccent: "#405363" }
  );
  assert.equal(s.dimensions.reduce((sum, d) => sum + d.weight, 0), 100);
  assert.ok(s.riskKeywords.includes("sanction") && s.riskKeywords.includes("golden passport"), "lane-specific risks gate the queue");
  for (const source of s.starterSources) {
    assert.match(source.url, /^https:\/\//, source.name);
    if (source.is_active === false) assert.match(source.notes || "", /2026-12-11/, `${source.name} says why it is off, and when that was checked`);
  }
});

test("the paper ground is checked against itself, so a desk's light colours stay legible", () => {
  const brand = resolveCultureBrand({ culture: { brand: { colors: { paper: "#F7F7F7", ink: "#DDDDDD", inkMuted: "#E5E5E5", inkAccent: "not-a-colour" } } } });
  assert.ok(contrastRatio(brand.colors.ink, brand.colors.paper) >= 7);
  assert.ok(contrastRatio(brand.colors.inkMuted, brand.colors.paper) >= 4.5);
  assert.ok(contrastRatio(brand.colors.inkAccent, brand.colors.paper) >= 4.5);
  const dgtl = cultureSettingsForTenant(dgtlGroupTenant).brand;
  assert.equal(dgtl.tag, "", "no tag unless a desk asks for one");
  assert.equal(resolveCultureBrand({ culture: { brand: { watermark: "comet" } } }).watermark, "none");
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


test("lib/ names no client: every desk-specific value lives in profiles/", async () => {
  const files = [];
  const walk = async (d) => {
    for (const entry of await readdir(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.name.endsWith(".js")) files.push(full);
    }
  };
  await walk(path.join(root, "lib"));
  const banned = /\b(dmtv|polish ?stone|elixr|on-?home|funded-growth|dgtl-group|oction|henley|yang|razor|yangtrades)\b/i;
  for (const file of files) {
    const code = (await readFile(file, "utf8")).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(code, banned, `${path.relative(root, file)} hardcodes a client`);
  }
});

test("nothing in the app imports from platform/", async () => {
  const files = [];
  const walk = async (d) => {
    for (const entry of await readdir(d, { withFileTypes: true })) {
      if (["node_modules", "dist"].includes(entry.name)) continue;
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (/\.(js|jsx|mjs)$/.test(entry.name)) files.push(full);
    }
  };
  for (const dir of ["lib", "profiles", "server", "ui"]) await walk(path.join(root, dir));
  for (const file of files) {
    assert.doesNotMatch(await readFile(file, "utf8"), /from\s+["'][^"']*platform\//, `${path.relative(root, file)} imports from platform/`);
  }
});

test(".env.example documents every setting the app reads", async () => {
  const files = [];
  const walk = async (d) => {
    for (const entry of await readdir(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (/\.(js|mjs)$/.test(entry.name)) files.push(full);
    }
  };
  for (const dir of ["lib", "server"]) await walk(path.join(root, dir));
  const source = (await Promise.all(files.map((f) => readFile(f, "utf8")))).join("\n");
  const names = [...new Set([...source.matchAll(/env\.([A-Z][A-Z0-9_]+)/g)].map((m) => m[1]))].filter((n) => n !== "NODE_ENV");
  assert.ok(names.includes("CULTURE_AI") && names.includes("ANTHROPIC_API_KEY"), names.join(","));
  const example = await readFile(path.join(root, ".env.example"), "utf8");
  const missing = names.filter((name) => !new RegExp(`^#?\\s*${name}=`, "m").test(example));
  assert.deepEqual(missing, [], `read by the app but not in .env.example: ${missing.join(", ")}`);
});

// The vendored brand kit must not drift from the canonical token files, which live in the DGTL
// monorepo (stfphen/dgtl). These two tests run when this folder is dgtl's mirror at
// apps/culture-engine, or when DGTL_REPO points at a dgtl checkout (DGTL_REPO=~/dgtl npm test);
// in a plain clone of stfphen/culture-engine they skip.
const repoRoot = process.env.DGTL_REPO ? path.resolve(process.env.DGTL_REPO) : path.resolve(root, "../..");
const dgtlTokens = ["engine/dgtl-brand-kit/assets/dgtl-tokens.css", "platform/app/dgtl-tokens.css"];
const needsDgtl = dgtlTokens.every((f) => existsSync(path.join(repoRoot, f)))
  ? false
  : "needs the DGTL monorepo's canonical tokens: set DGTL_REPO to a dgtl checkout";
const tokenValue = (css, name) => new RegExp(`${name.replace(/[-]/g, "\\-")}\\s*:\\s*(#[0-9a-fA-F]{6})`).exec(css)?.[1] ?? null;

test("DGTL_TOKENS mirror the brand kit's dgtl-tokens.css exactly", { skip: needsDgtl }, async () => {
  const css = await readFile(path.join(repoRoot, "engine/dgtl-brand-kit/assets/dgtl-tokens.css"), "utf8");
  for (const [name, value] of Object.entries(DGTL_TOKENS)) {
    assert.equal(tokenValue(css, name)?.toLowerCase(), value.toLowerCase(), `${name} drifted from the brand kit`);
  }
});

test("the app's copy of the token layer matches platform/app/dgtl-tokens.css", { skip: needsDgtl }, async () => {
  const [ours, theirs] = await Promise.all([
    readFile(path.join(root, "ui/dgtl-tokens.css"), "utf8"),
    readFile(path.join(repoRoot, "platform/app/dgtl-tokens.css"), "utf8")
  ]);
  const values = (css) => Object.fromEntries([...css.matchAll(/(--[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{3,8})\b/g)].map((m) => [m[1], m[2].toLowerCase()]));
  assert.deepEqual(values(ours), values(theirs));
});

// ui/core.css is a vendored copy of the platform shell and follows its rules.
test("the app's own stylesheets carry no hex literals: tokens only", async () => {
  for (const name of ["ui/culture.css", "ui/app.css", "ui/chat.css"]) {
    const css = (await readFile(path.join(root, name), "utf8")).replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/i, `${name} must reference tokens from ui/dgtl-tokens.css`);
  }
});

// A feed item's summary lives on its analysis (item.analysis.summary). Reading
// item.summary crashed the whole Culture page when a Feed row was expanded
// (found in local QA, 2026-12-11); there is no JSX renderer in this suite, so
// the source is checked instead.
test("the Culture workspace reads a feed item's summary from its analysis", async () => {
  const src = await readFile(fileURLToPath(new URL("../ui/CultureWorkspace.jsx", import.meta.url)), "utf8");
  assert.doesNotMatch(src, /\bitem\.summary\b/, "use item.analysis.summary; item.summary is undefined");
  for (const field of ["why_it_matters", "risk_notes"]) {
    assert.match(src, new RegExp(`item\\.analysis\\.summary\\.${field}\\b`), `${field} is rendered from item.analysis.summary`);
  }
});
