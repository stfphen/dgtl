"""ClipVault as the file library: browsing its index when the app is closed, its API when
it is open, importing through DGTLize's server, and never writing to either."""

from __future__ import annotations

import http.client
import json
import os
import sqlite3
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import common
from dgtlize import clipvault, server

SCHEMA = """
CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT);
CREATE TABLE sources (id TEXT PRIMARY KEY, kind TEXT, label TEXT, root TEXT, status TEXT);
CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT, client TEXT, description TEXT, root_folder TEXT, created_at TEXT);
CREATE TABLE collections (id TEXT PRIMARY KEY, project_id TEXT, name TEXT, description TEXT, created_at TEXT);
CREATE TABLE assets (id TEXT PRIMARY KEY, file_path TEXT UNIQUE, file_name TEXT, media_type TEXT,
  status TEXT DEFAULT 'active', favorite INTEGER DEFAULT 0, rating INTEGER DEFAULT 0, ai_summary TEXT,
  orientation TEXT, project_id TEXT, source_id TEXT, indexed_at TEXT);
CREATE TABLE asset_metadata (asset_id TEXT PRIMARY KEY, width INTEGER, height INTEGER, fps REAL,
  duration_seconds REAL);
CREATE TABLE tags (id INTEGER PRIMARY KEY, name TEXT UNIQUE, category TEXT);
CREATE TABLE asset_tags (asset_id TEXT, tag_id INTEGER, confidence REAL, source TEXT);
CREATE TABLE collection_assets (collection_id TEXT, asset_id TEXT, sort_order INTEGER, note TEXT);
"""

A_NIGHT, A_DAY, A_GONE, A_PHOTO, A_DUP = (f"{c * 32}" for c in "abcde")


def make_library(root: Path, clips: list[str]) -> None:
    """A small ClipVault: two videos on this Mac, one on a drive that isn't plugged in,
    a photo, and the same file listed twice by letter case (as ClipVault can)."""
    root.mkdir(parents=True, exist_ok=True)
    db = root / "index.sqlite"
    db.unlink(missing_ok=True)
    c = sqlite3.connect(db)
    c.executescript(SCHEMA)
    c.execute("PRAGMA journal_mode=WAL")
    c.execute("INSERT INTO schema_migrations VALUES ('009_settings.sql', '')")
    folder = str(Path(clips[0]).parent)
    c.executemany("INSERT INTO sources VALUES (?,?,?,?,?)", [
        ("s1", "local", "Media", folder, "connected"), ("s2", "local", "Gone", "/Volumes/Gone", "connected")])
    c.execute("INSERT INTO projects VALUES ('p1', 'Client A', '', '', '', '')")
    c.execute("INSERT INTO collections VALUES ('c1', 'p1', 'Selects', '', '')")
    rows = [
        (A_NIGHT, clips[0], Path(clips[0]).name, "video", 0, 5, "Close up interior night portrait.", "s1", "p1", "3"),
        (A_DAY, clips[1], Path(clips[1]).name, "video", 1, 0, "Wide exterior day.", "s1", None, "2"),
        (A_GONE, "/Volumes/Gone/C0001.MP4", "C0001.MP4", "video", 0, 0, None, "s2", None, "1"),
        (A_PHOTO, folder + "/still.jpg", "still.jpg", "photo", 0, 0, None, "s1", None, "0"),
        (A_DUP, clips[1].upper() if clips[1].upper() != clips[1] else clips[1] + "x", "dup.mp4", "video", 0, 0,
         None, "s1", None, "0"),
    ]
    c.executemany("INSERT INTO assets (id, file_path, file_name, media_type, favorite, rating, ai_summary, "
                  "source_id, project_id, indexed_at) VALUES (?,?,?,?,?,?,?,?,?,?)", rows)
    c.executemany("INSERT INTO asset_metadata VALUES (?,?,?,?,?)",
                  [(r[0], 640, 360, 30.0, 6.0) for r in rows])
    tags = {"night": "visual", "day": "visual", "interior": "visual", "exterior": "visual",
            "close_up": "creative", "wide_shot": "creative", "blurry": "technical"}
    for i, (name, cat) in enumerate(tags.items(), 1):
        c.execute("INSERT INTO tags VALUES (?,?,?)", (i, name, cat))
    tid = {n: i for i, n in enumerate(tags, 1)}
    for aid, names in ((A_NIGHT, ("night", "interior", "close_up", "blurry")),
                       (A_DAY, ("day", "exterior", "wide_shot")), (A_GONE, ("night",))):
        c.executemany("INSERT INTO asset_tags VALUES (?,?,0.8,'ai')", [(aid, tid[n]) for n in names])
    c.execute("INSERT INTO collection_assets VALUES ('c1', ?, 0, '')", (A_NIGHT,))
    c.commit()
    c.close()
    thumbs = root / "cache" / "thumbnails"
    thumbs.mkdir(parents=True, exist_ok=True)
    (thumbs / f"{A_NIGHT}.jpg").write_bytes(b"\xff\xd8\xff\xe0fakejpeg\xff\xd9")


