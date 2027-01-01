# DGTL — Claude Instructions

This is the DGTL monorepo. It holds **four** surfaces under one brand:

1. **`platform/`** — the DGTL Growth Platform, a multi-tenant Next.js app: admin panel, lead
   pipeline, prospecting, batch builder, outreach engine, telephony, checkout, funding.
2. **The publishing operation** — `journal/` (Influence Journal creator packs), `pitches/`,
   `social/` (DGTL's own social graphics), `deploy/`, `skill-mods/`, `engine/`.
3. **`apps/`** — standalone products that are not the platform and not publishing. Currently
   `apps/dgtl-os/` (the terminal, its Cloudflare Worker API, and the Mac-local server),
   `apps/culture-engine/` (a mirror of the Culture Engine, a local Mac app whose home is now
   `stfphen/culture-engine`), `apps/dgtlize/` (a mirror of
   DGTLize, a local Mac app that cuts Reels and TikToks to the beat and makes branded motion
   graphics, whose home is now
   `stfphen/dgtlize`), `apps/sample-forge/` (a mirror of Sample Forge, a local Mac app that
   generates loopable samples from reference tracks, whose home is now `stfphen/sample-forge`),
   `apps/dgtl-remix/` (a mirror of DGTL Remix, a local Mac app that splits two songs into stems
   and mixes a mashup, whose home is `stfphen/dgtl-remix`) and `apps/slate/` (a mirror of Slate, a local Mac app for content strategy, planning and
   preproduction, whose home is `stfphen/slate`).
4. **`sites/`** — per-client deliverables that aren't tenant funnels: static client websites and
   one-off client tools. Currently `sites/polishstone/` and `sites/on-home-decor/`.

They have different tooling and different release cadences. Know which surface you are in before
you edit, and do not blur them: no app code in `journal/`, no publication HTML in `platform/`, and
nothing from `apps/` or `sites/` importing out of `platform/`.

**Why `apps/` and `sites/` exist as their own top level:** DGTL OS is shipped as a standalone
product — not a tenant, not an admin feature (see the decision log) — and a client's static site is
not a pitch and not a funnel. Both were sitting untracked in the retired archive because there was
nowhere obvious to put them. Put new work of either kind here rather than at the repo root.

## This repo is authoritative. `content-checkout-funnel` is retired.

`stfphen/dgtl` supersedes `stfphen/content-checkout-funnel` for **all** work — platform and
publishing. Do not open, edit, or "sync back to" the old repo. It is kept only as an archive.

Two things you must know about what that archive holds, because they did **not** come across and
are not recoverable from this repo:

1. **History and unmerged branches.** This repo starts from a single squashed commit. The old repo
   holds ~30 branches, unpushed commits on `feature/platform-landing`, and an open PR #2 (AI
   prospect enrichment). If a feature seems missing, it is probably on a branch back there —
   read it out of the archive and re-apply it here as new work. Never re-point this repo's
   `origin` at the old one.
