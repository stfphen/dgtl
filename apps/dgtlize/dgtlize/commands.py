"""One command language for everything DGTLize does.

    run(session, line, asker) -> Reply(text, data, show)

The window's buttons and chat, a terminal (`python -m dgtlize app …`, bin/dgtlize) and Claude all send
the same lines here, and they act on the same open session, so a change made one way shows up everywhere.
Every reply is a sentence or two for a person and the same facts as data for a program (--json).

The method is CLI-Anything's (github.com/HKUDS/CLI-Anything), done by hand on what was already here: commands
grouped by what they act on, the app's own engine underneath and never a copy of it, a session with undo, ways to
look before acting, and errors that say what to do next.

A line is data, never a shell: it is split into words and matched against the table below. What Claude may run is
marked in the table. It can't forget videos, delete projects or read a file or a link the person didn't type
themselves: clip names, film descriptions and articles are other people's words, and some of them could be orders.
"""

from __future__ import annotations

import argparse
import re
import shlex
import subprocess
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

from . import clipvault, edit as edit_mod, line as line_mod, pace as pace_mod, paths, sampleforge, sound as sound_mod, transition
from .footage import FootageError, library as footage_library, sources as footage_sources, youtube
from .motion import api as motion, project as P, sources as motion_sources, storyboard, writer
from .motion.project import MotionError

LENGTHS = [int(x) for x in pace_mod.LENGTHS]
PACES = {"drive": "drive", "driving": "drive", "flow": "flow", "flowing": "flow", "slow": "slow", "slowburn": "slow", "slow-burn": "slow"}
SOUNDS = {"normal": dict(sound_mod.NEUTRAL), "sped": {**sound_mod.NEUTRAL, "pitch": 3.0}, "slowed": {**sound_mod.NEUTRAL, "pitch": -3.0, "space": 0.35}}
VIEWS = ("montage", "transition", "motion", "footage")


class CommandError(ValueError):
    """The line can't be run. The message says what to do instead."""


class Unknown(CommandError):
    """Not a command at all: in the chat, that means it is something to say to Claude."""


@dataclass
class Reply:
    text: str
    data: Any = None
    show: dict | None = None            # what the window should open, if it is a window that asked


@dataclass
class Asker:
    """Who is asking. `said` is what the person typed this turn, for the things only they may name."""
    who: str = "person"                 # person | claude
    said: str = ""
    touched: dict = field(default_factory=dict)      # edit id -> the history entry this turn began with
    asked: int = 0                      # videos this turn has asked for

    def given(self, thing: str) -> bool:
        return self.who != "claude" or thing in self.said

    def count(self, n: int) -> None:
        """One message can't fill the disk, however many commands it takes."""
        if self.who == "claude" and self.asked + n > line_mod.MOST:
            raise CommandError(f"One message can ask for {line_mod.MOST} videos at most, and {self.asked} are asked for already. Tell the person, and let them ask for more.")
        self.asked += n


@dataclass
class Command:
    name: str
    use: str
    what: str
    fn: Callable
    args: Callable[[argparse.ArgumentParser], None]
    group: str
    claude: bool
    more: str = ""
    sure: Callable[[Any, argparse.Namespace], bool] | None = None      # does a typed line really mean this command?


TABLE: dict[str, Command] = {}
GROUPS = ("Videos", "Clips", "Song and settings", "Editing one video", "Motion graphics", "Footage", "The window")


class _Parser(argparse.ArgumentParser):
    use = ""

    def error(self, message: str) -> None:
        raise CommandError(f"{message[:1].upper()}{message[1:]}. Use: {self.use}")


def command(name: str, use: str, what: str, group: str, claude: bool = True, args: Callable = lambda p: None, more: str = "", sure: Callable | None = None):
    def deco(fn):
        TABLE[name] = Command(name, use, what, fn, args, group, claude, more, sure)
        return fn
    return deco


def words_of(line: str) -> list[str]:
    try:
        return shlex.split(line)
    except ValueError:                   # "don't" has one quote
        return line.split()


def match(words: list[str]) -> tuple[Command, list[str]] | None:
    low = [w.lower() for w in words[:2]]
    for n in (2, 1):
        c = TABLE.get(" ".join(low[:n])) if len(low) >= n else None
        if c:
            return c, words[n:]
    return None


def parse(line: str) -> tuple[Command, argparse.Namespace]:
    line = line.strip()
    words = words_of(line[1:] if line.startswith("/") else line)
    if not words:
        raise Unknown("Type a command, or help to see them all.")
    got = match(words)
    if not got:
        raise Unknown(f"There is no command called {words[0]}. Type help to see them all.")
    c, rest = got
    p = _Parser(prog=c.name, add_help=False, allow_abbrev=False)
    p.use = c.use
    c.args(p)
    return c, p.parse_args(rest)


def _nums(tokens: list[str]) -> bool:
    return all(re.fullmatch(r"#?[\d,#-]+|all", t.lower()) for t in tokens)


def reads(session, line: str) -> str | None:
    """The command a typed line is, or None when it is something to say to Claude: "edit 3" is a command, "edit the third
    one so it's faster" isn't. A slash always means a command."""
    line = line.strip()
    if not line:
        return None
    if line.startswith("/"):
        return line[1:]
    try:
        c, a = parse(line)
        if re.search(r"(^|\s)--\w", line) or not c.sure or c.sure(session, a):
            return line
    except Unknown:
        pass
    except CommandError:
        if re.search(r"(^|\s)--\w", line):                # flags: it was meant as a command, so let it say what is wrong
            return line
    return loose(line)


# `make 10 slow 30 second videos` needs no thinking about. Anything this doesn't know every word of goes to Claude.
_COUNT = {w: i for i, w in enumerate("zero one two three four five six seven eight nine ten eleven twelve".split())} | {"a": 1, "an": 1, "fifteen": 15, "twenty": 20, "thirty": 30, "fifty": 50, "dozen": 12}
_FILL = set("me some of the videos video reels reel tiktoks tiktok montages montage please more at in with long pace paced version versions variation variations and burn from my clips these to it for".split())


def loose(line: str) -> str | None:
    words = re.findall(r"[a-z0-9]+", line.lower())
    if not words or words[0] not in ("make", "create", "cut") or re.search(r"[^\w\s,.!-]", line):
        return None
    count, pace, length, quality = None, [], [], None
    i = 1
    while i < len(words):
        w, nxt = words[i], words[i + 1] if i + 1 < len(words) else ""
        num = int(w) if w.isdigit() else _COUNT.get(w)
        if m := re.fullmatch(r"(\d+)s(ec)?", w):
            length.append(int(m[1]))
        elif num is not None and nxt in ("s", "sec", "secs", "second", "seconds"):
            length.append(num)
            i += 1
        elif num is not None:
            if count is not None:
                return None
            count = num
        elif w in PACES:
            pace.append(PACES[w])
        elif w in ("quick", "rough"):
            quality = "--quick"
        elif w == "full" and nxt in ("size", "quality"):
            quality, i = "--full", i + 1
        elif w not in _FILL:
            return None
        i += 1
    if not (count or pace or length) or any(x not in LENGTHS for x in length):
        return None
    return " ".join(["make", *([str(count)] if count else []), *([f"--pace {','.join(pace)}"] if pace else []),
                     *([f"--length {','.join(map(str, length))}"] if length else []), *([quality] if quality else [])])


