"""When each word is said.

The words on screen are the script's own; a recogniser is only asked when they were said, never what
they were. In order of preference: a recording heard by faster-whisper on this Mac, a transcript with
times (VTT or SRT), or an even estimate from the length of the words.
"""

from __future__ import annotations

import difflib
import json
import os
import re
import subprocess
from pathlib import Path

from .. import paths
from .project import MotionError

# Run by another project's Python, so it is a string: that Python has faster-whisper and this one
# doesn't. -I and -B keep it from reading or writing anything beside it, and it never downloads.
_LISTEN = r"""
import json, os, sys
os.environ["HF_HUB_OFFLINE"] = "1"
from faster_whisper import WhisperModel
m = WhisperModel(sys.argv[2], device="cpu", compute_type="int8", cpu_threads=max(2, (os.cpu_count() or 4) // 3))
seg, _ = m.transcribe(sys.argv[1], word_timestamps=True, beam_size=3, language="en", condition_on_previous_text=False)
print(json.dumps([[w.word.strip(), round(w.start, 3), round(w.end, 3)] for s in seg for w in s.words or []]))
"""


def listener() -> str | None:
    """A Python with faster-whisper: DGTLIZE_LISTEN, the DGTL Studio's, or ClipVault's."""
    env, home = os.environ.get("DGTLIZE_LISTEN"), Path.home()
    if env is not None:                                  # named, or set empty to do without
        return env if env and Path(env).is_file() else None
    for p in (home / ".dgtl-studio/listen/bin/python", home / "Documents/clip-vault/.venv-studio/bin/python"):
        if p.is_file():
            return str(p)
    return None


def _token(w: str) -> str:
    return re.sub(r"[^a-z0-9.]", "", w.lower().replace("%", "")).strip(".")


def _stretch(path: str, start: float, end: float | None, out: Path) -> Path:
    cmd = [paths.ffmpeg(), "-y", "-v", "error", "-ss", f"{start:.3f}", *(["-to", f"{end:.3f}"] if end else []), "-i", str(path),
           "-vn", "-ac", "1", "-ar", "16000", str(out)]
    subprocess.run(cmd, check=True, timeout=300)
    return out


def listen(path: str, start: float, end: float | None, work: Path) -> list[dict]:
    """[{t, d, w}] as heard, or [] when nothing on this Mac can listen."""
    py = listener()
    if not py:
        return []
    wav = _stretch(path, start, end, work / "voice-16k.wav")
    try:
        r = subprocess.run([py, "-I", "-B", "-c", _LISTEN, str(wav), os.environ.get("DGTLIZE_LISTEN_MODEL", "small.en")],
                           capture_output=True, text=True, timeout=900, cwd=str(work))
    except subprocess.TimeoutExpired:                    # a very busy Mac: the times it already has will do
        return []
    finally:
        wav.unlink(missing_ok=True)
    if r.returncode:
        return []
    try:
        heard = json.loads(r.stdout.strip().splitlines()[-1])
    except (json.JSONDecodeError, IndexError):
        return []
    out: list[dict] = []
    for w, a, b in heard:
        if out and re.match(r"[.,]\d", w):              # "10" ",000" is one word
            out[-1]["w"] += w
            out[-1]["d"] = max(0.05, b - out[-1]["t"])
        else:
            out.append({"t": a, "d": max(0.05, b - a), "w": w})
    return out


def spread(script: list[str], start: float, end: float) -> list[dict]:
    """Share a stretch of time out by the length of the words, a little extra at each stop."""
    weight = [len(re.sub(r"\W", "", w)) + 1.6 + (3.0 if re.search(r"[.?!:]$", w) else 1.4 if w.endswith(",") else 0) + 1.2 * len(re.findall(r"\d", w)) for w in script]
    total, t, out = sum(weight) or 1.0, start, []
    for w, k in zip(script, weight):
        d = (end - start) * k / total
        out.append({"t": round(t, 3), "d": round(d * 0.85, 3), "w": w})
        t += d
    return out


