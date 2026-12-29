"""Motion in another brand's kit: where a kit is found, what it may leave to the app's own, what a
project becomes when its kit changes, and that the page draws with the kit's own colours and files."""

from __future__ import annotations

import json
import os
import re
import shutil
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

import common
import numpy as np
from dgtlize import paths
from dgtlize.motion import api, cli, kits, project as P, render, storyboard

from test_motion import SCENES, make

OUTSIDE = common.ROOT / "kits"
os.environ["DGTL_KITS"] = str(OUTSIDE)                 # never the owner's own ~/.dgtl-studio/kits
OWN = paths.UI_DIR / "motion" / "kits" / "dgtl"


def build(folder: str = "north-room", **over) -> Path:
    """A second brand: the app's stylesheets with another accent, its own page, and nothing said about how it moves."""
    d = OUTSIDE / folder
    shutil.rmtree(d, ignore_errors=True)
    d.mkdir(parents=True)
    css = (OWN / "dgtl-tokens.css").read_text()
    blue, n = re.subn(r"(--gold:\s*)#[0-9A-Fa-f]{6}", r"\g<1>#2f7dff", css)
    assert n == 1, "the app's kit names its accent once"
    (d / "tokens.css").write_text(blue)
    shutil.copy(OWN / "dgtl-social.css", d / "social.css")
    shutil.copy(OWN / "spark.svg", d / "spark.svg")
    shutil.copy(OWN / "spark.svg", d / "logo.svg")
    k = {"id": folder, "name": "North Room", "tokens": ["tokens.css", "social.css"], "logo": "logo.svg", "spark": "spark.svg", "font": "Manrope",
         "pages": {"main": {"descriptor": "NORTH ROOM", "handle": "@northroom", "link": "northroom.example"}}, "defaultPage": "main",
         "motion": {"enter": 0.5}, **over}
    (d / "kit.json").write_text(json.dumps({n: v for n, v in k.items() if v is not None}))
    return d


class Found(unittest.TestCase):
    def setUp(self) -> None:
        shutil.rmtree(OUTSIDE, ignore_errors=True)
        build()

    def test_a_kit_outside_the_app_is_listed_after_the_apps_own(self) -> None:
        self.assertEqual([(k["id"], k["own"]) for k in P.kits()], [("dgtl", True), ("north-room", False)])
        self.assertEqual(api.overview()["kits"][1]["name"], "North Room")

    def test_what_a_kit_leaves_out_is_the_apps_own(self) -> None:
        own, k = P.kit("dgtl"), P.kit("north-room")
        self.assertEqual(k["motion"], {**own["motion"], "enter": 0.5})
        for n in ("type", "movements", "materials", "daylight", "sound"):
            self.assertEqual(k[n], own[n], n)
        self.assertEqual((k["font"], k["pages"]["main"]["link"]), ("Manrope", "northroom.example"))
        self.assertNotIn("growth", k["pages"], "its pages are its own")

    def test_the_apps_own_kit_is_read_as_it_is_written(self) -> None:
        self.assertEqual(P.kit("dgtl"), json.loads((OWN / "kit.json").read_text()))

    def test_a_folder_outside_never_stands_in_for_the_apps_kit(self) -> None:
        build("dgtl", name="Not DGTL")
        self.assertEqual(P.kit("dgtl")["name"], "DGTL")
        self.assertEqual([k["id"] for k in P.kits()], ["dgtl", "north-room"])
        self.assertIsNone(kits.file("dgtl/kit.json"))

    def test_a_kit_that_is_not_whole_is_refused_and_not_listed(self) -> None:
        for name, over in (("no-logo", {"logo": None}), ("wrong-id", {"id": "other"}), ("no-page", {"defaultPage": "front"})):
            build(name, **over)
            with self.assertRaises(P.MotionError):
                P.kit(name)
        (OUTSIDE / "broken").mkdir()
        (OUTSIDE / "broken" / "kit.json").write_text("{")
        with self.assertRaises(P.MotionError):
            P.kit("broken")
        self.assertEqual([k["id"] for k in P.kits()], ["dgtl", "north-room"])
        for name in ("missing", "../dgtl", "North", ""):
            with self.assertRaises(P.MotionError):
                P.kit(name)

    def test_only_a_kits_own_files_are_handed_to_the_page(self) -> None:
        (OUTSIDE / "secret.json").write_text("{}")
        (OUTSIDE / "north-room" / "notes.txt").write_text("x")
        self.assertEqual(kits.file("north-room/kit.json")[1], "application/json")
        self.assertEqual(kits.file("north-room/tokens.css")[0], (OUTSIDE / "north-room" / "tokens.css").resolve())
        for rel in ("north-room/../secret.json", "north-room/notes.txt", "north-room/", "north-room", "../kits/north-room/kit.json", "north-room/nothing.css", "/etc/hosts"):
            self.assertIsNone(kits.file(rel), rel)


