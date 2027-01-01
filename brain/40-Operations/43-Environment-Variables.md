---
title: 43 · Environment Variables
type: reference
tags: [ops]
status: stable
updated: 2027-01-01
source: .env.example, API_KEYS.md, GO_LIVE_PLAN.md
---

# Environment Variables

> **No secret values live in git.** `.env`, `.env.local`, `.env.*` are git-ignored; only
> `.env.example` (placeholders) is committed. Production values live only in the VPS
> `/opt/content-checkout-funnel/.env`. See [[44-Secrets-And-Rotation]].

## Database & identity
| Var | Powers | Notes |
|---|---|---|
| `POSTGRES_DB` / `POSTGRES_USER` / `POSTGRES_PASSWORD` | Private Postgres | Compose builds `DATABASE_URL` from these. Strong generated password (`openssl rand -base64 32`). |
| `DATABASE_URL` | App → Postgres | If unset, app uses JSON fallback (`data/app-store.json`) — local dev only. |
| `OWNER_EMAIL` / `OWNER_NAME` / `TEAM_NAME` | First owner | Used by `npm run create-owner`. |
| `TEAM_SLUG` | Owner's team | **MUST be `default`** so owner sees built-in tenants + funnel leads. [[15-Multi-Tenancy]] |
| `OWNER_PASSWORD` | One-time owner seed | Passed inline to `create-owner`; never written to `.env`. |
| `SESSION_SECRET` | Session signing | ⚠️ Referenced in docs but **not actually read by code yet** (security L2). |
| `PUBLIC_APP_URL` / `NEXT_PUBLIC_APP_URL` | App origin for OUTBOUND links | `https://dgtlmag.com`, moving to `https://os.dgtl.ltd`. See the App host section below — never use these for in-app redirects. |

## AI (API key only)
| Var | Powers | Notes |
|---|---|---|
| `ANTHROPIC_API_KEY` | Every Claude feature | The only Claude credential. `CLAUDE_CODE_OAUTH_TOKEN` is no longer read or forwarded (removed 2026-12-11). [[2B-AI-Backend]] |
| `LEAD_RESEARCH_MODEL` | Research model | default `claude-opus-4-8`. |
| `LEAD_RESEARCH_MAX_WEB_SEARCHES` | Cost cap | default `8`. |
| `OPENAI_API_KEY` (+ `OPENAI_MODEL`) | Optional LLM sales brief only | default model `gpt-4o-mini`; graceful fallback. [[24-Enrichment]] |

## Payments
`STRIPE_SECRET_KEY` (`sk_test_`/`sk_live_`), `STRIPE_WEBHOOK_SECRET` (`whsec_`), `STRIPE_PUBLISHABLE_KEY` (optional). [[27-Checkout-Payments]]

## Media library (all optional — defaults shown)
| Var | Powers | Notes |
|---|---|---|
| `MEDIA_STORAGE_PROVIDER` | Storage backend for uploads | default `local` (`public/uploads/`); S3 provider slots in later. [[2D-Portfolio-Media]] |
| `MEDIA_UPLOAD_DIR` | Local provider root override | default `<cwd>/public/uploads`; the test seam (mirrors `APP_STORE_PATH`). |
| `MEDIA_MAX_UPLOAD_BYTES` | Upload size cap | default 10 MB. |
| `YOUTUBE_API_KEY` | YouTube Data API v3 for resolving `@handle`//`user/` channel links in the hero-video picker | Optional — without it, resolution falls back to an SSRF-guarded fetch of the public channel page (works today; the API path is the stable one). `/c/` custom URLs always use the page fallback. [[2D-Portfolio-Media]] |

⚠️ Deploy: `next.config.mjs` uses `output:"standalone"` — `public/` is snapshotted at build, so runtime uploads need `public/uploads` mounted as a **volume** in the container until the S3 provider ships.

## Prospecting / email providers (the four exposed keys — rotate)
`RESEND_API_KEY` (outreach send), `GOOGLE_PLACES_API_KEY` (restrict to Places API + IP **37.27.198.189** — the allowlist still names the retired [retired-vps]),
`HUNTER_API_KEY` (Free=50/mo), `APOLLO_API_KEY`. Read in `lib/integrations/{resend,googlePlaces,hunter,apollo}.js`. [[44-Secrets-And-Rotation]]

