"""The DGTL Universe in Motion: bringing it in from a checkout, what a scene may ask of it, the brief,
the credits, and serving it. The checkout here is a small made-up one; the drawing is tested only where
the real one is, because the people in it are real and never come into this repository."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import common  # noqa: F401  (points the app at a scratch folder)
import numpy as np
from dgtlize import paths
from dgtlize.motion import api, jobs, project as P, render, storyboard, universe

REAL = universe.guess()
CAST = {"people": {"ana": {"name": "Ana", "role": "Painter", "tint": "#112233"}, "bo": {"name": "Bo"}, "cy": {"name": "Cy"}, "di": {"name": "Di"}},
        "monsters": {"dread": {"name": "The Dread"}}}
PLACES = {"places": {
    "corner": {"name": "Sample Corner", "cross": ["A", "B"], "look": "A corner, with shops, and a very long description that goes on past the point where anyone would read it in a list."},
    "shop": {"name": "The shop", "room": "shop", "look": "A shop."}, "hall": {"name": "DGTL Tower, Hall", "tower": "hall", "look": "A hall."},
    "hall-day": {"name": "DGTL Tower, Hall, daytime", "tower": "hall", "lit": "day", "look": "A hall."}, "block": {"name": "DGTL Tower", "outside": "building", "look": "A tower."},
    "museum": {"name": "The museum", "museum": "one", "look": "Someone's paintings."}, "bar": {"name": "The bar", "venue": "bar", "look": "Someone's bar."}}}


def git(d: Path, *a: str) -> str:
    env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.com", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.com"}
    return subprocess.run(["git", "-C", str(d), *a], check=True, capture_output=True, text=True, env=env).stdout


def checkout(d: Path) -> Path:
    files = {p: "export const here = 1;\n" for p in universe.ROOTS}
    files["game/world.js"] = 'import { THREE } from "/game/lib/three.js";\nimport "./lib/near.js";\nexport const model = "/game/assets/tree.glb", all = "/game/assets/";\n'
    files["universe/cast/figure.js"] = 'import { THREE } from "/game/lib/three.js";\nconst late = () => import("/universe/engine/story.mjs");\n'
    files |= {"game/lib/three.js": "export const THREE = 3;\n", "game/lib/near.js": "", "game/lib/unused.js": "", "universe/engine/story.mjs": "export const TIMES = {};\n",
              "game/assets/tree.glb": "glb", "game/assets/notes.txt": "not served", "universe/cast/cast.json": json.dumps(CAST), "universe/sets/places.json": json.dumps(PLACES),
              "universe/sets/tower/pics/a.webp": "webp", "game/vendor/three.LICENSE": "MIT", "CREDITS.md": "credits", "universe/episodes/secret.json": "{}"}
    for p, text in files.items():
        (d / p).parent.mkdir(parents=True, exist_ok=True)
        (d / p).write_text(text)
    git(d, "init", "-q", "-b", "main")
    git(d, "add", "-A")
    git(d, "commit", "-qm", "one")
    return d


class Pack(unittest.TestCase):
    """Each test has its own data folder with the made-up pack in it."""

    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="dgtlize-universe-", dir=common.ROOT))
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.src = checkout(self.tmp / "camera")
        p = mock.patch.dict(os.environ, {"DGTLIZE_DATA_DIR": str(self.tmp / "data"), "DGTLIZE_UNIVERSE": str(self.src)})
        p.start()
        self.addCleanup(p.stop)
        self.pack = universe.bring(self.src)

    def scene(self, **kw) -> dict:
        s = {"at": 0, "type": "statement", "text": "It started on one *corner*", "gold": "text", "place": "corner", "cast": ["ana"], **kw}
        return P.clean({"id": "u", "name": "U", "length": 6.0, "script": "It started on one corner", "scenes": [s, {"at": 4, "type": "end", "cta": "dgtlinfluence.com →", "gold": "chip"}]})

    def report(self, **kw) -> str:
        return P.report(self.scene(**kw))


class Bringing(Pack):
    def test_only_what_is_committed_and_needed_comes_over(self) -> None:
        d = universe.folder() / self.pack["commit"]
        got = {str(p.relative_to(d)) for p in d.rglob("*") if p.is_file()}
        self.assertLessEqual({*universe.ROOTS, *universe.DATA, "game/lib/three.js", "game/lib/near.js", "universe/engine/story.mjs", "game/assets/tree.glb", "universe/sets/tower/pics/a.webp"}, got)
        self.assertFalse(got & {"game/lib/unused.js", "game/assets/notes.txt", "universe/episodes/secret.json"})
        (self.src / "game/lib/three.js").write_text("half done")
        (self.src / "new.js").write_text("")
        before = git(self.src, "status", "--porcelain")
        again = universe.bring(self.src)
        self.assertEqual(again["commit"], self.pack["commit"])
        self.assertIn("THREE = 3", (d / "game/lib/three.js").read_text())
        self.assertEqual(git(self.src, "status", "--porcelain"), before)

    def test_addresses_are_made_relative(self) -> None:
        d = universe.folder() / self.pack["commit"]
        world, figure = (d / "game/world.js").read_text(), (d / "universe/cast/figure.js").read_text()
        self.assertIn('from "./lib/three.js"', world)
        self.assertIn('new URL("./assets/tree.glb", import.meta.url).href', world)
        self.assertIn('new URL("./assets/", import.meta.url).href', world)
        self.assertIn('from "../../game/lib/three.js"', figure)
        self.assertIn('import("../engine/story.mjs")', figure)

    def test_other_peoples_places_stay_behind(self) -> None:
        self.assertEqual(set(self.pack["places"]), {"corner", "shop", "hall", "hall-day", "block"})
        self.assertNotIn("hall-day", universe.shelf(self.pack))
        self.assertEqual(self.pack["places"]["block"]["outside"], "building")
        self.assertEqual([self.pack["places"][k]["credit"] for k in ("corner", "shop", "hall")], ["town", "town", None])

    def test_a_newer_one_takes_its_place(self) -> None:
        other = universe.folder() / "keep-me"
        other.mkdir()
        (self.src / "game/lib/near.js").write_text("export const more = 1;")
        git(self.src, "commit", "-qam", "two")
        new = universe.bring(self.src)
        self.assertNotEqual(new["commit"], self.pack["commit"])
        self.assertEqual(universe.current()["commit"], new["commit"])
        self.assertEqual({p.name for p in universe.folder().iterdir()}, {new["commit"], "current.json", "keep-me"})

    def test_a_folder_that_isnt_one_is_refused_and_the_old_pack_stays(self) -> None:
        with self.assertRaisesRegex(P.MotionError, "no folder"):
            universe.bring(self.tmp / "nowhere")
        git(self.src, "rm", "-q", "game/sky.js")
        git(self.src, "commit", "-qm", "gone")
        with self.assertRaisesRegex(P.MotionError, "no game/sky.js"):
            universe.bring(self.src)
        self.assertEqual(universe.current()["commit"], self.pack["commit"])

    def test_only_the_packs_own_files_are_served(self) -> None:
        self.assertEqual(universe.file("current.json")[1], "application/json")
        self.assertEqual(universe.file(f"{self.pack['commit']}/universe/engine/story.mjs")[1], "text/javascript")
        (paths.data_dir() / "session.json").write_text("{}")
        for bad in ("../session.json", f"{self.pack['commit']}/../../session.json", "nope.js", f"{self.pack['commit']}/CREDITS.md", ""):
            self.assertIsNone(universe.file(bad), bad)


class Scenes(Pack):
    def test_a_place_and_a_person_pass_and_get_their_defaults(self) -> None:
        p = self.scene()
        self.assertEqual(P.errors(p), [], P.report(p))
        self.assertEqual(p["scenes"][0]["place"], {"id": "corner", "time": "day", "weather": "clear", "light": "bright"})
        self.assertEqual(p["scenes"][0]["cast"], [{"who": "ana", "do": "stand", "mood": "calm", "face": "camera"}])
        self.assertEqual(P.report(p), "note: Ana is a real person. Get their yes before this is posted.")

    def test_what_it_refuses(self) -> None:
        for want, change in [
            ("no place called cornr. Closest: corner", {"place": "cornr"}), ("Nobody in the cast is called anna. Closest: ana", {"cast": ["anna"]}),
            ("Ana can't talk", {"cast": [{"who": "ana", "do": "talk"}]}), ("Ana can't loom", {"cast": [{"who": "ana", "do": "loom"}]}), ("The Dread can't wave", {"cast": [{"who": "dread", "do": "wave"}]}),
            ("no mood called bored", {"cast": [{"who": "ana", "mood": "bored"}]}), ("no time called noon", {"place": {"id": "corner", "time": "noon"}}), ("no weather called hail", {"place": {"id": "corner", "weather": "hail"}}),
            ("4 people are too many", {"cast": ["ana", "bo", "cy", "di"]}), ("A close shot holds two", {"cast": ["ana", "bo", "cy"], "shot": "close"}), ("in this scene twice", {"cast": ["ana", "ana"]}),
            ("People or an object, not both", {"asset": "coin"}), ("Nobody can be made out in an aerial", {"shot": "aerial"}), ("Only the town can be seen from above", {"place": "hall", "cast": None, "shot": "aerial"}),
            ("no shot called huge", {"shot": "huge"}), ("nothing on their scene is in quotation marks", {"text": "“It started on one *corner*”"}),
            ("people would read them as theirs", {"type": "quote", "name": "Someone", "source": "Source: test"}), ("has no room for people", {"type": "gauge", "value": 1, "source": "x"}),
            ("needs place", {"type": "world", "place": None, "cast": None}),
        ]:
            with self.subTest(want):
                p = self.scene(**{k: v for k, v in change.items()})
                self.assertIn(want, P.report(p))
                self.assertTrue(P.errors(p))

    def test_what_it_only_mentions(self) -> None:
        self.assertIn("The weather doesn't show at DGTL Tower, Hall", self.report(place={"id": "hall", "weather": "rain"}))
        self.assertIn("nobody to look at", self.report(cast=[{"who": "ana", "face": "each-other"}]))
        self.assertNotIn("real", self.report(cast=["dread"]))
        p = self.scene()
        twice = P.clean({**p, "scenes": [p["scenes"][0], {**p["scenes"][0], "at": 2}, p["scenes"][1]]})
        self.assertIn("The same shot twice in a row", P.report(twice))
        self.assertEqual(P.errors(twice), [])

    def test_without_the_pack_a_project_opens_and_says_what_is_missing(self) -> None:
        P.save(self.scene())
        shutil.rmtree(universe.folder())
        p = P.load("u")
        self.assertEqual(p["scenes"][0]["cast"][0]["who"], "ana")
        self.assertEqual([x["text"] for x in P.errors(p)], ["This video uses the DGTL Universe, which isn't on this Mac. Bring it in, or take its people and places out."])
        for word in ('"cast"', '"place"', "- world:", "real people"):
            self.assertNotIn(word, storyboard.brief(P.clean({**p, "scenes": []})))
        self.assertEqual(P.credits(p), {"map": [], "people": []})

    def test_a_scene_without_them_is_written_as_before(self) -> None:
        s = self.scene(place=None, cast=None, asset="coin", shot="full")["scenes"][0]
        self.assertFalse({"place", "cast", "shot"} & set(s))

    def test_the_render_leaves_the_credits_beside_the_video(self) -> None:
        f = jobs.credits(self.scene(cast=["ana", "dread"]), self.tmp / "credits.txt")
        text = f.read_text()
        self.assertIn("OpenStreetMap contributors", text)
        self.assertIn("Shown in this video: Ana. They are real", text)
        self.assertNotIn("Dread", text)
        self.assertIsNone(jobs.credits(self.scene(place="hall", cast=["dread"]), self.tmp / "none.txt"))
        self.assertFalse((self.tmp / "none.txt").exists())


class Writing(Pack):
    def test_the_brief_lists_them_and_its_example_passes(self) -> None:
        b = storyboard.brief(self.scene())
        for part in ("- ana: Ana, Painter", "- dread: The Dread", "- corner: Sample Corner. A corner, with shops", "- walk:", "never put words in their mouth", "- world:"):
            self.assertIn(part, b)
        self.assertNotIn("hall-day", b)
        self.assertNotIn("museum", b)
        self.assertEqual(P.errors(self.scene(**{**storyboard.world_example(self.pack), "at": 0})), [])

    def test_a_draft_goes_where_the_words_go_and_casts_nobody(self) -> None:
        p = storyboard.draft(P.clean({"id": "d", "name": "D", "script": "Ana paints on Sample Corner every single morning. Nobody knows why she started there."}))
        self.assertEqual(p["scenes"][0]["place"]["id"], "corner")
        self.assertFalse(any(s.get("cast") for s in p["scenes"]))

    def test_the_window_is_told_what_there_is(self) -> None:
        u = api.overview()["universe"]
        self.assertEqual((u["here"], len(u["cast"]), [p["id"] for p in u["places"]]), (True, 5, ["corner", "shop", "hall", "block"]))
        shutil.rmtree(universe.folder())
        self.assertEqual(api.overview()["universe"], {"here": False, "from": str(self.src)})
        with mock.patch.dict(os.environ, {"DGTLIZE_SELF_CONTAINED": "1"}):
            self.assertIsNone(api.overview()["universe"]["from"])


@unittest.skipUnless(REAL and render.find_browser(), "no DGTL Camera checkout, or no Chrome to draw with")
class Drawing(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.pack = universe.bring(REAL)
        cls.who = [k for k, v in cls.pack["cast"].items() if v["kind"] == "person"]

    @classmethod
    def tearDownClass(cls) -> None:
        shutil.rmtree(universe.folder(), ignore_errors=True)

    def frames(self, p: dict, **kw) -> list[np.ndarray]:
        out: list[np.ndarray] = []
        self.notes: list = []
        render.draw({"mode": "frames", "project": p, "scale": 0.2, **kw}, lambda q, w, h, d: out.append(render.bgr(w, h, d).astype(int)), self.notes)
        return out

    def test_everything_the_catalogue_offers_is_in_the_code(self) -> None:
        d, cat = universe.folder() / self.pack["commit"], P.catalogue()
        pose, story = (d / "universe/cast/pose.js").read_text(), (d / "universe/engine/story.mjs").read_text()
        for name in ({*cat["cast"]["people"], *cat["cast"]["monsters"], "idle"} - {"stand"}) | set(cat["cast"]["moods"]):
            self.assertRegex(pose, rf"""(?m)(^|[{{,\s])["']?{re.escape(name)}["']?\s*[:(]""", name)
        for name in cat["place"]["times"]:
            self.assertRegex(story, rf"\b{name}\b", name)

    def test_a_frame_depends_only_on_its_number(self) -> None:
        end = {"at": 3, "type": "end", "cta": "dgtlinfluence.com →", "gold": "chip"}
        p = P.clean({"id": "w", "name": "W", "length": 5.0, "scenes": [
            {"at": 0, "type": "statement", "text": "Walking *in*", "gold": "text", "place": {"id": "kensington", "time": "dusk", "weather": "rain"}, "cast": [{"who": self.who[0], "do": "walk"}]},
            {"at": 1.5, "type": "statement", "text": "Standing *about*", "gold": "text", "cast": [{"who": self.who[1], "do": "dance"}, {"who": self.who[2], "do": "phone"}], "ground": "stage"}, end]})
        self.assertEqual(P.errors(p), [], P.report(p))
        run = self.frames(p, frames=[0, 10, 20, 30, 40, 50, 60, 70, 80])
        cold = self.frames(p, frames=[80, 40, 30])
        for i, (a, b) in enumerate(((run[8], cold[0]), (run[4], cold[1]), (run[3], cold[2]))):
            off = np.abs(a - b)                                 # the canvas rounds the film grain differently after a few reads, by 3 levels at most
            self.assertLess(int(off.max()), 8, f"pair {i} differs with what was drawn before it")
        self.assertGreater(np.abs(run[1] - run[4]).mean(), 1.5)                    # and they do move
        self.assertGreater(run[1].std(), 25)

    def test_a_picture_style_changes_the_place_and_never_the_words(self) -> None:
        end = {"at": 3, "type": "end", "cta": "dgtlinfluence.com →", "gold": "chip"}
        place = {"id": "kensington", "time": "day"}
        base = {"id": "w", "name": "W", "length": 5.0, "scenes": [{"at": 0, "type": "statement", "text": "On *one corner*", "gold": "text", "place": place, "cast": [{"who": self.who[0]}]}, end]}
        plain = self.frames(P.clean(base), frames=[60, 130])
        for how in P.catalogue()["looks"]["picture"]:
            if how == "plain":
                continue
            p = P.clean({**base, "look": {"picture": how}})
            self.assertEqual(P.check(P.clean({**p})), P.check(P.clean(base)))
            got = self.frames(p, frames=[60, 130, 60])
            self.assertGreater(np.abs(got[0] - plain[0]).mean(), 2, f"{how} changes nothing")
            self.assertLess(np.abs(got[1] - plain[1]).mean(), 0.3, f"{how} touched the end card")
            self.assertLess(np.abs(got[2] - got[0]).mean(), 0.3, f"{how} depends on what was drawn before")
            b, g, r = got[0][..., 0], got[0][..., 1], got[0][..., 2]
            self.assertGreater(int(((r - b) > 100).sum()), 25, f"{how} lost the gold words")

    def test_what_is_said_can_caption_a_place(self) -> None:
        end = {"at": 3, "type": "end", "cta": "dgtlinfluence.com →", "gold": "chip"}
        words = [{"t": 0.3 * i, "d": 0.25, "w": w} for i, w in enumerate("People walked over and looked".split())]
        base = {"id": "w", "name": "W", "length": 5.0, "words": words, "scenes": [{"at": 0, "type": "world", "place": {"id": "kensington"}, "gold": "none", "camera": "still"}, end]}
        off, on = (self.frames(P.clean({**base, "look": {"said": x}}), frames=[45])[0] for x in (False, True))
        half = off.shape[0] // 2
        self.assertGreater(np.abs(on[half:] - off[half:]).mean(), 3)

    def test_a_long_camera_move_goes_somewhere(self) -> None:
        end = {"at": 3, "type": "end", "cta": "dgtlinfluence.com →", "gold": "chip"}
        for camera in ("push", "crane", "track", "vertigo"):
            p = P.clean({"id": "w", "name": "W", "length": 5.0, "scenes": [{"at": 0, "type": "world", "place": {"id": "kensington"}, "cast": [{"who": self.who[0]}], "shot": "full", "gold": "none", "camera": camera}, end]})
            a, b = self.frames(p, frames=[0, 85])
            self.assertGreater(np.abs(a - b).mean(), 3 if camera == "push" else 8, camera)
            self.assertGreater(b.std(), 25, f"{camera} ends inside something")

    def test_the_first_picture_for_the_picker_has_somebody_in_it(self) -> None:
        got: dict[str, list[float]] = {}
        render.draw({"mode": "universe", "project": {"kit": "dgtl"}, "scale": 0.2, "cast": [self.who[0], self.who[1], self.who[0]], "places": []},
                    lambda q, w, h, d: got.setdefault(q["id"], []).append(float(render.bgr(w, h, d).std())))
        first, again = got[f"cast-{self.who[0]}"]
        self.assertGreater(first, 25)                           # an empty stage is about 10
        self.assertAlmostEqual(first, again, delta=1)

    def test_an_export_never_goes_out_without_its_place(self) -> None:
        p = P.clean({"id": "w", "name": "W", "length": 4.0, "scenes": [{"at": 0, "type": "world", "place": "atlantis"}, {"at": 2, "type": "end", "cta": "x →", "gold": "chip"}]})
        with self.assertRaisesRegex(RuntimeError, "Scene 1.*atlantis"):
            self.frames(p, frames=[0])


if __name__ == "__main__":
    unittest.main()
