// Culture Engine — the local server: the UI, and the JSON API it calls.
//
//   node server/server.mjs        (npm start; the Mac app runs this for you)
//
// Same routes as the platform had under /api/core/culture, minus sign-in and
// tenancy: one person on one Mac, a "desk" per profile (profiles/). Bound to
// 127.0.0.1 only, and guarded so no website open in a browser can drive it:
//   - Host must be 127.0.0.1:<port> or localhost:<port> (blocks DNS rebinding)
//   - a foreign Origin is refused
//   - /api needs the per-launch session cookie (HttpOnly, SameSite=Strict) that
//     only loading the app itself sets, or the per-launch bearer token the
//     local MCP server reads from ~/.culture-engine/mcp.json (0600, removed on quit)
//   - the browser extension (extension/) has its own origin and a paired token
//     that opens the two capture routes only (lib/capture.js)
// Feed and link fetches still go through the SSRF guard (lib/vendor/ssrfGuard.js).

import crypto from "node:crypto";
import { chmodSync, createReadStream, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { cultureAiMode, cultureModel } from "../lib/ai.js";
import { EXTENSION_ORIGIN, captureInput, captureResult, captureToken, isCaptureRoute, isPairingRoute, pairingCode, rotateCaptureToken } from "../lib/capture.js";
import { CHAT_MAX_PROMPT, chatStatus, runChatTurn } from "../lib/chat.js";
import { closeCultureDb, openCultureDb } from "../lib/db.js";
import { autoPickFramePhotos, autoPickPhoto, photoQueries } from "../lib/autoPhoto.js";
import { ARTICLE_STATUSES, articleHome, articleSummary, articleUrl, cleanArticle, journalFolder, journalZip, slugify } from "../lib/articles.js";
import { buildExportZip, draftDownload, keepExport, sizeSuffix } from "../lib/export.js";
import { finishedFilePath, finishedFrames, importFinished, isFinished } from "../lib/finished.js";
import { APP_ROOT, dataDir, isTestCopy, isPortable } from "../lib/paths.js";
import { auditSource, keepItem } from "../lib/advisor.js";
import { listJobs, startJob, stopAllJobs, stopJob } from "../lib/jobs.js";
import { importLink, packageItem, regateItems, rightsNotesFor, runPull, videoCoverFor } from "../lib/pipeline.js";
import { followSources } from "../lib/follow.js";
import { instagramStatus } from "../lib/instagram.js";
import { MAX_POSTS_PER_REQUEST, NETWORK_KEYS, postAsset, postView, postingStatus } from "../lib/posting.js";
import { DESK_ID_PREFIX, buildDeskProfile, deskWarnings, draftBrain, parseTokens, saveLogo, suggestDraft, validateDesk } from "../lib/designSystems.js";
import { fontFamilies, refreshFonts } from "../lib/fonts.js";
import { brandFamilies, cachedPng, clearRenderCache, isLayoutFor, layoutsFor, listSizes, packFor, photoFramesFor, renderAsset, supportsFramePhotos, supportsPhoto, svgToPng } from "../lib/render.js";
import { sizeFor, sizesFrom } from "../lib/sizes.js";
import { SOURCE_PACKS, sourcesForPacks, suggestPacks } from "../lib/sourcePacks.js";
import { shortDate } from "../lib/templates/common.js";
import { assetPhotos, clipvaultThumb, ensurePhotoFile, fetchPhoto, fetchVideoCover, libraryThumb, mediaProviders, openverseThumb, previewedCover, searchPhotos } from "../lib/media.js";
import { clipvaultReady } from "../lib/clipvault.js";
import { canonicalizeUrl } from "../lib/normalize.js";
import { SOURCE_IMAGE_HOSTS } from "../lib/photoSources.js";
import { MIN_SOURCES } from "../lib/factCheck.js";
import { checkArticle, findLinks, gather, writeArticle } from "../lib/research.js";
import { SLUG, addArticle, alwaysRules, auditScript, cannotWrite, episodeState, podcastTool, refreshRules, saveShow, showFor, showState, showView, suggestShow, withdrawArticle, writeScript } from "../lib/shows.js";
import { FORMATS, findTopics } from "../lib/topics.js";
import { VIDEO_PLATFORMS, clock, readVideo, recogniseVideo, shortNumber, videoNoun } from "../lib/video.js";
import { CultureConfigError, cultureSettingsForTenant } from "../lib/settings.js";
import * as store from "../lib/store.js";
import { PROFILES, profileById } from "../profiles/index.js";
import { DIST, buildUi, uiIsStale } from "./build-ui.mjs";

const { CultureError, LOCAL_TEAM } = store;

export const PORT = Number(process.env.CULTURE_PORT || 8791);
const HOST = "127.0.0.1";
const SESSION = crypto.randomBytes(24).toString("hex");
// For the local MCP server (mcp/server.mjs): a CLI cannot hold the cookie.
const MCP_TOKEN = crypto.randomBytes(32).toString("hex");
const MCP_FILE = () => path.join(dataDir(), "mcp.json");
// Named per port: browsers share cookies across ports on one host, so two
// copies open side by side (the app and `npm run dev`) would sign each other out.
export const cookieName = (port) => `ce_session_${port}`;
const MAX_BODY = 1_000_000;
const MAX_IMPORT_BODY = 3_000_000;

// ---------------------------------------------------------------------------
// Desks (profiles)
// ---------------------------------------------------------------------------

/**
 * Every desk: the code profiles, then the design systems imported into the
 * database, each with its switch applied (the stored state wins over the
 * profile's default).
 */
async function liveProfiles() {
  const [states, imported] = await Promise.all([store.profileStates(), store.listDesks()]);
  return [...PROFILES, ...imported.filter((desk) => !profileById(desk.id))].map((profile) => {
    const enabled = states.has(profile.id) ? states.get(profile.id) : profile.culture?.enabled === true;
    return { ...profile, culture: { ...profile.culture, enabled } };
  });
}

async function deskFor(id, { allowDisabled = false } = {}) {
  const profile = (await liveProfiles()).find((p) => p.id === id || p.slug === id);
  if (!profile) throw new CultureError("tenant_not_found", "Desk not found.", 404, "tenantId");
  const settings = cultureSettingsForTenant(profile);
  if (!settings.enabled && !allowDisabled) {
    throw new CultureError("culture_disabled", `The Culture Engine is off for ${profile.brand?.name || profile.slug}. Switch it on in Settings.`, 409, "tenantId");
  }
  return { teamId: LOCAL_TEAM, tenantId: profile.id, tenant: profile, settings };
}

async function deskList() {
  return (await liveProfiles()).map((profile) => {
    let enabled = false;
    let error = null;
    try {
      enabled = cultureSettingsForTenant(profile).enabled;
    } catch (e) {
      error = e.message;
    }
    return { id: profile.id, slug: profile.slug, name: profile.brand?.name || profile.slug, configured: true, enabled, stored: true, imported: profile.imported === true, error };
  });
}

/** What the workspace shows of a desk's resolved settings. */
export function settingsView(settings) {
  return {
    enabled: settings.enabled,
    desk: settings.desk,
    lane: settings.lane,
    audience: settings.audience,
    voice: settings.voice,
    categories: settings.categories,
    dimensions: settings.dimensions.map((d) => ({ key: d.key, label: d.label, weight: d.weight, kind: d.kind })),
    thresholds: settings.thresholds,
    franchises: settings.franchises,
    postFormats: settings.postFormats,
    assetTypes: settings.assetTypes,
    captionPlatforms: settings.captionPlatforms,
    journal: settings.journal ? { name: settings.journal.name, url: settings.journal.url, sections: settings.journal.sections } : null,
    hashtags: settings.hashtags,
    templatePack: settings.templatePack,
    // The sizes a graphic goes out in, with each one's canvas under this desk's pack (lib/sizes.js).
    sizes: listSizes(settings),
    sourcePacks: settings.sourcePacks,
    starterSourceCount: settings.starterSources.length,
    maxItemsPerSource: settings.maxItemsPerSource,
    maxAnalysedPerRun: settings.maxAnalysedPerRun,
    maxPackagesPerRun: settings.maxPackagesPerRun,
    brand: {
      name: settings.brand.name,
      handle: settings.brand.handle,
      logo: settings.brand.logo,
      accent: settings.brand.colors.accent,
      scheme: settings.brand.scheme,
      type: { display: settings.brand.type.display.family, body: settings.brand.type.body.family, label: settings.brand.type.label.family }
    }
  };
}

function aiLabel() {
  const mode = cultureAiMode();
  return mode === "mock" ? "mock" : `${mode}, ${cultureModel()}`;
}

// ---------------------------------------------------------------------------
// HTTP plumbing
// ---------------------------------------------------------------------------

const json = (res, status, body, headers = {}) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers });
  res.end(JSON.stringify(body));
};

/** [status, body] for an error: the message is shown to the person, so unknown errors stay generic. */
function errorBody(error) {
  if (error instanceof CultureError) return [error.status, { error: error.message, code: error.code, ...(error.field ? { field: error.field } : {}) }];
  if (error instanceof CultureConfigError) return [500, { error: error.message, code: "culture_config_invalid" }];
  if (error?.name === "SsrfBlockedError") return [400, { error: "That URL is not reachable from here.", code: "url_blocked" }];
  console.error("[culture]", error);
  return [500, { error: "Something went wrong. The server log has the details.", code: "server_error" }];
}

function errorResponse(res, error) {
  const [status, body] = errorBody(error);
  return json(res, status, body);
}

const allowedHosts = (port) => new Set([`127.0.0.1:${port}`, `localhost:${port}`]);

const sameSecret = (given, secret) => {
  const a = Buffer.from(String(given || ""));
  const b = Buffer.from(String(secret || ""));
  return a.length === b.length && b.length > 0 && crypto.timingSafeEqual(a, b);
};

/** POST /api/posts: the one request that makes something public. */
export const isPostingRoute = (method, url) => String(method || "GET").toUpperCase() !== "GET" && /^\/api\/posts(?:[/?]|$)/.test(String(url || ""));

const UNPAIRED = "The extension is not paired with this app. Copy the pairing code from Culture Engine > Settings > Browser extension.";

/**
 * Host, Origin and (for /api) the session cookie, the MCP token or the
 * extension's token. Returns a refusal reason, or null.
 */
/** Podcast steps that start a Claude run: finding sources, writing an article, writing or auditing a script. */
const isClaudeWork = (method, url) => method === "POST" && /^\/api\/podcast\/(topics\/[^/?]+\/(find|write)|episodes(\/[^/?]+\/audit)?)\/?(\?|$)/.test(url);

