"""The seconds of a film that were asked for.

A stretch is up to 40 seconds around a moment, read straight out of the middle of the film at the
quality it will be kept at, so the in and out points are set on the very frames that get saved.
What is kept is cut from that stretch. Both come out as plain H.264 with square pixels and a steady
frame rate: old transfers are often stored squeezed, and some have no rate to speak of.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Callable

from .. import media, paths
from . import FootageError, library, net, sources

LONG = 40.0                       # a stretch
WHOLE = 60.0                      # a film this short is fetched entire
LEAST = 0.5                       # the shortest clip worth keeping
RATES = (24000 / 1001, 24.0, 25.0, 30000 / 1001, 30.0, 48.0, 50.0, 60000 / 1001, 60.0)
SQUEEZED = {(352, 480), (368, 480), (480, 480), (352, 576), (480, 576), (704, 480), (720, 480), (720, 486), (720, 576)}
STILLS = threading.BoundedSemaphore(3)

Say = Callable[[str, str, float], None]


def _from(url: str) -> list[str]:
    """What ffmpeg may open: this address, over https, and nothing a file inside it points at."""
    web = ["http", "tcp"] if url.startswith("http://127.0.0.1") else ["https", "tls", "tcp"]
    sure = ["-tls_verify", "1", "-ca_file", net.CERTS] if "tls" in web and os.path.exists(net.CERTS) else []      # ffmpeg doesn't check certificates unless it is told to
    return ["-user_agent", net.AGENT, *sure, "-protocol_whitelist", ",".join(web), "-rw_timeout", "30000000",
            "-reconnect", "1", "-reconnect_on_http_error", "429,503", "-reconnect_delay_max", "15"]      # asked to slow down, it waits and goes on


def _why(url: str, said: str) -> str:
    if "429" in said or "Too Many Requests" in said:
        return f"{net.who(url)} is asking for a pause. Try again in a minute."
    return f"{net.who(url)} didn't send that part of the film. Try again, or try a moment a little earlier or later."


def look(url: str) -> dict:
    """What a film on the internet is made of."""
    try:
        out = media.run([paths.ffprobe(), "-v", "error", *_from(url), "-print_format", "json", "-show_format", "-show_streams", url], timeout=60).stdout
    except (media.MediaError, subprocess.TimeoutExpired) as e:
        raise FootageError(_why(url, str(e))) from None
    d = json.loads(out or b"{}")
    v = next((s for s in d.get("streams", []) if s.get("codec_type") == "video" and not (s.get("disposition") or {}).get("attached_pic")), None)
    if not v or not v.get("width"):
        raise FootageError("There is no picture in that film.")
    sar = str(v.get("sample_aspect_ratio") or "")
    a, _, b = sar.partition(":")
    secs = next((sources.number(x) for x in ((d.get("format") or {}).get("duration"), v.get("duration")) if sources.number(x) > 0), 0.0)
    return {"width": int(v["width"]), "height": int(v["height"]), "sar": sources.number(a) / sources.number(b) if sources.number(b) and sources.number(a) else 0.0,
            "fps": media._rate(v.get("avg_frame_rate")) or media._rate(v.get("r_frame_rate")), "seconds": secs, "woven": v.get("field_order") in ("tt", "bb", "tb", "bt"),
            "sound": any(s.get("codec_type") == "audio" for s in d.get("streams", []))}


def shape(w: int, h: int, sar: float, said: float = 0.0) -> float:
    """How wide the picture really is for its height. Its own word first, then the library's, then what
    a stored size like 368x480 has always meant."""
    stored = w / h
    if sar and abs(sar - 1) > 0.01:
        return stored * sar
    if said and abs(said / stored - 1) > 0.03 and min(abs(said / x - 1) for x in (4 / 3, 16 / 9)) < 0.04:
        return said
    if (w, h) in SQUEEZED:
        return 4 / 3
    return stored


def size(w: int, h: int, sar: float, said: float = 0.0, most: int = 2160) -> tuple[int, int]:
    wide = h * shape(w, h, sar, said)
    k = min(1.0, most / min(wide, h))
    return media.even(wide * k), media.even(h * k)


def rate(fps: float) -> float:
    """The nearest real frame rate. A silent film's 18 and an old transfer's 23.56 become 24."""
    near = min(RATES, key=lambda r: abs(r - (fps or 24.0)))
    return near if abs(near - fps) / near < 0.03 or fps > 24 else 24000 / 1001 if abs(fps - 23.976) < 0.6 else 24.0


def encode(cmd: list[str], out: Path, secs: float, say: Callable[[float], None], url: str = "") -> None:
    """Run ffmpeg into a part file beside `out`, saying how far it is. `url` is the film it reads, when it isn't here yet."""
    tmp = media.part(out)
    log = subprocess.Popen([paths.ffmpeg(), "-y", "-v", "error", "-nostats", "-progress", "pipe:1", *cmd, str(tmp)], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, errors="replace")
    tail: list[str] = []
    reader = threading.Thread(target=lambda: tail.extend(log.stderr.read().strip().splitlines()[-4:]), daemon=True)
    reader.start()
    try:
        for line in log.stdout:
            if line.startswith("out_time_us=") and line[12:].strip().isdigit():
                say(min(1.0, int(line[12:]) / 1e6 / max(secs, 0.1)))
        code = log.wait()
        reader.join(2)
        if code or not tmp.is_file() or tmp.stat().st_size < 2000:
            print("\n".join(tail), file=sys.stderr)
            raise FootageError(_why(url, " ".join(tail)) if url else "The clip couldn't be saved. " + " ".join(tail[-1:])[:160])
        tmp.replace(out)
    finally:
        if log.poll() is None:
            log.kill()
            log.wait()
        log.stdout.close()
        log.stderr.close()
        tmp.unlink(missing_ok=True)


