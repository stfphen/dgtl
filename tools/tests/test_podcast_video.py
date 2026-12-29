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


class Footage(unittest.TestCase):
    def test_finished_videos_are_not_footage(self):
        """ClipVault keeps every app's exports in one folder. A search for footage passes them over, open or closed."""
        import sqlite3
        import sys
        import tempfile
        from unittest import mock
        sys.path.insert(0, str(ROOT / "tools"))
        import clipvault
        rows = [("a", "/Users/me/Movies/ClipVault/Podcast/film.mp4"), ("b", "/Volumes/Drive/skyline film.mp4")]
        items = [{"id": i, "file_path": p, "width": 1920} for i, p in rows]
        with mock.patch.object(clipvault, "_api", return_value={"items": items}):
            self.assertEqual([x["id"] for x in clipvault.find("film")], ["b"])
        with tempfile.TemporaryDirectory() as d, mock.patch.object(clipvault, "INDEX", Path(d) / "index.sqlite"), mock.patch.object(clipvault, "_api", side_effect=OSError):
            db = sqlite3.connect(clipvault.INDEX)
            db.executescript("CREATE TABLE assets (id, file_path, file_name, ai_summary, media_type); CREATE TABLE asset_metadata (asset_id, duration_seconds, width, height);"
                             "CREATE TABLE asset_tags (asset_id, tag_id); CREATE TABLE tags (id, name);")
            for i, p in rows:
                db.execute("INSERT INTO assets VALUES (?,?,?,'','video')", (i, p, Path(p).name))
                db.execute("INSERT INTO asset_metadata VALUES (?,1,1920,1080)", (i,))
            db.commit()
            db.close()
            self.assertEqual([x["id"] for x in clipvault.find("film")], ["b"])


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