## Outreach batch sending (2026-07-04)
- `RESEND_FROM` — verified Resend sender used as the default From when a queue item has no explicit sender. Real sending requires a domain verified in Resend (SPF/DKIM/DMARC) before any real prospect send.
- `OUTREACH_DRY_RUN=true` — forces the **mock** email provider for ALL sends (records `sent` + events + a `dryrun_*` id, no real email). Opt-in only; also settable per-campaign via `testMode`. Never auto in prod. `lib/integrations/{emailProvider,mockEmailProvider}.js`.
- `OUTREACH_CRON_TOKEN` — bearer token the scheduled-send drain requires. Host cron: `POST /api/cron/outreach/drain` with `Authorization: Bearer $OUTREACH_CRON_TOKEN` (constant-time check). See [[41-Deployment-Runbook]].
- `UNSUBSCRIBE_SECRET` — HMAC key for signed one-click unsubscribe links; falls back to `SESSION_SECRET`. `lib/outreach/unsubscribe.js`. [[26-Outreach]]

## DGTL Core Artifact worker (Stage 3)
| Var | Powers | Notes |
|---|---|---|
| `CORE_GENERATION_WORKER_TOKEN` | Service bearer authentication | Server-only; never expose to browser code. |
| `CORE_GENERATION_WORKER_TEAM_ID` | Worker team scope | Authoritative; request input cannot override it. |
| `CORE_GENERATION_WORKER_ID` | Stable worker actor | Used in leases and Activity. |
| `CORE_ARTIFACT_PREVIEW_ROOT` | Shared local/staging HTML preview root | Fixed-root hashed filenames; authenticated reads only. Defaults to OS temp for local rehearsal. |
| `DGTL_SOURCE_COMMIT` | Deployed skill/source baseline | Snapshotted on GenerationJob. |
| `CORE_ARTIFACT_PRODUCTION_DEPLOY_AUTHORIZED` | Reserved future release gate | Does **not** enable deployment alone; production adapters remain disabled in code. |

See [[2E-Artifact-Automation]] and `docs/operations/dgtl-artifact-worker-runbook.md`.

## DGTL Core Worklog bridge (Stage 4)
| Var | Powers | Notes |
|---|---|---|
| `CORE_WORKLOG_BASE_URL` | Worklog origin for the connector | Server-only, **no default** — unset means the bridge is off; production is never an implicit target. |
| `CORE_WORKLOG_EMAIL` / `CORE_WORKLOG_PASSWORD` | Dedicated Worklog integration account | Admin role required for project creation; Worklog revokes sessions on password change — rotate in step. Never reaches a browser. |
| `CORE_WORKLOG_TEAM_ID` | The one Core team the connector serves | Same server-owned team binding as the Stage 3 worker; unset fails closed for every team. |

See [[2F-Worklog-Bridge]] and `docs/architecture/dgtl-core-phase-4.md` (production setup section).

## DGTL.chat (Stage 6)
| Var | Powers | Notes |
|---|---|---|
| `CORE_CHAT_PROVIDER` | Chat model adapter selection | Unset = chat shows a bounded "not configured" state (platform unaffected). `deterministic` = rule-based adapter, no external calls — the CI/acceptance/demo mode. `anthropic` = the real provider through the shared transport (API-key path only). `disabled` = explicit off. |
| `CORE_CHAT_MODEL` | Model for the anthropic adapter | Defaults to `claude-sonnet-5`; only read when `CORE_CHAT_PROVIDER=anthropic`. Uses the existing `ANTHROPIC_API_KEY` — no other chat credential or endpoint exists. |

See [[2H-DGTL-Chat]] and `docs/architecture/dgtl-core-phase-6.md`.

## Google sign-in + DGTL Pass (Phase 1, 2026-10-01)

