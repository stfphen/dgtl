// Culture Engine — Chat: the desk tools Claude can use from the Chat tab.
//
// These are the MCP server's own tools (mcp/tools.mjs), run in this process and
// handed to the Agent SDK as an in-process MCP server. Each one is still a call
// to the app's own API with the per-launch MCP token, so it gets the same checks
// and the same review gate as the window.
//
// Pinned to the chat's desk. The `desk` argument is taken out of every schema and
// filled in here, so a chat on one desk cannot read or change another.
//
// The chat can make graphics and articles and send them to Review, never past it:
//   - in:  read the desk, its stories and its graphics; look at a graphic; bring
//          in a link; package a story; rewrite captions on a graphic in Review;
//          read the desk's articles; write a story's article (the owner added
//          these two on 2026-12-21)
//   - out: approve, reject or reset, for graphics and for articles; export;
//          publishing an article; switching desks on or off; adding or
//          changing sources; design-system imports (they read local files);
//          refreshing fonts; and a full pull (it can run ten minutes)
// Captions can only change on a graphic that is still in Review: an approved
// graphic would otherwise go out on export with copy nobody saw again. An
// article is the same: the app refuses a rewrite once a person has approved it.

import { z } from "zod";
import { request } from "../mcp/client.mjs";
import { describeError } from "../mcp/server.mjs";
import { TOOLS, ToolError } from "../mcp/tools.mjs";

export const DESK_SERVER = "desk";
export const CHAT_DESK_TOOLS = Object.freeze([
  "culture_desk",
  "culture_items",
  "culture_graphics",
  "culture_view_graphic",
  "culture_import_link",
  "culture_package_item",
  "culture_edit_captions",
  "culture_articles",
  "culture_write_article"
]);
/** The tools that change the desk: after one succeeds, the Review tab has news. */
export const CHAT_WRITE_TOOLS = Object.freeze(["culture_import_link", "culture_package_item", "culture_edit_captions", "culture_write_article"]);
/** An import can take 300 s; the SDK's per-call timeout is a hard limit. */
export const DESK_TOOL_TIMEOUT_MS = 330_000;

export const deskToolName = (name) => `mcp__${DESK_SERVER}__${name}`;
export const isDeskTool = (fullName) => String(fullName || "").startsWith(`mcp__${DESK_SERVER}__`);
export const shortToolName = (fullName) => String(fullName || "").replace(`mcp__${DESK_SERVER}__`, "");

// Arguments the chat never passes, beyond `desk`: a graphic is shown to Claude,
// not written to a folder on this Mac.
const DROP = { culture_view_graphic: ["save_dir"] };

function pinnedSchema(schema, drop = []) {
  const properties = { ...(schema.properties || {}) };
  for (const key of ["desk", ...drop]) delete properties[key];
  const required = (schema.required || []).filter((key) => key in properties);
  const pinned = { ...schema, properties };
  if (required.length) pinned.required = required;
  else delete pinned.required;
  return pinned;
}

/** A graphic on this desk, whatever its status, or null. */
async function graphicOnDesk(tenantId, id) {
  const { assets } = await request("GET", "/assets", { query: { tenantId } });
  return (assets || []).find((a) => a.id === String(id || "")) || null;
}

const GUARDS = {
  // Every desk can hold articles now, for its podcast. The chat writes them only where it always
  // could: widening what it does is the owner's call, not a side effect of the Podcast tab.
  async culture_write_article(tenantId) {
    const { journal } = await request("GET", "/articles", { query: { tenantId } });
    if (!journal) throw new ToolError("This desk has no journal, so the chat does not write articles for it. Its articles are written from the Podcast tab.");
  },
  async culture_view_graphic(tenantId, args) {
    if (!(await graphicOnDesk(tenantId, args.id))) throw new ToolError("That graphic is not on this desk (or is older than its latest 200). Use culture_graphics to find one.");
  },
  async culture_edit_captions(tenantId, args) {
    const asset = await graphicOnDesk(tenantId, args.id);
    if (!asset) throw new ToolError("That graphic is not on this desk. Use culture_graphics to find one.");
    if (asset.status !== "needs_review") {
      throw new ToolError(`That graphic is ${asset.status.replace("_", " ")}. From the chat, captions only change on graphics still in Review, so nothing approved changes without being seen again. Ask the editor to send it back to Review first.`);
    }
  }
};

/** The chat's tools for one desk: name, description, JSON schema and a pinned run(). */
export function deskTools(tenantId) {
  if (!tenantId) throw new Error("A chat's desk tools need its desk.");
  return CHAT_DESK_TOOLS.map((name) => {
    const base = TOOLS.find((t) => t.name === name);
    if (!base) throw new Error(`The MCP server has no ${name} tool.`);
    const drop = DROP[name] || [];
    return {
      name,
      description: base.description,
      inputSchema: pinnedSchema(base.inputSchema, drop),
      write: CHAT_WRITE_TOOLS.includes(name),
      async run(args = {}) {
        const clean = { ...args };
        for (const key of ["desk", ...drop]) delete clean[key];
        await GUARDS[name]?.(tenantId, clean);
        return base.run({ ...clean, desk: tenantId }, { writtenBy: "chat" });
      }
    };
  });
}

/** One call, as MCP content: the JSON as text, plus any image. Errors stay in-band so Claude can correct the call. */
export async function callDeskTool(tool, args) {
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
    return { content: [{ type: "text", text: describeError(error) }], isError: true };
  }
}

/**
 * The in-process MCP server for one chat turn. `sdk` is the Agent SDK module
 * (createSdkMcpServer and tool). alwaysLoad keeps the tools in the prompt:
 * the chat has no tool search to find deferred ones.
 */
export function deskMcpServer(sdk, tenantId) {
  const server = sdk.createSdkMcpServer({
    name: DESK_SERVER,
    version: "1",
    alwaysLoad: true,
    instructions:
      "The Culture Engine desk the editor has open. Everything you make, graphics and articles alike, waits in Review for the editor: you cannot approve, reject, export, publish or post. " +
      "For an article, research the story on the web first and state only what a source supports. " +
      "Bring in a link only when the editor gave it or agreed to it.",
    tools: deskTools(tenantId).map((t) => sdk.tool(t.name, t.description, z.fromJSONSchema(t.inputSchema).shape, (args) => callDeskTool(t, args)))
  });
  return { ...server, timeout: DESK_TOOL_TIMEOUT_MS };
}
