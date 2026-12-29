# DGTL Remix: Claude Instructions

A local Mac app for one person on one Mac: two decks, stems split with Demucs, and a mashup
synced, mixed and mastered with ffmpeg. A native window (`native/DGTLRemixApp.swift`) wraps a
local Node server (`server/server.mjs`). The server runs ffmpeg and a Python worker
(`worker/remix_worker`, in `.venv`) in background jobs. Read `README.md` first.

## This repository is DGTL Remix's home

`stfphen/dgtl-remix` (private) was forked from `stfphen/sample-forge` at `3b5ca8c` on 2026-12-15,
keeping Sample Forge's history. dgtl keeps a read-only mirror at `apps/dgtl-remix`, refreshed from
here by dgtl's `tools/sync-dgtl-remix.sh`.

**If you are reading this inside the dgtl monorepo, you are in the mirror.** Make the change in a
clone of `stfphen/dgtl-remix` (`~/Code/dgtl-remix` on the owner's Mac), merge it here, then sync
the mirror in a dgtl PR. Never edit the mirror first: the next sync overwrites it.

The `upstream` remote points at `stfphen/sample-forge` for reading only (its push URL is
`DISABLED`). Never push to it. Port a Sample Forge fix by cherry-picking it here.

## Rules

- **The owner's library is live.** `~/.dgtl-remix` (tracks, stems, the model) and
  `~/Music/DGTL Remix` (mashups) belong to the owner. Never read from, write to or test against
  them. Use `npm run dev` (port 8804, a throwaway `.dgtl-remix/` here). To launch a test build, run
  its binary with `DGTL_REMIX_PORT` (not 8803), `DGTL_REMIX_DATA_DIR` and `DGTL_REMIX_EXPORT_DIR`
  set to scratch folders. Check first that the installed app isn't running.
- **Its ports are 8803, and 8804 for `npm run dev`.** The other DGTL Mac apps run beside it: the
  Culture Engine on 8791, DGTLize on 8793, Sample Forge on 8795 (dev 8796), Slate on 8797 (dev
  8798), DGTL Studio on 8799 and DGTL Foundry on 8801. DGTL Remix shared Slate's ports until
  2026-12-21 and DGTL Studio's until 2026-12-28, and each time the two couldn't be open at once.
  Don't move onto a port another of them uses.
- **Nothing leaves the Mac, except a link the owner pastes.** No keys, no accounts, no uploads. The
  only network use is yt-dlp fetching a pasted YouTube link and Demucs downloading its model once.
  The server listens on 127.0.0.1 only, behind Host, Origin and session-cookie checks.
- **Never a shell.** Run ffmpeg and the worker with argv lists (`lib/tools.js`). A link reaches
  yt-dlp only as the canonical URL `lib/links.js` rebuilds from the video id. Keep both true.
- **YouTube is for audio the owner has rights to use.** The UI says so. Don't add playlist,
  channel or batch downloads, other sites, or anything that shares or uploads a mashup. The copy
  given to other people (`native/build-dmg.sh`) leaves links and yt-dlp out. Keep it that way.
- **The worker's pins are load-bearing.** The owner's Mac is Intel: torch 2.2.2 is the last torch
  with x86_64 macOS wheels, and it needs numpy 1.x and Python ≤3.12. `setup-worker.sh` picks
  `python3.12` and then `python3.11` by name. Don't loosen this to "3.11 or newer": `python3.15`
  is installed on that Mac.
- **Never import from a dgtl checkout.** `ui/dgtl-tokens.css` is a pinned copy of dgtl's
  `platform/app/dgtl-tokens.css`. `tests/brand.test.js` compares the two when `DGTL_REPO` points
  at a dgtl checkout (or in dgtl's mirror), and skips otherwise.
- **Brand: tokens only.** Black and gold (`#F0CF50`), Manrope (shipped in `assets/fonts/`).
  `ui/remix.css` carries no hex literals. Gold marks the primary action (Generate mashup), the
  focus ring, the playhead and the eyebrow. The master deck and toggles use the neutral ladder,
  and states use the functional palette. The brand test enforces this.
- **`DGTL Remix.app`, `.venv/`, `node_modules/`, `ui/dist/`, `dist/`, `build/` and `.dgtl-remix/`
  are local and gitignored.** `build:app` bakes this folder's path, `node`, the worker's Python and ffmpeg into
  `Info.plist`, so rebuild after a pull that touches `native/` or after moving the folder.

## Before marking work complete

Report the exact commands and their output:

- `npm test`, with the pass count (41 pass, 2 skip: the token-drift test without `DGTL_REPO`, and
  the Demucs test). Run `DGTL_REPO=~/dgtl-main npm test` when you change `ui/dgtl-tokens.css`.
- `npm run test:worker` when you change `worker/` or `requirements.txt`.
- For a UI or `native/` change, also run `npm run build:app` and open the built app the safe way
  (above).
- CI (`.github/workflows/test.yml`) runs `npm test` on Ubuntu with apt's ffmpeg. It must be green
  before merging.
