---
title: 2J · Connected accounts (creators' social accounts)
type: module
tags: [module, creators, instagram, analytics]
status: in-build
updated: 2027-01-01
---

# Connected accounts

## Purpose
A tenant's creators connect a social account, and the platform reads that account's posts and
numbers with the creator's consent: a roster view for staff, and a report a brand can be shown.
It is a **platform module** and tenant-generic. DGTL's talent roster is its first user, and
nothing in the code names that roster or one network.

**Read-only in this phase.** The owner chose on 2027-01-01 to build connect, content and
analytics first. Posting, comments, messages and ads are later decisions, each with its own
consent and its own review by the network. See [[52-Decision-Log]].

## Status: steps 1 and 2 of 6 are built (2027-01-01)

| Step | What | State |
|---|---|---|
| 1 | Tables, token vault, store, mock provider, one sync | **Built, tested** |
| 2 | Connect flow: invite link, consent page, sign-in, disconnect, roles | **Built, tested, on the mock network only.** Staff use the API routes; there is no staff page until step 4 |
| 3 | Sync on a schedule | Not started. A first read already runs when a creator connects |
| 4 | Roster and creator pages in the Core shell | Not started |
| 5 | Brand report, only where the creator's consent covers sharing | Not started |
| 6 | The real Instagram provider, Meta's deauthorize and data-deletion callbacks, a live test, then App Review | Not started; needs the owner |

## The parts (`platform/lib/connections/`)

| File | What |
|---|---|
| `vault.js` | Seals and opens access tokens: AES-256-GCM, key from `CONNECTION_TOKEN_KEYS`, bound to the connection's id and provider. Key rotation by re-sealing |
| `store.js` | Creators, connections, consents, posts and daily numbers. Postgres only |
| `capabilities.js` | What a creator can agree to: `content.read`, `insights.read`, `insights.share` |
| `metrics.js` | Provider-neutral metric names, and the gate that drops anything else a provider returns |
| `providers/index.js` | The provider contract and registry. The contract has no call that writes |
| `providers/mock.js` | Fixture data behind that contract, repeatable from the account id. Pages and tests run on it |
| `sync.js` | One read of one account: open the token, ask the provider, store the day's snapshot |
| `flow.js` | Link tokens and their hashes, the signed sign-in cookie, which providers a deployment offers, where links point |
| `consent.js` | The words a creator agrees to, and `CONSENT_VERSION` |
| `http.js` | Route plumbing: the error shape, readiness checks, the audit line |

Tables are in migrations `017_connected_accounts.sql` and `018_connection_invites.sql`; see [[13-Data-Model]].

## The connect flow (step 2)

1. Staff add a creator (`POST /api/admin/creators`) and make an invite (`POST /api/admin/creators/invite`)
   for one network and a set of capabilities. The response holds the link, once.
2. The creator opens `/connect/<token>`: what the tenant will be able to do, what it never will,
   and a box to tick. `POST /api/connect/start` refuses without the tick.
3. They sign in at the network. On the mock that is `/connect/mock-signin`, a page of ours.
4. `GET /api/connect/callback` checks the signed 10-minute cookie and its state, then in one
   transaction uses the invite up, seals the token, records the consent and mints the manage link.
   A first read runs straight after; the connection stands if that read fails.
5. The creator lands on `/connect/manage/<token>` and is told to save the address. Disconnect is
   there (`POST /api/connect/disconnect`). Staff can also disconnect
   (`POST /api/admin/connections/action`), or cancel an unused invite.

| Capability | Who | What |
|---|---|---|
| `roster.view` | owner, admin, sales, viewer | See creators and their connections |
| `roster.connect` | owner, admin, sales | Add a creator, make or cancel an invite |
| `roster.disconnect` | owner, admin | Disconnect an account, which deletes what was read |
| `roster.share` | owner, admin | Show numbers to a brand. Nothing uses it until step 5 |

Every staff action writes an audit line. The public routes are rate limited per address, answer a
bad link with a plain 404, and never put a token in an address sent to the network.

## Rules the module keeps
- **Team scope on every query.** A row from another team does not exist, whatever id is asked for.
- **A token leaves the vault in one place**, `withConnectionToken()`. No view, list or error carries
  one, sealed or not. A stored error has the token scrubbed out.
- **No connection without consent**, written in the same transaction, with a hash of the words shown.
- **A sync reads only what was agreed to.** Without `insights.read` the provider is never asked for numbers.
- **Links, captions and numbers only.** `creator_media` has no column for a file.
- **A disconnect deletes** the token and everything read with it. The connection row and the
  consent stay as the record, and the consent is marked withdrawn.
- **The mock is the acceptance authority.** CI never depends on a live network.
- **A link is stored as a hash.** Nobody, staff included, can read an invite or manage link back out.
- **An invite works once and decides the grants.** Nothing the browser sends can widen them.
- **The consent on record is the statement the page showed**, by hash and version, naming the tenant.
- **The mock network is off in production** unless `CONNECTIONS_MOCK_PROVIDER=true`.

## What Meta allows (checked 2027-01-01, from Meta's developer docs)
- Unified Login is the recommended route: no Facebook Page, a token that does not expire by
  default, a business portfolio required. Whether sign-in creates a portfolio for a creator
  without one is not stated; step 6 tests it.
- Accounts without a role on the Meta app need Advanced Access: App Review and Business
  Verification. Read permissions are `instagram_basic` and `instagram_manage_insights`.
- Sharing a creator's numbers with a third party needs the creator's express consent, with proof kept.
- Since 2026-07-30 Meta omits the video file for posts with licensed audio. This module never
  stores media, so it is unaffected.

## Not built, and not decided
- Whether the roster gets its own Meta app, separate from the one DGTL posts its own accounts with.
- The consent wording in `consent.js` is a draft for the owner to approve. Which host serves the
  sign-in callback for Meta is open (`CONNECT_PUBLIC_BASE_URL`).
- A creator who loses their manage link needs a new invite or a staff disconnect. Emailing the
  link is not built.
- Posting, comments, messages, ads, and other networks (the `provider` column allows them).

## Verify
`cd platform && node --test tests/connections-*.test.js` (47). The creator's pages have not been
opened in a browser yet: that needs a Postgres, and the tests call the routes directly.