def run(session, line: str, asker: Asker | None = None) -> Reply:
    asker = asker or Asker()
    c, a = parse(line)
    if asker.who == "claude" and not c.claude:
        raise CommandError(f"Only the person can do that. Tell them to type: {c.name}")
    from .server import ApiError
    try:
        r = c.fn(session, a, asker)
        if r.show:
            session.point(r.show)               # the open window goes there, wherever the command came from
        return r
    except (ApiError, line_mod.LineError, edit_mod.EditError, MotionError, FootageError, clipvault.Unavailable) as e:
        raise CommandError(str(e)) from None


# -- small helpers ------------------------------------------------------------------------------------

def _s(n: int, word: str) -> str:
    return f"{n} {word}{'' if n == 1 else 's'}"


def _clock(t: float) -> str:
    return f"{int(t) // 60}:{int(t) % 60:02d}"


def _numbers(tokens: list[str], every: list[int], what: str) -> list[int]:
    """3 5-8 all → numbers, in order, each once."""
    out: list[int] = []
    for t in ",".join(tokens).split(","):
        t = t.strip().lstrip("#")
        if not t:
            continue
        if t == "all":
            out += every
        elif m := re.fullmatch(r"(\d+)(?:-(\d+))?", t):
            out += range(int(m[1]), int(m[2] or m[1]) + 1)
        else:
            raise CommandError(f"{t} isn't a {what} number.")
    out = list(dict.fromkeys(out))
    if not out:
        raise CommandError(f"Say which {what}: a number, a range like 3-6, or all.")
    if len(out) > 1000 or [n for n in out if n not in every]:
        raise CommandError(f"There is no {what} {next(n for n in out if n not in every)}.")
    return out


def _list(value: str | None, allowed: Callable[[str], Any], what: str) -> list:
    out = [allowed(x.strip().lower()) for x in (value or "").split(",") if x.strip()]
    if None in out:
        raise CommandError(what)
    return list(dict.fromkeys(out))


def _paces(value: str | None) -> list[str]:
    return list(pace_mod.PACES) if value == "all" else _list(value, PACES.get, "Pace is drive, flow or slow (or all).")


def _lengths(value: str | None) -> list[int]:
    return _list(value, lambda x: int(x.rstrip("s")) if x.rstrip("s").isdigit() and int(x.rstrip("s")) in LENGTHS else None, f"Length is one of {', '.join(map(str, LENGTHS))} seconds.")


def _file(asker: Asker, raw: str, what: str) -> str:
    if not asker.given(raw):
        raise CommandError(f"Only the person can name a file. Ask them to type or drop the {what}.")
    p = Path(raw).expanduser()
    if not p.exists():
        raise CommandError(f"There is nothing at {raw}.")
    return str(p)


def _is_path(t: str) -> bool:
    return t.startswith(("/", "~", "./", "../"))


# -- videos ---------------------------------------------------------------------------------------------

STATE = {"waiting": "waiting", "running": "being made", "done": "made", "failed": "failed", "cancelled": "cancelled"}


def _row(it: dict) -> str:
    state = {"quick": "quick look", "full": "finished"}.get(it.get("have"), "made") if it["state"] == "done" else STATE[it["state"]]
    if it["state"] == "running":
        state = f"being made, {round(100 * it['progress'])}%"
    return f"{it['n']}. {it['name']}: {state}{', ' + it['label'].lower() if it['state'] == 'waiting' and it.get('label') else ''}{'. ' + it['error'] if it.get('error') else ''}"


def _left(session) -> str:
    s = session.line.left()
    return f", about {_clock(s)} left" if s else ""


@command("make", "make [HOW MANY] [--pace drive,flow,slow|all] [--length 10,15,30,60] [--song NAME] [--quick|--full] [--name TEXT]", "make montages from the clips on the board, cut to the song", "Videos",
         args=lambda p: (p.add_argument("count", nargs="?", type=int), p.add_argument("--each", type=int), p.add_argument("--pace"), p.add_argument("--length"), p.add_argument("--song", action="append", default=[]),
                         p.add_argument("--quick", action="store_true"), p.add_argument("--full", action="store_true"), p.add_argument("--name", default=""), p.add_argument("--project")),
         more="HOW MANY is the total, shared over every pace, length and song asked for; --each N makes N of each kind instead. --quick makes small, fast ones to choose from (then `finish`). Up to 100 at a time.")
def _make(session, a, asker) -> Reply:
    s = session.settings
    paces, lengths = _paces(a.pace) or [s["pace"]], _lengths(a.length) or [s["length"]]
    pairs = [(p, n) for p in paces for n in lengths]
    songs = [line_mod.song_from(_song_path(x, asker), s) for x in a.song] if a.song else [line_mod.song_of(session.audio, s)]
    ways = len(pairs) * len(songs)
    count = a.each * ways if a.each else a.count or max(s["count"], ways)
    asker.count(max(0, count))
    quick = a.quick or (s["quality"] == "quick" and not a.full)
    its = session.line.make(count, session.recipe_clips(), songs, pairs, overlay=s["overlay"], quick=quick, name=a.name.strip()[:60], project=_project(a.project) or s.get("project"))
    mix: dict[str, int] = {}
    for it in its:
        k = it["name"].rsplit(" v", 1)[0]
        mix[k] = mix.get(k, 0) + 1
    ns = [it["n"] for it in its]
    span = f"{ns[0]}" if len(ns) == 1 else f"{ns[0]} to {ns[-1]}"
    held = " The queue is paused, so type queue resume to start." if session.line.paused else ""
    return Reply(f"Making {_s(len(its), 'quick look' if quick else 'video')}: {', '.join(f'{v} {k}' if len(mix) > 1 else k for k, v in mix.items())}. {'Number' if len(ns) == 1 else 'Numbers'} {span}{_left(session)}.{held}",
                 {"numbers": ns, "quick": quick, "mix": mix})


def _project(v: str | None) -> str | None:
    from .server import _project_name
    return _project_name(v) if v else None


@command("videos", "videos [--state waiting|made|quick|full|failed]", "list the videos, newest first, with their numbers", "Videos",
         args=lambda p: p.add_argument("--state", choices=["waiting", "made", "quick", "full", "failed"]))
