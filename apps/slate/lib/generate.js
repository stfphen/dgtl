// The seam for an image generator. Slate v1 ships none: it compiles the prompt
// pack, you make the picture wherever you like, and drop it back onto the pack.
//
// A provider added here later gets exactly what a person gets today, and what
// it returns goes through the same door as a dropped file (addAsset, attach,
// stampRecipe), so the library's "already made" check covers it for free:
//
//   generate({ pack, references }) -> { bytes: Uint8Array, name: string }
//     pack        from lib/shared/prompts.js: prompt, negative, hash, kind
//     references  [{ asset, bytes }] the bible's reference images, in pack order
//
// A provider's key belongs in the data dir (never the repo, never the page),
// the way the Culture Engine keeps its keys.

import { SlateError } from "./errors.js";

export const PROVIDERS = {
  none: {
    id: "none",
    label: "No generator",
    available: false,
    async generate() {
      throw new SlateError("no_generator", "Slate doesn't generate images yet. Copy the pack, make the image elsewhere and drop it here.", 501);
    }
  }
};

export const activeProvider = () => PROVIDERS.none;
