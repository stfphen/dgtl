---
name: dgtlize-motion
description: Make a branded motion graphics or infographic video (Reel, TikTok, story, feed, square) with DGTLize's motion mode, from a podcast moment, an Influence Journal article, a recording or a script. Use when asked for a motion graphic, animated infographic, explainer clip or social video drawn in code in the DGTL style.
---

# Motion videos with DGTLize

You write a storyboard as JSON. DGTLize's kit draws it, so the look is already decided: never write
drawing code, colours or sizes for a video. Read `ui/motion/kits/dgtl/STYLE.md` first.

Run from this repository's root. The projects are the ones the owner sees in the app's **Motion** tab, and an
open window picks up your changes within two seconds. To try things without touching theirs, set
`DGTLIZE_DATA_DIR` and `DGTLIZE_EXPORT_DIR` to scratch folders.

```bash
M=".venv/bin/python -m dgtlize motion"
$M sources                                  # podcast episodes and articles that can be used
$M show podcast:<ref>                       # its numbered lines, or an article's facts
$M new "Name" --from podcast:<ref> --lines 5-8
$M new "Name" --from article:<ref> --script script.txt --music bed.mp3
$M words <id>                               # time the words to the voice (slow: a minute or more)
$M brief <id>                               # everything a storyboard may use, and the rules
$M set <id> storyboard.json                 # saves it and says what is wrong
$M check <id>
$M board <id> --out board.png               # one frame a scene. LOOK at it
$M render <id>                              # the MP4, cover and captions
$M universe                                 # the 3D cast, the places and what they can do
$M universe sheet --out universe.png        # a picture of each. LOOK before you cast or pick a place
$M universe import                          # bring them in from DGTL Camera (once, and after the map changes)
```

`draft <id>` makes a plain storyboard with no AI, and `write <id>` has Claude write one on the owner's own
sign-in. When you are the agent, use `brief` and `set`: you are the writer.

## Order of work

1. **The voice or script first.** Pick a stretch that makes sense alone: 20 to 45 seconds, a question early,
   an answer or an open question at the end.
2. **Words**, then **brief**. Cut scenes on the phrase times it lists.
3. **Set**, and fix everything `check` reports. An error stops the render; read the warnings too.
4. **Board, and look at the picture.** The check can't see whether an object suits the phrase, whether two
   scenes in a row look alike, or whether the hook would stop anyone. Change those.
5. **Render**, then look at frames from the finished file and listen to it.

## People and places

When a story happens somewhere or is about someone in the cast, a scene can have a `place` for its ground and a
`cast` in place of its object. `brief` lists them all once they are on this Mac; without them it leaves them out,
and the rest works the same.

```json
{"at": 0, "type": "world", "label": "Kensington Market", "place": {"id": "kensington", "time": "golden"}, "shot": "aerial", "camera": "orbit"}
{"at": 2.4, "type": "statement", "text": "It started on *one corner*", "gold": "text", "place": {"id": "kensington", "time": "golden"},
 "cast": [{"who": "elixr", "do": "walk", "mood": "focused", "face": "camera"}], "shot": "full", "camera": "push"}
```

- **They are real people.** Show each only as themselves, doing something the material says or something ordinary. Never
  as somebody else, never with words in their mouth, never next to a claim about them that isn't in the source.
- The check names whose yes is needed before posting. Pass that on to the owner every time, with the `credits.txt` the
  render writes beside the video.
- `board` prints a line when the camera couldn't get a clean view. Change the shot, or use fewer people.
- The map is what DGTL Camera's `origin/main` held when it was brought in. Never bring in a branch somebody is still working on
  unless the owner says so.

## Rules

- **Figures and quotes come from the script or the facts, unchanged**, each with its source line. Never round,
  extend or combine them into a claim the source doesn't make.
- Mark AI voices as AI (`voice.ai`); a podcast source does it for you.
- Rendering is not publishing. Give the owner the file; posting it is theirs.
- Something missing from the kit (an object, a scene type)? Add it to `ui/motion/assets.js` or `stage.js` and
  `catalogue.json`, in the kit's materials, with the tests, in a pull request. Never work around it in one video.