def _videos(session, a, asker) -> Reply:
    test = {"waiting": lambda i: i["state"] in line_mod.OPEN, "made": lambda i: i["state"] == "done", "quick": lambda i: i.get("have") == "quick", "full": lambda i: i.get("have") == "full",
            "failed": lambda i: i["state"] == "failed", None: lambda i: True}[a.state]
    v = session.line.view()
    rows = [i for i in v["items"] if test(i)]
    if not rows:
        return Reply("No videos yet. Type make 5 to start." if a.state is None else "None.", {"videos": []})
    more = f"\nand {len(rows) - 30} more" if len(rows) > 30 else ""
    return Reply("\n".join(_row(i) for i in rows[:30]) + more, {"videos": rows})


def _pick(session, tokens: list[str], test: Callable[[dict], bool], what: str) -> list[int]:
    if [t.lower() for t in tokens] == ["all"]:
        ns = [i["n"] for i in session.line.items if test(i)]
        if not ns:
            raise CommandError(f"There are no {what}.")
        return ns
    return _numbers(tokens, [i["n"] for i in session.line.items], "video")


_many = {"args": lambda p: p.add_argument("which", nargs="+"), "sure": lambda s, a: _nums(a.which)}


@command("finish", "finish NUMBERS|all", "make quick looks into full-size videos, the same cut", "Videos", **_many)
def _finish(session, a, asker) -> Reply:
    ns = _pick(session, a.which, lambda i: i["kind"] == "montage" and i.get("have") == "quick" and i["state"] == "done", "quick looks to finish")
    its = session.line.finish(ns)
    return Reply(f"Finishing {_s(len(its), 'video')} at full size{_left(session)}.", {"numbers": ns})


@command("retry", "retry NUMBERS|all", "try failed or cancelled videos again", "Videos", **_many)
def _retry(session, a, asker) -> Reply:
    bad = session.line.failed()
    ns = _pick(session, a.which, lambda i: i["n"] in bad, "failed videos")
    return Reply(f"Trying {_s(len(session.line.retry(ns)), 'video')} again.", {"numbers": ns})


@command("cancel", "cancel NUMBERS|all", "take videos out of the queue", "Videos", **_many)
def _cancel(session, a, asker) -> Reply:
    ns = _pick(session, a.which, lambda i: i["state"] in line_mod.OPEN, "videos waiting")
    n = session.line.cancel(ns)
    return Reply(f"Cancelled {_s(n, 'video')}." if n else "Nothing to cancel: they were already made.", {"cancelled": n})


@command("queue", "queue [pause|resume]", "what is being made and waiting; pause it or go on", "Videos",
         args=lambda p: p.add_argument("do", nargs="?", choices=["pause", "resume"]))
def _queue(session, a, asker) -> Reply:
    if a.do:
        session.line.pause(a.do == "pause")
    v = session.line.view()
    todo = [i for i in v["items"][::-1] if i["state"] in line_mod.OPEN]
    head = "Paused. The video being made now will finish." if v["paused"] and v["running"] else "Paused." if v["paused"] else ""
    if not todo:
        return Reply(f"{head} The queue is empty.".strip(), v)
    return Reply("\n".join([*([head] if head else []), f"{v['running']} being made, {v['waiting']} waiting{_left(session)}.", *(_row(i) for i in todo[:12]), *([f"and {len(todo) - 12} more"] if len(todo) > 12 else [])]), {**v, "items": todo})


@command("show", "show NUMBER", "play a video in the window", "Videos", args=lambda p: p.add_argument("n", type=int))
def _show(session, a, asker) -> Reply:
    it = session.line.find(a.n)
    if not it.get("file"):
        raise CommandError(f"Video {a.n} isn't made yet.")
    session.update_settings({"advanced": False})         # the videos are on the simple screen
    return Reply(f"{_row(it)}.\n{it['file']}", dict(it), {"video": a.n})


@command("forget", "forget NUMBERS", "take videos off the list. Finished files stay in the export folder", "Videos", claude=False, **_many)
def _forget(session, a, asker) -> Reply:
    ns = _pick(session, a.which, lambda i: i["state"] not in line_mod.OPEN, "finished videos")
    return Reply(f"Took {_s(session.line.forget(ns), 'video')} off the list. Finished files are still in the export folder.", {"numbers": ns})


@command("folder", "folder [NUMBER]", "show the export folder, or one video, in Finder", "Videos", claude=False, args=lambda p: p.add_argument("n", nargs="?", type=int))
def _folder(session, a, asker) -> Reply:
    f = Path(session.line.find(a.n).get("file") or "") if a.n else paths.export_dir()
    if not f.exists() or a.n and paths.export_dir() not in f.parents:
        raise CommandError("That one isn't a finished file yet." if a.n else "The export folder isn't there.")
    subprocess.run(["open", str(f)] if f.is_dir() else ["open", "-R", str(f)], check=False)
    return Reply(str(f), {"path": str(f)})


# -- clips ------------------------------------------------------------------------------------------------

@command("clips", "clips", "the clips on the board, with their numbers", "Clips")
def _clips(session, a, asker) -> Reply:
    rows = [{"number": i, "id": c["id"], "name": c["name"], "status": c.get("status"), "seconds": c.get("duration"), "from": c.get("start"), "error": c.get("error"), "tags": sorted({t for v in ((c.get("vault") or {}).get("tags") or {}).values() for t in v})
             if isinstance((c.get("vault") or {}).get("tags"), dict) else []} for i, c in enumerate(session.clips, 1)]
    if not rows:
        return Reply("The board is empty. Drop clips on the window, or type clips find and some words.", {"clips": []})
    say = lambda r: f"{r['number']}. {r['name']}" + (f" ({r['seconds']:.0f} s)" if r["seconds"] else "") + ({"ready": "", "error": f": {r['error']}", "missing": ": the file has moved"}.get(r["status"], ": being read"))      # noqa: E731
    return Reply("\n".join(map(say, rows)), {"clips": rows})


def _search(session, words: str, count: int, skip: set[str] = frozenset()) -> list[dict]:
    got = clipvault.browse(q=words, connected=True, limit=min(200, count * 3 + len(skip)))
    # ClipVault keeps every app's finished videos too (its App exports folder). They are not footage to cut from.
    rows = [x for x in got["items"] if x["online"] and x["path"].lower() not in skip and "/movies/clipvault/" not in x["path"].lower()][:count]
    for x in got["items"]:
        session.found[x["id"][:8]] = x["id"]
    return rows


def _asset(session, t: str) -> str:
    t = t.lower()
    full = t if re.fullmatch(r"[0-9a-f]{32}", t) else session.found.get(t[:8]) if re.fullmatch(r"[0-9a-f]{8,}", t) else None
    if not full:
        raise CommandError(f"{t} isn't a clip from ClipVault. Look it up again with clips find.")
    return full


@command("clips find", "clips find WORDS [--count 12]", "search ClipVault. Each result has an id for clips add", "Clips",
         args=lambda p: (p.add_argument("words", nargs="+"), p.add_argument("--count", type=int, default=12)))
