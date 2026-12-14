# DGTLize

A DGTL tool that cuts Reels and TikToks to the beat. Drop in up to 50 clips and a song, pick
a vibe, and DGTLize reads every clip, plans an edit on the music, and renders a few
variations, each in a different order with a different opener. Export the ones you like at
1080×1920, with editable timelines for Resolve and Premiere.

It is a local Mac app in the ClipVault / Culture Engine format: a native window around a
local server, with all the work done on this machine. Nothing is uploaded anywhere.

This repository, `stfphen/dgtlize` (private), is DGTLize's home. It was split out of the DGTL
monorepo (`stfphen/dgtl`) with its history on 2026-12-13; dgtl keeps a read-only mirror at
`apps/dgtlize`, refreshed from here. Make changes here, never in the mirror.

## Run it

```bash
git clone https://github.com/stfphen/dgtlize.git ~/Code/dgtlize
cd ~/Code/dgtlize
bash native/build-app.sh      # creates .venv, installs numpy + OpenCV, builds DGTLize.app
open DGTLize.app
```

Needs the Xcode Command Line Tools (`xcode-select --install`), Python 3.11+ and ffmpeg
(`brew install python@3.12 ffmpeg`). The app runs this folder's code in place: pull and
rebuild to update. `DGTLize.app` and `.venv/` are gitignored. The build bakes this folder's
absolute path into the app, so rebuild after moving or re-cloning it.

