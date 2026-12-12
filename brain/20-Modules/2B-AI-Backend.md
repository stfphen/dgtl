---
title: 2B · AI Backend (Claude transport)
type: module
tags: [module, ai]
status: stable
updated: 2026-12-11
source: platform/lib/ai/claudeBackend.js
---

# AI Backend (Claude transport)

## Purpose
Shared Claude transport used by all AI features: Tenant Builder ([[2A-Tenant-Builder]]), Deep Research
([[25-Lead-Research-AI]]), Fill Missing, account research ([[2C-Enterprise-Prospecting]]), call summaries
([[28-Telephony]]) and the DGTL.chat Anthropic adapter. Optional OpenAI powers
only the enrichment sales brief ([[24-Enrichment]]).

## Key files (`lib/ai/`)
- `claudeBackend.js` — the transport. `aiMode`, `aiNotConfiguredError`, `createApiKeyClient`, `runWebResearch`, `generateJson`, `runChatToolTurn`. `DEFAULT_MODEL = LEAD_RESEARCH_MODEL || "claude-opus-4-8"`.
- `aiParse.js` — `isPlainObject`, `str`, `extractText`, `parseModelJson`, `collectCitations`.

## Billing: API key only (since 2026-12-11)
**The platform runs on `ANTHROPIC_API_KEY` and nothing else, hosted or local.** It never runs on a
Claude subscription: Anthropic's Agent SDK docs say third-party products may not offer claude.ai login
or its usage limits without prior approval, and every AI call here serves a tenant or a hosted admin
(call summaries run off the Twilio webhook on every tenant's calls). Decision: [[52-Decision-Log]]
2026-12-11. Until then the platform preferred `CLAUDE_CODE_OAUTH_TOKEN` through
`@anthropic-ai/claude-agent-sdk` (decision 2026-06, superseded); that path, the dependency and the
token's compose/VPS-template lines are gone.

- `aiMode()` → **"apiKey"** when `ANTHROPIC_API_KEY` is set, else **"off"** (clean `AiNotConfigured`
  error, features disabled, app still runs). `CLAUDE_CODE_OAUTH_TOKEN` is ignored; if it is set with
  no key the server logs one warning saying AI is off.
- `createApiKeyClient()` is the only place a client is built. It passes the key explicitly and pins
  `authToken: null`, so the SDK cannot fall back to `ANTHROPIC_AUTH_TOKEN` or a credential profile.
- Pinned by `tests/ai-backend-api-key-only.test.js`: a token alone leaves AI off, the client never
  carries a bearer token, no source imports the Agent SDK, and neither `docker-compose.yml` nor the
  VPS env template forwards the token.
- A personal Claude subscription belongs only in a local app on the owner's own Mac (the Culture
  Engine Chat tab, PR #56), never in `platform/`.

## Status (2026-12-11)
Code no longer reads the token. **Ops still to do (owner), in this order:** set `ANTHROPIC_API_KEY`
in the VPS `.env` *before* deploying this change (otherwise every AI feature reports "not configured"
the moment the container restarts), remove the `CLAUDE_CODE_OAUTH_TOKEN` line that was put there on
2026-07-02, recreate the container, and revoke that token. Secrets never go in git; `.env*` is
gitignored.

## Cost controls
- `LEAD_RESEARCH_MODEL` (default `claude-opus-4-8`).
- `LEAD_RESEARCH_MAX_WEB_SEARCHES` (default `8`).
- Research route `maxDuration = 120`.
- Tenant Builder model is hardcoded (no override).

## OpenAI (optional, separate)
`OPENAI_API_KEY` (+ `OPENAI_MODEL` default `gpt-4o-mini`) powers only `lib/enrichment/llmBrief.js`;
silently falls back to the deterministic brief if unset.

## Go-live (Phase 4)
Set `ANTHROPIC_API_KEY`, recreate the container, smoke-test one Deep Research + one Tenant Builder
in `/admin`. See [[42-Go-Live-Plan]].

## Related
[[25-Lead-Research-AI]] · [[2A-Tenant-Builder]] · [[24-Enrichment]] · [[28-Telephony]] · [[43-Environment-Variables]]

Up: [[20-Modules-MOC]]