def _clips_find(session, a, asker) -> Reply:
    rows = _search(session, " ".join(a.words), max(1, min(a.count, 50)))
    if not rows:
        return Reply("ClipVault has nothing like that on a connected drive. Try fewer words, or footage find to look in the open libraries.", {"found": []})
    out = [{"id": x["id"][:8], "name": x["name"], "seconds": x["duration"], "about": x["summary"][:120], "tags": x["tags"][:8]} for x in rows]
    return Reply("\n".join(f"{x['id']}  {x['name']} ({x['seconds'] or 0:.0f} s){': ' + x['about'] if x['about'] else ''}" for x in out), {"found": out})


@command("clips add", "clips add IDS | --find WORDS [--count 10] | FILES", "put clips on the board: ids from clips find, the best matches for some words, or files", "Clips",
         args=lambda p: (p.add_argument("what", nargs="*"), p.add_argument("--find", nargs="+"), p.add_argument("--count", type=int, default=10)),
         sure=lambda s, a: all(_is_path(t) or t.lower()[:8] in s.found for t in a.what))
def _clips_add(session, a, asker) -> Reply:
    files = [_file(asker, t, "clips") for t in a.what if _is_path(t)]
    ids = [_asset(session, t) for t in a.what if not _is_path(t)]
    if a.find:
        rows = _search(session, " ".join(a.find), max(1, min(a.count, paths.MAX_CLIPS)), {c["path"].lower() for c in session.clips})
        if not rows:
            raise CommandError(f"ClipVault has nothing new for {' '.join(a.find)} on a connected drive.")
        ids += [x["id"] for x in rows]
    if not files and not ids:
        raise CommandError(f"Say what to add. Use: {TABLE['clips add'].use}")
    got = {"added": 0, "skipped": [], "audio": None}
    for res in ([session.add_clips(files)] if files else []) + ([session.import_from_vault(ids)] if ids else []):
        got = {"added": got["added"] + res["added"], "skipped": got["skipped"] + res["skipped"], "audio": got["audio"] or res["audio"]}
    left = "".join(f"\nLeft out {x['name']}: {x['why']}." for x in got["skipped"][:5])
    return Reply(f"Added {_s(got['added'], 'clip')}{' and the song ' + got['audio'] if got['audio'] else ''}. The board has {len(session.clips)}.{left}", got)


@command("clips remove", "clips remove NUMBERS", "take clips off the board. clips undo puts them back", "Clips", **_many)
def _clips_remove(session, a, asker) -> Reply:
    ns = _numbers(a.which, list(range(1, len(session.clips) + 1)), "clip")
    session.keep_board()
    for cid in [session.clips[n - 1]["id"] for n in ns]:
        session.remove_clip(cid)
    return Reply(f"Took {_s(len(ns), 'clip')} off. The board has {len(session.clips)}.", {"left": len(session.clips)})


@command("clips clear", "clips clear", "empty the board. clips undo puts it back", "Clips")
def _clips_clear(session, a, asker) -> Reply:
    n = len(session.clips)
    session.keep_board()
    session.clear_clips()
    return Reply(f"Cleared {_s(n, 'clip')}. Type clips undo to put {'it' if n == 1 else 'them'} back.", {"cleared": n})


@command("clips undo", "clips undo", "put back the clips last taken off", "Clips")
def _clips_undo(session, a, asker) -> Reply:
    n = session.restore_board()
    if not n:
        raise CommandError("There is nothing to put back.")
    return Reply(f"Put {_s(n, 'clip')} back.", {"back": n})


# -- song and settings ----------------------------------------------------------------------------------------

def _names_song(t: str) -> bool:
    return t in ("", "remove") or _is_path(t) or any(t.lower() in f"{x['file']} {x['name']}".lower() for x in sampleforge.exports())


def _song_path(t: str, asker: Asker) -> str:
    if _is_path(t):
        return _file(asker, t, "song")
    rows, low = sampleforge.exports(), t.lower()
    hit = next((x for x in rows if low in (x["file"].lower(), x["name"].lower())), None) or next((x for x in rows if low in x["name"].lower()), None)
    if not hit:
        raise CommandError(f"Sample Forge has no loop called {t}. Type songs to see them.")
    return hit["path"]


@command("songs", "songs [WORDS]", "the loops exported from Sample Forge", "Song and settings", args=lambda p: p.add_argument("words", nargs="*"))
def _songs(session, a, asker) -> Reply:
    q = " ".join(a.words).lower()
    rows = [{k: x[k] for k in ("name", "tempo", "mood", "key", "seconds")} for x in sampleforge.exports() if q in f"{x['name']} {x['mood']}".lower()][:30]
    if not rows:
        return Reply("Sample Forge has no loops like that.", {"songs": []})
    return Reply("\n".join(f"{x['name']}" + "".join(f", {v}" for v in (f"{x['tempo']:.0f} BPM" if x["tempo"] else "", x["mood"], x["key"]) if v) for x in rows), {"songs": rows})


@command("song", "song [NAME|FILE|remove]", "the song on the board, or use another: a Sample Forge loop by name, or a file", "Song and settings", args=lambda p: p.add_argument("what", nargs="*"), sure=lambda s, a: _names_song(" ".join(a.what)))
def _song(session, a, asker) -> Reply:
    t = " ".join(a.what)
    if t == "remove":
        session.remove_audio()
        return Reply("Removed the song.", {"song": None})
    if t:
        session.set_audio(_song_path(t, asker))
        return Reply(f"Using {session.audio['name']}. Finding its beat now.", {"song": session.audio["name"]})
    s = session.audio
    if not s:
        return Reply("There is no song yet. Drop one on the window, or type songs to see Sample Forge's loops.", {"song": None})
    return Reply(_song_line(s), {k: s.get(k) for k in ("name", "status", "bpm", "duration", "drop", "error")})


def _song_line(s: dict) -> str:
    return f"{s['name']}, {s['bpm']:.0f} BPM, {_clock(s['duration'])}" if s.get("status") == "ready" else f"{s['name']}, {s.get('error') or 'finding its beat'}"


@command("sound", "sound [normal|sped|slowed] [pitch=N] [space=N] …", "change how the song sounds", "Song and settings", args=lambda p: p.add_argument("what", nargs="*"),
         sure=lambda s, a: all("=" in t or t in SOUNDS for t in a.what), more="Controls: pitch in semitones (the tempo moves with it), tone, space, echo, drive, crush, width.")
def _sound(session, a, asker) -> Reply:
    new: dict = {}
    for t in a.what:
        k, eq, v = t.partition("=")
        if not eq and k in SOUNDS:
            new.update(SOUNDS[k])
        elif eq and k in sound_mod.NEUTRAL and re.fullmatch(r"[+-]?\d*\.?\d+", v):
            new[k] = float(v)
        else:
            raise CommandError(f"Use: {TABLE['sound'].use}")
    if new:
        session.update_settings({"sound": new})
    now = {k: v for k, v in session.settings["sound"].items() if v != sound_mod.NEUTRAL[k]}
    return Reply("Sound: " + (", ".join(f"{k} {v:g}" for k, v in now.items()) or "as it is") + ".", session.settings["sound"])


