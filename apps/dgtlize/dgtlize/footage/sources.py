"""Three open libraries, in one shape.

    shelves(source)                       places to start
    search(source, shelf, q, after, pd)   {"items": [...], "total": n | None, "after": token | None}
    item(source, id)                      one film: its reels, what it may be used for, who to credit

Each answers without a key or an account. What comes back is only ever a public-domain or a Creative
Commons work that may be used commercially and changed (public domain, CC0, BY, BY-SA); anything
marked non-commercial, no-derivatives or not marked at all is left out. The labels are the library's
own: nobody has checked each one, and the window says so.

A film is one or more reels. A reel carries the address its frames are cut from and a lighter one for
finding a moment, and neither is ever sent to the page: it asks by source, id and reel number.
"""

from __future__ import annotations

import html
import json
import os
import re
import threading
import urllib.parse
from pathlib import Path

from . import FootageError, net

PAGE = 24
NAMES = {"archive": "Internet Archive", "nasa": "NASA", "commons": "Wikimedia Commons"}
ABOUT = {"archive": "Old films, newsreels, ads and home movies", "nasa": "Earth, space and the people who go there", "commons": "Clips people have shared: cities, nature, time-lapse"}
SHELVES = json.loads((Path(__file__).parent / "shelves.json").read_text(encoding="utf-8"))
COLLECTIONS = [s["in"] for s in SHELVES["archive"] if "in" in s]

PD = {"key": "pd", "name": "Public domain", "credit": False, "share": False, "url": ""}
FREE_NASA = {"key": "nasa", "name": "NASA media, free to use", "credit": True, "share": False, "url": "https://www.nasa.gov/nasa-brand-center/images-and-media/"}


def licence(text: str, url: str = "") -> dict | None:
    """What a licence's address or short name allows, or None if it isn't free for this."""
    t = f"{url or ''} {text or ''}".lower()
    if "publicdomain/zero" in t or re.search(r"\bcc0\b", t):
        return {**PD, "key": "cc0", "name": "Public domain (CC0)", "url": url or ""}
    if re.search(r"licenses/publicdomain|publicdomain/mark|\bpublic domain\b|\bpd-", t):
        return {**PD, "url": url or ""}
    m = re.search(r"licenses/(by(?:-[a-z]+)*)/(\d\.\d)", t) or re.search(r"\bcc[ -](by(?:-[a-z]+)*)[ -](\d\.\d)", t)
    if not m or m.group(1) not in ("by", "by-sa"):
        return None
    share = m.group(1) == "by-sa"
    return {"key": m.group(1), "name": f"CC {m.group(1).upper()} {m.group(2)}", "credit": True, "share": share, "url": url or f"https://creativecommons.org/licenses/{m.group(1)}/{m.group(2)}/"}


def credit(source: str, title: str, by: str, lic: dict, page: str) -> str:
    who = f" by {by}" if by and by.lower() not in title.lower() else ""
    return f"“{title}”{who}, {NAMES.get(source, source)}. {lic['name']}. {page}"


def plain(text) -> str:
    """Words out of a field that may be a list or carry markup."""
    if isinstance(text, list):
        text = ", ".join(str(x) for x in text)
    text = re.sub(r"<[^>]+>", " ", html.unescape(str(text or "")))
    return re.sub(r"\s+", " ", html.unescape(text)).strip()


def short(text: str, most: int) -> str:
    text = plain(text)
    return text if len(text) <= most else text[:most].rsplit(" ", 1)[0].rstrip(" ,.;:") + "…"


def seconds(v) -> float | None:
    """5504.57, "1:31:44", "20:33" and "95 min" as seconds."""
    t = plain(v).lower()
    if not t:
        return None
    if re.fullmatch(r"\d+(\.\d+)?", t):
        return float(t)
    if re.fullmatch(r"\d+(:\d{1,2}(\.\d+)?){1,2}", t):
        out = 0.0
        for x in t.split(":"):
            out = out * 60 + float(x)
        return out
    m = re.match(r"(\d+)\s*(min|minutes)", t)
    return float(m.group(1)) * 60 if m else None


def year(v) -> str:
    """The year in "1940", "1953-06-01" or "Taken on 30 September 2023"."""
    m = re.search(r"(?<!\d)(?:18|19|20)\d\d(?!\d)", plain(v))
    return m.group(0) if m else ""


