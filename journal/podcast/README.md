# The Influence Journal podcast

Short episodes at `https://dgtlinfluence.com/podcast/<slug>/`, each answering one practical question from
published Journal articles. The feed is `https://dgtlinfluence.com/podcast/feed.xml`. Neither exists until the
first episode is published.

## Make one

```bash
python3 tools/podcast.py plan                                   # articles that belong together and have no episode
python3 tools/podcast.py make <slug> --from <article> <article> # draft, check, audit, voice, preview, then stop
```

Listen to `dist/podcast/<slug>/media/<slug>.mp3`, open the preview page beside it and read `review.md`, which
lists every line that states a fact. To change a line, edit `episode.json`, then:

```bash
python3 tools/podcast.py audit <slug>
python3 tools/podcast.py voice <slug>       # only changed lines are voiced again
python3 tools/podcast.py preview <slug>
```

When a person is happy with it:

```bash
python3 tools/podcast.py publish <slug> --reviewed-by "Their name"
```

That writes the page, the feed, the share cards and a link on each source article. Commit them and open a PR.
Merging it to `main` puts the episode live.

**To correct a published episode,** edit `episode.json` and run `audit`, `voice`, `preview` and `publish` again. It
keeps its number, date and `guid`. When a source article changes later, the builder prints a note that the episode no
longer matches it; the build still passes.

**A draft is not private.** The deploy leaves `episode.json` out of the site, but the GitHub repo is public, so anyone
can read a draft once it is pushed.

**It needs**, on the Mac that makes episodes: the Kokoro voices (`node universe/tools/get-voices.mjs` in a DGTL
Camera checkout puts them in `~/.dgtl-studio/kokoro`, once), ffmpeg, Claude Code signed in, and Playwright
with Pillow for the share cards. No Claude? `brief` prints the request to paste into any chat; save the answer's
fields into `episode.json`. `PODCAST_MODEL` picks another Claude model.

## What each step guards

| step | what it does |
|---|---|
| draft | Claude writes from the articles alone, with no tools and no web. Faults go back to it twice, then it stops. |
| check | Every figure, date and percentage is in the article its line cites. AI voices are disclosed in the first four lines. 500 to 2,200 words. No more than 25% of it repeats an article. The release gate repeats the parts that do not depend on the articles' current text. |
| audit | A second reading for what `check` cannot see: a lost "may", a claim wider than its source, an opinion stated as fact. It fixes what it finds once, and lists the rest for a person. |
| voice | Kokoro, offline. −16 LUFS, 64 kbps mono. Captions and chapters come from the real length of each line. |
| publish | Refuses a script that changed after its audit or its audio, or that has no named reviewer. |

The checks do not prove an episode is true or worth hearing. That is what the reviewer is for.

## `episode.json`

`title`, `titleAccent`, `description` (meta), `summary` (the answer, shown under the headline), `angle` (what the
episode adds that its articles do not), `takeaways`, `faq`, `tags`, `basedOn` (article slugs) and `chapters`:

```json
{ "title": "What is a normal rate?", "lines": [{ "who": "analyst", "text": "Plain spoken words.", "from": ["article-slug"] }] }
```

A line that states a fact lists its articles in `from`. Sources on the page are the articles' own. `guid` never
changes once published. `hosts` is copied from `show.json` when the episode is drafted, so changing the show's
voices leaves old episodes alone. `audit`, `audio`, `reviewed`, `number` and `datePublished` are written by the tool.

## `show.json`

The show's name, description, category, hosts and voices, the AI notice every page and feed item carries, and `sayAs`, how a
word is read aloud (the transcript keeps the written form). Kokoro reads most acronyms properly on its own; spelling
"AI" as "A I" makes it say "uh eye". Add a word only after hearing it go wrong, then run `voice` again:
the tool does not notice a `sayAs` change by itself. The cover is `cover.jpg`, made by
`python3 tools/podcast.py cover` from `social/podcast-cover/`.

## Before sending the feed to Apple or Spotify

- Publish at least one episode, and check the feed in [Apple's validator](https://podcasters.apple.com/support/829-validate-your-podcast).
- Directories may email a code to the feed's address to prove who owns it. Put one in `ownerEmail` in `show.json` first. It is
  public in the feed, so use a role address.
- The accounts and the terms are the owner's to accept.

## Limits

Every MP3 stays in git history, at about 0.5 MB a minute. At one episode a week that is roughly 200 MB a year. Before going faster, move
the audio to object storage and let `audio.file` hold a full address.
