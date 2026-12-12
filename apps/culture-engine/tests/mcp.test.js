// The MCP server: it finds the running app through <data dir>/mcp.json,
// speaks to it with the per-launch bearer token, and answers MCP over stdio.
// A stand-in app on a free port plays the API, so no database is needed.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
      if (url.pathname.endsWith("/render")) {
        res.writeHead(200, { "content-type": "image/png", "x-slide-count": "6" });
        return res.end(PNG);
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