def number(v) -> float:
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0


# -- pictures the window may ask for --------------------------------------------------------------
# A result's picture has an address of its own at NASA and Wikimedia. They are remembered here as
# results go by, so the page only ever says whose picture it wants.

_pictures: dict[tuple[str, str], str] = {}
_lock = threading.Lock()


def _remember(source: str, iid: str, url: str) -> None:
    with _lock:
        if len(_pictures) > 4000:
            _pictures.clear()
        if url:
            _pictures[(source, iid)] = net.secure(url)


def picture(source: str, iid: str) -> str | None:
    if source == "youtube" and re.fullmatch(r"[A-Za-z0-9_-]{11}", iid):
        return f"https://i.ytimg.com/vi/{iid}/mqdefault.jpg"
    if source == "archive":
        return f"{BASE['archive']}/services/img/{_archive_id(iid)}"
    with _lock:
        got = _pictures.get((source, iid))
    if not got:
        item(source, iid)
        with _lock:
            got = _pictures.get((source, iid))
    return got


def _row(source: str, iid: str, title: str, by: str, when: str, secs: float | None, lic: dict) -> dict:
    return {"source": source, "id": iid, "title": short(title, 120) or iid, "by": short(by, 80), "year": when, "seconds": secs, "licence": lic}


BASE = {"archive": "https://archive.org", "nasa": "https://images-api.nasa.gov", "commons": "https://commons.wikimedia.org"}
if os.environ.get("DGTLIZE_FOOTAGE_TEST"):
    BASE = {k: os.environ["DGTLIZE_FOOTAGE_TEST"] for k in BASE}


# -- the Internet Archive ----------------------------------------------------------------------------

FREE = r"licenseurl:(*publicdomain* OR *\/by\/* OR *\/by-sa\/*)"
FREE_PD = "licenseurl:*publicdomain*"
KEEP_OUT = "NOT subject:(nudist OR nudity OR sexploitation OR erotic OR sex) AND NOT title:(sex OR nudist OR naked OR nude)"
STREAMS = {".mp4": 0, ".m4v": 0, ".mov": 1, ".mkv": 1, ".webm": 1, ".ogv": 3, ".avi": 3, ".mpeg": 4, ".mpg": 4}


def _archive_id(iid: str) -> str:
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,120}", str(iid)):
        raise FootageError("That isn't an Internet Archive film.")
    return iid


def _asked(q: str) -> str:
    """Somebody's words, with nothing in them the Archive would read as a command."""
    return " ".join(w if w not in ("AND", "OR", "NOT", "TO") else w.lower() for w in re.findall(r"[\w']+", q))[:120]


def _archive(shelf: dict | None, q: str, after: str, pd: bool) -> dict:
    page = int(after) if after.isdigit() else 1
    if shelf and "ids" in shelf and not q:
        want, where = shelf["ids"], f"identifier:({' OR '.join(shelf['ids'])})"
    else:
        want = None
        where = f"collection:{shelf['in']}" if shelf and "in" in shelf else f"collection:({' OR '.join(COLLECTIONS)})"
    words = _asked(q)
    ask = f"mediatype:movies AND {where} AND {FREE_PD if pd else FREE} AND {KEEP_OUT}" + (f" AND ({words})" if words else "")
    args = [("q", ask), *(("fl[]", f) for f in ("identifier", "title", "creator", "year", "date", "licenseurl", "runtime")), ("sort[]", "downloads desc"),
            ("rows", str(PAGE)), ("page", str(page)), ("output", "json")]
    got = net.ask(f"{BASE['archive']}/advancedsearch.php?{urllib.parse.urlencode(args)}", keep=86400)
    r = got.get("response")
    if not isinstance(r, dict):
        raise FootageError("The Internet Archive couldn't run that search. Try fewer words.")
    rows = []
    for d in r.get("docs", []):
        lic = licence("", plain(d.get("licenseurl")))
        if lic:
            rows.append(_row("archive", d["identifier"], d.get("title"), d.get("creator"), year(d.get("year")) or year(d.get("date")), seconds(d.get("runtime")), lic))
    if want:
        rows.sort(key=lambda x: want.index(x["id"]) if x["id"] in want else 99)
    total = int(r.get("numFound") or 0)
    return {"items": rows, "total": total, "after": str(page + 1) if page * PAGE < total else None}


