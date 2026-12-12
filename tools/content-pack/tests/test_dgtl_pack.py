"""Unit tests for the DGTL content pack. Run from the repo root:

    python3 -m unittest discover -s tools/content-pack/tests -v

The pure helpers need nothing but the standard library. The render test at the end needs ffmpeg
and Pillow and is skipped without them; it uses synthetic footage only.
"""
import csv
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from fractions import Fraction
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import dgtl_pack as dp  # noqa: E402

CSS = ":root{ --bg:#000000; --surface-1:#0a0a0a; --text:#F0F0F0; --text-muted:#D0D0D0;" \
      " --gold:#F0CF50; --gold-tan:#b3a06a; }"
TOKENS = dp.parse_tokens(CSS)
PAGES = {"hub": {"corner": "top-left"}, "lens": {"corner": "top-right"}}


def probe_json(width=1920, height=1080, rotation=None, rotate_tag=None, fps="30/1",
               transfer="bt709", audio=True, sar=None):
    video = {"codec_type": "video", "width": width, "height": height, "avg_frame_rate": fps,
             "r_frame_rate": fps, "color_transfer": transfer, "color_primaries": "bt709",
             "color_space": "bt709"}
    if rotation is not None:
        video["side_data_list"] = [{"side_data_type": "Display Matrix", "rotation": rotation}]
    if rotate_tag is not None:
        video["tags"] = {"rotate": str(rotate_tag)}
    if sar:
        video["sample_aspect_ratio"] = sar
    streams = [video] + ([{"codec_type": "audio"}] if audio else [])
    return {"streams": streams, "format": {"duration": "8.0"}}


class Brand(unittest.TestCase):
    def test_reads_exact_tokens_not_prefixed_ones(self):
        self.assertEqual(TOKENS["text"], (0xF0, 0xF0, 0xF0))   # not --text-muted
        self.assertEqual(TOKENS["gold"], (0xF0, 0xCF, 0x50))   # not --gold-tan
        self.assertEqual(TOKENS["bg"], (0, 0, 0))

    def test_real_brand_kit_sheet_parses(self):
        self.assertEqual(set(dp.load_tokens()), {"gold", "bg", "text"})

    def test_missing_token_is_a_clear_error(self):
        with self.assertRaises(dp.PackError):
            dp.parse_tokens(":root{ --bg:#000000; }")

    def test_ass_colour_is_alpha_blue_green_red(self):
        self.assertEqual(dp.ass_colour((0x11, 0x22, 0x33), 0x80), "&H80332211")

    def test_pages_json_corners_are_top_only(self):
        pages = dp.load_pages()
        self.assertTrue({"hub", "lens", "nights", "build"} <= set(pages))
        self.assertTrue(all(p["corner"] in ("top-left", "top-right") for p in pages.values()))


class Probing(unittest.TestCase):
    def test_display_matrix_rotation_swaps_size(self):
        p = dp.parse_probe(probe_json(1920, 1080, rotation=-90))
        self.assertEqual((p.width, p.height), (1080, 1920))

    def test_legacy_rotate_tag_swaps_size(self):
        p = dp.parse_probe(probe_json(1920, 1080, rotate_tag=90))
        self.assertEqual((p.width, p.height), (1080, 1920))

    def test_upside_down_keeps_size(self):
        p = dp.parse_probe(probe_json(1920, 1080, rotation=180))
        self.assertEqual((p.width, p.height), (1920, 1080))

    def test_non_square_pixels_use_display_width(self):
        p = dp.parse_probe(probe_json(1440, 1080, sar="4:3"))
        self.assertEqual((p.width, p.height), (1920, 1080))

    def test_variable_frame_rate_snaps_to_a_standard_rate(self):
        self.assertEqual(dp.parse_probe(probe_json(fps="2987/100")).fps, Fraction(30000, 1001))
        self.assertEqual(dp.snap_fps(Fraction(24)), Fraction(24))
        self.assertEqual(dp.snap_fps(Fraction(240)), Fraction(60))
        self.assertEqual(dp.snap_fps(None), Fraction(30))
        self.assertIsNone(dp.parse_rate("0/0"))

    def test_hdr_detection(self):
        self.assertTrue(dp.parse_probe(probe_json(transfer="arib-std-b67")).hdr)
        self.assertTrue(dp.parse_probe(probe_json(transfer="smpte2084")).hdr)
        self.assertFalse(dp.parse_probe(probe_json(transfer="bt709")).hdr)

    def test_audio_presence(self):
        self.assertFalse(dp.parse_probe(probe_json(audio=False)).has_audio)


