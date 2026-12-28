"""Found footage: what may be used, where it may come from, and what is kept of it. A small library runs
here in place of the real ones, answering in the shapes they were seen to answer in on 2026-12-27."""

from __future__ import annotations

import json
import os
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock
from urllib.parse import parse_qs, unquote, urlsplit

import common
from dgtlize import clipvault, media, paths, server, transition
from dgtlize.footage import FootageError, grab, library, net, sources, youtube

PD = "http://creativecommons.org/licenses/publicdomain/"
JPG = b"\xff\xd8\xff\xe0" + b"0" * 200


class Library(BaseHTTPRequestHandler):
    """The Internet Archive, NASA and Wikimedia Commons, at one small address."""
    film: Path
    squeezed: Path
    base = ""
    asked: list[str] = []

    def log_message(self, *a) -> None: ...

    def out(self, body, kind: str = "application/json", code: int = 200, **head) -> None:
        body = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        for k, v in {"Content-Type": kind, "Content-Length": str(len(body)), **{k.replace("_", "-"): v for k, v in head.items()}}.items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                pass

    def file(self, f: Path) -> None:
        data, r = f.read_bytes(), self.headers.get("Range")
        if not r:
            return self.out(data, "video/mp4", Accept_Ranges="bytes")
        a, _, b = r.removeprefix("bytes=").partition("-")
        lo, hi = int(a), min(int(b) if b else len(data) - 1, len(data) - 1)
        self.out(data[lo:hi + 1], "video/mp4", 206, Accept_Ranges="bytes", Content_Range=f"bytes {lo}-{hi}/{len(data)}")

    def do_GET(self) -> None:
        u = urlsplit(self.path)
        q, p = {k: v[0] for k, v in parse_qs(u.query).items()}, unquote(u.path)
        type(self).asked.append(self.path)
        if p == "/advancedsearch.php":
            if "mustbreak" in q["q"]:
                return self.out({"error": "[RADIO_SILENCE] nope"})
            rows = [{"identifier": "duck", "title": "Duck and Cover", "creator": "Archer Productions, Inc.", "date": "1951-01-01T00:00:00Z", "licenseurl": PD, "runtime": "9:15"},
                    {"identifier": "cat", "title": ["Cat"], "creator": ["A", "B"], "year": 1960, "licenseurl": "http://creativecommons.org/licenses/by-nc/3.0/"}, {"identifier": "dog", "title": "Dog"}]
            return self.out({"response": {"numFound": 40, "docs": rows}})
        if p == "/metadata/duck":
            files = [{"name": "Duck.mpeg", "source": "original", "length": "12.02", "width": "720", "height": "480", "size": "9000000"},
                     {"name": "Duck.mp4", "source": "derivative", "original": "Duck.mpeg", "length": "12.0", "width": "640", "height": "480", "size": "3000000"},
                     {"name": "Duck_512kb.mp4", "source": "derivative", "original": "Duck.mpeg", "length": "12.0", "width": "320", "height": "240", "size": "900000"},
                     {"name": "Duck.thumbs/Duck_000001.jpg", "source": "derivative", "original": "Duck.mpeg"}, {"name": "Duck.thumbs/Duck_000006.jpg", "source": "derivative", "original": "Duck.mpeg"},
                     {"name": "Reel two.mp4", "source": "original", "length": "30", "width": "640", "height": "480", "size": "100"}, {"name": "duck_meta.xml", "source": "original"}]
            return self.out({"metadata": {"identifier": "duck", "title": "Duck and Cover", "creator": "Archer Productions, Inc.", "date": "1951", "licenseurl": PD, "description": "<p>A turtle &amp; a <b>monkey</b>.</p>"}, "files": files})
        if p == "/metadata/dark":
            return self.out({"is_dark": True, "metadata": {"identifier": "dark"}})
        if p == "/metadata/kept":
            return self.out({"metadata": {"title": "Kept", "licenseurl": "http://creativecommons.org/licenses/by-nd/4.0/"}, "files": [{"name": "a.mp4", "length": "9"}]})
        if p.endswith(".jpg") or p.startswith("/services/img/"):
            return self.out(JPG, "image/jpeg")
        if p in ("/download/duck/Duck.mp4", "/download/duck/Duck_512kb.mp4"):
            return self.file(self.squeezed)
        if p == "/search":
            data = {"nasa_id": "NIGHT 1", "title": "Earth at Night", "media_type": "video", "date_created": "2017-04-12T00:00:00Z", "secondary_creator": "A Person", "description": "Lights."}
            return self.out({"collection": {"metadata": {"total_hits": 1}, "items": [{"data": [data], "links": [{"href": f"{self.base}/n~thumb.jpg"}, {"href": f"{self.base}/n~small.jpg"}]}]}})
        if p == "/asset/NIGHT 1":
            return self.out({"collection": {"items": [{"href": f"{self.base}/film/NIGHT 1~{w}.mp4"} for w in ("orig", "large", "mobile", "preview")] + [{"href": f"{self.base}/film/NIGHT 1.vtt"}]}})
        if p.startswith("/film/"):
            return self.file(self.film)
        if p == "/w/api.php":
            if q.get("gsrsearch", "").endswith("busy"):
                return self.out({"error": {"code": "cirrussearch-too-busy-error", "info": "busy"}})
            def one(title: str, lic: str, url: str, **more) -> dict:
                meta = {"LicenseShortName": {"value": lic}, "LicenseUrl": {"value": url}, "Artist": {"value": '<a href="x">Super&amp;bass</a>'}, "DateTimeOriginal": {"value": "Taken on 30 September 2019"}, **more}
                return {"title": f"File:{title}", "videoinfo": [{"mime": "video/webm", "url": f"{self.base}/film/whole.webm", "width": 3840, "height": 2160, "duration": 6.0, "thumburl": f"{self.base}/w.jpg", "extmetadata": meta,
                                                                 "derivatives": [{"src": f"{self.base}/film/{h}.vp9.webm", "width": w, "height": h} for w, h in ((426, 240), (1920, 1080), (3840, 2160))]}]}
            if "titles" in q and q["titles"] != "File:A1.webm":
                return self.out({"query": {"pages": [{"title": q["titles"], "missing": True}]}})
            pages = [one("A1.webm", "CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0"), one("No.webm", "CC BY-NC 4.0", "https://creativecommons.org/licenses/by-nc/4.0"), one("Fair.webm", "Fair use", ""),
                     one("Mark.webm", "Public domain", "", Restrictions={"value": "trademarked"})]
            return self.out({"query": {"pages": pages[:1] if "titles" in q else pages}, "continue": {"gcmcontinue": "file|2"}})
        if p == "/away":
            return self.out(b"", code=302, Location="https://example.com/film.mp4")
        if p == "/slow":
            return self.out(b"", code=429)
        self.out(b"", code=404)

    do_HEAD = do_GET


