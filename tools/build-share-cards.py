#!/usr/bin/env python3
"""Build the share card (og:image) of every Journal page.

    python3 tools/build-share-cards.py            # render the cards and stamp the pages
    python3 tools/build-share-cards.py --check    # verify, change nothing (stdlib only)
    python3 tools/build-share-cards.py --swatches # also render one card in every colour option

One manifest, social/share-cards/cards.json, names every Journal page, the words
on its card and its colour option. The build

  1. writes social/share-cards/index.html (the artboards; open it for a gallery),
  2. renders it with social/render.py and saves each card as a 1200x627 JPEG at
     the card's `file`,
  3. stamps og:image, twitter:image and their size and alt tags into the
     hand-built pages (generated pages get theirs from their own builder), and
  4. records what it rendered in social/share-cards/cards.lock.json.

--check fails when a Journal page has no card, a card's words or colour changed
without a render, a JPEG is missing or was edited, or a page's tags are stale.
The render needs Python Playwright and Pillow; the check needs neither.
"""
import contextlib
import hashlib
import html
import importlib.util
import io
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HOME = ROOT / "social" / "share-cards"
MANIFEST = HOME / "cards.json"
LOCK = HOME / "cards.lock.json"
INDEX = HOME / "index.html"
CSS = HOME / "cards.css"
JOURNAL = ROOT / "journal"
BASE_URL = "https://dgtlinfluence.com"
WIDTH, HEIGHT = 1200, 627
THEMES = ("noir", "gold", "graphite", "mono")
KIT = "../../engine/dgtl-brand-kit/assets"
TEMPLATE_VERSION = 1          # bump when the artboard markup below changes

# Pages a builder writes: it emits the tags itself, so this tool only checks them.
GENERATED_MARK = "<!-- GENERATED"
SKIP = re.compile(r"(^|/)(_templates|_shared)/|\.standalone\.html$|^google[0-9a-f]+\.html$")


class CardError(Exception):
    pass


e = lambda s: html.escape(str(s), quote=True)


# ------------------------------------------------------------------ manifest

def is_draft(page: str) -> bool:
    """A draft article has no page yet, so its card waits in cards.json until the article is published."""
    article = (ROOT / page).parent / "article.json"
    return article.is_file() and json.loads(article.read_text(encoding="utf-8")).get("status") == "draft"


def load():
    data = json.loads(MANIFEST.read_text(encoding="utf-8"))
    defaults = data.get("defaults") or {}
    cards, seen_pages, seen_files, seen_ids = [], set(), set(), set()
    for c in data["cards"]:
        page = c.get("page") or ""
        for field in ("page", "file", "kind", "kicker", "title", "lede"):
            if not c.get(field):
                raise CardError(f"{page or '?'}: card needs `{field}`")
        if is_draft(page):
            continue
        if not page.startswith("journal/") or not (ROOT / page).is_file():
            raise CardError(f"{page}: no such Journal page")
        if not c["file"].startswith("journal/") or not c["file"].endswith(".jpg"):
            raise CardError(f"{page}: `file` must be a .jpg under journal/")
        theme = c.get("theme") or defaults.get(c["kind"]) or "noir"
        if theme not in THEMES:
            raise CardError(f"{page}: theme `{theme}` is not one of {', '.join(THEMES)}")
        if not isinstance(c["title"], list) or not 1 <= len(c["title"]) <= 3:
            raise CardError(f"{page}: `title` is a list of one to three lines")
        if sum(line.count("*") for line in c["title"]) not in (0, 2):
            raise CardError(f"{page}: mark one key phrase in the title with *asterisks* (the one gold moment)")
        cid = re.sub(r"(/index)?\.html$", "", page[len("journal/"):]).replace("/", "--") or "home"
        cid = "home" if cid == "index" else cid
        for value, seen, what in ((page, seen_pages, "page"), (c["file"], seen_files, "file"), (cid, seen_ids, "id")):
            if value in seen:
                raise CardError(f"{page}: duplicate {what} {value}")
            seen.add(value)
        cards.append({**c, "theme": theme, "id": cid})
    return cards


def title_plain(card) -> str:
    return " ".join(line.replace("*", "") for line in card["title"])


def alt_text(card) -> str:
    lede = card["lede"].rstrip()
    return f"{title_plain(card)} {lede}{'' if lede.endswith(('.', '?')) else '.'} DGTL Influence Journal."


def image_url(card) -> str:
    return f"{BASE_URL}/{card['file'][len('journal/'):]}"


def spec_hash(card, css: str) -> str:
    spec = {k: card[k] for k in ("kicker", "title", "lede", "theme")}
    blob = json.dumps(spec, sort_keys=True, ensure_ascii=False) + css + str(TEMPLATE_VERSION)
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()[:16]


def file_hash(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:16]


# ------------------------------------------------------------------ artboards

def title_html(card) -> str:
    lines = []
    for line in card["title"]:
        parts = line.split("*")
        if len(parts) == 3:
            # a title that is nothing but its key phrase stays the accent in every option
            whole = " all" if len(card["title"]) == 1 and not (parts[0] + parts[2]).strip() else ""
            line_html = f'{e(parts[0])}<span class="ac{whole}">{e(parts[1])}</span>{e(parts[2])}'
        else:
            line_html = e(line)
        lines.append(f'<span class="ln">{line_html}</span>')
    return "".join(lines)


