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

import { zip } from "./vendor/zip.js";
import { photoAttribution } from "./media.js";
import { brandFamilies, renderAsset, svgToPng } from "./render.js";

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
  const photo = asset.payload?.photo;
  if (photo) lines.push("## photo credit", photoAttribution(photo), "");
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
    const rendered = renderAsset(asset, { settings, item });
    const names = [];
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
      photo: asset.payload?.photo
        ? (({ provider, id, title, creator, creatorUrl, pageUrl, source, license, licenseName, licenseUrl }) => ({ provider, id, title, creator, creatorUrl, pageUrl, source, license, licenseName, licenseUrl, credit: photoAttribution(asset.payload.photo) }))(asset.payload.photo)
        : null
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
