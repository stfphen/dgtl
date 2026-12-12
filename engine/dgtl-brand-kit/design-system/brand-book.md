DGTL is black, gold and Manrope. Attention is rationed: most of every surface is quiet near-black, and gold lands once. One system covers the web, the apps and every DGTL social page.

## Emphasis, loudest first

1. **One gold moment per view.** `gold` marks the primary action, the hero's accent phrase or the one key number. Never three of them.
2. **Big white type.** Headlines and key values in `text`, weight 700–800, tight tracking.
3. **Muted support.** `text-muted`, then `text-dim`. Most pixels are quiet.
4. **Near-invisible structure.** `border` hairlines and the near-black ladder (`bg`, `surface-1`, `surface-2`) do the layout. No grey panels, no bright dividers.
5. **Atmosphere.** A barely-visible top vignette and the spark watermark. Felt, not seen.

If something feels off, it is almost always a ratio problem: too much gold, borders too bright, or text not muted enough. Fix ratios before redesigning.

## Content fundamentals

- **Voice:** confident, energetic, results-first. Action verbs (empower, unlock, elevate, scale). Concrete numbers over adjectives. Casual-professional.
- **CTAs end in an arrow:** "Book a Call →", "View Work →", "Follow @dgtlgrowth →". The arrow is a brand tic; use it on every call to action.
- **Headline patterns that work:** "Websites That Win. Software That Scales." · "Receipts, Not Promises." · "Proof, Not Promises".
- **Empty states invite action:** "Nothing here yet — create your first campaign".
- **No invented facts.** Never state DGTL clients, case studies, stats or testimonials that are not in DGTL's verified brand facts. On social graphics every number carries a source line.
- **Emoji:** none in body copy or on graphics. A verbatim client testimonial keeps its own.

## Colour