2. **`prototypes/`** — ~556 MB of rendered video and netlify builds, including a 184 MB zip.
   Never tracked in either repo (the old repo's `.gitignore` excluded it from the start), so it
   lives **only on the Mac with no backup**. See `brain/50-Audit-Log/53-Known-Issues.md`.

## The goal this repo serves

DGTL Growth Platform is being built into a **sellable B2B product**, not an internal tool. Every
decision should push toward that: tenant-generic architecture, nothing hardcoded to one client or
one grant source, and a funnel a prospect can buy through without a human in the loop. The
publishing half exists to feed it — the Influence Journal and pitch pages are the top of the
funnel, not a side project.

Product sequence, now that the migration build is verified: stabilise the admin shell → build the
**Funding Program / grant-opportunity engine** → connect funding opportunities to lead matching and
outreach → package the whole thing as a priced B2B offer.

## Current priority: stabilise the platform and its release gate

The migration build was verified on 2026-08-13. Address these audit findings before starting large
new features:

1. **Keep the release gate green; it is now mandatory.** `npm test` and `npm run build` pass on
   `main` (Next 15.5.29), and `npm audit --omit=dev` is 0 again since the 2026-12-17 advisory fix (#44
   first cleared it on 2026-10-02 and #50 on 2026-12-11; new advisories can turn it red with no
   commit). Both run in `core-release-gate.yml`, and since 2026-12-12 branch protection on `main`
   requires its `Required DGTL Core checkpoint` check. A PR cannot merge on red without an explicit
   admin bypass.
2. **Review Polish Stone content with the owner before publishing.** The three formerly untracked
   tenant modules were code-reviewed on 2026-08-13 and contain no credentials; the two legacy modules
   are compatibility re-exports. The live config still contains a `555` phone number and several
   pricing, portfolio, partner-logo, and testimonial claims whose provenance is not recorded.
3. **Canonical / OG URLs** in journal pages still point at old `…/journal/creators/<slug>.html`
   paths, and all six `pack.json` `canonicalUrl` fields are empty. Both wait on the deploy domain.

## Read first

- `README.md` — layout, both scale paths, brand tokens.
- `platform/README.md` — app quick start, admin surface, module map.
- `MIGRATION.md` — what came from `content-checkout-funnel`, what did not, and what is verified.
- `SETUP.md` — dev setup for both halves, the first-push commands, and the merge audit result.
- `brain/00-Index/00-Home.md` — the knowledge vault hub. Open only the notes relevant to the task.

## Brand (non-negotiable)

Black + gold, gold is `#F0CF50`, typeface is Manrope. Canonical tokens live in
`platform/app/dgtl-tokens.css` (every authenticated platform surface — Core OS, the admin shell
and login) and `journal/_shared/dgtl-editorial.css` (publishing). Never hardcode a brand value
into a component, a page or a pack — reference the token. `platform/tests/brand-tokens.test.js`
enforces this, including the gold-rationing rules: gold marks the primary action, the active nav
item and brand moments — states use the functional palette (`--success`/`--warning`/`--error`/
`--info`), never gold. Both halves of the repo
share the palette on purpose.

## Platform rules

- **Stay tenant-generic.** DGTL is the *default* brand, never a hardcoded assumption in a runtime
  code path. Do not hardcode one client, one grant source, or one service path.
- Keep admin navigation working. Preserve lead pipeline, prospecting, outreach, batch builder,
  and checkout.
- Prefer mock data first, then real integrations.
- Tenants are config: a module in `platform/lib/tenants/` registered in `platform/lib/store.js`.
  Adding a client should not require new components.
- Before marking platform work complete: run `npm test` and `npm run build` from `platform/`,
  and report the exact commands and results.

## The pack model (the publishing rule)

Every creator is a self-contained folder `journal/packs/<slug>/` described by `pack.json`. When
you add or change a creator, keep the pack self-contained and keep `pack.json` accurate —
the index, sitemap and cross-links are generated from the manifests.

- Shared design lives ONLY in `journal/_shared/`. Never fork CSS/JS into a pack.
- `.standalone.html` files are generated build artifacts (git-ignored). Regenerate them with
  `engine/dgtl-creator-features/scripts/make-standalone.py`; never hand-edit them.
- Relative paths from a hub: `../../_shared/…`, own media `media/…`. From a feature or case:
  `../../../_shared/…`, own media `../media/…`, hub `../index.html`.
- A case study owned by one creator lives in that pack (`packs/<slug>/cases/`). An agency case
  not owned by a single creator lives in `journal/cases/` and is registered under the `cases`
  key in `journal/packs/packs.index.json`.
- `journal/_templates/examples/` holds worked reference pages only — nothing in there is live.
- Before marking publishing work complete: run `python3 tools/check-links.py` — it must report
  `missing=0`. If you added a pack, confirm `pack.json` exists and the journal index links it.

## Journal articles — data in, pages out

`journal/articles/<slug>/` holds `article.json` (the manifest and the whole text) and `media/`.
`tools/build-journal.py` renders the page, the archive, the RSS feed (`articles/feed.xml`), the home page's rotating hero and
Latest blocks, `sitemap.xml` and `robots.txt`. The contract is `journal/articles/README.md`.

- Never hand-edit a generated page (`articles/**/index.html`, `sitemap.xml`, `robots.txt`, or the
  home page between its `ARTICLES` markers). Change `article.json` or the builder and run it again.
- No index file: every folder with an `article.json` is an article.
- An article names its sources. The builder refuses one with none.
- Show someone else's post or video with an `embed` block (its plain address), never a copy of it. Give a
  fact that goes stale a `review` date; the builder prints a reminder once it passes.
- The Culture Engine writes `article.json` and media only, never HTML.
- A merge to `main` that touches `journal/` deploys `dgtlinfluence.com`
  (`.github/workflows/deploy-journal.yml`).

## The podcast: articles in, an episode out

`journal/podcast/<slug>/episode.json` is one episode: the script, its sources and the facts about its MP3.
`tools/podcast.py` makes it from published articles, and `tools/journal_podcast.py` (called by
`tools/build-journal.py`) renders the page, the feed and the sitemap rows. The contract is
`journal/podcast/README.md`.

- **Use the `podcast-episode` skill** (`.claude/skills/podcast-episode/`). It runs research, the article, the script, the voices, the
  mix and the preview, then stops. Only a person's listen and `publish --reviewed-by` make an episode public. Never run
  `publish` on your own judgment, and never put your own name in it.
- Three templates in `tools/podcast_formats.json`: `story` (the default), `breakdown` and `briefing`. A creator story is reported
  as a Journal article first, from sources read in full, because an episode may only say what its articles say.
- **The voices, the music and the background sound are AI and always say so**: in the audio, on the page and in the feed.
  Apple's guideline 1.11 requires it for the voices. The hosts have no human names, no past and no opinions of their own, and
  are never DGTL Universe characters, who are based on real people. Never clone a voice or voice a real person's words as them.
- The hosts are ElevenLabs v4 voices made through the owner's Higgsfield connector (the owner asked for human-sounding voices on
  2026-12-26). It spends their credits: about 60 an episode, ask before 150. Kokoro stays for free scratch reads. Never macOS `say`: Apple's
  licence does not allow publishing it.