@command("set", "set [pace=drive|flow|slow] [length=10|15|30|60] [count=N] [quality=quick|full] [visualiser=on|off] [start=SECONDS|auto] [project=NAME|none]", "what make uses when a line doesn't say", "Song and settings",
         args=lambda p: p.add_argument("what", nargs="*"), sure=lambda s, a: all("=" in t for t in a.what))
def _set(session, a, asker) -> Reply:
    new: dict = {}
    for t in a.what:
        k, eq, v = t.partition("=")
        k, low = k.lower(), v.strip().lower()
        if k == "pace" and low in PACES:
            new["pace"] = PACES[low]
        elif k == "length" and _lengths(low):
            new["length"] = _lengths(low)[0]
        elif k == "count" and low.isdigit() and 1 <= int(low) <= line_mod.MOST:
            new["count"] = int(low)
        elif k == "quality" and low in ("quick", "full"):
            new["quality"] = low
        elif k in ("visualiser", "visualizer") and low in ("on", "off"):
            new["overlay"] = low == "on"
        elif k == "start" and (low == "auto" or re.fullmatch(r"\d+(\.\d+)?", low)):
            new["audio_start"] = None if low == "auto" else float(low)
        elif k == "project" and eq:
            new["project"] = None if low in ("", "none") else v
        else:
            raise CommandError(f"Use: {TABLE['set'].use}")
    if new:
        session.update_settings(new)
    return Reply(_settings_line(session), {k: session.settings[k] for k in ("pace", "length", "count", "quality", "overlay", "audio_start", "project")})


def _settings_line(session) -> str:
    s = session.settings
    return (f"{pace_mod.get(s['pace']).name}, {s['length']} s, {_s(s['count'], 'video')} at a time, {'quick looks' if s['quality'] == 'quick' else 'full size'}, visualiser {'on' if s['overlay'] else 'off'}"
            f"{', project ' + s['project'] if s.get('project') else ''}.")


@command("status", "status", "the board, the song, the settings and the queue at a glance", "Song and settings")
def _status(session, a, asker) -> Reply:
    v = session.line.view()
    busy = sum(c.get("status") in ("queued", "preparing") for c in session.clips)
    e = session.edits.get(session.edit_id or "")
    done = [i for i in v["items"] if i["state"] == "done"]
    quick = sum(i.get("have") == "quick" for i in done)
    rows = [f"Board: {_s(len(session.clips), 'clip')}{f' ({busy} being read)' if busy else ''}.", f"Song: {_song_line(session.audio) if session.audio else 'none yet'}.", f"Settings: {_settings_line(session)}",
            f"Queue: {v['running']} being made, {v['waiting']} waiting{_left(session)}{', paused' if v['paused'] else ''}.", f"Videos: {len(done)} made{f', {quick} of them quick looks' if quick else ''}."]
    if e:
        rows.append(f"Open in the editor: {e['name']}, {_s(len(e['segments']), 'shot')}.")
    return Reply("\n".join(rows), {"clips": len(session.clips), "reading": busy, "song": session.audio and session.audio.get("name"), "settings": {k: v2 for k, v2 in session.settings.items() if k != "sound"},
                                   "queue": {k: v[k] for k in ("paused", "waiting", "running", "left")}, "made": len(done), "quick": quick, "edit": e and e["name"]})


# -- editing one video --------------------------------------------------------------------------------------------

def _open(session) -> dict:
    e = session.edits.get(session.edit_id or "")
    if not e:
        raise CommandError("No video is open for editing. Type edit and its number first.")
    return e


def _shots_text(e: dict) -> str:
    return "\n".join(f"{i}. {s['f0'] / e['fps']:.2f} s, for {(s['f1'] - s['f0']) / e['fps']:.2f} s: {s['name']} from {s['src']:.1f} s" + (f" at {s['rate']:g}x" if s["rate"] != 1 else "") + (" (the drop)" if s.get("drop") else "") for i, s in enumerate(e["segments"], 1))


def _shots_data(e: dict) -> dict:
    return {"edit": e["id"], "name": e["name"], "length": e["length"], "shots": [{"number": i, "at": round(s["f0"] / e["fps"], 3), "seconds": round((s["f1"] - s["f0"]) / e["fps"], 3), "clip": s["name"], "from": s["src"], "speed": s["rate"]} for i, s in enumerate(e["segments"], 1)]}


@command("edit", "edit NUMBER|NAME", "open a video for editing: a montage by its number, or a saved edit by name", "Editing one video",
         args=lambda p: p.add_argument("what", nargs="+"), sure=lambda s, a: _nums(a.what) or " ".join(a.what).lower() in {e["name"].lower() for e in s.edits.values()})
def _edit(session, a, asker) -> Reply:
    t = " ".join(a.what)
    if t.lstrip("#").isdigit():
        draft, it = session.line.recipe_of(int(t.lstrip("#")))
        e = session.open_made(draft, it)
    else:
        rows = sorted(session.edits.values(), key=lambda x: -x.get("updated", 0))
        hit = next((x for x in rows if x["name"].lower() == t.lower()), None) or next((x for x in rows if t.lower() in x["name"].lower()), None)
        if not hit:
            raise CommandError(f"There is no edit called {t}. Type edits to see them.")
        session.open_edit({"id": hit["id"]})
        e = hit
    return Reply(f"{e['name']} is open, {_s(len(e['segments']), 'shot')}.\n{_shots_text(e)}", _shots_data(e), {"editor": True})


@command("edits", "edits", "the saved edits", "Editing one video")
def _edits(session, a, asker) -> Reply:
    rows = [{"name": e["name"], "length": e["length"], "shots": len(e["segments"]), "open": e["id"] == session.edit_id} for e in sorted(session.edits.values(), key=lambda x: -x.get("updated", 0))]
    return Reply("\n".join(f"{r['name']}, {_s(r['shots'], 'shot')}, {r['length']:g} s{' (open)' if r['open'] else ''}" for r in rows) or "No edits yet. Type edit and a video's number.", {"edits": rows})


@command("shots", "shots", "the shots of the open edit, with their numbers", "Editing one video")
def _shots(session, a, asker) -> Reply:
    e = _open(session)
    return Reply(f"{e['name']}\n{_shots_text(e)}", _shots_data(e))


def _shot_args(p) -> None:
    p.add_argument("n", type=int)
    p.add_argument("do", choices=["replace", "remove", "speed", "from", "cut", "split", "move", "swap", "frame"])
    p.add_argument("to", nargs="?")
    p.add_argument("--find", nargs="+")
    p.add_argument("--clip", type=int)
    p.add_argument("--free", action="store_true")


