"""The edit suite: what each change does to the timeline, and that it exports what it shows."""

from __future__ import annotations

import copy
import http.client
import json
import threading
import time
import unittest
from pathlib import Path

import numpy as np

import common
from dgtlize import edit, media, paths, pipeline, server


def small(n: int = 4, frames: int = 120, fps_of=(30.0, 60.0, 30.0, 30.0)) -> dict:
    """An edit over made-up clips: the rules need no files."""
    clips = {f"{i:016x}": {"id": f"{i:016x}", "path": f"/clips/{i}.mov", "name": f"{i}.mov", "duration": 20.0,
                           "fps": fps_of[i % len(fps_of)], "width": 1920, "height": 1080, "vault": None}
             for i in range(n)}
    step = frames // n
    segs = [edit._segment(c, 5.0 + i, 1.0, 0.5, 0.5, f0=i * step, f1=(i + 1) * step) for i, c in enumerate(clips.values())]
    e = {"version": 1, "id": "0123456789ab", "name": "Test", "made": 0, "updated": 0, "project": None, "from": {},
         "pace": "drive", "overlay": False, "audio": "/song.wav", "source": "/song.wav", "sound": None,
         "start": 0.0, "length": frames / 30, "fps": 30.0, "frames": frames, "bpm": 120.0, "drop": 60,
         "beats": list(range(0, frames, 15)), "downbeats": [0, 60], "phrases": [0], "clips": clips,
         "segments": segs, "undo": [], "redo": []}
    return edit.normalise(e)


def slots(e):
    return [(s["f0"], s["f1"]) for s in e["segments"]]


def order(e):
    return [int(s["clip"], 16) for s in e["segments"]]


