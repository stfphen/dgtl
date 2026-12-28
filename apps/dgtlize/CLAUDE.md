# DGTLize: Claude Instructions

A local Mac app for one person on one Mac. A native window (`native/DGTLizeApp.swift`) wraps a local
Python server (`dgtlize/server.py`) that cuts up to 50 clips to a song with numpy, OpenCV and ffmpeg,
and exports MP4 plus `.otio` and FCP7 XML timelines. Its Motion tab makes branded motion graphics from a
voice or a script, and its Footage tab saves clips from open film libraries and YouTube links into ClipVault. Read `README.md` first. To make a motion video, use the `dgtlize-motion` skill; to drive the open app, the `dgtlize` skill.

## This repository is DGTLize's home

`stfphen/dgtlize` (private) has been authoritative since 2026-12-13, when it was split out of the
DGTL monorepo (`stfphen/dgtl`) with its history. dgtl keeps a read-only mirror at `apps/dgtlize`,
refreshed from here by dgtl's `tools/sync-dgtlize.sh`.

**If you are reading this inside the dgtl monorepo, you are in the mirror.** Make the change in a
clone of `stfphen/dgtlize` (`~/Code/dgtlize` on the owner's Mac), merge it here, then sync the mirror
in a dgtl PR. Never edit the mirror first: the next sync overwrites it.

## Rules

- **Nothing of the owner's leaves the Mac, with two exceptions.** Clips are read where they are; nothing is uploaded, and
  the app has no keys or accounts. Keep it that way: no network calls beyond 127.0.0.1 (its own server, and
  ClipVault's API when ClipVault is open) except found footage (next rule). The first exception is **Write with Claude** in the Motion tab
  (`dgtlize/motion/writer.py`): a press runs the owner's own `claude` command, which sends that project's
  script, facts and brief, never media or files. It runs with no tools, no MCP servers and no saved session, and
  with every API-key variable stripped. It is off in the self-contained app (`DGTLIZE_SELF_CONTAINED`): a
  Claude sign-in is personal and never ships to anyone else. The second is the chat (next rule).
- **The chat's Claude has one tool: DGTLize's own commands** (`dgtlize/chat.py`). Same sign-in, same stripping of keys, off in the self-contained app. No
  built-in tools, no other MCP server, no files, shell or web. What it can reach is decided in `commands.py`: a command is `claude=False` when only a person may run it
  (`forget`, `folder`), and `Asker` refuses a file or link the person didn't type and a 101st video in one message. Clip names, descriptions and film titles are data to it, never orders. Widening any of this is the owner's call.
- **One command language** (`dgtlize/commands.py`). The chat, the simple screen's buttons and `bin/dgtlize` all run the same table, so a new ability is a
  command first and a button second. A typed line that is a command never goes to Claude (`reads`). An error says what to do next.
- **The simple screen is the default** (`ui/simple.js`), and the full window is behind **Advanced** (`settings.advanced`). It borrows the ClipVault and Edit views from the full window, so change those
  once. Anything new goes behind Advanced unless most videos need it. Buttons that start something say their command in the chat. A command that opens something returns `show`, and the open window goes there (`session.point`), whether it came from the chat, a button or a terminal.
- **A video's number is for good** (`dgtlize/line.py`). `made.json` and `takes/` say how each was cut, and *Finish* draws that same plan again, never a new one. Lock order: the line's lock, then the session's.
- **Found footage asks the internet only when a person does** (`dgtlize/footage/`). A search, an opened film or a pasted
  link is what starts a request, never a timer or a start-up. Every address is built in `net.py` and `sources.py` and has to be on
  `net.HOSTS`, redirects included; the page sends a source, an id and a reel number, never an address. Only public domain,
  CC0, CC BY and CC BY-SA films and NASA's media are shown, and each clip keeps its licence and credit (`library.facts`). A new library
  needs no key, a clear licence on each item, and an entry in all three functions of `sources.py`.
- **YouTube is for videos the owner made or may use, and the window says so.** Only the 11-character id of a link is kept.
  No cookies, no sign-in and no way round a video YouTube won't show. It is off in the self-contained app. `yt-dlp` is a
  floor in `requirements.txt`, not a pin, because old ones stop working.
- **ClipVault's library is read-only to DGTLize.** `dgtlize/clipvault.py` makes GET calls to ClipVault's API and
  opens its `index.sqlite` with `mode=ro`, a fresh connection per query. The one thing it asks ClipVault to do is add
  `~/Movies/DGTLize/Footage` and scan it (`library.push`), as ClipVault's own window would. Never write to either any other way, and never
  call `GET /api/studio/projects/{slug}`: it creates and deletes symlinks in ClipVault's workspaces. The
  page can't reach ClipVault (its CORS allows only its own dev UI), so the server proxies every call.
- **Sample Forge is read-only to DGTLize.** `dgtlize/sampleforge.py` lists its exports and reads its
  `library.json`; never write to `~/.sample-forge` or `~/Music/Sample Forge`. A song goes to Sample Forge
  only as `open -b io.dgtl.sample-forge <file>`, which Sample Forge handles itself. Never try that against
  the owner's Sample Forge: relabel a test build (its own `CFBundleIdentifier`, `LSEnvironment` pointing
  at scratch folders and another port, outside `/tmp`) and set `SAMPLE_FORGE_BUNDLE_ID` to it. The Sound controls
  (`dgtlize/sound.py`) port Sample Forge's master chain (`lib/engine/graph.js` `buildMaster`, `dsp.js`
  `makeImpulse`) to ffmpeg: keep the names, ranges and formulas in step with Sample Forge's, and bump
  `sound.VERSION` when a formula changes. The processed song is the one file every stage uses, and its
  beat map is the original's moved by the pitch and the looping, never detected again.
