# Culture Engine: Claude Instructions

A local Mac app for one person on one Mac. A native window (`native/`) wraps a local Node server
(`server/server.mjs`), with a PGlite database in `~/.culture-engine`. Read `README.md` first.

## This repository is the Culture Engine's home

`stfphen/culture-engine` has been authoritative since 2026-12-12. The DGTL monorepo
(`stfphen/dgtl`) keeps a mirror at `apps/culture-engine`, refreshed from here by dgtl's
`tools/sync-culture-engine.sh`.

**If you are reading this inside the dgtl monorepo, you are in the mirror.** Make the change in a
clone of `stfphen/culture-engine`, then sync the mirror in a dgtl PR. Never edit the mirror
first: the next sync overwrites it.

## Rules

- **Never commit a key.** These are gitignored, and only `.env.example` ships, with placeholders:
  - the Anthropic key (`.env` or `api-key.txt`);
  - the Unsplash key (`~/.culture-engine/unsplash-key.txt` or `.env`);
  - `oauth-token.txt`.
- **A Claude subscription stays personal and local.** The Chat tab runs on the owner's own Claude
  sign-in through the Agent SDK (`lib/chat.js`). Anthropic does not allow third-party products to
  offer claude.ai login or its usage limits. So this path never moves to a hosted server, a
  tenant-facing product or the DGTL platform. It must keep stripping every API-key variable and
  stay limited to web search; `tests/chat.test.js` pins both.
- **The MCP server (`mcp/`) drives the running app through a per-launch token.** The app writes it to
  `~/.culture-engine/mcp.json` (mode 0600). Never copy that file into the repo or into an MCP config.
- **Vendored code is kept in step by hand.** `lib/vendor/` and parts of `ui/` are copies of DGTL
  platform and brand-kit files: the SSRF guard, zip, brand kit, Core CSS and tokens. Never import
  from a dgtl checkout. The two token-drift tests in `tests/culture-settings.test.js` compare the
  copies with the canonical files. They run when `DGTL_REPO` points at a dgtl checkout, or in the
  mirror, and skip otherwise.
- **Brand: tokens only.** Black and gold (`#F0CF50`), Manrope. The app's own stylesheets carry no
  hex literals: they reference `ui/dgtl-tokens.css`, and a test enforces this.
- **Desks are config, and the engine's defaults stay brand-free.** A desk is a module in
  `profiles/` that opts in to its own templates and its own call-to-action and closing lines. A test
  checks that a new desk inherits no DGTL wording.
- **Never test against the live app.** It serves 127.0.0.1:8791 with its data in `~/.culture-engine`.
  Use `npm run dev`, which serves 8792 with its data in `.culture-engine/` here.

## Before marking work complete

Report the exact commands and their output:

- `npm test`, with the pass count. The two token-drift tests skip unless `DGTL_REPO` is set; run
  `DGTL_REPO=~/dgtl npm test` when you change `lib/vendor/` or `ui/dgtl-tokens.css`.
- For a UI or `native/` change, also run `npm run build:app` and open the app.
