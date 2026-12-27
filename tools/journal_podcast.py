"""The Influence Journal podcast: the episode contract, its checks and its pages.

tools/build-journal.py calls render() from here, so an episode page, the feed and the sitemap are
held to the same `--check` as the articles. Standard library only: the release gate has no voices
and no ffmpeg, so it checks the committed MP3 by size and SHA-256 and reads its length from the
manifest. tools/podcast.py writes, voices and publishes episodes. The contract is
journal/podcast/README.md.

With no published episode this module generates nothing and changes no page.
"""
import glob
import hashlib
import html
import json
import os
import re
import uuid
from datetime import datetime
from email.utils import format_datetime

FEED_NS = uuid.UUID("ead4c236-bf58-58c6-a2c6-a6b28d128cb6")   # the Podcasting 2.0 feed namespace
SLUG = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
WORDS = (500, 2200)            # about 3 to 14 minutes
MAX_BYTES = 12_000_000         # every MP3 stays in git history
MAX_COPIED = 0.25              # the share of the script that may repeat an article word for word
SPOKEN_NOTICE = re.compile(r"\bAI\b[^.?!]*\bvoices?\b|\bvoices?\b[^.?!]*\bAI\b")
e = html.escape


class EpisodeError(Exception):
    pass


# ---------------------------------------------------------------- numbers

ONES = {w: i for i, w in enumerate("zero one two three four five six seven eight nine ten eleven twelve thirteen "
                                   "fourteen fifteen sixteen seventeen eighteen nineteen".split())}
TENS = {w: 10 * i for i, w in enumerate("twenty thirty forty fifty sixty seventy eighty ninety".split(), 2)}
SCALE = {"hundred": 100, "thousand": 1000, "million": 10**6, "billion": 10**9, "k": 1000, "m": 10**6}
NUMBER = re.compile(r"(?P<cur>\$)?\s?(?P<num>\d[\d,]*(?:\.\d+)?|\b(?:%s)\b(?:[ -](?:%s)\b)*)"
                    r"(?:\s?(?P<scale>hundred|thousand|million|billion|[KMkm](?![\w])))?"
                    r"(?P<unit>\s?%%|\s?per ?cent\b)?" % (("|".join([*ONES, *TENS, "hundred"]),) * 2), re.I)
MONTHS = "January February March April May June July August September October November December".split()


def spoken_value(words):
    total = 0
    for w in re.split(r"[ -]", words.lower()):
        total = total * 100 if w == "hundred" else total + ONES.get(w, TENS.get(w, 0))
    return total


def numbers(text):
    """{(value, unit)} for every figure in a text. unit is '%', '$' or ''. Small counting words
    (one to ten, with no unit) are left out: "two ways to do it" is not a claim to look up."""
    out = set()
    for m in NUMBER.finditer(text):
        raw, digits = m["num"], m["num"][0].isdigit()
        value = float(raw.replace(",", "")) if digits else float(spoken_value(raw))
        if m["scale"]:
            value *= SCALE[m["scale"].lower()]
        unit = "%" if m["unit"] else "$" if m["cur"] else ""
        if not digits and not m["scale"] and not unit and value <= 10:
            continue
        out.add((round(value, 4), unit))
    return out


def named_months(text):
    return {m for m in MONTHS if m != "May" and re.search(rf"\b{m}\b", text)}


def article_text(a) -> str:
    """Everything an article says, with link addresses removed so their digits do not count."""
    parts = [a["title"], a["dek"], a["description"]]
    for b in a["body"]:
        parts += [str(b.get(k) or "") for k in ("text", "title", "caption", "alt", "figure", "cite")] + list(b.get("items") or [])
    for f in a.get("faq") or []:
        parts += [f["q"], f["a"]]
    parts += [str(s.get("title") or "") for s in a["sources"]]
    text = re.sub(r"\[([^\]]+)\]\((https?://[^\s)]+)\)", r"\1", "\n".join(parts))
    return re.sub(r"\*+", "", text)


# ---------------------------------------------------------------- the contract

PLAYED = ("say", "over", "pause", "cue")            # how a line is performed; absent from episode 1
CUES = ("break", "bed", "sound", "out")
TAG = re.compile(r"\[[^\[\]]{1,60}\]")


def lines_of(ep):
    return [line for ch in ep["chapters"] for line in ch["lines"]]


def bare(text):
    """The words of a line, without its delivery: tags, dashes, commas and capitals."""
    return re.findall(r"[a-z0-9$%'.]*[a-z0-9$%]", TAG.sub(" ", text).lower().replace("’", "'"))


