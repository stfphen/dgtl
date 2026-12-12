# Culture Engine

Research what moved in a desk's lane, score it for that desk's audience, and turn the best of it
into on-brand graphics with captions per platform. Every graphic waits in a review queue; approved
ones export as a ZIP of PNGs, captions and a manifest. Nothing posts itself.

A **local Mac app**: one person, one Mac, no sign-in, no server to host. It used to be the
`/culture` module of the DGTL Growth Platform (PR #51). It was taken out of `platform/` on
2026-12-11, and on 2026-12-12 into this repository, `stfphen/culture-engine`, which is now its home.
The DGTL monorepo keeps a mirror at `apps/culture-engine`: change the code here, then refresh the
mirror (dgtl's `tools/sync-culture-engine.sh`), never the other way round. It is built the same way
as ClipVault: a native window (`native/CultureEngineApp.swift`) around a local Node server
(`server/server.mjs`).

## Run it

```bash
git clone https://github.com/stfphen/culture-engine.git && cd culture-engine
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

A desk is a brand (name, logo, colours, type) plus a `culture` block (lane, audience, scoring,
series, sources, template pack). Built-in desks are profiles in `profiles/`, registered in
`profiles/index.js`:

| Desk | Default | Look |
|---|---|---|
| DGTL Group (`profiles/dgtl-group.js`) | on | `dgtl_editorial`, 1080×1350, black and gold, Manrope |
| DMTV (`profiles/dmtv.js`) | off | `flyer_square`, 1080×1080, DMTV's own brand from `stfphen/dmtv-site` |
| Oction Agency (`profiles/oction-agency.js`) | off | `dgtl_editorial` in the Signal kit v2.0: white, ink, Signal Deep, Technor Light, Inter, JetBrains Mono caps, nothing over 500 |
| Oction Labs (`profiles/oction-labs.js`) | off | `dgtl_editorial`, ink ground, coral accent, the same type |
| Henley & Partners (`profiles/henley-partners.js`) | on | `atlas_editorial`, 1080×1350, slate/silver/paper, EB Garamond over Roboto, globe device |
| Yang (`profiles/yang.js`) | on | `slash_bar`, 1080×1350, the YANG RAZOR kit: black, volt `#D4FF1F`, slash bar, skewed chips, Anton / Archivo / JetBrains Mono |

DMTV's brand is taken from its site, not invented: the DM mark (`dm-logo-white.png`), the monotone
ink `#0A0A0B` and paper `#F4F4F2` with no other hue, Bricolage Grotesque for headlines, Space Grotesk
for labels and Geist for body copy, and the share-card photo treatment (grayscale, a bottom-up ink
scrim, the mark at 16% of the width, 5% in from the bottom-left). The profile header records the
commit it came from. To refresh it, re-read the site; do not restyle the profile by eye.

The on/off switch in Settings is stored in the database and wins over the file's default. `lib/`
names no client (a test checks).

### Rules, sign-off and disclaimer

Three optional `culture` keys carry a desk's compliance. A desk without them is unchanged:

- `rules`: hard lines (no coins, no invented numbers…). They are added to the summary, scoring and
  packaging prompts, and scoring marks `brand_safety` 4 or under for an item that breaks one, which
  sends it to human review.
- `signoff`: one line the engine adds to every caption itself (the model is told not to write it).
- `disclaimer`: `{ text, franchises }`. Printed on every slide of those franchises' graphics and
  added to their captions.

Yang uses all three: the free Telegram as the sign-off, and "Not financial advice. Trading
involves risk of loss." on Market Take, Setup Sunday and The Desk. Its type roles name Anton,
Archivo and JetBrains Mono; Anton and Archivo are not vendored, so its headlines and body draw in
Manrope until their files are added (see below), and the mono is Regular only.

### Importing a design system

**Settings > Design systems > New desk** brings another brand in as a desk, for testing a kit or
demoing the engine for another company. Start from:

- **Token files.** CSS custom properties, Sass or Less variables, W3C design tokens (`$value`,
  `$type`) or Style Dictionary JSON, with aliases (`var(--x)`, `{palette.ink}`) resolved. The
  importer guesses each role the graphics need (ground, raised surface, hairline, text, muted text,
  accent) from the token names first and contrast second, and picks light or dark from the
  system's own base surface. An accent too pale for text is deepened for text and kept for the
  rules. Type roles, weights, tracking and the heaviest weight come from the font tokens.
- **A copy of a desk**, built in or imported.
- **Blank**, for a brand with no token files: type the hex values.

Every guess is a field to correct. **Preview** draws three sample graphics in the new look and says
what will fall back (a font that is not loaded, a weight the family lacks, a colour that does not
read). Fonts the graphics use must be files: put TTF or OTF files in `~/.culture-engine/fonts` and
press **Refresh fonts**. The vendored families are Manrope, Technor (Light, Extralight), Inter
(Regular) and JetBrains Mono (Regular).

A logo can be an SVG or a PNG. SVGs with scripts, embedded HTML or linked files are refused, and
the file is stored by content hash in `~/.culture-engine/brands`. With no logo, the brand name is
set as a wordmark.

Imported desks are stored in the database (`culture_desks`), start switched off, and get neutral
series names and their own hashtag, never DGTL's. **Edit** changes one in place and its graphics
redraw. **Remove** takes the desk away; its stories and graphics stay in the database, and
importing a desk with the same name brings them back.

### Sources and packs

Sources come from a library of packs in `lib/sourcePacks.js`:

| Pack | Sources |
|---|---|
| Marketing and creators | Adweek, Marketing Dive, Digiday, Social Media Today, Tubefilter, r/marketing (paused) |
| Business and growth | Forbes, Fast Company, BetaKit |
| Tech and AI | TechCrunch, The Verge |
| Music business | Music Business Worldwide, Billboard, Rolling Stone Music |
| Hip-hop and rap | Lyrical Lemonade (YouTube), The FADER, XXL, HotNewHipHop, HipHopCanada |
| Record labels | OVO Sound, Def Jam, Republic Records, Atlantic Records (official YouTube channels) |
| Toronto | CityNews, Narcity, Daily Hive, NOW Toronto; BlogTO, Toronto Life and CBC Toronto paused |
| Streetwear and design | Hypebeast, Fast Company |

Every desk also gets manual import and a social tracker (paused until it has a feed). YouTube
channels are read through their public feeds (`youtube.com/feeds/videos.xml?channel_id=…`). When a
desk is imported, the packs that
fit its lane and audience are ticked; change them before saving. **Sources > Source packs** adds
whole packs to any desk later; names the desk already has are skipped. A desk's **Load starter
sources** loads its own list. Feeds that failed when checked on 2026-12-11 are added paused,
with a note saying why: Toronto Life answers 403, BlogTO has no feed, CBC Toronto timed out.
Columbia, 300 Entertainment and Quality Control were left out: their channels have not posted
recently.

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

Every font is a file the app carries; system fonts are never loaded. Vendored families live under
`assets/fonts/<family>/` with their licence: Manrope (the default), Bricolage Grotesque, Space
Grotesk and Geist (DMTV), Technor, Inter and JetBrains Mono (Oction), and EB Garamond and Roboto
(Henley & Partners). A design-system import adds its fonts under `<data dir>/fonts/<desk>/`. A file's
family, weight and italic style are read from its own tables, so file names do not matter. A desk
names a family per type role (display, label, body, number) as a CSS-style stack; the first loaded
one is used for both layout and drawing, and a stack with none falls back to Manrope. resvg sets a
whole text run in a fallback family when the chosen one lacks a glyph, and borrows a missing glyph
from any font it has loaded, so copy is cleaned to the characters every one of the desk's families
can draw (`renderableText`), PNGs load only the desk's families plus Manrope (`fontFilesFor`), and
templates draw symbols such as arrows as vectors where they can.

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

## What a story becomes

One package per story, holding every asset the story can honestly carry, out of the types its desk
allows (`assetTypes` in the culture block). The engine's default is post, quote card and carousel;
the DGTL Group desk opts in to all five:

| Asset | DGTL layout | Made when |
|---|---|---|
| Post | Signal (news), Take (opinion), Question (open question) | always; Take and Question only when a model writes them |
| Quote card | Quote: a verified line with the gold mark, or a whole sentence labelled as a paraphrase | always |
| Carousel | cover, 2-6 value slides, CTA | the story has at least two beats |
| Stat card | Stat: one figure huge, the sentence that explains it | the source holds a real figure (not a year, date, time or label) |
| Brief | Brief: a title and three numbered points | the source has three stand-alone statements |

A carousel's value slides take their shape from what they carry: a **beat** (a heading and body, or
a whole sentence set large as a statement), a **stat** or a verified **quote**. Headings come from
the story itself. Stock section labels ("What happened", "The detail", "Who it affects", "Read the
source" and the like) never print: the heuristic never writes them, and a model's are dropped,
leaving its body as the slide. Carousel CTAs and caption closers rotate through per-signal pools
(`ctaLines`, `captionClosers` in a desk's culture block), picked from a stable hash of the story.
The engine's own pools name no brand and no audience; DGTL's B2B lines live in its profile, so a new
desk never inherits them.

Without a model every line is lifted from the source, so the heuristic also leaves out what it
cannot read: newsletter housekeeping, lines addressed to the reader, a publisher's inline labels
("The news:", a "Summary" box), shop and embed blocks, the writer's own "I" or "you", unclosed
quotes and teasers that trail off never print, and a sentence that leans on the one before it
("Gen Z, however, …") joins that sentence's slide or is left out. It cannot tell sponsor copy, a
newsletter section label or a photo caption run into a sentence from the story; a model can.

The DMTV desk keeps the original three assets (the flyer pack has no Stat or Brief layout) and its
own sign-off lines.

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

**Auto photo** picks one for you in one click, with no key. The app searches from the post's own words: its
title's nouns (3, then 2, then 1), then its category. It ranks what comes back by how well each
photo matches the post, how much of it survives the crop to the template's frame, and whether it
is sharp at that size. Openverse's Flickr files are 1024px, which goes soft at 1080x1350, so the
search keeps broadening until it has a few sharp candidates. The best one goes on the graphic, the
graphic renders, and the file downloads: a post's PNG, or a carousel's slides plus captions as a
ZIP. Nothing is marked exported, so the graphic stays editable. Each stage shows on the card as it
happens (search, rank, fetch, render, download). If a file can't be fetched or drawn, the next best
is tried. A rate limit stops the run. **Try another** passes over the current photo and earlier
auto picks. In the Review toolbar, **Auto photos** fills every selected graphic that has no photo
yet, one at a time, and never replaces a photo already chosen. Anonymous Openverse allows 100
requests a minute and 1,000 a day. One auto pick usually makes 3 to 5 requests, and at most 9 (5
searches and 4 photo lookups). Unsplash joins the search when a key is set. Its demo limit of 50
requests an hour runs out quickly with bulk runs. When it does, the run sets Unsplash aside and
finishes on Openverse. Auto photo never picks from a desk's own library: those frames show
named people, so choosing one stays a person's call.

The credit is drawn up the graphic's right edge, written into the rights note and the caption
`.txt`, and listed in the export's `manifest.json`. Changing the photo on an approved graphic sends
it back to Review. An exported graphic's photo is locked. Photos are kept in `~/.culture-engine/media`
and embedded at render time, so rendering never touches the network. The page only ever sends a
provider and a photo id: the server looks the photo up and downloads it itself, through the SSRF
guard (12 MB cap, JPEG or PNG only). The source article's own image is never drawn.

Cosmos (cosmos.so) is not supported. It has no public API, and its terms give no reuse rights to the
images people save there.

## Driving it from Claude Code (MCP)

`mcp/server.mjs` is a local MCP server, with no dependencies, so Claude Code can run the desk for
you. It checks the desks, imports a brand and previews it, adds sources, pulls, reads the queue,
looks at graphics, edits captions, approves and exports. It calls the running app's API, so the
app must be open. Register it once, from the folder the app runs from:

```bash
claude mcp add --scope user culture-engine -- node "$PWD/mcp/server.mjs"
```

For the `npm run dev` copy on 8792, register a second one that points at its data dir:

```bash
claude mcp add --scope user culture-engine-dev -e CULTURE_DATA_DIR=.culture-engine -- node "$PWD/mcp/server.mjs"
```

`npm run mcp:check` tests the connection. The tools are `culture_status`, `culture_desk`,
`culture_set_desk_enabled`, `culture_pull`, `culture_items`, `culture_import_link`,
`culture_package_item`, `culture_graphics`, `culture_view_graphic` (returns the PNG),
`culture_review`, `culture_edit_captions`, `culture_export`, `culture_sources`,
`culture_source_packs`, `culture_add_sources`, `culture_update_source`, `culture_design_systems`,
`culture_preview_design_system`, `culture_import_design_system`, `culture_design_system_draft`,
`culture_remove_design_system` and `culture_refresh_fonts`. Desks can be named by id or name.

Nothing is posted from the MCP either: approving is still the human gate, and export writes a ZIP
to a folder (`~/Downloads` by default).

## Where things live

| | |
|---|---|
| `~/.culture-engine/pgdata` | the database (PGlite: Postgres in-process, no install) |
| `~/.culture-engine/media` | stock photos picked for graphics |
| `~/.culture-engine/brands` | logos uploaded with imported desks |
| `~/.culture-engine/fonts` | extra font files for imported desks (Refresh fonts loads them) |
| `~/.culture-engine/mcp.json` | port and token for the MCP server while the app runs (0600, removed on quit) |
| `~/.culture-engine/server.log` | the server log for the current launch (app menu > Show Server Log) |
| `~/.culture-engine/chat` | the empty folder chats run in (their Claude Code sessions sit under it in `~/.claude/projects`) |
| `~/Downloads` | PNG and ZIP downloads from the app window |
| `lib/` | the engine: sources, normalise, analyse, package, render, export, store |
| `lib/vendor/` | copies of platform helpers (SSRF guard, zip, brand kit, brand assets): keep in step by hand |
| `migrations/` | the schema, applied on every start (idempotent) |
| `ui/` | the React workspace, bundled by esbuild into `ui/dist` on start when stale |
| `scripts/samples.mjs` | sample pulls and renders for one desk, in the dev database |
| `assets/` | vendored fonts, one folder per family with its licence (Manrope, Bricolage Grotesque, Space Grotesk, Geist, Inter, JetBrains Mono, EB Garamond, Roboto: OFL; Technor: ITF Free Font License), and desk logos |
| `mcp/` | the MCP server for Claude Code |

## Security

The server binds to 127.0.0.1 only. It refuses any Host other than `127.0.0.1:<port>` /
`localhost:<port>` (DNS rebinding), refuses a foreign `Origin`, and `/api` needs either a
per-launch session cookie (HttpOnly, SameSite=Strict, named per port) that only loading the app
sets, or the per-launch bearer token in `~/.culture-engine/mcp.json`, which only your user can read.
Mutating requests must be JSON. Feed and link fetches go through the SSRF guard. The page has a
strict CSP. The chat routes (`/api/chat/*`) sit behind the same guard but take the cookie only, never
the MCP token, and closing the window or quitting stops a turn and the Claude Code process with it.

## Test

```bash
npm test
```

Engine, render and settings tests moved from the platform, plus server-guard tests, a no-hex check
on the app's CSS, and drift checks that pin `lib/vendor/brandKit.js` and `ui/dgtl-tokens.css` to
the DGTL monorepo's canonical token files. Those two need a dgtl checkout: they run in dgtl's mirror,
or here with `DGTL_REPO=~/dgtl npm test`, and skip otherwise. `culture-desks` checks the Oction kits and the source library,
`culture-import` the design-system importer and stored desks, and `mcp` the MCP server against a
stand-in app. `tests/chat.test.js` pins the chat's lockdown (no key in the
environment, web search only, no bypass), runs turns against a fake Claude Code, and checks the
history's per-desk isolation; no test starts the real binary.

`npm run dev` runs a second copy on port 8792 with its database in `.culture-engine/` here
(gitignored), so trying things out never touches your real desk.
