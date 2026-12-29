"""Brand kits, shows and the calls between the tools. python3 -m unittest discover -s tools/tests   (standard library only)"""
import importlib
import json
import sys
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
brandkit, shows, culture, podcast = (importlib.import_module(n) for n in ("brandkit", "shows", "culture", "podcast"))
spec = importlib.util.spec_from_file_location("podcast_video_render_kits", ROOT / "tools" / "podcast_video" / "render.py")
render = importlib.util.module_from_spec(spec)
spec.loader.exec_module(render)

DRAFT = {"name": "North Room", "handle": "northroom.example", "voice": "Plain.",
         "colors": {"background": "#101214", "text": "#EFECE6", "accent": "#C8553D", "line": "#2B2F33"},
         "type": {"display": {"family": "Marcellus"}, "body": {"family": "Manrope"}}}
LOGO = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><path d="M0 0h40v20H0z"/></svg>'


class Kits(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.home = Path(self.tmp.name)
        (self.home / "logo.svg").write_text(LOGO)
        patch = mock.patch.object(brandkit, "KITS", self.home / "kits")
        patch.start(); self.addCleanup(patch.stop)

    def make(self, draft=DRAFT, kit_id="north-room", **kw):
        return brandkit.build(draft, kit_id, self.home / "logo.svg", {"engine": "test"}, **kw)

    def test_the_kit_that_ships_passes_the_check(self):
        # The check is this repo's reading of what DGTLize's loader needs. If the mirror's kit stops passing, one of them moved.
        self.assertEqual(brandkit.check(brandkit.find("dgtl"))[0], [])

    def test_a_brand_fills_the_roles_the_drawing_code_reads(self):
        out = self.make()
        self.assertEqual(brandkit.check(out)[0], [])
        tokens = brandkit.root_tokens((out / "tokens.css").read_text())
        self.assertEqual((tokens["--bg"], tokens["--text"], tokens["--gold"], tokens["--border"]), ("#101214", "#EFECE6", "#C8553D", "#2B2F33"))
        self.assertTrue(all(brandkit.HEX.match(tokens[k]) for k in brandkit.COLOURS))
        kit = json.loads((out / "kit.json").read_text())
        self.assertEqual((kit["font"], kit["bodyFont"], kit["defaultPage"]), ("Marcellus", "Manrope", "main"))
        self.assertTrue((out / kit["glyphs"]).is_file())
        self.assertEqual(kit["type"], json.loads((brandkit.BUILT_IN / "dgtl" / "kit.json").read_text())["type"])

    def test_states_are_the_same_in_every_kit(self):
        tokens = brandkit.root_tokens((self.make() / "tokens.css").read_text())
        dgtl = brandkit.root_tokens((brandkit.ASSETS / "dgtl-tokens.css").read_text())
        self.assertEqual({k: tokens[k] for k in brandkit.STATES}, {k: dgtl[k] for k in brandkit.STATES})

    def test_the_logo_gets_a_view_box_and_loses_its_size(self):
        svg = (self.make() / "logo.svg").read_text()
        self.assertIn('viewBox="0 0 40 20"', svg)
        self.assertNotIn("width=", svg.split(">")[0])

    def test_refusals(self):
        with self.assertRaisesRegex(brandkit.KitError, "accent"):
            self.make({**DRAFT, "colors": {"background": "#101214", "text": "#EFECE6"}})
        with self.assertRaisesRegex(brandkit.KitError, "ships with DGTLize"):
            self.make(kit_id="dgtl")
        with self.assertRaisesRegex(brandkit.KitError, "no font file"):
            self.make({**DRAFT, "type": {"display": {"family": "No Such Face"}}})
        self.make()
        with self.assertRaisesRegex(brandkit.KitError, "already there"):
            self.make()
        self.make(force=True)

    def test_text_that_cannot_be_read_is_an_error(self):
        out = self.make({**DRAFT, "colors": {**DRAFT["colors"], "text": "#2A2C2E"}})
        self.assertTrue(any("under 4.5" in e for e in brandkit.check(out)[0]))

    def test_a_script_in_a_logo_is_refused(self):
        (self.home / "logo.svg").write_text(LOGO.replace("<path", "<script>1</script><path"))
        with self.assertRaisesRegex(brandkit.KitError, "script"):
            self.make()


class Sync(unittest.TestCase):
    """Every desk has a kit. A stand-in Culture Engine with two brands and one that cannot be made."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.home = Path(self.tmp.name)
        (self.home / "logo.svg").write_text(LOGO)
        patch = mock.patch.object(brandkit, "KITS", self.home / "kits")
        patch.start(); self.addCleanup(patch.stop)
        self.desks = {"dgtl-group": {}, "ds-north-room": {**DRAFT, "logoPath": "x"}, "no-type": {**DRAFT, "name": "No Type", "logoPath": "x", "type": {"display": {"family": "No Such Face"}}},
                      "harbour": {**DRAFT, "name": "Harbour & Co", "logoText": "Harbour & Co"}}
        self.engine = mock.Mock(Closed=culture.Closed)
        self.engine.call.side_effect = lambda path: {"desks": [{"id": k, "name": v.get("name", k)} for k, v in self.desks.items()]}
        self.engine.brand.side_effect = lambda d: {**self.desks[d], "id": d}
        self.engine.logo_file.side_effect = lambda path: self.home / "logo.svg" if path else None

    def run_it(self):
        return {kit: what for _, kit, what in brandkit.sync(self.engine)}

    def kit(self, name):
        return self.home / "kits" / name

    def test_every_desk_gets_one_and_a_bad_one_stops_nothing(self):
        got = self.run_it()
        self.assertEqual((got["dgtl"], got["north-room"], got["harbour"]), ("ships with DGTLize", "new", "new"))
        self.assertRegex(got["no-type"], "NOT MADE: no font file")
        self.assertEqual(sorted(p.name for p in (self.home / "kits").iterdir()), ["harbour", "north-room"], "nothing half made is left behind")
        self.assertEqual(brandkit.check(self.kit("harbour"))[0], [])

    def test_only_a_changed_brand_is_written_again(self):
        self.run_it()
        before = (self.kit("north-room") / "kit.json").stat().st_mtime_ns
        self.assertEqual(self.run_it()["north-room"], "as it was")
        self.assertEqual((self.kit("north-room") / "kit.json").stat().st_mtime_ns, before)
        self.desks["ds-north-room"]["colors"] = {**DRAFT["colors"], "accent": "#3D8BC8"}
        got = self.run_it()
        self.assertEqual((got["north-room"], got["harbour"]), ("changed", "as it was"))
        self.assertIn("#3D8BC8", (self.kit("north-room") / "tokens.css").read_text())

    def test_what_a_person_made_or_changed_is_theirs(self):
        self.run_it()
        for name in ("north-room", "harbour"):
            self.desks["ds-north-room" if name == "north-room" else name]["colors"] = {**DRAFT["colors"], "accent": "#3D8BC8"}
        css = self.kit("north-room") / "tokens.css"
        css.write_text(css.read_text() + "/* mine */")
        mine = self.kit("harbour") / "kit.json"                          # as a kit made with from-tokens, or before sync, reads
        mine.write_text(json.dumps({**json.loads(mine.read_text()), "source": {"engine": "tokens"}}))
        got = self.run_it()
        self.assertEqual({got["north-room"], got["harbour"]}, {"left alone: it was made or changed by hand"})
        self.assertIn("/* mine */", css.read_text())

    def test_a_second_kit_for_the_same_desk_is_theirs_and_stops_nothing(self):
        self.run_it()
        for name in ("a-north-room", "north-room-2027"):                 # one sorts before the desk's own kit, one after
            shutil.copytree(self.kit("north-room"), self.kit(name))
            css = self.kit(name) / "tokens.css"
            css.write_text(css.read_text() + "/* mine */")
        self.desks["ds-north-room"]["colors"] = {**DRAFT["colors"], "accent": "#3D8BC8"}
        got = self.run_it()
        self.assertEqual(got["north-room"], "changed")
        self.assertFalse({"a-north-room", "north-room-2027"} & set(got))
        self.assertNotIn("#3D8BC8", (self.kit("a-north-room") / "tokens.css").read_text())

    def test_a_kit_outlives_its_desk_and_keeps_the_name_it_was_given(self):
        brandkit.build(self.engine.brand("ds-north-room"), "the-room", self.home / "logo.svg", {"engine": "culture-engine", "desk": "ds-north-room"})
        self.assertEqual(self.run_it()["the-room"], "as it was")
        self.assertFalse(self.kit("north-room").exists())
        del self.desks["ds-north-room"]
        self.assertNotIn("the-room", self.run_it())
        self.assertTrue(self.kit("the-room").exists())

    def test_a_brand_with_no_logo_signs_with_its_name(self):
        self.run_it()
        svg, kit = (self.kit("harbour") / "logo.svg").read_text(), json.loads((self.kit("harbour") / "kit.json").read_text())
        self.assertRegex(svg, r'viewBox="0 -[\d.]+ \d+ [\d.]+"><path fill="#EFECE6" d="M')
        self.assertEqual((kit["logoSays"], "own face" in kit["logoFrom"]), (True, True))
        self.assertNotIn("logoSays", json.loads((self.kit("north-room") / "kit.json").read_text()))

    def test_letters_are_drawn_from_the_faces_own_curves(self):
        face = brandkit.fonts_for("Marcellus")[0]["file"]
        d, wide, em = brandkit.outlines(face, "Oé i")
        self.assertEqual(d.count("M"), d.count("Z"))
        self.assertGreater(d.count("Q"), 20, "a round letter is curves, not corners")
        self.assertTrue(em < wide < 3 * em)
        self.assertGreater(len(brandkit.outlines(face, "é")[0]), len(brandkit.outlines(face, "e")[0]), "an accented letter is made of two")


class Shows(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        patch = mock.patch.object(shows, "HOME", Path(self.tmp.name))
        patch.start(); self.addCleanup(patch.stop)
        self.addCleanup(podcast.use_show, shows.DEFAULT)

    def new(self):
        import argparse
        shows.new(argparse.Namespace(id="north-room", title="The North Room Podcast", publisher="North Room", site="northroom.example", welcome="", about="a factual podcast about owning a business",
                                     kit="", desk="", tagline="", description=""))

    def test_the_journal_is_the_show_when_none_is_named(self):
        self.assertEqual(shows.root(), ROOT / "journal")
        self.assertEqual(shows.facts(podcast.jp.load_show(str(ROOT / "journal"))),
                         {"publisher": "DGTL", "site": "dgtlinfluence.com", "welcome": "the Influence Journal podcast", "about": "a factual podcast about the creator economy", "kit": "dgtl", "desk": ""})

    def test_the_journals_request_still_reads_as_it_did(self):
        text = podcast.request([], podcast.jp.load_show(str(ROOT / "journal")), "story")
        for words in ("this is the Influence Journal podcast from DGTL, that both hosts are AI voices", "no web addresses except dgtlinfluence.com.", "DGTL's view"):
            self.assertIn(words, text)
        self.assertEqual(podcast.writer(), "You write scripts for a factual podcast about the creator economy. Answer only with the JSON object you are asked for.")

    def test_another_show_is_named_in_its_own_request_and_keeps_the_disclosure(self):
        with mock.patch("builtins.print"):
            self.new()
        podcast.use_show("north-room")
        show = podcast.jp.load_show(str(podcast.JOURNAL))
        text = podcast.request([], show, "story")
        self.assertIn("this is The North Room Podcast from North Room, that both hosts are AI voices", text)
        self.assertIn("this show's view", text)
        self.assertNotIn("North Room's view", text)                  # a show can be named for a person, and the hosts never speak for one
        self.assertNotIn("DGTL", text.replace("DGTL_", ""))
        self.assertNotIn("dgtlinfluence", text)
        self.assertIn("AI-generated voices, not real people", show["aiNotice"])
        self.assertEqual(podcast.articles(), {})                     # its own articles folder, not the Journal's
        self.assertNotIn("This show's own rules", text)
        full = podcast.request([], {**show, "audience": "owners", "voice": "Plain.", "rules": ["Never give tax advice."], "disclaimer": "This is not advice."}, "story")
        self.assertIn("This show's own rules\n- It is for owners.\n- Its tone: Plain. That is a tone and never a character: the hosts are AI voices, they never speak as a real person, and an opinion is this show's view, never a named person's, unless an article quotes that person saying it.\n- Never give tax advice.\n- One line of the last chapter says this, word for word", full)
        self.assertIn('"This is not advice."', full)
        self.assertEqual(podcast.WORK, ROOT / "dist" / "shows" / "north-room" / "podcast")
        self.assertEqual(shows.facts(show)["kit"], "north-room")

    def test_a_show_with_no_site_is_given_no_address(self):
        self.assertEqual(shows.facts({"site": ""})["site"], "")
        self.assertEqual(shows.facts({})["site"], "dgtlinfluence.com")
        text = podcast.request([], {**podcast.jp.load_show(str(ROOT / "journal")), "publisher": "Harbour", "welcome": "Harbour Sound", "site": ""}, "story")
        self.assertNotIn("dgtlinfluence", text)
        self.assertIn("no web addresses at all.", text)
        self.assertIn("they are with this episode", text)

    def test_a_film_without_a_board_gets_the_template(self):
        self.assertIsNone(render.board_of("who-gets-found-six-toronto-artists"))
        self.assertEqual(render.board_of("an-episode-with-no-board"), "/tools/podcast_video/templates/audiogram.js")
        self.assertEqual(render.kit_of({}), "dgtl")

    def test_the_stage_names_no_brand(self):
        stage = (ROOT / "tools" / "podcast_video" / "stage.js").read_text() + (ROOT / "tools" / "podcast_video" / "templates" / "audiogram.js").read_text()
        for word in ("Influence Journal", "DGTL's", "dgtlinfluence", '"Host"', "loadKit(\"dgtl\""):
            self.assertNotIn(word, stage)
        self.assertEqual(render.NOTICE, "The voices, music and background sound are AI")


class Calls(unittest.TestCase):
    def test_a_logo_address_becomes_a_file(self):
        self.assertEqual(culture.logo_file("data:/brands/abc.svg"), culture.DATA / "brands" / "abc.svg")
        self.assertIsNone(culture.logo_file(""))

    def test_send_refuses_a_missing_file_and_one_too_big(self):
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(culture, "call") as call, mock.patch.object(culture, "LIMIT", 10):
            with self.assertRaisesRegex(culture.Closed, "no file"):
                culture.send("desk", [f"{tmp}/none.mp4"], "A film")
            big = Path(tmp) / "film.mp4"; big.write_bytes(b"0" * 11)
            with self.assertRaisesRegex(culture.Closed, "300 MB"):
                culture.send("desk", [big], "A film")
            call.assert_not_called()

    def test_send_goes_to_review_and_nowhere_else(self):
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(culture, "call", return_value={"desks": [{"id": "ds-x", "name": "X"}]}) as call:
            f = Path(tmp) / "cut.mp4"; f.write_bytes(b"0")
            culture.send("x", [f], "A cut", caption="Words")
            path, body = call.call_args[0]
            self.assertEqual(path, "/api/finished?tenantId=ds-x")
            self.assertEqual(body["graphics"][0], {"title": "A cut", "headline": "A cut", "type": "video", "files": [str(f.resolve())], "captions": {"instagram": "Words"}})
        self.assertNotIn("/api/posts", (ROOT / "tools" / "culture.py").read_text())


if __name__ == "__main__":
    unittest.main()
