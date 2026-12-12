// The local server: only this app, on this Mac, can drive it.

import assert from "node:assert/strict";
import test from "node:test";
import { refuse, settingsView } from "../server/server.mjs";
import { cultureSettingsForTenant } from "../lib/settings.js";
import { dgtlGroupProfile } from "../profiles/dgtl-group.js";

const PORT = 8791;
const SESSION = "s".repeat(48);
const req = (url, headers = {}) => ({ url, headers: { host: `127.0.0.1:${PORT}`, ...headers } });
const cookie = { cookie: `other=1; ce_session_${PORT}=${SESSION}` };

test("a page served under another host name is refused (DNS rebinding)", () => {
  assert.equal(refuse(req("/", { host: "evil.example:8791" }), PORT, SESSION)?.[0], 421);
  assert.equal(refuse(req("/", { host: "127.0.0.1:9999" }), PORT, SESSION)?.[0], 421);
  assert.equal(refuse(req("/", { host: `localhost:${PORT}` }), PORT, SESSION), null);
});

test("a request from another origin is refused, even with the cookie", () => {
  assert.equal(refuse(req("/api/desks", { ...cookie, origin: "https://evil.example" }), PORT, SESSION)?.[0], 403);
  assert.equal(refuse(req("/api/desks", { ...cookie, origin: "null" }), PORT, SESSION)?.[0], 403);
  assert.equal(refuse(req("/api/desks", { ...cookie, origin: `http://127.0.0.1:${PORT}` }), PORT, SESSION), null);
});

test("the API needs this launch's session cookie; the page itself does not", () => {
  assert.equal(refuse(req("/api/desks"), PORT, SESSION)?.[0], 401);
  assert.equal(refuse(req("/api?tenantId=dgtl-group", { cookie: `ce_session_${PORT}=wrong` }), PORT, SESSION)?.[0], 401);
  // Another copy's cookie (another port, same host: browsers share it) is not this one's.
  assert.equal(refuse(req("/api/desks", { cookie: `ce_session_8792=${SESSION}` }), PORT, SESSION)?.[0], 401);
  assert.equal(refuse(req("/api/desks", cookie), PORT, SESSION), null);
  assert.equal(refuse(req("/"), PORT, SESSION), null);
  assert.equal(refuse(req("/app.js"), PORT, SESSION), null);
});

test("the MCP server's bearer token opens the API too; a wrong or empty one does not", () => {
  const TOKEN = "t".repeat(64);
  const bearer = (value) => ({ authorization: `Bearer ${value}` });
  assert.equal(refuse(req("/api/desks", bearer(TOKEN)), PORT, SESSION, TOKEN), null);
  assert.equal(refuse(req("/api/desks", bearer("t".repeat(63))), PORT, SESSION, TOKEN)?.[0], 401);
  assert.equal(refuse(req("/api/desks", bearer("")), PORT, SESSION, "")?.[0], 401, "no token configured: bearer never passes");
  assert.equal(refuse(req("/api/desks", { ...bearer(TOKEN), origin: "https://evil.example" }), PORT, SESSION, TOKEN)?.[0], 403, "the origin check still applies");
  assert.equal(refuse(req("/api/desks", { ...bearer(TOKEN), host: "evil.example:8791" }), PORT, SESSION, TOKEN)?.[0], 421, "and the host check");
  for (const url of ["/api/chat/status", "/api/chat/messages", "/api/chat?x=1"]) {
    assert.equal(refuse(req(url, bearer(TOKEN)), PORT, SESSION, TOKEN)?.[0], 403, `${url}: the chat is the window's, not the MCP's`);
  }
  assert.equal(refuse(req("/api/chatter", bearer(TOKEN)), PORT, SESSION, TOKEN), null, "only the chat routes");
});

test("the settings view carries what the workspace reads, and no more", () => {
  const view = settingsView(cultureSettingsForTenant(dgtlGroupProfile));
  assert.equal(view.enabled, true);
  assert.equal(view.templatePack, "dgtl_editorial");
  assert.equal(view.brand.accent, "#F0CF50");
  assert.ok(view.starterSourceCount > 0);
  assert.ok(!("starterSources" in view));
});

test("the chat routes sit behind the same guard: this launch's cookie, this host, no foreign origin", () => {
  for (const url of ["/api/chat/status", "/api/chat/threads?tenantId=dgtl-group", "/api/chat/messages", "/api/chat/stop"]) {
    assert.equal(refuse(req(url), PORT, SESSION)?.[0], 401, `${url} without the cookie`);
    assert.equal(refuse(req(url, { ...cookie, origin: "https://evil.example" }), PORT, SESSION)?.[0], 403, `${url} from another origin`);
    assert.equal(refuse(req(url, { ...cookie, host: "evil.example:8791" }), PORT, SESSION)?.[0], 421, `${url} under another host`);
    assert.equal(refuse(req(url, cookie), PORT, SESSION), null, `${url} from the app`);
  }
});
