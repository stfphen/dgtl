// The MCP server: it finds the running app through <data dir>/mcp.json,
// speaks to it with the per-launch bearer token, and answers MCP over stdio.
// A stand-in app on a free port plays the API, so no database is needed.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import test, { after, before } from "node:test";
import { fileURLToPath } from "node:url";
import { connection, dataDir } from "../mcp/client.mjs";
import { callTool } from "../mcp/server.mjs";
import { TOOLS } from "../mcp/tools.mjs";

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TOKEN = "k".repeat(64);
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const dir = mkdtempSync(path.join(os.tmpdir(), "culture-mcp-"));
const seen = [];
let server;
const exportBodies = []; // what culture_export sent the stand-in app

const DESKS = [
  { id: "dgtl-group", name: "DGTL Group", enabled: true, imported: false },
  { id: "oction-agency", name: "Oction Agency", enabled: false, imported: false },
  { id: "oction-labs", name: "Oction Labs", enabled: false, imported: false }
];

before(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      const url = new URL(req.url, "http://x");
      seen.push({ method: req.method, path: url.pathname, query: url.searchParams, headers: req.headers, raw });
      const send = (status, body) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { error: "The app restarted. Reload the window (⌘R).", code: "refused" });
      if (url.pathname === "/api/desks") return send(200, { desks: DESKS, database: true, aiMode: "heuristic" });
      if (url.pathname === "/api" && req.method === "GET") return send(200, { tenant: { id: url.searchParams.get("tenantId") }, settings: { enabled: false }, overview: {}, runs: [] });
      if (url.pathname === "/api/fonts/refresh") {
        if (req.headers["content-type"] !== "application/json" || raw !== "{}") return send(415, { error: "Send JSON." });
        return send(200, { fonts: [] });
      }
      if (url.pathname === "/api/media/providers") {
        return send(200, { providers: [
          { key: "openverse", name: "Openverse", kind: "stock", ready: true, auto: true, note: "Free, no key." },
          { key: "pexels", name: "Pexels", kind: "stock", ready: false, auto: true, note: "Add a key.", link: { href: "https://www.pexels.com", label: "Photos provided by Pexels" } },
          { key: "met", name: "The Met", kind: "archive", ready: true, auto: false, note: "CC0." }
        ] });
      }
      if (url.pathname === "/api/media/search") {
        if (url.searchParams.get("provider") === "pexels") return send(409, { error: "Pexels needs a key first (see the README).", code: "media_key_missing" });
        return send(200, { provider: url.searchParams.get("provider"), page: 1, totalPages: 4, results: [{ id: "436535", thumb: "https://images.metmuseum.org/x.jpg", title: "Wheat Field with Cypresses", creator: "Vincent van Gogh", licenseName: "CC0", width: null, height: null, source: "The Met", pageUrl: "https://www.metmuseum.org/art/collection/search/436535" }] });
      }
      const photoAsset = (photo) => ({ id: "cast_1", itemId: "item_1", status: "needs_review", assetType: "post", templateKey: "dgtl_signal", title: "A post", payload: photo ? { photo } : {}, rightsNotes: photo ? "Uses a public-domain image." : "Original typographic graphic." });
      if (url.pathname === "/api/assets/cast_1/photo/auto" && req.method === "POST") {
        res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8" });
        res.write(`${JSON.stringify({ type: "progress", stage: "search", label: "Searching Openverse", pct: 5 })}\n`);
        return res.end(`${JSON.stringify({ type: "done", pct: 100, asset: photoAsset({ provider: "openverse", id: "ov1", title: "Launch" }), pick: { provider: "openverse", id: "ov1", score: 0.8 }, considered: 12, queries: ["rocket launch"], reopened: false, slides: 1, download: "/api/assets/cast_1/download" })}\n`);
      }
      if (url.pathname === "/api/assets/cast_2/photo/auto" && req.method === "POST") {
        res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8" });
        return res.end(`${JSON.stringify({ type: "error", error: "None of this desk's Auto photo sources is ready.", code: "no_photo_source" })}\n`);
      }
      if (url.pathname === "/api/assets/cast_1/photo") {
        if (req.method === "DELETE") return send(200, { asset: photoAsset(null) });
        const body = JSON.parse(raw || "{}");
        return send(200, { asset: photoAsset({ provider: body.provider, id: body.photoId, title: "Wheat Field with Cypresses" }) });
      }
      if (url.pathname === "/api/finished" && req.method === "POST") {
        const body = JSON.parse(raw || "{}");
        const assets = (body.graphics || []).map((g, k) => ({ id: `cast_f${k}`, itemId: "citm_f", status: "needs_review", assetType: g.files.length > 1 ? "carousel" : "post", templateKey: "finished", title: g.title, payload: { finished: { format: g.format, size: "1080x1350", files: g.files.map((f) => ({ name: path.basename(f) })), frames: g.files.map((f) => ({ file: path.basename(f) })) } } }));
        return send(201, { item: { id: "citm_f", title: body.title, status: "draft_ready", source_name: body.source_name }, assets });
      }
      if (url.pathname === "/api/items" && req.method === "POST") {
        const body = JSON.parse(raw || "{}");
        const video = { platform: "tiktok", kind: "video", creator: "NASA", handle: "@nasa", duration: 28, stats: { views: 1846894 }, useCover: body.use_cover === true };
        const photo = body.use_cover ? { provider: "video", id: "tiktok-1", title: "The Moon understood the assignment" } : undefined;
        const assets = (body.asset_types || ["post", "quote_card"]).map((type, k) => ({ id: `cast_v${k}`, itemId: "citm_v", status: "needs_review", assetType: type, templateKey: `dgtl_${type}`, title: type, payload: type === "post" && photo ? { photo } : {}, rightsNotes: "notes" }));
        return send(201, { item: { id: "citm_v", title: "The Moon understood the assignment", source_name: "NASA on TikTok", original_url: body.url, status: "draft_ready", video }, duplicate: false, recommendation: "generate", notes: ["A note about the read."], packaged: { franchise: "The Signal", assets } });
      }
      if (url.pathname.endsWith("/render")) {
        const size = url.searchParams.get("size");
        if (size && !["feed", "story", "reel"].includes(size)) return send(400, { error: `Sizes are feed, story, reel. "${size}" is not one of them.`, code: "invalid_size" });
        res.writeHead(200, { "content-type": "image/png", "x-slide-count": "6", ...(size ? { "x-graphic-size": `${size} 1080x1920` } : {}) });
        return res.end(PNG);
      }
      if (url.pathname === "/api/export" && req.method === "POST") {
        const body = JSON.parse(raw || "{}");
        exportBodies.push(body);
        res.writeHead(200, { "content-type": "application/zip", "content-disposition": 'attachment; filename="culture-dgtl-group-2026-12-14.zip"', "x-export-count": "2", "x-export-sizes": (body.sizes || ["feed"]).join(",") });
        return res.end(Buffer.from("PK"));
      }
      return send(404, { error: "No such endpoint.", code: "not_found" });
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  writeFileSync(path.join(dir, "mcp.json"), JSON.stringify({ port: server.address().port, token: TOKEN }));
  process.env.CULTURE_DATA_DIR = dir;
});