- Takes and the music kit live in `~/.dgtl-studio/podcast/` and are never committed. `tools/podcast_sound.json` describes them.
- Every figure and date traces to the article its line cites, and a script that repeats its articles is
  refused. Don't loosen a check to let a script through; change the script.
- **An episode can have a long-form video**, drawn in code by `tools/podcast_video/` and timed to the finished mix: its README has the
  steps and the rules. It films the pages a story is about, uses DGTLize's DGTL motion kit read-only, and leaves its files in
  `dist/`. A film the owner wants public is copied to the site's server and named in `episode.json` (`journal/podcast/README.md`). Never draw an AI answer or a search result that did not happen, and never feed an artist's photo to a generator.
- **DGTL Studio and Slate each have a Podcast page over the same tool.** Both work in one checkout, the desk, set by `podcast.py desk`;
  `state`, `edit`, `redo`, `remove` and `refresh` are theirs. Change the flow in `tools/podcast.py`, never in an app. The apps never
  run `publish` or make the voices: they copy a request for a person to hand on. Neither gets a cast or voice picker.
- Volume stays small, like the articles. One episode a week is plenty until Search Console says otherwise.
- **A show and a kit are data, so the same tools make a podcast and its film for another brand.** `tools/brandkit.py` turns a
  Culture Engine desk's design system into a motion kit (`sync` does it for every desk, and leaves a kit someone edited alone), `tools/shows.py` makes a show, and `--show`/`--kit` on `podcast.py` and
  `podcast_video/render.py` pick them. The Journal's show and DGTL's kit are what you get when neither is named. Another brand's
  kit, articles, scripts and audio live in `~/.dgtl-studio/{kits,shows}/`, never in this repo: it is public and they are the client's.
  A format, a check, the stage and a template board name no brand (`tools/tests/test_brandkit.py` holds that). The AI notice is
  the same for every show and is not a kit's to change. Another show has no site here, so its `publish` only records the review.
  The Culture Engine's Podcast tab is the easy way in: it makes the show from a desk, puts approved articles in it and starts `draft`
  and `audit`. It copies no episode rule, and it finds this tool through `~/.dgtl-studio/podcast/desk.json`.