export function refuse(req, port = PORT, session = SESSION, token = MCP_TOKEN, capture = captureToken()) {
  const hosts = allowedHosts(port);
  if (!hosts.has(String(req.headers.host || "").toLowerCase())) return [421, "Unknown host."];
  const origin = req.headers.origin;
  const url = req.url || "/";
  const bearer = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization || ""))?.[1];
  // The browser extension: its own origin, its own token, the capture routes only.
  if (origin && EXTENSION_ORIGIN.test(origin)) {
    if (!isCaptureRoute(req.method, url)) return [403, "Cross-origin requests are refused."];
    return sameSecret(bearer, capture) ? null : [401, UNPAIRED];
  }
  if (origin && origin !== "null" && !hosts.has(origin.replace(/^http:\/\//i, "").toLowerCase())) return [403, "Cross-origin requests are refused."];
  if (origin === "null") return [403, "Cross-origin requests are refused."];
  if (url.startsWith("/api/") || url === "/api" || url.startsWith("/api?")) {
    const cookie = String(req.headers.cookie || "")
      .split(";")
      .map((part) => part.trim().split("="))
      .find(([name]) => name === cookieName(port))?.[1];
    if (sameSecret(cookie, session)) return null;
    if (sameSecret(bearer, token)) {
      // The MCP token drives the desk, not the Chat tab: chat runs on the owner's
      // Claude subscription and stays with the window. So does the pairing code.
      const chat = url === "/api/chat" || url.startsWith("/api/chat/") || url.startsWith("/api/chat?");
      if (chat) return [403, "The chat is for the app window only."];
      // Posting to a social account is a person's click in the window, never a tool's call.
      if (isPostingRoute(req.method, url)) return [403, "Posting is for the app window only."];
      // Neither is work that runs on the owner's Claude sign-in: a Claude Code session is one already.
      if (isClaudeWork(req.method, url)) return [403, "Claude writes from the app window only. From here, write it yourself and save it with the article tool."];
      return isPairingRoute(url) ? [403, "The pairing code is shown in the app window only."] : null;
    }
    if (sameSecret(bearer, capture)) return isCaptureRoute(req.method, url) ? null : [403, "The extension's token opens the capture routes only."];
    return [401, bearer ? "The MCP token is stale: the app restarted. Call the tool again." : "The app restarted. Reload the window (⌘R)."];
  }
  return null;
}

/** For tests only: this launch's MCP token, so a test can send a request the way a tool does. The app never calls it. */
export const __mcpTokenForTests = () => MCP_TOKEN;

/** True when the MCP token carried a request and the window's own cookie did not. */
export function viaMcp(req, port = PORT, session = SESSION, token = MCP_TOKEN) {
  const cookie = String(req.headers.cookie || "")
    .split(";")
    .map((part) => part.trim().split("="))
    .find(([name]) => name === cookieName(port))?.[1];
  if (sameSecret(cookie, session)) return false;
  return sameSecret(/^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization || ""))?.[1], token);
}

async function readJson(req, limit = MAX_BODY) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "DELETE") return {};
  const type = String(req.headers["content-type"] || "");
  if (!/^application\/json\b/i.test(type)) throw new CultureError("json_required", "Send JSON.", 415);
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new CultureError("body_too_large", "Request too large.", 413);
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return body && typeof body === "object" ? body : {};
  } catch {
    throw new CultureError("invalid_json", "The request body is not valid JSON.", 400);
  }
}

const slug = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "asset";

/**
 * Tells the page which graphics have a photo slot under the desk's template
 * pack, what the manual picker searches first (the auto-pick's first rung),
 * and the layouts the graphic's template offers (lib/render.js layoutsFor).
 */
const withPhotoFlag = (assets, settings) =>
  assets.map((asset) => {
    const photoCapable = supportsPhoto(asset, settings);
    const layouts = layoutsFor(asset, settings);
    // framePhotos: Auto photo fills every frame of this graphic, not just its cover.
    return {
      ...asset,
      photoCapable,
      layout: layouts.find((l) => l.current)?.key,
      layouts: layouts.length > 1 ? layouts : [],
      ...(photoCapable ? { photoQuery: photoQueries(asset)[0] || "", framePhotos: supportsFramePhotos(asset, settings) } : {})
    };
  });

/** Every photo file a graphic draws (the cover's and each frame's own) is on disk before it renders. */
/**
 * What a desk's photos may be read from besides the stock sources: its own
 * library, and the owner's ClipVault when its profile opts in (and this is not
 * the portable copy, which is on someone else's Mac).
 */
const photoDeps = (settings) => ({ library: settings?.mediaLibrary || null, clipvault: settings?.clipvault && !isPortable() ? settings.clipvault : null });

/** Picking from ClipVault is a person's choice in the window: the owner's own photos are not a tool's to browse. */
function windowOnlyClipvault(req, provider) {
  if (provider === "clipvault" && viaMcp(req)) throw new CultureError("window_only", "Photos from ClipVault are picked in the app window only.", 403);
}

async function ensureAssetPhotos(asset, deps) {
  for (const { photo } of assetPhotos(asset.payload)) await ensurePhotoFile(photo, deps);
}

/** The box a pack hangs a photo in, for ranking how well a photo fits: the whole frame unless the pack says otherwise. */
const photoBox = (pack) => pack.PHOTO_BOX || { width: pack.WIDTH, height: pack.HEIGHT };

/** One slide as PNG, cached per (asset version, brand, template, size, slide, width). */
function slidePng(asset, settings, rendered, index, width) {
  const brandKey = crypto.createHash("sha1").update(JSON.stringify([settings.templatePack, settings.brand, rendered.templateKey])).digest("hex").slice(0, 12);
  return cachedPng(`${asset.id}:${asset.updatedAt}:${brandKey}:${rendered.size}:${index}:${width}`, () => svgToPng(rendered.slides[index], { width, families: brandFamilies(settings.brand) }));
}

const PREVIEW_WIDTH = 432; // the Review card's thumbnail (ui: <Graphic width>)

/**
 * What the import form shows of a video link before it is imported: who made
 * it, what they wrote, how long it runs and how it is doing. `cover` is the
 * key the page asks /api/video/cover for (the page never names an address).
 */
function videoPreview(video, cover) {
  const s = video.stats || {};
  return {
    platform: video.platform,
    platformName: VIDEO_PLATFORMS[video.platform]?.name || "",
    kind: video.kind,
    noun: videoNoun(video),
    id: video.id,
    url: video.url,
    title: video.title,
    creator: video.creator,
    handle: video.handle,
    text: video.text.slice(0, 600),
    words: video.text ? video.text.split(/\s+/).length : 0,
    publishedAt: video.published_at,
    duration: video.duration ? clock(video.duration) : "",
    stats: Object.fromEntries(Object.entries(s).filter(([, n]) => n !== null && n !== undefined).map(([key, n]) => [key, shortNumber(n)])),
    hashtags: video.hashtags,
    chapters: video.chapters.length,
    readable: video.readable,
    note: video.note,
    cover
  };
}

// Tests swap in a canned fetcher for the photo providers (no DNS, no network).
// The app never sets this.
let mediaDeps = {};
export function __setMediaDepsForTests(deps) {
  mediaDeps = deps || {};
}
const nextTick = () => new Promise((resolve) => setImmediate(resolve));

// ---------------------------------------------------------------------------
// Design systems: import a brand as a desk
// ---------------------------------------------------------------------------

// The copy on a preview: about the type, so it claims nothing about the world.
const SAMPLE = {
  category: "sample",
  source: "Culture Engine",
  headline: "How the next story will look on this desk",
  body: "Body copy sits in the body face. Sources and labels use the label face, in the case and tracking the system sets.",
  quote: "Every graphic waits for a person before it posts",
  quoteKind: "direct",
  attribution: "Sample copy",
  coverHook: "A carousel opens on a hook like this",
  slides: [{ heading: "What happened", body: "Each slide carries one point." }],
  cta: "Save this for later"
};

/** A desk's look and lane as the import form edits it. A code profile gives a draft to start a copy from. */
function draftFromProfile(profile) {
  const settings = cultureSettingsForTenant(profile);
  const { brand } = settings;
  const own = profile.culture || {};
  return {
    id: profile.imported ? profile.id : undefined,
    name: profile.imported ? brand.name : `${brand.name} (copy)`,
    handle: brand.handle,
    logoText: brand.logoText,
    logoPath: brand.logo || "",
    scheme: brand.scheme,
    vignette: brand.vignette,
    band: brand.band,
    colors: { background: brand.colors.background, surfaceRaised: brand.colors.surfaceRaised, line: brand.colors.line, text: brand.colors.text, textMuted: brand.colors.textMuted, accent: brand.colors.accent, kicker: brand.colors.kicker, rule: brand.colors.rule, accent2: brand.colors.accent2, onAccent: brand.colors.onAccent },
    type: brand.type,
    templatePack: settings.templatePack,
    lane: own.lane || [],
    audience: own.audience || "",
    voice: own.voice || "",
    sourcePacks: settings.sourcePacks,
    // An imported desk's own scoring, series and hashtags ride along, so an edit
    // keeps them. A copy of a built-in desk starts from neutral ones instead.
    ...(profile.imported ? draftBrain(profile) : {})
  };
}

/** The draft as a profile and its settings. A draft that is not a valid desk is a 400, not a server error. */
function draftDesk(body) {
  const draft = body.draft && typeof body.draft === "object" ? body.draft : {};
  try {
    let logo = "";
    if (body.logo?.data) logo = saveLogo(body.logo);
    else if (/^(data:\/brands\/[a-f0-9]{16}\.(svg|png)|\/assets\/brand\/[A-Za-z0-9_.-]+\.(svg|png))$/.test(String(draft.logoPath || ""))) logo = draft.logoPath;
    const profile = buildDeskProfile(draft, { logo });
    return { draft, profile, settings: validateDesk(profile) };
  } catch (error) {
    if (error instanceof CultureConfigError) throw new CultureError("invalid_design_system", error.message, 400);
    throw error;
  }
}

function previewImages(settings) {
  // The desk's own pack, so a preview shows the look its graphics will have.
  const pack = packFor(settings);
  SAMPLE.date = shortDate(new Date());
  const signal = pack.render(pack.templateKeyFor("post", "Signal"), settings.brand, { ...SAMPLE, kicker: settings.franchises[0]?.name || "Sample" })[0];
  const quote = pack.render(pack.templateKeyFor("quote_card", ""), settings.brand, { ...SAMPLE, kicker: settings.franchises[1]?.name || "Sample" })[0];
  const cover = pack.render(pack.templateKeyFor("carousel", ""), settings.brand, { ...SAMPLE, kicker: settings.franchises[2]?.name || "Sample" })[0];
  return [signal, quote, cover].map((svg) => `data:image/png;base64,${svgToPng(svg, { width: 360, families: brandFamilies(settings.brand) }).toString("base64")}`);
}

const packList = () => SOURCE_PACKS.filter((p) => !p.always).map((p) => ({ key: p.key, name: p.name, description: p.description, size: p.sources.length }));

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

const ITEM_STATUSES = ["fetched", "scored", "needs_review", "draft_ready", "archived", "failed"];
const BULK = { approve: "approved", reject: "rejected", reset: "needs_review" };
const SETTABLE = ["needs_review", "approved", "rejected"];

