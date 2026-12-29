// Culture Engine — bulk export: approved assets as a scheduler-ready ZIP.
//
//   <nn>-<franchise>-<type>.png            single graphics (1080 wide)
//   <nn>-<franchise>-carousel-<k>.png      one file per carousel slide, in order
//   <nn>-<franchise>-<type>-story.png      the same graphic in another size (lib/sizes.js:
//   <nn>-<franchise>-carousel-reel-<k>.png   story and reel are 1080 x 1920), when the export asks for it
//   <nn>-<franchise>-<type>.txt            captions per platform + hashtags + source
//   manifest.json                          every file, its asset id, size, source, rights notes and photo credit
//
// The feed size keeps the plain names above, so an export that asks for no
// other size is the ZIP it always was.
//
// draftDownload() is the one-graphic download (Review → Auto photo, or a card's
// Download): the same files for one asset, with nothing marked exported.
//
// keepExport() leaves the same files in ~/.culture-engine/exports, unzipped, because the ZIP only
// ever goes to the window that asked. ClipVault collects that folder.
//
// Posting stays manual: the engine never pushes to a social account.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { zip } from "./vendor/zip.js";
import { finishedFilePath, finishedFrames, isFinished } from "./finished.js";
import { assetPhotos, photoAttribution } from "./media.js";
import { dataDir } from "./paths.js";
import { brandFamilies, renderAsset, svgToPng } from "./render.js";
import { DEFAULT_SIZE, sizesFrom } from "./sizes.js";

/** What a file name carries for a size: nothing for the feed size, "-story" or "-reel" otherwise. */
export const sizeSuffix = (size) => (size && size !== DEFAULT_SIZE ? `-${size}` : "");

/** A photo as the manifest lists it: where it is from, its licence and the full credit line. */
function photoRecord(photo) {
  const { provider, id, title, creator, creatorUrl, pageUrl, source, license, licenseName, licenseUrl } = photo;
  return { provider, id, title, creator, creatorUrl, pageUrl, source, license, licenseName, licenseUrl, credit: photoAttribution(photo) };
}

const slug = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "asset";

export function captionText(asset, { platforms }) {
  const lines = [`${asset.title || ""}`.trim(), ""];
  for (const platform of platforms) {
    const text = asset.captions?.[platform];
    if (!text) continue;
    lines.push(`## ${platform}`, text, "");
  }
  if (asset.captions?.hashtags) lines.push("## hashtags", asset.captions.hashtags, "");
  if (asset.itemUrl) lines.push("## source", `${asset.sourceName || ""} ${asset.itemUrl}`.trim(), "");
  // Every photo the graphic carries, the cover's and each frame's own, credited once each.
  const photos = assetPhotos(asset.payload);
  if (photos.length === 1) lines.push("## photo credit", photoAttribution(photos[0].photo), "");
  else if (photos.length) lines.push("## photo credits", ...photos.map(({ slide, photo }) => `Slide ${slide}: ${photoAttribution(photo)}`), "");
  if (asset.rightsNotes) lines.push("## rights", asset.rightsNotes, "");
  return `${lines.join("\n").trim()}\n`;
}

/**
 * assets: stored assets (with itemTitle/itemUrl/sourceName from listAssets).
 * items: Map of itemId -> item (for dates/categories). sizes: the sizes every
 * drawn graphic goes out in (feed alone when left out); a finished graphic
 * goes out once, as made. Returns { buffer, files }.
 */
export function buildExportZip(assets, { settings, items = new Map(), tenantSlug = "tenant", exportedAt = new Date(), sizes } = {}) {
  const wanted = sizesFrom(sizes);
  const files = {};
  const manifest = [];
  assets.forEach((asset, index) => {
    const n = String(index + 1).padStart(2, "0");
    const base = `${n}-${slug(asset.payload?.franchise_name || asset.franchise)}-${slug(asset.assetType)}`;
    const item = items.get(asset.itemId) || { source_name: asset.sourceName };
    const names = [];
    if (isFinished(asset)) {
      // Imported finished: its own files, byte for byte, in frame order (posters after their video).
      for (const [name, buffer] of finishedEntries(asset, base)) {
        files[name] = buffer;
        names.push(name);
      }
      files[`${base}.txt`] = captionText(asset, { platforms: captionPlatformsFor(asset, settings) });
      manifest.push({
        assetId: asset.id,
        assetType: asset.assetType,
        franchise: asset.payload?.franchise_name || asset.franchise,
        template: "finished",
        format: asset.payload.finished.format || null,
        size: asset.payload.finished.size || null,
        files: names,
        captions: `${base}.txt`,
        source: { name: asset.sourceName || null, url: asset.itemUrl || null, title: asset.itemTitle || null },
        rightsNotes: asset.rightsNotes || null,
        photo: null,
        slidePhotos: []
      });
      return;
    }
    // One render per size asked for. The copy, the photo and the captions are the same in each.
    const renders = wanted.map((size) => {
      const rendered = renderAsset(asset, { settings, item, size });
      const stem = `${base}${sizeSuffix(size)}`;
      const own = rendered.slides.map((svg, k) => {
        const name = rendered.slides.length > 1 ? `${stem}-${k + 1}.png` : `${stem}.png`;
        files[name] = svgToPng(svg, { width: rendered.width, families: brandFamilies(settings.brand) });
        return name;
      });
      names.push(...own);
      return { size, pixels: `${rendered.width}x${rendered.height}`, files: own, templateKey: rendered.templateKey };
    });
    files[`${base}.txt`] = captionText(asset, { platforms: settings.captionPlatforms });
    manifest.push({
      assetId: asset.id,
      assetType: asset.assetType,
      franchise: asset.payload?.franchise_name || asset.franchise,
      targetSignal: asset.targetSignal,
      template: renders[0].templateKey,
      // `size` and `files` read as they always have (the first size's pixels, every file); `renders` says which file is which size.
      size: renders[0].pixels,
      files: names,
      renders: renders.map(({ size, pixels, files: own }) => ({ size, pixels, files: own })),
      captions: `${base}.txt`,
      source: { name: asset.sourceName || null, url: asset.itemUrl || null, title: asset.itemTitle || null },
      rightsNotes: asset.rightsNotes || null,
      photo: asset.payload?.photo ? photoRecord(asset.payload.photo) : null,
      // Each later frame's own photo, by slide number (a carousel whose every frame carries one).
      slidePhotos: assetPhotos({ slide_photos: asset.payload?.slide_photos }).map(({ slide, photo }) => ({ slide, ...photoRecord(photo) }))
    });
  });
  files["manifest.json"] = JSON.stringify({ tenant: tenantSlug, exportedAt: exportedAt.toISOString(), count: assets.length, sizes: wanted, assets: manifest }, null, 2);
  return { buffer: zip(files), files: Object.keys(files), contents: files };
}