class Modes(unittest.TestCase):
    def test_auto(self):
        self.assertEqual(dp.choose_mode(1920, 1080, "9x16"), "letterbox")
        self.assertEqual(dp.choose_mode(1920, 1080, "4x5"), "letterbox")
        self.assertEqual(dp.choose_mode(1920, 804, "16x9"), "letterbox")   # 2.39:1 scope
        self.assertEqual(dp.choose_mode(1920, 1080, "16x9"), "crop")
        self.assertEqual(dp.choose_mode(1080, 1920, "9x16"), "crop")
        self.assertEqual(dp.choose_mode(1080, 1920, "4x5"), "crop")
        self.assertEqual(dp.choose_mode(3024, 4032, "4x5"), "crop")       # portrait photo

    def test_vertical_into_wide_is_refused_unless_forced(self):
        with self.assertRaises(dp.PackError):
            dp.choose_mode(1080, 1920, "16x9")
        with self.assertRaises(dp.PackError):
            dp.choose_mode(1080, 1920, "16x9", "letterbox")
        self.assertEqual(dp.choose_mode(1080, 1920, "16x9", "crop"), "crop")


class Layouts(unittest.TestCase):
    """The packaging spec's safe zones, checked on every format and mode."""

    def cases(self):
        for fmt in dp.FORMATS:
            for src in ((1920, 1080), (1080, 1920), (1920, 804), (4032, 3024)):
                try:
                    mode = dp.choose_mode(*src, fmt)
                except dp.PackError:
                    continue
                for captions in (True, False):
                    yield fmt, mode, src, dp.compute_layout(fmt, mode, *src, "top-left", 92,
                                                            captions=captions)

    def test_text_stays_inside_the_frame_and_the_side_margins(self):
        for fmt, mode, src, lay in self.cases():
            W, H = dp.FORMATS[fmt]
            s = dp.SAFE[fmt]
            boxes = [lay.hook_box] + ([lay.title_box] if lay.title_box else [])
            for box in boxes:
                with self.subTest(fmt=fmt, mode=mode, src=src, box=box):
                    self.assertGreaterEqual(box.x, s["side"])
                    self.assertLessEqual(box.right, W - s["side"])
                    self.assertGreaterEqual(box.y, lay.lock_bottom)
                    self.assertLessEqual(box.bottom, H - s["bottom"])

    def test_captions_keep_clear_of_the_bottom_and_the_button_column(self):
        for fmt, mode, src, lay in self.cases():
            W, H = dp.FORMATS[fmt]
            s = dp.SAFE[fmt]
            two_lines = round(dp.TYPE[fmt]["caption"] * 1.25 * 2)
            with self.subTest(fmt=fmt, mode=mode, src=src):
                self.assertGreaterEqual(lay.cap_margin_r, s["right"])
                if lay.cap_align == 2:
                    self.assertGreaterEqual(lay.cap_margin_v, s["bottom"])
                else:  # top-aligned under the film
                    self.assertGreaterEqual(lay.cap_margin_v, lay.video.bottom)
                    self.assertLessEqual(lay.cap_margin_v + two_lines, H - s["bottom"])

    def test_vertical_frame_reserves_the_bottom_fifth(self):
        self.assertGreaterEqual(dp.SAFE["9x16"]["bottom"], 1920 * 0.2)

    def test_letterbox_stack_puts_the_film_in_the_middle_and_the_title_above(self):
        lay = dp.compute_layout("9x16", "letterbox", 1920, 1080, "top-left", 92)
        self.assertEqual((lay.video.w, lay.video.h), (1080, 608))   # 1080 * 9/16, even
        self.assertAlmostEqual(lay.video.y + lay.video.h / 2, 960, delta=2)
        self.assertLess(lay.title_box.bottom, lay.video.y)
        self.assertEqual(lay.cap_align, 8)

    def test_title_moves_below_the_picture_only_without_captions(self):
        no_caps = dp.compute_layout("4x5", "letterbox", 4032, 3024, "top-left", 78, captions=False)
        self.assertGreater(no_caps.title_box.y, no_caps.video.bottom)
        with_caps = dp.compute_layout("4x5", "letterbox", 4032, 3024, "top-left", 78)
        self.assertIsNone(with_caps.title_box)


