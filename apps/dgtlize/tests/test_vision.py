"""The clip reader: camera moves on synthetic footage whose motion is known."""

from __future__ import annotations

import unittest

import common
from dgtlize import media, vision


class CameraMoves(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.reads = {}
        for motion in common.MOTIONS:
            path = common.moving(motion)
            p = media.probe(path)
            cls.reads[motion] = vision.analyze_window(str(path), 0.0, p.duration, p.width, p.height)

    def test_every_move_is_named(self) -> None:
        for motion, a in self.reads.items():
            with self.subTest(motion=motion):
                self.assertEqual(a.camera, motion)

    def test_screen_direction_follows_the_content(self) -> None:
        # Panning right slides the scene left on screen, and so on.
        self.assertLess(self.reads["pan-right"].screen[0], -0.5)
        self.assertGreater(self.reads["pan-left"].screen[0], 0.5)
        self.assertLess(self.reads["tilt-down"].screen[1], -0.5)
        self.assertGreater(self.reads["tilt-up"].screen[1], 0.5)

    def test_static_is_still_and_stable(self) -> None:
        a = self.reads["static"]
        self.assertLess(a.motion, 0.1)
        self.assertGreater(a.stability, 0.8)

    def test_scores_are_in_range(self) -> None:
        for motion, a in self.reads.items():
            for name in ("motion", "action", "stability", "sharpness", "exposure", "colorfulness",
                         "composition", "quality", "crop_x", "crop_y"):
                v = getattr(a, name)
                self.assertGreaterEqual(v, 0.0, f"{motion}.{name}")
                self.assertLessEqual(v, 1.0, f"{motion}.{name}")

    def test_round_trip(self) -> None:
        a = self.reads["push-in"]
        b = vision.ClipAnalysis.from_dict(a.to_dict())
        self.assertEqual(a.to_dict(), b.to_dict())

    def test_interest_scan_picks_a_window_inside_the_clip(self) -> None:
        path = common.moving("pan-left", seed=9, seconds=9.0)
        p = media.probe(path)
        start, curve = vision.scan_interest(str(path), p.duration, p.width, p.height, 5.0)
        self.assertGreaterEqual(start, 0.0)
        self.assertLessEqual(start + 5.0, p.duration + 1e-6)
        self.assertTrue(curve)


if __name__ == "__main__":
    unittest.main()
