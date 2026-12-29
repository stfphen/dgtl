# Slate: Claude Instructions

A local Mac app for one person on one Mac. A native window (`native/SlateApp.swift`) wraps a local
Node server (`server/server.mjs`) and a React page: a canvas of nodes that takes an idea from a brain
dump to a strategy, treatment, script, bible, moodboards and storyboards, with Claude in a chat dock
that writes into the project. Read `README.md` first.

## This repository is Slate's home

`stfphen/slate` (private) has been authoritative since 2026-12-14, when it was split out of the DGTL
monorepo (`stfphen/dgtl`) with its history. dgtl keeps a read-only mirror at `apps/slate`, refreshed
from here by dgtl's `tools/sync-slate.sh`.

**If you are reading this inside the dgtl monorepo, you are in the mirror.** Make the change in a
clone of `stfphen/slate` (`~/Code/slate` on the owner's Mac), merge it here, then sync the mirror in
a dgtl PR. Never edit the mirror first: the next sync overwrites it.

## Rules

- **The chat runs on the owner's own Claude sign-in, never an API key.** `lib/chat.js` strips
  every variable that would move Claude Code off the subscription and stops a turn that reports an
  API-key source. Anthropic does not allow third-party products to offer claude.ai login or its
  usage limits, so this path stays in a local app on the owner's Mac: never a hosted server, never
  anything a client or tenant touches.
- **The chat's tools are web search and Slate's own project tools, nothing else.** `WebSearch` is
  the only built-in. `lib/chatTools.js` is the only other source: in-process functions scoped to the
  one open project, going through the same store and validation as the page. Never add a file,
  shell or fetch tool, an outside MCP server, settings sources, skills or hooks. A tool takes no
  project id: it cannot reach another project.
- **A chat turn that writes is one undo step.** Every writing tool goes through `beforeWrite`, which
  snapshots the project ahead of the turn's first change. A new writing tool must set `write: true`.
- **The bible is the single source of a look.** `lib/shared/prompts.js` is pure and deterministic:
  the same project compiles to the same pack and hash, and a look is reused word for word. Do not
  paraphrase, reorder or summarise looks inside a pack, and do not put anything time-dependent in a
  hash. `sha256Hex` in `lib/shared/hash.js` must keep matching `node:crypto` (a test checks it).
- **No generator, no keys, no network.** `lib/generate.js` is a seam with a `none` provider. Adding a
  real image or video provider is a decision for the owner (where its key lives, what it costs), not
  a refactor. Nothing under `lib/` or `server/` makes a network call; a test enforces it. There are
  two exceptions, both to 127.0.0.1 and nowhere else, each for the calls it lists:
  `lib/universe.js` (the Universe and Podcast pages) talks to DGTL Studio on this Mac, and
  `lib/clipvault.js` reads ClipVault. Never let an address or port come from the page.
- **ClipVault is read, never written (`lib/clipvault.js`).** The owner asked on 2026-12-28 for the
  library to take photos from ClipVault, their footage library, and allowed this second file that
  opens a connection.
  - Keep it to its fixed list of GETs. It never opens ClipVault's index, never writes to ClipVault or
    to a file it finds, and never asks for a video. Every `sips` call on a found file names `--out`:
    without it, sips rewrites the original.
  - The page sends a photo's id, never a path, and no path goes back to the page or into a project.
    A photo comes in through `addAsset`, the same door as a dropped file.
  - ClipVault's folders hold client shoots and downloads too. Never label one of its photos as the
    owner's own: the tag says where it came from, and the picker says to use only what is theirs.
  - The chat has no tool for it. Giving it one is the owner's call.
  - `tests/clipvault.test.js` pins this against a stand-in. Never test against the owner's real
    ClipVault library from a test.
- **The Podcast page holds no rules of its own.** What is wrong with a script, what a step costs and what comes next are decided by
  `tools/podcast.py` in dgtl, which DGTL Studio runs. Change them there. The page never publishes or makes the voices: it copies a
  request for a person to hand on. It has no cast or voice picker, and the chat gets no podcast tools.
- **Images only, by their bytes.** The library takes PNG, JPEG, WebP, GIF and AVIF by magic bytes,
  never by file name, and never SVG (it can carry script). Files are named by SHA-256.
- **Nothing is erased from the app.** Deleted projects and removed images move to `~/.slate/trash`.
- **The server guard stays.** 127.0.0.1 only; Host, Origin and the per-launch session cookie are
  checked in `refuse()`; the page's CSP allows no inline script or style and no outside host. React
  `style={{…}}` props are fine (they go through the CSSOM); a `<style>` tag or `style=""` attribute
  in HTML is not.
- **Never import from a dgtl checkout.** `ui/dgtl-tokens.css` and `ui/core.css` are pinned copies of
  dgtl's `platform/app/dgtl-tokens.css` and `platform/app/(core)/core.css`. `tests/brand.test.js`
  compares them when `DGTL_REPO` points at a dgtl checkout (or in dgtl's mirror) and skips otherwise.
- **Brand: tokens only.** Black and gold (`#F0CF50`), Manrope (shipped in `assets/fonts/`).
  `ui/slate.css`, the components and the export templates carry no colour values. Gold marks the
  primary action and the focus ring; node status and image state use the functional palette
  (`--success`, `--warning`, `--error`, `--info`). Tests enforce all of it.
- **`ui/` stays flat.** `server/build-ui.mjs` decides whether to rebuild from the files directly in
  `ui/` and `lib/shared/`; a component in a subfolder would not trigger a rebuild.
- **`Slate.app`, `node_modules/`, `ui/dist/` and `.slate/` are local and gitignored.** The build
  bakes this folder's absolute path into `Info.plist`, so rebuild after moving the folder.
- **Never test against the installed app's data.** `npm run dev` serves on 8798 with throwaway data
  in `.slate/`; the tests use a temp folder and set `SLATE_NO_REVEAL=1` so Finder stays closed.

## Before marking work complete

Report the exact commands and their output:

- `npm test`, with the pass count (127; the two stylesheet pins skip without `DGTL_REPO`). Run
  `DGTL_REPO=~/dgtl npm test` when you change `ui/dgtl-tokens.css` or `ui/core.css`.
- For a UI or `native/` change, also run `npm run build:app` and open the app.
- CI (`.github/workflows/test.yml`) runs the suite and `npm audit --omit=dev` on Ubuntu; it must be
  green before merging.
