# DGTL content pack

Cuts raw clips and photos to the DGTL Studios packaging spec: the right frame size, the DGTL
lockup, the series tag, the hook, burned-in captions and the end card. It exists so that an editor's
batch day goes into choosing moments, not into rebuilding the same graphics by hand.

The spec it implements is the "Packaging spec" section of the *DGTL Studios Season 2 — Content and
distribution strategy* doc. This tool runs on your Mac and sends nothing anywhere.

## Setup

- **ffmpeg** with libass and zimg. The Homebrew build has both: `brew install ffmpeg`.
- **Python 3.10+** with **Pillow**: `python3 -m pip install pillow`.
- Nothing else. Manrope is vendored in `fonts/` (SIL OFL, licence in `fonts/OFL.txt`). The logo
  PNG is in `assets/`. Brand colours are read from `engine/dgtl-brand-kit/assets/dgtl-tokens.css`
  every run, so a token change reaches the exports.

## Use it

One clip:

```bash
python3 tools/content-pack/dgtl_pack.py one "/Volumes/Vault/S2/2026-12-04_build-day/raw/IMG_4021.MOV" --page build --ep 4 --series "The Build" --hook "14,000 sq ft and no lights yet." --captions "/Volumes/Vault/S2/2026-12-04_build-day/raw/IMG_4021.srt" --start 00:12 --end 00:41 --formats 9x16,4x5 --cleared
```

A week's batch, exported from the vault sheet as CSV:

```bash
python3 tools/content-pack/dgtl_pack.py batch "/Volumes/Vault/S2/week-50.csv"
```

Add `--dry-run` to see the ffmpeg commands without writing anything. `--help` on either command
lists every option.

## What every export gets

| Spec item | What the tool does |
| --- | --- |
| Master formats | `9x16` 1080×1920, `4x5` 1080×1350, `16x9` 1920×1080. H.264 high, CRF 18, AAC 48 kHz stereo, `+faststart`, tagged bt709. |
| Cinematic 16:9 footage | **Letterbox stack** when the source is much wider than the frame. The film stays uncropped in the middle, with the title above and captions below. Otherwise it's a cover crop, centred on `--focus x,y` (0–1). |
| Hook | The `--hook` line, large and white, from 0 to 2.5 s. Use `--start` at the vault's hook timestamp so the clip opens on its strongest moment. |
| Captions | Burned in from an SRT, Manrope Bold, white with a soft dark halo, never gold. Long cues are split into beats of up to 4 words (`--caption-words`). They stay out of the bottom 20% and the right-edge button column of a vertical frame. |
| Lockup | The DGTL wordmark at 68% opacity with a soft shadow, in the page's fixed corner from `pages.json`. |
| Series tag | "S2 · EP 04 · THE BUILD" in gold on a dark chip, from 0 to 2.5 s only. |
| Title | Letterbox stack only, in the band above the film. When the band is too thin and there are no captions, it goes below the picture. Otherwise it's skipped, with a note. |
| Ending | 16:9 gets a 1-second black end card with the gold line from `--endcard` (default: the page's line in `pages.json`). Vertical pieces end clean so they loop. |
| Covers | A `_cover.jpg` is saved beside each 9:16 and 4:5 video, taken at 1 s, so it shows the tag and the hook. |
| File names | `S2_EP04_BUILD_lens_9x16_v1.mp4`. With no episode, the source name keeps it unique: `S1_PREVIOUSLY-ON-DGTL_IMG-4021_hub_4x5_v1.jpg`. |
| Where they go | The vault's `exports/` folder beside `raw/` and `selects/`, or `--out`. Re-runs skip files that exist; use `--force` to redo them. |

Real-world footage the tool handles:
- **iPhone HDR** (HLG, Dolby Vision, PQ) is tone-mapped to SDR, so exports don't come out grey.
- **Rotation metadata** is respected.
- **Variable frame rate** is snapped to a standard constant rate.
- **Clips with no audio** get a silent stereo track.
- **HEIC photos** are converted with macOS `sips`.

## The clearance gate

Nothing becomes a postable export until its rights are cleared.

- **`batch`** renders only rows whose `Clearance` is `Cleared`. Every other row is listed with
  the reason it's waiting.
- **`one`** without `--cleared` writes a `DRAFT_` file into `exports/drafts/`.

## Audio

Club and event audio usually carries copyrighted music, and posts with it get muted or claimed.

- **`--audio keep`** (default) keeps the sound.
- **`--audio mute`** replaces it with silence, so you can add a platform sound when you post.
- **`--audio path/to/track.wav`** lays in a licensed track, faded out over the last second.

In a batch, a row tagged `Copyrighted music` is muted unless `Audio replace` names a track. The
tool doesn't know what DGTL is licensed for: that's on the person filling in the row.

## Captions

The tool burns in an SRT; it does not transcribe. Make the SRT in DaVinci Resolve
(Timeline → Create Subtitles from Audio, then export SRT), CapCut, or any captioning tool. Keep it
timed to the **source** clip: the tool shifts and trims it to match `--start` and `--end`.

## Batch manifest

One row per piece, headers as in `examples/vault-manifest.example.csv`. Header case and spacing
don't matter. Relative paths are read from the CSV's folder.

| Column | Meaning |
| --- | --- |
| `Source` | Clip or photo path (required) |
| `Clearance` | Only `Cleared` renders |
| `Page` | `hub`, `lens`, `nights` or `build` (keys of `pages.json`) |
| `Season`, `Episode`, `Series` | Drive the tag and the file name |
| `Start`, `End` | In and out points, as `00:12`, `1:02:03.5` or seconds |
| `Hook`, `Title` | On-screen text |
| `Captions` | SRT path |
| `Audio` | The vault's audio tag; `Copyrighted music` or `mute` mutes |
| `Audio replace` | Licensed track to lay in |
| `Formats` | e.g. `9x16,4x5` (default `9x16`) |
| `Layout` | `auto` (default), `crop` or `letterbox` |
| `Focus` | Crop centre `x,y` from 0 to 1 (default `0.5`) |
| `Endcard` | Gold line for 16:9, or `none` |
| `Version` | The `vN` in the file name (default 1) |

## Not in v1

- **Pillarboxing.** Vertical footage into 16:9 is refused, because verticals ship as 9:16 and 4:5. `--layout crop` forces a crop.
- **Blurred backgrounds behind a letterbox.** The bands are brand black.
- **Grading.** Log footage (Apple Log, S-Log, C-Log, V-Log) passes through ungraded and will come out flat and grey. Export graded selects from Resolve first, then pack those.
- **Transcription, music licensing, and posting.**

## Changing the look

- **Sizes, margins and timings** are constants at the top of `dgtl_pack.py`: `SAFE`, `TYPE`, `OPEN_SECONDS`, `LOGO_OPACITY`.
- **Corners and end-card lines** are set per page in `pages.json`.
- **Colours** come from the brand kit.
- **The logo PNG** is generated from the brand kit's SVG. If the SVG changes, regenerate it from the repo root (this needs `sharp`, which is installed in `platform/node_modules`):

```bash
cd platform && node -e "require('sharp')(require('fs').readFileSync('../engine/dgtl-brand-kit/assets/logos/logo-white-gold.svg'),{density:300}).resize({width:1200}).png().toFile('../tools/content-pack/assets/dgtl-logo-white-gold.png').then(i=>console.log(i))"
```

## Tests

```bash
python3 -m unittest discover -s tools/content-pack/tests -v
```

The pure helpers need only the standard library. Two render tests run real ffmpeg on synthetic
footage and are skipped when ffmpeg or Pillow is missing.
