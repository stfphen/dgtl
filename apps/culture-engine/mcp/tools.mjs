// The Culture Engine's tools for an MCP client (Claude Code, the desktop app).
//
// Every tool is one or two calls to the app's own API, so it does exactly what
// the window does: the same checks, the same review gate. Nothing here posts
// anywhere. A graphic only leaves the Mac when a person exports it, and
// export is a tool of its own whose description says so.
//
// Desks can be named by id ("dgtl-group") or by name ("Oction Labs"), and
// results are trimmed to what a model needs to decide the next step.

import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { CultureApiError, request } from "./client.mjs";

export class ToolError extends Error {}

const MAX_TOKEN_FILE = 400_000;
const MAX_LOGO_FILE = 600_000;

// ------------------------------------------------------------------ helpers

const expand = (p) => path.resolve(String(p || "").replace(/^~(?=$|\/)/, os.homedir()));
const list = (value) => (Array.isArray(value) ? value : value === undefined || value === null || value === "" ? [] : [value]);

async function resolveDesk(ref) {
  const { desks } = await request("GET", "/desks");
  if (ref === undefined || ref === null || ref === "") {
    const on = desks.filter((d) => d.enabled);
    if (on.length === 1) return on[0];
    throw new ToolError(`Name a desk: ${desks.map((d) => `${d.name} (${d.id}${d.enabled ? "" : ", off"})`).join(", ")}.`);
  }
  const needle = String(ref).trim().toLowerCase();
  const hit = desks.find((d) => d.id === needle) || desks.filter((d) => d.name.toLowerCase() === needle)[0];
  if (hit) return hit;
  const partial = desks.filter((d) => d.name.toLowerCase().includes(needle) || d.id.includes(needle));
  if (partial.length === 1) return partial[0];
  throw new ToolError(`${partial.length ? "More than one desk matches" : "No desk matches"} "${ref}". Desks: ${desks.map((d) => `${d.name} (${d.id})`).join(", ")}.`);
}

const itemView = (i) => ({
  id: i.id,
  title: i.title,
  source: i.source_name,
  url: i.canonical_url || i.original_url,
  published: i.published_at,
  status: i.status,
  score: i.analysis?.finalScore ?? null,
  recommendation: i.analysis?.recommendation ?? null,
  why: i.analysis?.summary?.why_it_matters || undefined,
  graphics: i.assetCount
});

const assetView = (a, { captions = false } = {}) => ({
  id: a.id,
  itemId: a.itemId,
  status: a.status,
  type: a.assetType,
  template: a.templateKey,
  series: a.payload?.franchise_name || a.franchise,
  title: a.title,
  hook: a.hook,
  quote: a.payload?.quote || undefined,
  quoteKind: a.payload?.quote ? a.payload?.quote_kind : undefined,
  slides: a.assetType === "carousel" ? 1 + (a.payload?.slides?.length || 0) + (a.payload?.cta ? 1 : 0) : 1,
  photo: a.payload?.photo ? `${a.payload.photo.provider}: ${a.payload.photo.title || a.payload.photo.id}` : undefined,
  rights: a.rightsNotes || undefined,
  captions: captions ? a.captions : undefined
});

const sourceView = (s) => ({
  id: s.id,
  name: s.name,
  type: s.sourceType,
  url: s.url,
  active: s.isActive,
  categories: s.categoryTags,
  regions: s.regionTags,
  priority: s.priorityScore,
  rights: s.rightsRiskLevel,
  lastChecked: s.lastCheckedAt,
  lastError: s.lastError || undefined
});

const dataUrlImage = (dataUrl) => {
  const match = /^data:(image\/[a-z+]+);base64,(.+)$/.exec(String(dataUrl || ""));
  return match ? { mimeType: match[1], data: match[2] } : null;
};

function readTokenFiles(paths) {
  return list(paths).slice(0, 12).map((p) => {
    const file = expand(p);
    const stat = statSync(file, { throwIfNoEntry: false });
    if (!stat?.isFile()) throw new ToolError(`No such file: ${file}`);
    if (stat.size > MAX_TOKEN_FILE) throw new ToolError(`${file} is over ${MAX_TOKEN_FILE / 1000} KB: pass the token file, not a whole build.`);
    return { name: path.basename(file), text: readFileSync(file, "utf8") };
  });
}

