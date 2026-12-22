# Owners Lounge brand kit (The Hallmark)

Owners Lounge is DGTL's high-ticket event series, on Instagram as `@ownerslounge`. It is a brand of
its own, not a DGTL surface: it does not use the DGTL black and gold tokens.

The owner chose this look, The Hallmark, on 2026-12-21, after asking for the register of Audemars
Piguet and American Express experiences: a small wordmark, no accent colour, one engraved device,
and photographs doing the work.

## The look

| | |
|---|---|
| Ink `#101214` | The ground, about 70% of any layout |
| Paper `#EFECE6` | Text on ink; the ground for partner posts and cards |
| Platinum `#B9BCC0` | The seal, stamps, rules and small captions. Never a fill |
| Graphite `#1D2024`, Slate `#4A4D52` | Raised panels; secondary text on paper |
| Marcellus Regular | Wordmark (capitals, tracked 0.26em), headlines in sentence case |
| Inter 400 / 500 | Body; captions in capitals tracked 0.2em |

- **The seal** (rosette with "OL") marks what is official: invitations and event announcements.
- **The stamps** replace slogans, always in this order: maker, year, edition, city.
- **Photography:** warm, low light; rooms, set tables, hands and details. No flash, no posed groups.

## What is here

```
brands/owners-lounge/
├── tokens.css  tokens.json   # the colours and type roles
├── logos/svg/                # wordmark, seal, two lockups; ink, paper, platinum; outlined
├── fonts/                    # Marcellus Regular and its SIL Open Font License
├── canvas/                   # the kit's artboards, a snapshot of the design canvas
├── tools/logos.py            # rebuilds logos/svg from the font (needs fontTools)
├── tools/build.py            # renders every asset to PNG and zips the Instagram starter kit
└── dist/                     # build output, gitignored
```

```bash
python3 brands/owners-lounge/tools/build.py
```

The build needs Python Playwright with Chromium, and a network connection for Inter. It prints
`clean` when nothing spills outside its frame. The nine starting posts are defined in `build.py`.

The six `canvas/HK-Teaser-*` artboards are the Edition 01 teasers, a feed post and a story each. They
state no city, date or venue, and the build writes them to `edition-01-teasers/` with captions.

The artboards in `canvas/` are edited on the design canvas
(<https://claude.ai/artifact/FBMgnw4SoRH7TxQ9ZLEjsq>), where a photo can be dropped into each photo
box. Copy them back here after a change there.

## Not confirmed

No event facts have been given yet. "By request", "Evening 01", "MMXXVI" as the founding year, and
every caption are sample copy. `[CITY]`, `[DATE]`, `[VENUE]`, `[NUMBER]` and `[PARTNER NAME]` are
placeholders. Check each one before anything is posted.

## Culture Engine

The desk `ds-owners-lounge` draws in this look. Marcellus is loaded from
`~/.culture-engine/fonts/owners-lounge/`. No Instagram account is connected to it.
