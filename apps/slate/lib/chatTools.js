// Slate's own chat tools: how Claude builds a project instead of only talking
// about it. Each is a function in this process that reads or writes the one
// project the chat belongs to, through the same store and the same validation
// as the page. None touches a file, a shell or the network.
//
// A turn that writes is one undo step: `beforeWrite` runs ahead of the first
// change (the server snapshots the project there), and `onChange` reports each
// change as it lands, so the canvas updates while the answer is still streaming.

import { z } from "zod";
import { listAssets } from "./assets.js";
import { projectDigest } from "./chat.js";
import { SlateError } from "./errors.js";
import { groupNames } from "./shared/layout.js";
import { ASPECTS, NODE_TYPES, STATUSES, assetUses, isAssetId } from "./shared/model.js";
import { compilePack, frameState, matchAssets } from "./shared/prompts.js";
import * as store from "./store.js";

export const TOOL_SERVER = "slate";

const TYPES = Object.keys(NODE_TYPES);
const FIELDS = ["body", "role", "description", "look", "wardrobe", "voice", "negative", "note", "aspect"];

/** The fields a node can be written with, shared by create_node and update_node. */
const nodeFields = {
  status: z.enum(STATUSES).optional().describe("idea, draft, review or locked."),
  body: z.string().optional().describe("Markdown. The whole text of a brief, strategy, note or treatment; a script's logline and notes."),
  role: z.string().optional().describe("Character only: their part in the story, e.g. 'Lead' or 'The rival'."),
  description: z.string().optional().describe("Character, location or style: who or what it is, in prose."),
  look: z
    .string()
    .optional()
    .describe("Character, location or style: the precise visual description. It is copied word for word into every image prompt, so make it specific and complete."),
  wardrobe: z.string().optional().describe("Character only: what they wear."),
  voice: z.string().optional().describe("Character only: how they speak."),
  negative: z.string().optional().describe("Style only: what to keep out of every image."),
  note: z.string().optional().describe("Moodboard or storyboard: a short note on what it is for."),
  aspect: z.enum(ASPECTS).optional().describe("Storyboard only: the frame shape."),
  group: z.string().optional().describe("The named group this card sits in on the board, e.g. 'DGTL Tower' or 'Episode 2'. Cards that share the start of their name are grouped without it. An empty string keeps it out of any group."),
  style: z.string().optional().describe("Storyboard only: the title or id of the style node its shots are drawn in.")
};

const sceneShape = z.object({
  id: z.string().optional().describe("An existing scene's id to keep it; leave out for a new scene."),
  heading: z.string().describe("Slugline, e.g. 'INT. ROOFTOP - NIGHT'."),
  body: z.string().describe("Action and dialogue.")
});

const shotShape = z.object({
  id: z.string().optional().describe("An existing shot's id to change it; leave out to add a new shot."),
  title: z.string().optional().describe("A few words that name the shot."),
  action: z.string().optional().describe("What happens in frame. Do not describe how characters look: that comes from the bible."),
  camera: z.string().optional().describe("Framing, lens and movement, e.g. 'Low wide, slow push in'."),
  duration_sec: z.number().optional().describe("Length in seconds."),
  characters: z.array(z.string()).optional().describe("Titles or ids of the character nodes in the shot. An empty list clears them."),
  location: z.string().optional().describe("Title or id of the location node. An empty string clears it."),
  scene: z.string().optional().describe("The id or heading of the script scene this shot covers.")
});

function pickData(args) {
  const data = {};
  for (const key of FIELDS) if (args[key] !== undefined) data[key] = args[key];
  return data;
}

/** A node's title or id to the node, among those of one type. */
function resolve(project, type, value, what = type) {
  const wanted = String(value || "").trim();
  const pool = project.nodes.filter((n) => n.type === type);
  const found = pool.find((n) => n.id === wanted) || pool.find((n) => n.title.toLowerCase() === wanted.toLowerCase());
  if (found) return found;
  const known = pool.map((n) => `"${n.title}"`).join(", ") || "none yet";
  throw new SlateError("unknown_reference", `There is no ${what} called "${wanted}". On the canvas: ${known}. Create it with create_node first, or use one of those.`);
}

function shotInput(project, shot) {
  const out = {};
  if (shot.id !== undefined) out.id = shot.id;
  for (const key of ["title", "action", "camera"]) if (shot[key] !== undefined) out[key] = shot[key];
  if (shot.duration_sec !== undefined) out.durationSec = shot.duration_sec;
  if (shot.characters !== undefined) out.characterIds = shot.characters.map((c) => resolve(project, "character", c).id);
  if (shot.location !== undefined) out.locationId = shot.location.trim() ? resolve(project, "location", shot.location).id : null;
  if (shot.scene !== undefined) {
    const wanted = shot.scene.trim().toLowerCase();
    const scenes = project.nodes.filter((n) => n.type === "script").flatMap((n) => n.data.scenes);
    out.sceneId = scenes.find((s) => s.id === shot.scene.trim() || s.heading.toLowerCase() === wanted)?.id || null;
  }
  return out;
}

