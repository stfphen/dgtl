#!/usr/bin/env python3
"""Call the Culture Engine running on this Mac: read a desk's brand and stories, and hand finished videos back to it.

  python3 tools/culture.py desks                               the desks (brands) the app has
  python3 tools/culture.py brand <desk>                        the desk's design system: colours, type, logo, voice
  python3 tools/culture.py stories <desk> [--min 60] [--limit 20]   scored stories, best first: what to make next
  python3 tools/culture.py story <desk> <item id>              one story in full, with its source text
  python3 tools/culture.py articles <desk>                     the desk's written articles and where each stands
  python3 tools/culture.py article <desk> <id> --show <show>   put an approved article in a show's articles folder
  python3 tools/culture.py graphic <desk> <asset id> --out f.png [--size feed|story|reel] [--slide 1]
  python3 tools/culture.py send <desk> <file>... --title "..." [--caption "..."] [--format reel] [--rights "..."]

`send` puts finished MP4s (a recut, a motion graphic, a short film) in the desk's Review queue, as they are. Nothing
here approves, exports or posts: those stay a person's click in the app's window. The app must be open. It writes a new
token to ~/.culture-engine/mcp.json on every launch, which is read on every call and never copied anywhere.
"""
import argparse
import base64
import json
import os
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

DATA = Path(os.environ.get("CULTURE_DATA_DIR") or Path.home() / ".culture-engine")
VIDEO, LIMIT = (".mp4", ".m4v", ".mov"), 300_000_000      # what POST /api/finished takes, a file


class Closed(Exception):
    """The Culture Engine is not running, or would not answer."""


