# The Influence Journal podcast

Reported stories about creators, campaigns and pop culture, and the business behind them, at
`https://dgtlinfluence.com/podcast/<slug>/`. Two hosts talk each one through, over music and background sound. The
feed is `https://dgtlinfluence.com/podcast/feed.xml`.

## Make one

Ask Claude Code for an episode: the `podcast-episode` skill (`.claude/skills/podcast-episode/`) runs all of it, from
research to a preview. By hand it is:

```bash
python3 tools/podcast.py formats                    # the three templates, and the sounds a script can call for
python3 tools/podcast.py make <slug> --format story --from <article> [<article>]   # draft, check, audit, voice requests
#   a Claude session with the Higgsfield connector makes the takes listed in dist/podcast/<slug>/takes.json
python3 tools/podcast.py collect <slug> <key>=<address> ...     # fetch them and check every word
python3 tools/podcast.py mix <slug>
python3 tools/podcast.py proof <slug>
python3 tools/podcast.py preview <slug>
```

**Or make it in an app.** DGTL Studio and Slate both have a Podcast page that runs these same steps: pick articles, let Claude
write and audit, edit the lines, then mix and listen. See "The Podcast page" below.

| template | for |
|---|---|
| `story` | a real person's career, project, trip or campaign, told as a reported story |
| `breakdown` | one campaign, collaboration or pop-culture moment, taken apart |
| `briefing` | one practical question, answered by two people working it out |

**A story is reported first as an article** (`journal/articles/`, section `Creator stories`), because an episode may only
say what its articles say. The templates and their scene-by-scene shape are in `tools/podcast_formats.json`.

Listen to `dist/podcast/<slug>/media/<slug>.mp3`, open the preview page beside it and read `review.md`, which
lists every line that states a fact. To change a line, edit `episode.json`, then run `audit`, `takes`, `collect`, `mix` and
`preview` again. Only the exchanges that changed are voiced, and paid for, again. `voice` gives a free, plain Kokoro read
(`scratch.mp3`) for checking a script by ear before any take is made.

When a person is happy with it:

```bash
python3 tools/podcast.py publish <slug> --reviewed-by "Their name"
```

That writes the page, the feed, the share cards and a link on each source article. Commit them and open a PR.
Merging it to `main` puts the episode live.

**To correct a published episode,** edit `episode.json` and run `audit`, the voice steps, `preview` and `publish` again.
Episode 1 has the older Kokoro hosts, so its voice step is `voice`. It
keeps its number, date and `guid`. When a source article changes later, the builder prints a note that the episode no
longer matches it; the build still passes.

**A draft is not private.** The deploy leaves `episode.json` out of the site, but the GitHub repo is public, so anyone
can read a draft once it is pushed.

**It needs**, on the Mac that makes episodes: Claude Code signed in with the Higgsfield connector and its credits (about
60 an episode); the music kit in `~/.dgtl-studio/podcast/sound`; faster-whisper with its `small.en` model (ClipVault's
`.venv-studio`, or set `DGTL_WHISPER`); Kokoro (`node universe/tools/get-voices.mjs` in a DGTL Camera checkout puts it in
`~/.dgtl-studio/kokoro`, once), whose Python also runs the mixer; ffmpeg; and Playwright with Pillow for the share cards. No Claude? `brief` prints the request to paste into any chat; save the answer's
fields into `episode.json`. `PODCAST_MODEL` picks another Claude model.

## The Podcast page in DGTL Studio and Slate

Both apps show the same episodes, because both run this tool in the same folder, called **the desk**. DGTL Studio starts the
tool (`universe/studio/podcast.mjs` in `stfphen/dgtl-camera`), and Slate asks DGTL Studio. No rule, price or next step is
decided in either app.

Set it up once, in a checkout of this repo kept for the podcast:

```bash
python3.12 tools/podcast.py desk
```

It writes `~/.dgtl-studio/podcast/desk.json`: that folder and the Python that ran it. `desk` refuses a Python without
Pillow and Playwright, because `publish` needs them. Use a folder that stays: a temporary worktree takes its drafts with it when it goes.
Drafts live in the desk until somebody commits them. *Get new articles* is `refresh`, a fast-forward pull of `main`, so keep
the desk on a branch with no commits of its own.