class Projects(unittest.TestCase):
    def setUp(self) -> None:
        shutil.rmtree(OUTSIDE, ignore_errors=True)
        build()

    def test_a_project_is_dgtls_unless_it_names_a_kit(self) -> None:
        self.assertEqual((make()["kit"], make()["page"]), ("dgtl", "journal"))
        p = make(kit="north-room", page="journal")
        self.assertEqual((p["kit"], p["page"]), ("north-room", "main"), "a page of another kit falls back to this one's")
        with self.assertRaises(P.MotionError):
            make(kit="missing")

    def test_changing_the_kit_changes_the_page_and_the_address_it_put_there(self) -> None:
        p = P.rekit(make(), "north-room")
        self.assertEqual((p["kit"], p["page"], p["scenes"][-1]["cta"]), ("north-room", "main", "northroom.example →"))
        self.assertEqual(P.errors(P.clean(p)), [])
        back = P.rekit(P.clean(p), "dgtl")
        self.assertEqual((back["kit"], back["page"], back["scenes"][-1]["cta"]), ("dgtl", "journal", "dgtlinfluence.com →"))
        mine = make(scenes=[*SCENES[:3], {**SCENES[3], "cta": "Book a call →"}])
        self.assertEqual(P.rekit(mine, "north-room")["scenes"][-1]["cta"], "Book a call →", "a call to action somebody wrote is theirs")
        self.assertIs(P.rekit(mine, "dgtl"), mine)

    def test_a_brand_with_no_address_ends_on_its_name(self) -> None:
        build(pages={"main": {"descriptor": "NORTH ROOM", "handle": "@northroom", "link": ""}})
        self.assertEqual(P.rekit(make(), "north-room")["scenes"][-1]["cta"], "@northroom →")

    def test_a_brand_with_neither_ends_on_its_logo(self) -> None:
        build(pages={"main": {"descriptor": "NORTH ROOM", "handle": "", "link": ""}})
        p = P.clean(P.rekit(make(), "north-room"))
        self.assertFalse(p["scenes"][-1].get("cta"), "no button with only an arrow in it")
        self.assertEqual(P.errors(p), [])
        bare = make(scenes=[*SCENES[:3], {**SCENES[3], "cta": ""}])
        self.assertIn("needs cta", " ".join(e["text"] for e in P.errors(bare)), "a brand with an address still has to give it")
        self.assertEqual(P.rekit(p, "dgtl")["scenes"][-1]["cta"], "dgtlinfluence.com →")
        text = make(kit="north-room", script="They post.", scenes=[])
        self.assertFalse(storyboard.draft(text)["scenes"][-1].get("cta"))
        self.assertIn("no address yet", storyboard.brief(text))

    def test_the_brief_and_the_draft_name_the_projects_own_brand(self) -> None:
        text = "300 interactions on 10,000 followers is 3%."
        p = make(kit="north-room", script=text, scenes=[])
        b = storyboard.brief(p)
        for part in ("northroom.example →", "Worked example: North Room"):
            self.assertIn(part, b)
        for part in ("dgtlinfluence", "Influence Journal", "dgtlgroup"):
            self.assertNotIn(part, b)
        self.assertEqual(storyboard.draft(p)["scenes"][-1]["cta"], "northroom.example →")
        ours = storyboard.brief(make(script=text))
        for part in ("dgtlinfluence.com →", "Worked example: Influence Journal"):
            self.assertIn(part, ours)

    def test_the_window_and_the_command_line_can_set_it(self) -> None:
        got = api.create({"name": "Kit from the window", "script": "A short line.", "kit": "north-room", "draft": False})["project"]
        self.assertEqual((got["kit"], got["page"]), ("north-room", "main"))
        v = api.change(got["id"], {"kit": "dgtl", "name": "Renamed"})
        self.assertEqual((v["project"]["kit"], v["project"]["page"], v["project"]["name"]), ("dgtl", "journal", "Renamed"))
        with self.assertRaises(P.MotionError):
            api.change(got["id"], {"kit": "missing"})
        self.assertEqual(P.load(got["id"])["kit"], "dgtl")
        made = cli.start("Kit from a script", script="A short line.", kit="north-room")
        self.assertEqual(cli.main(["kit", made["id"], "dgtl"]), 0)
        self.assertEqual(P.load(made["id"])["kit"], "dgtl")
        self.assertEqual(cli.main(["kit", made["id"], "missing"]), 1)


