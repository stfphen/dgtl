"""Motion: the project format and its check, word times, the draft and the brief, Claude's side of
it (with a stand-in), the journal reader, the sound, the API, and the drawing where there is a browser."""

from __future__ import annotations

import json
import os
import re
import stat
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

import common
import numpy as np
from dgtlize import media, paths
from dgtlize.motion import api, cli, jobs, project as P, render, sound, sources, storyboard, words, writer

SRC = "Worked example: Influence Journal"
SCENES = [
    {"at": 0, "type": "statement", "text": "How much can that *change?*", "gold": "text", "asset": "calculator", "ground": "stage"},
    {"at": 2.0, "type": "number", "value": 300, "text": "interactions on one post", "gold": "value", "ground": "coal", "source": SRC},
    {"at": 5.0, "type": "formula", "items": [{"value": 300, "label": "interactions"}, {"value": 10000, "label": "followers"}], "op": "÷",
     "result": {"value": 3, "suffix": "%"}, "gold": "value", "ground": "grid", "source": SRC, "in": "push"},
    {"at": 8.5, "type": "end", "cta": "dgtlinfluence.com →", "gold": "chip"}]


def make(**kw) -> dict:
    base = {"id": "test", "name": "Test", "length": 10.5, "script": "300 interactions, 10,000 followers, 3%", "scenes": json.loads(json.dumps(SCENES))}
    return P.clean({**base, **kw})


def said(text: str, start: float = 0.0, each: float = 0.3) -> list[dict]:
    return [{"t": round(start + i * each, 3), "d": each * 0.8, "w": w} for i, w in enumerate(text.split())]


class Format(unittest.TestCase):
    def test_clean_orders_scenes_and_drops_what_it_does_not_know(self) -> None:
        p = make(scenes=[{**SCENES[1], "script": "alert(1)", "key": "a"}, {**SCENES[0], "at": 0.4, "key": "a", "in": "disc"}, SCENES[3]], evil=1)
        self.assertEqual([s["type"] for s in p["scenes"]], ["statement", "number", "end"])
        self.assertEqual((p["scenes"][0]["at"], p["scenes"][0]["in"]), (0.0, "cut"), "the first scene starts the video")
        self.assertEqual(len({s["key"] for s in p["scenes"]}), 3)
        self.assertNotIn("evil", p)
        self.assertNotIn("script", p["scenes"][1])

    def test_names_outside_the_catalogue_are_refused_with_the_nearest(self) -> None:
        with self.assertRaisesRegex(P.MotionError, "Scene 1: there is no 3D asset called trophee. Closest: trophy"):
            make(scenes=[{"type": "keyword", "text": "Win", "asset": "trophee"}])
        with self.assertRaisesRegex(P.MotionError, "no scene type called explosion"):
            make(scenes=[{"type": "explosion"}])
        for bad in ("../x", "A", "", "x" * 90):
            with self.assertRaises(P.MotionError):
                P.folder(bad)

    def test_the_catalogue_and_the_code_agree(self) -> None:
        ui, cat = paths.UI_DIR / "motion", P.catalogue()
        assets, stage = (ui / "assets.js").read_text(), (ui / "stage.js").read_text()
        for a in cat["assets"]:
            self.assertRegex(assets, rf'(?m)^\s*(?:"{a}"|{a}): \(', f"{a} has no builder")
        for s in cat["scenes"]:
            self.assertRegex(stage, rf"(?m)^    {s}\(s\) \{{", f"{s} has no scene")
        for key in ("grounds", "cameras", "transitions", "layouts"):
            for name in cat[key]:
                self.assertIn(f'"{name}"', stage + (ui / "timing.js").read_text() + '"push""stack"', name)

    def test_every_look_has_code_behind_it(self) -> None:
        ui, looks = paths.UI_DIR / "motion", P.catalogue()["looks"]
        self.assertEqual(set(looks), set(P.LOOK))
        for k, usual in P.LOOK.items():
            self.assertEqual(next(iter(looks[k])), usual, "the kit's own is offered first")
        made = re.search(r"export const CAPTIONS = \{([^}]*)\}", (ui / "captions.js").read_text()).group(1)
        self.assertEqual({x.strip() for x in made.split(",")} | {"light"}, set(looks["captions"]))
        self.assertEqual(set(P.kit("dgtl")["movements"]), set(looks["motion"]))
        pictures = (ui / "pictures.js").read_text()
        self.assertEqual(set(re.findall(r"(?m)^  (\w+): `$", pictures)) | {"plain"}, set(looks["picture"]))
        style = (ui / "kits/dgtl/STYLE.md").read_text()
        for k in looks:
            for name, x in looks[k].items():
                self.assertIn(f"{x['name']} (`{name}`)", style)

    def test_a_look_is_kept_or_refused_by_name(self) -> None:
        self.assertEqual(make()["look"], {"captions": "light", "motion": "calm", "picture": "plain", "said": False}, "an older project looks as it did")
        got = make(look={"captions": "Tag", "said": True, "extra": 1})["look"]
        self.assertEqual(got, {"captions": "tag", "motion": "calm", "picture": "plain", "said": True})
        self.assertEqual(make(look={"said": "yes"})["look"]["said"], False)
        with self.assertRaisesRegex(P.MotionError, "no caption style called karaoke. Use one of light, tag"):
            make(look={"captions": "karaoke"})
        notes = [x["text"] for x in P.check(make(look={"picture": "ink", "said": True})) if x["scene"] is None]
        self.assertEqual(len(notes), 2, notes)
        self.assertEqual(P.errors(make(look={"picture": "ink", "said": True})), [])

    def test_figures_read_the_same_however_they_are_written(self) -> None:
        self.assertEqual(P.figures("25K, 25,000 and 25000"), {"25000"})
        self.assertEqual(P.figures("$1,200.50 or 3.10%, 2.5 million"), {"1200.5", "3.1", "2500000"})


