---
name: dgtlize
description: Drive the open DGTLize app from a terminal - make many beat-cut Reels and TikToks at once, finish the good ones at full size, edit shots, find clips in ClipVault or the open film libraries, and queue motion graphics. Use when asked to make, batch, finish, edit or list DGTLize videos.
---

# Driving DGTLize

`bin/dgtlize` runs the same commands as the app's chat, against the window the owner has open. DGTLize has to be open: if it isn't, the
command says so, and opening it is the owner's choice. Everything you do shows up in their window as you do it.

```bash
D=bin/dgtlize
$D status                                   # the board, the song, the settings, the queue
$D help                                     # every command; `help make` explains one
$D --json videos --state quick              # answers as JSON, for scripts
```

## Many videos, fast

```bash
$D clips add --find "night city" --count 10
$D song "Night Drive"                       # a Sample Forge loop by name, or a file
$D make 12 --pace all --length 15 --quick --wait
$D finish 2,5-7 --wait                      # the same cuts at 1080x1920, with timelines
```

- Make quick looks first and let the owner pick. `make 12 --full` renders all twelve at full size, which takes far longer.
- Numbers never change, so report videos by number. `--wait` exits with an error if one fails; `videos --state failed` says why.
- `queue pause`, `queue resume`, `cancel 4-9`.

## One video

```bash
$D edit 5                                   # opens it in their window and lists the shots
$D shot 3 replace --find duck
$D shot 2 from 1.5                          # start later in the clip
$D undo
$D export                                   # a new full-size video
```

## Motion graphics and footage

```bash
$D motion sources podcast                   # then:
$D motion make podcast:<ref> --captions tag --motion punch
$D footage find "city traffic" --from archive
$D footage save ID --at 62 --seconds 6
```

`motion kits` lists the brand kits, and `motion make … --kit KIT` draws in one; without it the video is DGTL's. `motion make` has Claude write the storyboard. To write it yourself, use the `dgtlize-motion` skill.

## Care

- The board, the song and the open edit are the owner's work in progress. Look at `status` first, and don't clear or replace what is there unless they asked.
- `footage youtube` is only for videos the owner made or may use. Don't look for links yourself.
- To try something without touching theirs, run a second copy: set `DGTLIZE_DATA_DIR`, `DGTLIZE_EXPORT_DIR` and `DGTLIZE_PORT` to scratch values, start
  `.venv/bin/python -m dgtlize serve`, and use `bin/dgtlize` with the same `DGTLIZE_DATA_DIR`.
