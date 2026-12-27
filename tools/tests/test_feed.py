"""The articles' RSS feed. python3 -m unittest discover -s tools/tests   (standard library only)"""
import importlib.util
import os
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("build_journal", ROOT / "tools" / "build-journal.py")
bj = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bj)
MEDIA = "{http://search.yahoo.com/mrss/}"
CONTENT = "{http://purl.org/rss/1.0/modules/content/}encoded"


class Feed(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.articles = bj.load_articles()[0]
        cls.channel = ET.fromstring(bj.render_feed(cls.articles).encode()).find("channel")
        cls.items = cls.channel.findall("item")

    def on_disk(self, url):
        self.assertTrue(url.startswith(f"{bj.BASE_URL}/articles/"), url)
        return os.path.join(bj.JOURNAL, url[len(bj.BASE_URL) + 1:])

    def test_the_newest_articles_in_order(self):
        self.assertEqual([i.findtext("link") for i in self.items], [a["_url"] for a in self.articles[:bj.FEED_ITEMS]])

    def test_every_picture_exists_at_the_size_it_claims(self):
        for item in self.items:
            pictures = item.findall(f"{MEDIA}content")
            for el, size in [(el, "fileSize") for el in pictures] + [(el, "length") for el in item.findall("enclosure")]:
                self.assertEqual(int(el.get(size)), os.path.getsize(self.on_disk(el.get("url"))), el.get("url"))
            if pictures:
                self.assertEqual(item.find("enclosure").get("url"), pictures[0].get("url"))
                self.assertEqual([p.get("isDefault") for p in pictures], ["true"] + [None] * (len(pictures) - 1))
            self.assertFalse([p.get("url") for p in pictures if p.get("url").endswith(bj.SHARE_CARD)])

    def test_a_credit_goes_out_with_its_picture(self):
        by_link = {i.findtext("link"): i for i in self.items}
        checked = 0
        for a in self.articles[:bj.FEED_ITEMS]:
            for src, alt, credit in bj.feed_images(a):
                el = next(p for p in by_link[a["_url"]].findall(f"{MEDIA}content") if p.get("url") == a["_url"] + src)
                self.assertEqual(el.findtext(f"{MEDIA}description"), alt)
                self.assertEqual(el.findtext(f"{MEDIA}credit"), bj.plain(credit) if credit else None)
                checked += bool(credit)
        self.assertGreater(checked, 0)

    def test_a_section_that_is_also_a_tag_is_listed_once(self):
        for item in self.items:
            topics = [c.text for c in item.findall("category")]
            self.assertEqual(len(topics), len(set(topics)), item.findtext("link"))

    def test_text_is_escaped(self):
        a = dict(self.articles[0], title="A & B <i>", dek="Ends ]]> early & <script>")
        item = ET.fromstring(bj.render_feed([a]).encode()).find("channel/item")
        self.assertEqual(item.findtext("title"), "A & B <i>")
        self.assertNotIn("<script>", item.findtext(CONTENT))

    def test_the_same_articles_give_the_same_feed(self):
        self.assertEqual(bj.render_feed(self.articles), bj.render_feed(self.articles))
        self.assertIn("articles/feed.xml", bj.build()[0])


if __name__ == "__main__":
    unittest.main()
