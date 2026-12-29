"""The command language, through the window's endpoint and the terminal, on made-up clips."""

from __future__ import annotations

import contextlib
import io
import json
import shutil
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

import common
from dgtlize import commands as C, line as line_mod, paths, server, terminal
from dgtlize.motion import project as P


class Reading(unittest.TestCase):
    """What a typed line means before anything runs."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.session = common.session()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.session.shutdown()

    def test_commands_are_told_from_things_to_say(self) -> None:
        for line in ("make 5", "edit 3", "finish 1-3", "finish all", "shot 2 remove", "set pace=slow", "clips", "queue pause", "song", "make 5 --pace quick", "help make"):
            self.assertEqual(C.reads(self.session, line), line)
        for line in ("edit the third one so it's faster", "finish the best three", "song that feels darker", "set the pace slower", "clips add some skating", "motion make a video about shoes",
                     "sound warmer", "shot 2 replace something darker", "cancel everything", "undo that last thing", "make 5 videos for the skate brand", "show me the best one", "don't stop", "help me pick a song"):
            self.assertIsNone(C.reads(self.session, line), line)
        self.assertEqual(C.reads(self.session, "/edit the third"), "edit the third", "a slash is always a command")

    def test_loose_wording_needs_no_claude(self) -> None:
        for said, line in {"make 10 slow 30 second videos": "make 10 --pace slow --length 30", "Make me five videos, please": "make 5", "make twelve 15s flowing reels": "make 12 --pace flow --length 15",
                           "make 3 full size videos": "make 3 --full"}.items():
            self.assertEqual(C.loose(said), line)
        for said in ("make 3 fast ones", "make 5 videos in 20 seconds", "make it better", "make 3 or 4 videos", "make sure you save"):
            self.assertIsNone(C.loose(said), said)

    def test_numbers(self) -> None:
        self.assertEqual(C._numbers(["3", "5-7,1", "5"], list(range(1, 9)), "video"), [3, 5, 6, 7, 1])
        for bad in (["9"], ["x"], [], ["1-999999"]):
            self.assertRaises(C.CommandError, C._numbers, bad, [1, 2], "video")

    def test_finished_videos_are_not_footage(self) -> None:
        """ClipVault keeps what every app exports. A search for clips to cut from leaves those out."""
        row = lambda n, folder: {"id": f"{n:032x}", "name": f"{n}.mp4", "path": f"/Users/me/{folder}/{n}.mp4", "online": True}      # noqa: E731
        rows = [row(1, "Movies/ClipVault/DGTLize"), row(2, "Footage"), row(3, "Movies/ClipVault/Podcast"), row(4, "Movies")]
        with mock.patch.object(C.clipvault, "browse", return_value={"items": rows}):
            self.assertEqual([x["name"] for x in C._search(self.session, "skyline", 5)], ["2.mp4", "4.mp4"])

    def test_every_command_explains_itself(self) -> None:
        text = C.run(self.session, "help").text
        for c in C.TABLE.values():
            self.assertIn(c.group, C.GROUPS)
            self.assertTrue(c.use.startswith(c.name), c.use)
            self.assertIn(c.use, text)
        with self.assertRaises(C.CommandError) as e:
            C.run(self.session, "shot two remove")
        self.assertIn("Use: shot N", str(e.exception))

    def test_motion_videos_join_the_queue(self) -> None:
        C.run(self.session, "queue pause")
        self.addCleanup(C.run, self.session, "queue resume")
        r = C.run(self.session, "motion make --script \"They don't wait. They post.\" --plain --captions big --name Waiting")
        n, pid = r.data["numbers"][0], r.data["projects"][0]
        row = next(it for it in self.session.line.view()["items"] if it["n"] == n)
        self.assertEqual((row["kind"], row["state"], row["name"], row["of"]), ("motion", "waiting", "Waiting", pid))
        C.run(self.session, f"motion render {pid}")
        self.assertIn(pid, [it.get("of") for it in self.session.line.view()["items"] if it["n"] != n])
        C.run(self.session, "cancel all")

    def test_a_motion_video_can_be_made_in_another_brands_kit(self) -> None:
        from test_motion_kits import build
        self.addCleanup(shutil.rmtree, build().parent, True)
        self.assertEqual([k["id"] for k in C.run(self.session, "motion kits").data["kits"]], ["dgtl", "north-room"])
        C.run(self.session, "queue pause")
        self.addCleanup(C.run, self.session, "queue resume")
        made = [C.run(self.session, f"motion make --script \"They post.\" --plain{kit} --name Kits").data["projects"][0] for kit in ("", " --kit north-room")]
        self.assertEqual([(p["kit"], p["page"]) for p in map(P.load, made)], [("dgtl", "journal"), ("north-room", "main")])
        with self.assertRaises(C.CommandError):
            C.run(self.session, "motion make --script \"They post.\" --plain --kit missing")
        C.run(self.session, "cancel all")

    def test_a_command_moves_the_open_window(self) -> None:
        seq = self.session.state()["show"]["seq"]
        C.run(self.session, "status")
        self.assertEqual(self.session.state()["show"]["seq"], seq, "only a command with somewhere to go")
        C.run(self.session, "open footage")
        s = self.session.state()
        self.assertEqual((s["show"], s["settings"]["advanced"]), ({"seq": seq + 1, "view": "footage"}, True))
        C.run(self.session, "advanced off")

    def test_what_claude_may_not_do(self) -> None:
        clip = str(common.clip_set(1)[0])
        claude = C.Asker("claude", "put the skate clips on")
        for line in ("forget 1", "folder", f"clips add {clip}", f"song {clip}", f"make 2 --song {clip}", "footage youtube https://youtu.be/dQw4w9WgXcQ"):
            with self.assertRaises(C.CommandError, msg=line) as e:
                C.run(self.session, line, claude)
            self.assertIn("nly the person", str(e.exception))
        hidden = C.catalogue(claude=True)
        self.assertNotIn("forget", hidden)
        self.assertEqual(self.session.clips, [])
        C.run(self.session, f"clips add {clip}", C.Asker("claude", f"use {clip}"))
        self.assertEqual(len(self.session.clips), 1, "the person named it themselves")


class Working(unittest.TestCase):
    """The whole way: a server, the endpoint, the terminal, real videos."""

    @classmethod
    def setUpClass(cls) -> None:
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

    def term(self, *words: str) -> tuple[int, str]:
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            code = terminal.main(list(words))
        return code, out.getvalue()

    def ok(self, *words: str) -> dict:
        code, out = self.term("--json", *words)
        self.assertTrue(out.startswith("{"), out)
        d = json.loads(out)
        self.assertEqual((code, d["ok"]), (0, True), d)
        return d

    def test_from_a_terminal_to_finished_videos(self) -> None:
        clips = [str(p.resolve()) for p in common.clip_set(4)]
        self.ok("clips", "add", *clips)
        self.ok("song", str(common.loop(120, seconds=20.0)))
        self.ok("set", "length=10", "project=Test Shoes")
        made = self.ok("make", "3", "--pace", "drive,flow", "--name", "Night", "--wait")["data"]
        self.assertEqual(made["mix"], {"Driving 10s": 2, "Flowing 10s": 1})
        self.assertEqual([v["have"] for v in made["videos"]], ["quick"] * 3)
        a, b = made["numbers"][:2]

        self.ok("finish", str(a), "--wait")
        it = self.session.line.find(a)
        f = Path(it["file"])
        self.assertEqual((f.parent.parent, f.name), (paths.export_dir() / "Test Shoes", "Driving 10s v1.mp4"))
        self.assertEqual(sorted(p.name for p in (f.parent / "Timelines").iterdir()), ["Driving 10s v1.otio", "Driving 10s v1.xml"])
        note = json.loads((f.parent / "manifest.json").read_text())
        plan = json.loads((line_mod.takes() / it["recipe"] / "plan-1.json").read_text())
        self.assertEqual((note["videos"][0]["seed"], len(note["videos"][0]["cuts"])), (plan["seed"], len(plan["segments"])), "full size is the cut that was looked at")
        for which in ("video", "still"):
            self.assertEqual(self.get(f"/api/made/{a}/{which}"), 200)
        self.assertEqual(self.get("/api/made/9999/video"), 404)

        shots = self.ok("edit", str(b))["data"]["shots"]
        n = len(self.ok("shot", "2", "remove")["data"]["shots"])
        self.assertEqual(n, len(shots) - 1)
        self.assertEqual(self.ok("undo")["data"]["shots"], shots)
        self.ok("shot", "1", "remove")
        self.ok("export", "--wait")
        self.assertEqual([v["kind"] for v in self.ok("videos", "--state", "full")["data"]["videos"]], ["edit", "montage"])

        touched = C.Asker("claude", "")
        e = self.session.edits[self.session.edit_id]
        was, steps = len(e["segments"]), len(e["undo"])
        for line in ("shot 1 remove", "shot 1 swap 2", "shot 2 remove"):
            C.run(self.session, line, touched)
        self.session.as_one_step(touched.touched)
        self.assertEqual(len(e["undo"]), steps + 1)
        C.run(self.session, "undo")
        self.assertEqual(len(e["segments"]), was)

        self.ok("clips", "remove", "1-3")
        self.assertEqual(self.term("make", "2")[0], 1)
        self.ok("clips", "undo")
        self.assertEqual([c["path"] for c in self.session.clips], clips)

    def get(self, path: str) -> int:
        import http.client
        c = http.client.HTTPConnection("127.0.0.1", server.Handler.port, timeout=30)
        c.request("GET", path)
        r = c.getresponse()
        r.read()
        c.close()
        return r.status

    def test_a_closed_app_says_so(self) -> None:
        port = server.Handler.port
        terminal.gone()
        try:
            code, out = self.term("status")
            self.assertEqual((code, out.strip()), (2, terminal.CLOSED), "it must never try another port")
        finally:
            terminal.announce(port)

    def test_the_simple_screens_settings_leave_a_draft_alone(self) -> None:
        self.session.draft = {"stale": False}
        try:
            self.session.update_settings({"count": 9, "quality": "full", "advanced": True})
            self.assertFalse(self.session.draft.get("stale"))
            self.assertEqual([self.session.settings[k] for k in ("count", "quality", "advanced")], [9, "full", True])
        finally:
            self.session.draft = None
            self.session.update_settings({"count": 5, "quality": "quick", "advanced": False})


if __name__ == "__main__":
    unittest.main()
