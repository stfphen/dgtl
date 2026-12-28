"""python3 -m unittest discover -s tools/tests   (standard library only; no voices, ffmpeg or network)"""
import argparse
import contextlib
import copy
import io
import json
import os
import shutil
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import journal_podcast as jp  # noqa: E402
import podcast as cli  # noqa: E402

ARTICLE = "engagement-rate-how-to-calculate-and-what-is-normal"
SHOW = json.loads((cli.PODCAST / "show.json").read_text())
FILLER = ("Ask the creator to walk you through it on a call, then write down what they said and compare it with "
          "what you can see for yourself before you agree to anything at all. ")


def episode():
    chapters = [{"title": "Is the number real?", "lines": [
        {"who": "host", "text": "Someone sent you a number and you have to decide tonight.", "from": []},
        {"who": "reporter", "text": "This is DGTL's podcast, and you are hearing AI voices.", "from": []},
        {"who": "host", "text": "IQFluence puts the middle at 3.1% for small Instagram accounts, measured in September 2026.", "from": [ARTICLE]}]}]
    chapters += [{"title": f"Question {i}?", "lines": [{"who": "reporter", "text": FILLER * 6, "from": []}]} for i in range(3)]
    return {"slug": "a-test", "status": "draft", "guid": "g-1", "title": "Is the number real?", "description": "How to check a number.",
            "summary": "Check it.", "angle": "Joins two things.", "takeaways": ["Ask."], "basedOn": [ARTICLE],
            "hosts": copy.deepcopy(SHOW["hosts"]), "chapters": chapters, "faq": [{"q": "Why?", "a": "Because."}]}


class Numbers(unittest.TestCase):
    def test_forms_of_one_figure_match(self):
        for a, b in (("3.10%", "3.1 percent"), ("10,000", "ten thousand"), ("$1.5 million", "$1,500,000"), ("25K", "25,000"), ("ninety percent", "90%")):
            self.assertEqual(jp.numbers(a), jp.numbers(b), (a, b))

    def test_units_are_kept_apart(self):
        self.assertNotEqual(jp.numbers("5%"), jp.numbers("$5"))
        self.assertNotEqual(jp.numbers("5%"), jp.numbers("5"))

    def test_small_counting_words_are_not_claims(self):
        self.assertEqual(jp.numbers("there are two ways and one catch"), set())


class Script(unittest.TestCase):
    def setUp(self):
        self.articles, self.ep = cli.articles(), episode()

    def faults(self):
        return " | ".join(jp.problems(self.ep, "a-test", self.articles))

    def test_good_script_passes(self):
        self.assertEqual(self.faults(), "")

    def test_unsupported_figure(self):
        self.ep["chapters"][0]["lines"][2]["text"] = "The middle is 3.9% there."
        self.assertIn("3.9% is not in the article", self.faults())

    def test_figure_without_a_citation(self):
        self.ep["chapters"][0]["lines"][2]["from"] = []
        self.assertIn("no `from`", self.faults())

    def test_wrong_month(self):
        self.ep["chapters"][0]["lines"][2]["text"] = "It was measured in August 2026."
        self.assertIn("August is not in", self.faults())

    def test_unsupported_figure_on_the_page(self):
        self.ep["takeaways"] = ["Expect 61% every time."]
        self.assertIn("takeaways: 61%", self.faults())

    def test_missing_spoken_disclosure(self):
        self.ep["chapters"][0]["lines"][1]["text"] = "This is DGTL's podcast."
        self.assertIn("voices are AI", self.faults())

    def test_read_aloud_article_is_refused(self):
        body = [b["text"] for b in self.articles[ARTICLE]["body"] if b["type"] == "p"]
        self.ep["chapters"][1]["lines"] = [{"who": "host", "text": jp.re.sub(r"\[([^\]]+)\]\([^)]*\)|\*", r"\1", t), "from": [ARTICLE]} for t in body]
        self.assertIn("word for word", self.faults())

    def line(self, **fields):
        self.ep["chapters"][0]["lines"][0].update(fields)
        return self.faults()

    def test_say_keeps_the_words(self):
        self.assertEqual(self.line(say="[quietly amused] Someone sent you a number... and you have to decide, tonight."), "")
        self.assertIn("same words", self.line(say="[amused] Someone sent you a big number and you have to decide tonight."))

    def test_cues_and_overlaps(self):
        self.assertEqual(self.line(cue={"bed": "origin", "sound": "gym"}), "")
        self.assertIn("cue may only hold", self.line(cue={"song": "a hit"}))
        self.assertIn("over cannot open a chapter", self.line(cue={}, over=0.3))
        self.assertIn("over is seconds", self.line(over=9))

    def test_a_sound_that_does_not_exist(self):
        self.ep["chapters"][0]["lines"][0]["cue"] = {"bed": "a famous song"}
        self.assertIn("no bed called", " ".join(cli.faults_in(self.ep, "a-test", self.articles)))

    def test_unpublished_article(self):
        self.ep["basedOn"].append("no-such-article")
        self.assertIn("not a published article", self.faults())