def call(path, body=None, method=None, raw=False, timeout=120):
    note = DATA / "mcp.json"
    if not note.is_file():
        raise Closed("the Culture Engine is not open: open it, then try again")
    at = json.loads(note.read_text(encoding="utf-8"))
    req = urllib.request.Request(f"http://127.0.0.1:{at['port']}{path}", method=method or ("POST" if body is not None else "GET"),
                                 data=None if body is None else json.dumps(body).encode(),
                                 headers={"Authorization": f"Bearer {at['token']}", "content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            data = r.read()
    except urllib.error.HTTPError as err:
        text = err.read().decode("utf-8", "replace")[:300]
        raise Closed(f"the Culture Engine refused {path}: {err.code} {text}")
    except OSError as err:
        raise Closed(f"the Culture Engine did not answer ({err}): open it, then try again")
    return data if raw else json.loads(data)


def desk_id(name):
    """A desk by its id or its name."""
    rows = call("/api/desks")["desks"]
    want = name.strip().lower()
    for d in rows:
        if want in (d["id"].lower(), (d.get("name") or "").lower(), d["id"].lower().removeprefix("ds-")):
            return d["id"]
    raise Closed(f"there is no desk called {name!r}. The desks: {', '.join(d['id'] for d in rows)}")


def brand(desk):
    """The desk's design system as the app gives it: {id, name, handle, logoPath, scheme, colors, type, voice, ...}."""
    d = desk_id(desk)
    draft = call(f"/api/design-systems/{d}")["draft"]
    draft["id"] = d
    draft["name"] = (draft.get("name") or d).removesuffix(" (copy)")      # a built-in desk comes back as a copy
    return draft


def logo_file(path, app=None):
    """Where a desk's logo is on disk. The app serves no logo files, so its two address forms are mapped by hand."""
    if not path:
        return None
    if path.startswith("data:/"):
        return DATA / path[6:]
    for root in filter(None, [app, Path(__file__).resolve().parents[1] / "apps" / "culture-engine"]):
        f = Path(root) / path.lstrip("/")
        if f.is_file():
            return f
    return None


def stories(desk, least=0, limit=20):
    rows = call(f"/api/items?tenantId={desk_id(desk)}&minScore={int(least)}")["items"]
    rows.sort(key=lambda r: -((r.get("analysis") or {}).get("finalScore") or 0))
    return rows[:limit]


def send(desk, files, title, caption="", fmt="", rights="", source="", note=""):
    """Finished videos into the desk's Review queue. Returns the app's answer."""
    paths = [Path(f).expanduser().resolve() for f in files]
    for p in paths:
        if not p.is_file():
            raise Closed(f"there is no file at {p}")
        if p.suffix.lower() in VIDEO and p.stat().st_size > LIMIT:
            raise Closed(f"{p.name} is {p.stat().st_size / 1e6:.0f} MB and the Culture Engine takes 300 MB a file: send a shorter cut")
    video = any(p.suffix.lower() in VIDEO for p in paths)
    graphic = {"title": title, "headline": title, "type": "video" if video else "post", "files": [str(p) for p in paths]}
    if fmt:
        graphic["format"] = fmt
    if caption:
        graphic["captions"] = {"instagram": caption}
    if rights:
        graphic["rights"] = rights
    body = {"title": title, "graphics": [graphic]}
    if source:
        body["source_name"] = source
    if note:
        body["note"] = note
    return call(f"/api/finished?tenantId={desk_id(desk)}", body)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True, metavar="command")
    sub.add_parser("desks")
    for name in ("brand", "articles"):
        sub.add_parser(name).add_argument("desk")
    p = sub.add_parser("stories"); p.add_argument("desk"); p.add_argument("--min", type=int, default=0); p.add_argument("--limit", type=int, default=20)
    p = sub.add_parser("story"); p.add_argument("desk"); p.add_argument("id")
    p = sub.add_parser("article"); p.add_argument("desk"); p.add_argument("id"); p.add_argument("--show", required=True)
    p = sub.add_parser("graphic"); p.add_argument("desk"); p.add_argument("id"); p.add_argument("--out", required=True)
    p.add_argument("--size", default="feed", choices=("feed", "story", "reel")); p.add_argument("--slide", type=int, default=1)
    p = sub.add_parser("send"); p.add_argument("desk"); p.add_argument("files", nargs="+"); p.add_argument("--title", required=True)
    for flag in ("--caption", "--format", "--rights", "--source", "--note"):
        p.add_argument(flag, default="")
    a = ap.parse_args()
    try:
        if a.cmd == "desks":
            for d in call("/api/desks")["desks"]:
                print(f"{d['id']:<22} {d.get('name') or '':<24} {'on' if d.get('enabled') else 'off':<4} {'imported' if d.get('imported') else 'built in'}")
        elif a.cmd == "brand":
            print(json.dumps(brand(a.desk), indent=2, ensure_ascii=False))
        elif a.cmd == "stories":
            for r in stories(a.desk, a.min, a.limit):
                s = r.get("analysis") or {}
                print(f"{s.get('finalScore') or 0:5.0f}  {r['id']}  {r.get('source_name') or '':<22.22} {r.get('title') or ''}")
        elif a.cmd == "story":
            print(json.dumps(call(f"/api/items/{a.id}?tenantId={desk_id(a.desk)}")["item"], indent=2, ensure_ascii=False))
        elif a.cmd == "articles":
            for r in call(f"/api/articles?tenantId={desk_id(a.desk)}").get("articles", []):
                print(f"{r.get('status') or '':<14} {r['id']}  {r.get('title') or (r.get('payload') or {}).get('title') or ''}")
        elif a.cmd == "article":
            import shows
            root = shows.root(a.show)
            got = call(f"/api/articles/{a.id}/export?tenantId={desk_id(a.desk)}", {})     # the app refuses one that is not approved
            if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", got.get("slug") or ""):
                raise Closed(f"the app gave no usable slug: {got.get('slug')!r}")
            for f in got.get("files", []):
                out = (root / "articles" / got["slug"] / f["path"]).resolve()      # the app's paths start inside the article's folder
                if not out.is_relative_to((root / "articles").resolve()):
                    raise Closed(f"the app named a file outside the show: {f['path']}")
                out.parent.mkdir(parents=True, exist_ok=True)
                out.write_bytes(base64.b64decode(f["data"]))
                print(out)
        elif a.cmd == "graphic":
            png = call(f"/api/assets/{a.id}/render?tenantId={desk_id(a.desk)}&size={a.size}&slide={a.slide}", raw=True)
            Path(a.out).write_bytes(png)
            print(f"{a.out}  {len(png) // 1024} KB")
        elif a.cmd == "send":
            got = send(a.desk, a.files, a.title, a.caption, a.format, a.rights, a.source, a.note)
            print(f"in Review on {desk_id(a.desk)}: {json.dumps(got, ensure_ascii=False)[:300]}\nA person approves and posts it in the Culture Engine's window.")
    except Closed as err:
        sys.exit(f"culture: {err}")


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    main()
