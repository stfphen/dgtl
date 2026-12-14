"""End to end through the pipeline: import, draft, export. The files have to be exactly
as long as the music, cut where the plan says, show the footage as shot (no grade, no
transitions), and the timelines have to parse and carry each shot's speed."""

from __future__ import annotations

import json
import subprocess
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np

import common
from dgtlize import director, paths, pipeline, render, timeline, vision


def probe_stream(path: Path, kind: str) -> dict:
    out = subprocess.run([paths.ffprobe(), "-v", "error", "-select_streams", f"{kind}:0", "-count_packets",
                          "-show_entries", "stream=width,height,nb_read_packets,duration,codec_name",
                          "-of", "json", str(path)], capture_output=True, check=True).stdout
    return json.loads(out)["streams"][0]


def grey_frames(path: Path, start: float = 0.0, count: int | None = None) -> np.ndarray:
    """Frames as a small grey stack (96x54), for comparing pictures."""
    cmd = [paths.ffmpeg(), "-v", "error", "-ss", f"{start:.3f}", "-i", str(path)]
    if count:
        cmd += ["-frames:v", str(count)]
    raw = subprocess.run(cmd + ["-vf", "scale=54:96", "-f", "rawvideo", "-pix_fmt", "gray", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, 96, 54).astype(np.float32)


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
        cls.draft = pipeline.run_draft({"kind": "draft", "pace": "drive", "audio": cls.song,
                                        "length": cls.LENGTH, "variations": 2, "overlay": True,
                                        "seed": 5, "clips": cls.clips, "out_dir": str(cls.out)},
                                       events.append)
        cls.events = events
        cls.export = pipeline.run_export({"kind": "export", "pace": "drive", "audio": cls.song, "overlay": True,
                                          "clips": cls.clips, "draft_dir": str(cls.out), "variations": [1],
                                          "project": "Client A"},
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
        self.assertTrue(all(s["transition"] == "cut" for s in segs))
        cuts = [b["f0"] for a, b in zip(segs, segs[1:]) if a["shot"] != b["shot"]]
        self.assertGreaterEqual(len(cuts), 5)
        calm = np.median(diff)
        jumps = [max(diff[f - 2:f + 1]) for f in cuts]   # the change lands on frame f (diff index f-1)
        hit = np.mean([j > 2.5 * calm for j in jumps])
        self.assertGreaterEqual(hit, 0.8, f"cuts visible {hit:.0%}; jumps {np.round(jumps, 1)}, calm {calm:.1f}")

    def test_variations_differ(self) -> None:
        p1 = json.loads((self.out / "plan-1.json").read_text())
        p2 = json.loads((self.out / "plan-2.json").read_text())
        self.assertNotEqual(p1["order"], p2["order"])

    def test_the_picture_is_left_as_shot(self) -> None:
        """With the visualiser off, a rendered shot is its source's 9:16 crop, frame for
        frame: no grade, vignette, grain or flash on top."""
        c = self.clips[0]
        meta = pipeline.load_clip(c["id"])
        meta["path"] = c["path"]
        a = pipeline.analysis_for(meta, c["start"])
        src = pipeline.source_for(meta, c["start"], a, cached=True)
        plan = {"fps": 30.0, "frames": 60, "start": 0.0, "length": 2.0, "seed": 1, "drop": None,
                "segments": [{"index": 0, "shot": c["id"], "f0": 0, "f1": 60, "src_in": 1.0,
                              "rate": 1.0, "shot_fps": 30.0}]}
        out = render.render(plan, {c["id"]: src}, self.song, pipeline.load_audio(self.song),
                            common.ROOT / "as-shot.mp4", width=pipeline.DRAFT_W, height=pipeline.DRAFT_H,
                            overlay=False, preview=True)
        got = grey_frames(out)
        want = grey_frames(Path(src["cache"]["path"]), start=1.0, count=60)
        self.assertEqual(got.shape[0], 60)
        diff = np.abs(got - want[:got.shape[0]]).mean(axis=(1, 2))
        self.assertLess(float(diff.mean()), 5.0, f"frames differ from the source by {diff.mean():.1f}")

    def test_export_is_full_size_with_timelines_and_a_manifest(self) -> None:
        folder = Path(self.export["folder"])
        self.assertTrue(folder.is_relative_to(paths.export_dir()))
        self.assertEqual(folder.parent.name, "Client A", "a project files exports in its own folder")
        video = folder / "DGTLize Driving v1.mp4"
        s = probe_stream(video, "v")
        self.assertEqual((s["width"], s["height"]), (1080, 1920))
        self.assertEqual(s["codec_name"], "h264")
        self.assertEqual(int(s["nb_read_packets"]), int(self.LENGTH * 30))
        manifest = json.loads((folder / "manifest.json").read_text())
        self.assertEqual(manifest["app"], "DGTLize")
        self.assertEqual((manifest["pace"], manifest["project"]), ("drive", "Client A"))
        cuts = manifest["variations"][0]["cuts"]
        self.assertTrue(all(c["why"] for c in cuts))
        self.assertTrue(all(Path(c["source"]).is_file() for c in cuts))

    def test_otio_parses_and_matches_the_plan(self) -> None:
        folder = Path(self.export["folder"])
        plan = json.loads((self.out / "plan-1.json").read_text())
        tl = json.loads((folder / "DGTLize Driving v1.otio").read_text())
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
        root = ET.parse(folder / "DGTLize Driving v1.xml").getroot()
        self.assertEqual(root.tag, "xmeml")
        seq = root.find("sequence")
        self.assertEqual(seq.findtext("media/video/format/samplecharacteristics/width"), "1080")
        self.assertEqual(seq.findtext("media/video/format/samplecharacteristics/height"), "1920")
        items = seq.findall("media/video/track/clipitem")
        plan = json.loads((self.out / "plan-1.json").read_text())
        self.assertEqual(len(items), len(plan["segments"]))
        self.assertEqual(len(seq.findall("media/audio/track/clipitem")), 1)


class Timelines(unittest.TestCase):
    """A slow-motion shot keeps its speed on the timeline, so the edit lines up there too."""

    def setUp(self) -> None:
        a = vision.ClipAnalysis(duration=5.0)
        self.shots = {
            "a" * 16: director.Shot(id="a" * 16, name="fast.mov", path="/tmp/fast.mov", window_start=2.0,
                                    shot_fps=60.0, src_fps=60.0, src_duration=20.0, a=a),
            "b" * 16: director.Shot(id="b" * 16, name="normal.mov", path="/tmp/normal.mov", window_start=0.0,
                                    shot_fps=30.0, src_fps=30.0, src_duration=10.0, a=a)}
        self.plan = {"pace": "flow", "bpm": 120.0, "fps": 30.0, "start": 0.0, "frames": 90, "drop": None,
                     "segments": [
                         {"index": 0, "shot": "a" * 16, "f0": 0, "f1": 60, "src_in": 1.0, "rate": 0.5,
                          "reasons": ["x"]},
                         {"index": 1, "shot": "b" * 16, "f0": 60, "f1": 90, "src_in": 0.5, "rate": 1.0,
                          "reasons": ["y"]}]}

    def test_otio_retimes_slow_motion(self) -> None:
        tl = timeline.otio(self.plan, self.shots, "/tmp/song.wav", 30.0, "t")
        video = next(t for t in tl["tracks"]["children"] if t["kind"] == "Video")
        slow, normal = video["children"]
        self.assertEqual(slow["effects"][0]["OTIO_SCHEMA"], "LinearTimeWarp.1")
        self.assertEqual(slow["effects"][0]["time_scalar"], 0.5)
        # 2 s on the timeline at half speed is 1 s of the 60 fps source: 60 frames from 3 s in.
        self.assertEqual(slow["source_range"]["duration"]["value"], 60)
        self.assertEqual(slow["source_range"]["start_time"]["value"], 180)
        self.assertEqual(normal["effects"], [])
        self.assertEqual(normal["source_range"]["duration"]["value"], 30)
        self.assertEqual(tl["metadata"]["dgtlize"]["pace"], "flow")

    def test_fcp7_retimes_slow_motion(self) -> None:
        root = ET.fromstring(timeline.fcp7_xml(self.plan, self.shots, "/tmp/song.wav", 30.0, "t").split("\n", 2)[2])
        slow, normal = root.findall("sequence/media/video/track/clipitem")
        self.assertEqual(int(slow.findtext("out")) - int(slow.findtext("in")), 60)
        self.assertEqual(slow.findtext("filter/effect/effectid"), "timeremap")
        speed = next(p for p in slow.findall("filter/effect/parameter") if p.findtext("parameterid") == "speed")
        self.assertEqual(float(speed.findtext("value")), 50.0)
        self.assertIsNone(normal.find("filter"))


if __name__ == "__main__":
    unittest.main()
