# Distribution system: niches, files, database rules and scheduling

**Status:** proposal, nothing built. D1, D2 and D4 were decided on 2026-12-13, and so was the
first schedule's scope (section 3). D3 and D5 are still open, and so are the handles.
**Date:** 2026-12-13
**Scope:** the system that takes media from drives, organizes it by tenant and niche page, plans
posts on a calendar and gets them out. It runs mainly inside ClipVault (`~/Documents/clip-vault`,
repo `stfphen/dgtl-mov`), with the Culture Engine and the dgtl publishing tools feeding into it.

The ask: one system that imports and stores files, indexes them, and plans and schedules posts
automatically inside ClipVault. DGTL runs many niche handles, and each needs its own stream of
content. Other tenants will have pages too, starting with ELiXR's blog.

---

## 1. What exists today

| Piece | Where | What it already does | What it lacks for distribution |
|---|---|---|---|
| **ClipVault** | `~/Documents/clip-vault`, data in `~/.clipvault/index.sqlite` (662 MB) | Indexes 48,696 assets in place (40,415 photos, 8,281 videos, 2,782 of them vertical) from 9 local sources. Metadata, keyframes, OpenCLIP search and zero-shot tags, Grade, and Studio (cuts long video into 9:16 clips). Read-only cloud sources are allowed under six rules. | No tenant, no rights status, no page or niche, no post or calendar. Boards exist but are unused (0 projects, 0 collections). |
| **Brand-kit page registry** | `engine/dgtl-brand-kit/assets/social/pages.json` | 9 DGTL Instagram handles. 3 are at launch (@dgtlreels, @dgtltravel, @dgtlgrowth) with pillars, mix, cadence (3 feed posts a week) and a supply line pointing at ClipVault tags. 6 are parked (news, influence, tech, pod, pr, to). | Instagram only, DGTL only. Its own note says the full handle list is still to come. |
| **Content pack** | `tools/content-pack/` | Packages clips to the Season 2 spec (lockup, series tag, hook, captions, end card). Renders a weekly batch from a "vault sheet" CSV, and only renders rows marked `Cleared`. | Has its own `pages.json` with different pages: hub, lens, nights, build. |
| **Culture Engine** | `stfphen/culture-engine` (dgtl `apps/culture-engine` is a mirror) | Desks (DGTL Group, DMTV, Henley, Oction ×2, Yang) pull news and culture sources and render reviewed graphics. Export is a ZIP. Nothing posts itself. | No link from a desk to a specific handle. |
| **`social/` batches** | `social/batch-NN/` | DGTL's own type-led graphics, with a manifest that holds the caption and the fact source. | Same: no handle, no slot. |
| **Unmerged publisher** | ClipVault branch `codex/integrate-publish-studio` | A complete design and about 7,000 lines of code to post to Instagram, Facebook, TikTok and YouTube from ClipVault (`35-Social-Publishing-Plan.md`). | Left unmerged on 2026-11-05 because posting is upload, which ClipVault's rules forbid. |

### What the inventory turned up

1. **Three page lists, and they disagree.** The brand kit has reels/travel/growth (plus 6 parked).
   The Season 2 strategy and the content pack have a Studios hub plus Lens, Nights and Build. The
   Culture Engine has desks named after brands, not handles. D2 settled it on 2026-12-13: both
   lists are real.
2. **Rights block everything.** Known Issues already says nothing may be scheduled without a
   rights status. ClipVault mixes DGTL's own shoots with client deliverables, performer footage and
   screenshots of other accounts' posts, and it has no field for rights.
3. **The tags are coarse.** There are 39 tags in total. None of them name a place (bad for
   @dgtltravel). `artwork` covers 250 assets (thin for ELiXR). Niche matching needs its own prompts
   (section 8).
4. **Capture dates are dirty.** `assets.captured_at` holds junk at both ends (`0000-00-00…` and a
   run of `T`s). Fix it before anything sorts by recency or schedules "on this day" posts.
5. **Most of the planned mix can't be posted from a Mac.** The publisher research (2026-08-11)
   found that Instagram image posts and carousels need a public HTTPS URL, and a local app has
   none. Carousels are 30–60% of the mix on all three launch pages. YouTube uploads from an
   unverified project are forced private, and TikTok only takes drafts. Those limits are four
   months old, so re-check them before building anything.

---