def _num(v: str | None, what: str) -> float:
    try:
        return float(v)             # type: ignore[arg-type]
    except (TypeError, ValueError):
        raise CommandError(what) from None


@command("shot", "shot N replace ID|--find WORDS|--clip BOARD NUMBER · shot N remove · shot N speed 0.5|1|1.5|2 · shot N from SECONDS · shot N cut SECONDS · shot N split [SECONDS] · shot N move N · shot N swap N · shot N frame left|centre|right|0-1",
         "change one shot of the open edit", "Editing one video", args=_shot_args, sure=lambda s, a: a.do != "replace" or not a.to or _is_path(a.to) or a.to.lower()[:8] in s.found,
         more="`from` picks the moment of the clip the shot starts at. `cut` moves where the shot begins in the video and `split` cuts it in two there; both land on the nearest beat unless --free.")
def _shot(session, a, asker) -> Reply:
    e = _open(session)
    segs = e["segments"]
    if not 1 <= a.n <= len(segs):
        raise CommandError(f"{e['name']} has {_s(len(segs), 'shot')}.")
    s, op = segs[a.n - 1], {"key": segs[a.n - 1]["key"]}

    def frame(sec: float) -> int:
        f = round(sec * e["fps"])
        return f if a.free or not e["beats"] else min(e["beats"], key=lambda b: abs(b - f))

    def other() -> dict:
        n = int(_num(a.to, "Say which shot."))
        if not 1 <= n <= len(segs):
            raise CommandError(f"{e['name']} has {_s(len(segs), 'shot')}.")
        return {"to": n - 1, "with": segs[n - 1]["key"]}
    if a.do == "replace":
        op |= {"op": "replace"}
        if a.clip:
            _numbers([str(a.clip)], list(range(1, len(session.clips) + 1)), "clip")
            op["clip"] = session.clips[a.clip - 1]["id"]
        elif a.find:
            here = e["clips"].get(s["clip"]) or {}            # any clip but the one already in this shot
            rows = _search(session, " ".join(a.find), 1, {str(here.get("path", "")).lower()})
            if not rows:
                raise CommandError(f"ClipVault has no other clip for {' '.join(a.find)} on a connected drive.")
            op["asset"] = rows[0]["id"]
        elif a.to:
            op.update({"path": _file(asker, a.to, "clip")} if _is_path(a.to) else {"asset": _asset(session, a.to)})
        else:
            raise CommandError("Say what to put there: an id from clips find, --find WORDS, or --clip and a board number.")
    elif a.do == "remove":
        op["op"] = "remove"
    elif a.do == "speed":
        op |= {"op": "set", "rate": _num(a.to, "Speed is 0.5, 1, 1.5 or 2.")}
    elif a.do == "from":
        op |= {"op": "slip", "src": _num(a.to, "Say the second of the clip to start at.")}
    elif a.do == "cut":
        op |= {"op": "roll", "f": frame(_num(a.to, "Say the second the shot should start at."))}
    elif a.do == "split":
        op |= {"op": "split", "f": frame(_num(a.to, "Say the second to split at.") if a.to else (s["f0"] + s["f1"]) / 2 / e["fps"])}
    elif a.do in ("move", "swap"):
        op |= {"op": a.do, **other()}
    else:
        x = {"left": 0.0, "centre": 0.5, "center": 0.5, "right": 1.0}.get(str(a.to).lower())
        op |= {"op": "set", "crop_x": _num(a.to, "Frame is left, centre, right, or a number from 0 to 1.") if x is None else x}
    _change(session, e, op, asker)
    return Reply(f"Done. {e['name']} has {_s(len(e['segments']), 'shot')}.\n{_shots_text(e)}", _shots_data(e))


def _change(session, e: dict, op: dict, asker: Asker) -> None:
    said = session.edit_error
    before = list(map(id, e["undo"]))
    session.change_edit(e["id"], op)
    end = time.monotonic() + 120
    while op["op"] == "replace" and op["key"] in session.edit_pending.get(e["id"], {}):        # the new clip is read first
        if time.monotonic() > end:
            raise CommandError("The new clip is still being read. It goes in when it is ready.")
        time.sleep(0.1)
    if op["op"] == "replace" and session.edit_error and session.edit_error is not said:
        raise CommandError(session.edit_error["text"])
    new = [x for x in e["undo"] if id(x) not in before]
    if new and op["op"] not in ("undo", "redo"):
        asker.touched.setdefault(e["id"], new[0])


@command("undo", "undo", "take back the last change to the open edit", "Editing one video")
def _undo(session, a, asker) -> Reply:
    e = _open(session)
    _change(session, e, {"op": "undo"}, asker)
    return Reply(f"Undone.\n{_shots_text(e)}", _shots_data(e))


@command("redo", "redo", "put back what undo took", "Editing one video")
def _redo(session, a, asker) -> Reply:
    e = _open(session)
    _change(session, e, {"op": "redo"}, asker)
    return Reply(f"Redone.\n{_shots_text(e)}", _shots_data(e))


@command("export", "export", "make the open edit as a full-size video", "Editing one video")
def _export(session, a, asker) -> Reply:
    it = session.line_edit(_open(session)["id"])
    return Reply(f"Exporting {it['name']} as video {it['n']}.", {"numbers": [it["n"]]})


@command("transition", "transition CLIP CLIP [--style xray|ramp|mosh]", "one board clip into another through a designed move, as a clip of its own", "Editing one video",
         args=lambda p: (p.add_argument("a", type=int), p.add_argument("b", type=int), p.add_argument("--style", default=transition.DEFAULT, choices=list(transition.STYLES)), p.add_argument("--format", default="9:16", choices=list(transition.FORMATS))))
def _transition(session, a, asker) -> Reply:
    _numbers([str(a.a), str(a.b)], list(range(1, len(session.clips) + 1)), "clip")
    x, y = session.clips[a.a - 1], session.clips[a.b - 1]
    if a.a == a.b:
        raise CommandError("Pick two different clips.")
    if any(c.get("status") != "ready" for c in (x, y)):
        raise CommandError("Those clips are still being read. Try again in a moment.")
    name = f"{transition.STYLES[a.style]['name']} {Path(x['name']).stem[:24]} to {Path(y['name']).stem[:24]}"
    it = session.line.add("transition", name, session.tx_job(x, y, {"style": a.style, "lead": 1.5, "tail": 1.5, "format": a.format, "audio": True, "a_out": None, "b_in": None}), session.settings.get("project"))
    return Reply(f"Making {name} as video {it['n']}.", {"numbers": [it["n"]]})


# -- motion graphics --------------------------------------------------------------------------------------------------

def _look_args(p) -> None:
    for k in P.LOOK:
        p.add_argument(f"--{k}")
    p.add_argument("--said", choices=["on", "off"])