def _reels(iid: str, files: list[dict]) -> list[dict]:
    """The films in an item. One film is there several times over, as the original and as copies made from
    it, so files are grouped by the original they came from; two originals of one film join up by length."""
    groups: dict[str, dict] = {}
    for f in files:
        ext = Path(f["name"]).suffix.lower()
        root = f["name"] if f.get("source") == "original" or not isinstance(f.get("original"), str) else f["original"]
        if ext in STREAMS and not f["name"].endswith(".ia.mp4.part"):
            groups.setdefault(root, {"files": [], "pictures": {}})["files"].append(f)
    for f in files:
        m = re.search(r"\.thumbs/(.+)_(\d{6})\.jpg$", f["name"])
        if m:
            g = groups.get(str(f.get("original"))) or next((g for g in groups.values() if any(Path(x["name"]).stem == m.group(1) for x in g["files"])), None)
            if g is not None:
                g["pictures"][int(m.group(2))] = f["name"]
    joined: list[dict] = []
    for g in groups.values():
        g["seconds"] = max((number(f.get("length")) if re.fullmatch(r"[\d.]+", str(f.get("length") or "")) else seconds(f.get("length")) or 0.0) for f in g["files"])
        twin = next((x for x in joined if g["seconds"] and abs(x["seconds"] - g["seconds"]) < 4), None)
        if twin:
            twin["files"] += g["files"]
            twin["pictures"] = twin["pictures"] or g["pictures"]
        else:
            joined.append(g)
    out = []
    for g in joined:
        if g["seconds"] < 1:
            continue
        size = lambda f: number(f.get("width")) * number(f.get("height"))  # noqa: E731
        easy = [f for f in g["files"] if STREAMS[Path(f["name"]).suffix.lower()] < 3] or g["files"]      # kept in a form that can be read from the middle
        best = max(easy, key=lambda f: (size(f), -STREAMS[Path(f["name"]).suffix.lower()], number(f.get("size"))))
        light = min((f for f in easy if number(f.get("size"))), key=lambda f: number(f.get("size")), default=best)
        url = lambda f: f"{BASE['archive']}/download/{iid}/{urllib.parse.quote(f['name'])}"  # noqa: E731
        shape = next((number(f["width"]) / number(f["height"]) for f in [best, *g["files"]] if size(f)), 0.0)
        out.append({"name": short(Path(best["name"]).stem.replace("_", " "), 60), "seconds": round(g["seconds"], 2), "width": int(number(best.get("width"))), "height": int(number(best.get("height"))),
                    "shape": round(shape, 4), "url": url(best), "light": url(light),
                    "pictures": {t: f"{BASE['archive']}/download/{iid}/{urllib.parse.quote(n)}" for t, n in sorted(g["pictures"].items())}})
    return out


def _archive_item(iid: str) -> dict:
    d = net.ask(f"{BASE['archive']}/metadata/{_archive_id(iid)}", keep=86400)
    m = d.get("metadata")
    if d.get("is_dark") or not isinstance(m, dict) or not d.get("files"):
        raise FootageError("The Internet Archive has taken that film down.")
    lic = licence("", plain(m.get("licenseurl")))
    if not lic:
        raise FootageError("That film isn't marked as free to use, so DGTLize leaves it alone.")
    reels = _reels(iid, d["files"])
    if not reels:
        raise FootageError("The Internet Archive has no copy of that film DGTLize can play.")
    about = short(m.get("description"), 400)
    return {**_row("archive", iid, m.get("title"), m.get("creator"), year(m.get("year")) or year(m.get("date")), max(r["seconds"] for r in reels), lic), "about": about,
            "page": f"https://archive.org/details/{iid}", "reels": reels}


# -- NASA ----------------------------------------------------------------------------------------------

