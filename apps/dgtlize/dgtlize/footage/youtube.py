"""One YouTube video from a pasted link, saved like any other found clip.

It is for videos the owner made or has permission to use, and the window says so where the link is
pasted. Only the 11-character video id survives from what was pasted: the address is built again from
it, so a link can't carry an option, a playlist, another site or a file. No account, no cookies and
no way round a video YouTube won't show: if it wants a sign-in, that is the answer.

yt-dlp does the work. It is imported only when it is needed, and it is not in the copies of the app
made to give away. YouTube changes often and old versions stop working, so the window can update it.
"""

from __future__ import annotations

import glob
import json
import os
import re
import shutil
import subprocess
import sys
from importlib import metadata
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from .. import media, paths
from . import FootageError, library, sources

HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be", "www.youtu.be"}
ID = re.compile(r"[A-Za-z0-9_-]{11}")
PARTS = ("yt-dlp", "yt-dlp-ejs")
LONGEST = 3 * 3600
BIGGEST = 6 * 1024 ** 3
STANDARD = {"key": "youtube", "name": "Standard YouTube licence", "credit": True, "share": False, "url": "https://www.youtube.com/t/terms"}
NOTE = "Only use it if it is yours or its owner has said yes."


def video_id(text: str) -> str:
    """The video a pasted link means. Raises if it isn't one YouTube video."""
    t = str(text or "").strip()
    wrong = FootageError("Paste a link to one YouTube video, like youtube.com/watch?v=… or youtu.be/…")
    if not t or len(t) > 500 or re.search(r"\s", t):
        raise wrong
    try:
        u = urlsplit(t if re.match(r"[a-z][a-z0-9+.-]*:", t, re.I) else f"https://{t}")
        port = u.port
    except ValueError:
        raise wrong from None
    if u.scheme not in ("https", "http") or u.username or u.password or port not in (None, 80, 443) or (u.hostname or "").lower() not in HOSTS:
        raise wrong
    if u.hostname.lower().endswith("youtu.be"):
        vid = u.path.split("/")[1] if "/" in u.path else ""
    elif u.path == "/watch":
        vid = (parse_qs(u.query).get("v") or [""])[0]
    else:
        m = re.match(r"/(?:shorts|live|embed|v)/([^/?#]+)", u.path)
        vid = m.group(1) if m else ""
    if not ID.fullmatch(vid):
        raise wrong
    return vid


def address(vid: str) -> str:
    if not ID.fullmatch(str(vid)):
        raise FootageError("That isn't a YouTube video.")
    return f"https://www.youtube.com/watch?v={vid}"


def state() -> dict:
    """Whether this copy of the app can do it: ready, missing (one click away) or off."""
    if os.environ.get("DGTLIZE_SELF_CONTAINED"):
        return {"state": "off", "version": None}
    try:
        return {"state": "ready", "version": metadata.version("yt-dlp")}         # asked of the disk, so an update shows at once
    except metadata.PackageNotFoundError:
        return {"state": "missing", "version": None}


def helper() -> dict:
    """YouTube's player has to be run to get at a video, and yt-dlp borrows a JavaScript runtime for it.
    An app opened from Finder has a bare PATH, so the usual places are looked in too. Without one it
    still tries, and usually manages."""
    home = os.path.expanduser("~")
    nvm = sorted(glob.glob(f"{home}/.nvm/versions/node/v*/bin/node"), key=lambda p: [int(x) for x in re.findall(r"\d+", p.split("/node/v")[-1])[:3]], reverse=True)
    for name, spots in (("deno", [f"{home}/.deno/bin/deno"]), ("node", nvm), ("bun", [f"{home}/.bun/bin/bun"])):
        for p in (shutil.which(name), f"/opt/homebrew/bin/{name}", f"/usr/local/bin/{name}", *spots):
            if p and os.access(p, os.X_OK):
                return {name: {"path": p}}
    return {}