function readLogo(p) {
  if (!p) return undefined;
  const file = expand(p);
  const stat = statSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile()) throw new ToolError(`No such logo file: ${file}`);
  if (stat.size > MAX_LOGO_FILE) throw new ToolError(`The logo is over ${MAX_LOGO_FILE / 1000} KB.`);
  return { name: path.basename(file), data: readFileSync(file).toString("base64") };
}

/** A draft from token files, a desk to copy, or nothing, with the caller's fields laid over it. */
async function buildDraft(args) {
  let draft = {};
  let origin = [];
  let found;
  if (args.from_desk) {
    const desk = await resolveDesk(args.from_desk);
    ({ draft } = await request("GET", `/design-systems/${encodeURIComponent(desk.id)}`));
  } else if (list(args.token_files).length) {
    const files = readTokenFiles(args.token_files);
    origin = files.map((f) => f.name);
    ({ draft, found } = await request("POST", "/design-systems/parse", { body: { files, scheme: args.scheme } }));
  }
  const over = args.draft || {};
  const merged = {
    ...draft,
    ...over,
    colors: { ...(draft.colors || {}), ...(over.colors || {}) },
    type: { ...(draft.type || {}), ...(over.type || {}) }
  };
  if (args.name) merged.name = args.name;
  if (args.handle) merged.handle = args.handle;
  if (args.scheme) merged.scheme = args.scheme;
  if (args.lane) merged.lane = list(args.lane).join("\n");
  if (args.audience) merged.audience = args.audience;
  if (args.voice) merged.voice = args.voice;
  if (args.source_packs) merged.sourcePacks = list(args.source_packs);
  if (args.from_desk) delete merged.id; // a copy is a new desk
  return { draft: merged, origin, found };
}

const DESK = { type: "string", description: 'Desk id or name, e.g. "dgtl-group" or "Oction Labs". Optional when exactly one desk is on.' };
const STR_LIST = { type: "array", items: { type: "string" } };

// ------------------------------------------------------------------- tools

