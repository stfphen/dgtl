import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  aiMode,
  createApiKeyClient,
  generateJson,
  runChatToolTurn,
  runWebResearch
} from "../lib/ai/claudeBackend.js";

// The platform never runs on a Claude subscription. Anthropic does not allow
// third-party products to offer claude.ai login or its usage limits, and every
// AI call here serves a tenant or a hosted admin (decision 2026-12-11). These
// tests pin that: a subscription or bearer token alone leaves AI off, a client
// is only ever built on the API key, and nothing ships the Agent SDK or
// forwards the token to production.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const AUTH_VARS = ["ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_AUTH_TOKEN"];

function withEnv(t, values) {
  const saved = Object.fromEntries(AUTH_VARS.map((name) => [name, process.env[name]]));
  for (const name of AUTH_VARS) delete process.env[name];
  Object.assign(process.env, values);
  t.after(() => {
    for (const name of AUTH_VARS) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  });
  t.mock.method(console, "warn", () => {});
}

test("a subscription or bearer token alone leaves AI off", (t) => {
  withEnv(t, { CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-test", ANTHROPIC_AUTH_TOKEN: "bearer-test" });
  assert.equal(aiMode(), "off");
});

test("the API key is the only thing that turns AI on, even beside a token", (t) => {
  withEnv(t, { ANTHROPIC_API_KEY: "sk-ant-api03-test", CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-test" });
  assert.equal(aiMode(), "apiKey");
});

test("every backend entry point refuses to run on a token alone", async (t) => {
  withEnv(t, { CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-test", ANTHROPIC_AUTH_TOKEN: "bearer-test" });
  const notConfigured = { name: "AiNotConfigured" };
  await assert.rejects(runWebResearch({ system: "s", prompt: "p" }), notConfigured);
  await assert.rejects(generateJson({ system: "s", prompt: "p", schema: { type: "object" } }), notConfigured);
  await assert.rejects(runChatToolTurn({ system: "s", messages: [], tools: [] }), notConfigured);
});

test("the client is built on the API key and never picks up a bearer token", (t) => {
  withEnv(t, {
    ANTHROPIC_API_KEY: "sk-ant-api03-test",
    ANTHROPIC_AUTH_TOKEN: "bearer-test",
    CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-test"
  });
  const client = createApiKeyClient({ maxRetries: 1, authToken: "caller-supplied", apiKey: "caller-supplied" });
  assert.equal(client.apiKey, "sk-ant-api03-test");
  assert.equal(client.authToken, null);
  assert.equal(client.maxRetries, 1);
});

async function sourceFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await sourceFiles(full)));
    else if (/\.(c|m)?jsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

test("the platform does not depend on or import the Claude Agent SDK", async () => {
  const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.dependencies?.["@anthropic-ai/claude-agent-sdk"], undefined);
  assert.equal(pkg.devDependencies?.["@anthropic-ai/claude-agent-sdk"], undefined);
  const offenders = [];
  for (const dir of ["app", "lib", "scripts"]) {
    for (const file of await sourceFiles(path.join(root, dir))) {
      if ((await readFile(file, "utf8")).includes("@anthropic-ai/claude-agent-sdk")) {
        offenders.push(path.relative(root, file));
      }
    }
  }
  assert.deepEqual(offenders, []);
});

test("production config never forwards a Claude subscription token", async () => {
  const files = [
    path.join(root, "docker-compose.yml"),
    path.join(root, "..", "deploy", "vps", "env-templates", "platform.env.example")
  ];
  for (const file of files) {
    const text = await readFile(file, "utf8");
    assert.doesNotMatch(text, /^\s*CLAUDE_CODE_OAUTH_TOKEN\s*[:=]/m, path.relative(root, file));
    assert.doesNotMatch(text, /^\s*ANTHROPIC_AUTH_TOKEN\s*[:=]/m, path.relative(root, file));
  }
});
