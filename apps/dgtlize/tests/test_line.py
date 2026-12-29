"""The line: what runs next, what one failure touches, and what survives a restart. Nothing is drawn here."""

from __future__ import annotations

import shutil
import unittest
from types import SimpleNamespace

import common                      # noqa: F401 - sets the folders
from dgtlize import line as L, paths

CLIPS = [{"id": f"{i:016x}", "path": f"/c/{i}.mp4", "start": 0.0, "vault": None} for i in range(3)]
SONG = {"source": "/s/night.wav", "sound": None, "loop": None, "start": None}


class Line(unittest.TestCase):
    def setUp(self) -> None:
        (paths.data_dir() / "made.json").unlink(missing_ok=True)
        shutil.rmtree(paths.data_dir() / "takes", ignore_errors=True)
        self.started, self.needs, self.busy = [], "", False
        self.line = self.open()

    def open(self) -> L.Line:
        def start(spec):
            job = SimpleNamespace(spec=spec, state="running", progress=0.0, error=None, result=None, cancel=lambda: setattr(job, "state", "cancelled"))
            self.started.append(job)
            return job
        return L.Line(start, lambda: self.busy, lambda r: self.needs, lambda often=False: None)

    def make(self, n: int, pairs=(("drive", 15),), quick: bool = True, **kw) -> list[dict]:
        return self.line.make(n, CLIPS, [SONG], list(pairs), overlay=True, quick=quick, **kw)

    def end(self, *made: int, state: str = "done", failed: tuple = (), error: str | None = None) -> None:
        job = self.started[-1]
        for n in made:
            self.line.event(job, {"event": "made", "n": n, "file": f"/v/{n}.mp4", "still": None, "folder": None, "cuts": 9, "seconds": 15.0, "took": 3.0})
        for n in failed:
            self.line.event(job, {"event": "failed", "n": n, "message": "no room"})
        job.state, job.error = state, error
        self.line.ended(job)
        self.line.nudge()

    def states(self) -> dict[int, str]:
        return {i["n"]: i["state"] for i in self.line.items}

    def test_the_count_is_shared_over_every_kind(self) -> None:
        its = self.make(20, [("drive", 15), ("flow", 15), ("slow", 30)])
        self.assertEqual([sum(i["pace"] == p for i in its) for p in ("drive", "flow", "slow")], [7, 7, 6])
        self.assertEqual([i["n"] for i in its], list(range(1, 21)))
        with self.assertRaises(L.LineError):
            self.make(2, [("drive", 15), ("flow", 15), ("slow", 30)])
        with self.assertRaises(L.LineError):
            self.make(101)

    def test_three_of_one_kind_run_at_once_then_the_next(self) -> None:
        self.make(4)
        self.make(1, [("slow", 30)])
        self.assertEqual([p["n"] for p in self.started[0].spec["picks"]], [1, 2, 3])
        self.end(1, 2, 3)
        self.assertEqual([p["n"] for p in self.started[1].spec["picks"]], [4])
        self.end(4)
        self.assertEqual([p["n"] for p in self.started[2].spec["picks"]], [5])
        self.assertIsNotNone(self.line.view()["left"])

    def test_one_failure_leaves_the_rest(self) -> None:
        self.make(4)
        self.end(1, 3, failed=(2,))
        self.assertEqual(self.states(), {1: "done", 2: "failed", 3: "done", 4: "running"})
        self.line.retry([2])
        self.assertEqual(self.line.find(2)["state"], "waiting")

    def motion(self, project: str = "p1") -> int:
        return self.line.add("motion", "The building", {"kind": "motion", "project": project, "write": True}, project=project)["n"]

    def test_a_motion_video_that_stops_is_tried_once_more_with_the_storyboard_it_has(self) -> None:
        self.motion()
        self.line.event(self.started[0], {"event": "written"})
        self.end(state="error", error="it stopped")
        self.assertEqual((self.states(), len(self.started)), ({1: "running"}, 2))
        self.assertFalse(self.started[1].spec["write"])
        self.assertFalse(self.open().find(1)["spec"]["write"])                  # and after a restart
        self.end(state="error", error="it stopped")
        self.assertEqual((self.states(), len(self.started), self.line.find(1)["error"]), ({1: "failed"}, 2, "it stopped"))
        self.line.retry([1])                                                    # a person asking gets both tries again
        self.end(state="error", error="it stopped")
        self.assertEqual(self.states(), {1: "running"})

    def test_a_failure_leaves_the_list_once_the_same_thing_is_asked_for_again(self) -> None:
        for p in ("p1", "p2"):
            self.motion(p)
            self.end(state="error", error="it stopped")
            self.end(state="error", error="it stopped")
        seen = lambda: [(i["n"], i["state"]) for i in self.line.view()["items"]]          # noqa: E731
        self.assertEqual((seen(), self.line.failed()), ([(2, "failed"), (1, "failed")], [1, 2]))
        self.motion("p1")
        self.assertEqual((seen(), self.line.failed()), ([(3, "running"), (2, "failed")], [2]))
        self.line.cancel([3])                                                   # called off, so the first is the last word again
        self.line.ended(self.started[-1])
        self.assertEqual(self.line.failed(), [1, 2])
        self.make(1)
        self.end(state="error", error="no clips")
        self.assertIn(4, self.line.failed())                                    # a montage has nothing to be matched by

    def test_a_recipe_that_cannot_be_read_fails_once(self) -> None:
        """Not three at a time through a hundred videos."""
        self.make(9)
        self.end(state="error", error="Only 1 of its clips could be read.")
        self.assertEqual(set(self.states().values()), {"failed"})
        self.assertEqual(len(self.started), 1)

    def test_cancelling_one_of_three_puts_the_others_back(self) -> None:
        self.make(3)
        self.line.cancel([2])
        self.assertEqual(self.started[0].state, "cancelled")
        self.line.ended(self.started[0])
        self.assertEqual(self.states(), {1: "waiting", 2: "cancelled", 3: "waiting"})
        self.line.nudge()
        self.assertEqual([p["n"] for p in self.started[1].spec["picks"]], [1, 3])

    def test_a_quick_look_survives_cancelling_its_full_size(self) -> None:
        self.make(1)
        self.end(1)
        self.line.finish([1])
        self.assertFalse(self.started[1].spec["quick"])
        self.line.cancel([1])
        it = self.line.find(1)
        self.assertEqual((it["state"], it["have"], it["want"], it["file"]), ("done", "quick", "quick", "/v/1.mp4"))
        self.line.ended(self.started[1])
        self.line.finish([1])
        self.assertRaises(L.LineError, self.line.finish, [1])

    def test_it_waits_for_clips_the_window_and_a_pause(self) -> None:
        self.needs = "Waiting for 2 clips"
        self.make(1)
        self.assertEqual((self.started, self.line.find(1)["label"]), ([], "Waiting for 2 clips"))
        self.needs, self.busy = "", True
        self.line.nudge()
        self.assertEqual(self.started, [])
        self.busy = False
        self.line.pause(True)
        self.line.nudge()
        self.assertEqual(self.started, [])
        self.line.pause(False)
        self.assertEqual(len(self.started), 1)

    def test_one_that_waits_does_not_hold_up_the_others(self) -> None:
        self.needs = "Waiting for 1 clip"
        self.make(1)
        self.line.add("motion", "Notes", {"kind": "motion", "task": "make", "project": "notes"})
        self.assertEqual(self.started[0].spec["project"], "notes")

    def test_it_is_all_there_after_a_restart(self) -> None:
        self.make(5, name="Night", project="Shoes")
        self.end(1, 2, 3)
        self.line.closing()
        again = self.open()
        self.assertEqual({i["n"]: i["state"] for i in again.items}, {1: "done", 2: "done", 3: "done", 4: "waiting", 5: "waiting"})
        self.assertEqual((again.next_n, again.view()["items"][0]["batch"]), (6, "Night"))
        self.assertTrue(again.find(1)["gone"], "its file isn't there")
        again.nudge()
        self.assertEqual([p["n"] for p in self.started[-1].spec["picks"]], [4, 5])

    def test_a_long_list_keeps_what_was_made(self) -> None:
        self.make(2)
        self.end(1, 2)
        self.line.pause(True)
        for _ in range(2):
            self.line.cancel([i["n"] for i in self.make(100)])
        self.make(100)
        self.make(100)
        v = self.line.view()
        self.assertEqual([i["n"] for i in v["items"][-2:]], [2, 1], "cancelled ones are forgotten before finished ones")
        self.assertEqual((v["waiting"], sum(i["state"] == "waiting" for i in v["items"])), (200, 200), "and nothing waiting is left out")

    def test_what_is_forgotten_takes_only_its_own_folder(self) -> None:
        its = self.make(1)
        self.end(1)
        d, other = L.takes() / its[0]["recipe"], L.takes() / "keep"
        d.mkdir(), other.mkdir()
        self.line.forget([1])
        self.assertEqual((d.exists(), other.exists(), self.line.items), (False, True, []))


if __name__ == "__main__":
    unittest.main()