def _look_of(a) -> dict:
    want = {k: getattr(a, k) for k in P.LOOK if getattr(a, k)} | ({"said": a.said == "on"} if a.said else {})
    shelf = P.catalogue()["looks"]
    for k, v in want.items():
        if k != "said" and v not in shelf[k]:
            raise CommandError(f"{k.title()} is one of: {', '.join(shelf[k])}.")
    return want


@command("motion", "motion", "the motion graphics projects", "Motion graphics")
def _motion(session, a, asker) -> Reply:
    rows = P.load_all()
    return Reply("\n".join(f"{p['id']}: {p['name']}, {_s(p['scenes'], 'scene')}, {p['length']:.0f} s" for p in rows[:30]) or "No motion projects yet. Type motion sources to see what can be made into one.", {"projects": rows})


@command("motion sources", "motion sources [podcast|article] [WORDS]", "podcast episodes and Journal articles a motion video can be made from", "Motion graphics", args=lambda p: p.add_argument("words", nargs="*"))
def _motion_sources(session, a, asker) -> Reply:
    kind = a.words[0] if a.words and a.words[0] in motion_sources.KINDS else ""
    q = " ".join(a.words[1 if kind else 0:]).lower()
    rows = [r for r in motion_sources.listing() if (not kind or r["kind"] == kind) and q in f"{r['title']} {r['about']}".lower()][:25]
    return Reply("\n".join(f"{r['kind']}:{r['ref']}  {r['title']} ({r['date']})" for r in rows) or "Nothing like that in the Journal.", {"sources": rows})


@command("motion make", "motion make SOURCE… | --script TEXT [--note TEXT] [--lines A-B] [--captions STYLE] [--motion STYLE] [--picture STYLE] [--format reel|story|feed|square] [--kit KIT] [--plain] [--name TEXT]",
         "make motion graphics videos: one for each podcast:REF or article:REF, or from a script", "Motion graphics",
         args=lambda p: (p.add_argument("source", nargs="*"), p.add_argument("--script", default=""), p.add_argument("--note", default=""), p.add_argument("--lines", default=""), p.add_argument("--format", default="reel", choices=P.FORMATS),
                         p.add_argument("--kit", default=""), p.add_argument("--plain", action="store_true"), p.add_argument("--name", default=""), _look_args(p)), sure=lambda s, a: all(":" in t for t in a.source),
         more="Claude writes each storyboard on this Mac's own sign-in; --plain skips that and makes one scene a phrase. --note says what the video is for or how it should feel. `motion styles` lists the styles, and `motion kits` the brand kits: DGTL's unless --kit names another.")
def _motion_make(session, a, asker) -> Reply:
    if bool(a.source) == bool(a.script):
        raise CommandError("Give one or more sources (motion sources lists them), or --script and the words.")
    if len(a.source) > 20:
        raise CommandError("Up to 20 at a time.")
    look, write = _look_of(a), not a.plain and bool(writer.find())
    if a.kit and a.kit not in [k["id"] for k in P.kits()]:
        raise CommandError(f"There is no brand kit called {a.kit}. Type motion kits to see them.")
    titles = {f"{r['kind']}:{r['ref']}": r["title"] for r in motion_sources.listing()} if a.source else {}
    for s in a.source:
        if s not in titles:
            raise CommandError(f"There is no {s} in the Journal. Type motion sources to see them.")
    asker.count(len(a.source) or 1)
    its = []
    for s in a.source or [""]:
        name = a.name.strip() or titles.get(s) or " ".join(a.script.split()[:6]) or "Motion"
        v = motion.create({"name": name[:80], "source": s, "lines": a.lines, "script": a.script, "format": a.format, "kit": a.kit, "brief": a.note[:2000]})
        p = v["project"]
        if look:
            p = P.save(P.clean({**p, "look": {**p["look"], **look}}))
        its.append(session.line.add("motion", p["name"], {"kind": "motion", "task": "make", "project": p["id"], "write": write, "note": a.note[:4000], "folder": session.settings.get("project")}, session.settings.get("project"), project=p["id"]))
    ns = [it["n"] for it in its]
    return Reply(f"Making {_s(len(its), 'motion video')}, number{'s' if len(ns) > 1 else ''} {', '.join(map(str, ns))}. {'Claude writes the storyboard first.' if write else 'One scene a phrase, without Claude.'}", {"numbers": ns, "projects": [it["project"] for it in its]})


_one = lambda p: p.add_argument("id")           # noqa: E731


@command("motion kits", "motion kits", "the brand kits a motion video can be drawn in", "Motion graphics")
def _motion_kits(session, a, asker) -> Reply:
    rows = P.kits()
    return Reply("\n".join(f"{k['id']}: {k['name']}{'' if k['own'] else ', kept outside the app'}" for k in rows), {"kits": rows})


@command("motion styles", "motion styles", "the caption, movement and picture styles", "Motion graphics")
def _motion_styles(session, a, asker) -> Reply:
    return Reply("\n".join(storyboard.looks(P.catalogue())), P.catalogue()["looks"])


@command("motion look", "motion look ID [--captions STYLE] [--motion STYLE] [--picture STYLE] [--said on|off]", "the look of one motion project, or change it", "Motion graphics", args=lambda p: (_one(p), _look_args(p)))
def _motion_look(session, a, asker) -> Reply:
    p = motion.view(a.id)["project"]
    want = _look_of(a)
    if want:
        session.motion_busy(a.id)
        p = motion.change(a.id, {"look": {**p["look"], **want}})["project"]
    return Reply(", ".join(f"{k} {('on' if v else 'off') if k == 'said' else v}" for k, v in p["look"].items()) + ".", p["look"])


@command("motion scenes", "motion scenes ID", "what each scene of a motion project shows and says", "Motion graphics", args=_one)
def _motion_scenes(session, a, asker) -> Reply:
    v = motion.view(a.id)
    p = v["project"]
    rows = [f"{i}. {s['at']:.1f} s, {s['type']}: {s.get('text') or s.get('label') or s.get('cta') or ''}" for i, s in enumerate(p["scenes"], 1)]
    return Reply("\n".join([f"{p['name']}, {p['length']:.0f} s", *rows, *(f"Check: {'scene ' + str(x['scene']) + ': ' if x['scene'] else ''}{x['text']}" for x in v["problems"])]), {"project": p["id"], "length": p["length"], "look": p["look"], "scenes": p["scenes"], "problems": v["problems"]})


@command("motion write", "motion write ID NOTE", "have Claude rewrite a motion project's storyboard, then make it", "Motion graphics", args=lambda p: (_one(p), p.add_argument("note", nargs="*")))
def _motion_write(session, a, asker) -> Reply:
    if not writer.find():
        raise CommandError("Claude isn't set up on this Mac.")
    return _motion_line(session, a.id, " ".join(a.note), True)


@command("motion render", "motion render ID", "make a motion project's video as it is now", "Motion graphics", args=_one)
def _motion_render(session, a, asker) -> Reply:
    return _motion_line(session, a.id, "", False)