class Naming(unittest.TestCase):
    def test_spec_example(self):
        self.assertEqual(dp.output_name("S2", 4, "The Build", "lens", "9x16", 1, "IMG_0001", ".mp4"),
                         "S2_EP04_BUILD_lens_9x16_v1.mp4")

    def test_no_episode_keeps_the_source_name(self):
        self.assertEqual(
            dp.output_name("s1", None, "Previously on DGTL", "hub", "4x5", 2, "IMG 4021", ".jpg"),
            "S1_PREVIOUSLY-ON-DGTL_IMG-4021_hub_4x5_v2.jpg")

    def test_series_tag(self):
        self.assertEqual(dp.series_tag("S2", 4, "The Build"), "S2 · EP 04 · THE BUILD")
        self.assertEqual(dp.series_tag("S1", None, "From the archive"), "S1 · FROM THE ARCHIVE")
        self.assertEqual(dp.series_tag("S2", None, ""), "")

    def test_exports_land_beside_raw_and_selects(self):
        shoot = Path("/vault/S2/2026-12-11_shoot")
        self.assertEqual(dp.default_out_dir(shoot / "raw" / "a.mov"), shoot / "exports")
        self.assertEqual(dp.default_out_dir(shoot / "selects" / "a.mov"), shoot / "exports")
        self.assertEqual(dp.default_out_dir(Path("/loose/a.mov")), Path("/loose/exports"))

    def test_timecodes(self):
        self.assertEqual(dp.parse_timecode("12"), 12)
        self.assertEqual(dp.parse_timecode("00:12"), 12)
        self.assertEqual(dp.parse_timecode("1:02:03,5"), 3723.5)
        self.assertIsNone(dp.parse_timecode(""))
        with self.assertRaises(dp.PackError):
            dp.parse_timecode("12s")


class Captions(unittest.TestCase):
    SRT = ("﻿1\r\n00:00:01,000 --> 00:00:04,000\r\n<i>Fourteen thousand square feet</i>\r\n"
           "and no lights yet here\r\n\r\n2\r\n00:00:05,000 --> 00:00:06,000\r\nCome see it.\r\n")

    def test_parse(self):
        cues = dp.parse_srt(self.SRT)
        self.assertEqual(len(cues), 2)
        self.assertEqual(cues[0].text, "Fourteen thousand square feet and no lights yet here")
        self.assertEqual((cues[0].start, cues[0].end), (1.0, 4.0))

    def test_long_cues_split_into_beats_that_cover_the_cue(self):
        beats = dp.chunk_cues(dp.parse_srt(self.SRT), max_words=4)
        first = beats[:3]
        self.assertEqual([len(b.text.split()) for b in first], [3, 3, 3])
        self.assertEqual(first[0].start, 1.0)
        self.assertEqual(first[-1].end, 4.0)
        for a, b in zip(first, first[1:]):
            self.assertAlmostEqual(a.end, b.start)
        self.assertEqual(beats[3].text, "Come see it.")

    def test_trim_retimes_and_drops(self):
        cues = [dp.Cue(0.5, 2.0, "a"), dp.Cue(3.0, 5.0, "b"), dp.Cue(9.0, 10.0, "c")]
        out = dp.shift_cues(cues, start=1.0, duration=5.0)
        self.assertEqual([(c.start, c.end, c.text) for c in out], [(0.0, 1.0, "a"), (2.0, 4.0, "b")])

    def test_ass_uses_the_text_token_never_gold(self):
        lay = dp.compute_layout("9x16", "crop", 1080, 1920, "top-left", 92)
        ass = dp.build_ass([dp.Cue(0, 1, "Hi {there}")], lay, TOKENS)
        self.assertIn("PlayResX: 1080", ass)
        self.assertIn("PlayResY: 1920", ass)
        self.assertIn(",Manrope,66,&H00F0F0F0,", ass)
        self.assertNotIn(dp.ass_colour(TOKENS["gold"])[4:], ass)  # BBGGRR of gold
        self.assertIn("Hi (there)", ass)                          # no stray override blocks
        self.assertIn("0:00:00.00,0:00:01.00", ass)


