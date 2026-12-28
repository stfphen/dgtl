"""ClipVault as DGTLize's file library. Its library is read-only to DGTLize, always.

ClipVault (a separate local app) indexes footage where it lies, on the Mac and on external
drives, and tags it: time of day, setting, shot scale, subject, style, lighting and
technical flags, from its local CLIP model, plus the owner's ratings, favourites and an AI
summary. DGTLize browses that library, imports clips from it by their original paths
(nothing is copied), and hands the tags to the director.

It reads ClipVault two ways:

1. ClipVault's local API (http://127.0.0.1:8000; CLIPVAULT_URL or CLIPVAULT_PORT to
   change it) while the app is open. The page can't call it directly (ClipVault's CORS
   only allows its own dev UI), so DGTLize's server proxies every request.
2. Its SQLite index (~/.clipvault/index.sqlite; CLIPVAULT_DATA_DIR) when the app is closed,
   opened read-only with a fresh connection per query. The index is in WAL mode, so a
   reader never blocks ClipVault's writer.

DGTLize never writes to ClipVault's index or its files, and browsing only calls GET endpoints
without side effects. The one thing it asks ClipVault to do is what a person does in ClipVault's own
window: add DGTLize's found-footage folder and scan it (`add_folder` and `scan`, called by
footage/library.py and nothing else). Thumbnails are read straight from ClipVault's cache folder.
"""

from __future__ import annotations

import json
import os
import re
import sqlite3
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

# ClipVault's tag vocabulary, by the facet it belongs to (its ai/taxonomy.py).
VOCAB = {
    "time_of_day": ("day", "golden_hour", "night"),
    "setting": ("interior", "exterior"),
    "shot_scale": ("extreme_close_up", "close_up", "medium_shot", "wide_shot"),
    "subject": ("person", "crowd", "performer", "product", "food", "vehicle", "architecture",
                "nature", "animal", "text_graphic", "artwork", "stage", "venue"),
    "style": ("cinematic", "documentary", "editorial", "commercial", "behind_the_scenes",
              "portrait", "detail_shot", "aerial"),
    "lighting": ("neon", "red_lighting", "blue_lighting", "warm_lighting", "silhouette",
                 "high_contrast"),
    "technical": ("blurry", "low_light", "overexposed"),
}
GROUP_OF = {tag: group for group, tags in VOCAB.items() for tag in tags}
LABELS = {"time_of_day": "Time of day", "setting": "Setting", "shot_scale": "Shot size",
          "subject": "Subject", "style": "Style", "lighting": "Lighting", "technical": "Problems"}
SCALE_OF = {"extreme_close_up": "close", "close_up": "close", "medium_shot": "medium",
            "wide_shot": "wide"}
FLAGS = ("blurry", "low_light", "overexposed")
PAGE = 60
_ID = re.compile(r"^[0-9a-f]{32}$")


class Unavailable(Exception):
    """Neither ClipVault's API nor its index can be read."""


def data_dir() -> Path:
    return Path(os.environ.get("CLIPVAULT_DATA_DIR") or "~/.clipvault").expanduser()


def base_url() -> str:
    return (os.environ.get("CLIPVAULT_URL")
            or f"http://127.0.0.1:{os.environ.get('CLIPVAULT_PORT') or '8000'}").rstrip("/")


def db_path() -> Path:
    return data_dir() / "index.sqlite"


# -- the API --------------------------------------------------------------------------

_alive = {"at": 0.0, "ok": False}


