"""The local server: who it answers, what it serves, and the session it keeps."""

from __future__ import annotations

import http.client
import json
import threading
import time
import unittest

import common
from dgtlize import paths, server


class Server(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.session = common.session()
        cls.httpd = server.Server(("127.0.0.1", 0), server.Handler)
        cls.port = cls.httpd.server_address[1]
        server.Handler.session, server.Handler.port = cls.session, cls.port
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        cls.clips = [str(p) for p in common.clip_set(3)]
        cls.song = str(common.loop(120, seconds=20.0))

    @classmethod
    def tearDownClass(cls) -> None:
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.session.shutdown()

    def call(self, method: str, path: str, body=None, headers: dict | None = None,
             host: str | None = None) -> tuple[int, dict, bytes]:
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        h = {"Host": host or f"127.0.0.1:{self.port}"}
        if method not in ("GET", "HEAD"):
            h["X-DGTLize"] = "1"
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            h["Content-Type"] = "application/json"
        h.update(headers or {})
        conn.request(method, path, body=data, headers=h)
        r = conn.getresponse()
        out = r.read()
        conn.close()
        return r.status, dict(r.getheaders()), out

    def json(self, method: str, path: str, body=None) -> dict:
        status, _, out = self.call(method, path, body)
        self.assertLess(status, 400, out)
        return json.loads(out)

    def wait_ready(self, timeout: float = 120.0) -> dict:
        end = time.time() + timeout
        while time.time() < end:
            s = self.json("GET", "/api/state")
            if s["clips"] and all(c["status"] == "ready" for c in s["clips"]) \
                    and s["audio"] and s["audio"]["status"] == "ready":
                return s
            time.sleep(0.3)
        self.fail("clips and song never became ready")

    # -- who it answers ----------------------------------------------------------

    def test_health(self) -> None:
        status, _, out = self.call("GET", "/healthz")
        self.assertEqual((status, out), (200, b"dgtlize"))

    def test_rejects_a_foreign_host(self) -> None:
        status, _, _ = self.call("GET", "/api/state", host="evil.example:80")
        self.assertEqual(status, 403)

    def test_rejects_a_foreign_origin(self) -> None:
        status, _, _ = self.call("POST", "/api/clips", {"paths": []}, headers={"Origin": "https://evil.example"})
        self.assertEqual(status, 403)

    def test_writes_need_the_header(self) -> None:
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        conn.request("POST", "/api/clips", body=b'{"paths": []}',
                     headers={"Host": f"127.0.0.1:{self.port}", "Content-Type": "application/json"})
        self.assertEqual(conn.getresponse().status, 403)
        conn.close()

    def test_writes_must_be_json(self) -> None:
        status, _, _ = self.call("POST", "/api/clips", headers={"Content-Type": "text/plain", "Content-Length": "2"})
        self.assertIn(status, (400, 415))

    def test_a_body_nobody_reads_does_not_spoil_the_next_request(self) -> None:
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        self.addCleanup(conn.close)
        for path, status in (("/api/chat/clear", 200), ("/api/nothing", 404)):
            conn.request("POST", path, body=b'{"a": 1}', headers={"X-DGTLize": "1", "Content-Type": "application/json"})
            r = conn.getresponse()
            r.read()
            self.assertEqual(r.status, status)
            conn.request("GET", "/healthz")
            r = conn.getresponse()
            self.assertEqual((r.status, r.read()), (200, b"dgtlize"))

    def test_static_files_stay_inside_ui(self) -> None:
        self.assertEqual(self.call("GET", "/")[0], 200)
        self.assertEqual(self.call("GET", "/app.css")[0], 200)
        for path in ("/../dgtlize/server.py", "/%2e%2e/dgtlize/server.py", "/fonts/../../dgtlize/paths.py"):
            with self.subTest(path=path):
                self.assertEqual(self.call("GET", path)[0], 404)

    def test_reveal_only_opens_the_export_folder(self) -> None:
        status, _, _ = self.call("POST", "/api/reveal", {"path": "/etc"})
        self.assertEqual(status, 403)

    def test_settings_are_validated(self) -> None:
        self.assertEqual(self.call("PATCH", "/api/settings", {"length": 12})[0], 400)
        self.assertEqual(self.call("PATCH", "/api/settings", {"pace": "glitch"})[0], 400)
        s = self.json("PATCH", "/api/settings", {"pace": "slow", "variations": 9})
        self.assertEqual((s["pace"], s["variations"]), ("slow", 5))
        s = self.json("PATCH", "/api/settings", {"project": "  Client / A?  "})
        self.assertEqual(s["project"], "Client  A")
        s = self.json("PATCH", "/api/settings", {"pace": "drive", "variations": 3, "project": ""})
        self.assertIsNone(s["project"])

    def test_a_draft_needs_clips_and_a_song(self) -> None:
        if self.session.clips:
            self.skipTest("clips already added by another test")
        status, _, out = self.call("POST", "/api/jobs", {"kind": "draft"})
        self.assertEqual(status, 409, out)

    # -- the session -------------------------------------------------------------

    def test_session_flow(self) -> None:
        r = self.json("POST", "/api/clips", {"paths": self.clips + [self.clips[0], "/nope.mov", self.song]})
        self.assertEqual(r["added"], 3)
        self.assertEqual(r["audio"], self.song.rsplit("/", 1)[-1])
        whys = sorted(s["why"] for s in r["skipped"])
        self.assertIn("already added", whys)
        s = self.wait_ready()

        c = s["clips"][0]
        self.assertTrue(c["strip"] and c["proxy"])
        status, headers, body = self.call("GET", c["proxy"], headers={"Range": "bytes=0-99"})
        self.assertEqual(status, 206)
        self.assertEqual(len(body), 100)
        self.assertTrue(headers["Content-Range"].startswith("bytes 0-99/"))
        self.assertEqual(self.call("GET", c["proxy"], headers={"Range": "bytes=999999999-"})[0], 416)
        status, headers, body = self.call("GET", f"/api/clips/{c['id']}/frame?t=1.0")
        self.assertEqual((status, headers["Content-Type"], body[:2]), (200, "image/jpeg", b"\xff\xd8"))

        moved = self.json("PATCH", f"/api/clips/{c['id']}", {"start": 999})
        self.assertAlmostEqual(moved["start"], c["duration"] - 5.0, delta=0.02)

        detail = self.json("GET", "/api/audio")
        self.assertAlmostEqual(detail["bpm"], 120, delta=1)
        self.assertTrue(detail["peaks"] and detail["beats"])

        # The session survives a restart.
        saved = json.loads((paths.data_dir() / "session.json").read_text())
        self.assertEqual(len(saved["clips"]), 3)
        self.assertEqual(saved["audio"]["path"], s["audio"]["path"])

        # A short draft runs as its own process and reports back.
        self.json("PATCH", "/api/settings", {"length": 10, "variations": 1, "audio_start": None})
        job = self.json("POST", "/api/jobs", {"kind": "draft"})
        self.assertEqual(self.call("POST", "/api/jobs", {"kind": "draft"})[0], 409, "one job at a time")
        end = time.time() + 240
        while time.time() < end:
            s = self.json("GET", "/api/state")
            if s["job"]["state"] != "running":
                break
            time.sleep(0.5)
        self.assertEqual(s["job"]["state"], "done", s["job"].get("error"))
        self.assertEqual(s["job"]["id"], job["id"])
        v = s["draft"]["variations"][0]
        status, headers, _ = self.call("GET", v["video"], headers={"Range": "bytes=0-1023"})
        self.assertEqual((status, headers["Content-Type"]), (206, "video/mp4"))

        self.json("DELETE", f"/api/clips/{c['id']}")
        self.assertEqual(len(self.json("GET", "/api/state")["clips"]), 2)
        self.assertTrue(self.json("GET", "/api/state")["draft"]["stale"])

    def test_long_poll_returns_on_change(self) -> None:
        v = self.json("GET", "/api/state")["version"]
        t = threading.Timer(0.4, lambda: self.session.bump())
        t.start()
        t0 = time.time()
        s = self.json("GET", f"/api/state?since={v}")
        self.assertGreater(s["version"], v)
        self.assertLess(time.time() - t0, 5)


if __name__ == "__main__":
    unittest.main()