def script_hash(ep) -> str:
    """What the audio was made from: the words, who says them, in which voice and how they are played.
    The later fields are added only when an episode has them, so the hashes of older episodes hold."""
    voices = {k: [v["voice"], v.get("speed", 1.0)] + ([v["performer"]] if v.get("performer") else []) for k, v in ep["hosts"].items()}
    played = lambda l: [{k: l[k] for k in PLAYED if l.get(k) is not None}] if any(l.get(k) is not None for k in PLAYED) else []
    spec = [voices, [[c["title"], [[l["who"], l["text"], *played(l)] for l in c["lines"]]] for c in ep["chapters"]]]
    return hashlib.sha256(json.dumps(spec, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def review_hash(ep) -> str:
    """What a reviewer agreed to: the script and every claim printed beside it."""
    page = [ep.get(k) for k in ("title", "description", "summary", "angle", "takeaways", "faq", "basedOn")]
    page += [ep["format"]] if ep.get("format") else []
    return hashlib.sha256((script_hash(ep) + json.dumps(page, ensure_ascii=False)).encode()).hexdigest()


def file_sha(path) -> str:
    with open(path, "rb") as fh:
        return hashlib.sha256(fh.read()).hexdigest()


def shingles(text, n=9):
    words = re.findall(r"[a-z0-9%$.']+", text.lower())
    return [tuple(words[i:i + n]) for i in range(len(words) - n + 1)]


def problems(ep, folder, articles, against_sources=True):
    """Every reason this script cannot be voiced. articles: {slug: published article}.

    against_sources=False leaves out the comparisons with the articles' current text. The site
    builder uses that for published episodes: an article is allowed to change later, and that must
    be a reminder about the episode, not a failed build for the whole Journal."""
    out = []
    if ep.get("slug") != folder or not SLUG.match(str(ep.get("slug"))):
        out.append(f"slug must be the folder name, lowercase with hyphens (got {ep.get('slug')!r})")
    if ep.get("status") not in ("draft", "published"):
        out.append("status must be draft or published")
    for field in ("title", "description", "summary", "angle", "guid"):
        if not str(ep.get(field) or "").strip():
            out.append(f"{field} is required")
    if len(str(ep.get("description") or "")) > 200:
        out.append("description is the meta description: keep it under 200 characters")
    if not isinstance(ep.get("hosts"), dict) or not ep["hosts"]:
        return out + ["hosts is required"]
    if not ep.get("takeaways"):
        out.append("takeaways needs at least one entry")
    based = ep.get("basedOn") or []
    if not based:
        out.append("basedOn needs at least one published article")
    for slug in based:
        if slug not in articles:
            out.append(f"basedOn names {slug!r}, which is not a published article")
    chapters = ep.get("chapters")
    if not isinstance(chapters, list) or not chapters or not all(isinstance(c, dict) and c.get("title") and c.get("lines") for c in chapters):
        return out + ["chapters must be a list, each with a title and lines"]

    corpus = {s: article_text(articles[s]) for s in based if s in articles}
    for ci, ch in enumerate(chapters, 1):
        for li, line in enumerate(ch["lines"], 1):
            at, text = f"chapter {ci} line {li}", str(line.get("text") or "")
            if line.get("who") not in ep["hosts"]:
                out.append(f"{at}: who must be one of {', '.join(ep['hosts'])}")
            if not text.strip():
                out.append(f"{at}: text is empty")
            if re.search(r"[*_#\[\]<>]|https?://", text):
                out.append(f"{at}: plain spoken words only, no marks or addresses")
            if line.get("say") is not None and bare(str(line["say"])) != bare(text):
                out.append(f"{at}: say must be the same words as text, with only tags and punctuation added")
            cue = line.get("cue") or {}
            if not isinstance(cue, dict) or set(cue) - set(CUES) or not all(isinstance(v, str) and v for v in cue.values()):
                out.append(f"{at}: cue may only hold {', '.join(CUES)}, each the name of a sound")
            for field, most in (("over", 1.5), ("pause", 3)):
                v = line.get(field)
                if v is not None and not (isinstance(v, (int, float)) and 0 < v <= most):
                    out.append(f"{at}: {field} is seconds, above 0 and at most {most}")
            if line.get("over") and (li == 1 or cue or line.get("pause")):
                out.append(f"{at}: over cannot open a chapter or sit with a cue or a pause")
            cited = line.get("from") or []
            cited = [cited] if isinstance(cited, str) else cited
            for slug in cited:
                if slug not in based:
                    out.append(f"{at}: cites {slug!r}, which is not in basedOn")
            if not against_sources:
                continue
            figures, months = numbers(text), named_months(text)
            if (figures or months) and not cited:
                out.append(f"{at}: has a figure or date but no `from`: {text[:80]!r}")
                continue
            source = "\n".join(corpus.get(s, "") for s in cited)
            known = numbers(source)
            for value, unit in sorted(figures - known):
                shown = f"{'$' if unit == '$' else ''}{value:g}{'%' if unit == '%' else ''}"
                out.append(f"{at}: {shown} is not in the article it cites")
            for month in sorted(months - named_months(source)):
                out.append(f"{at}: {month} is not in the article it cites")
    # The page's own words are claims too.
    everything = numbers("\n".join(corpus.values()))
    for field, text in [("title", ep.get("title")), ("description", ep.get("description")), ("summary", ep.get("summary")),
                        *[("takeaways", t) for t in ep.get("takeaways") or []],
                        *[("faq", f"{f.get('q')} {f.get('a')}") for f in ep.get("faq") or []]]:
        for value, unit in sorted(numbers(str(text or "")) - everything) if against_sources else ():
            out.append(f"{field}: {value:g}{unit} is not in any article this episode is based on")

    # Apple's guideline 1.11 wants AI voices disclosed in the audio itself, not only in the text.
    if not any(SPOKEN_NOTICE.search(str(l.get("text") or "")) for l in chapters[0]["lines"][:4]):
        out.append("one of the first four lines must say that the voices are AI")

    script = " ".join(str(l.get("text") or "") for l in lines_of(ep))
    count = len(script.split())
    if not WORDS[0] <= count <= WORDS[1]:
        out.append(f"the script is {count} words; keep it between {WORDS[0]} and {WORDS[1]}")
    seen, mine = set(shingles("\n".join(corpus.values()))), shingles(script)
    copied = sum(s in seen for s in mine) / max(1, len(mine))
    if against_sources and copied > MAX_COPIED:
        out.append(f"{copied:.0%} of the script repeats an article word for word (limit {MAX_COPIED:.0%}): "
                   "an episode has to add something, not read the page aloud")
    return out


def audio_problems(ep, folder_path):
    """Whether the committed MP3 is the one made from this script."""
    a, out = ep.get("audio") or {}, []
    path = os.path.join(folder_path, str(a.get("file") or ""))
    if not re.match(r"^media/[a-z0-9.-]+\.mp3$", str(a.get("file") or "")) or not os.path.isfile(path):
        return ["audio.file is missing: run tools/podcast.py publish"]
    if a.get("scriptHash") != script_hash(ep):
        out.append("the script changed after it was voiced: run tools/podcast.py voice, then publish")
    if a.get("bytes") != os.path.getsize(path) or a.get("sha256") != file_sha(path):
        out.append("the MP3 is not the one the manifest describes")
    if os.path.getsize(path) > MAX_BYTES:
        out.append(f"the MP3 is over {MAX_BYTES // 1_000_000} MB")
    if len(a.get("chapters") or []) != len(ep["chapters"]) or not a.get("seconds"):
        out.append("audio needs its length and one start time a chapter")
    for name in ("transcript.vtt", "chapters.json"):
        if not os.path.isfile(os.path.join(folder_path, "media", name)):
            out.append(f"media/{name} is missing")
    r = ep.get("reviewed") or {}
    if not r.get("by") or r.get("hash") != review_hash(ep):
        out.append("no person has reviewed this version of the script and page")
    return out


def video_problems(ep, folder_path):
    """An episode's film is optional. The file sits on the server, so only what the page says about it is checked here."""
    v, out = ep.get("video"), []
    if v is None:
        return out
    if not re.match(r"^[a-z0-9-]+-v\d+\.mp4$", str(v.get("file") or "")):
        out.append("video.file is the name on the server, ending in its version: <slug>-v1.mp4")
    if not isinstance(v.get("bytes"), int) or not v.get("uploaded"):
        out.append("video needs its bytes and the uploaded date")
    if abs(float(v.get("seconds") or 0) - ep["audio"]["seconds"]) > 1:
        out.append("the video is not as long as the audio, so its captions would drift")
    if not re.match(r"^media/[a-z0-9.-]+\.jpg$", str(v.get("poster") or "")) or not os.path.isfile(os.path.join(folder_path, v["poster"])):
        out.append("video.poster is missing")
    return out


def load_show(journal):
    with open(os.path.join(journal, "podcast", "show.json"), encoding="utf-8") as fh:
        return json.load(fh)


def load_episodes(journal, articles):
    """Published episodes, newest first, and drafts. A draft may be unfinished; a published one may not."""
    by_slug, published, drafts = {a["slug"]: a for a in articles}, [], []
    for manifest in sorted(glob.glob(os.path.join(journal, "podcast", "*", "episode.json"))):
        folder_path = os.path.dirname(manifest)
        folder = os.path.basename(folder_path)
        try:
            with open(manifest, encoding="utf-8") as fh:
                ep = json.load(fh)
        except ValueError as err:
            raise EpisodeError(f"podcast/{folder}: episode.json is not valid JSON ({err})")
        if ep.get("status") == "draft":
            drafts.append(ep)
            continue
        found = problems(ep, folder, by_slug, against_sources=False)
        found += [] if found else audio_problems(ep, folder_path) or video_problems(ep, folder_path)
        if not found:
            try:
                ep["_published"] = datetime.fromisoformat(ep["datePublished"])
                if ep["_published"].tzinfo is None or not isinstance(ep.get("number"), int):
                    raise ValueError
            except (KeyError, ValueError):
                found.append("needs a number and a datePublished with a time zone")
        if found:
            raise EpisodeError(f"podcast/{folder}: " + "; ".join(found))
        published.append(ep)
    for field in ("guid", "number"):
        values = [ep[field] for ep in published]
        if len(values) != len(set(values)):
            raise EpisodeError(f"podcast: two published episodes share a {field}")
    published.sort(key=lambda ep: (ep["_published"], ep["slug"]), reverse=True)
    return published, drafts


def reminders(episodes, articles, today):
    """Published episodes whose articles moved on. Printed, never fatal."""
    by_slug, out = {a["slug"]: a for a in articles}, []
    for ep in episodes:
        out += [f"podcast {ep['slug']}: no longer matches its article: {p}" for p in problems(ep, ep["slug"], by_slug)]
        for slug in ep["basedOn"]:
            a = by_slug[slug]
            if a["_modified"] > datetime.fromisoformat(ep["reviewed"]["on"]).astimezone(a["_modified"].tzinfo):
                out.append(f"podcast {ep['slug']}: {slug} was updated after this episode was reviewed")
            out += [f"podcast {ep['slug']}: review due since {i['by']}: {i['what']}" for i in a.get("review") or []
                    if datetime.fromisoformat(i["by"]).date() <= today]
    return out


# ---------------------------------------------------------------- pages

def notice(ep, show) -> str:
    """What is made with AI in this episode. Music and background sound are named when it has them."""
    return show["aiNotice"] + (f" {show['soundNotice']}" if any(l.get("cue") for l in lines_of(ep)) else "")


def clock(seconds) -> str:
    s = int(seconds)
    return f"{s // 3600}:{s % 3600 // 60:02d}:{s % 60:02d}" if s >= 3600 else f"{s // 60}:{s % 60:02d}"


def iso_duration(seconds) -> str:
    s = int(round(seconds))
    return f"PT{s // 60}M{s % 60}S"


STYLE = """<style>
.pod-player{background:var(--surface-1);border:1px solid var(--border);border-radius:var(--r-card);padding:22px}
.pod-player audio{display:block;width:100%;color-scheme:dark}
.pod-player p{margin:14px 0 0;font-size:14px;line-height:1.55;color:var(--text-dim)}
.pod-player a{color:var(--text-muted);text-decoration:underline;text-underline-offset:2px}
.pod-ch{list-style:none;margin:0;padding:0;border-top:1px solid var(--border)}
.pod-ch li{border-bottom:1px solid var(--border)}
.pod-ch a{display:flex;gap:18px;padding:14px 0;color:var(--text-muted);line-height:1.45}
.pod-ch a:hover{color:#fff}
.pod-ch time,.pod-t{color:var(--text-dim);font-variant-numeric:tabular-nums}
.pod-line{display:grid;grid-template-columns:84px 1fr;gap:0 18px;margin:0 0 18px}
.pod-line b{font-size:13px;line-height:1.9;color:var(--text-dim);font-weight:700}
.pod-line p{margin:0!important}
@media(max-width:600px){.pod-line{grid-template-columns:1fr}}
</style>"""

SEEK = """<script>
document.addEventListener('click', function (ev) {
  var a = ev.target.closest('[data-at]'), p = document.getElementById('player');
  if (!a || !p) return;
  ev.preventDefault();
  p.currentTime = +a.dataset.at;
  p.play();
});
document.addEventListener('play', function (ev) {
  document.querySelectorAll('audio, video').forEach(function (m) { if (m !== ev.target) m.pause(); });
}, true);
</script>"""


def video_url(ep, k) -> str:
    return f"{k.BASE_URL}/video/{ep['video']['file']}"


def render_video(ep, k) -> str:
    """The film, from the server's own folder. Its captions are the transcript, which has the same timing."""
    if not ep.get("video"):
        return ""
    v = ep["video"]
    return f'''
    <section class="read section" aria-label="Watch">
      <span class="eyebrow">Watch</span>
      <video controls playsinline preload="none" width="1920" height="1080" poster="{e(v["poster"])}" aria-label="{e(ep["title"])}, the film"
        style="display:block;width:100%;height:auto;margin-top:14px;border:1px solid var(--border);border-radius:var(--r-card);background:var(--surface-1)">
        <source src="{e(video_url(ep, k))}" type="video/mp4">
        <track kind="captions" src="media/transcript.vtt" srclang="en" label="English">
      </video>
      <p class="dim" style="margin-top:12px;font-size:14px;line-height:1.55">The same episode with pictures, {clock(v["seconds"])}. The motion graphics are drawn in code.</p>
    </section>
'''


def episode_jsonld(ep, show, k):
    url = ep["_url"]
    based = [k.BASE_URL + f"/articles/{s}/" for s in ep["basedOn"]]
    audio = ep["audio"]
    episode = {
        "@type": "PodcastEpisode", "@id": f"{url}#episode", "url": url, "name": ep["title"],
        "description": f"{ep['description']} {notice(ep, show)}", "abstract": ep["summary"],
        "episodeNumber": ep.get("number"), "inLanguage": show["language"],
        "duration": iso_duration(audio["seconds"]),
        "partOfSeries": {"@id": f"{k.BASE_URL}/podcast/#series"},
        "publisher": {"@id": "https://dgtlgroup.io/#organization"},
        "mainEntityOfPage": {"@id": url},
        "isBasedOn": based, "citation": [s["url"] for s in ep["_sources"]],
        "associatedMedia": {"@type": "AudioObject", "contentUrl": f"{url}{audio['file']}", "encodingFormat": "audio/mpeg",
                            "duration": iso_duration(audio["seconds"]), "contentSize": str(audio["bytes"])},
    }
    if ep.get("_published"):
        episode["datePublished"] = ep["_published"].isoformat()
    if ep.get("video"):
        v = ep["video"]
        episode["video"] = {"@type": "VideoObject", "name": ep["title"], "description": f"{ep['description']} {notice(ep, show)}",
                            "thumbnailUrl": f"{url}{v['poster']}", "uploadDate": v["uploaded"], "duration": iso_duration(v["seconds"]),
                            "contentUrl": video_url(ep, k), "encodingFormat": "video/mp4", "contentSize": str(v["bytes"])}
    graph = [
        {"@type": "Organization", "@id": "https://dgtlgroup.io/#organization", "name": "DGTL Group", "url": "https://dgtlgroup.io/"},
        {"@type": "PodcastSeries", "@id": f"{k.BASE_URL}/podcast/#series", "name": show["title"],
         "url": f"{k.BASE_URL}/podcast/", "webFeed": f"{k.BASE_URL}/podcast/feed.xml"},
        episode,
        {"@type": "BreadcrumbList", "@id": f"{url}#breadcrumb", "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Influence Journal", "item": f"{k.BASE_URL}/"},
            {"@type": "ListItem", "position": 2, "name": "Podcast", "item": f"{k.BASE_URL}/podcast/"},
            {"@type": "ListItem", "position": 3, "name": ep["title"], "item": url}]},
    ]
    if ep.get("faq"):
        graph.append({"@type": "FAQPage", "@id": f"{url}#faq", "mainEntity": [
            {"@type": "Question", "name": f["q"], "acceptedAnswer": {"@type": "Answer", "text": f["a"]}} for f in ep["faq"]]})
    return {"@context": "https://schema.org", "@graph": graph}


