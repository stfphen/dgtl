import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  GATEWAY_CATEGORIES,
  GATEWAY_DESTINATIONS,
  GATEWAY_ENVIRONMENTS,
  GATEWAY_QUICK_PROMPTS,
  GATEWAY_STATUSES,
  healthCheckAllowlist,
  isExternal,
  searchDestinations,
} from "../lib/gateway/destinations.js";
import {
  NotAllowlistedError,
  classifyResponse,
  isAllowlisted,
  probe,
  __resetHealthCacheForTests,
} from "../lib/gateway/health.js";

// The Gateway contract. These are the assertions that keep a launcher honest:
// it may not invent a route, may not claim something is up that was never
// checked, may not resurrect a retired domain, and may not become a way to
// make the server fetch arbitrary URLs.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (...parts) => readFile(path.join(root, ...parts), "utf8");

const GATEWAY_SOURCES = [
  ["lib/gateway/destinations.js"],
  ["lib/gateway/health.js"],
  ["components/gateway/GatewayLauncher.jsx"],
  ["components/gateway/icons.js"],
  ["app/(core)/gateway/page.jsx"],
  ["app/api/core/gateway/health/route.js"],
];

// ---------------------------------------------------------------- the registry

test("destination ids are unique", () => {
  const ids = GATEWAY_DESTINATIONS.map((destination) => destination.id);
  assert.equal(new Set(ids).size, ids.length, "two destinations share an id — React keys and favourites both break");
});

