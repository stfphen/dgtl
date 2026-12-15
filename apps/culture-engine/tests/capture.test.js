// The browser extension's way in (lib/capture.js, extension/): its token opens
// the two capture routes and nothing else, a capture lands in the desk's feed
// like a pasted link, and a social post keeps the social rights treatment.

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { applySchema } from "../lib/db.js";
import { captureInput, captureToken, isCaptureRoute, pairingCode, resetCaptureTokenCache, rotateCaptureToken } from "../lib/capture.js";
import { fetchManual } from "../lib/sources.js";
import { cultureSettingsForTenant } from "../lib/settings.js";
import { __setCultureDbForTests } from "../lib/store.js";
import { dgtlGroupProfile } from "../profiles/dgtl-group.js";

process.env.CULTURE_AI = "mock";
const dir = mkdtempSync(path.join(os.tmpdir(), "culture-capture-"));
process.env.CULTURE_DATA_DIR = dir;
process.env.CULTURE_PORT = "18793";
const PORT = 18793;
const { refuse, handler } = await import("../server/server.mjs");

const db = new PGlite();
await applySchema(db);
__setCultureDbForTests(db);
after(() => {
  __setCultureDbForTests(null);
  rmSync(dir, { recursive: true, force: true });
});

// Every await before the first test(): the root's after() runs once the queue drains.
const server = http.createServer(handler);
await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));
after(() => server.close());

const SESSION = "s".repeat(48);
const MCP = "m".repeat(64);
const CAPTURE = "c".repeat(64);
const EXT = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
const req = (method, url, headers = {}) => ({ method, url, headers: { host: `127.0.0.1:${PORT}`, ...headers } });
const bearer = (value) => ({ authorization: `Bearer ${value}` });
const check = (r) => refuse(r, PORT, SESSION, MCP, CAPTURE)?.[0] ?? null;

test("the extension's token opens the two capture routes, from its own origin or none", () => {
  for (const headers of [{ ...bearer(CAPTURE), origin: EXT }, bearer(CAPTURE)]) {
    assert.equal(check(req("GET", "/api/capture/desks", headers)), null);
    assert.equal(check(req("POST", "/api/capture", headers)), null);
  }
  assert.ok(isCaptureRoute("GET", "/api/capture/desks?x=1"));
  assert.ok(!isCaptureRoute("POST", "/api/capture/desks"));
  assert.ok(!isCaptureRoute("GET", "/api/capture"));
});

test("and nothing else: no review, export, sources, desks, chat or the pairing code", () => {
  const routes = [
    ["GET", "/api/desks"],
    ["GET", "/api?tenantId=dgtl-group"],
    ["POST", "/api/items"],
    ["PATCH", "/api/assets/a1"],
    ["POST", "/api/export"],
    ["POST", "/api/sources"],
    ["POST", "/api/chat/messages"],
    ["GET", "/api/capture/pairing"],
    ["POST", "/api/capture/pairing"],
    ["GET", "/"]
  ];
  for (const [method, url] of routes) {
    assert.equal(check(req(method, url, { ...bearer(CAPTURE), origin: EXT })), 403, `${method} ${url} from the extension`);
    if (url.startsWith("/api")) assert.equal(check(req(method, url, bearer(CAPTURE))), 403, `${method} ${url} with the token alone`);
  }
});

test("the extension's origin needs the token, and the token needs the right origin", () => {
  assert.equal(check(req("POST", "/api/capture", { origin: EXT })), 401, "no token");
  assert.equal(check(req("POST", "/api/capture", { ...bearer("c".repeat(63)), origin: EXT })), 401, "a wrong token");
  assert.equal(check(req("POST", "/api/capture", { ...bearer(MCP), origin: EXT })), 401, "the MCP token is not the extension's");
  assert.equal(refuse(req("POST", "/api/capture", { ...bearer(""), origin: EXT }), PORT, SESSION, MCP, null)?.[0], 401, "never paired: nothing passes");
  assert.equal(check(req("POST", "/api/capture", { ...bearer(CAPTURE), origin: "https://evil.example" })), 403, "a website holding the token is still a website");
  assert.equal(check(req("POST", "/api/capture", { ...bearer(CAPTURE), origin: "chrome-extension://not-an-id" })), 403);
  assert.equal(check(req("POST", "/api/capture", { ...bearer(CAPTURE), origin: EXT, host: "evil.example:18793" })), 421, "the host check still applies");
});

test("the pairing code is the window's: the cookie shows it, the MCP token does not", () => {
  const cookie = { cookie: `ce_session_${PORT}=${SESSION}` };
  assert.equal(check(req("GET", "/api/capture/pairing", cookie)), null);
  assert.equal(check(req("POST", "/api/capture/pairing", cookie)), null);
  assert.equal(check(req("GET", "/api/capture/pairing", bearer(MCP))), 403);
  assert.equal(check(req("POST", "/api/capture", bearer(MCP))), null, "the MCP token may still capture");
  assert.equal(check(req("GET", "/api/desks", bearer(MCP))), null, "and drive the rest, as before");
});