def artboard(card, theme=None, aid=None) -> str:
    theme = theme or card["theme"]
    aid = aid or card["id"]
    return f'''<figure><figcaption>{e(aid)} · <b>{theme}</b></figcaption>
<section class="ab linkedin t-{theme}" data-id="{e(aid)}">
  <img class="wm" src="{KIT}/logos/spark.svg" alt="">
  <div class="hero">
    <h2 class="display">{title_html(card)}</h2>
    <p class="lede">{e(card["lede"])}</p>
  </div>
  <div class="foot"><img class="mark" src="{KIT}/logos/logo-white-gold.svg" alt="DGTL"><span class="kicker">{e(card["kicker"])}</span></div>
</section></figure>'''


# Shrinks each headline until its longest line and the whole block fit the card. It starts
# from the stylesheet's size, so a card it could not fit spills and the renderer warns.
FIT_JS = """
function fit(){
  for (const ab of document.querySelectorAll('section.ab')) {
    const hero = ab.querySelector('.hero'), d = ab.querySelector('.display'), foot = ab.querySelector('.foot');
    const cs = getComputedStyle(ab);
    const room = ab.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - foot.offsetHeight - 24;
    let size = 150;
    for (; size >= MIN; size -= 2) {
      d.style.fontSize = size + 'px';
      const wide = Math.max(...[...d.querySelectorAll('.ln')].map(l => l.scrollWidth));
      if (wide <= hero.clientWidth && hero.offsetHeight <= room) break;
    }
    if (size < MIN) d.style.fontSize = '';      // could not fit: spill, so the render fails
    ab.dataset.fit = size >= MIN ? size : 'failed';
  }
}
document.fonts.ready.then(fit);
"""
MIN_SIZE = 64      # a headline that needs less than this is too long: cut words instead


def page_html(boards, title) -> str:
    return f'''<!DOCTYPE html>
<!-- GENERATED by tools/build-share-cards.py from cards.json. Do not edit by hand. -->
<html lang="en">
<head>
<meta charset="utf-8">
<title>{e(title)}</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="{KIT}/dgtl-tokens.css">
<link rel="stylesheet" href="{KIT}/dgtl-social.css">
<link rel="stylesheet" href="../social.css">
<link rel="stylesheet" href="cards.css">
</head>
<body class="gallery">
{chr(10).join(boards)}
<script>
const MIN = {MIN_SIZE};{FIT_JS}</script>
</body>
</html>
'''


def index_html(cards) -> str:
    return page_html([artboard(c) for c in cards], f"Journal share cards ({len(cards)})")


# ------------------------------------------------------------------ page tags

TAG_LINES = re.compile(
    r'^[ \t]*<meta (?:property="og:image(?::(?:width|height|alt|type))?"|name="twitter:image(?::alt)?")[^>]*>[ \t]*\n',
    re.M)


def tags(card) -> str:
    url, alt = e(image_url(card)), e(alt_text(card))
    return (f'<meta property="og:image" content="{url}">\n'
            f'<meta property="og:image:width" content="{WIDTH}">\n'
            f'<meta property="og:image:height" content="{HEIGHT}">\n'
            f'<meta property="og:image:alt" content="{alt}">\n'
            f'<meta name="twitter:image" content="{url}">\n'
            f'<meta name="twitter:image:alt" content="{alt}">\n')


def is_generated(text: str) -> bool:
    return GENERATED_MARK in text[:400]


def stamped(text: str, card) -> str:
    """The page with its share-image tags replaced by this card's, in the place the first one sat."""
    first = TAG_LINES.search(text)
    if first:
        at = first.start()
        text = TAG_LINES.sub("", text)
    else:
        anchor = re.search(r'^[ \t]*<meta property="og:url"[^>]*>[ \t]*\n', text, re.M)
        if not anchor:
            raise CardError(f"{card['page']}: no og:image or og:url tag to place the share card beside")
        at = anchor.end()
    text = text[:at] + tags(card) + text[at:]
    if 'name="twitter:card"' not in text:
        text = text.replace('<meta name="twitter:image"', '<meta name="twitter:card" content="summary_large_image">\n<meta name="twitter:image"', 1)
    return text


def page_problems(card) -> list:
    text = (ROOT / card["page"]).read_text(encoding="utf-8")
    out = []
    wanted = tags(card).splitlines()
    if is_generated(text):
        wanted = [l for l in wanted if ":alt" not in l]     # its builder words the alt text
    for line in wanted:
        if line not in text:
            out.append(f"{card['page']}: missing or stale tag {line[:60]}…")
            break
    if len(re.findall(r'property="og:image"', text)) != 1:
        out.append(f"{card['page']}: needs exactly one og:image tag")
    if 'name="twitter:card" content="summary_large_image"' not in text:
        out.append(f"{card['page']}: twitter:card is not summary_large_image")
    return out