def _get(path: str, params: dict | None = None, timeout: float = 8.0):
    url = base_url() + path
    if params:
        url += "?" + urllib.parse.urlencode(
            {k: v for k, v in params.items() if v not in (None, "", [])}, doseq=True)
    req = urllib.request.Request(url, headers={"Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


def _post(path: str, body: dict, timeout: float = 15.0) -> dict:
    req = urllib.request.Request(base_url() + path, data=json.dumps(body).encode(), method="POST",
                                 headers={"Accept": "application/json", "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


def add_folder(path: str, label: str) -> None:
    """Connect a folder, as ClipVault's window does. Asking again changes nothing."""
    _post("/api/folders", {"path": path, "label": label})


def scan(path: str) -> str | None:
    """Start ClipVault reading a folder. Its job id, or None while it is still busy with that folder."""
    try:
        return _post("/api/scan/start", {"folder_path": path, "mode": "standard"})["job_id"]
    except urllib.error.HTTPError as e:
        e.close()
        if e.code == 409:
            return None
        raise


def scanning(job: str) -> bool:
    return _get(f"/api/scan/jobs/{job}").get("status") in ("queued", "running")


def api_up() -> bool:
    """Whether ClipVault's API answers. Cached for a few seconds: /api/build is cheap
    but the panel asks often."""
    now = time.monotonic()
    if now - _alive["at"] < 4.0:
        return _alive["ok"]
    try:
        _get("/api/build", timeout=1.5)
        ok = True
    except (OSError, ValueError, urllib.error.URLError):
        ok = False
    _alive.update(at=now, ok=ok)
    return ok


# -- the index (read-only) ------------------------------------------------------------

def _db() -> sqlite3.Connection:
    f = db_path()
    if not f.is_file():
        raise Unavailable("ClipVault's library isn't on this Mac.")
    c = sqlite3.connect(f"file:{urllib.parse.quote(str(f))}?mode=ro", uri=True, timeout=10)
    c.row_factory = sqlite3.Row
    return c


def db_ready() -> bool:
    try:
        c = _db()
    except (Unavailable, sqlite3.Error):
        return False
    try:
        c.execute("SELECT 1 FROM assets LIMIT 1")
        return True
    except sqlite3.Error:
        return False
    finally:
        c.close()


def status() -> dict:
    api = api_up()
    db = db_ready()
    return {"api": api, "db": db, "available": api or db, "url": base_url(),
            "mode": "live" if api else "index" if db else "off"}


# -- items ----------------------------------------------------------------------------

def where_is(path: str) -> str:
    """ok, offline (its drive isn't mounted), missing (moved or deleted since ClipVault
    indexed it) or blocked (macOS hasn't let DGTLize read that folder)."""
    if not path:
        return "missing"
    try:
        os.stat(path)
        return "ok"
    except PermissionError:
        return "blocked"
    except OSError:
        parts = Path(path).parts
        if len(parts) > 2 and parts[1] == "Volumes" and not os.path.isdir(os.path.join("/Volumes", parts[2])):
            return "offline"
        return "missing"


def _item(d: dict) -> dict:
    """One video, the same shape from the API and from the index."""
    path = d.get("file_path") or ""
    tags = d.get("tags") or []
    if tags and isinstance(tags[0], dict):
        tags = [t.get("name") for t in tags]
    elif isinstance(tags, str):
        tags = [t for t in tags.split(",") if t]
    tags = sorted({t for t in tags if t})
    aid = str(d.get("id") or "")
    state = where_is(path)
    return {
        "id": aid, "path": path, "name": d.get("file_name") or Path(path).name,
        "duration": d.get("duration_seconds"), "width": d.get("width"), "height": d.get("height"),
        "fps": d.get("fps"), "orientation": d.get("orientation"),
        "rating": int(d.get("rating") or 0), "favorite": bool(d.get("favorite")),
        "summary": d.get("ai_summary") or "", "tags": tags,
        "online": state == "ok", "state": state,
        "thumb": f"/api/clipvault/thumb/{aid}" if _ID.match(aid) else None,
    }


def cut_meta(item: dict) -> dict:
    """What the director uses from ClipVault: the tags by facet, rating, favourite, flags."""
    tags = item.get("tags") or []
    by = {}
    for t in tags:
        g = GROUP_OF.get(t)
        if g in ("time_of_day", "setting", "shot_scale"):
            by[g] = t
    return {"asset": item.get("id"), "rating": int(item.get("rating") or 0),
            "favorite": bool(item.get("favorite")), "summary": item.get("summary") or "",
            "tags": tags, "time_of_day": by.get("time_of_day"), "setting": by.get("setting"),
            "scale": SCALE_OF.get(by.get("shot_scale", "")),
            "flags": [t for t in tags if t in FLAGS]}


def _dedupe(items: list[dict]) -> list[dict]:
    seen, out = set(), []
    for it in items:
        key = it["path"].lower()
        if key and key not in seen:
            seen.add(key)
            out.append(it)
    return out


# -- browsing -------------------------------------------------------------------------

def places() -> dict:
    """Where clips can be browsed from: ClipVault's projects (with their collections) and
    its folders, each marked online or not."""
    if api_up():
        try:
            projects = _get("/api/projects").get("items", [])
            folders = _get("/api/volumes").get("items", [])
            return {
                "projects": [{"id": p["id"], "name": p["name"], "count": p.get("asset_count", 0),
                              "collections": [{"id": c["id"], "name": c["name"], "count": c.get("asset_count", 0)}
                                              for c in p.get("collections", [])]} for p in projects],
                "folders": _folders([{"id": f["id"], "label": f.get("label"), "root": f.get("path"),
                                      "count": f.get("asset_count", 0)} for f in folders]),
                "mode": "live"}
        except (OSError, ValueError, KeyError, urllib.error.URLError):
            pass
    return places_from_db()


def places_from_db() -> dict:
    c = _db()
    try:
        projects = []
        for p in c.execute("SELECT id, name FROM projects ORDER BY name COLLATE NOCASE"):
            cols = [{"id": r["id"], "name": r["name"], "count": r["n"]} for r in c.execute(
                "SELECT c.id, c.name, (SELECT count(*) FROM collection_assets ca WHERE ca.collection_id = c.id) n "
                "FROM collections c WHERE c.project_id = ? ORDER BY c.name COLLATE NOCASE", (p["id"],))]
            n = c.execute("SELECT count(*) FROM assets WHERE project_id = ?", (p["id"],)).fetchone()[0]
            projects.append({"id": p["id"], "name": p["name"], "count": n, "collections": cols})
        folders = [{"id": r["id"], "label": r["label"], "root": r["root"], "count": r["n"]} for r in c.execute(
            "SELECT s.id, s.label, s.root, (SELECT count(*) FROM assets a WHERE a.source_id = s.id) n "
            "FROM sources s ORDER BY s.label COLLATE NOCASE")]
    finally:
        c.close()
    return {"projects": projects, "folders": _folders(folders), "mode": "index"}


def _folders(rows: list[dict]) -> list[dict]:
    """Online first, one row per root (ClipVault can list a drive twice by letter case)."""
    seen, out = set(), []
    for f in rows:
        root = f.get("root") or ""
        if not root or root.lower() in seen:
            continue
        seen.add(root.lower())
        out.append({**f, "online": os.path.isdir(root)})
    out.sort(key=lambda f: (not f["online"], (f.get("label") or "").lower()))
    return out


def facets() -> list[dict]:
    """Tag counts among videos, grouped by facet, for the filter chips."""
    counts: dict[str, int] = {}
    if api_up():
        try:
            for g in _get("/api/facets", {"media_type": "video"}).get("groups", []):
                for o in g.get("options", []):
                    if o.get("value") in GROUP_OF:
                        counts[o["value"]] = int(o.get("count") or 0)
        except (OSError, ValueError, urllib.error.URLError):
            counts = {}
    if not counts:
        c = _db()
        try:
            for r in c.execute("SELECT t.name, count(DISTINCT at.asset_id) n FROM asset_tags at "
                               "JOIN tags t ON t.id = at.tag_id JOIN assets a ON a.id = at.asset_id "
                               "WHERE a.media_type = 'video' GROUP BY t.name"):
                counts[r["name"]] = r["n"]
        finally:
            c.close()
    return [{"id": g, "label": LABELS[g],
             "options": [{"value": t, "label": t.replace("_", " "), "count": counts.get(t, 0)}
                         for t in tags if counts.get(t)]}
            for g, tags in VOCAB.items() if any(counts.get(t) for t in tags)]


def browse(q: str = "", tags: list[str] | None = None, folder: str = "", collection: str = "",
           project: str = "", favorite: bool = False, rating: int = 0, orientation: str = "",
           connected: bool = False, offset: int = 0, limit: int = PAGE) -> dict:
    """One page of videos matching the filters. Tags combine like ClipVault's own filter:
    any of the chosen tags within a facet, all facets together. `connected` keeps to
    folders whose drive is plugged in; ClipVault's API can't ask that, so it reads the index."""
    asked = [t for t in (tags or []) if t]
    tags = [t for t in asked if t in GROUP_OF]
    limit = max(1, min(int(limit), 200))
    offset = max(0, int(offset))
    if len(tags) < len(asked):
        # A tag outside ClipVault's vocabulary matches nothing; dropping it would widen
        # the filter to the whole library instead.
        return {"items": [], "total": 0, "offset": offset, "has_more": False,
                "mode": "live" if api_up() else "index"}
    roots = None
    if connected and not folder:
        try:
            roots = [f["root"] for f in places_from_db()["folders"] if f["online"]]
        except (Unavailable, sqlite3.Error):
            roots = None
    if roots is not None:
        res = _browse_db(q, tags, folder, collection, project, favorite, rating, orientation, offset, limit,
                         roots=roots)
        res["mode"] = "live" if api_up() else "index"
        return res
    if api_up():
        try:
            d = _get("/api/assets", {
                "media_type": "video", "q": q or None, "tag": tags, "folder": folder or None,
                "collection_id": collection or None, "project_id": project or None,
                "favorite": "true" if favorite else None, "rating_min": rating or None,
                "orientation": orientation or None, "limit": limit, "offset": offset})
            items = _dedupe([_item(x) for x in d.get("items", []) if x.get("width")])
            return {"items": items, "total": d.get("total", len(items)), "offset": offset,
                    "has_more": bool(d.get("has_more")), "mode": "live"}
        except (OSError, ValueError, urllib.error.URLError):
            pass
    return _browse_db(q, tags, folder, collection, project, favorite, rating, orientation, offset, limit)


_SELECT = ("SELECT a.id, a.file_path, a.file_name, a.rating, a.favorite, a.ai_summary, a.orientation, "
           "m.duration_seconds, m.width, m.height, m.fps, "
           "(SELECT group_concat(t.name, ',') FROM asset_tags at JOIN tags t ON t.id = at.tag_id "
           " WHERE at.asset_id = a.id) AS tags "
           "FROM assets a LEFT JOIN asset_metadata m ON m.asset_id = a.id ")


def _like_prefix(folder: str) -> str:
    return folder.rstrip("/").replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "/%"


def _browse_db(q, tags, folder, collection, project, favorite, rating, orientation, offset, limit,
               roots: list[str] | None = None) -> dict:
    where = ["a.media_type = 'video'", "a.status != 'rejected'"]
    args: list = []
    where.append("COALESCE(m.width, 0) > 0")   # ClipVault files voice notes as video; they have no picture
    if roots is not None:
        if not roots:
            return {"items": [], "total": 0, "offset": offset, "has_more": False, "mode": "index"}
        where.append("(" + " OR ".join(["a.file_path LIKE ? ESCAPE '\\'"] * len(roots)) + ")")
        args += [_like_prefix(r) for r in roots]
    if q:
        like = f"%{q}%"
        where.append("(a.file_name LIKE ? OR a.ai_summary LIKE ? OR EXISTS (SELECT 1 FROM asset_tags at "
                     "JOIN tags t ON t.id = at.tag_id WHERE at.asset_id = a.id AND t.name LIKE ?))")
        args += [like, like, like]
    groups: dict[str, list[str]] = {}
    for t in tags:
        groups.setdefault(GROUP_OF[t], []).append(t)
    for names in groups.values():
        where.append("EXISTS (SELECT 1 FROM asset_tags at JOIN tags t ON t.id = at.tag_id WHERE "
                     f"at.asset_id = a.id AND t.name IN ({','.join('?' * len(names))}))")
        args += names
    if folder:
        where.append("a.file_path LIKE ? ESCAPE '\\'")
        args.append(_like_prefix(folder))
    if collection:
        where.append("a.id IN (SELECT asset_id FROM collection_assets WHERE collection_id = ?)")
        args.append(collection)
    if project:
        where.append("a.project_id = ?")
        args.append(project)
    if favorite:
        where.append("a.favorite = 1")
    if rating:
        where.append("a.rating >= ?")
        args.append(int(rating))
    if orientation:
        where.append("a.orientation = ?")
        args.append(orientation)
    clause = " WHERE " + " AND ".join(where)
    join = " LEFT JOIN asset_metadata m ON m.asset_id = a.id"
    c = _db()
    blocked, blocked_in = 0, set()
    try:
        if roots is not None:
            # Only files that are really here now: ClipVault's index outlives deleted files.
            # Files macOS won't let DGTLize see are counted, not silently dropped.
            found = []
            for r in c.execute("SELECT a.id, a.file_path FROM assets a" + join + clause
                               + " ORDER BY a.indexed_at DESC", args):
                state = where_is(r["file_path"])
                if state == "ok":
                    found.append(r["id"])
                elif state == "blocked":
                    blocked += 1
                    blocked_in.add(_folder_label(r["file_path"]))
            total = len(found)
            page = found[offset:offset + limit]
            rows = c.execute(_SELECT + f"WHERE a.id IN ({','.join('?' * len(page))})", page).fetchall() if page else []
            order = {i: n for n, i in enumerate(page)}
            rows = sorted(rows, key=lambda r: order[r["id"]])
        else:
            total = c.execute("SELECT count(*) FROM assets a" + join + clause, args).fetchone()[0]
            rows = c.execute(_SELECT + clause + " ORDER BY a.indexed_at DESC LIMIT ? OFFSET ?",
                             args + [limit, offset]).fetchall()
    finally:
        c.close()
    items = _dedupe([_item(dict(r)) for r in rows])
    out = {"items": items, "total": total, "offset": offset, "has_more": offset + limit < total,
           "mode": "index"}
    if roots is not None:
        out["blocked"] = blocked
        out["blocked_in"] = sorted(blocked_in)[:4]
    return out


def _folder_label(path: str) -> str:
    """The folder macOS asks about: ~/Desktop, ~/Downloads, a drive's name."""
    parts = Path(path).parts
    home = Path.home().parts
    if parts[:len(home)] == home and len(parts) > len(home) + 1:
        return "~/" + parts[len(home)]
    if len(parts) > 2 and parts[1] == "Volumes":
        return parts[2]
    return str(Path(path).parent)


def assets(ids: list[str]) -> list[dict]:
    """The given assets, fetched again by id so an import never trusts the page's copy."""
    ids = [i for i in ids if _ID.match(str(i))][:200]
    if not ids:
        return []
    if api_up():
        try:
            return _dedupe([_item(_get(f"/api/assets/{i}")) for i in ids])
        except (OSError, ValueError, urllib.error.URLError):
            pass
    c = _db()
    try:
        rows = c.execute(_SELECT + f"WHERE a.id IN ({','.join('?' * len(ids))})", ids).fetchall()
    finally:
        c.close()
    order = {i: n for n, i in enumerate(ids)}
    return _dedupe(sorted((_item(dict(r)) for r in rows), key=lambda it: order.get(it["id"], 0)))


def lookup(paths: list[str]) -> dict[str, dict]:
    """ClipVault's entry for each file DGTLize already has, matched on the path (case-
    insensitively, as ClipVault canonicalises it). Index first: it answers a batch at once."""
    paths = [p for p in paths if p]
    if not paths:
        return {}
    out: dict[str, dict] = {}
    try:
        c = _db()
        try:
            for i in range(0, len(paths), 200):
                chunk = [p.lower() for p in paths[i:i + 200]]
                for r in c.execute(_SELECT + f"WHERE lower(a.file_path) IN ({','.join('?' * len(chunk))})", chunk):
                    it = _item(dict(r))
                    out[it["path"].lower()] = it
        finally:
            c.close()
    except (Unavailable, sqlite3.Error):
        if not api_up():
            return {}
        for p in paths:
            try:
                d = _get("/api/assets", {"media_type": "video", "folder": p, "limit": 5})
            except (OSError, ValueError, urllib.error.URLError):
                break
            for x in d.get("items", []):
                if (x.get("file_path") or "").lower() == p.lower():
                    out[p.lower()] = _item(x)
    return {p: out[p.lower()] for p in paths if p.lower() in out}


def thumbnail(asset_id: str) -> Path | None:
    if not _ID.match(asset_id):
        return None
    f = data_dir() / "cache" / "thumbnails" / f"{asset_id}.jpg"
    return f if f.is_file() else None