- `tools/culture.py` calls the running Culture Engine (a desk's brand, its scored stories, an approved article, a drawn graphic)
  and `send` puts a finished MP4 in a desk's Review. It never approves, exports or posts. `tools/clipvault.py` finds the owner's
  footage, read-only, and `render.py footage` copies frames of it into `dist/` for a shot.
- `draft` and `audit` run on the owner's own Claude sign-in, on this Mac. That never moves to a server.

## Pitches — same model, one folder per pitch

`pitches/<slug>/` with `index.html` as the hub, `teaser.html` beside it when there is a short
front-of-funnel version, `media/` for its own assets, and a `pitch.json` manifest. Registered in
`pitches/pitches.index.json`. Deploy scheme is `https://pitch.dgtlmedia.io/<slug>/`.

- **`pitches/_templates/` holds the generic "Your Brand × DGTL" offer pages** — website overhaul,
  brand redesign kit, influencer activation. These are cloned per prospect; they are not pitches.
  Never send a `_templates/` page to a client, and never personalise one in place — copy it to a
  new `pitches/<slug>/` first.
- **Personalisation is by `data-slot`.** The offer templates carry a `DATA-SLOT MANIFEST` comment
  in their `<head>` listing every replaceable element. Replace by slot; leave the fixed content
  (DGTL contact details, proof stats, client logos, case studies) alone.
- **No domain-absolute links.** A teaser links its full pitch as `index.html`, not `/full/`. Root
  paths only resolve when served from the domain root, so they break both locally and under the
  `/<slug>/` deploy scheme. The link checker reports these as `root_absolute`.
- **Declare missing assets, don't leave them broken.** If a pitch ships before its photos arrive,
  list them in `pendingAssets` in `pitch.json`. The checker then reports them as `pending` instead
  of `missing`, so the check stays green and a real break is still visible. A permanently red check
  gets ignored, which is how the ESCOTT photos went unnoticed.
- Pitch pages are self-contained by design (inlined styles, often inlined images) — they are sent
  as one-off artifacts and must survive being served from anywhere. Do **not** refactor them onto
  `journal/_shared/`.
- Before marking pitch work complete: `python3 tools/check-links.py` must report `missing=0`, and
  any new pitch needs a `pitch.json` plus an entry in `pitches.index.json`.

## `social/` — DGTL's own social graphics, one folder per batch

`social/batch-NN/` holds `index.html` (one `section.ab.<format>` artboard per asset, `data-id` = PNG
name) and `manifest.json` (format, suggested caption, and the fact source for every claim).
`social/render.py` renders a batch to `batch-NN/dist/`, which is gitignored. Regenerate the PNGs
instead of committing them.

- **Tokens only.** Artboards link `engine/dgtl-brand-kit/assets/dgtl-tokens.css`, then
  `engine/dgtl-brand-kit/assets/dgtl-social.css`, then `social/social.css`. No hex literals; tints
  are `color-mix()` on a token.
- **The kit owns formats and safe zones.** `<format>` is one of the kit's eight (`feed`, `square`,
  `story`, `reel`, `cover`, `linkedin`, `linkedin-square`, `x`), and `social.css` sizes and pads each
  from the `--sc-*` tokens. A new size or a moved safe zone is a kit token edit
  (`references/social-system.md` §2), never a pixel value in `social/`.
- **Every claim traces to `engine/dgtl-pitch-pages/references/brand-facts.md`**, quoted in the
  manifest. Testimonials are verbatim. Don't reword a case into something the fact doesn't say
  (batch-01 nearly called the Anker Nebula campaign a launch).
- **No third-party photography.** Creator media in `journal/packs/*/media` belongs to the creators.
- A batch is a sample until the owner approves it. The manifest's `status` says so.

## `recuts/` — a podcast scene over a creator's own films

`recuts/<slug>/recut.json` is one vertical video: a scene of a mixed episode, cut to films the creator made. `tools/recut.py` checks
and renders it to `dist/recuts/`, which is gitignored. The contract is `recuts/README.md`. One format so far, `story-cut`.

- **The films never enter this repo.** They live in `~/.dgtl-studio/creators/<creator>/` with an index of who each was made for, its
  checksum and what is cleared. The repo is public.
- **A creator's yes is not the brand's yes or the label's.** The tool refuses a film the creator has not agreed to, never uses a
  film's own sound, and writes `to-clear.md` for the rest. A person gets those, and a person posts.
- The AI notice, each film's paid partnership label and DGTL's tie to the creator stay on screen. Never alter or generate the
  creator's face, body or words.

## `brands/` — kits for DGTL's other brands

`brands/<brand>/` holds the identity of a brand DGTL runs that is not DGTL itself: tokens, outlined
logos, fonts, the social artboards and a build script. Currently `brands/owners-lounge/`, the
`@ownerslounge` event series, in its own ink, paper and platinum look.

- These brands do not use the DGTL tokens, and the black and gold rules above do not apply to them.
  Nothing in `platform/`, `journal/`, `pitches/` or `social/` imports from `brands/`.
- Rendered PNGs and zips go in the brand's gitignored `dist/`. Regenerate them, do not commit them.
- Event facts are never invented. A placeholder stays in square brackets until the owner gives it.

## `apps/` — standalone products