class Bench(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), Library)
        cls.base = Library.base = f"http://127.0.0.1:{cls.httpd.server_address[1]}"
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        cls.patches = [mock.patch.dict(os.environ, {"DGTLIZE_FOOTAGE_TEST": cls.base}), mock.patch.dict(sources.BASE, {k: cls.base for k in sources.BASE})]
        for p in cls.patches:
            p.start()
        Library.film = common.moving("pan-left", seed=5, seconds=6.0)
        Library.squeezed = common.MEDIA / "squeezed.mp4"          # 640x480 stored as 368x480, with nothing in the file to say so
        media.run([paths.ffmpeg(), "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=368x480:r=23.56:d=12", "-f", "lavfi", "-i", "sine=d=12", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-g", "24", "-c:a", "aac", "-shortest",
                   "-movflags", "+faststart", str(Library.squeezed)])

    @classmethod
    def tearDownClass(cls) -> None:
        for p in cls.patches:
            p.stop()
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def say(self, *a) -> None: ...


class Footage(Bench):
    # -- what may be used ----------------------------------------------------------------------------

    def test_only_licences_that_allow_it(self) -> None:
        free = {(PD, ""): "pd", ("http://creativecommons.org/publicdomain/zero/1.0/", ""): "cc0", ("https://creativecommons.org/publicdomain/mark/1.0/", ""): "pd", ("http://creativecommons.org/licenses/by/3.0/us/", ""): "by",
                ("https://creativecommons.org/licenses/by-sa/4.0", "CC BY-SA 4.0"): "by-sa", ("", "CC BY 2.5"): "by", ("", "Public domain"): "pd", ("", "CC0"): "cc0", ("", "PD-USGov"): "pd"}
        for (url, name), key in free.items():
            with self.subTest(url=url, name=name):
                self.assertEqual(sources.licence(name, url)["key"], key)
        for url, name in (("http://creativecommons.org/licenses/by-nc/3.0/", ""), ("https://creativecommons.org/licenses/by-nd/4.0/", ""), ("http://creativecommons.org/licenses/by-nc-sa/4.0/", ""), ("", "CC BY-NC-ND 4.0"), ("", "Fair use"), ("", ""),
                          ("https://example.com/terms", "All rights reserved"), ("", "GFDL")):
            with self.subTest(url=url, name=name):
                self.assertIsNone(sources.licence(name, url))

    def test_only_the_listed_hosts_over_https(self) -> None:
        with mock.patch.dict(os.environ):
            del os.environ["DGTLIZE_FOOTAGE_TEST"]
            for u in ("https://archive.org/x", "https://ia800.us.archive.org/1/x.mp4", "https://images-assets.nasa.gov/a", "https://upload.wikimedia.org/a"):
                self.assertTrue(net.allowed(u), u)
            for u in ("http://archive.org/x", "https://archive.org.evil.example/x", "https://notarchive.org/x", "https://127.0.0.1/x", "http://127.0.0.1:8000/x", "file:///etc/passwd", "https://me@archive.org/x", "https://archive.org:8443/x", "https://www.nasa.gov/x"):
                self.assertFalse(net.allowed(u), u)
        with self.assertRaisesRegex(FootageError, "somewhere else"):
            net.fetch(f"{self.base}/away")
        with self.assertRaisesRegex(FootageError, "pause"):
            net.fetch(f"{self.base}/slow")
        self.assertEqual(net.secure("http://images-assets.nasa.gov/a b.mp4"), "https://images-assets.nasa.gov/a b.mp4")

    # -- the three libraries ------------------------------------------------------------------------------

    def test_the_archive(self) -> None:
        got = sources.search("archive", "noir", 'dark "city" AND (NOT rain)')
        self.assertEqual([x["id"] for x in got["items"]], ["duck"], "one is non-commercial and one says nothing")
        self.assertEqual((got["items"][0]["year"], got["items"][0]["seconds"], got["total"], got["after"]), ("1951", 555.0, 40, "2"))
        asked = parse_qs(urlsplit(Library.asked[-1]).query)["q"][0]
        self.assertIn("collection:Film_Noir", asked)
        self.assertTrue(asked.endswith("(dark city and not rain)"), asked)
        with self.assertRaisesRegex(FootageError, "fewer words"):
            sources.search("archive", "", "mustbreak")
        film = sources.item("archive", "duck")
        self.assertEqual([(r["name"], r["width"], round(r["shape"], 2), sorted(r["pictures"])) for r in film["reels"]], [("Duck", 640, 1.33, [1, 6]), ("Reel two", 640, 1.33, [])])
        self.assertTrue(film["reels"][0]["url"].endswith("Duck.mp4") and film["reels"][0]["light"].endswith("Duck_512kb.mp4"))
        self.assertEqual(film["about"], "A turtle & a monkey .")
        self.assertEqual(film["credit"], "“Duck and Cover” by Archer Productions, Inc., Internet Archive. Public domain. https://archive.org/details/duck")
        for iid, why in (("dark", "taken that film down"), ("kept", "isn't marked as free")):
            with self.assertRaisesRegex(FootageError, why):
                sources.item("archive", iid)
        with self.assertRaises(FootageError):
            sources.item("archive", "../../etc")
        self.assertNotIn(self.base, json.dumps(sources.public(film)), "the page never sees where a film comes from")

    def test_nasa(self) -> None:
        got = sources.search("nasa", "", "earth")
        self.assertEqual((got["items"][0]["id"], got["items"][0]["year"], got["after"]), ("NIGHT 1", "2017", None))
        film = sources.item("nasa", "NIGHT 1")
        self.assertTrue(film["reels"][0]["url"].endswith("/film/NIGHT%201~orig.mp4"))
        self.assertTrue(film["reels"][0]["light"].endswith("~mobile.mp4"))
        self.assertAlmostEqual(grab.length(film["reels"][0]), 6.0, delta=0.2)
        self.assertTrue(film["licence"]["credit"])

    def test_wikimedia(self) -> None:
        got = sources.search("commons", "timelapse")
        self.assertEqual([x["id"] for x in got["items"]], ["A1.webm", "Mark.webm"])
        self.assertEqual((got["items"][0]["by"], got["items"][0]["year"], got["after"]), ("Super&bass", "2019", "file|2"))
        self.assertIn("careful", got["items"][1])
        self.assertEqual([x["id"] for x in sources.search("commons", "timelapse", pd=True)["items"]], ["Mark.webm"])
        film = sources.item("commons", "A1.webm")
        self.assertTrue(film["reels"][0]["url"].endswith("1080.vp9.webm"), "Wikimedia's own copy, not the original it holds back")
        self.assertTrue(film["reels"][0]["light"].endswith("240.vp9.webm"))
        with self.assertRaisesRegex(FootageError, "shelves still work"):
            sources.search("commons", "", "busy")
        with self.assertRaisesRegex(FootageError, "no longer"):
            sources.item("commons", "Gone.webm")

    def test_unknown_places_are_refused(self) -> None:
        for source, shelf in (("ebay", ""), ("archive", "nope")):
            with self.assertRaises(FootageError):
                sources.search(source, shelf)
        for source in sources.NAMES:
            self.assertTrue(all(s["id"] and s["name"] for s in sources.SHELVES[source]))

    # -- a clip ---------------------------------------------------------------------------------------------------

    def test_the_true_shape_of_an_old_transfer(self) -> None:
        self.assertEqual(grab.size(368, 480, 1.0), (640, 480))
        self.assertEqual(grab.size(720, 480, 8 / 9), (640, 480))
        self.assertEqual(grab.size(400, 480, 0, 4 / 3), (640, 480))
        self.assertEqual(grab.size(1920, 1080, 1.0, 16 / 9), (1920, 1080))
        self.assertEqual(grab.size(1080, 1920, 1.0), (1080, 1920))
        self.assertEqual(grab.size(7680, 4320, 1.0), (3840, 2160))
        for got, want in ((29.97, 30000 / 1001), (23.56, 24000 / 1001), (18, 24.0), (25, 25.0), (59.94, 60000 / 1001), (0, 24.0), (30, 30.0)):
            self.assertAlmostEqual(grab.rate(got), want, places=3, msg=str(got))

    def test_the_stretch_starts_just_before_the_moment(self) -> None:
        self.assertEqual(grab.span(100, 4000), (98.0, grab.LONG))
        self.assertEqual(grab.span(1, 4000), (0.0, grab.LONG))
        self.assertEqual(grab.span(3999, 4000), (4000 - grab.LONG, grab.LONG))
        self.assertEqual(grab.span(20, 30), (0.0, 30))

    def test_from_a_film_to_a_clip_with_its_credit(self) -> None:
        film = {"source": "archive", "id": "duck", "reel": 0}
        s = grab.stretch({**film, "at": 5.0}, self.say)
        self.assertEqual((s["width"], s["height"], s["from"]), (640, 480, 0.0))
        self.assertTrue(grab.stretch_file(s["key"]).with_suffix(".jpg").is_file())
        before = len(Library.asked)
        grab.stretch({**film, "at": 6.0}, self.say)
        self.assertFalse([x for x in Library.asked[before:] if "/download/" in x], "the same stretch isn't fetched twice")
        out = Path(grab.keep({**film, "key": s["key"], "in": 2.0, "out": 5.0}, self.say)["file"])
        p = media.probe(out)
        self.assertEqual((p.width, p.height, p.codec, p.has_audio), (640, 480, "h264", True))
        self.assertAlmostEqual(p.duration, 3.0, delta=0.12)
        self.assertEqual(out.parent, library.folder() / "Internet Archive")
        self.assertEqual(library.about(out)["from"], 2.0)
        again = Path(grab.keep({**film, "key": s["key"], "in": 2.0, "out": 5.0}, self.say)["file"])
        self.assertNotEqual(out, again, "a clip is never written over")
        moved = common.ROOT / "moved.mp4"
        moved.write_bytes(out.read_bytes())
        self.assertEqual(library.about(moved)["credit"], library.about(out)["credit"], "the credit goes with the file")
        self.assertIsNone(library.about(Library.film))
        self.assertIn(str(out), [r["path"] for r in library.listing()])
        self.assertFalse([f for f in library.folder().rglob("*") if ".part" in f.name])
        self.assertTrue(grab.saved_still(out).read_bytes().startswith(b"\xff\xd8\xff"))
        with self.assertRaisesRegex(FootageError, "fetched again"):
            grab.keep({**film, "key": "0" * 20, "in": 0, "out": 1}, self.say)

        # a video made with it says who to credit; one made without says nothing
        side = {"path": str(out), "point": 2.0}
        with mock.patch.dict(transition.FORMATS, {"9:16": (216, 384)}):
            res = transition.run_job({"a": side, "b": {"path": str(Library.film), "point": 0.0}, "lead": 0.5, "tail": 0.5, "style": "xray", "project": "Credits"}, lambda e: None)
        said = Path(res["video"]).with_name(f"{Path(res['video']).stem} credits.txt").read_text()
        self.assertIn("Archer Productions", said)
        self.assertIsNone(library.write_credits([str(Library.film)], common.ROOT / "none.txt"))
        self.assertFalse((common.ROOT / "none.txt").exists())

    def test_pictures(self) -> None:
        self.assertEqual(grab.still("archive", "duck").read_bytes(), JPG)
        self.assertEqual(grab.still("archive", "duck", 0, 6).read_bytes(), JPG, "the library's own picture of that moment")
        self.assertTrue(grab.still("archive", "duck", 0, 3.0).read_bytes().startswith(b"\xff\xd8\xff"), "or a frame of the film")
        with self.assertRaises(FootageError):
            grab.still("archive", "duck", 9, 0)
        with self.assertRaisesRegex(FootageError, "wasn't a picture"):
            grab._write(common.ROOT / "x.jpg", b"<html>")

    def test_the_cache_stays_small(self) -> None:
        d = net.folder()
        for i in range(4):
            f = d / f"still-old{i}.jpg"
            f.write_bytes(b"0" * 1000)
            os.utime(f, (i, i))
        size = sum(f.stat().st_size for f in d.iterdir())
        net.tidy(size - 1500)
        self.assertEqual([(d / f"still-old{i}.jpg").exists() for i in range(4)], [False, False, True, True])

    # -- ClipVault ----------------------------------------------------------------------------------------------------

    def test_clipvault_is_told_once(self) -> None:
        for f in library.waiting():
            Path(f).unlink(), Path(f).with_suffix(".json").unlink()
        made = common.ROOT / "made.mp4"
        made.write_bytes(b"0")
        info = library.facts("NASA", "A / B: “C”", "", sources.PD, "https://x", "credit")
        clip = str(library.shelve(made, info, "A / B: “C”"))
        self.assertTrue(clip.endswith("/NASA/A B C.mp4"), clip)
        calls: list = []
        def fake(**more):
            return mock.patch.multiple(clipvault, **{"api_up": lambda: True, "db_ready": lambda: True, "add_folder": lambda p, n: calls.append(("add", p)), "scan": lambda p: calls.append(("scan", p)) or "job", "scanning": lambda j: False,
                                                     "lookup": lambda ps: {p: {} for p in ps}, **more})
        with fake(api_up=lambda: False):
            self.assertEqual(library.push(), "closed")
        with fake(api_up=lambda: False, db_ready=lambda: False):
            self.assertEqual(library.push(), "none")
        with fake(scan=lambda p: None):
            self.assertEqual(library.push(), "busy", "it is still reading; ask again later")
        with fake(lookup=lambda ps: {}):
            self.assertEqual(library.push(), "busy")
        self.assertEqual(library.waiting(), [clip])
        calls.clear()
        with fake():
            self.assertEqual(library.push(), "in")
            self.assertEqual(calls, [("add", str(library.folder())), ("scan", str(library.folder()))])
            self.assertEqual((library.push(), library.waiting(), len(calls)), ("in", [], 2), "a clip taken out of ClipVault isn't put back")

    # -- YouTube ---------------------------------------------------------------------------------------------------------

    def test_a_link_is_one_video_or_nothing(self) -> None:
        for t in ("https://www.youtube.com/watch?v=SkVqJ1SGeL0", "youtu.be/SkVqJ1SGeL0?si=x&t=3", "https://m.youtube.com/watch?list=PL1&v=SkVqJ1SGeL0", "https://youtube.com/shorts/SkVqJ1SGeL0?feature=share", " https://music.youtube.com/watch?v=SkVqJ1SGeL0 ",
                  "https://www.youtube.com/embed/SkVqJ1SGeL0", "https://www.youtube.com/live/SkVqJ1SGeL0"):
            self.assertEqual(youtube.video_id(t), "SkVqJ1SGeL0", t)
        for t in ("", "https://youtube.com/playlist?list=PL1", "https://youtube.com.evil.example/watch?v=SkVqJ1SGeL0", "https://evil.example/?u=youtube.com/watch?v=SkVqJ1SGeL0", "file:///etc/passwd", "https://a@youtube.com/watch?v=SkVqJ1SGeL0",
                  "https://youtube.com:99999/watch?v=SkVqJ1SGeL0", "https://youtube.com/watch?v=--exec=ls", "https://youtu.be/SkVqJ1SGeL0 --exec", "https://youtube.com/@someone", "x" * 600, None):
            with self.assertRaises(FootageError, msg=str(t)):
                youtube.video_id(t)
        self.assertEqual(youtube.address("SkVqJ1SGeL0"), "https://www.youtube.com/watch?v=SkVqJ1SGeL0")

    def test_what_the_downloader_is_asked_for(self) -> None:
        o = youtube._options()
        self.assertTrue(o["noplaylist"] and o["allowed_extractors"] == ["youtube"] and "outtmpl" not in o)
        self.assertFalse([k for k in o if "cookie" in k or "password" in k or "username" in k], "nobody's account is ever used")
        self.assertTrue((Path(o["ffmpeg_location"]) / Path(paths.ffmpeg()).name).exists())
        for info, why in (({"is_live": True}, "live"), ({"live_status": "is_upcoming"}, "live"), ({"duration": youtube.LONGEST + 60}, "limit")):
            with self.assertRaisesRegex(FootageError, why):
                youtube._refuse(info)
        youtube._refuse({"duration": 60, "live_status": "was_live"})
        f = youtube._facts({"id": "SkVqJ1SGeL0", "title": "A film", "channel": "Someone"})
        self.assertEqual((f["licence"]["key"], f["careful"]), ("youtube", youtube.NOTE))
        f = youtube._facts({"id": "SkVqJ1SGeL0", "title": "A film", "channel": "Someone", "license": "Creative Commons Attribution license (reuse allowed)"})
        self.assertEqual((f["licence"]["key"], "careful" in f), ("by", False))
        for said, means in (("ERROR: [youtube] SkVqJ1SGeL0: Private video. Sign in if you've been granted access", "private"), ("ERROR: [youtube] x: Sign in to confirm your age", "signed in"), ("ERROR: unable to download video data: HTTP Error 403: Forbidden", "Update the downloader"),
                            ("ERROR: Unable to download webpage: <urlopen error [Errno 8] nodename nor servname provided>", "internet connection")):
            self.assertIn(means, youtube.explain(said))
        with mock.patch.dict(os.environ, {"DGTLIZE_SELF_CONTAINED": "1"}):
            self.assertEqual(youtube.state()["state"], "off")
            with self.assertRaises(FootageError):
                youtube.look("SkVqJ1SGeL0")
            with self.assertRaises(FootageError):
                youtube.update({}, self.say)

    def test_a_download_becomes_a_clip(self) -> None:
        def ask(vid: str, options: dict, download: bool) -> dict:
            self.assertTrue(download)
            Path(options["outtmpl"].replace("%(id)s.%(ext)s", f"{vid}.mp4")).write_bytes(Library.film.read_bytes())
            options["progress_hooks"][0]({"status": "downloading", "downloaded_bytes": 5, "total_bytes": 10, "info_dict": {"vcodec": "h264"}})
            return {"id": vid, "title": "My video", "channel": "Me"}
        said: list = []
        with mock.patch.object(youtube, "_ask", ask):
            out = Path(youtube.get({"id": "SkVqJ1SGeL0"}, lambda *a: said.append(a))["file"])
        self.assertIn(("get", "Downloading the video", 0.46), said)
        self.assertEqual((out.parent.name, out.name), ("YouTube", "My video.mp4"))
        self.assertEqual(youtube.saved("SkVqJ1SGeL0"), str(out))
        self.assertIn("watch?v=SkVqJ1SGeL0", library.about(out)["credit"])
        self.assertFalse(list(library.workshop().iterdir()), "nothing half-made is left")


