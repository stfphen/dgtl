# Sample Forge: Claude Instructions

A local Mac app for one person on one Mac. A native window (`native/SampleForgeApp.swift`) wraps a
local Node server (`server/server.mjs`); all audio work runs in the page, in Web Audio, from pure
engine modules in `lib/engine/` that the Node tests run too. Read `README.md` first.

## This repository is Sample Forge's home

`stfphen/sample-forge` (private) has been authoritative since 2026-12-14, when it was split out of
the DGTL monorepo (`stfphen/dgtl`) with its history. dgtl keeps a read-only mirror at
`apps/sample-forge`, refreshed from here by dgtl's `tools/sync-sample-forge.sh`.

**If you are reading this inside the dgtl monorepo, you are in the mirror.** Make the change in a
clone of `stfphen/sample-forge` (`~/Code/sample-forge` on the owner's Mac), merge it here, then sync
the mirror in a dgtl PR. Never edit the mirror first: the next sync overwrites it.

## Rules

- **The owner's library is live.** `~/.sample-forge` (references, analyses, recipes) and
  `~/Music/Sample Forge` (exports) belong to the owner. Never read from, write to or test against
  them. Use `npm run dev` (port 8796, a throwaway `.sample-forge/` here), and launch a test build by
  running its binary with `SAMPLE_FORGE_PORT` (not 8795), `SAMPLE_FORGE_DATA_DIR` and
  `SAMPLE_FORGE_EXPORT_DIR` set to scratch folders. Check first that the installed app isn't running.
- **Never test opening a file with `open -b io.dgtl.sample-forge`.** It goes to whichever registered
  build macOS picks, usually the owner's running app. A launch from `open` gets no shell
  environment either, so a cold one uses the live library and truncates its `server.log`. Relabel a
  test build first: move it out of `/tmp` (LaunchServices won't launch apps there), then use
  PlistBuddy to give it its own `CFBundleIdentifier` and an `LSEnvironment` with a free
  `SAMPLE_FORGE_PORT` and scratch `SAMPLE_FORGE_DATA_DIR`/`SAMPLE_FORGE_EXPORT_DIR`. Re-sign it
  (`codesign --force --sign -`), `lsregister -f` it, `open -b` that ID, and `lsregister -u` it
  when done.
- **Nothing leaves the Mac.** Reference audio is read and rendered locally; nothing is uploaded, and
  the app has no keys or accounts. The server listens on 127.0.0.1 only, behind Host, Origin and
  session-cookie checks.
- **Never import from a dgtl checkout.** `ui/dgtl-tokens.css` is a pinned copy of dgtl's
  `platform/app/dgtl-tokens.css`. `tests/brand.test.js` compares the two when `DGTL_REPO` points at a
  dgtl checkout (or in dgtl's mirror) and skips otherwise.
- **Brand: tokens only.** Black and gold (`#F0CF50`), Manrope (shipped in `assets/fonts/`).
  `ui/forge.css` carries no hex literals. Gold marks the primary action, the focus ring, the playhead
  and the eyebrow; states use the functional palette. The brand test enforces this.
- **A recipe always renders the same audio.** Samples are stored as recipes, not audio, so a change
  to the engine that alters how an existing recipe sounds breaks the owner's library. Version the
  recipe instead, and keep old versions rendering.
- **`Sample Forge.app`, `node_modules/`, `ui/dist/`, `dist/` and `.sample-forge/` are local and
  gitignored.** `build:app` bakes this folder's absolute path and the `node` that built it into
  `Info.plist`, so rebuild after a pull that touches `native/` or after moving the folder. To give
  Sample Forge to another Mac, `npm run build:dmg` makes a self-contained app in
  `dist/Sample-Forge-<version>.dmg` (its own universal node, not notarized).

## Before marking work complete

Report the exact commands and their output:

- `npm test`, with the pass count (114: 112 pass, and two skip: the token drift without `DGTL_REPO`,
  and the Basic Pitch model run without `SAMPLE_FORGE_MODEL_TEST=1`). Run the model test when you
  touch `lib/engine/pitch.js` or `notes.js`. Run
  `DGTL_REPO=~/dgtl-main npm test` when you change `ui/dgtl-tokens.css`.
- For a UI or `native/` change, also run `npm run build:app` and open the built app (the safe way,
  above). For a change to what the server loads, also run `npm run build:dmg` and open the app
  inside the mounted image.
- CI (`.github/workflows/test.yml`) runs `npm test` on Ubuntu; it must be green before merging.
