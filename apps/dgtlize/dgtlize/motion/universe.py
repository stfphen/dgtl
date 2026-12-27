"""The DGTL Universe on this Mac: the 3D cast, and the places they stand in.

The characters are drawn in code from descriptions of real people, and the town is baked from map
data under its own licences, so neither lives in this repository or in a DMG. They are copied once,
from a checkout of the DGTL Camera repository, into the data folder:

    <data>/universe/<commit>/      the files, laid out as they are over there
    <data>/universe/current.json   which commit is in use, with the names, places and credits

Only committed files are read (`git archive` of one commit), so work in progress over there never
gets in. The files are used as they are, except that addresses that start at that site's root are
made relative, because here they are served from somewhere else.

Without a pack everything else in the Motion tab works as before.
"""

from __future__ import annotations

import io
import json
import os
import posixpath
import re
import shutil
import subprocess
import tarfile
import tempfile
import time
from pathlib import Path

from .. import paths

FORMAT = 1
#: What the stage starts from. Everything these import comes along; nothing else does.
ROOTS = ["universe/cast/figure.js", "universe/cast/pose.js", "universe/sets/tower.js", "universe/sets/rental.js",
         "game/world.js", "game/sky.js", "game/props.js", "game/npcs.js", "game/cars.js", "game/home.js"]
