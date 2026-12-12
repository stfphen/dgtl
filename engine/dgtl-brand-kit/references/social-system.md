# DGTL social system: posts, stories, reels and the page network

Status: v1, 2026-12-11. Launch pages: `@dgtlreels`, `@dgtltravel`, `@dgtlgrowth`.

`brand-tokens.md` still governs everything: black ladder, gold `#F0CF50`, Manrope, the voice, the
fact rules. This file adds only what changes when the surface is a 1080px canvas seen on a phone.
It is the spec the social template engine (`engine/dgtl-social-graphics/`, not built yet) and
ClipVault Studio's caption preset are built against.

Files that implement it:

| File | What |
|---|---|
| `assets/dgtl-social.css` | social tokens (`--sc-*`) and classes. Load **after** `assets/dgtl-tokens.css`; it reads `--gold`, `--text` etc. from there |
| `assets/social/pages.json` | the page registry: one entry per Instagram page |
| `assets/social/specimens.html` | every canvas, the lockup and one worked example per template family, with safe-zone guides |
| `social/social.css` (repo root) | DGTL's own hand-built post batches (`social/batch-NN/`). It reads the `--sc-*` formats and safe zones from `dgtl-social.css` and declares no sizes of its own |

## 1. One network, one identity

Every DGTL page wears the same identity. Pages are told apart by **name, template mix and
subject**, never by colour.

- **No per-page accent colour.** Gold is the only accent across the network. A travel page in teal
  and a growth page in green would be three brands, and each would weaken the gold.
- **The page lockup** is the DGTL wordmark, a hairline, then the page's descriptor:
  `DGTL⚡ | TRAVEL`. It is the only place the page name is set in a fixed way. Never redraw the
  wordmark, never recolour it, never set the descriptor in gold.
- **Pages are config.** A page is an entry in `assets/social/pages.json` (handle, descriptor,
  link, pillars, template mix). Adding a page adds an entry. It never adds a template, a colour or
  a font. This is the same rule as tenants in `platform/`.

### The lockup

| Part | Spec |
|---|---|
| Wordmark | `assets/logos/logo-white-gold.svg`, 80px tall on every 1080 canvas (≈ 174px wide) |
| Hairline | 1px × 40px, `--border-strong`, 20px gap each side |
| Descriptor | Manrope 700, 28px, uppercase, tracking `0.18em`, `--text` |
| Placement | top-left at the margin on feed; top-left inside the top safe line on story, reel and cover |
| Where it appears | single posts, carousel covers and last slides, stories, reel covers, end cards. Inner carousel slides carry the handle in `sc-meta` bottom-left instead, so a carousel shows the lockup twice, not seven times |
| End-card size | 2× (wordmark 160px, descriptor 56px), centred |

