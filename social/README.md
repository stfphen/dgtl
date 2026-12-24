# social/ — DGTL branded social assets

Static social graphics for DGTL's own channels, built in HTML on the brand kit and rendered to PNG.
They sit with the publishing half of the repo: top-of-funnel content, like the journal and pitches.

The brand kit owns the social system: formats, safe zones, the type scale and the gold budget live in
`engine/dgtl-brand-kit/assets/dgtl-social.css` (the `--sc-*` tokens) and
`engine/dgtl-brand-kit/references/social-system.md`. This folder holds DGTL's batches and the
renderer, and reads those tokens. It declares no sizes of its own.

```
social/
├── social.css          # shared artboard layer: format classes, chrome, primitives (kit tokens only)
├── render.py           # renders a batch to PNG + a contact sheet
├── share-cards/        # the Journal's link-preview cards, built by tools/build-share-cards.py (own README)
└── batch-01/
    ├── index.html      # the artboards; open it in a browser for a gallery view
    ├── manifest.json   # per asset: format, headline, suggested caption, fact source
    └── dist/           # rendered PNGs (gitignored by the root `dist/` rule)
```

## Render

```bash
python3 social/render.py social/batch-01
```

This uses Python Playwright with the local `ms-playwright` Chromium, plus Pillow. The renderer
refuses to run if Manrope fails to load or an image is missing. It warns when anything spills
outside its artboard or an export comes out at the wrong pixel size.

## Rules

- **Tokens only.** `index.html` links `engine/dgtl-brand-kit/assets/dgtl-tokens.css`, then
  `engine/dgtl-brand-kit/assets/dgtl-social.css`, then `social.css`. Neither the per-artboard styles
  nor `social.css` contain hex literals or canvas sizes. Tints use `color-mix()` on the tokens.
- **Formats and safe zones come from the kit.** A new size or a moved safe zone is an edit to the
  `--sc-*` tokens in the kit, never a pixel value here. The artboard's padding is its safe zone, so
  keep every word inside it.
- **One gold moment per asset**, plus the wordmark's bolt. States, decoration and backgrounds are
  never gold.
- **Every claim traces to `engine/dgtl-pitch-pages/references/brand-facts.md`.** The manifest
  quotes the section behind each asset. A new figure needs a source before it goes on an artboard.
  Testimonials are verbatim.
- **No third-party photography.** Creator media in `journal/packs/*/media` belongs to the creators.
  Client marks come only from `engine/dgtl-brand-kit/assets/logos/`, white and never recolored.
- **Stories** keep text between `--sc-story-top` (250px) and `--sc-story-bottom` (340px from the
  bottom), which the progress bar and reply bar cover. `render.py` warns only when something leaves
  the artboard, not when text crosses into a safe zone, so a clean render does not prove a story is
  inside its zone. Check the contact sheet: nothing readable below the 1580px line.

## Formats

The class on `section.ab` is the kit's format name. Sizes and safe zones are the kit's tokens; the
pixel values here are for reading only.

| class | size | safe zone | use |
|---|---|---|---|
| `feed` | 1080×1350 | `--sc-margin` (72px) all round | Instagram / Facebook feed (4:5) |
| `square` | 1080×1080 | `--sc-margin` all round | square feed |
| `story` | 1080×1920 | top 250, bottom 340, sides 72 | stories |
| `reel` | 1080×1920 | top 220, bottom 460, right 160, left 72 | text over reel video |
| `cover` | 1080×1920 | top and bottom 312, sides 72 | reel covers |
| `linkedin` | 1200×627 | `--sc-linkedin-margin` (60px) all round | LinkedIn / link image |
| `linkedin-square` | 1200×1200 | `--sc-margin` all round | LinkedIn square |
| `x` | 1600×900 | `--sc-x-margin` (88px) all round | X / landscape |

## Adding a batch

Copy `batch-01/` to `batch-NN/`, and replace the artboards and the manifest. Each artboard is a
`section.ab.<format>` with a unique `data-id`, which becomes the PNG filename.
