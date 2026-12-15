"""The clip reader: camera moves on synthetic footage whose motion is known."""

from __future__ import annotations

import unittest

import numpy as np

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


class Roll(unittest.TestCase):
    """The flow fit on exact flow fields: a roll needs both halves of a rotation."""

    def setUp(self) -> None:
        self.w, self.h = 96, 160
        self.fit = vision._SimilarityFit(self.w, self.h)
        ys, xs = np.mgrid[0:self.h, 0:self.w].astype(np.float32)
        self.x, self.y = xs - self.w / 2.0, ys - self.h / 2.0

    def roll_of(self, u: np.ndarray, v: np.ndarray) -> float:
        return float(self.fit.fit(np.dstack([u, v]).astype(np.float32))[0][3])

    def test_a_roll_is_a_roll(self) -> None:
        r = 0.01
        self.assertAlmostEqual(self.roll_of(-r * self.y, r * self.x), r, places=4)
        self.assertAlmostEqual(self.roll_of(r * self.y, -r * self.x), -r, places=4)

    def test_parallax_shear_is_not_a_roll(self) -> None:
        """Near ground sliding faster than the horizon: horizontal flow that grows with height."""
        k = 0.02
        self.assertEqual(self.roll_of(1.0 + k * self.y, 0.0 * self.x), 0.0)

    def test_pans_and_zooms_are_not_rolls(self) -> None:
        self.assertEqual(self.roll_of(np.full_like(self.x, 2.0), np.zeros_like(self.x)), 0.0)
        self.assertAlmostEqual(self.roll_of(0.01 * self.x, 0.01 * self.y), 0.0, places=6)