#: Files the code loads by address rather than by import.
FOLDERS = ["game/assets", "universe/sets/tower/pics"]
DATA = ["universe/cast/cast.json", "universe/sets/places.json", "game/vendor/three.LICENSE", "CREDITS.md"]
#: Fields of a place that say which set it is. The Paint Up museums (paintings that aren't DGTL's) and
#: IDK Social Bar (a real venue that hasn't said yes) stay behind.
KINDS = {"cross": "town", "landmark": "town", "room": "room", "home": "home", "tower": "tower", "outside": "tower", "rental": "rent"}
TYPES = {".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".glb": "model/gltf-binary", ".jpg": "image/jpeg",
         ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml"}
CREDITS = {
    "town": {"screen": "Map © OpenStreetMap contributors · City of Toronto",
             "full": "Map data © OpenStreetMap contributors, available under the Open Database License (openstreetmap.org/copyright). "
                     "Contains information licensed under the Open Government Licence – Toronto."},
}

_IMPORT = re.compile(r"""(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)(['"])([^'"\n]+)\2""")
_ROOTED = re.compile(r"""(['"])(/(?:game|universe)/[^'"\n]*)\1""")


class MotionError(ValueError):
    """Said to the user as it is."""


def folder() -> Path:
    return paths.data_dir() / "universe"


def current() -> dict | None:
    """The pack in use, or None. A pack made by an older or newer importer has to be made again."""
    try:
        pack = json.loads((folder() / "current.json").read_text())
    except (OSError, ValueError):
        return None
    if pack.get("format") != FORMAT or not (folder() / str(pack.get("commit"))).is_dir():
        return None
    return pack


def shelf(pack: dict) -> dict:
    """The places to choose from. A daytime or after-hours copy of a room isn't one: the scene's time and light pick those."""
    return {k: v for k, v in pack["places"].items() if not v.get("lit")}


def picture(pack: dict, name: str) -> str | None:
    """Where the small picture of a place or one of the cast is served, if it has been drawn."""
    rel = f"{pack['commit']}/pictures/{name}.jpg"
    return f"universe/{rel}" if (folder() / rel).is_file() else None


def view() -> dict:
    """For the window: who and what there is, or where it could come from."""
    pack = current()
    if not pack:
        return {"here": False, "from": None if os.environ.get("DGTLIZE_SELF_CONTAINED") else guess()}
    return {"here": True, "commit": pack["commit"], "dated": pack["dated"], "from": guess(),
            "cast": [{"id": k, "name": v["name"], "role": v["role"], "kind": v["kind"], "picture": picture(pack, f"cast-{k}")} for k, v in pack["cast"].items()],
            "places": [{"id": k, "name": v["name"], "kind": v["kind"], "open": v["open"], "sky": v["sky"], "picture": picture(pack, k)} for k, v in shelf(pack).items()]}


def file(rel: str) -> tuple[Path, str] | None:
    """A file of a pack and its content type, for the two servers that hand them out."""
    root = folder().resolve()
    f = (root / rel).resolve()
    if not f.is_relative_to(root) or not f.is_file() or f.suffix not in TYPES:
        return None
    return f, TYPES[f.suffix]


# -- bringing it in ------------------------------------------------------------------------------------

def _git(checkout: Path, *args: str, text: bool = True):
    env = {**os.environ, "GIT_OPTIONAL_LOCKS": "0"}      # someone may be working in there
    r = subprocess.run(["git", "-C", str(checkout), *args], capture_output=True, text=text, env=env)
    if r.returncode:
        err = r.stderr if text else r.stderr.decode("utf-8", "replace")
        raise MotionError(f"git couldn't read {checkout.name}: {err.strip().splitlines()[-1] if err.strip() else args[0]}")
    return r.stdout


def _resolve(base: str, spec: str) -> str | None:
    """The file an import names, from the root of the repository. None for anything that isn't a file there."""
    if spec.startswith("/"):
        return spec.lstrip("/")
    return posixpath.normpath(posixpath.join(posixpath.dirname(base), spec)) if spec.startswith(".") else None


def _closure(read, roots: list[str]) -> dict[str, str]:
    """Every script the roots need, by path."""
    out: dict[str, str] = {}
    todo = list(roots)
    while todo:
        p = todo.pop()
        if p in out:
            continue
        out[p] = read(p)
        todo += [q for m in _IMPORT.finditer(out[p]) if (q := _resolve(p, m.group(3))) and q.endswith((".js", ".mjs"))]
    return out


def relative(path: str, code: str) -> str:
    """The script with addresses from the site's root made relative to itself."""
    here = posixpath.dirname(path)

    def to(target: str) -> str:
        rel = posixpath.relpath(target.lstrip("/"), here) + ("/" if target.endswith("/") else "")
        return rel if rel.startswith(".") else f"./{rel}"

    code = _IMPORT.sub(lambda m: f"{m[1]}{m[2]}{to(m[3])}{m[2]}" if m[3].startswith("/") else m[0], code)
    return _ROOTED.sub(lambda m: f"new URL({m[1]}{to(m[2])}{m[1]}, import.meta.url).href", code)


def _places(raw: dict) -> dict:
    out = {}
    for pid, p in raw.items():
        field = next((f for f in KINDS if f in p), None)
        if field is None:
            continue
        kind = KINDS[field]
        out[pid] = {**{k: v for k, v in p.items() if k not in ("look", "from")}, "kind": kind,
                    "about": str(p.get("look", ""))[:240], "open": field in ("cross", "landmark", "outside") or p.get("rental") in ("building", "entrance", "dock"),
                    # the town answers to the hour and the weather; the sets have a light of their own
                    "sky": kind in ("town", "home"), "credit": kind if kind in CREDITS else "town" if kind in ("room", "home") else None}
    return out


def _cast(raw: dict) -> dict:
    out = {}
    for group, kind in (("people", "person"), ("monsters", "monster")):
        for cid, c in raw.get(group, {}).items():
            out[cid] = {"name": c["name"], "role": c.get("role", ""), "kind": kind, "tint": c.get("tint", "")}
    return out


def bring(checkout: Path | str, ref: str | None = None) -> dict:
    """Copy the cast and the places in from a checkout of DGTL Camera, and put them in use."""
    src = Path(checkout).expanduser()
    if not src.is_dir():
        raise MotionError(f"There is no folder at {src}.")
    if ref is None:
        ref = "origin/main" if not subprocess.run(["git", "-C", str(src), "rev-parse", "-q", "--verify", "origin/main"], capture_output=True).returncode else "HEAD"
    commit = _git(src, "rev-parse", "--verify", f"{ref}^{{commit}}").strip()
    listed = set(_git(src, "ls-tree", "-r", "--name-only", commit).splitlines())
    missing = [p for p in [*ROOTS, *DATA] if p not in listed]
    if missing:
        raise MotionError(f"That isn't a DGTL Camera checkout, or it is laid out differently now: no {missing[0]}.")

    with tarfile.open(fileobj=io.BytesIO(_git(src, "archive", "--format=tar", commit, "game", "universe/cast", "universe/engine", "universe/sets", "CREDITS.md", text=False))) as tar:
        files = {m.name: tar.extractfile(m).read() for m in tar.getmembers() if m.isfile()}

    def read(p: str) -> str:
        if p not in files:
            raise MotionError(f"DGTL Camera needs {p}, which isn't in that commit.")
        return files[p].decode("utf-8")

    scripts = {p: relative(p, code) for p, code in _closure(read, ROOTS).items()}
    rooted = [p for p, code in scripts.items() if re.search(r"""['"`]/(?:game|universe)/""", code)]
    if rooted:
        raise MotionError(f"{rooted[0]} loads something in a way this version can't move.")
    assets = {p: b for p, b in files.items() if any(p.startswith(f"{d}/") for d in FOLDERS) and Path(p).suffix in TYPES}
    cast, places = json.loads(files["universe/cast/cast.json"]), json.loads(files["universe/sets/places.json"])
    pack = {"format": FORMAT, "commit": commit[:12], "ref": ref, "source": str(src), "brought": int(time.time()),
            "dated": _git(src, "show", "-s", "--format=%cs", commit).strip(),
            "cast": _cast(cast), "places": _places(places.get("places", places)), "credits": CREDITS}

    root = folder()
    root.mkdir(parents=True, exist_ok=True)
    tmp = Path(tempfile.mkdtemp(prefix=".bringing-", dir=root))
    try:
        for p, code in scripts.items():
            _write(tmp / p, code.encode())
        for p, b in assets.items():
            _write(tmp / p, b)
        for p in DATA:
            _write(tmp / p, files[p])
        home, old = root / pack["commit"], None
        if home.exists():
            old = root / f".old-{pack['commit']}-{os.getpid()}"
            home.rename(old)
        tmp.rename(home)
        if old:
            shutil.rmtree(old, ignore_errors=True)
    except BaseException:
        shutil.rmtree(tmp, ignore_errors=True)
        raise
    part = root / "current.json.part"
    part.write_text(json.dumps(pack, ensure_ascii=False, indent=1))
    part.replace(root / "current.json")
    for d in root.iterdir():                              # one pack is kept: it can always be brought in again
        if d.is_dir() and re.fullmatch(r"[0-9a-f]{12}", d.name) and d.name != pack["commit"]:
            shutil.rmtree(d, ignore_errors=True)
    return pack


def _write(p: Path, data: bytes) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(data)


def guess() -> str | None:
    """Where the checkout probably is, to save typing it."""
    for p in (os.environ.get("DGTLIZE_UNIVERSE", ""), "~/Code/dgtl-camera", "~/Downloads/DGTL-Camera", "~/DGTL-Camera"):
        q = Path(p).expanduser() if p else None
        if q and (q / "universe/cast/cast.json").is_file():
            return str(q)
    return None