def prepare(ep, articles, k, journal):
    """The derived fields a page needs."""
    by_slug = {a["slug"]: a for a in articles}
    ep["_url"] = f"{k.BASE_URL}/podcast/{ep['slug']}/"
    ep["_articles"] = [by_slug[s] for s in ep["basedOn"]]
    seen, ep["_sources"] = set(), []
    for a in ep["_articles"]:
        for s in a["sources"]:
            if s["url"] not in seen:
                seen.add(s["url"])
                ep["_sources"].append(s)
    ep["_card"] = os.path.isfile(os.path.join(journal, "podcast", ep["slug"], "media", "og.jpg"))
    ep["_share"] = ep["_url"] + "media/og.jpg" if ep["_card"] else f"{k.BASE_URL}/podcast/cover.jpg"
    return ep


def render_episode(ep, show, k, root="../../", preview=False) -> str:
    audio, title = ep["audio"], e(ep["title"])
    accent = ep.get("titleAccent")
    if accent and accent in ep["title"]:
        before, _, after = ep["title"].partition(accent)
        title = f'{e(before)}<span class="gold">{e(accent)}</span>{e(after)}'
    when = ep.get("_published")
    date_row = f'<time datetime="{when.date().isoformat()}">{k.long_date(when)}</time>' if when else "<span>Draft, not published</span>"
    number = f"Episode {ep['number']}" if ep.get("number") else "Episode"
    kind = f'<span class="dim" style="font-size:13px">{e(ep["format"]["label"])}</span>' if ep.get("format") else ""
    starts = audio["chapters"]
    chapters = "\n".join(
        f'        <li><a href="#c{i}" data-at="{s}"><time>{clock(s)}</time><span>{e(c["title"])}</span></a></li>'
        for i, (c, s) in enumerate(zip(ep["chapters"], starts), 1))
    transcript = []
    for i, (c, s) in enumerate(zip(ep["chapters"], starts), 1):
        transcript.append(f'\n      <h2 id="c{i}">{e(c["title"])} <a class="pod-t" style="font-size:15px;font-weight:500" href="#player" data-at="{s}" '
                          f'aria-label="Play from {clock(s)}">{clock(s)}</a></h2>')
        transcript += [f'      <div class="pod-line"><b>{e(ep["hosts"][l["who"]]["label"])}</b><p>{e(l["text"])}</p></div>' for l in c["lines"]]
    points = "".join(f"<li>{e(t)}</li>" for t in ep["takeaways"])
    sources = "".join(f'<li><a href="{e(s["url"])}" rel="noopener">{e(s.get("title") or s["name"])}</a>'
                      f'{", " + e(s["name"]) if s.get("title") else ""}</li>' for s in ep["_sources"])
    faq = ""
    if ep.get("faq"):
        rows = "\n".join(f'        <details name="faq"{" open" if i == 0 else ""}><summary>{e(f["q"])}</summary><div class="a">{e(f["a"])}</div></details>'
                         for i, f in enumerate(ep["faq"]))
        faq = f'''
    <section class="read section" aria-label="Frequently asked questions">
      <span class="eyebrow">FAQ</span>
      <div class="faq" style="margin-top:18px">
{rows}
      </div>
    </section>
'''
    cards = "\n".join(k.card(a, f"{root}articles/{a['slug']}/index.html", f"{root}articles/{a['slug']}/") for a in ep["_articles"][:3])
    up = root + "podcast/index.html" if preview else "../index.html"
    return k.head(root, k.page_title(ep["title"]), ep["description"], ep["_url"], "article", ep["_share"], episode_jsonld(ep, show, k),
                  robots="noindex, nofollow" if preview else "index, follow, max-image-preview:large", share_card=ep["_card"],
                  image_alt=f"{ep['title']}. DGTL Influence Journal.").replace("from article.json", "from episode.json", 1) \
        + k.nav(root, f"{root}articles/index.html") + f'''{STYLE}
<main>
  <div class="wrap">
    <nav class="crumbs" aria-label="Breadcrumb">
      <a href="{root}index.html">Influence Journal</a>
      {k.CHEVRON}
      <a href="{up}">Podcast</a>
      {k.CHEVRON}
      <span class="cur">{e(ep["title"])}</span>
    </nav>
  </div>

  <article>
    <div class="wrap feature">
      <img class="spark-bg" src="{root}_shared/logos/spark.svg" alt="" aria-hidden="true">
      <div class="kicker-row"><span class="pill pill-dot">{number}</span>{kind}<span class="dim" style="font-size:13px">{clock(audio["seconds"])} listen</span></div>
      <h1>{title}</h1>
      <p class="dek">{e(ep["summary"])}</p>
      <div class="byline"><span><b>{e(show["author"])}</b></span><span class="sep" aria-hidden="true"></span>{date_row}</div>
    </div>

    <section class="read section" aria-label="Listen">
      <div class="pod-player">
        <audio id="player" controls preload="metadata" src="{e(audio["file"])}"></audio>
        <p>{e(notice(ep, show))}</p>
        <p><a href="{e(audio["file"])}" download>Download the MP3</a></p>
      </div>
    </section>
{render_video(ep, k)}
    <div class="read article">
      <div class="callout"><div class="h">The short version</div><ul>{points}</ul></div>
    </div>

    <section class="read section" aria-label="Chapters">
      <span class="eyebrow">Chapters</span>
      <ol class="pod-ch" style="margin-top:14px">
{chapters}
      </ol>
    </section>

    <section class="read article" aria-label="Transcript">
      <span class="eyebrow">Full transcript</span>
{chr(10).join(transcript)}
    </section>
{faq}
    <section class="read section article" aria-label="Sources">
      <span class="eyebrow">Sources</span>
      <ol>{sources}</ol>
    </section>
  </article>

  <section class="wrap section" aria-label="Articles behind this episode">
    <div class="section-head"><div><span class="eyebrow">Read the detail</span><h2>The articles behind this episode</h2></div></div>
    <div class="grid-3">
{cards}
    </div>
  </section>
</main>
{SEEK}
''' + k.footer(root, f"{root}articles/index.html", (when or datetime.now()).year)