after(() => {
  server?.close();
  rmSync(dir, { recursive: true, force: true });
});

const run = async (name, args) => {
  const result = await callTool(name, args);
  return { ...result, text: result.content[0].text, data: result.isError ? null : JSON.parse(result.content[0].text) };
};

test("the copy to drive comes from CULTURE_DATA_DIR: unset is the Mac app, relative is the dev copy", () => {
  assert.equal(dataDir({}), path.join(os.homedir(), ".culture-engine"));
  assert.equal(dataDir({ CULTURE_DATA_DIR: ".culture-engine" }), path.join(APP_ROOT, ".culture-engine"));
  assert.equal(dataDir({ CULTURE_DATA_DIR: "~/x" }), path.join(os.homedir(), "x"));
  assert.throws(() => connection({ CULTURE_DATA_DIR: path.join(dir, "nope") }), /not running/);
  const bad = mkdtempSync(path.join(os.tmpdir(), "culture-mcp-bad-"));
  writeFileSync(path.join(bad, "mcp.json"), JSON.stringify({ port: 80, token: "short" }));
  assert.throws(() => connection({ CULTURE_DATA_DIR: bad }), /not a Culture Engine connection file/);
  rmSync(bad, { recursive: true, force: true });
});

test("every call carries the bearer token, and desks are found by id, name or a unique part of one", async () => {
  const status = await run("culture_status");
  assert.equal(status.data.desks.length, 3);
  assert.equal(seen.at(-1).headers.authorization, `Bearer ${TOKEN}`);
  assert.equal(seen.at(-1).headers.origin, undefined, "no Origin: the app's origin check stays meaningful");

  assert.equal((await run("culture_desk", { desk: "Oction Labs" })).data.desk.id, "oction-labs");
  assert.equal((await run("culture_desk", { desk: "agency" })).data.desk.id, "oction-agency");
  assert.equal((await run("culture_desk", {})).data.desk.id, "dgtl-group", "the one desk that is on");
  const ambiguous = await run("culture_desk", { desk: "oction" });
  assert.equal(ambiguous.isError, true);
  assert.match(ambiguous.text, /More than one desk matches "oction"/);
});

