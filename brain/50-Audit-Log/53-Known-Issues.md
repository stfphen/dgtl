---
title: 53 · Known Issues, Risks & Tech Debt
type: log
tags: [audit, security]
status: living
updated: 2026-12-28
source: docs/SECURITY_REVIEW.md, docs/audits/2026-07-02-codebase-audit.md, status docs
---

# Known Issues, Risks & Tech Debt

Open problems. Full security analysis in [[61-Security-Review]]. **Update status here as items are fixed.**
Latest sweep: `docs/audits/2026-07-02-codebase-audit.md` (branch `audit/2026-07-02`).

## Influence Journal indexing (2026-12-21)

- 🟡 **OPEN — the VPS disk is 92% full** (38 GB, 2.9 GB free on 2026-12-27, after clearing 1.2 GB of old Journal build copies and adding episode 5's film). Every Journal deploy left about 150 MB in Docker's build cache; `deploy/journal/deploy.sh` now clears those copies itself. The rest is images in use, databases and Oction's build cache, most of it shared with running apps. A full disk would stop deploys and could stop the sites on it. Check `df -h /opt` before adding another film.
- 🟡 **OPEN — the six Artist Sites cannot be found by search engines.** Checked 2026-12-27: all six are on Oction preview addresses (`pitch.oction.dev`, `kit.oction.dev`) whose `robots.txt` disallows every crawler, and Grayski's, Freem's, Paper Skies' and Dom Vallie's pages also say `noindex`. Swavy's canonical is `swavy.cloud`, a parked page. Four arrive with under 125 words before their code runs. `dgtlmedia.io/discs.html` is `noindex` too. The website article and the podcast episode *Who gets found?* say so; both need a new line when a site moves.
- 🟡 **OPEN — picture permission not recorded.** The six artist articles use pictures from the artists' sites, and Shane Shaw's pages use DMTV's team photo. Nobody has confirmed the artists or DMTV agreed to them on `dgtlinfluence.com`. Settle before merging.
- 🟡 **OPEN — the feed's cache rule in `deploy/journal/nginx.conf` was not run locally** (no Docker or nginx on the Mac). The release gate tests it.
- 🟡 **OPEN — `journal/packs/dom-vallie/` has two mistakes.** It calls *See You When I See You…* an "EP · 2025" (it came out July 26, 2024, with ten songs) and mentions a "Recording Academy of Canada", which is not the name of the body behind the JUNOs (CARAS). Found 2026-12-27.
- 🟡 **OPEN — five live Journal pages show a placeholder caption.** "Drop the real frame here" is on the Sorisa hub, its three cases (`the-rise`, `lees-palace-dom-corleo`, `rolling-loud`) and `journal/cases/a-day-with-swae-lee.html`, over an empty hero. They need DGTL's own photos. Found 2026-12-24.
- 🟡 **OPEN — the ten articles of 2026-12-21 have not been read by the owner.** The TikTok claims that had been checked once only (TikTok One project fields, Spark Ads durations and revocation, the disclosure setting, view and reach definitions) were read again on TikTok's own pages on 2026-12-24 and hold; the pages moved to `ads.tiktok.com/resources/help/article/…` and answer a normal browser, not an automated fetch. Facts that go stale (FACTOR's 14 January 2027 cutoff, City of Toronto fees, platform definitions) now carry a `review` date in `article.json`, and `tools/build-journal.py` prints a reminder once one passes. Nothing sends that reminder on its own: it appears when the builder runs.

