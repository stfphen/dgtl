"""Where brand kits are found. The app's own kits ship in ui/motion/kits. Another brand's kit is a
folder of the same shape outside the app, because a client's logo and fonts are theirs and never
belong in this repository:

    DGTL_KITS    a folder of kits beside the app's own    (default ~/.dgtl-studio/kits)
    DGTL_DESK    where DGTL's own tools are on this Mac    (default ~/.dgtl-studio/podcast/desk.json)

The Culture Engine's desks are brands too, and `refresh` keeps a kit here for each one, by running DGTL's
own tool (tools/brandkit.py sync) in the checkout desk.json names. Without that file, or with the Culture
Engine closed, nothing happens and the kits already here are the ones there are.

A kit made before the app learned a new way to move still draws: what it doesn't say about motion,
type, materials, light and sound is the app's own kit's. Its colours, logo, fonts and pages are its own.
ui/motion/kit.js fills a kit in the same way for the drawing.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import threading
import time
from pathlib import Path

from .. import paths
from .universe import MotionError

OWN = "dgtl"                                             # the kit a project gets when it names none
SHARED = ("type", "motion", "movements", "materials", "daylight", "sound")
NEEDS = ("id", "name", "tokens", "logo", "spark", "font", "pages", "defaultPage")
TYPES = {".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png",
         ".ttf": "font/ttf", ".otf": "font/otf", ".woff2": "font/woff2"}
FRESH = 600                                              # seconds a refresh is good for
_asked = {"at": 0.0, "run": None}
_ask_lock = threading.Lock()
_ID = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")


def built_in() -> Path:
    return paths.UI_DIR / "motion" / "kits"


def outside() -> Path:
    return Path(os.environ.get("DGTL_KITS") or Path.home() / ".dgtl-studio" / "kits").expanduser()


def folder(name: str) -> Path:
    """The kit's folder. The app's own win, so a folder outside can never stand in for one of them."""
    if _ID.fullmatch(str(name)):
        for d in (built_in() / str(name), outside() / str(name)):
            if (d / "kit.json").is_file():
                return d
    raise MotionError(f"There is no motion kit called {name}.")


def _read(d: Path) -> dict:
    try:
        k = json.loads((d / "kit.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise MotionError(f"The {d.name} kit's kit.json can't be read.") from None
    lost = [n for n in NEEDS if not (isinstance(k, dict) and k.get(n))]
    if lost or k["id"] != d.name or not isinstance(k["pages"], dict) or k["defaultPage"] not in k["pages"]:
        raise MotionError(f"The {d.name} kit isn't complete" + (f": it has no {', '.join(lost)}." if lost else ": its id or its pages are wrong."))
    return k


def read(name: str) -> dict:
    """A kit's own file, filled in from the app's kit where it is silent."""
    d = folder(name)
    k = _read(d)
    if d.parent == built_in() and name == OWN:
        return k
    own = _read(built_in() / OWN)
    for n in SHARED:
        k[n] = {**own[n], **k[n]} if n == "motion" and isinstance(k.get(n), dict) else (k.get(n) or own[n])
    return k


def _tool() -> tuple[str, Path] | None:
    """DGTL's brand kit tool on this Mac, and the Python that runs it."""
    try:
        at = json.loads(Path(os.environ.get("DGTL_DESK") or Path.home() / ".dgtl-studio" / "podcast" / "desk.json").expanduser().read_text(encoding="utf-8"))
        tool, python = Path(at["repo"]) / "tools" / "brandkit.py", Path(at["python"])
        good = tool.is_absolute() and python.is_absolute() and re.fullmatch(r"python3?(\.\d+)*", python.name) and python.is_file() and "def sync(" in tool.read_text(encoding="utf-8")
    except (OSError, ValueError, KeyError, TypeError):
        return None
    return (str(python), tool) if good else None


def _sync() -> None:
    found = _tool()
    if not found:
        return
    env = {k: v for k, v in os.environ.items() if not k.startswith("PYTHON")}
    try:
        subprocess.run([found[0], "-W", "ignore", str(found[1]), "sync"], cwd=found[1].parent.parent, env=env, stdin=subprocess.DEVNULL, capture_output=True, timeout=60)
    except (OSError, subprocess.SubprocessError):
        pass                                             # the kits already here still work


def refresh(wait: float = 0.0) -> None:
    """A kit for every Culture Engine desk, looked at again at most every ten minutes. Never says a word: a brand
    that can't be made is simply not in the list. `wait` gives it that long before carrying on without it."""
    with _ask_lock:
        run = _asked["run"]
        if not (run and run.is_alive()):
            if _asked["at"] and time.monotonic() - _asked["at"] < FRESH:
                return
            _asked["at"] = time.monotonic()
            run = _asked["run"] = threading.Thread(target=_sync, name="kits", daemon=True)
            run.start()
    run.join(wait)


def listing() -> list[dict]:
    """Every kit that can be read, the app's own first: [{id, name, own}]."""
    out, seen = [], set()
    for root in (built_in(), outside()):
        for f in sorted(root.glob("*/kit.json")) if root.is_dir() else []:
            if f.parent.name in seen:
                continue
            try:
                k = read(f.parent.name)
            except MotionError:
                continue
            seen.add(k["id"])
            out.append({"id": k["id"], "name": str(k["name"])[:60], "own": root == built_in()})
    return sorted(out, key=lambda k: (k["id"] != OWN, not k["own"], k["name"].lower()))


def file(rel: str) -> tuple[Path, str] | None:
    """A file of a kit kept outside the app, by "<kit>/<path>", for the page that draws with it."""
    name, _, rest = str(rel).partition("/")
    if not _ID.fullmatch(name) or (built_in() / name).exists():
        return None
    root = (outside() / name).resolve()
    f = (root / rest).resolve()
    if not rest or not f.is_relative_to(root) or not f.is_file() or f.suffix not in TYPES:
        return None
    return f, TYPES[f.suffix]