/** A node as Claude reads it: ids kept, and a storyboard's references spelled out by title. */
function readable(project, node) {
  const title = new Map(project.nodes.map((n) => [n.id, n.title]));
  const data = structuredClone(node.data);
  const group = groupNames(project).get(node.id);
  if (node.type === "storyboard") {
    data.style = title.get(data.styleId) || null;
    data.shots = data.shots.map((shot, i) => ({
      number: i + 1,
      id: shot.id,
      title: shot.title,
      action: shot.action,
      camera: shot.camera,
      duration_sec: shot.durationSec,
      characters: shot.characterIds.map((id) => title.get(id)),
      location: title.get(shot.locationId) || null,
      has_frame: Boolean(shot.frameAssetId)
    }));
    delete data.styleId;
  }
  return {
    id: node.id,
    type: node.type,
    title: node.title,
    status: node.status,
    ...(group ? { group } : {}),
    ...data,
    fed_by: project.edges.filter((e) => e.to === node.id).map((e) => title.get(e.from)),
    feeds: project.edges.filter((e) => e.from === node.id).map((e) => title.get(e.to))
  };
}

/**
 * The tools for one project, as plain definitions: { name, description, shape,
 * write, run(args) }. `run` returns what Claude reads back, or throws a
 * SlateError whose message tells it what to do instead.
 */
