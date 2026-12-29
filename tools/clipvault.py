#!/usr/bin/env python3
"""Find footage in ClipVault, the owner's local footage library. Read-only, always.

  python3 tools/clipvault.py find "golden hour skyline" [--limit 12]     videos by name, tag or summary
  python3 tools/clipvault.py show <asset id>                             one video: where it is, how long, its tags

It asks ClipVault's local API (http://127.0.0.1:8000, or CLIPVAULT_URL) while the app is open, and reads its index
(~/.clipvault/index.sqlite, opened read-only) when it is closed. It never writes to either, and never touches a file it
finds: podcast_video/render.py footage copies frames out of one into dist/.
"""
import argparse
import json
import os
import sqlite3
import sys
import urllib.parse
import urllib.request
from pathlib import Path

URL = (os.environ.get("CLIPVAULT_URL") or f"http://127.0.0.1:{os.environ.get('CLIPVAULT_PORT') or '8000'}").rstrip("/")
INDEX = Path(os.environ.get("CLIPVAULT_DATA_DIR") or Path.home() / ".clipvault") / "index.sqlite"
KEPT = "/movies/clipvault/"  # where ClipVault keeps every app's finished videos: work already made, not footage to film with
SELECT = ("SELECT a.id, a.file_path, a.file_name, a.ai_summary, m.duration_seconds, m.width, m.height, "
          "(SELECT group_concat(t.name, ',') FROM asset_tags at JOIN tags t ON t.id = at.tag_id WHERE at.asset_id = a.id) AS tags "
          "FROM assets a LEFT JOIN asset_metadata m ON m.asset_id = a.id ")


def _api(path, **params):
    q = urllib.parse.urlencode({k: v for k, v in params.items() if v is not None})
    with urllib.request.urlopen(f"{URL}{path}{'?' + q if q else ''}", timeout=6) as r:
        return json.loads(r.read())


def _row(d):
    tags = d.get("tags") or []
    tags = [t.get("name") if isinstance(t, dict) else t for t in (tags.split(",") if isinstance(tags, str) else tags)]
    path = d.get("file_path") or ""
    return {"id": str(d.get("id") or ""), "path": path, "name": d.get("file_name") or Path(path).name, "seconds": d.get("duration_seconds"),
            "width": d.get("width"), "height": d.get("height"), "summary": d.get("ai_summary") or "", "tags": sorted(filter(None, tags)),
            "here": Path(path).is_file()}


def _index(where, args, limit):
    if not INDEX.is_file():
        sys.exit("clipvault: ClipVault is closed and its library is not on this Mac")
    db = sqlite3.connect(f"file:{urllib.parse.quote(str(INDEX))}?mode=ro", uri=True, timeout=10)
    db.row_factory = sqlite3.Row
    try:
        return [_row(dict(r)) for r in db.execute(f"{SELECT} WHERE a.media_type = 'video' AND COALESCE(m.width, 0) > 0 AND {where} LIMIT ?", (*args, limit))]
    finally:
        db.close()


def find(q, limit=12):
    try:
        return [_row(x) for x in _api("/api/assets", media_type="video", q=q, limit=min(limit * 3, 500)).get("items", []) if x.get("width") and KEPT not in str(x.get("file_path")).lower()][:limit]
    except (OSError, ValueError):
        like = f"%{q}%"
        return _index(f"lower(a.file_path) NOT LIKE '%{KEPT}%' AND (a.file_name LIKE ? OR a.ai_summary LIKE ? OR EXISTS (SELECT 1 FROM asset_tags at JOIN tags t ON t.id = at.tag_id "
                      "WHERE at.asset_id = a.id AND t.name LIKE ?))", (like, like, like), limit)


def asset(asset_id):
    try:
        return _row(_api(f"/api/assets/{urllib.parse.quote(asset_id)}"))
    except (OSError, ValueError):
        rows = _index("a.id = ?", (asset_id,), 1)
        if not rows:
            sys.exit(f"clipvault: there is no video {asset_id}")
        return rows[0]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True, metavar="command")
    p = sub.add_parser("find"); p.add_argument("q"); p.add_argument("--limit", type=int, default=12)
    sub.add_parser("show").add_argument("id")
    a = ap.parse_args()
    if a.cmd == "show":
        return print(json.dumps(asset(a.id), indent=2, ensure_ascii=False))
    for r in find(a.q, a.limit):
        print(f"{r['id']}  {r['seconds'] or 0:6.1f} s  {r['width']}x{r['height']}  {'' if r['here'] else '(drive not connected) '}{r['name']}\n    {', '.join(r['tags'][:8])}")


if __name__ == "__main__":
    main()