`apps/<product>/`, self-contained, with its own README and deploy instructions. `apps/dgtl-os/` is
`terminal.html` + `api/` (Cloudflare Worker) + `local/` (Mac-local Node server). `apps/culture-engine/`
is the Culture Engine: a native window (`native/`, built like ClipVault's) around a local Node server
with a PGlite database in `~/.culture-engine`. It left `platform/` on 2026-12-11. Its Influence Journal
desk writes articles for `journal/articles/` (it exports `article.json` and JPEG graphics, never HTML),
and its Post panel sends an approved graphic to the desk's Instagram or Facebook Page from the
address the journal serves it at. Its Podcast tab takes any desk, a client's included, from its own
stories to a script: a topic, three sources the app read in full, an article a person approves, then
`tools/podcast.py` with that brand's `--show`. Its photo picker can read the owner's ClipVault library on
DGTL's own two desks (GETs to ClipVault's local API only, from the window only, and never labelled the
desk's own photo), and every export is also kept unzipped in `~/.culture-engine/exports/<desk>`. `apps/dgtlize/` is
DGTLize, the same native-window format around a local Python server (stdlib HTTP, numpy, OpenCV,
ffmpeg). It cuts up to 50 clips to a song at one of three paces (Driving, Flowing, Slow burn) and
writes MP4s plus `.otio`/FCP7 XML timelines. The montage is hard cuts only, chosen from in/out points,
pacing and camera-move matching. Effects live only in its Transition tab, which exports one designed
move between two clips (X-ray flash, speed ramp, datamosh) as a clip of its own. A finished draft opens
in an Edit view: trim, move, split, slide the footage under a shot, or replace it from ClipVault. Its
Motion tab makes branded motion graphics from a podcast moment, a Journal article, a recording or a
script. An agent (Claude Code, or *Write with Claude* on the owner's own sign-in) writes a storyboard
as data, `check` holds it to the kit in `ui/motion/kits/dgtl/`, and one page draws preview and export
alike (three.js, in a headless Chrome). It never writes drawing code. `python -m dgtlize motion` and the
`dgtlize-motion` skill do the same from a terminal. A scene can also hold up to three of the DGTL
Universe's 3D cast and one of its places, the Toronto town map included. Those are a local pack, copied
once from a commit of a DGTL Camera checkout into `~/.dgtlize/universe/` (`motion universe import`, or
*Bring them in*), and never committed here: the cast are likenesses of real people, whose yes comes
before a video with them is posted, and this repo is public. A Motion project is DGTL's unless it names
another brand's kit, which lives in `~/.dgtl-studio/kits/` (made by `tools/brandkit.py`) and never in a
repo; a Brand picker (on the simple screen and in a project), `motion kits` and `--kit` choose one. So that every
Culture Engine desk is in that picker, DGTLize runs `tools/brandkit.py sync` by itself, from the checkout
`~/.dgtl-studio/podcast/desk.json` names, at most every ten minutes and never while a video is being made. A motion
video, edit or transition that stops is tried once more by itself. Since 0.4.0 it opens on a simple
screen with a chat that can only run DGTLize's own commands (the full window is behind **Advanced**), and
its Footage tab saves clips from open film libraries and YouTube links the owner pastes into ClipVault's
folder, asking the internet only when a person does. Its Sound controls
port Sample Forge's master chain to ffmpeg, Sample Forge's exported loops can be the song, and "Send
this song to Sample Forge" hands a song over with `open -b io.dgtl.sample-forge`; Sample Forge's folders
are read-only to it. ClipVault, the owner's local
footage indexer, is its read-only file library: DGTLize browses and imports from it, and ClipVault's
tags steer the cut. It uses ClipVault's API while ClipVault is open and opens `index.sqlite` read-only
when it is closed, and never writes to either. The one thing it asks of ClipVault is to add and scan
`~/Movies/DGTLize/Footage`, as ClipVault's own window would. Its data lives in `~/.dgtlize` and its exports in
`~/Movies/DGTLize` (in a Project subfolder when one is set; transitions in `Transitions/`, motion
graphics in `Motion/`).
`bash native/build-dmg.sh` makes a self-contained DMG for one chip (Apple Silicon by default; its own
Python, numpy, OpenCV and static ffmpeg, each pinned by SHA-256; not notarized) to give to another
Mac, in its gitignored `dist/`.
`apps/sample-forge/` is Sample Forge, built like the Culture Engine: a native window around a local Node server,
with the audio engine in `lib/engine/` running as Web Audio in the page. It has two generators: Classic,
and Forge 2, which builds a sample in key, on chords and on a groove from rules in `lib/theory/`, shows
each decision to lock or re-roll, and has a step editor (Arrange) with undo. Spotify's Basic Pitch model,
bundled with TF.js into the page, reads each reference's notes on the Mac. Below 720px wide the page has
a phone layout, which the Mac window (980px at its narrowest) never gets. Its library is
`~/.sample-forge` and its exports go to `~/Music/Sample Forge`. It has no keys and no network calls.
`npm run build:dmg` makes a self-contained DMG (its own universal node, not notarized) to give to
another Mac, in its gitignored `dist/`.
`apps/dgtl-remix/` is DGTL Remix, forked from Sample Forge: two decks, each loaded from a file or a
YouTube link, split into vocals, beat, bass and melody by Demucs (htdemucs) in a Python worker
(`.venv`, torch 2.2.2 pinned for the Intel Mac). The kept stems are synced to the master deck's tempo
and key with ffmpeg's rubberband, mixed, and mastered to −14 LUFS and −1 dBTP. Its library is
`~/.dgtl-remix` and its exports go to `~/Music/DGTL Remix`. It has no keys. Its only network use is
yt-dlp fetching a link the owner pastes (personal use, for audio they have rights to) and the one-time
model download.
`npm run build:dmg` makes a self-contained DMG for one chip (its own node, Python, torch, Demucs and ffmpeg,
not notarized, no YouTube links) to give to another Mac, in its gitignored `dist/`.
`apps/slate/` is Slate, built like Sample Forge: a native window around a local Node server and a
React page. A project is a canvas of nodes in four stages (Plan, Write, Bible, Board) that takes an
idea from a brain dump to a strategy, treatment, script, character and set bible, moodboards and
storyboards. A chat dock runs Claude on the owner's own sign-in and writes into the open project;
each turn is one undo step. Prompt packs are compiled from the bible, with each look reused word for
word, and every image knows whether it still matches its pack. It has no image generator and no keys
(`lib/generate.js` is the seam for one). Its Universe and Podcast pages work through DGTL Studio on 127.0.0.1
(`lib/universe.js`, a fixed list of calls) and keep nothing in Slate. Its Library's *From ClipVault* button copies a
photo in from the owner's ClipVault (`lib/clipvault.js`: a fixed list of GETs to 127.0.0.1, never a write, never a
video, and no tool for the chat). Those are the only two files in Slate that open a connection. A ClipVault photo is
tagged with where it came from and never called the owner's own. Its data lives in `~/.slate` and its exports in
`~/Documents/Slate`.

**`apps/culture-engine/` is a mirror.** Since 2026-12-12 the Culture Engine's home is its own private
repository, `stfphen/culture-engine`, split from here with its history. Never edit the mirror by hand,
because the next sync overwrites it. Instead:

1. Change the Culture Engine in a clone of `stfphen/culture-engine` (`~/Code/culture-engine` on the
   owner's Mac).
2. On a dgtl branch, run `tools/sync-culture-engine.sh [path to the clone]`.
3. Open a PR here.

The script copies the clone's committed tree and refuses to run over local edits. The Culture
Engine's own `CLAUDE.md` restates the rules below for sessions working in its repo.

- **Never commit a key.** DGTL OS reads its key from `api-key.txt`, which is gitignored at the repo
  root (`**/api-key.txt`) *and* by `apps/dgtl-os/local/.gitignore`. Only `.env.example` ships, with
  placeholders. The whole point of its three-mode design is that the key never reaches a client-side
  file — do not undo that.
- **A Claude subscription stays personal and local.** The Culture Engine's Chat tab runs on the
  owner's own Claude sign-in through the Agent SDK (`lib/chat.js`). Anthropic does not allow
  third-party products to offer claude.ai login or its usage limits, so that path never moves into
  `platform/`, a hosted server or anything a tenant touches. Keep it stripping every API-key variable.
  Its tools stay WebSearch plus the open desk's tools in `lib/chatTools.js`, pinned to that desk.
  It can make graphics, and write a story's article for a desk with a journal, and send them to
  Review. It can never approve, export, publish or post, and never change sources, desks or files.
  Captions change only on graphics still in Review, and an article only while it is in Review. The
  owner widened it from web search only on 2026-12-12 and added the two article tools on
  2026-12-21, both logged in the Decision Log, and widening it again is their call.
  The Podcast tab uses the same sign-in, from the window only: one run finds addresses with WebSearch
  alone, another writes an article with no tools. The MCP token cannot start either.
- **Posting is a person's click in the Culture Engine's window.** The owner chose direct posting on
  2026-12-21. No MCP tool, chat tool, timer or pipeline step posts, and `POST /api/posts` is refused
  for the MCP token. Account tokens live in `~/.culture-engine/posting.json`, never in a repo. Slate's chat is the same path with its own addition, also logged there:
  fourteen in-process tools (its own `lib/chatTools.js`) that read and write the one open project.
  Neither chat has a file, shell or fetch tool, and neither uses an outside MCP server.
  DGTLize's *Write with Claude* runs the owner's own `claude` command once per storyboard with no tools,
  no MCP servers and no API-key variables, and it is off in the self-contained DMG. Its chat (0.4.0) is the
  same sign-in with one tool, DGTLize's own commands (`dgtlize/commands.py`): no files, shell or web, no
  link or file the person did not type, and `forget` and `folder` only for a person. Also off in the DMG,
  and widening it is the owner's call.
- An app must not import from `platform/`. If they need shared code, that is a conversation, not a
  relative path. The Culture Engine keeps hand-maintained copies in `lib/vendor/` and `ui/`
  (SSRF guard, zip, brand kit, Core CSS, tokens); its tests pin the tokens to the canonical files.
  Its photo-source keys (Unsplash, Pexels, Pixabay, Smithsonian) live in `~/.culture-engine/<name>-key.txt`
  (or a gitignored `.env`), the same rule; `*-key.txt` is gitignored upstream.
  Its MCP server (`mcp/`) drives the running app through the per-launch token the app writes to
  `~/.culture-engine/mcp.json` (0600); never copy that file into the repo or an MCP config.
- **DGTLize does not write CapCut drafts.** CapCut has no public API, does not import other
  editors' projects, and its terms forbid reverse engineering; the unofficial draft writers depend
  on a format that changes between minor versions. The handoff is the MP4 plus `.otio` and FCP7 XML
  (`apps/dgtlize/docs/capcut-and-handoff.md`). DGTLize's `ui/dgtl-tokens.css` is a hand copy of
  `platform/app/dgtl-tokens.css`, and its motion kit holds copies of two `engine/dgtl-brand-kit/assets`
  files; its two token-drift tests check them in the mirror, and upstream when `DGTL_REPO` points at a
  dgtl checkout.

**`apps/dgtlize/` is a mirror.** Since 2026-12-13 DGTLize's home is its own private repository,
`stfphen/dgtlize`, split from here with its history. Never edit the mirror by hand, because the next
sync overwrites it. Instead:

1. Change DGTLize in a clone of `stfphen/dgtlize` (`~/Code/dgtlize` on the owner's Mac) and merge it
   there; its CI runs the test suite.
2. On a dgtl branch, run `tools/sync-dgtlize.sh [path to the clone]`.
3. Open a PR here.

The script copies the clone's committed tree and refuses to run over local edits. DGTLize's own
`CLAUDE.md` restates its rules for sessions working in its repo. Build `DGTLize.app` from the clone,
not from the mirror: the build bakes its folder's absolute path into the app.

**`apps/sample-forge/` is a mirror too.** Since 2026-12-14 Sample Forge's home is its own private
repository, `stfphen/sample-forge`, split from here with its history. The same rules apply: change
it in a clone of `stfphen/sample-forge` (`~/Code/sample-forge` on the owner's Mac) and merge it
there, then run `tools/sync-sample-forge.sh [path to the clone]` on a dgtl branch and open a PR here.
Build `Sample Forge.app` from the clone, never from the mirror. Its own `CLAUDE.md` says how to test
without touching the owner's live library in `~/.sample-forge`.

**`apps/dgtl-remix/` is a mirror too.** DGTL Remix's home is its own private repository,
`stfphen/dgtl-remix` (`~/Code/dgtl-remix` on the owner's Mac), forked from `stfphen/sample-forge` on
2026-12-15 with its history. The same three steps apply, with `tools/sync-dgtl-remix.sh [path to the
clone]`. Build `DGTL Remix.app` from the clone, never from the mirror. Its own `CLAUDE.md` says how to
test without touching the owner's live library in `~/.dgtl-remix`.

**`apps/slate/` is a mirror too.** Since 2026-12-14 Slate's home is its own private repository,
`stfphen/slate` (`~/Code/slate` on the owner's Mac), split from here with its history. The same
three steps apply, with `tools/sync-slate.sh [path to the clone]`; Slate's own `CLAUDE.md` (it comes
across in the mirror) holds its rules. Build `Slate.app` from the clone, not from the mirror.

## `sites/` — client deliverables

`sites/<client>/` holding a static site or a one-off client tool. No build step; served as files.

- **Each site deploys at its own domain root**, so root-absolute links (`/assets/site.css`) are
  correct here — unlike in `journal/` and `pitches/`, which are served from subfolders. The link
  checker knows the difference per scope; don't "fix" root paths in `sites/`.
- Deploy artifacts and staging copies are **not** committed. PolishStone arrived as four
  near-identical copies plus two zips; only the newest source lives here. If you generate a build,
  it belongs in a gitignored `dist/`, not beside the source with a suffix.

## About `brain/`

Carried over wholesale from `content-checkout-funnel`. Because `platform/` lives here too, the
whole vault is in scope — the app notes (Admin-Shell, Lead-Pipeline, Checkout-Payments, Telephony,
Data-Model, Multi-Tenancy, Funding-Program) describe `platform/`, and the publishing notes
(`16-Design-System`, `2D-Portfolio-Media`, `63-Tenants-Catalog`) describe `journal/`.

**This copy is authoritative.** The old repo's vault is a frozen archive; entries in it dated after
the 2026-07-25 migration are stale by definition. Do not reconcile the two.

Read `brain/00-Index/00-Home.md` at the start of a session and open only what the task needs.
Keep it current after meaningful work: append a dated bullet to `brain/50-Audit-Log/51-Timeline.md`,
log decisions in `52-Decision-Log.md`, log bugs and risks in `53-Known-Issues.md`, and bump the
`updated:` date on any note whose facts changed. When a code change contradicts a documented fact,
fix the note in the same pass.

## Git workflow

- Never force-push, reset branches, delete worktrees, or remove files without explicit
  confirmation.
- Run `git status --short --branch` before editing.
- Small branches, small commits. One integration branch for merging feature work.
- Never edit the same files in two worktrees at once.
- **Never add `content-checkout-funnel` as a remote.** Pull code out of the archive by reading
  files, not by fetching — the two histories are unrelated and merging them would be a mess.

## Verification before marking work complete

Report the exact commands you ran and their output. Do not claim a check passed without showing it.

| Touched | Run |
|---|---|
| `platform/` | `cd platform && npm test` (735, 3 of which need `PASSES_PG_TEST_URL`) **and** `npm run build` |
| `apps/culture-engine/` | A mirror: work and test in the `stfphen/culture-engine` clone first (its CI must be green). After `tools/sync-culture-engine.sh`, run `cd apps/culture-engine && npm ci && npm test` (363, none skipped: the three brand-kit drift tests run here, unlike upstream). For a UI or `native/` change, also run `npm run build:app` in the clone and open the app |
| `apps/dgtlize/` | A mirror: work and test in the `stfphen/dgtlize` clone first (its CI must be green). After `tools/sync-dgtlize.sh`, run `cd apps/dgtlize && .venv/bin/python -m unittest discover -s tests -t tests` (279, about 7 min, needs ffmpeg, Chrome for the ones that draw motion frames, and a DGTL Camera checkout for the seven that draw the DGTL Universe; the two token-drift tests run here, unlike upstream). For a UI or `native/` change, also run `bash native/build-app.sh` in the clone and open the app |
| `apps/sample-forge/` | A mirror: work and test in the `stfphen/sample-forge` clone first (its CI must be green). After `tools/sync-sample-forge.sh`, run `cd apps/sample-forge && npm ci && npm test` (114, 113 pass and 1 skips, the Basic Pitch model run, which needs `SAMPLE_FORGE_MODEL_TEST=1`; the token-drift test runs here, unlike upstream). For a UI or `native/` change, also run `npm run build:app` in the clone and open the app |
| `apps/dgtl-remix/` | A mirror: work and test in the `stfphen/dgtl-remix` clone first (its CI must be green). After `tools/sync-dgtl-remix.sh`, run `cd apps/dgtl-remix && npm ci && npm test` (43, 42 pass and 1 skips, the real Demucs run; needs ffmpeg with rubberband; the token-drift test runs here, unlike upstream). For a UI or `native/` change, also run `npm run build:app` in the clone and open the app |
| `apps/slate/` | A mirror: work and test in the `stfphen/slate` clone first (its CI must be green). After `tools/sync-slate.sh`, run `cd apps/slate && npm test` (127; the two stylesheet pins run here, unlike upstream). For a UI or `native/` change, `npm run build:app` in the clone and open the app |
| `journal/`, `pitches/` | `python3 tools/check-links.py` — must report `missing=0` |
| `journal/articles/` | `python3 tools/build-journal.py`, then `python3 tools/build-journal.py --check` and the link check |
| `recuts/`, `tools/recut.py` | `python3 -W ignore -m unittest discover -s tools/tests` (101), then `python3 tools/recut.py render <slug>` and look at `dist/recuts/<slug>/contact-sheet.jpg` |
| `journal/podcast/`, `tools/*podcast*`, `tools/{brandkit,shows,culture,clipvault}.py` | `python3 -W ignore -m unittest discover -s tools/tests` (101), then `python3 tools/build-journal.py --check` and the link check |
| a Journal page added, retitled or its share card changed | `python3 tools/build-share-cards.py`, look at `social/share-cards/dist/contact-sheet.png`, then `python3 tools/build-share-cards.py --check` (see `social/share-cards/README.md`) |
| `social/` | `python3 social/render.py social/batch-NN` — no `WARN` lines, then look at `dist/contact-sheet.png` |
| a new pack | the link check, plus confirm `pack.json` exists and the journal index links it |