> Production reads only what `platform/docker-compose.yml` lists under `environment:`. Every
> variable below is listed there (tested by `tests/passes-production-config.test.js`). A new one
> must be added there too, or it is silently unset in production.
| Var | Powers | Notes |
|---|---|---|
| `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET` | Staff "Continue with Google" | Web OAuth client; unset = the button is hidden. Invite-only: only an active user with a team membership gets in |
| `GOOGLE_OAUTH_REDIRECT_ORIGINS` | Hosts the callback may land on | Comma list; defaults to `PUBLIC_APP_URL`. Register `<origin>/api/auth/google/callback` for each in Google Cloud |
| `OAUTH_STATE_SECRET` | Signs the 10-minute OAuth state cookie | ≥ 32 characters, server-only; shorter disables Google sign-in |
| `PASS_PUBLIC_BASE_URL` | Origin encoded in every pass QR | **Permanent once passes ship**; https; recommended `https://pass.dgtl.ltd` |
| `PASS_ALLOWED_SCAN_HOSTS` | Extra hosts the scanner accepts | Keep retired pass hosts here forever |
| `PASS_CREDENTIAL_SECRETS` / `PASS_CREDENTIAL_ACTIVE_KEY` | HMAC key(s) that derive pass credentials | `k1:<base64 ≥32 bytes>`; rotate by adding `k2` and switching the active key; never delete a key passes still reference. See [[44-Secrets-And-Rotation]] |
| `PASSES_DRY_RUN` | Mock pass email/SMS | `true` in staging and demos |
| `PASSES_DEFAULT_TIMEZONE` | Tenant timezone fallback | IANA name; a tenant's `passes.timeZone` wins |
| `WALLETWALLET_API_KEY` | Apple Wallet **without an Apple Developer account** (WalletWallet signs with its own Pass Type ID) | `ww_live_…`, server-only, `platform/.env` only. Free = 1,000 passes/month, preset colours + text. Malformed → config error at load |
| `WALLETWALLET_BRANDING` | `preset` (Free) / `full` (Pro: DGTL layout, tier face, strip art, icon, wordmark) | default `preset`; a plan refusal falls back to the free card and records why |
| `PASSKIT_TEAM_ID`, `PASSKIT_PASS_TYPE_ID`, `PASSKIT_SIGNER_CERT_B64`, `PASSKIT_SIGNER_KEY_B64`, `PASSKIT_SIGNER_KEY_PASSPHRASE`, `PASSKIT_WWDR_CERT_B64` | DGTL's own Apple certificate: the exact Wallet design | Written and checked by `npm run passkit:setup -- env`. Validated at load (key matches cert, UID/OU match, WWDR issued it, not expired). Secrets: back up the key, set a reminder for the expiry |
| `PASS_WALLET_PROVIDER` | `walletwallet` / `apple` | Unset: `apple` if the PASSKIT_* set is complete, else `walletwallet` if its key is set. `apple` = own certificate, Phase 5, recognised but not yet on |
| `TWILIO_MESSAGING_SERVICE_SID` | Pass SMS (Phase 4) through a Twilio Messaging Service | Passed through compose since 2026-10-02 |
| `NEXT_DEV_ALLOWED_ORIGINS` | Dev only: a phone on the Wi-Fi loading the dev server | Set by `npm run demo:passes`. A LAN `PASS_PUBLIC_BASE_URL` (http, private range) is accepted only outside production, and only that host's http QR codes scan |

## App host / canonical identity

`PUBLIC_APP_URL` and `NEXT_PUBLIC_APP_URL` are the app's identity for links that
**leave the process** — unsubscribe URLs baked into sent email, Stripe return
URLs, the telephony webhook fallback. They must never decide where a request
redirects *within* the app: several hosts share one deployment and the session
cookie is host-scoped, so an absolute redirect logs the operator out. Use
`lib/http/redirects.js` for that. Migration to `os.dgtl.ltd`:
`docs/operations/os-dgtl-ltd-migration-runbook.md`.

## Telephony
`TELEPHONY_PROVIDER` (`twilio` default; `mock`/`telnyx`), `TELEPHONY_WEBHOOK_BASE_URL` (byte-exact;
falls back to `NEXT_PUBLIC_APP_URL`), `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` (also signature verify),
reserved `TWILIO_API_KEY`/`TWILIO_API_SECRET`/`TWILIO_WEBHOOK_SECRET`, `DEFAULT_COUNTRY_CODE=CA`,
`DEFAULT_TIMEZONE=America/Toronto`, `DEEPGRAM_API_KEY`, `DEEPGRAM_MODEL` (default `nova-3`),
`TELEPHONY_ALLOW_MOCK=1` (auto-mock). [[28-Telephony]]

## Status snapshot (from API_KEYS.md)
- **Present in local `.env`:** the four provider keys (Resend/Google/Hunter/Apollo), `DATABASE_URL`.
- **Empty / you must provide:** Stripe keys (required for live checkout), OpenAI (optional).
- **On VPS:** re-add all provider keys; verify Resend sender/domain.

Up: [[40-Operations-MOC]]

## Connected accounts (creator sign-in) — see [[2J-Connected-Accounts]]
| Variable | Needed | What |
|---|---|---|
| `CONNECTION_TOKEN_KEYS` | Yes | `<keyId>:<base64 of 32 bytes>`, comma-separated. Seals every stored network token. Losing a key makes its tokens unreadable: creators sign in again. |
| `CONNECTION_TOKEN_ACTIVE_KEY` | With two or more keys | Which key new tokens are sealed with. |
| `CREATOR_SESSION_SECRET` | Yes (or `OAUTH_STATE_SECRET`) | Signs the creator session and the sign-in state cookie. 32+ characters. |
| `CONNECTIONS_PUBLIC_URL` | In production (or `PUBLIC_APP_URL`) | The address creators sign in at. Its `/api/connect/<network>/callback` must be registered with each network. Never taken from the Host header. |
| `CONNECTIONS_DEFAULT_TENANT` | No | Where a bare `/join` goes on a domain no tenant claims. |
| `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` | For TikTok | From the TikTok developer app. The secret also checks webhook signatures. |
| `CONNECTIONS_MOCK_PROVIDER` | No | `true` offers a fixture network in development. Ignored in production. |