class Check(unittest.TestCase):
    def fault(self, i: int, **change) -> str:
        p = make()
        s = {**p["scenes"][i], **change}
        return P.report(P.clean({**p, "scenes": [*p["scenes"][:i], {k: v for k, v in s.items() if v is not None}, *p["scenes"][i + 1:]]}))

    def test_a_good_storyboard_passes(self) -> None:
        self.assertEqual(P.report(make()), "Nothing to fix.")

    def test_what_it_refuses(self) -> None:
        for want, i, change in [
            ("One gold moment", 0, {"gold": "asset"}), ("Mark one phrase", 0, {"text": "*How* much can that *change?*"}), ("never closed", 0, {"text": "How *much"}),
            ("no object", 1, {"gold": "asset"}), ("needs a source", 1, {"source": None}), ("needs value", 1, {"value": None}), ("301 isn't in the script", 1, {"value": 301}),
            ("No exclamation marks", 0, {"text": "What a *post!*"}), ("three words at most", 0, {"type": "keyword", "text": "one two three four *five*"}),
            ("The source is 119 characters. Keep it to 100", 1, {"source": "Source: " + "x" * 111}), ("holds 2 items at most", 2, {"items": [{"value": 3, "label": "a"}] * 3}),
            ("Split the scene", 0, {"text": "word " * 23 + "*end*"}), ("needs result", 2, {"result": {}}), ("needs cta", 3, {"cta": None}),
        ]:
            with self.subTest(want):
                self.assertIn(want, self.fault(i, **change))

    def test_the_end_card_is_last_held_and_alone(self) -> None:
        self.assertIn("last scene has to be the end card", P.report(make(scenes=SCENES[:3])))
        self.assertIn("Hold the end card for 1.5 seconds", P.report(make(length=9.2)))
        self.assertIn("belongs at the end, once", P.report(make(scenes=[*SCENES[:2], {**SCENES[3], "at": 5}, SCENES[3]])))

    def test_a_script_with_no_figures_allows_none(self) -> None:
        for kw in ({"script": "Most of them say yes."}, {"script": "", "facts": ["Most of them say yes."]}):
            p = make(**kw, scenes=[SCENES[0], {**SCENES[1], "value": 73}, SCENES[3]])
            self.assertIn("73 isn't in the script or the facts", P.report(p))

    def test_labels_count_as_figures_on_screen(self) -> None:
        bars = {"at": 2.0, "type": "bars", "items": [{"label": "1K to 5K", "value": 3.1}, {"label": "50K", "value": 0.8}], "pick": 0, "gold": "value", "source": SRC}
        self.assertIn("50000 isn't in the script", P.report(make(scenes=[SCENES[0], bars, SCENES[3]], script="", facts=["1,000 to 5,000 followers: 3.1%", "0.8%"])))
        self.assertNotIn("isn't in", P.report(make(scenes=[SCENES[0], bars, SCENES[3]], script="", facts=["1,000 to 5,000: 3.1%", "50,000: 0.80%"])))

    def test_sameness_is_a_warning_not_a_refusal(self) -> None:
        same = [{"at": i * 2, "type": "statement", "text": "Four words said *here*", "gold": "text", "ground": "coal", "asset": "bell"} for i in range(4)]
        p = make(scenes=[*same, SCENES[3]])
        self.assertIn("Three scenes in a row on the coal ground", P.report(p))
        self.assertIn("The same object twice", P.report(p))
        self.assertIn("The hook has nothing to look at", P.report(make(scenes=[{k: v for k, v in SCENES[0].items() if k != "asset"}, *SCENES[1:]])))
        self.assertEqual(P.errors(p), [])


