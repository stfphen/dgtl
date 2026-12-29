"""The chat, with a stand-in for Claude that speaks the same two protocols: its answers as JSON lines, and the one tool over
stdin and stdout, started from the config it is given."""

from __future__ import annotations

import json
import os
import sys
import textwrap
import threading
import time
import unittest

import common
from dgtlize import chat, commands as C, server, terminal

STAND_IN = f'''#!{sys.executable}
import json, os, subprocess, sys
arg = lambda k: sys.argv[sys.argv.index(k) + 1]
prompt = sys.stdin.read()
open(os.environ["HOME"] + "/seen.json", "w").write(json.dumps({{"argv": sys.argv[1:], "prompt": prompt, "env": sorted(os.environ), "cwd": os.listdir(".")}}))
out = lambda d: (print(json.dumps(d)), sys.stdout.flush())
say = lambda t: out({{"type": "assistant", "message": {{"content": [{{"type": "text", "text": t}}]}}}})
asked = prompt.split("They say:")[-1].strip()
if asked == "sign out":
    out({{"type": "result", "is_error": True, "result": "Not logged in. Please run /login"}}); sys.exit(1)
if asked == "too soon" and not os.path.exists(os.environ["HOME"] + "/ready"):
    open(os.environ["HOME"] + "/ready", "w").close()
    print("Claude Code is still loading your organization's settings.", file=sys.stderr); sys.exit(1)
if asked == "too soon":
    say("Here now."); sys.exit(0)
t = json.load(open(arg("--mcp-config")))["mcpServers"]["dgtlize"]
p = subprocess.Popen([t["command"], *t["args"]], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, env={{**os.environ, **t["env"]}})
def ask(i, method, **params):
    p.stdin.write(json.dumps({{"jsonrpc": "2.0", "id": i, "method": method, "params": params}}) + "\\n"); p.stdin.flush()
    return json.loads(p.stdout.readline())
ask(1, "initialize", protocolVersion="2025-06-18")
assert [x["name"] for x in ask(2, "tools/list")["result"]["tools"]] == ["run"]
if asked == "hang":
    say("Thinking."); import time; time.sleep(60)
got = [ask(3 + i, "tools/call", name="run", arguments={{"command": c}})["result"] for i, c in enumerate(asked.split(" then "))]
say(" | ".join(("no: " if g["isError"] else "") + g["content"][0]["text"] for g in got))
out({{"type": "result", "is_error": False, "result": ""}})
'''