export function projectTools({ projectId, onChange = () => {}, beforeWrite = async () => {} }) {
  const project = () => store.getProject(projectId);
  const changed = (op, node, detail = "") => onChange({ op, nodeId: node?.id || null, type: node?.type || null, title: node?.title || "", detail });
  const applyStyle = async (node, style) => {
    if (style === undefined || node.type !== "storyboard") return node;
    const styleId = style.trim() ? resolve(await project(), "style", style).id : null;
    return store.updateNode(projectId, node.id, { data: { styleId } });
  };

  return [
    {
      name: "get_project",
      description: "The project as it stands now: every node as one line, the bible's looks, and the links. Call it if the canvas may have changed since the conversation started.",
      shape: {},
      async run() {
        return projectDigest(await project(), await listAssets(projectId));
      }
    },
    {
      name: "read_node",
      description: "A node's full content. Read a node before you rewrite it.",
      shape: { id: z.string().describe("The node's id, from the canvas list.") },
      async run({ id }) {
        const p = await project();
        const node = p.nodes.find((n) => n.id === id);
        if (!node) throw new SlateError("node_not_found", `There is no node ${id}. Call get_project for the current list.`);
        return readable(p, node);
      }
    },
    {
      name: "create_node",
      description:
        "Add a node to the canvas. Document types (brief, strategy, note, treatment) take `body`. Bible types (character, location, style) take `look`. Add scenes to a script with set_scenes and shots to a storyboard with upsert_shots. Check the canvas first: update a node that already exists instead of making a second one.",
      write: true,
      shape: {
        type: z.enum(TYPES),
        title: z.string().describe("A short name, e.g. 'Mara' or 'Launch treatment'."),
        ...nodeFields,
        link_from: z.array(z.string()).optional().describe("Ids of the nodes that feed this one, so the canvas shows the flow.")
      },
      async run(args) {
        let node = await store.addNode(projectId, { type: args.type, title: args.title, status: args.status || "draft", group: args.group, data: pickData(args), linkFrom: args.link_from });
        node = await applyStyle(node, args.style);
        changed("create", node);
        return { id: node.id, type: node.type, title: node.title };
      }
    },
    {
      name: "update_node",
      description: "Change a node. Only the fields you pass change; a text field you pass replaces that whole field, so send the complete new text.",
      write: true,
      shape: { id: z.string(), title: z.string().optional(), ...nodeFields },
      async run(args) {
        const data = pickData(args);
        const patch = { ...(args.title !== undefined ? { title: args.title } : {}), ...(args.status !== undefined ? { status: args.status } : {}), ...(args.group !== undefined ? { group: args.group } : {}), ...(Object.keys(data).length ? { data } : {}) };
        let node = await store.updateNode(projectId, args.id, patch);
        node = await applyStyle(node, args.style);
        changed("update", node, [...Object.keys(data), ...(args.title !== undefined ? ["title"] : []), ...(args.status !== undefined ? ["status"] : []), ...(args.group !== undefined ? ["group"] : [])].join(", "));
        return { id: node.id, type: node.type, title: node.title, updated: true };
      }
    },
    {
      name: "delete_node",
      description: "Remove a node from the canvas, with its links. Shots that named it lose the reference. Only delete what the person asked to remove or a duplicate you made.",
      write: true,
      shape: { id: z.string() },
      async run({ id }) {
        const node = await store.removeNode(projectId, id);
        changed("delete", node);
        return { deleted: node.title };
      }
    },
    {
      name: "link_nodes",
      description: "Draw a link: `from` feeds `to` (a brief feeds a treatment, a script feeds a storyboard).",
      write: true,
      shape: { from: z.string().describe("Id of the node that comes first."), to: z.string().describe("Id of the node it feeds.") },
      async run({ from, to }) {
        await store.addEdge(projectId, { from, to });
        const p = await project();
        const a = p.nodes.find((n) => n.id === from);
        const b = p.nodes.find((n) => n.id === to);
        changed("link", b, `${a.title} → ${b.title}`);
        return { linked: `${a.title} -> ${b.title}` };
      }
    },
    {
      name: "unlink_nodes",
      description: "Remove a link between two nodes.",
      write: true,
      shape: { from: z.string(), to: z.string() },
      async run({ from, to }) {
        const p = await project();
        const a = p.nodes.find((n) => n.id === from);
        const b = p.nodes.find((n) => n.id === to);
        await store.removeEdge(projectId, { from, to });
        changed("unlink", b, `${a?.title} → ${b?.title}`);
        return { unlinked: true };
      }
    },
    {
      name: "arrange_nodes",
      description:
        "Put cards in order on the board and, with `group`, together in one named group. The board places everything by itself, so use this only when the person asks for an order or a grouping. Cards stay in their own area: characters with characters, places with places.",
      write: true,
      shape: {
        ids: z.array(z.string()).min(1).describe("The nodes, in the order they should appear."),
        group: z.string().optional().describe("The group's name. Leave out to change only the order; an empty string takes them out of their group.")
      },
      async run({ ids, group }) {
        const p = await store.arrange(projectId, [{ ids, group }]);
        changed("update", p.nodes.find((n) => n.id === ids[0]), group ? `${ids.length} in ${group}` : `${ids.length} arranged`);
        return { arranged: ids.length, ...(group !== undefined ? { group } : {}) };
      }
    },
    {
      name: "set_scenes",
      description: "Write a script's scenes. `replace` (the default) sets the whole list, in order; `append` adds to the end.",
      write: true,
      shape: { script_id: z.string(), scenes: z.array(sceneShape), mode: z.enum(["replace", "append"]).optional() },
      async run({ script_id, scenes, mode }) {
        const node = await store.setScenes(projectId, script_id, scenes, mode || "replace");
        changed("update", node, `${node.data.scenes.length} scene${node.data.scenes.length === 1 ? "" : "s"}`);
        return { id: node.id, scenes: node.data.scenes.map((s, i) => ({ number: i + 1, id: s.id, heading: s.heading })) };
      }
    },
    {
      name: "upsert_shots",
      description:
        "Add shots to a storyboard, or change shots it has (pass their id). Name each shot's characters and location by title: the bible supplies how they look. `append` (the default) adds new shots at the end; `replace` sets the whole list in order.",
      write: true,
      shape: { storyboard_id: z.string(), shots: z.array(shotShape), mode: z.enum(["append", "replace"]).optional() },
      async run({ storyboard_id, shots, mode }) {
        const p = await project();
        const { node, shotIds } = await store.upsertShots(projectId, storyboard_id, shots.map((s) => shotInput(p, s)), mode || "append");
        changed("update", node, `${shotIds.length} shot${shotIds.length === 1 ? "" : "s"}`);
        return { id: node.id, total_shots: node.data.shots.length, shots: node.data.shots.filter((s) => shotIds.includes(s.id)).map((s) => ({ id: s.id, title: s.title })) };
      }
    },
    {
      name: "remove_shots",
      description: "Take shots off a storyboard by id.",
      write: true,
      shape: { storyboard_id: z.string(), shot_ids: z.array(z.string()) },
      async run({ storyboard_id, shot_ids }) {
        const node = await store.removeShots(projectId, storyboard_id, shot_ids);
        changed("update", node, `removed ${shot_ids.length} shot${shot_ids.length === 1 ? "" : "s"}`);
        return { id: node.id, total_shots: node.data.shots.length };
      }
    },
    {
      name: "find_assets",
      description: "Search the project's image library by name, tag or the prompt an image was made from, or list the images a node uses. You cannot see the images themselves.",
      shape: { query: z.string().optional(), node_id: z.string().optional().describe("Only images this node uses or that were made for it.") },
      async run({ query, node_id }) {
        const p = await project();
        const title = new Map(p.nodes.map((n) => [n.id, n.title]));
        const q = String(query || "").trim().toLowerCase();
        const assets = (await listAssets(projectId)).filter((a) => {
          const uses = assetUses(p, a.id);
          if (node_id && !uses.some((u) => u.nodeId === node_id) && a.recipe?.nodeId !== node_id) return false;
          return !q || [a.name, ...a.tags, a.recipe?.prompt || ""].join(" ").toLowerCase().includes(q);
        });
        return {
          total: assets.length,
          images: assets.slice(0, 40).map((a) => ({
            id: a.id,
            name: a.name,
            tags: a.tags,
            made_from_a_pack: Boolean(a.recipe),
            used_in: [...new Set(assetUses(p, a.id).map((u) => title.get(u.nodeId)))]
          }))
        };
      }
    },
    {
      name: "attach_asset",
      description: "Use an image already in the library: as a reference on a character, location or style, as a tile on a moodboard, or as a shot's frame (pass shot_id). Reuse before asking for a new image to be made.",
      write: true,
      shape: { asset_id: z.string(), node_id: z.string(), shot_id: z.string().optional() },
      async run({ asset_id, node_id, shot_id }) {
        if (!isAssetId(asset_id)) throw new SlateError("asset_not_found", "That is not an image id. Use find_assets to get one.");
        const node = await store.attachAsset(projectId, { assetId: asset_id, nodeId: node_id, shotId: shot_id });
        changed("update", node, "image attached");
        return { attached: true, node: node.title };
      }
    },
    {
      name: "compile_pack",
      description:
        "The prompt pack for a character, location or style (its reference sheet) or for one storyboard shot: the exact text a generator would get, what is missing from the bible, whether the slot already has an image that is still current, and whether the library already holds a match.",
      shape: { node_id: z.string(), shot_id: z.string().optional() },
      async run({ node_id, shot_id }) {
        const p = await project();
        const pack = compilePack(p, node_id, shot_id);
        if (!pack) throw new SlateError("no_pack", "Only characters, locations, styles and storyboard shots have a prompt pack. For a shot, pass storyboard id and shot_id.");
        const assets = await listAssets(projectId);
        const node = p.nodes.find((n) => n.id === node_id);
        const current = shot_id ? assets.find((a) => a.id === node.data.shots.find((s) => s.id === shot_id)?.frameAssetId) : null;
        const matches = matchAssets(pack, assets);
        return {
          title: pack.title,
          prompt: pack.prompt,
          avoid: pack.negative,
          reference_images: pack.refAssetIds.length,
          missing_looks: pack.missing.map((m) => `${m.title} (${m.type}) has no look written`),
          ...(shot_id ? { frame: frameState(pack, current) } : {}),
          already_in_library: { exact: matches.exact.map((a) => a.id), similar: matches.near.map((a) => a.id) }
        };
      }
    }
  ].map((tool) => ({
    ...tool,
    // A turn's first write takes the undo snapshot, whichever tool it is.
    run: tool.write
      ? async (args) => {
          await beforeWrite();
          return tool.run(args);
        }
      : tool.run
  }));
}

