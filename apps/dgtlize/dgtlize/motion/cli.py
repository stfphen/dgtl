"""python -m dgtlize motion …: the same projects as the window, for an agent or a script.

    list                                 the projects there are
    sources [podcast|article]            what can be made into one, from the journal
    show SOURCE                          a piece's lines with times, facts and sources (podcast:<ref>, article:<ref>)
    new NAME [--from SOURCE] [--lines A-B] [--voice FILE --start S --end S] [--script FILE] [--music FILE]
             [--format reel|story|feed|square] [--kit KIT] [--page PAGE] [--brief TEXT]
    kits                                 the brand kits there are: the app's own, and any in ~/.dgtl-studio/kits
    kit ID [KIT]                         the kit a project is drawn in, or change it
    words ID                             find when each word is said
    draft ID                             a first storyboard, without AI
    brief ID [--note TEXT]               print everything needed to write the storyboard
    write ID [--note TEXT]               have Claude on this Mac write it
    set ID SCENES.json                   put a storyboard on it: {"length": …, "scenes": […], "look": {…}}, "-" for stdin
    looks                                the caption, movement and picture styles there are
    look ID [--captions STYLE] [--motion STYLE] [--picture STYLE] [--said on|off]
                                         the look of the whole video; --said captions what is said over places with no words
    check ID                             what is wrong; exits 1 if a render would be refused
    board ID [--out FILE.png]            one frame of every scene on one picture
    render ID [--out FILE.mp4] [--scale 1]
    assets [--out FILE.png] [--tone gold|plain] [--kit KIT]
    universe                             the cast, the places and what they can do
    universe import [CHECKOUT] [--ref REF]   bring them in from a DGTL Camera checkout (its origin/main unless told)
    universe sheet [--out FILE.png]      a picture of each
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .. import media, paths
from . import jobs, project as P, render, sources, storyboard, universe, words, writer


def start(name: str, source: str = "", lines: str = "", **kw) -> dict:
    """A new project, from a piece of the journal or from files. The window uses this too."""
    p: dict = P.new(name)
    kw = {k: v for k, v in kw.items() if v not in (None, "")}
    voice = {"path": kw.pop("voice"), "start": kw.pop("start", 0) or 0, "end": kw.pop("end", None), "ai": bool(kw.pop("ai", False))} if kw.get("voice") else None
    if kw.get("music"):
        p["music"] = {"path": kw.pop("music"), "start": 0}
    if source:
        kind, _, ref = source.partition(":")
        s = sources.read(kind, ref)
        p["from"] = {k: s[k] for k in ("kind", "ref", "title", "url")}
        p["facts"] = s["facts"]
        if not kw.get("kit") or kw["kit"] == P.K.OWN:
            p["page"] = "journal"
        if s["sources"]:
            p["facts"] = p["facts"] + [f"Source: {x}" for x in s["sources"]]
        if kind == "article" and not kw.get("script"):
            p["script"] = f"{s['title'].rstrip('.')}. {s['about']}".strip()
        if kind == "podcast":
            rows = s["lines"]
            a, b = (int(x) for x in lines.split("-")) if lines else (1, min(len(rows), 6))
            if not 1 <= a <= b <= len(rows):
                raise P.MotionError(f"Pick lines between 1 and {len(rows)}.")
            pick = rows[a - 1:b]
            t0 = max(0.0, pick[0]["start"] - 0.05, rows[a - 2]["end"] if a > 1 else 0.0)
            t1 = min(pick[-1]["end"] + 0.15, rows[b]["start"] if b < len(rows) else pick[-1]["end"] + 0.6)
            voice = {"path": s["voice"], "start": round(t0, 3), "end": round(t1, 3), "ai": s["ai"], "credit": s["title"]}
            p["script"] = " ".join(r["text"] for r in pick)
            p["words"] = words.from_cues(pick, t0, t1)
    if voice:
        p["voice"] = voice
        p["length"] = round((voice["end"] or media.probe(voice["path"]).duration) - voice["start"] + 2.2, 2)
    p.update(kw)
    for t in ("voice", "music"):
        if p.get(t):
            f = Path(p[t]["path"]).expanduser().resolve()
            if not f.is_file():
                raise P.MotionError(f"There is no file at {f}.")
            p[t]["path"] = str(f)
    return P.save(p)


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(prog="dgtlize motion", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list")
    sub.add_parser("looks")
    sub.add_parser("kits")
    s = sub.add_parser("kit")
    s.add_argument("id")
    s.add_argument("kit", nargs="?")
    s = sub.add_parser("look")
    s.add_argument("id")
    for k in P.LOOK:
        s.add_argument(f"--{k}")
    s.add_argument("--said", choices=["on", "off"])
    s = sub.add_parser("sources")
    s.add_argument("kind", nargs="?", choices=list(sources.KINDS))
    s = sub.add_parser("show")
    s.add_argument("source")
    s = sub.add_parser("new")
    s.add_argument("name")
    s.add_argument("--from", dest="source", default="")
    s.add_argument("--lines", default="")
    s.add_argument("--voice")
    s.add_argument("--ai-voice", action="store_true", help="the voice is synthetic, and the video says so")
    s.add_argument("--start", type=float)
    s.add_argument("--end", type=float)
    s.add_argument("--script", help="a text file")
    s.add_argument("--music")
    s.add_argument("--format", default="reel", choices=P.FORMATS)
    s.add_argument("--kit", help="a brand kit's id; the app's own unless told")
    s.add_argument("--page")
    s.add_argument("--brief")
    for n in ("words", "draft", "brief", "write", "set", "check", "board", "render"):
        s = sub.add_parser(n)
        s.add_argument("id")
        if n in ("brief", "write"):
            s.add_argument("--note", default="")
        if n == "set":
            s.add_argument("file")
        if n in ("board", "render"):
            s.add_argument("--out")
            s.add_argument("--scale", type=float)
    s = sub.add_parser("assets")
    s.add_argument("--out", default="assets.png")
    s.add_argument("--tone", default="gold", choices=["gold", "plain"])
    s.add_argument("--kit", default=P.K.OWN)
    s = sub.add_parser("universe")
    s.add_argument("what", nargs="?", default="show", choices=["show", "import", "sheet"])
    s.add_argument("checkout", nargs="?")
    s.add_argument("--ref")
    s.add_argument("--out", default="universe.png")
    a = ap.parse_args(argv)
    try:
        return _run(a)
    except (P.MotionError, render.NoBrowser) as e:
        print(str(e), file=sys.stderr)
        return 1
    except FileNotFoundError as e:
        print(f"There is no file at {e.filename}.", file=sys.stderr)
        return 1


def _run(a) -> int:
    if a.cmd == "list":
        for p in P.load_all():
            print(f"{p['id']}\t{p['scenes']} scenes\t{p['length']:.1f} s\t{p['name']}")
    elif a.cmd == "looks":
        print("\n".join(storyboard.looks(P.catalogue())))
    elif a.cmd == "kits":
        for k in P.kits():
            print(f"{k['id']}\t{'in the app' if k['own'] else P.K.outside() / k['id']}\t{k['name']}")
    elif a.cmd == "sources":
        for r in sources.listing():
            if not a.kind or r["kind"] == a.kind:
                print(f"{r['kind']}:{r['ref']}\t{r['date']}\t{r['title']}")
    elif a.cmd == "show":
        kind, _, ref = a.source.partition(":")
        d = sources.read(kind, ref)
        print(d["title"])
        for i, x in enumerate(d.get("lines", []), 1):
            print(f"{i:3d}  {x['start']:7.2f}  {x['who']}: {x['text']}")
        for x in d.get("paragraphs", []):
            print(f"  {x}")
        print("\nFacts\n" + "\n".join(f"- {x}" for x in d["facts"]) + "\n\nSources\n" + "\n".join(f"- {x}" for x in d["sources"]))
    elif a.cmd == "new":
        p = start(a.name, a.source, a.lines, voice=a.voice, start=a.start, end=a.end, ai=a.ai_voice, music=a.music, format=a.format, kit=a.kit, page=a.page, brief=a.brief,
                  script=Path(a.script).read_text(encoding="utf-8") if a.script else None)
        print(p["id"])
    elif a.cmd == "assets":
        print(render.library(list(P.catalogue()["assets"]), Path(a.out).resolve(), "gold" if a.tone == "gold" else "bone", P.kit(a.kit)["id"]))
    elif a.cmd == "universe":
        _universe(a)
    else:
        return _on(a, P.load(a.id))
    return 0


def _universe(a) -> None:
    if a.what == "import":
        src = a.checkout or universe.guess()
        if not src:
            raise P.MotionError("Say where the DGTL Camera checkout is: motion universe import FOLDER")
        pack = jobs.bring(src, a.ref, lambda stage, label, done, total: print(label, file=sys.stderr) if not done else None)
        print(f"{len(pack['cast'])} in the cast and {len(universe.shelf(pack))} places, from {pack['ref']} at {pack['commit']} ({pack['dated']})")
        return
    pack = universe.current()
    if not pack:
        raise P.MotionError("The DGTL Universe isn't on this Mac yet: motion universe import FOLDER")
    if a.what == "sheet":
        names = [f"cast-{k}" for k in pack["cast"]] + list(universe.shelf(pack))
        files = [universe.folder() / pack["commit"] / "pictures" / f"{n}.jpg" for n in names]
        if not all(f.is_file() for f in files):
            render.pictures(pack)
        print(render.sheet([render.cv2.imread(str(f)) for f in files], Path(a.out).resolve(), 10))
        return
    print(f"From {pack['ref']} at {pack['commit']} ({pack['dated']})")
    print("\n".join(storyboard.cast_and_places(P.catalogue(), pack)))


def _on(a, p: dict) -> int:
    if a.cmd == "words":
        got = words.time_project(p, paths.cache_dir())
        how = got.pop("timed")
        P.save(got)
        print(f"{len(got['words'])} words, {how}")
    elif a.cmd == "draft":
        p = P.save(storyboard.draft(p))
        print(P.report(p))
    elif a.cmd == "look":
        want = {k: getattr(a, k) for k in P.LOOK if getattr(a, k)} | ({"said": a.said == "on"} if a.said else {})
        if want:
            p = P.save(P.clean({**p, "look": {**p["look"], **want}}))
        print("\n".join(f"{k}: {('on' if v else 'off') if k == 'said' else v}" for k, v in p["look"].items()))
        for x in P.check(p):
            if x["scene"] is None:
                print(x["text"], file=sys.stderr)
    elif a.cmd == "kit":
        if a.kit:
            p = P.save(P.rekit(p, a.kit))
        print(f"{p['kit']}\t{p['page']}")
        for x in P.check(p):
            if x["level"] == "error":
                print(x["text"], file=sys.stderr)
    elif a.cmd == "brief":
        print(storyboard.brief(p, a.note))
    elif a.cmd == "write":
        got, _ = writer.write(p, a.note, lambda t: print(t, file=sys.stderr))
        print(P.report(P.save(got)))
    elif a.cmd == "set":
        raw = sys.stdin.read() if a.file == "-" else Path(a.file).read_text(encoding="utf-8")
        p = P.save(writer.apply(p, writer.parse(raw)))
        print(P.report(p))
        return 1 if P.errors(p) else 0
    elif a.cmd == "check":
        print(P.report(p))
        return 1 if P.errors(p) else 0
    elif a.cmd == "board":
        notes: list = []
        print(render.board(p, Path(a.out).resolve() if a.out else P.folder(p["id"]) / "board.png", a.scale or 0.3, notes=notes))
        for x in notes:
            print(f"scene {x['scene']}: {x['text']}", file=sys.stderr)
    elif a.cmd == "render":
        out = Path(a.out).resolve() if a.out else jobs.out_name(p)
        shown = [""]

        def say(stage, label, done, total):
            line = f"{label} {round(100 * done / total)}%" if total > 1 else label
            if line != shown[0] and (total <= 1 or done * 10 // total != getattr(say, "tenth", -1)):
                say.tenth = done * 10 // total
                shown[0] = line
                print(line, file=sys.stderr)
        print(json.dumps(jobs.video(p, out, say, a.scale or 1.0), indent=2))
    return 0