Browser mode, without the native window: `./start.command` (then http://127.0.0.1:8793).
In a browser, files are copied in through an upload; the app reads them where they are.

macOS asks once whether DGTLize may read your Desktop, Documents or Downloads the first time
you add clips from there. Allow it, or clips from those folders can't be read.

## Using it

1. **Clips.** *Add clips* (⌘O), or drag files or folders onto the window. Each clip gets a
   proxy and a filmstrip, and a 5 second window is placed on its liveliest stretch. Drag the
   window to choose your own; hover a row to play it. Only that window is analysed and
   rendered, which is what keeps 50 clips fast. Under each clip, chips show what the reader
   saw: the camera move, shot size, speed, a face, a source edit inside the window, and a
   quality score.
2. **Song.** *Choose song* (⇧⌘O), or drop it with the clips. DGTLize finds the tempo, every
   beat and bar, and the drop, and picks the strongest section for the chosen length. Drag
   the section to move it; it snaps to the bar (hold ⌥ to place it freely).
3. **Vibe.** *Hype* (velocity ramps, punch-ins and flashes on every hit), *Cinematic*
   (bar-long shots, motion-matched cuts, slow push-ins and a film grade) or *Glitch*
   (stutters, datamosh slices, RGB tears and echo trails on the bass). Then the length
   (10/15/30/60 s), how many variations (1–5) and whether to draw the audio-reactive
   visualiser.
4. **DGTLize.** Drafts render at 540×960 in seconds. *Shuffle again* re-rolls the edit;
   reading and cropping are cached, so it's quick. Tick the ones to keep and **Export**:
   full-size renders land in `~/Movies/DGTLize/<date> <vibe>/`.

## How it decides

The engine is plain Python on numpy and OpenCV (no ML downloads, nothing in the cloud).

- **The music** (`dgtlize/audio.py`). A mel spectrogram gives an onset curve weighted toward
  the kick. Tempo comes from autocorrelation with a prior that resolves double/half-time
  confusion; beats from dynamic programming (Ellis); bars from where the low end and the
  harmonic changes land; the drop from the biggest rise in energy onto a downbeat. On test
  loops from 97 to 174 BPM it reads the tempo within 1 BPM and places beats within ~15 ms.
- **The clips** (`dgtlize/vision.py`). Optical flow over the 5 s window, fitted to a camera
  model, names the move: locked off, handheld, pan left/right, tilt up/down, push in, pull
  out or roll, plus its direction on screen and how much the subject moves against it.
  Saliency and face detection find the subject and choose the 9:16 crop; composition is
  scored against thirds and away from TikTok's caption and button zones; sharpness,
  exposure, colour, stability and in-window edits feed a quality score; a colour signature
  measures how alike two shots look.
- **The director** (`dgtlize/director.py`). The vibe sets the pacing: cut lengths shrink as
  the music gets louder, cuts snap to beats and bars, the drop always gets a cut, and Hype and
  Glitch break into stutter bursts on half or quarter beats. A beam search then casts the
  shots: the strongest hook opens, the hero shot takes the drop, high-motion shots go under
  loud bars, and neighbours are chosen for match cuts (Cinematic: motion continues across
  the cut), contrast (Hype) or clash (Glitch), with repeats penalised. Each variation is
  pushed away from the openers and slots of the ones before it, with seeded randomness, so
  the variations are different edits. Every decision is written to `manifest.json` with its
  reason.
- **The render** (`dgtlize/render.py`). Each frame is composited in numpy/OpenCV and piped to
  ffmpeg. Bass, hits and highs drive the effects, so a punch-in lands on the kick and the
  visualiser in brand gold moves with the song. Video and audio are cut from the same start,
  so every file is exactly as long as the music.

## Handoff to other tools

Each export also writes `.otio` and FCP7 `.xml` timelines against the original clips:
on-the-beat assemblies for DaVinci Resolve or Premiere to finish. They carry the cut, not the
effects. CapCut has no supported import, so for CapCut use the MP4. The research behind that,
and the ways DGTLize could plug into other tools (an MCP server, ClipVault, Culture Engine),
is in [docs/capcut-and-handoff.md](docs/capcut-and-handoff.md).

## The command line

```bash
.venv/bin/python -m dgtlize make --audio song.mp3 --vibe glitch --length 15 --variations 3 clips/*.mov
.venv/bin/python -m dgtlize audio song.mp3        # the beat map
.venv/bin/python -m dgtlize clip IMG_1234.MOV 3.5 # what the reader sees in a window
.venv/bin/python -m dgtlize serve                 # the server on its own
```

## Where things live

| | |
|---|---|
| `~/.dgtlize/` | Session, caches (proxies, filmstrips, analyses, 9:16 window caches), job folders, `server.log`. Safe to delete; it rebuilds. |
| `~/Movies/DGTLize/` | Exports. |
| `DGTLIZE_DATA_DIR`, `DGTLIZE_EXPORT_DIR` | Move either. |
| `DGTLIZE_PORT` | Default 8793. |
| `DGTLIZE_FFMPEG`, `DGTLIZE_FFPROBE` | Use a specific ffmpeg. |

The server binds 127.0.0.1 only, checks the Host and Origin of every request, and requires an
`X-DGTLize` header on anything that changes state, so a web page can't drive it.

## Code

```
dgtlize/
  audio.py     beats, bars, drop, envelopes
  vision.py    camera move, subject, crop, composition, quality
  vibes.py     the three vibes
  director.py  pacing, casting, variations, reasons
  render.py    compositor and encoder
  timeline.py  .otio and FCP7 .xml
  pipeline.py  caching, drafts and exports
  server.py    local HTTP server and job runner
  media.py     ffmpeg plumbing
ui/            the panel: index.html, app.js, app.css, tokens and Manrope
native/        DGTLizeApp.swift and build-app.sh
tests/         synthetic fixtures made on the fly; nothing downloaded
```

## Tests

```bash
.venv/bin/python -m unittest discover -s tests -t tests
```

46 tests, about two minutes: beat tracking on known drum loops, camera moves on synthetic
footage, the director's guarantees (cuts on the beat grid, exact length, no lazy repeats,
distinct variations), a full draft and export with frame-exact checks and timeline parsing,
the server's request guard and Range handling, and the brand rules (tokens pinned to dgtl's
`platform/app/dgtl-tokens.css`, no hex in the app's CSS).

The token-drift test needs a dgtl checkout. In a plain clone it skips (45 pass, 1 skip); point
`DGTL_REPO` at dgtl to run it, which you should whenever `ui/dgtl-tokens.css` changes:

```bash
DGTL_REPO=~/dgtl .venv/bin/python -m unittest discover -s tests -t tests
```

CI (`.github/workflows/test.yml`) runs the suite on Ubuntu with ffmpeg on every push to `main`
and every pull request. It does not build the native window.

## Brand

Black and gold, Manrope, from `ui/dgtl-tokens.css`, a pinned copy of dgtl's
`platform/app/dgtl-tokens.css` (a test compares them when `DGTL_REPO` is set). Never import
from a dgtl checkout; copy the file again when dgtl's tokens change. Gold marks the primary action, the chosen
vibe, the window in hand and the visualiser; states use the functional palette.