The wordmark's spark rises above and below its letters. Align the descriptor to the letters'
centre (`align-items:center` does this, because the letters sit at the SVG's vertical middle).

## 2. Canvases and safe zones

All sizes are canvas pixels. On a phone, a 1080px-wide canvas shows at about 390pt, so **1 canvas
px ≈ 0.36pt**.

| Format | Size | Use | Keep text and faces inside |
|---|---|---|---|
| `feed` | 1080 × 1350 (4:5) | feed posts, every carousel slide | 72px margin all round |
| `story` | 1080 × 1920 (9:16) | stories | x 72–1008, y 250–1580 |
| `reel` | 1080 × 1920 (9:16) | text and graphics over reel video | x 72–920, y 220–1460 |
| `cover` | 1080 × 1920 (9:16) | reel covers | x 72–1008, y 312–1608 |
| `square` | 1080 × 1080 | square feed posts, when a square is required | 72px margin all round |
| `linkedin` | 1200 × 627 (1.91:1) | LinkedIn posts and link images | 60px margin all round |
| `linkedin-square` | 1200 × 1200 | LinkedIn feed | 72px margin all round |
| `x` | 1600 × 900 (16:9) | X and other landscape slots | 88px margin all round |

Why those lines:

- **feed:** the profile grid crops posts to 3:4, which trims about 34px from each side. The 72px
  margin already covers it.
- **story:** the top 250px holds the progress bar and account row. The bottom 340px holds the reply
  bar.
- **reel:** the right 160px holds the like/comment/share rail. The bottom 460px holds the caption,
  audio line and account row.
- **cover:** the profile grid shows the middle 3:4 of a reel cover (y 240–1680), and a 4:5 crop is
  y 285–1635. Inside y 312–1608 the headline survives both.
- **linkedin, linkedin-square, x:** no app UI sits over these images, so the margin only keeps text
  off the edge. The type scale in §3 is set for a 1080 canvas on a phone; a scale for these wider
  canvases is not set yet.

These eight formats are the only ones. Every surface that makes social graphics reads them from
`dgtl-social.css`, including `social/social.css` for DGTL's own batches; none declares its own sizes.

These are house rules, set a little wider than Instagram's current UI. Check them against a live
profile and a live reel once a quarter; if Instagram moves its UI, change the safe-zone tokens
(`--sc-story-*`, `--sc-reel-*`, `--sc-cover-*`) in `dgtl-social.css` and nothing else.

## 3. Type on a 1080 canvas

Manrope only. Two weights do the work: 800 for display, 500 for reading.

| Style | Size / line | Weight | Tracking | Use and limits |
|---|---|---|---|---|
| `sc-display` | 132 / 1.0 | 800 | -0.025em | Hero statement. 3 lines max, about 13 characters a line |
| `sc-headline` | 84 / 1.06 | 700 | -0.02em | Slide titles, photo headlines. 3 lines max |
| `sc-title` | 56 / 1.15 | 700 | -0.01em | Step titles, quote attribution, place names |
| `sc-body` | 40 / 1.35 | 500 | 0 | Carousel body. 6 lines max a slide, about 34 characters a line |
| `sc-label` | 28 / 1.2 | 700 | 0.15em, uppercase | Eyebrow / kicker, in `--gold-tan` |
| `sc-meta` | 26 / 1.3 | 500 | 0 | Source lines, slide counters, credits, in `--text-dim` |
| `sc-number` | 300 / 0.9 | 800 | -0.04em | The one big number, gold, tabular figures |

- **26px is the floor.** Nothing on a canvas is set smaller (≈ 9.4pt on a phone).
- **One accent phrase per headline**, in gold. In job files it is marked `*like this*`.
- Headlines balance their own lines (`text-wrap: balance`). Force a break only where the meaning
  needs one; in job files `|` starts a new line.
- No exclamation marks, no emoji and no hashtags on a graphic. Sentence case everywhere except
  labels and the descriptor.
- If a headline needs shrinking to fit, cut words instead. Shrunk headlines read as weak.

## 4. Colour, light and texture

**The gold budget: one gold moment per frame**, plus the spark inside the lockup. A gold moment is
one of these:

- an accent phrase in a headline
- the big number
- the CTA chip (gold fill, black 700 text)
- the active word of a burned-in caption
- the 4px rule on a lower third

Gold never fills a background, never sets body copy, never outlines a photo, and never marks a
state. The functional colours (`--success`, `--error` …) are not used on social graphics.

**Grounds.** Type-led posts sit on `--bg` (#000) with two textures from the kit: a barely-visible
top vignette, and the spark watermark (`assets/logos/spark.svg`, about 1500px tall, rotated −12°,
5% opacity, bleeding off the right edge). Photo-led posts are full-bleed photographs.

**Text on photos** is always `--text` on a scrim, never on a box:

- bottom scrim: black 88% at the foot, 60% at 30% up, clear by 62%
- top scrim (behind the lockup): black 55% to clear over the top 22%

If a bright photo still fights the text, move the text or pick another frame. Never add a
coloured panel.

**Photo grading.** Photos go through DGTL Grade in ClipVault before they reach a template:

| Page | Default preset | Also |
|---|---|---|
| `@dgtltravel` | `warm-contrast` | `soft-editorial` for bright daylight sets, `film-muted` for overcast |
| `@dgtlreels` (stills) | `film-muted` | `nightlife-neon` for night and stage work |
| `@dgtlgrowth` | `product-crisp` | (mostly type-led; photos are rare) |

DGTL Grade works on camera RAW stills. Video has no DGTL grade in the pipeline yet. Until it does,
reels use the footage as delivered.

## 5. Components

| Component | Spec |
|---|---|
| **Lockup** | §1 |
| **Eyebrow** | `sc-label`, `--gold-tan`, sits 24px above the headline it introduces |
| **Accent phrase** | `--gold` on one phrase of a headline |
| **Big number** | `sc-number` in gold, `sc-title` label under it in `--text`, `sc-meta` source line at the foot |
| **Source line** | `Source: <publisher>, <year>` in `sc-meta`. **Required on every number and claim.** No source, no number |
| **Slide counter** | `2/7` in `sc-meta`, bottom-right, on every carousel slide but the cover |
| **Swipe cue** | `Swipe →` in `sc-meta`, bottom-right of a carousel cover |
| **CTA chip** | gold fill, black Manrope 700 at 32px, pill radius, 24px × 40px padding. Last slide or end card only. One per post. Always ends in `→` |
| **Location tag** | place name in `sc-title`, region and country in `sc-label`, coordinates in `sc-meta` with tabular figures |
| **Quote** | quote in `sc-headline` (no quote marks drawn as decoration), name in `sc-title`, role in `sc-label` |
| **Lower third** | 4px gold rule, name in Manrope 700 44px, role in `sc-label`. Exported as a transparent PNG and laid over video |
| **End card** | black, spark watermark, 2× lockup centred, handle in `sc-title`, one CTA chip. On screen 1.5s |

## 6. Burned-in captions (Studio preset `dgtl`)

ClipVault Studio burns captions with its own ASS builder (`pipeline/lib/captions.py`,
`CaptionStyle`). The DGTL preset is these values:

| Field | Value | Why |
|---|---|---|
| `font` | Manrope ExtraBold (the static TTF's family name) | Manrope everywhere |
| `size` | 84 | Manrope is wider than the default condensed face; 84 holds 3 words a line |
| `primary` | `F0F0F0` | `--text` |
| `highlight` | `F0CF50` | `--gold`: the active word is the frame's one gold moment |
| `outline_px` | 6 | legible over any footage without a box |
| `shadow_px` | 0 | the kit has no glow or drop shadow on type |
| `uppercase` | `False` | sentence case reads calmer and matches the brand |
| `pos_y` | 0.64 | ≈ y 1229, inside the reel text zone (y 220–1460) |
| `words_per_line` | 3 | |
| `pop_scale` | 106 | confident, not bouncy |
| `pop_ms` / `fade_in_ms` / `fade_out_ms` | 60 / 80 / 40 | Studio defaults |

Studio needs the Manrope ExtraBold `.ttf` in its `assets/fonts/` folder for libass to find it. The
`.woff2` files in ClipVault's web app are for the browser.

## 7. Motion (reels and stories)

- **The hook is on screen in the first frame.** No fade up from black, no logo sting at the start.
- Text enters with a 300ms ease-out (`cubic-bezier(.2,.7,.2,1)`), 24px rise plus fade. Text leaves
  on a cut.
- Hold every text frame long enough to read twice: at least 1.2s, or 0.3s a word if longer.
- Cut on the beat. No spins, glitches, zoom punches or bounce. The kit's motion is "subtle and
  confident".
- End on the end card for 1.5s.
- Loudness −14 LUFS (Studio's render already does this).

## 8. Post copy

The brand voice still applies: confident, results-first, concrete, arrows after CTAs.

- **Line one is the hook** and must work alone, because the rest folds under "more". Keep it under
  125 characters.
- Then the body, then one CTA line, then 3–5 specific hashtags at the very end.
- No emoji on graphics. In captions, one at most, and only where the page's voice allows it.
- Every image post gets written alt text.
- Credit people and places by handle where they have one.

## 9. Facts and rights

- **No invented numbers, clients, quotes or testimonials.** Every number on a graphic has a source
  line. This is the kit's fact rule, and it matters most on `@dgtlgrowth` and, later, `@dgtlnews`.
- **Every asset carries a rights status** before it is scheduled:

  | Status | Meaning | Publishable |
  |---|---|---|
  | `owned` | shot by DGTL for DGTL | yes |
  | `cleared` | client or talent has agreed to this use in writing | yes |
  | `credit` | cleared on condition of credit | yes, with the credit on the graphic and in the caption |
  | `not-cleared` | anything else, including client deliverables by default | **no** |

  `engine/dgtl-creator-features/references/sourcing-and-rights.md` is the longer policy.
- Client logos come only from `assets/logos/`, white, unrecoloured, and only where the relationship
  is already public.

## 10. The launch pages

Full entries live in `assets/social/pages.json`.

| Page | Job | Pillars | Template mix |
|---|---|---|---|
| `@dgtlreels` | the network's video showcase | Cuts · Shot on · Behind the scenes | reels with burned-in captions about 70%, BTS carousels about 30% |
| `@dgtltravel` | destination photography | Destination sets · Places · Aerials | photo carousels about 60%, reels about 30%, location cards about 10% |
| `@dgtlgrowth` | marketing playbooks for brands and creators; sends people to dgtlgroup.io | Playbooks · By the numbers · Takes | text carousels about 60%, big numbers about 20%, statements and myth/fact about 20% |

**Starting cadence:** 3 feed posts a week per page, with stories on posting days, held for 12
weeks. Raise it only once the queue is two weeks deep. Every other page stays parked (bio, link,
a few pinned posts) until a launch page is running on schedule.

## 11. Template catalogue (for the engine)

The engine fills templates and never draws layouts by hand. Fourteen templates cover the three
launch pages. Fields marked `*` carry the message and must be filled.

| Template | Formats | Fields | Pages |
|---|---|---|---|
| `statement` | feed, story | kicker, headline\*, sub | all |
| `carousel-cover` | feed | kicker, headline\*, total\* | all |
| `carousel-slide` | feed | n\*, total\*, title\*, body | all |
| `carousel-end` | feed | headline\*, cta\* | all |
| `big-number` | feed, story | number\*, label\*, source\* | growth |
| `quote` | feed | quote\*, name\*, role, photo | all |
| `myth-fact` | feed | myth\*, fact\*, source | growth |
| `photo` | feed, story | photo\*, kicker, headline | travel, reels |
| `destination-cover` | feed | photo\*, place\*, region\*, count | travel |
| `location` | feed, story | photo\*, place\*, region\*, coords | travel |
| `reel-cover` | cover | photo\*, kicker, headline\* | reels, travel |
| `shot-on` | feed, reel | rows\* (`Camera: …`, `Lens: …`, `Settings: …`), photo | reels |
| `lower-third` | reel (transparent PNG) | name\*, role | reels |
| `end-card` | story, reel | cta\* | all |

`assets/social/specimens.html` shows one worked example of each family.

## 12. QA: check every post on the contact sheet

1. Lockup where §1 puts it, correct descriptor, wordmark untouched.
2. One gold moment, no more.
3. Every word inside its format's safe zone. Nothing under 26px.
4. Text on photos sits on the scrim and reads at thumbnail size.
5. Every number has a source line. Every asset is `owned`, `cleared` or `credit`.
6. Handle, link and CTA match the page's entry in `pages.json`.
7. Caption hook under 125 characters, alt text written.
