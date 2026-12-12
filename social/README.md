# social/ — DGTL branded social assets

Static social graphics for DGTL's own channels, built in HTML on the brand kit and rendered to PNG.
They sit with the publishing half of the repo: top-of-funnel content, like the journal and pitches.

```
social/
├── social.css          # shared artboard layer: sizes, chrome, primitives (tokens only)
├── render.py           # renders a batch to PNG + a contact sheet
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

- **Tokens only.** `index.html` links `engine/dgtl-brand-kit/assets/dgtl-tokens.css` and
  `social.css`. Neither the per-artboard styles nor `social.css` contain hex literals. Tints use
  `color-mix()` on the tokens.
- **One gold moment per asset**, plus the wordmark's bolt. States and decoration are never gold.
- **Every claim traces to `engine/dgtl-pitch-pages/references/brand-facts.md`.** The manifest
  quotes the section behind each asset. A new figure needs a source before it goes on an artboard.
  Testimonials are verbatim.
- **No third-party photography.** Creator media in `journal/packs/*/media` belongs to the creators.
  Client marks come only from `engine/dgtl-brand-kit/assets/logos/`, white and never recolored.
- **Stories** keep text out of the top and bottom 250px, which the platform UI covers.

## Formats

| key | size | use |
|---|---|---|
| `f45` | 1080×1350 | Instagram / Facebook feed (4:5) |
| `sq` | 1080×1080 | square feed |
| `story` | 1080×1920 | story / reel cover |
| `li` | 1200×627 | LinkedIn / link image |
| `lisq` | 1200×1200 | LinkedIn square |
| `x` | 1600×900 | X / landscape |

## Adding a batch

Copy `batch-01/` to `batch-NN/`, and replace the artboards and the manifest. Each artboard is a
`section.ab.<format>` with a unique `data-id`, which becomes the PNG filename.
