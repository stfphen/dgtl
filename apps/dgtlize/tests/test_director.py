"""The director's promises: cuts on the music, exact length, no lazy repeats, and
variations that are genuinely different edits."""

from __future__ import annotations

import unittest

import numpy as np

import common
from dgtlize import audio, director, media, vibes, vision

FPS = 30.0


def shots() -> list[director.Shot]:
    out = []
    for i, path in enumerate(common.clip_set(8)):
        p = media.probe(path)
        a = vision.analyze_window(str(path), 0.0, 5.0, p.width, p.height)
        out.append(director.Shot(id=f"{i:016x}", name=path.name, path=str(path), window_start=0.0,
                                 shot_fps=30.0, src_fps=p.fps, src_duration=p.duration, a=a))
    return out


class Director(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.shots = shots()
        cls.audio = audio.analyze(common.loop(124, seconds=30.0))
        cls.start = cls.audio.best_window(15.0)
        cls.plans = {key: director.variations(cls.shots, cls.audio, cls.start, 15.0, vibes.get(key), 3,
                                              fps=FPS, base_seed=42)
                     for key in ("hype", "cinematic", "glitch")}

    def beat_frames(self, subdivide: int = 1) -> np.ndarray:
        """Tracked beats, each gap split into `subdivide` equal steps, in window frames."""
        beats = list(self.audio.beats) + [self.audio.beats[-1] + 60.0 / self.audio.bpm]
        grid = []
        for b, nxt in zip(beats, beats[1:]):
            for k in range(subdivide):
                grid.append((b + (nxt - b) * k / subdivide - self.start) * FPS)
        return np.array(grid)

    def test_frames_cover_the_length_exactly(self) -> None:
        for key, plans in self.plans.items():
            for p in plans:
                with self.subTest(vibe=key, variation=p["variation"]):
                    segs = p["segments"]
                    self.assertEqual(p["frames"], 450)
                    self.assertEqual(segs[0]["f0"], 0)
                    self.assertEqual(segs[-1]["f1"], p["frames"])
                    for a, b in zip(segs, segs[1:]):
                        self.assertEqual(a["f1"], b["f0"])
                        self.assertGreater(a["f1"], a["f0"])

    def test_cuts_land_on_the_beat(self) -> None:
        beats, quarters = self.beat_frames(1), self.beat_frames(4)
        for key, plans in self.plans.items():
            for p in plans:
                with self.subTest(vibe=key, variation=p["variation"]):
                    cuts = np.array([s["f0"] for s in p["segments"][1:]], float)
                    on_beat = np.array([np.min(np.abs(beats - c)) <= 1.0 for c in cuts])
                    on_grid = np.array([np.min(np.abs(quarters - c)) <= 1.0 for c in cuts])
                    self.assertTrue(on_grid.all(), f"off-grid cuts at frames {cuts[~on_grid]}")
                    self.assertGreaterEqual(on_beat.mean(), 0.6, f"only {on_beat.mean():.0%} on a beat")

    def test_no_shot_follows_itself_except_in_a_stutter(self) -> None:
        for key, plans in self.plans.items():
            for p in plans:
                segs = p["segments"]
                for a, b in zip(segs, segs[1:]):
                    if b["stutter"] and a["stutter"] == b["stutter"]:
                        self.assertEqual(a["shot"], b["shot"], "a stutter re-triggers one shot")
                        continue
                    with self.subTest(vibe=key, variation=p["variation"], at=b["f0"]):
                        self.assertNotEqual(a["shot"], b["shot"])

    def test_variations_are_different_edits(self) -> None:
        for key, plans in self.plans.items():
            with self.subTest(vibe=key):
                orders = [tuple(p["order"]) for p in plans]
                self.assertEqual(len(set(orders)), len(orders))
                openers = [p["order"][0] for p in plans]
                self.assertEqual(len(set(openers)), len(openers), "each variation opens on its own shot")

    def test_same_seed_same_edit(self) -> None:
        v = vibes.get("hype")
        a = director.plan(self.shots, self.audio, self.start, 15.0, v, seed=7, fps=FPS)
        b = director.plan(self.shots, self.audio, self.start, 15.0, v, seed=7, fps=FPS)
        self.assertEqual(a["order"], b["order"])
        self.assertEqual([s["src_in"] for s in a["segments"]], [s["src_in"] for s in b["segments"]])

    def test_source_spans_stay_inside_the_window(self) -> None:
        by_id = {s.id: s for s in self.shots}
        for key, plans in self.plans.items():
            for p in plans:
                for s in p["segments"]:
                    sh = by_id[s["shot"]]
                    dur = (s["f1"] - s["f0"]) / FPS
                    need = dur * director.mean_rate(s["mode"], sh.shot_fps) * s["rate_scale"]
                    with self.subTest(vibe=key, at=s["f0"]):
                        self.assertGreaterEqual(s["src_in"], 0.0)
                        self.assertLessEqual(s["src_in"] + need, sh.window + 0.05)

    def test_every_decision_says_why(self) -> None:
        for key, plans in self.plans.items():
            for p in plans:
                self.assertTrue(p["segments"][0]["reasons"][0].startswith(("opener", "on the drop")))
                for s in p["segments"]:
                    self.assertTrue(s["reasons"], f"{key} segment {s['index']} has no reason")

    def test_pacing_matches_the_vibe(self) -> None:
        mean_len = {key: np.mean([s["f1"] - s["f0"] for p in plans for s in p["segments"]]) / FPS
                    for key, plans in self.plans.items()}
        self.assertGreater(mean_len["cinematic"], mean_len["hype"])
        self.assertGreater(mean_len["cinematic"], mean_len["glitch"])


if __name__ == "__main__":
    unittest.main()
