"""python3 -m unittest discover -s tools/tests   (standard library only; no films, ffmpeg or network)"""
import copy
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import recut  # noqa: E402

LINES = {(1, 1): (5.0, 15.0), (1, 2): (16.0, 20.0), (2, 1): (40.0, 60.0), (2, 2): (61.0, 70.0)}
FILM = {"id": "rain", "file": "films/rain.mp4", "brand": "A Brand", "campaign": "Rain", "label": "Paid partnership", "posted": "2025-08-07", "seconds": 30.0, "width": 576, "height": 1024,
        "creatorCleared": True, "brandCleared": False, "watermark": "yes"}
LIB = {"creator": "A Creator", "films": [FILM], "stills": [], "_items": {"rain": FILM, "shot": {"id": "shot", "creatorCleared": True, "use": "evidence"}, "theirs": {**FILM, "creatorCleared": False}}}
SPEC = {"slug": "a", "format": "story-cut", "creator": "c", "episode": "e", "hook": "h", "tie": "t", "status": "proof", "end": {"title": "t", "line": "l"},
        "audio": [{"from": "1.1", "to": "1.2", "lead": 0, "tail": 0}, {"from": "2.1", "to": "2.1", "lead": 0, "tail": 0}],
        "shots": [{"at": "1.1", "use": "rain", "in": 0}, {"at": "2.1-0", "use": "rain", "in": 5}]}


def spec(**changes):
    return {**copy.deepcopy(SPEC), **changes}


class Times(unittest.TestCase):
    def test_a_line_and_an_offset(self):
        self.assertEqual(recut.seconds_of("2.1+2.5", LINES), 42.5)
        for bad in ("9.9", "2.1 + 1", "soon"):
            with self.assertRaises(recut.RecutError):
                recut.seconds_of(bad, LINES)

    def test_two_stretches_play_back_to_back(self):
        ranges = recut.ranges_of(SPEC, LINES)
        self.assertEqual(ranges, [(5.0, 20.0), (40.0, 60.0)])
        self.assertEqual([recut.placed(t, ranges) for t in (5, 40, 50, 30)], [0, 15, 25, None])

    def test_the_lines_either_side_never_leak_in(self):
        ranges = recut.ranges_of(spec(audio=[{"from": "1.2", "to": "1.2", "lead": 5, "tail": 30}, {"from": "2.1", "to": "2.1", "lead": 0, "tail": 9}]), LINES)
        self.assertEqual(ranges, [(15.0, 39.97), (40.0, 60.97)])

    def test_shots_fill_the_whole_length(self):
        shots = recut.shot_list(SPEC, recut.ranges_of(SPEC, LINES), LINES)
        self.assertEqual([(a, n) for a, n, _ in shots], [(0, 450), (450, 600)])

    def test_a_shot_outside_the_sound_is_refused(self):
        with self.assertRaises(recut.RecutError):
            recut.shot_list(spec(shots=[SPEC["shots"][0], {"at": "1.2+9", "use": "rain"}]), recut.ranges_of(SPEC, LINES), LINES)


class Rules(unittest.TestCase):
    def test_a_good_recut_passes(self):
        self.assertEqual(recut.faults(SPEC, LIB, LINES), [])

    def test_what_is_refused(self):
        for name, shot in (("not agreed", {"at": "1.1", "use": "theirs"}), ("evidence", {"at": "1.1", "use": "shot"}), ("ends at", {"at": "1.1", "use": "rain", "in": 20}), ("not in the library", {"at": "1.1", "use": "x"})):
            found = recut.faults(spec(shots=[shot, SPEC["shots"][1]]), LIB, LINES)
            self.assertTrue(any(name in f for f in found), (name, found))
        self.assertIn("tie is missing", recut.faults(spec(tie=""), LIB, LINES))

    def test_speed_and_zoom_have_limits(self):
        for change in ({"speed": 0.1}, {"zoom": 3}):
            self.assertIn("shot 1: speed is 0.2 to 2 and zoom is 1 to 2", recut.faults(spec(shots=[{**SPEC["shots"][0], **change}, SPEC["shots"][1]]), LIB, LINES))

    def test_the_brand_is_asked_separately(self):
        self.assertTrue(any("A Brand" in x for x in recut.to_clear(SPEC, LIB)))

    def test_other_people_are_asked_separately(self):
        self.assertTrue(any("Look through every shot" in x for x in recut.to_clear(SPEC, LIB)))
        self.assertTrue(any("two friends" in x for x in recut.to_clear(SPEC, {**LIB, "_items": {"rain": {**FILM, "others": "two friends"}}})))

    def test_the_credit_names_the_brand_and_the_label(self):
        self.assertEqual(recut.credit(FILM, LIB), "Film: A Creator for A Brand, 2025. A paid partnership")


class Captions(unittest.TestCase):
    def test_no_word_is_lost_and_none_is_too_long(self):
        for text in ("Nothing.", "In the last shot there are four people down there, and they're tiny. The lights are coming on below. And behind all of it, the sky's gone orange.",
                     "It says he comes up with the idea and then he directs it and then he edits all of it with a team or with nobody"):
            parts = recut.phrases(text)
            self.assertEqual(" ".join(parts), text)
            self.assertLessEqual(max(map(len, parts)), 50, parts)


if __name__ == "__main__":
    unittest.main()