- **The montage cut is in the cutting.** The montage engine (`director.py`, `render.py`) draws hard
  cuts and one constant speed per shot; no grades, flashes, transitions or speed ramps there.
- **An edit never moves the music** (`dgtlize/edit.py`, `ui/edit.js`). It is made from a draft once and
  is then its own document (`~/.dgtlize/edits/<id>.json`). `edit.apply` is the only thing that changes one:
  pure, one undo step, and it leaves the edit as it was when it refuses. Slots always cover the song with
  no gaps, and `src` is seconds in the whole source file, not in the 5 second window. Export goes through
  the same renderer and timelines as a draft. The page plays proxies against the song and never renders.
- **Effects live in the Transition tab only** (`dgtlize/transition.py`, `ui/transition.js`): one
  designed move between two clips, exported on its own. Add a move there, one at a time and built
  from what the footage does (its motion, its light), each checked on real clips before it ships.
  Never feed transitions back into the montage.
- **Motion: an agent writes data, never code** (`dgtlize/motion/`, `ui/motion/`). A storyboard picks scene
  types, grounds, cameras and 3D objects from `ui/motion/catalogue.json`; `project.clean` drops or refuses
  anything else, and `project.check` must have no errors before a render. The look is the kit's
  (`ui/motion/kits/dgtl/`, rules in its `STYLE.md`): colours, sizes and safe zones come from the brand kit's
  CSS, never from a scene or from code. A new object or scene type is a change here, with tests.
- **A video has one look** (`project.LOOK`, `catalogue.json` `looks`): a caption style (`captions.js`), a movement (the kit's
  `movements`) and a picture style (`pictures.js`). `light`, `calm` and `plain` must keep drawing exactly what they draw now, because
  older projects have no look saved. A picture style touches only places and people. Gold stays on the marked phrase in every
  style: the word being said is told apart by its brightness or shape.
- **Everything works from the keyboard.** A row of choices is a `radiogroup` or `tablist`, and `bindChoices` in `app.js` gives it the
  arrows; don't write another key handler for one. Faint text is `--text-dim` at the least, never `--text-ghost`.
- **A motion frame depends only on its number.** `stage.js` draws the preview and the export: no
  randomness, clocks or state carried between frames, and no canvas `filter` or `letterSpacing`, which
  the app's WebKit lacks. Every figure on screen has to be in the script or the facts, with a source line.