export const TOOLS = [
  {
    name: "culture_status",
    description: "Which Culture Engine is connected, its AI mode, and every desk (on or off, built in or imported). Start here.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async run() {
      const data = await request("GET", "/desks");
      return { aiMode: data.aiMode, database: data.database, desks: data.desks.map(({ id, name, enabled, imported, error }) => ({ id, name, enabled, imported, error: error || undefined })) };
    }
  },
  {
    name: "culture_desk",
    description: "One desk in full: lane, audience, voice, look, type, starter packs, the review queue counts and the last runs.",
    inputSchema: { type: "object", properties: { desk: DESK }, additionalProperties: false },
    async run({ desk }) {
      const d = await resolveDesk(desk);
      const data = await request("GET", "", { query: { tenantId: d.id } });
      return { desk: data.tenant, enabled: data.settings.enabled, settings: data.settings, overview: data.overview, runs: data.runs.slice(0, 5) };
    }
  },
  {
    name: "culture_set_desk_enabled",
    description: "Switch a desk on or off. Off keeps every setting, source and graphic; pulls and imports need it on.",
    inputSchema: { type: "object", properties: { desk: DESK, enabled: { type: "boolean" } }, required: ["desk", "enabled"], additionalProperties: false },
    async run({ desk, enabled }) {
      const d = await resolveDesk(desk);
      return request("PATCH", "", { query: { tenantId: d.id }, body: { enabled } });
    }
  },
  {
    name: "culture_pull",
    description: "Pull the desk's lane now: read every active source, score what is new, and package the best into graphics waiting for review. Waits for the run (up to 10 minutes) unless wait is false.",
    inputSchema: {
      type: "object",
      properties: { desk: DESK, wait: { type: "boolean", default: true }, source_ids: { ...STR_LIST, description: "Only these sources (ids from culture_sources)." } },
      additionalProperties: false
    },
    async run({ desk, wait = true, source_ids }) {
      const d = await resolveDesk(desk);
      const { run } = await request("POST", "/runs", { query: { tenantId: d.id }, body: { wait, sourceIds: source_ids?.length ? source_ids : undefined }, timeoutMs: 600_000 });
      return { desk: d.id, run };
    }
  },
  {
    name: "culture_items",
    description: "Stories the desk has pulled or imported, best first, with their score and recommendation.",
    inputSchema: {
      type: "object",
      properties: {
        desk: DESK,
        status: { type: "string", enum: ["fetched", "scored", "needs_review", "draft_ready", "archived", "failed"], description: "draft_ready: has graphics; needs_review: flagged for a person." },
        min_score: { type: "number" },
        limit: { type: "integer", default: 25, minimum: 1, maximum: 200 }
      },
      additionalProperties: false
    },
    async run({ desk, status, min_score, limit = 25 }) {
      const d = await resolveDesk(desk);
      const { items } = await request("GET", "/items", { query: { tenantId: d.id, status, minScore: min_score } });
      return { desk: d.id, total: items.length, items: items.slice(0, limit).map(itemView) };
    }
  },
  {
    name: "culture_import_link",
    description: "Bring one public link (story, post or video) into the desk. It is scored like the rest and packaged into graphics unless flagged. Give text when the page is behind a wall.",
    inputSchema: {
      type: "object",
      properties: {
        desk: DESK,
        url: { type: "string" },
        title: { type: "string" },
        text: { type: "string", description: "The story's text, if the page cannot be read." },
        source_name: { type: "string" },
        package: { type: "boolean", default: true, description: "Make graphics for it (false only scores it)." }
      },
      required: ["url"],
      additionalProperties: false
    },
    async run({ desk, url, title, text, source_name, package: generate = true }) {
      const d = await resolveDesk(desk);
      const data = await request("POST", "/items", { query: { tenantId: d.id }, body: { url, title, text, source_name, generate }, timeoutMs: 300_000 });
      return {
        desk: d.id,
        duplicate: data.duplicate || undefined,
        recommendation: data.recommendation,
        item: data.item ? itemView(data.item) : undefined,
        series: data.packaged?.franchise,
        graphics: (data.packaged?.assets || []).map((a) => assetView(a))
      };
    }
  },
  {
    name: "culture_package_item",
    description: "Make graphics for a story that was scored but not packaged (or make them again).",
    inputSchema: { type: "object", properties: { desk: DESK, item_id: { type: "string" } }, required: ["item_id"], additionalProperties: false },
    async run({ desk, item_id }) {
      const d = await resolveDesk(desk);
      const data = await request("POST", `/items/${encodeURIComponent(item_id)}`, { query: { tenantId: d.id }, timeoutMs: 300_000 });
      return { desk: d.id, series: data.franchise, graphics: (data.assets || []).map((a) => assetView(a)) };
    }
  },
  {
    name: "culture_graphics",
    description: "Graphics on the desk (the review queue by default), with their copy. Set captions to see the platform captions too.",
    inputSchema: {
      type: "object",
      properties: {
        desk: DESK,
        status: { type: "string", enum: ["needs_review", "approved", "rejected", "exported"], default: "needs_review" },
        item_id: { type: "string" },
        captions: { type: "boolean", default: false },
        limit: { type: "integer", default: 30, minimum: 1, maximum: 200 }
      },
      additionalProperties: false
    },
    async run({ desk, status = "needs_review", item_id, captions = false, limit = 30 }) {
      const d = await resolveDesk(desk);
      const { assets } = item_id
        ? await request("GET", `/items/${encodeURIComponent(item_id)}`, { query: { tenantId: d.id } })
        : await request("GET", "/assets", { query: { tenantId: d.id, status } });
      return { desk: d.id, total: assets.length, graphics: assets.slice(0, limit).map((a) => assetView(a, { captions })) };
    }
  },
  {
    name: "culture_view_graphic",
    description: "See a graphic: renders one slide as a PNG in the desk's current look. Set save_dir to also write it to disk.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Graphic id from culture_graphics." },
        slide: { type: "integer", default: 1, minimum: 1 },
        width: { type: "integer", default: 540, minimum: 200, maximum: 1080 },
        save_dir: { type: "string" }
      },
      required: ["id"],
      additionalProperties: false
    },
    async run({ id, slide = 1, width = 540, save_dir }) {
      const { buffer, headers } = await request("GET", `/assets/${encodeURIComponent(id)}/render`, { query: { slide, width }, raw: true });
      const slides = Number(headers.get("x-slide-count") || 1);
      let saved;
      if (save_dir) {
        const dir = expand(save_dir);
        mkdirSync(dir, { recursive: true });
        saved = path.join(dir, `culture-${id.slice(0, 8)}-${slide}.png`);
        writeFileSync(saved, buffer);
      }
      return { json: { id, slide, of: slides, width, saved }, images: [{ mimeType: "image/png", data: buffer.toString("base64") }] };
    }
  },
  {
    name: "culture_review",
    description: "Approve, reject or reset graphics (reset puts them back in review). Approving is the human gate before export: only approve what the user has seen and agreed to.",
    inputSchema: {
      type: "object",
      properties: { desk: DESK, action: { type: "string", enum: ["approve", "reject", "reset"] }, ids: { ...STR_LIST, minItems: 1 } },
      required: ["action", "ids"],
      additionalProperties: false
    },
    async run({ desk, action, ids }) {
      const d = await resolveDesk(desk);
      const data = await request("POST", "/assets", { query: { tenantId: d.id }, body: { action, ids } });
      return { desk: d.id, updated: data.updated, graphics: data.assets.map((a) => ({ id: a.id, status: a.status })) };
    }
  },
  {
    name: "culture_edit_captions",
    description: "Rewrite a graphic's captions, platform by platform (instagram, linkedin, tiktok, x, story). Platforms not given stay as they are.",
    inputSchema: {
      type: "object",
      properties: { desk: DESK, id: { type: "string" }, captions: { type: "object", additionalProperties: { type: "string" } } },
      required: ["id", "captions"],
      additionalProperties: false
    },
    async run({ desk, id, captions }) {
      const d = await resolveDesk(desk);
      const { asset } = await request("PATCH", `/assets/${encodeURIComponent(id)}`, { query: { tenantId: d.id }, body: { captions } });
      return { desk: d.id, graphic: assetView(asset, { captions: true }) };
    }
  },
  {
    name: "culture_export",
    description: "Export approved graphics as a zip (PNGs, captions, credits) to a folder on this Mac, and mark them exported. Nothing is posted. Without ids it exports every approved graphic on the desk.",
    inputSchema: {
      type: "object",
      properties: { desk: DESK, ids: STR_LIST, out_dir: { type: "string", default: "~/Downloads" } },
      additionalProperties: false
    },
    async run({ desk, ids, out_dir = "~/Downloads" }) {
      const d = await resolveDesk(desk);
      const { buffer, headers } = await request("POST", "/export", { query: { tenantId: d.id }, body: { ids: ids?.length ? ids : undefined }, raw: true, timeoutMs: 300_000 });
      const name = /filename="([^"]+)"/.exec(headers.get("content-disposition") || "")?.[1] || `culture-${d.id}.zip`;
      const dir = expand(out_dir);
      mkdirSync(dir, { recursive: true });
      let file = path.join(dir, name);
      for (let n = 2; statSync(file, { throwIfNoEntry: false }); n += 1) file = path.join(dir, name.replace(/\.zip$/, `-${n}.zip`));
      writeFileSync(file, buffer);
      return { desk: d.id, exported: Number(headers.get("x-export-count") || 0), file, bytes: buffer.length };
    }
  },
  {
    name: "culture_sources",
    description: "The desk's sources: feeds, manual import and trackers, with when each was last read and any error.",
    inputSchema: { type: "object", properties: { desk: DESK }, additionalProperties: false },
    async run({ desk }) {
      const d = await resolveDesk(desk);
      const { sources } = await request("GET", "/sources", { query: { tenantId: d.id } });
      return { desk: d.id, total: sources.length, active: sources.filter((s) => s.isActive).length, sources: sources.map(sourceView) };
    }
  },
  {
    name: "culture_source_packs",
    description: "The source library in packs (marketing, business, tech and AI, music business, hip-hop, record labels, Toronto, streetwear and design), which the desk already has, and which fit a lane. Give lane/audience to see what fits a brand before importing it.",
    inputSchema: { type: "object", properties: { desk: DESK, lane: { ...STR_LIST, description: "What the desk covers, one line each." }, audience: { type: "string" } }, additionalProperties: false },
    async run({ desk, lane, audience }) {
      const d = await resolveDesk(desk);
      const { packs } = await request("GET", "/source-packs", { query: { tenantId: d.id, lane, audience } });
      return { desk: d.id, packs };
    }
  },
  {
    name: "culture_add_sources",
    description: "Add sources to a desk: whole packs from the library (packs), the desk's own starter list (starters), or one feed (source). Names the desk already has are skipped. The desk must be on.",
    inputSchema: {
      type: "object",
      properties: {
        desk: DESK,
        packs: { ...STR_LIST, description: "Pack keys from culture_source_packs." },
        starters: { type: "boolean" },
        source: {
          type: "object",
          description: "One source: name, url (RSS or YouTube feed), source_type (rss, manual, social_tracker), category_tags, region_tags, priority_score 1-10, rights_risk_level, notes.",
          properties: {
            name: { type: "string" },
            url: { type: "string" },
            source_type: { type: "string", enum: ["rss", "manual", "social_tracker"] },
            category_tags: STR_LIST,
            region_tags: STR_LIST,
            priority_score: { type: "integer", minimum: 1, maximum: 10 },
            rights_risk_level: { type: "string", enum: ["low", "medium", "high"] },
            notes: { type: "string" }
          },
          required: ["name"]
        }
      },
      additionalProperties: false
    },
    async run({ desk, packs, starters, source }) {
      const d = await resolveDesk(desk);
      const body = packs?.length ? { packs } : starters ? { starters: true } : source ? source : null;
      if (!body) throw new ToolError("Give packs, starters: true, or a source.");
      const data = await request("POST", "/sources", { query: { tenantId: d.id }, body });
      if (data.source) return { desk: d.id, added: sourceView(data.source) };
      return { desk: d.id, added: data.added, offered: data.total, sources: data.sources?.length };
    }
  },
  {
    name: "culture_update_source",
    description: "Pause or resume a source, or change its feed URL, tags, priority or notes.",
    inputSchema: {
      type: "object",
      properties: {
        desk: DESK,
        id: { type: "string" },
        active: { type: "boolean" },
        url: { type: "string" },
        priority_score: { type: "integer", minimum: 1, maximum: 10 },
        category_tags: STR_LIST,
        region_tags: STR_LIST,
        notes: { type: "string" }
      },
      required: ["id"],
      additionalProperties: false
    },
    async run({ desk, id, active, ...rest }) {
      const d = await resolveDesk(desk);
      const patch = Object.fromEntries(Object.entries({ ...rest, is_active: active }).filter(([, v]) => v !== undefined));
      if (!Object.keys(patch).length) throw new ToolError("Nothing to change.");
      const { source } = await request("PATCH", `/sources/${encodeURIComponent(id)}`, { query: { tenantId: d.id }, body: patch });
      return { desk: d.id, source: sourceView(source) };
    }
  },
  {
    name: "culture_design_systems",
    description: "Imported desks, the source packs, and the font families the renderer has loaded (and the folder to drop more into).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async run() {
      return request("GET", "/design-systems");
    }
  },
  {
    name: "culture_preview_design_system",
    description: "Read a brand's design tokens (CSS custom properties, Sass/Less variables, or W3C / Style Dictionary JSON), or copy a desk, and draw three sample graphics in that look without saving anything. Returns the draft (every colour role, type role and pack it guessed), notes on what will fall back, and the previews. Lay corrections over it with draft.",
    inputSchema: {
      type: "object",
      properties: {
        token_files: { ...STR_LIST, description: "Paths to token files on this Mac." },
        from_desk: { type: "string", description: "Start from a copy of this desk instead." },
        scheme: { type: "string", enum: ["light", "dark"] },
        name: { type: "string" },
        handle: { type: "string" },
        lane: { ...STR_LIST, description: "What the desk covers, one line each; picks the starter packs." },
        audience: { type: "string" },
        voice: { type: "string" },
        source_packs: STR_LIST,
        logo_path: { type: "string", description: "An SVG or PNG logo (plain artwork; scripts and linked files are refused)." },
        draft: { type: "object", description: "Fields to lay over the guess: colors {background, surfaceRaised, line, text, textMuted, accent, rule}, type {display, body, label, number, maxWeight}, logoText, hashtag." }
      },
      additionalProperties: false
    },
    async run(args) {
      const { draft, found } = await buildDraft(args);
      const data = await request("POST", "/design-systems/preview", { body: { draft, logo: readLogo(args.logo_path) }, timeoutMs: 180_000 });
      const images = (data.previews || []).map(dataUrlImage).filter(Boolean);
      const { previews, ...rest } = data;
      const { notes, ...guess } = draft;
      return { json: { found, draft: guess, notes, ...rest, previews: ["signal post", "quote card", "carousel cover"].slice(0, images.length) }, images };
    }
  },
  {
    name: "culture_import_design_system",
    description: "Save a brand as a new desk (off until switched on), from token files, a copy of a desk, or fields alone: the same inputs as culture_preview_design_system. Preview first and show the user. Set replace with draft.id to update an imported desk.",
    inputSchema: {
      type: "object",
      properties: {
        token_files: STR_LIST,
        from_desk: { type: "string" },
        scheme: { type: "string", enum: ["light", "dark"] },
        name: { type: "string" },
        handle: { type: "string" },
        lane: STR_LIST,
        audience: { type: "string" },
        voice: { type: "string" },
        source_packs: STR_LIST,
        logo_path: { type: "string" },
        draft: { type: "object" },
        replace: { type: "boolean", default: false }
      },
      additionalProperties: false
    },
    async run(args) {
      const { draft, origin } = await buildDraft(args);
      if (!draft.name) throw new ToolError("A desk needs a name.");
      // As the form does: with no packs named, take the ones that fit its lane.
      if (!args.source_packs && !args.replace && !args.from_desk) {
        const lane = String(draft.lane || "").split("\n").filter(Boolean);
        if (lane.length) {
          const { packs } = await request("GET", "/source-packs", { query: { lane, audience: draft.audience } });
          draft.sourcePacks = packs.filter((p) => p.recommended).map((p) => p.key);
        }
      }
      const data = await request("POST", "/design-systems", { body: { draft, logo: readLogo(args.logo_path), replace: args.replace === true, origin: { files: origin } }, timeoutMs: 180_000 });
      return { desk: { id: data.desk.id, name: data.desk.name, enabled: false }, sourcePacks: draft.sourcePacks || [], warnings: data.warnings, next: "Switch it on with culture_set_desk_enabled, then culture_add_sources (starters: true) and culture_pull." };
    }
  },
  {
    name: "culture_design_system_draft",
    description: "The editable draft behind any desk (colours, type, lane, packs), to tweak and send back to culture_import_design_system with replace (imported desks) or as a copy (built-in desks).",
    inputSchema: { type: "object", properties: { desk: DESK }, required: ["desk"], additionalProperties: false },
    async run({ desk }) {
      const d = await resolveDesk(desk);
      return request("GET", `/design-systems/${encodeURIComponent(d.id)}`);
    }
  },
  {
    name: "culture_remove_design_system",
    description: "Remove an imported desk (ids start with ds-). Built-in desks cannot be removed. Its stories and graphics stay in the database but no desk shows them.",
    inputSchema: { type: "object", properties: { desk: DESK }, required: ["desk"], additionalProperties: false },
    async run({ desk }) {
      const d = await resolveDesk(desk);
      const data = await request("DELETE", `/design-systems/${encodeURIComponent(d.id)}`);
      return { removed: data.deleted ? d.id : null, desks: (data.desks || []).map((x) => x.id) };
    }
  },
  {
    name: "culture_refresh_fonts",
    description: "Load fonts dropped into the fonts folder (see culture_design_systems) so desks can use them.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async run() {
      return request("POST", "/fonts/refresh");
    }
  }
];

export { CultureApiError };
