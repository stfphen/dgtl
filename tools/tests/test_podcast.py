"""python3 -m unittest discover -s tools/tests   (standard library only; no voices, ffmpeg or network)"""
import copy
import json
import os
import shutil
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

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


class Speech(unittest.TestCase):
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