class Manifest(unittest.TestCase):
    def write(self, rows):
        tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, tmp)
        path = tmp / "vault.csv"
        headers = ["Source", "Clearance", "Page", "Season", "Episode", "Series", "Start", "End",
                   "Hook", "Audio", "Formats", "Endcard"]
        with path.open("w", newline="") as fh:
            w = csv.DictWriter(fh, fieldnames=headers)
            w.writeheader()
            for r in rows:
                w.writerow(r)
        return path

    def test_only_cleared_rows_become_jobs(self):
        path = self.write([
            {"Source": "raw/a.mov", "Clearance": "Cleared", "Page": "hub", "Episode": "3",
             "Series": "The Build", "Start": "00:02", "Formats": "9x16,4x5"},
            {"Source": "raw/b.mov", "Clearance": "Needs release", "Page": "hub"},
            {"Source": "raw/c.mov", "Clearance": "", "Page": "hub"},
            {"Source": "raw/d.mov", "Clearance": "cleared", "Page": "nope"},
        ])
        jobs, skipped = dp.read_manifest(path, PAGES)
        self.assertEqual(len(jobs), 1)
        job = jobs[0]
        self.assertEqual(job.source, path.parent / "raw" / "a.mov")
        self.assertEqual((job.episode, job.start, job.formats), (3, 2.0, ["9x16", "4x5"]))
        self.assertTrue(job.cleared)
        reasons = {row: why for row, _, why in skipped}
        self.assertIn("Needs release", reasons[3])
        self.assertIn("blank", reasons[4])
        self.assertIn("pages.json", reasons[5])

    def test_copyrighted_music_is_muted_and_endcard_can_be_turned_off(self):
        path = self.write([{"Source": "a.mov", "Clearance": "Cleared", "Page": "lens",
                            "Audio": "Copyrighted music", "Endcard": "none"}])
        job = dp.read_manifest(path, PAGES)[0][0]
        self.assertEqual(job.audio, "mute")
        self.assertEqual(job.endcard, "")