class Disclaimer(unittest.TestCase):
    """A show can owe its listeners a legal line (show.json `disclaimer`). A script without it goes no further."""

    LINE = "Not financial advice. Trading involves risk of loss."

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.addCleanup(cli.use_show)
        self.root = self.tmp / "shows" / "a-brand"
        shutil.copytree(cli.JOURNAL / "articles" / ARTICLE, self.root / "articles" / ARTICLE)
        (self.root / "podcast").mkdir()
        self.owes(self.LINE)
        for where, name, value in ((cli.shows, "HOME", self.tmp / "shows"), (cli, "STUDIO", self.tmp / "studio"), (cli, "WORK", self.tmp / "work")):
            if name == "WORK":
                cli.use_show("a-brand")          # it sets WORK, so the scratch one goes on top
            patch = mock.patch.object(where, name, value)
            patch.start()
            self.addCleanup(patch.stop)
        self.ep = episode()

    def owes(self, disclaimer):
        (self.root / "podcast" / "show.json").write_text(json.dumps({**SHOW, "publisher": "A Brand", "site": "", "disclaimer": disclaimer}))

    def says(self, text, cites=()):
        """The faults when the last line of the script is this."""
        ep = copy.deepcopy(self.ep)
        ep["chapters"][-1]["lines"].append({"who": "host", "text": text, "from": list(cites)})
        return cli.faults_in(ep, "a-test", cli.articles())

    def missing(self, disclaimer=LINE):
        return f'no line says this show\'s disclaimer, word for word: "{disclaimer}"'

    def test_a_script_without_it_is_faulted(self):
        self.assertEqual(cli.faults_in(self.ep, "a-test", cli.articles()), [self.missing()])
        for near in ("This is not financial advice, and trading involves risk of loss.", "Not financial advice.", self.LINE.lower()):
            self.assertEqual(self.says(near), [self.missing()], near)

    def test_a_script_that_says_it_passes(self):
        self.assertEqual(self.says(self.LINE), [])
        self.assertEqual(self.says(f"One more thing before we go. {self.LINE} Thanks for listening."), [])

    def test_line_breaks_and_double_spaces_do_not_count(self):
        self.assertEqual(self.says("Not financial  advice.\nTrading involves risk of loss."), [])
        self.owes("  Not financial advice.\n Trading involves risk of loss. ")
        self.assertEqual(self.says(self.LINE), [])

    def test_its_own_figure_needs_no_article(self):
        for legal in ("18+ only.", "Rates are as of December 2025.", "You must be 18"):
            self.owes(legal)
            self.assertEqual(self.says(legal), [], legal)
            self.assertEqual(self.says(f"The middle is 3.1% there. {legal}", [ARTICLE]), [], legal)
            self.assertEqual(cli.faults_in(self.ep, "a-test", cli.articles()), [self.missing(legal)])

    def test_no_other_figure_is_let_off(self):
        self.owes("You must be 18")
        self.assertIn("no `from`", " ".join(self.says("You must be 18, and 61% lose money.")))
        self.assertIn("no `from`", " ".join(self.says("You must be 18. It takes 18 days.")))            # the same figure, as a claim
        self.assertIn("no `from`", " ".join(self.says("You must be 18 million strong.")))
        self.assertIn("61% is not in the article", " ".join(self.says("You must be 18, and 61% lose money.", [ARTICLE])))
        self.assertIn("18 is not in the article", " ".join(self.says("You must be 18. It takes 18 days.", [ARTICLE])))
        self.ep["chapters"][1]["lines"].append({"who": "host", "text": "It takes 18 days.", "from": []})
        self.assertEqual(self.says("You must be 18"), ["chapter 2 line 2: has a figure or date but no `from`: 'It takes 18 days.'"])

    def test_part_of_a_bigger_figure_is_not_it(self):
        self.owes("5% fee")
        for near in ("There is a 15% fee", "There is a 1.5% fee", "There is a 5% feeling"):
            self.assertIn(self.missing("5% fee"), self.says(near), near)

    def test_the_journal_has_none_and_is_checked_as_before(self):
        cli.use_show()
        self.assertNotIn("disclaimer", SHOW)
        self.assertEqual(cli.faults_in(self.ep, "a-test", cli.articles()), [])
        published = [ep for ep in cli.every_episode() if ep["status"] == "published"]
        self.assertGreaterEqual(len(published), 7)
        contract = ["chapter 1 line 1: has a figure or date but no `from`: '18+ only.'"]      # whatever it finds is what comes back
        with mock.patch.object(jp, "problems", return_value=contract):
            for ep in published:
                self.assertEqual(cli.faults_in(ep, ep["slug"], {}), contract, ep["slug"])

    # ---- the commands

    def run_(self, what, **more):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            getattr(cli, what)(argparse.Namespace(slug="a-test", **more))
        return out.getvalue()

    def test_nothing_is_voiced_mixed_or_published_without_it(self):
        # Audited and mixed already, as an episode made before this check could be: the missing line is all that is left to stop it.
        self.ep["audit"] = {"on": "2026-12-27", "hash": jp.review_hash(self.ep), "open": []}
        cli.save(self.ep)
        media = self.tmp / "work" / "a-test" / "media"
        media.mkdir(parents=True)
        for name in ("a-test.mp3", "transcript.vtt", "chapters.json"):
            (media / name).write_bytes(b"x")
        (media.parent / "audio.json").write_text(json.dumps({"file": "media/a-test.mp3", "scriptHash": jp.script_hash(self.ep), "seconds": 9, "sha256": "0" * 64, "chapters": []}))
        was = cli.manifest("a-test").read_bytes()
        for what, more in (("check", {}), ("voice", {}), ("takes", {}), ("collect", {"files": []}), ("mix", {}), ("publish", {"reviewed_by": "A person"})):
            with self.assertRaises(SystemExit, msg=what) as stopped:
                self.run_(what, **more)
            self.assertIn(self.missing(), str(stopped.exception), what)
        self.assertEqual(cli.manifest("a-test").read_bytes(), was)
        self.assertFalse((self.root / "podcast" / "a-test" / "media").exists())
        got = json.loads(self.run_("state"))
        self.assertEqual((got["next"], got["faults"]), ("script", [self.missing()]))

    def test_a_draft_is_sent_back_for_it(self):
        without = {k: self.ep[k] for k in cli.WRITTEN if k in self.ep}
        with_it = copy.deepcopy(without)
        with_it["chapters"][-1]["lines"].append({"who": "host", "text": self.LINE, "from": []})
        asked = {"sources": [ARTICLE], "format": "story", "angle": "", "force": True}
        with mock.patch.object(cli, "ask", side_effect=[without, without, without]) as ask, self.assertRaises(SystemExit) as stopped:
            self.run_("draft", **asked)
        self.assertEqual(ask.call_count, 3)
        self.assertIn(self.missing(), str(stopped.exception))
        self.assertIn(self.missing(), ask.call_args.args[0])
        with mock.patch.object(cli, "ask", side_effect=[without, with_it]):
            self.assertIn("fixing 1 fault(s)", self.run_("draft", **asked))
        self.assertIn("check passed", self.run_("check"))


