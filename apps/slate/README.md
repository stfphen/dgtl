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
| **Board** | The canvas arranges itself. Cards sit in five areas: **Idea** (brief, strategy, note), **Story** (treatment, and each script beside its storyboard), **Look** (style, moodboard), **Cast** and **Places**. Each kind of card looks like what it is: a portrait, a place, a strip of film, a page of scenes. Three or more that belong together, by name, role or parent style, share a named group. Drag a card to reorder it or move it to another group; click a group's name to fold it. "Lobby, daytime" and "Lobby, after hours" are one card with a switch. Pick a card to see its links; drag from its edge to another card to say "this feeds that". |
| **Flow** | The same project as a tree, left to right: what feeds what. Cards with the same links share one box. Follow one card, or everything that leads to one storyboard. Dashed lines are drawn for you: the bible entries a storyboard's shots use. |
| **Freeform** | Every card where you put it, with a button to tidy them into columns. |
| **Contents** | The list on the left: every card by area and group, with a search over everything written (⌘F). |
| **Open a card** | Its editor slides over the canvas. Documents are Markdown with a Read view; a script is a list of scenes; a storyboard has a Board view and a Timeline view with running time. Edits save as you type. |
| **Status** | Idea, Draft, Review, Locked, on every card. |
| **Chat** | Paste a brain dump or say what to build. Claude writes straight into the project (new nodes, rewritten drafts, shot lists) and the canvas updates while it answers. Each answer lists what it changed, with **Undo this turn**. Select a card first to point Claude at it. |
| **Library** | Every image in the project, stored once. Drop files anywhere there is a drop zone, or paste into a moodboard. On a Mac with ClipVault, **From ClipVault** copies a photo in from your footage library. |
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

### From ClipVault

ClipVault is the owner's footage library, a separate app on this Mac. When it is there, the Library
has a **From ClipVault** button: search its photos by name, tag or summary (or leave the box empty to
browse), and click one to copy it into the project. From the library it goes onto a moodboard, a
bible entry or a shot like any other image, and it is tagged `clipvault`.

- It only reads. `lib/clipvault.js` sends a fixed list of GETs to ClipVault's local API
  (`127.0.0.1:8000`; `CLIPVAULT_PORT` moves the port). ClipVault has to be open.
- The page names a photo by its id. The server reads the file only inside a folder ClipVault watches,
  and no path reaches the page or the project.
- A small upright image is copied as it is. Camera raw, TIFF, HEIC, a large file or a photo turned on
  its side comes in as an upright JPEG, at most 2400px across, made with macOS's `sips`. The original
  is never changed.
- A photo on a drive that is not plugged in shows as "Drive not connected" and cannot be picked.
- Photos only, no videos. The chat cannot search ClipVault; it sees a photo once it is in the library.
- ClipVault holds everything in the folders it watches, client shoots and downloads included. Slate
  does not know whose a photo is or who is in it.

A real image or video generator would plug in at `lib/generate.js`. Today it is an empty seam: no
provider, no keys, no network.

## Universe: animated reels in bulk

When DGTL Studio (`universe/studio` in the dgtl-camera repository) has been opened on this Mac at
least once, the projects page shows **DGTL Universe**. It is a table of episodes over the studio:

1. **Plan episodes**: paste one a line (`Title | idea | characters | place | shape | date`), draft a
   batch with Claude, or copy a planning brief to use in any chat.
2. Tick rows, then **write** them (Claude on this Mac's sign-in, a built-in shape with no AI, or a
   brief you paste elsewhere and bring back), make **storyboards**, then **reels**.
3. **Schedule** dates and platforms, **package** each reel into a folder with its video, subtitles,
   cover and post text, post it yourself, and mark it posted. Slate never posts anything.

The studio owns every script, plan and reel; Slate stores none of it. `lib/universe.js` is one of two
files in Slate that open a connection (the other reads ClipVault): to 127.0.0.1, for a fixed list of calls. Slate starts the
studio when you open the page, and the studio closes itself after 30 minutes with nothing to do.

## Podcast: an episode from published articles

The projects page also shows **Podcast**, when DGTL Studio has been opened on this Mac at least once. It makes episodes of
the Influence Journal podcast:

1. **Start**: tick one to four published articles, pick a template, and say what the episode should add. Claude writes the
   script and checks it against the articles. That runs in DGTL Studio, on this Mac's sign-in.
2. **Edit** the lines, who says them, the pauses, the music and the background sound. A fault shows on its line.
3. **Fact check**, and hear a free **plain read** before any credits are spent.
4. **Voices**: Slate copies a request to paste into a Claude session that has the Higgsfield connector. It shows the cost first.
   When the takes are back, Slate listens to each one and says which came out wrong.
5. **Mix**, then listen. Publishing is a request too, and it can be copied only after you tick that you listened and type your name.

The work is done by `tools/podcast.py` in a dgtl checkout, which DGTL Studio runs; its Podcast page shows the same episodes.
Slate stores none of it, makes no voices and publishes nothing. The two hosts are AI and always say so. They are not a choice here.

## How the chat is locked down

`lib/chat.js` runs Claude through the Claude Agent SDK on this Mac's Claude Code sign-in.

- **Never an API key.** Every variable that would move Claude Code off the subscription
  (`ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL`, the cloud-provider switches)
  is stripped before it starts, and a turn that reports an API-key source is stopped before it
  answers.
- **Two kinds of tool only.** Web search (which runs on Anthropic's side), and Slate's own project
  tools (`lib/chatTools.js`): fourteen functions inside this process that read and write the one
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
               templates.js (starter canvases), generate.js (the generator seam), paths.js,
               clipvault.js (photos from ClipVault, read-only)
lib/shared/    model.js, layout.js (where every card goes), prompts.js, hash.js, markdown.js: pure, used by the server and the page
ui/            React page: Projects, Workspace, Canvas (React Flow), NodeSheet and the editors,
               PromptPack, Library, ClipVaultPicker, ChatDock; slate.css; dgtl-tokens.css and core.css are pinned
               copies of platform/app/dgtl-tokens.css and platform/app/(core)/core.css
assets/        Manrope (OFL) and the app icon
tests/         node --test
```

## Checks

```bash
npm test          # 127 tests: model, layout, prompt packs, store and undo, library, export, chat lockdown, server, ClipVault, brand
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
