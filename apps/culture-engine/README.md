# Culture Engine

Research what moved in a desk's lane, score it for that desk's audience, and turn the best of it
into on-brand graphics with captions per platform. Every graphic waits in a review queue; approved
ones export as a ZIP of PNGs, captions and a manifest. Nothing posts itself: an approved graphic
goes to a social account only when you click Post (see Posting).

A **local Mac app**: one person, one Mac, no sign-in, no server to host. It used to be the
`/culture` module of the DGTL Growth Platform (PR #51). It was taken out of `platform/` on
2026-12-11, and on 2026-12-12 into this repository, `stfphen/culture-engine`, which is now its home.
The DGTL monorepo keeps a mirror at `apps/culture-engine`: change the code here, then refresh the
mirror (dgtl's `tools/sync-culture-engine.sh`), never the other way round. It is built the same way
as ClipVault: a native window (`native/CultureEngineApp.swift`) around a local Node server
(`server/server.mjs`).

## Run it

```bash
git clone https://github.com/stfphen/culture-engine.git && cd culture-engine
npm install
npm run build:app          # builds "Culture Engine.app" here (gitignored)
open "Culture Engine.app"
```

Needs Node 22.9+ and the Xcode Command Line Tools (`xcode-select --install`). The app runs this
folder's code in place and remembers where it is and which `node` built it, so after a `git pull`
or moving the folder, run `npm run build:app` again. Drag the app to the Dock if you like; don't
copy the repo into `/Applications`.

Without the app: `./start.command` (or `npm start`) and open http://127.0.0.1:8791.

## Give it to someone else

```bash
npm run build:dmg          # dist/Culture-Engine-<version>.dmg (gitignored), about 66 MB
```

The app `build:app` makes only works on this Mac. `native/build-dmg.sh` builds a self-contained copy
instead: the server, the built UI, the few npm packages it needs and a universal `node`, for Intel
and Apple Silicon. It is signed ad hoc and not notarized, so macOS asks once before the first launch;
the disk image's "Open me first.txt" says what to click.

- **No Claude chat.** The chat runs on the owner's own Claude sign-in, which Anthropic does not allow
  an app to offer to other people. The SDK is not copied, the server refuses a turn
  (`isPortable()` in `lib/paths.js`) and the page hides it (`ui/portable.js`). Keep it that way.
- **Only DGTL's own desks.** `profiles/portable.js` ships in place of `profiles/index.js`, with no
  other desk's profile, logo, photos or font. A client's desk holds their strategy, so never add one.

## Desks

A desk is a brand (name, logo, colours, type) plus a `culture` block (lane, audience, scoring,
series, sources, template pack). Built-in desks are profiles in `profiles/`, registered in
`profiles/index.js`:

| Desk | Default | Look |
|---|---|---|
| DGTL Group (`profiles/dgtl-group.js`) | on | `dgtl_editorial`, 1080×1350, black and gold, Manrope |
| Influence Journal (`profiles/influence-journal.js`) | on | `dgtl_editorial`, DGTL's look; the creator-economy lane, and the one desk with a journal (see Articles) |
| DMTV (`profiles/dmtv.js`) | off | `grain_poster`, 1080×1350, DMTV's 2026 post style: Anton questions on textured grounds, its site's DM mark and ink/paper |
| Oction Agency (`profiles/oction-agency.js`) | off | `dgtl_editorial` in the Signal kit v2.0: white, ink, Signal Deep, Technor Light, Inter, JetBrains Mono caps, nothing over 500 |
| Oction Labs (`profiles/oction-labs.js`) | off | `dgtl_editorial`, ink ground, coral accent, the same type |
| Henley & Partners (`profiles/henley-partners.js`) | on | `atlas_editorial`, 1080×1350, slate/silver/paper, EB Garamond over Roboto, globe device |
| Yang (`profiles/yang.js`) | on | `slash_bar`, 1080×1350, the YANG RAZOR kit: black, volt `#D4FF1F`, slash bar, skewed chips, Anton / Archivo / JetBrains Mono |

DMTV's brand is taken from its own material, not invented. Its site gives the DM mark
(`dm-logo-white.png`), ink `#0A0A0B` and paper `#F4F4F2` for all type, and Geist. Its posts from 2026
(seven references the owner sent on 2026-12-14) give the look: one big condensed question in white
capitals, centred, on a textured ground, "Let us know in the comments" and a speech bubble under it,
FAQ-style carousel pages and a closing "Follow" beside the DM mark over a full-colour photo. Anton
stands in for the posts' headline face (picked from four free condensed faces by how closely they
match the references' proportions). The desk's posts and covers are questions (`hookStyle:
"question"`). Two logo slots wait for DMTV's own files and are never redrawn from a screenshot:
`brand.mark` (the "digital music" corner wordmark; the DM mark stands in) and a franchise's `mark`
(a series logo under its posts, such as "A Minute of Music"). The profile header records the sources.

The on/off switch in Settings is stored in the database and wins over the file's default. `lib/`
names no client (a test checks).

### Rules, sign-off and disclaimer

Three optional `culture` keys carry a desk's compliance. A desk without them is unchanged:

- `rules`: hard lines (no coins, no invented numbers…). They are added to the summary, scoring and
  packaging prompts, and scoring marks `brand_safety` 4 or under for an item that breaks one, which
  sends it to human review.
- `signoff`: one line the engine adds to every caption itself (the model is told not to write it).
- `disclaimer`: `{ text, franchises }`. Printed on every slide of those franchises' graphics and
  added to their captions.

Yang uses all three: the free Telegram as the sign-off, and "Not financial advice. Trading
involves risk of loss." on Market Take, Setup Sunday and The Desk. Its type roles name Anton,
Archivo and JetBrains Mono; Anton and Archivo are not vendored, so its headlines and body draw in
Manrope until their files are added (see below), and the mono is Regular only.

### Importing a design system

**Settings > Design systems > New desk** brings another brand in as a desk, for testing a kit or
demoing the engine for another company. Start from:

- **Token files.** CSS custom properties, Sass or Less variables, W3C design tokens (`$value`,
  `$type`) or Style Dictionary JSON, with aliases (`var(--x)`, `{palette.ink}`) resolved. The
  importer guesses each role the graphics need (ground, raised surface, hairline, text, muted text,
  accent) from the token names first and contrast second, and picks light or dark from the
  system's own base surface. An accent too pale for text is deepened for text and kept for the
  rules. Type roles, weights, tracking and the heaviest weight come from the font tokens.
- **A copy of a desk**, built in or imported.
- **Blank**, for a brand with no token files: type the hex values.

An imported desk draws in `dgtl_editorial` unless its draft names another pack (`templatePack`,
one of the packs below); the choice survives an edit or a replace. **Preview** draws in the chosen
pack.

Every guess is a field to correct. **Preview** draws three sample graphics in the new look and says
what will fall back (a font that is not loaded, a weight the family lacks, a colour that does not
read). Fonts the graphics use must be files: put TTF or OTF files in `~/.culture-engine/fonts` and
press **Refresh fonts**. The vendored families are Manrope, Technor (Light, Extralight), Inter
(Regular) and JetBrains Mono (Regular).

A logo can be an SVG or a PNG. SVGs with scripts, embedded HTML or linked files are refused, and
the file is stored by content hash in `~/.culture-engine/brands`. With no logo, the brand name is
set as a wordmark.

Imported desks are stored in the database (`culture_desks`), start switched off, and get neutral
series names and their own hashtag, never DGTL's. **Edit** changes one in place and its graphics
redraw.

An imported desk can also bring its own brain in the draft. Each part is optional, and a part left
out keeps the default:

- `desk`: its name in the prompts, such as "Blog".
- `categories`: what it files stories under. A source's `category_tags` use these keys.
- `dimensions`: how it scores. Keyword dimensions take `keywords`, `categories` and a
  `categoryBoost`. The weights sum to 100, with a `brand_safety` and a `rights_safety` dimension.
- `franchises`: its series. A story goes to the series whose `cats` overlap its tags most, and the
  series name is the kicker on the graphic.
- `thresholds`, `riskKeywords`, and `hashtags` (`base`, `byCategory`).

Without an AI model these keywords are the whole of the scoring, so they decide what a pull drafts.
There are no form fields for them: set them through the MCP (`culture_import_design_system` with a
`draft`). An edit keeps them, and **Preview** warns when a series or a score names a category the
desk does not have. A copy of a built-in desk starts from the neutral ones. **Remove** takes the desk away; its stories and graphics stay in the database, and
importing a desk with the same name brings them back.

### Sources and packs

Sources come from a library of packs in `lib/sourcePacks.js`:

| Pack | Sources |
|---|---|
| Marketing and creators | Adweek, Marketing Dive, Digiday, Social Media Today, Tubefilter, r/marketing (paused) |
| Business and growth | Forbes, Fast Company, BetaKit |
| Tech and AI | TechCrunch, The Verge |
| Music business | Music Business Worldwide, Billboard, Rolling Stone Music |
| Hip-hop and rap | Lyrical Lemonade (YouTube), The FADER, XXL, HotNewHipHop, HipHopCanada |
| Record labels | OVO Sound, Def Jam, Republic Records, Atlantic Records (official YouTube channels) |
| Toronto | CityNews, Narcity, Daily Hive, NOW Toronto; BlogTO, Toronto Life and CBC Toronto paused |
| Streetwear and design | Hypebeast, Fast Company |
| Art and culture | ARTnews (+ Market), Artnet News (+ Market), The Art Newspaper, Hyperallergic (+ Opportunities), Artsy News, Colossal, Booooooom, Observer Arts, The Creative Independent, Momus, Akimbo |
| Newsletters | Platformer, Embedded, Garbage Day, Link in Bio |

The default desk loads every pack but Art. The art and newsletter feeds were checked on 2026-12-12.

Every desk also gets manual import and a social tracker (paused until it has a feed). YouTube
channels are read through their public feeds (`youtube.com/feeds/videos.xml?channel_id=…`). When a
desk is imported, the packs that
fit its lane and audience are ticked; change them before saving. **Sources > Source packs** adds
whole packs to any desk later; names the desk already has are skipped. A desk's **Load starter
sources** loads its own list. Feeds that failed when checked on 2026-12-11 are added paused,
with a note saying why: Toronto Life answers 403, BlogTO has no feed, CBC Toronto timed out.
Columbia, 300 Entertainment and Quality Control were left out: their channels have not posted
recently.

### Following people and searches

**Sources > Follow a person** follows someone across the platforms that publish a public feed, and
**Follow a news search** follows a phrase. `lib/social.js` turns what you type into the feed:

| Platform | You type | Feed |
|---|---|---|
| Bluesky | `name.bsky.social` or the profile link | `bsky.app/profile/<handle>/rss` |
| Mastodon | `@name@instance` or the profile link | `<instance>/@<name>.rss` |
| Substack or a newsletter | `name.substack.com` or its own domain | `<site>/feed` |
| Medium | `@name` | `medium.com/feed/@<name>` |
| YouTube | `@handle` or a `/channel/UC…` link | the channel's feed (an @handle is looked up once) |
| Instagram | `@name` or the profile link | Meta's Business Discovery API (needs your Meta app, below) |
| News mentions | the person's name | a Google News search for the exact name |

Each account is read once before it is saved, and the saved source records how many posts it had.
An account with no readable feed is reported and not saved. Each feed becomes an ordinary `rss`
source with a `tracks` field (migration 005): `account` (their own posts), `mentions` (news that
names them) or `search` (a phrase). The advisor reads them differently:

- **Their own posts fit by definition.** A post by someone the desk follows passes without needing
  the desk's topic words. A Bluesky, Mastodon or Instagram post under eight words is filtered out
  ("Too short"); a video or a newsletter issue has a real title and never is. Sponsored, deal,
  block and duplicate rules still apply.
- **A mention search must name them.** A result that does not name the person, one of their aliases,
  or a long surname (six letters or more: "Murakami" for "Takashi Murakami") is filtered out.
- **A phrase search is judged like any feed**, by the desk's topics.
- Followed feeds get no feed standing: a person is not trusted or doubted for how often they fit.

Bluesky and Mastodon posts have no titles, so a post's first sentence becomes its headline.
Mastodon's split links and hashtags are joined back up. A Google News result is credited to its
publisher (The Verge, not Google News), loses its " - Publisher" tail, and an Artsy "For Sale"
listing is filtered out as a deal. Every post from Bluesky, Mastodon or YouTube carries the
social-post rights note: commentary and a link only, never repost the media.

**TikTok, X, Threads, Facebook and LinkedIn have no public feed**, so they are refused with the
reason, not half-supported. Reading them needs a login or a scraper, which their terms forbid (the
routes that exist are TikTok's research API, a paid X API plan, or a paid scraper service). A post
from any of them can still be imported by link on the Desk. Follow public figures only.

#### Instagram

Instagram is read through Meta's **Business Discovery API** (`lib/instagram.js`): your own Instagram
professional account asks for another account's recent posts by username. It reads **public Business
and Creator accounts only**; personal and age-gated accounts return nothing, which is Meta's rule.
An Instagram source is its own type (`instagram`, URL = the profile link), pulled like a feed.

What you need, once:

1. An Instagram **Business or Creator** account of your own, linked to a Facebook Page.
2. A Meta app at developers.facebook.com with the **Instagram API with Facebook Login** product.
3. A Facebook **user access token** with `instagram_basic`, `instagram_manage_insights` and
   `pages_read_engagement` (plus `ads_read` if your Page role comes through Business Manager).
   Make a long-lived one: a short-lived token stops working within hours.
4. Your Instagram account's id: in the Graph API Explorer, `me/accounts?fields=instagram_business_account`
   with that token (this one call also needs `pages_show_list`).

Save them in `~/.culture-engine/instagram.json`, then reopen the app:

```json
{ "accessToken": "EAA…", "igUserId": "17841400000000000", "apiVersion": "v27.0" }
```

```bash
chmod 600 ~/.culture-engine/instagram.json
```

(or `INSTAGRAM_ACCESS_TOKEN`, `INSTAGRAM_USER_ID` and `INSTAGRAM_API_VERSION` in `.env`). The token is
read by the local server only: it is never stored with a source, never sent to the page, and never
put in an error message. Until it is there, the Follow card's Instagram field says what is missing.

Each pull reads each followed account's latest posts, up to the desk's per-source limit
(`maxItemsPerSource`, 12 by default), one API call per account. A caption
becomes the headline, likes and comments are noted in the story text, and the post's link is the
source. **The media is the account owner's**: the engine keeps it as reference only and never draws
it (rights risk "medium", the social-post rights note on every package). When the token expires the
pull says so on each Instagram source ("Meta refused the Instagram access token"); make a new one.
Long-lived tokens expire too, so expect to renew it. A rate-limited pull says so on each Instagram
source, and they fail until Meta resets the limit.

Not yet checked against a real account: the media request (`media.limit(n){…}`), its field list and
the shape of the answer were built from Meta's documentation, and only the refused-token path has
met Meta's live API. Once your token is in place, follow one public Business account and confirm its
posts arrive.

**Henley & Partners is a pitch concept, not a client desk.** Its look is Oction's social asset concept
for the Sports and Entertainment Advisory Group (pitch.oction.dev/henley-partners-social), its lane is
residence, citizenship and global mobility for internationally mobile talent, and every graphic
carries a "Concept by Oction" tag (`brand.tag`) until Henley & Partners approves the system. Nothing
from it is published.

### The advisor: what reaches the feed

Every story is read by the advisor (`lib/advisor.js`) before it is scored. It makes one of three
calls and writes down why:

- **Pick**: a story on the desk's topics. Only picks spend an AI read and only picks are packaged.
- **Held**: waits for a person (podcasts by default; with a model, anything it reads as not a story).
- **Filtered out**: not a story, or not this desk's. Nothing is deleted or archived. It stays in the
  Feed's **Filtered out** tab, and **Keep** puts it back in the picks for good.

What it filters out:

| Reason | How it knows |
|---|---|
| Sponsored | the link is under `/sponsored/`, `/partner-content/`, `/brandvoice/`…, or the headline or opening says so |
| Deal or gift guide | gift guides, "where to buy", "% off", "is a must-have", affiliate disclosures |
| Roundup | newsletters ("Briefing:"), "Have you heard?", "This week's top…", digests |
| Listing | "Watch every session", webinars, "register now", live blogs |
| Publisher news | the feed's own name next to founder, editor, joins, subscribe… |
| Off topic / weak fit | too few of the desk's topics in the headline and opening |
| Duplicate | the same story already picked from another feed in the last 72 hours |

**Topics come from the desk, and from the story's own words.** A topic word in the headline counts
2, in the opening 1, and a pick needs 2. The words are the desk's categories (curated for the engine
defaults, a custom dimension's keywords for its first category), its weighted dimensions' keywords,
the words of its lane lines (whole words only) and `gate.laneTerms`. Words every story uses
("platform", "content", "economy") never count on their own, and a place name alone ("Toronto") is
not a fit. A story's categories now come from its own text too: a feed's tags are no longer copied
onto every story it carries, which is what used to put a Cloudflare outage in DGTL's Toronto lane
and supplement bans at the top of an art desk. A feed whose tag the text cannot check (a forex feed's
`forex`) keeps it only on stories that are in the lane anyway.

A feed that has shown it fits (8 or more stories read, 60% fit) gets the benefit of the doubt on a
story that names one topic once; never on a story that names none. One that rarely fits (under 25%)
needs one topic word more, so a general Toronto feed's "artist" in passing is not an art story. A run packages at most
`gate.perSourcePerRun` (2) stories from any one feed, so one busy feed cannot fill Review.

**Sources** shows each feed's record: how many of its stories fit, why the rest did not, and how
its graphics did in Review. A feed that rarely fits, or whose every graphic was rejected, gets a
suggestion to pause it. The advisor never pauses one itself.

**Check the feed** (Feed tab, or `culture_check_feed`) runs the advisor again over everything the
desk holds: after its topics change, or for stories pulled before the advisor existed. Kept
stories stay kept, archived ones stay archived, and packaged stories keep their graphics.

Graphics made before the advisor from a story it now filters out stay in Review, marked "The
advisor filtered out this story", so they are quick to reject.

A desk tunes it in `culture.gate` (Yang's profile is the worked example). An imported desk brings
the same block in its draft (`gate`), checked against its own categories:

```js
gate: {
  enabled: true,                 // false: every story is a pick, as before
  reject: ["sponsored", "deal", "roundup", "listing", "housekeeping"],
  hold: ["podcast"],
  minFit: 2,                     // topic points a pick needs
  laneTerms: ["lakers", "celtics"],          // extra topic words
  blockTerms: [],                // any of these filters a story out
  categoryTerms: { sneakers: ["nike", "new balance"] }, // replaces a category's words
  perSourcePerRun: 2,
  clusterHours: 72
}
```

**Without an API key the advisor is rules and word lists**, not judgement. It can't tell a call
for musicians from a call for painters; a visual-art desk says so with `blockTerms: ["musician"]`.
With a key, the model also says what each pick is and whether it is on the lane, and that read can
only hold a pick back for a person, never promote one.

### Template packs

| Pack | Size | Look |
|---|---|---|
| `dgtl_editorial` | 1080×1350 | black ground, one gold moment, the DGTL spark as a 5% watermark |
| `flyer_square` | 1080×1080 | DMTV's original flyer layouts (no built-in desk uses it now) |
| `atlas_editorial` | 1080×1350 | dark, mid and paper grounds by layout; serif headline whose last word turns italic in the accent; optional fine-line globe (`brand.watermark: "globe"`), concept tag (`brand.tag`) and closing button (`brand.actionLabel`); no photo layouts, the globe stands in for photography |
| `slash_bar` | 1080×1350 | the slash bar and skewed chips of a poster kit |
| `grain_poster` | 1080×1350 | a community-post look: one condensed headline in capitals, centred and as large as fits, on a textured ground the desk picks from (`brand.grounds`: `grain`, `denim`, `blue_wall`, owned JPEGs in `assets/textures/` made by `scripts/make-textures.mjs`), the desk's line under a question (`brand.prompt`) with a drawn speech bubble, the corner wordmark (`brand.mark`, else the logo) and a franchise's own `mark` under the post; carousels run question cover, FAQ pages, then `brand.actionLabel` beside the logo over the photo |
| `neon_block` | 1080×1350 | a club-flyer look for a dark brand with one hot accent: two soft glows on the ground (`brand.vignette`), heavy headlines that close on the accent (the last sentence of several, else the last word), the series in a pill filled with a gradient from `colors.accent` to `colors.accent2` (unset, a flat accent), slide numbers large in the same gradient, a Flood layout that turns the ground to the accent with the logo on a dark strip, and a Marquee band that repeats `brand.band` (its parts split on `/`) between four-point stars; no photo layouts |
| `gallery_wall` | 1080×1350 | a white wall: the logo as a masthead over an ink hairline, the series underlined like a site's live nav item, roman headlines that close on an italic phrase in the `emphasis` face, photos hung as captioned plates inside the margins (never full bleed), credits and counts in the label face; every carousel frame can carry its own photo |

The `emphasis` type role is the face a headline's closing phrase and a quotation turn to. Unset, it
is the display face set italic; `gallery_wall` is the pack that uses it. resvg synthesises no
italic, so the family needs an italic file: Preview warns when it has none (Inter's vendored file is
upright only; EB Garamond Italic is vendored).

A pack reads colours, families and devices from the desk's resolved brand (`lib/settings.js`
`resolveCultureBrand`); paper-ground colours (`paper`, `ink`, `inkMuted`, `inkAccent`) are
contrast-checked against the paper itself.

#### Layouts

A template can draw in more than one shape. A pack lists them in `LAYOUTS` (template key to
`[{key, name, description, photo}]`, where `photo` is `optional`, `required` or `none`); a template
it does not list has one, `standard`.

| Pack | Template | Layouts |
|---|---|---|
| `dgtl_editorial` | Signal post | `standard`, `poster` (headline in the top half, the photo below it), `split` (photo on top, copy on a solid panel; needs a photo) |
| `dgtl_editorial` | Take post | `standard`, `split` (needs a photo) |
| `dgtl_editorial` | Quote card, Stat card | `standard` (typographic), `backdrop` (the photo behind a deep scrim; needs a photo) |
| `slash_bar` | News, Take | `standard` (typographic), `split` (a grayscale photo above the slash, no gradient; needs a photo) |
| `neon_block` | Post | `standard`, `flood` (the accent as the ground), `marquee` (a gradient band across the top) |
| `neon_block` | Quote | `standard`, `flood` |

A new graphic stores `payload.layout: "auto"`: a stable hash of its id picks among the layouts that
fit, so a run's graphics spread across the shapes and a graphic keeps its shape on every render. A
graphic made before layouts has no `layout` and draws as it always did. In Review, the **Layout**
switch on a card sets one (`POST /api/assets/:id/layout`); one that needs a photo is disabled until
the graphic has one, and a layout that stops fitting (the photo is taken off) falls back to auto.
Changing the layout of an approved graphic sends it back to Review; an exported one is locked.

### Sizes: feed, story and reel

Every drawn graphic comes in three sizes. A size is how a graphic is drawn out, not another
graphic, so nothing is stored and nothing is re-approved: the copy, the photo and the captions are
the same in each.

| Size | Canvas | Kept clear |
|---|---|---|
| Feed | the pack's own (the table above) | the pack's margins |
| Story | 1080×1920 (9:16) | the top 250px (progress bar and account row) and the bottom 340px (reply bar) |
| Reel | 1080×1920 (9:16) | the right 160px (like, comment and share rail) and the bottom 460px (caption, audio line, account row); TikTok covers the same places |

On a 9:16 canvas the ground (colour, vignette, photo and its scrim) fills the frame, and the pack's
layout is set whole inside the safe zone: scaled down only when it is wider or taller than the
zone, never up, and centred in it (`lib/templates/common.js` `place()`). So a story or a reel is
the feed graphic's own composition, clear of the app's interface. A scrim keeps its stops under
the type it was tuned for. Pieces that are meant to bleed still do: the slash bar and the waves
reach both edges, the DGTL spark is sized to the frame, and a Split layout's photo still starts at
the frame's top and side edges and ends on the same line of the layout. The `gallery_wall` photo
stays a hung plate, and the `atlas_editorial` concept tag moves in from the corner, which the
interface covers. Each `grain_poster` ground has its own 1080×1920 file (`<name>_tall.jpg`), the
same ground drawn taller, so its grain is not stretched. Every layout of a template comes in every
size.
A video link's cover frame is 9:16 already on TikTok, Reels and Shorts, so it fills these two
sizes without a crop.

- **Review and Approved:** each card has a Feed / Story / Reel switch. It changes what the card
  shows, what the full-size view shows and what its Download saves (`…-story.png`, or a carousel's
  ZIP of `…-reel-1.png` and so on).
- **Export:** the Approved tab's Sizes chips say which sizes the ZIP holds. Feed alone is the ZIP it
  always was. With more, each graphic is written once per size (`01-signal-post.png`,
  `01-signal-post-story.png`, `01-signal-post-reel.png`), captions once per graphic, and the
  manifest's `renders` list says which file is which size.
- **A copy stays here:** every export, every article's folder and every graphic's download is also kept
  unzipped in `~/.culture-engine/exports/<desk>`, never over an earlier one. ClipVault collects that folder.
- **API:** `GET /api/assets/:id/render?size=story`, `GET /api/assets/:id/download?size=reel`,
  `POST /api/export {"sizes": ["feed", "story"]}`. A size that is not in the list is a 400, never a
  silent feed render.

The safe zones are the DGTL brand kit's (`dgtl-social.css`: `--sc-story-*`, `--sc-reel-*`), copied
by hand into `lib/sizes.js` like the tokens and pinned by a drift test. If Instagram moves its
interface, the kit changes first and `lib/sizes.js` follows. A graphic imported finished is never
redrawn, so it has only the size it was made in. The kit's third 9:16 format, the reel cover with
its grid crop, is not one of the engine's sizes.

### Fonts

Every font is a file the app carries; system fonts are never loaded. Vendored families live under
`assets/fonts/<family>/` with their licence: Manrope (the default), Anton and Geist (DMTV, and Anton
for Yang), Bricolage Grotesque and Space Grotesk (the flyer pack's former DMTV look), Technor, Inter and JetBrains Mono (Oction), and EB Garamond and Roboto
(Henley & Partners). A design-system import adds its fonts under `<data dir>/fonts/<desk>/`. A file's
family, weight and italic style are read from its own tables, so file names do not matter. A desk
names a family per type role (display, label, body, number) as a CSS-style stack; the first loaded
one is used for both layout and drawing, and a stack with none falls back to Manrope. resvg sets a
whole text run in a fallback family when the chosen one lacks a glyph, and borrows a missing glyph
from any font it has loaded, so copy is cleaned to the characters every one of the desk's families
can draw (`renderableText`), PNGs load only the desk's families plus Manrope (`fontFilesFor`), and
templates draw symbols such as arrows as vectors where they can.

## Samples

```bash
npm run samples -- henley-partners                 # pull, package and render
npm run samples -- henley-partners --packages 5    # up to 5 packages per lane
npm run samples -- henley-partners --no-pull       # re-render what is stored, e.g. after a pack change
npm run samples -- henley-partners --force         # port 8792 is another checkout's dev app, not this one's
npm run samples -- dgtl-group --no-pull --photos   # Auto photo on every photo-capable graphic first, then render
```

Runs one pull per franchise lane (the desk's active RSS sources grouped by the franchise their tags
route to), packages the best of each, and renders every stored asset to PNG with a contact sheet and
`summary.md` in `.culture-engine/samples/<desk>/<timestamp>/`. It works in the **dev** database only
(the one `npm run dev` opens on port 8792), never `~/.culture-engine`, and refuses to run while the
dev app is open. Copy comes from the same AI step as `npm run dev`: Claude when `ANTHROPIC_API_KEY` is
in `.env` or a key file sits in `.culture-engine/` or this folder (each run then costs API calls), the
free heuristic otherwise. `--photos` runs Auto photo from the desk's `photoSources` (the network, and
any keys in `.culture-engine/` or `.env`) on every graphic that can carry a photo and has none;
`summary.md` names each graphic's layout and photo credit. Open the same samples in the app with `npm run dev` to review, approve and export.

## What a story becomes

One package per story, holding every asset the story can honestly carry, out of the types its desk
allows (`assetTypes` in the culture block). The engine's default is post, quote card and carousel;
the DGTL Group desk opts in to all five:

| Asset | DGTL layout | Made when |
|---|---|---|
| Post | Signal (news), Take (opinion), Question (open question) | always; Take and Question only when a model writes them |
| Quote card | Quote: a verified line with the gold mark, or a whole sentence labelled as a paraphrase | always |
| Carousel | cover, 2-6 value slides, CTA | the story has at least two beats |
| Stat card | Stat: one figure huge, the sentence that explains it | the source holds a real figure (not a year, date, time or label) |
| Brief | Brief: a title and three numbered points | the source has three stand-alone statements |

A carousel's value slides take their shape from what they carry: a **beat** (a heading and body, or
a whole sentence set large as a statement), a **stat** or a verified **quote**. Headings come from
the story itself. Stock section labels ("What happened", "The detail", "Who it affects", "Read the
source" and the like) never print: the heuristic never writes them, and a model's are dropped,
leaving its body as the slide. Carousel CTAs and caption closers rotate through per-signal pools
(`ctaLines`, `captionClosers` in a desk's culture block), picked from a stable hash of the story.
The engine's own pools name no brand and no audience; DGTL's B2B lines live in its profile, so a new
desk never inherits them.

Without a model every line is lifted from the source, so the heuristic also leaves out what it
cannot read: newsletter housekeeping, lines addressed to the reader, a publisher's inline labels
("The news:", a "Summary" box), shop and embed blocks, the writer's own "I" or "you", unclosed
quotes and teasers that trail off never print, and a sentence that leans on the one before it
("Gen Z, however, …") joins that sentence's slide or is left out. It cannot tell sponsor copy, a
newsletter section label or a photo caption run into a sentence from the story; a model can.

The DMTV desk keeps the original three assets (the poster pack has no Stat or Brief layout) and its
own sign-off lines. It asks rather than tells (`hookStyle: "question"`): with a model, the prompt
makes every post and carousel cover one open question to its followers, with the story as one line
above it; without one, the heuristic takes a question from the desk's own `questions` lines for the
story's category and sets the story's title above it.

### Video links

Paste a link to a YouTube video or Short, a TikTok, an Instagram Reel or a Vimeo video into
**Import a link** and it is read as a video, not as an article (`lib/video.js`). The form shows
what was read before anything is imported: the creator, the caption or description, the length, the
date and the counts. Every form of a link is one story, so `youtu.be/x`, `watch?v=x&t=30s` and
`/embed/x` do not import twice.

| Platform | Read from | Gives |
|---|---|---|
| YouTube | its oEmbed endpoint and the video page's own metadata | title, channel, description, chapters, length, date, views, likes |
| TikTok | its oEmbed endpoint; when that answers with the player alone, the public video page's own data | caption, creator, length, date, views, likes, comments, shares |
| Vimeo | its oEmbed endpoint | title, creator, description, length, date |
| Instagram | the page's metadata, when Instagram serves it | caption, creator, date, likes, comments |

- **Instagram usually shows a reel only to signed-in visitors.** Then nothing is read, and the form
  says so. Paste the caption as the text, or send the reel from the browser extension, which reads
  the page you are signed in to. The engine never signs in anywhere.
- **Only the words under a video are known.** There is no transcript and no look at the footage, so
  the copy never describes what is on screen or what is said. If you have a transcript, paste it as
  the text.
- **The video file is never downloaded.** One read per pasted link, through the SSRF guard.
- A creator's links, sponsor lines, calls to action, handle lists and emoji are dropped from the
  text. Hashtags are kept as tags, and three or more timestamp lines as chapters.

The story is then packaged like any other, into the formats ticked on the form (all of the desk's
by default). A video adds three things to the heuristic package:

- The post's context line is what the platform reports ("A 28-second TikTok from NASA, posted
  August 22, 2026.") when the caption is already the headline.
- On a TikTok or a Reel, a line of the creator's own caption makes a direct quote card, credited
  "NASA, on TikTok". Text you typed over the caption is never quoted as theirs.
- With no figure in the creator's words, the stat card carries the view count, dated to when it
  was read (10,000 views or more).

A TikTok or a Reel keeps the social rights treatment: commentary and a link, never the video.

**The cover frame is opt-in.** Tick "Use the video's cover frame on the graphics" and the cover is
fetched, kept in `~/.culture-engine/media` and drawn on every graphic that has a photo slot, with
"Video: creator / platform" on the edge. It is the creator's frame, not a licensed photo, and the
rights note says so: publish it only if the video is yours or its creator has agreed. Off, which is
the default, the graphics are typographic and the cover is only shown in the form. In Review,
**Use video cover** puts it on one graphic later, and **Remove photo** takes it off.

### Finished graphics

Graphics made outside the engine (PNG, JPEG, and MP4, M4V or MOV video) can go into a desk's Review
as they are, through `POST /api/finished` or the MCP tool `culture_import_finished`. One import is
one story (source type `finished`) holding its graphics; each takes its files, in order, and its
captions per platform. Several images make a carousel, a video makes a video graphic, and an image
named `…-cover` beside a video is that video's poster. The caller may also set the type.

- Every file is checked before anything is written: a full path, a regular file, at most 300 MB,
  and its first bytes must match its extension. One bad file imports nothing.
- The files are copied into `~/.culture-engine/finished/<id>/` and served byte for byte. Review
  plays a video in place, and video answers byte ranges.
- A finished graphic is never redrawn by the desk's template pack and has no photo slot. Its story
  cannot be packaged again.
- Download hands over the file itself, or a ZIP of its files plus captions. Export puts the original
  files in the ZIP and marks them `"template": "finished"` in the manifest.
- They arrive as `needs_review` like everything else. Approving is still the human gate.

## Articles: a story written up long-form

A desk that names a journal in its profile (`culture.journal`: a name, the address its articles
live under, an author and its sections) can carry one long-form article per story. Today that is
the Influence Journal desk, which writes for `https://dgtlinfluence.com/articles/`. A desk with no
journal can hold articles too: they have no public address, and are what its podcast is made from
(see Podcast).

- **Claude writes it, from research.** Ask in the **Chat** tab ("write this one up for the
  Journal"), or from Claude Code through the MCP server. Claude reads the story, searches the web,
  and saves the article with `culture_write_article`. The app's own pipeline never writes one, so
  this works without an API key.
- **The app checks what arrives** (`lib/articles.js`): at least 300 words, a paragraph first, every
  quote with its speaker, at least one source that is an http(s) link, a section the journal has.
  The story's own link is always added to the sources. Text is plain, with `**bold**`, `*italic*`
  and `[text](https://link)` as its only marks; HTML is refused. The blocks are `p`, `h2`, `h3`,
  `quote`, `list`, `callout` and `stat`.
- **It waits in Review**, above the graphics. **Read** opens it; only a person approves it. Saving
  again rewrites it while it is in Review and is refused once it is approved. Its address is fixed
  on the first save, so a new headline never moves it.
- **Approved, it goes out as a folder**, never as a web page:

  ```
  <slug>/article.json            the whole article as data
  <slug>/media/social/NN-….jpg   the story's approved graphics, feed size, each with its caption in article.json
  ```

  **For the journal (ZIP)** in the Approved tab downloads it; `culture_publish_article` writes it
  straight into a journal checkout (`journal_dir`, the folder holding `articles/` and `_shared/`).
  Either marks the article exported. The first export dates the article; a later one keeps that
  date and moves the modified date.
- **Nothing is uploaded.** The journal's own repository renders the page from `article.json` (for
  the DGTL journal, `python3 tools/build-journal.py` in `stfphen/dgtl`; its
  `journal/articles/README.md` is the format), and the article is live when that change is merged.
  Approve the story's graphics before exporting if they should travel with it: the journal hosts
  them beside the article, which gives each a public address.

## Podcast: from a desk's stories to a script

Any desk can have a podcast: a DGTL brand, a client or a brand you imported this morning. The
**Podcast** tab starts from the stories the desk already pulls and ends at a script.

1. **Topics** (`lib/topics.js`). The desk's stories, best first, with every outlet that carried each
   one (on this desk or another), a first guess at the template and the next thing to do. It uses no
   model, so it works with no key.
2. **Its pages, read in full** (`lib/readPage.js`). The app opens the story's page, the other outlets'
   and any link you add, and keeps the words. It says which count: read whole, one per site, not
   another outlet's report printed again. A paywalled, social or video page never counts. **Find more
   sources** has Claude search the web for addresses; the app then reads them itself.
3. **The article** (`lib/research.js`). With three sources, **Write the article** has Claude write from
   those pages alone. Every figure, month and quotation is then looked up in them
   (`lib/factCheck.js`); what is not found goes back to be fixed, twice at most, and anything still
   open is listed beside the article in Review. The check finds an invented number. It cannot tell
   whether a sentence is fair: that is what reading it is for.
4. **Your yes.** Approve it in Review, then **Add to the podcast** in Approved. Send it back later
   and the show stops using it until you approve it and add it again. On the Influence Journal desk
   the show reads its articles from the journal, once they are published there.
5. **The script.** Pick one article or a pair and a template. The podcast tool writes it from those
   articles, runs its own checks and reads every line against them.

**The show** is set up once per desk, from what the desk already says about itself: name, lane,
voice, audience, hard rules and disclaimer. You can change it and add rules; the desk's own always
apply. A voice is a tone: the hosts never speak as a real person, and a view is the show's, never
put in a person's mouth. A script that leaves out the disclaimer, or reads out a web address that is
not the show's, says so on its row. The hosts are AI voices and every episode says so. Voices, the
mix and publishing stay with Slate, DGTL Studio or the `podcast-episode` skill, where a person
listens first. For a client, get their yes before making a show in their name, and before naming or
quoting people in it.

Shows live in `~/.dgtl-studio/shows/<show>/` (`DGTL_SHOWS`), on this Mac only. The tool is found
through `~/.dgtl-studio/podcast/desk.json`, which `python3.12 tools/podcast.py desk` writes in the
DGTL folder; without it, topics and articles still work. It needs a DGTL checkout whose
`tools/podcast.py` takes `--show`. The Influence Journal's show works with an older one.

From Claude Code: `culture_podcast` (topics, show, episodes), `culture_podcast_show`,
`culture_research_topic` (reads pages and returns their words), `culture_write_article` and
`culture_add_to_show`. Those never start Claude themselves: the session calling them is the writer.

## Posting: an approved graphic to the desk's own accounts

The **Post** panel in the Approved tab sends an approved graphic to Instagram or a Facebook Page,
with the caption it was approved with. The owner chose this on 2026-12-21. Approval and the click
stay a person's:

- **Only from the app window.** `POST /api/posts` is refused for the MCP token, and neither the
  MCP server nor the chat has a tool for it. Nothing posts on a timer or from a pull.
- **Once per account.** A graphic has one slot per network (`culture_posts`, migration 008). A
  second click is refused with the link to the post. A failed post can be retried. A post that got
  no answer from Meta is marked as in doubt: look at the account first, then post again.
- **Every click is confirmed**, naming the account. **Post all** sends every graphic not yet tried
  on that network, oldest first, up to 25 at a time.
- **From its address on the journal.** Instagram does not take an upload: it fetches a JPEG from a
  public address. So a graphic can be posted once its story's article has been published to the
  journal with the graphic approved (see Articles), and the site has deployed. The app reads the
  address itself first and stops if the image is not there. A desk with no journal cannot post yet.
- **Limits are checked before sending**: an Instagram caption of 2,200 characters, 30 hashtags and
  20 mentions, and 20 slides in a carousel. A carousel posts as a carousel; on Facebook, as one
  post with every slide.

Not built: Threads, LinkedIn, TikTok and X, scheduling, and deleting a post from here.

### Connecting an account

This needs your own Meta developer app; the Culture Engine has none of its own. For Instagram, use
Meta's **Instagram API with Unified Login**. It needs no Facebook Page, its token can be set never to
expire, and accounts you own or manage need no App Review.

Once, for the app:

1. **A business portfolio** at business.facebook.com that you fully control.
2. **An app** at developers.facebook.com, owned by that portfolio, with the use case **Manage
   messaging & content on Instagram**. Give it the privacy, terms and data deletion links it asks for.
3. **What the token may do.** In the use case, **Customize > API setup with Unified login >
   Configure your app**, create a configuration and edit its permissions down to
   `instagram_basic`, `instagram_content_publish` and `instagram_manage_messages` (Meta requires the
   last one). Meta's default also asks for ads and comments, which the app never uses. Check that
   the preview says the token never expires.
4. **Publish the app** before the first real post. A post made while the app is unpublished can be
   seen only by people with a role on it.

Then, for each Instagram account:

1. Make it a professional account (Business or Creator) and add it to the portfolio, under
   **Settings > Accounts > Instagram accounts**. If it is stuck in a portfolio you can no longer
   open, switch the account to personal and back to professional in Instagram, then add it again.
2. In **Generate access tokens**, add the account as an Instagram Tester. Accept the invitation on
   instagram.com, under **Settings > Website permissions > Apps and websites > Tester Invites**.
3. Start the script first, since Meta shows a token only once:

   ```bash
   npm run posting:connect -- influence-journal
   ```

4. Select **Generate token**, choose only that account, and paste the token into the script. Nothing
   shows as you paste. The script lists the accounts the token covers, asks which one is this desk's,
   checks that the token may publish there, and saves it. It posts nothing.
5. Check the way to a post without posting. Any public JPEG will do, such as a graphic from an
   article that is already on the journal:

   ```bash
   npm run posting:check -- influence-journal https://…/media/social/01-post.jpg
   ```

   Instagram builds a draft from the image and the draft is left unpublished: nobody can see it, and
   Meta drops it after 24 hours. Only the publish step itself is not checked.

An app cannot take a post down through this kind of login. Delete it in Instagram.

**A Facebook Page** is added by hand. It needs a Page access token with `pages_read_engagement`,
`pages_manage_posts` and `pages_show_list`. One made from a long-lived user token does not expire.

The accounts are in `~/.culture-engine/posting.json` (mode 0600), read each time they are needed, so
the app does not have to be reopened:

```json
{
  "desks": {
    "influence-journal": {
      "instagram": { "igUserId": "1784…", "accessToken": "…", "handle": "yourhandle" },
      "facebook": { "pageId": "1020…", "accessToken": "…", "name": "Your Page" }
    }
  }
}
```

After adding a Page by hand:

```bash
chmod 600 ~/.culture-engine/posting.json
```

The key of each entry is the desk's id, so one desk never posts as another. `handle` and `name`
are only what the window shows. The token is read by the local server, sent only to
`graph.facebook.com` in a header, and never reaches the page, a post's record or an error message.
The dev copy (`npm run dev`) reads its own folder, so it has no accounts unless you put a file there.

## AI

With no key, every step (summary, score, package) runs a built-in heuristic: no network, no cost.
To use Claude, put an Anthropic API key in `~/.culture-engine/api-key.txt` (or `ANTHROPIC_API_KEY`
in `.env`). The key is read by the local server only and never reaches the page. Calls use
`claude-opus-5-5` (override with `CULTURE_MODEL`) with adaptive thinking, JSON-schema output and
server-side refusal fallbacks; any failed step falls back to the heuristic for that item.
`CULTURE_AI=mock` forces the heuristic. All settings: `.env.example`.

## Chat

The **Chat** tab is a terminal-style chat with Claude that runs on **your Claude plan** (Pro, Max,
Team or Enterprise), not an API key. It goes through the Claude Agent SDK, which runs the Claude
Code binary it bundles and signs in the way `claude` in Terminal does. To set it up, sign in once:

```bash
claude
```

then type `/login` and choose your Claude account. The tab shows the plan it found ("Claude Team ·
your org"); **Check again** re-reads it. On a Mac where `claude` isn't signed in, a token from
`claude setup-token` in `~/.culture-engine/oauth-token.txt` works too.

- **Never a key.** `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL` and the
  cloud-provider switches are stripped before Claude Code starts, and so are the other services' keys
  (`INSTAGRAM_ACCESS_TOKEN`, `UNSPLASH_ACCESS_KEY`). A turn that still reports an
  API-key source stops before it answers. With no sign-in there is no chat, not a fallback.
- **Web search and the open desk, nothing else.** Claude Code's only own tool is WebSearch, so
  Claude cannot read files, run commands or fetch pages on this Mac. No settings files, CLAUDE.md,
  skills or hooks load, and messages go in verbatim (no slash commands, no `@file`). A turn whose
  Claude Code reports any other tool or MCP server stops before it answers.
- **Briefed on the desk.** Each chat belongs to the open desk, and that desk's lane, audience and
  voice go along as the brief.
- **It can make graphics and send them to Review.** The chat gets the MCP server's desk tools
  (`lib/chatTools.js`), run inside the app and pinned to the open desk, so it never touches another
  desk. Paste a link and ask for posts: it brings the story in, scores it and makes graphics, which
  land in **Review** with their captions. It can also read the desk's stories and review queue,
  look at a graphic, make graphics for a story already on the desk, and rewrite captions on a
  graphic still in Review. The log shows each step ("▸ brought in a link … · 2 graphics waiting in
  Review"), and a **Sent to Review** line with an **Open Review** button follows.
- **It can write an article and send it to Review.** On a desk with a journal, the chat also has
  `culture_articles` and `culture_write_article` (see Articles). It is told to research first and
  to state only what a source supports. The owner added these two on 2026-12-21.
- **Only you approve.** The chat has no tool to approve, reject, export, publish or post, none to change
  sources or desks, and no full pull (it can run ten minutes). Captions only change on a graphic
  still in Review: an approved one has to go back to Review first, so nothing you signed off
  changes unseen. It is told to bring in only links you gave it or agreed to. Each desk tool is a
  call to the app's own API with the MCP token, the same checks the window runs. Making graphics
  uses the pipeline's AI (your API key, or the heuristic), as an import from the window does.
- **Stop** ends the answer. A link already being brought in still finishes, and its graphics still
  arrive in Review.
- **One chat is one Claude Code session**, resumed on every turn and kept in `~/.claude/projects`
  under the `~/.culture-engine/chat` folder. The app's own copy of the conversation (what the
  window shows) is in the database.
- **Usage** counts against your plan's limits. The tab warns when a 5-hour or weekly limit is near
  or used up.
- Enter sends, Shift+Enter adds a line, ↑ recalls your last message, Esc stops. `/new` starts a
  fresh chat.

**Personal use on your own Mac only.** Anthropic does not allow third-party products to offer
claude.ai login or its usage limits to their users. This works because it is one person's own
sign-in, behind the 127.0.0.1 guard. Never host it, and never move this path into `platform/`.

The Agent SDK adds about 290 MB to `node_modules` (the Claude Code binary for this Mac).

## Stock photos

A post, or a carousel's cover, can carry a licensed stock photo or an archive image (public domain, or CC BY from Wellcome Collection) behind the copy. Under a pack that
hangs a photo on every carousel frame (`gallery_wall`), **Auto photo** fills each frame instead:
one search for the story builds a pool, each frame takes the best photo for its own words that no
earlier frame took, a frame's own words are searched only when the pool runs dry, and a frame with
nothing that fits stays typographic. The cover's photo is `payload.photo`, slide k+2's is
`payload.slide_photos[k]`; taking the photo off takes every frame's off, and each frame's credit is
listed by slide number in the rights note, the caption `.txt` and the manifest. Stock photos are
matched by keywords, so check that no one pictured passes for a person the story names. In Review, use
**Add photo** on a graphic, search, and click a photo. The license and credit show under each
result.

- **The desk's library** comes first when its profile lists one (`mediaLibrary`): the desk's own
  footage, read from `assets/media/<desk>/`, never fetched, and drawn with no credit. DMTV's holds the
  three clean hero frames from its site (provenance in `assets/media/dmtv/SOURCE.md`). Each frame
  shows an artist, so the rights note names who is pictured and says to keep them behind the desk's
  own stories.
- **ClipVault** is the owner's photo library, from the ClipVault app on this Mac (`lib/clipvault.js`).
  A desk gets it when its profile says `clipvault: true`; DGTL Group and the Influence Journal do,
  and no imported desk can. It is the last tab in the picker and is ready while ClipVault is open.
  Search by file name, tag or ClipVault's summary, or with no words to browse.
  - It only reads. The app asks ClipVault's local API (`127.0.0.1:8000`; `CLIPVAULT_PORT` moves
    it) with a fixed list of GETs, and never opens its index or writes to it.
  - The page sends a photo's id, never a path. The file is read only inside a folder ClipVault
    watches, and neither the page nor the stored graphic ever holds its path.
  - A small upright JPEG or PNG is kept as it is. Anything else (camera raw, TIFF, HEIC, a large
    file, a photo turned on its side) is drawn from an upright JPEG copy, at most 2000px across,
    made with macOS's `sips`. The original is never changed.
  - A photo on a drive that is not plugged in shows as "Drive not connected" and cannot be picked.
  - Picking is for the app window only. The MCP token is refused, the chat has no photo tool, and
    Auto photo never searches it. The portable copy leaves it out.
  - No credit is drawn, and nothing claims the photo is the desk's own. ClipVault holds whatever is
    in the folders it watches, client shoots and downloads included, and does not record whose a
    photo is or who is in it. The label reads "From ClipVault", and the rights note says to confirm
    the photo is the desk's to use and that everyone pictured has agreed.
- **Openverse** works with no key. It searches openly licensed images (Flickr, Wikimedia Commons
  and more) and only offers licenses that allow commercial use and edits: CC0, the Public Domain
  Mark and CC BY. CC BY needs credit. Openverse does not verify licenses, so check the photo's
  source page before you post.
- **Unsplash** needs a free access key. Go to [unsplash.com/developers](https://unsplash.com/developers),
  choose New Application, copy the **Access Key**, and put it in `~/.culture-engine/unsplash-key.txt`
  (or set `UNSPLASH_ACCESS_KEY` in `.env`), then reopen the app. A new key runs in demo mode, which
  allows 50 requests an hour. Production approval raises that, and Unsplash only grants it to apps
  that follow its [API guidelines](https://help.unsplash.com/api-guidelines/unsplash-api-guidelines).
  The app does: thumbnails load from Unsplash, picking a photo reports the download, and the
  photographer and Unsplash are credited. Paid Unsplash+ photos are filtered out.
- **Pexels** needs a free API key (`~/.culture-engine/pexels-key.txt` or `PEXELS_API_KEY`). If Pexels
  is not issuing new keys when you ask, an existing key still works. Free under the Pexels License
  (commercial use and edits, no credit required; credited anyway). The picker shows "Photos
  provided by Pexels", as its API guidelines ask. Files are fetched at 2000px.
- **Pixabay** needs a free API key from [pixabay.com/api/docs](https://pixabay.com/api/docs/)
  (`pixabay-key.txt` or `PIXABAY_API_KEY`). Pixabay Content License. Its API serves files up to
  1280px, so Auto photo ranks them as softer at 1080x1350. Answers are cached for 24 hours, as its
  terms require.
- **Smithsonian Open Access** needs a free [api.data.gov](https://api.data.gov/signup/) key
  (`smithsonian-key.txt` or `SMITHSONIAN_API_KEY`). Only CC0 images, checked record by record.
- **The Cleveland Museum of Art** and **The Met** need no key. Only CC0 / public-domain works with
  an image; The Met's search cannot filter by licence, so each hit is looked up. Their images are
  artworks: the rights note says never to let one pass for the work, place or person the story is
  about.
- **NASA** needs no key. Only items credited to NASA alone (or to no one) are kept: a launch
  company's own photo, another agency's image or a named copyright is dropped. NASA imagery has
  no US copyright, but never imply NASA's endorsement, and keep NASA logos and staff out of
  promotional posts; the rights note says so.
- **Wellcome Collection** needs no key. Its open images of medicine, health and their history
  (prints, paintings, photographs, book pages) come through its Catalogue API and IIIF Image API,
  fetched at 2000px at most. Auto photo marks down its pictures of printed items (proclamations,
  notices, book pages) as text. Licences differ image by image, so only CC0, the Public Domain Mark
  and CC BY 4.0 are kept; BY-NC, BY-ND, share-alike and in-copyright images are dropped, and so is
  any image that is not open to all. Each pick is checked again by id. CC BY needs credit: the
  caption carries Wellcome's own credit line (title, credit, licence, "Source: Wellcome
  Collection") with the work's page. Its images can show real patients and medical procedures,
  so the rights note says never to let a patient stand for someone else's illness or story, and
  to keep anyone identifiable out of anything promotional.

The picker lists the stock sources first and the archives after them; one that needs a key is
dimmed until it has one. Not sources, and why: the Art Institute of Chicago's image server refuses
unattended downloads unless the app sends a named contact, Rijksmuseum's new API returns
linked-data ids only, Europeana's open set includes share-alike, and StockSnap, Burst and
Kaboompics have no public API.

**Which sources Auto photo searches** is the desk's `culture.photoSources`, in order (the picker
opens on its first ready one). Left out, it is the four stock sources (Unsplash, Pexels, Pixabay,
Openverse), plus the three museums when the desk's lane is about art, Wellcome Collection when it is
about health or medicine (wellness, fitness or beauty alone do not count), and NASA and the Smithsonian when it is
about space or science: the lane's lead line, or at least two of its lines, categories and audience,
must say so. No built-in desk's lane does. A design-system import can set it
(`draft.photoSources`). Every source can still be searched by hand in **Add photo**; the picker
says whether Auto uses it for the desk.

**Auto photo** picks one for you in one click, with no key. The app searches from the post's own words: its
title's nouns (3, then 2, then 1), then its category. It ranks what comes back by how well each
photo matches the post, how much of it survives the crop to the template's frame, and whether it
is sharp at that size. Openverse's Flickr files are 1024px, which goes soft at 1080x1350, so the
search keeps broadening until it has a few sharp candidates. The best one goes on the graphic, the
graphic renders, and the file downloads: a post's PNG, or a carousel's slides plus captions as a
ZIP. Nothing is marked exported, so the graphic stays editable. Each stage shows on the card as it
happens (search, rank, fetch, render, download). If a file can't be fetched or drawn, the next best
is tried. A rate limit stops the run. **Try another** passes over the current photo and earlier
auto picks. In the Review toolbar, **Auto photos** fills every selected graphic that has no photo
yet, one at a time, and never replaces a photo already chosen. Anonymous Openverse allows 100
requests a minute and 1,000 a day. One auto pick usually makes 3 to 5 requests, and at most 9 (5
searches and 4 photo lookups). A carousel whose every frame takes a photo costs more: the story's
searches once, a lookup per frame (more when a file cannot be used), and a search for any frame the
pool runs dry for, so 8 to 15 requests for a six-frame carousel. Unsplash, Pexels and Pixabay join
the search when their keys are set. Unsplash's demo limit of 50 requests an hour (Pexels': 200)
runs out quickly with bulk runs. When a source is rate limited or refuses, the run sets it aside
and finishes on the others; when none of the desk's sources is ready, Auto photo says so. Auto photo never picks from a desk's own library: those frames show
named people, so choosing one stays a person's call.

The credit is drawn up the graphic's right edge, written into the rights note and the caption
`.txt`, and listed in the export's `manifest.json`. Changing the photo on an approved graphic sends
it back to Review. An exported graphic's photo is locked. Photos are kept in `~/.culture-engine/media`
and embedded at render time, so rendering never touches the network. The page only ever sends a
provider and a photo id: the server looks the photo up and downloads it itself, through the SSRF
guard (12 MB cap, JPEG or PNG only). The source article's own image is never drawn. The one
exception is a video's cover frame, and only when the person importing the link asks for it
([Video links](#video-links)).

Cosmos (cosmos.so) is not supported. It has no public API, and its terms give no reuse rights to the
images people save there.

## Driving it from Claude Code (MCP)

`mcp/server.mjs` is a local MCP server, with no dependencies, so Claude Code can run the desk for
you. It checks the desks, imports a brand and previews it, adds sources, pulls, reads the queue,
looks at graphics, edits captions, approves and exports. It calls the running app's API, so the
app must be open. Register it once, from the folder the app runs from:

```bash
claude mcp add --scope user culture-engine -- node "$PWD/mcp/server.mjs"
```

For the `npm run dev` copy on 8792, register a second one that points at its data dir:

```bash
claude mcp add --scope user culture-engine-dev -e CULTURE_DATA_DIR=.culture-engine -- node "$PWD/mcp/server.mjs"
```

`npm run mcp:check` tests the connection. The tools are `culture_status`, `culture_desk`,
`culture_set_desk_enabled`, `culture_pull`, `culture_items`, `culture_import_link` (a video link
is read as a video; `formats` narrows the graphics made and `use_cover` asks for its cover frame),
`culture_check_feed`, `culture_keep_item`, `culture_follow`, `culture_import_finished` (finished PNG,
JPEG and MP4 files into Review, inline or from a JSON manifest), `culture_package_item`,
`culture_graphics`, `culture_view_graphic` (returns the PNG; `size` is `feed`, `story` or `reel`),
`culture_review`, `culture_set_layout`, `culture_photo_sources`, `culture_find_photos`,
`culture_set_photo`, `culture_auto_photo`, `culture_edit_captions`, `culture_export` (`sizes` lists
the sizes each graphic is written in; feed alone by default), `culture_sources`,
`culture_source_packs`, `culture_add_sources`, `culture_update_source`, `culture_design_systems`,
`culture_preview_design_system`, `culture_import_design_system`, `culture_design_system_draft`,
`culture_remove_design_system`, `culture_refresh_fonts`, `culture_edit_copy` (rewrite the words drawn on a
graphic that is still in Review; not a chat tool), `culture_articles`, `culture_write_article` and
`culture_review_article`, `culture_publish_article` for a desk with a journal (see Articles), and
`culture_podcast`, `culture_podcast_show`, `culture_research_topic` and `culture_add_to_show` (see
Podcast). Desks can be named by id or name.

Nothing is posted from the MCP either: approving is still the human gate, and export writes a ZIP
to a folder (`~/Downloads` by default).

## Browser extension

`extension/` is a Chrome extension (Manifest V3), **Culture Engine Capture**. On any page it reads
what you are looking at and sends it to a desk's feed, where it is scored and packaged into Review
like any other story. It sees:

- articles and news;
- Reddit threads, with their top comments;
- posts on X, Instagram, TikTok, LinkedIn, Bluesky, Threads, Facebook and Mastodon;
- YouTube videos;
- images;
- a selection;
- a section you pick on the page.

**Install.**
1. In Chrome, open `chrome://extensions`, switch on Developer mode and choose **Load unpacked**.
2. Pick this repo's `extension` folder.
3. In the app, open **Settings > Browser extension > Show pairing code**.
4. Paste the code into the extension's options page, which opens by itself the first time.

The code (`ce1-<port>-<token>`) carries the port as well, so the `npm run dev` copy on 8792 pairs
the same way.

That copy keeps its own data (`.culture-engine/` in the checkout), so nothing sent to it shows in
the everyday app. While the extension is paired with it, the popup and options page say **Test copy**
and offer to pair with the app. Paired with a copy that has stopped while the app is open on 8791,
the extension says so and asks for the app's code.

**Use.**
- **Toolbar button or Alt+Shift+C** opens the capture panel. It reads the page and fills in the
  headline, source and text, all editable. You also choose:
  - the reference image, or None;
  - the desk and categories;
  - whether to make the graphics straight away.
- **Pick a section, or Alt+Shift+S** highlights what a click would capture:
  - a whole post on a timeline or feed (a tweet, a Reddit post, a video card);
  - otherwise the nearest block worth reading.

  ↑ widens the highlight, ↓ narrows it, Esc leaves.
- **Right-click** sends the page, the selection, an image or a link.

**What the app does with a capture.**
- Posts from Reddit and the social networks come in as social items. Their rights note says
  commentary and link reference only, and the media is never reposted.
- The captured image is kept with the story as a reference and is never drawn into a graphic.
- A page captured twice (same address, tracking parameters and `#` dropped) comes back as a
  duplicate, the way a second import of a link does.

**Readers checked against the live sites (2026-12-13):**
- articles, on Wikipedia;
- YouTube watch pages and video cards;
- X, in its newer signed-out markup (plain `<article>`s, no test ids);
- Bluesky feeds and posts;
- TikTok video pages and profile cards.

Not yet seen live:
- Reddit, Instagram, LinkedIn, Threads, Facebook and Mastodon;
- X's older signed-in markup.

These sites change their markup without notice. When a reader misses, the capture falls back to
the page's own metadata, and every field stays editable before sending.

**Permissions.**
- `activeTab` reads only the tab you invoke it on, and only when you do.
- `scripting`, `contextMenus` and `storage` are also requested.
- The only host it can reach is the app on `127.0.0.1` / `localhost`.

There is no content script on every page, and nothing is sent anywhere else.
`node scripts/extension-icons.mjs` redraws the toolbar icons from `assets/brand/app-icon.svg`.
More in `extension/README.md`.

## Where things live

| | |
|---|---|
| `~/.culture-engine/pgdata` | the database (PGlite: Postgres in-process, no install) |
| `~/.culture-engine/media` | stock photos picked for graphics, and video cover frames that were asked for |
| `~/.culture-engine/brands` | logos uploaded with imported desks |
| `~/.culture-engine/finished` | finished graphics' files, copied in by an import, one folder per graphic |
| `~/.culture-engine/fonts` | extra font files for imported desks (Refresh fonts loads them) |
| `~/.culture-engine/mcp.json` | port and token for the MCP server while the app runs (0600, removed on quit) |
| `~/.culture-engine/capture-token.txt` | the browser extension's pairing token (0600; kept across launches, replaced by Settings > Browser extension > New code) |
| `~/.culture-engine/server.log` | the server log for the current launch (app menu > Show Server Log) |
| `~/.culture-engine/chat` | the empty folder chats run in (their Claude Code sessions sit under it in `~/.claude/projects`) |
| `~/.dgtl-studio/shows` | each brand's podcast: its show, its articles and its scripts (shared with the podcast tool) |
| `~/Downloads` | PNG and ZIP downloads from the app window |
| `~/.culture-engine/posting.json` | the social accounts each desk posts to (`npm run posting:connect` writes it; see Posting) |
| `lib/` | the engine: sources, video links, normalise, analyse, package, render, sizes, export, posting, store |
| `lib/vendor/` | copies of platform helpers (SSRF guard, zip, brand kit, brand assets): keep in step by hand |
| `migrations/` | the schema, applied on every start (idempotent) |
| `ui/` | the React workspace, bundled by esbuild into `ui/dist` on start when stale |
| `scripts/samples.mjs` | sample pulls and renders for one desk, in the dev database |
| `scripts/posting-connect.mjs`, `scripts/posting-check.mjs` | connect a desk's Instagram account, and check it without posting (see Posting) |
| `assets/` | vendored fonts, one folder per family with its licence (Manrope, Bricolage Grotesque, Space Grotesk, Geist, Inter, JetBrains Mono, EB Garamond, Roboto: OFL; Technor: ITF Free Font License), and desk logos |
| `mcp/` | the MCP server for Claude Code |
| `extension/` | the Chrome extension (load unpacked); its token copy `styles/dgtl-tokens.css` is pinned to `ui/dgtl-tokens.css` by a test |

## Security

The server binds to 127.0.0.1 only. It refuses any Host other than `127.0.0.1:<port>` /
`localhost:<port>` (DNS rebinding), refuses a foreign `Origin`, and `/api` needs either a
per-launch session cookie (HttpOnly, SameSite=Strict, named per port) that only loading the app
sets, or the per-launch bearer token in `~/.culture-engine/mcp.json`, which only your user can read.
Mutating requests must be JSON. Feed and link fetches go through the SSRF guard. The page has a
strict CSP. The chat routes (`/api/chat/*`) sit behind the same guard but take the cookie only, never
the MCP token, and closing the window or quitting stops a turn and the Claude Code process with it.

The browser extension uses a third credential, the capture token in
`~/.culture-engine/capture-token.txt` (0600). It opens exactly two routes, `GET /api/capture/desks`
and `POST /api/capture`, and nothing else.
- A request from a `chrome-extension://` origin is refused everywhere else.
- The pairing code is shown only to the app window (the cookie): the MCP token and the capture
  token cannot read it.
- **New code** replaces the token, and the old one stops working at once.

Captured links are fetched through the same SSRF guard as any import.

A video link's preview (`POST /api/video/preview`) reads the platform through the same guard. The
page is never given a platform address: the cover it shows comes from `GET /api/video/cover` by a
`platform-id` key, and that route serves only covers the server fetched itself.

A finished-graphics import (`POST /api/finished`) reads files from paths on this Mac, so it takes
only the app window's cookie or the MCP token. The capture token cannot reach it. It reads only
files whose contents are a PNG, a JPEG or an MP4-family video, and it serves them back only by the
stored names it recorded, never by a path.

## Test

```bash
npm test
```

Engine, render and settings tests moved from the platform, plus server-guard tests, a no-hex check
on the app's CSS, and drift checks that pin `lib/vendor/brandKit.js` and `ui/dgtl-tokens.css` to
the DGTL monorepo's canonical token files. Those two, and the one that pins the story and reel safe
zones to the brand kit, need a dgtl checkout: they run in dgtl's mirror,
or here with `DGTL_REPO=~/dgtl npm test`, and skip otherwise. `culture-desks` checks the Oction kits and the source library,
`culture-import` the design-system importer and stored desks, `culture-advisor` the advisor
against the kinds of headline that used to flood the feeds, `culture-social` following people
and searches (feed URLs, untitled posts, Google News, the advisor's person path), `culture-gallery-wall` the
gallery_wall pack and photos on every carousel frame, `culture-layouts` every pack's layouts and
the Layout route, `culture-photo-sources` each photo source against canned answers (keys, licence
filters, ids, credits, Wellcome's per-image licences, Pixabay's cache, the desk's Auto sources,
the CSP), `culture-clipvault` the owner's ClipVault as a photo source against a stand-in ClipVault
(GETs only, opted-in desks only, the window only, the original never changed), and `mcp` the MCP server
against a stand-in app. `tests/chat.test.js` pins the chat's lockdown (no key in the
environment, WebSearch plus exactly the allowed desk tools, no bypass, a stray tool stops the
turn), runs turns against a fake Claude Code, checks against a stand-in app that every desk tool
stays on the chat's desk and that captions on an approved graphic are refused, and checks the
history's per-desk isolation; no test starts the real binary. `tests/capture.test.js` covers the capture routes:
- which credential opens what;
- pairing that only the window can see;
- the token file and its rotation;
- a Reddit capture packaged with its rights notes;
- duplicates and switched-off desks.

`tests/capture-extension.test.js` checks the extension's manifest, token copy, no-hex rule,
pairing codes and its page readers' helpers.

`tests/culture-posting-scripts.test.js` covers connecting and checking an account against a fake Meta:
the check cannot publish, and a token never reaches an address, the screen or an error.

`tests/culture-podcast.test.js` covers topics, reading and weighing pages, the fact check, research with
a fake Claude, shows against a stand-in for the podcast tool, jobs, and what the MCP token may start.

`tests/culture-video.test.js` covers video links against canned platform answers (no network):
- which links are one video, and which are left to the ordinary reader;
- what is kept and dropped from a caption;
- each platform's read, including a consent wall, a removed TikTok and Instagram's sign-in shell;
- a TikTok and a YouTube video packaged, with the creator credited;
- the cover frame: off by default, drawn and noted when asked for, added later from Review;
- the preview and cover routes.

`tests/culture-sizes.test.js` covers the feed, story and reel sizes:
- the size list, and that an unknown size is refused;
- where each pack's layout lands on a 9:16 canvas;
- every layout of every template of every pack drawn at story and reel size, with a pixel check
  that no type, mark or credit is outside the safe zone (the slash bar, its Split and the ghost
  question mark are the named exceptions);
- scrims that follow the type, the bar and waves reaching both edges, a Split's photo reaching
  the top of the frame, and the poster grounds' 9:16 files;
- sizes through download and export, and the manifest;
- the safe zones against the brand kit's `dgtl-social.css`, when a dgtl checkout is in reach.

`npm run dev` runs a second copy on port 8792 with its database in `.culture-engine/` here
(gitignored), so trying things out never touches your real desk.
