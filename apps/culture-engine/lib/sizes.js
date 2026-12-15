// Culture Engine — the sizes a graphic goes out in.
//
// A size is how a graphic is drawn out, not another graphic: the same copy,
// template and photo on a different canvas. So no size is stored. Every drawn
// graphic can be seen, downloaded and exported in any of them.
//
//   feed    the template pack's own canvas (1080 x 1350, or 1080 x 1080 for
//           the square pack)
//   story   1080 x 1920 (9:16). The top 250px holds the progress bar and the
//           account row, the bottom 340px the reply bar.
//   reel    1080 x 1920 (9:16). The right 160px holds the like, comment and
//           share rail, the bottom 460px the caption, audio line and account
//           row. TikTok lays its interface over the same places.
//
// On a 9:16 canvas the ground (colour, photo, scrim) fills the whole frame and
// the pack's layout is set inside the safe zone (lib/templates/common.js,
// place()), so nothing a reader needs sits under the app's interface.
//
// The safe zones are the DGTL brand kit's (dgtl-social.css: --sc-tall-h,
// --sc-margin, --sc-story-*, --sc-reel-*), copied by hand like the tokens.
// tests/culture-sizes.test.js pins them to the kit when the DGTL monorepo is
// in reach. If Instagram moves its interface, the kit changes first.

import { CultureError } from "./store.js";

export const DEFAULT_SIZE = "feed";

const TALL = { width: 1080, height: 1920 };
const MARGIN = 72;

export const SIZES = [
  { key: "feed", name: "Feed", ratio: "", use: "Feed posts and carousels, on the template pack's own canvas." },
  { key: "story", name: "Story", ratio: "9:16", use: "Stories.", ...TALL, safe: { top: 250, right: MARGIN, bottom: 340, left: MARGIN } },
  { key: "reel", name: "Reel", ratio: "9:16", use: "A Reel or TikTok still, or a frame to cut into one.", ...TALL, safe: { top: 220, right: 160, bottom: 460, left: MARGIN } }
];

export const SIZE_KEYS = SIZES.map((size) => size.key);

/** The size a key names. Nothing given is the feed size; a name that is not a size is an error, not a silent feed render. */
export function sizeFor(key) {
  if (key === undefined || key === null || key === "") return SIZES[0];
  const size = SIZES.find((s) => s.key === String(key).toLowerCase());
  if (!size) throw new CultureError("invalid_size", `Sizes are ${SIZE_KEYS.join(", ")}. "${String(key).slice(0, 40)}" is not one of them.`, 400);
  return size;
}

/**
 * A list of sizes from a request (an array, or "feed,story"), in the order
 * SIZES lists them, each once. Nothing given is the fallback.
 */
export function sizesFrom(value, fallback = [DEFAULT_SIZE]) {
  const asked = (Array.isArray(value) ? value : String(value ?? "").split(",")).map((v) => String(v).trim()).filter(Boolean);
  if (!asked.length) return [...fallback];
  const keys = new Set(asked.map((key) => sizeFor(key).key));
  return SIZE_KEYS.filter((key) => keys.has(key));
}

/** The canvas a size draws on for a pack: the pack's own for feed, the size's own otherwise. */
export function canvasOf(size, pack) {
  return size.safe ? { width: size.width, height: size.height } : { width: pack.WIDTH, height: pack.HEIGHT };
}

/** What the workspace and the MCP tools show of the sizes, for one pack. */
export function sizesView(pack) {
  return SIZES.map((size) => ({ key: size.key, name: size.name, ratio: size.ratio, use: size.use, ...canvasOf(size, pack) }));
}