class Rules(unittest.TestCase):
    def setUp(self) -> None:
        self.e = small()
        self.keys = [s["key"] for s in self.e["segments"]]

    def do(self, **op) -> dict:
        edit.apply(self.e, op)
        self.assertEqual(self.e["segments"][0]["f0"], 0)
        self.assertEqual(self.e["segments"][-1]["f1"], self.e["frames"])
        for a, b in zip(self.e["segments"], self.e["segments"][1:]):
            self.assertEqual(a["f1"], b["f0"], "the slots cover the song with no gaps")
        for s in self.e["segments"]:
            self.assertGreaterEqual(s["f1"] - s["f0"], edit.MIN_FRAMES)
            self.assertLessEqual(s["src"] + edit.need(self.e, s), self.e["clips"][s["clip"]]["duration"] + 0.002)
        return self.e

    def test_swap_and_move_change_the_shots_not_the_slots(self) -> None:
        self.do(op="roll", key=self.keys[1], f=20)
        before = slots(self.e)
        self.do(op="swap", key=self.keys[0], **{"with": self.keys[3]})
        self.assertEqual((order(self.e), slots(self.e)), ([3, 1, 2, 0], before))
        self.do(op="move", key=self.keys[3], to=2)
        self.assertEqual((order(self.e), slots(self.e)), ([1, 2, 3, 0], before))

    def test_rolling_a_cut_keeps_the_picture_where_it_was_in_the_music(self) -> None:
        self.do(op="roll", key=self.keys[1], f=15)
        self.assertEqual(slots(self.e)[:2], [(0, 15), (15, 60)])
        self.assertAlmostEqual(self.e["segments"][1]["src"], 6.0 - 0.5)
        self.do(op="roll", key=self.keys[1], f=0)
        self.assertEqual(slots(self.e)[0], (0, edit.MIN_FRAMES), "a cut can't cross its neighbour")
        with self.assertRaises(edit.EditError):
            edit.apply(self.e, {"op": "roll", "key": self.keys[0], "f": 10})

    def test_a_slip_stays_inside_the_clip(self) -> None:
        self.do(op="slip", key=self.keys[2], src=12.5)
        self.assertEqual(self.e["segments"][2]["src"], 12.5)
        self.do(op="slip", key=self.keys[2], src=99)
        self.assertEqual(self.e["segments"][2]["src"], 19.0)
        self.do(op="slip", key=self.keys[2], src=-4)
        self.assertEqual(self.e["segments"][2]["src"], 0.0)

    def test_split_and_remove(self) -> None:
        self.do(op="split", key=self.keys[0], f=12)
        self.assertEqual(slots(self.e)[:2], [(0, 12), (12, 30)])
        self.assertAlmostEqual(self.e["segments"][1]["src"], 5.4)
        self.do(op="remove", key=self.e["segments"][1]["key"])
        self.assertEqual(slots(self.e)[0], (0, 30))
        self.do(op="remove", key=self.keys[0])
        self.assertEqual((order(self.e), slots(self.e)[0]), ([1, 2, 3], (0, 60)))
        self.assertAlmostEqual(self.e["segments"][0]["src"], 5.0, msg="the next shot starts earlier in its clip")
        with self.assertRaises(edit.EditError):
            edit.apply(self.e, {"op": "split", "key": self.keys[1], "f": 3})

    def test_half_speed_needs_the_frames(self) -> None:
        self.do(op="set", key=self.keys[1], rate=0.5)
        self.assertEqual((self.e["segments"][1]["rate"], self.e["segments"][1]["shot_fps"]), (0.5, 60.0))
        with self.assertRaises(edit.EditError):
            edit.apply(self.e, {"op": "set", "key": self.keys[0], "rate": 0.5})
        info = {**self.e["clips"][f"{0:016x}"], "id": "f" * 16, "name": "new.mov"}
        self.do(op="replace", key=self.keys[1], info=info, src=3.0, crop_x=0.2)
        s = self.e["segments"][1]
        self.assertEqual((s["name"], s["rate"], s["shot_fps"], s["src"], s["crop_x"]), ("new.mov", 1.0, 30.0, 3.0, 0.2))

    def test_a_clip_shorter_than_its_slot_plays_slower_to_fill_it(self) -> None:
        info = {**self.e["clips"][f"{0:016x}"], "id": "e" * 16, "duration": 0.8}
        self.do(op="replace", key=self.keys[0], info=info, src=9)
        self.assertEqual((self.e["segments"][0]["src"], self.e["segments"][0]["rate"]), (0.0, 0.8))

    def test_undo_and_redo(self) -> None:
        start = copy.deepcopy(self.e["segments"])
        self.do(op="slip", key=self.keys[0], src=1.0)
        self.do(op="swap", key=self.keys[0], **{"with": self.keys[1]})
        after = copy.deepcopy(self.e["segments"])
        self.do(op="undo")
        self.do(op="undo")
        self.assertEqual(self.e["segments"], start)
        self.do(op="redo")
        self.do(op="redo")
        self.assertEqual(self.e["segments"], after)
        with self.assertRaises(edit.EditError):
            edit.apply(self.e, {"op": "redo"})
        self.do(op="undo")
        self.do(op="overlay", on=True)
        self.assertEqual(self.e["redo"], [], "a new change drops what was undone")

    def test_a_change_that_fails_leaves_the_edit_alone(self) -> None:
        before = copy.deepcopy(self.e)
        for op in ({"op": "slip", "key": self.keys[0]}, {"op": "explode"}, {"op": "move", "key": self.keys[0], "to": 9},
                   {"op": "slip", "key": "nope", "src": 1}):
            with self.subTest(op=op), self.assertRaises(edit.EditError):
                edit.apply(self.e, op)
        self.assertEqual(self.e, before)

    def test_changing_nothing_adds_no_undo(self) -> None:
        self.do(op="slip", key=self.keys[0], src=self.e["segments"][0]["src"])
        n = len(self.e["undo"])
        self.do(op="overlay", on=False)
        self.assertEqual(len(self.e["undo"]), n)