async function api(req, res, url) {
  const method = req.method;
  const parts = url.pathname.split("/").filter(Boolean).slice(1).map(decodeURIComponent); // drop "api"
  // An import carries token files and a logo, so it may be larger than other requests.
  const body = await readJson(req, parts[0] === "design-systems" || parts[0] === "finished" ? MAX_IMPORT_BODY : MAX_BODY);
  const tenantId = url.searchParams.get("tenantId") || body.tenantId || "";
  const [resource, id, sub, action] = parts;

  if (resource === "chat") return chatApi(req, res, url, body, tenantId, parts.slice(1));
  if (resource === "capture") return captureApi(req, res, body, tenantId, parts.slice(1));
  if (resource === "podcast") return podcastApi(req, res, url, body, tenantId, parts.slice(1));

  if (resource === "desks" && method === "GET") {
    return json(res, 200, { desks: await deskList(), database: store.cultureDatabaseAvailable(), aiMode: aiLabel() });
  }

  if (!resource) {
    if (method === "GET") {
      const ctx = await deskFor(tenantId, { allowDisabled: true });
      const scope = { teamId: ctx.teamId, tenantId: ctx.tenantId };
      const [overview, runs] = await Promise.all([store.overview(scope), store.listRuns({ ...scope, limit: 10 })]);
      return json(res, 200, {
        tenant: { id: ctx.tenantId, slug: ctx.tenant.slug, name: ctx.tenant.brand?.name || ctx.tenant.slug },
        settings: settingsView(ctx.settings),
        aiMode: aiLabel(),
        canApprove: true,
        overview,
        runs
      });
    }
    if (method === "PATCH") {
      if (typeof body.enabled !== "boolean") throw new CultureError("invalid_enabled", "enabled must be true or false.", 400, "enabled");
      const ctx = await deskFor(tenantId, { allowDisabled: true });
      await store.setProfileState(ctx.tenantId, body.enabled);
      return json(res, 200, { tenantId: ctx.tenantId, enabled: body.enabled });
    }
  }

  if (resource === "design-systems") {
    if (!id && method === "GET") {
      const imported = await store.listDesks();
      return json(res, 200, {
        desks: imported.map((d) => ({ id: d.id, name: d.brand?.name || d.id, origin: d.origin, updatedAt: d.updatedAt })),
        packs: packList(),
        fonts: fontFamilies(),
        fontsDir: path.join(dataDir(), "fonts")
      });
    }
    if (id === "parse" && method === "POST") {
      const files = Array.isArray(body.files) ? body.files.slice(0, 12).map((f) => ({ name: String(f?.name || "").slice(0, 120), text: String(f?.text || "") })) : [];
      if (!files.length) throw new CultureError("no_files", "Add at least one token file (CSS or JSON).", 400, "files");
      let parsed;
      try {
        parsed = parseTokens(files);
      } catch (error) {
        if (error instanceof CultureConfigError) throw new CultureError("invalid_tokens", error.message, 400, "files");
        throw error;
      }
      if (!parsed.colors.length) throw new CultureError("no_colors", "No colours found in those files. Tokens look like --brand-accent: #02CCB6 (CSS) or {\"accent\": {\"$value\": \"#02CCB6\"}} (JSON).", 400, "files");
      const draft = suggestDraft(parsed, { scheme: body.scheme });
      return json(res, 200, {
        draft,
        found: { formats: parsed.formats, colors: parsed.colors.length, fonts: [...new Set(parsed.fonts.flatMap((f) => f.families.slice(0, 1)))], weights: [...new Set(parsed.weights.map((w) => w.value))].sort() }
      });
    }
    if (id === "preview" && method === "POST") {
      // A preview needs no name yet: the form may be half filled.
      const { settings, profile } = draftDesk({ ...body, draft: { ...(body.draft || {}), name: String(body.draft?.name || "").trim() || "Preview", id: undefined } });
      return json(res, 200, {
        id: profile.id,
        warnings: deskWarnings(settings),
        previews: previewImages(settings),
        logoPath: settings.brand.logo,
        // From what the form says the desk covers; an empty lane recommends nothing.
        packs: suggestPacks({ lane: profile.culture.lane || [], audience: profile.culture.audience || "" })
      });
    }
    if (!id && method === "POST") {
      const { profile, settings } = draftDesk(body);
      if (profileById(profile.id)) throw new CultureError("desk_exists", "That name belongs to a built-in desk. Pick another.", 409, "name");
      const replace = body.replace === true && Boolean(body.draft?.id);
      if (replace && !(await store.getDesk(profile.id))) throw new CultureError("desk_not_found", "That desk is gone. Import it again.", 404);
      const desk = await store.saveDesk({ profile, origin: { files: Array.isArray(body.origin?.files) ? body.origin.files.map((f) => String(f).slice(0, 120)).slice(0, 12) : [], importedAt: new Date().toISOString() }, replace });
      return json(res, replace ? 200 : 201, { desk: { id: desk.id, name: desk.brand.name }, warnings: deskWarnings(settings), desks: await deskList() });
    }
    if (id && method === "GET") {
      const profile = (await liveProfiles()).find((p) => p.id === id);
      if (!profile) throw new CultureError("tenant_not_found", "Desk not found.", 404);
      return json(res, 200, { draft: draftFromProfile(profile), imported: profile.imported === true });
    }
    if (id && method === "DELETE") {
      if (!id.startsWith(DESK_ID_PREFIX) || !(await store.deleteDesk(id))) throw new CultureError("desk_not_found", "Only an imported desk can be removed, and that one is not here.", 404);
      return json(res, 200, { deleted: true, desks: await deskList() });
    }
  }

  // Fonts dropped into ~/.culture-engine/fonts are read on the next refresh.
  if (resource === "fonts" && id === "refresh" && method === "POST") {
    refreshFonts();
    clearRenderCache();
    return json(res, 200, { fonts: fontFamilies() });
  }

  // The packs, recommended for a desk's lane (or a lane the import form sends).
  if (resource === "source-packs" && method === "GET") {
    let lane = url.searchParams.getAll("lane").filter(Boolean);
    let audience = url.searchParams.get("audience") || "";
    let chosen = [];
    if (tenantId) {
      const ctx = await deskFor(tenantId, { allowDisabled: true });
      if (!lane.length) lane = ctx.tenant.culture?.lane || ctx.settings.lane;
      if (!audience) audience = ctx.tenant.culture?.audience || ctx.settings.audience;
      chosen = ctx.settings.sourcePacks;
    }
    const suggested = suggestPacks({ lane, audience });
    return json(res, 200, { packs: packList().map((p) => ({ ...p, ...suggested.find((s) => s.key === p.key), chosen: chosen.includes(p.key) })) });
  }

  if (resource === "runs" && !id) {
    if (method === "GET") {
      const ctx = await deskFor(tenantId, { allowDisabled: true });
      return json(res, 200, { runs: await store.listRuns({ teamId: ctx.teamId, tenantId: ctx.tenantId, limit: 20 }) });
    }
    if (method === "POST") {
      const ctx = await deskFor(tenantId);
      const scope = { teamId: ctx.teamId, tenantId: ctx.tenantId };
      if (await store.activeRun(scope)) throw new CultureError("run_in_progress", "A pull is already running for this desk.", 409);
      const sourceIds = Array.isArray(body.sourceIds) ? body.sourceIds.map(String) : null;
      const run = await store.createRun({ ...scope, trigger: "manual" });
      const pull = runPull({ ...scope, settings: ctx.settings, sourceIds, run });
      if (body.wait === true) return json(res, 200, { run: await pull });
      pull.catch((error) => console.error("[culture] background pull failed:", error?.message || error));
      return json(res, 202, { run });
    }
  }

  if (resource === "items") {
    if (!id && method === "GET") {
      const ctx = await deskFor(tenantId, { allowDisabled: true });
      const status = url.searchParams.get("status");
      if (status && !ITEM_STATUSES.includes(status)) throw new CultureError("invalid_status", `Status must be one of ${ITEM_STATUSES.join(", ")}.`, 400, "status");
      const minScore = url.searchParams.get("minScore");
      const verdict = url.searchParams.get("verdict");
      if (verdict && !["pass", "hold", "reject", "unchecked"].includes(verdict)) throw new CultureError("invalid_verdict", "Verdict must be pass, hold, reject or unchecked.", 400, "verdict");
      const scope = { teamId: ctx.teamId, tenantId: ctx.tenantId };
      const [items, counts] = await Promise.all([store.listItems({ ...scope, status, verdict, minScore: minScore === null ? undefined : minScore, limit: 200 }), store.feedCounts(scope)]);
      return json(res, 200, { items, counts });
    }
    // The advisor reads the whole feed again (lib/pipeline.js regateItems).
    // Never while a pull is writing to the same feed.
    if (id === "check" && !sub && method === "POST") {
      const ctx = await deskFor(tenantId, { allowDisabled: true });
      const scope = { teamId: ctx.teamId, tenantId: ctx.tenantId };
      if (await store.activeRun(scope)) throw new CultureError("run_in_progress", "A pull is running for this desk. Check the feed when it ends.", 409);
      return json(res, 200, { checked: await regateItems({ ...scope, settings: ctx.settings }) });
    }
    if (!id && method === "POST") {
      const ctx = await deskFor(tenantId);
      const link = String(body.url || "").trim();
      if (!/^https?:\/\//i.test(link)) throw new CultureError("invalid_url", "Paste a public http(s) link.", 400, "url");
      const categories = Array.isArray(body.category_tags) ? body.category_tags.map(String).filter((c) => ctx.settings.categories.includes(c)) : [];
      // Some of the desk's formats only (the video import's checkboxes); none named means all of them.
      const assetTypes = Array.isArray(body.asset_types) ? body.asset_types.map(String).filter((type) => ctx.settings.assetTypes.includes(type)) : null;
      if (assetTypes && !assetTypes.length && body.generate !== false) throw new CultureError("invalid_formats", `Pick at least one of this desk's formats: ${ctx.settings.assetTypes.join(", ")}.`, 400, "asset_types");
      const result = await importLink({
        teamId: ctx.teamId,
        tenantId: ctx.tenantId,
        settings: ctx.settings,
        generate: body.generate !== false,
        assetTypes,
        deps: mediaDeps,
        input: {
          url: link,
          title: body.title ? String(body.title).slice(0, 300) : "",
          raw_text: body.text ? String(body.text).slice(0, 20000) : "",
          source_name: body.source_name ? String(body.source_name).slice(0, 120) : "",
          category_tags: categories,
          // A video link only: draw its cover frame on the graphics that have a photo slot.
          use_cover: body.use_cover === true
        }
      });
      if (result.packaged) result.packaged.assets = withPhotoFlag(result.packaged.assets, ctx.settings);
      return json(res, result.duplicate ? 200 : 201, result);
    }
    if (id && !sub) {
      const ctx = await deskFor(tenantId, { allowDisabled: method !== "POST" });
      const scope = { teamId: ctx.teamId, tenantId: ctx.tenantId };
      const item = await store.getItem({ ...scope, id });
      if (!item) throw new CultureError("item_not_found", "Item not found.", 404);
      if (method === "GET") return json(res, 200, { item, assets: withPhotoFlag(await store.listAssets({ ...scope, itemId: item.id }), ctx.settings) });
      if (method === "POST") return json(res, 201, await packageItem(scope, id, ctx.settings));
      if (method === "PATCH" && body.keep === true) {
        // A person overrides the advisor: the story joins the picks and a re-check leaves it there.
        await store.setItemGate({ ...scope, id, gate: keepItem(item.gate), categoryTags: item.category_tags, clusterId: null });
        if (item.status === "archived") await store.setItemStatus({ ...scope, id, status: "scored" });
        return json(res, 200, { item: await store.getItem({ ...scope, id }) });
      }
      if (method === "PATCH") {
        if (!["archived", "scored"].includes(body.status)) throw new CultureError("invalid_status", "Status must be archived or scored.", 400, "status");
        // Restoring an item that was packaged puts it back as draft_ready.
        const packaged = body.status === "scored" && (await store.listAssets({ ...scope, itemId: id, limit: 1 })).length > 0;
        await store.setItemStatus({ ...scope, id, status: packaged ? "draft_ready" : body.status });
        return json(res, 200, { item: await store.getItem({ ...scope, id }) });
      }
    }
  }

  // A video link, read before it is imported (lib/video.js): the form shows who
  // made it and what they wrote, and offers its cover frame. The cover comes
  // through here by key, because the page may not load images from elsewhere.
  if (resource === "video" && id === "preview" && method === "POST") {
    const ctx = await deskFor(tenantId, { allowDisabled: true });
    const link = String(body.url || "").trim();
    const ref = /^https?:\/\//i.test(link) && link.length <= 2048 ? recogniseVideo(link) : null;
    if (!ref) return json(res, 200, { video: null });
    const video = await readVideo(ref, mediaDeps);
    const key = video.id ? `${video.platform}-${video.id}` : "";
    const cover = key && video.coverUrls.length ? await fetchVideoCover(key, video.coverUrls, mediaDeps) : null;
    const duplicate = await store.findDuplicate({ teamId: ctx.teamId, tenantId: ctx.tenantId, canonicalUrl: canonicalizeUrl(video.url), contentHash: null });
    return json(res, 200, {
      video: videoPreview(video, cover ? key : null),
      duplicate: Boolean(duplicate),
      // Whether this desk's template pack has anywhere to draw a cover frame.
      coverSlots: packFor(ctx.settings).PHOTO_TEMPLATES.length > 0
    });
  }
  if (resource === "video" && id === "cover" && method === "GET") {
    const cover = previewedCover(url.searchParams.get("key"));
    if (!cover) throw new CultureError("cover_not_found", "That cover is no longer held. Paste the link again.", 404);
    res.writeHead(200, { "content-type": cover.mime, "content-length": cover.buffer.length, "cache-control": "private, max-age=600", "x-content-type-options": "nosniff" });
    return res.end(cover.buffer);
  }

  // Stock photos: the picker searches; choosing one goes through /assets/:id/photo.
  // Unsplash thumbnails load from Unsplash itself (its rules ask for that);
  // Openverse blocks browsers, so its thumbnails come through /api/media/thumb.
  // A desk with its own library (its profile's mediaLibrary) gets it as a source.
  if (resource === "media" && method === "GET") {
    const deskSettings = tenantId ? (await deskFor(tenantId, { allowDisabled: true })).settings : null;
    const deps = photoDeps(deskSettings);
    const { library } = deps;
    // auto: the desk's photoSources, in order, so the picker opens on its first ready one.
    // ClipVault is listed for the window only, and only on a desk whose profile opts in.
    if (id === "providers") {
      const clipvault = deps.clipvault && !viaMcp(req) ? { ready: await clipvaultReady() } : null;
      return json(res, 200, { providers: mediaProviders(library, { auto: deskSettings?.photoSources || null, clipvault }) });
    }
    if (id === "clipvault") {
      windowOnlyClipvault(req, "clipvault");
      const thumb = await clipvaultThumb(url.searchParams.get("id"), deps);
      res.writeHead(200, { "content-type": thumb.mime, "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff" });
      return res.end(thumb.buffer);
    }
    if (id === "library") {
      const thumb = libraryThumb(url.searchParams.get("id"), { library });
      res.writeHead(200, { "content-type": thumb.mime, "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff" });
      return res.end(thumb.buffer);
    }
    if (id === "thumb") {
      const thumb = await openverseThumb(url.searchParams.get("id"));
      res.writeHead(200, { "content-type": thumb.mime, "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff" });
      return res.end(thumb.buffer);
    }
    if (id === "search") {
      const provider = url.searchParams.get("provider") || "openverse";
      windowOnlyClipvault(req, provider);
      const found = await searchPhotos({ provider, query: url.searchParams.get("q"), page: url.searchParams.get("page") }, deps);
      // A library or ClipVault thumbnail is served per desk, so its link names the desk.
      if (found.provider === "library" || found.provider === "clipvault") found.results = found.results.map((p) => ({ ...p, thumb: `${p.thumb}&tenantId=${encodeURIComponent(tenantId)}` }));
      return json(res, 200, found);
    }
  }

  if (resource === "assets") {
    if (!id && method === "GET") {
      const ctx = await deskFor(tenantId, { allowDisabled: true });
      const status = url.searchParams.get("status") || undefined;
      if (status && !store.ASSET_STATUSES.includes(status)) throw new CultureError("invalid_status", `Status must be one of ${store.ASSET_STATUSES.join(", ")}.`, 400, "status");
      return json(res, 200, { assets: withPhotoFlag(await store.listAssets({ teamId: ctx.teamId, tenantId: ctx.tenantId, status }), ctx.settings) });
    }
    if (!id && method === "POST") {
      const status = BULK[body.action];
      if (!status) throw new CultureError("invalid_action", "Action must be approve, reject or reset.", 400, "action");
      const ids = Array.isArray(body.ids) ? [...new Set(body.ids.map(String))].slice(0, 200) : [];
      if (!ids.length) throw new CultureError("invalid_ids", "Pick at least one asset.", 400, "ids");
      const ctx = await deskFor(tenantId, { allowDisabled: true });
      const updated = [];
      for (const assetId of ids) {
        const asset = await store.updateAsset({ teamId: ctx.teamId, tenantId: ctx.tenantId, id: assetId, status, userId: "local" });
        if (asset) updated.push(asset);
      }
      return json(res, 200, { updated: updated.length, assets: updated });
    }
    if (id && !sub && method === "PATCH") {
      if (body.status !== undefined && !SETTABLE.includes(body.status)) throw new CultureError("invalid_status", `Status must be one of ${SETTABLE.join(", ")}.`, 400, "status");
      const ctx = await deskFor(tenantId, { allowDisabled: true });
      // copy: the words drawn on the graphic (store.updateAssetCopy), only while it is in Review.
      if (body.copy !== undefined && !(await store.updateAssetCopy({ teamId: ctx.teamId, tenantId: ctx.tenantId, id, copy: body.copy }))) throw new CultureError("asset_not_found", "Asset not found.", 404);
      const asset = await store.updateAsset({ teamId: ctx.teamId, tenantId: ctx.tenantId, id, status: body.status, captions: body.captions, userId: "local" });
      if (!asset) throw new CultureError("asset_not_found", "Asset not found.", 404);
      return json(res, 200, { asset });
    }
    if (id && sub === "render" && method === "GET") return renderPng(res, url, id);
    if (id && sub === "file" && action && method === "GET") return finishedFile(req, res, url, id, action);
    if (id && sub === "download" && method === "GET") return downloadAsset(res, url, id);
    if (id && sub === "photo" && action === "auto" && method === "POST") return autoPhoto(res, tenantId, id);
    // POST {layout} picks one of the template's layouts (or "auto", the rotation).
    if (id && sub === "layout" && !action && method === "POST") {
      const ctx = await deskFor(tenantId, { allowDisabled: true });
      const scope = { teamId: ctx.teamId, tenantId: ctx.tenantId };
      const asset = await store.getAsset({ ...scope, id });
      if (!asset) throw new CultureError("asset_not_found", "Asset not found.", 404);
      if (asset.status === "exported") throw new CultureError("asset_exported", "This graphic was already exported, so its layout stays as it is.", 409);
      const layout = String(body.layout || "");
      if (!isLayoutFor(asset, ctx.settings, layout)) {
        const keys = layoutsFor(asset, ctx.settings).map((l) => l.key);
        throw new CultureError("invalid_layout", `This graphic's layouts are ${[...keys, "auto"].join(", ")}.`, 400, "layout");
      }
      const updated = await store.setAssetLayout({ ...scope, id, layout });
      if (!updated) throw new CultureError("asset_exported", "This graphic was already exported, so its layout stays as it is.", 409);
      return json(res, 200, { asset: withPhotoFlag([updated], ctx.settings)[0] });
    }
    // POST {provider, photoId} sets the photo; DELETE takes it off. The server
    // looks the photo up by id itself: the page never supplies a URL.
    // {provider: "video"} is the cover frame of the story's own video.
    if (id && sub === "photo" && !action && (method === "POST" || method === "DELETE")) {
      const ctx = await deskFor(tenantId, { allowDisabled: true });
      const scope = { teamId: ctx.teamId, tenantId: ctx.tenantId };
      const asset = await store.getAsset({ ...scope, id });
      if (!asset) throw new CultureError("asset_not_found", "Asset not found.", 404);
      if (asset.status === "exported") throw new CultureError("asset_exported", "This graphic was already exported, so its photo stays as it is.", 409);
      if (method === "POST" && !supportsPhoto(asset, ctx.settings)) throw new CultureError("photo_not_supported", "This template has no photo slot.", 409);
      const item = (await store.getItem({ ...scope, id: asset.itemId })) || {};
      if (method === "POST") windowOnlyClipvault(req, String(body.provider || ""));
      const photo =
        method !== "POST"
          ? null
          : body.provider === "video"
            ? (await videoCoverFor(scope, item, mediaDeps)).photo
            : await fetchPhoto({ provider: String(body.provider || ""), id: body.photoId }, photoDeps(ctx.settings));
      // Setting the cover's photo keeps the other frames' own; taking it off takes them all off.
      const updated = await store.setAssetPhoto({ ...scope, id, photo, rightsNotes: rightsNotesFor(item, asset.payload, photo, photo ? asset.payload?.slide_photos : []) });
      if (!updated) throw new CultureError("asset_exported", "This graphic was already exported, so its photo stays as it is.", 409);
      return json(res, 200, { asset: withPhotoFlag([updated], ctx.settings)[0] });
    }
  }

  // /api/posts · approved graphics sent to the desk's social accounts (lib/posting.js).
  //   GET   which networks are connected, what has been posted, and which graphics have a
  //         public address to post from
  //   POST  { assetIds, networks, retry? } · post now. The window only: refuse() turns the MCP
  //         token away, and the chat has no tool for it.
  if (resource === "posts" && !id) {
    const ctx = await deskFor(tenantId, { allowDisabled: true });
    const scope = { teamId: ctx.teamId, tenantId: ctx.tenantId };
    if (method === "GET") {
      const hosted = {};
      for (const article of await store.listArticles({ ...scope, status: ["exported"] })) {
        for (const m of article.media) hosted[m.assetId] = (hosted[m.assetId] || 0) + 1;
      }
      return json(res, 200, { networks: postingStatus(ctx.tenantId), posts: (await store.listPosts(scope)).map(postView), hosted });
    }
    if (method === "POST") {
      const assetIds = [...new Set((Array.isArray(body.assetIds) ? body.assetIds : []).map(String))];
      const networks = [...new Set((Array.isArray(body.networks) ? body.networks : []).map(String))];
      if (!assetIds.length) throw new CultureError("no_graphics", "Choose at least one graphic to post.", 400, "assetIds");
      if (!networks.length || networks.some((n) => !NETWORK_KEYS.includes(n))) throw new CultureError("unknown_network", `Posting goes to ${NETWORK_KEYS.join(" or ")}.`, 400, "networks");
      if (assetIds.length * networks.length > MAX_POSTS_PER_REQUEST) throw new CultureError("too_many_posts", `Post up to ${MAX_POSTS_PER_REQUEST} at a time.`, 400, "assetIds");
      const results = [];
      // One after another, oldest first: a feed reads in the order things were made.
      const assets = (await store.listAssets({ ...scope, ids: assetIds })).reverse();
      for (const asset of assets) {
        for (const network of networks) {
          try {
            const post = await postAsset({ ...scope, asset, network, userId: "local", retry: body.retry === true });
            results.push({ assetId: asset.id, network, ok: post.status === "posted", post: postView(post), ...(post.status === "posted" ? {} : { error: post.error }) });
          } catch (error) {
            if (!(error instanceof CultureError)) throw error;
            results.push({ assetId: asset.id, network, ok: false, error: error.message, code: error.code });
          }
        }
      }
      return json(res, 200, { results, posted: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length });
    }
  }

  // /api/articles · a story written up long-form (lib/articles.js), for the desk's journal or, on a
  // desk with none, for its podcast. Saved into Review by the Podcast tab, the chat or the MCP
  // server; approved, and then exported as a journal folder, by a person. `writtenBy` is the caller's own word for itself, kept for the record.
  if (resource === "articles") {
    const ctx = await deskFor(tenantId, { allowDisabled: true });
    const scope = { teamId: ctx.teamId, tenantId: ctx.tenantId };
    const { journal } = ctx.settings;
    const home = articleHome(ctx.settings);
    const check = async (article) => checkArticle(scope, article, await store.getItem({ ...scope, id: article.itemId }), { disclaimer: showFor(ctx.tenantId, ctx.settings)?.show.disclaimer || ctx.settings.disclaimer?.text || "" });
    if (!id && method === "GET") {
      const status = url.searchParams.get("status") || undefined;
      const wanted = status ? status.split(",") : undefined;
      if (wanted?.some((s) => !ARTICLE_STATUSES.includes(s))) throw new CultureError("invalid_status", `Status must be one of ${ARTICLE_STATUSES.join(", ")}.`, 400, "status");
      return json(res, 200, { journal: journal ? { name: journal.name, url: journal.url, sections: journal.sections } : null, home: { name: home.name, isPublic: home.isPublic }, articles: (await store.listArticles({ ...scope, status: wanted })).map(articleSummary) });
    }
    if (!id && method === "POST") {
      const item = await store.getItem({ ...scope, id: String(body.itemId || "") });
      if (!item) throw new CultureError("item_not_found", "That story is not on this desk.", 404, "itemId");
      const payload = cleanArticle(body.article, { item, sections: home.sections });
      const { article, created } = await store.saveArticle({ ...scope, itemId: item.id, slug: slugify(body.article?.slug || payload.title), payload, writtenBy: String(body.writtenBy || "").slice(0, 60) || null });
      return json(res, created ? 201 : 200, { article, created, url: articleUrl(home, article.slug), check: await check(article) });
    }
    const article = id ? await store.getArticle({ ...scope, id }) : null;
    if (!article) throw new CultureError("article_not_found", "Article not found.", 404);
    if (!sub && method === "GET") return json(res, 200, { article, url: articleUrl(home, article.slug), home: { name: home.name, isPublic: home.isPublic }, check: await check(article) });
    if (!sub && method === "PATCH") {
      if (!SETTABLE.includes(body.status)) throw new CultureError("invalid_status", `Status must be one of ${SETTABLE.join(", ")}.`, 400, "status");
      // First, so an article is never back in Review while its show can still be written from it.
      if (body.status !== "approved" && !isPortable()) withdrawArticle(showFor(ctx.tenantId, ctx.settings), article);
      return json(res, 200, { article: await store.setArticleStatus({ ...scope, id, status: body.status, userId: "local" }) });
    }
    // POST /api/articles/:id/export · the journal folder: article.json and the story's approved
    // graphics. ?format=zip for the window's download; JSON (files as base64) for the MCP server,
    // which writes them into a journal checkout. Either way the article is marked exported.
    if (sub === "export" && method === "POST") {
      if (article.status !== "approved" && article.status !== "exported") throw new CultureError("article_not_approved", "Approve the article before exporting it.", 409);
      const now = new Date();
      const folder = await articleFolder(ctx, article, now);
      await store.markArticleExported({ ...scope, id, at: now, media: folder.media });
      keepExport(ctx.tenant.slug, folder.slug, folder.files);
      const graphics = Object.keys(folder.files).length - 1;
      if (url.searchParams.get("format") === "zip") {
        res.writeHead(200, {
          "content-type": "application/zip",
          "content-disposition": `attachment; filename="${folder.slug}.zip"`,
          "cache-control": "no-store",
          "x-article-url": folder.url || "",
          "x-article-graphics": String(graphics)
        });
        return res.end(journalZip(folder));
      }
      return json(res, 200, { slug: folder.slug, url: folder.url, graphics, files: Object.entries(folder.files).map(([name, bytes]) => ({ path: name, data: Buffer.from(bytes).toString("base64") })) });
    }
  }

  // POST /api/finished · graphics made outside the engine (PNG, JPEG, MP4 files
  // on this Mac), into the desk's review queue as they are. lib/finished.js.
  if (resource === "finished" && !id && method === "POST") {
    const ctx = await deskFor(tenantId, { allowDisabled: true });
    const result = await importFinished({ teamId: ctx.teamId, tenantId: ctx.tenantId, title: body.title, sourceName: body.source_name, note: body.note, graphics: body.graphics });
    return json(res, 201, { item: result.item, assets: withPhotoFlag(result.assets, ctx.settings) });
  }

  if (resource === "export" && method === "POST") {
    const ctx = await deskFor(tenantId, { allowDisabled: true });
    const scope = { teamId: ctx.teamId, tenantId: ctx.tenantId };
    // Every drawn graphic goes out once per size asked for (feed alone when none is). A bad size is
    // a 400 before anything is read, so nothing is marked exported.
    const sizes = sizesFrom(body.sizes);
    const ids = Array.isArray(body.ids) ? body.ids.map(String).slice(0, 200) : null;
    const assets = ids
      ? (await store.listAssets({ ...scope, ids })).filter((a) => a.status === "approved" || a.status === "exported")
      : await store.listAssets({ ...scope, status: "approved" });
    if (!assets.length) throw new CultureError("nothing_to_export", "Nothing approved to export yet.", 400);
    for (const asset of assets) await ensureAssetPhotos(asset, photoDeps(ctx.settings));
    assets.reverse(); // oldest first, so the numbering follows the order they were made
    const items = new Map();
    for (const itemId of new Set(assets.map((a) => a.itemId))) items.set(itemId, await store.getItem({ ...scope, id: itemId }));
    const exportedAt = new Date();
    const { buffer, contents } = buildExportZip(assets, { settings: ctx.settings, items, tenantSlug: ctx.tenant.slug, exportedAt, sizes });
    await store.markExported({ ...scope, ids: assets.map((a) => a.id) });
    keepExport(ctx.tenant.slug, exportedAt.toISOString().slice(0, 10), contents);
    const name = `culture-${ctx.tenant.slug}-${exportedAt.toISOString().slice(0, 10)}.zip`;
    res.writeHead(200, {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "no-store",
      "x-export-count": String(assets.length),
      "x-export-sizes": sizes.join(",")
    });
    return res.end(buffer);
  }

  if (resource === "sources") {
    if (!id && method === "GET") {
      const ctx = await deskFor(tenantId, { allowDisabled: true });
      return json(res, 200, { sources: await store.listSources({ teamId: ctx.teamId, tenantId: ctx.tenantId }) });
    }
    // What the advisor made of each source's stories, and Review of their
    // graphics: a suggestion to pause a weak feed, never a pause by itself.
    if (id === "audit" && method === "GET") {
      const ctx = await deskFor(tenantId, { allowDisabled: true });
      const scope = { teamId: ctx.teamId, tenantId: ctx.tenantId };
      const [sources, records] = await Promise.all([store.listSources(scope), store.sourceRecords(scope)]);
      const blank = { checked: 0, passed: 0, held: 0, rejected: 0, unchecked: 0, reasons: {}, approved: 0, declined: 0 };
      return json(res, 200, {
        audit: sources.map((s) => {
          const record = { ...blank, ...(records[s.id] || {}), lastError: s.lastError || null, isActive: s.isActive };
          return { sourceId: s.id, name: s.name, ...record, ...auditSource(record) };
        })
      });
    }
    if (!id && method === "POST") {
      const ctx = await deskFor(tenantId);
      const scope = { teamId: ctx.teamId, tenantId: ctx.tenantId };
      if (body.starters === true) {
        const result = await store.loadStarterSources({ ...scope, starters: ctx.settings.starterSources });
        return json(res, 200, { ...result, sources: await store.listSources(scope) });
      }
      // Add whole packs from the library (names the desk already has are skipped).
      if (Array.isArray(body.packs)) {
        const keys = body.packs.map(String);
        const result = await store.loadStarterSources({ ...scope, starters: sourcesForPacks(keys) });
        return json(res, 200, { ...result, sources: await store.listSources(scope) });
      }
      return json(res, 201, { source: await store.createSource({ ...scope, input: body }) });
    }
    // Follow a person across their public feeds, or a news search (lib/follow.js).
    // Each account is read once before it is saved; one that fails is reported, not saved.
    if (id === "follow" && method === "GET") return json(res, 200, { instagram: instagramStatus() });
    if (id === "follow" && method === "POST") {
      const ctx = await deskFor(tenantId);
      return json(res, 200, await followSources({ teamId: ctx.teamId, tenantId: ctx.tenantId, input: body }));
    }
    if (id && method === "PATCH") {
      const ctx = await deskFor(tenantId, { allowDisabled: true });
      const source = await store.updateSource({ teamId: ctx.teamId, tenantId: ctx.tenantId, id, patch: store.cleanSourceInput(body, { partial: true }) });
      if (!source) throw new CultureError("source_not_found", "Source not found.", 404);
      return json(res, 200, { source });
    }
    if (id && method === "DELETE") {
      const ctx = await deskFor(tenantId, { allowDisabled: true });
      if (!(await store.deleteSource({ teamId: ctx.teamId, tenantId: ctx.tenantId, id }))) throw new CultureError("source_not_found", "Source not found.", 404);
      return json(res, 200, { deleted: true });
    }
  }

  throw new CultureError("not_found", "No such endpoint.", 404);
}

/** An approved article as the folder it leaves in: article.json and the story's approved graphics. */
async function articleFolder(ctx, article, now) {
  const scope = { teamId: ctx.teamId, tenantId: ctx.tenantId };
  const item = await store.getItem({ ...scope, id: article.itemId });
  const assets = (await store.listAssets({ ...scope, itemId: article.itemId })).reverse(); // oldest first
  for (const asset of assets) await ensureAssetPhotos(asset, photoDeps(ctx.settings));
  return journalFolder(article, { journal: articleHome(ctx.settings), settings: ctx.settings, item: item || {}, assets, publishedAt: article.publishedAt, now });
}

// ---------------------------------------------------------------------------
// Podcast: a desk's stories as topics, topics as articles, articles as scripts.
// lib/topics.js, lib/research.js, lib/shows.js; long work runs as a job (lib/jobs.js).
//
//   GET  /api/podcast                          the desk's show, topics, episodes and jobs
//   POST /api/podcast/show                     set up the desk's show, or change it
//   GET  /api/podcast/topics/:story            one topic: its pages, with the words read
//   POST /api/podcast/topics/:story/read       read its pages { links, drop, title, angle, format, again }
//   POST /api/podcast/topics/:story/find       Claude looks for more sources (a job)
//   POST /api/podcast/topics/:story/write      Claude writes the article, into Review (a job)
//   POST /api/podcast/articles/:id/add         an approved article into the show
//   POST /api/podcast/episodes                 a script { slug, from, format, angle } (a job)
//   GET  /api/podcast/episodes/:slug           one episode in full
//   POST /api/podcast/episodes/:slug/audit     read a script against its articles again (a job)
//   GET  /api/podcast/jobs                     what is running and what finished
//   POST /api/podcast/jobs/:id/stop
//
// It ends at a script. Voices, mixing and `publish` stay with the podcast tool, where a person
// listens first.
// ---------------------------------------------------------------------------

async function podcastApi(req, res, url, body, tenantId, [resource, id, action]) {
  if (isPortable()) throw new CultureError("not_included", "Podcasts are not part of this copy of the Culture Engine.", 404);
  const method = req.method;
  const ctx = await deskFor(tenantId, { allowDisabled: true });
  const scope = { teamId: ctx.teamId, tenantId: ctx.tenantId };
  const mustHaveShow = () => {
    const found = showFor(ctx.tenantId, ctx.settings);
    if (!found) throw new CultureError("no_show", podcastTool().ready ? "This desk has no show yet. Set one up first." : podcastTool().why, 409);
    return found;
  };
  // A topic's pages carry their words only when asked for (?text=1): twelve long reads are half a megabyte.
  const pagesOut = (research) => (research && url.searchParams.get("text") !== "1" ? { ...research, pages: undefined } : research);
  const strings = (value, max) => (Array.isArray(value) ? value.map(String).filter(Boolean).slice(0, max) : []);

  if (!resource && method === "GET") {
    const tool = podcastTool();
    const found = showFor(ctx.tenantId, ctx.settings);
    const [items, headlines, research, articles, state] = await Promise.all([
      store.listItems({ ...scope, limit: 500 }),
      store.recentHeadlines({ teamId: ctx.teamId }),
      store.listResearch(scope),
      store.listArticles(scope),
      found ? showState(found) : { articles: [], episodes: [], pairs: [], formats: {}, can: {}, note: "" }
    ]);
    const usedIn = Object.fromEntries(state.articles.map((a) => [a.slug, a.usedIn || []]));
    const topics = findTopics({ items, headlines, research, articles, usedIn, inShow: new Set(state.articles.map((a) => a.slug)), viaJournal: found?.own === true || Boolean(ctx.settings.podcast?.show) });
    return json(res, 200, {
      desk: ctx.tenantId,
      tool: { ready: tool.ready, why: tool.ready ? "" : tool.why },
      show: showView(found),
      suggested: found || ctx.settings.podcast?.show ? null : suggestShow(ctx.tenantId, ctx.settings),
      deskRules: alwaysRules(ctx.settings),
      cannotWrite: cannotWrite(found, tool),
      minSources: MIN_SOURCES,
      topics,
      articles: state.articles,
      pairs: state.pairs,
      episodes: state.episodes,
      formats: state.formats,
      note: state.note,
      jobs: listJobs(ctx.tenantId)
    });
  }

  if (resource === "show" && method === "POST") return json(res, 200, { show: showView(await saveShow(ctx.tenantId, ctx.settings, body)) });

  if (resource === "jobs") {
    if (!id && method === "GET") return json(res, 200, { jobs: listJobs(ctx.tenantId) });
    if (id && action === "stop" && method === "POST") return json(res, 200, { stopped: stopJob(ctx.tenantId, id) });
  }

  if (resource === "topics" && id) {
    if (!action && method === "GET") {
      const item = await store.getItem({ ...scope, id });
      if (!item) throw new CultureError("item_not_found", "That story is not on this desk.", 404);
      return json(res, 200, { item, research: pagesOut(await store.getResearch({ ...scope, itemId: id })) });
    }
    if (method === "POST" && action === "read") {
      const { title, angle, format } = body;
      return json(res, 200, { research: pagesOut(await gather(scope, { itemId: id, links: strings(body.links, 20), drop: strings(body.drop, 20), title, angle, format, again: body.again === true })) });
    }
    if (method === "POST" && action === "find") {
      const job = startJob({ kind: "find", tenantId: ctx.tenantId, about: `topic:${id}`, label: "Looking for more sources", run: (hooks) => findLinks(scope, id, hooks).then(({ found, sources }) => ({ found, sources })) });
      return json(res, 202, { job: job.id });
    }
    if (method === "POST" && action === "write") {
      const show = showFor(ctx.tenantId, ctx.settings)?.show;
      const brand = { settings: ctx.settings, sections: articleHome(ctx.settings).sections, rules: [...new Set([...(ctx.settings.rules || []), ...(show?.rules || [])])], disclaimer: (show?.disclaimer || ctx.settings.disclaimer?.text || "").replace(/\s+/g, " ").trim() };
      const job = startJob({ kind: "article", tenantId: ctx.tenantId, about: `topic:${id}`, label: "Writing the article", run: (hooks) => writeArticle(scope, id, brand, hooks) });
      return json(res, 202, { job: job.id });
    }
  }

  if (resource === "articles" && id && action === "add" && method === "POST") {
    const found = mustHaveShow();
    const article = await store.getArticle({ ...scope, id });
    if (!article) throw new CultureError("article_not_found", "Article not found.", 404);
    if (article.status !== "approved" && article.status !== "exported") throw new CultureError("article_not_approved", "Approve the article in Review before adding it to the show.", 409);
    const now = new Date();
    const folder = await articleFolder(ctx, article, now);
    const dir = addArticle(found, folder);
    await store.markArticleExported({ ...scope, id, at: now, media: folder.media });
    return json(res, 200, { slug: folder.slug, folder: dir, show: found.id });
  }

  if (resource === "episodes") {
    const found = mustHaveShow();
    if (id && !action && method === "GET") return json(res, 200, { episode: await episodeState(found, id) });
    if (method === "POST" && (!id || action === "audit")) {
      const ready = refreshRules(found, ctx.settings);
      const why = cannotWrite(ready, podcastTool());
      if (why) throw new CultureError("podcast_not_ready", why, 409);
      if (id) {
        if (!SLUG.test(id)) throw new CultureError("invalid_slug", "That is not an episode.", 400);
        const job = startJob({ kind: "audit", tenantId: ctx.tenantId, about: `episode:${id}`, label: "Reading every line against its article", run: async (hooks) => { await auditScript(ready, id, hooks); return { slug: id }; } });
        return json(res, 202, { job: job.id });
      }
      const { articles } = await showState(ready);
      const from = strings(body.from, 4);
      const missing = from.filter((slug) => !articles.some((a) => a.slug === slug));
      if (!from.length || missing.length) throw new CultureError("invalid_articles", missing.length ? `Not in this show yet: ${missing.join(", ")}.` : "Pick at least one of the show's articles.", 400, "from");
      if (!FORMATS.includes(body.format)) throw new CultureError("invalid_format", `The template must be one of ${FORMATS.join(", ")}.`, 400, "format");
      const slug = body.slug ? String(body.slug) : slugify(articles.find((a) => a.slug === from[0]).title);
      if (!SLUG.test(slug)) throw new CultureError("invalid_slug", "The episode's address must be lowercase words with hyphens.", 400, "slug");
      const job = startJob({ kind: "script", tenantId: ctx.tenantId, about: `episode:${slug}`, label: "Writing the script", run: async (hooks) => { await writeScript(ready, { slug, from, format: body.format, angle: String(body.angle || "").replace(/\s+/g, " ").trim().slice(0, 1500) }, hooks); return { slug }; } });
      return json(res, 202, { job: job.id, slug });
    }
  }

  throw new CultureError("not_found", "No such endpoint.", 404);
}

// ---------------------------------------------------------------------------
// Capture: the browser extension (extension/, lib/capture.js).
//
//   GET  /api/capture/desks       the desks it can send to (on ones only)
//   POST /api/capture             { tenantId, url, kind, platform, title, text,
//                                   author, site, published_at, image,
//                                   category_tags, generate }
//   GET  /api/capture/pairing     the pairing code (the app window only)
//   POST /api/capture/pairing     a new code; the old one stops working
// ---------------------------------------------------------------------------

async function captureApi(req, res, body, tenantId, [sub]) {
  const method = req.method;
  if (sub === "desks" && method === "GET") {
    const desks = [];
    for (const profile of await liveProfiles()) {
      try {
        const settings = cultureSettingsForTenant(profile);
        if (settings.enabled) desks.push({ id: profile.id, name: profile.brand?.name || profile.slug, categories: settings.categories });
      } catch {
        // A desk whose settings do not load is left out of the picker.
      }
    }
    // testCopy: this copy keeps its own data (npm run dev), so the extension warns that what it
    // sends here will not show in the everyday app.
    return json(res, 200, { app: "culture-engine", port: PORT, aiMode: aiLabel(), testCopy: isTestCopy(), desks });
  }
  if (!sub && method === "POST") {
    const ctx = await deskFor(tenantId);
    const { input, generate } = captureInput(body, ctx.settings);
    const result = await importLink({ teamId: ctx.teamId, tenantId: ctx.tenantId, settings: ctx.settings, generate, input });
    return json(res, result.duplicate ? 200 : 201, captureResult(result, ctx.tenant.brand?.name || ctx.tenant.slug));
  }
  if (sub === "pairing" && (method === "GET" || method === "POST")) {
    const token = method === "POST" ? rotateCaptureToken() : captureToken({ create: true });
    return json(res, 200, { code: pairingCode(PORT, token), port: PORT, folder: path.join(APP_ROOT, "extension"), testCopy: isTestCopy(), dataDir: path.resolve(dataDir()) });
  }
  throw new CultureError("not_found", "No such endpoint.", 404);
}

// ---------------------------------------------------------------------------
// Chat: Claude on this Mac's Claude sign-in (lib/chat.js). One turn at a time.
//
//   GET    /api/chat/status[?refresh=1]       who Claude Code is signed in as
//   GET    /api/chat/threads?tenantId=        the desk's chats
//   GET    /api/chat/threads/:id?tenantId=    one chat and its messages
//   DELETE /api/chat/threads/:id?tenantId=
//   POST   /api/chat/messages                 { tenantId, threadId?, text, model? }
//          streams NDJSON: thread, user, session, text, tool, limit, done
//   POST   /api/chat/stop                     stops the turn that is running
// ---------------------------------------------------------------------------

let activeChat = null; // { controller, threadId }

/** Stop the turn in progress, if any. Quitting the app calls this too. */
export function stopActiveChat() {
  if (!activeChat) return false;
  activeChat.controller.abort();
  return true;
}

const CHAT_MODEL = /^[A-Za-z0-9._\-[\]]{1,64}$/;

async function chatApi(req, res, url, body, tenantId, [resource, id]) {
  const method = req.method;
  if (resource === "status" && method === "GET") {
    const status = await chatStatus({ refresh: url.searchParams.get("refresh") === "1" });
    return json(res, 200, { ...status, busy: Boolean(activeChat) });
  }
  if (resource === "stop" && method === "POST") return json(res, 200, { stopped: stopActiveChat() });
  if (resource === "messages" && method === "POST") return chatTurn(res, body, tenantId);

  const ctx = await deskFor(tenantId, { allowDisabled: true });
  const scope = { teamId: ctx.teamId, tenantId: ctx.tenantId };
  if (resource === "threads" && !id && method === "GET") return json(res, 200, { threads: await store.listChatThreads(scope) });
  if (resource === "threads" && id) {
    if (method === "GET") {
      const thread = await store.getChatThread({ ...scope, id });
      if (!thread) throw new CultureError("chat_not_found", "Chat not found.", 404);
      return json(res, 200, { thread, messages: await store.listChatMessages({ ...scope, threadId: id }) });
    }
    if (method === "DELETE") {
      if (activeChat?.threadId === id) throw new CultureError("chat_busy", "Claude is still answering in this chat. Stop it first.", 409);
      if (!(await store.deleteChatThread({ ...scope, id }))) throw new CultureError("chat_not_found", "Chat not found.", 404);
      return json(res, 200, { deleted: true });
    }
  }
  throw new CultureError("not_found", "No such endpoint.", 404);
}

async function chatTurn(res, body, tenantId) {
  const ctx = await deskFor(tenantId, { allowDisabled: true });
  const scope = { teamId: ctx.teamId, tenantId: ctx.tenantId };
  const text = String(body.text || "").trim();
  if (!text) throw new CultureError("empty_message", "Type a message first.", 400, "text");
  if (text.length > CHAT_MAX_PROMPT) throw new CultureError("message_too_long", `Keep a message under ${CHAT_MAX_PROMPT.toLocaleString()} characters.`, 400, "text");
  if (body.model !== undefined && body.model !== null && !CHAT_MODEL.test(String(body.model))) throw new CultureError("invalid_model", "Pick a model from the list.", 400, "model");
  const model = body.model ? String(body.model) : null;
  if (activeChat) throw new CultureError("chat_busy", "Claude is still answering. Stop it first.", 409);

  const controller = new AbortController();
  activeChat = { controller, threadId: null };
  try {
    let thread = null;
    if (body.threadId) {
      thread = await store.getChatThread({ ...scope, id: String(body.threadId) });
      if (!thread) throw new CultureError("chat_not_found", "Chat not found.", 404);
    } else {
      thread = await store.createChatThread({ ...scope, title: text, model });
    }
    activeChat.threadId = thread.id;
    const userMessage = await store.addChatMessage({ ...scope, threadId: thread.id, role: "user", text });

    res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
    const send = (event) => {
      if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(event)}\n`);
    };
    // Closing the window (or the page's Stop) ends the turn and the Claude Code process with it.
    res.on("close", () => {
      if (!res.writableFinished) controller.abort();
    });
    send({ type: "thread", thread });
    send({ type: "user", message: userMessage });
    // A desk tool (an import, a packaging run) can keep the stream quiet for minutes;
    // a line every 15 s keeps the window's fetch from treating it as stalled. The page ignores it.
    const heartbeat = setInterval(() => send({ type: "ping" }), 15_000);
    heartbeat.unref?.();

    try {
      let final = null;
      for await (const event of runChatTurn({ prompt: text, sessionId: thread.sessionId, model: model || thread.model, settings: ctx.settings, tenantId: ctx.tenantId, signal: controller.signal })) {
        if (event.type === "done") {
          final = event;
          break;
        }
        if (event.type === "session") thread = await store.setChatThreadSession({ ...scope, id: thread.id, sessionId: event.sessionId, model });
        send(event);
      }
      thread = await store.setChatThreadSession({ ...scope, id: thread.id, sessionId: final.resumeLost ? null : final.sessionId || thread.sessionId, model });
      const message = await store.addChatMessage({
        ...scope,
        threadId: thread.id,
        role: "assistant",
        text: final.text,
        status: final.ok ? "done" : final.stopped ? "stopped" : "error",
        error: final.error || null,
        tools: final.tools,
        model: final.model || null,
        costUsd: final.costUsd,
        durationMs: final.durationMs
      });
      // deskChanged: a desk tool made or changed graphics, so the page refreshes Review.
      send({ type: "done", message, thread, deskChanged: Boolean(final.deskChanged) });
    } catch (error) {
      console.error("[culture] chat turn failed:", error);
      send({ type: "error", error: "The chat stopped unexpectedly. The server log has the details." });
    } finally {
      clearInterval(heartbeat);
    }
    res.end();
  } finally {
    activeChat = null;
  }
}

// GET /api/assets/:id/render?slide=1&width=1080&size=story&download=1 · one
// slide as PNG. Graphics are never stored: they render from the asset's copy
// and the desk's current brand, so a brand change shows on every graphic at
// once. `size` is feed (the default), story or reel (lib/sizes.js); a finished
// graphic is served as made, whatever size is asked for.
async function renderPng(res, url, id) {
  const found = await store.getAssetForTeam({ teamId: LOCAL_TEAM, id });
  if (!found) throw new CultureError("asset_not_found", "Asset not found.", 404);
  const ctx = await deskFor(found.tenantId, { allowDisabled: true });
  const asset = await store.getAsset({ teamId: LOCAL_TEAM, tenantId: ctx.tenantId, id });
  if (isFinished(asset)) return finishedStill(res, url, asset);
  const size = sizeFor(url.searchParams.get("size")).key; // a bad size is a 400 before anything is fetched or drawn
  const item = (await store.getItem({ teamId: LOCAL_TEAM, tenantId: ctx.tenantId, id: asset.itemId })) || {};
  await ensureAssetPhotos(asset, photoDeps(ctx.settings));
  const rendered = renderAsset(asset, { settings: ctx.settings, item, size });
  const index = Math.min(Math.max(Number.parseInt(url.searchParams.get("slide") || "1", 10) || 1, 1), rendered.slides.length) - 1;
  const width = Math.min(Math.max(Number.parseInt(url.searchParams.get("width") || String(rendered.width), 10) || rendered.width, 200), rendered.width);
  const png = slidePng(asset, ctx.settings, rendered, index, width);
  const headers = { "content-type": "image/png", "cache-control": "private, max-age=60", "x-content-type-options": "nosniff", "x-slide-count": String(rendered.slides.length), "x-graphic-size": `${rendered.size} ${rendered.width}x${rendered.height}` };
  if (url.searchParams.get("download") === "1") {
    const suffix = `${sizeSuffix(rendered.size)}${rendered.slides.length > 1 ? `-${index + 1}` : ""}`;
    headers["content-disposition"] = `attachment; filename="${slug(asset.payload?.franchise_name || asset.franchise)}-${slug(asset.assetType)}${suffix}.png"`;
  }
  res.writeHead(200, headers);
  res.end(png);
}

// A finished graphic's frame as a still, through the render route: an image
// frame as stored, a video frame as its poster (404 without one). The width
// asks for a smaller copy, drawn from the stored file.
function finishedStill(res, url, asset) {
  const frames = finishedFrames(asset);
  const index = Math.min(Math.max(Number.parseInt(url.searchParams.get("slide") || "1", 10) || 1, 1), Math.max(frames.length, 1)) - 1;
  const frame = frames[index];
  const name = frame?.kind === "image" ? frame.file : frame?.poster;
  const file = name ? finishedFilePath(asset, name) : null;
  if (!file) throw new CultureError("finished_no_still", "This frame is a video with no cover image.", 404);
  let buffer = readFileSync(file.path);
  let type = file.type;
  const want = Number.parseInt(url.searchParams.get("width") || "0", 10) || 0;
  if (want >= 200 && file.width && want < file.width) {
    const href = `data:${file.type};base64,${buffer.toString("base64")}`;
    buffer = svgToPng(`<svg xmlns="http://www.w3.org/2000/svg" width="${file.width}" height="${file.height}"><image href="${href}" width="${file.width}" height="${file.height}"/></svg>`, { width: want, families: ["Manrope"] });
    type = "image/png";
  }
  const headers = { "content-type": type, "cache-control": "private, max-age=60", "x-content-type-options": "nosniff", "x-slide-count": String(frames.length) };
  if (url.searchParams.get("download") === "1") headers["content-disposition"] = `attachment; filename="${name}"`;
  res.writeHead(200, headers);
  res.end(buffer);
}

// GET /api/assets/:id/file/:name · one stored file of a finished graphic, by
// its stored name only. Answers byte ranges, which the Mac window's video
// player asks for before it plays.
async function finishedFile(req, res, url, id, name) {
  const found = await store.getAssetForTeam({ teamId: LOCAL_TEAM, id });
  if (!found || !isFinished(found)) throw new CultureError("asset_not_found", "Asset not found.", 404);
  const file = finishedFilePath(found, name);
  if (!file) throw new CultureError("finished_missing", "No such file on this graphic.", 404);
  let size;
  try {
    size = statSync(file.path).size;
  } catch {
    throw new CultureError("finished_missing", "This graphic's files are missing.", 404);
  }
  const headers = { "content-type": file.type, "accept-ranges": "bytes", "cache-control": "private, max-age=300", "x-content-type-options": "nosniff" };
  if (url.searchParams.get("download") === "1") headers["content-disposition"] = `attachment; filename="${file.name}"`;
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ""));
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : Math.max(size - Number(range[2]), 0);
    let end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start >= size || start > end) {
      res.writeHead(416, { "content-range": `bytes */${size}` });
      return res.end();
    }
    res.writeHead(206, { ...headers, "content-range": `bytes ${start}-${end}/${size}`, "content-length": String(end - start + 1) });
    if (req.method === "HEAD") return res.end();
    return createReadStream(file.path, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, "content-length": String(size) });
  if (req.method === "HEAD") return res.end();
  return createReadStream(file.path).pipe(res);
}

// GET /api/assets/:id/download?size=story · the graphic as a file to save now:
// a PNG, or for a carousel a ZIP of every slide plus captions, in the size
// asked for (feed when none is). Unlike /api/export it needs no approval and
// marks nothing exported, so the graphic stays editable.
async function downloadAsset(res, url, id) {
  const found = await store.getAssetForTeam({ teamId: LOCAL_TEAM, id });
  if (!found) throw new CultureError("asset_not_found", "Asset not found.", 404);
  const ctx = await deskFor(found.tenantId, { allowDisabled: true });
  const asset = await store.getAsset({ teamId: LOCAL_TEAM, tenantId: ctx.tenantId, id });
  const size = sizeFor(url.searchParams.get("size")).key;
  const item = (await store.getItem({ teamId: LOCAL_TEAM, tenantId: ctx.tenantId, id: asset.itemId })) || {};
  await ensureAssetPhotos(asset, { ...mediaDeps, ...photoDeps(ctx.settings) });
  const file = draftDownload(asset, { settings: ctx.settings, item, size, pngFor: (rendered, k) => slidePng(asset, ctx.settings, rendered, k, rendered.width) });
  keepExport(ctx.tenant.slug, `${file.name.replace(/\.[^.]+$/, "")} ${id.slice(-6)}`, file.contents);
  res.writeHead(200, {
    "content-type": file.type,
    "content-length": String(file.buffer.length),
    "content-disposition": `attachment; filename="${file.name}"`,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "x-slide-count": String(file.slides)
  });
  res.end(file.buffer);
}

// POST /api/assets/:id/photo/auto · find, rank and set the best licensed photo,
// then render the graphic so its download is ready. Streams NDJSON, one event
// a line: {type:"progress", stage, label, pct} ... then {type:"done", ...} or
// {type:"error", error, code}. Checks that can fail fast answer as plain JSON
// before the stream starts; after that every failure is an error event.
async function autoPhoto(res, tenantId, id) {
  const ctx = await deskFor(tenantId, { allowDisabled: true });
  const scope = { teamId: ctx.teamId, tenantId: ctx.tenantId };
  const asset = await store.getAsset({ ...scope, id });
  if (!asset) throw new CultureError("asset_not_found", "Asset not found.", 404);
  if (asset.status === "exported") throw new CultureError("asset_exported", "This graphic was already exported, so its photo stays as it is.", 409);
  if (!supportsPhoto(asset, ctx.settings)) throw new CultureError("photo_not_supported", "This template has no photo slot.", 409);
  const item = (await store.getItem({ ...scope, id: asset.itemId })) || {};
  const pack = packFor(ctx.settings);

  res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  const send = (event) => {
    if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(event)}\n`);
  };
  try {
    const box = photoBox(pack);
    const onProgress = (p) => send({ type: "progress", ...p });
    let result;
    let updated;
    if (supportsFramePhotos(asset, ctx.settings)) {
      // Every frame gets its own photo: one search for the story, a different pick per frame.
      result = await autoPickFramePhotos({ asset, item, frames: photoFramesFor(asset, ctx.settings, item), ...box }, { providers: ctx.settings.photoSources, ...mediaDeps, onProgress });
      send({ type: "progress", stage: "save", label: `Putting photos on ${result.picked} of ${result.frames} frames`, pct: 88 });
      updated = await store.setAssetFramePhotos({ ...scope, id, photo: result.photo, slidePhotos: result.slidePhotos, rightsNotes: rightsNotesFor(item, asset.payload, result.photo, result.slidePhotos) });
    } else {
      result = await autoPickPhoto({ asset, item, ...box }, { providers: ctx.settings.photoSources, ...mediaDeps, onProgress });
      send({ type: "progress", stage: "save", label: "Putting the photo on the graphic", pct: 88 });
      updated = await store.setAssetPhoto({ ...scope, id, photo: result.photo, rightsNotes: rightsNotesFor(item, asset.payload, result.photo) });
    }
    if (!updated) throw new CultureError("asset_exported", "This graphic was exported meanwhile, so its photo stays as it is.", 409);
    const rendered = renderAsset(updated, { settings: ctx.settings, item });
    const total = rendered.slides.length;
    for (let k = 0; k < total; k += 1) {
      send({ type: "progress", stage: "render", label: total > 1 ? `Rendering slide ${k + 1} of ${total}` : "Rendering the graphic", pct: Math.round(90 + (9 * k) / total) });
      await nextTick(); // rendering is synchronous: let the event above go out first
      slidePng(updated, ctx.settings, rendered, k, rendered.width);
    }
    slidePng(updated, ctx.settings, rendered, 0, PREVIEW_WIDTH);
    send({
      type: "done",
      pct: 100,
      asset: withPhotoFlag([updated], ctx.settings)[0],
      pick: result.pick,
      ...(result.frames ? { frames: result.frames, framesWithPhotos: result.picked, picks: result.picks } : {}),
      considered: result.considered,
      queries: result.queries,
      reopened: asset.status === "approved" && updated.status === "needs_review",
      slides: total,
      download: `/api/assets/${encodeURIComponent(id)}/download`
    });
  } catch (error) {
    send({ type: "error", ...errorBody(error)[1] });
  }
  res.end();
}

