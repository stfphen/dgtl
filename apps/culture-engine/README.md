# Culture Engine

Research what moved in a desk's lane, score it for that desk's audience, and turn the best of it
into on-brand graphics (post, quote card, carousel) with captions per platform. Every graphic waits
in a review queue; approved ones export as a ZIP of PNGs, captions and a manifest. Nothing posts
itself.

A **local Mac app**: one person, one Mac, no sign-in, no server to host. It used to be the
`/culture` module of the DGTL Growth Platform (PR #51); it was taken out of `platform/` on
2026-12-11 and runs here on its own, built the same way as ClipVault: a native window
(`native/CultureEngineApp.swift`) around a local Node server (`server/server.mjs`).

## Run it

```bash
cd apps/culture-engine
npm install
npm run build:app          # builds "Culture Engine.app" here (gitignored)
open "Culture Engine.app"
```

Needs Node 22.9+ and the Xcode Command Line Tools (`xcode-select --install`). The app runs this
folder's code in place and remembers where it is and which `node` built it, so after a `git pull`
or moving the folder, run `npm run build:app` again. Drag the app to the Dock if you like; don't
copy the repo into `/Applications`.

Without the app: `./start.command` (or `npm start`) and open http://127.0.0.1:8791.

## Desks

A desk is a profile in `profiles/`: a brand (name, logo, colour) plus a `culture` block (lane,
scoring, franchises, sources, template pack). DGTL Group and DMTV carried over from the platform:

| Desk | Default | Look |
|---|---|---|
| DGTL Group (`profiles/dgtl-group.js`) | on | `dgtl_editorial`, 1080×1350, DGTL tokens |
| DMTV (`profiles/dmtv.js`) | off | `flyer_square`, 1080×1080, DMTV's own brand from `stfphen/dmtv-site` |
| Henley & Partners (`profiles/henley-partners.js`) | on | `atlas_editorial`, 1080×1350, slate/silver/paper, EB Garamond over Roboto, globe device |

DMTV's brand is taken from its site, not invented: the DM mark (`dm-logo-white.png`), the monotone
ink `#0A0A0B` and paper `#F4F4F2` with no other hue, Bricolage Grotesque for headlines, Space Grotesk
for labels and Geist for body copy, and the share-card photo treatment (grayscale, a bottom-up ink
scrim, the mark at 16% of the width, 5% in from the bottom-left). The profile header records the
commit it came from. To refresh it, re-read the site; do not restyle the profile by eye.

The on/off switch in Settings is stored in the database and wins over the file's default. To add a
desk, add a profile and register it in `profiles/index.js`. `lib/` names no client (a test checks).

**Henley & Partners is a pitch concept, not a client desk.** Its look is Oction's social asset concept
for the Sports and Entertainment Advisory Group (pitch.oction.dev/henley-partners-social), its lane is
residence, citizenship and global mobility for internationally mobile talent, and every graphic
carries a "Concept by Oction" tag (`brand.tag`) until Henley & Partners approves the system. Nothing
from it is published.

### Template packs

| Pack | Size | Look |
|---|---|---|
| `dgtl_editorial` | 1080×1350 | black ground, one gold moment, the DGTL spark as a 5% watermark |
| `flyer_square` | 1080×1080 | DMTV's original flyer layouts |
| `atlas_editorial` | 1080×1350 | dark, mid and paper grounds by layout; serif headline whose last word turns italic in the accent; optional fine-line globe (`brand.watermark: "globe"`), concept tag (`brand.tag`) and closing button (`brand.actionLabel`); no photo layouts, the globe stands in for photography |

A pack reads colours, families and devices from the desk's resolved brand (`lib/settings.js`
`resolveCultureBrand`); paper-ground colours (`paper`, `ink`, `inkMuted`, `inkAccent`) are
contrast-checked against the paper itself.

### Fonts