class Words(unittest.TestCase):
    def test_the_script_keeps_its_words_and_takes_the_times(self) -> None:
        heard = [{"t": 0.0, "d": 0.2, "w": "a"}, {"t": 0.3, "d": 0.2, "w": "post"}, {"t": 0.6, "d": 0.2, "w": "with"}, {"t": 0.9, "d": 0.3, "w": "three"},
                 {"t": 1.2, "d": 0.4, "w": "hundred"}, {"t": 2.0, "d": 0.4, "w": "likes"}]
        got = words.align("A post with 300 real likes.", heard, 3.0)
        self.assertEqual([w["w"] for w in got], ["A", "post", "with", "300", "real", "likes."])
        self.assertAlmostEqual(got[3]["t"], 0.9)
        self.assertAlmostEqual(got[5]["t"], 2.0)
        self.assertEqual([w["t"] for w in got], sorted(w["t"] for w in got))

    def test_with_nothing_heard_the_words_share_the_time(self) -> None:
        got = words.align("One two three. Four five six.", [], 6.0)
        self.assertEqual(got[0]["t"], 0.0)
        self.assertLess(got[-1]["t"] + got[-1]["d"], 6.01)

    def test_a_transcript_gives_its_own_times(self) -> None:
        f = common.ROOT / "t.vtt"
        f.write_text("WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.000\n<v Host>First line here.\n\n2\n00:01:03.500 --> 00:01:05.000\nSecond line.\n")
        rows = words.cues(f)
        self.assertEqual([(r["start"], r["end"], r["who"], r["text"]) for r in rows], [(1.0, 3.0, "Host", "First line here."), (63.5, 65.0, "", "Second line.")])
        got = words.from_cues(rows, 0.5, 10)
        self.assertEqual([w["w"] for w in got], ["First", "line", "here."])
        self.assertAlmostEqual(got[0]["t"], 0.5)

    def test_a_recogniser_that_never_answers_keeps_the_times_there_are(self) -> None:
        had = said("What does it cost?")
        p = make(script="What does it cost?", words=had, voice={"path": str(common.loop(120, 4.0)), "start": 0, "end": 3})
        with mock.patch.object(words, "listener", return_value=sys.executable), \
             mock.patch.object(words, "_stretch", side_effect=lambda *a: a[-1]), \
             mock.patch.object(words.subprocess, "run", side_effect=subprocess.TimeoutExpired("x", 900)):
            got = words.time_project(p, common.ROOT)
        self.assertEqual((got["timed"], [w["t"] for w in got["words"]]), ("transcript", [w["t"] for w in p["words"]]))

    def test_a_split_figure_is_one_word_again(self) -> None:
        wav, fake = common.loop(120, 4.0), common.ROOT / "listener"
        fake.write_text('#!/bin/sh\necho \'[["10",0.0,0.3],[",000",0.3,0.6],["people",0.7,1.0]]\'\n')
        fake.chmod(0o755)
        with mock.patch.dict(os.environ, {"DGTLIZE_LISTEN": str(fake)}):
            got = words.listen(str(wav), 0, 2, common.ROOT)
        self.assertEqual([(w["w"], round(w["d"], 2)) for w in got], [("10,000", 0.6), ("people", 0.3)])


class Story(unittest.TestCase):
    TEXT = "How much can that change? A lot. The post has 300 likes and comments. Divide by followers and you get 3%. That is one honest answer out of three."

    def test_a_draft_needs_no_ai_and_can_be_rendered(self) -> None:
        for spoken in (True, False):
            with self.subTest(spoken=spoken):
                p = storyboard.draft(make(script=self.TEXT, words=said(self.TEXT) if spoken else [], scenes=[]))
                self.assertEqual(P.errors(p), [], P.report(p))
                self.assertEqual(p["scenes"][-1]["type"], "end")
                values = [s.get("value") for s in p["scenes"]]
                self.assertIn(300, values)
                self.assertIn(3, values)

    def test_a_draft_never_makes_a_range_into_one_figure(self) -> None:
        p = storyboard.draft(make(scenes=[], script="What is a good rate? On Instagram the middle rate is about 3.1% for accounts with 1,000 to 5,000 followers. Ask what was divided by what."))
        figures = [(s["value"], s["text"]) for s in p["scenes"] if s["type"] == "number"]
        self.assertEqual(figures, [(3.1, "On Instagram the middle rate")])
        self.assertIn("for accounts with 1,000 to 5,000", " ".join(s.get("text", "").replace("*", "") for s in p["scenes"]))

    def test_the_brief_holds_everything_and_only_the_kits_names(self) -> None:
        p = make(words=said(self.TEXT), script=self.TEXT, facts=["Instagram counts saves."], brief="Make it calm.")
        b = storyboard.brief(p, "Shorter hook")
        for part in ("Instagram counts saves.", "Make it calm.", "Shorter hook", "- trophy:", "- formula:", "- orbit:", "How much can that change?", "dgtlinfluence.com →"):
            self.assertIn(part, b)
        self.assertLess(b.index("<material>"), b.index("How much can that change?"))
        for part in ("- punch: Punchy", "- solid: Solid 3D", '"captions": "light"', "Leave \"look\" out"):
            self.assertIn(part, b)
        self.assertNotIn("- miniature:", b, "picture styles need the DGTL Universe")
        P.clean({"id": "x", "name": "x", **storyboard.EXAMPLE, "facts": ["1200 10 120 20 60"]})

    def test_the_example_in_the_brief_passes_its_own_check(self) -> None:
        p = P.clean({"id": "x", "name": "x", **json.loads(json.dumps(storyboard.EXAMPLE)), "facts": ["1200 10 120 20 60"]})
        self.assertEqual(P.errors(p), [], P.report(p))