class Refresh(unittest.TestCase):
    """The Culture Engine's brands, by way of DGTL's own tool. A stand-in tool is used: it notes that it ran and makes a kit."""

    def setUp(self) -> None:
        shutil.rmtree(OUTSIDE, ignore_errors=True)
        self.home = Path(tempfile.mkdtemp(dir=common.ROOT))
        (self.home / "tools").mkdir()
        (self.home / "tools" / "brandkit.py").write_text("""import json, os, sys
def sync():
    open("ran", "a").write(" ".join(sys.argv[1:]) + "\\n")
    kit = json.loads(os.environ["TEST_KIT"]); d = os.path.join(os.environ["DGTL_KITS"], kit["id"]); os.makedirs(d); json.dump(kit, open(os.path.join(d, "kit.json"), "w"))
sync()
""")
        self.desk = self.home / "desk.json"
        self.desk.write_text(json.dumps({"repo": str(self.home), "python": sys.executable if re.fullmatch(r"python3?(\.\d+)*", Path(sys.executable).name) else shutil.which("python3")}))
        kit = {"id": "harbour", "name": "Harbour", "tokens": ["t.css"], "logo": "l.svg", "spark": "s.svg", "font": "Manrope", "pages": {"main": {"descriptor": "HARBOUR", "handle": "", "link": ""}}, "defaultPage": "main"}
        env = mock.patch.dict(os.environ, {"DGTL_DESK": str(self.desk), "TEST_KIT": json.dumps(kit)})
        env.start(); self.addCleanup(env.stop)
        self.addCleanup(kits._asked.update, at=0.0, run=None)
        kits._asked.update(at=0.0, run=None)

    def ran(self) -> int:
        f = self.home / "ran"
        return len(f.read_text().splitlines()) if f.exists() else 0

    def test_a_brand_the_culture_engine_has_is_in_the_list(self) -> None:
        self.assertEqual([k["id"] for k in kits.listing()], ["dgtl"])
        kits.refresh(20)
        self.assertEqual(([k["id"] for k in kits.listing()], (self.home / "ran").read_text()), (["dgtl", "harbour"], "sync\n"))
        kits.refresh(20)
        self.assertEqual(self.ran(), 1, "once in ten minutes is enough")

    def test_a_mac_without_the_tool_or_with_an_older_one_carries_on(self) -> None:
        (self.home / "tools" / "brandkit.py").write_text("print('no such thing here')\n")
        kits.refresh(20)
        self.desk.unlink()
        kits._asked.update(at=0.0, run=None)
        kits.refresh(20)
        self.assertEqual((self.ran(), [k["id"] for k in kits.listing()]), (0, ["dgtl"]))


class Window(unittest.TestCase):
    def test_the_window_is_served_a_kit_kept_outside_the_app(self) -> None:
        from dgtlize import server
        shutil.rmtree(OUTSIDE, ignore_errors=True)
        build()
        (OUTSIDE / "secret.json").write_text("{}")
        session = common.session()
        handler = type("H", (server.Handler,), {"session": session, "port": 0})
        httpd = server.Server(("127.0.0.1", 0), handler)
        handler.port = httpd.server_address[1]                # the server answers only to its own address
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        self.addCleanup(lambda: (session.shutdown(), httpd.shutdown(), httpd.server_close()))
        get = lambda path: urllib.request.urlopen(f"http://127.0.0.1:{httpd.server_address[1]}{path}", timeout=10).read()  # noqa: E731
        self.assertEqual(json.loads(get("/motion/kits/north-room/kit.json"))["name"], "North Room")
        self.assertEqual(json.loads(get("/motion/kits/dgtl/kit.json"))["name"], "DGTL")
        self.assertIn(b"#2f7dff", get("/motion/kits/north-room/tokens.css"))
        self.assertEqual([k["id"] for k in json.loads(get("/api/motion/sources"))["kits"]], ["dgtl", "north-room"], "the simple screen's picker, the app's own first")
        for path in ("/motion/kits/north-room/%2e%2e/secret.json", "/motion/kits/secret.json", "/motion/kits/missing/kit.json"):
            with self.assertRaises(urllib.error.HTTPError, msg=path) as e:
                get(path)
            self.assertEqual(e.exception.code, 404)


