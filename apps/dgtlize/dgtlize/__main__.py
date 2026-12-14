"""Command line, and the worker the server runs for each job.

    python -m dgtlize serve                       the app's local server
    python -m dgtlize job JOB.json                run a draft or export job, JSON lines out
    python -m dgtlize audio SONG.mp3              print the beat map
    python -m dgtlize clip CLIP.mov [START]       print what the analysis sees in a window
    python -m dgtlize make --audio SONG --pace drive [--length 15] [--variations 3] CLIPS...
                                                  the whole thing, no UI: drafts then exports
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
    ap = argparse.ArgumentParser(prog="dgtlize")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("serve")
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
    args = ap.parse_args(argv)

    if args.cmd == "serve":
        from . import server
        return server.main()

    from . import pipeline

    if args.cmd == "job":
        job = json.loads(Path(args.file).read_text())
        try:
            fn = pipeline.run_export if job["kind"] == "export" else pipeline.run_draft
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