test("a write with no body still sends JSON, and graphics come back as images", async () => {
  assert.deepEqual((await run("culture_refresh_fonts")).data, { fonts: [] });
  const view = await callTool("culture_view_graphic", { id: "cast_1", slide: 2 });
  assert.equal(view.isError, undefined);
  assert.deepEqual(JSON.parse(view.content[0].text), { id: "cast_1", slide: 2, of: 6, width: 540 });
  assert.deepEqual(view.content[1], { type: "image", mimeType: "image/png", data: PNG.toString("base64") });
});

test("a graphic can be seen and exported in story and reel sizes; with none asked for it is the feed size", async () => {
  const story = await callTool("culture_view_graphic", { id: "cast_1", size: "story", save_dir: path.join(dir, "views") });
  const seen = JSON.parse(story.content[0].text);
  assert.deepEqual({ size: seen.size, pixels: seen.pixels, of: seen.of }, { size: "story", pixels: "1080x1920", of: 6 });
  assert.equal(path.basename(seen.saved), "culture-cast_1-story-1.png", "a saved story does not overwrite the feed copy");
  const bad = await callTool("culture_view_graphic", { id: "cast_1", size: "banner" });
  assert.equal(bad.isError, true);
  assert.match(bad.content[0].text, /Sizes are feed, story, reel/, "the app's refusal comes back in words the model can act on");

  const out = path.join(dir, "exports");
  const plain = (await run("culture_export", { desk: "dgtl-group", out_dir: out })).data;
  assert.deepEqual(plain.sizes, ["feed"]);
  assert.equal(exportBodies.at(-1).sizes, undefined, "no sizes asked for, none sent: the app's default stands");
  const sized = (await run("culture_export", { desk: "dgtl-group", sizes: ["feed", "reel"], out_dir: out })).data;
  assert.deepEqual(sized.sizes, ["feed", "reel"]);
  assert.deepEqual(exportBodies.at(-1).sizes, ["feed", "reel"]);
  assert.equal(sized.exported, 2);
  assert.match(path.basename(sized.file), /^culture-dgtl-group-2026-12-14-2\.zip$/, "a second export the same day does not overwrite the first");
});

