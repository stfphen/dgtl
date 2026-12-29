# The long-form video of a podcast episode

A 1920×1080, 30 fps film timed to an episode's finished mix, for YouTube or a page. It is code: one page draws every frame
with three.js and a 2D canvas, a headless browser runs it, and the graphics card encodes. No video generator is used.

```bash
python3 tools/podcast.py mix <slug>                                  # the sound comes first
python3 tools/podcast_video/record.py jobs.json <clips folder>       # film the web pages the story is about
python3 tools/podcast_video/render.py times <slug>                   # when each word is said
python3 tools/podcast_video/render.py list  <slug>                   # the shots and their lengths
python3 tools/podcast_video/render.py sheet <slug> --per 3           # three frames of every shot, without rendering
python3 tools/podcast_video/render.py draw  <slug>                   # draws what is missing; --shots 3,7-9 draws those again
python3 tools/podcast_video/render.py join  <slug>                   # <slug>.mp4 and <slug>.srt
```

Everything it makes goes in `dist/podcast/<slug>/video/`, which git ignores. Clips go in its `clips/<name>/` folder as `0000.jpg`
and on. Nothing here publishes anything: `journal/podcast/README.md` says how a finished film gets onto the episode page.

`draw` redraws a shot when its timing moved, not when its board or the stage changed: name those with `--shots`. A remade take of another
length moves everything after it.

## The pieces

- `boards/<slug>.js` is the storyboard: a list of shots. `at` pins a shot to the script. `"3.5"` is chapter 3, line 5; `"3.5>"` is
  where that line ends; `"3.5~broski"` is the moment the word is said; add `+0.4` or `-0.2` for seconds. Change the script or remake
  a take and run `times` again: the shots move with the words. `~` finds the first time the word is said in the line.
- `boards/<slug>.clips.json` is the recording jobs behind that board's clips, for `record.py`. A page changes, so a clip made later may differ.
- `stage.js` is the room: light, floor, screens, discs, type, the header, and three ready-made shots (`site`, `figure`, `say`).
  Colours, type and the logo come from a motion kit, read and never changed. The show's name, the AI notice and the speakers
  come with the job. Nothing in `stage.js` names a brand.
- `templates/audiogram.js` is the board an episode gets when it has none: a card a chapter and a line of the script every few lines.
- `record.py` films a live page frame by frame on a fake clock, so the clip is smooth however busy the Mac is. Its docstring has the job format.

## Another brand

A kit is a brand as the drawing code reads it: colours and type by role, a logo, fonts. A show says whose podcast it is.

```bash
python3 tools/brandkit.py from-desk ds-owners-lounge            # a kit from the Culture Engine desk's design system (the app must be open)
python3 tools/brandkit.py sync                                  # one for every desk, each as its desk is now; DGTLize runs this by itself
python3 tools/brandkit.py check owners-lounge                   # what the stage would stop on, and what to look at first
python3 tools/shows.py new owners-lounge --title "..." --publisher "Owners Lounge" --kit owners-lounge
python3 tools/podcast_video/render.py sheet <slug> --show owners-lounge     # every command takes --show and --kit
python3 tools/podcast_video/render.py sheet <slug> --kit owners-lounge      # or: a Journal episode drawn in another kit
```

- DGTL's kit is the one in the DGTLize mirror. Every other kit is in `~/.dgtl-studio/kits/<id>/`, and another show's articles,
  scripts and boards (`video/boards/<slug>.js`) are in `~/.dgtl-studio/shows/<id>/`. Neither is committed: this repo is public.
- The role names are DGTL's because the stage was written for it. `--gold` is the accent and `--gold-tan` the quiet accent in
  every kit. A board that asks for `--gold` gets the brand's accent.
- Headings are set in the kit's display face and reading sizes in its body face. Solid 3D figures need TrueType outlines.
- A kit's scale, timing, materials and loudness start as DGTL's: those belong to the format. Change them in its `kit.json`.
- `check` warns about a light background (the room was lit for a dark one), an accent close to the text colour and a face with
  no bold. Look at a `sheet` before a render when it does.
- The header notice is the same in every kit and show. It is in `render.py`, not in a kit.

## Footage and handing a film on

```bash
python3 tools/clipvault.py find "golden hour skyline"                                     # the owner's footage, read-only
python3 tools/podcast_video/render.py footage <slug> skyline --clipvault <id> --in 12 --seconds 8
python3 tools/culture.py send ds-owners-lounge dist/.../cut.mp4 --title "..." --caption "..."   # into that desk's Review
```

`footage` copies frames into `clips/<name>/` and notes where they came from in `source.json`. A shot shows them with
`clip: "<name>"`. Who and whose brands are in the footage is for a person to clear, as in `recuts/README.md`. `send` takes
files up to 300 MB, so a short cut and not the whole film, and a person approves and posts it in the Culture Engine's window.

## Rules

- **Every word and figure on screen is in the episode's articles**, like the script. Give a test or a count its date.
- **Never draw an answer an AI did not give, or a search result nobody saw.** Say what happened in our own words.
- People's photos and pages are shown as they are: cropped by a frame, never redrawn, and never fed to a generator. Keep a disc's
  hole off a face.
- No lyrics and no sound from anyone's page. No email address or phone number from a page in shot.
- "The voices, music and background sound are AI" stays in the header of every shot.
- The accent (gold, in DGTL's kit) is for one thing in a shot: the figure, the name or the answer.
- The captions are a separate `.srt`. Do not burn them in.