class Commands(unittest.TestCase):
    def plan(self, **kw):
        base = dict(start=0.0, duration=6.0, audio="keep", audio_replace=None, opening=True,
                    after=False, captions=True, endcard=False, tonemap=True, focus=(0.5, 0.5),
                    pad_colour="0x000000")
        base.update(kw)
        return dp.VideoPlan(**base)

    def graph(self, cmd):
        return cmd[cmd.index("-filter_complex") + 1]

    def test_user_paths_never_enter_the_filter_graph(self):
        src = Path("/Users/x/Vault: S2/it's raw/clip one.mov")
        p = dp.parse_probe(probe_json())
        lay = dp.compute_layout("9x16", "letterbox", 1920, 1080, "top-left", 92)
        cmd = dp.build_video_cmd(src, p, lay, self.plan(), Path("/out/x.mp4"))
        self.assertIn(str(src), cmd)
        self.assertNotIn("Vault", self.graph(cmd))
        self.assertIn("ass=captions.ass:fontsdir=fonts", self.graph(cmd))

    def test_end_card_only_when_planned(self):
        p = dp.parse_probe(probe_json())
        lay = dp.compute_layout("16x9", "crop", 1920, 1080, "top-left", 92)
        with_card = self.graph(dp.build_video_cmd(Path("a.mov"), p, lay, self.plan(endcard=True),
                                                  Path("o.mp4")))
        self.assertIn("concat=n=2:v=1:a=1", with_card)
        without = self.graph(dp.build_video_cmd(Path("a.mov"), p, lay, self.plan(), Path("o.mp4")))
        self.assertNotIn("concat", without)

    def test_hdr_is_tone_mapped_and_everything_is_tagged_bt709(self):
        p = dp.parse_probe(probe_json(transfer="arib-std-b67"))
        lay = dp.compute_layout("9x16", "crop", 1920, 1080, "top-left", 92)
        g = self.graph(dp.build_video_cmd(Path("a.mov"), p, lay, self.plan(), Path("o.mp4")))
        self.assertIn("tonemap=tonemap=hable", g)
        self.assertIn("tin=arib-std-b67", g)
        self.assertIn("color_trc=bt709", g)
        sdr = self.graph(dp.build_video_cmd(Path("a.mov"), dp.parse_probe(probe_json()), lay,
                                            self.plan(), Path("o.mp4")))
        self.assertNotIn("tonemap", sdr)

    def test_missing_or_muted_audio_uses_silence(self):
        lay = dp.compute_layout("9x16", "crop", 1080, 1920, "top-left", 92)
        for p, plan in ((dp.parse_probe(probe_json(audio=False)), self.plan()),
                        (dp.parse_probe(probe_json()), self.plan(audio="mute"))):
            cmd = dp.build_video_cmd(Path("a.mov"), p, lay, plan, Path("o.mp4"))
            self.assertIn("anullsrc=r=48000:cl=stereo", cmd)
            self.assertNotIn("[0:a]", self.graph(cmd))

    def test_opening_layer_is_timed(self):
        lay = dp.compute_layout("9x16", "crop", 1080, 1920, "top-left", 92)
        g = self.graph(dp.build_video_cmd(Path("a.mov"), dp.parse_probe(probe_json()), lay,
                                          self.plan(after=True), Path("o.mp4")))
        self.assertIn(f"enable='lt(t,{dp.OPEN_SECONDS})'", g)
        self.assertIn(f"enable='gte(t,{dp.OPEN_SECONDS})'", g)


@unittest.skipUnless(shutil.which("ffmpeg") and dp.Image is not None, "needs ffmpeg and Pillow")
class Render(unittest.TestCase):
    def test_letterbox_stack_end_to_end(self):
        tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, tmp)
        raw = tmp / "S2" / "shoot" / "raw"
        raw.mkdir(parents=True)
        src = raw / "wide clip.mp4"
        subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i",
                        "testsrc2=size=1280x720:rate=30", "-t", "3", "-pix_fmt", "yuv420p",
                        str(src)], check=True)
        (raw / "c.srt").write_text("1\n00:00:00,000 --> 00:00:02,000\nhello there\n")
        code = dp.main(["one", str(src), "--page", "hub", "--ep", "1", "--series", "The Build",
                        "--hook", "Hook line", "--captions", str(raw / "c.srt"), "--cleared"])
        self.assertEqual(code, 0)
        out = tmp / "S2" / "shoot" / "exports" / "S2_EP01_BUILD_hub_9x16_v1.mp4"
        self.assertTrue(out.exists())
        self.assertTrue(out.with_name(out.stem + "_cover.jpg").exists())
        info = json.loads(subprocess.run(
            ["ffprobe", "-v", "error", "-print_format", "json", "-show_streams", str(out)],
            capture_output=True, text=True, check=True).stdout)
        v = next(s for s in info["streams"] if s["codec_type"] == "video")
        a = next(s for s in info["streams"] if s["codec_type"] == "audio")
        self.assertEqual((v["width"], v["height"], v["color_transfer"]), (1080, 1920, "bt709"))
        self.assertEqual((a["sample_rate"], a["channels"]), ("48000", 2))

    def test_uncleared_goes_to_drafts(self):
        tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, tmp)
        src = tmp / "photo.jpg"
        dp.Image.new("RGB", (1200, 1600), (90, 60, 120)).save(src)
        self.assertEqual(dp.main(["one", str(src), "--page", "lens", "--formats", "4x5"]), 0)
        self.assertTrue((tmp / "exports" / "drafts" / "DRAFT_S2_PHOTO_lens_4x5_v1.jpg").exists())


if __name__ == "__main__":
    unittest.main()