class Claude(unittest.TestCase):
    """A stand-in for the claude command: it notes how it was called and answers from a list."""

    def setUp(self) -> None:
        self.dir = common.ROOT / f"claude-{self.id().rsplit('.', 1)[1]}"
        self.dir.mkdir()
        exe = self.dir / "claude"
        exe.write_text(f"#!{sys.executable}\n" + """
import json, os, sys
d = os.path.dirname(os.path.abspath(__file__))
n = len([f for f in os.listdir(d) if f.startswith("call")])
json.dump({"argv": sys.argv[1:], "env": dict(os.environ), "prompt": sys.stdin.read(), "cwd": os.getcwd()}, open(f"{d}/call{n}", "w"))
said = open(f"{d}/answer{n}").read()
print(said)
sys.exit(said.startswith("STOP"))
""")
        exe.chmod(exe.stat().st_mode | stat.S_IXUSR)
        p = mock.patch.dict(os.environ, {"DGTLIZE_CLAUDE": str(exe), "ANTHROPIC_API_KEY": "no", "CLAUDE_CODE_USE_BEDROCK": "1", "CLAUDECODE": "1"})
        p.start()
        self.addCleanup(p.stop)

    def answers(self, *texts: str) -> None:
        for i, t in enumerate(texts):
            (self.dir / f"answer{i}").write_text(t)

    def call(self, n: int) -> dict:
        return json.loads((self.dir / f"call{n}").read_text())

    def test_it_runs_with_no_tools_no_keys_and_no_session(self) -> None:
        self.answers("Here it is:\n```json\n" + json.dumps({"length": 10.5, "scenes": SCENES}) + "\n```")
        p, wrong = writer.write(make(scenes=[]))
        self.assertEqual(wrong, [])
        self.assertEqual(len(p["scenes"]), 4)
        c = self.call(0)
        self.assertEqual(c["argv"][c["argv"].index("--tools") + 1], "")
        for flag in ("--safe-mode", "--strict-mcp-config", "--no-session-persistence"):
            self.assertIn(flag, c["argv"])
        self.assertEqual([k for k in c["env"] if k.startswith(("ANTHROPIC", "CLAUDE"))], [])
        self.assertNotIn(str(paths.APP_ROOT), c["cwd"])

    def test_it_is_shown_what_the_check_found(self) -> None:
        bad = json.loads(json.dumps(SCENES))
        bad[1]["value"] = 999
        self.answers(json.dumps({"scenes": bad}), json.dumps({"scenes": SCENES, "length": 10.5}))
        p, wrong = writer.write(make(scenes=[]))
        self.assertIn("999 isn't in the script", self.call(1)["prompt"])
        self.assertEqual((p["scenes"][1]["value"], wrong), (300, []))

    def test_the_look_changes_only_when_the_answer_names_one(self) -> None:
        self.answers(json.dumps({"scenes": SCENES, "length": 10.5}), json.dumps({"scenes": SCENES, "length": 10.5, "look": {"motion": "punch"}}),
                     json.dumps({"scenes": SCENES, "look": {"motion": "bouncy"}}), json.dumps({"scenes": SCENES, "length": 10.5}))
        p = make(look={"captions": "plate"})
        self.assertEqual(writer.write(p)[0]["look"], p["look"])
        (self.dir / "call1").write_text("{}")                   # each write starts from the next answer
        os.remove(self.dir / "call1")
        self.assertEqual(writer.write(p)[0]["look"], {**p["look"], "motion": "punch"})
        self.assertEqual(writer.write(p)[0]["look"], p["look"])
        self.assertIn("There is no motion style called bouncy", self.call(3)["prompt"])

    def test_an_answer_that_is_not_a_storyboard_is_said_plainly(self) -> None:
        self.answers("I can't", "Sorry", "No")
        with self.assertRaisesRegex(P.MotionError, "not a storyboard"):
            writer.write(make(scenes=[]))

    def test_claude_code_that_is_still_starting_is_asked_again(self) -> None:
        still = "STOP Claude Code is still loading your organization's settings. This usually takes a few seconds."
        self.answers(still, still, json.dumps({"scenes": SCENES, "length": 10.5}), "STOP You are out of credits")
        with mock.patch.object(writer, "WAITS", (0, 0, 0)):
            self.assertEqual(len(writer.write(make(scenes=[]))[0]["scenes"]), 4)
            self.assertEqual(self.call(0)["prompt"], self.call(2)["prompt"])
            with self.assertRaisesRegex(P.MotionError, "out of credits"):       # asking again wouldn't help
                writer.write(make(scenes=[]))
        self.assertFalse((self.dir / "call4").exists())

    def test_a_copy_to_give_away_has_no_claude(self) -> None:
        with mock.patch.dict(os.environ, {"DGTLIZE_SELF_CONTAINED": "1"}):
            self.assertIsNone(writer.find())


ARTICLE = {"title": "What a post costs", "dek": "The short version.", "datePublished": "2026-12-20", "body": [
    {"type": "p", "text": "The median fee was **$417** at [OpenSponsorship](https://x.test/a)."}, {"type": "p", "text": "No figures here."},
    {"type": "list", "items": ["**Usage:** 61% named it"]}], "sources": [{"name": "OpenSponsorship", "title": "Rates 2026", "url": "https://x.test/a"}]}
EPISODE = {"title": "One question", "datePublished": "2026-12-25", "hosts": {"host": {"label": "Host", "voice": "af_x"}}, "audio": {"file": "media/one.wav"}, "takeaways": ["Ask first."]}
VTT = "WEBVTT\n\n00:00:00.200 --> 00:00:01.800\n<v Host>What does it cost?\n\n00:00:02.000 --> 00:00:04.000\n<v Host>About 417 dollars a post.\n\n00:00:04.500 --> 00:00:06.000\n<v Host>Ask first.\n"


