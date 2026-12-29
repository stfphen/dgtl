# Sample Forge

Load up to three reference tracks, press **Generate**, and get a new loopable sample cut from
them: chopped, pitched, re-sequenced and run through a random chain of EQ and effects. Press it
again for another. It's for when you need a lot of new sounds to start from, not a finished one.

A **local Mac app**: one person, one Mac, no sign-in, nothing uploaded anywhere. It is built the
same way as ClipVault and the Culture Engine: a native window (`native/SampleForgeApp.swift`) around
a local Node server (`server/server.mjs`). All audio work happens inside the window, in Web Audio.

## Where it lives

This repository, `stfphen/sample-forge` (private), has been Sample Forge's home since 2026-12-14,
when it was split out of the DGTL monorepo with its history. dgtl keeps a read-only mirror at
`apps/sample-forge`, refreshed from here by dgtl's `tools/sync-sample-forge.sh`. Make changes here.

## Run it

```bash
git clone https://github.com/stfphen/sample-forge.git ~/Code/sample-forge
cd ~/Code/sample-forge
npm install
npm run build:app          # builds "Sample Forge.app" here (gitignored)
open "Sample Forge.app"
```

Needs Node 22.9+ and the Xcode Command Line Tools (`xcode-select --install`). The app runs this
folder's code in place: the build bakes this folder's absolute path and the `node` that built it
into `Info.plist`. After a `git pull` or moving the folder, run `npm run build:app` again.

Without the app: `./start.command` (or `npm start`) and open http://127.0.0.1:8795.
For development, `npm run dev` serves on port 8796 with a throwaway library in `.sample-forge/`.

## Give it to someone else

```bash
npm run build:dmg          # dist/Sample-Forge-<version>.dmg (gitignored), about 50 MB
```

The app `build:app` makes only works on this Mac, because it runs this folder's code with this
Mac's `node`. `native/build-dmg.sh` builds a self-contained copy instead and puts it in a disk
image with an Applications shortcut and an "Open me first.txt" for the person you send it to.

- **What's in the bundle:** the server, `lib/`, the built UI and the fonts in
  `Contents/Resources/app` (no `node_modules`, no UI sources), and `node` in `Contents/MacOS`. The
  app tells the server the UI is prebuilt, so it never tries to rebuild inside the signed and
  possibly read-only bundle.
- **Intel and Apple Silicon.** The window is compiled for both and joined with `lipo`. The node it
  ships must be universal, 22.9 or newer, and linked only to macOS's own libraries. The nodejs.org
  installer's `/usr/local/bin/node` qualifies; nvm's and Homebrew's don't. `SAMPLE_FORGE_NODE`
  picks another one. Nothing is downloaded.
- **Not notarized.** That needs a paid Apple Developer ID, which this Mac doesn't have. The app is
  signed ad hoc, and node keeps the Node.js Foundation's signature. macOS asks the first time it
  opens: on macOS 15 and later through System Settings ▸ Privacy & Security ▸ Open Anyway, and on
  12–14 with Control-click ▸ Open. The text file in the DMG walks them through it.
- The recipient starts with an empty library in their own `~/.sample-forge`. Nothing from yours
  goes into the DMG.

It's too big for most email. AirDrop it, or share it from Drive or Dropbox.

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
| **Arrange** (Forge 2) | The bar grid and chords over the waveform, and per layer its pads (up to 16 slices it can play; click one to hear it) and its steps. Click a rest to place the selected pad there, fitted to that step's chord; click a hit to open it (pad, pitch, velocity, roll, length, reverse); Shift-click clears, Alt-click reverses, drag a hit up or down to move it along the key's scale (a stab moves by inversion, so it stays the chord). Each layer has an octave, mute, solo, and its own dice for a new **Pattern** or new **Cuts**; a texture has its grains instead of steps. An edit locks the rows it stands on (layers, key, chords, length, pattern, cuts), so Generate keeps it and re-rolls only what's left. |
| **Undo / Redo** (`⌘Z` / `⇧⌘Z`), **Save as new** | Every edit and adjustment is an undo step (a run of changes to one control is one). Edits save to the sample as you go; **Save as new** keeps the current version as a separate sample. |
| **Adjust** | Pitch, tone, chop (how scrambled the beat is; Classic only), space, echo, drive, crush, width, reverse, and a level, pan and mute per layer. Changes re-render under the playhead. Double-click a slider to put it back. |
| **Export WAV** (`E`) | 24-bit 44.1 kHz stereo into `~/Music/Sample Forge`, never overwriting. |
| **Library** | Every sample is kept as a recipe, not audio, so it costs nothing to keep. Star the keepers; **Clear unstarred** clears the rest. |

## How a sample is made

