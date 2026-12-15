// Exports: first drafts out of the app and into a folder you can send.
//
//   a doc, script or bible entry   -> Markdown
//   a storyboard                   -> one self-contained HTML sheet (frames inlined)
//                                     plus its prompt packs as Markdown
//   a moodboard                    -> one self-contained HTML sheet
//
// Everything lands in <export dir>/<project>/ and nothing is ever overwritten.

import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { assetPath, listAssets } from "./assets.js";
import { SlateError } from "./errors.js";
import { APP_ROOT, exportDir } from "./paths.js";
import { NODE_TYPES, formatSeconds, runtime, styleFor } from "./shared/model.js";
import { compilePack } from "./shared/prompts.js";
import { getProject } from "./store.js";

/** A title made safe to be a file or folder name. */
export function safeName(value, fallback = "Untitled") {
  const name = String(value || "")
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 80)
    .trim();
  return name || fallback;
}

async function freePath(dir, base, ext) {
  for (let n = 1; n < 1000; n++) {
    const file = path.join(dir, `${base}${n === 1 ? "" : ` ${n}`}.${ext}`);
    if (!(await stat(file).catch(() => null))) return file;
  }
  throw new SlateError("export_failed", "Too many exports with that name. Clear some out of the folder.", 409);
}

const section = (heading, body) => (String(body || "").trim() ? `## ${heading}\n\n${String(body).trim()}\n\n` : "");
const packBlock = (pack) => (pack ? `\`\`\`\n${pack.prompt}${pack.negative ? `\nAVOID: ${pack.negative}` : ""}\n\`\`\`\n\n` : "");

/** A node as Markdown. Storyboards come out as a shot list with every prompt pack. */
export function nodeMarkdown(project, node) {
  const d = node.data;
  const head = `# ${node.title}\n\n`;
  const byId = new Map(project.nodes.map((n) => [n.id, n]));
  switch (node.type) {
    case "script":
      return (
        head +
        (d.body.trim() ? `${d.body.trim()}\n\n` : "") +
        d.scenes.map((scene, i) => `## ${i + 1}. ${scene.heading || "Scene"}\n\n${scene.body.trim()}\n\n`).join("")
      ).trimEnd() + "\n";
    case "character":
      return (
        head +
        (d.role ? `**Role:** ${d.role}\n\n` : "") +
        section("Description", d.description) +
        section("Look", d.look) +
        section("Wardrobe", d.wardrobe) +
        section("Voice", d.voice) +
        `## Prompt pack\n\n${packBlock(compilePack(project, node.id))}`
      ).trimEnd() + "\n";
    case "location":
    case "style":
      return (
        head +
        section("Description", d.description) +
        section("Look", d.look) +
        (node.type === "style" ? section("Avoid", d.negative) : "") +
        `## Prompt pack\n\n${packBlock(compilePack(project, node.id))}`
      ).trimEnd() + "\n";
    case "storyboard": {
      const style = styleFor(project, node);
      const intro = [`${d.shots.length} shots`, formatSeconds(runtime(node)), d.aspect, style ? `style: ${style.title}` : ""].filter(Boolean).join(" · ");
      const shots = d.shots
        .map((shot, i) => {
          const who = shot.characterIds.map((id) => byId.get(id)?.title).filter(Boolean).join(", ");
          const where = byId.get(shot.locationId)?.title;
          const meta = [`${shot.durationSec}s`, where, who].filter(Boolean).join(" · ");
          return `## Shot ${i + 1}${shot.title ? `: ${shot.title}` : ""}\n\n${meta}\n\n${shot.action ? `${shot.action.trim()}\n\n` : ""}${shot.camera ? `*Camera:* ${shot.camera.trim()}\n\n` : ""}${packBlock(compilePack(project, node.id, shot.id))}`;
        })
        .join("");
      return `${head}${intro}\n\n${d.note.trim() ? `${d.note.trim()}\n\n` : ""}${shots}`.trimEnd() + "\n";
    }
    case "moodboard":
      return `${head}${d.note.trim() ? `${d.note.trim()}\n\n` : ""}${d.assetIds.length} images.\n`;
    default:
      return `${head}${d.body.trim()}\n`;
  }
}

// ---------------------------------------------------------------------------
// HTML sheets
// ---------------------------------------------------------------------------

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

let tokenCache = null;
/** The brand values a sheet needs, read from the app's pinned token file so none is written out here. */
async function brandTokens() {
  if (tokenCache) return tokenCache;
  const css = await readFile(path.join(APP_ROOT, "ui", "dgtl-tokens.css"), "utf8");
  const value = (name) => new RegExp(`--${name}:\\s*([^;]+);`).exec(css)?.[1].trim() || "currentColor";
  tokenCache = Object.fromEntries(["gold", "gold-tan", "text-primary", "text-secondary", "text-dim", "bg", "surface", "border"].map((name) => [name, value(name)]));
  return tokenCache;
}

async function dataUri(projectId, asset) {
  const bytes = await readFile(assetPath(projectId, asset));
  return `data:${asset.mime};base64,${bytes.toString("base64")}`;
}