def episode_rows(episodes, prefix, k) -> str:
    rows = "\n".join(
        f'''      <li><a href="{prefix}{ep["slug"]}/index.html"><time>{clock(ep["audio"]["seconds"])}</time><span><b style="display:block;color:#fff;font-size:18px">{e(ep["title"])}</b>'''
        f'''<span style="display:block;margin-top:4px">{e(ep["description"])}</span><span class="dim" style="display:block;margin-top:6px;font-size:13px">Episode {ep["number"]}, {k.long_date(ep["_published"])}</span></span></a></li>'''
        for ep in episodes)
    return f'    <ol class="pod-ch">\n{rows}\n    </ol>'


def render_index(episodes, show, k, journal) -> str:
    url, root = f"{k.BASE_URL}/podcast/", "../"
    jsonld = {"@context": "https://schema.org", "@graph": [
        {"@type": "PodcastSeries", "@id": f"{url}#series", "name": show["title"], "url": url, "webFeed": f"{url}feed.xml",
         "description": f"{show['description']} {show['aiNotice']}", "image": f"{url}cover.jpg", "inLanguage": show["language"],
         "publisher": {"@type": "Organization", "@id": "https://dgtlgroup.io/#organization", "name": "DGTL Group", "url": "https://dgtlgroup.io/"}},
        {"@type": "ItemList", "@id": f"{url}#list", "numberOfItems": len(episodes), "itemListElement": [
            {"@type": "ListItem", "position": i, "name": ep["title"], "url": ep["_url"]} for i, ep in enumerate(episodes, 1)]}]}
    card = os.path.isfile(os.path.join(journal, "_shared", "og", "podcast.jpg"))
    share = f"{k.BASE_URL}/_shared/og/podcast.jpg" if card else f"{url}cover.jpg"
    return k.head(root, show["title"], show["description"][:155].rsplit(" ", 1)[0].rstrip(",.") + ".", url, "website", share, jsonld, share_card=card,
                  image_alt=f"{show['title']}. {show['tagline']}").replace("from article.json", "from episode.json", 1) \
        + k.nav(root, "../articles/index.html") + f'''{STYLE}
<main>
  <section class="masthead wrap">
    <img class="spark-bg" src="{root}_shared/logos/spark.svg" alt="" aria-hidden="true">
    <h1>The <span class="gold">Podcast</span></h1>
    <p class="sub">{e(show["description"])}</p>
  </section>

  <section class="read section" aria-label="Episodes">
{episode_rows(episodes, "", k)}
    <p class="dim" style="margin-top:22px;font-size:14px;line-height:1.6">{e(show["aiNotice"])} <a class="gold" href="feed.xml">RSS feed</a></p>
  </section>
</main>
''' + k.footer(root, "../articles/index.html", episodes[0]["_published"].year)


