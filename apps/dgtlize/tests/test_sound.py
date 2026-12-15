"""The song's sound (Sample Forge's post controls, run by ffmpeg) and Sample Forge as a source
of songs. Every control is run through ffmpeg and measured, since nobody listens in CI; the
beat map has to move with pitch and looping; Sample Forge's folders are only ever read."""

from __future__ import annotations

import http.client
import json
import os
import shutil
import subprocess
import threading
import time
import unittest
import wave
from pathlib import Path
from unittest import mock

import numpy as np

import common
from dgtlize import audio as audio_mod
from dgtlize import media, pipeline, sampleforge, server, sound

SR = 44100


def write_stereo(path: Path, left: np.ndarray, right: np.ndarray) -> Path:
    y = np.clip(np.stack([left, right], axis=1), -1, 1)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((y * 32767).astype("<i2").tobytes())
    return path


def read_stereo(path: Path) -> np.ndarray:
    raw = media.run([media.paths.ffmpeg(), "-v", "error", "-i", str(path), "-ac", "2", "-ar", str(SR),
                     "-f", "f32le", "-"]).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64)


def tilt(x: np.ndarray) -> float:
    """How much brighter than bassy, in dB: energy above 4 kHz over energy below 400 Hz."""
    mono = x[:SR].mean(axis=1)
    power = np.abs(np.fft.rfft(mono)) ** 2
    f = np.fft.rfftfreq(mono.size, 1 / SR)
    return float(10 * np.log10(power[f > 4000].sum() / power[(f > 40) & (f < 400)].sum()))


def rms(x: np.ndarray) -> float:
    return float(np.sqrt(np.mean(x ** 2)))


class Controls(unittest.TestCase):
    """Each control on its own, rendered by ffmpeg and measured against the source."""

    @classmethod
    def setUpClass(cls) -> None:
        rng = np.random.default_rng(4)
        n = 3 * SR
        t = np.arange(n) / SR
        burst = (t < 1.0).astype(float)          # 1 s of sound, then 2 s of silence
        tone = 0.3 * np.sin(2 * np.pi * 220 * t) + 0.3 * np.sin(2 * np.pi * 3000 * t)
        cls.src = write_stereo(common.MEDIA / "controls.wav",
                               burst * (tone + 0.2 * rng.standard_normal(n)),
                               burst * (tone + 0.2 * rng.standard_normal(n)))
        cls.dry = read_stereo(cls.src)
        cls.out = common.ROOT / "controls"

    def run_sound(self, **s) -> np.ndarray:
        name = "-".join(f"{k}{v}" for k, v in s.items())
        out = sound.render_song(self.src, self.out / f"{name}.wav", s, bpm=120)
        y = read_stereo(out)
        self.assertEqual(y.shape[0], self.dry.shape[0], "the length is kept")
        return y

    def test_tone_moves_the_brightness(self) -> None:
        """Brighter: +8 dB shelf up top, −4 dB below 180 Hz. Darker: the reverse, and a
        low-pass at about 880 Hz."""
        dry = tilt(self.dry)
        self.assertGreater(tilt(self.run_sound(tone=1.0)) - dry, 8.0)
        self.assertLess(tilt(self.run_sound(tone=-1.0)) - dry, -20.0)

    def test_space_and_echo_ring_into_the_silence(self) -> None:
        quiet = slice(int(1.15 * SR), int(1.6 * SR))
        self.assertLess(rms(self.dry[quiet]), 1e-4)
        self.assertGreater(rms(self.run_sound(space=1.0)[quiet]), 0.005)
        self.assertGreater(rms(self.run_sound(echo=1.0)[quiet]), 0.005)

    def test_drive_squashes_the_peaks(self) -> None:
        sound_part = slice(0, SR)
        crest = lambda y: np.abs(y[sound_part]).max() / rms(y[sound_part])   # noqa: E731
        self.assertLess(crest(self.run_sound(drive=1.0)), crest(self.dry) * 0.8)

    def test_crush_changes_the_signal(self) -> None:
        part = slice(0, SR)
        y = self.run_sound(crush=1.0)[part]
        d = self.dry[part]
        g = float((y * d).sum() / (d * d).sum())   # best level match, then what's left over
        self.assertGreater(rms(y - g * d) / rms(g * d), 0.1)

    def test_width_narrows_and_widens(self) -> None:
        part = slice(0, SR)
        side_mid = lambda y: rms(y[part, 0] - y[part, 1]) / rms(y[part, 0] + y[part, 1])   # noqa: E731
        dry = side_mid(self.dry)
        self.assertLess(side_mid(self.run_sound(width=0.0)), 0.01)
        self.assertGreater(side_mid(self.run_sound(width=2.0)), dry * 1.5)

    def test_every_control_at_once_still_runs(self) -> None:
        y = self.run_sound(pitch=0, tone=0.5, space=0.5, echo=0.5, drive=0.5, crush=0.5, width=1.5)
        self.assertLessEqual(np.abs(y).max(), 0.9)   # the limiter keeps it off the ceiling