test("every destination href is a same-origin path or an absolute https URL", () => {
  for (const destination of GATEWAY_DESTINATIONS) {
    const ok = /^\/[^/]/.test(destination.href) || /^https:\/\/[^\s]+$/.test(destination.href);
    assert.ok(ok, `${destination.id}: "${destination.href}" is neither a rooted path nor an absolute https URL`);
    // A protocol-relative or http:// destination would silently downgrade the
    // operator's connection on a link they were told to trust.
    assert.doesNotMatch(destination.href, /^http:\/\//, `${destination.id} must not link over plain http`);
  }
});

test("every destination declares a known status, environment and category", () => {
  const categories = new Set(GATEWAY_CATEGORIES.map((category) => category.id));
  for (const destination of GATEWAY_DESTINATIONS) {
    assert.ok(GATEWAY_STATUSES.includes(destination.status), `${destination.id}: unknown status ${destination.status}`);
    assert.ok(GATEWAY_ENVIRONMENTS.includes(destination.environment), `${destination.id}: unknown environment`);
    assert.ok(categories.has(destination.category), `${destination.id}: unknown category ${destination.category}`);
    assert.equal(typeof destination.priority, "number", `${destination.id}: priority must sort`);
    assert.ok(["same-tab", "new-tab"].includes(destination.openMode), `${destination.id}: bad openMode`);
    assert.ok(destination.description?.length > 10, `${destination.id}: needs a real description`);
  }
});

test("the primary group is exactly the four daily surfaces, in order", () => {
  const primary = GATEWAY_DESTINATIONS.filter((destination) => destination.category === "primary")
    .sort((a, b) => a.priority - b.priority)
    .map((destination) => destination.id);
  // The handoff's definition of done: HOME, DGTL.chat, Worklog and Admin are
  // what the top of the screen must expose. Keeping PRIMARY at four is also
  // what keeps it above the fold on a phone.
  assert.deepEqual(primary, ["home", "chat", "worklog", "admin"]);
});

test("the whole Core route family that belongs in a launcher is represented", async () => {
  const hrefs = new Set(GATEWAY_DESTINATIONS.map((destination) => destination.href));
  for (const route of [
    "/home",
    "/chat",
    "/companies",
    "/contacts",
    "/opportunities",
    "/campaigns",
    "/imports",
    "/generation-jobs",
    "/artifacts",
    "/operations/worklog",
    "/operations/outbox",
    "/operations/exceptions",
    "/admin",
  ]) {
    assert.ok(hrefs.has(route), `${route} exists in the app but is missing from the gateway`);
  }
});

test("no destination points at a route that does not exist", async () => {
  // Guards the failure the handoff called out by name: a launcher full of
  // confident cards that 404. Every same-origin href must resolve to a real
  // page.jsx or route.js on disk.
  const { stat } = await import("node:fs/promises");
  const exists = async (target) => {
    try {
      await stat(target);
      return true;
    } catch {
      return false;
    }
  };
  for (const destination of GATEWAY_DESTINATIONS.filter((item) => !isExternal(item))) {
    const segment = destination.href.replace(/^\//, "");
    const candidates = [
      path.join(root, "app", "(core)", segment, "page.jsx"),
      path.join(root, "app", segment, "page.jsx"),
      path.join(root, "app", segment, "route.js"),
    ];
    const found = await Promise.all(candidates.map(exists));
    assert.ok(found.some(Boolean), `${destination.id}: no page or route on disk for ${destination.href}`);
  }
});

test("status is never claimed live for a host that was not actually verified", () => {
  // Re-verify with a real request BEFORE adding to this list. The whole value
  // of the status chip is that it has never been guessed.
  const VERIFIED_LIVE = new Set([
    "pitch.dgtlmag.com",
    "dgtlinfluence.com",
    "dgtl.mov",
    "dgtl.rent",
    "dgtlgroup.io",
    "dgtlai.io",
    "on-homedecor.com",
    "github.com",
  ]);
  for (const destination of GATEWAY_DESTINATIONS.filter((item) => item.status === "live")) {
    const host = new URL(destination.href).hostname;
    assert.ok(VERIFIED_LIVE.has(host), `${destination.id} claims "live" but ${host} is not on the verified list`);
  }
});

test("search finds a system by name, by domain, and by what you want to do", () => {
  const ids = (query) => searchDestinations(query).map((destination) => destination.id);
  assert.ok(ids("worklog").includes("worklog"));
  assert.ok(ids("dgtl.report").includes("client-reports"));
  // Admin tabs have no URL of their own, so the tag list is the only way
  // "prospecting" reaches the shell that contains it.
  assert.ok(ids("prospecting").includes("admin"), "searching a legacy admin tab must still land somewhere");
  assert.ok(ids("audit").includes("client-audits"));
  assert.equal(searchDestinations("").length, GATEWAY_DESTINATIONS.length);
  assert.equal(searchDestinations("zzzzznope").length, 0);
});

// ------------------------------------------------------- retired architecture

test("no retired dgtlmedia.io route appears anywhere in the gateway", async () => {
  for (const [rel] of GATEWAY_SOURCES) {
    const source = await read(rel);
    assert.doesNotMatch(source, /dgtlmedia\.io/i, `${rel} references the retired dgtlmedia.io`);
  }
  for (const destination of GATEWAY_DESTINATIONS) {
    assert.doesNotMatch(destination.href, /dgtlmedia\.io/i, `${destination.id} links a retired domain`);
  }
});

test("no raw IP address is baked into the gateway", async () => {
  // Stale VPS IPs out of old runbooks are how a launcher starts pointing at a
  // server that was decommissioned. Hostnames only, everywhere.
  // Declarations only: health.js names 169.254.169.254 in a comment explaining
  // what the SSRF guard exists to stop, which is documentation, not a target.
  const stripComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  for (const [rel] of GATEWAY_SOURCES) {
    const source = stripComments(await read(rel));
    assert.doesNotMatch(source, /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/, `${rel} contains a literal IP address`);
  }
});

test("nothing in the client bundle reads env, and no secret can ride along", async () => {
  for (const [rel] of [
    ["lib/gateway/destinations.js"],
    ["components/gateway/GatewayLauncher.jsx"],
    ["components/gateway/icons.js"],
  ]) {
    const source = await read(rel);
    assert.doesNotMatch(source, /process\.env/, `${rel} ships to the browser and must never touch env`);
  }
  const route = await read("app/api/core/gateway/health/route.js");
  assert.doesNotMatch(route, /DATABASE_URL|ANTHROPIC_API_KEY|CORE_WORKLOG_PASSWORD|DEPLOY_TOKEN/, "the health route must not name a secret");
});

// -------------------------------------------------------------- the auth gate

test("/gateway requires a Core session and bounces anonymously via a relative redirect", async () => {
  const page = await read("app/(core)/gateway/page.jsx");
  assert.match(page, /getCorePageContext/, "the page asserts the session itself, not only via the layout");

  const layout = await read("app/(core)/layout.jsx");
  assert.match(layout, /getCorePageContext/, "the (core) group layout gates every route inside it, /gateway included");

  const server = await read("lib/core/server.js");
  assert.match(server, /redirect\("\/admin\/login"\)/, "anonymous visitors go to the EXISTING login flow");
  // A redirect built from PUBLIC_APP_URL strands a dgtl.chat login on
  // dgtlmag.com without its host-scoped cookie.
  assert.doesNotMatch(server, /PUBLIC_APP_URL/, "the auth bounce must stay host-preserving");
});

test("the gateway introduces no second authentication system", async () => {
  const page = await read("app/(core)/gateway/page.jsx");
  const launcher = await read("components/gateway/GatewayLauncher.jsx");
  for (const [name, source] of [["page", page], ["launcher", launcher]]) {
    assert.doesNotMatch(source, /createAdminSession|adminCookie|bcrypt|password/i, `${name} must reuse the Core session, never mint its own`);
  }
  const route = await read("app/api/core/gateway/health/route.js");
  assert.match(route, /requireSession/, "the health endpoint is authenticated like every other core API");
});

test("no destination smuggles a credential or a signed token into a URL", () => {
  for (const destination of GATEWAY_DESTINATIONS) {
    assert.doesNotMatch(destination.href, /[?&](token|key|secret|password|signature|sig)=/i, `${destination.id} carries a credential in its URL`);
    assert.doesNotMatch(destination.href, /@/, `${destination.id} carries userinfo in its URL`);
  }
});

// ----------------------------------------------- health: allowlist and no SSRF

test("the health allowlist is derived from the registry and nothing else", () => {
  const allowlist = healthCheckAllowlist();
  const declared = GATEWAY_DESTINATIONS.map((destination) => destination.healthCheck).filter(Boolean);
  assert.deepEqual([...allowlist].sort(), [...new Set(declared)].sort());
  for (const url of allowlist) {
    assert.match(url, /^https:\/\//, `${url}: probes are https-only`);
    assert.ok(isAllowlisted(url));
  }
  // Same-origin routes are never probed: the app asking itself whether it is
  // up is not information, and it invites a request loop.
  for (const destination of GATEWAY_DESTINATIONS.filter((item) => !isExternal(item))) {
    assert.equal(destination.healthCheck, null, `${destination.id}: same-origin destinations must not be probed`);
  }
});

test("probe refuses every URL that is not in the registry", async () => {
  for (const hostile of [
    "http://169.254.169.254/latest/meta-data/", // cloud metadata
    "http://127.0.0.1:8088/admin",
    "http://localhost/",
    "https://evil.example.com/",
    "file:///etc/passwd",
    "https://dgtlgroup.io.attacker.example/", // allowlisted-prefix lookalike
    "https://dgtlgroup.io/#@evil.example", // allowlisted-host lookalike
    "",
    null,
    undefined,
  ]) {
    await assert.rejects(
      () => probe(hostile),
      NotAllowlistedError,
      `probe accepted ${String(hostile)} — the health check is an SSRF primitive`
    );
  }
});

test("an allowlisted host that resolves to a private address is still blocked", async () => {
  const allowlisted = healthCheckAllowlist()[0];
  let fetched = false;
  const result = await probe(allowlisted, {
    // DNS rebinding: the registry entry is legitimate, the answer is not.
    lookup: async () => [{ address: "169.254.169.254", family: 4 }],
    fetchImpl: async () => {
      fetched = true;
      return new Response(null, { status: 200 });
    },
  });
  assert.equal(fetched, false, "the SSRF guard must reject before any request is made");
  assert.equal(result.status, "unknown", "a blocked probe fails closed and quiet");
});

test("a probe never forwards credentials", async () => {
  const allowlisted = healthCheckAllowlist()[0];
  let seen = null;
  await probe(allowlisted, {
    lookup: async () => [{ address: "93.184.216.34", family: 4 }],
    fetchImpl: async (url, options) => {
      seen = options;
      return new Response(null, { status: 200 });
    },
  });
  assert.equal(seen.method, "HEAD", "a status check needs no body");
  assert.equal(seen.credentials, "omit", "cookies must not ride a cross-origin probe");
  assert.equal(seen.referrerPolicy, "no-referrer");
  assert.equal(seen.headers?.authorization, undefined);
  assert.equal(seen.headers?.cookie, undefined);
});

test("classification never invents downtime", () => {
  assert.equal(classifyResponse(200), "live");
  assert.equal(classifyResponse(301), "live");
  assert.equal(classifyResponse(401), "internal", "a login wall means the thing is up and refusing strangers");
  assert.equal(classifyResponse(403), "internal");
  // We cannot tell a dead host from blocked egress or a missing index page.
  // A launcher that cries downtime is a launcher nobody reads.
  assert.equal(classifyResponse(404), "unknown");
  assert.equal(classifyResponse(500), "unknown");
  assert.equal(classifyResponse(503), "unknown");
  __resetHealthCacheForTests();
});

test("runtime health may sharpen an unverified status but never contradict a reviewed one", async () => {
  const launcher = await read("components/gateway/GatewayLauncher.jsx");
  assert.match(launcher, /if \(!probed \|\| probed === "unknown"\) return destination\.status/, "an inconclusive probe leaves the reviewed status alone");
  assert.doesNotMatch(launcher, /"offline"/, "the launcher never derives an offline claim client-side");
});

// ------------------------------------------------------------------ the shell

test("Gateway is reachable from the navigation, the palette and HOME", async () => {
  const shell = await read("components/core/CoreShell.jsx");
  assert.match(shell, /href: "\/gateway"/, "the sidebar links Gateway");
  assert.match(shell, /href: "\/gateway", label: "Gateway", icon: \w+, mobile: true/, "Gateway is in the mobile strip");
  // Nothing that was in the mobile strip before may have been pushed out of it.
  for (const href of ["/home", "/chat", "/companies", "/opportunities", "/campaigns", "/operations/worklog", "/operations/outbox"]) {
    assert.match(shell, new RegExp(`href: "${href}"[^}]*mobile: true`), `${href} must keep its mobile slot`);
  }
  const home = await read("app/(core)/home/page.jsx");
  assert.match(home, /href="\/gateway"/, "HOME offers a Gateway launch");
  const palette = await read("components/core/CommandPalette.jsx");
  assert.match(palette, /searchDestinations/, "the command palette can reach gateway destinations");
});

test("gateway quick actions prefill DGTL.chat and cannot send", async () => {
  for (const prompt of GATEWAY_QUICK_PROMPTS) {
    assert.match(prompt.href, /^\/chat\?prefill=/, `${prompt.id} must use the prefill contract`);
    assert.doesNotMatch(prompt.href, /[?&]q=/, `${prompt.id} must not use ?q=, which auto-sends`);
  }
  const surface = await read("components/core/ChatSurface.jsx");
  // ?q= still auto-sends — that is the command palette's "Ask DGTL" and is
  // unchanged. initialDraft only seeds the composer.
  assert.match(surface, /const \[draft, setDraft\] = useState\(initialDraft\)/, "prefill lands in the composer");
  assert.match(surface, /if \(initialQuery && !bootRef\.current/, "the ?q= auto-send contract is untouched");
  assert.doesNotMatch(surface, /send\(\s*initialDraft/, "prefill must never be handed to send()");
  // Exactly two mentions: the prop and the initial state. A third would mean
  // it grew a code path.
  assert.equal(surface.match(/initialDraft/g).length, 2, "initialDraft seeds the composer and does nothing else");
  const chat = await read("app/(core)/chat/page.jsx");
  assert.match(chat, /initialDraft=\{String\(query\?\.prefill/, "the chat route reads ?prefill=");
});

// ------------------------------------------------------------------ PWA + CSS

test("the app-host manifest installs the Gateway, not a tenant funnel", async () => {
  const manifest = await read("app/manifest.webmanifest/route.js");
  assert.match(manifest, /start_url: "\/gateway"/, "an installed DGTL app launches into /gateway");
  assert.match(manifest, /name: "DGTL Gateway"/);
  assert.match(manifest, /short_name: "DGTL"/);
  assert.match(manifest, /display: "standalone"/);
  assert.match(manifest, /background_color: "#000000"/);
  assert.match(manifest, /theme_color: "#000000"/);
  assert.match(manifest, /getTenantClaimingHost/, "only an UNCLAIMED host gets the gateway manifest — tenant hosts keep theirs");
  for (const icon of ["icon-192.png", "icon-512.png", "maskable-192.png", "maskable-512.png"]) {
    assert.match(manifest, new RegExp(icon.replace(".", "\\.")), `the manifest advertises ${icon}`);
  }
  assert.match(manifest, /purpose: "maskable"/, "Android needs a maskable variant or it letterboxes the icon");
});

test("the PWA icon files the manifest promises actually exist and are real PNGs", async () => {
  const { readFile: raw } = await import("node:fs/promises");
  for (const [name, size] of [["icon-192.png", 192], ["icon-512.png", 512], ["maskable-192.png", 192], ["maskable-512.png", 512], ["apple-touch-icon.png", 180]]) {
    const buffer = await raw(path.join(root, "public", "assets", "brand", "icons", name));
    assert.deepEqual([...buffer.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], `${name} is not a PNG`);
    // PNG IHDR: width and height are big-endian uint32 at bytes 16 and 20.
    assert.equal(buffer.readUInt32BE(16), size, `${name} must be ${size}px wide`);
    assert.equal(buffer.readUInt32BE(20), size, `${name} must be ${size}px tall`);
  }
});

test("iOS gets a standalone launch and a titled home-screen tile", async () => {
  const layout = await read("app/layout.jsx");
  assert.match(layout, /appleWebApp/, "iOS reads none of the manifest — without this it opens in Safari chrome");
  assert.match(layout, /title: "DGTL Gateway"/);
  assert.match(layout, /viewportFit: "cover"/, "safe-area insets only resolve under viewportFit:cover");
  const icon = await read("app/branding/icon/route.js");
  assert.match(icon, /apple-touch-icon\.png/, "the iOS fallback icon must be a raster PNG, not an SVG");
});

test("the gateway is styled from tokens, and its mobile layout does not depend on hover", async () => {
  const css = await read("app/(core)/core.css");
  const gateway = css.slice(css.indexOf("/* Gateway: the internal launcher"));
  assert.ok(gateway.length > 500, "the gateway section is missing from core.css");

  // Same rule the rest of the OS lives by: reference the token, never the literal.
  const declarations = gateway.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(declarations, /#F0CF50/i, "reference --gold, not the literal");
  assert.doesNotMatch(declarations, /#2a2a2a/i, "reference --core-line, not the literal");
  assert.doesNotMatch(declarations, /#8a8a8a|#D0D0D0|#F0F0F0/i, "reference the text tokens, not the literals");

  // Geometry from the kit.
  assert.match(gateway, /\.gw-card\s*\{[^}]*border-radius:\s*var\(--r-card\)/, "cards use the 16px card radius token");
  assert.match(gateway, /\.gw-filter\s*\{[^}]*border-radius:\s*var\(--r-pill\)/, "filter pills are pills");
  assert.match(gateway, /\.gw-searchbox:focus-within\s*\{[^}]*var\(--focus-glow\)/, "the search box carries the brand focus ring");

  // Gold discipline: the accent may not be the page's wallpaper.
  assert.doesNotMatch(gateway, /\.gw-card\s*\{[^}]*background:\s*var\(--(gold|core-accent)/, "a card must not be filled gold");
  assert.doesNotMatch(gateway, /\.gw-filter\.is-active\s*\{[^}]*background:\s*var\(--core-accent\)/, "the active filter inverts to the text colour; the accent is spent elsewhere");

  // Mobile: nothing may be reachable only by hovering, and PRIMARY clears the fold.
  const mobile = gateway.slice(gateway.indexOf("@media (max-width: 820px)"));
  assert.match(mobile, /\.gw-desktop-only\s*\{\s*display:\s*none/, "desktop-only affordances are removed on touch, not hidden behind hover");
  assert.match(mobile, /\.gw-group\[data-group="primary"\]\s*\{\s*order:\s*-1/, "PRIMARY is ordered above favourites and recents on a phone");
  assert.doesNotMatch(gateway, /\.gw-card__actions\s*\{[^}]*opacity:\s*0/, "actions must never start invisible and appear on hover");
  assert.match(gateway, /@media \(prefers-reduced-motion: reduce\)/, "motion is guarded");
});

test("the launcher renders no copy affordance on a phone", async () => {
  const launcher = await read("components/gateway/GatewayLauncher.jsx");
  assert.match(launcher, /compact \? null : \(/, "the copy button is not rendered at all in the compact layout");
  assert.match(launcher, /matchMedia\(COMPACT_QUERY\)/, "compact comes from a real media query, not a user-agent guess");
  assert.match(launcher, /const newTab = !compact && external/, "phones navigate in place so an installed PWA keeps its shell");
});

test("private-by-URL client slugs are never enumerated", async () => {
  // Report and audit slugs are deliberately unlisted; the gateway links the
  // hosts and the deploy portal, and adds no listing endpoint of its own.
  for (const destination of GATEWAY_DESTINATIONS.filter((item) => item.environment === "reports")) {
    assert.match(destination.href, /^https:\/\/[a-z.]+\/$/, `${destination.id} must link the host root, not a client slug`);
  }
  const launcher = await read("components/gateway/GatewayLauncher.jsx");
  assert.doesNotMatch(launcher, /dgtl\.report\/[a-z0-9-]+\//i, "no client slug may appear in the launcher");
});
