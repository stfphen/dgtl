"""The director's promises: cuts on the music, exact length, no lazy repeats, variations
that are genuinely different edits, and a cut built from in/out points, pacing and
camera moves rather than effects."""

from __future__ import annotations

import unittest

import numpy as np

import common
from dgtlize import audio, director, media, pace, vision

FPS = 30.0
PACES = ("drive", "flow", "slow")


def shot(path, i: int, vault: dict | None = None) -> director.Shot:
    p = media.probe(path)
    a = vision.analyze_window(str(path), 0.0, 5.0, p.width, p.height)
    return director.Shot(id=f"{i:016x}", name=path.name, path=str(path), window_start=0.0,
                         shot_fps=30.0, src_fps=p.fps, src_duration=p.duration, a=a, vault=vault)


def shots() -> list[director.Shot]:
    return [shot(path, i) for i, path in enumerate(common.clip_set(8))]


class Director(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.shots = shots()
        cls.audio = audio.analyze(common.loop(124, seconds=30.0))
        cls.start = cls.audio.best_window(15.0)
        cls.plans = {key: director.variations(cls.shots, cls.audio, cls.start, 15.0, pace.get(key), 3,
                                              fps=FPS, base_seed=42)
                     for key in PACES}

    def beat_frames(self, subdivide: int = 1) -> np.ndarray:
        """Tracked beats, each gap split into `subdivide` equal steps, in window frames."""
        beats = list(self.audio.beats) + [self.audio.beats[-1] + 60.0 / self.audio.bpm]
        grid = []
        for b, nxt in zip(beats, beats[1:]):
            for k in range(subdivide):
                grid.append((b + (nxt - b) * k / subdivide - self.start) * FPS)
        return np.array(grid)

    def all_plans(self):
        for key, plans in self.plans.items():
            for p in plans:
                yield key, p

    def test_frames_cover_the_length_exactly(self) -> None:
        for key, p in self.all_plans():
            with self.subTest(pace=key, variation=p["variation"]):
                segs = p["segments"]
                self.assertEqual(p["frames"], 450)
                self.assertEqual(segs[0]["f0"], 0)
                self.assertEqual(segs[-1]["f1"], p["frames"])
                for a, b in zip(segs, segs[1:]):
                    self.assertEqual(a["f1"], b["f0"])
                    self.assertGreater(a["f1"], a["f0"])

    def test_cuts_land_on_the_beat(self) -> None:
        beats, halves = self.beat_frames(1), self.beat_frames(2)
        for key, p in self.all_plans():
            with self.subTest(pace=key, variation=p["variation"]):
                cuts = np.array([s["f0"] for s in p["segments"][1:]], float)
                on_beat = np.array([np.min(np.abs(beats - c)) <= 1.0 for c in cuts])
                on_grid = np.array([np.min(np.abs(halves - c)) <= 1.0 for c in cuts])
                self.assertTrue(on_grid.all(), f"off-grid cuts at frames {cuts[~on_grid]}")
                self.assertGreaterEqual(on_beat.mean(), 0.75, f"only {on_beat.mean():.0%} on a beat")

    def test_hard_cuts_only_and_never_sped_up(self) -> None:
        for key, p in self.all_plans():
            for s in p["segments"]:
                with self.subTest(pace=key, at=s["f0"]):
                    self.assertEqual(s["transition"], "cut")
                    self.assertGreaterEqual(s["rate"], 0.5)
                    self.assertLessEqual(s["rate"], 1.0 + 1e-6)
                    for gone in ("mode", "stutter", "rate_scale", "fx"):
                        self.assertNotIn(gone, s)

    def test_no_shot_follows_itself(self) -> None:
        for key, p in self.all_plans():
            segs = p["segments"]
            for a, b in zip(segs, segs[1:]):
                with self.subTest(pace=key, variation=p["variation"], at=b["f0"]):
                    self.assertNotEqual(a["shot"], b["shot"])

    def test_variations_are_different_edits(self) -> None:
        for key, plans in self.plans.items():
            with self.subTest(pace=key):
                orders = [tuple(p["order"]) for p in plans]
                self.assertEqual(len(set(orders)), len(orders))
                openers = [p["order"][0] for p in plans]
                self.assertEqual(len(set(openers)), len(openers), "each variation opens on its own shot")

    def test_same_seed_same_edit(self) -> None:
        v = pace.get("drive")
        a = director.plan(self.shots, self.audio, self.start, 15.0, v, seed=7, fps=FPS)
        b = director.plan(self.shots, self.audio, self.start, 15.0, v, seed=7, fps=FPS)
        self.assertEqual(a["order"], b["order"])
        self.assertEqual([s["src_in"] for s in a["segments"]], [s["src_in"] for s in b["segments"]])

    def test_source_spans_stay_inside_the_window(self) -> None:
        by_id = {s.id: s for s in self.shots}
        for key, p in self.all_plans():
            for s in p["segments"]:
                sh = by_id[s["shot"]]
                need = (s["f1"] - s["f0"]) / FPS * s["rate"]
                with self.subTest(pace=key, at=s["f0"]):
                    self.assertGreaterEqual(s["src_in"], 0.0)
                    self.assertLessEqual(s["src_in"] + need, sh.window + 0.05)

    def test_one_shot_never_shows_the_same_moment_twice(self) -> None:
        for key, p in self.all_plans():
            spans: dict[str, list[tuple[float, float]]] = {}
            for s in p["segments"]:
                a = s["src_in"]
                b = a + (s["f1"] - s["f0"]) / FPS * s["rate"]
                for c, d in spans.get(s["shot"], []):
                    with self.subTest(pace=key, variation=p["variation"], at=s["f0"]):
                        self.assertLess(max(0.0, min(b, d) - max(a, c)), 0.5 * (b - a) + 1e-6)
                spans.setdefault(s["shot"], []).append((a, b))

    def test_every_decision_says_why(self) -> None:
        for key, p in self.all_plans():
            self.assertTrue(p["segments"][0]["reasons"][0].startswith(("opener", "on the drop")))
            for s in p["segments"]:
                self.assertTrue(s["reasons"], f"{key} segment {s['index']} has no reason")

    def test_nothing_is_stretched_to_fill_a_slot(self) -> None:
        """30 fps footage never gets blended slow motion just to cover a long slot."""
        for key, p in self.all_plans():
            for s in p["segments"]:
                with self.subTest(pace=key, at=s["f0"]):
                    self.assertEqual(s["rate"], 1.0)
                    self.assertFalse(any(r.startswith("window is short") for r in s["reasons"]))

    def test_paces_order_by_shot_length(self) -> None:
        mean_len = {key: np.mean([s["f1"] - s["f0"] for p in plans for s in p["segments"]]) / FPS
                    for key, plans in self.plans.items()}
        self.assertLess(mean_len["drive"], mean_len["flow"])
        self.assertLess(mean_len["flow"], mean_len["slow"])

    def test_catalogue(self) -> None:
        self.assertEqual([p["key"] for p in pace.catalogue()], list(PACES))
        self.assertEqual(pace.DEFAULT, "drive")
        with self.assertRaises(ValueError):
            pace.get("glitch")


class Drop(unittest.TestCase):
    """Four quiet bars, then the drop: the cuts tighten into it and the drop shot holds."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.shots = shots()
        cls.audio = audio.analyze(common.loop(124, seconds=30.0, quiet_bars=4))
        cls.period = 60.0 / cls.audio.bpm
        cls.plans = {key: [director.plan(cls.shots, cls.audio, 0.0, 15.0, pace.get(key), seed=s, fps=FPS)
                           for s in (3, 11, 29)] for key in PACES}

    def test_the_drop_is_found(self) -> None:
        self.assertAlmostEqual(self.audio.drop, 16 * self.period, delta=0.3)

    def test_a_cut_lands_on_the_drop_and_holds(self) -> None:
        for key, plans in self.plans.items():
            hold = pace.get(key).drop_hold * self.period
            for p in plans:
                with self.subTest(pace=key, seed=p["seed"]):
                    self.assertIsNotNone(p["drop"])
                    seg = next((s for s in p["segments"] if s["drop"]), None)
                    self.assertIsNotNone(seg, "no cut on the drop")
                    self.assertLessEqual(abs(seg["f0"] - p["drop"]), 1)
                    dur = (seg["f1"] - seg["f0"]) / FPS
                    left = p["length"] - seg["f0"] / FPS
                    self.assertGreaterEqual(dur, 0.7 * min(hold, left))

    def test_cuts_quicken_into_the_drop(self) -> None:
        for key in ("drive", "flow"):
            build, before = [], []
            for p in self.plans[key]:
                for s in p["segments"]:
                    if s["drop"] or s["f0"] >= p["drop"]:
                        continue
                    (build if s["build"] else before).append(s["f1"] - s["f0"])
            with self.subTest(pace=key):
                self.assertTrue(build and before)
                self.assertLess(np.mean(build), np.mean(before))


class Continuity(unittest.TestCase):
    """Pans to the left cut to pans to the left: the move carries across the cut."""

    @classmethod
    def setUpClass(cls) -> None:
        paths = [common.moving("pan-left", seed=s, seconds=6.0) for s in (21, 22, 23)] + \
                [common.moving("pan-right", seed=s, seconds=6.0) for s in (24, 25, 26)]
        cls.shots = [shot(p, i) for i, p in enumerate(paths)]
        cls.audio = audio.analyze(common.loop(124, seconds=30.0))

    def test_the_fixtures_read_as_pans(self) -> None:
        self.assertEqual([s.a.camera for s in self.shots], ["pan-left"] * 3 + ["pan-right"] * 3)

    def test_moves_carry_across_cuts(self) -> None:
        cam = {s.id: s.a.camera for s in self.shots}
        same, total = 0, 0
        for key in ("drive", "flow"):
            for seed in (1, 2, 3, 4):
                p = director.plan(self.shots, self.audio, 0.0, 15.0, pace.get(key), seed=seed, fps=FPS)
                for a, b in zip(p["order"], p["order"][1:]):
                    same += cam[a] == cam[b]
                    total += 1
        # In a random order, the next of the other five shots shares the direction 2 times in 5.
        self.assertGreater(same / total, 0.65, f"only {same}/{total} cuts carry the move")


class ClipVaultTaste(unittest.TestCase):
    """What the owner marked in ClipVault steers the cut: flagged files sink, favourites rise."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.base = shots()
        cls.audio = audio.analyze(common.loop(124, seconds=30.0))
        cls.start = cls.audio.best_window(15.0)

    def counts(self, pool: list[director.Shot]) -> dict[str, int]:
        plans = director.variations(pool, self.audio, self.start, 15.0, pace.get("flow"), 3,
                                    fps=FPS, base_seed=9)
        return {s.id: sum(p["order"].count(s.id) for p in plans) for s in pool}

    def with_vault(self, sid: str, vault: dict) -> list[director.Shot]:
        return [director.Shot(**{**s.__dict__, "vault": vault}) if s.id == sid else s for s in self.base]

    def test_flagged_files_are_used_less(self) -> None:
        base = self.counts(self.base)
        top = max(base, key=base.get)
        flagged = self.counts(self.with_vault(top, {"flags": ["blurry", "low_light"]}))
        self.assertLess(flagged[top], base[top])

    def test_favourites_are_used_more_and_say_so(self) -> None:
        base = self.counts(self.base)
        low = min(base, key=base.get)
        pool = self.with_vault(low, {"favorite": True, "rating": 5})
        self.assertGreater(self.counts(pool)[low], base[low])
        p = director.plan(pool, self.audio, self.start, 15.0, pace.get("flow"), seed=9, fps=FPS)
        why = [r for s in p["segments"] if s["shot"] == low for r in s["reasons"]]
        self.assertIn("a favourite in ClipVault", why)

    def test_clipvault_scale_fills_in_without_a_face(self) -> None:
        s = self.base[0]
        self.assertEqual(s.a.faces, 0)
        tagged = director.Shot(**{**s.__dict__, "vault": {"scale": "close"}})
        self.assertEqual(tagged.scale, "close")


if __name__ == "__main__":
    unittest.main()
