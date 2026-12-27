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

Everything it makes goes in `dist/podcast/<slug>/video/`, which git ignores. Clips go in its `clips/<name>/` folder as `0001.jpg`
and on. Nothing here publishes anything: `journal/podcast/README.md` says how a finished film gets onto the episode page.

`draw` redraws a shot when its timing moved, not when its board or the stage changed: name those with `--shots`. A remade take of another
length moves everything after it.

## The pieces

- `boards/<slug>.js` is the storyboard: a list of shots. `at` pins a shot to the script. `"3.5"` is chapter 3, line 5; `"3.5>"` is
  where that line ends; `"3.5~broski"` is the moment the word is said; add `+0.4` or `-0.2` for seconds. Change the script or remake
  a take and run `times` again: the shots move with the words. `~` finds the first time the word is said in the line.
- `boards/<slug>.clips.json` is the recording jobs behind that board's clips, for `record.py`. A page changes, so a clip made later may differ.
- `stage.js` is the room: light, floor, screens, discs, type, the header, and three ready-made shots (`site`, `figure`, `say`).
  Colours and type come from DGTLize's DGTL motion kit in `apps/dgtlize/ui/motion/`, read and never changed.
- `record.py` films a live page frame by frame on a fake clock, so the clip is smooth however busy the Mac is. Its docstring has the job format.

## Rules

- **Every word and figure on screen is in the episode's articles**, like the script. Give a test or a count its date.
- **Never draw an answer an AI did not give, or a search result nobody saw.** Say what happened in our own words.
- People's photos and pages are shown as they are: cropped by a frame, never redrawn, and never fed to a generator. Keep a disc's
  hole off a face.
- No lyrics and no sound from anyone's page. No email address or phone number from a page in shot.
- "The voices, music and background sound are AI" stays in the header of every shot.
- Gold is for one thing in a shot: the figure, the name or the answer.
- The captions are a separate `.srt`. Do not burn them in.
