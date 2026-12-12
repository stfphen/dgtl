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
scoring, franchises, sources, template pack). Both carried over from the platform:

| Desk | Default | Look |
|---|---|---|
| DGTL Group (`profiles/dgtl-group.js`) | on | `dgtl_editorial`, 1080×1350, DGTL tokens |
| DMTV (`profiles/dmtv.js`) | off | `flyer_square`, 1080×1080, DMTV's original engine |
| Henley & Partners (`profiles/henley-partners.js`) | on | `atlas_editorial`, 1080×1350, slate/silver/paper, EB Garamond over Roboto, globe device |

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
| `atlas_editorial` | 1080×1350 | dark, mid and paper grounds by layout; serif headline whose last word turns italic in the accent; optional fine-line globe (`brand.watermark: "globe"`), concept tag (`brand.tag`) and closing button (`brand.actionLabel`) |

A pack reads colours, families and devices from the desk's resolved brand (`lib/settings.js`
`resolveCultureBrand`); paper-ground colours (`paper`, `ink`, `inkMuted`, `inkAccent`) are
contrast-checked against the paper itself.

### Fonts

Every family the renderer can use is vendored under `assets/fonts/<family>/` as static TTFs with its
licence: Manrope (the default), EB Garamond and Roboto (all SIL OFL, from the `@expo-google-fonts`
npm packages). A desk names families in `fontHeading` / `fontBody` as a CSS-style stack; the first
vendored one is used for both layout and drawing, and a stack with none falls back to Manrope. To give
a desk its own type, drop its static TTFs (named `<Family>_<weight><Style>[_Italic].ttf`) into a new
folder there. resvg sets a whole text run in a fallback family when the chosen one lacks a glyph, so
copy is cleaned to the characters every one of the desk's families can draw (`renderableText`), PNGs
load only the desk's families plus Manrope, and templates draw symbols such as arrows as vectors.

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
| `scripts/samples.mjs` | sample pulls and renders for one desk, in the dev database |
| `assets/` | vendored fonts (`fonts/<family>/`, OFL) and desk logos |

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
