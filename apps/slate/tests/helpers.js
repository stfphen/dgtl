// Shared by the tests: a throwaway home for Slate's data, and real (tiny) images.

import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

/**
 * Point Slate at a scratch folder and keep Finder closed. Call it before the
 * first store or asset call: the paths are read from the environment each time.
 */
export function scratchHome(tag) {
  const root = mkdtempSync(path.join(os.tmpdir(), `slate-${tag}-`));
  process.env.SLATE_DATA_DIR = path.join(root, "data");
  process.env.SLATE_EXPORT_DIR = path.join(root, "exports");
  process.env.SLATE_NO_REVEAL = "1";
  return root;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(body) >>> 0);
  return Buffer.concat([length, body, crc]);
}

/** A valid 1×1 PNG of one colour. A different colour is a different file, so a different library id. */
export function png(r = 0, g = 0, b = 0) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0);
  header.writeUInt32BE(1, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  const pixels = zlib.deflateSync(Buffer.from([0, r, g, b]));
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", pixels), chunk("IEND", Buffer.alloc(0))]));
}

export async function collect(iterable) {
  const events = [];
  for await (const event of iterable) events.push(event);
  return events;
}

/**
 * A project to test against, built without the store: one style, two
 * characters, a location, and a storyboard whose first shot shows Mara in the mill.
 */
export function sampleProject() {
  const node = (id, type, title, data) => ({ id, type, title, status: "draft", x: 0, y: 0, data, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" });
  return {
    v: 1,
    id: "p_0123456789",
    title: "Night Shift",
    kind: "music-video",
    logline: "",
    rev: 1,
    nodes: [
      node("n_brief", "brief", "Brief", { body: "## The idea\n\nA night in the mill." }),
      node("n_style", "style", "Film look", { description: "", look: "35mm film still, teal and amber", negative: "text, watermarks", refAssetIds: [] }),
      node("n_mara", "character", "Mara", { role: "Lead", description: "", look: "Shaved head, scar through the left eyebrow", wardrobe: "Charcoal bomber", voice: "", refAssetIds: [] }),
      node("n_ode", "character", "Ode", { role: "Rival", description: "", look: "Tall, silver braids", wardrobe: "", voice: "", refAssetIds: [] }),
      node("n_mill", "location", "The mill", { description: "", look: "Gutted textile mill, shafts of late sun", refAssetIds: [] }),
      node("n_board", "storyboard", "Board", {
        note: "",
        aspect: "16:9",
        styleId: null,
        shots: [
          { id: "sh_one1", title: "Arrival", action: "She steps in from the rain", camera: "Wide, low angle", durationSec: 3, characterIds: ["n_mara"], locationId: "n_mill", sceneId: null, frameAssetId: null },
          { id: "sh_two2", title: "", action: "She looks up", camera: "", durationSec: 2, characterIds: ["n_mara"], locationId: "n_mill", sceneId: null, frameAssetId: null }
        ]
      })
    ],
    edges: [{ id: "e_1", from: "n_brief", to: "n_board" }]
  };
}