- Set every page on `bg`. Raise with `surface-1` (inputs, wells) and `surface-2` (panels, sidebars, table heads). Over textures or photos, cards use `surface-card`.
- Text: `text` for primary copy on `bg`, `surface-1` and `surface-2`; `text-muted` for secondary; `text-dim` for captions and metadata; `gold-tan` for eyebrows.
- `text-ghost` is for oversized statement lines only, with a gold finale. It sits at 2.9:1 on `bg`, below the 3:1 floor for large text, so never use it for words someone has to read.
- `gold` is the accent, not a theme. Gold chips use `gold-tint` behind `gold` text. Anything filled with `gold` takes `on-gold` text at weight 700.
- States use the functional pairs, never gold: `success`/`success-tint`, `warning`/`warning-tint`, `error`/`error-tint`, `info`/`info-tint`.
- Charts use `chart-1` … `chart-6` in order, with `chart-grid` gridlines and `text-dim` axis labels at 11–12px. Gold leads the primary series.
- Wrong yellows (#FFD700, #FFC107) are not DGTL gold. There is no light mode unless one is asked for, and then it is a deliberate inversion.

## Type

- Manrope everywhere (`font-sans`), weights 400–800, from Google Fonts.
- Web: `h-display` for heroes (it scales down to 40px on small screens), `h-section` for section titles, `panel-title` in apps, `body` for reading, `small` for meta, `eyebrow` uppercase in `gold-tan`, `metric` for big gold numbers with tabular figures.
- Social canvases have their own scale, in the Social tokens (`sc-display` … `sc-number`). See the Social system below.

## Geometry, depth and motion

- Three radii only: `r-control` (7px) for buttons and inputs, `r-card` (16px) for cards, panels and modals, `r-pill` for pills, badges and avatars. Sharp corners or 24px blobs are off-brand.
- Controls are about 48px tall. Content column `content-max`, gutters `space-gutter`, card padding `space-card`, grid gaps `space-grid`.
- Depth comes from `border` plus `shadow-card`, not from lighter fills. Glassy bars use `glass-bg` with an 8px blur and a `border-subtle` bottom hairline.
- Focus: `gold` border plus a 3px `gold-ring` halo, everywhere. No blue default rings.
- Motion is subtle and confident: about 600ms fade-and-rise reveals, `translateY(-2px)` hover lifts, count-up numbers, 36–42s marquees. Everything stops under `prefers-reduced-motion`.

## Logos

- **Wordmark** (`Logos/logo-white-gold.svg`): white letters and a gold spark. Use it at 26px tall in navigation and 80px on a 1080 social canvas. Never recolour or redraw it, and never put it on a light chip.
- **Spark** (`Logos/spark.svg`): the gold bolt alone. Use it as a brand mark or as the watermark: huge, rotated about −12°, at 4–6% opacity behind content.
- Client logos live in the DGTL repo's brand kit only, white on dark, never recoloured, and only where the relationship is public.

## Iconography

DGTL has no icon font of its own. Use simple line icons as inline SVG with `stroke: currentColor` at 1.5–2px, sized 16–20px (the platform admin uses lucide-react). Feature icons sit in a 40–44px chip with a 10px radius, `gold-tint` behind a `gold` icon. Arrows in CTAs are the typographic `→`, not an icon.

## Web and app components

`Button`, `Card`, `Pill`, `Input`, `Table` and `GlassBar` are the primitives, as classes in `components/bundle.css` (`.btn-primary`, `.card`, `.pill`, `.input`, `.table`, `.glass-bar` …). Each card in Components says when to use it. Give each view region one primary button. Everything else is secondary or ghost.

## Social system

Every DGTL Instagram page shares this identity. Pages differ by **name, template mix and subject, never by colour**. Gold is the only accent across the whole network.

**The page lockup** (`Lockup`): wordmark, a hairline in `border-strong`, then the page's descriptor (REELS, TRAVEL, GROWTH …) in Manrope 700, uppercase, tracking 0.18em, in `text`. It goes on single posts, carousel covers and last slides, stories, reel covers and end cards. Inner carousel slides carry the handle instead. Never set the descriptor in gold.

**Canvases** (`SafeZones`). Keep every word and face inside the safe zone:

| Format | Size | Safe zone |
|---|---|---|
| feed | 1080 × 1350 | `sc-margin` all round (covers the 3:4 grid crop) |
| story | 1080 × 1920 | top `sc-story-top`, bottom `sc-story-bottom` |
| reel | 1080 × 1920 | top `sc-reel-top`, bottom `sc-reel-bottom`, right `sc-reel-right` (the action rail) |
| cover | 1080 × 1920 | y `sc-cover-top` to 1920 − `sc-cover-bottom`, which survives both the 3:4 and 4:5 crops |
| square | 1080 × 1080 | `sc-margin` all round |
| linkedin | 1200 × 627 | `sc-linkedin-margin` all round |
| linkedin-square | 1200 × 1200 | `sc-margin` all round |
| x | 1600 × 900 | `sc-x-margin` all round |

These eight formats are the only ones. DGTL's own post batches (`social/` in the repo) use the same tokens.

**Type on a 1080 canvas** (1 canvas px ≈ 0.36pt on a phone):

| Class | Size token | Use |
|---|---|---|
| `.sc-display` | `sc-display` 132px, 800 | hero statement, 3 lines max |
| `.sc-headline` | `sc-headline` 84px, 700 | slide titles, photo headlines |
| `.sc-title` | `sc-title` 56px, 700 | step titles, places, names |
| `.sc-body` | `sc-body` 40px, 500 | carousel body, 6 lines max |
| `.sc-label` | `sc-label` 28px, 700 | eyebrows in `gold-tan`, uppercase |
| `.sc-meta` | `sc-meta` 26px, 500 | sources, counters, credits in `text-dim` |
| `.sc-number` | `sc-number` 300px, 800 | the one big number, in `gold` |

`sc-meta` is the floor: nothing on a canvas is smaller. Headlines balance their own lines. One accent phrase per headline, in `gold`.

**The gold budget on social:** one gold moment per frame, plus the spark in the lockup. That moment is an accent phrase, the big number, the CTA chip, the active caption word or a lower-third rule. Gold never fills a background, sets body copy or marks a state. Functional colours are not used on social graphics.

**Grounds.** Type-led posts sit on `bg` with the vignette and the spark watermark. Photo-led posts are full-bleed photographs with text in `text` on a black scrim (`sc-scrim-foot`, `sc-scrim-mid`, `sc-scrim-head`), never on a coloured box. Photos are graded in ClipVault's DGTL Grade first: travel `warm-contrast`, reels stills `film-muted` or `nightlife-neon`, growth `product-crisp`.

**Burned-in captions** (`ReelOverlay`, ClipVault Studio's `dgtl` preset): Manrope ExtraBold 84px, `text` with a 6px black outline, the active word in `gold`, sentence case, 3 words a line, centred at 64% of the height.

**Motion.** The hook is on screen in the first frame. Text enters over `sc-enter` with `sc-ease` and a 24px rise, and leaves on a cut. Hold every text frame at least 1.2s. No spins, glitches or zoom punches. End on the `EndCard` for 1.5s. Loudness −14 LUFS.

**Post copy.** Line one is the hook, under 125 characters. Then the body, one CTA line and 3–5 specific hashtags at the end. Every image gets alt text.

**Rights.** Every asset is `owned`, `cleared`, `credit` (cleared with credit, shown on the graphic and in the caption) or `not-cleared`, which is never published. Client deliverables are `not-cleared` until a client agrees in writing.

**Templates.** The Social templates group shows one worked example per template family: `CarouselCover`, `CarouselSlide`, `CarouselEnd`, `Statement`, `BigNumber`, `MythFact`, `Quote`, `PhotoPost`, `DestinationCover`, `Location`, `ReelCover`, `ReelOverlay`, `ShotOn` and `EndCard`. Photo slots are left empty on purpose. Build new posts by filling these, not by drawing new layouts.

**Launch pages:** `@dgtlreels` (video showcase: reels about 70%, carousels about 30%), `@dgtltravel` (destination photography: photo carousels about 60%, reels about 30%, location cards about 10%) and `@dgtlgrowth` (marketing playbooks linking to dgtlgroup.io: text carousels about 60%, big numbers about 20%, statements and myth/fact about 20%). Each posts three feed posts a week, with stories on posting days, for the first 12 weeks.

## Not synced

From the repo's brand kit, the marketing components (hero, marquee, stats band, statement line) and app components (app shell, sidebar, modals, charts, empty states, auth) are guidance only, so they have no cards here yet. Neither do the 18 client logos. The kit's display size `clamp(40px, 6vw, 70px)` is recorded at its 70px maximum.
