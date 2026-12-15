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
  - the Pexels, Pixabay and Smithsonian keys (`~/.culture-engine/<name>-key.txt` or `.env`;
    `*-key.txt` is gitignored);
  - `oauth-token.txt`.
- **A Claude subscription stays personal and local.** The Chat tab runs on the owner's own Claude
  sign-in through the Agent SDK (`lib/chat.js`). Anthropic does not allow third-party products to
  offer claude.ai login or its usage limits. So this path never moves to a hosted server, a
  tenant-facing product or the DGTL platform. It must keep stripping every API-key variable and
  stay limited to web search; `tests/chat.test.js` pins both.
- **The MCP server (`mcp/`) drives the running app through a per-launch token.** The app writes it to
  `~/.culture-engine/mcp.json` (mode 0600). Never copy that file into the repo or into an MCP config.
- **The browser extension (`extension/`) has its own token, and it opens two routes only.** The
  token lives in `~/.culture-engine/capture-token.txt` (0600). It opens `GET /api/capture/desks`
  and `POST /api/capture`, nothing else, and the extension's origin is refused on every other
  route. Never commit the token file or a pairing code.
  - Keep the extension's reach where it is: `activeTab`, no content scripts on every page, and
    host access to `127.0.0.1` / `localhost` only.
  - A captured image is a reference, never drawn into a graphic.
- **A video link is read, never downloaded (`lib/video.js`).** One read per pasted link, through
  the SSRF guard: the platform's oEmbed answer and the public page's own metadata. Never a sign-in,
  never a crawl of an account, never the video file, and no copy that describes footage nobody read.
  - The cover frame is the only media fetched, and it is drawn only when the person importing asks
    for it. It then carries the creator's credit and the rights note that it is not licensed. Keep
    it off by default.
  - Only the caption as read from the platform is quoted as the creator's words, never typed text.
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
