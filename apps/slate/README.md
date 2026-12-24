# Slate

A planning and preproduction workspace. Dump an idea, and build it into the things a production
starts from: a content strategy or proposal, a treatment, a script, a bible of characters, sets and
style, moodboards and storyboards. Everything sits on one canvas, with Claude beside it to do the
writing.

It is for first drafts and internal planning: the stage before anything is shot or generated.

A **local Mac app**: one person, one Mac, nothing uploaded anywhere. It is built the same way as
Sample Forge and the Culture Engine: a native window (`native/SlateApp.swift`) around a local Node
server (`server/server.mjs`). The chat runs on your own Claude sign-in, never an API key.

## Run it

From this folder:

```bash
npm install
npm run build:app          # builds Slate.app here (gitignored)
open Slate.app
```

Needs Node 22.9+ and the Xcode Command Line Tools (`xcode-select --install`). The app runs this
folder's code in place and remembers where it is and which `node` built it. After a `git pull` or
moving the folder, run `npm run build:app` again.

Without the app: `./start.command` (or `npm start`) and open http://127.0.0.1:8797.
For development, `npm run dev` serves on port 8798 with throwaway data in `.slate/`.

**The chat** needs Claude Code signed in to a Claude plan on this Mac: run `claude` in Terminal once
and `/login`. Slate shows who is signed in at the top of the chat. Everything else works without it.

## Give it to someone else

```bash
npm run build:dmg          # dist/Slate-<version>.dmg (gitignored), about 53 MB
```

The app `build:app` makes only works on this Mac. `native/build-dmg.sh` builds a self-contained copy
instead: the server, the built UI, the few npm packages it needs and a universal `node`, for Intel
and Apple Silicon. It is signed ad hoc and not notarized, so macOS asks once before the first launch;
the disk image's "Open me first.txt" says what to click.

- **No Claude chat.** The chat runs on the owner's own Claude sign-in, which Anthropic does not allow
  an app to offer to other people. The SDK is not copied, the server refuses a turn
  (`isPortable()` in `lib/paths.js`) and the page hides it (`ui/portable.js`). Keep it that way.

## Using it

| | |
|---|---|
| **Projects** | One per campaign, proposal, creator strategy, music video or film. The kind you pick seeds the canvas with the right starting nodes. |
| **Canvas** | Every node is a card in one of four columns: **Plan** (brief, strategy, note), **Write** (treatment, script), **Bible** (character, location, style), **Board** (moodboard, storyboard). Drag from a card's edge to another card to say "this feeds that". Dashed lines are drawn for you: they show which bible entries a storyboard's shots use. |
| **Open a card** | Its editor slides over the canvas. Documents are Markdown with a Read view; a script is a list of scenes; a storyboard has a Board view and a Timeline view with running time. Edits save as you type. |
| **Status** | Idea, Draft, Review, Locked, on every card. |
| **Chat** | Paste a brain dump or say what to build. Claude writes straight into the project (new nodes, rewritten drafts, shot lists) and the canvas updates while it answers. Each answer lists what it changed, with **Undo this turn**. Select a card first to point Claude at it. |
| **Library** | Every image in the project, stored once. Drop files anywhere there is a drop zone, or paste into a moodboard. |
| **Export** | A document, script or bible entry as Markdown; a storyboard or moodboard as one self-contained HTML sheet with its images inside. Into `~/Documents/Slate/<project>/`, never overwriting. |

## The bible, prompt packs and reuse

This is the part that keeps characters, sets and style consistent, and stops the same picture
being made twice.

- Each character, location and style has a **look**: the precise visual description. It is written
  once, in the bible.
- Every bible entry and every storyboard shot has a **prompt pack**, compiled from the project:
  the style's look, the location's look, each character's look and wardrobe, then the shot's action
  and camera, in a fixed order. The look is reused **word for word**. Change a character's look in
  one place and every pack that shows them changes with it.
- Slate does not generate images. **Copy prompt**, make the image wherever you make images, and drop
  the result on the pack. The pack lists the reference images to send with it.
- An image dropped on a pack remembers the pack it was made from. From then on it is one of:
  **Current** (the bible has not changed since), **Bible changed** (it has; make it again or keep
  it), **Reused** (made for another shot), or **Imported** (dropped in without a pack).
- Before you make anything, the pack shows what the library **already has**: an image made from the
  same prompt, or one with the same cast, set and style. Use it instead.
