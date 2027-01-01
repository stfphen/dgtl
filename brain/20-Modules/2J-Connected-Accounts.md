---
title: 2J · Connected accounts (creator sign-in, TikTok, creative summary)
type: module
tags: [module, creators, oauth, tiktok, connections]
status: in-build
updated: 2027-01-01
---

# Connected accounts

## Purpose
A creator signs in with the network they post on. That one step is their account on the platform
and the connection to their data: no password and no form. The team then sees a creative summary
of that creator (who they are, their numbers, how they post, what performs), and the creator sees
the same thing on their own page and can disconnect.

**Read-only in this phase.** Nothing here posts, messages, comments or advertises, and no write
permission is asked of any network. The owner chose read-only first on 2027-01-01.

## Where it lives
- Engine: `platform/lib/connections/` (`store.js`, `vault.js`, `sync.js`, `summary.js`,
  `consent.js`, `session.js`, `config.js`, `capabilities.js`, `metrics.js`, `providers/`).
- Schema: `migrations/017_connected_accounts.sql`.
- Creator pages: `app/(creator)/join/[slug]` (the one sign-in page) and `app/(creator)/creator`.
- Staff pages: `app/(core)/creators` and `app/(core)/creators/[id]`, in the Grow group of the nav.
- Routes: `app/api/connect/…`, `app/api/webhooks/tiktok`, `app/api/core/creators/connections/[id]`.
- The summary both sides see: `components/creators/CreatorSummary.jsx` + `app/creator-summary.css`.

## How sign-in works
1. Any point in a funnel links to `/join/<tenant slug>` (add `?from=<name>` to record which link
   worked). The page shows the consent words from `consent.js` and one button per network.
2. The form posts to `/api/connect/<network>/start`. It refuses without the consent box, mints a
   state, and stores it with what was ticked in a signed ten-minute cookie (`dgtl_connect_tx`).
3. The network sends the browser to `/api/connect/<network>/callback`. State is checked against
   the cookie, the code is traded for tokens, and `recordConnection()` stores the account, the
   sealed tokens and a consent row in one transaction. A new account gets a new creator
   (`origin = 'self'`); a returning account signs back in to its own.
4. The account is read once, straight away (`syncConnection`), so the summary is full when the
   creator's page opens.
5. The creator gets their own session cookie (`dgtl_creator`, signed, 30 days). It names a creator,
   never a user, and no staff guard reads it. Staff sign-in is unchanged: still no self-signup.

## Rules the code keeps
- **Tenant-generic.** A creator, a connection and every row belong to a team and a tenant. The
  join page shows the tenant's name; DGTL appears once as "Powered by".
- **Tokens** are sealed with AES-256-GCM (`CONNECTION_TOKEN_KEYS`), bound to their connection,
  network and purpose, and leave `store.js` only through `withConnectionToken()`. No view, list,
  log line or error carries one. Access tokens near expiry are refreshed and the rotated pair kept.
- **Consent is proof.** A consent row keeps the capabilities, the wording's version and the
  SHA-256 of the words shown. Change a word in `consent.js` and bump `CONSENT_VERSION`.
  Showing numbers to a brand (`insights.share`) is a separate, optional tick.
- **Disconnect deletes.** The network is told first (`disconnect.js`, refreshing a stale token), then
  the tokens, profile, every post and every number go in one transaction. The creator's name, the
  account id and the consent row (marked withdrawn) stay; someone who returns is the same creator. A creator can do it from their page, staff
  with an approval role can do it, and TikTok's `authorization.removed` webhook does it too.
- **No creator media.** The platform keeps links, captions and numbers. It never asks a network
  for a picture or a video file, and the tests check the TikTok requests for that.
- **Numbers are never estimated.** The summary is the network's own figures or arithmetic on
  them, and says how many posts its averages come from. Missing is a dash.

## Networks
| Network | State | Notes |
|---|---|---|
| TikTok | Built, not yet run against TikTok | Login Kit for Web + Display API v2. Scopes `user.info.basic`, `user.info.profile`, `user.info.stats`, `video.list`. Gives profile, follower/following/like/video counts, and each public video's views, likes, comments and shares. No reach, watch time, audience breakdown or follower history: growth comes from this platform's daily snapshots. Needs `TIKTOK_CLIENT_KEY` and `TIKTOK_CLIENT_SECRET`. |
| Instagram | Not built | The schema accepts it. Waits on the Meta app's Business Verification and App Review. |
| Mock | Built | A fixture network for development and tests (`CONNECTIONS_MOCK_PROVIDER=true`). Never offered when `NODE_ENV=production`. |

## Before TikTok works for real creators
The owner's steps, in order, are in `docs/operations/tiktok-app-runbook.md`: deploy, DNS for
`creators.dgtlgroup.io`, the app, the sandbox, server keys, review.

**Open question before submitting:** TikTok's Developer Terms 3(h) forbid using its data to build
"profiles, databases, or similar records on any individual", and do not say a creator's consent is
enough. The owner needs a lawyer's or TikTok's answer.

**Sign-in lives on one host.** The state cookie is host-scoped and networks return to
`CONNECTIONS_PUBLIC_URL`, so a join page opened on any other host redirects there, and Core's join
links are absolute. The host serves creator pages only (`docker-compose.yml`, `dgtlcreators`).

## Known gaps
- No scheduled re-read yet: numbers refresh at sign-in and when staff press "Read again now".
- No audit row for a creator's own actions (the audit log is keyed to staff users); the consent
  row and the connection's `revoke_reason` are the record.
- TikTok's terms restrict building profiles of individuals and selling data. This module shows a
  creator's own data to the team they agreed to share it with; do not extend it to people who
  have not connected.

## Tests
`tests/connections-store.test.js`, `tests/connections-tiktok.test.js`,
`tests/connections-flow.test.js` (the whole sign-in through the real route handlers),
`tests/connections-production-config.test.js` (server settings, the creator host, one sign-in host).