async function sheet(title, eyebrow, meta, body) {
  const t = await brandTokens();
  const vars = Object.entries(t).map(([name, value]) => `--${name}:${value}`).join(";");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
:root{${vars}}
*{box-sizing:border-box}
body{margin:0;padding:48px clamp(20px,5vw,64px) 72px;background:var(--bg);color:var(--text-primary);font-family:"Manrope",ui-sans-serif,system-ui,-apple-system,sans-serif;line-height:1.55}
header{margin-bottom:32px;padding-bottom:20px;border-bottom:1px solid var(--border)}
.eyebrow{margin:0;color:var(--gold-tan);font-size:11px;font-weight:700;letter-spacing:.15em;text-transform:uppercase}
h1{margin:8px 0 6px;font-size:clamp(26px,4vw,40px);font-weight:800;letter-spacing:-.02em;line-height:1.1}
.meta{margin:0;color:var(--text-dim);font-size:13px}
.note{max-width:760px;margin:14px 0 0;color:var(--text-secondary);font-size:14px;white-space:pre-wrap}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:22px}
.board{columns:3 260px;column-gap:16px}
.board img{display:block;width:100%;margin:0 0 16px;border-radius:10px;break-inside:avoid}
.shot{break-inside:avoid;page-break-inside:avoid}
.frame{display:grid;place-items:center;width:100%;overflow:hidden;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:var(--text-dim);font-size:12px}
.frame img{display:block;width:100%;height:100%;object-fit:cover}
.shot h2{display:flex;gap:10px;align-items:baseline;margin:12px 0 4px;font-size:15px;font-weight:700}
.shot h2 span{color:var(--gold);font-variant-numeric:tabular-nums}
.shot p{margin:0 0 4px;color:var(--text-secondary);font-size:13px;white-space:pre-wrap}
.shot .small{color:var(--text-dim);font-size:12px}
@media print{body{padding:0;background:none;color:black}.eyebrow,.shot h2 span{color:black}.meta,.note,.shot p,.shot .small{color:black}.frame,header{border-color:currentColor}}
</style>
</head>
<body>
<header>
<p class="eyebrow">${esc(eyebrow)}</p>
<h1>${esc(title)}</h1>
<p class="meta">${esc(meta)}</p>
</header>
${body}
</body>
</html>
`;
}

const RATIO = { "16:9": "16 / 9", "9:16": "9 / 16", "1:1": "1 / 1", "4:5": "4 / 5", "2.39:1": "2.39 / 1" };

/** A storyboard as one HTML file: every shot with its frame, action, camera and length. */
export async function boardHtml(project, node, assets) {
  const byId = new Map(project.nodes.map((n) => [n.id, n]));
  const library = new Map(assets.map((a) => [a.id, a]));
  const cards = [];
  for (const [i, shot] of node.data.shots.entries()) {
    const asset = library.get(shot.frameAssetId);
    const who = shot.characterIds.map((id) => byId.get(id)?.title).filter(Boolean).join(", ");
    const where = byId.get(shot.locationId)?.title;
    const frame = asset ? `<img alt="" src="${await dataUri(project.id, asset)}">` : "No frame yet";
    cards.push(`<article class="shot">
<div class="frame" style="aspect-ratio:${RATIO[node.data.aspect] || RATIO["16:9"]}">${frame}</div>
<h2><span>${i + 1}</span>${esc(shot.title || "Shot")}</h2>
${shot.action ? `<p>${esc(shot.action)}</p>` : ""}
${shot.camera ? `<p class="small">Camera: ${esc(shot.camera)}</p>` : ""}
<p class="small">${esc([`${shot.durationSec}s`, where, who].filter(Boolean).join(" · "))}</p>
</article>`);
  }
  const meta = [`${node.data.shots.length} shots`, formatSeconds(runtime(node)), node.data.aspect].join(" · ");
  const note = node.data.note.trim() ? `<p class="note">${esc(node.data.note.trim())}</p>\n` : "";
  return sheet(node.title, `${project.title} · Storyboard`, meta, `${note}<main class="grid">\n${cards.join("\n")}\n</main>`);
}

/** A moodboard as one HTML file. */
export async function moodboardHtml(project, node, assets) {
  const library = new Map(assets.map((a) => [a.id, a]));
  const images = [];
  for (const id of node.data.assetIds) {
    const asset = library.get(id);
    if (asset) images.push(`<img alt="${esc(asset.name)}" src="${await dataUri(project.id, asset)}">`);
  }
  const note = node.data.note.trim() ? `<p class="note">${esc(node.data.note.trim())}</p>\n` : "";
  return sheet(node.title, `${project.title} · Moodboard`, `${images.length} images`, `${note}<main class="board">\n${images.join("\n")}\n</main>`);
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

async function writeNode(project, node, assets, dir) {
  const base = safeName(node.title, NODE_TYPES[node.type].label);
  const written = [];
  const put = async (name, ext, content) => {
    const file = await freePath(dir, name, ext);
    await writeFile(file, content);
    written.push(file);
  };
  if (node.type === "storyboard") {
    await put(base, "html", await boardHtml(project, node, assets));
    await put(`${base} prompts`, "md", nodeMarkdown(project, node));
  } else if (node.type === "moodboard") {
    await put(base, "html", await moodboardHtml(project, node, assets));
  } else {
    await put(base, "md", nodeMarkdown(project, node));
  }
  return written;
}

/** Export one node, or the whole project when no node is named. Returns the folder and the files written. */
export async function exportProject(projectId, nodeId) {
  const project = await getProject(projectId);
  const assets = await listAssets(projectId);
  const nodes = nodeId ? project.nodes.filter((n) => n.id === nodeId) : project.nodes;
  if (!nodes.length) throw new SlateError("node_not_found", "That node is not on the canvas any more.", 404);
  const dir = path.join(exportDir(), safeName(project.title, "Project"));
  await mkdir(dir, { recursive: true });
  const files = [];
  for (const node of nodes) files.push(...(await writeNode(project, node, assets, dir)));
  return { dir, files };
}