def journal(root: Path) -> Path:
    for sub, name, data in (("articles/costs", "article.json", ARTICLE), ("podcast/one", "episode.json", EPISODE)):
        (root / sub).mkdir(parents=True, exist_ok=True)
        (root / sub / name).write_text(json.dumps(data))
    m = root / "podcast/one/media"
    m.mkdir(exist_ok=True)
    (m / "transcript.vtt").write_text(VTT)
    (m / "one.wav").write_bytes(common.loop(120, 8.0).read_bytes())
    return root


class Journal(unittest.TestCase):
    def test_a_folder(self) -> None:
        with mock.patch.dict(os.environ, {"DGTL_JOURNAL": str(journal(common.ROOT / "j1"))}):
            self.assertEqual([(r["kind"], r["ref"]) for r in sources.listing()], [("podcast", "one"), ("article", "costs")])
            a = sources.read("article", "costs")
            self.assertIn("The median fee was $417 at OpenSponsorship.", a["facts"])
            self.assertNotIn("No figures here.", a["facts"])
            e = sources.read("podcast", "one")
            self.assertTrue(e["ai"])
            self.assertEqual(len(e["lines"]), 3)
            for kind, ref in (("podcast", "../one"), ("film", "one"), ("article", "nope")):
                with self.assertRaises(P.MotionError):
                    sources.read(kind, ref)

    def test_the_repository_is_read_at_origin_main_not_as_checked_out(self) -> None:
        repo = common.ROOT / "dgtl"
        journal(repo / "journal")
        git = lambda *a: subprocess.run(["git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=t@t.test", *a], check=True, capture_output=True)  # noqa: E731
        git("init", "-q")
        git("add", "-A")
        git("commit", "-qm", "one")
        git("update-ref", "refs/remotes/origin/main", "HEAD")
        git("rm", "-rq", "journal")
        env = {k: v for k, v in os.environ.items() if k != "DGTL_JOURNAL"}
        with mock.patch.dict(os.environ, {**env, "DGTL_REPO": str(repo)}, clear=True):
            self.assertEqual(len(sources.listing()), 2)
            v = Path(sources.read("podcast", "one")["voice"])
            self.assertTrue(v.is_relative_to(paths.data_dir()))
            self.assertFalse(v.is_relative_to(paths.cache_dir()))       # emptying the cache must not silence a project
            self.assertGreater(media.probe(v).duration, 7)

    def test_lines_of_an_episode_become_a_project(self) -> None:
        with mock.patch.dict(os.environ, {"DGTL_JOURNAL": str(journal(common.ROOT / "j2"))}):
            p = cli.start("Cost", "podcast:one", "1-2")
        self.assertEqual(p["script"], "What does it cost? About 417 dollars a post.")
        self.assertTrue(p["voice"]["ai"])
        self.assertAlmostEqual(p["voice"]["start"], 0.15, 2)
        self.assertLessEqual(p["voice"]["end"], 4.5, "it stops before the next line starts")
        self.assertAlmostEqual(p["words"][0]["t"], 0.05, 2)


class Sound(unittest.TestCase):
    def test_the_mix_is_at_the_kits_level(self) -> None:
        song = common.loop(120, 6.0)                       # shorter than the video: it has to go round
        voice = {"path": str(common.loop(90, 8.0)), "start": 0.5, "end": 6.5}
        for name, kw in (("music", {"music": {"path": str(song), "start": 0}}), ("both", {"voice": voice, "music": {"path": str(song), "start": 0}}), ("effects", {})):
            with self.subTest(name):
                out = common.ROOT / f"mix-{name}.wav"
                sound.master(make(**kw), out)
                got = sound.loudness(out)
                self.assertAlmostEqual(media.probe(out).duration, 10.5, 1)
                self.assertLessEqual(got["tp"], -0.8)
                if name != "effects":
                    self.assertAlmostEqual(got["i"], -14, delta=1.0)

    def test_every_effect_is_a_clean_sound(self) -> None:
        for name, y in (("sweep", sound.sweep(1)), ("tap", sound.tap()), ("tick", sound.tick())):
            with self.subTest(name):
                self.assertTrue(np.isfinite(y).all())
                self.assertAlmostEqual(float(np.abs(y).max()), 1.0, 3)
                self.assertLess(float(np.abs(y[-1]).max()), 0.05, "it ends on silence, not a click")

    def test_effects_land_on_the_words(self) -> None:
        p = make(words=said("so it had 300 of them", 2.4))
        got = [(c["fx"], round(c["t"], 2)) for c in sound.cues(p)]
        self.assertIn(("tap", 3.3), got, "the figure lands when it is said")
        self.assertIn(("sweep", 4.88), got, "a moving transition has a sweep under it")
        self.assertEqual(sound.cues(P.clean({**p, "scenes": SCENES}))[0]["fx"], "tap")

    def test_music_steps_back_under_a_voice(self) -> None:
        t = np.arange(4 * sound.SR) / sound.SR
        x = np.stack([np.sin(2 * np.pi * 200 * t) * ((t > 1) & (t < 2.5))] * 2, 1).astype(np.float32)
        e = sound.envelope(x)
        self.assertGreater(e[int(2.0 * sound.SR)], 0.95)
        self.assertLess(e[int(0.5 * sound.SR)], 0.05)
        self.assertLess(e[int(3.9 * sound.SR)], 0.1)

    def test_only_what_is_heard_changes_the_key(self) -> None:
        a, b = make(), make(name="Other", page="growth")
        self.assertEqual(sound.key(a), sound.key(b))
        self.assertNotEqual(sound.key(a), sound.key(make(sound={"fx": False})))