Every family the renderer can use is vendored under `assets/fonts/<family>/` as static TTFs with its
licence (all SIL OFL): Manrope (the default), Bricolage Grotesque, Space Grotesk and Geist (DMTV), and
EB Garamond and Roboto (Henley & Partners, from the `@expo-google-fonts` npm packages). A file's
family, weight and italic style are read from its own tables, so file names do not matter. A desk
names families in `fontHeading` / `fontLabel` / `fontBody` as CSS-style stacks; the first vendored one
is used for both layout and drawing, and a stack with none falls back to Manrope. To give a desk its
own type, drop its static TTFs into a new folder there. resvg sets a whole text run in a fallback
family when the chosen one lacks a glyph, so copy is cleaned to the characters every one of the desk's
families can draw (`renderableText`), PNGs load only the desk's families plus Manrope (`fontFilesFor`),
and templates draw symbols such as arrows as vectors.

## Samples

```bash
npm run samples -- henley-partners                 # pull, package and render
npm run samples -- henley-partners --packages 5    # up to 5 packages per lane
npm run samples -- henley-partners --no-pull       # re-render what is stored, e.g. after a pack change
npm run samples -- henley-partners --force         # port 8792 is another checkout's dev app, not this one's
```

Runs one pull per franchise lane (the desk's active RSS sources grouped by the franchise their tags
route to), packages the best of each, and renders every stored asset to PNG with a contact sheet and
`summary.md` in `.culture-engine/samples/<desk>/<timestamp>/`. It works in the **dev** database only
(the one `npm run dev` opens on port 8792), never `~/.culture-engine`, and refuses to run while the
dev app is open. Copy comes from the same AI step as `npm run dev`: Claude when `ANTHROPIC_API_KEY` is
in `.env` or a key file sits in `.culture-engine/` or this folder (each run then costs API calls), the
free heuristic otherwise. Open the same samples in the app with `npm run dev` to review, approve and export.

## AI

With no key, every step (summary, score, package) runs a built-in heuristic: no network, no cost.
To use Claude, put an Anthropic API key in `~/.culture-engine/api-key.txt` (or `ANTHROPIC_API_KEY`
in `.env`). The key is read by the local server only and never reaches the page. Calls use
`claude-opus-5-5` (override with `CULTURE_MODEL`) with adaptive thinking, JSON-schema output and
server-side refusal fallbacks; any failed step falls back to the heuristic for that item.
`CULTURE_AI=mock` forces the heuristic. All settings: `.env.example`.

## Chat

The **Chat** tab is a terminal-style chat with Claude that runs on **your Claude plan** (Pro, Max,
Team or Enterprise), not an API key. It goes through the Claude Agent SDK, which runs the Claude
Code binary it bundles and signs in the way `claude` in Terminal does. To set it up, sign in once:

```bash
claude
```

then type `/login` and choose your Claude account. The tab shows the plan it found ("Claude Team ·
your org"); **Check again** re-reads it. On a Mac where `claude` isn't signed in, a token from
`claude setup-token` in `~/.culture-engine/oauth-token.txt` works too.

- **Never a key.** `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL` and the
  cloud-provider switches are stripped before Claude Code starts. A turn that still reports an
  API-key source stops before it answers. With no sign-in there is no chat, not a fallback.
- **Conversation and web search only.** The only tool is WebSearch. Claude cannot read files, run
  commands or fetch pages on this Mac. No MCP servers, settings files, CLAUDE.md, skills or hooks
  load, and messages go in verbatim (no slash commands, no `@file`).
- **Briefed on the desk.** Each chat belongs to the open desk, and that desk's lane, audience and
  voice go along as the brief.
- **One chat is one Claude Code session**, resumed on every turn and kept in `~/.claude/projects`
  under the `~/.culture-engine/chat` folder. The app's own copy of the conversation (what the
  window shows) is in the database.
- **Usage** counts against your plan's limits. The tab warns when a 5-hour or weekly limit is near
  or used up.
- Enter sends, Shift+Enter adds a line, ↑ recalls your last message, Esc stops. `/new` starts a
  fresh chat.

**Personal use on your own Mac only.** Anthropic does not allow third-party products to offer
claude.ai login or its usage limits to their users. This works because it is one person's own
sign-in, behind the 127.0.0.1 guard. Never host it, and never move this path into `platform/`.

The Agent SDK adds about 290 MB to `node_modules` (the Claude Code binary for this Mac).

## Stock photos

A post, or a carousel's cover, can carry a licensed stock photo behind the copy. In Review, use
**Add photo** on a graphic, search, and click a photo. The license and credit show under each
result.