class Window(Bench):
    """The same library, through the server the window talks to. Workers are real processes here."""

    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()
        cls.session = common.session()
        cls.web = server.Server(("127.0.0.1", 0), server.Handler)
        server.Handler.session, server.Handler.port = cls.session, cls.web.server_address[1]
        threading.Thread(target=cls.web.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.web.shutdown()
        cls.web.server_close()
        cls.session.shutdown()
        super().tearDownClass()

    def call(self, method: str, path: str, body=None):
        import http.client
        c = http.client.HTTPConnection("127.0.0.1", server.Handler.port, timeout=30)
        c.request(method, path, None if body is None else json.dumps(body), {"X-DGTLize": "1", "Content-Type": "application/json"})
        r = c.getresponse()
        data = r.read()
        c.close()
        return r.status, json.loads(data) if "json" in (r.getheader("Content-Type") or "") else data

    def until(self, find, most: float = 60.0) -> dict:
        end = time.time() + most
        while time.time() < end:
            x = find(self.call("GET", "/api/state")[1]["footage"])
            if x and x["state"] not in ("waiting", "running"):
                return x
            time.sleep(0.1)
        self.fail("it never finished")

    def test_the_window_can_only_name_things(self) -> None:
        for path in ("/api/footage/search?source=ebay", "/api/footage/film?source=archive&id=../x", "/api/footage/picture?source=archive&id=http://evil.example"):
            self.assertEqual(self.call("GET", path)[0], 400, path)
        self.assertEqual(self.call("GET", "/api/footage/stretch/" + "0" * 20 + ".mp4")[0], 404)
        self.assertEqual(self.call("GET", "/api/footage/saved?path=/etc/hosts")[0], 404)
        self.assertEqual(self.call("POST", "/api/footage/add", {"paths": [str(Library.film)]})[0], 404, "only clips it saved itself")
        self.assertEqual(self.call("POST", "/api/footage/keep", {"key": "../../x"})[0], 400)
        self.assertEqual(self.call("POST", "/api/footage/youtube", {"id": "--exec"})[0], 400)
        self.assertEqual(self.call("POST", "/api/footage/link", {"url": "https://evil.example"})[0], 400)

    def test_looking_and_keeping_beside_a_render(self) -> None:
        blocker = mock.Mock(state="running")
        blocker.view.return_value = {"id": "x", "kind": "draft", "state": "running"}
        self.session.job = blocker                         # a render has the one job slot; footage doesn't wait for it
        try:
            film = {"source": "commons", "id": "A1.webm", "reel": 0}
            code, asked = self.call("POST", "/api/footage/stretch", {**film, "at": 0})
            self.assertEqual(code, 200, asked)
            look = self.until(lambda f: f["look"] if f["look"] and f["look"]["id"] == asked["id"] else None)
            self.assertEqual((look["state"], look["film"]), ("done", film), look)
            key = look["stretch"]["key"]
            self.assertEqual(self.call("GET", f"/api/footage/stretch/{key}.jpg")[0], 200)
            line = [self.call("POST", "/api/footage/keep", {**film, "key": key, "in": i, "out": i + 1.5, "title": f"clip {i}"})[1] for i in (0, 2)]
            twice = self.call("POST", "/api/footage/keep", {**film, "key": key, "in": 2, "out": 3.5, "title": "clip 2"})[1]
            self.assertEqual(twice["id"], line[1]["id"], "pressing Save twice saves once")
            done = [self.until(lambda f, i=x["id"]: next((y for y in f["fetches"] if y["id"] == i), None)) for x in line]
            self.assertEqual([d["state"] for d in done], ["done", "done"], done)
            self.assertIn("CC BY-SA 4.0", library.about(done[0]["file"])["credit"])
            self.assertEqual(self.call("POST", "/api/footage/add", {"paths": [d["file"] for d in done]})[1]["added"], 2)
            self.assertEqual(len(self.call("GET", "/api/footage")[1]["saved"]), len(library.listing()))
            self.assertEqual(self.call("DELETE", f"/api/footage/line/{line[0]['id']}")[0], 200)
            self.assertEqual(self.call("DELETE", f"/api/footage/line/{line[0]['id']}")[0], 400)
        finally:
            self.session.job = None

    def test_a_film_that_will_not_come_says_so(self) -> None:
        asked = self.call("POST", "/api/footage/stretch", {"source": "archive", "id": "dark", "reel": 0, "at": 0})[1]
        look = self.until(lambda f: f["look"] if f["look"]["id"] == asked["id"] else None)
        self.assertEqual((look["state"], look["error"]), ("error", "The Internet Archive has taken that film down."))


if __name__ == "__main__":
    unittest.main()