class Captions(unittest.TestCase):
    def test_an_srt_in_short_lines(self) -> None:
        f = jobs.captions(make(words=said("One two three four five six seven eight. Nine ten.")), common.ROOT / "c.srt")
        blocks = f.read_text().strip().split("\n\n")
        self.assertEqual([b.splitlines()[2] for b in blocks], ["One two three four five six seven", "eight.", "Nine ten."])
        self.assertRegex(blocks[0].splitlines()[1], r"^00:00:00,000 --> 00:00:0\d,\d{3}$")


class Api(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        from dgtlize import server
        cls.mod = server
        cls.session = common.session()
        handler = type("H", (server.Handler,), {"session": cls.session, "port": 0})
        cls.httpd = server.Server(("127.0.0.1", 0), handler)
        handler.port = cls.httpd.server_address[1]
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.session.shutdown()
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def ask(self, method: str, path: str, body: dict | None = None, header: bool = True) -> tuple[int, dict]:
        req = urllib.request.Request(f"http://127.0.0.1:{self.httpd.server_address[1]}{path}", method=method,
                                     data=None if body is None else json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json", **({"X-DGTLize": "1"} if header else {})})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                raw = r.read()
                return r.status, json.loads(raw) if "json" in r.headers["Content-Type"] else {"bytes": len(raw)}
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())

    def test_a_project_from_start_to_delete(self) -> None:
        code, v = self.ask("POST", "/api/motion/projects", {"name": "From a script", "script": Story.TEXT})
        self.assertEqual(code, 200, v)
        pid, stamp = v["project"]["id"], v["stamp"]
        self.assertEqual((pid, [x for x in v["problems"] if x["level"] == "error"]), ("from-a-script", []))
        self.assertEqual(self.ask("GET", f"/api/motion/projects/{pid}?stamp={stamp}")[1], {"same": True})

        code, v = self.ask("PUT", f"/api/motion/projects/{pid}", {"stamp": stamp, "scenes": SCENES, "length": 10.5})
        self.assertEqual((code, len(v["project"]["scenes"])), (200, 4))
        code, e = self.ask("PUT", f"/api/motion/projects/{pid}", {"stamp": stamp, "scenes": []})
        self.assertEqual(code, 409, "an older copy never overwrites a newer one")
        self.assertEqual(len(P.load(pid)["scenes"]), 4)

        timed = said(Story.TEXT)                           # undoing a typo in the script brings its times back
        self.ask("PUT", f"/api/motion/projects/{pid}", {"words": timed})
        self.assertEqual(self.ask("PUT", f"/api/motion/projects/{pid}", {"script": "x"})[1]["project"]["words"], [])
        v = self.ask("PUT", f"/api/motion/projects/{pid}", {"script": Story.TEXT, "words": timed})[1]
        self.assertEqual(len(v["project"]["words"]), len(timed))

        self.assertEqual(self.ask("PUT", f"/api/motion/projects/{pid}", {"name": "x"}, header=False)[0], 403)
        self.assertEqual(self.ask("PUT", f"/api/motion/projects/{pid}", {"music": {"path": "/nope.wav"}})[0], 400)
        code, s = self.ask("GET", f"/api/motion/projects/{pid}/sound")
        self.assertEqual(code, 200)
        self.assertGreater(s["bytes"], 1_900_000)
        self.assertGreater(len(self.ask("GET", f"/api/motion/projects/{pid}/wave")[1]["peaks"]), 500)

        copy = self.ask("POST", f"/api/motion/projects/{pid}/copy")[1]["project"]
        self.assertNotEqual(copy["id"], pid)
        for x in (pid, copy["id"]):
            self.assertEqual(self.ask("DELETE", f"/api/motion/projects/{x}")[0], 200)
        self.assertEqual(self.ask("GET", f"/api/motion/projects/{pid}")[0], 400)

    def test_a_storyboard_with_a_fault_is_not_rendered(self) -> None:
        pid = self.ask("POST", "/api/motion/projects", {"name": "Faulty", "script": Story.TEXT})[1]["project"]["id"]
        self.ask("PUT", f"/api/motion/projects/{pid}", {"scenes": SCENES[:3]})
        code, e = self.ask("POST", "/api/jobs", {"kind": "motion", "task": "video", "project": pid})
        self.assertEqual((code, e["error"]), (409, "The last scene has to be the end card."))
        self.assertEqual(self.ask("POST", "/api/jobs", {"kind": "motion", "task": "rm", "project": pid})[0], 400)

    def test_nothing_else_writes_while_a_job_does(self) -> None:
        pid = self.ask("POST", "/api/motion/projects", {"name": "Busy", "script": Story.TEXT})[1]["project"]["id"]
        job = mock.Mock(state="running", kind="motion")
        job.spec = {"project": pid, "task": "write"}
        job.view.return_value = {"id": "x", "kind": "motion"}
        with mock.patch.object(self.session, "job", job):
            for method, path in (("PUT", ""), ("POST", "/draft"), ("DELETE", "")):
                self.assertEqual(self.ask(method, f"/api/motion/projects/{pid}{path}", {})[0], 409)


class CommandLine(unittest.TestCase):
    def run_it(self, *args: str, text: str = "") -> tuple[int, str]:
        r = subprocess.run([sys.executable, "-m", "dgtlize", "motion", *args], input=text, capture_output=True, text=True, cwd=paths.APP_ROOT, timeout=60)
        return r.returncode, r.stdout + r.stderr

    def test_an_agent_can_do_it_all_without_the_window(self) -> None:
        f = common.ROOT / "script.txt"
        f.write_text(Story.TEXT)
        code, pid = self.run_it("new", "By an agent", "--script", str(f))
        pid = pid.strip()
        self.assertEqual((code, pid), (0, "by-an-agent"))
        self.assertIn("One phrase, one scene", self.run_it("brief", pid)[1])
        code, out = self.run_it("set", pid, "-", text=json.dumps({"length": 9, "scenes": SCENES}))
        self.assertEqual(code, 1)
        self.assertIn("isn't in the script", out)
        self.assertEqual(self.run_it("draft", pid)[0], 0)
        self.assertEqual(self.run_it("check", pid)[0], 0)
        self.assertIn(pid, self.run_it("list")[1])
        self.assertIn("- glide: Cinematic", self.run_it("looks")[1])
        self.assertIn("captions: plate\nmotion: steps", self.run_it("look", pid, "--captions", "plate", "--motion", "steps")[1])
        self.assertEqual(self.run_it("look", pid, "--motion", "wild")[0], 1)
        self.assertIn("captions: plate\nmotion: steps", self.run_it("look", pid)[1])
        self.assertEqual(self.run_it("set", pid, "/nope.json"), (1, "There is no file at /nope.json.\n"))


@unittest.skipUnless(render.find_browser(), "no Chrome to draw with")
class Drawing(unittest.TestCase):
    def frames(self, mode: str, p: dict, **kw) -> list[np.ndarray]:
        out: list[np.ndarray] = []
        render.draw({"mode": mode, "project": p, "scale": 0.15, **kw}, lambda q, w, h, d: out.append(render.bgr(w, h, d)))
        return out

    def test_a_video_has_every_frame_and_its_sound(self) -> None:
        p = make(length=6.0, scenes=[SCENES[0], {**SCENES[1], "at": 1.5}, {**SCENES[3], "at": 4.0}])
        self.assertEqual(P.errors(p), [])
        P.save(p)
        self.addCleanup(lambda: api.delete("test"))
        events: list[dict] = []
        with mock.patch.object(jobs.render, "video", side_effect=lambda p, a, o, s, *rest: ORIGINAL(p, a, o, 0.15, *rest)):
            got = jobs.run_job({"task": "video", "project": "test"}, events.append)
        v = media.probe(got["video"])
        self.assertEqual((v.width, v.height, round(v.duration, 1), v.has_audio), (162, 288, 6.0, True))
        self.assertTrue(Path(got["cover"]).is_file())
        self.assertEqual(Path(got["video"]).parent, paths.export_dir() / "Motion")
        self.assertEqual(events[-1]["stage"], "finish")
        self.assertEqual(api.renders("test")[0]["file"], got["video"])

    def test_a_frame_depends_only_on_its_number(self) -> None:
        board = self.frames("board", make())
        again = self.frames("board", make())
        self.assertEqual(len(board), 4)
        for i, (a, b) in enumerate(zip(board, again)):
            self.assertLess(np.abs(a.astype(int) - b.astype(int)).mean(), 0.2, f"scene {i + 1} changed between two drawings")
            self.assertGreater(a.std(), 8, f"scene {i + 1} is empty")

    def test_every_caption_style_says_the_line_and_keeps_its_gold(self) -> None:
        text = "Say it out *loud*"
        scenes = [{"at": 0, "type": "keyword", "text": "*Hi*", "gold": "text"}, {"at": 1.0, "type": "statement", "text": text, "gold": "text", "ground": "black", "camera": "still"}, {**SCENES[3], "at": 4.0}]
        seen = {}
        for how in P.catalogue()["looks"]["captions"]:
            p = make(length=6.0, scenes=scenes, words=said(text, 1.0, 0.4), script=text, look={"captions": how})
            early, mid, late = self.frames("frames", p, frames=[31, 50, 75])
            b, g, r = (late[..., i].astype(int) for i in range(3))
            self.assertGreater(int(((r - b) > 60).sum()), 25, f"{how} lost the gold")
            self.assertGreater(np.abs(late.astype(int) - early).mean(), 1, f"{how} never arrived")
            seen[how] = mid.astype(int)                         # part of the way through the line: some of them end up set the same
        for how in seen:
            if how != "light":
                self.assertGreater(int((np.abs(seen[how] - seen["light"]).max(axis=2) > 60).sum()), 8, f"{how} looks like the plain one")

    def test_a_movement_changes_how_things_arrive_and_not_where_they_end(self) -> None:
        got = {}
        for how in P.catalogue()["looks"]["motion"]:
            p = make(look={"motion": how}, scenes=[SCENES[0], {**SCENES[1], "camera": "still"}, SCENES[3]])
            got[how] = [f.astype(int) for f in self.frames("frames", p, frames=[62, 63, 64, 65, 66, 67, 240])]
        for how in ("punch", "glide", "steps"):
            self.assertGreater(max(np.abs(a - b).mean() for a, b in zip(got[how][:6], got["calm"][:6])), 0.3, how)
            self.assertLess(np.abs(got[how][6] - got["calm"][6]).mean(), 1.5, f"{how} ends somewhere else")
        self.assertLess(int(np.abs(got["steps"][1] - got["steps"][3]).max()), 8, "stop motion holds each pose for three frames")      # the grain is read back a few levels apart
        self.assertGreater(int(np.abs(got["steps"][0] - got["steps"][1]).max()), 30, "and then moves")

    def test_a_silent_list_arrives_early_and_holds(self) -> None:
        bars = {"type": "bars", "at": 0, "camera": "still", "ground": "black", "text": "Fee by size", "source": "Source: test",
                "items": [{"label": f"Size {n}", "value": n * 10} for n in range(1, 6)], "pick": 4}
        p = make(length=9.0, voice=None, words=[], scenes=[bars, {**SCENES[3], "at": 7.5}])
        ticks = [c["t"] for c in sound.cues(p) if c["fx"] == "tick"]
        self.assertEqual([round(t, 2) for t in ticks], [0, 0.6, 1.2, 1.8, 2.4])
        shot = self.frames("video", p)
        self.assertGreater(np.abs(shot[60].astype(int) - shot[200]).mean(), 5)         # the last bar is still to come at 2 s
        self.assertLess(np.abs(shot[105].astype(int) - shot[200]).mean(), 1)            # all are up by 3.5 s, and only the slow drift is left

    def test_every_object_draws_in_both_tones(self) -> None:
        ids = list(P.catalogue()["assets"])
        gold = self.frames("assets", {"kit": "dgtl"}, assets=ids, tone="gold", scale=0.08)
        self.assertEqual(len(gold), len(ids))
        for name, f in zip(ids, gold):
            b, g, r = (f[..., i].astype(int) for i in range(3))
            self.assertGreater(int(((r - b) > 60).sum()), 12, f"{name} shows no gold")

    def test_a_fault_in_the_page_is_reported_not_waited_for(self) -> None:
        t = time.monotonic()
        with self.assertRaises(RuntimeError):
            self.frames("board", {**make(), "kit": "missing"})
        self.assertLess(time.monotonic() - t, 60)


ORIGINAL = render.video

BACKWARDS = """#!{python}
import sys, threading, time, urllib.request
base = sys.argv[-1].split("motion/render.html")[0]
post = lambda path, body=b"": urllib.request.urlopen(urllib.request.Request(base + path, data=body, method="POST")).read()
late = []
for a in (0, 2, 4):                      # each pair arrives the wrong way round
    first = threading.Thread(target=post, args=(f"frame?n={{a + 1}}&w=1&h=1", bytes([a + 1] * 4)))
    first.start(); time.sleep(0.15)
    post(f"frame?n={{a}}&w=1&h=1", bytes([a] * 4)); first.join()
post("done")
time.sleep(5)
"""


class Order(unittest.TestCase):
    def test_frames_that_arrive_the_wrong_way_round_are_put_right(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            browser = Path(d) / "browser"
            browser.write_text(BACKWARDS.format(python=sys.executable))
            browser.chmod(0o755)
            got: list[int] = []
            with mock.patch.object(render, "find_browser", return_value=str(browser)):
                n = render.draw({"mode": "video"}, lambda q, w, h, data: got.append(data[0]))
        self.assertEqual((n, got), (6, [0, 1, 2, 3, 4, 5]))


REMARKS = """#!{python}
import json, sys, time, urllib.request
base = sys.argv[-1].split("motion/render.html")[0]
post = lambda path, body=b"": urllib.request.urlopen(urllib.request.Request(base + path, data=body, method="POST")).read()
post("notes", json.dumps([{{"scene": 6, "text": "Something stands close to the lens."}}, {{"scene": 9, "text": "There is no clear floor here."}}]).encode())
post("frame?n=0&w=1&h=1", bytes(4))
post("done")
time.sleep(5)
"""


class Remarks(unittest.TestCase):
    def test_a_remark_about_a_shot_comes_back_and_never_stops_the_video(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            browser = Path(d) / "browser"
            browser.write_text(REMARKS.format(python=sys.executable))
            browser.chmod(0o755)
            with mock.patch.object(render, "find_browser", return_value=str(browser)):
                notes: list = []
                self.assertEqual(render.draw({"mode": "video"}, lambda *a: None, notes), 1)
                self.assertEqual(notes, [{"scene": 6, "text": "Something stands close to the lens."}, {"scene": 9, "text": "There is no clear floor here."}])
                self.assertEqual(render.draw({"mode": "video"}, lambda *a: None), 1)      # and when nobody asked for them


if __name__ == "__main__":
    unittest.main()