class Flow(unittest.TestCase):
    """Draft, open, change, export, through the server."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.session = server.Session()
        cls.httpd = server.Server(("127.0.0.1", 0), server.Handler)
        cls.port = cls.httpd.server_address[1]
        server.Handler.session, server.Handler.port = cls.session, cls.port
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.session.shutdown()

    def call(self, method: str, path: str, body=None) -> tuple[int, bytes]:
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=60)
        head = {"Host": f"127.0.0.1:{self.port}", "X-DGTLize": "1"}
        data = None if body is None else json.dumps(body).encode()
        if data is not None:
            head["Content-Type"] = "application/json"
        conn.request(method, path, body=data, headers=head)
        r = conn.getresponse()
        out = r.read()
        conn.close()
        return r.status, out

    def json(self, method: str, path: str, body=None) -> dict:
        status, out = self.call(method, path, body)
        self.assertLess(status, 400, out)
        return json.loads(out)

    def until(self, test, what: str, timeout: float = 420.0) -> dict:
        end = time.time() + timeout
        while time.time() < end:
            s = self.json("GET", "/api/state")
            if test(s):
                return s
            time.sleep(0.3)
        self.fail(f"timed out: {what}")

    def test_from_draft_to_export(self) -> None:
        clips = [str(p) for p in common.clip_set(4)]
        self.json("POST", "/api/clips", {"paths": clips[:3] + [str(common.loop(120, seconds=20.0))]})
        self.until(lambda s: len(s["clips"]) == 3 and all(c["status"] == "ready" for c in s["clips"])
                   and s["audio"] and s["audio"]["status"] == "ready", "clips and song")
        self.assertEqual(self.call("POST", "/api/edits", {"variation": 1})[0], 409, "nothing to open yet")
        self.json("PATCH", "/api/settings", {"length": 10, "variations": 1, "pace": "flow", "overlay": False})
        self.json("POST", "/api/jobs", {"kind": "draft"})
        s = self.until(lambda s: s["job"]["state"] != "running", "the draft")
        self.assertEqual(s["job"]["state"], "done", s["job"].get("error"))

        e = self.json("POST", "/api/edits", {"variation": 1})
        eid, url = e["id"], f"/api/edits/{e['id']}/ops"
        self.assertEqual(self.json("POST", "/api/edits", {"variation": 1})["id"], eid, "the same draft reopens its edit")
        self.assertTrue(self.json("GET", f"/api/edits/{eid}/wave")["peaks"])
        self.assertEqual(self.call("GET", e["song"])[0], 200)

        # A clip that isn't on the board is prepared, then takes the slot.
        key = e["segments"][0]["key"]
        self.assertIn(key, self.json("POST", url, {"op": "replace", "key": key, "path": clips[3]})["pending"])
        s = self.until(lambda s: not s["edit"]["pending"], "the new clip")
        self.assertIsNone(s["editError"])
        first = s["edit"]["segments"][0]
        self.assertEqual(first["name"], Path(clips[3]).name)
        self.assertEqual(len(s["clips"]), 3, "the board is left alone")
        self.assertEqual(self.call("GET", s["edit"]["clips"][first["clip"]]["proxy"])[0], 200)
        self.assertEqual(self.call("POST", url, {"op": "slip", "key": "nope", "src": 1})[0], 400)
        self.json("POST", url, {"op": "slip", "key": key, "src": 0.5})

        # The edit outlives the board, and a restart.
        self.json("DELETE", "/api/clips")
        self.assertEqual(self.call("GET", s["edit"]["clips"][first["clip"]]["strip"])[0], 200)
        again = server.Session()
        self.assertEqual(again.edit_id, eid)
        self.assertEqual(again.edits[eid]["segments"][0]["src"], 0.5)
        again.shutdown()

        self.json("PATCH", f"/api/edits/{eid}", {"name": "My cut", "project": "Client"})
        self.json("POST", "/api/jobs", {"kind": "edit", "edit": eid})
        s = self.until(lambda s: s["job"]["state"] != "running", "the export")
        self.assertEqual(s["job"]["state"], "done", s["job"].get("error"))
        folder = Path(s["job"]["folder"])
        self.assertEqual(folder.parent, paths.export_dir() / "Client")
        video = folder / "DGTLize My cut.mp4"
        p = media.probe(video)
        self.assertEqual((p.width, p.height, media.frame_count(video)), (1080, 1920, s["edit"]["frames"]))
        manifest = json.loads((folder / "manifest.json").read_text())
        self.assertEqual(manifest["cuts"][0]["source_in"], 0.5)
        tl = json.loads((folder / "DGTLize My cut.otio").read_text())
        clip = tl["tracks"]["children"][0]["children"][0]
        self.assertEqual(clip["source_range"]["start_time"]["value"], 15)
        self.assertTrue((folder / "DGTLize My cut.xml").is_file())

        # The export opens on the frame the edit asked for, not one a second later.
        p = media.probe(clips[3])
        sw, sh, x, y = media.cover_crop(p.width, p.height, first["crop_x"], first["crop_y"], 270, 480)

        def source(t: float) -> np.ndarray:
            f = next(media.read_frames(clips[3], t, 0.2, sw, sh, 30))
            return f[y:y + 480, x:x + 270].astype(float)

        got = next(media.read_frames(video, 0.0, 0.2, 270, 480, 30)).astype(float)
        self.assertLess(abs(got - source(0.5)).mean() * 2, abs(got - source(1.5)).mean())

        self.json("DELETE", f"/api/edits/{eid}")
        self.assertIsNone(self.json("GET", "/api/state")["edit"])
        self.assertEqual(self.call("POST", "/api/jobs", {"kind": "nonsense"})[0], 400)


if __name__ == "__main__":
    unittest.main()