def x(text) -> str:
    """Text for XML: the five XML entities only."""
    return html.escape(str(text), quote=False)


def render_feed(episodes, show, k) -> str:
    url = f"{k.BASE_URL}/podcast/"
    feed = f"{url}feed.xml"
    guid = uuid.uuid5(FEED_NS, feed.split("://", 1)[1])
    owner = (f"\n    <itunes:owner><itunes:name>{x(show['author'])}</itunes:name><itunes:email>{x(show['ownerEmail'])}</itunes:email></itunes:owner>"
             if show.get("ownerEmail") else "")
    items = []
    for ep in episodes:
        a = ep["audio"]
        links = "".join(f'<li><a href="{e(s["_url"])}">{e(k.plain(s["title"]))}</a></li>' for s in ep["_articles"])
        notes = (f"<p>{e(ep['summary'])}</p><p>{e(notice(ep, show))}</p><p>Transcript and sources: "
                 f'<a href="{ep["_url"]}">{ep["_url"]}</a></p><ul>{links}</ul>').replace("]]>", "]]&gt;")
        items.append(f'''    <item>
      <title>{x(ep["title"])}</title>
      <link>{ep["_url"]}</link>
      <guid isPermaLink="false">{x(ep["guid"])}</guid>
      <pubDate>{format_datetime(ep["_published"])}</pubDate>
      <description>{x(ep["summary"])} {x(notice(ep, show))}</description>
      <content:encoded><![CDATA[{notes}]]></content:encoded>
      <enclosure url="{ep["_url"]}{a["file"]}" length="{a["bytes"]}" type="audio/mpeg"/>
      <itunes:duration>{int(round(a["seconds"]))}</itunes:duration>
      <itunes:episode>{ep["number"]}</itunes:episode>
      <itunes:episodeType>full</itunes:episodeType>
      <itunes:explicit>false</itunes:explicit>
      <podcast:transcript url="{ep["_url"]}media/transcript.vtt" type="text/vtt" language="en"/>
      <podcast:chapters url="{ep["_url"]}media/chapters.json" type="application/json+chapters"/>
    </item>''')
    return f'''<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:podcast="https://podcastindex.org/namespace/1.0">
  <channel>
    <title>{x(show["title"])}</title>
    <link>{url}</link>
    <atom:link href="{feed}" rel="self" type="application/rss+xml"/>
    <description>{x(show["description"])} {x(show["aiNotice"])}</description>
    <language>{x(show["language"])}</language>
    <copyright>{x(show["author"])}</copyright>
    <lastBuildDate>{format_datetime(episodes[0]["_published"])}</lastBuildDate>
    <itunes:author>{x(show["author"])}</itunes:author>{owner}
    <itunes:image href="{url}cover.jpg"/>
    <itunes:category text="{x(show["category"])}"><itunes:category text="{x(show["subcategory"])}"/></itunes:category>
    <itunes:explicit>false</itunes:explicit>
    <itunes:type>episodic</itunes:type>
    <podcast:guid>{guid}</podcast:guid>
    <podcast:locked>no</podcast:locked>
{chr(10).join(items)}
  </channel>
</rss>
'''


