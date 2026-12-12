# Culture Engine

Research what moved in a desk's lane, score it for that desk's audience, and turn the best of it
into on-brand graphics with captions per platform. Every graphic waits in a review queue; approved
ones export as a ZIP of PNGs, captions and a manifest. Nothing posts itself.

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
scoring, franchises, sources, template pack). Both carried over from the platform:

| Desk | Default | Look |
|---|---|---|
| DGTL Group (`profiles/dgtl-group.js`) | on | `dgtl_editorial`, 1080×1350, DGTL tokens |
| DMTV (`profiles/dmtv.js`) | off | `flyer_square`, 1080×1080, DMTV's original engine |

The on/off switch in Settings is stored in the database and wins over the file's default. To add a
desk, add a profile and register it in `profiles/index.js`. `lib/` names no client (a test checks).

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

## Where things live

| | |
|---|---|
| `~/.culture-engine/pgdata` | the database (PGlite: Postgres in-process, no install) |
| `~/.culture-engine/server.log` | the server log for the current launch (app menu > Show Server Log) |
| `~/Downloads` | PNG and ZIP downloads from the app window |
| `lib/` | the engine: sources, normalise, analyse, package, render, export, store |
| `lib/vendor/` | copies of platform helpers (SSRF guard, zip, brand kit, brand assets): keep in step by hand |
| `migrations/` | the schema, applied on every start (idempotent) |
| `ui/` | the React workspace, bundled by esbuild into `ui/dist` on start when stale |
| `assets/` | vendored Manrope (OFL) and desk logos |

## Security

The server binds to 127.0.0.1 only. It refuses any Host other than `127.0.0.1:<port>` /
`localhost:<port>` (DNS rebinding), refuses a foreign `Origin`, and `/api` needs a per-launch
session cookie (HttpOnly, SameSite=Strict) that only loading the app sets. Mutating requests must
be JSON. Feed and link fetches go through the SSRF guard. The page has a strict CSP.

## Test

```bash
npm test
```

Engine, render and settings tests moved from the platform, plus server-guard tests, a no-hex check
on the app's CSS, and drift checks that pin `lib/vendor/brandKit.js` and `ui/dgtl-tokens.css` to
the repo's canonical token files.

`npm run dev` runs a second copy on port 8792 with its database in `.culture-engine/` here
(gitignored), so trying things out never touches your real desk.
