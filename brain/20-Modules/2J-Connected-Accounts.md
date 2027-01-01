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

## Status: step 1 of 6 is built (2027-01-01)

| Step | What | State |
|---|---|---|
| 1 | Tables, token vault, store, mock provider, one sync | **Built, tested. No route or page uses it yet.** |
| 2 | Connect flow: invite link, consent page, network sign-in, disconnect, deletion endpoints | Not started |
| 3 | Sync on connect and on a schedule | Not started (the sync function itself is in step 1) |
| 4 | Roster and creator pages in the Core shell | Not started |
| 5 | Brand report, only where the creator's consent covers sharing | Not started |
| 6 | Live test against Meta, then App Review | Not started; needs the owner |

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

Tables are in migration `017_connected_accounts.sql`; see [[13-Data-Model]].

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
- The consent wording, and which host serves the sign-in callback.
- Roles: view, connect, share and disconnect as separate capabilities, added with the first route.
- Posting, comments, messages, ads, and other networks (the `provider` column allows them).

## Verify
`cd platform && node --test tests/connections-*.test.js` (28).
