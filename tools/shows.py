#!/usr/bin/env python3
"""A show is a folder shaped like journal/: articles/<slug>/article.json and podcast/show.json, with an episode a folder.

  python3 tools/shows.py list
  python3 tools/shows.py new <id> --title "The Owners Lounge Podcast" --publisher "Owners Lounge" [--site ownerslounge.com]
                              [--kit owners-lounge] [--desk ds-owners-lounge] [--about "a factual podcast about ..."]

The Influence Journal podcast is the show called `journal`, in this repo, and is what every tool uses when no show is
named. Any other show lives in ~/.dgtl-studio/shows/<id>/ (DGTL_SHOWS), because this repo is public and a client's
articles and scripts are theirs. Name one with `--show <id>` on podcast.py and podcast_video/render.py, or DGTL_SHOW.

show.json says who is talking and for whom: title, publisher, site, welcome, about, kit, desk, hosts, aiNotice. The
templates in podcast_formats.json, the checks and the film's shot types read those and name no brand themselves.
"""
import argparse
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HOME = Path(os.environ.get("DGTL_SHOWS") or Path.home() / ".dgtl-studio" / "shows")
DEFAULT = "journal"
ID = re.compile(r"^[a-z0-9][a-z0-9-]{1,40}$")


def name(show=None):
    return show or os.environ.get("DGTL_SHOW") or DEFAULT


def root(show=None) -> Path:
    show = name(show)
    if show == DEFAULT:
        return ROOT / "journal"
    if not ID.match(show):
        sys.exit(f"shows: {show!r} is not a show id: lowercase words with hyphens")
    folder = HOME / show
    if not (folder / "podcast" / "show.json").is_file():
        sys.exit(f"shows: there is no show called {show!r} in {HOME}. Make it with: python3 tools/shows.py new {show} --title ... --publisher ...")
    return folder


def work(show=None) -> Path:
    """Where a show's drafts, takes lists, mixes and films go. Gitignored."""
    show = name(show)
    return ROOT / "dist" / "podcast" if show == DEFAULT else ROOT / "dist" / "shows" / show / "podcast"


def facts(show: dict) -> dict:
    """What a prompt, a tag or a film's header says about the show. A show.json written before these fields is the Journal's."""
    return {
        "publisher": show.get("publisher") or "DGTL",
        "site": show.get("site", "dgtlinfluence.com"),      # a show with no site has "": only a show.json without the field is the Journal's
        "welcome": show.get("welcome") or "the Influence Journal podcast",
        "about": show.get("about") or "a factual podcast about the creator economy",
        "kit": show.get("kit") or "dgtl",
        "desk": show.get("desk") or "",
    }


def every():
    out = [(DEFAULT, ROOT / "journal")]
    if HOME.is_dir():
        out += [(p.parent.parent.name, p.parent.parent) for p in sorted(HOME.glob("*/podcast/show.json"))]
    return out


def new(args):
    if not ID.match(args.id) or args.id == DEFAULT:
        sys.exit(f"shows: {args.id!r} cannot be a show id")
    folder = HOME / args.id
    if (folder / "podcast" / "show.json").exists():
        sys.exit(f"shows: {folder} already has a show")
    base = json.loads((ROOT / "journal" / "podcast" / "show.json").read_text(encoding="utf-8"))
    show = {
        "title": args.title, "publisher": args.publisher, "site": args.site, "welcome": args.welcome or args.title,
        "about": args.about, "kit": args.kit or args.id, "desk": args.desk,
        "tagline": args.tagline, "description": args.description or args.tagline,
        # The disclosure is the same for every show: Apple's guideline 1.11 and this repo's rules both require it.
        "aiNotice": f"The hosts are AI-generated voices, not real people. The script is drafted with AI from sourced articles, and a person at {args.publisher} reviews it before it is published.",
        "soundNotice": base["soundNotice"],
        "author": args.publisher, "language": base["language"], "category": base["category"], "subcategory": base["subcategory"],
        "hosts": base["hosts"],          # the same two AI voices: they have no names, no past and no brand
        "sayAs": {},
    }
    (folder / "podcast").mkdir(parents=True)
    (folder / "articles").mkdir()
    (folder / "podcast" / "show.json").write_text(json.dumps(show, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{folder / 'podcast' / 'show.json'}\nArticles go in {folder / 'articles'}/<slug>/article.json (journal/articles/README.md is the contract).")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True, metavar="command")
    sub.add_parser("list")
    p = sub.add_parser("new")
    p.add_argument("id"); p.add_argument("--title", required=True); p.add_argument("--publisher", required=True)
    for flag, default in (("--site", ""), ("--welcome", ""), ("--kit", ""), ("--desk", ""), ("--tagline", ""), ("--description", ""),
                          ("--about", "a factual podcast")):
        p.add_argument(flag, default=default)
    a = ap.parse_args()
    if a.cmd == "new":
        return new(a)
    for show, folder in every():
        s = json.loads((folder / "podcast" / "show.json").read_text(encoding="utf-8"))
        f = facts(s)
        print(f"{show:<20} {s['title']:<36} kit {f['kit']:<16} {len(list(folder.glob('podcast/*/episode.json')))} episodes  {folder}")


if __name__ == "__main__":
    main()