def journal_pages() -> list:
    pages = []
    for p in sorted(JOURNAL.rglob("*.html")):
        rel = p.relative_to(JOURNAL).as_posix()
        if SKIP.search(rel):
            continue
        pages.append(f"journal/{rel}")
    return pages


# ------------------------------------------------------------------ check

def check(cards) -> list:
    problems = []
    css = CSS.read_text(encoding="utf-8")
    lock = json.loads(LOCK.read_text(encoding="utf-8")) if LOCK.exists() else {}
    by_page = {c["page"] for c in cards}
    for page in journal_pages():
        if page not in by_page:
            problems.append(f"{page}: no share card in social/share-cards/cards.json")
    if not INDEX.exists() or INDEX.read_text(encoding="utf-8") != index_html(cards):
        problems.append("social/share-cards/index.html is stale")
    for c in cards:
        entry = lock.get(c["file"])
        path = ROOT / c["file"]
        if not path.is_file():
            problems.append(f"{c['file']}: not rendered")
        elif not entry or entry["spec"] != spec_hash(c, css):
            problems.append(f"{c['file']}: card words, colour or stylesheet changed since the last render")
        elif entry["sha"] != file_hash(path):
            problems.append(f"{c['file']}: differs from the rendered card")
        problems += page_problems(c)
    for stale in sorted(set(lock) - {c["file"] for c in cards}):
        problems.append(f"{stale}: in cards.lock.json but no longer in cards.json")
    return problems


# ------------------------------------------------------------------ build

def render_batch(folder: Path):
    spec = importlib.util.spec_from_file_location("social_render", ROOT / "social" / "render.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    log = io.StringIO()
    with contextlib.redirect_stdout(log):
        files = mod.render(folder)
    if "WARN" in log.getvalue():
        raise CardError("a card does not fit its artboard (cut words from its title or lede):\n" + log.getvalue().strip())
    mod.contact_sheet(files, folder / "dist" / "contact-sheet.png", cols=4)
    return {f.stem: f for f in files}


def build(cards, swatches: bool):
    from PIL import Image

    css = CSS.read_text(encoding="utf-8")
    INDEX.write_text(index_html(cards), encoding="utf-8")
    pngs = render_batch(HOME)

    before = json.loads(LOCK.read_text(encoding="utf-8")) if LOCK.exists() else {}
    lock = {}
    for c in cards:
        # An unchanged card keeps its file: a new browser version renders it a few bytes differently,
        # which would put every card on the site into the diff of whoever added one.
        entry, path = before.get(c["file"]), ROOT / c["file"]
        if entry and path.is_file() and entry == {"spec": spec_hash(c, css), "sha": file_hash(path)}:
            lock[c["file"]] = entry
            continue
        png = pngs[c["id"]]
        with Image.open(png) as im:
            if im.size != (WIDTH, HEIGHT):
                raise CardError(f"{c['id']}: rendered {im.size}, expected {(WIDTH, HEIGHT)}")
            out = ROOT / c["file"]
            out.parent.mkdir(parents=True, exist_ok=True)
            im.convert("RGB").save(out, "JPEG", quality=90, optimize=True)
        lock[c["file"]] = {"spec": spec_hash(c, css), "sha": file_hash(ROOT / c["file"])}
    LOCK.write_text(json.dumps(lock, indent=1, sort_keys=True) + "\n", encoding="utf-8")

    stamped_pages = 0
    for c in cards:
        path = ROOT / c["page"]
        text = path.read_text(encoding="utf-8")
        if is_generated(text):
            continue                          # its own builder writes the tags
        new = stamped(text, c)
        if new != text:
            path.write_text(new, encoding="utf-8")
            stamped_pages += 1

    if swatches:
        folder = HOME / "swatches"
        folder.mkdir(exist_ok=True)
        # a two-tone title, so the options that differ only in the key phrase can be told apart
        sample = next((c for c in cards if c["kind"] == "profile" and not c["title"][0].startswith("*")), cards[0])
        boards = [artboard(sample, t, f"{i + 1}-{t}") for i, t in enumerate(THEMES)]
        (folder / "index.html").write_text(
            page_html(boards, "Journal share cards: colour options")
            .replace('href="cards.css"', 'href="../cards.css"')
            .replace('href="../social.css"', 'href="../../social.css"')
            .replace(KIT, "../" + KIT), encoding="utf-8")
        render_batch(folder)
    return len(cards), stamped_pages


def main():
    args = sys.argv[1:]
    if any(a not in ("--check", "--swatches") for a in args):
        sys.exit(__doc__)
    try:
        cards = load()
        if "--check" in args:
            problems = check(cards)
            for line in problems:
                print("FAIL", line)
            print(json.dumps({"cards": len(cards), "problems": len(problems)}))
            sys.exit(1 if problems else 0)
        n, stamped_pages = build(cards, "--swatches" in args)
        print(json.dumps({"cards": n, "pagesStamped": stamped_pages, "dist": str((HOME / "dist").relative_to(ROOT))}))
    except CardError as err:
        sys.exit(f"build-share-cards: {err}")


if __name__ == "__main__":
    main()