def x264(w: int, h: int, crf: int = 17) -> list[str]:
    big = w * h > 1920 * 1088
    return ["-c:v", "libx264", "-preset", "ultrafast" if big else "veryfast", "-crf", str(crf - 2 if big else crf), "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", "-movflags", "+faststart"]


# -- finding a moment ------------------------------------------------------------------------------------

def reel(source: str, iid: str, n: int) -> tuple[dict, dict]:
    film = sources.item(source, iid)
    if not 0 <= n < len(film["reels"]):
        raise FootageError("That film has no such reel.")
    return film, film["reels"][n]


def length(r: dict) -> float:
    """How long a reel is. NASA doesn't say, so its smallest copy is asked, once."""
    if r["seconds"]:
        return r["seconds"]
    f = net.folder() / f"long-{net.key(r['light'])}.json"
    try:
        return float(json.loads(f.read_text()))
    except (OSError, ValueError):
        pass
    secs = look(net.lands(r["light"]))["seconds"]
    f.write_text(json.dumps(secs))
    return secs


def still(source: str, iid: str, n: int | None = None, t: float = 0.0) -> Path:
    """A film's own picture, or the frame at a moment of one of its reels."""
    if n is None:
        out = net.folder() / f"face-{net.key(source, iid)}.jpg"
        if not out.is_file():
            url = sources.picture(source, iid)
            if not url:
                raise FootageError("There is no picture of that film.")
            with STILLS:
                _write(out, net.read(url))
        return out
    _, r = reel(source, iid, n)
    out = net.folder() / f"still-{net.key(source, iid, n, round(t, 1))}.jpg"
    if out.is_file():
        return out
    with STILLS:
        if t in r["pictures"]:
            _write(out, net.read(r["pictures"][t]))
            return out
        tmp = media.part(out)
        url = net.lands(r["light"])
        try:
            media.run([paths.ffmpeg(), "-y", "-v", "error", *_from(url), "-ss", f"{max(0.0, t):.2f}", "-i", url, "-frames:v", "1", "-vf", "scale=240:-2", "-q:v", "5", "-update", "1", str(tmp)], timeout=40)
            tmp.replace(out)
        except (media.MediaError, OSError, subprocess.TimeoutExpired):
            raise FootageError("That frame couldn't be read.") from None
        finally:
            tmp.unlink(missing_ok=True)
    return out


def saved_still(path: Path) -> Path:
    """The picture of a clip in the footage folder."""
    out = net.folder() / f"kept-{net.key(path, path.stat().st_mtime_ns)}.jpg"
    if not out.is_file():
        tmp = media.part(out)
        with STILLS:
            media.run([paths.ffmpeg(), "-y", "-v", "error", "-i", str(path), "-vf", "thumbnail=40,scale=320:-2", "-frames:v", "1", "-q:v", "4", "-update", "1", str(tmp)], timeout=40)
        tmp.replace(out)
    return out