| command | what the page uses it for |
|---|---|
| `state [<slug>]` | everything on the page, as JSON. `next` is the step an episode is waiting for: `script`, `audit`, `voices`, `mix`, `listen` or `published` |
| `edit <slug>` | save the words, from JSON on standard input. An edit made to an older version is refused |
| `redo <slug> <key>` | put one take aside so it is asked for again. The old one is kept in `takes/aside/` |
| `remove <slug>` | move a draft to `dist/podcast/.removed/`. Nothing is erased |
| `refresh` | bring in the articles published since |

Two steps stay with a person on purpose. **The voices** come from the Higgsfield connector, which answers in a Claude session
and spends credits, so the page copies a request to paste there. **Publishing** needs somebody who listened: after a tick and a
name, the page copies a request that carries both. Neither app runs `publish`, and neither offers a character from the DGTL
Universe as a host.

## What each step guards

| step | what it does |
|---|---|
| draft | Claude writes from the articles alone, with no tools and no web. Faults go back to it twice, then it stops. |
| check | Every figure, date and percentage is in the article its line cites. AI voices are disclosed in the first four lines. 500 to 2,200 words. No more than 25% of it repeats an article. The release gate repeats the parts that do not depend on the articles' current text. |
| audit | A second reading for what `check` cannot see: a lost "may", a claim wider than its source, an opinion stated as fact. It fixes what it finds once, and lists the rest for a person. |
| takes | Writes the voice requests: whole exchanges of up to about 1,900 characters, so the two voices react to each other. Takes already paid for are reused. |
| collect | Listens to each take offline and compares it word by word with the script. A dropped or changed word is named. |
| mix | Cuts each take into lines, levels them, trims pauses that drag, overlaps the interruptions, adds the music and background sound and steps them back under speech. −16 LUFS, 96 kbps stereo. Captions use the time each word was heard. |
| proof | Listens to the finished mix, music and all, and names any word lost to a cut, an overlap or a loud bed. |
| publish | Refuses a script that changed after its audit or its audio, or that has no named reviewer. |

The checks do not prove an episode is true or worth hearing. That is what the reviewer is for.

## `episode.json`

`title`, `titleAccent`, `description` (meta), `summary` (the answer, shown under the headline), `angle` (what the
episode adds that its articles do not), `takeaways`, `faq`, `tags`, `basedOn` (article slugs) and `chapters`:

```json
{ "title": "What is a normal rate?", "lines": [{ "who": "analyst", "text": "Plain spoken words.", "from": ["article-slug"] }] }
```

How a line is played is optional and sits beside `text`: `say` (the same words with delivery in square brackets, `[amused] Wait... what?`),
`over` (seconds it starts before the last line ends), `pause` (seconds of silence before it) and `cue`:

| `cue` | does |
|---|---|
| `break` | plays a piece on its own, then the line: `theme`, `break` (intermission), `turn` (short sting), `swell` (rises into a scene) |
| `bed` | starts music under the talk until the next `bed` or `break`; `none` stops it |
| `sound` | a place heard under the line |
| `out` | the closing music, on the last line |

`check` refuses a `say` whose words differ from `text`. All of it is in the script's hash, so changing a pause means mixing again.
`format` names the template. A line that states a fact lists its articles in `from`. Sources on the page are the articles' own. `guid` never
changes once published. `hosts` is copied from `show.json` when the episode is drafted, so changing the show's
voices leaves old episodes alone. `audit`, `audio`, `reviewed`, `number` and `datePublished` are written by the tool.

## `show.json`

The show's name, description, category, hosts, the AI notice every page and feed item carries, the sentence about AI music
added to it when an episode has cues, and `sayAs`, how a word is read aloud (the transcript keeps the written form). A host has a
`performer` (Eleven v4 through Higgsfield: Maya and Julian) and a Kokoro `voice` for the scratch read. Kokoro reads most acronyms properly on its own; spelling
"AI" as "A I" makes it say "uh eye". Add a word only after hearing it go wrong, then run `voice` again:
the tool does not notice a `sayAs` change by itself. The cover is `cover.jpg`, made by
`python3 tools/podcast.py cover` from `social/podcast-cover/`.

