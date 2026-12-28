"""The folder found footage lands in, and what is owed to whom.

    <exports>/Footage/<library>/<title> <where in the film>.mp4     the clip
    <exports>/Footage/<library>/<title> <where in the film>.json    where it came from

The same facts are in the MP4's own tags, so a clip that is moved or renamed can still say whose it
is. Nothing half-made is ever in this folder: ClipVault reads it, and files are put here whole.

ClipVault is told about the folder through its own API, the way its window does it: add the folder,
scan it. That is the one thing DGTLize ever asks ClipVault to do. While it is closed the clips wait.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import threading
import time
from pathlib import Path

from .. import clipvault, media, paths

LABEL = "Found footage"
_ledger = threading.Lock()


def folder() -> Path:
    d = paths.export_dir() / "Footage"
    d.mkdir(parents=True, exist_ok=True)
    return d.resolve()                                    # ClipVault keeps real paths, so these have to match them


def workshop() -> Path:
    """Where clips are made before they are put in the folder. On the same disk, so the move is instant."""
    d = paths.data_dir() / "footage-tmp"
    d.mkdir(parents=True, exist_ok=True)
    return d


def sweep() -> None:
    """What a crash or a cancelled download left behind. All of it is ours."""
    shutil.rmtree(paths.data_dir() / "footage-tmp", ignore_errors=True)


def clock(t: float) -> str:
    t = int(t)
    return f"{t // 3600}h{t // 60 % 60:02d}m{t % 60:02d}s" if t >= 3600 else f"{t // 60}m{t % 60:02d}s"


def facts(source: str, title: str, by: str, licence: dict, page: str, credit: str, careful: str = "", a: float | None = None, b: float | None = None) -> dict:
    return {"app": "DGTLize", "kind": "footage", "title": title, "by": by, "source": source, "licence": licence, "page": page, "credit": credit,
            **({"careful": careful} if careful else {}), **({"from": round(a, 2), "to": round(b, 2)} if a is not None and b is not None else {}), "saved": time.strftime("%Y-%m-%d %H:%M")}


def tags(info: dict) -> list[str]:
    out = []
    for k, v in (("title", info["title"]), ("artist", info["by"]), ("copyright", info["licence"]["name"]), ("comment", f"Found footage: {info['credit']}")):
        out += ["-metadata", f"{k}={v}"]
    return out


def shelve(made: Path, info: dict, name: str) -> Path:
    """Put a finished clip in the folder under the next free name, its facts first."""
    into = folder() / re.sub(r'[/:\\\x00-\x1f]', " ", info["source"])
    into.mkdir(exist_ok=True)
    base = re.sub(r"\s+", " ", re.sub(r'[/:\\\x00-\x1f"*?<>|“”]', " ", name)).strip(" .")[:90].strip(" .") or "Clip"
    n = 1
    while True:
        out = into / f"{base}{f' {n}' if n > 1 else ''}.mp4"
        if not out.exists() and not out.with_suffix(".json").exists():
            break
        n += 1
    side = out.with_suffix(".json")
    side.write_text(json.dumps(info, indent=2, ensure_ascii=False), encoding="utf-8")
    try:
        try:
            os.replace(made, out)
        except OSError:                                   # the footage folder is on another disk
            half = out.with_name(f".{out.stem}.part")
            shutil.copyfile(made, half)
            os.replace(half, out)
    except OSError:
        side.unlink(missing_ok=True)
        raise
    return out


def about(path: str | Path) -> dict | None:
    """Where a clip came from, if DGTLize found it: its facts file, or its own tags once it has moved."""
    f = Path(path)
    try:
        d = json.loads(f.with_suffix(".json").read_text(encoding="utf-8"))
        if isinstance(d, dict) and d.get("kind") == "footage" and d.get("credit"):
            return d
    except (OSError, ValueError):
        pass
    if f.suffix.lower() != ".mp4":
        return None
    try:
        got = json.loads(media.run([paths.ffprobe(), "-v", "error", "-print_format", "json", "-show_entries", "format_tags", str(f)], timeout=20).stdout or b"{}")
    except (media.MediaError, OSError, ValueError):
        return None
    t = {k.lower(): v for k, v in ((got.get("format") or {}).get("tags") or {}).items()}
    said = str(t.get("comment") or "")
    if not said.startswith("Found footage: "):
        return None
    return {"kind": "footage", "title": t.get("title") or f.stem, "by": t.get("artist") or "", "credit": said[15:], "licence": {"name": t.get("copyright") or ""}}


def credits(clips: list[str]) -> list[str]:
    """One line for each film behind these clips, in the order they come."""
    out: list[str] = []
    for c in dict.fromkeys(clips):
        d = about(c)
        if d and d["credit"] not in out:
            out.append(d["credit"])
    return out


def write_credits(clips: list[str], out: Path) -> Path | None:
    rows = credits(clips)
    if not rows:
        return None
    out.write_text("Found footage in this video. Put the credits in the caption when you post it:\n\n" + "\n".join(rows)
                   + "\n\nThe licences are what each library says. Check the ones that matter to a paid job.\n", encoding="utf-8")
    return out


def listing(most: int = 200) -> list[dict]:
    """What has been saved, newest first."""
    rows = []
    for f in folder().glob("*/*.mp4"):
        try:
            d = json.loads(f.with_suffix(".json").read_text(encoding="utf-8"))
            rows.append({"path": str(f), "name": f.stem, "title": d["title"], "source": d["source"], "licence": d["licence"], "page": d["page"], "credit": d["credit"], "made": f.stat().st_mtime})
        except (OSError, ValueError, KeyError, TypeError):
            continue
    rows.sort(key=lambda r: -r["made"])
    return rows[:most]


def ours(path: str) -> Path:
    """A clip in the footage folder, or nothing: the page can only name its own."""
    f = Path(path).resolve()
    if folder() not in f.parents or not f.is_file():
        raise ValueError("That clip isn't in the footage folder any more.")
    return f


# -- ClipVault -----------------------------------------------------------------------------------------------

def _told() -> list[str]:
    try:
        got = json.loads((paths.data_dir() / "footage-in-clipvault.json").read_text())
        return [str(x) for x in got] if isinstance(got, list) else []
    except (OSError, ValueError):
        return []


def waiting() -> list[str]:
    """Clips ClipVault hasn't been seen to have. One it had and somebody took out again is not offered twice."""
    told = set(_told())
    return [str(f) for f in sorted(folder().glob("*/*.mp4")) if str(f) not in told]


def push(wait: float = 240.0) -> str:
    """Tell ClipVault. "in" once it has every clip, "closed", "none" (not on this Mac), or "busy" to try again later."""
    new = waiting()
    if not new:
        return "in"
    if not clipvault.api_up():
        return "closed" if clipvault.db_ready() else "none"
    try:
        clipvault.add_folder(str(folder()), LABEL)
        job = clipvault.scan(str(folder()))
        if not job:
            return "busy"
        end = time.monotonic() + wait
        while time.monotonic() < end and clipvault.scanning(job):
            time.sleep(0.7)
        known = {p.lower() for p in clipvault.lookup(new)}
        have = [p for p in new if p.lower() in known]
    except (OSError, ValueError, KeyError):
        return "busy"
    with _ledger:
        told = [p for p in _told() if Path(p).is_file()] + sorted(have)
        f = paths.data_dir() / "footage-in-clipvault.json"
        tmp = f.with_suffix(".tmp")
        tmp.write_text(json.dumps(sorted(set(told))))
        tmp.replace(f)
    return "in" if len(have) == len(new) else "busy"