def listen_link(article, episodes) -> str:
    """The line on an article that points to the newest episode built from it."""
    ep = next((ep for ep in episodes if article["slug"] in ep["basedOn"]), None)
    if not ep:
        return ""
    return (f'      <p style="border:1px solid var(--border);border-radius:var(--r-card);padding:16px 20px;font-size:16px">'
            f'<b>Listen:</b> <a href="../../podcast/{ep["slug"]}/index.html">{e(ep["title"])}</a> ({clock(ep["audio"]["seconds"])}, AI voices)</p>\n')


def home_block(episodes, k) -> str:
    if not episodes:
        return ""
    return f'''
  <section class="wrap section" id="podcast" aria-label="Podcast">
    {STYLE}
    <div class="section-head"><div><h2>The Podcast</h2><p>Creator stories, campaigns and the business behind them, with a transcript and sources. <a class="gold" href="podcast/index.html">All episodes →</a></p></div></div>
{episode_rows(episodes[:3], "podcast/", k)}
  </section>'''


def render(journal, episodes, show, k):
    """{path relative to journal/: text} and the sitemap rows. Both empty until an episode is published."""
    if not episodes:
        return {}, []
    if not os.path.isfile(os.path.join(journal, "podcast", "cover.jpg")):
        raise EpisodeError("podcast/cover.jpg is missing: run tools/podcast.py cover")
    out = {f"podcast/{ep['slug']}/index.html": render_episode(ep, show, k) for ep in episodes}
    out["podcast/index.html"] = render_index(episodes, show, k, journal)
    out["podcast/feed.xml"] = render_feed(episodes, show, k)
    pages = [(ep["_url"], ep["_published"].date().isoformat()) for ep in episodes]
    pages.append((f"{k.BASE_URL}/podcast/", episodes[0]["_published"].date().isoformat()))
    return out, pages


def on_disk(journal):
    """Every generated podcast file now on disk, for the stale check."""
    files = [p for pat in ("podcast/*/index.html", "podcast/index.html", "podcast/feed.xml") for p in glob.glob(os.path.join(journal, pat))]
    return [os.path.relpath(p, journal).replace(os.sep, "/") for p in files]