class Index(unittest.TestCase):
    """ClipVault is closed: DGTLize reads its SQLite index, read-only."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.clips = [str(p) for p in common.clip_set(2)]
        make_library(clipvault.data_dir(), cls.clips)
        clipvault._alive.update(at=0.0)

    def test_status_says_index(self) -> None:
        s = clipvault.status()
        self.assertEqual((s["api"], s["db"], s["mode"]), (False, True, "index"))

    def test_browse_lists_videos_once_each_with_where_they_are(self) -> None:
        res = clipvault.browse()
        self.assertEqual(res["mode"], "index")
        by_id = {it["id"]: it for it in res["items"]}
        self.assertNotIn(A_PHOTO, by_id, "photos aren't clips")
        self.assertEqual(len([i for i in res["items"] if i["path"].lower() == self.clips[1].lower()]), 1)
        self.assertTrue(by_id[A_NIGHT]["online"])
        self.assertFalse(by_id[A_GONE]["online"])
        self.assertEqual(by_id[A_NIGHT]["rating"], 5)
        self.assertIn("night", by_id[A_NIGHT]["tags"])
        self.assertEqual(by_id[A_NIGHT]["thumb"], f"/api/clipvault/thumb/{A_NIGHT}")

    def test_tags_any_within_a_facet_all_across(self) -> None:
        ids = lambda **kw: {it["id"] for it in clipvault.browse(**kw)["items"]}   # noqa: E731
        self.assertEqual(ids(tags=["night"]), {A_NIGHT, A_GONE})
        self.assertEqual(ids(tags=["night", "day"]), {A_NIGHT, A_GONE, A_DAY})
        self.assertEqual(ids(tags=["night", "interior"]), {A_NIGHT})
        self.assertEqual(ids(tags=["not_a_tag"]), set())             # never widens to everything
        self.assertEqual(ids(tags=["night", "not_a_tag"]), set())

    def test_search_folders_collections_and_favourites(self) -> None:
        ids = lambda **kw: {it["id"] for it in clipvault.browse(**kw)["items"]}   # noqa: E731
        self.assertEqual(ids(q="portrait"), {A_NIGHT})
        self.assertEqual(ids(collection="c1"), {A_NIGHT})
        self.assertEqual(ids(project="p1"), {A_NIGHT})
        self.assertEqual(ids(favorite=True), {A_DAY})
        self.assertEqual(ids(folder="/Volumes/Gone"), {A_GONE})
        self.assertEqual(ids(folder="/Volumes/Gone_"), set(), "a LIKE wildcard in a folder is literal")

    def test_connected_keeps_to_plugged_in_drives(self) -> None:
        ids = {it["id"] for it in clipvault.browse(connected=True)["items"]}
        self.assertEqual(ids, {A_NIGHT, A_DAY})
        self.assertEqual({it["id"] for it in clipvault.browse(connected=True, tags=["night"])["items"]}, {A_NIGHT})

    def test_connected_counts_what_macos_blocks(self) -> None:
        real = clipvault.where_is
        try:
            night = clipvault.assets([A_NIGHT])[0]["path"]
            clipvault.where_is = lambda path: "blocked" if path == night else real(path)
            r = clipvault.browse(connected=True)
        finally:
            clipvault.where_is = real
        self.assertNotIn(A_NIGHT, {it["id"] for it in r["items"]})
        self.assertGreaterEqual(r["blocked"], 1)
        self.assertTrue(r["blocked_in"])

    def test_where_a_file_is(self) -> None:
        self.assertEqual(clipvault.where_is(self.clips[0]), "ok")
        self.assertEqual(clipvault.where_is("/Volumes/Gone/C0001.MP4"), "offline")
        self.assertEqual(clipvault.where_is(str(Path(self.clips[0]).parent / "deleted.mov")), "missing")

    def test_places(self) -> None:
        p = clipvault.places()
        self.assertEqual(p["projects"][0]["name"], "Client A")
        self.assertEqual(p["projects"][0]["collections"], [{"id": "c1", "name": "Selects", "count": 1}])
        online = {f["label"]: f["online"] for f in p["folders"]}
        self.assertEqual(online, {"Media": True, "Gone": False})
        self.assertEqual(p["folders"][0]["label"], "Media", "connected folders first")

    def test_facets(self) -> None:
        groups = {g["id"]: {o["value"]: o["count"] for o in g["options"]} for g in clipvault.facets()}
        self.assertEqual(groups["time_of_day"], {"day": 1, "night": 2})
        self.assertEqual(groups["shot_scale"], {"close_up": 1, "wide_shot": 1})

    def test_lookup_ignores_letter_case(self) -> None:
        hit = clipvault.lookup([self.clips[0].upper(), "/nowhere.mov"])
        self.assertEqual(list(hit), [self.clips[0].upper()])
        self.assertEqual(hit[self.clips[0].upper()]["id"], A_NIGHT)

    def test_what_the_director_gets(self) -> None:
        item = clipvault.assets([A_NIGHT])[0]
        m = clipvault.cut_meta(item)
        self.assertEqual((m["time_of_day"], m["setting"], m["scale"]), ("night", "interior", "close"))
        self.assertEqual((m["rating"], m["flags"]), (5, ["blurry"]))

    def test_the_index_is_never_written(self) -> None:
        c = clipvault._db()
        try:
            with self.assertRaises(sqlite3.OperationalError):
                c.execute("UPDATE assets SET rating = 1")
        finally:
            c.close()

    def test_thumbnails_only_by_id(self) -> None:
        self.assertTrue(clipvault.thumbnail(A_NIGHT).is_file())
        self.assertIsNone(clipvault.thumbnail("../../etc/passwd"))
        self.assertIsNone(clipvault.thumbnail(A_DAY))


class FakeClipVault(BaseHTTPRequestHandler):
    """ClipVault's API, as much as DGTLize calls. Records every request."""
    seen: list[tuple[str, str]] = []
    clips: list[str] = []

    def log_message(self, *a) -> None:
        pass

    def _json(self, data) -> None:
        body = json.dumps(data).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _asset(self, aid: str, path: str) -> dict:
        return {"id": aid, "file_path": path, "file_name": Path(path).name, "media_type": "video",
                "rating": 4, "favorite": 0, "ai_summary": "Wide exterior day.", "duration_seconds": 6.0,
                "fps": 30.0, "width": 640, "height": 360, "orientation": "landscape",
                "tags": [{"name": "day", "category": "visual"}, {"name": "wide_shot", "category": "creative"}]}

    def do_GET(self) -> None:
        url = urlparse(self.path)
        self.seen.append(("GET", self.path))
        if url.path == "/api/build":
            return self._json({"version": "test"})
        if url.path == "/api/assets":
            q = parse_qs(url.query)
            assert q.get("media_type") == ["video"], q
            items = [self._asset(A_DAY, self.clips[1]), self._asset(A_GONE, "/Volumes/Gone/C0001.MP4")]
            return self._json({"items": items, "total": 2, "offset": 0, "has_more": False})
        if url.path.startswith("/api/assets/"):
            aid = url.path.rsplit("/", 1)[1]
            return self._json(self._asset(aid, self.clips[1] if aid == A_DAY else "/Volumes/Gone/C0001.MP4"))
        if url.path == "/api/projects":
            return self._json({"items": []})
        if url.path == "/api/volumes":
            return self._json({"items": [{"id": "s1", "path": str(Path(self.clips[0]).parent), "label": "Media",
                                          "online": True, "asset_count": 2}]})
        if url.path == "/api/facets":
            return self._json({"groups": [{"id": "time_of_day", "options": [{"value": "day", "count": 7}]}]})
        self.send_response(404)
        self.end_headers()

    def do_POST(self) -> None:
        self.seen.append(("POST", self.path))
        self.send_response(405)
        self.end_headers()