class Settings(unittest.TestCase):
    def test_sanitize_clamps_and_ignores(self) -> None:
        s = sound.sanitize({"pitch": 40, "tone": "-3", "space": None, "echo": float("nan"), "drive": True,
                            "width": -1, "chop": 1, "reverse": True})
        self.assertEqual(s, {**sound.NEUTRAL, "pitch": 12.0, "tone": -1.0, "width": 0.0})
        self.assertEqual(sound.sanitize("loud"), sound.NEUTRAL)
        self.assertTrue(sound.is_neutral({}))

    def test_pitch_is_varispeed(self) -> None:
        self.assertAlmostEqual(sound.rate({"pitch": 12}), 2.0)
        self.assertAlmostEqual(sound.rate({"pitch": -12}), 0.5)


class Pitch(unittest.TestCase):
    """Pitch moves the tempo: the beat map has to move with the audio."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.song = str(common.loop(96, seconds=16.0, quiet_bars=0))
        cls.plain = pipeline.prep_audio(cls.song)
        cls.up = pipeline.prep_audio(cls.song, sound={"pitch": 5})

    def test_a_neutral_sound_is_the_song_itself(self) -> None:
        self.assertEqual(self.plain["path"], self.plain["source"])
        again = pipeline.prep_audio(self.song, sound=dict(sound.NEUTRAL))
        self.assertEqual(again["path"], self.plain["path"])
        self.assertEqual(again["id"], self.plain["id"])

    def test_the_processed_song_is_shorter_and_faster(self) -> None:
        r = sound.rate({"pitch": 5})
        self.assertNotEqual(self.up["path"], self.song)
        self.assertEqual(self.up["source"], os.path.realpath(self.song))
        self.assertAlmostEqual(media.probe(self.up["path"]).duration, 16.0 / r, delta=0.05)
        self.assertAlmostEqual(self.up["bpm"], round(self.plain["bpm"] * r, 1), delta=0.15)
        np.testing.assert_allclose(self.up["beats"], np.array(self.plain["beats"]) / r, atol=1e-3)

    def test_the_moved_beats_are_where_the_beats_are(self) -> None:
        """Detected afresh on the processed file, the tempo agrees with the moved map."""
        heard = audio_mod.analyze(self.up["path"]).bpm
        self.assertAlmostEqual(heard / self.plain["bpm"], sound.rate({"pitch": 5}), delta=0.04)

    def test_later_stages_load_the_moved_map(self) -> None:
        a = pipeline.load_audio(self.up["path"])
        self.assertAlmostEqual(a.duration, self.up["duration"], places=2)
        self.assertAlmostEqual(a.bpm, self.up["bpm"], places=0)


def make_forge(loop_seconds: float = 8.0, tempo: float = 60.0) -> Path:
    """A Sample Forge library with one exported loop, as Sample Forge itself writes them."""
    data, exports = sampleforge.data_dir(), sampleforge.export_dir()
    shutil.rmtree(data, ignore_errors=True)
    shutil.rmtree(exports, ignore_errors=True)
    data.mkdir(parents=True)
    exports.mkdir(parents=True)
    wav = exports / "slow-prism.wav"
    shutil.copyfile(common.loop(120, seconds=loop_seconds, quiet_bars=0), wav)
    (exports / "notes.txt").write_text("not a loop")
    lib = {"references": [], "samples": [
        {"id": "a1", "name": "Slow Prism", "exports": [{"file": "slow-prism.wav", "seconds": loop_seconds}],
         "recipe": {"tempo": tempo, "beats": int(loop_seconds * tempo / 60), "mood": "haze",
                    "key": {"tonic": 1, "mode": "major"}, "duration": loop_seconds}}]}
    (data / "library.json").write_text(json.dumps(lib))
    return wav


class SampleForge(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.wav = make_forge()
        cls.lib = sampleforge.data_dir() / "library.json"
        cls.before = (cls.lib.read_bytes(), cls.lib.stat().st_mtime_ns)
        cls.info = pipeline.prep_audio(str(cls.wav), loop=sampleforge.info_for(str(cls.wav)))

    def test_exports_are_listed_with_their_recipe(self) -> None:
        items = sampleforge.exports()
        self.assertEqual([it["file"] for it in items], ["slow-prism.wav"])
        it = items[0]
        self.assertEqual((it["name"], it["tempo"], it["mood"], it["key"]), ("Slow Prism", 60.0, "haze", "C♯ major"))
        self.assertAlmostEqual(it["seconds"], 8.0, places=1)

    def test_only_its_own_exports_resolve(self) -> None:
        self.assertEqual(sampleforge.resolve("slow-prism.wav"), self.wav)
        for bad in ("../slow-prism.wav", "/etc/passwd", "notes.txt", "", None, "missing.wav"):
            self.assertIsNone(sampleforge.resolve(bad))
        self.assertIsNone(sampleforge.info_for(self.song_elsewhere()))

    def song_elsewhere(self) -> str:
        return str(common.loop(120, seconds=8.0, quiet_bars=0))

    def test_a_loop_is_repeated_to_fill_the_longest_cut(self) -> None:
        self.assertTrue(self.info["looped"])
        self.assertGreaterEqual(self.info["duration"], 60.0)
        self.assertAlmostEqual(media.probe(self.info["path"]).duration, self.info["duration"], delta=0.05)
        for length, start in self.info["suggested"].items():   # no cut is cut short by the loop
            self.assertLessEqual(start + float(length), self.info["duration"] + 1e-6)

    def test_the_loop_is_cut_on_the_recipe_grid(self) -> None:
        """60 BPM in the recipe, heard as eighth notes: the grid is 120 BPM from 0 s exactly."""
        self.assertEqual(self.info["bpm"], 120.0)
        beats = np.array(self.info["beats"])
        self.assertEqual(beats[0], 0.0)
        np.testing.assert_allclose(np.diff(beats), 0.5, atol=1e-3)
        np.testing.assert_allclose(np.array(self.info["downbeats"]) % 2.0, 0.0, atol=1e-3)

    def test_sample_forge_is_never_written(self) -> None:
        sampleforge.exports()
        sampleforge.info_for(str(self.wav))
        self.assertEqual((self.lib.read_bytes(), self.lib.stat().st_mtime_ns), self.before)
        self.assertEqual(sorted(p.name for p in sampleforge.export_dir().iterdir()), ["notes.txt", "slow-prism.wav"])


class SendToSampleForge(unittest.TestCase):
    """The other direction: DGTLize asks macOS to open the song with Sample Forge. Nothing is
    launched here; the `open` call is captured."""

    def setUp(self) -> None:
        self.calls: list[list[str]] = []
        self.code = 0

        def fake_run(args, **kw):
            self.calls.append(list(args))
            return subprocess.CompletedProcess(args, self.code, b"", b"")

        patcher = mock.patch.object(sampleforge.subprocess, "run", side_effect=fake_run)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.song = common.loop(120, seconds=8.0, quiet_bars=0)

    def test_the_song_goes_as_its_own_argument(self) -> None:
        self.assertTrue(sampleforge.open_app(str(self.song)))
        self.assertEqual(self.calls, [["/usr/bin/open", "-b", "io.dgtl.sample-forge", os.path.realpath(self.song)]])

    def test_no_song_just_opens_it(self) -> None:
        sampleforge.open_app(None)
        sampleforge.open_app(str(common.ROOT / "gone.wav"))
        self.assertEqual(self.calls, [["/usr/bin/open", "-b", "io.dgtl.sample-forge"]] * 2)

    def test_a_test_build_can_stand_in(self) -> None:
        with mock.patch.dict(os.environ, {"SAMPLE_FORGE_BUNDLE_ID": "io.dgtl.sample-forge.test"}):
            sampleforge.open_app(str(self.song))
        self.assertEqual(self.calls[0][2], "io.dgtl.sample-forge.test")

    def test_not_installed_is_false(self) -> None:
        self.code = 1
        self.assertFalse(sampleforge.open_app(str(self.song)))

    def test_the_route_sends_the_song_as_chosen(self) -> None:
        """Through the server: the song the owner chose, not the processed copy, and only for
        a request that passes DGTLize's guard."""
        session = server.Session()
        httpd = server.Server(("127.0.0.1", 0), server.Handler)
        port = httpd.server_address[1]
        server.Handler.session, server.Handler.port = session, port
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        self.addCleanup(lambda: (httpd.shutdown(), httpd.server_close(), session.shutdown()))

        def post(headers: dict) -> tuple[int, dict]:
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=30)
            conn.request("POST", "/api/sampleforge/open", body=b"{}",
                         headers={"Host": f"127.0.0.1:{port}", "Content-Type": "application/json", **headers})
            r = conn.getresponse()
            body = json.loads(r.read() or b"{}")
            conn.close()
            return r.status, body

        processed = common.ROOT / "processed.wav"
        shutil.copyfile(self.song, processed)
        with session.lock:
            session.audio = {"id": "x", "path": str(processed), "source": str(self.song), "name": self.song.name,
                             "status": "ready", "error": None}
        status, _ = post({})   # a web page can't add the header
        self.assertEqual(status, 403)
        self.assertEqual(self.calls, [])
        status, body = post({"X-DGTLize": "1"})
        self.assertEqual((status, body), (200, {"ok": True, "sent": True}))
        self.assertEqual(self.calls[-1][-1], os.path.realpath(self.song))
        self.code = 1
        status, _ = post({"X-DGTLize": "1"})
        self.assertEqual(status, 404)
        with session.lock:
            session.audio = None


