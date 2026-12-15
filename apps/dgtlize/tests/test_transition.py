"""Transitions: one clip into another through one designed move, as a single clip. The
file has to be exactly lead + tail long, show A and B untouched outside the move, really do
the move around the cut, carry both clips' sound, and reach the app as a preview and an
export."""

from __future__ import annotations

import http.client
import json
import os
import subprocess
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

import numpy as np

import common
from dgtlize import media, paths, server, transition as T

W, H = 180, 320


def decode(path: Path) -> np.ndarray:
    """Every frame, in colour, at the file's own size."""
    p = media.probe(path)
    raw = subprocess.run([paths.ffmpeg(), "-v", "error", "-i", str(path), "-f", "rawvideo", "-pix_fmt", "bgr24", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, p.height, p.width, 3).astype(np.float32)


def source_frame(path: str, t: float, fps: float = 30.0) -> np.ndarray:
    """What the clip shows at t, cover-cropped to the test size: the transition's own reader."""
    side = T.Side(path, t).load()
    s = T._Source(side, t, t + 0.2, W, H, fps)
    try:
        return s.frame(0).astype(np.float32)
    finally:
        s.close()


def with_tone(src: Path, dst: Path, hz: int) -> Path:
    if not dst.exists():
        subprocess.run([paths.ffmpeg(), "-y", "-v", "error", "-i", str(src), "-f", "lavfi", "-i",
                        f"sine=frequency={hz}:duration=8", "-map", "0:v", "-map", "1:a", "-c:v", "copy",
                        "-c:a", "aac", "-shortest", str(dst)], check=True)
    return dst


def diff(a: np.ndarray, b: np.ndarray) -> float:
    return float(np.abs(a - b).mean())


class Engine(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.a = str(common.moving("pan-left", seed=21, seconds=6.0))
        cls.b = str(common.moving("push-in", seed=22, seconds=6.0))
        cls.dir = common.ROOT / "transitions"
        cls.dir.mkdir(exist_ok=True)
        cls.made: dict[str, tuple[dict, np.ndarray]] = {}

    def spec(self, style: str, a: str | None = None, b: str | None = None, a_out: float = 4.0,
             b_in: float = 0.5, **kw) -> T.Spec:
        return T.Spec(T.Side(a or self.a, a_out), T.Side(b or self.b, b_in), style=style, size=(W, H),
                      preview=True, **kw)

    def made_style(self, style: str) -> tuple[dict, np.ndarray]:
        """Each style rendered once on the same pair, shared by the tests that look at it."""
        if style not in self.made:
            res = T.render(self.spec(style), self.dir / f"{style}.mp4")
            self.made[style] = (res, decode(Path(res["video"])))
        return self.made[style]

    def test_every_style_is_one_clip_of_lead_plus_tail(self) -> None:
        for style in T.STYLES:
            with self.subTest(style=style):
                res, frames = self.made_style(style)
                p = media.probe(res["video"])
                self.assertEqual((p.width, p.height), (W, H))
                self.assertEqual(len(frames), 90)
                self.assertEqual(res["frames"], 90)
                self.assertAlmostEqual(p.duration, 3.0, delta=0.08)
                self.assertEqual((res["cut"], res["a_out"], res["b_in"]), (1.5, 4.0, 0.5))
                self.assertTrue(p.has_audio, "clips without sound still get a silent track")
                self.assertEqual(res["notes"], [])

    def test_outside_the_move_the_clips_are_untouched(self) -> None:
        for style in ("xray", "mosh"):
            with self.subTest(style=style):
                _, frames = self.made_style(style)
                self.assertLess(diff(frames[0], source_frame(self.a, 4.0 - 1.5)), 6.0)
                self.assertLess(diff(frames[-1], source_frame(self.b, 0.5 + 1.5 - 1 / 30)), 6.0)

    def test_the_xray_flashes_white_and_inverts(self) -> None:
        _, frames = self.made_style("xray")
        cut = 45
        a_ray, flash, b_ray = frames[cut - 2], frames[cut - 1], frames[cut]
        self.assertGreater(flash.mean(), 215, "the flash frame is near white")
        for ray in (a_ray, b_ray):
            self.assertLess(float(np.abs(ray - ray.mean(axis=2, keepdims=True)).mean()), 4.0, "the x-ray is monochrome")
        # The negative: where the source is bright, the x-ray is dark, and the other way round.
        src = source_frame(self.b, 0.5).mean(axis=2)
        corr = np.corrcoef(src.ravel(), b_ray.mean(axis=2).ravel())[0, 1]
        self.assertLess(corr, -0.2)

    def test_the_ramp_speeds_through_the_cut_with_real_blur(self) -> None:
        res, frames = self.made_style("ramp")
        sp = self.spec("ramp")
        sp.a.load(), sp.b.load()
        ramp = T.Ramp(sp, 30.0)
        na, nb = ramp.need()
        self.assertGreater(na, 2.5, "A's last instants cover seconds of source")
        self.assertGreater(nb, 2.5)
        taus = np.arange(-1.5, 1.5, 1 / 30)
        ramp.a_out, ramp.b_in = 4.0, 0.5
        pos = [ramp.pos(t) for t in taus]
        self.assertTrue(all(x < y for x, y in zip(pos[:45], pos[1:45])), "A only moves forward")
        self.assertTrue(all(x < y for x, y in zip(pos[45:], pos[46:])), "and so does B")
        self.assertAlmostEqual(ramp.pos(1.5 - 1 / 30) - ramp.pos(1.5 - 2 / 30), 1 / 30, delta=0.004,
                               msg="B ends at real speed")

        def sharp(f: np.ndarray) -> float:
            g = f.mean(axis=2)
            return float(np.abs(np.diff(g, axis=1)).mean() + np.abs(np.diff(g, axis=0)).mean())
        # The frames either side of the cut gather many source frames each: motion blur.
        self.assertLess(sharp(frames[44]), sharp(frames[0]) * 0.6, "A's last frame is blurred")
        self.assertLess(sharp(frames[45]), sharp(frames[-1]) * 0.8, "B's first frame is blurred")

    def test_the_mosh_drags_a_into_b_then_resolves(self) -> None:
        _, frames = self.made_style("mosh")
        mid = frames[45 + 8]
        b_mid = source_frame(self.b, 0.5 + 8 / 30)
        a_last = source_frame(self.a, 4.0 - 1 / 30)
        self.assertGreater(diff(mid, b_mid), 8.0, "mid-mosh is not B yet")
        self.assertGreater(diff(mid, a_last), 8.0, "and not A's frame frozen either")
        after = 45 + int(round(0.95 * 30)) + 1
        self.assertLess(diff(frames[after], source_frame(self.b, 0.5 + (after - 45) / 30)), 6.0, "B whole again")

    def test_a_still_b_moshes_on_as_motion(self) -> None:
        still = str(common.moving("static", seed=23, seconds=6.0))
        res = T.render(self.spec("mosh", b=still), self.dir / "mosh-still.mp4")
        self.assertTrue(any("bloom" in n for n in res["notes"]), res["notes"])

    def test_points_move_to_fit_and_short_clips_are_refused(self) -> None:
        res = T.render(self.spec("xray", a_out=0.3, b_in=5.9), self.dir / "clamped.mp4")
        self.assertAlmostEqual(res["a_out"], 1.5, delta=0.01)
        self.assertAlmostEqual(res["b_in"], 6.0 - 1.5, delta=0.05)
        self.assertEqual(len(res["notes"]), 2)
        short = str(common.moving("tilt-up", seed=24, seconds=2.0))
        with self.assertRaises(media.MediaError):
            T.render(self.spec("ramp", a=short, a_out=2.0), self.dir / "short.mp4")

    def test_sound_hands_over_from_a_to_b_or_is_left_out(self) -> None:
        a = str(with_tone(Path(self.a), common.MEDIA / "tone-a.mp4", 440))
        b = str(with_tone(Path(self.b), common.MEDIA / "tone-b.mp4", 1500))
        res = T.render(self.spec("xray", a=a, b=b), self.dir / "sound.mp4")
        pcm = media.decode_audio(res["video"], sr=8000)
        self.assertAlmostEqual(len(pcm) / 8000, 3.0, delta=0.06)

        def tone(chunk: np.ndarray) -> float:
            spec = np.abs(np.fft.rfft(chunk))
            return float(np.fft.rfftfreq(len(chunk), 1 / 8000)[int(np.argmax(spec))])
        self.assertAlmostEqual(tone(pcm[1000:9000]), 440, delta=20, msg="A's sound before the cut")
        self.assertAlmostEqual(tone(pcm[14000:22000]), 1500, delta=20, msg="B's sound after it")
        quiet = T.render(self.spec("xray", a=a, b=b, audio=False), self.dir / "quiet.mp4")
        self.assertFalse(media.probe(quiet["video"]).has_audio)

    def test_source_need(self) -> None:
        self.assertEqual(T.source_need("xray", 1.5, 2.0, 30, 30), (1.5, 2.0))
        self.assertEqual(T.source_need("mosh", 1.0, 1.5, 24, 30), (1.0, 1.5))
        na, nb = T.source_need("ramp", 1.5, 1.5, 30, 30)
        self.assertGreater(na, 2.5)
        self.assertGreater(nb, 2.5)

    def test_rates(self) -> None:
        p = lambda fps: media.Probe("", "video", 10, 640, 360, fps)   # noqa: E731
        self.assertEqual(T.output_fps(p(29.97), p(29.97)), 29.97)
        self.assertEqual(T.output_fps(p(59.94), p(59.94)), 59.94)
        self.assertEqual(T.output_fps(p(23.976), p(30)), 30.0)
        self.assertEqual((T._rate(29.97), T._rate(59.94), T._rate(23.976), T._rate(30.0)),
                         ("30000/1001", "60000/1001", "24000/1001", "30"))

    def test_the_app_job_previews_and_exports(self) -> None:
        events: list[dict] = []
        out_dir = self.dir / "job"
        out_dir.mkdir(exist_ok=True)
        job = {"kind": "transition", "style": "ramp", "lead": 1.0, "tail": 1.0, "format": "test",
               "audio": True, "out_dir": str(out_dir), "project": "Client A",
               "a": {"path": self.a, "point": 4.0, "cx": 0.5, "cy": 0.5},
               "b": {"path": self.b, "point": 0.5}}
        with mock.patch.dict(T.FORMATS, {"test": (W * 2, H * 2)}):
            pv = T.run_job({**job, "preview": True}, events.append)
            self.assertEqual((pv["kind"], pv["preview"]), ("transition", True))
            self.assertEqual(Path(pv["video"]), out_dir / "preview-0.mp4")
            self.assertEqual(pv["size"], [W, H], "previews are half size")
            self.assertTrue(Path(pv["poster"]).is_file())
            self.assertEqual(events[-1]["done"], events[-1]["total"])

            ex = T.run_job({**job, "preview": False}, events.append)
            again = T.run_job({**job, "preview": False}, events.append)
        folder = paths.export_dir() / "Client A" / "Transitions"
        self.assertEqual(Path(ex["folder"]), folder)
        self.assertEqual(ex["size"], [W * 2, H * 2])
        self.assertNotEqual(ex["video"], again["video"], "a second export never overwrites the first")
        for f in ex["files"]:
            self.assertTrue(Path(f).is_file(), f)
        side = json.loads(Path(ex["files"][1]).read_text())
        self.assertEqual((side["transition"], side["a"]["out"], side["b"]["in"]), ("ramp", 4.0, 0.5))


class TransitionServer(unittest.TestCase):
    """The Transition tab's API, on its own session and data folder."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.saved_env = os.environ["DGTLIZE_DATA_DIR"]
        os.environ["DGTLIZE_DATA_DIR"] = str(common.ROOT / "tx-data")
        cls.session = server.Session()
        cls.httpd = server.Server(("127.0.0.1", 0), server.Handler)
        cls.port = cls.httpd.server_address[1]
        server.Handler.session, server.Handler.port = cls.session, cls.port
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        cls.clips = [str(common.moving("pan-right", seed=31, seconds=6.0)),
                     str(common.moving("tilt-down", seed=32, seconds=6.0))]

    @classmethod
    def tearDownClass(cls) -> None:
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.session.shutdown()
        os.environ["DGTLIZE_DATA_DIR"] = cls.saved_env

    def call(self, method: str, path: str, body=None) -> tuple[int, dict, bytes]:
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        h = {"Host": f"127.0.0.1:{self.port}"}
        data = None
        if method not in ("GET", "HEAD"):
            h["X-DGTLize"] = "1"
        if body is not None:
            data = json.dumps(body).encode()
            h["Content-Type"] = "application/json"
        conn.request(method, path, body=data, headers=h)
        r = conn.getresponse()
        out = r.read()
        conn.close()
        return r.status, dict(r.getheaders()), out

    def json(self, method: str, path: str, body=None) -> dict:
        status, _, out = self.call(method, path, body)
        self.assertLess(status, 400, out)
        return json.loads(out)

    def test_transition_flow(self) -> None:
        tx = self.json("GET", "/api/state")["transition"]
        self.assertEqual([s["key"] for s in tx["styles"]], ["xray", "ramp", "mosh"])
        self.assertTrue(tx["blocker"])
        self.assertEqual(self.call("POST", "/api/jobs", {"kind": "transition", "preview": True})[0], 409)
        for bad in ({"style": "glitch"}, {"lead": 7}, {"format": "2:1"}):
            with self.subTest(bad=bad):
                self.assertEqual(self.call("PATCH", "/api/transition", bad)[0], 400)
        self.assertEqual(self.call("PATCH", "/api/transition", {"a": "0123456789abcdef"})[0], 404)

        self.json("POST", "/api/clips", {"paths": self.clips})
        end = time.time() + 120
        while time.time() < end:
            s = self.json("GET", "/api/state")
            if len(s["clips"]) == 2 and all(c["status"] == "ready" for c in s["clips"]):
                break
            time.sleep(0.3)
        one, two = (c["id"] for c in s["clips"])
        tx = self.json("PATCH", "/api/transition", {"a": one, "b": two})
        st = tx["settings"]
        self.assertEqual((st["a"], st["b"]), (one, two))
        self.assertIsNotNone(st["a_out"])
        self.assertEqual(tx["blocker"], "")
        st = self.json("PATCH", "/api/transition", {"a": two})["settings"]
        self.assertEqual((st["a"], st["b"]), (two, one), "picking B's clip for A swaps them")
        st = self.json("PATCH", "/api/transition", {"swap": True})["settings"]
        self.assertEqual((st["a"], st["b"]), (one, two))
        tx = self.json("PATCH", "/api/transition", {"style": "mosh", "a_out": 3.0, "b_in": 0.4, "lead": 1.0, "tail": 1.0})
        self.assertEqual((tx["settings"]["a_out"], tx["need"]), (3.0, {"a": 1.0, "b": 1.0}))

        job = self.json("POST", "/api/jobs", {"kind": "transition", "preview": True})
        self.assertTrue(job["preview"])
        end = time.time() + 120
        while time.time() < end:
            s = self.json("GET", "/api/state")
            if s["job"]["state"] != "running":
                break
            time.sleep(0.3)
        self.assertEqual(s["job"]["state"], "done", s["job"].get("error"))
        pv = s["transition"]["preview"]
        self.assertEqual((pv["style"], pv["a_out"], pv["b_in"], pv["stale"]), ("mosh", 3.0, 0.4, False))
        status, headers, _ = self.call("GET", pv["video"])
        self.assertEqual((status, headers["Content-Type"]), (200, "video/mp4"))
        self.assertEqual(self.call("GET", pv["poster"])[0], 200)
        self.assertIsNone(s["draft"], "a transition is not a draft")

        self.assertTrue(self.json("PATCH", "/api/transition", {"style": "xray"})["preview"]["stale"])

        # It all survives a restart.
        again = server.Session()
        self.assertEqual((again.tx["a"], again.tx["b"], again.tx["style"]), (one, two, "xray"))
        self.assertEqual(again.tx_preview["job"], job["id"])
        for pool in (again.prep, again.warmer, again.audio_worker):
            pool.shutdown(wait=True)

        self.json("DELETE", f"/api/clips/{one}")
        tx = self.json("GET", "/api/state")["transition"]
        self.assertIsNone(tx["settings"]["a"])
        self.assertTrue(tx["blocker"])


if __name__ == "__main__":
    unittest.main()