- **RESOLVED 2026-12-21 (#92) — 18 journal pages told search engines their real copy was a dead URL.** The path-map rewrite described here is done: every live page names its own `dgtlinfluence.com` URL and `tools/build-journal.py` lists 23 pages in `sitemap.xml` (Casper and The Burns Twins are unpublished and left out). As found: Every pack hub, feature and case page except Casper's carries `rel="canonical"`, `og:url`, `og:image` and JSON-LD on `https://pitch.dgtlmedia.io/journal/…`, which returned 404 on 2026-12-21. The 2026-08-01 decision deferred the rewrite "until the domain serves"; it has served since 2026-08-01. Until it is done `tools/build-journal.py` leaves these pages out of `sitemap.xml` and says how many. The rewrite needs a path map, not a host swap: the old scheme is `/journal/creators/<slug>/` and `/journal/assets/media/<slug>/…`, the live one is `/packs/<slug>/` and `/packs/<slug>/media/…`. The home page's JSON-LD still lists the old URLs too.
- **RESOLVED 2026-12-21 — the live site was behind `main`.** `deploy-journal.yml` has its key and secrets, and a merge that touches `journal/` deploys.
- 🟡 **`dgtlinfluence.com` expires 2027-01-17 with auto-renew off** ([[65-Domain-Fleet]]). Turn it on before publishing articles there.

## Culture Engine (2026-12-11) — now `apps/culture-engine/`, a local Mac app

Since 2026-12-12 the Culture Engine lives in `stfphen/culture-engine`, and `apps/culture-engine/` is a
mirror of it (see the Decision Log). File new Culture Engine issues there.

- 🟡 **No CI checks the vendored tokens against dgtl's canonical files.** dgtl's release gate never ran
  the Culture Engine's tests: `affected-apps` covers worklog, creator-intake, worklog-mcp and dgtl-os
  only. The new repo's CI runs `npm test`, but its two token-drift tests skip there because there is
  no dgtl checkout. Until one of the two gates runs them, run `cd apps/culture-engine && npm test`
  after every sync (139, nothing skipped) and `DGTL_REPO=~/dgtl npm test` upstream when touching
  `lib/vendor/` or `ui/dgtl-tokens.css`.
- 🟡 **Databases that ran platform migration `017_culture_engine.sql` keep orphaned `culture_*`
  tables** (sources, items, analyses, packages, assets, runs). The migration file is gone from
  `platform/migrations`, so nothing creates or reads them any more; no drop migration was written.
  Their rows are **not** migrated into the app. If PR #51 was deployed, decide whether to export
  anything from them, then drop them. Stored tenant rows the old Settings switch wrote may carry an
  inert `culture` key.
- **The app runs its folder's code in place.** `native/build-app.sh` writes the folder and the
  `node` path into the app bundle, so rebuild (`npm run build:app`) after moving the checkout or
  removing that Node version. A copy built in a worktree points at the worktree.
- **Hand-kept copies.** `lib/vendor/` (SSRF guard, zip, brand kit, brand assets) and `ui/core.css` /
  `ui/dgtl-tokens.css` are copies of platform files. Tests pin the token values to
  `engine/dgtl-brand-kit/assets/dgtl-tokens.css` and `platform/app/dgtl-tokens.css`; nothing pins
  the rest, so a fix in one copy must be made in the other by hand.
- **Scheduled pulls only run while the app is open** (`CULTURE_AUTO_PULL_HOURS`, default off).
- **Heuristic packages can carry sponsor copy from newsletter items.** Seen on a live pull
  (2026-12-11): a BetaKit newsletter item's body includes an advertiser block, and without a model
  its lines became a stat card and brief points. Housekeeping lines (sign-up prompts, "watch the video
  below") are filtered; sponsor prose reads like the story and is not. Review newsletter-sourced
  packages, or run with an API key so the summary step separates them. The same goes for text a
  feed runs into a sentence with no punctuation: a newsletter section label ("Creator commotion
  Ninja is ending…") or a photo caption ("Grace Chen, UWaterloo student “What they’re…"), and a
  game or product name that reads as a count ("one of the top 2K streamers" became a "2K" stat).
- **A one-sentence source gets no carousel.** Since the template audit, a carousel needs two beats
  from the source; a one-line item (often a pasted link's og:description) packages as a post and a
  quote card only, rather than a carousel padded with stock slides.
- **Yang desk (added 2026-12-11), open items.**
  - **Fonts.** Anton (display) and Archivo (body) are not vendored, so headlines and body render in Manrope, set heavy, upright and uppercase, with the slant drawn in. Put the OFL files in `~/.culture-engine/fonts` and press Refresh fonts, or vendor them into `assets/fonts/anton/` and `assets/fonts/archivo/`. JetBrains Mono is vendored in Regular only, so the data text draws Regular, not the kit's Bold.
  - **Heuristic copy.** Without an API key, cards lift source headlines word for word. For example, FXStreet's "Price Forecast: Sellers retain the upper hand" reads like a trade call, which the blueprint bans; reword or reject these in review. Paraphrase cards run long and get ellipsized. Hypebeast's feed text starts with a stray "Summary". AI mode, with the desk rules in the prompts, is the fix.
  - **Gaps in the risk words.** They miss obituaries that do not say "dies", such as Nice Kicks' "Chi McBride Was One of Us".
  - **FXStreet dominates Market Take.** It publishes far more than the other Desk feeds.
  - **Placeholder hashtags.** The base hashtag `#daytrader` stands in until Yang's real tags are set.
  - **Paused sources.** CoinDesk (429), SLAM (403), HoopsHype (402), GQ Style (404) and the social tracker are paused. Yahoo Finance (404) and Inquirer (403) were left out.
  - **Proposed franchises.** The Desk, The Court and Fit and Road are proposals until Yang's team confirms the stream names.
- **Some starter feeds are dead (checked 2026-12-11).** In the source library: BlogTO (no public RSS),
  Toronto Life (403), CBC Toronto (timed out twice) and r/marketing (Reddit answers unauthenticated RSS
  with 429) ship paused. DMTV: HipHopDX (410), Complex Music (404), Exclaim! (404), BlogTO and four
  subreddits ship paused. The FADER works again at `thefader.com/feed`. Columbia, 300 and Quality
  Control were left out (no recent uploads). Fix the URLs (or add the Reddit API) before relying on them.
- **Henley & Partners concept desk: open refinements (2026-12-11 samples).**
  - Heuristic copy only (no API key): headlines are the source's own titles, the italic accent lands
    on whatever the last word is ("NBA Seattle *Bid*"). Captions no longer close in DGTL's voice:
    since the template audit the closing lines are per desk (`ctaLines`, `captionClosers`), and a
    desk that sets none gets brand-free ones. Henley's own lines are not written yet.
  - Lane scoring is loose on the talent feeds: Tubefilter's TikTok holiday-shopping story and a Julius
    Baer appointment reached "draft". IMI Daily's `/sponsored-feature/` posts (often other migration
    firms') pass the gate: the URL is not part of the scored text.
  - Every post routes to the dark Statement layout. The paper Brief layout only appears for the
    Advisory Note franchise, which no pulled item routed to.
  - Feed (1080×1350), story and reel only. Story and reel (1080×1920, drawn inside the brand kit's
    safe zones) arrived with stfphen/culture-engine#15 on 2026-12-15. The concept's LinkedIn
    (1200×628), square and landscape formats still need sizes the engine does not have.
  - The wordmark is typeset; the official logo has to come from Henley & Partners' own files.
  - No photo layouts in `atlas_editorial` (`PHOTO_TEMPLATES` is empty), so **Add photo** is not offered on Henley graphics. Deliberate for now: the concept uses the globe in place of photography.
  - Platform tenant (`henley-partners`): the display stack names EB Garamond but the platform does not load it, so the page sets in Georgia. Loading it means vendoring its woff2 files under `platform/assets/fonts/` and adding a `next/font/local` family in `platform/lib/fonts.js` (the self-hosted setup from #70, P-11), shared by every tenant.
  - The authority template's form asks for a "Business name" (required) and its success line promises a reply "within one business day" in the brand's voice. Both are template-wide; a private-client concept would want neither.
  - A seeded draft is public at `/t/henley-partners`: `/t/[slug]` does not check status. Never seed it into production.
- **DMTV's brand is a copy of its site's, and does not follow it.** The Culture Engine's DMTV
  profile, mark and fonts were taken from `stfphen/dmtv-site` at `ff5af00` on 2026-12-11 (the
  original engine's gold and Helvetica/Poppins were never DMTV's). If the site's palette, type or mark
  changes, re-read it and update `apps/culture-engine/profiles/dmtv.js`; nothing checks the two agree.
- **DGTL Group's social handle conflicts between sources.** The platform tenant footer links
  `instagram.com/dgtlgroup.io`, the brand kit records `instagram.com/dgtlgroup`. Graphics print the
  domain `dgtlgroup.io` until the team confirms the handle (`apps/culture-engine/profiles/dgtl-group.js`).
- **Stock photos (added 2026-12-11).** Openverse does not verify licenses: the rights note says to
  check the source page. Its thumbnailer fails for Wikimedia photos ("Thumbnail unavailable from
  provider"), so the server falls back to Wikimedia's 330px rendition. A full page still trips
  Wikimedia's rate limit for a few tiles, which show "No preview" but can still be picked.
  Anonymous Openverse allows 20 results a page and 12 pages (more returns a 401). **Unsplash is
  untested against the live API** (no key on this Mac): demo keys allow 50 requests an hour, and
  production approval depends on following its guidelines. Photos go on posts and carousel covers
  only; quote cards stay typographic. resvg skips any image it cannot decode without an error, so
  `fetchPhoto` test-draws each photo and refuses it if nothing draws (JPEG fill bytes are stripped
  first: that was the one real failure seen).
- **Auto photo ranks on words and sizes, not pixels (added 2026-12-11).** It cannot see a photo: it scores the
  title, tags, size and source Openverse or Unsplash return. Brand and team names often have no openly licensed
  coverage ("Toronto Raptors" on Openverse is birds of prey in Toronto), so the ladder falls back to the category
  and the pick can be generic. Openverse's Flickr files are 1024px and soft on a full-bleed 1080x1350 graphic;
  sharp ones mostly come from StockSnap and rawpixel. A card's **Try another** steps through the next best.
  The Unsplash path is covered by tests only, as for the manual picker.
- 🟡 **Which Oction Labs palette is current is unconfirmed.** The Labs desk uses coral `#FF4B26` on ink,
  from `ds/oction-labs/tokens/colors.css`, but the 22 Nov YOUTH DAY page draws Labs in Signal `#02CCB6`.
  Confirm with the owner; the colours are seven lines in `apps/culture-engine/profiles/oction-labs.js`.
- **Only Regular cuts of Inter and JetBrains Mono are vendored**, so the Oction desks' 500 weights draw
  as 400 (the importer warns about it). Add `Inter-Medium.ttf` (OFL) to `assets/fonts/inter/` to fix.
- **Removing an imported desk keeps its data**, and importing a desk with the same name brings its old
  sources, stories and graphics back. There is no purge yet.
- **Dates on graphics are UTC** (`shortDate` in `lib/templates/common.js`): a story published in the
  evening in Toronto shows the next day's date.
- **The MCP server needs a running app built from 0.2.0 or later**, which writes `~/.culture-engine/mcp.json`.
  If the app crashes, the file stays behind and the MCP reports that the app has quit.
- **Not ported from the original engine:** YouTube Data API search, a media library (automatic image selection
  now exists as Auto photo, licensed stock only),
  event-listing adapters, and the social trackers (they stay reference-only sources). The pipeline
  steps use an Anthropic API key or the heuristic; only the Chat tab runs on a Claude subscription
  (Agent SDK, added 2026-12-11). Since stfphen/culture-engine#2 (owner's decision, 2026-12-12) the
  chat has WebSearch plus seven of the open desk's tools (`lib/chatTools.js`), so it can make graphics
  and send them to Review, never past it.
- **Stop during a chat import still lands graphics in Review, but the Review count is stale.** The
  import is already a request to the app's own API, so it finishes after Stop and its graphics wait
  in Review. The page refreshes the count only on a turn's `done` event, which a stopped turn never
  sends, so the count catches up only on the next desk load. A deskChanged refresh after a stopped
  turn that used a write tool would fix it upstream.
- **The Chat tab only works where `claude` is signed in to a Claude plan** (or a `claude setup-token`
  token sits in `~/.culture-engine/oauth-token.txt`). An expired login shows as "not signed in" until
  `claude` → /login is run again. Its sessions accumulate in `~/.claude/projects` under the
  `~/.culture-engine/chat` folder; deleting a chat in the app does not delete its Claude Code session.
- ✅ **Fixed in 0.2.0 (#57): the cookie is now `ce_session_<port>`.** Was: **two Culture Engine copies on one host share a session cookie in a browser.** Cookies ignore the
  port, so a dev copy (`npm run dev`, 8792) and another copy opened in the same browser overwrite
  each other's `ce_session` and the other answers 401 "The app restarted". Found 2026-12-11 with
  several worktrees' dev copies in one browser pane. The Mac app's WKWebView has its own cookie store,
  so the app itself is unaffected. A port-specific cookie name would fix it.
- ✅ **RESOLVED (2026-12-11): the hosted platform no longer runs tenant-facing AI on the owner's Claude
  subscription.** `platform/lib/ai/claudeBackend.js` used `CLAUDE_CODE_OAUTH_TOKEN` first (decision
  2026-06) and `platform/docker-compose.yml` passed it to production, against Anthropic's rule that
  third-party products may not offer claude.ai login or its usage limits without approval. The
  Messages API on `ANTHROPIC_API_KEY` is now the only path, locally and hosted:
  `@anthropic-ai/claude-agent-sdk` is out of `platform/`, compose and the VPS env template no longer
  carry the token, the client pins `authToken: null`, and `tests/ai-backend-api-key-only.test.js`
  holds it there. This closes the 🟡 item PR #56 logged for it. [[2B-AI-Backend]]
- 🟡 **Production AI is off until the VPS gets an API key (ops, owner).** The VPS `.env` was given a
  `CLAUDE_CODE_OAUTH_TOKEN` on 2026-07-02 and, as far as the notes say, no `ANTHROPIC_API_KEY`. Once
  the fix above is deployed, Tenant Builder, Deep Research, Fill Missing, account research and call
  summaries return "not configured" there. Set `ANTHROPIC_API_KEY` *before* deploying the fix, then
  delete the token line, recreate the container, and revoke the token.
- **Fixed 2026-12-12 (self-hosted with `next/font/local`, see P-11).** ~~**`next/font` fetches Google Fonts at build time and flakes.**~~ The first `npm run build` on
  2026-12-11 failed in `app/layout.jsx` (loader crashed on a null match) and the retry passed; the
  dev server logged the same fallback. When the engine left the platform the same day, the build
  failed twice the same way and passed after `rm -rf .next`; a direct fetch of every font request
  returned clean URLs, so the cause is intermittent. Same root cause as the 2026-10-02 CI failure:
  self-host the fonts. (The vendored Manrope TTFs moved to `apps/culture-engine/assets/fonts/manrope` with the
  engine; copy them back if the platform self-hosts.)

## Repository/platform integration audit (2026-08-13)

- 🟡 **Release gate red on `main` since 2026-08-26; fix in PR #44 (2026-10-01).** Two causes: PR #42
  renamed the Core/admin titles to the `DGTL --` standard without updating `tests/app-identity.test.js`;
  and new production advisories since the 08-14 overrides (critical Next RCE via AVIF image
  optimization, axios, fast-uri, hono, ip-address, qs, sharp/libheif). #44 patches Next 15.5.27 and the
  sharp override 0.35.5 (audit 0), aligns the test with `docs/WEB-APP-BRANDING.md`, and isolates the
  test's JSON store. A stale local `data/app-store.json` tenant claiming `dgtlmag.com` had failed it on
  dev machines only. **Fixed 2026-12-12:** branch protection on `main` now requires `Required DGTL Core checkpoint`.
- **Stage 3 is local/test only.** The bounded worker protocol, isolated `pitch.pages` worker library,
  immutable Artifact registry, and preview deployment are implemented, but no continuously operated
  staging worker or production deploy adapter is enabled. Before production: use a fresh snapshot,
  validate deferred team constraints, operate the worker with scoped secrets in staging, and wrap the
  real portal with checksum/hostname verification and unknown-outcome recovery. Audit/report
  generation remains `installed_unavailable` until its skills live under versioned `engine/` sources.
  [[2E-Artifact-Automation]]

- ✅ **Core 009–011 rehearsed on a production-shaped copy (08-14).** The sealed 2026-07-21 dump
  restored into isolated PostgreSQL 16; backfills reconciled, repeat execution was stable, all
  deferred team constraints validated, and there were zero orphans/cross-team rows. Remaining risk:
  that dump is not current. A fresh backup/restore and isolated staging run are mandatory before
  production. `docs/operations/dgtl-core-release-checkpoint.md` · [[13-Data-Model]]
- **Legacy and canonical outreach engines still coexist.** Canonical imports/campaigns/messages do
  not blindly dual-write, while legacy lead/outreach features retain their existing tables. The first
  post-release migration should move `outreach_campaigns`/`outreach_queue` onto canonical IDs; two
  independent delivery concepts are the largest duplication risk.
- ✅ **Composite team-aware relationships added in migration 011.** All Core routes derive team from
  the authenticated session and direct-ID attacks are covered. PostgreSQL RLS remains future
  defense-in-depth and should be designed platform-wide before generalized agent writes.

- ✅ **Platform migration build verified 2026-08-13.** Final `npm run build` on merged local `main`
  with Next 15.5.23 compiled, type-checked, generated 49/49 static pages, collected traces, and exited
  0. Earlier attempts failed fetching Geist Mono, so the root layout's seven Google font families
  remain a reproducibility risk. Self-host/pin or reduce them and make the build required CI.
- ✅ **Three high production dependency advisories resolved 2026-08-14.** Narrow lockfile overrides
  use patched PostCSS 8.5.26 and Sharp 0.35.3 without a breaking Next 16 upgrade. `npm audit
  --omit=dev` reports zero vulnerabilities; platform tests pass 407/407 and production build passes.
- ✅ **Primary platform test gate repaired 2026-08-13.** Five enrichment fixtures mocked `fetch` but
  not the SSRF guard's preceding DNS lookup. The lookup is now injectable through the enrichment
  path, tests use a fixed public address, production continues to resolve and validate real DNS, and
  the complete suite passes 356/356.
- **Worklog v2 passes 375/375 tests but is not production-migration verified.** The CI-discovered
  WAL initialization race now has bounded `SQLITE_BUSY` retry (three consecutive 375/375 stress
  runs). Back up the live database, dry-run schema migration and restore against a production-shaped copy, then extend
  `apps/worklog-mcp` for the new client, shift, reconciliation, and digest endpoints before deploy.
- **Five root-absolute pitch links remain**, all in `pitches/hotels/index.html`, pointing to a
  nonexistent `/full/` target. Fourteen other invalid teaser links were repaired. Choose the actual
  full pitch or remove the calls to action. Three ESCOTT media files remain declared pending.
- **Twelve pre-existing open GitHub PRs had no CI statuses.** PRs 19 and 20 are superseded; PR 23 is an
  unmergeable mixed-scope branch; PRs 13–18 and 21–22 are unverified domain placeholders; PR 24 is
  the isolated DGTL Neon review branch. See the 2026-08-13 audit before merging or closing them.
- **Polish Stone tenant content is not publish-ready.** The three formerly untracked modules contain
  no credentials; `nowakStoneworks.js` and `dziuraStoneTile.js` are compatibility re-exports. The
  actual config contains `(437) 555-0140` plus pricing, portfolio, partner-logo, and testimonial claims
  with no recorded provenance. Replace/verify every one with the owner before enabling the tenant.

## 🔴 Security — Critical
| ID | Issue | Location | Fix |
|---|---|---|---|
| **C1** | Live API keys were in plaintext `.env`, exposed in session logs (Resend/Google/Hunter/Apollo). Confirmed **never git-committed** (07-02 audit). | `.env` | Rotate all four (ops). [[44-Secrets-And-Rotation]] |
| ✅ **C2 — RESOLVED (07-02)** | **SSRF** in enrichment fetcher. Fixed: `lib/enrichment/ssrfGuard.js` (scheme allowlist + private/reserved/metadata IP block + per-redirect-hop revalidation via `safeFetch`), wired into `website.js`. Tests: `tests/ssrf-guard.test.js`. | `lib/enrichment/website.js` | — [[24-Enrichment]] |

## 🟠 Security — High
| ID | Issue | Location | Fix |
|---|---|---|---|
| ✅ **H1 — PARTIALLY RESOLVED (07-02)** | Login now rate-limited (`lib/rateLimit.js`, 10/min/IP) + bcrypt-timing equalizer. Still no global middleware for the other public POSTs. | `POST /api/admin/login` done; `/api/leads`, `/api/checkout`, `/api/funding/survey` still unthrottled | Extend limiter to remaining public POSTs. |
| ✅ **H2 — RESOLVED (07-02)** | Enrich IDOR + a broader cross-team lead read/write class. Fixed: `getLeadById`/`updateLeadResearch` take `{teamId}` and filter both backends; enrich/enrich-batch/research/fill-missing/research-from-query/funding-review pass session team; enrich routes now `requireRole`. Also fixed cross-team `updateUserStatus` lockout. Tests: `tests/tenant-isolation.test.js`, `tests/users.test.js`. | `app/api/admin/leads/*`, `lib/store.js`, `lib/users.js` | — [[21-Admin-Shell]] |
| **H3** | Weak prod DB password `content_funnel`. | VPS `.env` | Strong generated password (ops). [[44-Secrets-And-Rotation]] |
| ✅ **H4 — RESOLVED (07-04)** | **Unsubscribe amplification.** Fixed: `/api/unsubscribe` requires an HMAC-signed token (`lib/outreach/unsubscribe.js`, {email,tenantId,teamId}) and writes a **team/tenant-scoped** suppression — no more `tenant_id=NULL` row that suppressed an address for every team. Added an RFC-8058 one-click POST + `List-Unsubscribe` headers on sends. Test: `tests/outreach-send.test.js` (H4 regression). | `app/api/unsubscribe/route.js` | — (Superseded M3.) |

## 🟡 Security — Medium / Low
| ID | Issue | Location |
|---|---|---|
| ✅ **M1/M2 — RESOLVED (07-02)** | `sanitizePublicLeadInput()` whitelists public fields on `POST /api/leads` **and** `/api/checkout` (checkout had the same uncatalogued hole); teamId/status/score/assignee no longer client-forgeable. `funding/survey` was already safe. Test: `tests/public-lead-input.test.js`. |
| **M3** | Folded into **H4** above (unsubscribe). |
| ✅ **L1 — RESOLVED (07-02)** | `permissionDeniedResponse` now returns 401 JSON to fetch/XHR callers; navigations still redirect. Test: `tests/permissions-response.test.js`. |
| **L2** | `SESSION_SECRET` referenced in docs/`.env.example` but never read in code. |
| **L3** | Historic `.env.example` shipped `ADMIN_PASSWORD=change-this-password` placeholder. |
| **L4 (NEW)** | `telephony/transcription` webhook accepts unsigned requests (proceeds when `X-Twilio-Signature` absent); the other four telephony callbacks hard-require a valid signature. Low impact (limited to our own account's transcripts). | `app/api/telephony/transcription/route.js` |
| **L5 (NEW)** | Portfolio embed `<iframe src>` has no scheme allowlist (admin-controlled data, so low risk). | `components/FunnelPage.jsx` |
| ✅ **L6 — RESOLVED (08-14)** | The July snapshot and 08-13 three-high snapshot are obsolete. Locked overrides now resolve PostCSS 8.5.26 and Sharp 0.35.3; audit is zero and Next 15 tests/build pass. | `platform/package.json`, lockfile |

## 🐛 Functional / correctness (NEW — 07-02 audit)
- ✅ **RESOLVED: pipeline status not validated on update.** `updateLeadStatus` now rejects statuses outside `pipelineStatuses` (Postgres stored junk verbatim; file store silently reset the lead to `new`). Test: `tests/lead-status-validation.test.js`.
- ✅ **RESOLVED: buying-committee promotion collapsed to one lead per account.** All committee members shared domain+business+website, so `shouldSkipReliableDuplicate` merged them; the response over-reported `promotedLeads`. Fixed: email now distinguishes people in dedupe; promotion counts only non-duplicates. Test: `tests/committee-dedupe.test.js`.
- **OPEN — pg-vs-file-store dedupe parity (HIGH):** the Postgres `createLead` branch inserts unconditionally — `shouldSkipReliableDuplicate` runs **only** in file-store mode. In production (DATABASE_URL set) re-imports create duplicate leads and never return the `skippedDuplicate` flag callers rely on. No DB unique constraint either. Fix: replicate the dedupe in the pg branch (or a partial unique index + `on conflict do nothing`). `lib/store.js` `createLead`.
- **OPEN — file-store write race (HIGH, dev/CI path only):** every mutation is an unserialized read-modify-write of `data/app-store.json` with a non-atomic full-file write. Concurrent requests lose updates; a crash mid-write truncates the store. Prod uses Postgres so impact is dev/CI. Fix: in-process write mutex + temp-file+rename. `lib/store.js`.
- ✅ **RESOLVED (07-04): outreach double-send race.** The send engine now claims each item via an atomic `claimOutreachQueueItem` (approved→sending compare-and-set; Postgres `UPDATE … WHERE status='approved'`, file-store mutex) before sending, so a concurrent/double-submit loses the race and is skipped. `lib/outreach/sendQueue.js` + `lib/store.js`. Test: `tests/outreach-send.test.js` (double-send).
- **OPEN — Stripe webhook idempotency (LOW/MED):** no persisted `event.id` dedup (only a read-then-write on `order.status`); the `leadMissing` path ACKs 200 (loses the event); no idempotency key on session create. Benign today, dangerous once fulfillment gains side effects. Fix: `processed_stripe_events(event_id PK)` insert-or-ignore before fulfilling; return 500 on lead-lookup error. `app/api/webhooks/stripe/route.js`.
- **OPEN — batch import non-idempotent / no double-submit guard (MED):** re-running an import re-increments counts and can double-create non-dedupable rows; a mid-loop throw leaves the batch non-completed. Fix: guard on `batch.status`, per-row try/catch, recompute (not add) counts. `app/api/admin/prospecting/batches/import/route.js`.
- **OPEN — no delete path for leads/batches/accounts (INFO):** only `deleteCall` exists (cascades correctly). Stale `batchId`/`campaignId`/`metadata.accountId` refs are never cleaned; bad records can only be removed by hand-editing the store.

## 🐛 Creator intake (`apps/creator-intake/`) — opened 08-04
- **OPEN — nobody can apply at `dgtl.press`: the live server refuses its own pages (HIGH, confirmed 2026-12-27).**
  `APP_URL` in the server's `.env` still names the temporary address
  `mediumaquamarine-jellyfish-271195.hostingersite.com`, so `require_json_post()` answers `403 bad_origin` to
  every draft save and submit sent from `https://dgtl.press`. Resume links in emails are built from the same
  setting. Confirmed from outside with a broken request body, which is refused before anything is read or
  saved: the temporary address gets `bad_json`, `dgtl.press` gets `bad_origin`. Fix: set
  `APP_URL=https://dgtl.press` in `~/domains/dgtl.press/.env` (above the webroot), then repeat the check in
  `apps/creator-intake/README.md`.
- **OPEN — photo and video uploads fail on `dgtl.press` (HIGH, found 2026-12-27).** `R2_ACCOUNT_ID`,
  `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` are blank in the server's `.env`, so `api/presign.php` answers
  `500 server_misconfigured` (reproduced on a local copy). Applicants can still paste a media link. Fix: README
  provisioning steps for R2, including the bucket's CORS policy for `https://dgtl.press`.
- **OPEN — the daily cleanup is not installed on `dgtl.press` (LOW, found 2026-12-27).** `cron/maintenance.php` is
  not on the server, so expired links and drafts older than 90 days are not purged. Auto-deploy ships `site/`
  only: upload `cron/` beside `public_html` and add the hPanel cron job.
- **RESOLVED 2026-12-27 — merges now reach `dgtl.press`.** Hostinger auto-deploys the branch `deploy/creator-intake`,
  like `dgtlai.io`. Before that the site ran the 2026-08-03 version (`74b993b`).
- **RESOLVED 2026-12-27 — the old address `join.dgtlinfluence.com`.** The owner confirmed `https://dgtl.press` is
  permanent. The canonical and OG tags, JSON-LD, `deploy.sh`, `.env.example`, the README and the Journal
  roster's join links all name it, and it is live.
- **UNVERIFIED — nobody has confirmed which database production is writing to, or that mail leaves the box.**
  Reported symptoms (submissions possibly not landing, no admin emails) are consistent with any of:
  `APP_ENV` ≠ `production` (falls back to the SQLite dev file *and* to `dev-mail/*.eml`), the `APP_URL`
  mismatch above, empty `SMTP_PASS` (send skipped, request still succeeds), or unset `ADMIN_NOTIFY_EMAIL`
  (applicant receipts go out, admin notification never fires). `/admin/status.php` distinguishes them —
  run it before changing anything.
- **INFO — silent-by-design failure paths.** A failed receipt must never fail a submission, so mail errors
  are non-fatal; and `presign.php`/R2 misconfiguration surfaces to the applicant as a stuck upload step,
  not as an alert. The status page's drafts-stalled-by-step counter is the tell (a pile-up on step 3 means
  R2, not shy applicants). There is still **no alerting** — nothing pages anyone when submissions stop.

## ⚡ Performance (NEW — 07-02 audit, DB layer)
- **Missing indexes (MED):** `outreach_*` and `prospecting_batches` have PK-only indexes but are queried by `tenant_id` join + `created_at/updated_at` order; `leads`/`calls` tenant-only filters can't use the team-leading composite indexes; audit-log team filter is an unindexable `metadata->>'teamId'` expression. Concrete `CREATE INDEX` list in the audit report — propose as migration `007_performance_indexes.sql`.
- **N+1 write loops (MED):** bulk lead import, outreach enqueue (+per-item event) run per-row INSERTs with no surrounding transaction. Fix: multi-row INSERT inside `withTransaction`.

## ⚙️ Operational / tech debt
- ✅ **RESOLVED (08-01) — Creator-feature template shipped stale relative paths; every new pack failed
  `validate.py` with ~25 broken local refs until someone hand-rewrote them.**
  `engine/dgtl-creator-features/assets/creator-feature-template.html` still carried the *pre-pack*
  layout: `../assets/dgtl-editorial.css`, `../assets/journal.js`, `../assets/logos/…`,
  `../index.html`, `../cases/…` — plus a related-card pointing at `peter-mckinnon.html`, a sibling
  that has never existed. Under the pack model those needed `../../_shared/…`, `../../index.html`,
  `../../cases/…`. **Why it went unnoticed:** `tools/check-links.py` scopes to `journal/`, `pitches/`
  and `sites/` — it does not scan `engine/`, and it *cannot* usefully do so, because the template's
  paths are correct relative to a pack hub, not relative to where the file itself sits. So the only
  thing that ever caught this was `validate.py`, i.e. after each pack was already built.
  **Fix (two halves, both needed):** the template now ships pack-hub-correct paths, *and*
  `populate.py` re-depths them from `--out` (`journal_depth()` + `reroot()`), so a feature page at
  `packs/<slug>/features/<x>.html` gets `../../../_shared/…` automatically. That second half is what
  makes SKILL.md's hub-vs-feature path table true as written — fixing only the template would have
  left feature pages broken at the other depth. Own-media paths still come from `fields.json` and are
  deliberately untouched by the rewrite (it runs before media injection). Verified by populating the
  example fields to both depths: 0 failures from `validate.py` with no manual path editing.
  [[16-Design-System]]
- ⚠️ **RECURRING (07-13): git commits succeed but every in-sandbox commit leaves stale `.git/*.lock`
  files behind — clear them on the Mac.** Good news: the original 07-04 blocker is gone and commits now
  land — FAYELLA committed `4d12dfe` on the Mac (07-12 23:10) and the 07-13 brain sync committed
  `32ddc28`. Root cause of the recurrence is now understood: the Cowork **FUSE mount forbids `unlink`**,
  so after a successful commit git cannot remove its own `.git/HEAD.lock` + `.git/index.lock` (and the
  `.git/objects/*/tmp_obj_*` temp objects) — they persist as 0-byte files and will block the *next*
  commit until removed. Fix (on the Mac, not from the sandbox): `rm -f .git/HEAD.lock .git/index.lock`
  before the next `git` write. Automation must NOT delete lock files itself (see [[CLAUDE-Operating-Rules]]).
  Same failure family as 06-29 and 07-11. ~~**Still present 07-15:** the 0-byte `.git/HEAD.lock` +
  `.git/index.lock` (dated 07-13) remain and blocked the 07-15 auto-sync commit — the 07-13→07-15 brain
  edits (this Journal/skill entry included) are staged in the working tree, uncommitted, until the Mac
  clears the locks.~~ **Update 07-16 (auto-sync):** the 07-13 locks were cleared and commits flowed
  again — `a1e65f5` (07-15 20:13) through `61fd3bb` (07-16 06:36) all landed; the once-stranded brain
  edits are committed (`775f301`, `b98226f`, `61fd3bb`). The pattern immediately recurred, though: the
  07-16 sandbox session stranded a fresh **live 0-byte `.git/index.lock` (06:36)** plus inert
  `HEAD.lock.orphan*`/`*.done*` copies and `tmp_obj_*` files — the live `index.lock` blocks the next
  git write (including today's auto-sync commit) until removed on the Mac
  (`rm -f .git/index.lock` + sweep the `*.orphan*`/`*.done*`/`tmp_obj_*` debris).
- **OPEN — Higgsfield trial fulfillment stuck (07-11, blocks scroll-world generation):** trial
  Stripe checkout completed via Apple Pay ($0 card-setup, no money charged) but Higgsfield's
  `payment-success` page 404s and the account stayed `free` (transactions empty, trial pending);
  the MCP connector session then invalidated. Reconnect + re-verify DONE later 07-11: account
  STILL free (0 transactions, generation refused) — fulfillment broken on Higgsfield's side.
  Next: user escalates to Higgsfield support/Discord with the receipt — **do not check out
  again**. ⚠️ If the trial
  DOES activate, it auto-renews to Plus **$49/mo after 3 days** unless "cancel auto-renewal" is
  said in a Higgsfield-MCP chat. Runbook: `prototypes/dgtl-scroll-world/spec/journey.md`.
- **Cowork sandbox network allowlist is fixed at boot** (07-11): mid-session settings changes
  don't apply; higgsfield.ai/api/upload/result-CDN, storage.googleapis.com and GitHub release
  assets are blocked; background processes are killed between bash calls (45 s cap). Any
  long-running or byte-heavy external pipeline must run host-side (MCP / Chrome extension) or
  in a fresh session after widening network access. [[51-Timeline]]
- ✅ **RESOLVED (06-29): stale `.git/*.lock` files cleared** — git ref ops work again (commits flowing on `feature/ui-overhaul`). No lock files remain.
- ✅ **RESOLVED (06-29): enterprise-prospecting MVP committed** (`87f94a6`); `lib/enterpriseProspecting/*`, `app/api/admin/accounts/**`, `AccountsPanel.jsx`, `migrations/006_*`, seed + tests are now tracked. ⚠️ Still run `npm run migrate` + `npm run build` on a real machine before deploy (sandbox lacks Linux SWC). [[2C-Enterprise-Prospecting]]
- **Pre-existing test flake in sandbox:** `tests/core.test.js` → "updateLeadResearch works in file-store mode" fails with `EPERM unlink data/app-store.json` (old test deletes the real store file; sandbox FS forbids it). Passes on a normal filesystem. Not a code defect; consider migrating that test to the `APP_STORE_PATH`-tmpdir isolation pattern. [[62-Testing]]
- **`next build` can't run in the cloud sandbox** (only the macOS SWC binary is vendored; no Linux/wasm SWC + no npm network). Build/typecheck must run on the operator's machine or CI.
- **Branch sprawl** (~15+ local + backups + wip/rescue + remotes) — needs consolidation. [[47-Git-Workflow]]
- **`team_default` workaround** — built-in tenants tied to one team; blocks clean multi-team onboarding. [[15-Multi-Tenancy]] / [[33-Sprint-2-Productization]]
- **No `lint` script** despite the mobile prompt referencing `npm run lint`. [[11-Tech-Stack]]
- **VPS drift risk** — ✅ RESOLVED 2026-07-03: VPS runs the current tip (`main@14a746b`, smoke green;
  migrations 006+007 applied, 5/5 tenants seeded, uploads volume mounted). Keep it current via
  `docs/DEPLOY_NEXT.md`. Still missing: an uptime monitor (Phase 12) to catch 502s automatically.
  [[42-Go-Live-Plan]]
- Provider hardening (retries/rate-limits/quota) outstanding. [[23-Prospecting]]
- **PLANNED-SURFACE (watch): media upload endpoints** — the proposed portfolio/media library
  ([[2D-Portfolio-Media]]) adds a file-upload surface (`POST /api/admin/media`). It must ship **after** the
  open security fixes and with: mime allowlist + magic-byte sniff, size caps, team-scoped IDOR checks
  (cf. H2), rate limiting (cf. H1), path-traversal-safe storage keys, and SSRF guards on any server-side
  URL fetch/thumbnailing (cf. C2). Do not point `next/image` at arbitrary uploaded remote hosts.

## 🎨 Template library — deferred polish (07-04 build, from the visual audit)
- **Full-bleed hero dead band:** on image-backed heroes the brandbar + content sit ~200px down at
  desktop and ~550px on mobile (headline lands near/below the first fold; mitigated by the sticky
  bottom CTA bar). Pre-existing flagship design, so left frozen — revisit as a hero-variant option,
  not a global change. [[16-Design-System]]
- **Output section band is near-black in every direction** (`.section--black`): fine for
  premium-agency/dark-cinematic, jarring on warm-boutique/editorial-minimal. A per-direction surface
  needs a new `--fp-*` token → unfreezes the closed `DIRECTION_TOKEN_KEYS` set; deferred deliberately.
- **Split hero × large display sizes:** editorial/dark serif h1 clamps don't fit 5+ word headlines in
  a half-width column. Mitigated (B2B preset no longer forces split; generator caps hero headlines at
  3-5 words); the token-level fix (split-specific size) is deferred with the same unfreeze caveat.
- **`.brandbar__login` ghost button** can be near-invisible over bright hero photos (needs a scrim or
  stroke treatment).
- **Package grid renders full-width stacked cards at ≥1440px** on some directions — audit flagged it
  as looking unfinished; pre-existing behavior, evaluate a 3-up desktop rule against prod tenants first.
- **Logo slots show placeholder photography** until real client marks are uploaded per tenant
  (`docs/design-research/asset-prompts.md` documents the policy); vertical × direction asset packs not
  yet generated (prompt sheet ready).
- **TenantEditor has no vertical/variant UI** — preset + sectionVariants are settable via manual patch
  only; the builder-side picker exists. Small follow-up if operators want to retune existing tenants.

## 🏷️ DGTL Group agency page — open items for the team (07-04 build)
- **Founder name NOT printed anywhere** on `/t/dgtl-group`: public snippets say CEO "Will Giroux",
  internal anchors reference owner "Stephen" (stephen@dgtlgroup.io). Needs team confirmation before
  any name goes on the page.
- **dgtlgroup.io visual identity unverified:** the live site returned 403 through this session's
  egress (search snippets only). The page is designed from the logo asset + verified facts; wants a
  human eyeball pass against the real site.
- **No real work imagery yet:** the page is deliberately typographic (no picsum stand-ins next to
  real artist names). Needs: hero/results/about stills from the team, then image slots added to the
  `agency` block.
- **Domain go-live plan:** config claims `dgtlgroup.io`/`www.dgtlgroup.io`, but DNS still points at
  the WordPress-ish site. Plan needed: point the domain at the platform (Traefik host rule + cert),
  seed prod with `npm run seed:tenants -- --only dgtl-group`, then verify host resolution.
- **DMTV shown as a client brand on DGTL's page:** fine (it is DGTL's platform), but the DGTL↔DMTV
  relationship was previously internal-only knowledge — flag to the team that it is now public copy.
- **Observation (dev-mode):** every `/t/<slug>` page's RSC payload appears to serialize the full
  tenants array (other brands' configs visible in any page's HTML source). Pre-existing (also true
  of `dmtv-studio`), mostly-public marketing content, but worth confirming on a prod build and
  trimming the payload to the resolved tenant.

## 📦 Post-migration risks (2026-07-25)

| ID | Issue | Detail | Fix |
|---|---|---|---|
| **M1** | **~556 MB of prototype renders exist only on the Mac, with no backup.** | `prototypes/` (scroll-world + tower-3d video, netlify builds, a 184 MB zip, plus Finder-duplicate `… 2`/`… 3` dirs) is not in this repo and was **never** tracked in `content-checkout-funnel` either — that `.gitignore` excluded it from the start because the zip exceeds GitHub's 100 MB file limit. Not a regression, but a single disk failure loses all of it. | Decide a home: LFS in a dedicated archive repo, or object storage (S3/R2/Backblaze). Exclude the 184 MB zip and the duplicate dirs either way — the zip is a redundant build archive. **Partial mitigation 2026-07-28:** every *deployed* pitch site (18 slugs) is now tracked in `pitches/` via the VPS offboard bundle — only unshipped renders/WIP remain Mac-only. |
| ✅ **M2 — RESOLVED (08-13)** | **`npm run build` is verified on the migrated tree.** | Final merged-local-main run compiled, type-checked, generated 49/49 static pages, collected traces, exit 0. Font downloads remain a reliability risk, tracked above. | Put the same command in required CI and self-host/pin fonts. |
| ✅ **M3 — CODE REVIEWED (08-13), CONTENT GATE OPEN** | **Three tenant modules had been untracked in the old repo.** | They contain no credentials. Two are compatibility re-exports; Polish Stone is the actual config and uses bundled assets. Its `555` phone and unsupported commercial claims prevent publication. | Owner verification and real contact/routing data before enabling. |
| **M4** | **~30 branches and open PR #2 stayed in the archive.** | This repo starts from one squashed commit. `feature/platform-landing` had unpushed commits; PR #2 (AI prospect enrichment) was never merged or closed. | When a feature looks missing, read it out of the archive and re-apply as new work here. Never add the old repo as a remote. |
| **M5** | **Stale `.git/index.lock` is a recurring failure mode — third occurrence.** | `dgtl-repo/.git/index.lock` + `HEAD.lock` (07-24 22:38) stranded this repo's bootstrap commit, leaving `main` with zero commits despite a complete tree. `content-checkout-funnel/.git/index.lock` dates to **07-19** and blocked that repo for six days — which is why the 07-19/07-20 auto-sync brain edits are still staged-but-uncommitted there. | Check `ls .git/*.lock` before any commit run. If a commit fails, clear the stale lock rather than retrying blindly — a silent retry loop is how six days were lost. |

## 🔀 Branch/merge risks (2026-07-16)
- **`feature/platform-landing` ⇄ `main@fe2d78a` deliberate conflict in `lib/defaultTenant.js`.** The
  platform branch (base: `feature/batch-email-sending` tip, which lacks `fe2d78a`) gives
  `app.dgtlmedia.io` exclusively to the new `dgtl-platform` tenant; `main@fe2d78a` had parked that
  domain on the default (Content Day) tenant. On merge, **keep the platform branch's version** —
  `tests/platform-template.test.js` ("dgtl-platform exclusively owns the canonical app host") fails the
  gate if the domain leaks back, because built-in resolution order would silently hand the root page to
  Content Day. All other `fe2d78a` files (compose/deploy/docs/cron comment) merge cleanly and stay wanted.
- **Sandbox verification gaps (07-16 session):** full `next build` and 5 network-dependent tests
  (enrichment/website suites) can't run in the Cowork sandbox (no Google Fonts / outbound DNS; mount
  forbids `unlink`). `npm test && npm run build` must be run locally before deploying the platform page.
  Stale `.git/*.lock.stale*` files parked in `.git/` by the sandbox session are safe to delete locally.

## Fix order — remaining after the 07-02 audit
Code-side C2/H2/M1/M2/L1 and login-H1 are **done**. Remaining, in order:
1. **Ops:** rotate the four provider keys + set a strong prod DB password (C1, H3).
2. **H4:** lock down `/api/unsubscribe` (signed token + team scope + POST) — global outreach-suppression hole.
3. **DB parity:** pg-side dedupe in `createLead` (prod is creating duplicate leads today).
4. Extend rate limiting to the remaining public POSTs; add `007_performance_indexes.sql`.
5. Stripe idempotency + outreach double-send + file-store write mutex.

Up: [[50-Audit-Log-MOC]]

## ✅ Creator-feature template relative paths — resolved 2026-08-13

The template is now authored at pack-hub depth and `populate.py` deterministically re-roots shared
chrome links for deeper feature/case output paths without changing author-supplied media paths. Both
hub and nested example builds validate with 9 checks OK, one expected empty-`og:image` warning, and
zero failures. The engine still needs a regression test in a required CI job because the repository
link checker intentionally does not scan templates under `engine/`.

## Creator intake — pre-launch gates (2026-08-03)

- **Legal copy unreviewed.** `apps/creator-intake/site/terms.html` and the apply step-4 licence text ship as drafts (`<!-- LEGAL: draft -->`). Counsel sign-off before `join.dgtlinfluence.com` goes live; bump `TERMS_VERSION` if wording changes.
- **Provisioning not done.** DNS `A join → Hostinger IP`, MySQL import, `join@dgtlinfluence.com` mailbox (verify SPF/DKIM pass at Gmail *before* launch), private R2 bucket + CORS policy, production `.env`. Runbook: `apps/creator-intake/README.md`.
- **R2 upload path untested against a real bucket** (`SMOKE_R2=1 ./tests/smoke.sh`) — the signer is vector-proven offline, but the bucket CORS policy is the classic prod-only failure; test with one real presigned PUT during provisioning.
- **Roster launches with 6 creators** (Casper still `draft`); brief wants 10–15 before launch — 4–9 more packs are content work via the dgtl-creator-features skill, not code.
- **OG image for join.dgtlinfluence.com not produced** (`assets/img/og-join.jpg` referenced in plan, page currently ships without an og:image).
- **RESOLVED 2026-12-21 — Journal canonicals pointed at `pitch.dgtlmedia.io`** while pack.json canonicalUrls said `dgtlinfluence.com`. Every live page's canonical, `og:url`, share links and JSON-LD now name its own `dgtlinfluence.com` URL (branch `claude/angry-tesla-1686ab`; see [[51-Timeline]]). Only `journal/_templates/examples/*` and `_templates/library.html` keep the old host, on purpose.
- 🟡 **OPEN — three article screenshots rest on an assumed fair use (2026-12-24).** The `media/source.jpg` shown in the EU Digital Fairness Act, Instagram AI label and TikTok Likeness Detection articles is a capture of someone else's web page, credited and linked, used because the owner said to assume fair use. No owner of those pages was asked. If one objects, delete the `figure` block from that `article.json` and the file, and rebuild. The other seven were replaced by our own graphics on 2026-12-24; their files, and the ten old `hero.jpg` title cards, are still in `media/` but no page uses them.
- **RESOLVED 2026-12-21 — six journal pages had no share image.** They, the articles archive, the roster and Shane Shaw now carry a words-only branded share graphic from `social/batch-03` (no photograph; a real photo can replace any of them later). As found: `index.html`, `cases/a-day-with-swae-lee.html`, and Sorisa's hub and three case pages named `og:image` files that were never in the repo (`og/journal.jpg`, `og/swae-lee.jpg`, `media/sorisa/hero.jpg`). The dead references were removed and the Twitter card set to `summary`. Add real, cleared images, then restore `og:image`, `twitter:image`, the JSON-LD `image` (and the Swae Lee `VideoObject` `thumbnailUrl`), and `OG_IMAGE` in `packs/sorisa/media/sorisa.fields.json` (now empty).
- **RESOLVED 2026-12-21 — the creator-feature template in `engine/` seeded the old host.** `engine/dgtl-creator-features/assets/creator-feature-template.html` now names `https://dgtlinfluence.com/` in its JSON-LD.
- 🟡 **OPEN — four new journal packs are published in the repo but not owner-reviewed (2026-12-21).** `elixr`, `dmtv`, `shane-shaw`, `k6-visuals`. Before a deploy: (1) ELiXR — confirm the DGTL/ELiXR Gallery relationship may be stated, that shop prices may be quoted, and that the seven painting images (JPEG copies from `~/Code/paint-up-promo/game/gallery/`, collages containing third-party imagery) may run; (2) DMTV — audience figures are DMTV's own, and the page discloses that DGTL developed dmtv.ca; (3) Shane Shaw — every personal fact comes from one DMTV team page that now 404s (archived copy cited); no portrait, no handle; (4) K6 Visuals — five of eight credits rest on K6's own portfolio, and nobody at K6 has been contacted. The owner said on 2026-12-26 that the person behind K6 was a DGTL co-op student and is being brought into the network; the pack page has disclosed it since 2026-12-27. DMTV, K6 and Shane Shaw hot-link YouTube thumbnails.
- ✅ **RESOLVED 2026-12-27 — Shane Boyer's live pages disagreed with what his posts show.** Corrected in `journal/packs/shane-boyer/` (six pages, their `fields.json`, sources, backlink kit), `journal/index.html`, the roster and three share cards. The live site changes when the PR carrying this note merges. What was wrong: the Canada Goose film was called a New York winter (it is Los Angeles, a stream and the coast); followers were 2.5M+ and 200K+/235K+ (2.4M and 228K on 2026-12-27); 11.7M views on a labelled partnership was called organic and said to beat bigger-budget campaigns; two Ray-Ban Meta films were counted instead of six; pictures of Los Angeles and Dubai were captioned New York, and pictures from his other work were captioned as Ray-Ban Meta stills; DJI was given as a confirmed partner. **This entry was itself wrong about YSL**: his Instagram has the FW23 film (October 6, 2023, `@ysl fw23`) and a 2022 set captioned `on film for @ysl`, so the page stays and now links both. No paid label seen on either. Lesson: check every account a creator posts on before calling a claim unsupported.
- 🟡 **OPEN — `pitches/the-climb/index.html` still gives Shane Boyer 2.5M+ TikTok and 235K+ Instagram followers (found 2026-12-27).** They read 2.4M and 228K that day. Left alone because it is a pitch, not a Journal page, and may already have been sent.
- 🟡 **OPEN — unpublished journal pages still load by direct URL (2026-12-21).** `packs/casper/`, `packs/burns-twins/` and `_templates/examples/peter-mckinnon.html` are unlinked and `noindex` but still in `journal/`, which the deploy copies whole. Exclude drafts from the image, or delete the folders, to make them 404.
- 🟡 **`platform/lib/tenants/dmtvStudio.js` links the wrong YouTube channel (found 2026-12-21).** It names `youtube.com/@DMTVyt`, an unrelated fan channel; DMTV's is `@dmtvpresents`. Its stats and prices (3M+/10K/110K, $300) are also behind dmtv.ca (5M+/30K/500K, free submissions). Not changed here.

- ✅ **RESOLVED (2026-08-25): "the dgtl.report/audit deploy token doesn't work."** Probed before
  rebuilding anything: `deploy.dgtl.report/health` returns 200, `dgtl.report/` and
  `audit.dgtl.report/` both serve, and a wrong token gets a clean `{"error":"bad token"}` — the
  stack was live and the auth path was fine. The real fault was operational: two portals carrying
  two deliberately-different `DEPLOY_TOKEN`s, with the live values recorded only in the
  `dgtl-offboard-20260721` bundle. The unified portal uses **one** token for every destination.
  [[52-Decision-Log]]

- **OPEN — dgtlmag.com expires 2026-08-28 with auto-renew OFF, and this is now load-bearing (CRITICAL).**
  Already tracked in [[65-Domain-Fleet]], repeated here because the 2026-08-25 portal merge decided to
  keep `pitch.dgtlmag.com` serving rather than migrate its slugs, so every pitch link already sent to a
  client dies with the domain — as does `deploy.dgtlmag.com`. Renew multi-year.

- **OPEN — the two skills that publish to `dgtl.report` still name the old portal hostname (LOW).**
  `dgtl-client-audit` and `dgtl-worklog-status-report` POST to `deploy.dgtl.report`. That keeps working
  (the new container answers on all three hostnames with the same single token), but the canonical name
  is `deploy.dgtl.ltd`. Neither skill has a source copy in `engine/` — they exist only in the installed
  skills directory outside this repo, so repointing them is a manual edit there.

- **dgtlinfluence.com ACME challenge failing repeatedly** (seen 2026-08-10 in `coolify-proxy` logs, every ~10 min: "Cannot retrieve the ACME challenge for dgtlinfluence.com"). The journal host may be serving on Traefik's fallback/self-signed cert or an expiring one. Unrelated to the dgtl.report stack. Check the journal router's cert and whether dgtlinfluence.com DNS actually points at this VPS.

## DGTL Core Phase 2 follow-ups (2026-08-13)

- ✅ **Production-shaped rehearsal completed 08-14** using the sealed 2026-07-21 dump. A fresh/current
  backup and a separate staging target are still required before production.
- **Native XLSX is not parsed.** `/imports` accepts CSV/TSV (8 MB, 10,000 rows). Add a reviewed streaming workbook parser before operators upload `.xlsx` directly.
- **Merge reversal is conservative.** Batch-created records compensate safely; restoring explicitly merged fields from `before_state` after concurrent edits needs a field-level conflict UI.
- ✅ **Outbound adapter boundary hardened 08-14:** fail-closed release gates, signed Resend events,
  health, lease recovery, unknown-outcome quarantine, idempotency, and provider-independent caps are
  implemented. Production stays disabled. No production inbound mailbox exists; connect one only
  behind the tested deterministic correlation boundary.
- **No isolated platform staging target exists.** The current compose and DNS are production-shaped;
  do not reuse them. Follow `docs/operations/dgtl-core-staging-runbook.md` after authorization.
- **Fixed 2026-12-12.** ~~**GitHub branch protection must select `Required DGTL Core checkpoint`.**~~
  `main` now requires it (GitHub Actions app only, not strict, force-push and deletion blocked).
  Admins can still bypass deliberately (`enforce_admins` off); nothing else can merge around it.
- **Application authorization is primary; PostgreSQL RLS is absent.** Composite team checks were added where practical, but RLS should be designed platform-wide rather than applied only to Stage 2.
- **Import review UI exposes JSON mapping and candidate decisions, not a polished visual mapper/diff.** The workflow is complete and auditable; drag/drop mapping, per-field merge diffs, bulk decisions, and native large-sheet pagination remain Phase 3 ergonomics.
- **Stage 4 Worklog bridge has no production configuration.** The dedicated integration account on
  `office.dgtl.at`, `CORE_WORKLOG_*` env, and the team binding are deliberately unset; acceptance ran
  only against a local throwaway Worklog. Follow the production-setup section of
  `docs/architecture/dgtl-core-phase-4.md` after review — and remember Worklog revokes sessions on
  password change, so credential rotation must update the env in step.
- **Worklog is pull-only: no webhooks, events, or `updated_since` filters.** Stage 4 read-through is
  explicit-refresh with cached snapshots; observed-transition Activities (archived, task completed)
  only fire on refresh. A future event feed would need Worklog-side work; no fake cursor was invented.
- **Worklog client ids are not durable.** Worklog prunes a client when its last project detaches and
  re-derives clients from project codes on restart; Company↔Client links verify by fresh lookup and
  surface `missing` for explicit repair rather than silently re-pointing.
- **HOME shows canonical-only data.** Legacy leads that only exist as compatibility projections
  (never backfilled) appear on entity list pages but not in HOME's pipeline counts; the gap closes
  as dual-write/backfill retires the legacy paths. Documented in `docs/architecture/dgtl-core-phase-5.md`.
- **`x-forwarded-host` is trusted for root host resolution (pre-existing).** A spoofed header
  matching a claimed tenant domain renders that tenant's funnel on the app host. Unchanged by
  Stage 5 (flagged during the routing audit); a host allow-list is a future hardening item.

## DGTL.chat (Stage 6) follow-ups (2026-08-14)

- **The chat rate limiter is in-process** (`lib/rateLimit.js`, fixed-window, keyed
  `chat:turn:{team}:{user}`). Correct on the current single-instance deploy; a multi-instance
  deployment needs a shared (e.g. Redis) backend before the 10-turns/min bound is real. Same
  caveat as the existing login limiter — now with one more consumer.
- ✅ **`apps/dgtl-os` AI proxies hardened 08-15 (Stage 6.5):** both `api/worker.js` (Cloudflare)
  and `api/api/llm.js` (Vercel) now **deny every origin unless `ALLOWED_ORIGINS` is configured**
  — the open-CORS default is gone and an unconfigured deploy refuses to spend the key. Remaining
  manual step: whether an old copy is live on the Cloudflare account cannot be verified from the
  repo (`wrangler deployments list --name dgtl-os-llm` / dashboard); delete or redeploy the
  hardened version if found. Core `/chat` never routes through these proxies.
- **Production still runs `main@32c9f73` (2026-07-04) — pre-Core.** Promoting to the Stage 6
  release applies migrations 009–014 to the production database; the fresh-backup + isolated
  restore rehearsal in `docs/operations/dgtl-chat-internal-alpha-runbook.md` is a hard gate
  before that happens.
- **No real-provider smoke test has run in CI or this environment** (`ANTHROPIC_API_KEY` absent by
  design). The deterministic adapter is the acceptance authority; run the optional
  `CORE_CHAT_PROVIDER=anthropic` smoke locally once before enabling the provider in any deployed
  environment.
- **Proposal expiry is passive.** Expired proposals are refused at confirmation and shown as
  expired, but no background job transitions `proposed → expired`; listing queries treat
  past-expiry proposals as inert. A sweeper is only needed if proposal lists ever grow noisy.

## DGTL Pass Phases 2–3 follow-ups (2026-10-02)
| ID | Issue | Detail | Fix |
|---|---|---|---|
| P-1 | WalletWallet is a processor of holder data | The holder's name and pass link leave when a holder taps Add to Wallet | List it in the privacy notice before real holders, or move to the own certificate (P5) |
| P-2 | Free-plan Wallet cards are unbranded | Colour preset + "DGTL PASS" text; no logo, strip art or exact tier colours | **Fix built 2026-10-02** (both paths). Takes effect when Stephen upgrades to Pro and sets `WALLETWALLET_BRANDING=full`, or installs the Apple certificate. Passes already issued keep their look |
| P-9 | Own-certificate passes not yet installed on a device | The signature verifies under OpenSSL with test certificates; iOS also checks the chain to Apple's root | First install with the real Pass Type ID certificate (Gate P5) |
| P-10 | Changing branding doesn't refresh existing WalletWallet copies | Stored copies are served as issued | A "refresh Wallet copy" action (PUT to the provider), with Phase 5b-style updates |
| P-3 | Wallet buttons are placeholders | Not Apple's or Google's official badge artwork (their guidelines require it) | Use the official badges before launch (P5.4) |
| P-4 | Issuers can't reach `/passes` | Pass-only roles are redirected by the Core layout; issuers land on `/scan` | A pass-only shell or route group for `/passes` with `pass.issue` |
| P-5 | Scanner decodes on the main thread | ~8 fps on the main thread; spec asks for a Worker | Move `readBarcodes` into a Worker (P3.3) |
| P-6 | No PWA manifest for `/scan` | Home-screen install uses Apple meta only | `app/scan` manifest + icons (P3.2) |
| P-7 | T-S1 / T-S2 checked by hand only | Identical 404s and no-store / no-referrer / noindex verified with curl, not in `npm test` | Add a route test (needs a Next request harness for pages) |
| P-8 | Tenant normalisation fills legacy blue | A tenant without `brand.primaryColor` gets `#0071e3`, which then marks its passes | Set the colour when a tenant is created; consider defaulting new tenants to the DGTL token |
| P-11 | **Fixed 2026-12-12.** `next build` could fail fetching Google Fonts | `next/font` crashes (`loader.js:122`, "reading '1'") when Google returns a font URL with no file extension. Hit CI on #45 and #47 (2026-10-02), then failed every `main` release-gate run from the #53 merge (2026-12-12 03:36Z) on; the VPS Docker build did the same fetch | All seven families are now served from `platform/assets/fonts/` with `next/font/local` (full-character-set woff2 per weight, OFL alongside); `tests/fonts-self-hosted.test.js` rejects any `next/font/google` import. The build makes no font request |
| ✅ P-12 | The issue form's default start date ignored the tenant's business day | `todayLocal()` in `components/passes/PassesWorkspace.jsx` used the browser's calendar date. With the default 4 am cutoff, a pass issued at 01:00 opened at 04:00 that day, so it scanned "Not valid yet". A browser in another zone than the tenant picked the wrong day outright. Same root cause as the race-test failure fixed 2026-12-11 | **Fixed 2026-12-11** (`claude/clever-kare-024a3f`). The form no longer prefills a date: a blank "Starts" field is sent as no date, and `POST /api/admin/passes` fills it with `defaultStartDate()` (`lib/passes/settings.js`), the tenant's `businessDate` at issue time from its own zone and cutoff. A date staff pick is kept. Pinned in `tests/passes-settings.test.js`: at 01:00 Toronto under a 4 am cutoff the default admits and the browser's date does not; Toronto and Vancouver default to different dates at the same instant |

## Sample Forge (`apps/sample-forge/`) — open items (2026-12-13)

Since 2026-12-14 Sample Forge lives in `stfphen/sample-forge`, and `apps/sample-forge/` is a mirror
of it (see the Decision Log). File new Sample Forge issues there.

- 🟡 **Several builds share the bundle id `io.dgtl.sample-forge`.** These are the installed app
  (built from `~/Code/sample-forge-main`), any test build in a `stfphen/sample-forge` clone, and the
  old 2026-12-13 build still in `~/dgtl-main/apps/sample-forge`. When more than one is running,
  macOS sends `open -b` and Open With hand-offs to whichever it picks. Since stfphen/dgtlize#4 and
  stfphen/sample-forge#1 (2026-12-14), DGTLize's "Send this song to Sample Forge" adds the song as a
  reference, so a song sent while a test build runs can land in that build's library instead of the
  owner's. Test builds should use another bundle id, as upstream's `CLAUDE.md` says. Never build or
  launch the mirror's copy.
- **Adding files has no automated test above the upload endpoint.** The Add a track panel opens (as a sheet, filtered to audio), but it runs in a separate macOS process that background automation can't drive. The automated run added its tracks through the same upload endpoint. In a fresh library on 2026-12-13 a real AAC track was added by hand and analysed (116 BPM), but the run didn't record whether that went through the panel or a drop. Try a multi-file pick once.
- 🟡 **No CI checks the vendored tokens against dgtl's canonical file.** dgtl's `core-release-gate.yml` doesn't run `apps/sample-forge` tests (nor the Culture Engine's or DGTLize's). `stfphen/sample-forge`'s own CI runs `npm test` on Ubuntu, but its token-drift test skips there because there is no dgtl checkout. Until one gate runs it, run the mirror's tests after every sync (the token-drift test must run; since Forge 2 one other test skips, the Basic Pitch model run, unless `SAMPLE_FORGE_MODEL_TEST=1` is set), and run `DGTL_REPO=~/dgtl-main npm test` upstream when `ui/dgtl-tokens.css` changes.
- **Key detection can land a fifth off** on bass-heavy mixes (a synthetic F minor track read as C minor). It only affects how layers are pitched against each other.
- **Render time not measured on an unloaded machine.** Every timing so far was taken with a load average of 12–25. In the browser pane a 10 s sample took about 2 s.
- **Window full screen not checked in the built app.** The full-screen view works as an overlay; it depends on `isElementFullscreenEnabled` (macOS 12.3+) to take the window full screen, and the app hasn't been rebuilt and opened since that change.
- **The DMG (`npm run build:dmg`, 2026-12-14) isn't notarized.** No Developer ID certificate is on this Mac, so recipients get Gatekeeper's warning once (System Settings ▸ Privacy & Security ▸ Open Anyway on macOS 15+). Notarizing needs an Apple Developer Program membership and a Developer ID Application certificate: sign the app with the hardened runtime and a timestamp (the bundled node already carries the Node.js Foundation's Developer ID signature), then submit with `notarytool` and staple.
- **The DMG hasn't been run on Apple Silicon.** Both binaries were checked with `lipo` only, because this Mac is Intel. A sample hasn't been generated in the packaged copy either: only the page, the API and the fonts were checked there.

## Distribution system — open items (2026-12-13)
Plan: `docs/architecture/distribution-system-plan.md`. D1 (who posts), D2 (both page lists are real) and D4 (ELiXR blog in `sites/elixr/`) were decided on 2026-12-13; see the Decision Log. Still open:
- **Handles not recorded.** Season 2's Studios hub, Lens, Nights and Build and Oction Agency/Labs have no social handles on file (the Oction desks print their domains). Any DGTL page that also posts outside Instagram needs its other handles too.
- **D3 — registry home.** Proposed: identity stays in each tenant's kit (DGTL's `pages.json`), operating state (tenant, accounts, niches, slots) moves to ClipVault, joined by a `<tenant>.<page>` id; `tools/content-pack/pages.json` folds into the kit's.
- **D5 — managed storage root.** Which always-mounted drive holds imported copies, and the outbox on the internal disk.
- **First-schedule reading to confirm.** Recorded as the three DGTL launch pages plus Oction Agency and Oction Labs.
- **@dgtlgroup has no slot.** The hub is in `pages.json` but not in the first schedule, and the DGTL Group desk (the most complete producer) would otherwise feed only parked pages. Open: does the hub join the first schedule, and does the desk feed it or @dgtlgrowth?
- **ELiXR blog domain not recorded.** `sites/elixr/` deploys at its own domain root; which domain is unknown.
- **ClipVault `assets.captured_at` holds junk values** (`0000-00-00…` and a run of `T`s at the ends). Clean it before recency-based scheduling. It moves to ClipVault's own Known Issues when Phase 1 starts.

## Social content engine — open items (2026-12-11)
- **Full handle and domain list not recorded.** `assets/social/pages.json` holds only the handles named so far. `@dgtlto` has no descriptor (what TO stands for is unconfirmed), and `@dgtlreels` and `@dgtltravel` have no link domain yet.
- **`dgtlmedia.io` ownership contradiction.** `deploy/DGTL-Domain-and-Deploy-Blueprint.md` says the domain is not ours, but CLAUDE.md still gives `pitch.dgtlmedia.io/<slug>/` as the pitch deploy scheme. One of them is wrong.
- **Rights in the ClipVault library.** The index mixes DGTL's own work with client deliverables, performer footage and at least some saved screenshots of other accounts' posts. Nothing may be scheduled without a rights status (`owned`, `cleared`, `credit`); there is no field for it in ClipVault yet.
- **Studio `dgtl` caption preset not built.** It needs the values in `social-system.md` §6 and a Manrope ExtraBold `.ttf` in Studio's `assets/fonts/` (libass will not read the web app's `.woff2`).
- **No video grade.** DGTL Grade covers RAW stills only; reels use footage as delivered.
- **Safe zones are house rules.** Re-check them against a live profile and reel once a quarter; a change is an edit to the `--sc-*` safe-zone tokens.
- **Post template engine not built** (`engine/dgtl-social-graphics/`: job file → PNGs + contact sheet).
  `social/render.py` (from `main`, 2026-12-11) renders a hand-built HTML batch to PNGs and a contact
  sheet, but it has no job file, no page registry and no template families. It is the nearest thing
  to start from.
- ✅ **Two social layers built the same day on separate branches — reconciled 2026-12-11** (branch
  `claude/xenodochial-jackson-fbf5af`, stacked on PR #64). The kit had `assets/dgtl-social.css`,
  `pages.json` and `references/social-system.md`. `main` had `social/social.css`, `render.py` and
  `batch-01/`, with its own sizes and story safe zones. The owner chose the kit as the one source. It
  now holds all eight formats as `--sc-*` tokens: feed, square, story, reel, cover, and LinkedIn
  (1200×627), LinkedIn square and X (1600×900), which moved in from `social/`. `social/social.css`
  reads those tokens and declares no sizes. Its classes and the batch manifest use the kit's format
  names. Stories follow the kit (250px top, 340px bottom), and `social/` gained the reel and cover
  formats. The decision log's two rows now point at the row that records the split.
- **Batch-01 breaks two more kit rules (open, the owner's call).**
  (1) The kit's type floor is 26px. All 20 artboards set kickers and footers at 22px, and the
  LinkedIn and X artboards go down to 19–21px. Raising them changes every layout, and the kit has no
  type scale for the 1200- and 1600-wide canvases yet.
  (2) The kit's quote template draws no decorative quote marks. Artboards 06 and 07 do, and on 06 the
  gold quote mark is that asset's one gold moment.
- **`render.py` does not check safe zones.** It warns only when an element leaves the artboard, so
  text inside a story's reply-bar zone renders with no WARN. Before the 2026-12-11 reconciliation,
  artboard 14's footer already sat 13px into `social/`'s own 250px zone. A check of each artboard's
  readable content against its padding box (the safe zone) would catch this. Decorative bleed
  (`.wm .bg .q .vf`) is excluded already. Optical overhangs such as artboard 05's
  `margin-left:-14px` on "12M+" need an allowance; that glyph's ink starts at x 111.
- **The published copies predate the eight formats.** The claude.ai "DGTL" library and the hosted
  brand-kit page were built before the LinkedIn, LinkedIn square and X canvases were added. Rebuild
  both with `design-system/build.py` and `media-kit/build.py` (both pass locally), then republish.
  Republishing is the owner's step.
- **A third registry and a third set of safe zones: `tools/content-pack/` (DGTL Studios, PR #60;
  open, the owner's call).** `tools/content-pack/pages.json` holds the Studios pages (hub, lens,
  nights, build), each with its own lockup corner and end card. The kit's `assets/social/pages.json`
  does not list them. `dgtl_pack.py` also hardcodes its own formats and safe zones (`FORMATS`, `SAFE`):
  - 9:16 1080×1920 keeps text out of the top 150px, bottom 384px and right 140px, with 64px sides.
  - 4:5 keeps 48px at the top and sides and 96px at the bottom.
  - It adds a 16:9 1920×1080 master, which the kit does not have.

  The kit's reel zone is 220px top, 460px bottom, 160px right and 72px sides. The tool reads colours
  from `dgtl-tokens.css` but nothing from `dgtl-social.css`. Under the "one social system" decision
  it should read the `--sc-*` tokens, parsing the CSS as the kit's build scripts already do. The
  Studios pages would then become entries in the kit's registry. Changing its zones moves the
  captions and lockup in every packaged video, so re-run its 37 tests
  (`python3 -m unittest discover -s tools/content-pack/tests`) and look at real frames before
  switching.
- **Brand-kit page is live on the wrong Oction destination.** The first upload, on 2026-12-11, went to
  Partnership pitch: https://pitch.oction.dev/dgtl-brand-kit-page/. The read-me inside the downloadable
  kit names https://kit.oction.dev/dgtl-brand-kit/, which returns 404 until the same zip is uploaded
  to Media kit as `dgtl-brand-kit`. Remove the pitch copy afterwards with `oction-publish rm
  dgtl-brand-kit-page --to pitch --yes`. Only the owner's token can do either step.

## The podcast in DGTL Studio and Slate — open items (2026-12-27)

The page is `universe/studio/podcast.js` in `stfphen/dgtl-camera` and `ui/Podcast.jsx` in `stfphen/slate`. The flow is
`tools/podcast.py` here.

- ✅ **Fixed 2026-12-27: the podcast has a permanent desk,** `~/Code/dgtl-podcast` on the owner's Mac, a clone of this repo on `main`. Keep it
  free of commits of its own, and don't delete it: drafts live there until somebody commits them.
- 🟡 **OPEN — the voices are not one click.** The Higgsfield connector is not signed in for the `claude` command the apps can start, so the
  page copies a request. A button would spend credits without a person reading the request. The owner's call.
- ✅ **Fixed 2026-12-28 (stfphen/dgtl-remix#4, in the mirror since `00b8b76`): DGTL Studio and DGTL Remix both used port 8799.** They could not be open at once. The Decision Log's port row
  (2026-12-21) did not list DGTL Studio. Not caused by the podcast, but Slate's two pages need DGTL Studio open.
  DGTL Remix now runs on 8803 (8804 for `npm run dev`). An installed copy built before `00b8b76` still asks for 8799.
- **A draft made in an app is on one Mac only** until somebody commits it from the desk.

## Slate — open items (2026-12-14)

Slate lives in `stfphen/slate`, and `apps/slate/` is a mirror of it (see the Decision Log). File new
Slate issues there.

- **The built app's native pieces were not driven end to end.** In `Slate.app` the window, canvas,
  storyboard, library and Claude sign-in were seen rendering, and a real chat turn ran through the
  app's own server process. The Open panel ("Add images", filtered to images), drag and drop from
  Finder, paste into a moodboard, the confirm dialogs and the export's Finder reveal were not: the
  window could not be clicked reliably in the background. Their code is Sample Forge's, with the
  panel's filter changed to images. The same flows passed in the browser pane.
- **The chat and the page can collide on one list.** If Claude rewrites a storyboard's shots (or a
  script's scenes) while the owner is typing in that same list, the page's pending save of the list
  wins. Other fields and other nodes are safe: saves send only the keys that changed, and a frame is
  never carried by a text save. A per-shot save would close it.
- **Undo covers chat turns only, newest first.** The owner's own edits are not undo steps. Undoing a
  turn after editing puts the whole project back to before that turn; the page asks first, and what
  was replaced is kept in `undo/replaced/`.
- **Claude cannot see images.** It finds them by name, tag and recipe prompt and can attach them.
- **A library belongs to one project.** A recurring character's sheet has to be dropped into each
  project. A shared library was left out of v1.
- **Not in dgtl's CI.** `core-release-gate.yml` doesn't run `apps/slate` tests. `stfphen/slate`'s CI
  runs them on Ubuntu, where the two stylesheet pins skip; run the mirror's tests after every sync.
- **Only run on the Intel Mac** (macOS 15, Node 22.23). `build-app.sh` looks in `/opt/homebrew` too,
  but Apple Silicon hasn't been run. The app is ad-hoc signed and runs its folder's code in place.

## DGTLize — open items (2026-12-13, updated 2026-12-28)

Since 2026-12-13 DGTLize lives in `stfphen/dgtlize`, and `apps/dgtlize/` is a mirror of it (see the
Decision Log). File new DGTLize issues there.

- ✅ **Fixed: the owner's `DGTLize.app` no longer runs from the old worktree.** The copy open on
  2026-12-13 was built in `.claude/worktrees/dgltize-montage-editor-f6c467/apps/dgtlize`. The app in
  `/Applications` is now built from the clone: on 2026-12-14 its `Info.plist` had
  `DZAppRoot=/Users/stephenprokopich/Code/dgtlize`, so removing that worktree no longer breaks it.
- **macOS privacy prompts can stall a job.** Reading clips in `~/Desktop`, `~/Documents` or
  `~/Downloads` makes macOS ask once for access. Until it is answered, ffmpeg blocks inside `open()`
  and the job sits at "cut N/M" with no CPU. `DGTLize.app` carries the usage strings, so the prompt
  names DGTLize. A server started from a shell (browser mode, the dev preview) asks on behalf of
  the terminal or Python instead, and the prompt is easy to miss. There is no timeout yet.
- **Half/double-time tempo.** Tempo comes from autocorrelation with a prior centred on 120 BPM. A
  75 BPM track reads as 150: cuts still land on beats, but the pacing doubles. A tempo override in
  the Song panel would fix it.
- 🟡 **No CI checks the vendored tokens against dgtl's canonical file.** dgtl's
  `core-release-gate.yml` doesn't run DGTLize's tests (they need ffmpeg and OpenCV on the runner and
  take about five minutes). `stfphen/dgtlize`'s own CI runs the suite on Ubuntu, but its two token-drift
  tests skip there because there is no dgtl checkout. Until one gate runs it, run the mirror's tests after
  every sync (nothing skipped) and `DGTL_REPO=~/dgtl …` upstream when `ui/dgtl-tokens.css` changes.
- **Timelines carry the cut, but not the reframe or the visualiser.** Since stfphen/dgtlize#1
  (2026-12-14) every cut is a hard cut and every shot has one constant speed. The `.otio`/FCP7 XML
  timelines place the original clips at their source in-points with that speed, so slow motion lines
  up. Only the 9:16 reframe and the optional visualiser exist in the MP4 alone. There are no longer
  speed ramps, punch-ins or grades to lose. The Sound controls survive too: the timelines point at
  the processed song, which an export copies in beside them. The Transition tab's moves
  (stfphen/dgtlize#3) are the exception by design: each exports as one MP4 with a `.json` of its clips
  and points, and no timeline.
- **Never run on Apple Silicon.** Everything so far ran on the owner's Intel Mac (macOS 15.7,
  Python 3.12). `build-app.sh` runs the repo's code in place and only works on the Mac that built it.
  Since stfphen/dgtlize#5 (2026-12-17), `native/build-dmg.sh` makes a self-contained DMG for another
  Mac. The Apple Silicon DMGs (0.1.0, sent to ELiXR for testing, and 0.2.0) have only been checked
  structurally: every binary is arm64, signed, linked only to macOS, and needs macOS 13. Their Intel
  twins, from the same script, ran: 0.1.0 passed all 123 tests on its bundled Python and ffmpeg, and
  0.2.0 made drafts and exported an edit, a montage and a motion graphic.
  ELiXR's report, or `~/.dgtlize/server.log`, is the first real run on that chip.
- **The DMG is signed ad hoc, not notarized.** Its notes make
  `xattr -dr com.apple.quarantine /Applications/DGTLize.app` the install step: otherwise macOS can stop
  the bundled Python and ffmpeg one by one. The System Settings "Open Anyway" route hasn't been
  tried on a quarantined copy. Notarizing needs a paid Developer ID.
- 🟡 **The DMG ships a GPL ffmpeg.** Martin Riedl's static 9.1 build includes libx264, which DGTLize
  uses for every MP4. That is fine for a tester; the notes credit it and point to its source. Before
  DGTLize is sold or handed out widely, either meet the GPL's source obligations or move to an LGPL
  build with VideoToolbox's H.264 encoder.
- **Motion graphics need a Chrome or a Playwright browser on the Mac** (stfphen/dgtlize#7, 2026-12-26).
  WebKit draws the live preview, but the export runs in a headless Chrome. Without one the Render button
  says so. A DMG given to someone else carries no browser, no word timing and no Claude, and shows no
  podcasts or articles: it starts from a script, or from a recording with its words pasted in, spaced
  evenly. Checked on 2026-12-27 by running the 0.2.0 DMG with an empty home folder.
- 🟡 **DGTLize's cast are real people, and nothing stops a video of them being made without their yes**
  (stfphen/dgtlize#11, 2026-12-27). The check names who is in it, but only as a note. Get each person's yes
  before posting one, and write it down.
- **The first time a motion project goes somewhere, the wait is long.** Ten scenes across the town, the
  tower and DGTL Rent took about 30 seconds to get ready on the owner's Intel Mac, with one freeze of about
  7 seconds. After that an edit takes under a second.
- ✅ **Fixed 2026-12-28 (stfphen/dgtlize#17, in the mirror since `b25d7e4`): DGTLize couldn't draw places from DGTL Camera's newest `main`.**
  The whole-Toronto map landed there on 2026-12-28 (its #28, `7e05eb6`). With it, any scene in a place stops with
  "Cannot read properties of undefined (reading 'forEach')", and four of DGTLize's tests fail wherever there is
  an up-to-date DGTL Camera checkout. `c5e88af` and earlier still draw. The owner's app holds its own copy
  (`97a4773`) and is unaffected until someone brings the universe in. The fix belongs in `stfphen/dgtlize`.
  The game had changed how it keeps its tree kinds; `ui/motion/world.js` now reads both shapes. In the mirror,
  all 22 Universe tests pass against a fresh clone of DGTL Camera at `7e05eb6`, and against `c5e88af`.
- ✅ **Fixed 2026-12-28 (stfphen/dgtlize#18, in the mirror since `b25d7e4`): a motion export could stop with "TypeError: Failed to fetch".** Three in a row did in the owner's app on
  2026-12-28 between 03:29 and 03:33, while the Mac was badly overloaded (load near 100, swap almost full).
  The next one, with the same cast, worked. The likely cause is one frame's upload failing with no second try;
  not reproduced yet.
  The cause was not the load. A shot with a remark to make ("something stands close to the lens") sent it before
  the first frame, and the receiving end in `dgtlize/motion/render.py` crashed on it, so every video with such a
  shot failed, every time, since 0.3.0. Since stfphen/dgtlize#19 a video that stops for another reason is also
  tried once more by itself.
- **DGTLize's window buttons overlap its logo.** Seen on 2026-12-27, not fixed.
- **Word timing needs a speech recogniser that is already on the Mac.** DGTLize finds one and downloads
  nothing. Without one, a recording's storyboard is written by hand against the timeline.
- **A motion project points at its voice and music by path**, like a montage does its clips. Moving or
  deleting a music file breaks the projects that use it. Journal voices are copied to
  `~/.dgtlize/journal/`, which is not part of the cache.
- **Face detection is OpenCV's frontal Haar cascade**, so profiles and small faces are missed; the
  crop then follows saliency.
