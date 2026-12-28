// Universe mode: the one connection Slate opens. It must only ever reach
// 127.0.0.1, only for the calls it lists, and only behind Slate's own guard.

import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { scratchHome } from "./helpers.js";

const listen = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
const ROOT = scratchHome("universe");
const seen = [];
const studio = http.createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  seen.push({ method: req.method, url: req.url, body, headers: req.headers });
  if (req.url === "/healthz") return res.end('{"app":"dgtl-studio"}');
  if (req.url.startsWith("/podcast/")) {
    res.writeHead(206, { "content-type": "audio/mpeg", "content-range": "bytes 0-3/10", "accept-ranges": "bytes" });
    return res.end("abcd");
  }
  if (req.url.startsWith("/out/")) {
    res.writeHead(206, { "content-type": "video/mp4", "content-range": "bytes 0-3/10", "set-cookie": "no=1", "accept-ranges": "bytes" });
    return res.end("abcd");
  }
  if (req.url === "/api/jobs" && req.method === "POST") {
    res.writeHead(409, { "content-type": "application/json" });
    return res.end('{"error":"Pick an episode first."}');
  }
  res.writeHead(200, { "content-type": "application/json" });
  res.end('{"episodes":[]}');
});
const studioPort = await listen(studio);

const where = path.join(ROOT, "where.json");
const serverFile = path.join(ROOT, "universe", "studio", "server.mjs");
mkdirSync(path.dirname(serverFile), { recursive: true });
writeFileSync(serverFile, "");
const point = (value) => writeFileSync(where, JSON.stringify(value));
process.env.SLATE_STUDIO_FILE = where;
point({ server: serverFile, node: process.execPath, port: studioPort });

const probe = http.createServer();
const PORT = await listen(probe);
await new Promise((resolve) => probe.close(resolve));
process.env.SLATE_PORT = String(PORT);
const { handler, sessionCookieForTests } = await import("../server/server.mjs");
const { studioHome, studioStatus } = await import("../lib/universe.js");
const slate = http.createServer(handler);
await new Promise((resolve) => slate.listen(PORT, "127.0.0.1", resolve));
test.after(async () => {
  slate.closeAllConnections();
  studio.closeAllConnections();
  slate.close();
  studio.close();
  await rm(ROOT, { recursive: true, force: true });
});

const send = (target, { method = "GET", body, headers = {}, cookie = true } = {}) =>
  fetch(`http://127.0.0.1:${PORT}/api/universe${target}`, {
    method,
    headers: { ...(cookie ? { cookie: sessionCookieForTests() } : {}), origin: `http://127.0.0.1:${PORT}`, ...(body ? { "content-type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined
  });

test("it finds the studio, and passes a listed call and its answer through", async () => {
  assert.deepEqual(await studioStatus(), { installed: true, running: true });
  const res = await send("/episodes");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { episodes: [] });
  const refused = await send("/jobs", { method: "POST", body: { kind: "reel", episodes: [] } });
  assert.equal(refused.status, 409);
  assert.equal((await refused.json()).error, "Pick an episode first.");
  assert.equal(JSON.parse(seen.at(-1).body).kind, "reel");
});

test("a reel streams with its range, and the page's cookie never reaches the studio", async () => {
  const res = await send("/out/one/reel.mp4", { headers: { range: "bytes=0-3" } });
  assert.equal(res.status, 206);
  assert.equal(res.headers.get("content-range"), "bytes 0-3/10");
  assert.equal(res.headers.get("set-cookie"), null);
  assert.equal(await res.text(), "abcd");
  assert.equal(seen.at(-1).headers.range, "bytes=0-3");
  assert.equal(seen.at(-1).headers.cookie, undefined);
  assert.equal(seen.at(-1).url, "/out/one/reel.mp4");
});

test("the podcast's calls and its two sounds go through, and nothing else under podcast does", async () => {
  for (const [method, target, body] of [["GET", "/podcast"], ["POST", "/podcast", { title: "One" }], ["POST", "/podcast-refresh", {}], ["GET", "/podcast/one"], ["POST", "/podcast/one", { do: "mix" }], ["PATCH", "/podcast/one", { rev: "a" }], ["DELETE", "/podcast/one"]]) {
    const res = await send(target, { method, body });
    assert.equal(res.status, 200, `${method} ${target}`);
    assert.equal(seen.at(-1).method, method);
    assert.equal(seen.at(-1).url, `/api${target}`);
    if (body) assert.deepEqual(JSON.parse(seen.at(-1).body), body);
  }
  const sound = await send("/podcast/one/episode.mp3?v=abc", { headers: { range: "bytes=0-3" } });
  assert.equal(sound.status, 206);
  assert.equal(sound.headers.get("content-type"), "audio/mpeg");
  assert.equal(seen.at(-1).url, "/podcast/one/episode.mp3");
  assert.equal(seen.at(-1).headers.range, "bytes=0-3");
  const before = seen.length;
  for (const [method, target] of [["PUT", "/podcast/one"], ["POST", "/podcast/one/publish"], ["GET", "/podcast/one/takes.json"], ["GET", "/podcast/one/voice/episode.mp3"], ["GET", "/podcast/..%2fjobs"], ["GET", "/podcast/One"], ["DELETE", "/podcast"], ["POST", "/podcast/one/episode.mp3"]]) {
    const res = await send(target, { method, ...(method === "GET" ? {} : { body: { a: 1 } }) });
    assert.equal(res.status, 404, `${method} ${target}`);
  }
  assert.equal(seen.length, before);
});

test("anything not listed is refused before it leaves Slate", async () => {
  const before = seen.length;
  for (const [method, target] of [["GET", "/share/one"], ["POST", "/clear"], ["POST", "/bring"], ["PUT", "/voices/one"], ["PUT", "/episode/one"], ["GET", "/out/..%2f..%2fsecret.mp4"], ["GET", "/out/.hidden/a.mp4"], ["GET", "/out/one/notes.json"], ["GET", "/episode/..%2fstate"]]) {
    const res = await send(target, { method, ...(method === "GET" ? {} : { body: { a: 1 } }) });
    assert.equal(res.status, 404, `${method} ${target}`);
  }
  assert.equal(seen.length, before);
});

test("it sits behind Slate's own guard", async () => {
  const before = seen.length;
  assert.equal((await send("/episodes", { cookie: false })).status, 401);
  assert.equal((await send("/episodes", { headers: { origin: "https://example.com" } })).status, 403);
  assert.equal(seen.length, before);
});

test("a location file cannot point Slate at another program", () => {
  const good = { server: serverFile, node: process.execPath, port: studioPort };
  for (const bad of [{ ...good, server: "/usr/bin/true" }, { ...good, server: path.join(ROOT, "gone/universe/studio/server.mjs") }, { ...good, port: 80 }, { ...good, port: "8799" }, {}]) {
    point(bad);
    assert.equal(studioHome(), null);
  }
  point({ ...good, node: "/bin/sh" });
  assert.equal(studioHome().node, process.execPath);
  point(good);
});