def align(script: str, heard: list[dict], length: float) -> list[dict]:
    """The script's words with the recogniser's times. Words it missed are shared out between the ones it got."""
    want = script.split()
    if not heard:
        return spread(want, 0.0, length)
    a, b = [_token(w) for w in want], [_token(h["w"]) for h in heard]
    times: list[dict | None] = [None] * len(want)
    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        if tag == "equal":
            for i, j in zip(range(i1, i2), range(j1, j2)):
                times[i] = {"t": heard[j]["t"], "d": heard[j]["d"], "w": want[i]}
        elif tag == "replace":                     # "three hundred" for "300": the same moment, other words
            for w, i in zip(spread(want[i1:i2], heard[j1]["t"], heard[j2 - 1]["t"] + heard[j2 - 1]["d"]), range(i1, i2)):
                times[i] = w
    i = 0
    while i < len(want):
        if times[i]:
            i += 1
            continue
        j = i
        while j < len(want) and not times[j]:
            j += 1
        lo = times[i - 1]["t"] + times[i - 1]["d"] if i else 0.0
        hi = times[j]["t"] if j < len(want) else length
        for w, n in zip(spread(want[i:j], lo, max(lo + 0.05, hi)), range(i, j)):
            times[n] = w
        i = j
    out, last = [], 0.0
    for w in times:
        w["t"] = round(max(last, w["t"]), 3)
        last = w["t"] + 0.01
        out.append(w)
    return out


_STAMP = re.compile(r"(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{3})\s*-->\s*(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{3})")


def cues(path: str | Path) -> list[dict]:
    """A VTT or SRT file as [{start, end, who, text}]."""
    out: list[dict] = []
    for block in re.split(r"\n\s*\n", Path(path).read_text(encoding="utf-8", errors="replace").replace("\r", "")):
        m = _STAMP.search(block)
        if not m:
            continue
        h1, m1, s1, f1, h2, m2, s2, f2 = (int(x or 0) for x in m.groups())
        text = " ".join(block[m.end():].split("\n")[1:]).strip()
        who = re.match(r"<v ([^>]+)>", text)
        out.append({"start": h1 * 3600 + m1 * 60 + s1 + f1 / 1000, "end": h2 * 3600 + m2 * 60 + s2 + f2 / 1000,
                    "who": who.group(1) if who else "", "text": re.sub(r"<[^>]+>", "", text).strip()})
    return out


def from_cues(rows: list[dict], start: float, end: float) -> list[dict]:
    """Words of the cues inside a stretch, each cue's own time shared out, counted from the stretch's start."""
    out: list[dict] = []
    for c in rows:
        if c["start"] >= start - 0.05 and c["end"] <= end + 0.05:
            out += spread(c["text"].split(), c["start"] - start, c["end"] - start)
    return out


def time_project(p: dict, work: Path) -> dict:
    """Fill p["words"] from its voice and script. Says how it knew in p["timed"]."""
    v = p.get("voice")
    if not v:
        return {**p, "words": [], "timed": "none"}
    from ..media import probe
    if not Path(v["path"]).is_file():
        raise MotionError(f"The voice recording is gone: {v['path']}")
    start = v.get("start", 0.0)
    end = v.get("end") or probe(v["path"]).duration
    heard = listen(v["path"], start, end, work)
    if heard and not p.get("script", "").strip():       # nothing written down: what was heard is the script
        return {**p, "script": " ".join(h["w"] for h in heard), "words": [{**h, "t": round(h["t"], 3), "d": round(h["d"], 3)} for h in heard], "timed": "heard"}
    if not p.get("script", "").strip():
        raise MotionError("Write or paste what is said first. Nothing on this Mac can listen to it.")
    if heard:
        return {**p, "words": align(p["script"], heard, end - start), "timed": "heard"}
    if p.get("words"):
        return {**p, "timed": "transcript"}
    return {**p, "words": spread(p["script"].split(), 0.0, end - start), "timed": "estimated"}