// ---------------------------------------------------------------------------
// Static files
// ---------------------------------------------------------------------------

const FONT_DIR = path.join(APP_ROOT, "assets", "fonts", "manrope");
const STATIC = {
  "/app.js": [path.join(DIST, "app.js"), "text/javascript; charset=utf-8"],
  "/app.css": [path.join(DIST, "app.css"), "text/css; charset=utf-8"]
};

async function serveStatic(req, res, url) {
  if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error: "Method not allowed." });
  if (url.pathname === "/healthz") {
    res.writeHead(200, { "content-type": "text/plain", "cache-control": "no-store" });
    return res.end("culture-engine");
  }
  if (url.pathname === "/" || url.pathname === "/index.html") {
    const page = await readFile(path.join(APP_ROOT, "ui", "index.html"), "utf8");
    // The portable copy has no Claude chat: ui/portable.js reads this mark and hides it.
    const html = isPortable() ? page.replace("<html ", "<html data-portable ") : page;
    res.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-frame-options": "DENY",
      "content-security-policy": `default-src 'self'; img-src 'self' data: https://images.unsplash.com ${SOURCE_IMAGE_HOSTS.join(" ")}; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'`,
      "set-cookie": `${cookieName(PORT)}=${SESSION}; HttpOnly; SameSite=Strict; Path=/`
    });
    return res.end(html);
  }
  const file = STATIC[url.pathname];
  if (file) {
    res.writeHead(200, { "content-type": file[1], "cache-control": "no-store" });
    return res.end(await readFile(file[0]));
  }
  const font = /^\/fonts\/(Manrope_[0-9]{3}[A-Za-z]+\.ttf)$/.exec(url.pathname);
  if (font) {
    res.writeHead(200, { "content-type": "font/ttf", "cache-control": "max-age=86400" });
    return res.end(await readFile(path.join(FONT_DIR, font[1])));
  }
  return json(res, 404, { error: "Not found." });
}

