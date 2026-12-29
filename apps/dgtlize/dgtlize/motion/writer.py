"""Claude, on this Mac's own sign-in, given the brief.

It is the Claude command line the owner is already signed in to, run once with no tools, no settings
and no session: text in, JSON out. The API-key variables are taken out of its environment so it can
only ever use that sign-in. It is left out of copies made to give away.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
import time
from pathlib import Path
from typing import Callable

from . import project as P, storyboard

MODEL = "opus"
# Claude Code that has only just started, or a service that is busy, says one of these. The question is fine, so it is asked again.
NOT_YET = re.compile(r"still loading|overloaded|api error: 5\d\d|connection error|temporarily unavailable", re.I)
WAITS = (4, 12, 30)                      # seconds before the second, third and fourth time of asking


def find() -> str | None:
    if os.environ.get("DGTLIZE_SELF_CONTAINED"):
        return None
    env = os.environ.get("DGTLIZE_CLAUDE")
    if env is not None:
        return env if env and Path(env).is_file() else None
    home = Path.home()
    spots = [shutil.which("claude"), home / ".local/bin/claude", home / ".claude/local/claude", "/opt/homebrew/bin/claude", "/usr/local/bin/claude"]
    return next((str(s) for s in spots if s and Path(s).is_file()), None)


def _env() -> dict:
    return {k: v for k, v in os.environ.items() if not k.startswith(("ANTHROPIC_", "CLAUDE"))}


def ask(prompt: str) -> str:
    exe = find()
    if not exe:
        raise P.MotionError("Claude is not set up on this Mac. Storyboard it by hand, or start from a draft.")
    cmd = [exe, "-p", "--safe-mode", "--strict-mcp-config", "--no-session-persistence", "--tools", "", "--model",
           os.environ.get("DGTLIZE_CLAUDE_MODEL", MODEL), "--system-prompt", storyboard.SYSTEM, "--output-format", "text"]
    for wait in (*WAITS, None):
        with tempfile.TemporaryDirectory(prefix="dgtlize-write-") as tmp:
            try:
                r = subprocess.run(cmd, input=prompt, capture_output=True, text=True, timeout=420, cwd=tmp, env=_env())
            except subprocess.TimeoutExpired:
                raise P.MotionError("Claude took too long to answer. Try again.") from None
        if not r.returncode:
            return r.stdout
        said = (r.stdout.strip() or r.stderr.strip()).splitlines()
        if wait is None or not said or not NOT_YET.search(said[-1]):
            raise P.MotionError(f"Claude could not write it: {said[-1][:200] if said else 'no answer'}")
        time.sleep(wait)


def parse(text: str) -> dict:
    """The JSON object in an answer, with or without words or a fence around it."""
    a, b = text.find("{"), text.rfind("}")
    if a < 0 or b <= a:
        raise P.MotionError("Claude's answer was not a storyboard.")
    body = text[a:b + 1]
    try:
        d = json.loads(body)
    except ValueError:
        try:
            d = json.loads(re.sub(r",(\s*[}\]])", r"\1", body))
        except ValueError:
            raise P.MotionError("Claude's answer was not a storyboard.") from None
    if not isinstance(d, dict) or not isinstance(d.get("scenes"), list) or not d["scenes"]:
        raise P.MotionError("Claude's answer had no scenes.")
    return d


def apply(p: dict, d: dict) -> dict:
    """An answer onto a project. A spoken piece keeps the time its voice needs, and the look stays unless the answer names one."""
    length = d.get("length") if isinstance(d.get("length"), (int, float)) else None
    if p["words"]:
        last = p["words"][-1]
        length = max(length or 0, last["t"] + last["d"] + 1.6)
    ends = [s.get("at") for s in d["scenes"] if isinstance(s, dict) and isinstance(s.get("at"), (int, float))]
    if ends:
        length = max(length or 0, max(ends) + P.kit(p["kit"])["motion"]["endCard"])
    look = d["look"] if isinstance(d.get("look"), dict) else {}
    return P.clean({**p, "scenes": d["scenes"], "length": length or p["length"], "look": {**p["look"], **look}})


def write(p: dict, note: str = "", say: Callable[[str], None] = lambda _: None) -> tuple[dict, list[dict]]:
    """A storyboard that passes the check, or the best of three with what is still wrong."""
    prompt, best, wrong = storyboard.brief(p, note), None, []
    say("Claude is writing the storyboard")
    for turn in range(3):
        answer = ask(prompt)
        try:
            got = apply(p, parse(answer))
            wrong = P.check(got)
            if best is None or len([x for x in wrong if x["level"] == "error"]) <= len(P.errors(best)):
                best = got
            if not [x for x in wrong if x["level"] == "error"]:
                break
            fix = P.report(got)
        except P.MotionError as e:
            fix = str(e)
        if turn < 2:
            say("Claude is fixing what the check found")
            prompt = f"{storyboard.brief(p, note)}\n\nYour last answer:\n{answer.strip()[:24000]}\n\nThe check found:\n{fix}\n\nFix those and answer with the whole JSON object again."
    if best is None:
        raise P.MotionError(f"Claude could not write a storyboard that fits: {fix}")
    return best, P.check(best)