def explain(text: str) -> str:
    t = re.sub(r"\x1b\[[0-9;]*m", "", text).replace("ERROR: ", "").strip()
    t = re.sub(r"^\[[^\]]+\]\s*(?:[A-Za-z0-9_-]{11}:\s*)?", "", t)
    if re.search(r"private video|unavailable|been removed|no longer available|not available", t, re.I):
        return "That video is private or no longer there."
    if re.search(r"sign in|confirm your age|members-only|join this channel", t, re.I):
        return "YouTube only shows that video to people who are signed in, so DGTLize can't get it."
    if re.search(r"HTTP Error 403|unable to extract|nsig|player|requested format", t, re.I):
        return "YouTube has changed something. Update the downloader, then try again."
    if re.search(r"resolve|timed out|network|connection|urlopen|getaddrinfo", t, re.I):
        return "YouTube didn't answer. Check the internet connection, then try again."
    return t.splitlines()[0][:240] if t else "YouTube didn't send the video."


class _Quiet:
    def debug(self, m): pass
    def info(self, m): pass
    def warning(self, m): sys.stderr.write(f"[yt-dlp] {m}\n")
    def error(self, m): sys.stderr.write(f"[yt-dlp] {m}\n")


def _options(**more) -> dict:
    tools = helper()
    return {"noplaylist": True, "playlist_items": "1", "allowed_extractors": ["youtube"], "quiet": True, "no_warnings": False, "noprogress": True, "logger": _Quiet(),
            "socket_timeout": 25, "retries": 3, "cachedir": False, "ffmpeg_location": str(Path(paths.ffmpeg()).parent), **({"js_runtimes": tools} if tools else {}),
            # the short side is 1080, so a vertical video keeps its size; H.264 because every editor opens it
            "format": "bv*+ba/b", "format_sort": ["res:1080", "vcodec:h264", "acodec:m4a"], "merge_output_format": "mp4", **more}


def _ask(vid: str, options: dict, download: bool) -> dict:
    if state()["state"] != "ready":
        raise FootageError("YouTube links aren't set up in this copy of DGTLize.")
    import yt_dlp
    try:
        with yt_dlp.YoutubeDL(options) as y:
            info = y.extract_info(address(vid), download=download)
    except yt_dlp.utils.DownloadError as e:
        raise FootageError(explain(str(e))) from None
    if not info or info.get("id") != vid:
        raise FootageError("YouTube didn't send that video.")
    return info


def _refuse(info: dict) -> None:
    if info.get("is_live") or info.get("live_status") in ("is_live", "is_upcoming"):
        raise FootageError("That is a live stream. Wait until it has ended.")
    if (info.get("duration") or 0) > LONGEST:
        raise FootageError(f"That video is {round(info['duration'] / 60)} minutes long. The limit is {LONGEST // 60}.")


def _facts(info: dict) -> dict:
    title, by, page = sources.short(info.get("title"), 120) or info["id"], sources.short(info.get("channel") or info.get("uploader"), 80), address(info["id"])
    open_ = "creative commons" in str(info.get("license") or "").lower()
    lic = {"key": "by", "name": "CC BY 3.0", "credit": True, "share": False, "url": "https://creativecommons.org/licenses/by/3.0/"} if open_ else STANDARD
    who = f" by {by}" if by else ""
    return library.facts("YouTube", title, by, lic, page, f"“{title}”{who}, YouTube. {lic['name']}. {page}", "" if open_ else NOTE)


def look(vid: str) -> dict:
    """What a link is, before anything is downloaded. Asked in a process of its own: the server would
    otherwise hold on to the yt-dlp it first loaded, and an update would do nothing until a restart."""
    address(vid)
    if state()["state"] != "ready":
        raise FootageError("YouTube links aren't set up in this copy of DGTLize.")
    try:
        p = subprocess.run([sys.executable, "-m", "dgtlize.footage.youtube", vid], cwd=str(paths.APP_ROOT), capture_output=True, text=True, timeout=120, stdin=subprocess.DEVNULL)
        got = json.loads(p.stdout.strip().splitlines()[-1])
    except (subprocess.TimeoutExpired, ValueError, IndexError):
        raise FootageError("YouTube didn't answer. Try again in a minute.") from None
    if "error" in got:
        raise FootageError(got["error"])
    return {**got, "saved": saved(vid)}