def _write(out: Path, data: bytes) -> None:
    if data[:3] != b"\xff\xd8\xff" and data[:8] != b"\x89PNG\r\n\x1a\n" and data[:4] != b"GIF8" and data[8:12] != b"WEBP":
        raise FootageError("That wasn't a picture.")
    tmp = media.part(out)
    tmp.write_bytes(data)
    tmp.replace(out)


# -- the two jobs ----------------------------------------------------------------------------------------------

def span(at: float, long: float) -> tuple[float, float]:
    """The stretch round a moment: a little before it, so the start of a shot isn't lost."""
    if long <= WHOLE:
        return 0.0, long
    a = min(max(0.0, at - 2.0), long - LONG)
    return round(a, 2), LONG


def stretch_key(source: str, iid: str, n: int, a: float) -> str:
    return net.key("stretch", source, iid, n, f"{a:.2f}")


def stretch_file(key: str) -> Path:
    return net.folder() / f"stretch-{key}.mp4"


def stretch(job: dict, say: Say) -> dict:
    say("find", "Finding the moment", 0)
    _, r = reel(job["source"], job["id"], int(job["reel"]))
    a, secs = span(float(job["at"]), length(r))
    key = stretch_key(job["source"], job["id"], int(job["reel"]), a)
    out, about = stretch_file(key), net.folder() / f"stretch-{key}.json"
    if not (out.is_file() and about.is_file()):
        url = net.lands(r["url"])
        v = look(url)
        w, h = size(v["width"], v["height"], v["sar"], r["shape"])
        fps = rate(v["fps"])
        say("get", "Getting this part of the film", 0)
        encode([*_from(url), "-ss", f"{a:.2f}", "-t", f"{secs:.2f}", "-i", url, "-map", "0:v:0", "-map", "0:a:0?", "-sn", "-dn", "-map_metadata", "-1",
                "-vf", f"{'yadif,' if v['woven'] else ''}scale={w}:{h}:flags=lanczos,setsar=1,fps={fps:.6f}", *x264(w, h)], out, secs, lambda x: say("get", "Getting this part of the film", x), url)
        got = media.probe(out)
        media.make_strip(out, out.with_suffix(".jpg"), got.duration, n=14, height=88)
        about.write_text(json.dumps({"key": key, "from": a, "seconds": round(got.duration, 3), "width": got.width, "height": got.height, "fps": got.fps, "sound": got.has_audio}))
        net.tidy()
    return {"kind": "stretch", **json.loads(about.read_text()), "source": job["source"], "id": job["id"], "reel": int(job["reel"])}


def clip(job: dict, say: Say) -> dict:
    """A stretch and the part of it to keep in one go, for when nobody looks at it in between."""
    s = stretch(job, say)
    a = min(max(0.0, float(job["at"]) - s["from"]), max(0.0, s["seconds"] - LEAST))
    return keep({**job, "key": s["key"], "in": a, "out": a + float(job["seconds"])}, say)


def keep(job: dict, say: Say) -> dict:
    """Part of a stretch, as a clip in the footage folder with its credit."""
    film, _ = reel(job["source"], job["id"], int(job["reel"]))
    src = stretch_file(str(job["key"]))
    try:
        s = json.loads((net.folder() / f"stretch-{job['key']}.json").read_text())
    except (OSError, ValueError):
        raise FootageError("That part of the film has to be fetched again.") from None
    a = min(max(0.0, float(job["in"])), max(0.0, s["seconds"] - LEAST))
    b = max(a + LEAST, min(float(job["out"]), s["seconds"]))
    say("save", "Saving the clip", 0)
    at = s["from"] + a
    info = library.facts(sources.NAMES[film["source"]], film["title"], film["by"], film["licence"], film["page"], film["credit"], film.get("careful", ""), at, at + b - a)
    tmp = library.workshop() / f"{job['key']}-{time.time_ns()}.mp4"
    try:
        encode(["-ss", f"{a:.3f}", "-t", f"{b - a:.3f}", "-i", str(src), "-map", "0:v:0", "-map", "0:a:0?", *library.tags(info), *x264(s["width"], s["height"], 16)], tmp, b - a, lambda x: say("save", "Saving the clip", x))
        out = library.shelve(tmp, info, f"{film['title']} {library.clock(at)}")
    finally:
        tmp.unlink(missing_ok=True)
    return {"kind": "keep", "file": str(out), "name": out.name}
