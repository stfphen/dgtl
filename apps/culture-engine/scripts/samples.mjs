#!/usr/bin/env node
// Culture Engine — sample pulls and generations for one desk, without the app.
//
//   npm run samples -- <desk-id> [--packages N] [--no-pull] [--photos] [--force]
//
// Works in the DEV database (.culture-engine/ in this folder, the one
// `npm run dev` opens), never ~/.culture-engine. For the desk it:
//   1. loads its starter sources (existing names are skipped) and switches it on
//   2. runs one pull per franchise: the desk's active RSS sources grouped by
//      the franchise their category tags route to, so each lane gets its own
//      run and a loud lane cannot crowd out a quiet one. Each run packages its
//      best N items (default 3).
//   3. renders every asset the desk holds to PNG, plus a contact sheet of
//      first slides (one row per package) and summary.md (runs, scores, copy,
//      captions), into .culture-engine/samples/<desk>/<timestamp>/
// --no-pull skips 1-2 and re-renders what is stored: run it after changing a
// template pack or a desk's brand to see every sample in the new look.
// --photos first runs Auto photo on every graphic that can carry a photo and
// has none, from the desk's photoSources (the network, and any keys in
// .culture-engine/ or .env), the way Auto photo in the app would.
// It refuses while something answers on the dev port, since two processes
// must not open one PGlite database. The port cannot say which checkout is
// serving: --force runs anyway when it is another worktree's dev app.
//
// Copy comes from the same AI step as `npm run dev`, with the same data dir:
// Claude when ANTHROPIC_API_KEY is in .env or a key file sits in
// .culture-engine/ or this folder, the built-in heuristic otherwise.
// ~/.culture-engine (the real desk, and its key file) is never read.

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { closeCultureDb, openCultureDb } from "../lib/db.js";
import { cultureFontFiles } from "../lib/fonts.js";
import { autoPickFramePhotos, autoPickPhoto } from "../lib/autoPhoto.js";
import { photoCredit } from "../lib/media.js";
import { routeFranchise } from "../lib/package.js";
import { APP_ROOT } from "../lib/paths.js";
import { rightsNotesFor, runPull } from "../lib/pipeline.js";
import { PACKS, brandFamilies, photoFramesFor, renderAsset, supportsFramePhotos, supportsPhoto, svgToPng } from "../lib/render.js";
import { cultureSettingsForTenant } from "../lib/settings.js";
import * as store from "../lib/store.js";
import { profileById } from "../profiles/index.js";

const DEV_DIR = path.join(APP_ROOT, ".culture-engine");
const DEV_PORT = 8792;

function args(argv) {
  const out = { desk: "", packages: 3, pull: true, photos: false, force: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--packages") out.packages = Number.parseInt(argv[(i += 1)], 10);
    else if (argv[i] === "--no-pull") out.pull = false;
    else if (argv[i] === "--photos") out.photos = true;
    else if (argv[i] === "--force") out.force = true;
    else if (!argv[i].startsWith("--")) out.desk = argv[i];
  }
  if (!Number.isInteger(out.packages) || out.packages < 0 || out.packages > 20) throw new Error("--packages takes 0-20.");
  return out;
}

const slug = (value) => String(value || "x").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");

async function devServerRunning() {
  try {
    await fetch(`http://127.0.0.1:${DEV_PORT}/`, { signal: AbortSignal.timeout(800) });
    return true;
  } catch {
    return false;
  }
}

