// Culture Engine — bulk export: approved assets as a scheduler-ready ZIP.
//
//   <nn>-<franchise>-<type>.png            single graphics (1080 wide)
//   <nn>-<franchise>-carousel-<k>.png      one file per carousel slide, in order
//   <nn>-<franchise>-<type>.txt            captions per platform + hashtags + source
//   manifest.json                          every file, its asset id, source, rights notes and photo credit
//
// draftDownload() is the one-graphic download (Review → Auto photo, or a card's
// Download): the same files for one asset, with nothing marked exported.
//
// Posting stays manual: the engine never pushes to a social account.

import { readFileSync } from "node:fs";
import path from "node:path";
import { zip } from "./vendor/zip.js";
import { finishedFilePath, finishedFrames, isFinished } from "./finished.js";
import { assetPhotos, photoAttribution } from "./media.js";
import { brandFamilies, renderAsset, svgToPng } from "./render.js";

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
 * items: Map of itemId -> item (for dates/categories). Returns { buffer, files }.
 */
export function buildExportZip(assets, { settings, items = new Map(), tenantSlug = "tenant", exportedAt = new Date() }) {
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
    const rendered = renderAsset(asset, { settings, item });
    rendered.slides.forEach((svg, k) => {
      const name = rendered.slides.length > 1 ? `${base}-${k + 1}.png` : `${base}.png`;
      files[name] = svgToPng(svg, { width: rendered.width, families: brandFamilies(settings.brand) });
      names.push(name);
    });
    files[`${base}.txt`] = captionText(asset, { platforms: settings.captionPlatforms });
    manifest.push({
      assetId: asset.id,
      assetType: asset.assetType,
      franchise: asset.payload?.franchise_name || asset.franchise,
      targetSignal: asset.targetSignal,
      template: rendered.templateKey,
      size: `${rendered.width}x${rendered.height}`,
      files: names,
      captions: `${base}.txt`,
      source: { name: asset.sourceName || null, url: asset.itemUrl || null, title: asset.itemTitle || null },
      rightsNotes: asset.rightsNotes || null,
      photo: asset.payload?.photo ? photoRecord(asset.payload.photo) : null,
      // Each later frame's own photo, by slide number (a carousel whose every frame carries one).
      slidePhotos: assetPhotos({ slide_photos: asset.payload?.slide_photos }).map(({ slide, photo }) => ({ slide, ...photoRecord(photo) }))
    });
  });
  files["manifest.json"] = JSON.stringify({ tenant: tenantSlug, exportedAt: exportedAt.toISOString(), count: assets.length, assets: manifest }, null, 2);
  return { buffer: zip(files), files: Object.keys(files) };
}

/**
 * One graphic as a file to save right now, without exporting it (nothing is
 * marked exported, so its photo and copy stay editable): a single graphic is
 * its PNG; a carousel is a ZIP of its slides in order plus the caption .txt.
 * `pngFor(rendered, index)` lets the server reuse its render cache.
 */
export function draftDownload(asset, { settings, item = {}, pngFor } = {}) {
  if (isFinished(asset)) {
    const base = `${slug(asset.payload?.franchise_name || asset.franchise)}-${slug(asset.title || asset.assetType)}`;
    const entries = finishedEntries(asset, base);
    const frames = finishedFrames(asset).length;
    if (entries.length === 1) {
      const [[name, buffer]] = entries;
      return { name, type: finishedFilePath(asset, finishedFrames(asset)[0]?.file)?.type || "application/octet-stream", buffer, slides: frames };
    }
    const files = Object.fromEntries(entries);
    files[`${base}.txt`] = captionText(asset, { platforms: captionPlatformsFor(asset, settings) });
    return { name: `${base}.zip`, type: "application/zip", buffer: zip(files), slides: frames };
  }
  const rendered = renderAsset(asset, { settings, item });
  const png = (k) => (pngFor ? pngFor(rendered, k) : svgToPng(rendered.slides[k], { width: rendered.width, families: brandFamilies(settings.brand) }));
  const base = `${slug(asset.payload?.franchise_name || asset.franchise)}-${slug(asset.assetType)}`;
  if (rendered.slides.length === 1) return { name: `${base}.png`, type: "image/png", buffer: png(0), slides: 1 };
  const files = {};
  rendered.slides.forEach((_, k) => {
    files[`${base}-${k + 1}.png`] = png(k);
  });
  files[`${base}.txt`] = captionText(asset, { platforms: settings.captionPlatforms });
  return { name: `${base}.zip`, type: "application/zip", buffer: zip(files), slides: rendered.slides.length };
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