test("the token is made on first ask, kept 0600 across restarts, and replaced on request", () => {
  resetCaptureTokenCache();
  assert.equal(captureToken(), null, "nothing until the window asks");
  const first = captureToken({ create: true });
  assert.match(first, /^[0-9a-f]{64}$/);
  const file = path.join(dir, "capture-token.txt");
  assert.equal(statSync(file).mode & 0o777, 0o600);
  resetCaptureTokenCache();
  assert.equal(captureToken(), first, "a restart reads the same token");
  const second = rotateCaptureToken();
  assert.notEqual(second, first);
  assert.equal(readFileSync(file, "utf8").trim(), second);
  assert.equal(pairingCode(8791, second), `ce1-8791-${second}`);
});

test("a capture is checked before it reaches the pipeline", () => {
  const settings = cultureSettingsForTenant(dgtlGroupProfile);
  assert.throws(() => captureInput({ url: "javascript:alert(1)" }, settings), /http\(s\) link/);
  assert.throws(() => captureInput({ url: "https://x.com/a", kind: "image", image: "data:image/png;base64,AAAA" }, settings), /no public http\(s\) address/);
  const { input, generate } = captureInput(
    {
      url: "https://x.com/someone/status/1",
      kind: "post",
      platform: "x",
      title: "  A   headline  ",
      text: "First line.\r\n\r\n\r\n\r\nSecond   line.",
      site: "@someone on X",
      image: "blob:https://x.com/123",
      published_at: "2999-01-01T00:00:00Z",
      category_tags: [settings.categories[0], "not-a-category"],
      generate: false
    },
    settings
  );
  assert.equal(generate, false);
  assert.equal(input.title, "A headline");
  assert.equal(input.raw_text, "First line.\n\nSecond line.");
  assert.equal(input.thumbnail_url, null, "a blob: image is not an address the server can keep");
  assert.equal(input.published_at, null, "a date in the future is a parsing mistake");
  assert.deepEqual(input.category_tags, [settings.categories[0]]);
  assert.equal(input.social, true);
  assert.equal(input.fetchPage, false, "the extension sent the words, so the page is not fetched again");
  assert.equal(captureInput({ url: "https://example.com/story", kind: "link" }, settings).input.fetchPage, true);
  assert.equal(captureInput({ url: "https://example.com/story", kind: "made-up", platform: "myspace", text: "x" }, settings).input.social, false);
});

test("fetchManual takes the captured words and image without touching the network", async () => {
  const fetchImpl = () => {
    throw new Error("the page must not be fetched");
  };
  const draft = await fetchManual(
    { url: "https://www.instagram.com/p/abc/", title: "A caption", raw_text: "A caption, in full.", fetchPage: false, thumbnail_url: "https://cdn.example/p.jpg", published_at: "2026-12-01T10:00:00.000Z", author: "@studio" },
    { fetchImpl }
  );
  assert.equal(draft.title, "A caption");
  assert.equal(draft.thumbnail_url, "https://cdn.example/p.jpg");
  assert.equal(draft.published_at, "2026-12-01T10:00:00.000Z");
  assert.equal(draft.author_or_channel, "@studio");
});

// ---------------------------------------------------------------------------
// End to end over HTTP, as the extension's service worker calls it.
// ---------------------------------------------------------------------------



function call(method, url, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const r = http.request({ host: "127.0.0.1", port: PORT, method, path: url, headers: { ...(data ? { "content-type": "application/json" } : {}), ...headers } }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
        resolve({ status: res.statusCode, json, headers: res.headers });
      });
    });
    r.on("error", reject);
    if (data) r.write(data);
    r.end();
  });
}

