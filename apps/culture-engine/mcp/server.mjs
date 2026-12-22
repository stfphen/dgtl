#!/usr/bin/env node
// Culture Engine — MCP server (stdio), so Claude Code can drive the running app.
//
//   node mcp/server.mjs             # what an MCP client launches
//   node mcp/server.mjs --selftest  # check it can reach the app, then exit
//
// JSON-RPC 2.0 over newline-delimited stdin/stdout, with no dependencies (the
// same shape as apps/worklog-mcp). stdout carries protocol frames only; every
// diagnostic goes to stderr, or the client sees a corrupt stream.
//
// It reaches the app through <data dir>/mcp.json, which the app writes when it
// starts: CULTURE_DATA_DIR picks the copy (unset: the Mac app's ~/.culture-engine;
// ".culture-engine": the `npm run dev` copy on 8792).

import { readFileSync } from "node:fs";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { CultureApiError, connection, dataDir } from "./client.mjs";
import { TOOLS, ToolError } from "./tools.mjs";

const PROTOCOL_VERSION = "2025-06-18";
const VERSION = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "package.json"), "utf8")).version;
const log = (...args) => process.stderr.write(`[culture-mcp] ${args.join(" ")}\n`);
const byName = new Map(TOOLS.map((t) => [t.name, t]));

export function describeError(error) {
  if (error instanceof CultureApiError) {
    if (error.status === 401) return `${error.message} (the app restarted since the token was read; call again).`;
    return error.message;
  }
  if (error instanceof ToolError) return error.message;
  return error?.message || String(error);
}

export async function callTool(name, args = {}) {
  const tool = byName.get(name);
  if (!tool) return { content: [{ type: "text", text: `Unknown tool "${name}".` }], isError: true };
  try {
    const result = await tool.run(args ?? {});
    const { json, images } = result && typeof result === "object" && "images" in result ? result : { json: result, images: [] };
    return {
      content: [
        { type: "text", text: JSON.stringify(json, null, 2) },
        ...images.map((image) => ({ type: "image", data: image.data, mimeType: image.mimeType }))
      ]
    };
  } catch (error) {
    // In-band, so the model can read it and correct the call.
    return { content: [{ type: "text", text: describeError(error) }], isError: true };
  }
}

const handlers = {
  initialize(params) {
    return {
      protocolVersion: params?.protocolVersion || PROTOCOL_VERSION,
      capabilities: { tools: {} },
      serverInfo: { name: "culture-engine", version: VERSION },
      instructions:
        "Drives the Culture Engine running on this Mac: desks (brands), their sources, pulls, the review queue, graphics and design-system imports. " +
        "Start with culture_status. This server cannot post: posting to a social account is a button in the app window that only a person presses. Approving is the human review gate, so approve only what the user has seen and agreed to, and export writes a zip to a folder. " +
        "To demo a brand: culture_preview_design_system with its token files and lane, show the previews, then culture_import_design_system, culture_set_desk_enabled, culture_add_sources {starters: true}, culture_pull, culture_graphics and culture_view_graphic."
    };
  },
  ping: () => ({}),
  "tools/list": () => ({ tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) }),
  "tools/call": (params) => callTool(params?.name, params?.arguments)
};

const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

async function handle(message) {
  const notification = message.id === undefined || message.id === null;
  const handler = handlers[message.method];
  if (!handler) {
    if (!notification) send({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: `Method not found: ${message.method}` } });
    return;
  }
  try {
    const result = await handler(message.params);
    if (!notification) send({ jsonrpc: "2.0", id: message.id, result });
  } catch (error) {
    log("handler error:", describeError(error));
    if (!notification) send({ jsonrpc: "2.0", id: message.id, error: { code: -32603, message: describeError(error) } });
  }
}

function serve() {
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  rl.on("line", (line) => {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      log("ignoring a line that is not JSON");
      return;
    }
    handle(message).catch((error) => log("dispatch failed:", describeError(error)));
  });
  rl.on("close", () => process.exit(0));
  log(`ready: ${TOOLS.length} tools, data dir ${dataDir()}`);
}

async function selftest() {
  try {
    const { port, file } = connection();
    log(`found ${file} (port ${port})`);
    const result = await callTool("culture_status", {});
    if (result.isError) throw new Error(result.content[0].text);
    const status = JSON.parse(result.content[0].text);
    log(`OK: AI ${status.aiMode}; desks ${status.desks.map((d) => `${d.name}${d.enabled ? "" : " (off)"}`).join(", ")}`);
    process.exit(0);
  } catch (error) {
    log(`FAILED: ${describeError(error)}`);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--selftest")) await selftest();
  else serve();
}
