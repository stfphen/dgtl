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

The on/off switch in Settings is stored in the database and wins over the file's default. To add a
desk, add a profile and register it in `profiles/index.js`. `lib/` names no client (a test checks).

## AI

With no key, every step (summary, score, package) runs a built-in heuristic: no network, no cost.
To use Claude, put an Anthropic API key in `~/.culture-engine/api-key.txt` (or `ANTHROPIC_API_KEY`
in `.env`). The key is read by the local server only and never reaches the page. Calls use
`claude-opus-5-5` (override with `CULTURE_MODEL`) with adaptive thinking, JSON-schema output and
server-side refusal fallbacks; any failed step falls back to the heuristic for that item.
`CULTURE_AI=mock` forces the heuristic. All settings: `.env.example`.

## Stock photos

A post, or a carousel's cover, can carry a licensed stock photo behind the copy. In Review, use
**Add photo** on a graphic, search, and click a photo. The license and credit show under each
result.

**Auto photo** does it in one click, with no key. The app searches from the post's own words: its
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
finishes on Openverse.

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