Four more fields say whose show it is, and are the Journal's when left out: `publisher` ("DGTL"), `site`
("dgtlinfluence.com"), `welcome` (how the welcome line names the show) and `about` (what the writer is told the show is).
`kit` names the motion kit its film is drawn in and `desk` the Culture Engine desk it belongs to. `audience`, `voice`, `rules` (a list) and
`disclaimer` reach the writer and the auditor as the show's own rules (the voice as a tone, never a character, and an opinion as
"this show's view", since a show can be named for a real person). The disclaimer is asked for in the last chapter, and a script with no
line that says it word for word is a fault like any other: it is not drafted, voiced, mixed or published. A longer line may hold it, and
line breaks and spacing do not count. A figure or month of its own ("18+ only") needs no `from`; any other figure in that line still does.
Write it as it is said, with no marks or addresses, because a spoken line may hold neither. `tools/shows.py new` writes a
show for another brand into `~/.dgtl-studio/shows/<id>/`, a folder shaped like `journal/` (`articles/`, `podcast/`), and
`python3 tools/podcast.py --show <id> ...` runs every step there. The contract, the checks and the AI notice are the same. Such a
show has no site in this repo: its `publish` records who reviewed it and builds nothing. It shares the Journal's hosts and
music kit until it is given its own.

## The music and background sound

`tools/podcast_sound.json` lists the show's own kit: a theme, an intermission, a turn, a swell, five beds and a set of places, each with its
prompt, job and SHA-256. The audio stays in `~/.dgtl-studio/podcast/sound`, outside this public repo, because the licence does not
allow handing it out as a library. **Back that folder up**: a piece made again from its prompt will not be the same piece. Never put an artist, song or label in a prompt, use
a creator's own songs, or present a made-up sound as a recording of a real event.

A place can be staged, with five optional fields in its kit entry. Leave them out and it plays as it always did.

| field | does |
|---|---|
| `lead` | seconds it is heard before the voice comes in (1.2) |
| `alone`, `under` | its level in LUFS while nobody talks, and under the voice (−28, −33) |
| `in` | seconds it takes to fade up (0.8) |
| `wide` | 0 to 1: how far it opens to the sides. It folds down to mono cleanly |
| `pan` | `[from, to]`, −1 to 1: it moves across, for something that goes past |

Higgsfield's terms (section 4.4, read 2026-12-26) claim no rights in what it makes and allow commercial use. ElevenLabs' music terms allow online commercial
use, but neither company says which ElevenLabs plan applies through Higgsfield, and attribution depends on the plan.

## The long-form video

`tools/podcast_video/` turns a mixed episode into a 1920×1080 film with captions beside it. It is optional and made in
`dist/podcast/<slug>/video/`. Its README has the steps and the rules for what may be shown.

A film is too big for git, so it sits on the site's server and the page plays it from `https://dgtlinfluence.com/video/<file>`. A person
decides to put it there, as with the episode. `deploy/journal/README.md` has the copy command. Then add this to `episode.json`:

```json
"video": { "file": "<slug>-v1.mp4", "bytes": 0, "seconds": 818.43, "poster": "media/video-poster.jpg", "uploaded": "2026-12-27T06:30:00-05:00" }
```

It is not part of what the reviewer's hash covers. The builder refuses a film whose length differs from the audio, because its captions are
the episode's `transcript.vtt`. Copy the file first and merge after, or the page shows a player with nothing to play.

## Before sending the feed to Apple or Spotify

- Publish at least one episode, and check the feed in [Apple's validator](https://podcasters.apple.com/support/829-validate-your-podcast).
- Spotify emails an 8-digit code to the feed's address to prove who owns the show. That address is `ownerEmail` in `show.json`, set
  2026-12-27. It is public in the feed. Spotify says its codes sometimes miss company addresses; if so, change it, run
  `tools/build-journal.py`, merge, and allow a few hours for Spotify to see it.
- The accounts and the terms are the owner's to accept.

## Limits

Every MP3 stays in git history, at about 0.7 MB a minute. At one episode a week that is roughly 450 MB a year. Before going faster, move
the audio to object storage and let `audio.file` hold a full address.