@unittest.skipUnless(render.find_browser(), "needs Chrome")
class Drawing(unittest.TestCase):
    def setUp(self) -> None:
        shutil.rmtree(OUTSIDE, ignore_errors=True)
        build()

    def frames(self, project: dict) -> list[np.ndarray]:
        got: list[np.ndarray] = []
        render.draw({"mode": "board", "project": project, "scale": 0.2}, lambda q, w, h, d: got.append(render.bgr(w, h, d)))
        return got

    def test_a_video_is_drawn_in_its_kits_own_colour(self) -> None:
        ours, theirs = self.frames(make()), self.frames(P.clean(P.rekit(make(), "north-room")))
        self.assertEqual(len(theirs), len(ours))
        cold = lambda f: int(((f[..., 0].astype(int) - f[..., 2]) > 60).sum())  # noqa: E731  (blue well over red)
        warm = lambda f: int(((f[..., 2].astype(int) - f[..., 0]) > 60).sum())  # noqa: E731
        self.assertGreater(warm(ours[1]), 25)                                  # the figure is the scene's one accent
        # GitHub's Linux Chrome leaves 194 blue-over-red pixels in DGTL's own frame, and a Mac leaves none. Why isn't known:
        # it is not the software renderer (none on a Mac with Metal or SwiftShader) and not LCD text smoothing, both tried. So the two frames are compared, a figure's
        # worth apart (5,804 to 0 on a Mac), which still catches another kit's colour reaching DGTL's frame.
        self.assertGreater(cold(theirs[1]), 2 * cold(ours[1]) + 25, "the figure is in the kit's accent")
        self.assertLess(cold(ours[1]), cold(theirs[1]) // 10, "nothing of another kit's colour in DGTL's own frame")
        if sys.platform == "darwin":                           # where videos are really made, none at all
            self.assertLess(cold(ours[1]), 5)
        self.assertLess(warm(theirs[1]), warm(ours[1]) // 2, "only the borrowed logo is still gold")

    def test_no_button_is_drawn_for_a_brand_with_nowhere_to_send_people(self) -> None:
        blue = lambda f: int(((f[..., 0].astype(int) - f[..., 2]) > 60).sum())  # noqa: E731
        with_one = self.frames(P.clean(P.rekit(make(), "north-room")))[-1]
        build(pages={"main": {"descriptor": "NORTH ROOM", "handle": "", "link": ""}})
        without = self.frames(P.clean(P.rekit(make(), "north-room")))[-1]
        self.assertGreater(blue(with_one), 100)
        self.assertLess(blue(without), blue(with_one) // 10)

    def test_a_long_logo_stays_inside_the_frame_and_the_name_is_not_said_twice(self) -> None:
        end = lambda: self.frames(P.clean(P.rekit(make(scenes=[{**SCENES[3], "at": 0.0}]), "north-room")))[-1]      # noqa: E731
        long = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 100"><path fill="#ff0000" d="M0 0h900v100H0z"/></svg>'
        build()
        (OUTSIDE / "north-room" / "logo.svg").write_text(long)
        red = lambda f: np.where(((f[..., 2].astype(int) - f[..., 0]) > 90).any(axis=0))[0]      # noqa: E731
        twice = end()
        w = twice.shape[1]
        self.assertGreater(red(twice).min(), w * 0.05, "clear of the left edge")
        k = json.loads((OUTSIDE / "north-room" / "kit.json").read_text())
        (OUTSIDE / "north-room" / "kit.json").write_text(json.dumps({**k, "logoSays": True}))
        alone = red(end())
        self.assertTrue(alone.min() > w * 0.05 and alone.max() < w * 0.95, "inside both margins")
        self.assertGreater(len(alone), len(red(twice)), "and bigger, with no name set beside it")

    def test_a_kit_that_cannot_be_read_is_reported_not_waited_for(self) -> None:
        (OUTSIDE / "north-room" / "tokens.css").unlink()
        with self.assertRaises(RuntimeError):
            self.frames({**make(), "kit": "north-room"})


if __name__ == "__main__":
    unittest.main()