def _motion_line(session, pid: str, note: str, write: bool) -> Reply:
    p = motion.view(pid)["project"]
    it = session.line.add("motion", p["name"], {"kind": "motion", "task": "make", "project": pid, "write": write, "note": note[:4000], "folder": session.settings.get("project")}, session.settings.get("project"), project=pid)
    return Reply(f"Making {p['name']} as video {it['n']}{', after Claude rewrites it' if write else ''}.", {"numbers": [it["n"]]})


# -- found footage -------------------------------------------------------------------------------------------------------

@command("footage find", "footage find WORDS [--from archive|nasa|commons] [--pd]", "search the open film libraries. --pd keeps to the public domain", "Footage",
         args=lambda p: (p.add_argument("words", nargs="+"), p.add_argument("--from", dest="source", choices=list(footage_sources.NAMES)), p.add_argument("--pd", action="store_true")))
def _footage_find(session, a, asker) -> Reply:
    rows, wrong = [], []
    for s in [a.source] if a.source else footage_sources.NAMES:
        try:
            rows += [{"id": f"{s}:{x['id']}", "title": x["title"], "year": x.get("year"), "seconds": x.get("seconds"), "licence": (x.get("licence") or {}).get("name")} for x in footage_sources.search(s, "", " ".join(a.words), "", a.pd)["items"][:12 if a.source else 6]]
        except FootageError as e:
            wrong.append(str(e))
    if not rows:
        raise CommandError(" ".join(wrong) or "The open libraries have nothing like that. Try other words.")
    return Reply("\n".join(f"{x['id']}  {x['title'][:90]}" + (f" ({x['year']})" if x["year"] else "") + (f", {_clock(x['seconds'])}" if x["seconds"] else "") + (f", {x['licence']}" if x["licence"] else "") for x in rows), {"films": rows})


@command("footage save", "footage save ID --at SECONDS [--seconds 6]", "save a stretch of a film to ClipVault, with its credit", "Footage",
         args=lambda p: (p.add_argument("id"), p.add_argument("--at", type=float, default=0.0), p.add_argument("--seconds", type=float, default=6.0), p.add_argument("--reel", type=int, default=0)))
def _footage_save(session, a, asker) -> Reply:
    source, _, iid = a.id.partition(":")
    if source not in footage_sources.NAMES or not iid:
        raise CommandError("Give an id from footage find, like archive:DuckandC1951.")
    film = footage_sources.item(source, iid)
    secs = max(0.5, min(a.seconds, 38.0))
    session.desk.add({"task": "clip", "source": source, "id": iid, "reel": a.reel, "at": max(0.0, a.at), "seconds": secs, "title": film["title"][:120]})
    return Reply(f"Saving {secs:g} s of {film['title']} from {_clock(a.at)}. {film['licence']['name']}{': credit ' + film['credit'] if film['licence'].get('credit') else ''}.", {"title": film["title"], "licence": film["licence"], "credit": film["credit"]})


@command("footage youtube", "footage youtube LINK", "download a video of your own, or one you may use, to ClipVault", "Footage", args=lambda p: p.add_argument("link"))
def _footage_youtube(session, a, asker) -> Reply:
    vid = youtube.video_id(a.link)
    if not asker.given(vid):
        raise CommandError("Only the person can give a YouTube link. Ask them to paste it.")
    film = youtube.look(vid)
    session.desk.add({"task": "youtube", "id": vid, "title": film["title"][:120]})
    return Reply(f"Downloading {film['title']}. {youtube.NOTE}", {"title": film["title"], "by": film.get("by")})


@command("footage", "footage", "what has been saved from the libraries and YouTube, and what is on its way", "Footage")
def _footage(session, a, asker) -> Reply:
    coming = [f"{f['title']}: {f['error'] or f['label']}" for f in session.desk.view()["fetches"] if f["state"] != "done"]
    rows = footage_library.listing()[:30]
    return Reply("\n".join([*coming, *(f"{i}. {r['name']}, {r['source']}" for i, r in enumerate(rows, 1))]) or "Nothing saved yet. Type footage find and some words.", {"saved": [{"number": i, "name": r["name"], "source": r["source"], "credit": r["credit"]} for i, r in enumerate(rows, 1)], "coming": coming})


@command("footage add", "footage add NUMBERS", "put saved footage on the board, by its number in footage", "Footage", **_many)
def _footage_add(session, a, asker) -> Reply:
    rows = footage_library.listing()[:30]
    got = session.add_clips([rows[n - 1]["path"] for n in _numbers(a.which, list(range(1, len(rows) + 1)), "saved clip")])
    return Reply(f"Added {_s(got['added'], 'clip')}. The board has {len(session.clips)}.", got)


# -- the window ---------------------------------------------------------------------------------------------------------------

@command("advanced", "advanced on|off", "show every tool, or the simple screen", "The window", args=lambda p: p.add_argument("to", choices=["on", "off"]))
def _advanced(session, a, asker) -> Reply:
    session.update_settings({"advanced": a.to == "on"})
    return Reply("Every tool is showing." if a.to == "on" else "Back to the simple screen.", {"advanced": a.to == "on"})


@command("open", f"open {'|'.join(VIEWS)}", "open one of the advanced screens", "The window", args=lambda p: p.add_argument("view", choices=VIEWS))
def _view(session, a, asker) -> Reply:
    session.update_settings({"advanced": True})
    return Reply(f"{a.view.title()} is open.", {"view": a.view}, {"view": a.view})


@command("help", "help [COMMAND]", "every command, or more about one", "The window", args=lambda p: p.add_argument("what", nargs="*"),
         sure=lambda s, a: not a.what or match(a.what) is not None and len(a.what) < 3)
def _help(session, a, asker) -> Reply:
    if a.what:
        got = match(a.what)
        rows = [got[0]] if got else [c for c in TABLE.values() if c.name.startswith(a.what[0].lower())]
        if not rows:
            raise CommandError(f"There is no command called {' '.join(a.what)}.")
        near = [c for c in TABLE.values() if c not in rows and c.name.startswith(f"{rows[0].name} ")] if len(a.what) == 1 else []
        return Reply("\n\n".join(f"{c.use}\n{c.what[:1].upper()}{c.what[1:]}.{' ' + c.more if c.more else ''}" for c in [*rows, *near]), {"commands": [c.name for c in [*rows, *near]]})
    return Reply(catalogue(), {"commands": [{"name": c.name, "use": c.use, "what": c.what, "group": c.group} for c in TABLE.values()]})


def catalogue(claude: bool = False) -> str:
    """The table as text: what `help` prints, and what Claude is given."""
    out = []
    for g in GROUPS:
        rows = [c for c in TABLE.values() if c.group == g and (c.claude or not claude)]
        out += [g, *(f"  {c.use}: {c.what}{'. ' + c.more if claude and c.more else ''}" for c in rows), ""]
    return "\n".join(out[:-1])
