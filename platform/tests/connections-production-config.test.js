// Creator sign-in in production. docker-compose passes an explicit list of
// variables, so one the code reads but compose omits is silently unset. And
// the app answers on several hosts while a network returns to one, so sign-in
// must start on that one.

import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalJoinUrl, joinLink } from "../lib/connections/config.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const compose = await readFile(path.join(root, "docker-compose.yml"), "utf8");

test("compose passes every creator sign-in setting through, and never the mock network", async () => {
  const dir = path.join(root, "lib", "connections");
  const files = (await readdir(dir, { recursive: true })).filter((name) => name.endsWith(".js"));
  const pages = [path.join(root, "app", "(creator)", "join", "page.jsx")];
  const source = (await Promise.all([...files.map((name) => path.join(dir, name)), ...pages].map((file) => readFile(file, "utf8")))).join("\n");
  const names = [...new Set([...source.matchAll(/env\.([A-Z][A-Z0-9_]+)/g)].map((match) => match[1]))]
    .filter((name) => !["NODE_ENV", "CONNECTIONS_MOCK_PROVIDER", "DATABASE_URL"].includes(name));
  for (const expected of ["CONNECTION_TOKEN_KEYS", "CREATOR_SESSION_SECRET", "CONNECTIONS_PUBLIC_URL", "CONNECTIONS_DEFAULT_TENANT", "TIKTOK_CLIENT_SECRET"]) assert.ok(names.includes(expected), expected);
  assert.deepEqual(names.filter((name) => !new RegExp(`\\n\\s+${name}: \\$\\{${name}:-[^}]*\\}`).test(compose)), []);
  for (const secret of ["CONNECTION_TOKEN_KEYS", "CREATOR_SESSION_SECRET", "TIKTOK_CLIENT_SECRET"]) assert.ok(compose.includes(`${secret}: \${${secret}:-}`), `${secret} has no literal default`);
  assert.ok(!compose.includes("CONNECTIONS_MOCK_PROVIDER"));
});

test("the creator host routes creator pages only", () => {
  const rule = /traefik\.http\.routers\.dgtlcreators\.rule: "([^"]+)"/.exec(compose)?.[1] || "";
  assert.match(rule, /^Host\(`creators\.dgtlgroup\.io`\) && \(/);
  for (const part of ["Path(`/join`)", "PathPrefix(`/join/`)", "|| Path(`/creator`)", "PathPrefix(`/api/connect/`)", "Path(`/api/webhooks/tiktok`)", "PathPrefix(`/_next/static/`)"]) assert.ok(rule.includes(part), part);
  // PathPrefix(/creator) would also serve the staff /creators pages here.
  assert.doesNotMatch(rule, /PathPrefix\(`\/creator|\/admin|\/api\/core|PathPrefix\(`\/`\)|PathPrefix\(`\/api\/`\)/);
});

test("a join page on another host moves to the sign-in host, and staff links point there", () => {
  const env = { NODE_ENV: "production", CONNECTIONS_PUBLIC_URL: "https://creators.example" };
  assert.equal(canonicalJoinUrl("os.example", "/join/brand-a?from=pitch", env), "https://creators.example/join/brand-a?from=pitch");
  assert.equal(canonicalJoinUrl("creators.example", "/join/brand-a", env), null);
  assert.equal(canonicalJoinUrl("localhost:8088", "/join/brand-a", { ...env, NODE_ENV: "development" }), null);
  assert.equal(canonicalJoinUrl("os.example", "/join/brand-a", { NODE_ENV: "production" }), null, "nowhere to send them");
  assert.equal(joinLink("brand-a", env), "https://creators.example/join/brand-a");
  assert.equal(joinLink("brand-a", { NODE_ENV: "development" }), "/join/brand-a");
});