export function handler(req, res) {
  const refusal = refuse(req);
  // Named, so the browser extension can tell this app from another local app with the same guard.
  if (refusal) return json(res, refusal[0], { error: refusal[1], code: "refused", app: "culture-engine" });
  const url = new URL(req.url || "/", `http://${req.headers.host}`);
  const isApi = url.pathname === "/api" || url.pathname.startsWith("/api/");
  (isApi ? api(req, res, url) : serveStatic(req, res, url)).catch((error) => {
    if (res.headersSent) return res.destroy();
    errorResponse(res, error);
  });
}

// ---------------------------------------------------------------------------
// Scheduled pulls (only while the app is open)
// ---------------------------------------------------------------------------

async function autoPull() {
  for (const desk of await deskList()) {
    if (!desk.enabled) continue;
    try {
      const ctx = await deskFor(desk.id);
      const scope = { teamId: ctx.teamId, tenantId: ctx.tenantId };
      if (await store.activeRun(scope)) continue;
      const run = await runPull({ ...scope, settings: ctx.settings, trigger: "scheduled" });
      console.log(`[culture] scheduled pull for ${desk.id}: ${run.status}, ${run.itemsCreated} new, ${run.packagesGenerated} packaged`);
    } catch (error) {
      console.error(`[culture] scheduled pull for ${desk.id} failed:`, error?.message || error);
    }
  }
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

async function main() {
  const db = await openCultureDb();
  if (!isPortable() && uiIsStale()) {
    console.log("[culture] building the interface…");
    await buildUi();
  }
  const server = http.createServer(handler);
  server.on("error", (error) => {
    console.error(error.code === "EADDRINUSE" ? `Port ${PORT} is in use. Quit the other copy, or set CULTURE_PORT.` : error);
    process.exit(1);
  });

  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    stopActiveChat();
    stopAllJobs();
    server.close();
    // Only our own file: another copy may have written it since.
    try {
      if (JSON.parse(readFileSync(MCP_FILE(), "utf8")).token === MCP_TOKEN) unlinkSync(MCP_FILE());
    } catch {
      // already gone
    }
    await closeCultureDb(db).catch(() => {});
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
  // The Mac app keeps a pipe on our stdin: if it dies without signalling us,
  // the pipe closes and the server goes with it instead of lingering.
  if (process.env.CULTURE_EXIT_ON_STDIN_CLOSE === "1") {
    process.stdin.on("end", shutdown);
    process.stdin.on("close", shutdown);
    process.stdin.resume();
  }

  const hours = Number(process.env.CULTURE_AUTO_PULL_HOURS || 0);
  if (hours > 0) setInterval(() => autoPull().catch(() => {}), hours * 3_600_000).unref();

  server.listen(PORT, HOST, () => {
    // Where the MCP server finds this copy: its port and this launch's token, readable by this user only.
    try {
      writeFileSync(MCP_FILE(), `${JSON.stringify({ port: PORT, token: MCP_TOKEN, pid: process.pid, startedAt: new Date().toISOString() })}\n`, { mode: 0o600 });
      chmodSync(MCP_FILE(), 0o600);
    } catch (error) {
      console.error(`[culture] could not write ${MCP_FILE()} (the MCP server will not connect): ${error.message}`);
    }
    console.log(`Culture Engine ready on http://${HOST}:${PORT}  (data: ${dataDir()}, AI: ${aiLabel()}${hours > 0 ? `, pulls every ${hours}h` : ""})`);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(APP_ROOT, "server", "server.mjs")) {
  main().catch((error) => {
    console.error("[culture] failed to start:", error);
    process.exit(1);
  });
}
