"""DGTLize from a terminal: the open app's own commands, or a conversation with it.

    dgtlize                            a chat with the open app; commands and plain words both work
    dgtlize make 10 --pace slow        one command
    dgtlize ask "make 5 in each pace"  one thing said to Claude, which runs the commands
    --json                             answers as data, for a script or an agent
    --wait                             after make, finish, export …: come back when the videos are made

`dgtlize` is bin/dgtlize, or `python -m dgtlize app`. It drives the window that is open, so what it does shows up
there, and undo there takes it back. The app writes where it is listening into its own data folder; this reads only
that, so a test copy with its own folder can never be mistaken for the real one.
"""

from __future__ import annotations

import contextlib
import http.client
import json
import os
import shlex
import sys
import time
from pathlib import Path

from . import paths

CLOSED = "DGTLize isn't open. Open the app, then try again."


def _where() -> Path:
    return paths.data_dir() / "server.json"


def announce(port: int) -> None:
    tmp = _where().with_suffix(f".{os.getpid()}")
    tmp.write_text(json.dumps({"port": port, "pid": os.getpid()}))
    tmp.chmod(0o600)
    tmp.replace(_where())


def gone() -> None:
    try:
        if json.loads(_where().read_text())["pid"] == os.getpid():
            _where().unlink()
    except (OSError, ValueError, KeyError):
        pass


class Closed(Exception):
    pass


def call(method: str, path: str, body: dict | None = None, timeout: float = 180) -> dict:
    try:
        port = int(json.loads(_where().read_text())["port"])
        with contextlib.closing(http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)) as c:
            c.request(method, path, None if body is None else json.dumps(body), {"X-DGTLize": "1", "Content-Type": "application/json"})
            r = c.getresponse()
            d = json.loads(r.read())
    except (OSError, ValueError, KeyError, http.client.HTTPException) as e:
        raise Closed(f"DGTLize stopped answering: {e}" if isinstance(e, TimeoutError) else CLOSED) from None
    return {"ok": False, "text": d["error"]} if r.status >= 400 and "error" in d else d


def _line(words: list[str]) -> str:
    """Words back into a line. A file is named from here, so its whole path goes over."""
    out = []
    for w in words:
        p = Path(w).expanduser()
        out.append(str(p.resolve()) if ("/" in w or p.suffix) and not w.startswith("-") and p.exists() else w)
    return shlex.join(out)


def _wait(numbers: list[int], quiet: bool) -> list[dict]:
    said = set()
    while True:
        rows = [v for v in call("POST", "/api/command", {"line": "videos"})["data"]["videos"] if v["n"] in numbers]
        for v in rows:
            if v["state"] not in ("waiting", "running") and v["n"] not in said:
                said.add(v["n"])
                if not quiet:
                    print(f"{v['n']}. {v['name']}: {'made' if v['state'] == 'done' else v['error'] or v['state']}", flush=True)
        if len(said) >= len(rows):
            return rows
        time.sleep(1)


def say(text: str, json_out: bool = False) -> int:
    """Send something to the chat and print what comes back as it happens."""
    r = call("POST", "/api/chat", {"text": text})
    if "rev" not in r:
        print(json.dumps(r) if json_out else r["text"])
        return 0 if r.get("ok") else 1
    rows, rev, ok = [], r["rev"], True
    while True:
        d = call("GET", f"/api/chat?after={rev}&wait=1")
        for m in d["messages"]:
            if m["who"] == "person":
                continue
            rows.append(m)
            ok = ok and m["who"] != "error"
            if not json_out:
                print(f"  > {m['line']}\n    {m['text'].splitlines()[0] if m['text'] else ''}" if m["who"] == "command" and m.get("by") == "claude" else m["text"], flush=True)
        rev = d["rev"]
        if not d["busy"]:
            break
    if json_out:
        print(json.dumps({"ok": ok, "messages": rows}))
    return 0 if ok else 1


def chat() -> int:
    """The conversation, when it is started with no command."""
    try:
        import readline                      # noqa: F401 - the arrow keys and history
    except ImportError:
        pass
    print(call("POST", "/api/command", {"line": "status"})["text"])
    print("\nSay what you want, or type help. quit leaves DGTLize open.\n")
    while True:
        try:
            line = input("dgtlize > ").strip()
        except (EOFError, KeyboardInterrupt):
            print()
            return 0
        if line in ("quit", "exit"):
            return 0
        if line:
            say(line)


def main(argv: list[str]) -> int:
    opts = {o for o in ("--json", "--wait") if o in argv}
    words = [w for w in argv if w not in opts]
    if words[:1] in (["-h"], ["--help"]):
        print(__doc__.strip())
        return 0
    try:
        if not words:
            if not sys.stdin.isatty():
                return max([say(x.strip(), "--json" in opts) for x in sys.stdin if x.strip()] or [0])
            return chat()
        if words[0] in ("ask", "say"):
            return say(" ".join(words[1:]), "--json" in opts)
        r = call("POST", "/api/command", {"line": _line(words)})
        nums = (r.get("data") or {}).get("numbers") if isinstance(r.get("data"), dict) else None
        if r["ok"] and "--wait" in opts and nums:
            if "--json" not in opts:
                print(r["text"], flush=True)
            rows = _wait(nums, "--json" in opts)
            r["data"]["videos"], r["ok"] = rows, all(v["state"] == "done" for v in rows)
            r["text"] = f"{sum(v['state'] == 'done' for v in rows)} of {len(rows)} made."
        print(json.dumps(r) if "--json" in opts else r["text"], file=sys.stdout if r["ok"] else sys.stderr)
        return 0 if r["ok"] else 1
    except Closed as e:
        print(json.dumps({"ok": False, "text": str(e)}) if "--json" in opts else str(e), file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        return 130
