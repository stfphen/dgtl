# DGTLize

A DGTL tool that cuts Reels and TikToks to the beat. Drop in up to 50 clips (or pick them from
your ClipVault library) and a song, pick a pace, and DGTLize reads every clip, plans an edit
on the music, and renders a few variations, each in a different order with a different
opener. The edit is all in the cutting: where each shot goes in and out, how long it holds,
and camera moves that carry from one shot into the next. Hard cuts, no effects. Export the ones you like at
1080×1920, with editable timelines for Resolve and Premiere.

It opens on one simple screen: what to cut from, how many videos, a **Make** button, the videos, and a **chat** that can do all
of it. *Make 5 in each pace*, *finish 2 and 5*, *put a night clip in shot 3*. The **Advanced** switch at the top right shows every tool described
below, and the same commands work [from a terminal](#the-command-line).

Every draft opens in the **Edit** tab as a timeline: swap shots, slide the moment a shot shows,
move cuts, or put in a different clip from the board or ClipVault, and hear it back at once.

**Motion**, in the switch at the top, makes motion graphics and infographics instead: a podcast moment, an
article, a recording or a script becomes scenes of type, figures and 3D objects from the DGTL brand kit.

**Footage** finds clips to cut with: open film libraries (old films, newsreels, ads, NASA, Wikimedia Commons) and videos of
your own from a YouTube link. What you keep is saved into ClipVault with its credit.

**Transition** is a separate tool: two clips, one designed move between them (an
x-ray flash, a speed ramp or a datamosh), exported as a single clip.

It is a local Mac app in the ClipVault / Culture Engine format: a native window around a
local server, with all the work done on this machine. Nothing is uploaded. Three things use the internet, and only when
you use them. **Footage** asks the open libraries for what you search and downloads the part you keep (and the video behind
a YouTube link).
*Write with Claude* in Motion sends that project's script, facts and brief to Claude through the Claude Code
command you are signed in to. **The chat** sends what you type to Claude the same way, with what its commands answer: names, numbers and ClipVault's
descriptions of clips, never the clips themselves. A typed command (`make 5`) runs here and is not sent. Claude is in neither in the version made to give away, where the
chat takes commands only.

This repository, `stfphen/dgtlize` (private), is DGTLize's home. It was split out of the DGTL
monorepo (`stfphen/dgtl`) with its history on 2026-12-13; dgtl keeps a read-only mirror at
`apps/dgtlize`, refreshed from here. Make changes here, never in the mirror.

## Run it

```bash
git clone https://github.com/stfphen/dgtlize.git ~/Code/dgtlize
cd ~/Code/dgtlize
bash native/build-app.sh      # creates .venv, installs numpy, OpenCV and yt-dlp, builds DGTLize.app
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

### Giving it to someone else

```bash
bash native/build-dmg.sh                           # Apple Silicon
DGTLIZE_DMG_ARCH=x86_64 bash native/build-dmg.sh   # Intel
```

`build-app.sh` makes an app that only works on this Mac. `build-dmg.sh` makes a self-contained
one for one chip, in `dist/DGTLize-<version>-<apple-silicon|intel>.dmg` (gitignored), with an
Applications shortcut and `Open me first.txt`. The app carries the code committed at `HEAD`, a
relocatable Python 3.12 with numpy and OpenCV, and static ffmpeg and ffprobe. The one thing it uses
from the other Mac is Google Chrome, to render motion graphics. The build downloads those once into `build/downloads/` from
python-build-standalone, PyPI and ffmpeg.martin-riedl.de, each pinned by version and SHA-256 at
the top of the script. That app has the open libraries but not YouTube links or *Write with Claude*. Code for the other chip
can't run here, so the build checks every binary it ships: its architecture, that it links
nothing outside macOS and the app, its signature, and the macOS it needs, which sets the app's
minimum (13 on Apple Silicon, 14 on Intel, set by the OpenCV wheels). On this Mac's own chip it
also runs the bundled Python and ffmpeg.

It is signed ad hoc, not notarized. On the other Mac, `xattr -dr com.apple.quarantine
/Applications/DGTLize.app` once after copying it in is the reliable way past Gatekeeper, because
macOS can otherwise stop the bundled Python and ffmpeg one by one; `Open me first.txt` says so.

## Using it

### The simple screen

1. **Add clips** or open **ClipVault**, and add a song.
2. Choose how many (up to 100 at a time), the pace (*Mix* shares them across all three), the length, and *Quick* or *Full size*. Press **Make**.
3. Watch them arrive. *Quick* makes small, fast looks to choose from: tick the good ones and **Finish** them. A finished video is the same cut at 1080×1920, with its
   timelines, in `~/Movies/DGTLize/[<project>/]<date> <batch>/`.

Videos join a queue, so you can ask for more while some are being made, pause it, or close the app and come back to it. Each one keeps its number for
good. **Motion graphics** beside *Montage* makes a video from a podcast episode, an article or your own words. **Edit** opens a video's timeline with the chat beside it.

**The chat** (⌘K) takes plain words or commands. Buttons write their command there, so pressing one shows you the line to type, and ↑ brings back what
you said before. Claude can use DGTLize's own commands and nothing else: no files, no web, no terminal. It can't delete videos from the list or
open a file or link you didn't name yourself, and one message can make at most 100 videos. Everything it did is shown, and `undo` takes back a whole turn's edits.

| Key | |
|---|---|
| ⌘K | The chat |
| ← → | Previous and next video |
| Space | Play or pause |
| P | Tick a quick look to finish |

### Every tool (Advanced)

1. **Clips.** *Add clips* (⌘O), drag files or folders onto the window, or pick them in the
   **ClipVault** tab (below). Each clip gets a
   proxy and a filmstrip, and a 5 second window is placed on its liveliest stretch. Drag the
   window to choose your own; hover a row to play it. Only that window is analysed and
   rendered, which is what keeps 50 clips fast. Under each clip, chips show what the reader
   saw: the camera move, shot size, speed, a face, a source edit inside the window, and a
   quality score, plus what ClipVault knows about the file when it has indexed it.
2. **Song.** *Choose song* (⇧⌘O), or drop it with the clips. DGTLize finds the tempo, every
   beat and bar, and the drop, and picks the strongest section for the chosen length. Drag
   the section to move it; it snaps to the bar (hold ⌥ to place it freely). **Sound** under
   the song shapes it with Sample Forge's controls (below), and **Sample Forge** lists the
   loops Sample Forge has exported.
3. **Pace.** *Driving* (a cut every beat or two, quickening into the drop), *Flowing*
   (two to four beats a shot, moves carried across cuts, real slow motion from 50 fps+
   footage) or *Slow burn* (a bar or more per shot, held on the strongest stretch of each
   take). Then the length (10/15/30/60 s), how many variations (1–5), an optional
   **Project** (exports go into a folder of that name) and whether to draw the
   audio-reactive visualiser.
4. **DGTLize.** Drafts render at 540×960 in seconds. *Shuffle again* re-rolls the edit;
   reading and cropping are cached, so it's quick. Tick the ones to keep and **Export**:
   full-size renders land in `~/Movies/DGTLize/[<project>/]<date> <pace>/`.
5. **Edit.** *Edit* on a draft opens it as a timeline (below).

### Editing a draft

The song, the length and the slots come from the draft; what fills each slot is yours.
Nothing is rendered until you export: the player runs the clips' previews against the song.

| To | Do this |
|---|---|
| Swap two shots | Drag one onto the other (Move, `V`). Hold Shift to insert it there instead |
| Slide the moment a shot shows | Drag the shot with Slip (`S`), or drag the window on its filmstrip. `,` and `.` move it one frame, with Shift ten |
| Move a cut | Drag the shot's left edge with Move. It lands on beats; hold ⌥, or turn *Snap to beat* off (`N`), to place it freely |
| Change the clip | Select a shot, then click a clip from **Board** or **ClipVault**, or *Choose file*. Or drag the clip onto any shot |
| Split or remove a shot | Split (`B`) and click; `⌫`. The neighbour fills the gap, so the music never moves |
| Change speed or framing | On the right. Half speed needs a clip shot at 50 fps or more |
| Undo, redo | `⌘Z`, `⇧⌘Z`, up to 80 steps, kept with the edit |

Everywhere in the window, Tab reaches a row of choices and the arrows move along it.

Space plays, the arrows step through shots, and ⌥ with an arrow moves the shot along. An edit is
its own document in `~/.dgtlize/edits/`: shuffling again or clearing the board doesn't touch it, and
several can be kept. **Export** writes the MP4, the `.otio`, the FCP7 XML and a manifest, like a
draft's export.

### Found footage

The **Footage** tab has three libraries that need no key or account, each with shelves to start from:

| Library | What is in it |
|---|---|
| Internet Archive | Feature films, film noir, sci-fi and horror, silent films, ads and school films, home movies, newsreels, stock footage |
| NASA | Earth from orbit and at night, launches, astronauts, the Moon, the Sun, storms |
| Wikimedia Commons | Clips people have shared: time-lapse, aerial and drone shots, cities, nature, clouds, trains |

1. **Search, or pick a shelf**, and open a film. *Public domain only* leaves out films that ask for a credit.
2. **Pick a moment** from the pictures. DGTLize reads the 40 seconds around it straight from the library, not the whole film.
3. **Drag the two ends** (or focus one and use the arrows; Space plays) and **Save clip**.

The clip is a plain H.264 MP4 in `~/Movies/DGTLize/Footage/<library>/`, with a `.json` beside it that says where it came from,
its licence and who to credit. The same facts are inside the MP4. DGTLize then adds that folder to ClipVault and has it scanned,
the way ClipVault's own window would. If ClipVault is closed, the clips wait until it opens. **Saved** lists them, puts them on
the montage board, and copies their credits. An export made with one gets a `credits.txt`.

Only films marked public domain, CC0, CC BY or CC BY-SA are shown, and NASA's own media. The mark is the library's or the
uploader's and nobody has checked each one, so check a film before paid work.

**A YouTube link.** Paste one into *YouTube link* (or into any search box in the tab) to see what it is, then download it into
ClipVault, whole, up to three hours long. This is for videos you made, or that their owner has said you can use. It uses no account and no cookies,
so a private, age-limited or members' video is refused with the reason. YouTube changes often: if videos stop downloading, *Update the
downloader* fetches the newest yt-dlp.

### Motion graphics

The **Motion** tab turns a voice or a script into a branded video, drawn in code. The order is the one
motion designers use: the voice first, its words timed, one phrase to a scene, one object to a phrase.

1. **Start** from a podcast episode (click the first and last line of a stretch), an Influence Journal article,
   a recording of your own, or a script with music.
2. **Words.** DGTLize times each word to the voice with a speech recogniser on this Mac. The words shown are always the
   script's; the recogniser only supplies times, unless there's no script to go by.
3. **Storyboard.** *Write with Claude* writes the scenes from the script, the facts and what you type.
   *Plain draft* makes one with no AI. Either way every scene is yours to change: its type, words, figure,
   3D object, ground, camera and what is gold.
4. **Timeline.** Play it at once; nothing is rendered first. Drag a scene's edge and it lands on a word (hold ⌥ to
   place it freely). `B` adds a scene at the playhead, `⌫` removes one, and `⌘Z` undoes.
5. **Check** lists what breaks the kit's rules: two gold moments, a figure with no source or that isn't in the
   script, a scene too short to read, no end card. Errors have to be fixed before a render.
6. **Render** writes the MP4 (1080×1920 at 30 fps, or story, 4:5 and square), a cover and `.srt` captions to
   `~/Movies/DGTLize/[<project>/]Motion/`, with the sound mastered to −14 LUFS.

#### Style

Each video has one look, set beside the preview or in the **Style** tab, which shows every choice drawn and plays the scene when you
pick one.

| | Choices |
|---|---|
| Captions, how the words arrive | Light up, Highlighter, Plates, One at a time, Poster, Typed, Outline, Solid 3D |
| Movement, how everything moves | Calm, Punchy, Cinematic, Stop motion |
| Picture, how places and people look | As it is, Black and white, Halftone, Comic, Old film, Miniature |

*Caption what is said* puts the voice's words over scenes that are only a place. A scene's **Camera** can also come down from above
(Crane), travel sideways (Track) or close in while the street falls away (Vertigo).

There are 12 scene types and 50 3D objects, all built in code. The look is a kit, `ui/motion/kits/dgtl/`,
and its rules are in [STYLE.md](ui/motion/kits/dgtl/STYLE.md). An agent can do all of it from the command line, and the
open window follows along; `.claude/skills/dgtlize-motion/` tells it how.

**Another brand's kit.** A video is DGTL's unless its project names another kit. A kit for another brand is a folder
of the same shape kept outside this repository, in `~/.dgtl-studio/kits/<id>/` (or wherever `DGTL_KITS` points),
because a client's logo and fonts are theirs. `tools/brandkit.py` in the dgtl repository makes one from a Culture
Engine desk, and `brandkit.py sync` one for every desk. DGTLize runs that by itself before it fills a picker, at most every
ten minutes, when `~/.dgtl-studio/podcast/desk.json` says where the dgtl checkout is and the Culture Engine is open, so a brand
added or changed there is in the list here. Once there is a second kit, the simple screen's Motion graphics row has a **Brand** picker and a project's
panel a **Brand kit** one; `motion kits` lists them, and
`motion kit ID KIT`, `motion new … --kit KIT` and `motion make … --kit KIT` choose one. Changing the kit changes the
page and the address on the end card. The colours, logo, fonts and pages are the kit's own, and what it leaves out
about movement, type, materials, light and sound is DGTL's. A new project starts in DGTL's kit unless you
choose another.

#### People and places

A scene can also happen somewhere, with someone in it. **Places** holds 62 3D sets from the DGTL Universe (Toronto's
Kensington Market, Chinatown, Queen West and the landmarks around them, shops and homes, DGTL Tower and DGTL Rent) and
**Cast** holds its 12 people and 5 monsters. Click one to put it in the scene, then set what they do, their mood, the
time of day, the weather, the light and how close the camera is. The camera finds its own clean view, and the people
stand clear of the words.

They aren't in this repository. The people are drawn from real ones and the town is baked from map data, so they are copied once
from a DGTL Camera checkout on this Mac: *Bring them in* in either list, or

```bash
.venv/bin/python -m dgtlize motion universe import ~/Downloads/DGTL-Camera
```

That reads the checkout's last fetched `origin/main` with `git archive` (`--ref` for another commit), changes nothing there, and keeps one
copy in `~/.dgtlize/universe/`. Do it again after the map changes. Without it, everything else works, and a project that uses
them still opens and says what is missing. Videos with people in them name whose yes is needed before posting, and videos in
the town carry the map's credit on screen and in a `credits.txt` beside the MP4.

What it needs: Google Chrome (or a Playwright browser) to render, a Python that has faster-whisper
(`DGTLIZE_LISTEN`) to time a voice, and a dgtl checkout for podcasts and articles. Each part hides or says so when it is missing.

### Transitions

The **Transition** tab makes one designed move from one clip into another and exports it as
a single clip. Choose the clip going out (A) and the clip coming in (B) from your clips, drag
the white marks to where A is cut and where B comes in, pick a move, and press *Preview*
(540×960, a few seconds). *Export* renders it at full size into
`~/Movies/DGTLize/[<project>/]Transitions/`, with a `.json` beside it recording the clips and
points.

- **X-ray flash.** A overexposes and bleaches toward white, strobes through a negative x-ray
  of itself and a white flash, and B bursts out of the light with a short shake, then
  settles. Made for music videos.
- **Speed ramp.** A accelerates to 12× into the cut; B lands fast and eases back to real
  time. Each sped-up frame is a real shutter (the source frames it covers, averaged in linear
  light), with a zoom punch and radial blur peaking on the cut. A ramp reads several seconds
  of each clip to fill a second and a half; the filmstrip shows how much.
- **Datamosh.** B's motion, measured per macroblock, moves A's last frame the way a decoder
  does when B's keyframe goes missing, with B's own changes riding on top; then B resolves
  block by block. If B is still, A's own motion keeps pushing its pixels (a bloom).

*Handles* set how much of A plays before the cut and of B after it (1 to 3 s each); the
format is 9:16, 4:5, 1:1 or 16:9. Both clips' sound hands over at the cut, or leave it out.
These are the only effects in DGTLize: the montage engine still cuts clean.

### The ClipVault library

If ClipVault is on this Mac, the **ClipVault** tab browses its library: search names,
summaries and tags, filter by shot size, setting, time of day, subject, style and lighting,
narrow to a ClipVault project, collection or folder, or to favourites, then tick clips and
*Add to DGTLize*. Clips are read where they are, never copied. Files on a drive that isn't
plugged in show as such and can't be added. Choosing a ClipVault project fills in the export
**Project** with its name.

DGTLize asks ClipVault's local API while ClipVault is open, and reads its library file
(`~/.clipvault/index.sqlite`, read-only) when it's closed. It never writes to ClipVault.
ClipVault's tags then steer the cut: stars and favourites make a clip more likely to be
used, files ClipVault flagged as blurry, too dark or blown out less likely, its shot-size
tag fills in for clips with no face to measure, and cuts that jump between interior and
exterior or day and night cost more. A clip added from the Finder picks up the same tags
if ClipVault has indexed it.

### Sound, and Sample Forge

The **Sound** controls under the song are Sample Forge's post controls, with its names,
ranges and formulas, run on the song by ffmpeg: **pitch** (−12 to +12 semitones, varispeed
like a record, so the tempo moves with it), **tone** (darker to brighter), **space**
(reverb), **echo** (a stereo echo on the beat), **drive**, **crush** and **width**.
*Sped up* and *Slowed + reverb* are starting points. The song is processed once per
setting, and that one file is what the cut is planned on, what plays in the preview, what
the MP4 carries and what the timelines point at (an export copies it in beside them as
`<song> (DGTLize sound).wav`). Pitch moves every beat, so the beat map is moved with it
rather than detected again, and the chosen section stays on the same moment of the song.

**Sample Forge** (beside *Choose song*) lists the loops Sample Forge has exported to
`~/Music/Sample Forge`, with the tempo, mood and key from its library. A loop is repeated
to fill the longest cut and cut on its recipe's exact beat grid, from 0 s. DGTLize only
reads Sample Forge's folders. *Send this song to Sample Forge* goes the other way: it opens
Sample Forge with the song you chose (not the processed copy), and Sample Forge adds it as
a reference to make loops from, or says why it can't (three references already, a
duplicate, not audio). That needs a Sample Forge from stfphen/sample-forge#1 or later; an
older one just comes forward.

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
- **The director** (`dgtlize/director.py`), in two passes.
  - *Rhythm.* Dynamic programming over the beats picks where the cuts go. The pace sets
    how long a shot wants to be; louder bars shorten it, cuts prefer downbeats and 4-bar
    phrase lines, the last bars before the drop quicken (down to half beats on *Driving*),
    and the drop always gets a cut that then holds.
  - *Casting, with in and out points.* A beam search chooses each slot's shot, its in-point
    (to a tenth of a second) and its speed together. Inside a shot it prefers to cut in on
    movement, cut out before the movement dies, stay sharp and not cross an edit in the
    source. Across a cut it scores the hand-off: a pan carries into a pan the same way,
    a push into a push, the on-screen speed matches, and the subject lands where the eye
    already is. Shot size steps rather than jumps, and the same moment of a take is never
    used twice. Each variation is pushed away from the openers and slots of the ones
    before it, so the variations are different edits. Every decision is written to
    `manifest.json` with its reason.
- **The render** (`dgtlize/render.py`). Each frame is drawn in numpy/OpenCV and piped to
  ffmpeg: hard cuts, each shot at one constant speed (slow motion from 50 fps+ footage is
  real frames), no grade or effects. The only thing drawn on top is the optional visualiser
  in brand gold. Video and audio are cut from the same start, so every file is exactly as
  long as the music.

## Handoff to other tools

Each export also writes `.otio` and FCP7 `.xml` timelines against the original clips:
the same edit as the MP4, slow motion included, for DaVinci Resolve or Premiere to finish.
CapCut has no supported import, so for CapCut use the MP4. The research behind that,
and the ways DGTLize could plug into other tools (an MCP server, ClipVault, Culture Engine),
is in [docs/capcut-and-handoff.md](docs/capcut-and-handoff.md).

## The command line

`bin/dgtlize` drives the open app with the chat's commands, so a script or another agent can do anything the window does:

```bash
bin/dgtlize                                       # a prompt; type help
bin/dgtlize make 9 --pace all --length 15 --quick --wait
bin/dgtlize finish 2,5-7 --wait
bin/dgtlize clips add --find "night city" --count 10
bin/dgtlize motion make podcast:<ref> article:<ref> --captions tag
bin/dgtlize --json videos --state made            # answers as JSON
bin/dgtlize ask "make 5 in each pace, then finish the shortest"   # Claude, as in the chat
```

`--wait` holds until the videos are made and fails if one does. Put it on your path with `ln -s ~/Code/dgtlize/bin/dgtlize /usr/local/bin/`. The shape follows
[CLI-Anything](https://github.com/HKUDS/CLI-Anything): one command each, or a prompt; groups; JSON; undo; and errors that say what to do. None of its code is used.

These work without the app:

```bash
.venv/bin/python -m dgtlize make --audio song.mp3 --pace flow --length 15 --variations 3 clips/*.mov
.venv/bin/python -m dgtlize audio song.mp3        # the beat map
.venv/bin/python -m dgtlize clip IMG_1234.MOV 3.5 # what the reader sees in a window
.venv/bin/python -m dgtlize transition A.mov B.mov --style ramp --a-out 6.2 --b-in 1 --out ramp.mp4
.venv/bin/python -m dgtlize motion sources        # motion graphics; `motion -h` lists the rest
.venv/bin/python -m dgtlize motion look my-video --captions tag --motion punch   # its style; `motion looks` lists them
.venv/bin/python -m dgtlize serve                 # the server on its own
```

## Where things live

| | |
|---|---|
| `~/.dgtlize/` | Session, job folders, `server.log`, and `cache/` (proxies, filmstrips, analyses, 9:16 window caches), which is safe to delete and rebuilds. |
| `~/.dgtlize/edits/`, `~/.dgtlize/motion/`, `~/.dgtlize/journal/` | Your edits, your motion projects and the podcast voices they play. Nothing rebuilds these: don't delete them. |
| `~/.dgtlize/made.json`, `takes/`, `chat.json` | The list of videos, how each was cut (what *Finish* and *Edit* use), and the chat. |
| `~/.dgtlize/universe/` | The cast and places brought in from DGTL Camera (about 10 MB). Bring them in again if it is deleted. |
| `~/Movies/DGTLize/` | Exports; transitions in `Transitions/` and motion graphics in `Motion/` (inside the project's folder when there is one). Found clips are in `Footage/`, which ClipVault reads: move or delete one only if you don't need it there. |
| `DGTLIZE_DATA_DIR`, `DGTLIZE_EXPORT_DIR` | Move either. |
| `DGTLIZE_PORT` | Default 8793. |
| `DGTLIZE_FFMPEG`, `DGTLIZE_FFPROBE` | Use a specific ffmpeg. |
| `DGTLIZE_CHROME`, `DGTLIZE_LISTEN`, `DGTLIZE_CLAUDE` | The browser that renders motion, the speech recogniser and the `claude` command to use (Motion and the chat). Set either of the last two empty to do without. |
| `DGTLIZE_CHAT_MODEL` | The model the chat uses (default `sonnet`). |
| `DGTL_REPO`, `DGTL_JOURNAL` | Motion: the dgtl checkout to read podcasts and articles from (default `~/dgtl`, at `origin/main`), or a journal folder. |
| `DGTLIZE_UNIVERSE` | Motion: the DGTL Camera checkout to bring the cast and places in from (default: `~/Code/dgtl-camera`, then `~/Downloads/DGTL-Camera`). |
| `DGTL_KITS`, `DGTL_DESK` | Other brands' kits (default `~/.dgtl-studio/kits`) and where DGTL's own tools are (default `~/.dgtl-studio/podcast/desk.json`). |
| `CLIPVAULT_URL` or `CLIPVAULT_PORT`, `CLIPVAULT_DATA_DIR` | Where to find ClipVault's API (default http://127.0.0.1:8000) and library (`~/.clipvault`). |
| `SAMPLE_FORGE_EXPORT_DIR`, `SAMPLE_FORGE_DATA_DIR` | Where Sample Forge writes its loops (`~/Music/Sample Forge`) and keeps its library (`~/.sample-forge`); the same variables Sample Forge reads. |
| `SAMPLE_FORGE_BUNDLE_ID` | Which app *Send this song to Sample Forge* opens (default `io.dgtl.sample-forge`): set it to a relabelled test build to try the hand-off without reaching your own Sample Forge. |

The server binds 127.0.0.1 only, checks the Host and Origin of every request, and requires an
`X-DGTLize` header on anything that changes state, so a web page can't drive it.

## Code

```
dgtlize/
  audio.py     beats, bars, drop, envelopes
  vision.py    camera move, subject, crop, composition, quality
  pace.py      the three paces
  director.py  rhythm, casting with in/out points, variations, reasons
  clipvault.py the ClipVault library, read-only, and handing it the footage folder
  footage/     the open libraries, a stretch of a film, YouTube links, credits, the download queue
  sound.py     Sample Forge's post controls as an ffmpeg graph; moving the beat map with them
  sampleforge.py Sample Forge's exported loops, read-only
  render.py    compositor and encoder
  edit.py      the Edit tab's one document and its operations
  motion/      motion graphics: project format and check, words, storyboard, Claude, sound, the universe, renderer, CLI
  transition.py the Transition tab's three moves, their audio and the job
  timeline.py  .otio and FCP7 .xml
  pipeline.py  caching, drafts and exports
  line.py      the queue: every video made or waiting, by number
  commands.py  the command language the chat, the buttons and the terminal share
  chat.py      the chat, and Claude with one tool: those commands
  terminal.py  bin/dgtlize
  server.py    local HTTP server and job runner
  media.py     ffmpeg plumbing
ui/            the window: index.html, app.js, app.css, simple (the simple screen), edit, footage, transition and motion .js/.css, tokens and Manrope
ui/motion/     the stage that draws every motion frame, the caption styles, the picture styles, the 3D objects, the people and places (world.js), the catalogue, the brand kit, three.js
native/        DGTLizeApp.swift, build-app.sh (this Mac), build-dmg.sh (a DMG for another Mac), make-icon.sh
tests/         synthetic fixtures made on the fly; nothing downloaded
```

## Tests

```bash
.venv/bin/python -m unittest discover -s tests -t tests
```

270 tests, about nine minutes in one run (`-p test_motion.py` runs one file, and three files at a time is comfortable): beat tracking on known drum loops, camera moves on
synthetic footage, the director's guarantees (cuts on the beat grid, exact length, no lazy
repeats, distinct variations), a full draft and export with frame-exact checks and timeline
parsing, the ClipVault library against a fixture index, every Sound control run through
ffmpeg and measured (brightness, tails, crest factor, stereo width), the beat map moved with
pitch and looping, Sample Forge's folders left unwritten, the song sent to Sample Forge as
one `open` argument and only past the request guard, each transition (exact length, the
clips untouched outside the move, the move itself, the sound hand-over, the app's preview and
export), the Edit tab's operations, motion graphics (the project format and every rule of the check, word
times, the plain draft, Claude's side with a stand-in, the journal reader, the mix measured at −14 LUFS, the
command line, and frames drawn in a headless Chrome), the DGTL Universe (brought in from a made-up checkout, every rule about
people and places, credits, the brief with and without it, a walking and a rainy scene drawn cold and in order, every picture style and
long camera move), every caption style and movement, found footage (licences, addresses, credits, ClipVault and the YouTube link, all against
stand-ins, never the internet), the queue, every rule about what a typed line means and what Claude may not do, the chat with a stand-in Claude, the terminal, the server's request guard and Range handling, and the brand rules (tokens pinned to
dgtl's `platform/app/dgtl-tokens.css`, no hex in the app's CSS).

The two token-drift tests need a dgtl checkout. In a plain clone they skip, and so do the seven that draw the DGTL Universe without a DGTL Camera checkout (261 pass, 9 skip); point
`DGTL_REPO` at dgtl to run them, which you should whenever `ui/dgtl-tokens.css` or `ui/motion/kits/dgtl/`'s copies change:

```bash
DGTL_REPO=~/dgtl .venv/bin/python -m unittest discover -s tests -t tests
```

CI (`.github/workflows/test.yml`) runs the suite on Ubuntu with ffmpeg on every push to `main`
and every pull request. It does not build the native window.

## Brand

Black and gold, Manrope, from `ui/dgtl-tokens.css`, a pinned copy of dgtl's
`platform/app/dgtl-tokens.css` (a test compares them when `DGTL_REPO` is set). Never import
from a dgtl checkout; copy the file again when dgtl's tokens change. Gold marks the primary action, the chosen
pace or move, the window or mark in hand and the visualiser; states use the functional palette.