## 2. The shape: ClipVault plans, an outbox carries, a publisher posts

```mermaid
flowchart LR
  subgraph Supply
    D["Drives / cards / inbox folders"] --> CV
    CE["Culture Engine desks<br/>(news, culture)"] -->|export ZIP| IN
    SB["social/ batches<br/>(type-led)"] -->|manifest + PNGs| IN
    IN["Inbox folder<br/>per tenant"] --> CV
  end
  subgraph CV["ClipVault (local, all planning)"]
    IX["Index + rights + tenant"] --> ST["Niche streams<br/>per page"]
    ST --> PL["Planner fills<br/>calendar slots"]
    PL --> RV["Review gate<br/>(a person approves)"]
    RV --> RN["Render ahead<br/>(Studio / content pack)"]
  end
  RN --> OB["Outbox folder<br/>media + post.json"]
  OB --> P{"Posting<br/>(D1)"}
  P -->|now| MBS["A person schedules in<br/>Meta Business Suite"]
  P -->|later| PUB["DGTL publisher<br/>reads the outbox"]
  PUB --> IG["Instagram / TikTok /<br/>YouTube / blog"]
```

Planning, scheduling and the calendar live **inside ClipVault**. Under today's rules that is all
local database writes and file exports, so none of it needs a rule change. The one step ClipVault
rules forbid is the upload itself. The plan keeps that step outside ClipVault: ClipVault writes an
approved post into an **outbox folder** (the same kind of write as its exports today), and
whatever posts reads from there. You schedule in ClipVault and the post goes out; ClipVault never
holds a platform token and never opens a connection to a platform.

The outbox is also how the other suppliers plug in. Culture Engine exports and `social/` batches
land in the same inbox and come out the same outbox, so the calendar covers every page, not only
footage pages.

---

## 3. Decisions to make before building

### D1. Who presses "post"?

| Option | What it means | For | Against |
|---|---|---|---|
| **(a) A person, through Meta Business Suite** | ClipVault fills the outbox; someone uploads the week's posts on a set day. | No rule change. Works today for images, carousels and video. | Manual. About 9 posts a week at three launch pages, and it grows with every page added. |
| **(b) ClipVault posts** | Amend ClipVault's no-upload rule using the six-constraint draft on `codex/integrate-publish-studio` and merge that branch. | The code exists. | Can't post Instagram images or carousels (no public URL). The Mac has to be awake at every slot. Reverses two recorded decisions. |
| **(c) A DGTL publisher reads the outbox** | A small service in dgtl `apps/` holds the tokens, hosts images at a public URL for Instagram, and posts at the slot time. | Posts every format, posts while the Mac sleeps, and can publish ELiXR's blog. ClipVault's rule stays untouched. | A server to run, and platform tokens on that server. Every account owner needs a role on the Meta app (yes for DGTL, and ELiXR would have to be added). |

**Decided 2026-12-13: (a), then (c).**

**Reasoning:** start with **(a)**, using the outbox, for the first 4–6 weeks. That proves the
cadence and supply with nothing new to secure. Build **(c)** once the outbox format has settled.
(b) can't post the formats the pages mostly need. The publisher branch's work isn't wasted: its
platform research, preflight checks (file size, duration and frame-rate limits) and the
`posts`/`post_targets` shape move into the publisher, and ClipVault's schema below reuses that shape.

### D2. Which page list is real?

The brand kit (reels, travel, growth, news, influence, tech, pod, pr, to) or the Season 2 strategy
(Studios hub, Lens, Nights, Build)? Is it both, with Lens/Nights/Build as new handles? Or are those
working names for reels/travel and something else?