class Chat(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.exe = common.ROOT / "claude"
        cls.exe.write_text(textwrap.dedent(STAND_IN))
        cls.exe.chmod(0o755)
        cls.was = {k: os.environ.get(k) for k in ("DGTLIZE_CLAUDE", "HOME", "ANTHROPIC_API_KEY")}
        os.environ.update(DGTLIZE_CLAUDE=str(cls.exe), HOME=str(common.ROOT), ANTHROPIC_API_KEY="not-to-be-seen")
        cls.session = common.session()
        cls.httpd = server.Server(("127.0.0.1", 0), server.Handler)
        server.Handler.session, server.Handler.port = cls.session, cls.httpd.server_address[1]
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        terminal.announce(server.Handler.port)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.session.shutdown()
        terminal.gone()
        for k, v in cls.was.items():
            os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v)

    def say(self, text: str) -> list[dict]:
        """Everything that came back, once it is over."""
        r = terminal.call("POST", "/api/chat", {"text": text})
        self.assertIn("rev", r, r)
        end = time.time() + 40
        while time.time() < end:
            d = terminal.call("GET", f"/api/chat?after={r['rev']}&wait=1")
            if not d["busy"]:
                return terminal.call("GET", f"/api/chat?after={r['rev']}")["messages"]
        self.fail("it never finished")

    def test_a_command_runs_without_claude(self) -> None:
        seen = common.ROOT / "seen.json"
        seen.unlink(missing_ok=True)
        rows = self.say("set pace=slow")
        self.assertEqual([(m["who"], m.get("state")) for m in rows], [("person", None), ("command", "done")])
        self.assertFalse(seen.exists())
        self.assertEqual(self.session.settings["pace"], "slow")

    def test_plain_words_go_to_claude_and_its_commands_show(self) -> None:
        rows = self.say("set pace=flow length=30 then forget 1 then clips add /etc/hosts now")
        self.assertEqual([m["who"] for m in rows], ["person", "command", "command", "command", "claude"])
        self.assertEqual([m["state"] for m in rows[1:4]], ["done", "failed", "failed"])
        self.assertEqual((self.session.settings["pace"], self.session.settings["length"]), ("flow", 30))
        self.assertIn("Only the person can do that", rows[4]["text"])
        seen = json.loads((common.ROOT / "seen.json").read_text())
        a = seen["argv"]
        for flag, value in {"--tools": "", "--allowedTools": "mcp__dgtlize__run", "--setting-sources": "", "--permission-mode": "dontAsk"}.items():
            self.assertEqual(a[a.index(flag) + 1], value)
        for flag in ("--strict-mcp-config", "--no-session-persistence", "--disable-slash-commands"):
            self.assertIn(flag, a)
        self.assertEqual(seen["cwd"], [])
        self.assertFalse([k for k in seen["env"] if k.startswith(("ANTHROPIC", "CLAUDE"))])
        self.assertNotIn("forget", a[a.index("--system-prompt") + 1])
        self.assertFalse([x for x in a if self.session.chat.turn and self.session.chat.turn["key"] in x])

    def test_it_is_told_what_was_said_before(self) -> None:
        self.say("status then status")
        self.say("status then clips")
        prompt = json.loads((common.ROOT / "seen.json").read_text())["prompt"]
        self.assertIn("Them: status then status", prompt)
        self.assertIn("DGTLize now:\nBoard:", prompt)

    def test_only_the_running_turn_can_act(self) -> None:
        r = terminal.call("POST", "/api/chat/run", {"key": "guess", "line": "clips clear"})
        self.assertEqual(r, {"ok": False, "text": "This turn is over."})

    def test_one_message_cannot_ask_for_everything(self) -> None:
        a = C.Asker("claude", "")
        a.count(60)
        self.assertRaises(C.CommandError, a.count, 41)
        was, chat.CALLS = chat.CALLS, 2
        try:
            rows = self.say("status then status then clips then clips")
        finally:
            chat.CALLS = was
        self.assertEqual(sum(m["who"] == "command" for m in rows), 2)
        self.assertIn("the most for one message", rows[-1]["text"])

    def test_stop(self) -> None:
        r = terminal.call("POST", "/api/chat", {"text": "hang"})
        end = time.time() + 20
        while not any(m["who"] == "claude" for m in self.session.chat.since(r["rev"])["messages"]) and time.time() < end:
            time.sleep(0.05)
        p = self.session.chat.turn["proc"]
        busy = terminal.call("POST", "/api/chat", {"text": "and another thing"})
        self.assertIn("still on the last one", busy["text"])
        self.assertEqual(terminal.call("POST", "/api/chat", {"text": "queue"})["ok"], True, "a command still runs")
        terminal.call("POST", "/api/chat/stop", {})
        while self.session.chat.busy() and time.time() < end:
            time.sleep(0.05)
        self.assertIsNotNone(p.poll())
        self.assertEqual(self.session.chat.messages[-1]["text"], "Stopped.")

    def test_signed_out_says_what_to_do(self) -> None:
        rows = self.say("sign out")
        self.assertEqual(rows[-1]["who"], "error")
        self.assertIn("type claude and sign in", rows[-1]["text"])

    def test_claude_code_that_is_still_starting_is_asked_again(self) -> None:
        was, chat.writer.WAITS = chat.writer.WAITS, (0, 0)
        try:
            rows = self.say("too soon")
        finally:
            chat.writer.WAITS = was
        self.assertEqual([(m["who"], m["text"]) for m in rows if m["who"] != "person"], [("claude", "Here now.")])

    def test_without_claude_commands_still_work(self) -> None:
        os.environ["DGTLIZE_CLAUDE"] = ""
        try:
            self.assertFalse(self.session.chat.view()["claude"])
            self.assertEqual(self.say("make me 5 videos")[-1]["text"], "Add a song first.")
            self.assertIn("only commands work", terminal.call("POST", "/api/chat", {"text": "make it moody"})["text"])
        finally:
            os.environ["DGTLIZE_CLAUDE"] = str(self.exe)

    def test_the_transcript_survives_a_restart(self) -> None:
        self.say("status")
        again = chat.Chat(self.session)
        self.assertEqual([m["id"] for m in again.messages], [m["id"] for m in self.session.chat.messages])


if __name__ == "__main__":
    unittest.main()