- The same file dropped twice is stored once (files are named by their SHA-256).

A real image or video generator would plug in at `lib/generate.js`. Today it is an empty seam: no
provider, no keys, no network.

## How the chat is locked down

`lib/chat.js` runs Claude through the Claude Agent SDK on this Mac's Claude Code sign-in.

- **Never an API key.** Every variable that would move Claude Code off the subscription
  (`ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL`, the cloud-provider switches)
  is stripped before it starts, and a turn that reports an API-key source is stopped before it
  answers.
- **Two kinds of tool only.** Web search (which runs on Anthropic's side), and Slate's own project
  tools (`lib/chatTools.js`): thirteen functions inside this process that read and write the one
  open project through the same validation as the page. No file, shell or fetch tool; no outside
  MCP servers; no settings files, CLAUDE.md, skills or hooks. Anything not on the list is denied
  without asking.
- **Small context.** Each turn gets an index of the project (one line per node, plus the bible's
  looks), not its full text. Claude reads a node in full only when it needs to.
- **One undo step per turn.** The project is saved as it was before a turn's first change.

A Claude subscription is personal: this path belongs in a local app on your own Mac and must not
move into a hosted product.

## Where things live

| | |
|---|---|
| `~/.slate/projects.json` | the list of projects (`SLATE_DATA_DIR` moves the whole folder) |
| `~/.slate/projects/<id>/project.json` | one project: its nodes and links |
| `~/.slate/projects/<id>/assets/` | its images, one copy each, named by hash; `assets.json` is the index |
| `~/.slate/projects/<id>/chats.json` | the chats the window shows |
| `~/.slate/projects/<id>/undo/` | the last 20 pre-turn snapshots; `undo/replaced/` keeps what an undo replaced |
| `~/.slate/trash/` | deleted projects and removed images. Nothing is erased from the app. |
| `~/.slate/chat/` | the empty folder Claude Code runs in |
| `~/.slate/server.log` | the server's log (Slate ▸ Show Server Log) |
| `~/Documents/Slate/` | exports (`SLATE_EXPORT_DIR` to move it; ⌘E opens it) |

The server listens on 127.0.0.1 only and refuses any other host, any other origin and any API call
without the session cookie the page gets when it loads.

## Layout

```
native/        SlateApp.swift (the window) + build-app.sh
server/        server.mjs (guards, static files), api.mjs (routes, the chat turn), http.mjs, build-ui.mjs
lib/           store.js (projects, undo, chats), assets.js (the image library), export.js,
               chat.js (the Agent SDK turn and its lockdown), chatTools.js (the project tools),
               templates.js (starter canvases), generate.js (the generator seam), paths.js
lib/shared/    model.js, prompts.js, hash.js, markdown.js: pure, used by the server and the page
ui/            React page: Projects, Workspace, Canvas (React Flow), NodeSheet and the editors,
               PromptPack, Library, ChatDock; slate.css; dgtl-tokens.css and core.css are pinned
               copies of platform/app/dgtl-tokens.css and platform/app/(core)/core.css
assets/        Manrope (OFL) and the app icon
tests/         node --test
```

## Checks

```bash
npm test          # 92 tests: model, prompt packs, store and undo, library, export, chat lockdown, server, brand
npm run build:app # then open the app for any UI or native/ change
```

No test starts Claude Code: the chat tests use a fake `query` and a fake SDK that call Slate's tools
the way Claude would. The brand tests pin the two copied stylesheets to the dgtl monorepo (found by
path inside it, or through `DGTL_REPO=/path/to/dgtl`; skipped when there is neither), keep
`slate.css` and the components free of colour values, and keep gold to the primary action and the
focus ring.

## Limits worth knowing

- **No image generation.** By design in this version: prompt packs out, images back in.
- **Claude cannot see images.** It can find them by name, tag and the prompt they were made from,
  and attach them, but it does not look at them.
- **One editor at a time per list.** If the chat rewrites a storyboard's shots (or a script's
  scenes) at the same moment you are typing in that same list, your pending save of that list wins.
  Fields outside the list, and other nodes, are not affected.
- **Undo is per chat turn, newest first.** Your own edits are not undo steps; undoing a turn after
  you have edited puts the whole project back to before that turn (Slate asks first).
- **A library belongs to one project.** There is no shared library across projects yet.
- **The timeline is a plan, not an edit.** It shows order and running time; it does not render or
  export video.
