"""End to end through the pipeline: import, draft, export. The files have to be exactly
as long as the music, cut where the plan says, and the timelines have to parse."""

from __future__ import annotations

import json
import subprocess
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np

import common
from dgtlize import paths, pipeline


def probe_stream(path: Path, kind: str) -> dict:
    out = subprocess.run([paths.ffprobe(), "-v", "error", "-select_streams", f"{kind}:0", "-count_packets",
                          "-show_entries", "stream=width,height,nb_read_packets,duration,codec_name",
                          "-of", "json", str(path)], capture_output=True, check=True).stdout
    return json.loads(out)["streams"][0]


def frame_diffs(path: Path) -> np.ndarray:
    """Mean absolute change between consecutive frames, on a small grey copy."""
    raw = subprocess.run([paths.ffmpeg(), "-v", "error", "-i", str(path), "-vf", "scale=54:96",
                          "-f", "rawvideo", "-pix_fmt", "gray", "-"], capture_output=True, check=True).stdout
    frames = np.frombuffer(raw, np.uint8).reshape(-1, 96, 54).astype(np.float32)
    return np.abs(np.diff(frames, axis=0)).mean(axis=(1, 2))


class Pipeline(unittest.TestCase):
    LENGTH = 10.0

    @classmethod
    def setUpClass(cls) -> None:
        cls.song = str(common.loop(124, seconds=24.0))
        pipeline.prep_audio(cls.song)
        cls.clips = []
        for path in common.clip_set(6):
            meta = pipeline.prep_clip(str(path))
            cls.clips.append({"id": meta["id"], "path": meta["path"], "start": meta["suggested_start"]})
        cls.out = common.ROOT / "draft"
        events: list[dict] = []
        cls.draft = pipeline.run_draft({"kind": "draft", "vibe": "hype", "audio": cls.song,
                                        "length": cls.LENGTH, "variations": 2, "overlay": True,
                                        "seed": 5, "clips": cls.clips, "out_dir": str(cls.out)},
                                       events.append)
        cls.events = events
        cls.export = pipeline.run_export({"kind": "export", "vibe": "hype", "audio": cls.song, "overlay": True,
                                          "clips": cls.clips, "draft_dir": str(cls.out), "variations": [1]},
                                         lambda e: None)

    def test_prep_makes_a_proxy_a_strip_and_a_window(self) -> None:
        for c in self.clips:
            d = pipeline.clip_dir(c["id"])
            self.assertTrue((d / "proxy.mp4").is_file())
            self.assertTrue((d / "strip.jpg").is_file())
            meta = pipeline.load_clip(c["id"])
            self.assertLessEqual(meta["suggested_start"] + 5.0, meta["proxy"]["duration"] + 1e-6)

    def test_progress_is_reported_by_stage(self) -> None:
        stages = [e["stage"] for e in self.events if e.get("event") == "stage"]
        for stage in ("analyze", "plan", "cut", "render"):
            self.assertIn(stage, stages)
        self.assertEqual(sum(1 for e in self.events if e.get("event") == "variation"), 2)

    def test_drafts_are_exactly_as_long_as_the_music(self) -> None:
        self.assertEqual(len(self.draft["variations"]), 2)
        for v in self.draft["variations"]:
            video = Path(v["video"])
            s = probe_stream(video, "v")
            self.assertEqual((s["width"], s["height"]), (pipeline.DRAFT_W, pipeline.DRAFT_H))
            self.assertEqual(int(s["nb_read_packets"]), int(self.LENGTH * 30))
            a = probe_stream(video, "a")
            self.assertAlmostEqual(float(a["duration"]), self.LENGTH, delta=0.05)
            self.assertTrue(Path(v["poster"]).is_file())

    def test_the_picture_changes_where_the_plan_cuts(self) -> None:
        """Every hard cut to a different shot is a jump in the picture on that very frame,
        and every planned cut is on the beat grid (checked in test_director)."""
        plan = json.loads((self.out / "plan-1.json").read_text())
        diff = frame_diffs(Path(self.draft["variations"][0]["video"]))
        self.assertEqual(diff.size + 1, plan["frames"])
        segs = plan["segments"]
        cuts = [b["f0"] for a, b in zip(segs, segs[1:])
                if b["transition"] == "cut" and a["shot"] != b["shot"]]
        self.assertGreaterEqual(len(cuts), 5)
        calm = np.median(diff)
        jumps = [max(diff[f - 2:f + 1]) for f in cuts]   # the change lands on frame f (diff index f-1)
        hit = np.mean([j > 2.5 * calm for j in jumps])
        self.assertGreaterEqual(hit, 0.8, f"cuts visible {hit:.0%}; jumps {np.round(jumps, 1)}, calm {calm:.1f}")

    def test_variations_differ(self) -> None:
        p1 = json.loads((self.out / "plan-1.json").read_text())
        p2 = json.loads((self.out / "plan-2.json").read_text())
        self.assertNotEqual(p1["order"], p2["order"])

    def test_export_is_full_size_with_timelines_and_a_manifest(self) -> None:
        folder = Path(self.export["folder"])
        self.assertTrue(folder.is_relative_to(paths.export_dir()))
        video = folder / "DGTLize Hype v1.mp4"
        s = probe_stream(video, "v")
        self.assertEqual((s["width"], s["height"]), (1080, 1920))
        self.assertEqual(s["codec_name"], "h264")
        self.assertEqual(int(s["nb_read_packets"]), int(self.LENGTH * 30))
        manifest = json.loads((folder / "manifest.json").read_text())
        self.assertEqual(manifest["app"], "DGTLize")
        cuts = manifest["variations"][0]["cuts"]
        self.assertTrue(all(c["why"] for c in cuts))
        self.assertTrue(all(Path(c["source"]).is_file() for c in cuts))

    def test_otio_parses_and_matches_the_plan(self) -> None:
        folder = Path(self.export["folder"])
        plan = json.loads((self.out / "plan-1.json").read_text())
        tl = json.loads((folder / "DGTLize Hype v1.otio").read_text())
        self.assertEqual(tl["OTIO_SCHEMA"], "Timeline.1")
        tracks = tl["tracks"]["children"]
        video = next(t for t in tracks if t["kind"] == "Video")
        clips = [c for c in video["children"] if c["OTIO_SCHEMA"] == "Clip.1"]
        self.assertEqual(len(clips), len(plan["segments"]))
        total = sum(c["source_range"]["duration"]["value"] / c["source_range"]["duration"]["rate"]
                    for c in video["children"] if "source_range" in c)
        self.assertAlmostEqual(total, self.LENGTH, delta=0.05)
        for c in clips:
            self.assertTrue(c["media_reference"]["target_url"].startswith("file://"))

    def test_fcp7_xml_parses(self) -> None:
        folder = Path(self.export["folder"])
        root = ET.parse(folder / "DGTLize Hype v1.xml").getroot()
        self.assertEqual(root.tag, "xmeml")
        seq = root.find("sequence")
        self.assertEqual(seq.findtext("media/video/format/samplecharacteristics/width"), "1080")
        self.assertEqual(seq.findtext("media/video/format/samplecharacteristics/height"), "1920")
        items = seq.findall("media/video/track/clipitem")
        plan = json.loads((self.out / "plan-1.json").read_text())
        self.assertEqual(len(items), len(plan["segments"]))
        self.assertEqual(len(seq.findall("media/audio/track/clipitem")), 1)


if __name__ == "__main__":
    unittest.main()
