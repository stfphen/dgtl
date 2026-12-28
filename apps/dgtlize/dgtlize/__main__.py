"""Command line, and the worker the server runs for each job.

    python -m dgtlize serve                       the app's local server
    python -m dgtlize job JOB.json                run a draft, export or transition job, JSON lines out
    python -m dgtlize audio SONG.mp3              print the beat map
    python -m dgtlize clip CLIP.mov [START]       print what the analysis sees in a window
    python -m dgtlize make --audio SONG --pace drive [--length 15] [--variations 3] CLIPS...
                                                  the whole thing, no UI: drafts then exports
    python -m dgtlize transition A B --style xray --out OUT.mp4 [--a-out S] [--b-in S]
                                                  one clip into another through a designed move
    python -m dgtlize motion …                    motion graphics projects (see dgtlize/motion/cli.py)
    python -m dgtlize app …                       the open app's own command line, also bin/dgtlize (see commands.py)

Everything but `app` works on files with the app closed. `app` talks to the window that is open.
"""

from __future__ import annotations

import argparse
import json
import sys
import tempfile
import traceback
from pathlib import Path


def _emit(event: dict) -> None:
    sys.stdout.write(json.dumps(event) + "\n")
    sys.stdout.flush()


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if argv[:1] == ["motion"]:
        from .motion import cli
        return cli.main(argv[1:])
    if argv[:1] == ["app"]:
        from . import terminal
        return terminal.main(argv[1:])
    if argv[:1] == ["bridge"]:               # started by Claude, for one chat turn (chat.py)
        from . import chat
        return chat.bridge()
    ap = argparse.ArgumentParser(prog="dgtlize")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("serve")
    sub.add_parser("motion")
    sub.add_parser("app")
    j = sub.add_parser("job")
    j.add_argument("file")
    a = sub.add_parser("audio")
    a.add_argument("file")
    c = sub.add_parser("clip")
    c.add_argument("file")
    c.add_argument("start", nargs="?", type=float)
    m = sub.add_parser("make")
    m.add_argument("--audio", required=True)
    m.add_argument("--pace", default="drive", choices=["drive", "flow", "slow"])
    m.add_argument("--length", type=float, default=15.0)
    m.add_argument("--variations", type=int, default=3)
    m.add_argument("--no-overlay", action="store_true")
    m.add_argument("clips", nargs="+")
    t = sub.add_parser("transition")
    t.add_argument("a", help="the clip going out")
    t.add_argument("b", help="the clip coming in")
    t.add_argument("--style", default="xray", choices=["xray", "ramp", "mosh"])
    t.add_argument("--a-out", type=float, help="source seconds A is cut at (default: its end)")
    t.add_argument("--b-in", type=float, default=0.0, help="source seconds B enters at")
    t.add_argument("--lead", type=float, default=1.5, help="seconds of A before the cut")
    t.add_argument("--tail", type=float, default=1.5, help="seconds of B after it")
    t.add_argument("--format", default="9:16", choices=["9:16", "4:5", "1:1", "16:9"])
    t.add_argument("--preview", action="store_true", help="half size, fast encode")
    t.add_argument("--no-audio", action="store_true")
    t.add_argument("--out", required=True)
    args = ap.parse_args(argv)

    if args.cmd == "serve":
        from . import server
        return server.main()

    if args.cmd == "transition":
        from . import media, transition
        a = transition.Side(str(Path(args.a).resolve()), 0.0).load()
        a.point = a.probe.duration if args.a_out is None else args.a_out
        b = transition.Side(str(Path(args.b).resolve()), args.b_in).load()
        w, h = transition.FORMATS[args.format]
        if args.preview:
            w, h = media.even(w / 2), media.even(h / 2)
        spec = transition.Spec(a, b, style=args.style, lead=args.lead, tail=args.tail, size=(w, h),
                               audio=not args.no_audio, preview=args.preview)
        print(json.dumps(transition.render(spec, Path(args.out)), indent=2))
        return 0

    from . import pipeline

    if args.cmd == "job":
        job = json.loads(Path(args.file).read_text())
        try:
            if job["kind"] == "transition":
                from .transition import run_job as fn
            elif job["kind"] == "edit":
                from .edit import run_export as fn
            elif job["kind"] == "motion":
                from .motion.jobs import run_job as fn
            elif job["kind"] == "footage":
                from .footage.desk import run_job as fn
            else:
                fn = {"draft": pipeline.run_draft, "export": pipeline.run_export, "make": pipeline.run_make}[job["kind"]]
            _emit({"event": "done", "result": fn(job, _emit)})
            return 0
        except Exception as e:   # the server shows this line to the user
            _emit({"event": "error", "message": str(e) or e.__class__.__name__,
                   "trace": traceback.format_exc()[-2000:]})
            return 1

    if args.cmd == "audio":
        info = pipeline.prep_audio(args.file)
        info.pop("peaks", None)
        info.pop("energy", None)
        info["beats"] = len(info["beats"])
        info["downbeats"] = info["downbeats"][:8]
        print(json.dumps(info, indent=2))
        return 0

    if args.cmd == "clip":
        meta = pipeline.prep_clip(args.file)
        start = meta["suggested_start"] if args.start is None else args.start
        an = pipeline.analysis_for(meta, start).to_dict()
        an.pop("curves")
        an.pop("signature")
        print(json.dumps({"suggested_start": meta["suggested_start"], "window": start, **an}, indent=2))
        return 0

    # make: prep, draft, then export every variation.
    clips = []
    for path in args.clips:
        meta = pipeline.prep_clip(path)
        clips.append({"id": meta["id"], "path": meta["path"], "start": meta["suggested_start"]})
        print(f"prepared {meta['name']}", file=sys.stderr)
    audio_path = str(Path(args.audio).resolve())
    pipeline.prep_audio(audio_path)
    with tempfile.TemporaryDirectory() as tmp:
        log = lambda e: print(e.get("label") or e.get("event"), file=sys.stderr)  # noqa: E731
        draft = pipeline.run_draft({"kind": "draft", "pace": args.pace, "audio": audio_path,
                                    "length": args.length, "variations": args.variations,
                                    "overlay": not args.no_overlay, "clips": clips, "out_dir": tmp}, log)
        done = pipeline.run_export({"kind": "export", "pace": args.pace, "audio": audio_path,
                                    "overlay": not args.no_overlay, "clips": clips, "draft_dir": tmp,
                                    "variations": [v["variation"] for v in draft["variations"]]}, log)
    print(json.dumps(done, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