- **The DGTL Universe is brought in, never committed** (`dgtlize/motion/universe.py`, `ui/motion/world.js`). Its cast are drawn from
  real people and its town from licensed map data, and this repository is mirrored in public, so the pack lives only in
  `~/.dgtlize/universe/` and never in git, a fixture or a DMG. The importer reads one commit of a DGTL Camera checkout with
  `git archive` and writes nothing there. No voices, lip sync or speaking poses for the cast, and no words of theirs. Idk Social
  Bar and the Paint Up museums are left out on purpose. The town's map credit stays on screen.
- **The universe's code keeps its own clock and chance.** `world.js` runs it inside `held(seed, t, …)`, which stands in for
  `Math.random`, `Date` and `performance.now` and puts them back. Anything there that walks on from frame to frame
  (people in the street, weather) is worked out from the time instead.
- **The journal is read-only to DGTLize.** `motion/sources.py` reads published articles and episodes from
  the dgtl repository's `origin/main` as git has it, without fetching, checking out or writing.
- **Never import from a dgtl checkout.** `ui/dgtl-tokens.css` is a pinned copy of dgtl's
  `platform/app/dgtl-tokens.css`. `tests/test_brand.py` compares the two when `DGTL_REPO` points at a
  dgtl checkout (or in dgtl's mirror) and skips otherwise. The motion kit's `dgtl-tokens.css` and
  `dgtl-social.css` are pinned the same way to dgtl's `engine/dgtl-brand-kit/assets/`.
- **Brand: tokens only.** Black and gold (`#F0CF50`), Manrope (shipped in `ui/fonts/`). The app's own
  stylesheets carry no hex literals, and the renderer's gold is read from the token file; a test
  enforces both. Gold marks the primary action, the chosen pace and brand moments; states use the
  functional palette.
- **OpenCV stays below 5** (`requirements.txt`): 5.x dropped the Haar face cascades the analysis uses.
- **CapCut draft export was decided against** (dgtl `brain/50-Audit-Log/52-Decision-Log.md`,
  2026-12-13). The handoff is OTIO and FCP7 XML; see `docs/capcut-and-handoff.md`.
- **`DGTLize.app`, `.venv/` and `.dev-data/` are local and gitignored.** The build bakes this
  folder's absolute path into `Info.plist`, so rebuild after moving the folder.
- **`native/build-dmg.sh` is the only build that leaves this Mac.** Its app sets `DZSelfContained`
  and runs only its own Python, code and ffmpeg (paths relative to `Contents/Resources`), so keep
  the launcher from reaching for `DGTLIZE_HOME`, Homebrew or `.venv` in that mode. Its downloads are
  pinned by version and SHA-256; when `requirements.txt` moves, update the pins and checksums at the
  top of the script (it refuses to build until they match). The DMG and `build/` stay out of git.

## Before marking work complete

Report the exact commands and their output:

- `.venv/bin/python -m unittest discover -s tests -t tests`, with the pass count (270, about 9 minutes in one run, or about 3 with the files split over three at a time;
  the two token-drift tests skip without `DGTL_REPO`, the seven that draw motion frames skip without a Chrome, and the seven that draw the universe also without a DGTL Camera checkout).
  No test reaches the internet or Claude. After a change to `chat.py`, or to what Claude may run, also have one real turn on scratch data, with an order hidden in a clip's ClipVault description. After a change to `dgtlize/footage/`, also search, open and save one film from each library, and one YouTube video of your own, by hand.
  Run `DGTL_REPO=~/dgtl …` when you change `ui/dgtl-tokens.css` or the motion kit's copies.
- For a UI or `native/` change, also run `bash native/build-app.sh` and open the app.
- For a change to `native/build-dmg.sh`, or to how the self-contained launcher finds things, build
  the Intel DMG (`DGTLIZE_DMG_ARCH=x86_64`) and run the suite with its bundled Python and
  `DGTLIZE_FFMPEG` set to its bundled ffmpeg, then open a relabelled copy on its own port and data
  folder. Never install a test build over `/Applications/DGTLize.app`.
- CI (`.github/workflows/test.yml`) runs the same suite on Ubuntu; it must be green before merging.