class Session(unittest.TestCase):
    """Through the app's session: choosing a loop, changing the sound, exporting with it."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.wav = make_forge()
        cls.session = server.Session()

    def wait_ready(self) -> dict:
        for _ in range(600):
            a = self.session.audio
            if a and a.get("status") in ("ready", "error"):
                return a
            time.sleep(0.05)
        self.fail("the song never got ready")

    def test_choosing_a_loop_and_moving_the_pitch(self) -> None:
        s = self.session
        s.set_audio(str(self.wav))
        a = self.wait_ready()
        self.assertEqual(a["status"], "ready", a.get("error"))
        self.assertTrue(a["looped"])
        self.assertEqual(a["source"], os.path.realpath(self.wav))
        s.update_settings({"audio_start": 8.0})
        s.update_settings({"sound": {"pitch": 12}})
        self.assertAlmostEqual(s.settings["audio_start"], 4.0, places=2)   # the same moment, twice as soon
        a = self.wait_ready()
        self.assertEqual(a["status"], "ready", a.get("error"))
        self.assertEqual(a["bpm"], 240.0)
        self.assertEqual(s.settings["sound"]["pitch"], 12.0)
        s.update_settings({"sound": {"pitch": 0, "tone": "x"}})
        self.assertEqual(s.settings["sound"], sound.NEUTRAL)
        with self.assertRaises(server.ApiError):
            s.update_settings({"sound": "loud"})

    @classmethod
    def tearDownClass(cls) -> None:
        cls.session.remove_audio()
        cls.session.save()


def wait_ready(session: server.Session, test: unittest.TestCase) -> dict:
    for _ in range(600):
        a = session.audio
        if a and a.get("status") in ("ready", "error") and a.get("id"):
            return a
        time.sleep(0.05)
    test.fail("the song never got ready")


class Relaunch(unittest.TestCase):
    """Quit and reopen: the saved sound is applied to the saved song before anything plays."""

    def test_the_sound_survives_a_relaunch(self) -> None:
        wav = make_forge()
        first = server.Session()
        first.set_audio(str(wav))
        wait_ready(first, self)
        first.update_settings({"sound": {"pitch": 12}})
        a = wait_ready(first, self)
        self.assertEqual(a["bpm"], 240.0)
        first.save()

        second = server.Session()
        self.assertEqual(second.settings["sound"]["pitch"], 12.0)
        a = wait_ready(second, self)
        self.assertEqual(a["status"], "ready", a.get("error"))
        self.assertNotEqual(a["path"], a["source"])
        self.assertEqual(a["source"], os.path.realpath(wav))
        self.assertEqual(a["bpm"], 240.0)
        self.assertTrue(a["looped"])
        for s in (first, second):
            s.remove_audio()
            s.update_settings({"sound": dict(sound.NEUTRAL)})
            s.save()


class Export(unittest.TestCase):
    """The timelines can't point into the cache: an export carries its own copy of the song."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.song = str(common.loop(124, seconds=20.0))
        cls.sound = {"pitch": -2, "space": 0.3}
        info = pipeline.prep_audio(cls.song, sound=cls.sound)
        clips = []
        for path in common.clip_set(4):
            meta = pipeline.prep_clip(str(path))
            clips.append({"id": meta["id"], "path": meta["path"], "start": meta["suggested_start"]})
        out = common.ROOT / "sound-draft"
        pipeline.run_draft({"kind": "draft", "pace": "flow", "audio": info["path"], "source": cls.song,
                            "sound": cls.sound, "length": 10.0, "variations": 1, "overlay": False,
                            "seed": 3, "clips": clips, "out_dir": str(out)}, lambda e: None)
        cls.export = pipeline.run_export({"kind": "export", "pace": "flow", "audio": info["path"],
                                          "source": cls.song, "sound": cls.sound, "overlay": False,
                                          "clips": clips, "draft_dir": str(out), "variations": [1]},
                                         lambda e: None)
        cls.folder = Path(cls.export["folder"])
        cls.manifest = json.loads((cls.folder / "manifest.json").read_text())

    def test_the_processed_song_is_copied_into_the_export(self) -> None:
        copies = list(self.folder.glob("* (DGTLize sound).wav"))
        self.assertEqual(len(copies), 1)
        self.assertIn(str(copies[0]), self.export["files"])
        otio = next(self.folder.glob("*.otio")).read_text()
        self.assertIn(copies[0].name, otio)
        self.assertNotIn(str(pipeline.paths.cache_dir()), otio)

    def test_the_manifest_names_the_song_and_its_sound(self) -> None:
        self.assertEqual(self.manifest["audio"], self.song)
        self.assertEqual(self.manifest["sound"], sound.sanitize(self.sound))
        self.assertTrue(self.manifest["song_file"].endswith("(DGTLize sound).wav"))


if __name__ == "__main__":
    unittest.main()
