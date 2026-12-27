---
tags: [reference, domains, hosting]
updated: 2026-12-27
---

# 65 · Domain Fleet & Hosting Map

The registrar portfolio, where each domain routes, and how its site deploys.
Source: the DGTL Web Architecture & Domain Map (2 Aug 2026, from repo @8bb1aac)
reconciled with the 3–4 Aug creator-intake deployment sessions. This note is
the working inventory for the Hostinger fleet build-out — update it as domains
move, sites attach, and locks expire.

## Hosting split (decided 2026-08-04)

- **Hetzner VPS `37.27.198.189`** (Coolify/Traefik): everything dynamic or
  already live — the platform on dgtlmag.com (+ tenant/pitch/funding subs),
  the Influence Journal on dgtlinfluence.com, DGTL OS, deploy portal.
- **Hostinger shared "Business" plan** (account `u111775448`, the *hosting*
  account): the static/light fleet — creator intake + the ten new `dgtl.*`
  placeholder properties. Human-click ceiling applies (site creation, domain
  attach, SSL, DB creation = hPanel only); deploys/DNS/DB automate after
  (see [[65-Domain-Fleet#Deploy pipeline]]).
- The **old Hostinger VPS is retired** — its IP must not appear in any doc;
  historical references are scrubbed to `[retired-vps]`.

## Registrar portfolio

Expiry/renewal as read 2026-08-02 — **verify after fixing auto-renewals.**

| Domain | Tier · role (map) | Expires | Auto-renew | Today | Plan |
|---|---|---|---|---|---|
| **dgtlmag.com** | 2 · Platform | **2026-08-28** | **OFF — CRITICAL** | Platform app, admin, Stripe/Twilio webhooks, 5 tenant subs, `pitch.*` (still serving existing pitches), `deploy.*` (legacy portal hostname) | Stays on VPS. **Renew multi-year NOW** — the 2026-08-25 portal merge kept `pitch.dgtlmag.com` live rather than migrating its slugs, so client pitch links already sent die with this domain. |
| dgtlgroup.io | 1 · Brand hub | — | — | Live HELI-built marketing site | ⚠ Do NOT point at VPS — tenant-config collision (map finding). |
| dgtlinfluence.com | 3 · Publishing | 2027-01-17 | OFF | Journal (VPS); `join` sub → Hostinger intake | Turn auto-renew on. Root stays on VPS. |
| join.dgtlinfluence.com | — · Retired | (sub) | — | Dead: its DNS still points at Hostinger, but no site answers (2026-12-27) | Replaced by `dgtl.press`. Nothing in the repo links it any more except old briefs. |
| **dgtl.press** | 3 · Intake funnel | 2027-08-03 | — | Live on Hostinger: `apps/creator-intake/site`, auto-deployed from `deploy/creator-intake` since 2026-12-27 | The permanent address (owner, 2026-12-27). The form refuses applications until `APP_URL` is fixed on the server, see [[53-Known-Issues]]. |
| on-homedecor.com | 5 · Client | 2028-01-22 | OFF | Paying client tenant host | Turn auto-renew on. |
| polishstone.ca / .com | 5 · Client | — | — | Client site in `sites/polishstone/` | Candidate for Hostinger fleet. |
| dgtlneon.com | — | 2026-10-02 | OFF | Unrouted | Decide keep/lapse before Oct. |
| dgtlai.io | — | — | on | Live 2026-12-23: `sites/dgtl-suite` on Hostinger (static) | DGTL Software suite site. Domain held in another Hostinger account. Auto-deploys from `deploy/site-dgtl-suite` on merge. |
| dgtlmedia.io | — | — | — | Live: DGTL Studios, a 3D studio room whose software shelf links to `dgtlai.io` (seen live 2026-12-24) | Keep. The `pitch.dgtlmedia.io` addresses are a separate matter. |
| dgtl.ltd | 0 · Corporate umbrella | — | on | The umbrella domain, three roles: **`os.dgtl.ltd`** is the DGTL OS canonical host (routed in `platform/docker-compose.yml`; cutover runbook `docs/operations/os-dgtl-ltd-migration-runbook.md`), **`deploy.dgtl.ltd`** is the publish portal (`deploy/publish-portal`), **`pitch.dgtl.ltd/<slug>/`** is corporate pitches (`deploy/publish-host`) — the replacement for `pitch.dgtlmag.com`. Apex stays the corporate placeholder. | VPS/Coolify — A records `os` + `deploy` + `pitch` → VPS. Apex: placeholder → `sites/dgtl-ltd/`. |
| dgtl.chat | 2 · Platform | — | on | **LIVE — DGTL OS internal alpha** on the VPS; stays as the OS/assistant entry point after the os.dgtl.ltd cutover | No placeholder site; the domain serves the app. |
| dgtl.wiki | 3 · Publishing | — | on | Live on Hostinger: the DGTL Tower, one page (seen live 2026-12-27) | Source is `tower.html` and `wiki/` in `stfphen/artist-sites`. |
| dgtl.gallery | 3 · Publishing | — | on | Apex = placeholder site on Hostinger (`2.57.91.91`); **`shoots.dgtl.gallery/<slug>/`** = shoot galleries on the VPS (`deploy/publish-host`) | Apex stays on Hostinger — do NOT repoint it. |
| dgtl.pics | 3 · Publishing | — | on | Apex = DGTL Arcade, live on Hostinger from `stfphen/dgtl-camera`; **`sets.dgtl.pics/<slug>/`** = photo sets on the VPS (`deploy/publish-host`) | Apex stays on Hostinger — do NOT repoint it. |
| dgtl.mov | 3 · Publishing | — | on | Apex = live site on the VPS; **`watch.dgtl.mov/<slug>/`** = video pages (`deploy/publish-host`); **`downloads.dgtl.mov`** = app installers for `sites/dgtl-suite` (live 2026-12-23; holds every version published for DGTLize, ClipVault, Sample Forge, DGTL Remix, Slate and Culture Engine) | Apex already serves — do NOT repoint it. |
| dgtl.report | 3 · Publishing | — | on | **Client reporting host** (`deploy/report-host`): status reports at `dgtl.report/<slug>/`, audits at `audit.dgtl.report/<slug>/`. Publishing moved to `deploy.dgtl.ltd` on 2026-08-25; `deploy.dgtl.report` is a legacy hostname on the same container. | VPS/Coolify — A records apex+www+audit+deploy → VPS. Live and verified 2026-08-25. |
| dgtl.rent | 4 · Commercial | — | on | Live on Hostinger: "DGTL.rent — see it before you book it", one page (seen live 2026-12-27); `501.dgtl.rent` is its tile inspector tool | Source repo not recorded here. |
| dgtl.college | 4 · Commercial | — | on | New, locked | Placeholder → `sites/dgtl-college/` |
| dgtl.at | 4 · Commercial | — | on | New, locked | Placeholder → `sites/dgtl-at/` |

## Placeholder builds

One brief per new domain in `sites/_briefs/<slug>.md` (shared rules in
`sites/_briefs/README.md`) — each hands one agent one `/dgtl-brand-kit` page
into `sites/<slug>/`, branch `feat/site-<slug>`. Honesty constraint: undefined
business lines get teaser copy, nothing invented.

## Publishing portal (2026-08-25)

One portal at **`deploy.dgtl.ltd`** publishes to every static destination, with a single
`DEPLOY_TOKEN`. Destinations are declared in `deploy/publish-portal/targets.json`, not in code.
It supersedes the separate `deploy.dgtlmag.com` and `deploy.dgtl.report` portals, which are now
legacy hostnames on the same container (served, not redirected — a 301 would break POSTs).
Only `pitch.dgtlmag.com` publishes a public index of its slugs; everything else is private-by-URL.
See `deploy/publish-portal/README.md`.

## Deploy pipeline

`.github/workflows/deploy-sites.yml` splits every `sites/<name>/` folder (and
`apps/creator-intake/site/`) into a `deploy/…` branch on each push to main;
Hostinger's per-site Git deployment pulls it via webhook. Full hookup runbook:
`sites/_briefs/DEPLOY-PIPELINE.md`. Secrets never ride the pipeline — per-site
`.env` lives above the webroot, uploaded once by hand.

## Google Search Console (2026-12-27)

Except where a row says otherwise, these are Domain properties under the owner's Google account.
Each has one `google-site-verification` TXT record at `@`. **Leave it there: removing it drops the
property.**

| Domain | Sitemap |
|---|---|
| dgtlinfluence.com | `https://dgtlinfluence.com/sitemap.xml`, written by `tools/build-journal.py` |
| dgtl.rent | `https://dgtl.rent/sitemap.xml` (one page) |
| dgtlai.io | `sites/dgtl-suite/sitemap.xml`, by hand: add a row for every new page |
| dgtlmedia.io | One indexable page; every other page is noindex. Source: `stfphen/artist-sites` |
| dgtl.pics | None. The home page was already indexed; `/camera/` was requested in URL Inspection |
| dgtl.wiki | None. Its one page was already indexed |
| dgtl.press | `apps/creator-intake/site/sitemap.xml` (the home page only: the application pages are noindex and `terms.html` is an unreviewed draft) |
| dgtl.mov | `https://dgtl.mov/sitemap.xml` (7 pages). A URL-prefix property for `https://dgtl.mov/`, verified by the file `googlef9668f91b98ac7f1.html` and not by DNS: keep that file. Source: the branch `claude/clipvault-web-funnel-4e8225` in `stfphen/dgtl-mov`, published by hand. Never deploy that repo's `main` there: it is behind and has no `/early-access/` |
| k6visuals.com | `https://k6visuals.com/sitemap.xml` (15 pages) |
| tezzy.ca | `https://tezzy.ca/sitemap.xml` (6 pages) |
| on-homedecor.com | `https://www.on-homedecor.com/sitemap.xml` (46 pages; the same list without `www` was already there). A second TXT record belongs to another Google user: keep both |
| 5a1ive.com | None. Its home page was already indexed; a recrawl was requested |

Not in this account: **dgtlgroup.io**. On 2026-12-27 its `/sitemap.xml`, `/book-a-call` and `/admin` all
answered 500; the pages that load are cached copies. It is on a Hostinger account the connector cannot
reach, and it already carries another `google-site-verification` record.

## Day-of-unlock batch runbook (per domain, ~4 min)

1. Move domain into the hosting account (internal move; zone intact, no downtime).
2. hPanel: add website + connect domain → PHP version → SSL auto-issues.
3. Advanced → GIT: repo `https://github.com/stfphen/dgtl`, branch
   `deploy/site-<slug>`, dir empty → clone → add hPanel webhook URL to GitHub.
4. (Dynamic sites only) create DB + Remote MySQL, upload `.env` above webroot.
5. Record SFTP/DB/webhook credentials here ↓.

## Credential inventory (fill as sites attach)

| Site | SFTP user | DB | Webhook added | Notes |
|---|---|---|---|---|
| creator-intake (temp domain) | u111775448 (SSH `nologin` — support ticket pending) | u111775448_join_dgtl / u111775448_dgtl | not yet | `.env` above webroot; SMTP + R2 pending |

Up: [[60-Reference-MOC]] · Related: [[64-External-Services]], [[41-Deployment-Runbook]]
