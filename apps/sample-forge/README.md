# Sample Forge

Load up to three reference tracks, press **Generate**, and get a new loopable sample cut from
them: chopped, pitched, re-sequenced and run through a random chain of EQ and effects. Press it
again for another. It's for when you need a lot of new sounds to start from, not a finished one.

A **local Mac app**: one person, one Mac, no sign-in, nothing uploaded anywhere. It is built the
same way as ClipVault and the Culture Engine: a native window (`native/SampleForgeApp.swift`) around
a local Node server (`server/server.mjs`). All audio work happens inside the window, in Web Audio.

## Run it

```bash
cd apps/sample-forge
npm install
npm run build:app          # builds "Sample Forge.app" here (gitignored)
open "Sample Forge.app"
```

Needs Node 22.9+ and the Xcode Command Line Tools (`xcode-select --install`). The app runs this
folder's code in place and remembers where it is and which `node` built it. After a `git pull`
or moving the folder, run `npm run build:app` again.

Without the app: `./start.command` (or `npm start`) and open http://127.0.0.1:8795.
For development, `npm run dev` serves on port 8796 with a throwaway library in `.sample-forge/`.

## Using it

| | |
|---|---|
| **References** | Up to three tracks: WAV, AIFF, MP3, M4A/AAC, FLAC or CAF. Click a slot or drop files anywhere on the window. Each one is read once for tempo, key, beats and its loudest, busiest passages. Click the BPM to override a wrong tempo. |
| **Duration** | 5 to 20 seconds. The sample always holds a whole, even number of beats, so it loops on the beat. |
| **Mood** | Any, Dusty, Haze, Chop, Glitch, Air or Dark. A mood biases the tempo, the layer roles, the pitch moves and the effects. Any picks one per press. |
| **Generate** (`G`) | A new sample with a new seed. It plays straight away, looping. |
| **Vary** (`V`) | Same references and cut points, new patterns, pitches and effects. |
| **Loop** (`L`), **Play/Stop** (`Space`) | The loop is gapless: the render's reverb and echo tails wrap round to the start. |
| **Visualizer** | A live spectrum of whatever is playing (a sample or a reference preview), with peak caps. It only animates while there is sound. |
| **Full screen** (`F`) | The visualizer fills the screen, with an oscilloscope trace, the waveform, and Play, Loop, Vary and Generate. In the app the window goes full screen too. `Esc` leaves it. |
| **Adjust** | Pitch, tone, chop (how scrambled the beat is), space, echo, drive, crush, width, reverse, and a level and mute per layer. Changes re-render under the playhead. Double-click a slider to put it back. |
| **Export WAV** (`E`) | 24-bit 44.1 kHz stereo into `~/Music/Sample Forge`, never overwriting. |
| **Library** | Every sample is kept as a recipe, not audio, so it costs nothing to keep. Star the keepers; **Clear unstarred** clears the rest. |

## How a sample is made

1. **Read the references** (`lib/engine/analysis.js`). Mono at ~22 kHz; spectral-flux onsets;
   tempo from an autocorrelation weighted toward 110 BPM; a beat grid fitted to the onsets; key
   from chroma against Krumhansl–Kessler profiles; energy and flux every quarter second. It runs
   in a worker and scans the first eight minutes of a track.
2. **Write a recipe** (`lib/engine/recipe.js`). From a 32-bit seed, the mood and the analyses: one
   to three layers, each with a role and a reference:
   - **Chop**: a stretch of beats sliced on the grid and re-sequenced, with rests, repeats,
     reversals and rolls as chaos rises.
   - **Texture**: grains scattered from a sustained passage, smeared into a pad.
   - **Stabs**: short hits from a punchy passage on a Euclidean rhythm, pitched to chord tones.

   Layers are pitched into the lead reference's key (a relative major or minor counts as the
   same key). Each gets its own chain of EQ and effects (high-pass, low-pass, band-pass, peaking
   EQ, drive, bit crush, tremolo or gate, filter sweep, chorus) and sends to a shared seeded
   reverb and a tempo-synced stereo echo, then a compressor and stereo width. The recipe is plain
   JSON; the same recipe always renders the same audio.
3. **Plan and render** (`plan.js`, `sampler.js`, `graph.js`). The plan turns each layer into
   events; a small JS sampler plays them (varispeed, cubic interpolation); Web Audio runs the
   effects in an `OfflineAudioContext`. It renders two passes and keeps the second, so the tails
   of the end land on the start, and normalises to −1 dBFS.

The engine is pure modules shared by the page (bundled by esbuild) and the Node tests.

## Where things live

| | |
|---|---|
| `~/.sample-forge/library.json` | references, analyses and sample recipes (`SAMPLE_FORGE_DATA_DIR` to move it) |
| `~/.sample-forge/references/` | your reference files, one copy each, named by id |
| `~/.sample-forge/server.log` | the server's log (Sample Forge ▸ Show Server Log) |
| `~/Music/Sample Forge/` | exports (`SAMPLE_FORGE_EXPORT_DIR` to move it; ⌘E opens it) |

The server listens on 127.0.0.1 only and refuses any other host, any other origin and any API call
without the session cookie the page gets when it loads.

## Layout

```
native/        SampleForgeApp.swift (the window) + build-app.sh
server/        server.mjs (HTTP + library API), build-ui.mjs (esbuild)
lib/           library.js (references, samples, exports), paths.js
lib/engine/    analysis, recipe, plan, sampler, graph, dsp, fft, rng, wav, spectrum: no DOM, no Node
ui/            React page: Forge.jsx, Waveform.jsx, Visualizer.jsx, FullScreen.jsx, audio.js,
               the analysis worker, forge.css, dgtl-tokens.css (a pinned copy of
               platform/app/dgtl-tokens.css)
assets/        Manrope (OFL) and the app icon
tests/         node --test; the render test runs Web Audio in Node via node-web-audio-api
```

## Checks

```bash
npm test          # 45 tests: engine, visualizer bands, Web Audio render, server, brand
npm run build:app # then open the app for any UI or native/ change
```

The brand test pins `ui/dgtl-tokens.css` to `platform/app/dgtl-tokens.css` while this folder is in
the monorepo (it skips outside it), keeps `forge.css` free of hex literals, and keeps gold to the
primary action, the focus ring, the playhead and the eyebrow. The visualizer is monochrome for the
same reason.

## Limits worth knowing

- Key detection is from chroma, so it can land a fifth away on tracks with heavy bass or a busy
  mix. It only decides how layers are pitched against each other; the Pitch slider moves the lot.
- Tempo detection can pick half or double time. The grid folds to whichever fits the duration and
  mood, and a BPM override always wins.
- Decoding is WebKit's: anything Safari plays, the app reads. A file it can't decode stays in the
  slot with an error and can be removed.
