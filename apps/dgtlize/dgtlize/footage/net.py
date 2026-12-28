"""Asking the open libraries. Every address DGTLize fetches footage from is built here or in
sources.py, never taken from the page, and has to be on one of these hosts, redirects included."""

from __future__ import annotations

import hashlib
import json
import os
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from .. import __version__, paths
from . import FootageError

AGENT = f"DGTLize/{__version__} (local desktop app)"
HOSTS = ("archive.org", "images-api.nasa.gov", "images-assets.nasa.gov", "commons.wikimedia.org", "upload.wikimedia.org", "thumb.wikimedia.org", "i.ytimg.com")
NAMES = {"archive.org": "The Internet Archive", "nasa.gov": "NASA's library", "wikimedia.org": "Wikimedia Commons", "ytimg.com": "YouTube"}
CERTS = "/etc/ssl/cert.pem"        # macOS keeps the authorities it trusts here
MOST = 24 * 1024 * 1024            # nothing asked for whole is bigger than this: pages of JSON and small pictures
SPARE = 4 * 1024 ** 3              # what the cache of stretches and pictures may hold


def allowed(url: str) -> bool:
    u = urllib.parse.urlsplit(url)
    if os.environ.get("DGTLIZE_FOOTAGE_TEST"):
        return u.hostname == "127.0.0.1"                            # the tests' own little server, and nothing else
    host = (u.hostname or "").lower()
    return u.scheme == "https" and u.port in (None, 443) and not u.username and any(host == h or (h == "archive.org" and host.endswith(".archive.org")) for h in HOSTS)


def who(url: str) -> str:
    host = urllib.parse.urlsplit(url).hostname or ""
    return next((n for h, n in NAMES.items() if host == h or host.endswith("." + h)), "That library")


class _Redirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        newurl = secure(newurl)
        if not allowed(newurl):
            raise FootageError(f"{who(req.full_url)} pointed somewhere else, so it was left alone.")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _trust() -> ssl.SSLContext:
    """The usual checks. A Python that came with the app has no list of authorities, so it gets the Mac's."""
    c = ssl.create_default_context()
    if not c.cert_store_stats()["x509_ca"] and os.path.exists(CERTS):
        c.load_verify_locations(CERTS)
    return c


_open = urllib.request.build_opener(_Redirects, urllib.request.HTTPSHandler(context=_trust()))


def secure(url: str) -> str:
    """NASA lists its files, and the Archive sometimes redirects, with http addresses. Both answer on https."""
    return "https://" + url[7:] if url.startswith("http://") and not url.startswith("http://127.0.0.1") else url


def fetch(url: str, timeout: float = 25.0, head: dict | None = None):
    if not allowed(url):
        raise FootageError("DGTLize only takes footage from the libraries it lists.")
    req = urllib.request.Request(url, headers={"User-Agent": AGENT, **(head or {})})
    try:
        return _open.open(req, timeout=timeout)
    except urllib.error.HTTPError as e:
        e.close()
        if e.code == 429:
            raise FootageError(f"{who(url)} is asking for a pause. Try again in a minute.") from None
        if e.code == 404:
            raise FootageError(f"{who(url)} no longer has that.") from None
        raise FootageError(f"{who(url)} can't answer right now ({e.code}). Try again in a minute.") from None
    except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as e:
        if isinstance(e, FootageError):
            raise
        raise FootageError(f"{who(url)} didn't answer. Check the internet connection, then try again.") from None


def read(url: str, timeout: float = 25.0) -> bytes:
    with fetch(url, timeout) as r:
        data = r.read(MOST + 1)
    if len(data) > MOST:
        raise FootageError(f"{who(url)} sent more than expected.")
    return data


def folder() -> Path:
    d = paths.cache_dir() / "footage"
    d.mkdir(parents=True, exist_ok=True)
    return d


def key(*parts) -> str:
    return hashlib.sha1("|".join(str(p) for p in parts).encode()).hexdigest()[:20]


def ask(url: str, keep: float = 1800.0) -> dict:
    """JSON, remembered on disk for `keep` seconds: going back to a shelf should not ask again."""
    f = folder() / f"ask-{key(url)}.json"
    try:
        if time.time() - f.stat().st_mtime < keep:
            return json.loads(f.read_text())
    except (OSError, ValueError):
        pass
    try:
        got = json.loads(read(url))
    except ValueError:
        raise FootageError(f"{who(url)} sent something that can't be read. Try again in a minute.") from None
    if not isinstance(got, dict):
        raise FootageError(f"{who(url)} sent something that can't be read. Try again in a minute.")
    if "error" not in got:
        tmp = f.with_suffix(f".{os.getpid()}.tmp")
        tmp.write_text(json.dumps(got))
        tmp.replace(f)
    return got


def lands(url: str) -> str:
    """Where an address ends up, every step of the way on a listed host. ffmpeg is given this one.
    Only the Archive sends films on somewhere else, so the others aren't asked twice."""
    if urllib.parse.urlsplit(url).hostname != "archive.org":
        if not allowed(url):
            raise FootageError("DGTLize only takes footage from the libraries it lists.")
        return url
    with fetch(url, head={"Range": "bytes=0-1"}) as r:
        return secure(r.geturl())


def tidy(spare: int = SPARE) -> None:
    """Oldest out first once the cache is over its size."""
    rows = []
    for f in folder().iterdir():
        try:
            s = f.stat()
            rows.append((s.st_mtime, s.st_size, f))
        except OSError:
            pass
    total = sum(r[1] for r in rows)
    for _, size, f in sorted(rows, key=lambda r: r[0]):
        if total <= spare:
            break
        f.unlink(missing_ok=True)
        total -= size
