# Journal share cards

The link-preview image (`og:image`) of every Journal page: one 1200×627 card per page, words only,
in the DGTL look. `cards.json` is the source. Everything else here is built from it.

```bash
python3 tools/build-share-cards.py             # render every card and stamp the pages
python3 tools/build-share-cards.py --swatches  # also render one card in all four colour options
python3 tools/build-share-cards.py --check     # what the release gate runs; changes nothing
```

The build writes `index.html` (open it for a gallery), renders it with `social/render.py`, saves
each card as a JPEG at its `file` under `journal/`, puts the `og:image` and `twitter:image` tags
(with size and alt text) into the hand-built pages, and records the result in `cards.lock.json`.
Generated pages (articles, the archive, the roster) get their tags from their own builder, so run
`tools/build-roster.py` and `tools/build-journal.py` after adding a card for one of them.

## Change a card's colour

Set `"theme"` on the card in `cards.json` and run the build.

| theme | look |
|---|---|
| `noir` | black ground, white headline, key phrase in gold |
| `gold` | black ground, gold headline, key phrase in white |
| `graphite` | charcoal ground in a hairline frame, white headline, key phrase in gold |
| `mono` | black ground, all-white headline under a short gold rule |

A card with no `theme` takes the default for its `kind` (`defaults` in `cards.json`): site pages and
articles are `noir`, profiles `gold`, features `graphite`, case studies `mono`.

All four stay inside the kit (`engine/dgtl-brand-kit/references/social-system.md` §4): a black
ground, gold as the only accent, one gold moment a card. A light ground or a second accent colour
is a kit change first, not a new theme here. A theme is a few `--c-*` slots in `cards.css`, tokens only.

## Add a page

Every Journal page needs a card, and the check fails without one. Add an entry:

```json
{ "page": "journal/packs/<slug>/index.html", "file": "journal/packs/<slug>/media/og.jpg",
  "kind": "profile", "kicker": "Profile", "title": ["First *Last.*"], "lede": "The page's own tagline." }
```

- `title` is one to three lines. Mark one key phrase with `*asterisks*`.
- The words repeat the page's own title and description. A card adds no claim.
- The headline is sized to fit. If the build says a card does not fit, cut words.
- An article's card is `journal/articles/<slug>/media/og.jpg`. The article builder uses it as the
  share image when it exists, and the hero otherwise.
- A card for an article that is still `status: draft` can be added ahead of time. It is skipped until the
  article is published, then `build-journal.py` followed by this build renders it.