def _nasa_row(it: dict) -> dict | None:
    d = (it.get("data") or [{}])[0]
    iid = d.get("nasa_id")
    if not iid or d.get("media_type") != "video":
        return None
    links = [x.get("href", "") for x in it.get("links") or [] if str(x.get("href", "")).lower().endswith((".jpg", ".png"))]
    _remember("nasa", iid, next((x for want in ("~small", "~medium", "~thumb", "") for x in links if want in x), ""))
    row = _row("nasa", iid, d.get("title"), d.get("secondary_creator") or d.get("photographer") or "", year(d.get("date_created")), None, FREE_NASA)
    row["about"] = short(d.get("description"), 400)
    return row


def _nasa(shelf: dict | None, q: str, after: str, pd: bool) -> dict:
    page = int(after) if after.isdigit() else 1
    words = " ".join(re.findall(r"[\w'-]+", q))[:120] or (shelf or SHELVES["nasa"][0])["ask"]
    got = net.ask(f"{BASE['nasa']}/search?{urllib.parse.urlencode({'q': words, 'media_type': 'video', 'page_size': PAGE, 'page': page})}", keep=86400)
    c = got.get("collection") or {}
    rows = [r for r in map(_nasa_row, c.get("items") or []) if r]
    total = int((c.get("metadata") or {}).get("total_hits") or 0)
    return {"items": rows, "total": total, "after": str(page + 1) if page * PAGE < total else None}


def _nasa_item(iid: str) -> dict:
    if not re.fullmatch(r"[^\x00-\x1f/?#]{1,200}", str(iid)):
        raise FootageError("That isn't a NASA video.")
    found = net.ask(f"{BASE['nasa']}/search?{urllib.parse.urlencode({'nasa_id': iid})}", keep=86400)
    row = next((r for r in map(_nasa_row, (found.get("collection") or {}).get("items") or []) if r), None)
    if not row:
        raise FootageError("NASA no longer has that video.")
    got = net.ask(f"{BASE['nasa']}/asset/{urllib.parse.quote(iid)}", keep=86400)
    files = [net.secure(x.get("href", "")) for x in (got.get("collection") or {}).get("items") or []]
    films = [urllib.parse.quote(urllib.parse.unquote(f), safe=":/~") for f in files if f.lower().endswith((".mp4", ".mov"))]
    pick = lambda order: next((f for w in order for f in films if f.lower().endswith(f"~{w}.mp4")), None)  # noqa: E731
    best = pick(("orig", "large", "medium", "small", "mobile")) or (films[0] if films else None)
    if not best:
        raise FootageError("NASA has no copy of that video DGTLize can play.")
    return {**row, "page": f"https://images.nasa.gov/details/{urllib.parse.quote(iid)}",
            "reels": [{"name": row["title"], "seconds": None, "width": 0, "height": 0, "shape": 0.0, "url": best, "light": pick(("mobile", "small", "preview", "medium")) or best, "pictures": {}}]}


# -- Wikimedia Commons -------------------------------------------------------------------------------------

_VI = {"prop": "videoinfo", "viprop": "url|size|mime|extmetadata|derivatives", "viurlwidth": "330"}


def _commons_ask(args: dict, keep: float) -> dict:
    got = net.ask(f"{BASE['commons']}/w/api.php?{urllib.parse.urlencode({'action': 'query', 'format': 'json', 'formatversion': '2', **args})}", keep=keep)
    if "error" in got:
        if "busy" in str(got["error"].get("code")):
            raise FootageError("Wikimedia's search is busy right now. Its shelves still work, or try again in a minute.")
        raise FootageError("Wikimedia Commons couldn't run that search. Try fewer words.")
    return got


def _commons_row(p: dict) -> dict | None:
    v = (p.get("videoinfo") or [None])[0]
    if not v or not str(v.get("mime", "")).startswith("video/"):
        return None
    e = {k: plain((x or {}).get("value")) for k, x in (v.get("extmetadata") or {}).items()}
    lic = None if e.get("NonFree") else licence(e.get("LicenseShortName", ""), e.get("LicenseUrl", ""))
    if not lic:
        return None
    iid = p["title"].removeprefix("File:")
    _remember("commons", iid, v.get("thumburl") or "")
    row = _row("commons", iid, e.get("ObjectName") or Path(iid).stem, e.get("Artist", ""), year(e.get("DateTimeOriginal")), number(v.get("duration")) or None, lic)
    row["about"] = short(e.get("ImageDescription"), 400)
    if e.get("Restrictions"):
        row["careful"] = "It may show a logo, a trademark or a person who has rights of their own."
    return row


