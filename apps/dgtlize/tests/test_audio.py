"""The beat engine against drum loops whose every beat, bar and drop is known."""

from __future__ import annotations

import unittest

import numpy as np

import common  # noqa: F401  (sets the data dir)
from dgtlize import audio


def nearest(xs: np.ndarray, t: float) -> float:
    return float(np.min(np.abs(xs - t))) if xs.size else 1e9


class BeatTracking(unittest.TestCase):
    CASES = (97, 120, 128, 140, 174)

    @classmethod
    def setUpClass(cls) -> None:
        cls.results = {bpm: audio.analyze(common.loop(bpm)) for bpm in cls.CASES}

    def test_tempo_within_one_bpm(self) -> None:
        for bpm, a in self.results.items():
            with self.subTest(bpm=bpm):
                self.assertLess(abs(a.bpm - bpm), 1.0, f"read {a.bpm:.2f}")

    def test_beats_land_within_35ms(self) -> None:
        for bpm, a in self.results.items():
            with self.subTest(bpm=bpm):
                beat = 60.0 / bpm
                truth = np.arange(0.0, a.duration - beat, beat)[1:]
                err = np.array([nearest(a.beats, t) for t in truth])
                self.assertGreaterEqual(np.mean(err < 0.035), 0.95, f"matched {np.mean(err < 0.035):.0%}")
                self.assertLess(np.median(err), 0.015)

    def test_downbeats_are_bar_starts(self) -> None:
        for bpm, a in self.results.items():
            with self.subTest(bpm=bpm):
                bar = 240.0 / bpm
                truth = np.arange(bar * 2, a.duration - bar, bar)   # the loud bars
                err = np.array([nearest(a.downbeats, t) for t in truth])
                self.assertGreaterEqual(np.mean(err < 0.04), 0.8, f"matched {np.mean(err < 0.04):.0%}")

    def test_drop_is_where_the_kick_comes_in(self) -> None:
        for bpm, a in self.results.items():
            with self.subTest(bpm=bpm):
                self.assertLess(abs(a.drop - 2 * 240.0 / bpm), 0.06, f"drop at {a.drop:.3f}")

    def test_offset_start(self) -> None:
        a = audio.analyze(common.loop(120, first_beat=0.37))
        err = [nearest(a.beats, 0.37 + k * 0.5) for k in range(2, 40)]
        self.assertLess(max(err), 0.035)

    def test_best_window_starts_on_a_downbeat_and_fits(self) -> None:
        a = self.results[128]
        for length in (10.0, 15.0):
            s = a.best_window(length)
            self.assertLessEqual(s + length, a.duration + 1e-6)
            self.assertLess(nearest(a.downbeats, s), 1e-6)

    def test_envelopes_have_one_value_per_frame(self) -> None:
        a = self.results[120]
        env = audio.envelopes(a, 2.0, 10.0, 30.0)
        for name in ("bass", "hit", "high", "level"):
            self.assertEqual(env[name].shape, (300,), name)
            self.assertTrue(np.all((env[name] >= 0) & (env[name] <= 1.0 + 1e-6)), name)

    def test_save_and_load_round_trip(self) -> None:
        a = self.results[140]
        path = common.ROOT / "a140.npz"
        a.save(path)
        b = audio.AudioAnalysis.load(path)
        self.assertAlmostEqual(a.bpm, b.bpm)
        np.testing.assert_allclose(a.beats, b.beats)
        self.assertEqual(a.summary()["drop"], b.summary()["drop"])


if __name__ == "__main__":
    unittest.main()