test("photo tools: list a desk's sources, search one, set or take off a photo, and let the app pick", async () => {
  const sources = (await run("culture_photo_sources", {})).data;
  assert.deepEqual(sources.sources.map((s) => [s.key, s.kind, s.ready, s.auto]), [["openverse", "stock", true, true], ["pexels", "stock", false, true], ["met", "archive", true, false]]);
  assert.equal(seen.at(-1).query.get("tenantId"), "dgtl-group");

  const found = (await run("culture_find_photos", { source: "met", query: "cypresses", page: 2 })).data;
  assert.deepEqual(found.photos[0], { id: "436535", title: "Wheat Field with Cypresses", creator: "Vincent van Gogh", licence: "CC0", source: "The Met", page: "https://www.metmuseum.org/art/collection/search/436535" });
  assert.equal(found.pages, 4);
  assert.equal(seen.at(-1).query.get("page"), "2");
  const noKey = await run("culture_find_photos", { source: "pexels", query: "crowd" });
  assert.equal(noKey.isError, true);
  assert.match(noKey.text, /needs a key/);

  const set = (await run("culture_set_photo", { id: "cast_1", source: "met", photo_id: "436535" })).data;
  assert.equal(set.graphic.photo, "met: Wheat Field with Cypresses");
  assert.deepEqual(JSON.parse(seen.at(-1).raw), { provider: "met", photoId: "436535" });
  assert.equal((await run("culture_set_photo", { id: "cast_1", remove: true })).data.graphic.photo, undefined);
  assert.equal(seen.at(-1).method, "DELETE");
  const half = await run("culture_set_photo", { id: "cast_1", source: "met" });
  assert.equal(half.isError, true);
  assert.match(half.text, /photo_id/);

  const auto = (await run("culture_auto_photo", { id: "cast_1" })).data;
  assert.equal(auto.graphic.photo, "openverse: Launch");
  assert.deepEqual(auto.queries, ["rocket launch"]);
  assert.equal(auto.considered, 12);
  assert.ok(!("download" in auto) && !("type" in auto), "only what a model needs");
  const none = await run("culture_auto_photo", { id: "cast_2" });
  assert.equal(none.isError, true);
  assert.match(none.text, /Auto photo sources/);
});

test("a video link goes in with the formats asked for and, only when asked, its cover frame", async () => {
  const tool = TOOLS.find((t) => t.name === "culture_import_link");
  assert.deepEqual(Object.keys(tool.inputSchema.properties).sort(), ["desk", "formats", "package", "source_name", "text", "title", "url", "use_cover"]);
  assert.match(tool.description, /never the video file/);

  const plain = await run("culture_import_link", { desk: "dgtl-group", url: "https://www.tiktok.com/@nasa/video/1" });
  const sent = JSON.parse(seen.at(-1).raw);
  assert.equal(sent.use_cover, undefined, "the cover is never asked for by default");
  assert.equal(sent.asset_types, undefined, "no formats named: all of the desk's");
  assert.equal(plain.data.item.video, "tiktok, 28s, NASA (@nasa), 1846894 views");
  assert.deepEqual(plain.data.notes, ["A note about the read."]);

  const covered = await run("culture_import_link", { desk: "dgtl-group", url: "https://www.tiktok.com/@nasa/video/1", formats: ["post", "stat_card"], use_cover: true });
  assert.deepEqual([JSON.parse(seen.at(-1).raw).asset_types, JSON.parse(seen.at(-1).raw).use_cover], [["post", "stat_card"], true]);
  assert.deepEqual(covered.data.graphics.map((g) => g.type), ["post", "stat_card"]);
  assert.equal(covered.data.graphics[0].photo, "video: The Moon understood the assignment");
  assert.match(covered.data.item.video, /cover frame in use$/);
});