test("pair in the window, then capture from the extension into the desk's feed", async () => {
  resetCaptureTokenCache();
  rotateCaptureToken();
  const page = await call("GET", "/");
  const cookie = String(page.headers["set-cookie"]).split(";")[0];
  const pairing = await call("GET", "/api/capture/pairing", { headers: { cookie } });
  assert.equal(pairing.status, 200);
  assert.match(pairing.json.code, new RegExp(`^ce1-${PORT}-[0-9a-f]{64}$`));
  assert.ok(pairing.json.folder.endsWith(`${path.sep}extension`));
  assert.equal(pairing.json.testCopy, true, "a copy with its own data dir says so in the window");
  assert.equal(pairing.json.dataDir, dir);
  const token = pairing.json.code.split("-")[2];
  const ext = { origin: EXT, authorization: `Bearer ${token}` };

  const desks = await call("GET", "/api/capture/desks", { headers: ext });
  assert.equal(desks.status, 200);
  assert.equal(desks.json.testCopy, true, "and to the extension, which warns");
  const dgtl = desks.json.desks.find((d) => d.id === "dgtl-group");
  assert.ok(dgtl, "an on desk is offered");
  assert.ok(Array.isArray(dgtl.categories) && dgtl.categories.length);
  assert.ok(desks.json.desks.every((d) => d.id !== "dmtv"), "an off desk is not");

  const capture = {
    tenantId: "dgtl-group",
    url: "https://www.reddit.com/r/marketing/comments/abc123/brands_are_moving_budget_to_creator_led_launches/",
    kind: "thread",
    platform: "reddit",
    title: "Brands are moving budget to creator-led launches",
    text: "Three of the agencies we work with said the same thing this quarter. Paid social budgets are flat, and the growth is going to creators who launch the product with the brand. One said 40% of their launch spend now goes to creators. Another said the briefs are getting shorter and the creators are getting more say. It reads like a shift, not a test.",
    site: "r/marketing on Reddit",
    author: "u/agencyops",
    image: "https://preview.redd.it/abc.jpg",
    published_at: "2026-12-12T15:00:00.000Z"
  };
  const sent = await call("POST", "/api/capture", { headers: ext, body: capture });
  assert.equal(sent.status, 201, JSON.stringify(sent.json));
  assert.equal(sent.json.desk, "DGTL Group");
  assert.equal(sent.json.duplicate, false);
  assert.equal(sent.json.item.title, capture.title);
  assert.equal(typeof sent.json.item.score, "number");
  assert.ok(!("raw_text" in sent.json.item), "the reply carries no raw text");

  const { rows } = await db.query("select source_type, source_name, author_or_channel, thumbnail_url, published_at from culture_items where id = $1", [sent.json.item.id]);
  assert.equal(rows[0].source_type, "social_tracker", "a Reddit thread keeps the social rights treatment");
  assert.equal(rows[0].source_name, "r/marketing on Reddit");
  assert.equal(rows[0].author_or_channel, "u/agencyops");
  assert.equal(rows[0].thumbnail_url, "https://preview.redd.it/abc.jpg");
  assert.equal(new Date(rows[0].published_at).toISOString(), capture.published_at);
  // A social capture is scored down on rights (5 of 10) but still packaged: the
  // safety gate holds back only what it flags for a person.
  assert.ok(sent.json.packaged?.graphics > 0, `packaged straight away (${sent.json.recommendation})`);
  assert.equal(typeof sent.json.packaged.franchise, "string");
  const notes = await db.query("select rights_notes from culture_assets where item_id = $1", [sent.json.item.id]);
  assert.equal(notes.rows.length, sent.json.packaged.graphics);
  assert.ok(notes.rows.every((r) => /never repost the media/.test(r.rights_notes)), "every graphic carries the social rights note");
  assert.ok(notes.rows.every((r) => /reference only/.test(r.rights_notes)), "the captured image is reference only");
  const analysis = await db.query("select subscores from culture_item_analyses where item_id = $1", [sent.json.item.id]);
  assert.equal(analysis.rows[0].subscores.rights_safety, 5, "and the rights score treats it as a social post");

  const again = await call("POST", "/api/capture", { headers: ext, body: { ...capture, url: `${capture.url}?utm_source=share#comments` } });
  assert.equal(again.status, 200);
  assert.equal(again.json.duplicate, true, "the same thread again is already in the feed");

  const off = await call("POST", "/api/capture", { headers: ext, body: { ...capture, tenantId: "dmtv" } });
  assert.equal(off.status, 409, "a desk that is off takes nothing");

  const stale = await call("POST", "/api/capture/pairing", { headers: { cookie }, body: {} });
  assert.equal(stale.status, 200);
  const refused = await call("GET", "/api/capture/desks", { headers: ext });
  assert.equal(refused.status, 401, "a new code unpairs the old one");
  assert.match(refused.json.error, /not paired/);
});

test("the extension tells the app apart from anything else on 127.0.0.1", async () => {
  const { appAnswers } = await import("../extension/lib/api.js");
  // From the extension's own origin with no token, and from no origin at all: both refused in the app's words.
  assert.equal(await appAnswers(PORT, (url, options) => fetch(url, { ...options, headers: { origin: EXT } })), true);
  assert.equal(await appAnswers(PORT), true);
  // Another local app with the same request guard: it refuses in the same words, but is not this app.
  const other = http.createServer((_, res) => res.writeHead(401, { "content-type": "application/json" }).end(JSON.stringify({ error: "The app restarted. Reload the window (⌘R).", code: "refused" })));
  await new Promise((resolve) => other.listen(0, "127.0.0.1", resolve));
  try {
    assert.equal(await appAnswers(other.address().port), false, "a sibling app that refuses the same way");
  } finally {
    other.close();
  }
  assert.equal(await appAnswers(1), false, "nothing listening");
});