- **The desk's library** comes first when its profile lists one (`mediaLibrary`): the desk's own
  footage, read from `assets/media/<desk>/`, never fetched, and drawn with no credit. DMTV's holds the
  three clean hero frames from its site (provenance in `assets/media/dmtv/SOURCE.md`). Each frame
  shows an artist, so the rights note names who is pictured and says to keep them behind the desk's
  own stories.
- **Openverse** works with no key. It searches openly licensed images (Flickr, Wikimedia Commons
  and more) and only offers licenses that allow commercial use and edits: CC0, the Public Domain
  Mark and CC BY. CC BY needs credit. Openverse does not verify licenses, so check the photo's
  source page before you post.
- **Unsplash** needs a free access key. Go to [unsplash.com/developers](https://unsplash.com/developers),
  choose New Application, copy the **Access Key**, and put it in `~/.culture-engine/unsplash-key.txt`
  (or set `UNSPLASH_ACCESS_KEY` in `.env`), then reopen the app. A new key runs in demo mode, which
  allows 50 requests an hour. Production approval raises that, and Unsplash only grants it to apps
  that follow its [API guidelines](https://help.unsplash.com/api-guidelines/unsplash-api-guidelines).
  The app does: thumbnails load from Unsplash, picking a photo reports the download, and the
  photographer and Unsplash are credited. Paid Unsplash+ photos are filtered out.

The credit is drawn up the graphic's right edge, written into the rights note and the caption
`.txt`, and listed in the export's `manifest.json`. Changing the photo on an approved graphic sends
it back to Review. An exported graphic's photo is locked. Photos are kept in `~/.culture-engine/media`
and embedded at render time, so rendering never touches the network. The page only ever sends a
provider and a photo id: the server looks the photo up and downloads it itself, through the SSRF
guard (12 MB cap, JPEG or PNG only). The source article's own image is never drawn.

Cosmos (cosmos.so) is not supported. It has no public API, and its terms give no reuse rights to the
images people save there.

## Where things live

| | |
|---|---|
| `~/.culture-engine/pgdata` | the database (PGlite: Postgres in-process, no install) |
| `~/.culture-engine/media` | stock photos picked for graphics |
| `~/.culture-engine/server.log` | the server log for the current launch (app menu > Show Server Log) |
| `~/.culture-engine/chat` | the empty folder chats run in (their Claude Code sessions sit under it in `~/.claude/projects`) |
| `~/Downloads` | PNG and ZIP downloads from the app window |
| `lib/` | the engine: sources, normalise, analyse, package, render, export, store |
| `lib/vendor/` | copies of platform helpers (SSRF guard, zip, brand kit, brand assets): keep in step by hand |
| `migrations/` | the schema, applied on every start (idempotent) |
| `ui/` | the React workspace, bundled by esbuild into `ui/dist` on start when stale |
| `scripts/samples.mjs` | sample pulls and renders for one desk, in the dev database |
| `assets/` | vendored fonts, one folder per family (Manrope, Bricolage Grotesque, Space Grotesk, Geist, EB Garamond, Roboto; all OFL, licence beside the files), and desk logos |

## Security

The server binds to 127.0.0.1 only. It refuses any Host other than `127.0.0.1:<port>` /
`localhost:<port>` (DNS rebinding), refuses a foreign `Origin`, and `/api` needs a per-launch
session cookie (HttpOnly, SameSite=Strict) that only loading the app sets. Mutating requests must
be JSON. Feed and link fetches go through the SSRF guard. The page has a strict CSP. The chat
routes (`/api/chat/*`) sit behind the same guard, and closing the window or quitting stops a turn
and the Claude Code process with it.

## Test

```bash
npm test
```

Engine, render and settings tests moved from the platform, plus server-guard tests, a no-hex check
on the app's CSS, and drift checks that pin `lib/vendor/brandKit.js` and `ui/dgtl-tokens.css` to
the repo's canonical token files. `tests/chat.test.js` pins the chat's lockdown (no key in the
environment, web search only, no bypass), runs turns against a fake Claude Code, and checks the
history's per-desk isolation; no test starts the real binary.

`npm run dev` runs a second copy on port 8792 with its database in `.culture-engine/` here
(gitignored), so trying things out never touches your real desk.
