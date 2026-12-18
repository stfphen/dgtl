# DGTLize: Claude Instructions

A local Mac app for one person on one Mac. A native window (`native/DGTLizeApp.swift`) wraps a local
Python server (`dgtlize/server.py`) that cuts up to 50 clips to a song with numpy, OpenCV and ffmpeg,
and exports MP4 plus `.otio` and FCP7 XML timelines. Read `README.md` first.

## This repository is DGTLize's home

`stfphen/dgtlize` (private) has been authoritative since 2026-12-13, when it was split out of the
DGTL monorepo (`stfphen/dgtl`) with its history. dgtl keeps a read-only mirror at `apps/dgtlize`,
refreshed from here by dgtl's `tools/sync-dgtlize.sh`.

**If you are reading this inside the dgtl monorepo, you are in the mirror.** Make the change in a
clone of `stfphen/dgtlize` (`~/Code/dgtlize` on the owner's Mac), merge it here, then sync the mirror
in a dgtl PR. Never edit the mirror first: the next sync overwrites it.

## Rules

- **Nothing leaves the Mac.** Clips are read where they are; nothing is uploaded, and the app has no
  keys or accounts. Keep it that way: no network calls beyond 127.0.0.1 (its own server, and
  ClipVault's API when ClipVault is open).
- **ClipVault is read-only to DGTLize.** `dgtlize/clipvault.py` makes GET calls to ClipVault's API and
  opens its `index.sqlite` with `mode=ro`, a fresh connection per query. Never write to either, and never
  call `GET /api/studio/projects/{slug}`: it creates and deletes symlinks in ClipVault's workspaces. The
  page can't reach ClipVault (its CORS allows only its own dev UI), so the server proxies every call.
- **Sample Forge is read-only to DGTLize.** `dgtlize/sampleforge.py` lists its exports and reads its
  `library.json`; never write to `~/.sample-forge` or `~/Music/Sample Forge`. A song goes to Sample Forge
  only as `open -b io.dgtl.sample-forge <file>`, which Sample Forge handles itself. Never try that against
  the owner's Sample Forge: relabel a test build (its own `CFBundleIdentifier`, `LSEnvironment` pointing
  at scratch folders and another port, outside `/tmp`) and set `SAMPLE_FORGE_BUNDLE_ID` to it. The Sound controls
  (`dgtlize/sound.py`) port Sample Forge's master chain (`lib/engine/graph.js` `buildMaster`, `dsp.js`
  `makeImpulse`) to ffmpeg: keep the names, ranges and formulas in step with Sample Forge's, and bump
  `sound.VERSION` when a formula changes. The processed song is the one file every stage uses, and its
  beat map is the original's moved by the pitch and the looping, never detected again.
- **The montage cut is in the cutting.** The montage engine (`director.py`, `render.py`) draws hard
  cuts and one constant speed per shot; no grades, flashes, transitions or speed ramps there.
- **Effects live in the Transition tab only** (`dgtlize/transition.py`, `ui/transition.js`): one
  designed move between two clips, exported on its own. Add a move there, one at a time and built
  from what the footage does (its motion, its light), each checked on real clips before it ships.
  Never feed transitions back into the montage.
- **Never import from a dgtl checkout.** `ui/dgtl-tokens.css` is a pinned copy of dgtl's
  `platform/app/dgtl-tokens.css`. `tests/test_brand.py` compares the two when `DGTL_REPO` points at a
  dgtl checkout (or in dgtl's mirror) and skips otherwise.
- **Brand: tokens only.** Black and gold (`#F0CF50`), Manrope (shipped in `ui/fonts/`). The app's own
  stylesheets carry no hex literals, and the renderer's gold is read from the token file; a test
  enforces both. Gold marks the primary action, the chosen pace and brand moments; states use the
  functional palette.
- **OpenCV stays below 5** (`requirements.txt`): 5.x dropped the Haar face cascades the analysis uses.
- **CapCut draft export was decided against** (dgtl `brain/50-Audit-Log/52-Decision-Log.md`,
  2026-12-13). The handoff is OTIO and FCP7 XML; see `docs/capcut-and-handoff.md`.
- **`DGTLize.app`, `.venv/` and `.dev-data/` are local and gitignored.** The build bakes this
  folder's absolute path into `Info.plist`, so rebuild after moving the folder.
- **`native/build-dmg.sh` is the only build that leaves this Mac.** Its app sets `DZSelfContained`
  and runs only its own Python, code and ffmpeg (paths relative to `Contents/Resources`), so keep
  the launcher from reaching for `DGTLIZE_HOME`, Homebrew or `.venv` in that mode. Its downloads are
  pinned by version and SHA-256; when `requirements.txt` moves, update the pins and checksums at the
  top of the script (it refuses to build until they match). The DMG and `build/` stay out of git.

## Before marking work complete

Report the exact commands and their output:

- `.venv/bin/python -m unittest discover -s tests -t tests`, with the pass count (123, about 3.5 minutes;
  the token-drift test skips without `DGTL_REPO`). Run `DGTL_REPO=~/dgtl …` when you change `ui/dgtl-tokens.css`.
- For a UI or `native/` change, also run `bash native/build-app.sh` and open the app.
- For a change to `native/build-dmg.sh`, or to how the self-contained launcher finds things, build
  the Intel DMG (`DGTLIZE_DMG_ARCH=x86_64`) and run the suite with its bundled Python and
  `DGTLIZE_FFMPEG` set to its bundled ffmpeg, then open a relabelled copy on its own port and data
  folder. Never install a test build over `/Applications/DGTLize.app`.
- CI (`.github/workflows/test.yml`) runs the same suite on Ubuntu; it must be green before merging.
