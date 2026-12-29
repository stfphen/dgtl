# Edit suite and motion mode: the build plan

Version 0.2.0 adds two things to DGTLize, in two pull requests.

1. **The edit suite.** A drafted montage opens as a timeline you can change: move cuts, slide the part of
   the clip a shot shows, swap shots, replace one from the board or ClipVault, then export.
2. **Motion mode.** A second way to make a video: a voice or a song, a storyboard of scenes, and 3D and
   type drawn in code from a brand kit. An agent, or you, writes the storyboard; the harness keeps every
   video on brand.

## 1. The edit suite

An **edit** is a copy of one drafted variation, saved in `~/.dgtlize/edits/<id>.json`. It carries its own
clip list, song, sound and history, so making a new draft or clearing the board never touches it.

- **The slots belong to the song.** Cuts sit on beats and the total length never changes. Moving a shot
  moves what is in the slot, not the slot.
- **Tools:** select, move (drag a shot onto another), slip (slide the clip under its slot), split, remove
  (a neighbour takes the time), roll a cut (it snaps to beats), speed, reframe, replace, undo and redo.
- **Any part of the clip.** The montage only reads a 5 second window of each clip. In an edit a shot can use
  the whole file.
- **Instant playback.** The window plays the 640 px proxies against the song, so a change shows at once.
  Nothing is rendered until Export.
- **One rule set.** Every change goes through `edit.apply`, which ends in `edit.normalise`: no gaps, no
  shot under 6 frames, no source time that isn't there, a speed the clip can play.
- **Export** is the montage's own renderer and timeline writers: MP4, `.otio`, FCP7 `.xml`, manifest.

## 2. Motion mode

### The workflow, from the reference

The reference shows a studio that works in this order, and DGTLize keeps the order:

1. The voice comes first. Its words are timed.
2. The words are split into scenes, about one phrase each.
3. Each scene gets one keyword, set large, and one hero object.
4. Scenes change ground, camera move and transition, and the cuts land on words.
5. It is drawn in code, then sound is laid under it and the whole thing is mastered.

It keeps the workflow and not the look. The look comes from the DGTL kit (`social-system.md`): the black
ladder, Manrope, one gold moment a frame, text that rises 24 px and leaves on a cut, no spins or bounces.

### The parts

| Part | Where | What |
|---|---|---|
| Project | `~/.dgtlize/motion/<slug>/project.json` | brief, words with times, scenes, sound. Data only |
| Format and checks | `dgtlize/motion/project.py` | what a scene may say, and what is wrong with this one |
| Words | `dgtlize/motion/words.py` | times for a script from a recording, a transcript or the script alone |
| Storyboard | `dgtlize/motion/storyboard.py` | a first storyboard with no AI, and the brief an agent writes from |
| Writer | `dgtlize/motion/writer.py` | Claude on this Mac's own sign-in. Not in the DMG |
| Sound | `dgtlize/motion/sound.py` | voice, ducked music, effects made from scratch, mastered to −14 LUFS |
| Drawing | `ui/motion/stage.js` and beside it | one page that draws any frame from the project: the preview and the export |
| Kit | `ui/motion/kits/dgtl/` | tokens, type, grounds, motion, furniture, and the style guide |
| Other kits | `dgtlize/motion/kits.py`, `ui/motion/kit.js` | a brand's kit kept outside the app in `~/.dgtl-studio/kits/<id>/` (`DGTL_KITS`), filled in from DGTL's where it is silent; a project's `kit` names it. `refresh` keeps one for every Culture Engine desk; `logoSays` in a kit means the logo spells the name, so none is set beside it |
| 3D assets | `ui/motion/assets.js` | objects built in code, in the kit's materials |
| The universe | `dgtlize/motion/universe.py` | the cast and the places, copied from one commit of DGTL Camera into `~/.dgtlize/universe/` |
| The look | `ui/motion/captions.js`, `ui/motion/pictures.js`, the kit's `movements` | one caption style, one movement and one picture style for a whole video, kept in its project as `look` |
| People and places | `ui/motion/world.js` | that code set up as a stage: who stands where, a camera that sees them, the hour and the weather |

### Rules that keep it consistent

- **Every frame is a function of its time.** No randomness and no state carried between frames, so the
  preview and the export match and frames can be drawn in any order.
- **An agent writes data, never code.** A storyboard picks scene types and assets from a catalogue. New
  scene types and assets go in through this repository.
- **`check` runs before a render.** One gold owner a scene, text inside the reel safe area, nothing under
  26 px, a source on every number, words shown as they were spoken, a hook on the first frame, an end card.
- **The words on screen are the script's.** A recogniser only supplies times.

### People and places

Three ways were weighed for bringing the DGTL Universe in:

- **Pictures or clips made over there**: no control of the shot from here, and the words would land on whatever was behind them.
- **A copy of the code in this repository**: this repository is mirrored in public and shipped as a DMG, and the cast
  are likenesses of real people.
- **A pack, copied once into the data folder** (chosen): the figures, poses, sets and town run as they are, from a known commit,
  and the DGTL Universe stays where it lives.

`world.js` has its own renderer and hands `stage.js` a picture. The stage puts a place where the ground goes and people where the
object goes, darkens it where words sit, and draws the kit's type and figures on top. For each shot it tries camera positions
until each face can be seen, which is measured on a small render, not guessed. The camera stays level and slides its
picture so the people stand in the box the words leave free.

Left out for now: lip sync and speaking (the cast are real people), Idk Social Bar and the Paint Up museums (other people's
venue and paintings), and more than one action a scene.

### The agent's way in

`python -m dgtlize motion new | words | brief | set | check | board | render` does everything the window does.
The `dgtlize-motion` skill in `.claude/skills/` tells an agent the order of work, and the open window follows along.