def _look(vid: str) -> dict:
    info = _ask(vid, _options(skip_download=True), False)
    _refuse(info)
    f = _facts(info)
    wide, high = info.get("width") or 0, info.get("height") or 0
    return {"id": vid, "title": f["title"], "by": f["by"], "seconds": info.get("duration"), "licence": f["licence"], "careful": f.get("careful", ""), "page": f["page"],
            "width": wide, "height": high, "size": info.get("filesize") or info.get("filesize_approx")}


def saved(vid: str) -> str | None:
    """The clip this video already is, if it has been downloaded before."""
    return next((r["path"] for r in library.listing(1000) if r["page"] == address(vid)), None)


def get(job: dict, say) -> dict:
    vid = str(job["id"])
    say("find", "Asking YouTube", 0)
    room = library.workshop() / f"yt-{vid}-{os.getpid()}"
    shutil.rmtree(room, ignore_errors=True)
    room.mkdir()
    big = {"now": 0}

    def hook(s: dict) -> None:
        if s.get("status") == "downloading":
            total = s.get("total_bytes") or s.get("total_bytes_estimate") or 0
            part = (s.get("info_dict") or {})
            sound = part.get("vcodec") in (None, "none")            # the picture comes first, then its sound
            done = min(1.0, (s.get("downloaded_bytes") or 0) / total) if total else 0
            say("get", "Downloading the sound" if sound else "Downloading the video", 0.92 + 0.08 * done if sound else 0.92 * done)
            big["now"] = max(big["now"], s.get("downloaded_bytes") or 0)
            if big["now"] > BIGGEST:
                raise FootageError("That video is too big to download here.")

    try:
        info = _ask(vid, _options(outtmpl=str(room / "%(id)s.%(ext)s"), progress_hooks=[hook], match_filter=lambda i, *, incomplete=False: _refuse(i)), True)
        say("save", "Saving the clip", 0)
        made = max((f for f in room.iterdir() if f.suffix in (".mp4", ".mkv", ".webm", ".mov")), key=lambda f: f.stat().st_size, default=None)
        if not made:
            raise FootageError("The download finished, but no video came out.")
        facts, tmp, v = _facts(info), room / "done.mp4", media.probe(made)
        plain = v.codec in ("h264", "hevc")
        cmd = [paths.ffmpeg(), "-y", "-v", "error", "-i", str(made), "-map", "0:v:0", "-map", "0:a:0?", "-map_metadata", "-1", "-map_chapters", "-1", *library.tags(facts)]
        cmd += ["-c", "copy", "-movflags", "+faststart"] if plain else ["-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"]
        media.run([*cmd, str(tmp)], timeout=3600)
        out = library.shelve(tmp, facts, facts["title"])
    finally:
        shutil.rmtree(room, ignore_errors=True)
    return {"kind": "youtube", "file": str(out), "name": out.name}


def update(job: dict, say) -> dict:
    """The newest yt-dlp from PyPI, into DGTLize's own Python and nowhere else."""
    if os.environ.get("DGTLIZE_SELF_CONTAINED") or sys.prefix == sys.base_prefix:
        raise FootageError("This copy of DGTLize can't be changed.")
    say("get", "Getting the newest YouTube downloader", 0.2)
    try:
        r = subprocess.run([sys.executable, "-m", "pip", "install", "--quiet", "--disable-pip-version-check", "--no-input", "--upgrade", "yt-dlp[default]"], capture_output=True, text=True, timeout=600)
    except subprocess.TimeoutExpired:
        raise FootageError("The update took too long. Try again later.") from None
    if r.returncode:
        raise FootageError("The downloader couldn't be updated. Check the internet connection, then try again.")
    return {"kind": "update", "name": f"YouTube downloader {state()['version'] or ''}".strip()}


if __name__ == "__main__":                       # look() asks here
    try:
        print(json.dumps(_look(sys.argv[1])))
    except FootageError as e:
        print(json.dumps({"error": str(e)}))