class Live(unittest.TestCase):
    """ClipVault is open: DGTLize asks its API, with GETs only, and proxies for the page."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.clips = [str(p) for p in common.clip_set(2)]
        make_library(clipvault.data_dir(), cls.clips)
        FakeClipVault.clips = cls.clips
        FakeClipVault.seen = []
        cls.fake = ThreadingHTTPServer(("127.0.0.1", 0), FakeClipVault)
        threading.Thread(target=cls.fake.serve_forever, daemon=True).start()
        cls.old_url = os.environ["CLIPVAULT_URL"]
        os.environ["CLIPVAULT_URL"] = f"http://127.0.0.1:{cls.fake.server_address[1]}"
        clipvault._alive.update(at=0.0)

        cls.session = server.Session()
        cls.httpd = server.Server(("127.0.0.1", 0), server.Handler)
        cls.port = cls.httpd.server_address[1]
        server.Handler.session, server.Handler.port = cls.session, cls.port
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.session.clear_clips()           # the test data folder is shared by the whole run
        cls.session.shutdown()
        cls.session.file.unlink(missing_ok=True)
        cls.fake.shutdown()
        cls.fake.server_close()
        os.environ["CLIPVAULT_URL"] = cls.old_url
        clipvault._alive.update(at=0.0)

    def call(self, method: str, path: str, body=None) -> tuple[int, bytes]:
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        h = {"Host": f"127.0.0.1:{self.port}"}
        data = None
        if method != "GET":
            h["X-DGTLize"] = "1"
        if body is not None:
            data = json.dumps(body).encode()
            h["Content-Type"] = "application/json"
        conn.request(method, path, body=data, headers=h)
        r = conn.getresponse()
        out = r.read()
        conn.close()
        return r.status, out

    def test_status_says_live(self) -> None:
        status, out = self.call("GET", "/api/clipvault/status")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(out)["mode"], "live")

    def test_connected_reads_the_index_even_when_live(self) -> None:
        before = len(FakeClipVault.seen)
        res = json.loads(self.call("GET", "/api/clipvault/assets?connected=1")[1])
        self.assertEqual({it["id"] for it in res["items"]}, {A_NIGHT, A_DAY})
        self.assertFalse(any(p.startswith("/api/assets?") for _, p in FakeClipVault.seen[before:]))

    def test_browse_goes_through_the_api(self) -> None:
        status, out = self.call("GET", "/api/clipvault/assets?tag=day&q=wide")
        self.assertEqual(status, 200)
        res = json.loads(out)
        self.assertEqual(res["mode"], "live")
        self.assertEqual([it["id"] for it in res["items"]], [A_DAY, A_GONE])
        self.assertEqual([it["online"] for it in res["items"]], [True, False])
        self.assertTrue(any(p.startswith("/api/assets?") and "tag=day" in p for _, p in FakeClipVault.seen))

    def test_places_and_facets(self) -> None:
        places = json.loads(self.call("GET", "/api/clipvault/places")[1])
        self.assertEqual((places["mode"], places["projects"]), ("live", []))
        facets = json.loads(self.call("GET", "/api/clipvault/facets")[1])["groups"]
        self.assertEqual(facets[0]["options"][0], {"value": "day", "label": "day", "count": 7})

    def test_import_adds_what_is_online_with_its_tags(self) -> None:
        status, out = self.call("POST", "/api/clipvault/import", {"ids": [A_DAY, A_GONE, "nope"]})
        self.assertEqual(status, 200, out)
        res = json.loads(out)
        self.assertEqual(res["added"], 1)
        self.assertIn({"name": "C0001.MP4", "why": "its drive isn't connected"}, res["skipped"])
        self.assertEqual(json.loads(self.call("GET", "/api/clipvault/assets")[1])["items"][1]["state"], "offline")
        state = self.session.state()
        clip = next(c for c in state["clips"] if c["path"] == os.path.realpath(self.clips[1]))
        self.assertEqual(clip["vault"]["asset"], A_DAY)
        self.assertEqual((clip["vault"]["time_of_day"], clip["vault"]["scale"]), ("day", "wide"))
        listed = json.loads(self.call("GET", "/api/clipvault/assets")[1])["items"]
        self.assertTrue(next(it for it in listed if it["id"] == A_DAY)["added"])

    def test_only_reads(self) -> None:
        self.call("GET", "/api/clipvault/assets")
        self.call("GET", "/api/clipvault/places")
        self.assertTrue(FakeClipVault.seen)
        self.assertEqual({m for m, _ in FakeClipVault.seen}, {"GET"})
        self.assertFalse(any(p.startswith("/api/studio/projects/") for _, p in FakeClipVault.seen),
                         "GET /api/studio/projects/{slug} changes files in ClipVault")

    def test_thumbnails_are_proxied(self) -> None:
        status, out = self.call("GET", f"/api/clipvault/thumb/{A_NIGHT}")
        self.assertEqual(status, 200)
        self.assertTrue(out.startswith(b"\xff\xd8"))
        self.assertEqual(self.call("GET", f"/api/clipvault/thumb/{A_DAY}")[0], 404)
        self.assertEqual(self.call("GET", "/api/clipvault/thumb/..%2f..%2fetc")[0], 404)


class Missing(unittest.TestCase):
    """No ClipVault on this Mac: the library says so and nothing else breaks."""

    def test_unavailable(self) -> None:
        old = os.environ["CLIPVAULT_DATA_DIR"]
        os.environ["CLIPVAULT_DATA_DIR"] = str(common.ROOT / "no-clipvault")
        clipvault._alive.update(at=0.0)
        try:
            self.assertEqual(clipvault.status()["mode"], "off")
            with self.assertRaises(clipvault.Unavailable):
                clipvault.browse()
            self.assertEqual(clipvault.lookup(["/a.mov"]), {})
        finally:
            os.environ["CLIPVAULT_DATA_DIR"] = old
            clipvault._alive.update(at=0.0)


if __name__ == "__main__":
    unittest.main()