**Decided 2026-12-13: both lists are real, and every page is its own handle.** That makes 13 DGTL
pages: reels, travel, growth, news, influence, tech, pod, pr and to from the kit, plus the Studios
hub, Lens, Nights and Build from Season 2. The Season 2 four get kit entries (taking over the
content pack's `corner` and `endcard`) once their handles are known. Still needed: the actual
handles, per platform, for the Season 2 four and for any page that also posts outside Instagram.

**The first schedule's scope.** It also covers **Oction Agency and Oction Labs** (section 10).
Recorded reading of the answer: the first schedule is the three DGTL launch pages
(@dgtlreels, @dgtltravel, @dgtlgrowth) plus Oction Agency and Oction Labs. The other DGTL pages
are set up in the registry but stay parked. Correct this if more DGTL pages should start at once.

### D3. Where does the page registry live?

**Recommendation:**
- **Identity stays in the brand kit.** Handle, descriptor, templates, lockup corner, end-card line
  and grade stay in `pages.json`, because the renderers read them. The content pack's
  `pages.json` folds into it: `corner` and `endcard` become fields there, and the tool reads the
  kit's file.
- **Operating state lives in ClipVault.** Which tenant, which platform accounts, niches, stream
  rules, slot times, cadence and status go in ClipVault's database, edited on a Channels screen.
  These change weekly and cover every tenant, so they don't belong in a DGTL brand file that needs
  a PR to change.
- **One id joins them.** Every page has a stable id `<tenant>.<page>` (`dgtl.reels`,
  `elixr.journal`). ClipVault imports the kit's list by id and never writes it. A page in ClipVault
  with no kit entry is fine for other tenants (their identity is their own kit). For a DGTL page it
  is flagged as "no lockup".
- **Which desk feeds which page is recorded in ClipVault only**, as a `desk` stream that names the
  desk's slug (section 8). That way the Culture Engine needs no change for the first schedule.

### D4. Where does the ELiXR blog live?

The platform has no blog feature, and the platform is in its stabilisation window. The options:
- a static blog under `sites/elixr/`, the client-deliverables surface, deployed at its own domain;
- a hosted CMS (WordPress or Ghost on Hostinger), with the publisher in (c) posting to its API;
- a blog section on the `elixr.dgtlmag.com` tenant page. This is new platform work, against
  current priorities.

**Decided 2026-12-13: `sites/elixr/`, static.** ClipVault plans each article (photos plus text) like
any other post, and the outbox holds a Markdown file plus images. Publishing is a build and deploy,
which the publisher can do later.

### D5. Where does managed storage live?

ClipVault indexes files where they sit, and that stays the default. If you want automatic import
from cards and phones, the copies need a home that stays mounted. That means a named library root
(an always-on drive or NAS) and a named outbox root on the internal disk. Which drive?

---

## 4. The niche model

```
Tenant        DGTL · Oction · ELiXR · DMTV · …   who owns the work and the pages
 └ Page       dgtl.reels · oction.agency · oction.labs · elixr.journal …   one identity, one niche job
    ├ Accounts  instagram @dgtlreels · tiktok @dgtlreels · youtube …   where it posts
    ├ Pillars   cuts · shot-on · bts                        the recurring post types
    ├ Niches    → shared niche library (travel, nightlife, architecture, fine-art …)
    └ Streams   footage rule · Culture Engine desk · social batch   where its posts come from
```

- **A page is the unit people see**, so one niche identity can post to several platforms. Posts
  target accounts. The many-handles problem then becomes rows in a table, not new code: adding a
  page is one Channels-screen entry (plus a kit entry for a DGTL page).
- **Niches are a shared library**, the same move the Culture Engine made with source packs: define
  "travel" once (its prompts, tag rules and exclusions) and any page, for any tenant, can subscribe
  to it.
- **Tenants never mix.** A stream only ever sees its own tenant's assets plus assets explicitly
  granted to that page. DGTL footage shot for ELiXR is ELiXR's, and a DGTL page can use it only
  through a grant.

---

## 5. ClipVault schema additions

New migrations start at **010**. The publisher branch used `007_publishing.sql`, which would collide
with two existing 007 files, so renumber it if any of it is reused. Listed in build order:

| Migration | Tables | Purpose |
|---|---|---|
| 010 tenants & rights | `tenants` (slug, name, kind own/client, timezone, default rights) · `sources.tenant_id` · `asset_rights` (asset, owner tenant, status, credit line, evidence note, cleared by and at, expiry) · `asset_grants` (asset → page) | Every asset gets an owner and a status. The status is `owned`, `cleared`, `credit` or `not-cleared`, the same four as `social-system.md` §9, and it defaults to `not-cleared`. You can set it in bulk per source ("everything in /Volumes/DGTL-Shoots is DGTL, owned"). |
| 011 pages | `pages` (id `<tenant>.<page>`, status, job, kit ref, desk ref, timezone, cadence, mix, slots) · `page_accounts` (platform, handle, link, keychain ref for later) · `page_pillars` | The registry's operating half (D3). |
| 012 niches & streams | `niches` (name, CLIP prompts, tag rules, exclusions) · `page_niches` · `streams` (page, kind footage/desk/batch, rule JSON) · `niche_matches` (asset, niche, score, source ai/rule/manual, status suggested/accepted/rejected) | Niche suggestions stay suggestions until someone accepts them, the same split `005_project_suggestions` already uses. |
| 013 posts | `posts` (tenant, page, pillar, format, caption, slot UTC, status) · `post_assets` (order, in/out, plus a snapshot of path and hash) · `post_targets` (account, status, remote URL, error) · `renders` (format, path, hash, recipe) | `posts` and `post_targets` reuse the publisher branch's shape. A post's status runs idea → planned → approved → rendered → in outbox → posted, or it ends as skipped or failed. |
| 014 action log | `file_actions` (kind copy/render/export, from, to, hash, job, undo note) | The log Milestone 8's safe copy already requires, before any import copies a file. |

---

## 6. File management

| Layer | Where | Written by | Rule |
|---|---|---|---|
| **Originals** | Wherever they are: drives, cards, read-only cloud sources | Nobody | Read-only, indexed in place, as today. Never moved, renamed or deleted. |
| **Managed library** (optional, D5) | `<library>/<tenant>/<YYYY>/<YYYY-MM-DD>_<shoot>/raw/` | The import job | A safe copy: copy, check the hash, log it, then index. The card or source folder is left exactly as it was, and wiping a card stays a person's job. The `raw/ · selects/ · exports/` layout matches the vault the content pack already reads. |
| **Derivatives** | `~/.clipvault/cache/` | The scanner | Unchanged. |
| **Renders** | `<outbox>/<tenant>/<page>/<YYYY-MM-DD>_<post>/` | Render jobs | Can be rebuilt from the recipe, so they are disposable. Kept 30 days after posting, then pruned. Named like the content pack's files: `<tenant>_<page>_<YYYYMMDD>_<post>_<format>_v<n>.<ext>`. |
| **Outbox manifest** | `post.json` beside each render | Render jobs | Holds the caption, slot time and timezone, the target accounts, file hashes, and a snapshot of each asset's rights. It is the only thing a poster reads. |

**Render ahead.** The video drives are often not mounted (the Season 2 notes found only 69 GB of
photos on this Mac). So a post counts as ready only when its render is sitting in the outbox on the
internal disk, at least 72 hours before its slot. The planner warns when a planned post's source
drive is offline.

**Rights on imported graphics.** Culture Engine exports and `social/` batches arrive through the
inbox already finished. Defaulting them to `not-cleared` like raw footage would block every
type-led page, and three of the five first-schedule pages are type-led (growth, Oction Agency,
Oction Labs). So the inbox import sets rights from the export's own manifest:
- the desk's or batch's own design and lifted text becomes `owned` by that page's tenant;
- a licensed stock photo on the graphic (Openverse CC BY) becomes `credit`, and its attribution
  line is carried into the caption;
- CC0 or public-domain photos (Openverse) and Unsplash photos become `cleared`, with the licence
  recorded as evidence;
- anything with no licence in the manifest becomes `not-cleared`.

---

## 7. Database handling rules

1. **Each app owns its database.** ClipVault owns `index.sqlite` and the Culture Engine owns its
   PGlite folder. Nothing opens another app's database. They connect through an API, an MCP server
   or a folder contract (inbox and outbox), the precedent the Culture Engine MCP set.
2. **Originals are read-only, and every file operation is logged.** No copy, render or export
   happens without a `file_actions` row.
3. **Migrations go forward only, from 010, with unique prefixes.** A backup is taken to
   `~/.clipvault/backups/` before each migration and the last five are kept. The existing test
   that rejects a new prefix collision stays.
4. **Suggestions never turn into facts silently.** An AI niche match or a planner proposal can fill
   a draft calendar, but it never approves anything.
5. **Rights are enforced in the database, not the screen.** A trigger refuses to approve a post
   that has any asset not `owned`, `cleared` or `credit`. A `credit` asset needs its credit line in
   the caption. The API checks the same thing.
6. **Tenant isolation is tested.** Every page, post and render row carries a tenant. A test seeds
   two tenants and asserts that no stream, search or planner pass crosses between them.
7. **Times are stored in UTC.** Each page has an IANA timezone, and slots are computed in that zone.
   A test covers a daylight-saving changeover.
8. **Secrets go in the Keychain only.** The database holds a `keychain_ref`, which is ClipVault's
   rule already.
9. **Post history is never hard-deleted.** Posts are archived. If a rescan drops an asset, its
   posts keep the path and hash snapshot, so the record still says what went out.
10. **Everything is idempotent.** Imports are keyed by content hash. Running an import, a niche
    pass or a planner fill twice changes nothing the second time.
11. **One writer at a time.** Background work runs as `scan_jobs` rows (WAL mode, cancellable),
    the pattern every ClipVault job already follows.

---

## 8. Streams: tailoring content to each niche page

Each page draws from one or more streams:

| Stream kind | Source | Example |
|---|---|---|
| **Footage** | A saved ClipVault rule: tenant and grants, rights, media type and orientation, tags (any/all/none), CLIP text prompts, minimum rating, source or project, recency, cooldown | `dgtl.reels`: vertical video, owned or cleared, tags `performer`/`venue`/`crowd`, prompts "DJ on stage, crowd lights", 60-day cooldown. `dgtl.travel`: photos, `golden_hour`/`aerial`/`architecture`/`nature`, plus place names (below). |
| **Desk** | A Culture Engine desk, named by slug in the stream rule | `oction.agency` from the `oction-agency` desk, or `dgtl.news` from a desk with news source packs. Approved graphics export → inbox → ready posts. |
| **Batch** | A `social/batch-NN` manifest | `dgtl.growth`, which is type-led: playbooks and numbers, with facts from `brand-facts.md`. |

**Making niches precise with 39 tags:**
- Each niche carries its own **CLIP prompt set**. Zero-shot tagging already runs on keyframes, so
  this is a new list of words, not a new model.
- **Places for travel.** Read GPS from the ExifTool JSON already stored, and turn it into a place
  name with an offline gazetteer. That keeps the no-upload rule, so no geocoding API.
- **A person's accept or reject** on a niche match is saved, and it raises or lowers the rule's
  confidence for next time.

**No repeats across pages.** The same asset doesn't go on two pages of the same tenant within 30
days. Near-duplicates are caught by the keyframe perceptual hashes ClipVault already computes.

---

## 9. Planner and calendar

- **Slots.** Each page has a cadence (3 feed posts a week to start, from `pages.json`), slot times
  in its own timezone, a format mix (reels 0.7 / carousels 0.3 on reels) and a pillar rotation.
- **Weekly fill, automatic.** It proposes a post for every empty slot from that page's streams,
  respecting mix, pillar rotation, rights and cooldowns. It reports shortfalls, for example
  "dgtl.growth: 1 of 3 for week 51".
- **Review, by a person.** Approve, swap an asset, edit the caption. This is the same gate the
  Culture Engine already has.
- **Render, automatic after approval.** Studio does cutting and burned captions (its `dgtl` caption
  preset is still unbuilt). The content pack does packaging, and ClipVault drives it with the vault
  CSV it already reads, so the two repos share no code.
- **Out.** The outbox, a calendar screen in ClipVault, and an `.ics` feed so the plan shows up in
  your calendar. Under D1(a) the outbox holds everything a person needs to schedule in Meta
  Business Suite.
- **Results, later.** First a manual "posted" tick with the live URL. Then real numbers, from the
  publisher or entered by hand, feed the four-week mix review that `pages.json` asks for.

---

## 10. Tenants: DGTL, Oction and ELiXR to start

**DGTL:** all 13 pages from D2 are in the registry, and the three launch pages are scheduled first.
The network hub, `dgtl.group` (@dgtlgroup in `pages.json`), goes in the registry too. The
DGTL Group desk is the most complete producer there is, and it signs off as `dgtlgroup.io`, but
every page it would naturally feed (news, tech) is parked. Open: is @dgtlgroup in the first
schedule, and does the DGTL Group desk feed it or @dgtlgrowth? Its B2B sign-off lines fit growth's
audience.
Default rights by source: DGTL's own shoot folders are `owned`, and everything else is
`not-cleared` until someone checks it.

**Oction:** one tenant, `oction`, with two pages: `oction.agency` and `oction.labs`. Labs is the
product studio inside the Agency, so the work belongs to one owner, but they are two brands.
- Identity: each page uses its own Oction kit, not DGTL's. Agency is the Signal kit and Labs is
  coral on ink. Which Labs palette is current is already an open question in Known Issues, and it
  needs an answer before Labs graphics go out.
- Streams: both are already Culture Engine desks, `oction-agency` and `oction-labs`, with their own
  lanes and series (Agency: The Read, Deal Sheet, Rollout Notes, Platform Notes, From Toronto. Labs:
  The Brief, Search Shift, Lab Notes, Build Log, Local Growth). So they start type-led, from desk
  exports, like `dgtl.growth`. Footage streams follow once Oction's own shoots are tagged
  `oction` in ClipVault.
- Handles: the desks print the domains (`octionagency.com`, `octionlabs.com`), not social handles.
  The actual handles per platform are still needed.

**ELiXR:** tenant `elixr` (its platform tenant is ELiXR Gallery, original artwork for professional
spaces).
- Pages: `elixr.journal` (the blog, D4) and an Instagram page if ELiXR has one (handle needed).
- Niches: finished works, works in their room, commissions in progress, studio process.
- Rights: artwork photos belong to ELiXR. Anything DGTL shot for ELiXR is ELiXR's, and DGTL pages
  can use it only with a written clearance (`cleared` or `credit`).
- Supply: 250 assets carry the `artwork` tag today. ELiXR's own photo library is probably the main
  source, imported into ELiXR's inbox.

---

## 11. Build phases

| Phase | Repo | Delivers | Done when |
|---|---|---|---|
| **0. Decide** | dgtl | D1, D2, D4 and the scope are answered (2026-12-13). Still to do: D3 and D5, the handles, kit entries for the Season 2 four, and the content pack's `pages.json` folded into the kit's | Every page in the first schedule has a handle, recorded in the registry |
| **1. Foundation** | ClipVault | Migrations 010–011, bulk rights by source, Channels screen, import of the kit's pages, a `captured_at` cleanup | Every source has a tenant (DGTL, Oction, ELiXR), every asset has a rights status, and the five first-schedule pages appear with their accounts. Tests: tenant isolation, the rights trigger, migration backup |
| **2. Streams** | ClipVault | Migration 012, the niche library, stream rules, CLIP prompt sets, GPS places, a supply view per page | The footage pages (reels, travel) each show their supply of cleared assets against 12 weeks × 3 posts (36), or name the shortfall |
| **3. Import automation** | ClipVault | An inbox per tenant, safe-copy ingest with `file_actions`, then scan → AI index → niche suggestions chained automatically, and Culture Engine and `social/` imports | A card dropped in the inbox ends up indexed and suggested to the right pages with no clicks, and the card is unchanged. A desk export or `social/` batch arrives as ready posts with rights set from its manifest, so growth and both Oction pages show supply too |
| **4. Planner** | ClipVault (+ content pack) | Migration 013–014, weekly fill, review, render ahead, outbox with `post.json` v1, calendar and `.ics` | A full week for the launch pages sits in the outbox 72 h ahead, and every file is traceable to its asset and its rights |
| **5. Posting** | dgtl `apps/` (if D1 = c) | The publisher reads the outbox, using the publisher branch's research (re-checked) and preflight checks | Posts go out at their slot with the Mac asleep, and ClipVault gets the live URL back |
| **6. Results** | ClipVault (+ publisher) | Per-post results feeding the mix review | Week-4 review runs on real numbers |

Phases 1–4 need no rule change in any repo. Phase 5 adds a new app; it does not change ClipVault.

**What can start now.** Migration 010 (tenants, rights by source, and the `captured_at` cleanup)
depends on none of the open answers, so it can start in the ClipVault repo today. Migration 011
(pages and accounts) waits on D3 and the handles.

---

## 12. What this keeps and what it changes

**Kept:** ClipVault's originals-are-read-only rule, its no-upload rule (under D1 a or c), its local
LLM policy, the Culture Engine's "nothing publishes itself" rule, the rights gate, one brand
identity per DGTL page, and tenants as config.

**Changed:**
- ClipVault's scope grows from "find and cut" to "find, cut, plan and schedule" (decided
  2026-12-13, D1). That refines the 2026-12-11 decision ("ClipVault stays find-and-cut only"):
  planning moves in, posting still doesn't.
- `tools/content-pack/pages.json` folds into the kit's registry (once D3 is decided).
- ClipVault's own `brain/` gets a roadmap note and decision entries when Phase 1 starts. Nothing in
  the ClipVault repo has been changed by this plan.
