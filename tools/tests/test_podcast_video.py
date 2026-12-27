"""The timing of the podcast video. python3 -m unittest discover -s tools/tests   (standard library only)"""
import importlib.util
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("podcast_video_render", ROOT / "tools" / "podcast_video" / "render.py")
render = importlib.util.module_from_spec(spec)
spec.loader.exec_module(render)
BOARDS = sorted((ROOT / "tools" / "podcast_video" / "boards").glob("*.js"))


class Timing(unittest.TestCase):
    def test_a_name_heard_wrong_keeps_its_place(self):
        line = {"text": "[amused] Grayski dropped the Lil.", "start": 10.0, "end": 12.0,
                "heard": [["graysky", 10.1], ["dropped", 10.8], ["the", 11.2], ["lil", 11.4]]}
        self.assertEqual([w for w, _ in render.script_times(line)], ["grayski", "dropped", "the", "lil"])
        self.assertEqual([t for _, t in render.script_times(line)], [10.0, 10.8, 11.2, 11.4])

    def test_a_missed_word_sits_between_its_neighbours(self):
        line = {"text": "one stop two", "start": 0.0, "end": 3.0, "heard": [["one", 0.0], ["two", 2.0]]}
        self.assertEqual(render.script_times(line), [["one", 0.0], ["stop", 1.0], ["two", 2.0]])

    def test_a_line_nobody_heard_is_spread_over_its_time(self):
        self.assertEqual(render.script_times({"text": "a b", "start": 4.0, "end": 6.0, "heard": []}), [["a", 4.0], ["b", 5.0]])


class Boards(unittest.TestCase):
    def test_every_cue_is_a_word_of_the_line_it_names(self):
        for board in BOARDS:
            ep = json.loads((ROOT / "journal" / "podcast" / board.stem / "episode.json").read_text(encoding="utf-8"))
            cues = re.findall(r'"(\d+)\.(\d+)(?:~([^"+]+?))?(?:>)?(?:[+-][\d.]+)?"', board.read_text(encoding="utf-8"))
            self.assertTrue(cues)
            for c, l, word in cues:
                with self.subTest(board=board.stem, cue=f"{c}.{l}~{word}"):
                    text = ep["chapters"][int(c) - 1]["lines"][int(l) - 1]["text"]
                    said = [w for w, _ in render.script_times({"text": text, "start": 0, "end": 1, "heard": []})]
                    if word:
                        self.assertTrue(any(w.startswith(k) for k in word.lower().split("|") for w in said), text)

    def test_its_pictures_exist(self):
        for board in BOARDS:
            text = board.read_text(encoding="utf-8")
            slugs = dict(re.findall(r'\b([A-Z]) = "([a-z0-9-]+)"', text))
            for key, name in re.findall(r'\bA\(([A-Z]), "([^"]+)"\)', text):
                self.assertTrue((ROOT / "journal" / "articles" / slugs[key] / "media" / name).is_file(), f"{slugs[key]}/{name}")


if __name__ == "__main__":
    unittest.main()