test("finished graphics go in by full path, or from a manifest whose relative paths are read from its own folder", async () => {
  const folder = path.join(dir, "promo");
  mkdirSync(path.join(folder, "posts"), { recursive: true });
  writeFileSync(path.join(folder, "manifest.json"), JSON.stringify({ title: "Paint Up promo", graphics: [{ title: "Slides", format: "carousel", files: ["posts/a-01.png", "posts/a-02.png"] }] }));
  const result = await run("culture_import_finished", { desk: "dgtl-group", manifest: path.join(folder, "manifest.json"), source_name: "DGTL" });
  assert.equal(result.isError, undefined, result.text);
  const sent = JSON.parse(seen.at(-1).raw);
  assert.equal(seen.at(-1).path, "/api/finished");
  assert.equal(seen.at(-1).query.get("tenantId"), "dgtl-group");
  assert.deepEqual(sent.graphics[0].files, [path.join(folder, "posts/a-01.png"), path.join(folder, "posts/a-02.png")]);
  assert.equal(sent.title, "Paint Up promo");
  assert.equal(sent.source_name, "DGTL", "an argument wins over the manifest");
  assert.equal(result.data.imported, 1);
  assert.equal(result.data.graphics[0].slides, 2);
  assert.deepEqual(result.data.graphics[0].finished.files, ["a-01.png", "a-02.png"]);

  const relative = await run("culture_import_finished", { desk: "dgtl-group", graphics: [{ files: ["posts/a-01.png"] }] });
  assert.equal(relative.isError, true);
  assert.match(relative.text, /full paths/);
  assert.match((await run("culture_import_finished", { desk: "dgtl-group", manifest: path.join(folder, "nope.json") })).text, /No manifest/);
});

test("failures come back in-band and say what to do", async () => {
  writeFileSync(path.join(dir, "mcp.json"), JSON.stringify({ port: server.address().port, token: "z".repeat(64) }));
  const stale = await run("culture_status");
  assert.equal(stale.isError, true);
  assert.match(stale.text, /restarted/);

  const closed = http.createServer();
  await new Promise((resolve) => closed.listen(0, "127.0.0.1", resolve));
  const port = closed.address().port;
  await new Promise((resolve) => closed.close(resolve));
  writeFileSync(path.join(dir, "mcp.json"), JSON.stringify({ port, token: TOKEN }));
  assert.match((await run("culture_status")).text, /has quit/);

  writeFileSync(path.join(dir, "mcp.json"), JSON.stringify({ port: server.address().port, token: TOKEN }));
  assert.match((await run("culture_nope")).text, /Unknown tool/);
});

test("the tool list is well formed: unique culture_ names, object schemas, a description each", () => {
  assert.equal(new Set(TOOLS.map((t) => t.name)).size, TOOLS.length);
  for (const tool of TOOLS) {
    assert.match(tool.name, /^culture_[a-z_]+$/);
    assert.equal(tool.inputSchema.type, "object", tool.name);
    assert.ok(tool.description.length > 30, tool.name);
  }
});

test("over stdio it answers initialize and tools/list, ignores notifications, and keeps stdout to frames", async () => {
  const child = spawn(process.execPath, [path.join(APP_ROOT, "mcp", "server.mjs")], { env: { ...process.env, CULTURE_DATA_DIR: dir }, stdio: ["pipe", "pipe", "pipe"] });
  const lines = [];
  const rl = readline.createInterface({ input: child.stdout });
  rl.on("line", (line) => lines.push(JSON.parse(line)));
  const write = (msg) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...msg })}\n`);
  write({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } } });
  write({ method: "notifications/initialized" });
  write({ id: 2, method: "tools/list" });
  write({ id: 3, method: "nope/nope" });
  write({ id: 4, method: "tools/call", params: { name: "culture_status", arguments: {} } });
  const deadline = Date.now() + 10_000;
  while (lines.length < 4 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 25));
  child.stdin.end();
  await new Promise((resolve) => child.on("exit", resolve));
  const byId = new Map(lines.map((m) => [m.id, m]));
  assert.equal(lines.length, 4, "four replies: the notification gets none");
  assert.equal(byId.get(1).result.serverInfo.name, "culture-engine");
  assert.equal(byId.get(1).result.protocolVersion, "2025-06-18");
  assert.equal(byId.get(2).result.tools.length, TOOLS.length);
  assert.equal(byId.get(3).error.code, -32601);
  assert.equal(JSON.parse(byId.get(4).result.content[0].text).desks.length, 3);
});