1. **Read the references** (`lib/engine/analysis.js`). Mono at ~22 kHz; spectral-flux onsets;
   tempo from an autocorrelation weighted toward 110 BPM; a beat grid fitted to the onsets; key
   from chroma against Krumhansl–Kessler profiles; energy and flux every quarter second. It runs
   in a worker and scans the first eight minutes of a track.
   **Then the notes** (`lib/engine/pitch.js`, `notes.js`, `ui/pitch.js`). Spotify's Basic Pitch
   model transcribes the first five minutes into notes, in the background, one reference at a
   time. The model and TF.js are bundled into `ui/dist/pitch.js`, which the page loads only when
   a reference needs reading. Nothing is downloaded and no audio leaves the Mac. Audio is
   resampled to the model's 22.05 kHz first. The notes are stored on the reference in seconds, so
   a new analysis or tempo keeps them. When Forge 2 generates, it folds them into the analysis:
   - per-beat pitch classes of the notes from C3 up are blended into the audio chroma, and chords
     are read again from the blend;
   - the bass is the lowest note held through a beat. Notes below C3 count only there: a bass
     note names a root, not a chord, so a track where the model hears only an 808 keeps its
     audio reading;
   - a slice gets its real MIDI note when one pitch class dominates what sounds from C3 up at
     its start. Flip and single-note stabs play from that note. Where nothing sounds from C3 up,
     the chroma decides, since the model misses quiet lines.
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

## Open a file in it from another app

Sample Forge takes an audio file the macOS way. Finder's **Open With ▸ Sample Forge**, a file
dropped on its Dock icon, and this, from a terminal or another app, all add the file as a reference:

```bash
open -b io.dgtl.sample-forge /path/to/song.wav
```

It works whether Sample Forge is running or not: a closed app launches, loads its library, then
takes the file. It's the same as dropping the file on the window. The file is copied into the
library, read for tempo and key, and refused with a notice if all three slots are full, it's
already loaded, or it isn't audio. DGTLize's "Open Sample Forge" uses this to hand over its
current song.

How it stays closed to the web: the window posts the file to `/api/references`, the endpoint the
page uses, with the page's own session cookie and no Origin header, then tells the page. The
server's guards are unchanged and it gains no route that takes a path. Sample Forge is listed for
WAV, AIFF, MP3, M4A/AAC, FLAC and CAF (`native/document-types.xml`) at Alternate rank, so it shows
up under Open With but never becomes the default app for those files.

`open -b` sends the file to one app per bundle ID. If several builds share it (the installed app
and a development build, say), macOS picks one, and not necessarily the installed app. Test a
development build under another bundle ID, as `CLAUDE.md` describes.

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
native/        SampleForgeApp.swift (the window), build-app.sh (runs this folder in place),
               build-dmg.sh (self-contained DMG to give away), make-icon.sh,
               document-types.xml (the audio files it opens; both builds put it in Info.plist)
server/        server.mjs (HTTP + library API), build-ui.mjs (esbuild)
lib/           library.js (references, samples, exports), paths.js
lib/engine/    analysis, recipe, plan, sampler, graph, dsp, fft, rng, wav, spectrum, forge, plan2,
               notes (the note reduction), pitch (Basic Pitch's windowing), edit (hand edits to a
               Forge 2 recipe), fx (the effect schema): no DOM, no Node
ui/            React page: Forge.jsx (state and actions) and its panels Design, Classic, Sources,
               Arrange with Editor (the step editor), Sound and Library; Waveform.jsx,
               Visualizer.jsx, FullScreen.jsx, PhoneBar.jsx (the
               phone layout's actions and tabs), audio.js,
               the analysis worker, pitch.js (the note reader, bundled on its own), forge.css,
               dgtl-tokens.css (a pinned copy of dgtl's platform/app/dgtl-tokens.css)
assets/        Manrope (OFL) and the app icon
tests/         node --test; the render test runs Web Audio in Node via node-web-audio-api
```

## Checks

```bash
npm test          # 114 tests: engine, theory, notes, editing, visualizer bands, Web Audio render, server, brand, native
npm run build:app # then open the app for any UI or native/ change
npm run build:dmg # then mount it and open the app inside, for a change to what the server loads
SAMPLE_FORGE_MODEL_TEST=1 node --test tests/notes.test.js  # also runs Basic Pitch on the CPU (about a minute)
node tests/fixtures/make-notes.mjs --check                 # remakes the notes fixture (a few minutes)
```

The brand test pins `ui/dgtl-tokens.css` to dgtl's `platform/app/dgtl-tokens.css`. It runs when
`DGTL_REPO` points at a dgtl checkout or when this folder is dgtl's mirror at `apps/sample-forge`,
and skips in a plain clone. It also keeps `forge.css` free of hex literals, and keeps gold to the
primary action, the focus ring, the playhead and the eyebrow. The visualizer is monochrome for the
same reason.

## Limits worth knowing

- Key detection is from chroma, so it can land a fifth away on tracks with heavy bass or a busy
  mix. It only decides how layers are pitched against each other; the Pitch slider moves the lot.
- Tempo detection can pick half or double time. The grid folds to whichever fits the duration and
  mood, and a BPM override always wins.
- Note reading needs WebGL. It runs on the page's main thread in short steps: in WKWebView a
  worker's WebGL stalled, and TF.js on the CPU reads about a fifth of real time. Without WebGL,
  the card says so and chords come from the audio alone. The first read after launch spends about
  two seconds compiling shaders; after that, a three-minute track reads in about ten seconds.
- Decoding is WebKit's: anything Safari plays, the app reads. A file it can't decode stays in the
  slot with an error and can be removed.

## Credits

- [Basic Pitch](https://github.com/spotify/basic-pitch-ts) by Spotify, note transcription model and
  decoder, Apache-2.0.
- [TensorFlow.js](https://github.com/tensorflow/tfjs), Apache-2.0.
- [Tonal](https://github.com/tonaljs/tonal), music theory, MIT.
- Manrope, SIL Open Font License.

Each package's licence is in `node_modules/`, and the bundles keep their licence comments.
