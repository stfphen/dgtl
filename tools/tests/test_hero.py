"""The home page's rotating hero. python3 -m unittest discover -s tools/tests   (standard library only)"""
import importlib.util
import os
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("build_journal", ROOT / "tools" / "build-journal.py")
bj = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bj)


class Hero(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.articles = bj.load_articles()[0]
        cls.hero = bj.hero_block(cls.articles)
        cls.block = bj.index_block(cls.articles)
        cls.slugs = re.findall(r'href="articles/([^/"]+)/index\.html"', cls.hero)

    def test_the_newest_articles_with_a_picture_in_order(self):
        want = [a["slug"] for a in self.articles if a.get("hero")][:bj.HERO_SLIDES]
        self.assertEqual(list(dict.fromkeys(self.slugs)), want)

    def test_latest_does_not_repeat_the_hero(self):
        latest = self.block[self.block.index('id="articles"'):]
        self.assertFalse(set(re.findall(r'href="articles/([^/"]+)/index\.html"', latest)) & set(self.slugs))

    def test_every_picture_exists(self):
        pictures = re.findall(r'<img[^>]+src="([^"]+)"', self.hero)
        self.assertEqual(len(pictures), len(set(self.slugs)))
        for src in pictures:
            self.assertTrue(os.path.isfile(os.path.join(bj.JOURNAL, src)), src)

    def test_one_dot_a_slide_and_one_current(self):
        self.assertEqual(len(re.findall(r'class="jhero-dot[" ]', self.hero)), len(set(self.slugs)))
        self.assertEqual(self.hero.count('aria-current="true"'), 1)

    def test_nothing_published_means_no_hero(self):
        self.assertEqual(bj.hero_block([]), "")


if __name__ == "__main__":
    unittest.main()