def _commons(shelf: dict | None, q: str, after: str, pd: bool) -> dict:
    words = " ".join(re.findall(r"[\w'-]+", q))[:120]
    if words:
        args = {"generator": "search", "gsrnamespace": "6", "gsrsearch": f"filetype:video {words}", "gsrlimit": str(PAGE), **({"gsroffset": after} if after.isdigit() else {})}
    else:
        args = {"generator": "categorymembers", "gcmtitle": f"Category:{(shelf or SHELVES['commons'][0])['in']}", "gcmtype": "file", "gcmlimit": str(PAGE),
                **({"gcmcontinue": after} if after else {})}
    got = _commons_ask({**args, **_VI}, 7 * 86400 if not words else 86400)
    pages = sorted((got.get("query") or {}).get("pages") or [], key=lambda p: p.get("index", 0))
    rows = [r for r in map(_commons_row, pages) if r and (not pd or r["licence"]["key"] in ("pd", "cc0"))]
    more = got.get("continue") or {}
    return {"items": rows, "total": None, "after": str(more.get("gsroffset") or more.get("gcmcontinue") or "") or None}


def _commons_item(iid: str) -> dict:
    if not re.fullmatch(r"[^\x00-\x1f|#<>\[\]{}]{1,240}", str(iid)):
        raise FootageError("That isn't a Wikimedia video.")
    got = _commons_ask({"titles": f"File:{iid}", **_VI}, 86400)
    p = ((got.get("query") or {}).get("pages") or [{}])[0]
    row = _commons_row(p)
    if not row:
        raise FootageError("Wikimedia Commons no longer has that video as free to use.")
    v = p["videoinfo"][0]
    copies = [c for c in v.get("derivatives") or [] if c.get("src") and c.get("width")]
    whole = {"src": v["url"], "width": v.get("width", 0), "height": v.get("height", 0)}
    area = lambda f: f["width"] * f["height"]  # noqa: E731
    # Wikimedia holds back anyone who reads originals; its own copies are there to be watched, and go up to 1080p and over
    easy = [c for c in copies if area(c) <= 2560 * 1440 and "vp9" in c["src"]] or copies
    best = max(easy, key=area, default=whole)
    if area(best) < min(area(whole), 1280 * 720):
        best = whole
    light = min(easy, key=area, default=whole)
    return {**row, "page": f"https://commons.wikimedia.org/wiki/File:{urllib.parse.quote(iid.replace(' ', '_'))}",
            "reels": [{"name": row["title"], "seconds": row["seconds"], "width": int(best["width"]), "height": int(best["height"]), "shape": round(best["width"] / max(1, best["height"]), 4),
                       "url": net.secure(best["src"]), "light": net.secure(light["src"]), "pictures": {}}]}


# -- one door ----------------------------------------------------------------------------------------------------

_SEARCH = {"archive": _archive, "nasa": _nasa, "commons": _commons}
_ITEM = {"archive": _archive_item, "nasa": _nasa_item, "commons": _commons_item}


def catalogue() -> list[dict]:
    return [{"id": k, "name": NAMES[k], "about": ABOUT[k], "shelves": [{"id": s["id"], "name": s["name"]} for s in SHELVES[k]]} for k in NAMES]


def _known(source: str) -> str:
    if source not in NAMES:
        raise FootageError("There is no such library.")
    return source


def search(source: str, shelf: str = "", q: str = "", after: str = "", pd: bool = False) -> dict:
    s = next((x for x in SHELVES[_known(source)] if x["id"] == shelf), None)
    if shelf and not s:
        raise FootageError("There is no such shelf.")
    return _SEARCH[source](s, q.strip(), after, pd)


def item(source: str, iid: str) -> dict:
    got = _ITEM[_known(source)](iid)
    got["credit"] = credit(source, got["title"], got["by"], got["licence"], got["page"])
    return got


def public(film: dict) -> dict:
    """A film as the page sees it: no addresses, and where its pictures are in time."""
    return {**film, "reels": [{**{k: r[k] for k in ("name", "seconds", "width", "height")}, "pictures": list(r["pictures"])} for r in film["reels"]]}
