# Recuts

A recut turns one scene of an Influence Journal podcast episode into a vertical video: the episode's own voices, music and
background sound, over the creator's own films. It gives a creator's past work a second life, and it gives the episode a trailer.

```bash
python3 tools/recut.py formats
python3 tools/recut.py library <creator>       # what is there, and what is cleared
python3 tools/recut.py lines <episode>         # every line, with the number and time a recut uses
python3 tools/recut.py check <slug>
python3 tools/recut.py render <slug>           # dist/recuts/<slug>/, gitignored
```

It needs ffmpeg, Playwright, an episode that has been mixed on this Mac, and the creator's media library.

## The media library

`~/.dgtl-studio/creators/<creator>/` holds `films/`, `stills/`, `data/` (each post's caption, date and counts, with the day they
were read), a `README.md` and the index, `manifest.json`. **It is never committed.** The repo is public and the films are not DGTL's.
It has no backup unless somebody makes one.

Each film in the index says who it was made for, what is in it, where it came from, its SHA-256, and three separate yeses:
`creatorCleared`, `brandCleared` and `musicCleared`. The creator's yes is not the brand's, and it does not cover
other people you can recognise: `others` names them. Leave private messages, and anything a
creator did not publish or hand over for this, out of it.

## `recut.json`

| field | what it holds |
|---|---|
| `format` | a format from `formats.json`. There is one, `story-cut` |
| `creator`, `episode` | a library, and an episode that has been mixed |
| `hook` | the words on screen first; `*stars*` mark the gold ones |
| `audio` | stretches of the episode, by line: `{"from": "7.1", "to": "7.5", "lead": 3, "tail": 0.6}`. `7.1` is chapter 7, line 1 |
| `shots` | `{"at": "7.1+2.5", "use": "<film or still>", "in": 12.5}`. A shot runs until the next one. `speed` slows it (0.2 to 2), `blend` smooths a slowed shot that hardly moves, `zoom` (1 to 2) crops in past captions burned into the film, `fit` is `cover`, `square` or `wide`, `focus` is `[x, y]` from 0 to 1, and `shows` says what is in it |
| `end` | the end card: `title`, `line`, `seconds` |
| `tie` | DGTL's tie to the creator, printed on the end card |
| `status` | why it is not cleared, or `cleared`. Anything else puts `-proof` in the file name |

Shots hang on lines, not on seconds, so a recut survives the episode being mixed again. `lead` and `tail` stop at the line before and
the line after, so no scrap of either is heard. The first one made is `shane-boyer-chances-of-a-sunset`, a proof.

## What it holds you to

- **The films' own sound is never used.** Many carry commercial songs that were licensed to a post, not to DGTL.
- **"Voices, music and sound are AI" stays on screen,** and each film's brand and paid partnership label go with it.
- **Nobody's face, body or words are changed,** and no picture of the creator is generated. It is a cut of real footage.
- **A screenshot in the library is evidence, not footage.** The tool refuses one.
- `render` writes `to-clear.md`: whose yes is missing. A person gets those, and a person posts.

Motion graphics from an episode, with no footage, are DGTLize's job (its Motion tab).