/**
 * Keep what just went out: exports/<desk>/<name>/, or "<name> 2" when that is taken by something else,
 * since an export is never written over. The same files again are kept once. A folder that can't be written must not cost the person the export itself,
 * so a failure is logged and null comes back.
 */
export function keepExport(desk, name, files) {
  const home = path.join(dataDir(), "exports", slug(desk));
  const part = path.join(home, `.${process.pid}-${Date.now()}`);
  const same = (folder) => Object.entries(files).every(([file, bytes]) => existsSync(path.join(folder, file)) && readFileSync(path.join(folder, file)).equals(Buffer.from(bytes)));
  try {
    let to = path.join(home, name);
    for (let n = 2; existsSync(to); n += 1) {
      if (same(to)) return to;
      to = path.join(home, `${name} ${n}`);
    }
    mkdirSync(part, { recursive: true });
    for (const [file, bytes] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(part, file)), { recursive: true }); // an article's graphics sit in media/social/
      writeFileSync(path.join(part, file), bytes);
    }
    renameSync(part, to);
    return to;
  } catch (error) {
    console.error(`[export] Could not keep a copy: ${error.message}`);
    if (existsSync(part)) rmSync(part, { recursive: true, force: true });
    return null;
  }
}

/**
 * One graphic as a file to save right now, without exporting it (nothing is
 * marked exported, so its photo and copy stay editable): a single graphic is
 * its PNG; a carousel is a ZIP of its slides in order plus the caption .txt.
 * `size` picks the canvas (feed when left out; a finished graphic has only
 * the one it was made in). `pngFor(rendered, index)` lets the server reuse
 * its render cache.
 */
export function draftDownload(asset, { settings, item = {}, pngFor, size } = {}) {
  if (isFinished(asset)) {
    const base = `${slug(asset.payload?.franchise_name || asset.franchise)}-${slug(asset.title || asset.assetType)}`;
    const entries = finishedEntries(asset, base);
    const frames = finishedFrames(asset).length;
    if (entries.length === 1) {
      const [[name, buffer]] = entries;
      return { name, type: finishedFilePath(asset, finishedFrames(asset)[0]?.file)?.type || "application/octet-stream", buffer, slides: frames, contents: { [name]: buffer } };
    }
    const files = Object.fromEntries(entries);
    files[`${base}.txt`] = captionText(asset, { platforms: captionPlatformsFor(asset, settings) });
    return { name: `${base}.zip`, type: "application/zip", buffer: zip(files), slides: frames, contents: files };
  }
  const rendered = renderAsset(asset, { settings, item, size });
  const png = (k) => (pngFor ? pngFor(rendered, k) : svgToPng(rendered.slides[k], { width: rendered.width, families: brandFamilies(settings.brand) }));
  const base = `${slug(asset.payload?.franchise_name || asset.franchise)}-${slug(asset.assetType)}${sizeSuffix(rendered.size)}`;
  if (rendered.slides.length === 1) {
    const buffer = png(0);
    return { name: `${base}.png`, type: "image/png", buffer, slides: 1, contents: { [`${base}.png`]: buffer } };
  }
  const files = {};
  rendered.slides.forEach((_, k) => {
    files[`${base}-${k + 1}.png`] = png(k);
  });
  files[`${base}.txt`] = captionText(asset, { platforms: settings.captionPlatforms });
  return { name: `${base}.zip`, type: "application/zip", buffer: zip(files), slides: rendered.slides.length, contents: files };
}

/** A finished graphic's files as [name, bytes], named after the graphic: its frames in order, then a video's poster as "-cover". */
function finishedEntries(asset, base) {
  const frames = finishedFrames(asset);
  const entries = frames.map((frame, k) => [frame.file, frames.length > 1 ? `${base}-${k + 1}` : base]);
  for (const poster of new Set(frames.map((f) => f.poster).filter(Boolean))) entries.push([poster, `${base}-cover`]);
  return entries
    .map(([stored, name]) => {
      const file = finishedFilePath(asset, stored);
      return file ? [`${name}${path.extname(stored).toLowerCase()}`, readFileSync(file.path)] : null;
    })
    .filter(Boolean);
}

/** Captions for every platform the desk uses, plus any other the import brought (a finished graphic may carry its own). */
function captionPlatformsFor(asset, settings) {
  const extra = Object.keys(asset.captions || {}).filter((p) => p !== "hashtags");
  return [...new Set([...(settings.captionPlatforms || []), ...extra])];
}
