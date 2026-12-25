# DGTL Remix

Two decks, one mashup. Load a song on each deck (a file, or a YouTube link). Each one is split into
four stems, **vocals, beat, bass and melody**, the way Serato Stems does. Choose what to keep
from each deck and how loud, then press **Generate mashup**. DGTL Remix syncs the two songs to the
master deck's tempo and key, mixes the stems you kept, masters the result, and saves it as a WAV
and an MP3.

A **local Mac app**: one person, one Mac, no sign-in, no keys, nothing uploaded. It is forked from
[Sample Forge](https://github.com/stfphen/sample-forge) and built the same way: a native window
(`native/DGTLRemixApp.swift`) around a local Node server (`server/server.mjs`). Unlike Sample Forge,
the heavy audio work runs on the server side, in two tools:

- **ffmpeg** (Homebrew's, which has the `rubberband` filter): decoding, time-stretching and
  pitch-shifting, mixing, loudness and limiting.
- **A Python worker** (`worker/remix_worker`, in its own `.venv`):
  [Demucs](https://github.com/facebookresearch/demucs) (htdemucs) for stem separation, and
  [yt-dlp](https://github.com/yt-dlp/yt-dlp) for links.

## Where it lives

This repository, `stfphen/dgtl-remix` (private), is DGTL Remix's home. It was forked from
`stfphen/sample-forge` at `3b5ca8c` on 2026-12-15 and keeps that history. dgtl keeps a read-only
mirror at `apps/dgtl-remix`, refreshed from here by dgtl's `tools/sync-dgtl-remix.sh`. Make
changes here.

## Run it

```bash
git clone https://github.com/stfphen/dgtl-remix.git ~/Code/dgtl-remix
cd ~/Code/dgtl-remix
brew install ffmpeg        # if you don't have it; needs the rubberband filter
npm install
npm run build:app          # sets up the worker (.venv, ~1 GB, once) and builds "DGTL Remix.app"
open "DGTL Remix.app"
```

Needs Node 22.9+, the Xcode Command Line Tools (`xcode-select --install`), Python 3.12 or 3.11
(`brew install python@3.12`) and about 3 GB free. The app runs this folder's code in place. The
build writes the paths of this folder, the `node` that built it, the worker's Python and ffmpeg
into `Info.plist`. After a `git pull` or moving the folder, run `npm run build:app` again.

Without the app: `npm run setup` once, then `./start.command` (or `npm start`) and open
http://127.0.0.1:8799. For development, `npm run dev` serves on port 8800 with a throwaway library
in `.dgtl-remix/`.

### A copy to give away

```bash
npm run build:dmg                                  # Apple Silicon
DGTL_REMIX_DMG_ARCH=x86_64 npm run build:dmg       # Intel
```

Each makes a self-contained DMG for one chip in `dist/` (gitignored): its own node, Python, torch,
Demucs and an ffmpeg built from source with rubberband. Nothing needs installing on the other Mac,
except that the Demucs model downloads on the first split. It isn't notarized; `Open me first.txt`
on the disk image says how to open it. Needs `brew install cmake pkg-config` and about 4 GB free.
The Python packages are locked by hash in `native/worker-lock.txt`: change it with `requirements.txt`.

**The copy has no YouTube links.** yt-dlp isn't in it, the server refuses a link and the page hides
the field (`DGTL_REMIX_PORTABLE=1`, set by the window when it runs from inside the bundle).

### Why torch 2.2.2 and Python 3.12

This was built on an Intel Mac. **torch 2.2.2 is the last release with macOS x86_64 wheels**, and
it needs numpy 1.x and Python 3.12 or older, so `requirements.txt` pins all of them.
`native/setup-worker.sh` picks `python3.12`, then `python3.11`, **by name**: a "3.11 or newer" rule
would pick a `python3.13+` that torch can't install on. On Apple Silicon the same pins work.

## Using it

| | |
|---|---|
| **Load a deck** | Drop an audio file on a deck, click it to choose one, or paste a YouTube link. WAV, AIFF, MP3, M4A/AAC, FLAC, OGG or CAF, 8 seconds to 15 minutes. Links have a 12-minute limit. The track is read straight away for tempo, key and beat grid. |
| **Stems** | Separation starts as soon as a track loads and runs in the background, one track at a time. It takes about one second per second of audio on an Intel i9, so a 4-minute song takes about 4 minutes. The first run also downloads the 80 MB model. Stems are kept, so a track is only separated once. Afterwards the beat grid is re-read from the drums stem and the key from the bass and melody. |
| **Stem strips** | Each deck has four channel strips: **Vocals, Beat, Bass, Melody**. Each has a toggle (keep it in the mix or not), a fader (−24 to +6 dB, double-click for 0) and a headphone button to hear that stem alone. |
| **Master** | The master deck sets the tempo and key, and plays as it is. The other deck is matched to it. **Swap master** flips them. |
| **Key match** | On: the other deck's vocals, bass and melody are moved to the master's key, by the shortest way (at most 6 semitones), with a relative major or minor counting as the same key. The beat is never pitched. Off: the other deck keeps its key. |
| **Fixing the sync** | Tempo detection sometimes lands on half or double the real tempo. Use **½×** or **2×**, click the BPM to type the right one, or **nudge** the start by single beats until the downbeats line up. The mixer shows what each deck will go through (e.g. `+4.2% −1 st`). |
| **Start point** | Click a deck's waveform to choose where that song starts in the mashup, for example the vocal entering at a chorus. It snaps to the nearest beat. **Cue** plays the deck from there. |
| **Generate mashup** | Renders in the background: stretch, mix, master and check. The mashup runs until the shorter of the two decks ends, with an 8-beat fade-out. |
| **Mashups** | Each one is saved to `~/Music/DGTL Remix` as `A x B.wav` (24-bit) and `.mp3` (320k), never overwriting. Play it, scrub it, show it in Finder. Removing one from the list leaves its files. |
| **Housekeeping** | The footer shows how much space the stem cache uses. **Clear stem cache** deletes the stems of every track that isn't on a deck (they can be separated again). The library keeps at most 30 tracks and drops the least recently used. **Update yt-dlp** upgrades yt-dlp inside the venv when YouTube breaks it. |

**YouTube links are for audio you have the rights to use.** Downloading from YouTube is against its
terms unless YouTube offers a download, and most music is copyrighted. DGTL Remix fetches the audio
to this Mac only, for personal practice and sketches. Nothing is uploaded or shared. Releasing a
mashup is your responsibility, and needs the rights to both songs.

## How a mashup is made

1. **Load** (`lib/library.js`). An upload is streamed to disk under a 300 MB cap, checked by its
   first bytes, kept once per content hash, decoded by ffmpeg to 44.1 kHz stereo (`source.wav`) and
   read by Sample Forge's analysis (`lib/engine/analysis.js`): tempo by autocorrelation, a beat grid
   fitted to the onsets, and key from chroma.

   A link is reduced to its 11-character video id and rebuilt as
   `https://www.youtube.com/watch?v=<id>` (`lib/links.js`), so nothing else from the pasted text
   reaches yt-dlp. yt-dlp is limited to the YouTube extractor, a single video and 12 minutes.
2. **Separate** (`worker/remix_worker`). htdemucs on the CPU, with two cores left free for the app.
   It writes four 24-bit stems and reports progress as JSON lines.
3. **Plan** (`lib/mixplan.js`, pure, shared by the page and the server). The master deck's tempo
   (detected, or corrected with ½×, 2× or a typed BPM) and key. The other deck's stretch ratio is
   folded by octaves to within ±√2 of 1, so a half-time grid still lines up beat for beat. Its key
   shift applies to the tonal stems only. Start points snap to each deck's own beat grid, plus the
   nudge. The length is the shorter of the two decks after stretching.
4. **Mix** (`lib/render.js`, ffmpeg pass 1). For each kept stem: trim to its start; time-stretch and
   pitch-shift with rubberband (percussive settings for drums, formant-preserving for vocals);
   high-pass at 30 Hz on all but the bass; a 3 dB dip at 3 kHz in the non-vocal stems when a vocal
   is on, to make room for it; then its fader. The stems are summed, gently compressed and faded.
5. **Master** (passes 2–4). Two-pass `loudnorm` to −14 LUFS, then a limiter at −1.2 dB running at 4×
   the sample rate to catch inter-sample peaks. Then a check: the true peak is measured, and if very
   sharp transients still go over −1 dBTP, the whole file is turned down by the excess, so the
   ceiling is exact. Then the MP3 is made.

Jobs (separate, fetch, render, update) each run one at a time, in order. The page follows them over
server-sent events (`/api/events`).

## Files

```
lib/mixplan.js       the planner: tempo, key, starts, the filtergraph (pure)
lib/render.js        the ffmpeg passes, naming, exports
lib/library.js       tracks, stems, mixes, the deck session (library.json)
lib/jobs.js          the job queues and their events
lib/tools.js         running ffmpeg and the worker (argv only, never a shell)
lib/links.js         YouTube link → canonical URL
lib/engine/          Sample Forge's analysis, FFT, spectrum, WAV and DSP helpers
worker/remix_worker  Demucs and yt-dlp (Python)
server/server.mjs    the HTTP server and its guards
ui/                  React: Remix.jsx (the desk), Deck.jsx, Waveform, Visualizer
native/              the Swift window, build-app.sh, build-dmg.sh, build-ffmpeg.sh, setup-worker.sh, the icon script
```

Data: `~/.dgtl-remix` (library.json, `tracks/<id>/` with the original, `source.wav` and `stems/`,
the Demucs model in `models/`, `server.log`). Exports: `~/Music/DGTL Remix`.

## Checks

```bash
npm test                    # 43 tests: planner, analysis, server + full pipeline, native, portable copy, brand
npm run test:worker         # the real Demucs run (slow, needs the venv)
DGTL_REPO=~/dgtl-main npm test   # also checks the tokens against dgtl's canonical copy
```

The server tests run the whole pipeline with real ffmpeg, from upload through separation to a
mastered mix. A stand-in worker (`tests/fixtures/fake-worker.mjs`) replaces Demucs and makes the
"stems" with ffmpeg filters. The pipeline tests check the length, about −14 LUFS, a true peak of
−1 dBTP or lower, and that the mix runs at the master's tempo. They skip when ffmpeg has no
rubberband filter. CI runs `npm test` on Ubuntu with apt's ffmpeg.

The security model is Sample Forge's: the server listens on 127.0.0.1 only. It checks Host and
Origin, and requires a per-launch HttpOnly, SameSite=Strict session cookie on `/api`, including the
event stream. Tools are run with argv lists, never a shell. A file is only ever served by id from
the library's own folders.

## Brand

Black and gold (`#F0CF50`), Manrope, tokens only (`ui/dgtl-tokens.css` is a pinned copy of dgtl's
`platform/app/dgtl-tokens.css`). Gold marks Generate mashup, the playhead, the eyebrow and the focus
ring. The master deck, stem toggles and chips use the neutral ladder, and progress and states use
the functional palette. `tests/brand.test.js` enforces this.