/** First slides in a grid, one row per package, labelled with its source and score. */
function contactSheet(rows) {
  const cell = 360;
  const gap = 24;
  const label = 46;
  const cols = Math.max(1, ...rows.map((r) => r.tiles.length));
  const rowHeights = rows.map((r) => label + Math.max(...r.tiles.map((t) => cell * t.aspect)));
  const width = gap + cols * (cell + gap);
  const height = gap + rowHeights.reduce((sum, h) => sum + h + gap, 0);
  let y = gap;
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const parts = rows.map((row, r) => {
    const tiles = row.tiles
      .map((t, c) => `<image href="data:image/png;base64,${t.png.toString("base64")}" x="${gap + c * (cell + gap)}" y="${y + label}" width="${cell}" height="${Math.round(cell * t.aspect)}"/>`)
      .join("");
    const text = `<text x="${gap}" y="${y + 30}" font-family="Roboto, Manrope" font-size="20" font-weight="500" fill="#333">${esc(row.label)}</text>`;
    y += rowHeights[r] + gap;
    return text + tiles;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#E9EAEC"/>${parts.join("")}</svg>`;
  return new Resvg(svg, { font: { fontFiles: cultureFontFiles(), loadSystemFonts: false, defaultFontFamily: "Manrope" } }).render().asPng();
}

/** Auto photo on every photo-capable graphic that has none, as the app's button does. */
async function addPhotos(scope, settings) {
  const pack = PACKS[settings.templatePack];
  const box = pack.PHOTO_BOX || { width: pack.WIDTH, height: pack.HEIGHT };
  const assets = await store.listAssets({ ...scope, limit: 500 });
  let added = 0;
  for (const asset of assets) {
    if (asset.status === "exported" || asset.payload?.photo || !supportsPhoto(asset, settings)) continue;
    const item = (await store.getItem({ ...scope, id: asset.itemId })) || {};
    try {
      if (supportsFramePhotos(asset, settings)) {
        const result = await autoPickFramePhotos({ asset, item, frames: photoFramesFor(asset, settings, item), ...box }, { providers: settings.photoSources });
        await store.setAssetFramePhotos({ ...scope, id: asset.id, photo: result.photo, slidePhotos: result.slidePhotos, rightsNotes: rightsNotesFor(item, asset.payload, result.photo, result.slidePhotos) });
      } else {
        const result = await autoPickPhoto({ asset, item, ...box }, { providers: settings.photoSources });
        await store.setAssetPhoto({ ...scope, id: asset.id, photo: result.photo, rightsNotes: rightsNotesFor(item, asset.payload, result.photo) });
      }
      added += 1;
    } catch (error) {
      console.log(`[samples]   no photo for "${asset.title}": ${error.message}`);
    }
  }
  console.log(`[samples] photos: ${added} graphic(s) got one, from ${settings.photoSources.join(", ")}`);
}

async function main() {
  // Everything that resolves dataDir() (the database, the AI key file) points
  // at the dev copy, exactly as `npm run dev` sets it.
  process.env.CULTURE_DATA_DIR = DEV_DIR;
  const opts = args(process.argv.slice(2));
  const profile = profileById(opts.desk);
  if (!profile) throw new Error(`No desk "${opts.desk}". Desks: see profiles/index.js.`);
  if (!opts.force && (await devServerRunning())) {
    throw new Error(`Something answers on port ${DEV_PORT}, probably a dev app. If it is this folder's \`npm run dev\`, quit it first: it has this database open. If it is another checkout's, rerun with --force.`);
  }

  const db = await openCultureDb({ dir: path.join(DEV_DIR, "pgdata") });
  const scope = { teamId: store.LOCAL_TEAM, tenantId: profile.id };
  const desk = { ...profile, culture: { ...profile.culture, enabled: true } };
  const settings = { ...cultureSettingsForTenant(desk), maxPackagesPerRun: opts.packages };
  const runs = [];

  try {
    if (opts.pull) {
      await store.setProfileState(profile.id, true);
      const loaded = await store.loadStarterSources({ ...scope, starters: settings.starterSources });
      console.log(`[samples] ${profile.brand.name}: ${loaded.added} starter source(s) added (${loaded.total} in the profile)`);
      const sources = (await store.listSources({ ...scope, activeOnly: true })).filter((s) => s.sourceType === "rss");
      const groups = new Map();
      for (const source of sources) {
        const franchise = routeFranchise({ category_tags: source.categoryTags }, settings);
        if (!groups.has(franchise.key)) groups.set(franchise.key, { franchise, sources: [] });
        groups.get(franchise.key).sources.push(source);
      }
      for (const { franchise, sources: group } of groups.values()) {
        console.log(`[samples] pull: ${franchise.name} (${group.map((s) => s.name).join(", ")})`);
        const run = await runPull({ ...scope, settings, trigger: "manual", sourceIds: group.map((s) => s.id) });
        runs.push({ lane: franchise.name, sources: group.map((s) => s.name), run });
        console.log(`[samples]   ${run.status}: ${run.itemsCreated} new item(s), ${run.packagesGenerated} package(s), ${run.errors.length} error(s)`);
      }
    }

    if (opts.photos) await addPhotos(scope, settings);

    const out = path.join(DEV_DIR, "samples", profile.slug, stamp());
    mkdirSync(out, { recursive: true });
    const assets = (await store.listAssets({ ...scope, limit: 500 })).sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.idx - b.idx));
    const packages = new Map();
    for (const asset of assets) {
      if (!packages.has(asset.packageId)) packages.set(asset.packageId, []);
      packages.get(asset.packageId).push(asset);
    }

    const rows = [];
    const md = [`# ${profile.brand.name} samples`, "", `Rendered ${new Date().toISOString()} from the dev database. Template pack: \`${settings.templatePack}\`. Copy model: ${assets[0]?.model || "n/a"}.`, ""];
    if (runs.length) {
      md.push("## Pulls", "", "| Lane | Sources | Status | Found | New | Packaged | Errors |", "|---|---|---|---|---|---|---|");
      for (const { lane, sources, run } of runs) md.push(`| ${lane} | ${sources.join(", ")} | ${run.status} | ${run.itemsFound} | ${run.itemsCreated} | ${run.packagesGenerated} | ${run.errors.map((e) => `${e.source || e.stage}: ${e.error}`).join("; ") || "none"} |`);
      md.push("");
    }
    md.push("## Generations", "");

    let n = 0;
    for (const group of packages.values()) {
      n += 1;
      const item = (await store.getItem({ ...scope, id: group[0].itemId })) || {};
      const score = item.analysis ? `${item.analysis.finalScore} (${item.analysis.recommendation})` : "unscored";
      const franchise = group[0].payload?.franchise_name || group[0].franchise;
      const row = { label: `${String(n).padStart(2, "0")} · ${franchise} · ${item.source_name || "manual"} · score ${score}`, tiles: [] };
      md.push(`### ${String(n).padStart(2, "0")} · ${item.title || group[0].title}`, "", `${franchise} · ${item.source_name || "manual"} · score ${score} · ${item.original_url || ""}`, "");
      for (const asset of group) {
        const rendered = renderAsset(asset, { settings, item });
        const files = rendered.slides.map((svg, i) => {
          const name = `${String(n).padStart(2, "0")}-${slug(franchise)}-${asset.assetType}${rendered.slides.length > 1 ? `-${i + 1}` : ""}.png`;
          const png = svgToPng(svg, { width: rendered.width, families: brandFamilies(settings.brand) });
          writeFileSync(path.join(out, name), png);
          if (i === 0) row.tiles.push({ png, aspect: rendered.height / rendered.width });
          return name;
        });
        md.push(`- **${asset.assetType}** (\`${rendered.templateKey}\`, ${rendered.layout || "standard"}): ${asset.hook || asset.title}  `, `  ${files.join(", ")}  `);
        if (asset.payload?.photo) md.push(`  Photo: ${photoCredit(asset.payload.photo) || asset.payload.photo.source} (${asset.payload.photo.provider})  `);
        const caption = asset.captions?.linkedin || asset.captions?.instagram || "";
        if (caption) md.push(`  LinkedIn: ${caption.replace(/\n+/g, " ").slice(0, 400)}`);
      }
      md.push("");
      rows.push(row);
    }
    if (rows.length) writeFileSync(path.join(out, "contact-sheet.png"), contactSheet(rows));
    writeFileSync(path.join(out, "summary.md"), `${md.join("\n")}\n`);
    console.log(`[samples] ${packages.size} package(s), ${assets.length} asset(s) rendered to ${path.relative(APP_ROOT, out)}/`);
  } finally {
    await closeCultureDb(db);
  }
}

main().catch((error) => {
  console.error(`[samples] ${error.message}`);
  process.exitCode = 1;
});
