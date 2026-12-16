---
title: 51 · Project Timeline
type: log
tags: [audit]
status: living
updated: 2026-12-16
---

# Project Timeline

Chronological history, reconstructed from repo docs + git. **Append newest entries at the top.**
Dates are from doc timestamps / commit themes; treat older "status" claims as point-in-time snapshots.

## 2026-12
- 2026-12-16 — **Culture Engine mirror synced to stfphen/culture-engine `c25fbd0`: the `neon_block` template pack** (branch `claude/culture-engine-sync-c25fbd0`). This brings in stfphen/culture-engine#17 and #18, the two merges since `bdcf691`. #17 adds `neon_block` (`lib/templates/neonBlock.js`), a club-flyer look for a dark brand with one hot accent: two soft glows on the ground, heavy headlines that close on the accent, the series pill and the slide numbers in a gradient, a Flood layout that turns the ground to the accent, and a Marquee band that repeats `brand.band` between four-point stars. It has no photo layouts. The gradient runs from `colors.accent` to a new `colors.accent2`; unset, `accent2` is the accent, so the other desks draw as before. No built-in desk uses the pack: an imported desk does, and its draft can now carry `colors.accent2`, `colors.onAccent` and `band`. #18 fixes long headlines in that pack: the headline closes on its last sentence only when that sentence is short (four words at most and no more than half the headline), else on its last word; a headline that does not fit at the smallest size is set smaller and up to three lines deeper before it is cut; and a carousel slide with no heading sets its body large. The task was briefed for `c648ec0` (#15), which the mirror already held through #85, so the owner chose `c25fbd0`, upstream main, instead. Synced with `tools/sync-culture-engine.sh` from a fresh GitHub clone, not `~/Code/culture-engine`, which is the live app's checkout: 8 files, +482/−10, the same diffstat as `bdcf691..c25fbd0` upstream. The mirror's tree equals upstream's (`fd60d55`), and `git diff --check` is clean. In the mirror, `npm ci && npm test` passes 296/296 with nothing skipped, the brand-kit drift tests and the story and reel safe-zone pin included. The count is unchanged (#17 adds the pack to the existing sizes tests, not a new test), so the root `CLAUDE.md` table stands. Upstream CI was green on `c25fbd0`. Neither the live clone nor the installed app was touched.
- 2026-12-15 — **Culture Engine mirror synced to stfphen/culture-engine `bdcf691`: the Chat tab can work the open desk** (branch `claude/culture-engine-chat-tools-sync`). stfphen/culture-engine#2 had stayed open since 2026-12-12 and had fallen into conflict with main. It was brought up to date by merging main into it, with one conflict in README's test list, where both sides were kept. Upstream CI passed, and it was merged on the owner's word as `7851758`. That gives the chat seven of the open desk's tools as well as WebSearch (`lib/chatTools.js`, run in-process and pinned to the desk): it can import a link, package a story, and rewrite captions on graphics still in Review. It has no approve, reject, export, post, source, desk, design-system, font or pull tool (decision dated 2026-12-12). The sync also brings in #11 (DMTV's `grain_poster` pack), #14 (Wellcome Collection photos, licence checked per image) and #15 (story and reel sizes for every drawn graphic). #15 merged while #2's CI was running, so `7851758` is the first commit that holds both. The first sync, to `7851758`, failed this repo's `git diff --check` gate. The cause was trailing spaces in `assets/fonts/anton/OFL.txt` (from #11) and a blank line at the end of `tests/chat.test.js` (from #2). The mirror can't be edited by hand, so #16 fixed both upstream, whitespace only, and was merged on the owner's word as `bdcf691`. The mirror was then re-synced. Each sync used a fresh GitHub clone, not `~/Code/culture-engine`, which is the live app's checkout. The mirror's tree equals upstream's (`8f413f3`), and `git diff --check` against main is clean. In the mirror, `npm test` passes 296/296 with nothing skipped, the three brand-kit drift tests included. The root `CLAUDE.md` rule, the Decision Log and Known Issues no longer say the chat is web search only. Known gap: Stop during a chat import still lands graphics in Review, but the Review count refreshes only on the next desk load. The installed app has not been updated to `7851758` (#2) or later.
- 2026-12-14 (night) — **DGTLize mirror synced to stfphen/dgtlize `d391013`: Sound controls and Sample Forge loops (#2), a Transition tab (#3), and songs sent to Sample Forge (#4)** (branch `claude/dgtlize-mirror-sync-d391013`). #2 adds Sound controls (pitch, tone, space, echo, drive, crush, width) that port Sample Forge's master chain to ffmpeg in `sound.py`. They run once per setting, and the cut, the preview, the MP4 and the timelines all use that one processed file. Pitch is varispeed, so the beat map is moved rather than detected again. Sample Forge's exported loops can be chosen as the song through `sampleforge.py`, which only reads Sample Forge's folders. #3 adds the Transition tab (`transition.py`, `ui/transition.js`, and the `python -m dgtlize transition` CLI). It makes one designed move from clip A into clip B (X-ray flash, speed ramp or datamosh) and exports it alone to `Transitions/` with a `.json` sidecar. The montage stays hard cuts. #3 and #2 conflicted in `server.py`'s session loader and in the docs; #2 merged `main` and kept both. #4 replaces "show the song in Finder" with `open -b io.dgtl.sample-forge <song>`. That relies on stfphen/sample-forge#1, which adds a file Sample Forge is opened with as a reference. Its hand-off was tested only between relabelled builds. The owner's direction is in [[52-Decision-Log]]. Synced with `tools/sync-dgtlize.sh ~/Code/dgtlize`: 17 files, +2994/−59, the same files and diffstat as `f32d429..d391013` upstream. Results: in the mirror, `.venv/bin/python -m unittest discover -s tests -t tests` ran 123 tests in 148 s, OK, nothing skipped. Run verbosely, `test_brand` shows `test_tokens_are_the_platform_copy` passing. Upstream CI was green on #2, #3 and #4 and on `main` at `5948aeb`. `/Applications/DGTLize.app` was restarted onto `d391013`. None of the three touched `native/` or `requirements.txt`, so no rebuild was needed. `CLAUDE.md` and [[53-Known-Issues]] now describe the Transition tab and the Sample Forge hand-off, and give 123 tests.
- 2026-12-14 (night) — **Culture Engine mirror landed and synced to stfphen/culture-engine `707d4a8`** (branch `claude/culture-engine-mirror-sync`, which carries #73). #73, which made `apps/culture-engine/` a mirror and added `tools/sync-culture-engine.sh`, had stayed open since 2026-12-12. This branch merges main into it, keeping the DGTLize and Sample Forge mirror text beside it. Then it syncs from a fresh GitHub clone, not from `~/Code/culture-engine`: that clone is the live app's checkout and sits at `8c42dc4`. `707d4a8` is the merge of stfphen/culture-engine#12, which added six photo sources (Pexels, Pixabay, the Smithsonian, the Cleveland Museum of Art, The Met, NASA) and per-template layouts. It sits on top of #1 and #3–#10 (gallery wall, desk scoring, the advisor gate, following, the capture extension, finished-graphic import, video links). The staged mirror's tree equals upstream's (`0e2f890`). In the mirror, `npm test` passes 262/262 with nothing skipped, the two token-drift tests included. The installed app still runs `8c42dc4` until its clone is updated.
- 2026-12-14 — **Slate built, then split into its own repository: a local Mac app for content strategy, planning and preproduction; `apps/slate/` is its mirror** (branch `claude/dgtl-content-strategy-app-5659c6`). The owner asked for a simple DGTL-branded workspace to brain-dump campaigns, proposals and creator or artist strategies and turn them into first-draft planning assets (treatments, scripts, storyboards, moodboards), with a chat that builds them, a node canvas joining every layer, and a way to keep characters consistent without regenerating them. The owner chose the name, prompt packs over an in-app generator, direct chat edits with undo, and its own private repo with a mirror here.
  - **Shape.** Built like Sample Forge: a Swift window (`native/`) around a Node server on 127.0.0.1 (host, origin and session-cookie guards, a CSP with no inline code) and a React page. Port 8797, data in `~/.slate` (one folder of JSON per project), exports in `~/Documents/Slate`. The canvas is React Flow, themed through its `--xy-*` variables from the DGTL tokens.
  - **The canvas.** Ten node types in four stage columns: Plan (brief, strategy, note), Write (treatment, script), Bible (character, location, style), Board (moodboard, storyboard). Six project kinds seed a starter graph. Stored links mean "feeds"; the links from bible entries to a storyboard are derived from its shots and drawn dashed.
  - **The bible and prompt packs.** `lib/shared/prompts.js` compiles a pack for every bible entry and every shot: the style's look, the location's look, each character's look and wardrobe, then action and camera, in a fixed order, with each look reused word for word. A pack is hashed (SHA-256 of prompt, negative and sorted reference ids). An image dropped on a pack keeps that recipe, so it reads as current, stale (the bible changed), reused or imported, and the pack lists library images with the same hash or the same cast, set and style before anything is made again. The library is content-addressed, so a file is stored once.
  - **The chat.** The Culture Engine's Agent SDK path on the owner's Claude sign-in, with the same lockdown, plus thirteen in-process tools that read and write the one open project (see the Decision Log). The system prompt carries an index of the project, not its text. The first write of a turn snapshots the project; "Undo this turn" restores it.
  - **Verified.** `npm test` 92/92 in the mirror and in the clone with `DGTL_REPO` (90 + 2 skipped without it); `stfphen/slate`'s first CI run green on Ubuntu; `npm audit --omit=dev` 0. In the browser pane: create, bible, shot packs, current/stale, the same file dropped twice stored once, reuse matching, the timeline view, and one real chat turn that wrote eight changes and was undone. In the built app: the window, canvas, storyboard, library and sign-in status rendered in WebKit, and one real turn ran through the app's own server process. The Open panel, drag and drop from Finder and the confirm dialogs were not driven in the built app (see Known Issues).
  - **Split.** `git subtree split --prefix=apps/slate` at `dd6f08e` (no `--rejoin`), pushed to the new private `stfphen/slate`, cloned at `~/Code/slate`. Upstream `ac5556c` adds its `CLAUDE.md` and Test workflow; `tools/sync-slate.sh` brought that back as the mirror.
- 2026-12-14 (late) — **Sample Forge split into its own repository, `stfphen/sample-forge` (private), with its history; dgtl keeps `apps/sample-forge/` as a mirror** (branch `claude/sync-sample-forge`). The split was done earlier on 2026-12-14 by the "Split Sample Forge into its own repo" session. The first upstream commit, `df77b87`, has the same tree as dgtl's `3d2ccad:apps/sample-forge` (`805c30b`). Upstream `8323917` makes it stand alone, following DGTLize's model:
  - the ignore rules it used to inherit from dgtl's root `.gitignore`;
  - a `DGTL_REPO` override for the token-drift test, which skips in a plain clone, runs in the mirror, and fails on a wrong path;
  - no more `apps/sample-forge` paths in the README, `build-app.sh` or the Swift window;
  - a `CLAUDE.md` that keeps sessions off the owner's live library;
  - a `Test` workflow (Ubuntu, Node 22, `npm test`).

  Upstream then took #79's DMG build (`e349ab6`) and stfphen/sample-forge#1, which takes an audio file opened with the app (Open With, `open -b`) as a reference (`e8772cc`, merged as `3b5ca8c`). This branch adds `tools/sync-sample-forge.sh` (modelled on `tools/sync-dgtlize.sh`) and syncs the mirror to `3b5ca8c`. That is 12 files changed, and no dgtl-only file or line is dropped. The mirror's tree equals upstream's (`7c73f4e`). Checks:
  - In the mirror, `npm test` passes 48/48 with nothing skipped, the token-drift test included.
  - Upstream CI run `49428460509` on `3b5ca8c` is green.

  Upstream work in progress (a theory engine on an unpushed branch) is not in the mirror.

  The installed app no longer runs dgtl's copy. At 19:26 the DGTLize session rebuilt `/Applications/Sample Forge.app` from `~/Code/sample-forge-main`, a worktree of `~/Code/sample-forge` kept on `main` at `3b5ca8c`. A worktree was needed because the main clone is on the `theory-engine` branch. `~/.sample-forge` was backed up first to `~/.sample-forge-backups/`. The server on 8795 runs from that worktree.
- 2026-12-14 — **DGTLize mirror synced to stfphen/dgtlize `f32d429` (the merge of stfphen/dgtlize#1): paces replace vibes, and ClipVault is its read-only library** (branch `claude/sync-dgtlize-paces`). #1 removed Hype, Cinematic and Glitch and every effect (`vibes.py` is gone). In their place are three paces in `pace.py`: Driving, Flowing and Slow burn. The cut is hard cuts with one constant speed per shot. A beam search casts each slot's shot, its in-point and its speed together, and scores how camera moves carry across cuts. Real slow motion comes only from 50 fps+ footage. ClipVault is now DGTLize's file library through `clipvault.py`. It is read-only: GET calls to ClipVault's API while it's open, `index.sqlite` opened with `mode=ro` when it's closed, and never `GET /api/studio/projects/{slug}`, which writes symlinks. You can browse, filter and import from it, and its tags (stars, technical flags, shot size, setting, time of day) steer the cut. Exports can go into a named Project folder. The `.otio`/FCP7 XML timelines now carry each shot's speed, so they are the same edit as the MP4. Only the 9:16 reframe and the visualiser are MP4-only. The owner's direction is in [[52-Decision-Log]]. Sample Forge integration was left out of #1 and waits on the owner's choice: DGTLize could adjust the song itself with ffmpeg, or Sample Forge could get a headless API. Synced with `tools/sync-dgtlize.sh ~/Code/dgtlize`: 23 files, +2419/−871, the same diffstat as #1 upstream. Results: in the mirror, `.venv/bin/python -m unittest discover -s tests -t tests` ran 85 tests in 124 s, OK, nothing skipped. `test_brand` run verbosely shows the token-drift test `test_tokens_are_the_platform_copy` passing. #1's own PR check (`test`) was green. The push run on `f32d429` (`49414667343`) was still in progress when this was written. `CLAUDE.md` and [[53-Known-Issues]] now say paces, ClipVault, 85 tests, and that `/Applications/DGTLize.app` runs `~/Code/dgtlize` (`DZAppRoot`). #1 didn't touch `native/`, so the app needs no rebuild, only a restart to load the new Python.
- 2026-12-14 (later) — **Release gate's Postgres race test made reliable; `main` was red at `36aa911`** (fixed on the Sample Forge DMG branch, PR #79). `platform/tests/passes.pg.test.js` passed all of T-C1..T-C3, then failed the file with an uncaught "terminating connection due to administrator command". The cause is in the `after` hook. `closePassesPool()` awaits `pg-pool`'s `end()`, which in 3.14.0 resolves once it has asked each idle client to close, not once the server has let them go. The forced `drop database … with (force)` that follows can kill a backend still closing, and the pool re-emits that as an `'error'` with no listener. It depends on timing: the same platform code passed at `bdb44fb` and failed twice in a row at `36aa911` (#76/#78 touched nothing in `platform/`). The fix waits, up to 5 s, for `pg_stat_activity` to show no sessions on the throwaway database before dropping it. Verified against a local Postgres 16. A standalone probe crashed 5 of 25 times with an immediate forced drop and 0 of 25 with the wait. The patched test passed 10 runs in a row and 40 under load, with no leftover databases. `npm test` passed 688/688 (the Postgres tests included) and `npm run build` exited 0.
- 2026-12-14 — **Sample Forge can be given away as a DMG: `npm run build:dmg`** (branch `claude/forge-sample-dmg-installer-f8738d`). The `build:app` bundle only works on the Mac that built it: its Info.plist points at the checkout and at that Mac's node, and its binary is single-architecture. `native/build-dmg.sh` builds a self-contained `Sample Forge.app` instead. The server, `lib/`, the built UI and the fonts go in `Contents/Resources/app`, with no `node_modules` and no UI sources. A universal node 22.9+ goes in `Contents/MacOS`: here that's the nodejs.org installer's `/usr/local/bin/node` v22.18.0, because nvm's is Intel-only. The Swift window is compiled for arm64 and x86_64 and joined with `lipo`. The bundle is signed ad hoc without `--deep`, so node keeps the Node.js Foundation's signature. The output is `dist/Sample-Forge-0.1.0.dmg` (51 MB, ULMO), holding the app, an Applications shortcut and "Open me first.txt" with the Gatekeeper steps. Three code changes make the bundle work. `build-ui.mjs` imports esbuild only when it builds. The app sets `SAMPLE_FORGE_PREBUILT_UI=1` for the bundled code, so the server never rebuilds inside the bundle. The server's main-module check compares real paths, so a translocated or symlinked launch still starts. The Swift side prefers `Contents/Resources/app` and the bundled node, and skips the `node_modules` check for them. The icon code moved to `native/make-icon.sh`, shared by both builds. Verified: `npm test` 45/45. `npm run build:app` builds, runs the checkout with nvm's node, and rebuilds a stale UI on start. The DMG mounts read-only and its app passes `codesign --verify --deep --strict`, and Gatekeeper rejects it as expected. Launched from the mounted DMG with `PATH=/usr/bin:/bin`, the server ran on the bundled node, cwd was inside the bundle, and it served the page, the bundles, the fonts and `/api/state`. A copy with only its bundle id changed rendered the full interface. The app's signature was still valid after the runs. **Not done:** notarization (no Developer ID on this Mac), a run on Apple Silicon (only checked with `lipo`), and generating a sample in the packaged copy.
- 2026-12-13 — **DGTLize split into its own repository, `stfphen/dgtlize` (private), with its history; dgtl keeps `apps/dgtlize/` as a mirror** (branch `claude/dgtlize-mirror`, stacked on #75). The owner confirmed the name and chose a read-only mirror over removal. Split with `git subtree split --prefix=apps/dgtlize` at `7a86e82` (#75's tip), with no `--rejoin`, so nothing was written to dgtl's history. The one commit that touches the folder (`4d87605`) came across as `1dac243`, and its tree equals `7a86e82:apps/dgtlize`. A scan of the split found no key files or tokens. Upstream commit `ee6079f` makes it stand alone: the ignore rules it used to inherit from dgtl's root `.gitignore`; a `DGTL_REPO` override for the token-drift test (it skips in a plain clone, still runs in the mirror, and fails if `DGTL_REPO` points at the wrong folder); no more `apps/dgtlize` paths in the README, `build-app.sh` or the Swift window; a `CLAUDE.md`; and a `Test` workflow (Ubuntu, apt ffmpeg, Python 3.12, `unittest discover`). This branch adds `tools/sync-dgtlize.sh` (upstream → mirror, committed tree only, modelled on `tools/sync-culture-engine.sh`) and syncs the mirror to `ee6079f`: the mirror's tree equals upstream's (`275cfd3`). Results: upstream `python -m unittest discover -s tests -t tests` gives 46 tests: 45 pass and the token-drift test skips. With `DGTL_REPO` pointing at a dgtl checkout it passes, and with a wrong `DGTL_REPO` it fails as designed. In the mirror all 46 pass, the drift test included. Upstream CI run `49169761408` on `ee6079f` is green (Ubuntu, 46 tests in 48 s, 1 skip). `bash native/build-app.sh` in `~/Code/dgtlize` exits 0 and bakes `DZAppRoot=~/Code/dgtlize` into `Info.plist`. Launched on port 8794 with scratch data, the app served the panel from `~/Code/dgtlize` and stopped cleanly. The owner's running `DGTLize.app` is still the one built in the `dgltize-montage-editor-f6c467` worktree.
- 2026-12-13 (later) — **Sample Forge: live visualizer and a full-screen view** (same branch). Everything the player plays now passes through an AnalyserNode. `ui/Visualizer.jsx` draws a mirrored log-frequency spectrum with peak caps from `lib/engine/spectrum.js` (pure, tested: bands, tilt, bar ballistics) and stops animating once the sound stops and the bars settle. `ui/FullScreen.jsx` (`F`, or the button on the visualizer) shows it full size with an oscilloscope trace, the waveform, and Play, Loop, Vary and Generate. It asks the window to go full screen too: the Mac app now sets `isElementFullscreenEnabled`, and leaving full screen any way closes the view. Verified: `npm test` 45/45 and swiftc builds the changed wrapper. In the browser pane the bars track a real sample, the view opens from `F` and from the button, Generate works inside it, Esc and Exit close it, and an idle window requests no animation frames. Window full screen in the built app is not checked yet.
- 2026-12-13 — **Sample Forge built: `apps/sample-forge/`, a local Mac app that makes loopable samples from up to three reference tracks** (branch `claude/audio-sample-generator-app-bc9ff2`). Built the same way as ClipVault and the Culture Engine: a native window around a local Node server on 127.0.0.1 (host, origin and session-cookie guards), React UI on the DGTL tokens. The audio work runs in the page: references are analysed in a worker (tempo, beat grid, key, energy), each Generate press writes a seeded recipe (one to three layers: chop, texture, stabs; key-matched; per-layer EQ and effects; shared reverb, echo, compressor and width) and renders it with Web Audio in two passes so the tails wrap round to the start. The slider sets 5–20 s, and the sample always holds a whole, even number of beats. Vary keeps the cut points and re-rolls the rest; nine post controls plus a mixer re-render under the playhead; Export WAV writes 24-bit files to `~/Music/Sample Forge`. Samples are kept as recipes, not audio. Verified: `npm test` 40/40 (engine, a real Web Audio render in Node via `node-web-audio-api`, server, brand), `npm run build:app`, and the built app driven in WebKit. In WebKit it decoded WAV and AAC references, generated, varied, adjusted and exported a 24-bit 10.000 s WAV whose loop seam is 0.0006 against a 0.15 p99 sample step. The run found and fixed three things: Generate sat below the fold inside a sticky column taller than the window; the AudioContext held the output device open from launch, which keeps a Mac from idle-sleeping (it now suspends whenever nothing plays); and the starred icon used gold for a state.
- 2026-12-13 — **DGTLize built at `apps/dgtlize/`, a local Mac app that cuts Reels and TikToks to the beat** (branch `claude/dgltize-montage-editor-f6c467`). Same format as ClipVault and the Culture Engine: a Swift window (`native/`) around a local server, but the engine is Python (stdlib HTTP, numpy, OpenCV, ffmpeg) because the work is audio DSP and computer vision. One panel: up to 50 clips, each with a draggable 5 s window (only the window is analysed and rendered); a song with its beats, bars and drop, and a bar-snapped section; three vibes (Hype, Cinematic, Glitch); length 10/15/30/60 s; 1–5 variations. The reader names each clip's camera move from an optical-flow similarity fit, finds the subject (saliency, faces) and a 9:16 crop, and scores composition and quality; the director plans cuts on the beat grid and casts shots with a seeded beam search, pushing each variation away from the earlier ones' openers and slots, and records a reason for every decision. Drafts render at 540×960; exports at 1080×1920 with `.otio` and FCP7 XML timelines and a manifest. CapCut was researched and ruled out as a target (see [[52-Decision-Log]]; `apps/dgtlize/docs/capcut-and-handoff.md`). Verified: 46/46 tests (`.venv/bin/python -m unittest discover -s tests -t tests`, about 2 min; the final run printed no unclosed-pipe warnings); on 22 real iPhone clips and a 146 BPM song, a 3-variation Hype draft took about 20–30 s and a 1080×1920 export 49 s, and scene detection on the export found 23 cuts with a median 9.9 ms (max 16.1 ms) from the beat; `DGTLize.app` builds in about 18 s; its window loads the session, drafts run from it, File › Add Clips… opens the picker sheet, and quitting stops the server. Dropping files onto the native window hasn't been tried. Open items in [[53-Known-Issues]].
- 2026-12-13 — **Distribution system planned: `docs/architecture/distribution-system-plan.md`** (branch `claude/distribution-file-management-plan-94bd04`). Scope: niche pages per tenant, file import and storage, database rules, streams and post scheduling inside ClipVault. Inventory: ClipVault indexes 48,696 assets (2,782 vertical videos) with no tenant, rights, page or post fields and 39 tags (none for places); three page lists disagree (brand-kit `pages.json`, `tools/content-pack/pages.json`, Culture Engine desks); `captured_at` holds junk values. Shape: ClipVault plans, schedules and renders ahead into an outbox folder; posting stays outside ClipVault (Meta Business Suite first, a DGTL publisher in `apps/` later), so its no-upload rule is kept. Schema starts at migration 010. Decided the same day: Meta Business Suite from the outbox first, then a DGTL publisher; both page lists are real (13 DGTL pages); first schedule is @dgtlreels, @dgtltravel, @dgtlgrowth plus Oction Agency and Oction Labs; ELiXR's blog in `sites/elixr/`. Open: handles, D3 registry home, D5 storage root (Known Issues). Read-only queries against `~/.clipvault/index.sqlite`; no ClipVault, Culture Engine, platform or journal files changed.
- 2026-12-12 — **Culture Engine split into its own repository, `stfphen/culture-engine` (private), with its history; dgtl keeps `apps/culture-engine/` as a mirror.** Split with `git subtree split --prefix=apps/culture-engine` at `6db5af4` in a scratch clone (no `--rejoin`, so nothing was written to dgtl's history). All 31 commits that touch the folder came across, starting from the 2026-12-11 move (`d626ff2`); the split tip's tree equals `6db5af4:apps/culture-engine`, and a scan of the split history found no key files and only placeholder `sk-ant-` strings. Upstream commit `bb8ce99` makes it stand alone: the two token-drift tests skip without a dgtl checkout (or run with `DGTL_REPO`); a `CLAUDE.md` carries the Culture Engine rules from dgtl's; the README has clone and MCP paths for the new repo; and a `Test` workflow runs `npm test`. This branch adds `tools/sync-culture-engine.sh` (upstream → mirror, committed tree only) and syncs the mirror to `bb8ce99`: the mirror's tree equals upstream's. Results: upstream `npm test` gives 139 tests, 137 pass and 2 skip; with `DGTL_REPO=~/dgtl-main` all 139 pass; in the mirror all 139 pass. The owner's live app still runs from `~/dgtl-main/apps/culture-engine`.
- 2026-12-12 — **Branch protection on `main` now requires `Required DGTL Core checkpoint`** (CLAUDE.md priority 1). Set through the GitHub API after the gate went green again with #70: GitHub Actions is the only app allowed to report the check, it is not strict (a PR does not have to be level with `main`), force-pushes and branch deletion are blocked, no review is required, and `enforce_admins` is off so the owner can still bypass deliberately. Between the #53 merge (03:36 UTC on 2026-12-12) and #68 (05:06 UTC), every completed `main` push run failed the build, and 14 more PRs merged (#52, #54–#67); that can no longer happen by accident. The 12 August site-placeholder PRs (#13–#24) have no checkpoint run, so they cannot merge until the gate runs on them.
- 2026-12-12 — **Platform fonts self-hosted; the release gate no longer depends on Google Fonts (P-11 fixed)** (`fix/platform-build-fonts`). Every `main` release-gate run from the #53 merge on failed at "Build production Next.js output": `next/font/google` crashed at `loader.js:122` (`/\.(woff|woff2|eot|ttf|otf)$/.exec(url)[1]` on a null match), which only happens when Google's CSS hands back a font URL with no file extension. `platform/app/layout.jsx` and the Next version were unchanged and the build passed locally at the same commit, so the cause is on Google's side and intermittent. Fix: the seven families the platform uses (Geist, Geist Mono, Fraunces, Space Grotesk, Bricolage Grotesque, Instrument Serif, Manrope) now load with `next/font/local` from `platform/assets/fonts/<family>/`: 20 woff2 files, one per weight the Google loader used to request, each the family's full character set (fetched with a Firefox 39 user agent, which Google serves unsplit), about 580 KB, with each OFL licence. CSS variables, `preload` choices and weights are unchanged; serif faces keep Times New Roman fallback metrics. New `tests/fonts-self-hosted.test.js` rejects `next/font/google` anywhere in `app/`, `components/` or `lib/` and checks every face's file and licence. `npm test` 675 (672 pass, 3 skip), `npm run build` exit 0 with no font request; the login page loads 13 self-hosted faces and none from Google. `lib/passes/brandKit.js` still names a Google Fonts stylesheet as the default for DGTL Pass brand kits: that is a runtime setting, not a build fetch.
- 2026-12-12 — **Yang added as a fifth Culture Engine desk, `apps/culture-engine/profiles/yang.js`, with a new `slash_bar` template pack built from the YANG RAZOR brand kit** (branch `claude/yang-tenant-profile-setup-86a7af`, merged with `main` after Culture Engine 0.2.0). Built from two zips Stephen supplied: the brand kit and the campaign hub (strategy and Brand Blueprint).
  - **The desk.** Lane, audience, voice and hard rules come from the blueprint. Five franchises map the hub's three worlds: Market Take, Setup Sunday and The Desk; The Court; Fit and Road. Scoring takes the best of the three world dimensions (`max_of`) so a basketball story is not marked down for not being about trading. 23 starter sources of its own: 18 live, 5 paused with dated reasons.
  - **The look.** `slash_bar` (1080×1350: news, take, quote, carousel) draws the kit's moves: slash bar at −4°, the volt highlight, chips skewed −8°, square corners, graphite waves, one accent per graphic, black text on volt, the wordmark at 120px or more. It reads 0.2.0's type roles (display Anton, body and label Archivo, number JetBrains Mono for data) and adds one export to `lib/fonts.js`, `capHeight`.
  - **Engine changes, generic.** DGTL and the other desks are unchanged. Optional `rules`, `signoff` and `disclaimer` keys in a desk's `culture` block: rules reach every AI step and feed `brand_safety`; the engine adds the sign-off and disclaimer to captions itself; the disclaimer prints on every slide of the listed franchises. Also: a brand `onAccent` override behind a contrast check; `mark`, `band` and `texture` brand keys; embedded-post markup (`pic.twitter.com…`) never lifted as a quote; trailing inline hashtags moved below the caption tail.
  - **Test pulls.** Two pulls into a scratch database, heuristic (no API key): 164 items from 17 feeds, second pull 0 new, 1 held for review (an obituary). 13 items packaged, 39 assets and 102 slides rendered, the same before and after the merge. The pulls found three routing faults, fixed: two all-sport feeds swapped for basketball-only ones, a sneaker feed re-tagged, and "dies" / "passed away" added to the risk words.
  - **Verified:** `npm test` 120/120 after merging `main` through #67.
- 2026-12-11 — **Culture Engine template audit: stock carousel headings removed, three layouts and two asset types added** (`claude/dgtl-template-audit-b77d07`). Every heuristic carousel printed the same four headings ("What happened / The detail / Who it affects / Read the source"); "Who it affects" printed the desk's internal audience brief on a public graphic, and "Read the source" carried an editor note ("Verify before you act on it"). Slides are now cut from the story: a heading from a short sentence (or a strong ; : — break, never a comma), a verified quote slide, a stat slide, or the sentence as a statement; a model's stock or repeated headings are dropped and its body kept. Other anomalies fixed: the Take layout dropped its read entirely under a long hook; paraphrase quote cards were clipped mid-sentence; heuristic posts used the Take layout and the DGTL Take franchise on lifted text (franchises can now be marked `original`); every carousel ended "Save this for your next planning session." and every caption "What would you do with this?" (now per-signal pools); carousel ghost numbers skipped. New: `stat_card` (Stat layout) and `brief` (Brief layout) asset types and a Question post layout, so a package holds 3-5 assets instead of 3. Checked against live pulls of the ten active starter feeds (last: 30 packages, 95 assets against a flat 90 before; full-text stories carry 4-5, the 12 excerpt-only ones a post and a quote card instead of a padded carousel; 13 stat cards, four of them from a figure in the headline): newsletter housekeeping, reader-directed imperatives, publishers' inline labels ("The news:", "Final thought:", a "Summary" box), shop blocks, embed text, the writer's own "I"/"you", unclosed quotes, trailing teasers and sentences that lean on the one before ("Gen Z, however, …") are kept off graphics, and stats no longer misread labels, model numbers or karats ("616", "Classique 7155", "18K") or clip "$8-million"/"$300,". Not detectable without a model: sponsor copy, newsletter section labels and photo captions run into a sentence (see [[53-Known-Issues]]). The two new assets and DGTL's sign-off lines are opt-in per desk (the DGTL Group profile opts in; the engine default stays three assets with brand-free lines, so no other desk inherits DGTL copy); DMTV keeps three assets with its own CTA and caption-closer pools (it had been inheriting DGTL's B2B lines), and the flyer pack now prints a quote slide with its marks and "— via" source (it had read as DMTV's own line) and a stat slide's figure large. Verified: `npm test` 55/55; `npm run build:app` builds (not launched: the owner's own copy was running, and the app's log path is fixed to `~/.culture-engine`). Merged with `main` through #55 and #68-#70 on 2026-12-12: the editorial pack's new layouts rebuilt on #55's type roles, the flyer slides on #55's layout, captions run through #68's `withCompliance` (a desk with a `signoff` gets no closer of its own), the heuristic LinkedIn line no longer carries DGTL's tagline, and the atlas and slash-bar packs (Henley, Yang), which have no slide-kind layouts, print a quote slide with its marks and "— via" source (`plainSlide` in `templates/common.js`). On the merge: `npm test` 139/139, `npm run build:ui`. This fixes the Known Issue "Heuristic carousels print the desk's internal audience brief" (removed).
- **2026-12-11 — The two social layers are now one: the kit's `--sc-*` tokens, read by `social/`**
  (`claude/xenodochial-jackson-fbf5af`, stacked on PR #64). The kit layer from PR #64 and PR #49's
  `social/` had been merged without being reconciled. They disagreed on story safe zones (the kit's
  340px bottom against `social/`'s 250px), reel zones (only the kit had them) and formats (only
  `social/` had LinkedIn and X). The owner chose the kit as the one source.
  - **Kit:** `dgtl-social.css` gained `--sc-linkedin-*` and `--sc-x-*` and three `data-format` rules.
    `specimens.html` gained square, linkedin, linkedin-square and x canvases. The §2 table in
    `social-system.md`, the brand book, `design-system/build.py` (a usage line per token; SafeZones keeps
    the four phone canvases and a new CrossPostCanvases card holds square, LinkedIn and X, so neither
    card overflows its fixed height) and the hosted page's format table all list eight formats.
  - **`social/`:** `social.css` sizes and pads every artboard from those tokens and now has `reel`
    and `cover` classes. Its format classes and the batch-01 manifest use the kit's names. The
    background vignette is now white, not gold. Feed padding moved from 80px to the kit's 72px.
    Artboard 14 was tightened by 102px to clear the reply bar. Before the change, measured in
    Playwright, its footer already sat 13px into `social/`'s own 250px zone; `render.py` cannot see
    that.
  - **Checks:** `python3 social/render.py social/batch-01` rendered 20 PNGs with no WARN lines. A
    Playwright audit of each artboard's readable content against its padding box found every
    artboard inside its zone, apart from artboard 05's optical `-14px` on "12M+", whose ink starts at
    x 111. Every artboard has exactly one gold moment. Both kit builds pass, run to a scratch folder;
    the specimens render all eight canvases with no console errors, and the built page has no
    horizontal overflow at 1440px or 390px. Not republished. `python3 tools/check-links.py`:
    checked=1054 missing=0. It does not scan `social/` or `engine/`, so the renderer's image check
    stands in for links there.
  - **Still open:** batch-01 text under the 26px floor, and `render.py` having no safe-zone check
    (both in [[53-Known-Issues]]). Found after the merge of PR #60: `tools/content-pack/dgtl_pack.py`
    hardcodes a third set of formats and safe zones, and its `pages.json` is a third page registry.
    That tool was left unchanged and logged in [[53-Known-Issues]] for the owner to decide.
- 2026-12-11 — **Platform AI moved to API-key billing only; the Claude subscription path is gone from `platform/`** (`claude/intelligent-merkle-d2be7c`). The hosted platform preferred `CLAUDE_CODE_OAUTH_TOKEN` through `@anthropic-ai/claude-agent-sdk` for every AI feature (Tenant Builder generate/edit, Deep Research, Fill Missing, account research, and call summaries off the Twilio webhook), and `docker-compose.yml` forwarded the token to production. Anthropic's Agent SDK docs do not allow third-party products to offer claude.ai login or its usage limits without approval, so Stephen chose to drop the SDK outright rather than keep it for local dev. `lib/ai/claudeBackend.js` is now the Messages API on `ANTHROPIC_API_KEY` alone: `aiMode()` is `apiKey` or `off`, a token alone leaves AI off with one logged warning, and every client goes through `createApiKeyClient()` (key passed explicitly, `authToken: null`, so `ANTHROPIC_AUTH_TOKEN` cannot stand in). The SDK left `package.json` (72 packages out of the lockfile); compose and `deploy/vps/env-templates/platform.env.example` no longer carry the token; Dockerfile comments no longer cite the CLI (the full `node_modules` overlay and non-root user stay for the unbundled scripts and worker); `.env.example`, the chat runbook, the Stage 6 doc and the brain notes match. New `tests/ai-backend-api-key-only.test.js` (6). Verified: `npm test` 674 tests, 671 pass, 0 fail, 3 skipped (need `PASSES_PG_TEST_URL`); `npm run build` exit 0 (63/63 static pages) on the second run after the known `next/font` flake; `npm audit --omit=dev` 0. `npm ci` from the new lockfile is clean (removals only, 79 entries); `docker build -f platform/Dockerfile .` exit 0, and in the image the server runs as uid 1000 with only `@anthropic-ai/sdk` installed, `aiMode()` is `off` with only the token set and `apiKey` with both. After merging `main` (through #56 and #66): `npm ci` clean, `npm test` 679 tests, 676 pass, 0 fail, 3 skipped, `npm run build` exit 0 (63/63) first try, audit 0; the merge closes #56's 🟡 item. Ops left for the owner: set `ANTHROPIC_API_KEY` on the VPS before deploying, then delete the token line there and revoke the token.
- 2026-12-11 (late) — **DGTL Pass: the issue form defaults to the tenant's business day (P-12 fixed)** (`claude/clever-kare-024a3f`). The form prefilled "Starts" with the browser's calendar date (`todayLocal()` in `components/passes/PassesWorkspace.jsx`), so with the default 4 am cutoff a pass issued at 01:00 opened at 04:00 and scanned "Not valid yet", and a browser in another zone than the tenant could pick the wrong day outright. A server-side fill alone would not have helped, because the form always sent its date. Fix: the form leaves "Starts" blank and sends no date unless staff pick one; `POST /api/admin/passes` fills it with the new `defaultStartDate(startDate, settings, now)` in `lib/passes/settings.js`, which is `businessDate` in the tenant's own zone and cutoff, computed at issue time, so a page left open across the cutoff cannot go stale. No zone or offset is hardcoded. Two new tests in `tests/passes-settings.test.js` pin the clock at 01:00 Toronto under a 4 am cutoff (the default admits, the browser's date gives `not_yet_valid`, a picked date is kept) and show Toronto and Vancouver defaulting to different dates at the same instant. `docs/specs/dgtl-pass/04-api.md` and `11-admin-dashboard.md` now say `startDate` is optional. Verified from `platform/`: `npm test` ran 673, 670 passed, 3 skipped (they need `PASSES_PG_TEST_URL`), 0 failed; `npm run build` exited 0 on the second run (the first hit P-11's Google Fonts fetch). The form itself was not opened in a browser: that needs the Docker demo database.
- 2026-12-11 — **Main merged into the Henley branch eight times; the per-family font systems reconciled** (branch `claude/brand-kit-design-system-0e9bbf`, for PR #55). Main moved while the branch was open: #52/#54 (DMTV's brand, stock photos, per-family fonts), #56/#58 (Chat tab, passes date fix), then #57/#59 (Culture Engine 0.2.0: design-system import, Oction desks, type roles, `.otf` and imported fonts, MCP server), then #60 (content-pack script; notes only), then #63–#66 (brand-kit page, pass start-date fix, tooling; notes and test counts only), then #61/#62/#67 (Auto photo, Artist Sites, platform AI on the API key only). #61's new PNG paths (`slidePng` in the server, `draftDownload` in `lib/export.js`) were given the desk's families too. Then #68 (the Yang desk and `slash_bar` pack): both desks and both packs kept, `fieldsFor` takes the desk's families and its disclaimer, and paper colours now default to the desk's own palette (paper = its text colour, ink = its ground, muted ink = its line) instead of DGTL tokens, which Yang's no-DGTL-colour test caught. All 7 Yang graphics are byte-identical to main. Then #69/#70 (social tokens, self-hosted platform fonts): notes and counts only; the EB Garamond known issue now points at #70's `next/font/local` setup. The release gate's `git diff --check` also failed on trailing spaces in the vendored EB Garamond and Roboto `OFL.txt` (line 21); they were stripped, as #60 did for its own copy. Main's font module is the base each time, including its own italic detection (`readFace`), font roots and `refreshFonts`. This branch adds three things main lacked: picking the italic face when measuring (Garamond's accent word), copy cleaned against every family a desk uses (`renderableText(text, families)`; main checks one family), and PNGs that load only the desk's families plus Manrope (`fontFilesFor`). `brandFamilies` covers every type role (display, label, body, number); the atlas pack sets labels in `fontLabel` and exports an empty `PHOTO_TEMPLATES`. Verified against main by rendering every template of every main desk from fixed fields: 28 of 30 PNGs byte-identical. The two that differ are the Oction desks' closing carousel slide, whose arrow main drew in **Bricolage Grotesque (DMTV's face)** because Technor has no "→" and every desk's fonts were loaded; it now comes from Inter, the fallback the Oction stack names. Copy cleaning changes too: DMTV keeps "⅓" (its three faces draw it, Manrope does not) and the Oction desks drop "→" from copy (Technor lacks it). All 72 Henley PNGs are byte-identical to the pre-merge render. `cd apps/culture-engine && npm test` 107/107; `cd platform && npm test` 678 (675 pass, 3 skipped); `npm run build` compiled.
- 2026-12-11 — **Henley & Partners also added as a platform concept tenant, `henley-partners`** (same branch). The brand kit now renders on the authority template: EB Garamond stack (falls back to Georgia; the platform does not load the face), slate/paper/ink overrides on `editorial-minimal`, slate primary button. Built only from the concept page: the four firm figures, the five published steps, the list of who the group advises, and its headline lines. One `capture` package, no price, funding cross-sell off, and every Content Day field overridden — `normalizeTenantConfig` merges shallowly, and a test fails if any distinctive default string survives (proven by dropping `faq` and `checkout`: 10 leaks caught). It is a draft with no domain, kept out of `builtInTenants()`, and `seed:tenants` only seeds it when named. Verified: `cd platform && npm test` 675 tests, 672 pass, 0 fail, 3 skipped (need `PASSES_PG_TEST_URL`); `npm run build` compiled; `/t/henley-partners` checked in the browser from the local file store (Henley copy, `#F7F7F7` ground, no console or server errors).
- 2026-12-11 — **Henley & Partners added to the Culture Engine as a concept desk, with a new template pack and per-family fonts** (branch `claude/brand-kit-design-system-0e9bbf`). The brand kit is Oction's social asset concept for Henley & Partners' Sports and Entertainment Advisory Group (pitch.oction.dev/henley-partners-social, read through Oction Studio): deep slate, slate, silver and paper, EB Garamond over Roboto, a fine-line globe. `profiles/henley-partners.js` holds the palette, the lane (residence and citizenship for internationally mobile talent, investment migration, passports, wealth migration, sports and entertainment business), 10 scoring dimensions with doubled brand safety and lane-specific risk words (sanctions, revocations, "golden passport"), five franchises and 14 starter sources, each checked that day (10 live; VisaGuide.World and the Investment Migration Council stale, the Henley newsroom has no feed, Skift off by choice). New generic pack `lib/templates/atlasEditorial.js` (dark, mid and paper grounds; italic accent word; globe device; a "Concept by Oction" tag on every graphic; a drawn closing button). `lib/fonts.js` now reads every family under `assets/fonts/<family>/` and measures in the family that draws; EB Garamond and Roboto were vendored from `@expo-google-fonts` (OFL), the same source as Manrope. New `npm run samples -- <desk>` runs one pull per franchise lane into the dev database and renders PNGs, a contact sheet and a summary. First run: 3 pulls, 10 feeds, 100 items, 9 packages, 27 generations, 0 errors (heuristic copy, no API key). Two layout bugs found on those renders and fixed: Roboto has no `→`, so resvg set whole labels in Garamond (arrows are now drawn), and a long direct quote pushed its attribution onto the footer (headlines now fit a height budget). Because of that whole-run fallback, copy is now cleaned to the characters every one of a desk's families can draw, and PNGs load only the desk's families plus Manrope (DGTL renders load Manrope alone, as before). Tests 43 → 50.
- 2026-12-11 (later) — **DGTL Studios packaging script built: `tools/content-pack/dgtl_pack.py`.** It applies the strategy doc's packaging spec to clips and photos.
  - **Formats and layout:** 9:16, 4:5 and 16:9 masters. A letterbox stack for wide cinematic footage, otherwise a focus-centred crop.
  - **Brand layers:** the DGTL lockup in each page's corner (`pages.json`); the gold series tag on a dark chip and the hook for the first 2.5 s; SRT captions burned in white via libass, split into beats of up to 4 words and kept out of the bottom 20% and the right-edge button column; a 1 s gold-line end card on 16:9 only.
  - **Footage handling:** HDR tone-mapped to bt709; rotation, variable frame rate, no-audio clips and HEIC photos handled.
  - **Naming:** names like `S2_EP04_BUILD_lens_9x16_v1.mp4`, written to the vault's `exports/` folder.
  - **Batch mode and the gate:** `batch` reads a vault-sheet CSV and renders only `Cleared` rows. Copyrighted music is muted unless a replacement track is named. Uncleared single exports land in `exports/drafts/` as `DRAFT_`.
  - **Verified:** `python3 -m unittest discover -s tools/content-pack/tests` → 37 tests OK, including two real ffmpeg renders. Synthetic footage covered:
    - 16:9 cinema to all three formats
    - a 9:16 phone crop with focus and trim
    - 10-bit HLG
    - display-rotated video
    - 2.39:1 scope
    - a 4:3 photo
    - a six-row batch with the clearance gate
    - a HEIC photo (via `sips`)
    - a licensed-track audio replacement, which fades over the last second

    The frames were inspected, and ffprobe confirmed size, fps, 48 kHz stereo and bt709 tags. The muted row measured −91 dB.
  - **Tested on synthetic footage only;** none of the real archive has been run yet. Branch `claude/dgtl-studios-content-strategy-e51c75`.
- 2026-12-11 — **DGTL Studios Season 2 content and distribution strategy drafted** as a Claude Doc, not a repo file: "DGTL Studios Season 2 — Content and distribution strategy" (https://claude.ai/artifact/NDQeUSUkeCGNHh8SASsGmm). It frames Studios as a show: S0 is the archive, S1 is 487 Adelaide St. W (King West, 2025), S2 is the 14k sq ft warehouse (2026).
  - **Accounts:** one Studios hub and three niche pages (working names Lens, Nights, Build).
  - **Pipeline:** a single archive pipeline (consolidate → A/B/C grade → tag → rights clearance gate → package → post → log results), with a tag schema and a DGTL packaging spec (9:16/4:5/16:9, letterbox stack for cinematic footage, gold only on the series tag and next step).
  - **Content and conversion:** six recurring series; an IRL-to-online loop built on QR codes, a 24-hour recap and Collab posts; one next step per post (event pass, membership, booking, Book a Call); a 30/60/90 plan with gates.
  - **No audience numbers on purpose.** None are recorded; baselines come in week 1.
  - **Open inputs** are listed in the doc: what S2 sells, handles and counts, the warehouse name and date, editing capacity, where the drives are, which client BTS is cleared, whether Studios is the DGTL Pass pilot venue, and which music licence DGTL holds.
  - **Found while orienting:** the Influence Journal "Season 1" creators (Dom Vallie, Burns Twins, Patrick Gillett) came out of the 487 Adelaide studio, so their packs serve as long-form hubs for S1 content. Only about 69 GB of photos (Jun–Sep 2025 folders) are on this Mac. The video archive is on drives that weren't mounted.
  - No code, `journal/` or `pitches/` files changed.
- **2026-12-11 — DGTL brand-kit page is live on Oction Publish, under Partnership pitch rather than Media kit.** The owner uploaded the zip; the portal put it on `pitch` as `dgtl-brand-kit-page` (https://pitch.oction.dev/dgtl-brand-kit-page/, 21 files, SPA fallback on). Checked over HTTPS: all 20 served files are byte-identical to `media-kit/dist/brand-kit/` with correct content types; the bare `/dgtl-brand-kit-page` gets a 308 to the slash form, so Oction does not need the page's slash guard; `x-robots-tag: noindex, nofollow, noarchive`. The browser pane is blocked from pitch.oction.dev by org policy, so the live page was not rendered; the same bytes were rendered locally earlier. Open: the read-me inside the downloadable kit names https://kit.oction.dev/dgtl-brand-kit/, which 404s until the zip also goes up there (or the page is rebuilt with `--url` for the pitch address and re-uploaded).
- **2026-12-11 — Brand-kit page pointed at Oction Studio's Media kit destination** (owner's request). Rebuilt with `--url https://kit.oction.dev/dgtl-brand-kit/` so the kit read-me points there. Studio's connector `publish_page` takes one HTML document as text (max 1,024,000 characters), so `build.py` now also writes `dist/dgtl-brand-kit.single.html`: CSS inlined, files as data URIs, each download embedded once with repeat buttons proxying to it (798,902 characters; browser check: all 19 downloads decode to the right files, no outside requests but fonts, no console errors). Even that is far too large to send through a tool call, so the multi-file zip goes up with the oction-publish CLI (`~/Code/oction-publish/bin`) or the portal. The live portal is `deploy.oction.dev` (`/health` → 0.3.0, 7 destinations); the CLI's default `deploy.oction.agency` does not resolve, so `OCTION_PUBLISH_URL` must be set. The CLI has no saved login on this Mac, and a token is the owner's to enter, so the upload is theirs. `kit` had no `dgtl-brand-kit` page before this.
- **2026-12-11 — Hosted DGTL brand-kit page built for the publish portal** (same branch, after `0d091d3`). `engine/dgtl-brand-kit/media-kit/`: `build.py` generates the page and its downloads from the kit (colours from `dgtl-tokens.css`, social sizes from `dgtl-social.css`, lockups from the launch pages in `pages.json`, canvases and templates from `specimens.html`); `template.html` holds the copy and layout; `render-pngs.cjs` (Playwright) made the committed transparent PNGs in `png/` (wordmark 600/1200/2400w, spark 256/512/1024, three page lockups at 1x/2x). Sections: logo with don'ts, colour (20 copyable swatches with contrast on black), type (web and social scales), social system (lockups, safe zones, gold budget, 14 templates, copy rules, pre-post checklist), voice, downloads. The kit zip adds Adobe `.ase` swatches (round-trip parsed) and colour JSON. Output `media-kit/dist/dgtl-brand-kit-page.zip` (457 KB, gitignored) is for deploy.dgtl.ltd → `pitch-ltd`, slug `brand-kit`. Verified served under `/brand-kit/` (new `brand-kit-page` launch config): 27/27 local links and downloads 200, no console errors, all five Manrope weights loaded, no horizontal overflow at 1440px or 390px, upload zip byte-identical to the served folder. Read `deploy/publish-portal/server.js` and `deploy/publish-host/nginx.conf`: the portal unpacks every file (no extension filter, deflate supported, `brand-kit` passes the slug regex) and nginx has no rule against `.zip`/`.ase`; but its `try_files $uri $uri/` may serve `/brand-kit` without the slash, which would break relative paths, so the page now adds the slash itself (first script in `<head>`). Not tested against the real nginx. `check-links.py` does not scope `engine/`; it still reports missing=0. Not uploaded (needs the portal token) and not committed.
- **2026-12-11 — DGTL social design system started on `claude/compassionate-kare-6ff9ab`** (from `main@e19b239`). Goal: one identity across DGTL's Instagram pages and a steady content flow from footage already on drives. Inventory first: the brand kit had no social layer and claude.ai had no DGTL design-system library (the org default is Oction Labs). ClipVault already indexes 48,696 assets (2,781 vertical videos) and cuts vertical clips in Studio, so it stays the find-and-cut half. Built in the brand kit: `references/social-system.md` (canvases, safe zones, 1080-canvas type scale, page lockup, gold budget, captions, motion, copy, rights, 14-template catalogue), `assets/dgtl-social.css`, the page registry `assets/social/pages.json` (launch: @dgtlreels, @dgtltravel, @dgtlgrowth) and `assets/social/specimens.html`. Rendered all 21 canvases with Playwright at 1:1, Manrope loaded and nothing outside its frame, and checked scrims over real ClipVault thumbnails locally (not committed). Published the "DGTL" Design System library to claude.ai (40 colours, 32 social tokens, 22 component previews, cover), generated by the new `design-system/build.py`, which rebuilds it identically. `python3 tools/check-links.py`: missing=0. Not committed; the template engine and the Studio caption preset are not built.
- 2026-12-11 — **Culture Engine: Auto photo, a one-click pick, render and download with live progress** (branch
  `claude/photos-auto-select-progress-408338`, built on the stock-photo commits that landed in #54). Picking a photo by hand was the slow part of Review, so each photo-capable card gets **Auto photo**
  (**Try another** once it has one). `lib/autoPhoto.js` builds a search ladder from the post (title nouns 3, 2
  and 1, then its category, with headline verbs dropped), searches every ready provider (Openverse with no key;
  Unsplash only with a key, and a refused key is dropped mid-run), asks Openverse for photographs at medium or
  large size, ranks with a pure function (search relevance, words in title and tags, crop fit to the template's
  frame, licence and source, with the whole score scaled down by how far the photo must be blown up), and fetches
  the best through the existing guarded `fetchPhoto`, passing over a file that cannot be fetched or drawn. A
  provider that refuses (rate limit, bad key, outage) is set aside and the run finishes on the other, so an
  Unsplash demo key running out falls back to Openverse; the run stops only when every provider refuses. Seen live: Openverse's Flickr files are 1024px, soft at 1080x1350, so the ladder keeps
  climbing until 3 sharp candidates are in (on "Sneaker culture runway" that moved the pick from a 1024px Flickr
  photo to a 3000px CC0 StockSnap one). `POST /api/assets/:id/photo/auto` streams NDJSON stages (search, rank,
  fetch with byte percent, save, render per slide), then `GET /api/assets/:id/download` serves a PNG, or for a
  carousel a ZIP of slides plus captions, **without** marking anything exported (unlike `/api/export`); the card's
  PNG link now uses it too, so a carousel downloads every slide. The Review toolbar's **Auto photos** fills the
  selected graphics that have no photo, one at a time, never replacing a chosen one. Also fixed: a long photo-credit
  URL widened a card past its grid column and clipped it. `npm test` 64/64 (11 new); verified live against
  Openverse on the dev server (post, Try another, carousel ZIP, bulk). **Merged with `main` after #56** (Chat tab,
  DMTV brand, desk library): seven conflicts, every one kept both sides. Auto photo searches only Openverse and
  Unsplash, never a desk's own library, whose frames show named people; the picker keeps the library as its first
  tab with the server's first query. `cd apps/culture-engine && npm test` 83/83 and `npm run build:ui` passed on the merge.
  **Merged with `main` again after #57, #58 and #59** (0.2.0: Oction desks, design-system import, source packs, the
  MCP server, the per-port cookie): five import and doc conflicts, every one kept both sides.
  `cd apps/culture-engine && npm test` 111/111 and `npm run build:ui` passed on that merge.
  Merged again after #60 and #66, which left `apps/` alone: two doc conflicts (this note, CLAUDE.md's counts).
  Then again after #64 (brand-kit page): this note only.
- 2026-12-11 (late) — **Release gate: the DGTL Pass race tests no longer fail every evening** (`claude/suspicious-bhabha-ff161f`). `core-release-gate.yml` went red on `main` at 03:36Z and 04:19Z on 2026-12-12 after passing at 22:58Z on 2026-12-11, with no relevant commit. Only T-C1 (0 admits, expected 1) and T-C2 (`not_yet_valid`, expected `valid`) failed. Cause: `tests/passes.pg.test.js` issued its day pass with `startDate` set to the UTC date, while the pass window and the verifier work in America/Toronto. From 00:00 UTC to midnight Toronto (19:00–24:00 EST, 20:00–24:00 EDT) the UTC date is already tomorrow there, so the pass had not opened yet. Fix: `startDate: businessDate(new Date(), deps)`, the helper the product already uses, with no hardcoded offset. The other pass tests pin `2026-10-02` or move `valid_from` against the DB's `now()`, so they were never exposed. New `tests/passes-settings.test.js` pins the clock to 2026-12-12T03:00Z (and 06:00Z with a 4 am cutoff) to show the business date admits and the UTC date does not. Verified inside the failing window on a local Postgres 16: the race tests failed 2 of 3 at 04:30:58Z before the fix and passed 3 of 3 at 04:31:09Z after it. `npm test` with `PASSES_PG_TEST_URL` passed 671 of 671 at 04:32Z; without it, 668 passed and 3 were skipped. The same root cause sits in the issue form's default start date, logged as P-12 in [[53-Known-Issues]].
- 2026-12-11 — **Culture Engine 0.2.0: Oction desks, design-system import, source packs and an MCP server**
  (`claude/mac-app-culture-engine-copy-4fbbc6`, built on PR #53's branch, merged with `main` after PR #54). Two new
  built-in desks in the Oction Agency Signal kit v2.0 (white, ink, Signal Deep, Technor Light, Inter, JetBrains
  Mono caps, nothing over 500) and the Oction Labs dark/coral look; Technor, Inter and JetBrains Mono vendored
  with their licences; every template line now uses type roles, and DGTL renders byte-identical to before.
  **Settings > Design systems** imports a brand as a desk from token files (CSS, Sass, Less, W3C/Style Dictionary
  JSON), a copy of a desk, or blank, previews three graphics, and stores it in `culture_desks` (migration 003).
  Sources moved into a 33-source library of 8 packs (`lib/sourcePacks.js`), adding Forbes, Fast Company, BetaKit,
  Lyrical Lemonade, OVO Sound, Def Jam, Republic, Atlantic, MBW, XXL, HotNewHipHop, HipHopCanada, CityNews, Narcity,
  Daily Hive and more; packs are ticked from a desk's lane. `mcp/server.mjs` (22 tools, no dependencies) lets Claude
  Code drive the running app through a per-launch bearer token. The session cookie is now named per port, so the
  app and `npm run dev` no longer sign each other out. Verified: `npm test` 100/100 after merging `main` (through #56, the Chat tab), `npm run build:app`, the import
  flow end to end in the dev copy, and a full MCP stdio session (import, enable, sources, pull: 36 stories, 8
  packages; view, captions, approve, export, remove).
- 2026-12-11 — **Culture Engine gets a Chat tab on the owner's Claude subscription** (`claude/local-cli-chat-sdk-840669`). A terminal-style chat (thread rail plus `.term-*` log from the vendored Core styles) that talks to Claude through the Claude Agent SDK (`@anthropic-ai/claude-agent-sdk` 0.3.346, which bundles the Claude Code binary, ~290 MB) and signs in with the Mac's `claude` /login, not an API key. `lib/chat.js` strips `ANTHROPIC_API_KEY`/`AUTH_TOKEN`/`BASE_URL` and the provider switches from the binary's environment, stops any turn whose init still reports an API-key source, and locks the session to WebSearch only (`tools`/`allowedTools`, `permissionMode: "dontAsk"`, no settings sources, MCP, skills or hooks, verbatim prompts, its own empty cwd `~/.culture-engine/chat`). Each chat is one Claude Code session resumed by id; migration `002_chat.sql` keeps the window's copy per desk, and the desk's lane, audience and voice go along as the brief. Routes `/api/chat/*` stream NDJSON behind the existing Host/Origin/cookie guard; Stop, closing the window and quitting end the turn and the process. Verified: `npm test` 59/59 (16 new); live in the browser pane on a dev copy (sign-in read as Claude Team, a turn with two web searches streamed and saved, a follow-up resumed the session, Esc stopped mid-answer and left no process behind); `npm run build:app` and a second copy of the built app launched through LaunchServices on port 8798 with scratch data (signed in, one turn answered), then quit. The pipeline steps stay on the API key. **Merged with `main` after #52 and #54** (stock photos, DMTV brand): seven doc/import conflicts, every one kept both sides; `cd apps/culture-engine && npm test` 72/72 and `npm run build:app` passed on the merge.
- 2026-12-11 (late) — **Culture Engine local QA after #51 merged: three bugs found and fixed.** Ran the merged engine on a throwaway Postgres (migrations through 017), loaded DGTL Group's 14 starters, pulled live (10 feeds, 110 stories, 8 packages, 24 graphics in 3 s), bulk-approved all 24 and clicked Export (first real click of the button): 89 files, 64 PNGs at 1080×1350, 24 caption files, manifest. Fixed: (1) **expanding a Feed row crashed the whole page** — `FeedRow` rendered `item.summary.*` instead of `item.analysis.summary.*`; (2) **captions had stray spaces** from tag stripping ("in Miami .", "Canon ‘s") — `stripHtml` now closes them up before punctuation, closing quotes and possessives, keeping ".NET", ".5", "the ’90s"; (3) **below 820px the Feed and Sources tables hid their actions column** (a shared `core.css` rule hides columns 4+), so nothing could be packaged or archived on a narrow screen — kept visible from `culture.css` only. Verified live with the final code by packaging Tubefilter's Skydance story: its captions read "Warner Bros Discovery," (8 corrected, 0 broken; the stored feed text has "Discovery ,"). A second pull re-found the same 110 stories plus 1 new one, with no duplicates (111 items, 111 distinct URLs). The Canon First Cut package made mid-fix still says "Canon ‘s" and should be rejected. `npm test` 709 (706 pass, 3 skip), `npm run build` exit 0. **Merged after #53 moved the engine out of the platform**: PR #52's fixes were made against `platform/`, and git carried all three onto `apps/culture-engine/` (`lib/normalize.js`, `ui/CultureWorkspace.jsx`, `ui/culture.css`, and the tests); the crash test now reads `ui/CultureWorkspace.jsx`. `cd apps/culture-engine && npm test` 56/56.
- 2026-12-11 — **Culture Engine: DMTV's real brand** (same branch, PR #54). The DMTV desk's logo was an old
  placeholder and its gold, Helvetica/Poppins and layouts came from the original engine. Now taken from
  `stfphen/dmtv-site@ff5af00`: the DM mark, the monotone ink/paper palette, Bricolage Grotesque
  (display), Space Grotesk (labels) and Geist (body), vendored as OFL TTFs, and the share-card photo
  treatment (grayscale, ink scrim, mark at 16% width). The `flyer_square` pack was rewritten to wrap and
  shrink headlines against the real glyph widths. The photo picker gets a per-desk **library** of the
  desk's own footage; DMTV's holds the three hero frames its site marks as clean plates (no baked-in
  mark), with a rights note naming who is pictured. `npm test` 55/55; DGTL's graphics are byte-identical.
- 2026-12-11 — **Culture Engine: licensed stock photos on graphics** (same branch, PR #54: it landed after #53 merged). Review gets **Add
  photo**: search Openverse (no key; CC0, Public Domain Mark and CC BY only) or Unsplash (free key in
  `~/.culture-engine/unsplash-key.txt`), and click a photo to place it behind a post or carousel cover. A scrim keeps
  the copy readable, and the credit is drawn on the graphic and written into the rights note, the
  captions and the export manifest. The server resolves photos by id through the SSRF guard and
  embeds the bytes, so a render never fetches anything. Cosmos was asked for and left out: it has
  no API and no reuse rights. `npm test` 53/53. Verified live on the dev server with Openverse
  (search, pick, remove, re-review, export, both template packs); Unsplash is covered by tests only.
  Live testing turned up a Flickr JPEG that resvg silently drew as nothing (an 0xFF fill byte
  after SOI): fill bytes are now stripped, and a photo resvg cannot draw is refused at pick time.
- 2026-12-11 — **Culture Engine taken out of the platform and shipped as a standalone Mac app, `apps/culture-engine/`** (branch `claude/dgtl-culture-engine-standalone-3105d3`). The engine (`lib/culture/*`), its UI, migration, Manrope, the DMTV block and the tests moved with `git mv`; the platform's `/culture` page, `/api/core/culture/*`, the cron route, `cultureBlocks.js`, the Culture nav item, the CULTURE_* env/compose lines, the Dockerfile `COPY platform/assets` and the `@resvg/resvg-js` / `fast-xml-parser` dependencies are gone (PR #50's Next advisory bump kept). The app is ClipVault's shape: a Swift WKWebView window (`native/`) that starts a 127.0.0.1-only Node server (Host/Origin/session-cookie guarded) over PGlite in `~/.culture-engine`; desks are `profiles/` (DGTL on, DMTV off); AI is the Anthropic API key or the heuristic. Verified live: starter feeds pulled (110 items, 8 packages), review, captions, PNG + ZIP downloads, DMTV flyer, confirm dialog, quit/kill stopping the server.
- 2026-12-11 — **Culture Engine rebuilt inside the platform for DGTL Group; DMTV kept as a tenant with its engine switched off** (`claude/dgtl-culture-engine-refactor-929aaf`, PR #51). Stephen's standalone `stfphen/dmtv-culture-engine` (research culture news, score it, bulk-generate social graphics) never reached MVP. It is now a tenant-generic Core module, `/culture`, built on the platform's own tenants, roles, AI backend and SSRF guard:
  - **Pipeline:** sources (RSS/Atom/RDF + manual links) → per-tenant dedupe → summary and a weighted 0–100 score on the tenant's own dimensions (brand and rights safety gate to a person) → a package of post, quote card and carousel, captioned per platform → review queue → ZIP export (PNGs + captions + manifest). Claude when configured, a deterministic heuristic otherwise, per step and per run budget (`maxAnalysedPerRun`). The heuristic never writes copy: every line is lifted from the source, and a "direct" quote must appear verbatim in it.
  - **Graphics:** a DGTL editorial pack (1080×1350, black, one gold moment, spark watermark, DGTL wordmark) and the original DMTV flyer pack (1080×1080), drawn server-side with `@resvg/resvg-js` and the vendored Manrope only. Characters Manrope cannot draw (emoji) are dropped before layout, decided by the font's own cmap.
  - **Tenancy:** the `culture` block in tenant config. `lib/tenants/cultureBlocks.js` supplies the code-side block when a stored row has none, so production needs no reseed. DGTL Group is on; DMTV's original lane, 13 scoring dimensions, 8 franchises and 26 sources live in `lib/tenants/dmtvCulture.js` with `enabled: false`. Owners/admins switch any stored tenant on or off in Culture → Settings; the switch writes only the `culture` key (never publishes a draft) and refuses code-only built-ins.
  - **Data:** migration `017_culture_engine.sql` (sources, items, analyses, assets, runs). Routes under `/api/core/culture/*` (guarded; approve needs owner/admin), cron `POST /api/cron/culture/pull` (bearer `CULTURE_CRON_TOKEN`).
  - **Deploy:** `docker-compose.yml` now passes `CULTURE_AI`, `CULTURE_MODEL` and `CULTURE_CRON_TOKEN` through. A test derives the list from the culture code, so a missing one fails `npm test` (it was missing until this check). The image copies `platform/assets` (fonts), and Next treats resvg as an external package.

  Verified on Next 15.5.29 after merging #50's advisory fix (`npm ci`, `npm audit --omit=dev` 0): `npm test` **708** (705 pass, 3 skip without `PASSES_PG_TEST_URL`), 40 of them new culture tests (engine and the Settings switch on PGlite, render, settings); `npm run build` exit 0 (the first attempt failed in `next/font` fetching Google Fonts for the untouched `app/layout.jsx`, and the retry passed). A live click-through on a throwaway Postgres 16 ran every flow: **Pull now against the real feeds pulled 10 sources, 110 items, 8 packages (24 graphics)**; package from Feed, single and bulk approve, the render endpoint (`slide`, `width`, `download`), ZIP export (4 assets → 16 PNGs), import link, and switching DMTV on (its flyer pack rendered). Fixed during the live run: captions leaking the editor note and a placeholder hook, page titles keeping " - SiteName", quoted fragments becoming quote cards, publisher boilerplate in excerpts ("Continue reading…", "Read more at…"), emoji rendering as tofu, the "Pulling…" notice never clearing, and a dangling "·" on DMTV flyers. Dead starter feeds (BlogTO, Reddit's 429s, four DMTV feeds) ship paused with a note.
- 2026-12-11 — **Sample batch of 20 branded social assets added under `social/` (branch `claude/dgtl-media-assets-social-5fc498`).** The repo had no home for DGTL's own social graphics, so a new `social/` folder holds a shared artboard stylesheet (`social.css`, which links the kit's `engine/dgtl-brand-kit/assets/dgtl-tokens.css` and contains no hex literals), `render.py` (Python Playwright to PNG, failing on a Manrope fallback or a missing image and warning on overflow), and `batch-01/` with 20 artboards in six formats (4:5 feed, square, story, LinkedIn 1.91:1 and square, X 16:9), across 18 layout archetypes. `manifest.json` holds a suggested caption for each asset and the `brand-facts.md` line behind every claim. Review caught two fact drifts before delivery: the Anker Nebula job had been framed as a launch, and the Art Villas shoot had been placed in Costa Rica. Neither is in brand-facts, so both were reworded. PNGs render to a gitignored `dist/`. Status: a sample, not approved for posting. Stephen chose to keep `social/` as a top-level folder within the publishing operation. README, CLAUDE.md and the decision log were updated to match.
- 2026-12-11 — **Release gate green again: 13 new production advisories cleared with lockfile updates only** (`fix/platform-audit-advisories`). Since `main` last passed on 2026-10-02, 13 advisories (3 critical, 5 high, 5 moderate) were published against packages already in the platform tree, so `npm audit --omit=dev` in `core-release-gate.yml` failed on every branch, `main` included, whatever a PR changed (found on #49, which touches nothing under `platform/`). `npm audit fix` without `--force` resolved all 13 inside existing semver ranges: `next` 15.5.27 → 15.5.29 (critical RCE in image optimisation via SVG, among others), `cross-spawn` 7.1.2, `proxy-addr` 2.0.8, `@modelcontextprotocol/sdk` 1.32.2, `zod` 4.6.7, `body-parser` 2.4.0, `follow-redirects` 1.16.3, `source-map-js` 1.3.0, `hono` 4.13.24, `fast-uri` 3.1.9, `ip-address` 10.7.7, `qs` 6.17.2. `package.json` changes in one place: the `next` floor goes from `^15.0.0` to `^15.5.29`, so a fresh resolve can never land on a vulnerable 15.x. No new `overrides`. `zod` and the MCP SDK are not direct dependencies; they come in through `@anthropic-ai/claude-agent-sdk`. One transitive major: `@hono/node-server` 1.19.17 → 2.1.11. Every 1.x release is inside the advisory range (≤2.1.2), and MCP SDK 1.32.2 declares `^1.19.9 || ^2.0.5`. Only the MCP SDK's HTTP server transport imports it, and the agent SDK's bundled `sdk.mjs` imports neither it nor the MCP SDK, so the platform's runtime never loads it. Verified on a clean `npm ci`: audit 0, `npm test` 668 tests, 665 pass, 0 fail, 3 skipped (T-C1–T-C3 need `PASSES_PG_TEST_URL`; CI runs them), and `npm run build` exit 0 on Next.js 15.5.29 (63/63 static pages). Lesson: the advisory step can turn `main` red with no commit, so a red gate on an unrelated PR should be checked against `main` before anyone debugs the PR.

- **2026-12-05 — DGTL Artist Sites offer built at `pitches/artist-sites/`** (`claude/artist-sites-offer`; recovered on 2026-12-11 from the main checkout's working tree, where it sat uncommitted on the merged `feat/pass-production-host`). A self-serve $1,000 offer: a brand-accurate 2–3 page artist website with first-year domain, plus an optional email-funnel add-on (setup + monthly), fronted by DGTL with Oction as partner. `index.html` is the sales page (composed via dgtl-pitch-composer, block plan saved alongside), `start.html` is the post-checkout onboarding brief. Unlike other pitches both are **built** from `src/*.tpl` + `offer.config.json` by `build.py`, so prices, Stripe Payment Links and the intake endpoint change in one place. Stripe links and the intake endpoint are empty, so buttons currently route brief-first with an email fallback; add-on, hosting, build-time and revision figures are placeholders awaiting confirmation. `LAUNCH-KIT.md` holds the go-live checklist, email sequences, distribution plan and tracked links; seven social graphics are in `media/social/`. Link check: `checked=1058 missing=0 pending=3 root_absolute=5`.

## 2026-10
- 2026-10-02 (evening) — **Production deploy prepared for `pass.dgtl.ltd` (not run); a hidden blocker found and fixed.** While writing the deploy steps: `platform/docker-compose.yml` passes the app container an explicit `environment:` list, and none of the DGTL Pass, WalletWallet, Apple certificate or Google sign-in variables were on it. As merged (#44–#46), production could never have turned passes on, whatever `.env` said. Fixed on `feat/pass-production-host`:
  - every variable the code reads is passed through, and a test derives the list from the code, so a new one can't be missed (it immediately caught `TWILIO_MESSAGING_SERVICE_SID`);
  - a `pass.dgtl.ltd` Traefik router that serves **only** `/p/*` and static files, so no sign-in page or API exists on the pass host;
  - `npm run passes:setup-tenant` to create a draft, domain-less DGTL pass tenant (or set an existing tenant's `passes` block) and install the pass types. Verified against real SQL: create, idempotent re-run, existing tenant untouched apart from `passes`, refusals.

  The runbook is `docs/operations/dgtl-pass-production-runbook.md`. Also: the CI `next/font` failure recurred on #47 (Google returned an extension-less font URL and Next's loader crashed), so a follow-up task to self-host fonts was raised. Corrected a claim from earlier the same day: losing the pass credential key does not stop issued passes scanning (the scanner checks a stored hash); it stops showing or resending their links.
- 2026-10-02 (later) — **Wallet card design fixed two ways; CI unblocked; PRs #44–#46 cleared to merge with passes off in production.** Stephen's live iPhone test on WalletWallet's free plan worked but showed a plain card (the plan allows a colour preset and text only). He chose "Pro now, Apple later", so both paths are built on `feat/pass-wallet-branding`. **WalletWallet Pro** (`WALLETWALLET_BRANDING=full`) sends the DGTL-signed card's layout, the tier face colour, and the brand-kit strip art, spark icon and wordmark (sharp-rendered data URIs, under WalletWallet's size limits); a key not on Pro falls back to the free card and records why. **DGTL's own certificate** (Phase 5): `pass.json` from the ported `buildPassJson`, art at @1x/@2x/@3x, a SHA-1 manifest, a detached CMS signature built with `pkijs` on WebCrypto, and a dependency-free ZIP. The config validates the certificate at load, and `npm run passkit:setup` handles the CSR and the env. `passkit-generator` was tried and rejected: its pinned `joi` and `node-forge` carry three high advisories, and the gate requires audit 0. OpenSSL verifies every tier's signature against Apple-shaped test certificates. CI on #45/#46 was red: trailing whitespace in three generated previews (the generators now strip it) and a flaky `next/font` fetch. Production deploy was **not** done; the blockers are listed in `17-launch-plan.md`.
- 2026-10-02 — **DGTL Pass Phases 2–3 built, and Apple Wallet without an Apple Developer account, so the passes demo on a real iPhone** (`feat/pass-p2-p3-demo`). Stephen asked for a free or open pass service instead of an Apple ID. There is no way to sign a `.pkpass` without a Pass Type ID certificate, but WalletWallet signs with its own (free for 1,000 passes a month), so Wallet goes through it behind a provider seam. Built: the pass store (the reference transactions plus list/overview/holder lookup), the Core `/passes` module (issue, an "open on your phone" QR, revoke, live scans), the branded holder page `/p/[credential]` in all four tier colours with dead states and one 404, the `/scan` scanner (self-hosted zxing-wasm, verdict screens, manual entry, a photo fallback for http Wi-Fi), migration 016 for the hosted Wallet copy, and `npm run demo:passes` (its own Postgres 16 container, seed, LAN address). Found and fixed in the browser pass: the demo tenant's spark rendered legacy blue (tenant normalisation fills `#0071e3` when `brand.primaryColor` is unset), tier bars counted used single-entry passes as active, and the generic funnel 404 showed on `/p/`. Verified: `npm test` 647 (644 pass, 3 real-Postgres race tests skip without `PASSES_PG_TEST_URL` and pass 3/3 against the demo database); `npm run build` exit 0; audit 0; migrations 001–016 on Postgres 16; 14/14 HTTP end-to-end checks including **20 parallel scans → exactly 1 admit**. Open: the live Wallet tap needs Stephen's free WalletWallet key; the HTTPS device matrix; P4 delivery.
- 2026-10-01 (late) — **DGTL Pass Phase 1 (foundation) built on `feat/pass-p1-foundation`.** Migration `015_passes.sql`, the pure pass modules (`lib/passes/*`), pass config, the `issuer`/`verifier` roles with the capability matrix, invite-only Google sign-in (`lib/oauth/*`, `app/api/auth/google/*`), Google-only staff accounts (no password), the Team tab's Sign-in method, and `/scan` as the pass-only landing. Pass-only staff are refused centrally by `requireSession()` and redirected away from `/admin`, `/admin/invoices` and every Core page. The T-R1 route sweep walks all of `app/api` for both roles; it was mutation-tested (14 leaking routes per role without the central deny). Two UI defects caught in the browser e2e and fixed: the login page's secondary button and the scanner heading were unreadable on black. Verified: `npm test` **613/613** (536 + 77), `npm run build` 63/63, `npm audit --omit=dev` 0, `npm run migrate` 001–015 twice on PGlite, browser e2e on a seeded dev DB. The live Google round trip waits on the OAuth client (P0.6).
- 2026-10-01 (evening) — **`main` reconciled and pushed; release gate fix in PR #44; DGTL Pass realigned; Phase 1 started.** Merged `origin/main` into `main` (`5de31e0`), resolving 5 conflicts: Worklog `db.mjs` and `ops/README.md` took GitHub's newer versions, and the brain logs kept both sides. Verified: npm ci, build, links `missing=0`, JSON ok, and 535/536 against a fresh store. The one failure was pre-existing on GitHub's `main`, and a stale local dev store accounted for a second local-only failure. Pushed (`16ee608..5de31e0`). GitHub's gate then failed on new advisories, as it would have on `main` anyway. PR #44 patches Next 15.5.27 + sharp 0.35.5 (audit 0) and fixes the stale app-identity test (536/536, build 63/63). `feature/dgtl-pass` merged `main` + #44. The passes module note was renumbered to [[2I-Passes]] (2E–2H taken), the migration to 015, and the spec moved to Core-shell routing, `pass.dgtl.ltd` and canonical tokens. Brand kit `repo-surfaces.md` corrected.
- 2026-10-01 (later) — **DGTL Pass redesigned as a branded card system** after Stephen's review. Every pass now carries the DGTL⚡ PASS lockup and the gold DGTL spark, plus its own tier colour: Steel blue, Bronze copper, Silver platinum, VIP black-and-gold. `walletArt.js` has a new composition (tier face, glowing tier field, giant tier watermark, crisp gold spark, tier hairline), rasterized with `sharp` and verified. The email pass card, holder pass page and Wallet now show the same card, and scanner verdicts gained a tier pill. Tests: **75/75 unit + 9/9 SQL**, with new assertions for tier separation, dark faces and brand constants. Every preview fits at 375 px; structural check clean (24 embedded images). Launch plan + checklist: `docs/specs/dgtl-pass/17-launch-plan.md`.
- 2026-10-01 — **DGTL Pass: handoff committed (`4e091e2`), Phase 0 CI written, DGTL brand kit applied to every pass surface.** Handoff package committed on `docs/dgtl-pass-mvp-handoff`. Phase 0 added `.github/workflows/platform-ci.yml`, with `test-and-build` (npm ci → test → build, no `.env`) and `migrations-postgres` (migrate, up-to-date check, re-execute every migration, run `tests/*.pg.test.js`). Simulated locally from a clean `git archive` of the tree: `npm ci` ok, **356/356**, build exit 0. All eight migrations re-ran twice cleanly in PGlite. Not yet pushed, and marking the checks required on `main` is Stephen's step. Brand kit (`engine/dgtl-brand-kit/`) applied:
  - emails: gold 7 px CTAs with → on every tier, gold-tan kickers, 700 headlines, the wordmark PNG (rasterized from the kit SVG, colors verified exact), copyright footer, only the kit's radii;
  - Wallet cards on the black ladder with material labels and spark art (`reference/walletArt.js`, rasterized with the platform's `sharp`);
  - new design targets `previews/wallet.html`, `pass-page.html`, `scanner.html` and `admin.html`, generated from the reference code and the kit's own `dgtl-tokens.css`.

  Tests now **72/72 unit + 9/9 SQL**: brand tokens drift-tested against all three token files, plus kit-rule assertions. Visual check at desktop + 375 px. It found and fixed three layout overflows at phone width (phone frames, the email index grid, SMS URLs) and wrapping table chips. Kit structural check: 12 files, 11 PNG payloads decode, tags balanced. Decision log: gold is the action color on every tier and the material of VIP only (supersedes 09-30).

## 2026-09
- 2026-09-30 — **DGTL Pass MVP designed and handed off (spec + tested reference core; no `platform/` code changed).** New package `docs/specs/dgtl-pass/`: 16 spec docs (product, architecture, data model, API, verification, scanner, Apple Wallet, messaging + CASL gates, brand kit + tier ladder + VIP onboarding strategy, Google OIDC + roles, admin UI, threat model, phased build plan P0–P6, test plan, config/accounts, roadmap) and `HANDOFF-PROMPT.md` for the build agent. It supersedes a first-draft standalone Supabase plan; the module lives in `platform/` ([[52-Decision-Log]]). Reference core in `reference/`: credentials, validity (DST-safe, business-day cutoff), verify decision, brand kit (token drift-tested against `dgtl-editorial.css` + `dgtl-admin.css`), tiers, Apple `pass.json`, five email variants + SMS, and `repository.js` issue/verify/revoke transactions. **Verified: 60/60 unit tests + 9/9 SQL integration tests** running platform migrations 001–008 + draft `015_passes.sql` in PGlite (PostgreSQL 18.3). Email previews (7, real QR) rendered and checked in-browser at 680 px and 375 px. Found and fixed during preview: tenants on their own brand accent were still labelled "Bronze". Module note [[2I-Passes]] (status *proposed*). Next: Stephen confirms the pass host, Apple Developer enrolment and pilot tenant, then Phase 0 (required CI) → Phase 1.

## 2026-08
- 2026-08-25 — **The two deploy portals merged into one: `deploy.dgtl.ltd`.** `deploy/publish-portal/`
  replaces `deploy/portal` (deploy.dgtlmag.com) and `deploy/report-portal` (deploy.dgtl.report).
  Destinations are now data (`targets.json`), not code: `pitch-ltd`, `pitch-mag`, `report`, `audit`,
  `gallery`, `pics`, `mov` — seven, on one shared `DEPLOY_TOKEN` instead of two. `deploy/publish-host/`
  is a new nginx container serving `pitch.dgtl.ltd`, `shoots.dgtl.gallery`, `sets.dgtl.pics` and
  `watch.dgtl.mov`; `decks` and `report-host` keep serving what they already serve. Diagnosed the
  long-standing "audit token doesn't work" complaint on the way in: the report stack **was** live all
  along (`/health` 200, clean `bad token` on a wrong value) — the problem was two tokens and no record
  of which was which, which one token removes. Pitch skills in `engine/` repointed off the dead
  `deploy.dgtlmedia.io` onto `deploy.dgtl.ltd`.
- 2026-08-14 — **DGTL Core Phase 3 implemented locally from merged PR #26.** Added additive
  migration 012, bounded generation/deployment registries, immutable Opportunity context and
  Artifact version chains, scoped service-worker APIs, isolated Git-worktree pitch generation,
  deterministic repository validation, sandboxed routed previews, review/revision/deployment UI,
  exact Message–Artifact snapshots, and Activity/exception integration. The capability audit marks
  audit/report generation unavailable until their external skills are versioned under `engine/`;
  real deploy portals remain disabled. Disposable PostgreSQL 16 applied/repeated 001–012, reconciled
  legacy fixtures with zero orphans, and blocked direct Stage 3 cross-team writes. The real
  `dgtl-pitch-pages` acceptance path created distinct v1/v2 commits, pinned a test Message to v1,
  rejected duplicate result submission, recorded 13 Activities, and performed no production deploy
  or email. The authenticated, fixed-root preview route served the actual generated HTML with CSP
  plus iframe sandboxing. Independent Git-status validation rejects undeclared writes and previews
  reject symlinks/non-regular files. Focused suite: **16/16**; full platform: **423/423**; build:
  **57/57**. [[2E-Artifact-Automation]] · [[13-Data-Model]]
- 2026-08-14 — **DGTL Core Phase 1 + 2 release checkpoint hardened and rehearsed.** Added the
  `Required DGTL Core checkpoint` GitHub Actions gate (repository integrity, PostgreSQL 16
  migrations, explicit Core suites, complete platform test/build, acceptance workflow, Worklog, and
  creator-intake). Migration 011 freezes approved sender/recipient envelopes, adds worker heartbeat
  and outbox indexes, and enforces new composite team relationships. Canonical workers now serialize
  claim capacity per team, recover only pre-attempt leases, and quarantine all post-attempt/provider
  ambiguity for manual review; Resend stays off by default behind release-bound multi-factor config,
  signed Svix events, provider idempotency, and conservative rate policy. A sealed 2026-07-21
  production-shaped dump restored into isolated PostgreSQL 16 and migrations 009–011 reconciled to
  362 companies / 361 contacts / 362 opportunities / 357 research / 1 campaign / 9 messages with
  zero orphans and zero cross-team rows; all deferred constraints validated and direct repeat
  execution was stable. Concurrent acceptance workers split 1/1 deliveries and the repeat drain was
  empty. Full platform **407/407**, Worklog **375/375**, creator intake **26/26**, build 54/54, links
  `missing=0`, and npm audit **0 vulnerabilities** after narrow PostCSS/Sharp overrides. The first
  GitHub run then exposed a nondeterministic Worklog SQLite WAL-startup lock; startup now skips an
  already-WAL database and retries only `SQLITE_BUSY`, with three consecutive 375/375 stress runs.
  Final GitHub Actions run `31771897952` passed repository integrity, standalone app gates, the full
  platform/migration/safe-delivery job, and the aggregate required checkpoint; PR #26 subsequently
  merged to `main` as `4076f44` and is the Phase 3 baseline.
  `docs/operations/dgtl-core-release-checkpoint.md` · [[13-Data-Model]] · [[26-Outreach]]
- 2026-08-13 — **DGTL Core Phase 1 implemented on `codex/core-domain-phase-1`.** Added the
  canonical Company → Contact → Opportunity graph with provenance-bearing Research, canonical
  Campaign/Message/Activity records, Artifact + GenerationJob separation, ExternalLink integration
  references, and reversible spreadsheet-import staging in additive migration 009. Legacy leads,
  target accounts, account campaigns, outreach drafts/queue/events, and calls remain operational
  through deterministic compatibility projections; canonical records win on ID collision and no
  production row is automatically merged or removed. Added authenticated routed modules for
  `/companies`, `/contacts`, and `/opportunities` plus all three detail routes; the old `/admin` and
  host-resolved `/` behavior remain intact. New Core tests: **10/10**; full platform suite:
  **366 passed, 0 failed**; production build on Next 15.5.23 compiled/type-checked, generated 49/49
  static pages, listed all six new dynamic routes, collected traces, exit 0. Architecture/import
  contract: `docs/architecture/dgtl-core-phase-1.md`. [[13-Data-Model]] · [[14-Routes-Map]]
- 2026-08-13 — **Full repository, branch, worktree and operating-platform audit completed.** The
  evidence and recommended target architecture are recorded in
  `docs/audits/2026-08-13-repository-and-platform-audit.md`. Consolidated tested local WIP into
  scoped commits: Worklog v2 (375/375 tests), creator-intake diagnostics (26/26 tests + PHP lint),
  DGTL Residency and Studios Maud pitches/audit, Piano Boutique's explicitly reconstructed findings
  ledger, DGTL Neon, the local ops automation spine, and a non-breaking Next 15 lock refresh. The
  publishing check improved from 19 to five root-absolute warnings and remains `missing=0`.
  **Both migration gates are now clear:** final `npm run build` on merged local `main` with Next
  15.5.23 compiled, type-checked,
  generated 49/49 static pages, collected traces, and exited 0. Production dependency audit is down
  from eight advisories to three high advisories; the remaining npm-proposed fix is a breaking Next
  16 upgrade. The three formerly untracked tenant modules were reviewed: no credentials, two
  compatibility re-exports, but Polish Stone carries a `555` phone number and unproven commercial
  claims that require owner validation before publication. Integration then merged into local
  `main`; 17 fully merged local branches were deleted with `git branch -d`, stale rent-worktree
  metadata was pruned without deleting its branch, and both live worktrees were left clean after
  their remaining files were preserved in named stashes. No remote branch, PR, deployment, or push
  was changed.
  - The inherited five test failures were diagnosed after the merge: tests mocked `fetch`, but the
    SSRF guard performed real DNS before reaching the mock. `enrichWebsite`/`enrichLeadContext` now
    accept an injected lookup used only by fixtures; production defaults are unchanged and existing
    SSRF tests still cover the guard. Final `npm test`: **356 passed, 0 failed**; post-fix build: exit 0.

- 2026-08-01 — **Creator-feature template un-rotted: new packs now validate clean without hand-editing paths.** The template still shipped pre-pack-model relative paths (`../assets/…`, `../index.html`, `../cases/…`) plus a related-card pointing at a `peter-mckinnon.html` that never existed — ~25 broken local refs in every pack built from it, each one hand-fixed after the fact. Fixed at both ends: the template is now authored at pack-hub depth (`../../_shared/…`), and `populate.py` gained `journal_depth()`/`reroot()` so a feature page one level deeper gets `../../../_shared/…` automatically. SKILL.md's path table is now true as written — the "shared CSS/JS" column is marked automatic, only the "own media" column is hand-written, and a feature-page populate example was added. Verified by building the example fields to both depths: `validate.py` → 9 ok / 1 warn (empty `og:image`, a fields-content placeholder) / **0 failures** at each, no manual path editing; `tools/check-links.py` → `checked=859 missing=0` (unchanged — it does not scan `engine/`, which is why this rotted unseen). [[53-Known-Issues]] · [[52-Decision-Log]]

## 2026-07
- 2026-07-28 — **VPS offboard consolidation** (branch `consolidate-vps`): audited `dgtl-offboard-20260721` against the monorepo. VPS app source = `fe2d78a` (nothing newer than `platform/`); decks rig identical. Imported the VPS-only material: 18 live pitch sites into `pitches/` (live-URL slugs kept; old escott draft → `escott-brand`; escott set documented as the portal-led pattern in `pitches/_templates/PORTAL-PATTERN.md`), deploy portal source → `deploy/portal/`, prod decks override, DGTL OS → `os/` (secrets stripped; folded into `apps/dgtl-os/` on 07-28 when the skill-integration branch landed with the 07-18 standalone-product layout — wiring notes now in `apps/dgtl-os/local/README.md`). assets.dgtlgroup.io confirmed stale → retired. Data/secrets remain only in the offline bundle. See MIGRATION.md addendum.

- **07-25 (c)** — **The last untracked work brought into `dgtl` as `apps/` and `sites/`.** Seven items
  existed *only* as untracked files in the retired archive — tracked in no repo at all. Now:
  `apps/dgtl-os/` (terminal.html + `api/` Cloudflare Worker + `local/` Mac server) and
  `sites/polishstone/` (13-page static site) + `sites/on-home-decor/seo-tracker.html`. Two new top-level
  surfaces because DGTL OS is a standalone product per the 07-18 decision and a client's static site is
  neither a pitch nor a tenant funnel; both had been homeless, which is why they were never committed.
  **`zilHu3WT` identified** — not mystery data, a 7.6 MB **zip** of the PolishStone site
  (`oakville-stone-tile/…`), same family as `polishstone-netlify-staging.zip`; both excluded as
  redundant build archives. PolishStone existed as **four** near-identical 7.9 MB copies; kept only the
  newest (`polishstone-site`, 21:30, vs 21:24/19:55/19:38) as the single source. Also de-duped an
  identical copy of the terminal inside `local/`.
  **Secret hygiene:** `dgtl-os-local/api-key.txt` was left behind deliberately — the product reads its
  key from that file and its own `.gitignore` forbids committing it. It currently holds only
  instructions, but the repo root `.gitignore` now carries `**/api-key.txt` so a real key can never
  land. Scan of everything new found one hit: the `sk-ant-xxxx…` placeholder in `.env.example`.
  `tools/check-links.py` now covers `sites/` too and is **scope-aware** about root-absolute links —
  a defect in `journal/`/`pitches/` (served from subfolders) but correct in `sites/` (each deploys at a
  domain root, and PolishStone's `404.html` legitimately uses them). 842 refs, `missing=0`; both
  positive and negative tests pass.
- **07-25 (b)** — **All pitches consolidated into `pitches/` on the pack model.** Six of the seven
  pitch artifacts were tracked in **no repo at all**: five sat under the gitignored `prototypes/pitches/`
  and THE CLIMB was a loose 344 KB file at the archive repo root. Now `pitches/<slug>/` with
  `index.html` + optional `teaser.html` + `media/` + `pitch.json`, registered in `pitches.index.json`:
  **escott** (concept, restructured via `git mv` to preserve history), **dmtv-bose** (client pitch —
  full became `index.html`, teaser beside it), **the-climb** (concept). The three generic
  "Your Brand × DGTL" offer pages (website overhaul, brand redesign kit, influencer activation) went to
  `pitches/_templates/` as clone-per-prospect starting points, not pitches. Deploy scheme
  `pitch.dgtlmedia.io/<slug>/`, confirmed from THE CLIMB's existing canonical tag.
  Fixes: the DMTV × Bose teaser's three "See the Full Pitch" buttons pointed at domain-absolute
  `/full/` — broken locally *and* under the `/<slug>/` scheme — now relative `index.html`; ESCOTT
  gained the meta description it lacked; ESCOTT's six `escott-media/` refs repointed after the folder
  rename. `tools/check-links.py` rewritten to cover `pitches/` as well as `journal/` (it previously
  watched only the journal, which is why none of this was caught), to flag root-absolute links as their
  own class, and to treat assets declared in a pitch's `pendingAssets` as *pending* rather than
  *missing* — so ESCOTT's three never-supplied photos are visible without leaving the check
  permanently red. Verified 746 refs, `missing=0`, and a negative test confirms it still fails on a
  real break.
- **07-25** — **Two parallel migration builds merged; this repo becomes authoritative and
  `content-checkout-funnel` is retired.** Two sessions had independently built a new-repo scaffold:
  `dgtl-repo-plan/dgtl` (publishing-only, prototypes via Git LFS, full app brain) and `dgtl-repo`
  (full consolidation incl. `platform/`, no LFS, hardened `.gitignore`, `MIGRATION.md`). Their
  `journal/`, `engine/`, `pitches/`, `skill-mods/` and `tools/` trees were verified **byte-identical**,
  so the merge was a scope decision rather than a content reconciliation. FAYELLA chose the
  consolidation architecture: **`stfphen/dgtl` supersedes `content-checkout-funnel` for all work**,
  publishing *and* platform. Merged in from the publishing build: the shane-boyer double-hub
  resolution (canonical `index.html` + DJI/YSL spoke cards recovered from the 2.4 MB inlined
  `hub.html`, backlink kit extracted to `backlink-kit.md`), the `a-day-with-swae-lee` relocation to
  `journal/cases/` with 5 inbound refs repaired, `hasMedia` corrections on three packs, and the
  `_headers` + journal `README.md` carry-over. `CLAUDE.md` rewritten for the consolidated goal:
  authority statement, the archive's two non-recoverable assets (~30 branches + PR #2, and
  `prototypes/`), the sellable-B2B-product framing, and **verify-the-migration-first** as the current
  priority ahead of the Funding Program build. `SETUP.md` gained the first-push commands and the merge
  audit result. Verified: link check **740/0**, secrets scan clean (all hits are prose about key
  prefixes), no committed `node_modules`/`.next`/zips/`.DS_Store`, no LFS needed — largest asset
  ~530 KB. **Nothing pushed yet:** blocked on stale git locks (below).
- **07-25** — **Stale `.git` locks found blocking both repos.** `dgtl-repo/.git/index.lock` +
  `HEAD.lock` (07-24 22:38) stranded this repo's bootstrap commit — `COMMIT_EDITMSG` shows the
  attempt was written but never landed, which is why `main` has **zero commits** despite a complete
  tree. Separately, `content-checkout-funnel/.git/index.lock` dates to **07-19 18:10** and has been
  blocking that repo for six days — it is the same lock the 07-19/07-20 auto-syncs reported, which is
  why the brain edits from those runs are still staged-but-uncommitted there. Third occurrence of this
  failure mode in this project; see [[53-Known-Issues]].
- **07-16 (auto-sync)** — **Overnight commit backlog logged.** Four commits landed *before* the 06:0x
  sweep recorded below (git locks were evidently cleared on the Mac; commits flowed 07-15 20:13 →
  07-16 06:36; tree now clean at `feature/platform-landing@61fd3bb`, branch unpushed):
  **`a1e65f5`** *feat(admin): DGTL reskin — shell, pipeline table + drawer, login, cross-tab polish* —
  the full refinement set from 07-12 (c–e)/07-13 (f–h) is now **committed**, closing the
  "uncommitted on the Mac" thread; **`0af5777`** *fix(store)*: **single-flight `ensureSchema`** — the
  admin page fires ~15 list queries via `Promise.all` and the old boolean-only guard let all of them
  run the CREATE/ALTER bootstrap concurrently → Postgres DDL deadlock; now memoized to one in-flight
  `bootstrapSchema()` promise, reset on failure so later requests retry (`lib/store.js`, +21);
  **`f9aaa71`** — the **entire previously-untracked `influence-journal/` microsite committed in one
  81-file commit** (hub, library, Peter McKinnon + Swae Lee flagships, full Shane Boyer partnership
  set + hub, **and** the Season-1 pages burns-twins/dom-vallie/patrick-gillett/season-1 — supersedes
  the "Shane set only, Season-1 later" plan in the 03:57 bullet below; ref
  `feature/dgtl-season1-creators` points here); **`0424b0b`** — **WIP snapshot** committing the rest
  of the untracked 07-12→07-15 work: `skills/dgtl-creator-features/`, `dgtl-deploy/` (blueprint +
  live-setup runbook + decks scaffold), the 07-14 brand-icon library + favicon/manifest/icon-route
  wiring, YouTube hero player + `lib/media/youtube.js` (+ new `tests/youtube-parser.test.js`),
  `dgtl-skill-mods/`, `docs/prompts/` (ref `feature/batch-email-sending` points here). Also on
  **`main`: `fe2d78a`** *feat(infra): make app.dgtlmedia.io the canonical host* — **pushed to
  `origin/main`** (twin ref `feature/app-dgtlmedia-domain`; ⚠️ deliberate `lib/defaultTenant.js`
  conflict with the platform branch — see [[53-Known-Issues]]). NOTE: `main` is registered as checked
  out in a second worktree (`.worktrees/app-domain`, created by another sandbox session) — don't prune
  blind; and a **live 0-byte `.git/index.lock` (06:36)** is again stranded, blocking the next git write
  until cleared on the Mac.
- **07-16** — **WIP sweep committed on `feature/platform-landing` (push pending from Mac — sandbox has no GitHub creds):** `f6c98f9` admin logo-only login, `b98226f` brain docs, `fb2ec8f` Escott pitch page, `b8554ec` **Traefik router fix — rule now includes `app.dgtlmedia.io`** (platform host previously 404'd at the proxy; DNS A record `app.dgtlmedia.io → [retired-vps]` still required). V2 repo git-initialized, `main` @ `94a6c93` (no remote yet). Sandbox gate: 45/51 suites → **334 tests, 333 pass**; single fail = `EPERM unlink data/app-store.json` (mount blocks deletes — passes locally); 6 network-bound enrichment/website suites excluded as before; `platform-template` 8/8. Local `npm test && npm run build` remains the pre-deploy hard gate. NOTE: sandbox couldn't delete git lockfiles — inert `*.orphan*`/`*.done*`/`tmp_obj_*` files stranded under `.git/` in both repos; safe to delete on the Mac.
- **07-16** — **ESCOTT prospect concept page built** (`pitches/escott/escott-concept.html`, single-file static). Brand-concept landing (not DGTL-styled) for a cannabis-operator prospect's family brand around his son "Lucas Jr.": youth Ride Line (dirt bikes/fishing, "Throw the phone back" hook from his own reference media) + adult ESCOTT Family Workwear line (pressed-leaf epoxy panels, numbered 50-piece batches, Jack Daniel's-style heritage positioning) with an explicit youth/adult separation wall (Cannabis Act youth-marketing compliance framed as brand structure). Photo slots auto-swap from `pitches/escott/escott-media/` (crew.jpg, throw-it-back.jpg, workwear.jpg — user must export from iMessage; uploads didn't persist). DGTL credit footer → Book a Call. Verified via Chrome injection (Playwright CDN blocked in sandbox): desktop 1512 + 390px iframe emulation, tag balance + external-request audit clean.
- **07-16** — **V2 repo (`~/Claude/Projects/content-checkout-funnel`): DGTL brand kit applied to all three tenant funnels** with per-tenant accent variations on the shared black/Manrope base — DGTL gold `#F0CF50`, Northbeat seafoam `#4FD1C5`, Meridian ice-blue `#7FADE3` (all `brandFgRgb` black). Implementation follows the V2 theming spec: a scoped `.funnel-dark` class in `app/globals.css` re-points the semantic tokens (`ink/muted/dim/surface/line/page`) + radii (`--r-control: 7px`, `--r-card: 16px`) inside the tenant layout only; accents stay in `lib/mock/tenants.ts` via `brandStyle()`. Admin + public home untouched (still light). Tenant components restyled (hero w/ accent-word headline + per-tenant spark watermark, glassy sticky header, package cards w/ hover lift, DGTL forms); Manrope `<link>` added in root layout. Gate: `npm run lint` ✓, `tsc --noEmit` ✓, `next build` ✓ (13/13 routes; sandbox needed a clean `@next/swc-linux-x64-gnu` reinstall — truncated binary caused silent SIGBUS exits). Desktop+mobile screenshots of all three funnels eyeballed against the kit checklist.
- **07-16** — **DGTL Growth Platform marketing funnel replaces Content Day on the canonical app host** —
  committed `e8b3166` on `feature/platform-landing`. New built-in tenant `dgtl-platform`
  (`lib/tenants/dgtlPlatform.js`) is the **sole claimant of `app.dgtlmedia.io`**; new `"platform"`
  template (`components/platform/*`, 5th registry entry) renders a marketing-first B2B-software page
  in the DGTL brand kit (black, gold `#F0CF50`, Manrope via `--font-manrope` preload:false): hero +
  verified agency stats, 18-logo white marquee (`public/assets/brand/logos/`, from the dgtl-brand-kit
  asset library), problem grid, six module pillars, gold pipeline-rail centerpiece, onboarding steps,
  live-funnel proof (`/t/dmtv-studio`, `/t/elixr`, `/t/on-home-decor`) + 400 Market case, FAQ, and a
  **Register access-request form → `/api/leads`** (`category: platform-registration`,
  `packageId: platform-access` — an honest `capture` package; self-serve signup stays Sprint-2).
  Content Day keeps `dgtlmag.com` + local dev hosts. **Root page gained host-resolved
  `generateMetadata`** (was titling every custom-domain tenant "Content Day").
  `tests/platform-template.test.js` (8 tests) locks passthrough, validation, tagging, roster slugs,
  logo assets, and **exclusive ownership of app.dgtlmedia.io**. Gate: 351/356 (5 sandbox-network
  fails in enrichment/website suites; core 30/30), compile clean; full local `npm test && npm run build`
  still required before deploy. ⚠️ Branch bases off `feature/batch-email-sending` tip and **supersedes
  `main@fe2d78a`'s `lib/defaultTenant.js` domain line — on merge, keep this branch's version** (see
  [[53-Known-Issues]]).
- **07-16** — **Admin login stripped to logo-only DGTL card** (`feature/platform-landing`). Removed the
  "Admin" eyebrow, "Content Funnel Control" h1, and marketing copy from `app/admin/login/page.jsx`;
  panel now shows only the centered DGTL wordmark (34px, gold bolt), email/password, and the gold
  sign-in button. Kept an `sr-only` h1 "Sign in to DGTL" for a11y (utility added to
  `app/admin/dgtl-admin.css` login section; dead eyebrow/h1/p rules removed). Auth flow untouched.
  Matches `docs/PLAN_ADMIN_LOGIN_BRANDING.md` step 3 (simplify content); the loginBrand tenant seam
  remains future work.
- **07-16** — **Shane Boyer brand-partnership feature set (5 pages) + hub — committed to `influence-journal/`.**
  Extended the microsite with five SEO features via the `dgtl-creator-features` skill:
  `creators/shane-boyer-{polaroid,ray-ban-meta,canada-goose,ysl,dji}.html`. Each is name-first
  (title/H1/slug/meta/first-paragraph/`alt`/`Person` schema), ships Article+Person+FAQ JSON-LD, and now
  carries a hero **plus 2 inline `figure.inline` body visuals plus a 6-tile gallery**, with outbound links
  to Shane's verified profiles and the **actual TikTok posts** (Polaroid `#PolaroidPartner` ×3, Ray-Ban
  Meta `#RayBanMetaPartner` ×2, Canada Goose `#partner` ×1). New verified facts added to `sameAs`:
  IG `@shaneboyer_` (~235K), YouTube `@MrShaneBoyer`. **Fact discipline:** YSL FW23 (as a discrete
  campaign) and the DJI partnership are flagged **client-asserted** in-page/sources — no public post or
  campaign fabricated. Pipeline per page: `<slug>.fields.json` → `scripts/populate.py` → `scripts/validate.py`
  (**all 10 ok · 0 fail**) → `scripts/make-standalone.py`. Cross-linked all five ⇄ the main
  `shane-boyer.html` profile ⇄ each other; added a **"Brand Partnerships" section** (6 cards) to
  `influence-journal/index.html` and repointed the main profile's related cards at the new pieces. Added a
  self-contained **hub** `creators/shane-boyer-hub.html` (all imagery inlined; links all six pages + a
  backlink kit + sources) and `creators/shane-boyer-partnerships.sources.md`. Per review feedback, the 2
  inline body figures per article use library images **not** already in that page's hero/gallery so they add
  new imagery rather than repeat. Committed the **Shane Boyer set + shared assets only** (css/js/logos +
  `index.html`) on `feature/batch-email-sending`; the other untracked Season-1 creator pages were left for a
  later commit. Follow-up for the skill itself (bake inline body-figure slots into the template/`populate.py`)
  must be done via **Settings → Capabilities** — the skill cache is read-only from a session.
- **07-15** — **DGTL Influence Journal launched + `dgtl-creator-features` skill authored** (both
  untracked/additive on `feature/batch-email-sending`; no app/tenant code touched). New **editorial
  microsite** `influence-journal/` (33 files): a publication hub (`index.html`) + two fully-populated
  flagship pieces — `creators/peter-mckinnon.html` (person-led profile) and
  `cases/a-day-with-swae-lee.html` (work-led case study) — a blank `{{TOKEN}}`
  `creator-feature-template.html`, and `library.html` = a **Creator Publication Kit of 20 reusable
  DGTL-branded blocks** (editorial / portfolio / social). Shared design system in
  `assets/dgtl-editorial.css` + `dgtl-blocks.css` (black + gold `#F0CF50` Manrope, real client-logo
  marquee), reveal/count-up/scrollspy JS, Netlify `_headers`. Real SEO baked in: per-page JSON-LD
  (`Article`/`Person`/`BreadcrumbList`/`FAQPage`, `VideoObject` on the case study), OG/Twitter meta,
  hub⇄article internal linking. Suggested deploy path `/journal/` on `pitch.dgtlmedia.io`. Paired with a
  new repo skill **`skills/dgtl-creator-features/`** (SKILL.md + references/scripts/examples/assets) that
  turns a creator name/link into a finished feature: research → screenshot real media (Chrome tools) →
  DGTL-voice + SEO copy → `fields.json` → `scripts/populate.py` (token + image injection) →
  `scripts/validate.py` (fails on leftover tokens, invalid JSON-LD, missing `alt`, or an H1 without the
  creator's name) → wire into the hub's backlink network. Engineered to **rank for the person's own
  name** + build a two-way backlink loop; hard fact-discipline (never fabricate stats/quotes/clients or
  "in the DGTL network"). See [[52-Decision-Log]]. **Not committed** — the stale `.git/*.lock` still
  blocks sandbox commits (see [[53-Known-Issues]]).
- **07-14 (b)** — **DGTL icons wired as the published default** (`feature/batch-email-sending`,
  additive — 5 files). Repointed the app's icon fallback chain to the new house set:
  `app/icon.svg` + `app/favicon.svg` swapped from the legacy "DM" / blue-camera marks to the gold
  spark; added `app/favicon.ico` (16/32/48). `app/branding/icon/route.js` no-custom-icon fallback now
  redirects to `/assets/brand/icons/apple-touch-icon.png` (was `/icon.svg` — **iOS ignores SVG
  apple-touch icons**, so the old default gave iPhones no home-screen icon). `app/manifest.webmanifest/route.js`
  fallback icons → DGTL PNGs (`icon-192/512` + `maskable-512`); `theme_color` fallback `#0071e3`→`#000000`;
  `background_color` `#ffffff`→`brand.backgroundColor || #000000`. **Multi-tenant override preserved** —
  tenants that set `brand.appIcon` are unchanged; only the house default moved to DGTL. Verified:
  `node --check` both routes, SVG/ICO well-formed, `tests/branding.test.js` 4/4 green. Full `next build`
  not run (exceeds sandbox exec window) — run `npm run build` locally before deploy.
- **07-14 (a)** — **DGTL brand app-icon library added** (`public/assets/brand/icons/`). New
  additive asset set built from the real DGTL marks (spark bolt + wordmark, gold locked to
  `#F0CF50`): **3 marks** (spark / DGTL monogram / wide wordmark) × **3 treatments** (black+gold
  signature, gold+black inverted, mono-white) = 12 SVG masters, plus a full multi-platform raster
  pack — `favicon.ico` (16/32/48), `apple-touch-icon` 180, PWA `icon-192/512` + `maskable-192/512`,
  PNG ladder 16→1024, `ios/AppIcon.appiconset` (+`Contents.json`), `android/` mipmap densities +
  adaptive fg/bg + `ic_launcher.xml` + play-store 512, `macos/DGTL.iconset` + `DGTL.icns`, sample
  `site.webmanifest`, `README.md`, and a self-contained `icons-preview.html` contact sheet. 115
  files; all PNGs verified (magic bytes + dims), gold sampled exactly `#F0CF50`. **Purely
  additive/untracked** — does NOT touch the per-tenant icon route (`app/branding/icon/route.js`) or
  the legacy `app/icon.svg` (README notes it as the swap-in when retiring the old "Content Day"
  mark, which still uses wrong-yellow `#E9C24A`). Built via the `dgtl-brand-kit` skill.
- **07-13 (h)** — **DGTL admin reskin — cross-tab POLISH pass.** After confirming every tab already
  inherits the dark+gold token treatment (no hardcoded-color breakage found, no charts), did a
  dedicated polish pass in `app/admin/dgtl-admin.css` for the tab-specific widgets: shared `admin-form`
  labels/inputs/hints/errors/checks (used by Outreach/Tenants/Prospecting/Funding); Outreach cards +
  `outreach-metrics` stat blocks + builder rows + `ui-empty` empty state; Tenants summary cards +
  `tenant-editor__section`/diff (before=strikethrough-muted, after=gold) + media-picker dropzone; Calls
  **dial pad** (real bug fixed — `.dialpad__key` used `var(--soft)` = #000 in dark, invisible → now
  `--surface-2` keys w/ gold hover) + `calls-table` DGTL table skin + destructive button styling;
  Prospecting batch/preview cards (were near-transparent → `--surface`); Accounts research groups; and a
  toast fix (`color:var(--white)` would've gone dark-on-dark inside the shell). Preview:
  `prototypes/dgtl-reskin/admin-tabs-preview.html`. All additive CSS, no markup changes. Still
  uncommitted on the Mac; drawer z-index bug (nav was z-1000) also fixed in (g).
- **07-13 (g)** — **Drawer glitch fixed (user screenshots).** The CSS-only lead drawer rendered broken:
  detail text collapsed to one char/line (the detail's own 2-col grid squished inside the narrow drawer)
  and the panel mispositioned (drawer z-index 60 sat under the nav's z-index:1000). Fixed in
  `dgtl-admin.css`: drawer/scrim/header z-index → 1100/1110/1120 (above the nav), detail forced to a
  single full-width column (`display:block`, contact-rows/facts to sane columns), and `name="lead-drawer"`
  added to the lead `<details>` in `page.jsx` so only one opens at a time.
- **07-13 (f)** — **DGTL admin reskin — lead detail DRAWER (CSS-only) + comprehensive rewrite finished.**
  The lead detail now opens as a right-side slide-over driven purely by the native `<details open>`
  state — `.lead-card[open] > summary` becomes the fixed drawer header (with a ✕), `> .lead-detail-grid`
  the fixed right panel over a `::before` scrim — all in `app/admin/dgtl-admin.css`, NO markup/JS change
  to the ~325-line detail block (LeadCallPanel/enrichment/research forms untouched). This resolves the
  drawer that (e) had deferred as risky. **Uncommitted refinements on top of `4d12dfe`** (all in the
  working tree, ready to commit on the Mac): the comprehensive POC-exact `app/admin/dgtl-admin.css`
  rewrite, `components/admin/AdminTabbedShell.jsx` shell restructure, `app/admin/login/page.jsx` reskin,
  and `app/admin/page.jsx` (navCounts/user props + `.lead-table-head`). Admin reskin is now
  feature-complete; next = build/test these on the Mac + a second commit.
- **07-13 (daily sync)** — **DGTL admin reskin base layer COMMITTED.** The first real commit of the
  reskin landed: `4d12dfe` *feat(admin): DGTL brand reskin (scoped token layer + Manrope)* (authored by
  FAYELLA on the Mac, 07-12 23:10) on `feature/batch-email-sending`, adding the two additive files
  `app/admin/dgtl-admin.css` (118 lines, token override layer) + `app/admin/layout.jsx` (26 lines, loads
  Manrope via next/font scoped over `/admin`). This is only the **Phase-1/2 base** (see 07-12 (b)); the
  later refinements — the comprehensive `dgtl-admin.css` rewrite, the `AdminTabbedShell.jsx` Phase-A
  shell restructure, the login reskin, and the lead-table head in `app/admin/page.jsx` (07-12 c–e) —
  remain **uncommitted in the working tree**. The stale `.git/index.lock` that had blocked commits since
  07-04 is now **gone** — commits are flowing again on the Mac (see [[53-Known-Issues]]). This sync also
  clears the backlog of 07-07→07-12 brain edits the lock had held up.
- **07-12 (e)** — **DGTL admin reskin — comprehensive stylesheet + Phase B/C.** User found the Phase-A
  light-override result "messy" (styles.css bled through). Fix: **rewrote `app/admin/dgtl-admin.css`
  as a comprehensive, POC-exact stylesheet** that fully owns the admin look (shell + pipeline
  components specified to the POC's values with `html .v2-admin-shell` specificity, no reliance on
  styles.css bleed). User confirmed the shell now looks right. Then Phase B/C safe wins: added a formal
  **lead table header** (`.lead-table-head`, additive markup in `page.jsx`) with the summary grid
  pinned to matching fixed columns → the lead list reads as a bordered data table (rows still native
  `<details>`, expand in place, all forms intact); reskinned the **login screen** (`app/admin/login/page.jsx`
  + CSS: DGTL wordmark, dark textured card, gold submit). Previews: `prototypes/dgtl-reskin/admin-live-preview.html`
  + `login-preview.html`. **Deferred (by design):** the true side-**drawer** for lead detail — it needs
  moving ~325 lines of interactive detail (LeadCallPanel, enrichment, research forms) into a client
  drawer, which is unsafe to do blind in-sandbox (can't compile; risks core lead tools). Recommended
  doing it as a focused, Mac-tested step. Not built/committed in-sandbox.
- **07-12 (d)** — **DGTL admin reskin — full-POC-match, Phase A (shell chrome).** User escalated from
  hybrid to a 1:1 POC match (markup restructure, not just tokens). Phase A edits `AdminTabbedShell.jsx`
  + `dgtl-admin.css` + one prop-passing line in `app/admin/page.jsx`: sidebar now has the DGTL wordmark
  (desktop-only), a "Workspace" label, nav count badges (quiet, gold on the active tab), and a user chip
  (avatar + name + role + theme + logout) pinned to the sidebar foot; the big header became a glassy
  sticky top bar (tab title + `· Admin` crumb + search) over a view-head (eyebrow + label + description).
  New shell props `navCounts`/`user` are optional with graceful fallbacks; page passes real counts
  (`leads`/`callbackTasks`/`tenants`/`outreachQueue`) + `session.user`. All desktop-only `display`
  rules are scoped INSIDE the `>=1024px` query so the mobile bottom-bar nav is untouched. Verified:
  JSX brackets/tags balanced, CSS braces balanced; static real-CSS preview rebuilt
  (`prototypes/dgtl-reskin/admin-live-preview.html`). Phase B (leads TABLE + detail DRAWER — user's
  pick — plus KPI deltas, funding callout cards, pagination) and Phase C (login + other tabs) still to
  come. Not built/committed in-sandbox (macOS SWC + FUSE limits) — validate on Mac.
- **07-12 (c)** — **DGTL admin reskin — hybrid upgrade pass (still CSS-only).** After previewing the
  token-only reskin against the real `styles.css`, user chose "hybrid": added high-impact POC elements
  to `app/admin/dgtl-admin.css` without any markup change — KPI metric cards as a DGTL grid with a gold
  hero number (`.v2-metrics-scroll` → grid; first `.v2-metric-count` = gold), a formal DGTL data-table
  skin (`.team-users-table`/`.metric-table`: `#2a2a2a` frame, `--surface-2` head row, `#1c1c1c` row
  hairlines, `#0f0f0f` hover, gold `.lead-score`), flat cards (killed soft shadows, hairlines carry
  structure), and a **control-radius fix** (the `--radius:16` for cards had over-rounded `.lead-filters`
  inputs that read `--radius` directly → controls pinned to `--radius-sm`/7px). Rebuilt the real-CSS
  live preview (`prototypes/dgtl-reskin/admin-live-preview.html`) showing the Lead Pipeline as a formal
  table. NOTE: the live app's Lead Pipeline is still expandable `.lead-card`s in markup — showing it as
  a table in the app needs a small `app/admin/page.jsx` change (offered, not yet done).
- **07-12 (b)** — **DGTL admin reskin — Phase 1–2 (admin only), additive + scoped.** Reskinned the
  admin shell + login to the DGTL identity (black + gold `#F0CF50`, Manrope) as **two NEW files**,
  zero edits to `styles.css`: `app/admin/dgtl-admin.css` (token override layer) + `app/admin/layout.jsx`
  (loads Manrope via next/font, imports the CSS, scoped over `/admin` + `/admin/login`). Approach:
  the app already themes via semantic vars, and the admin accent derives entirely from `--blue`, so
  overriding `--blue → gold` cascades to every derived accent token (active nav, focus ring, primary
  button, tints, bg vignette) automatically. Dark block repoints the primitive ladder to pure-black
  surfaces + `#2a2a2a` hairlines + `#F0F0F0/#8a8a8a` text; buttons get 7px / cards 16px via existing
  radius hooks; primary button text forced black on gold; `--info` kept blue, functional set → DGTL.
  **Tenant funnels untouched** (they never carry `.v2-admin-shell`/`.admin-login`) per the "admin only"
  decision. Preceded by a standalone POC at `prototypes/dgtl-reskin/admin-pipeline-poc.html` (passed
  27 brand/structural checks). Verified in-sandbox: CSS valid + DGTL checklist pass; unit suite 342/348
  (the 6 failures are sandbox-only — FUSE `unlink` EPERM + blocked outbound network, unrelated to the
  reskin). **NOT built/committed in-sandbox:** this Linux env has macOS SWC binaries (no linux SWC,
  network blocked) so `next build`/`dev` can't run; and the workspace FUSE mount blocks file deletion
  so git branch-switch/commit can't clear stale locks. Handed the user a branch+commit sequence to run
  on their Mac. Branch ref `feature/dgtl-admin-reskin` was created (points at `bf69c62`) but HEAD not
  switched. Stale `.git/HEAD.lock` + `.git/index.lock` (dated 07-04) present — must be `rm`'d on the Mac.
- **07-12** — **Domain tree + self-hosted deck deploy system planned & scaffolded** (`dgtl-deploy/`).
  Decision: keep the existing hand-managed Traefik as the single edge proxy; adopt Coolify as a
  Phase-2 control plane (maintenance window) rather than letting its bundled proxy fight the live
  app for 80/443. Designed the domain tree (hub `dgtlgroup.io`; `app.`/`api.`/`*` wildcard tenant
  subdomains; brand domains media/influence/mag; ops `deploy.`/`status.`) and wired decks into the
  funnel (deck slug = client slug = UTM campaign; CTA → `app.dgtlgroup.io/checkout`). Built a
  standalone `dgtl-decks` repo scaffold: nginx:alpine static host + Traefik labels
  (`traefik-public`, `websecure`, certresolver `letsencrypt`, priority 100) routing
  `(Host(dgtlgroup.io)||www) && PathPrefix(/pitch)` → `dgtlgroup.io/pitch/{client}`. Mirrors the
  app's GitHub-source-of-truth `deploy.sh` pattern; `new-deck.sh`/`build-index.sh`/`preview.sh`
  helpers. Verified in-sandbox: scripts lint clean, compose YAML valid, placeholders fill, served
  200 for decks+gallery / 404 for miss. Deliverables: blueprint + LIVE-SETUP-RUNBOOK. Phase 1
  (decks live) is zero-risk to `dgtlmag.com`; not yet executed on the VPS (awaiting user).
- **07-11 (f)** — **Tower v3: UX + Toronto realism pass** (user feedback: floors too sparse/dark,
  scroll not sticky, wants tap-to-advance; wants Google-Maps-grade city accuracy). Core: scroll
  magnet-snap to stage centers (debounced, never fights active scrolling), gold next-floor arrow
  button, lighter copy scrim, camera pulled closer with downward look, face mullions removed,
  brighter materials/fog/ambient fills, portrait-aware hero curves (CN Tower framed on mobile).
  Google 3D tiles ruled out (ToS forbids baking meshes; streaming needs API key + heavy) and
  Overpass/OSM unreachable from sandbox → hand-modeled real geography instead: CN Tower repositioned
  + LED strips at true 158u scale, Rogers Centre dome, financial-district landmarks (FCP, TD trio,
  Scotia, Commerce Court, Bay Adelaide, Brookfield, L Tower) at true relative positions with identity
  highlights. All 8 floors densified by sequential agents (parallel agents on the mounted folder
  silently lost writes — only first-in-batch landed; sequential fixed it): dolly track + lighting
  grid, code wall, creator set + vanity, war table + ticker band, gantry crane + welding sparks,
  L-conveyor + scan gate, lobby spark sculpture + elevator lanterns, rooftop fire table + bar.
  Suite: 26,479 tris / 1,614 meshes, all 18 modules pass harness; bundle 106 KB; zip 184 KB.
- **07-11 (e)** — **Real-time 3D "DGTL Tower — Toronto" built and swarm-detailed** at
  `prototypes/dgtl-scroll-world-3d/` (user pivoted the concept to an office tower in the Toronto
  skyline; no Higgsfield dependency). Core scroll-scrubbed Three.js engine (world3d.js: chrome +
  camera CatmullRom path + module registry with `build(ctx)->{group,animate(t,u)}` contract,
  proximity-reactive lighting) + 18 parallel subagents: 8 floor modules (lobby→rooftop, each ≤9k-tri
  budget, animated tallies/conveyors/tickers/string-lights) and 10 skyline modules (downtown core,
  detailed CN Tower w/ blinking aviation beacons, Rogers Centre + harbour wheel, background depth
  bands, midground fill, broadcast masts + night flight, Lake Ontario w/ cruising ferry, street grid
  w/ moving traffic, moon/stars/clouds, layered haze + hero-tower dust + exterior/plaza). All 18
  verified by headless budget harness (`spec/check_module.cjs`; repo-root ESM forced the .cjs): total
  17,774 tris / 1,098 meshes. esbuild bundle `app.min.js` 75 KB; deploy zip
  `prototypes/dgtl-tower-3d-netlify.zip` **174 KB** (vs 193 MB video build). Audit + plan at
  `spec/audit-plan.md`. Pending: live Chrome QA on deployed URL (camera framing tune).
- **07-11 (d)** — Higgsfield connector reconnected and re-verified: account STILL `free`/10 cr,
  0 transactions, generation refused ("Requires basic plan or higher") — trial fulfillment
  confirmed broken on Higgsfield's side. Next action is on the user: escalate to Higgsfield
  support/Discord with the receipt; do not re-pay. See [[53-Known-Issues]] +
  `prototypes/dgtl-scroll-world/spec/journey.md` NEXT STEP.
- **07-11 (c)** — **Procedural animated preview shipped (no Higgsfield needed):** all 8 flight legs
  rendered in-sandbox (`spec/preview_render.py`, PIL/numpy one-point-perspective gold-wireframe rooms,
  1080p/24fps/8s each) with frame-identical gold-wash seams (measured mean|diff| = 0.0 at all 7 seams),
  encoded to scrub spec (crf20 g8 + 720p g4 mobile siblings, 196 MB), posters regenerated from frames.
  Full Netlify zip rebuilt (`prototypes/dgtl-scroll-world-netlify.zip`, 193 MB, 27 entries). The page is
  now a complete working scroll-world; Higgsfield footage remains a drop-in file swap per journey.md.
- **07-11 (b)** — **Scroll-world generation pipeline switched to the Higgsfield MCP connector and
  checkpointed.** Sandbox allowlist is boot-fixed (CLI/API/upload/result-CDN all blocked; background
  procs killed between bash calls), so generation runs host-side via MCP; frame handoffs + result
  downloads go through the Chrome extension (canvas frame-extract → presigned PUT; one user drag for
  final mp4s). Costs preflighted: stills 7 cr (2k high), legs 72/36/28 cr (1080p std / 720p std /
  720p fast) → full run ≈ 632 cr + buffer. Account verified (Fayella / fayellamusic@gmail.com,
  free plan, 10 cr). **Blocked at checkpoint:** 3-day Plus trial (100 MCP-only credits) checkout
  completed via Apple Pay ($0 card-setup) but Higgsfield's `payment-success` page 404s and the trial
  never activated (plan free, transactions empty, trial_status pending); connector session then
  invalidated → needs reconnect + re-verify. Nothing generated, zero credits spent. Full resume
  runbook: `prototypes/dgtl-scroll-world/spec/journey.md` (NEXT STEP section).
- **07-11** — **DGTL "Walk the Studio" scroll-world directory page scaffolded** at
  `prototypes/dgtl-scroll-world/` (standalone, not wired into the app, not committed): scroll-scrubbed
  continuous camera flight through a photoreal black+gold DGTL studio — lobby + 6 department scenes
  (content, web/software, influencer/social, paid media, activations, DTC ecomm) + boardroom finale,
  each department linking out (currently the aesthetic-semolina Netlify pitch page). Engine
  (`scrub-engine.js`) + DGTL-themed `index.html` + placeholder stills working now; AI scene/video
  generation (Higgsfield, 8 stills + 8 sequential legs, architecture A, seedance_2_0, mobile-beta
  encodes) is specced in `spec/journey.md` + `spec/prompts.sh` + `spec/generate.sh` but **blocked in
  this session: sandbox network allowlist denies higgsfield.ai (fixed at boot; needs new session after
  widening network access)**. Ops gotchas (no surviving background procs → submit+poll; hf CLI via
  curl from GH releases) documented in journey.md.
- **07-09** — **Three generalized pitch-page templates built** at `prototypes/pitches/` (single-file
  HTML, not wired into the app, not committed): `pitch-influencer-activation.html` (influencer/UGC
  brand activation, organic + paid), `pitch-website-overhaul.html` (full website redesign + digital
  infrastructure modernization for legacy corporations), `pitch-brand-redesign-kit.html` (full
  rebrand + branding development kit incl. print/signage/NFC). All match the Modern Sense × DGTL
  reference pitch (dark/gold editorial style, numbered sections, pillar structure) and carry
  `data-slot` attributes + top-of-file manifests so the app can personalize them per prospect.
  Note: the Modern Sense pitch source itself is NOT in the repo (lives only on Netlify).
- **07-07** — **DGTLMag "Living Issue" BookShell concept prototyped.** New standalone single-file
  interactive prototype at `prototypes/dgtlmag-living-issue.html` (not wired into the app, no PR):
  closed-cover landing → 3D open animation → spine menu drawer, right-edge page tabs, contents
  spread as home, index-as-marketplace with live search, profiles-as-pages with marginalia actions
  (follow/save/share/feature), drops as loose inserts, back-cover submit form, bookmark ribbon +
  saved drawer, keyboard nav, mobile single-page fallback, faux URL chip showing the underlying
  `/profiles/*`-style routes. Fonts follow the design-direction set (Fraunces + Space Grotesk).
  Decision pending: whether this replaces the dgtlmag.com homepage (would be a new branch, not a
  revision of an existing PR).
- **07-04 (daily sync)** — Brain doc catch-up for the batch-email work: [[26-Outreach]] rewritten for
  the send engine/drip/signed unsubscribe, [[13-Data-Model]] gained migration 008, [[14-Routes-Map]]
  gained `queue/approve` + `/api/cron/outreach/drain` + the fixed unsubscribe row, [[00-Home]] status
  refreshed (branch `feature/batch-email-sending@33273d0`, prod = `main@32c9f73`, dgtl-group merged
  but undeployed). Dev-work bullets below were written in-flight by the day's commits.
- **07-04** — **Batch email sending BUILT (`feature/batch-email-sending`, off `main`).** Made outreach
  batch sending work end-to-end + added automations. **Shipped:** shared send engine
  `lib/outreach/sendQueue.js` (`sendApprovedItems`) that both the manual route and a new scheduled
  drain call; **claim CAS** (`claimOutreachQueueItem`, approved→sending) that closes the
  **double-send race** (audit open item); **dry-run/mock provider seam**
  (`lib/integrations/{emailProvider,mockEmailProvider}.js`, opt-in via `OUTREACH_DRY_RUN`/campaign
  `testMode`, never auto in prod — mirrors telephony); **scheduled sends** via token-authed
  `POST /api/cron/outreach/drain` (`OUTREACH_CRON_TOKEN`, host-cron trigger) over
  `listDueQueueItems`; **follow-up drip** (a sent intro schedules an approved `step=1` row the drain
  later sends; stop-checks on reply/booked/opt-out + eager cancel in the events route); the
  **queued→approved** transition + "Pending Approval" UI (queued items were dead-ends before);
  campaign UI for follow-up template / delay / test mode. **Compliance:** real signed
  (`lib/outreach/unsubscribe.js`) one-click unsubscribe link + `List-Unsubscribe` headers, and the
  **H4 fix** — `/api/unsubscribe` now requires a token and writes a **team/tenant-scoped**
  suppression (no more `tenant_id=NULL` global row). Migration **008** (campaign
  follow_up_template_id/follow_up_delay_days/test_mode + queue.step). New `scripts/seed-outreach-demo.js`
  (`npm run seed:outreach-demo`). **Verified:** 348/348 tests (14 new in `tests/outreach-send.test.js`),
  build clean; seed→dry-run send→drip→drain driven end-to-end in the file store. Left the hero WIP
  untouched. See [[26-Outreach]] / [[53-Known-Issues]].
- **07-04** — **DGTL Group agency page MERGED: `main` @ `4abc81f`** (fast-forward of
  `claude/dgtl-group-agency-page-87s280`, 5 commits). Local gate on the merged tip: 334/334 tests,
  clean build, `seed:tenants --only dgtl-group` upserted the row, all 7 tenant routes 200 (incl.
  the new `/t/dgtl-group`), compliance disclaimer verified in SSR HTML. **Not yet deployed to the
  VPS** — prod deploy needs the runbook + `--only dgtl-group` seed; dgtlgroup.io DNS still doesn't
  point at the platform. A parallel local implementation of the same brief exists on
  `feature/dgtl-group-page` (pushed, fully verified, PR never opened) — **superseded by this merge;
  do not also merge it** (same tenant id/slug/domains + registry/seed edits would collide).
- **07-04** — **DGTL Group agency page BUILT on `claude/dgtl-group-agency-page-87s280`: new tenant
  `dgtl-group` + fourth template `agency`.** The agency's own brand page at `/t/dgtl-group`
  (config `lib/tenants/dgtlGroup.js`, id `tenant_dgtl_group`, domains `dgtlgroup.io`/`www`), rendered
  by the new `components/agency/` template (`template: "agency"` in the registry; own
  `Agency.module.css` on isolated `--ag-*` vars — dark locked, gold `#F0CF50` single accent, Geist
  Mono numerals). Sections: hero (75+ campaigns / $1M+ revenue / 250M+ reach), Content Day offer
  ladder (canonical ids), verified results wall (Guild's Garage + DMTV numbers, artist/brand name
  marquee), white-label roster linking `/t/dmtv-studio` `/t/elixr` `/t/on-home-decor`, Growth
  Platform rail, compliance-safe funding band → `/t/funded-growth`, about, FAQ, Start-a-project +
  Join-DGTL forms. All 4 lead categories verified end-to-end tenant-scoped (`project-inquiry`+packageId,
  `funding-interest`+`funding-fit-scan`, `whitelabel-inquiry`, `team-application-<track>`+contactTitle).
  Gate: 333/333 tests, clean build, SSR + sibling regression green, desktop/390px screenshots.
  **Also fixed a real reduced-motion a11y bug in shared `components/motion/Reveal.jsx`/`Stagger.jsx`**
  (divergent client branch stranded the server's inline `opacity:0` after hydration — showcase +
  agency content was permanently invisible under `prefers-reduced-motion`; now same markup both
  modes with zero-duration transitions). No founder name printed (public "Will Giroux" vs internal
  "Stephen" unresolved). NOTE: the `new-tenant-page` skill referenced in the goal brief does not
  exist in-repo; substituted template-library-expander conventions + DMTV Studio precedent.
- **07-04** — **Template library MERGED + DEPLOYED: dgtlmag.com runs `main` @ `32c9f73`.**
  Fast-forward merge of `feature/template-library` (11 commits) after a full local gate (326/326
  tests, clean build, 22-tenant smoke matrix + 4 generated tenants all green on the mechanical
  pre-flight). Operator ran the runbook (backup → wipe-preserving-.env/uploads/backups → extract →
  build → migrate no-op → **no seeding**). **External smoke green:** `/`, `/t/dmtv`,
  `/t/dmtv-studio`, `/t/elixr` all 200; `/t/dmtv` still renders the fallback path
  (`data-direction="premium-agency"`, zero `--fp-*` inline vars — the zero-drift promise held);
  showcase content intact; new variant CSS (`package-compare`) confirmed in the compiled chunk.
  Feature branch pushed to origin for history.
- **07-03/04** — **Template & Asset Library BUILT on `feature/template-library`** (9 commits, executes the
  master prompt end-to-end). New: `lib/tenantBuilder/verticalPresets.js` (4 research-backed verticals:
  agency, pro-services B2B, SaaS/ecom, local/trades; closed key shape, **no default preset** — absence =
  pre-preset behavior) + `lib/tenantBuilder/sectionVariants.js` (closed variant registry: hero 3,
  packages 3, references 5; precedence explicit > preset > direction > default); `resolveDesign` composes
  both (preset wins sectionOrder). Funnel Hero/Packages/References extracted to
  `components/funnel/sections/` with per-section VARIANTS maps; 6 new compositions (comparison,
  single-offer, logo-wall, stat-band, case-strip, testimonial-editorial). **Third archetype `authority`**
  (`components/authority/`, long-form credibility page) registered in the template registry; themes via
  the same `--fp-*` tokens in module CSS. Generator accepts operator-chosen `verticalPreset` (never
  model-authored), injects copyFrames/proofPattern + tightened COPY_RULES (em-dash ban, eyebrow rationing,
  3-5-word hero headline); TenantBuilder gained a vertical picker (affinity pre-selects direction).
  Research: `docs/design-research/` (4 vertical notes + asset prompt sheet). Verified: 22-tenant smoke
  matrix (`scripts/seed-smoke-tenants.js`), mechanical pre-flight green, browser visual audit (fixes:
  tokenized `.portfolio-card`/`.testimonial`/`.package__badge`, authority output tiles, configurable
  checkout labels), showcase isolation proven (zero direction-token leak), **324/324 tests + build clean**;
  frozen `resolveDesign` snapshots prove zero drift for existing tenants.
- **07-03 (night)** — **DMTV Studio showcase MERGED + DEPLOYED: dgtlmag.com runs `main` @ `44ea917`.**
  Merged `claude/dmtv-website-redesign-7xlpzn` (`52a86e6`, cloud ultraplan build) into `main`
  (`5736377`; brain-doc conflicts resolved as chronological union), added `--only <slug,…>` to
  `scripts/seed-tenants.js` (`44ea917`) so prod seeding can add a tenant without overwriting
  Tenant-Editor edits on existing rows. 295/295 + build green on the merged tip. Operator ran the
  runbook (backup → wipe-preserving-.env/uploads/backups → extract → build → migrate no-op →
  `seed-tenants.js --only dmtv-studio`). **Smoke green:** `/`, `/t/dmtv`, `/t/dmtv-studio` all 200;
  showcase content + new-code marker (`youtube-resolve` 405) verified; visible package prices render
  single-`$` (the `$$` in the RSC flight payload is React's escaping for `$`-prefixed strings —
  documented here so nobody "fixes" it). Existing 5 tenant rows untouched.
- **07-03** — Authored **template-library master prompt** (`docs/prompts/template-library-master-prompt.md`)
  + companion skill (`.agents/skills/template-library-expander/`): phased, quality-gated plan to expand to a
  15-template matrix (3 archetypes × 5 directions), add `verticalPresets.js` + section-variant registry +
  vertical asset packs across 4 verticals (agency, pro-services B2B, SaaS/ecom, local/trades). Sourcing:
  original reference-informed only (white-label-safe). No code changes yet — build runs from the prompt.
- **07-03 (evening)** — **DEPLOYED: dgtlmag.com now runs `main` @ `44187af`** (YouTube hero feature +
  polish; operator ran scp + ssh with the pre-built clean bundle — first bundle to correctly
  **exclude `.env`/`.env.local`**, and **no `seed:tenants`** so Tenant-Editor edits on prod rows
  survive). Cutover watched externally: new-code marker (`/api/admin/media/youtube-resolve`)
  flipped 404→405 at 18:02 with zero downtime (site 200 throughout). **Post-deploy smoke green:**
  all 5 funnels + www/TLS + admin login 200; youtube-resolve returns 401 JSON unauthenticated;
  default funnel pixel-stable (0 `--fp-*` vars); hero image LCP intact. `YOUTUBE_API_KEY` verified
  locally (Data API path); operator to confirm it's in the VPS `.env`. → `docs/DEPLOY_NEXT.md`.
- **07-03 (later)** — **YouTube hero polish (`fix/youtube-hero-polish` → `main`).** (1) A playing video
  now **replaces** the hero image outright: iframe at full opacity, poster fades to 0 via a
  `data-video-playing` attribute the player stamps on the hero container (chose the attribute over
  `:has()` — Chrome 149 showed a dynamic-invalidation quirk, and attributes survive React re-renders
  + old Safari). Shade gradient stays for headline legibility. (2) **True cover scaling**: cq-unit CSS
  replaced by JS sizing (`coverSize()` in `lib/media/youtube.js`, unit-tested; ResizeObserver for
  rotation/mobile) that is **content-aspect-aware** — oEmbed dims are captured at resolve time into
  `heroVideo.aspect`, so 4:3 classics/verticals get YouTube's in-player bars cropped, not letterboxed
  (verified live: oEmbed reports 1.3333 for a 4:3 video). (3) **Hidden-tab bug fixed**: the playback
  watchdog now waits for `visibilitychange → visible` before its clock starts — previously a
  background-tab visitor would arrive to a killed video. (4) `YOUTUBE_API_KEY=` added to
  `.env.example`. 289/289 + build green; CSS/geometry verified in-browser (transition-free computed
  checks; window occlusion pauses transitions). **Correction to yesterday's note:** the "googlevideo
  blocked" diagnosis was wrong — the automation Chrome window was merely occluded
  (`visibilityState: hidden` pauses embeds/autoplay/transitions); nothing is blocked on this network.
- **07-03** — **DMTV Studio showcase page BUILT (`claude/dmtv-website-redesign-7xlpzn`).** A second,
  independent DMTV tenant (`dmtv-studio`, `lib/tenants/dmtvStudio.js`) rendered by a NEW bespoke
  template: `components/showcase/ShowcasePage.jsx` ("Broadcast Underground" — dark theme, DMTV
  yellow accent, Bricolage/Space Grotesk display, CSS module `Showcase.module.css`). Renderer
  selection is generic via a new top-level tenant config field `template` +
  `components/templates/registry.js` (fallback = funnel; `/t/dmtv` byte-identical, verified by
  screenshot). Sections per the DMTV team's brief: video hero (Underground Showcase loop via
  `YouTubeHeroPlayer`), packages scroll-snap carousel + inquiry strip, video wall, A Minute of
  Music (real reel links + submission form), live concert band, about, short-films strips, FAQ,
  brand partnering, team applications (SALES/PRODUCTION/CASTING). All four forms post to
  `/api/leads` tagged via `category`/`packageId`/`contactTitle` (live-verified: 4 leads landed
  tenant-scoped in the store). Real media: YouTube `T_xIf3tkGls` + `HrPVuOFeL2Y`, IG reels as
  designed link cards. **292/292 tests + build green** (6 new tests in
  `tests/tenant-template.test.js`). ⚠️ Sandbox blocked img.youtube.com/picsum so thumbnails
  need an eyeball check on an unblocked network; short-film strips use placeholder photography
  until the team supplies stills.
- **07-03** — **YouTube hero media SHIPPED (`feature/youtube-hero` → merged to `main`).** Tenant hero
  can now loop a **single video**, a **playlist in order**, or a **channel's uploads shuffled**
  (uploads playlist `UU…`, 200-item embed cap), configured in the Tenant Editor media slots:
  paste link → Detect (`/api/admin/media/youtube-resolve`; handles resolve via optional
  `YOUTUBE_API_KEY` or SSRF-guarded page fetch — live-verified against real YouTube incl.
  `@handle → UU…`) → video-vs-playlist choice for dual URLs → save via the audited edit-route
  media patch. Config: `media.heroVideo {url,kind,videoId,playlistId}` (sanitize coerces invalid
  to empty; media block now sanitized for the first time). Render: `YouTubeHeroPlayer` (IFrame API
  all kinds, reveal only on PLAYING, idle-deferred so the image stays LCP/poster, watchdog+onError
  → silent image fallback, reduced-motion = image only), wired into full-bleed (under the shade)
  and split hero variants; `.hero__video` cq-unit cover CSS. **286/286 tests + build green.**
  ⚠️ Verification note: this Mac's network/Chrome blocks googlevideo.com media delivery (even
  youtube.com itself can't play), so live playback could not be eyeballed locally — instead the
  blocked environment proved the graceful-degradation path end-to-end (player ready → no media →
  watchdog → image stays, zero errors). Playback needs an eyeball check on an unblocked network
  after deploy. Draft previews seeded: `/t/verify-yt-{video,playlist,channel}?preview=draft`.
- **07-03** — **REDEPLOYED: dgtlmag.com now runs `main` @ `14a746b`** — the consolidated tip is fully
  in production (security fixes C2/H1/H2/M1/M2, admin Dark Command-Center, funnel design control +
  media library). Pre-deploy: added the missing `./uploads:/app/public/uploads` compose mount
  (`14a746b`; standalone output snapshots `public/` at build time) with `chown 1000:1000` for the
  non-root `node` user; wipe now preserves `.env` + `uploads/` + `backups/`. VPS run clean end-to-end:
  DB backup → migration **007** applied → **seed:tenants 5/5** (the `upsertTenantConfig` slug fix
  proved out on the previously-colliding `on-home-decor`) → container recreated → local 200.
  **External smoke green:** all 5 funnels + `/admin/login` 200; hero via `/_next/image`; default funnel
  pixel-stable (0 `--fp-*` vars in served HTML). Note: `data-theme="dark"` only renders on the authed
  admin shell (`AdminTabbedShell`), not the login page — eyeball the dark command-center at next login.
  Remaining ops: C1 key rotation + H3 strong `POSTGRES_PASSWORD` (operator deferred, "later"),
  Stripe webhook registration, uptime monitor. → [[41-Deployment-Runbook]] · [[53-Known-Issues]].
- **07-02 (night)** — **DEPLOYED: dgtlmag.com now runs `main` @ `814f861`** (first production sync since
  the months-old snapshot — ships the UI overhaul, Portfolio P0, enterprise MVP, migration 006). Operator
  ran the tar-bundle sequence (runbook Path A; DB backed up first, `.env` preserved). Two failed attempts
  first: (1) `seed:tenants` hit `tenants_slug_key` — prod already had an `on-home-decor` row under a
  different id; **fixed in `lib/store.js` `upsertTenantConfig`** (PG path now resolves by `(team_id, slug)`
  before the id-keyed insert, matching file-store semantics; verified against a decoy collision on local
  pg; 208/208 + build) — and the `&&` chain meant `up -d --build` never ran; (2) second run's paste showed
  fully-cached layers + `curl` connection-reset, which was just boot timing. **External smoke green:** all
  5 tenant funnels + `/admin/login` 200, `www` 200/TLS, new-build hero via `/_next/image`, funded-growth
  funding markup, portfolio section correctly absent (no tenant populated). Unverified from outside:
  whether the VPS `seed:tenants` re-run used the fixed image (tenants render from built-ins either way).
  **VPS is one deploy behind current `main`** — the `716e5b2` redeploy (migrations 007, uploads volume)
  is the next ship. → [[41-Deployment-Runbook]] · `docs/DEPLOY_NEXT.md` · [[53-Known-Issues]].
- **07-02 (late)** — **Repo CONSOLIDATED: everything merged to `main` @ `716e5b2` and PUSHED; redeploy-ready.**
  Sequence: committed the audit tree's doc WIP + a chore commit tracking the taste-skill pack /
  audit docs / brand asset (root `.obsidian/` + `.claude/worktrees/` gitignored) → merged
  `audit/2026-07-02` (`718e472`, clean) → merged `feature/funnel-design-control` (`716e5b2`; only
  the two brain logs conflicted, resolved as chronological unions — styles.css/store.js/16-Design-System
  auto-merged). **Gates: 272/272 tests (208 base + 26 audit + 38 funnel), clean build, migration 007
  applied to local pg, runtime smoke green** (default funnel pixel-stable with 0 `--fp-*` vars, DB
  tenants render, dark-cinematic preview correct, admin login 200). Removed a stale clean `/tmp`
  deploy-main worktree (operator-approved) that was blocking the main checkout. `npm audit` = 2
  moderate, **accepted as L6** (postcss via next; no non-breaking fix). `docs/DEPLOY_NEXT.md`
  refreshed for `716e5b2` (migrations 006+007, seed:tenants, **`public/uploads` volume**, MEDIA_*
  vars, dark-first admin note). Remaining before/at redeploy: operator SSH deploy, C1/H3 rotations,
  H4 unsubscribe, pg dedupe parity; PR #2 (`origin/feature/prospect-enrichment-integration`) still
  open on GitHub. Historical `backup/*`/`wip/*`/`rescue/*` branches untouched per the 07-01 decision.
- **07-02** — **Funnel Design Control upgrade SHIPPED on `feature/funnel-design-control`** (per
  `docs/PROMPT_FUNNEL_DESIGN_CONTROL.md`; worked in an isolated worktree off `main` to avoid the
  admin-command-center WIP in the main tree). All four features: **(1) design directions** — 5
  data-driven token specs (`lib/tenantBuilder/designDirections.js`), `design` block in config,
  `--fp-*` CSS layer with per-literal fallbacks, FunnelPage section registry + hero variants
  (full-bleed/split/typographic), picker cards in TenantBuilder, 4 new `next/font` display faces
  (preload:false); **(2) tenant editing** — `lib/tenantBuilder/editTenant.js` (allowlist merge,
  clobber-proof via schema, defaultPackageId repair) + `configDiff.js`, `/api/admin/tenants/edit`
  (NL + deterministic patch modes, GET draft), TenantEditor panel (prompt box, changed-paths diff,
  per-section forms, direction switcher, publish/republish); **(3) copy limits** —
  `copyLimits.js` single table → schema maxLength/min-maxItems + advisory warnings (no truncation),
  SYSTEM_PROMPT rewritten (benefit-led, char budgets, no fabricated media URLs); **(4) media
  library** — migration `007_media_assets` (+ ensureSchema mirror + file-store branch), `lib/media/`
  local provider behind `getStorageProvider()`, magic-byte upload validation (no SVG, 10MB),
  `/api/admin/media` (POST/GET/DELETE + reference check), `mediaId` slots (hero/portfolio/logos)
  resolved server-side by `resolveTenantMediaConfig` in both public page routes, MediaPicker wired
  to every slot. **Verified:** `npm test` 246/246, `npm run build` green; dev-server render checks —
  all 5 direction previews show correct `data-direction`/hero variant/section order, mediaId hero
  resolves through next/image, default tenant renders with **zero** `--fp-*` vars (pixel-stable).
  Decisions in [[52-Decision-Log]]; docs: [[16-Design-System]] · [[14-Routes-Map]] ·
  [[2D-Portfolio-Media]] · [[43-Environment-Variables]]. **Merged to `main` 2026-07-02** together
  with `audit/2026-07-02` (this entry resolved as a chronological union in that merge).
- **07-02** — **Admin "Dark Command-Center" reskin Phases B–D shipped** (on `audit/2026-07-02`:
  `97f1252`, `35916a2`, `3e935bb`; the former uncommitted admin WIP is now committed). Admin-only —
  funnel + all contracts untouched, no logic/route/data changes. **Phase B:** admin is now
  **dark-first** (`useAdminTheme` defaults dark; toggle + light still work) with a deep
  command-center palette (`--bg #08080b` + accent tint, layered surfaces) and new accent/glow/
  elevation tokens (`--accent-fg/-tint/-line`, `--focus-glow`, `--glow`, `--card-grad`,
  `--card-shadow/-hi`) derived from `--blue` so any tenant accent works, AA. **Phase C:** bolder
  shell header + accent eyebrow, glowing sidebar active rail, KPI pills → elevated Geist-Mono metric
  cards. **Phase D:** panels/cards elevated (`--card-grad` + `--border-strong` + `--card-shadow`),
  inset inputs with glowing focus ring, uppercase table headers + row hover, hairline pill borders.
  SSR fix (`35916a2`): shell emits `data-theme="dark"` server-side so admin paints pre-JS (was
  hidden until the client resolved the theme; no hydration mismatch). Phase-A preview:
  `docs/specs/admin-command-center-preview.html`. Build clean + node tests green per commit;
  Phases C–D verified in-browser in **both dark + light** (elevated cards, glowing input focus,
  KPI header, readable pills); the **public funnel confirmed untouched** (no `.v2-admin-shell`, stays
  light, tenant accent `#C9A9A6` intact). ⚠️ Local dev-server was flaky — an environmental Next.js
  dev-tools/RSC bug (`segment-explorer-node`, cleared by a clean `.next`) + `output:standalone` vs
  `next start` mismatch + very slow hydration (cold loads need an interaction to reveal panels here;
  fine in prod). Build clean + `node --test` **234/234**. See [[16-Design-System]] / [[21-Admin-Shell]].
- **07-02** — **Full codebase audit + security fixes (branch `audit/2026-07-02`, off `195c143`).**
  Ran the `docs/prompts/codebase-audit.md` sweep with 10 parallel area auditors. Baseline was
  healthy: `npm test` 208/208, `npm run build` clean, SQL-injection surface clean, secrets never
  git-committed. **Fixed (all with tests; 234/234 green, build clean):**
  - **C2 SSRF** — new `lib/enrichment/ssrfGuard.js` (scheme allowlist + private/reserved/metadata
    IP block + per-redirect-hop revalidation via `safeFetch`); wired into `website.js`. See [[24-Enrichment]].
  - **H2 + cross-team lead IDOR** (broader than catalogued) — `getLeadById`/`updateLeadResearch`
    now take `{ teamId }` and filter on both backends; enrich/enrich-batch/research/fill-missing/
    research-from-query/funding-review routes all pass session team; enrich routes upgraded from
    bare `getAdminSession` to `requireRole`. New: cross-team `updateUserStatus` lockout closed
    (team-membership guard). See [[21-Admin-Shell]] / [[15-Multi-Tenancy]].
  - **M1/M2** — `sanitizePublicLeadInput()` whitelists public fields on `POST /api/leads` **and**
    `/api/checkout` (checkout had the same hole, uncatalogued); teamId/status/score/assignee no
    longer client-forgeable.
  - **H1** — in-process login rate limiter (`lib/rateLimit.js`, 10/min/IP) + bcrypt-timing
    equalizer on the user-miss path.
  - **Pipeline correctness (new)** — `updateLeadStatus` validates against `pipelineStatuses`
    (was silently corrupting/resetting); buying-committee promotion no longer collapses to one lead
    (email now distinguishes people in `shouldSkipReliableDuplicate`). See [[2C-Enterprise-Prospecting]].
  - **L1** — `permissionDeniedResponse` returns 401 JSON to fetch/XHR callers (redirect only for
    navigations); added admin `error.jsx`/`loading.jsx` boundaries.
  Open items written up in [[53-Known-Issues]] (M3 unsubscribe amplification, Stripe idempotency,
  file-store write race, DB indexes/dedupe parity, outreach double-send). Full report:
  `docs/audits/2026-07-02-codebase-audit.md`. C1/H3 (key rotation, DB password) remain ops-side.
- **07-02** — **Claude AI auth CONFIGURED (subscription path) — local + VPS.** Root cause of all
  AI features failing was simply no credentials: `aiMode()` was `"off"` everywhere. Minted a
  long-lived `CLAUDE_CODE_OAUTH_TOKEN` via `claude setup-token`; added to local `.env.local`
  (smoke-tested: `aiMode()` → `"subscription"`, real `generateJson` round-trip passed) and appended
  to the VPS `/opt/content-checkout-funnel/.env` by the operator over SSH, app container recreated.
  Deployed image verified subscription-capable (`@anthropic-ai/claude-agent-sdk` + musl build in
  node_modules, running as uid 1000 non-root). Prod smoke test (Deep Research in `/admin`) pending
  operator confirmation. See [[2B-AI-Backend]].
- **07-02** — **All five tenant funnels now live as DB rows.** Local `tenants` table previously held
  only `dgtlmag`/`dmtv`/`elixr`; added `fundedGrowthTenant` to `scripts/seed-tenants.js` and re-ran
  `npm run seed:tenants` — upserted all 5 (`dgtlmag`, `dmtv`, `elixr`, `on-home-decor`,
  `funded-growth`) into `team_default`. Verified each `/t/<slug>` renders its own branding from
  Postgres; `npm test` 208/208. In-code configs stay as seed source + fresh-DB fallback.
  ⚠️ Production (VPS) must re-run `npm run seed:tenants` at deploy for parity — see
  [[41-Deployment-Runbook]]. Catalog updated: [[63-Tenants-Catalog]].
- **07-02** — **`feature/portfolio-p0` MERGED to `main` (`a87a714`) and pushed (`be7babb`); deploy
  pending operator SSH.** The active line (UI overhaul Phases 0–5 + deferred-items pass + Portfolio P0 +
  AccountCard surfacing + brain/vault work) merged `--no-ff`; single conflict in this timeline resolved
  as a chronological union. Hard gate re-run **on the merged tip**: `npm test` 208/208 + `npm run build`
  green. `docs/DEPLOY_NEXT.md` refreshed for the new tip. Deploy blocked from the Mac: VPS
  `root@[retired-vps]` rejects key auth (password only — no key for it in `~/.ssh`), so the runbook
  sequence must be run interactively by the operator. Pre-verified: DNS `@`/`www` → `[retired-vps]` ✅,
  live site currently 200 on the old snapshot ✅. See [[41-Deployment-Runbook]] / `docs/DEPLOY_NEXT.md`.
- **07-02** — **Narrow-breakpoint QA of populated Pipeline/Calls PASSED — ui-overhaul before-merge
  checklist complete.** Recreated the iframe harness (temporary `public/qa-harness.html`, same-origin so
  the admin cookie flows; deleted after), reset the `qa-owner` login via `create-owner` upsert, and seeded
  12 leads + 10 calls into `qa-team` via a scratch script over `lib/store.js` (no calls seeder exists;
  `seed-funding-demo` hard-wires `team_default`). At 360/375/414: no horizontal document overflow on
  either tab (JS `scrollWidth` probe + screenshots); lead cards stack 1-col with ellipsis truncation and
  usable accordions; calls table stacks into `data-label` cards; Recording (play + Transcribe) and
  Outcome rows fit — the outcome `<select>` saves on change (no confirm-button crowding; Delete is
  owner-email-gated away). **No CSS changes needed.** Local migration 006 applied as a side effect
  (`npm run migrate`). → [[16-Design-System]] checklist closed; branch merge-ready.
- **07-02** — **Vault dashboard + product map added** (via the newly installed Obsidian skills):
  `00-Index/Vault-Dashboard.base` (Bases views over note frontmatter — living working set, stale radar
  grouped by status, modules, all-notes-by-folder, with a computed `days_stale`) and
  `00-Index/Product-Map.canvas` (JSON Canvas module map: acquisition → lead lifecycle → platform groups,
  file nodes linked to module notes, status-colored — green stable / yellow 2C MVP / orange 2D phased).
  Replaced the empty `Untitled.base`/`Untitled.canvas` strays. Home checklist now points to both; Home
  "status at a glance" refreshed to the `feature/portfolio-p0` active line; `01-How-To-Use-This-Vault`
  gained its missing `status: living`.
- **07-01 (late)** — **Repo CONSOLIDATED and PUSHED; deploy-ready.** `main` fast-forwarded from
  `83ea5d6` → **`cd0597e`** (enterprise-prospecting MVP + full UI/UX overhaul + brain syncs +
  funding-program docs merge) and **pushed to `origin/main`** — the delta since the last
  verified-green build (`13457df`, 202/202 tests) was proven docs/brain-only. Cleanup (conservative,
  per operator): full **all-refs backup bundle** at `~/content-funnel-backup-2026-07-01.bundle`;
  deleted 6 git-verified-merged branches (`integration/ui-overhaul`, `feature/ui-overhaul`,
  `feature/mobile-first`, `feature/per-tenant-app-icon`, `feat/enterprise-prospecting-mvp`,
  `feature/funding-program-docs`); removed the `funding-program-docs` worktree after merging;
  **kept** all `backup/*`/`*-wip`/`rescue/*`/divergent branches and all remotes.
  `feature/portfolio-p0` (active concurrent session) untouched — its portfolio work merges later.
  Deploy prep: `docs/DEPLOY_NEXT.md` records gate status, migration-006 requirement, new env vars
  (`SEC_EDGAR_USER_AGENT`, `OPENCORPORATES_API_TOKEN`), and the exact VPS sequence. Roadmap item 1
  (repo recovery) **done**; item 2 (sync VPS) is next. See [[31-Current-Priorities]] · [[41-Deployment-Runbook]].
- **07-01** — **Enterprise AccountCard: research + campaign-scope now surfaced (`8b550fe`, `feature/ui-overhaul`).** User flagged that the Accounts tab showed no UI connection to research/campaign scopes. Root cause = two things: (a) all demo accounts sat at `gate1_approved` (pre-research), so the gated research/scope UI hadn't triggered; and (b) a real gap — the card computed & persisted a full research dossier + a 9-field campaign concept but rendered only 3 (`name/budgetBand/bigIdea`). Fix (`components/admin/AccountsPanel.jsx`, pure render of existing round-tripped data — no new logic/routes): added a **Research summary** block (dossier `businessProfile.summary` + source/confidence/date/public-data note) and **expanded the campaign block** (status pill, deliverables list, budget + rationale, success metric, outreach opener). Verified in-browser on a scoped account in admin dark mode. Enterprise-prospecting data path confirmed intact: `account_campaigns` columns → `mapAccountCampaignRow` → panel props all carry the fields. [[2C-Enterprise-Prospecting]]
- **07-01** — **UI overhaul deferred-items pass STARTED on `feature/ui-overhaul`** (Phase-0 re-run: repo already had Phases 0–5 committed; user chose "finish the deferred items"). First surface done + verified in browser (light + admin-dark, non-default `on-home-decor` accent): **(1) found & fixed a real pre-existing dark-mode token bug** — the Phase-2 derived tokens (`--*-bg/-fg`, `--border-subtle/-strong`, `--fg-subtle`, `--hover-fill/-active-fill`, `--accent-band/-soft`) are `color-mix()` over `--surface/--fg/--border` but declared **only at `:root`**, so they baked in the LIGHT primitives and inherited into the dark shell unchanged (state banners/fills/bands rendered light-on-dark). Fix: re-declare the same expressions inside `.v2-admin-shell[data-theme="dark"]` so they re-resolve against the dark primitives (percentages nudged for dark legibility); light mode + brand contract untouched. This **corrects the earlier "auto-adapt in dark mode" claim** in [[16-Design-System]] / the 06-30 entry below. **(2) Funding review notice reposition** (the long-open deferred item): `.admin-notice` is now a **sticky (top:12px), dismissible** banner (accessible close button — `role=status`, aria-label, 40px hit target, focus-visible ring), tokenized via new `--info-bg/-fg/-border` (removed hardcoded `rgba(0,113,227,…)`). Commit `f3f7eef`; **build green, `node --test` 208/208**. **(3) Table/panel reskin — QA-first, `78970d9`:** a DOM-luminance audit of **all 8 admin tabs in dark mode** (plus visual spot-checks) found the token fix had already made tables/panels cohesive — **no blanket reskin needed**. Only two light-baked spots remained: `.research-pill--*` (hardcoded Tailwind emerald/amber/red hex → re-mapped to the adaptive `--success/-warn/-danger` trios; ~9 stray hex removed) and browser `-webkit-autofill` (pale-blue fill on dark inputs → dark-scope autofill override). QA harness notes: admin is DB-auth-gated (seeded a throwaway `qa-owner` owner + enterprise demo data into `qa-team`); browser window can't shrink below ~500px so narrow breakpoints are tested via a same-viewport **iframe harness** (media queries respond to iframe width); the automation tab drops intermittently. **(4) CSS consolidation — dead-code prune, `cdd529d`:** ran a PostCSS transform cross-referenced against all component/app/lib source (literal + dynamic `base--${x}` usage) to remove **66 fully-dead rules** (legacy `.v2-table*`/`.v2-cell-business`/`.v2-status-select`/`.v2-action-button`, an old `.tenant-builder__*` structure superseded by the current `__result/__warnings/__actions/__hint`, `.repeatable-list*`/`.package-editor*`, `.lead-table*`, and the never-wired-in `.ui-card/.ui-badge/.ui-eyebrow/.ui-display/.ui-skeleton/.ui-error` primitives) + **9 grouped rules trimmed** (16 dead selector-parts dropped, all live selectors kept) + emptied `@media` blocks. **styles.css 94,809 → 86,135 B (−8.7 kB; net −2.5 kB vs the 88.7 kB Phase-0 baseline** despite the dark-token + banner additions). Dead-code only (unused selectors can't affect rendering); build green, `node --test` 208/208, admin dark shell/panels verified intact in-browser. **(5) Admin code-split — `c3425aa`:** the six off-default-tab panels (`AccountsPanel`, `CallsTable`, `OutreachQueueBuilder`, `TenantBuilder`, `TenantBrandingSettings`, `TenantPhoneSettings`) now load via `next/dynamic({ssr:false})`. Because `AdminTabPanel` unmounts inactive tabs, their chunks fetch on tab-open, not first paint. `ssr:false` isn't allowed in the server admin page, so the wrappers live in a new **client module `components/admin/lazyPanels.jsx`** (fixed-height card fallback → no CLS). Pipeline-tab panels stay eager. **/admin first-load JS 169 kB → 151 kB (−18 kB); route-specific 26.9 kB → 9.16 kB.** Build green, 208/208; verified in-browser that Accounts + Tenants load their deferred chunks and render fully, nav intact. **This resolves the build-plan's "admin first-load JS unchanged" gap.** Remaining (not blocking): a narrow-breakpoint pass over *populated* Pipeline/Calls tables. See [[16-Design-System]].
- **07-01** — **Portfolio P0 (config + render) SHIPPED** on `feature/portfolio-p0` (branched from
  `feature/ui-overhaul`). Per-tenant `portfolio` + `references` config sections with empty-array defaults
  (`lib/defaultTenant.js`), per-item sanitization (`lib/tenantValidation.js`: `src`/`thumbnail`/`link`
  limited to root-relative or http(s) — protocol-relative `//` rejected; `mediaType` allowlisted
  image|video|embed; tags coerced to string arrays; unusable entries dropped) + 3 new `ARRAY_PATHS`
  entries. Funnel renders new `PortfolioSection`/`ReferencesSection` between output and packages **only
  when populated** — empty tenants fall back to the `output.tiles` grid unchanged (verified via an
  isolated `APP_STORE_PATH` dev run: populated tenant shows both sections in order with local images via
  `next/image` + responsive embed iframe; emptied tenant renders no new markup). Real headings/alt (not
  the `aria-hidden` tile pattern), Reveal/Stagger motion, mobile-first `min-width` CSS on semantic tokens.
  Tests **208/208** + build green (`tests/portfolio-config.test.js` added). Direct `src` only — the media
  library/`mediaId` indirection is P1 → [[2D-Portfolio-Media]].
- **07-01** — **Portfolio / references + media library DESIGNED (not built).** Planned a per-tenant funnel
  "Portfolio & References" section (real video/image case studies, client logos, testimonials, result
  metrics) that today has no equivalent — the funnel's `output` section renders only `aria-hidden`
  **text tiles** (`components/FunnelPage.jsx:270-283`). Operator chose: (1) a **real upload + team-scoped
  media library** (new `media_assets` table / migration `007`, storage-provider seam mirroring telephony,
  mock/URL-first with graceful degradation) with **assets referenced by `mediaId` — never inlined into
  `tenants.config`** to keep configs lean; (2) **AI-assisted selection** — extend [[2A-Tenant-Builder]]'s
  `TENANT_OUTPUT_SCHEMA` to pick relevant library assets by `industry`/`format` tags (retrieval of existing
  `mediaId`s, not fabricated URLs; human-approved via draft→publish); (3) a **plan-only** deliverable
  captured in the brain. New config sections `portfolio` + `references` + validation `ARRAY_PATHS` entries;
  new admin `MediaLibrary` + `FunnelContentEditor` (the first direct hero/media/copy editor — today copy is
  only AI-regenerated or JSON-imported). 5-phase additive rollout, gated behind repo stabilization. Flagged
  that the new upload surface amplifies open security gaps (SSRF C2, rate-limit H1, IDOR H2, type-sniffing).
  Plan of record: [[2D-Portfolio-Media]]. See [[52-Decision-Log]] · [[33-Sprint-2-Productization]].

## 2026-06
- **06-30** — **UI/UX overhaul prompt revised to add a Phase 0 preflight gate** (uncommitted working-tree change to `docs/prompts/ui-ux-overhaul.md`, on `feature/ui-overhaul`). The overhaul workflow now opens with **Phase 0 — Preflight / Repo-State Report**: before touching code the executor must inventory `git status`/`stash`/`log`/`diff`, bucket every change by effort (enterprise-prospecting, mobile, brain, this UI work) as committed/uncommitted/stashed, flag collisions on shared files (`styles.css`, `AdminTabbedShell.jsx`, `app/admin/page.jsx`), capture a build+test baseline, and recommend a safe starting branch — then stop for approval. Also strengthens guardrails: explicit "no app code until Phase 0 + 1 approved," all perf baselines re-anchored to the **Phase-0** numbers (was "Phase 1"), `git stash` added to the hard-stop list, and the Accounts tab folded into the surface inventory. Effectively documents the gate the already-shipped build followed. See [[16-Design-System]].
- **06-30** — **UI/UX overhaul executed end-to-end (Phases 0–5) on `feature/ui-overhaul`.** Approved to run all phases to completion (off a new `integration/ui-overhaul` that first **committed the enterprise-prospecting MVP** `87f94a6`, clearing the dirty-tree blocker). Shipped in small commits, **build + 202 tests green throughout**: (1) token foundation + `.ui-*` primitives — **implemented via `color-mix` over the semantic tokens** (state-color trios, `--surface-3`/`--fg-subtle`/`--border-subtle/-strong`, `--ring/--hover-fill/--active-fill/--overlay`, `--accent-band/-soft`), **not** a literal `--n0…--n950` ramp (that lived only in the throwaway preview/spec); new tokens auto-adapt in admin dark mode, brand tokens untouched; (2) admin shell editorial refinement (accent nav active + eyebrows); (3) admin component states (`RecordingButton` error note, `OutreachQueueBuilder` `.ui-empty`); (4) funnel + funding-widget cohesion (accent eyebrows on light sections, funding CTA `--on-blue`/`--danger`); (5) **perf headline — hero `<img>` (1.74 MB) → `next/image`**, taking funnel **Lighthouse desktop 86→100 (LCP 2.6s→0.7s), mobile 75→92 (LCP 15.7s→3.1s)**, CLS held at 0. **Honest gaps (need browser visual-regression QA before merge):** deep per-surface reskin of tables + remaining admin panels not exhaustive (they inherit tokens only); funding review-banner reposition not done; admin first-load JS unchanged (`next/dynamic` with SSR gave no cut — needs `ssr:false` client tab-panels, reverted); CSS consolidation deferred (foundation *added* ~6 kB → 88.7 kB). Final results recorded in `docs/specs/ui-overhaul-build-plan.md`. See [[16-Design-System]] · [[52-Decision-Log]].
- **06-29 (late)** — **UI/UX overhaul moved from proposal → BUILD; brain re-verified.** On branch `feature/ui-overhaul`, Phases 1–3 of the overhaul are now implemented (was "planning only" earlier today): **Phase 1** = audit + design language + throwaway preview (`docs/specs/ui-overhaul-audit.md`, `docs/specs/ui-preview.html`) and the Phase-1 gate **chose Direction C — "Editorial brand-forward"** ([[52-Decision-Log]]); **Phase 2** = token foundation + primitives per `docs/specs/ui-overhaul-build-plan.md` (see the corrected 06-30 entry above — implemented via `color-mix` over the semantic tokens, **not** the `--n0…--n950` ramp this line originally described); **Phase 3** = admin shell editorial refinement + admin component states (`OutreachQueueBuilder`, `RecordingButton`). **Typeface swapped to Geist + Geist Mono** (`app/layout.jsx` now imports `Geist`/`Geist_Mono`; `--font-display` aliases `--font-sans`) — replaces the prior Inter/Sora pairing. Per-tenant brand-token contract, admin-scoped dark mode, and mobile-first `min-width` pattern all preserved. (Funnel reskin + perf pass have since shipped — see the 06-30 entry above.) See [[16-Design-System]]. — **Enterprise-prospecting MVP is now COMMITTED** (`87f94a6`); the stale `.git/*.lock` files are gone and git ref ops work again, clearing two operational items in [[53-Known-Issues]]. Brain refreshed via the setup-project-brain skill (notes reconciled to current `feature/ui-overhaul` reality; stray empty `Untitled.*` Obsidian artifacts removed).
- **06-29** — **Full UI/UX + performance overhaul prompt engineered** (planning only — no app code): authored `docs/prompts/ui-ux-overhaul.md`, a gated multi-phase task-completion workflow to reskin the **entire** product (admin shell + all tabs/components + public funnel/checkout) to a modern-SaaS standard and cut CSS/bundle weight. Direction is **aesthetic-agnostic** (measurable quality bars; the executor proposes the look for human approval at the Phase-1 gate); **scope = admin + funnel**; **contracts preserved** — per-tenant brand tokens (`--blue/--accent`), admin-scoped dark mode, mobile-first `min-width` pattern, `next/font` Inter/Sora. Phases: audit + design language → token foundation → admin reskin → funnel reskin → perf pass, each behind an approval gate. Status **proposed**, gated behind repo stabilization ([[31-Current-Priorities]]). See [[16-Design-System]] · [[52-Decision-Log]].
- **06-29** — **Enterprise prospecting: REAL data sourcing wired** (was mock-only). New adapters `lib/integrations/secEdgar.js` (free, no key) + `lib/integrations/openCorporates.js` (token optional); `lib/enterpriseProspecting/sourcing.js` composes EDGAR + OpenCorporates + Google Places for **search** (deduped, fit-scored, **mock fallback**) and Apollo + Hunter + EDGAR-firmographics + Claude for **research** (Gate-1-gated). Search route now async/real; research action enriches real contacts. +10 tests (mocked fetch: adapter mapping, degradation, fallback) → **31 feature tests, full suite 201/202** (1 pre-existing EPERM). `.env.example` adds `SEC_EDGAR_USER_AGENT`, `OPENCORPORATES_API_TOKEN`. Outreach still manual/human-approved.
- **06-29** — **Enterprise prospecting (ABM) MVP BUILT** (working tree, on `main`; uncommitted — see Known Issues re: stale git lock). Account-based motion implemented end-to-end and runs offline with zero keys: migration 006 + team-scoped store CRUD (`target_accounts`, `account_campaigns`) with JSON-fallback parity; `lib/enterpriseProspecting/` (gate state machine, deterministic ICP fit-scoring/tiering, campaign-concept builder, mock sourcing, Gate-2→lead promotion); 3 API routes (`/api/admin/accounts{,/search,/action}`, all `requireRole` + team-scoped + audit-logged); Accounts admin tab (`AccountsPanel.jsx`); demo seed (`npm run seed:enterprise-demo`). **21 new tests pass; full suite 191/192** (the 1 fail is a pre-existing sandbox EPERM in `core.test.js`, unrelated). Ultra-reviewed by 3 parallel agents (security/guardrails/JSX); applied security hardening (team-context guards, import cap, tenant-access validation). Contacts feed the **existing human-approved** outreach — no auto-send. ⚠️ Run `npm run migrate` + `npm run build` on a real machine (sandbox lacks Linux SWC).
- **06-29** — **Enterprise prospecting (ABM) designed (not built):** authored an account-based motion for high-ticket creative campaigns targeting enterprise (1000+) + mid-market (200–1000). Deliverables: engineered master prompt (`docs/prompts/enterprise-prospecting-master-prompt.md`), strategy playbook (`docs/specs/enterprise-prospecting-playbook.md`), module design spec (`docs/specs/enterprise-prospecting-module-spec.md`), brain note [[2C-Enterprise-Prospecting]]. Extends Batch Builder + Deep Research + Outreach (no fork); proposes 2 tables (`target_accounts`, `account_campaigns`) + `leads.account_id`; **3 approval gates** before the human-approved queue. Sources = open DBs + Apollo/Hunter + SEO/intent; **LinkedIn no-scrape** (official API + manual only). Status **proposed** — gated behind repo stabilization ([[31-Current-Priorities]]).
- **06-29** — **Mobile funnel bugfix:** brandbar `Log in` button was stretching full-width and overflowing on phones (≤560px). Root cause: the global `.button { width:100% }` mobile rule (intended for stacked hero CTAs) also matched `.brandbar__login`. Fixed in `styles.css` by resetting `.brandbar__login` to `width:auto; flex:0 0 auto` inside the ≤560px query, and hiding the secondary tagline at ≤370px so the logo + login sit cleanly on one row.
- **06-27** — **ON Home Decor** onboarded as a built-in tenant: `onHomeDecorTenant` wired into `builtInTenants()` (`lib/store.js`) and the `npm run seed:tenants` list. Toronto/GTA interior-design + paint funnel migrated from a standalone Lovable site; `$200` *Curated Paint Selection* entry offer (`curated-paint-selection`) laddering up to room styling, kitchen/bath, and full-home renovation design. See [[63-Tenants-Catalog]].
- **06-27** — Added [[Architecture]] overview note (single-page map: components, tenant system, admin dashboard) under `10-Architecture/`; linked from [[10-Architecture-MOC]].
- **06-27** — 🧠 Built this Obsidian knowledge vault (`brain/`) consolidating all project context.
- **~06-26** — **Mobile-first UI overhaul** merged to `main` (audit U1–U5): bottom nav capped at ≤5 + "More" sheet, admin tables → stacked cards, advanced lead fields collapsed, funding review checklist pinned, funnel grids mobile-first with `minmax` guards. Phase 1 audit → `docs/specs/mobile-audit.md`.
- **~06-25** — Telephony deepening: Calls-tab dialpad for ad-hoc calls; **owner-gated call delete** (email-gated to `stephen@dgtlgroup.io`); in-app **Deepgram transcription + Claude summary** (no Twilio CI dependency) with manual Transcribe button; authenticated recording proxy so Twilio recordings play in-browser; Twilio Conversational Intelligence + Claude summaries.
- **~06-24/25** — Telephony foundation: **mock provider + simulated call lifecycle**, real recording + consent webhook, recording player UI. Provider seam (`getProvider`) for twilio/telnyx/mock.
- **06-22** — Dockerfile updated (non-root node user so the Claude Agent SDK CLI works in-container).
- **06-21** — **Go-live progress (RESUME_HERE):** Live **502 fixed** — root cause Next.js 15 bound to container-id hostname instead of `0.0.0.0`; fixed via `HOSTNAME=0.0.0.0` in `docker-compose.yml`; site returns 200. GitHub set as source of truth (`origin/main`). Branch hygiene: 9 local + 7 remote merged branches pruned (recoverable bundle kept). Diagnosed VPS running a months-old snapshot (`9e11b81`) with no unique work — ready to fast-forward.
- **06-20** — **Go-Live Plan authored** (12 phases). Branding: per-tenant app icon + DM lightning default. `.env.example` expanded.
- **06-18** — **PROJECT_STATUS snapshot:** `main` stable with PR #2 (AI prospect enrichment) merged. `feature/funding-program-v1` adds Funding Program V1 + real Stripe checkout, verified on local Postgres (**101/101 tests**, clean build). Worktree cleanup: removed 10 redundant enrichment worktrees/branches (backup retained). Production status observed: DNS/TLS healthy but `https://dgtlmag.com/` returning **502** (app container down).
- **06-17** — Demo flow documented. Funding admin engine ported from `project-worker-2`.
- **~06-09 to 06-16** — Project foundation: Next.js SaaS scaffold, tenant funnels, admin login, lead pipeline V1, prospecting batch builder, outreach sequence V1, CSV import, migrations 001–005, Docker/Traefik setup, design-system reskin (Inter/Sora + framer-motion).

- **07-15** — **DGTL Season 1, Phase 1 — creator features built.** Ran the `dgtl-creator-features` skill for the first three Influence Journal Season 1 profiles: **Dom Vallie** (`creators/dom-vallie.html`), **The Burns Twins** (`creators/burns-twins.html`, one shared duo page), **Patrick Gillett** of Down with Webster (`creators/patrick-gillett.html`). Each: verified research + `.fields.json` → `populate.py` → validate (all **10 ok · 0 fail**) → `.standalone.html` deploy artifact → `.sources.md`. Real hero + gallery imagery via official YouTube/VEVO thumbnails (oEmbed source). Added three "DGTL Season 1" cards to `influence-journal/index.html`. Corrected name spelling to **Gillett** (two t's). Then added a **Season 1 creator index/hub** (`creators/season-1.html` + standalone) listing all three with links, cross-linked hub ⇄ each profile, and linked the main journal index to it (CollectionPage + ItemList schema).

## How to read the snapshots
PROJECT_STATUS (06-18) and RESUME_HERE (06-21) reference branches (`feature/funding-program-v1`,
`project-worker-2`) that have since been merged/superseded — current `main` already contains funding +
Stripe + telephony + mobile-first. Always re-confirm with `git log` ([[47-Git-Workflow]]).

Up: [[50-Audit-Log-MOC]]

- 2026-07-17 — Built 5a1ive (@5a1ive / 55555stuff) DGTL Influence Journal feature cluster: main profile hub + 3 articles (crystal G-Shock craft, wire-wrapped eyewear, worn-by-the-scene). Real media screenshot-captured from 55555stuff.com, cross-linked, hub added to index, validated (0 failures), standalone deploy files built. See creators/5a1ive*.html + 5a1ive.sources.md.

- 2026-07-17 — Built Sorisa DGTL Influence Journal feature cluster: main profile (`creators/sorisa.html`) + 3 articles (`cases/sorisa-the-rise`, `sorisa-rolling-loud`, `sorisa-lees-palace-dom-corleo`). 16-yr-old Toronto electropop breakout (brokeboyhappy → Atlantic Records, Feldman Agency, Rolling Loud Orlando, sold-out Lee's Palace). Facts verified via Wikipedia/Billboard Canada/CBC; the Sept 23 2025 Dom Corleo/Lee's Palace night (Freem on bill; Yves + Wake Taylor in crowd) is DGTL primary coverage. Media = gradient placeholders per user (real archive to be swapped later). Featured on hub, cross-linked, validated (0 failures), standalones built. See creators/sorisa.sources.md + sorisa.backlink-kit.md.

- 2026-08-01 — Built **Casper** (`@caspertheghos7`) Influence Journal pack — `journal/packs/casper/` (hub only, no feature pages). Started from a prior `dgtl-creator-features` capture sitting outside the repo at `~/Downloads/dgtl-influence-journal/creators/casper/`, whose `feature.json` was `status: assets_only` — raw media, **zero** researched facts. Extracted the 13 JPEGs out of `casper-media.bundle` (JSON manifest line + concatenated blobs, hence the earlier "not valid UTF-8 JSON"), then researched from scratch: resolved the IG shortcodes to recover the handle, then the profile for 162K followers, Toronto base, the `@casperthefriendlytattooer` second account, MXDVS, `GHOST20`. Validate 10 ok · 0 fail; `check-links.py` `checked=894 missing=0`. Also added `deploy/journal/` (nginx-on-Coolify static host for `dgtlinfluence.com`, mirrors `deploy/decks/`). Pack is `draft`, not `live` — Casper has not been contacted. See `journal/packs/casper/sources.md`.

- **2026-08-01** — **`dgtlinfluence.com` live** — Influence Journal deployed via `deploy/journal/` (nginx container on the Coolify proxy, `docker compose up -d --build` from `/opt/dgtl/deploy/journal`; no Coolify dashboard resource needed). LetsEncrypt cert `CN=dgtlinfluence.com` issued. Verified: apex + `www` return 200 with ETag matching the container, `dgtlmag.com` (307) and `pitch.dgtlmag.com` (200) unaffected. The apparent "site isn't live" was a stale resolver cache — the parked A record had a ~4h TTL, while the authority and 8.8.8.8/1.1.1.1 all already returned the new IP.
- **2026-08-01** — **Stale VPS IP swept out of the deploy + ops docs.** The live VPS is **`37.27.198.189`** (Hetzner, host `DGTLapps`, Coolify edge, `coolify` network); the docs still told you to deploy to **`[retired-vps]`** (Hostinger) in ~20 places, despite `64-External-Services.md` already recording that box as offboarded 2026-07-21 — which is how a deploy got aimed at the wrong IP. Fixed the current-state docs (`40-Operations-MOC`, `41-Deployment-Runbook`, `42-Go-Live-Plan`, `44-Secrets`, `43-Environment-Variables`, `02-Glossary`, `00-Home`, `64-External-Services`, `deploy/decks/README.md`, `deploy/journal/README.md`) and put **SUPERSEDED banners** on `deploy/LIVE-SETUP-RUNBOOK.md` and `deploy/DGTL-Domain-and-Deploy-Blueprint.md` rather than find-and-replacing IPs into documents whose whole premise (`dgtlmedia.io`, hand-managed Traefik on `traefik-public`) is dead. Audit-log history left untouched. **Found in passing:** the `GOOGLE_PLACES_API_KEY` IP allowlist still names `[retired-vps]`, so Places prospecting fails from production until it is repointed — flagged in all four notes that mention it.
- 2026-08-03 — Built the **DGTL Creator & Brand Intake** system (`apps/creator-intake/`) from the council-verdict build brief: five-step resumable application (one record, creator/brand branching), magic-link resume, direct-to-R2 presigned uploads (hand-rolled SigV4, proven against AWS doc vectors), PHP+MySQL backend targeting the **Hostinger shared plan** at `join.dgtlinfluence.com`, PHP-rendered admin review queue (approve / reject / request-more, export JSON), and brand-kit front-end (landing, apply, thanks + pending badge, terms). Journal side: `pack.json` enriched across all 7 packs (canonicalUrl backfilled), `tools/build-roster.py` → `journal/roster.html` (first manifest-driven page; drafts excluded), creator-feature template gained the rel="me" + dofollow Official-links block, and `engine/dgtl-creator-features/scripts/intake-to-pack.py` bridges the admin export into a pack skeleton with a hard TODO editorial gate. Verified: 26 unit tests, HTTP smoke all green, `check-links.py missing=0`, roster `--check` current, browser pass at desktop + 390px. Deploy runbook in `apps/creator-intake/README.md`; provisioning (DNS/MySQL/mailbox/R2/.env) is the remaining launch work.

- 2026-08-03 — **Creator intake deployed to staging** on the Hostinger shared plan (Business) at `mediumaquamarine-jellyfish-271195.hostingersite.com` — temp domain because `dgtlinfluence.com`'s zone lives in the other Hostinger account. Deployed via File Manager (SSH still `nologin` on u111775448 — retry or support-chat later; `deploy.sh` now takes a domain arg). MySQL `u111775448_join_dgtl` live, `.env` above webroot, `.htaccess`/headers verified, TRUST_XFF=1 for the un-disableable temp-domain CDN, mailer degrades gracefully with SMTP unconfigured. Full curl smoke against production: draft→saves→409→submit→immutable, all green. Deferred: mailbox (other account), R2 uploads, cron, domain cutover to `join.dgtlinfluence.com`.

- 2026-08-04 — **Fleet prep for the ten new `dgtl.*` domains** (blocked ~96h by the registration/account-move lock): wrote one `/dgtl-brand-kit` placeholder-site brief per domain in `sites/_briefs/` (shared rules in its README; agents build into `sites/<slug>/` on `feat/site-<slug>` branches, honesty constraint — no invented business facts); built the **deploy pipeline** `.github/workflows/deploy-sites.yml` (subtree-splits every `sites/<name>/` + `apps/creator-intake/site/` into `deploy/…` branches; Hostinger per-site Git deployment pulls via webhook — runbook in `sites/_briefs/DEPLOY-PIPELINE.md`); wrote the fleet inventory `brain/60-Reference/65-Domain-Fleet.md`. Surfaced from the Aug-2 architecture map: **dgtlmag.com expires 2026-08-28 with auto-renew OFF** (also off: dgtlinfluence.com, on-homedecor.com, dgtlneon.com) — flagged to Stephen as fix-today. Purged the retired VPS IP repo-wide to `[retired-vps]` per Stephen's instruction.

- 2026-08-04 — **Placeholder fleet built: all ten `dgtl.*` landing pages shipped as PRs #13–#22** via a 10-agent workflow swarm (one worktree-isolated agent per `sites/_briefs/` brief, ~750k tokens, ~4.5 min wall clock, zero failures). Each PR carries exactly `sites/<slug>/{index.html, assets/logo-white-gold.svg, assets/spark.svg}` on its `feat/site-<slug>` branch: inlined `dgtl-tokens.css`, Manrope the only external request, brief-verbatim hero headlines with a single gold accent, the brief's supporting-band variant (property index + statband on dgtl-ltd; roster proof row + client-logo marquee on dgtl-gallery; instruction bands on pics/mov/report; teaser bands on chat/rent/college; redirect band on dgtl-at), full SEO head + WebSite/Organization JSON-LD, honesty constraint held (no invented facts). Every agent ran `check-links.py` → `missing=0` (pending=3 / root_absolute=19 are the pre-existing pitches/ items). Browser spot-check passed on dgtl-ltd (1512 + 390), dgtl-gallery and dgtl-chat; full per-site 1512/390 screenshot pass is flagged as pending in each PR body. Next: merge the PRs → `deploy-sites.yml` cuts the `deploy/site-<slug>` branches → one-time hPanel GIT hookup per domain once the registration lock clears.

- 2026-08-04 — **Internal ops node harness scaffolded under new top-level `ops/`** (import-ready, not yet run): `ops/n8n/dgtl-agency-spine.json` — the agency workflow spine (form intake → `dgtl-client-audit` → parallel ComfyUI brand-plate render → merge → `dgtl-pitch-composer` → `dgtl-pitch-teasers` → `tools/check-links.py` gate → stage into `deploy/decks/site/pitch/<slug>/` → **disabled** VPS-deploy human gate → live URL `pitch.dgtlmag.com/<slug>/`; plus a monthly `dgtl-client-reports` schedule trigger). Claude skills are invoked via `claude -p` Execute Command nodes — n8n sequences, Claude Code is the agent harness. Plus three ComfyUI UI-importable templates in `ops/comfyui/` (SDXL brand plate 1920×1088 black+gold, 4x-UltraSharp upscale, SVD b-roll i2v). All JSON validated (syntax + n8n connection graph + ComfyUI link arrays). Known gaps flagged in `ops/README.md`: audit-PDF pickup is a NoOp placeholder, upscale/b-roll not yet wired into the spine, fixed 60s render wait. Stack decision context: n8n chosen for internal ops only (Sustainable Use License allows internal use, forbids resale); DGTL OS product canvas stays React Flow per `DGTL-OS-Stack-Decision.md`.
  - **v2 same day:** spine hardened after first import — render wait became a real poll loop (`/history` + IF + loop-back), audit-PDF locator (`find` by slug), render-filename extraction feeding the composer prompt, link-check failure branch + macOS osascript notifications (done / failed / reports ready), HTTP retries, `executeOnce` on all post-merge nodes, sticky-note documentation on the canvas. Diagnosed Stephen's "?" nodes: he imported into **n8n Cloud**, which has no Execute Command node — the spine is Mac-local by design (`npx n8n`); noted in `ops/README.md`.

- 2026-08-04 — **DGTL Neon site landed as [PR #23](https://github.com/stfphen/dgtl/pull/23)** (`feature/dgtlneon-site`, one commit off `origin/main` @ f375443): `sites/dgtlneon/` — single-file black+gold funnel for dgtlneon.com (custom commercial neon as a DGTL product line, plus event rentals and corporate workshops) with a research-brief README. Built in a separate local-agent session and handed off as a `git format-patch` package; patch applied clean via `git am`, HTML security-scanned (one inline script, no external JS, no fetch/XHR; external hosts limited to Squarespace CDN portfolio images + Google Fonts + DGTL/social links), `check-links.py` → `missing=0`. Content is licensed white-label from Fuse Neon + Neon Fun Club, rewritten first-party, no partner names on-page. Follow-ups tracked in the PR: re-host portfolio images at deploy, wire the quote form to an endpoint, dgtlneon.com DNS hookup.

- 2026-08-04 — **Creator intake gained a live self-check: `/admin/status.php`** (`apps/creator-intake/site/admin/status.php` + `site/lib/diagnostics.php`), built after Stephen reported that submissions at **dgtl.press** may not be reaching the database and were definitely not emailing him. Discovered in the process that the app is **deployed at `dgtl.press`** while the README, `deploy.sh` default and every canonical/OG tag in `site/*.html` still say `join.dgtlinfluence.com` — which matters beyond cosmetics, because `require_json_post()` rejects any browser call whose Origin host ≠ `APP_URL`'s host with `403 bad_origin`, killing every draft save and submit before a row is written. The status page reports, live and without SSH: `APP_ENV` (the one setting that silently swaps MySQL for the dev SQLite file *and* diverts mail to `dev-mail/*.eml`), APP_URL-vs-served-host, the driver + database name actually being written to, an INSERT/DELETE write probe, schema presence, TOKEN_PEPPER/TERMS_VERSION, a real TLS+`AUTH LOGIN` SMTP probe, `ADMIN_NOTIFY_EMAIL`, R2, admin creds, cron freshness — plus submission stats (status/type counts, 24h/7d/30d, 30-day started-vs-submitted sparkline, drafts-stalled-by-step) and the last 20 audit rows. Also: `smtp_submit()` now records the exact failing SMTP stage via `mail_last_error()` instead of returning a bare `false` into the error log, a CSRF-guarded "send test email" button exercises the real mail path, and the queue page carries headline counts. Verified: 26/26 unit tests pass, `php -l` clean across all 35 PHP files, and both admin pages rendered end-to-end against a seeded SQLite fixture — checks confirmed to flip OK↔FAIL with config (APP_URL match, pepper, admin hash), SMTP probe fails fast on DNS/creds without hanging, password masked in output, bad CSRF rejected, bad email rejected, dev-mode banner correct.

- 2026-08-10 — **Client reporting deploy stack built for `dgtl.report`** — a second Netlify-style deploy pair modeled on `deploy/portal` + `deploy/decks` (dgtlmag): new `deploy/report-portal/` (deploy.dgtl.report — one portal, Report/Audit destination toggle, token-auth html/zip deploy, API `/api/sites…?target=report|audit`) and `deploy/report-host/` (one nginx container, `map $host` → `dgtl.report/<slug>/` serves `/data/reports`, `audit.dgtl.report/<slug>/` serves `/data/audits`). Purpose: hosting `/dgtl-worklog-status-report` pages (reports) and `/dgtl-client-audit` pages (audits). Privacy: no hub index is ever generated — both apexes serve a baked-in branded placeholder, `robots.txt` disallows all, every response carries `X-Robots-Tag: noindex,nofollow`. Verified in sandbox: `node --check` + live server exercise (deploy/list/zip/delete/bad-token/bad-slug to both targets, no root index written) and `nginx -t` + live curl matrix (placeholder on both apexes, host separation confirmed — audit host 404s a report-only slug, branded 404, headers). Runbook §5b added to `deploy/vps/README-VPS-DEPLOY.md`; env template `report-portal.env.example` (new token, never reuse the dgtlmag one). Not yet deployed — needs DNS A records (apex, www, audit, deploy → VPS) and `docker compose up` on the box.

- 2026-08-10 — Added `pitches/dgtl-residency/` via dgtl-pitch-composer: "The DGTL Residency" services-for-accommodation offer for Toronto rental operators (3/6-month dual-track exchange, $0 invoiced). Includes BLOCK-PLAN.md, sourced market stats (CMHC/Rentals.ca/Urbanation), and prospects.md dossier (14 ranked operators + decision-makers, verified-vs-pattern contacts). Registered in pitches.index.json; check-links missing=0. Screenshot verify skipped (no browser in sandbox); structural validation passed.
  - **Went live same day (2026-08-10 evening):** DNS A records (apex/www/audit/deploy → 37.27.198.189) set at the registrar; both stacks up on the VPS from `feat/report-deploy`. Two hiccups, both resolved: (1) debug port 8091 was already bound by `dgtl-journal`, so `dgtl-report-host` sat in Created — moved to 8092 (committed); (2) the Let's Encrypt cert for the report-host router failed its first issuance while the container was down — a `--force-recreate` retriggered ACME and `dgtl.report` now serves a valid LE cert. First real deploy confirmed end-to-end: `dgtl.report/piano-boutique-status-v1/` (Piano Boutique status report via the portal). Recurring unrelated ACME error for `dgtlinfluence.com` observed in coolify-proxy logs — logged in Known Issues.

- 2026-08-10 — **New sixth surface `audits/` opened, and the first pair of deliverables for the 20 Maud studio venture shipped.** Target: a working Toronto sound engineer (name not yet supplied) who owns a full recording/mixing/mastering chain but no room, considering **Unit B3, lower level, 20 Maud Street** — the unit beside Archive Threads / "20 Maud" (B1/B2) — from Strashin Developments. Deal shape as briefed: he signs the lease and keeps the gear, the engineering and his existing clients; DGTL brings brand, website + booking, client pipeline and DGTL Records as the rights back end, paid on originated work plus a build fee.
  - `pitches/dgtl-studios-maud/index.html` (+ `pitch.json`, registered in `pitches.index.json`) — built with `dgtl-pitch-pages`. Single self-contained file, 14-section blueprint plus a **"What We're Not Claiming"** section that is load-bearing and must not be removed. Centerpiece is "Two Engines" (billable hours vs. rights). Four `data-slot`s: `engineer-name`, `studio-name`, `unit`, `start-date`. `check-links.py` → `missing=0`; structural validation passed (tag balance, all 39 base64 payloads decode); **screenshot verification skipped — no browser in sandbox.**
  - `audits/dgtl-studios-maud/DGTL-PartnerFit-Audit-20-Maud-Studio.pdf` (25pp) + `audit.html` + `build_audit.py` — built with `dgtl-partner-fit-audit`. **23 findings across six categories, 6 Critical.** Four research lanes: Toronto studio market, the Archive Threads adjacency thesis, publishing/rights economics, and the building record. All 25 page PNGs reviewed.
  - Three findings gate everything and each is a single phone call: **A-01** the operator has not been assessed (no name/entity/credits supplied), **B-01** the Strashin tenant roll records B3 as occupied by Alexandra Harcourt and no below-grade vacancy at 20 Maud is publicly listed at any rate, **C-01** the footfall version of the adjacency thesis is unsupported — two research passes found no case anywhere of a studio attributing bookings to a neighbouring shop, and the brand-funded in-store studio (Converse Rubber Tracks, Red Bull, House of Vans) has closed everywhere it was tried.

- **2026-08-13 — DGTL Core Phase 2 implemented on `codex/import-outreach-phase-2`.** Added reviewed CSV/TSV imports into canonical Company/Contact/Opportunity/Research, canonical campaign cohorts and structured personalization, exact campaign/message approval, a durable test-only Message outbox with idempotency/retry/dead-letter state, persistent suppression, provider/reply association, Activity emission, and routed import/campaign/operations surfaces. Migration `010_import_outreach_phase_2.sql` applied after 009 on clean PostgreSQL 16 and on a seeded legacy rehearsal; direct 009/010 repeat kept counts stable (3 companies, 2 contacts, 3 opportunities, 3 research, 1 campaign, 1 message; zero orphans). Full PostgreSQL acceptance converted 2 representative researched prospects into 2 companies/contacts/opportunities + 6 research records, 1 approved campaign, 2 test-sent messages, 11 activities, and 2 attempts; second drain returned zero. Full gate: **387/387 tests** and production build **54/54 routes**. No production DB, deployment, push, or external email.

- **2026-08-14 — DGTL Core Stage 4 implemented on `claude/dgtl-core-stage-4-95myaw`** (from merged Stage 3 checkpoint `main@33c0bde`, PR #27): the Worklog delivery operations bridge. Extracted the single shared Worklog HTTP client to `apps/worklog/client/worklog-client.mjs` (MCP now re-wraps it); added migration `013_worklog_operations_phase_4.sql` (`integration_operations` + `external_links` lifecycle columns, no Worklog data copies); built `platform/lib/stage4/` (connector registry, server-configured team-bound connector, matching, link retire/revive/repair with history, approved/checksummed/idempotent operations with `outcome_unknown` quarantine and deterministic marker reconciliation, freshness-stamped read-through snapshots, provenance-preserving digest pass-through); added `/operations/worklog` plus Company/Opportunity Worklog panels; MCP gained `worklog_list_clients` and `worklog_client_digest`. Verified: 22/22 stage-4 tests, 445/445 platform suite, 58-page production build, 375/375 Worklog suite, migrations 001–013 rehearsed with stable repeat, and `npm run rehearse:stage4` green against a **real local Worklog server** — project + implicit client + 3 marked tasks created over the real HTTP API, duplicate prevention proven via Worklog's own export, member-logged time read through (180 min, 15% budget), 13-row digest provenance, and the full failure catalogue (ambiguous, lost-response reconcile, stale/repair, auth, unreachable, Worklog-permission denial, cross-team, tamper). CI gate gains explicit Stage 4 tests and the real-Worklog rehearsal. Not merged; not deployed; production Worklog untouched and unconfigured.

- **2026-08-14 — DGTL Core Stage 5 implemented on `codex/home-command-center-phase-5`** (from squash-merged Stage 4 checkpoint `main@2fa56f9`, PR #28, remote `Required DGTL Core checkpoint` green): the HOME command center. `/home` renders one server-aggregated snapshot (attention / today / approvals / pipeline / delivery / generation / system health / recent activity / quick actions) as a pure projection over canonical Stage 1–4 state — no migration, no notifications table, no persisted dashboard state. New read-only aggregation queries only (team activities, opportunity stage aggregates with known-vs-unknown value, message state aggregates, bounded search). Deterministic attention priority classes (critical → action_required → due_today → upcoming), per-section degradation (a hung Worklog cannot blank the dashboard; probes coalesced and 3 s-bounded), grouped sidebar (HOME/GROW/CREATE/OPERATE), ⌘K command palette over session-scoped `/api/core/search`, and the app-host root redirect moved `/admin` → `/home` with tenant-host behavior regression-pinned. Verified: 17/17 stage-5 tests, 462/462 platform suite, production build, and `npm run rehearse:stage5` proving projection semantics on disposable PG + a real local Worklog (6 attention items → real resolutions in authoritative systems → 2; delivery summary appeared with freshness; no dashboard table exists). CI gate gains the stage-5 tests and rehearsal. Not merged; not deployed; commercial email disabled; production Worklog untouched.

- **2026-08-14 — DGTL Core Stage 6 implemented on `codex/dgtl-chat-command-layer-phase-6`** (from squash-merged Stage 5 checkpoint `main@879cc3e`, PR #29, remote `Required DGTL Core checkpoint` green): DGTL.chat, the first conversational interface. Architecture: the model interprets and proposes; **Core validates, authorizes and executes**. `ChatModelAdapter` seam (deterministic rule-based adapter as the CI acceptance authority; optional Anthropic adapter through the shared transport's new API-key-only `runChatToolTurn` — the subscription/Agent-SDK path is deliberately excluded because it bypasses permissions); static server-owned 16-tool registry (12 READ over Stage 1–5 services, 4 PREPARE producing ActionProposals; approvals surfaced never performed; email-send/deploy/delete/SQL/shell/HTTP are not tools and unknown ids fail closed with audit); strict arg validation (unknown keys rejected — a model-supplied `teamId` is an error); versioned trusted system policy with an explicit untrusted-data hierarchy; migration `014_dgtl_chat_command_layer.sql` (threads/messages/tool-runs/proposals, CAS states, payload hash + precondition snapshot + 24 h expiry, one live proposal per exact payload); explicit human confirmation only (thread owner, `requireCoreWrite`, roles re-checked) with execution-time revalidation → `stale` with no mutation; bounded turns (4k input, 8 iterations, 6 tool calls, 60 s, 10 turns/min); no chain-of-thought stored; SourceRefs only from tool results; `/chat` UI + ⌘K "Ask DGTL" + contextual entries on Company/Opportunity. Verified: 25/25 stage-6 tests, **487/487 platform suite**, production build, 0 production advisories, migrations 001–014 rehearsed, 375/375 Worklog suite, regression rehearsals 2–5 green, and `npm run rehearse:stage6` (scenarios A–J incl. prompt injection inert, hostile scripted model rejected at every layer, stale-proposal no-mutation, provider-failure isolation) green on disposable PG + a real local Worklog with **no AI provider**. CI gate gains the stage-6 tests and rehearsal. Not merged; not deployed; no production email; production Worklog untouched.

- **2026-08-15 — DGTL Core Stage 6.5 deployment readiness prepared on `ops/dgtl-chat-internal-alpha`** (from merged Stage 6 `main@239587e`, PR #30, remote checkpoint green on the merged SHA). Audited the real topology: production is the VPS Docker/Coolify stack at `/opt/content-checkout-funnel` (Next standalone container + postgres:17 container behind Traefik), still running pre-Core `main@32c9f73`, so promotion applies migrations 009–014 to the production DB. Repo fixes: docker-compose gains the Stage 4/6 env passthrough (`CORE_WORKLOG_*`, `CORE_CHAT_*`), a `dgtl.chat` Traefik router on the same container (inert until DNS cutover), a container healthcheck, and `CORE_RELEASE_SHA`; authenticated `/api/core/health` now reports the release identity; baseline security headers (nosniff, referrer-policy, XFO SAMEORIGIN — CSP deliberately deferred as route-aware follow-up) added in `next.config.mjs`; both legacy `apps/dgtl-os` AI proxies flipped from wildcard CORS to deny-by-default `ALLOWED_ORIGINS`; new `tests/stage6-5-internal-alpha.test.js` (5 tests incl. dgtl.chat-is-unclaimed pin) and CI steps. Verified: 492/492 platform suite, production build, migrations 001–014 rehearsal green with stable repeat, and a production-shaped smoke on the built server (anonymous /home //chat/entity/API all redirect to login; `Secure; HttpOnly; SameSite=lax` cookie; logout invalidates; headers present; `Host: dgtl.chat` lands on /home; health shows release + transport `test` + all four send gates closed). DNS audit: dgtl.chat apex+www at parking IP `2.57.91.91`; cutover plan + rollback documented. Full gate-ordered runbook: `docs/operations/dgtl-chat-internal-alpha-runbook.md`. Deployment itself is blocked on external steps (VPS SSH for fresh backup/restore rehearsal + deploy, registrar for the one A record, Worklog admin for the integration account, provider key decision) — documented as exact manual instructions. No production system was touched.

- **2026-08-17 — DGTL brand-kit alignment for the authenticated OS UI on `ops/dgtl-brand-alignment`** (from `main@cfa382b`). The OS worked but had drifted from the brand kit. Introduced `platform/app/dgtl-tokens.css` as THE canonical token layer for every authenticated surface (Core, admin shell, login), mirroring the kit so future syncs are a readable diff; `dgtl-admin.css` and `core.css` now reference it and declare no brand literals, enforced by a new `tests/brand-tokens.test.js`. Tracing the cascade found two real leaks: `--brand` is `:root`-baked and was rendering literal legacy blue `#0071e3` in the tenant-builder selection states inside the gold app, and `--font-display` baked to Geist so the admin's KPI numbers were not Manrope — both re-pointed. (The `color-mix()` derived tokens were NOT broken: custom properties substitute at computed-value time on the element, and both palette blocks match the same element, so they already resolved against the winning black/gold ladder — they were deliberately left alone. `--glow`/`--shadow-brand` are switched off with a transparent shadow rather than `none`, which would invalidate the box-shadow lists they feed.) Core surface brought to the kit's app recipes: gold rationed to the primary action / active nav / counts / proposal card (it previously turned gold on *every* button, record-link, table-link and chat-ref hover); `Status` moved off gold onto the functional palette via a new `lib/core/statusTone.js` mapping the real vocabularies incl. HOME severities, with `neutral` fallback for stages/kinds/unknown DB strings; the missing third text level (#D0D0D0) applied so reading copy is no longer dim #8a8a8a (~3.5:1 on black); type raised from 31-of-60 sizes under 12px to the kit's app scale; the universal gold focus ring added (Core had **no** `:focus-visible` styling at all — an a11y gap); cards/tables/KPIs/empty states to recipe; the two dangling selectors filled (`.core-cmdk__ask` had no rule despite being the palette's primary affordance, and `chat-proposal.is-*` had rules only for `is-executed`). Manrope made deliberate via one shared preloaded `lib/fonts.js` instance — Core previously resolved it only because the root layout happens to put the variable on `<html>` with `preload:false`. `styles.css` `:root` untouched, so the public funnels have zero blast radius. Verified: 499/499 tests, production build, and Playwright captures on disposable PG with seeded fixtures asserting black ground, Manrope, 16px cards / 7px controls, `#2a2a2a` borders, the gold focus ring, three distinct status colours, and **zero** legacy-blue elements.

- **2026-08-17 — ⌘K made global, and the app's canonical-host move to `os.dgtl.ltd` prepared** (`ops/global-command-palette`, `ops/os-dgtl-ltd-migration`, both off `main@d35f3d4`). CommandPalette was rendered once inside HOME's page, so the shortcut and search box existed on exactly one route; the mount moved into CoreShell, which makes ⌘K work on every Core surface (verified on /companies, /opportunities, /chat, /operations/outbox). Domain work: the app answers on `dgtlmag.com` (canonical) and `dgtl.chat`, and will gain `os.dgtl.ltd` as canonical — the `dgtl.ltd` **apex stays free** for the briefed corporate placeholder, and `dgtlmag.com` is demoted rather than retired because every unsubscribe link already delivered points at it (RFC 8058 one-click, so `/api/*` keeps being **served**, not redirected — a 301 can be downgraded to GET). Audit found two things worth fixing regardless of the migration: **`PUBLIC_APP_URL` was a hardcoded literal in docker-compose**, so the VPS `.env` could not change the app's identity at all; and **25 admin form handlers built their 303 target from `PUBLIC_APP_URL`**, which — because the session cookie is host-scoped — bounced any operator working on dgtl.chat to dgtlmag.com and dropped them at the login page mid-workflow (the same bug fixed for login/logout in PR #33, which never reached these routes). Both fixed via a shared `lib/http/redirects.js`; the Stage 6.5 guard now walks the whole admin route family so a new route cannot reintroduce it. Stripe returns now prefer the request origin so funnel buyers come back to their funnel. ⚠️ Surfaced and **not** caused by this work: `dgtlmag.com` expires **2026-08-28 with auto-renew OFF** — losing it breaks one-click unsubscribe, which is a CASL/CAN-SPAM failure. Renewal is the first prerequisite in `docs/operations/os-dgtl-ltd-migration-runbook.md`. Verified: 499/499 tests, production build, helpers proven to emit relative Locations with query params intact.
- **2026-08-17 — DGTL.chat terminal mode implemented on `feat/dgtl-chat-terminal`** (on top of `eda2e76`, the unclaimed-host app-identity fix): a second surface on the same Stage 6 thread that runs the SAME registry tools as typed commands, deterministically, with no model in the loop. `useChatSession` now owns thread state once and is handed to whichever surface renders, so switching modes re-renders rather than re-fetches and a message can neither duplicate nor go missing; `ChatSurface` became presentational; `chatClient` is the single server seam and adds the AbortController, request timeout and post-cancel thread reconciliation the prior code lacked (the server turn continues under the CAS, so it is polled back to idle rather than assumed stopped). `commandGrammar` is pure — no JSX, no fetch — and splits every line into local / read / turn / unknown; only `ask` and `prepare` spend tokens and both announce first, an unrecognised line is refused for free and a second Enter opts in. New `POST /api/core/chat/commands` reaches a strict **subset** of `handleTurn`: `runReadCommand` refuses any non-`read` classification (so it can never produce an ActionProposal), `requireTool` fails closed on unknown or unadvertised ids, `validateToolArgs` makes a client-supplied `teamId` an error, team comes from the session, and every call writes the same `assistant_tool_runs` audit row a model tool call writes. Read commands got their own 60/min bucket so `home` cannot exhaust the model-turn allowance. No `dangerouslySetInnerHTML` and no typed `confirm` — confirmation stays a real button on the same `requireCoreWrite` route. Demo mode is a hard latch in the hook (every server call refuses while set). Only command history and the mode preference persist locally; never business data. **Two defects found in review and fixed in the same commit:** the terminal input was `disabled` while busy, so it fired no keydown and lost focus and the advertised ⌃C cancel silently did nothing for exactly the window in which it mattered (now `readOnly` with an explicit busy branch); and the chat composer stopped clearing after a send once the draft moved up to `ChatWorkspace` to survive a mode switch, leaving the sent text in the box and trivially double-sendable. Both are pinned by new tests. Verified from `platform/`: **530/530 tests** and `npm run build` exit 0. Draft PR only — not merged, not deployed.