class Publishing(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.list = list(cli.articles().values())
        self.folder = self.tmp / "podcast" / "a-test"
        (self.folder / "media").mkdir(parents=True)
        (self.tmp / "podcast" / "cover.jpg").write_bytes(b"x")
        mp3 = self.folder / "media" / "a-test.mp3"
        mp3.write_bytes(b"sound")
        for name in ("transcript.vtt", "chapters.json"):
            (self.folder / "media" / name).write_text("x")
        self.ep = episode()
        h = jp.script_hash(self.ep)
        self.ep.update(status="published", number=1, datePublished="2026-12-26T09:00:00-05:00",
                       reviewed={"by": "A person", "on": "2026-12-26T09:00:00-05:00", "hash": jp.review_hash(self.ep)},
                       audio={"file": "media/a-test.mp3", "bytes": 5, "seconds": 192.4, "sha256": jp.file_sha(mp3), "scriptHash": h, "chapters": [0, 20, 60, 100]})

    def load(self):
        (self.folder / "episode.json").write_text(json.dumps(self.ep))
        return jp.load_episodes(str(self.tmp), self.list)

    def render(self, **show):
        k = cli.journal.kit()
        eps = [jp.prepare(ep, self.list, k, str(self.tmp)) for ep in self.load()[0]]
        return jp.render(str(self.tmp), eps, {**SHOW, **show}, k)

    def test_draft_generates_nothing(self):
        self.ep["status"] = "draft"
        self.assertEqual(self.render(), ({}, []))

    def test_script_edited_after_voicing(self):
        self.ep["chapters"][1]["lines"][0]["text"] += "One more thing."
        with self.assertRaisesRegex(jp.EpisodeError, "changed after it was voiced"):
            self.load()

    def test_article_changed_later_is_a_note_not_a_failed_build(self):
        changed = [json.loads(json.dumps(a, default=str)) if a["slug"] == ARTICLE else a for a in self.list]
        for a, original in zip(changed, self.list):
            a["_modified"] = original["_modified"]
            if a["slug"] == ARTICLE:
                for part in ("body", "faq"):
                    a[part] = json.loads(json.dumps(a[part]).replace("3.1", "4.4"))
        self.list = changed
        published = self.load()[0]
        self.assertEqual(len(published), 1)
        notes = jp.reminders(published, changed, cli.datetime(2026, 12, 27).date())
        self.assertTrue(any("no longer matches" in n for n in notes), notes)

    def test_correcting_an_episode_updates_its_card(self):
        cards = self.tmp / "cards.json"
        cards.write_text('{"cards": []}')
        real, cli.CARDS = cli.CARDS, cards
        self.addCleanup(setattr, cli, "CARDS", real)
        cli.add_cards(self.ep)
        cli.add_cards({**self.ep, "title": "Can you trust it?"})
        self.assertEqual([c["title"] for c in json.loads(cards.read_text())["cards"]], [["The *Podcast*"], ["Can you trust it?"]])

    def test_swapped_audio(self):
        (self.folder / "media" / "a-test.mp3").write_bytes(b"other")
        with self.assertRaisesRegex(jp.EpisodeError, "not the one the manifest describes"):
            self.load()

    def test_needs_a_reviewer(self):
        del self.ep["reviewed"]
        with self.assertRaisesRegex(jp.EpisodeError, "no person has reviewed"):
            self.load()

    def test_page_text_edited_after_review(self):
        self.ep["summary"] = "It is always real."
        with self.assertRaisesRegex(jp.EpisodeError, "no person has reviewed"):
            self.load()

    def test_feed_and_page(self):
        out, pages = self.render()
        self.assertEqual(len(pages), 2)
        root = ET.fromstring(out["podcast/feed.xml"].encode())
        it = "{http://www.itunes.com/dtds/podcast-1.0.dtd}"
        channel, item = root.find("channel"), root.find("channel/item")
        self.assertEqual(item.find("enclosure").attrib, {"url": "https://dgtlinfluence.com/podcast/a-test/media/a-test.mp3", "length": "5", "type": "audio/mpeg"})
        self.assertEqual(item.find("guid").text, "g-1")
        self.assertEqual(item.find(it + "duration").text, "192")
        for email in ("owner@example.com", ""):
            named = ET.fromstring(self.render(ownerEmail=email)[0]["podcast/feed.xml"].encode()).find("channel")
            self.assertEqual(named.findtext(f"{it}owner/{it}email", ""), email)
            self.assertEqual(named.find(it + "owner") is None, not email)
        page = out["podcast/a-test/index.html"]
        for text in (channel.find("description").text, item.find("description").text, page):
            self.assertIn("AI-generated voices", text)
        for line in jp.lines_of(self.ep):
            self.assertIn(jp.e(line["text"]), page)
        self.assertTrue(page.startswith("<!DOCTYPE html>\n<!-- GENERATED"))
        blob = page.split('<script type="application/ld+json">')[1].split("</script>")[0]
        self.assertIn("PodcastEpisode", {n["@type"] for n in json.loads(blob)["@graph"]})

    def test_a_film_is_shown_when_there_is_one(self):
        self.assertNotIn("<video", self.render()[0]["podcast/a-test/index.html"])
        (self.folder / "media" / "poster.jpg").write_bytes(b"x")
        self.ep["video"] = {"file": "a-test-v1.mp4", "bytes": 9, "seconds": 192.4, "poster": "media/poster.jpg", "uploaded": "2026-12-27T09:00:00-05:00"}
        page = self.render()[0]["podcast/a-test/index.html"]
        self.assertIn('src="https://dgtlinfluence.com/video/a-test-v1.mp4"', page)
        blob = json.loads(page.split('<script type="application/ld+json">')[1].split("</script>")[0])
        film = next(n for n in blob["@graph"] if n["@type"] == "PodcastEpisode")["video"]
        self.assertEqual((film["duration"], film["thumbnailUrl"]), ("PT3M12S", "https://dgtlinfluence.com/podcast/a-test/media/poster.jpg"))
        for field, value, fault in (("file", "../a.mp4", "video.file"), ("seconds", 60, "not as long"), ("poster", "media/no.jpg", "poster is missing")):
            real, self.ep["video"][field] = self.ep["video"][field], value
            with self.assertRaisesRegex(jp.EpisodeError, fault):
                self.load()
            self.ep["video"][field] = real


class Hashes(unittest.TestCase):
    def test_new_fields_leave_old_episodes_alone(self):
        ep = json.loads((cli.PODCAST / "does-engagement-rate-mean-anything" / "episode.json").read_text())
        self.assertEqual(jp.script_hash(ep), ep["audio"]["scriptHash"])
        self.assertEqual(jp.review_hash(ep), ep["reviewed"]["hash"])

    def test_how_a_line_is_played_is_part_of_the_script(self):
        ep = episode()
        seen = {jp.script_hash(ep)}
        for field, value in (("say", "[amused] x"), ("over", 0.3), ("cue", {"bed": "origin"})):
            ep["chapters"][0]["lines"][1][field] = value
            seen.add(jp.script_hash(ep))
        ep["hosts"]["host"]["performer"]["voice_id"] = "another"
        seen.add(jp.script_hash(ep))
        self.assertEqual(len(seen), 5)


class Takes(unittest.TestCase):
    def test_every_line_is_sent_once_in_order(self):
        ep = episode()
        ep["chapters"][1]["lines"] = [{"who": w, "text": FILLER * 3, "from": []} for w in ("host", "reporter") * 5]
        takes = cli.take_list(ep, SHOW)
        sent = [d["text"] for t in takes for d in t["params"]["dialogue"]]
        self.assertEqual(sent, [cli.performance(l, SHOW["sayAs"]) for l in jp.lines_of(ep)])
        self.assertLess(max(sum(len(d["text"]) for d in t["params"]["dialogue"]) for t in takes), cli.TAKE * 1.4)

    def test_lines_are_found_in_what_was_heard(self):
        part = [(0, 0, {}, "[amused] It cost $25,000 in 2009."), (0, 1, {}, "Wait, no... eleven?"), (0, 2, {}, "Eleven.")]
        words = [[w, i, i + 0.5] for i, w in enumerate("It cost $25,000 in 2009. Wait, no, 11? 11.".split())]
        spans, odd, lost, _ = cli.line_up(part, words)
        self.assertEqual((spans, odd, lost), ([(0, 4.5), (5, 7.5), (8, 8.5)], [], None))
        _, odd, lost, _ = cli.line_up(part, words[:5])
        self.assertEqual(lost, "Wait, no... eleven?")
        said = [(0, 0, None, "The label owns the record."), (0, 0, None, "And the band never saw the paper.")]
        _, _, lost, _ = cli.line_up(said, [(w, i, i + 0.5) for i, w in enumerate("The label owns the record. the".split())])
        self.assertEqual(lost, "And the band never saw the paper.", "one common word must not hide a lost line")
        # The same letters cut up another way are the same words; a different number is not.
        said = [(1, 1, {}, "D M T V's site shows $11,096.")]
        spans, odd, lost, _ = cli.line_up(said, [("DMTV's", 0, 1), ("site", 1, 2), ("shows", 2, 3), ("$11", 3, 4), (",096.", 4, 5)])
        self.assertEqual((spans, odd, lost), ([(0, 5)], [], None))
        _, odd, _, _ = cli.line_up(said, [("DMTV's", 0, 1), ("site", 1, 2), ("shows", 2, 3), ("$11", 3, 4), (",069.", 4, 5)])
        self.assertTrue(odd)


class Desk(unittest.TestCase):
    """What the Podcast page in Slate and DGTL Studio reads and changes."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        for name, value in (("PODCAST", self.tmp / "podcast"), ("WORK", self.tmp / "work"), ("STUDIO", self.tmp / "studio")):
            patch = mock.patch.object(cli, name, value)
            patch.start()
            self.addCleanup(patch.stop)
        cli.save(episode())

    def run_(self, what, *rest, said=None):
        args = argparse.Namespace(slug="a-test", key=rest[0] if rest else None)
        out = io.StringIO()
        with contextlib.redirect_stdout(out), mock.patch.object(sys, "stdin", io.StringIO(json.dumps(said))):
            getattr(cli, what)(args)
        return json.loads(out.getvalue())

    def refused(self, what, *rest, **kw):
        with self.assertRaises(SystemExit) as stopped:
            self.run_(what, *rest, **kw)
        return str(stopped.exception)

    def takes_made(self, said=lambda t: t):
        """Pretend every take was made and heard, word for word unless `said` changes it."""
        (self.tmp / "studio" / "takes").mkdir(parents=True, exist_ok=True)
        for t in cli.take_list(cli.load("a-test"), SHOW):
            words = [[w, n * 0.3, n * 0.3 + 0.2] for n, w in enumerate(said(" ".join(row[3] for row in t["lines"])).split())]
            cli.take_file(t["key"]).write_bytes(b"sound")
            cli.take_file(t["key"]).with_suffix(".json").write_text(json.dumps(words))

    def audited(self, **more):
        ep = cli.load("a-test")
        cli.save({**ep, "audit": {"on": "2026-12-27", "hash": jp.review_hash(ep), "open": [], **more}})

    def test_the_next_step_follows_the_work(self):
        self.assertEqual(self.run_("state")["next"], "audit")
        self.audited()
        got = self.run_("state")
        self.assertEqual((got["next"], got["takes"]["missing"]), ("voices", got["takes"]["all"]))
        self.assertIn("collect a-test", got["takes"]["ask"])
        self.takes_made()
        self.assertEqual(self.run_("state")["next"], "mix")

    def test_a_take_that_changed_the_words_is_named_and_can_be_put_aside(self):
        self.audited()
        self.takes_made(lambda t: " ".join(t.split()[: len(t.split()) // 3]))
        got = self.run_("state")
        self.assertEqual((got["next"], got["takes"]["bad"]), ("voices", got["takes"]["all"]))
        key = got["takes"]["list"][0]["key"]
        self.assertEqual(self.run_("redo", key)["takes"]["missing"], 1)
        self.assertEqual(len(list((self.tmp / "studio" / "takes" / "aside").glob("*.mp3"))), 1)
        self.assertIn("not a take", self.refused("redo", "0" * 12))

    def test_faults_are_told_in_the_pages_words(self):
        was = self.run_("state")
        lines = was["script"]["chapters"][0]["lines"]
        lines[0].update(text="It cost 47 dollars.", say="It cost plenty.")
        lines[0].pop("from", None)
        got = self.run_("edit", said={"rev": was["rev"], "script": was["script"]})
        said = " ".join(got["faults"])
        self.assertEqual(got["next"], "script")
        self.assertIn("chapter 1 line 1: has a figure or a date, so tick the article it came from", got["faults"])
        self.assertIn("chapter 1 line 1: the delivery has to say the same words", said)
        self.assertNotRegex(said, r"`from`|basedOn|say must")

    def test_an_edit_is_saved_and_needs_a_new_audit(self):
        self.audited()
        was = self.run_("state")
        was["script"]["chapters"][0]["lines"][0].update(text="Someone sent you a number, and you decide tonight.", colour="red")
        got = self.run_("edit", said={"rev": was["rev"], "script": {"chapters": was["script"]["chapters"], "status": "published", "guid": "x"}})
        self.assertEqual((got["next"], got["status"]), ("audit", "draft"))
        ep = cli.load("a-test")
        self.assertEqual(ep["guid"], "g-1")
        self.assertEqual(ep["chapters"][0]["lines"][0], {"who": "host", "text": "Someone sent you a number, and you decide tonight.", "from": []})

    def test_an_edit_that_breaks_a_rule_is_kept_and_named(self):
        was = self.run_("state")
        was["script"]["chapters"][0]["lines"][2]["text"] = "The middle is 3.9% there."
        got = self.run_("edit", said={"rev": was["rev"], "script": was["script"]})
        self.assertEqual(got["next"], "script")
        self.assertIn("3.9%", " ".join(got["faults"]))

    def test_an_edit_to_an_older_version_is_refused(self):
        self.assertIn("somewhere else", self.refused("edit", said={"rev": "0" * 16, "script": {"title": "New"}}))
        for bad in ({}, {"script": {"chapters": "none"}}, {"script": {"chapters": [1]}}, []):
            self.assertIn("not an edit", self.refused("edit", said=bad))

    def test_a_published_episode_is_not_edited_or_removed(self):
        cli.save({**episode(), "status": "published"})
        self.assertIn("published", self.refused("edit", said={}))
        self.assertIn("published", self.refused("remove"))

    def test_a_removed_draft_is_kept(self):
        with contextlib.redirect_stdout(io.StringIO()), mock.patch.object(cli, "ROOT", self.tmp):
            cli.remove(argparse.Namespace(slug="a-test"))
        self.assertFalse(cli.manifest("a-test").exists())
        self.assertEqual(len(list((self.tmp / "work" / ".removed").glob("a-test-*/episode.json"))), 1)

    def test_the_desk_is_set_only_with_a_python_that_can_publish(self):
        with mock.patch.object(cli.importlib.util, "find_spec", lambda name: None if name == "PIL" else object()):
            self.assertIn("no Pillow, which publishing needs", self.refused("desk"))
        self.assertFalse((self.tmp / "studio" / "desk.json").exists())
        with mock.patch.object(cli.importlib.util, "find_spec", lambda name: object()), contextlib.redirect_stdout(io.StringIO()):
            cli.desk(None)
        self.assertEqual(json.loads((self.tmp / "studio" / "desk.json").read_text()), {"repo": str(cli.ROOT), "python": sys.executable})

    def test_the_desk_lists_what_there_is_to_work_from(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            cli.state(argparse.Namespace(slug=None))
        got = json.loads(out.getvalue())
        self.assertEqual([e["slug"] for e in got["episodes"]], ["a-test"])
        self.assertEqual(next(a for a in got["articles"] if a["slug"] == ARTICLE)["usedIn"], ["a-test"])
        self.assertEqual(set(got["sounds"]), {"break", "bed", "sound"})


class Speech(unittest.TestCase):
    def test_the_loudness_is_tried_until_it_settles_and_never_let_off(self):
        def master(*heard):
            tries = iter([{"input_i": i, "input_tp": tp} for i, tp in [("-22", "-6"), *heard]])
            with mock.patch.object(cli, "run"), mock.patch.object(cli, "measure", lambda _: next(tries)):
                return cli.master(mock.Mock(), Path("a.mp3"), episode(), SHOW, 1)
        rising = [("-17.4", "-1.3"), ("-16.5", "-0.9"), ("-16.5", "-0.4"), ("-16.8", "-1.2")]      # what a real plain read did
        self.assertEqual(master(*rising, ("-16.7", "-1.9"))["input_i"], "-16.7")
        with self.assertRaises(SystemExit):
            master(*rising, *rising)

    def test_read_forms(self):
        for text, want in (("DGTL says 3.1% in 2026.", "digital says 3 point 1 percent in twenty 26."),
                           ("It cost $1,500.", "It cost 1500 dollars."), ("about $2 million", "about 2 million dollars"),
                           ("AI voices and ROI", "AI voices and R O I"), ("dgtlinfluence.com.", "digital influence dot com.")):
            self.assertEqual(cli.spoken(text, SHOW["sayAs"]), want)

    def test_pieces_lose_no_words(self):
        text = "One is here. Two is \"there.\" Is it 3.1%? Yes. " * 12
        self.assertEqual(" ".join(cli.pieces(text)).split(), text.split())


if __name__ == "__main__":
    unittest.main()