export const TOOL_NAMES = projectTools({ projectId: "p_0000000000" }).map((t) => t.name);
/** The names Claude Code knows the tools by: what the chat pre-approves, and nothing else. */
export const allowedToolNames = () => TOOL_NAMES.map((name) => `mcp__${TOOL_SERVER}__${name}`);

/** What a tool hands back to Claude. A refusal is a result too: it says what to do instead. */
async function answer(run, args) {
  try {
    const result = await run(args);
    return { content: [{ type: "text", text: typeof result === "string" ? result : JSON.stringify(result) }] };
  } catch (error) {
    if (!(error instanceof SlateError)) console.error("[slate] chat tool failed:", error);
    return { content: [{ type: "text", text: error instanceof SlateError ? error.message : "That didn't work: Slate hit an error it did not expect." }], isError: true };
  }
}

/** The in-process tool server for one project's turn. `sdk` is the Agent SDK module (or a fake in tests). */
export function buildToolServer({ sdk, projectId, onChange, beforeWrite }) {
  const tools = projectTools({ projectId, onChange, beforeWrite });
  return sdk.createSdkMcpServer({
    name: TOOL_SERVER,
    version: "1.0.0",
    alwaysLoad: true,
    tools: tools.map((t) => sdk.tool(t.name, t.description, t.shape, (args) => answer(t.run, args)))
  });
}
