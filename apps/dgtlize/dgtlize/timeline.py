"""Editable timelines for finishing a cut in another editor.

Each export writes the same edit twice, pointing at the ORIGINAL clips
at their real source timecode:

    .otio  OpenTimelineIO JSON: DaVinci Resolve (18.5+) and Premiere Pro (26+) import it
    .xml   Final Cut Pro 7 XML (xmeml): Premiere Pro and DaVinci Resolve import it

Both are written by hand from the plan, with no OTIO library needed at runtime. They
carry the cuts, source in-points, each shot's speed (a constant retime, so slow motion
lines up) and the music bed on a 1080x1920 sequence. Every cut is a hard cut, so the
timeline is the same edit as the MP4; only the optional waveform overlay and the 9:16
reframe exist in the MP4 alone. CapCut can't import either format (it imports media,
not projects), so CapCut users take the MP4.
"""

from __future__ import annotations

import json
from pathlib import Path
from urllib.parse import quote
from xml.sax.saxutils import escape

from .director import Shot


def _rt(value: float, rate: float) -> dict:
    return {"OTIO_SCHEMA": "RationalTime.1", "rate": float(rate), "value": float(value)}


def _range(start: float, dur: float, rate: float) -> dict:
    return {"OTIO_SCHEMA": "TimeRange.1", "start_time": _rt(start, rate), "duration": _rt(dur, rate)}


def _url(path: str) -> str:
    return "file://" + quote(str(Path(path).resolve()))


def _src_rate(sh: Shot) -> float:
    return sh.src_fps if sh.src_fps > 1 else 30.0


def otio(plan: dict, shots: dict[str, Shot], audio_path: str, audio_duration: float,
         name: str) -> dict:
    fps = float(plan["fps"])
    clips = []
    for s in plan["segments"]:
        sh = shots[s["shot"]]
        rate = _src_rate(sh)
        src_start = (sh.window_start + s["src_in"]) * rate
        speed = float(s.get("rate", 1.0))
        dur = (s["f1"] - s["f0"]) / fps * rate * speed
        effects = [] if abs(speed - 1.0) < 1e-3 else [
            {"OTIO_SCHEMA": "LinearTimeWarp.1", "name": "speed", "effect_name": "LinearTimeWarp",
             "time_scalar": speed, "metadata": {}}]
        clips.append({
            "OTIO_SCHEMA": "Clip.1", "name": sh.name, "source_range": _range(round(src_start), round(dur), rate),
            "media_reference": {
                "OTIO_SCHEMA": "ExternalReference.1", "name": sh.name, "target_url": _url(sh.path),
                "available_range": _range(0, round(sh.src_duration * rate), rate), "metadata": {}},
            "effects": effects, "markers": [], "enabled": True,
            "metadata": {"dgtlize": {"segment": s["index"], "rate": speed, "reasons": s["reasons"]}},
        })
    music = {
        "OTIO_SCHEMA": "Clip.1", "name": Path(audio_path).name,
        "source_range": _range(round(plan["start"] * fps), plan["frames"], fps),
        "media_reference": {"OTIO_SCHEMA": "ExternalReference.1", "name": Path(audio_path).name,
                            "target_url": _url(audio_path),
                            "available_range": _range(0, round(audio_duration * fps), fps), "metadata": {}},
        "effects": [], "markers": [], "enabled": True, "metadata": {},
    }
    track = lambda nm, kind, children: {   # noqa: E731
        "OTIO_SCHEMA": "Track.1", "name": nm, "kind": kind, "children": children,
        "source_range": None, "effects": [], "markers": [], "enabled": True, "metadata": {}}
    markers = [{"OTIO_SCHEMA": "Marker.2", "name": "drop", "color": "RED", "comment": "",
                "marked_range": _range(plan["drop"], 0, fps), "metadata": {}}] if plan.get("drop") else []
    return {
        "OTIO_SCHEMA": "Timeline.1", "name": name, "global_start_time": _rt(0, fps),
        "metadata": {"dgtlize": {"pace": plan["pace"], "bpm": plan["bpm"], "width": 1080, "height": 1920}},
        "tracks": {"OTIO_SCHEMA": "Stack.1", "name": "tracks", "source_range": None, "effects": [],
                   "markers": markers, "enabled": True, "metadata": {},
                   "children": [track("V1", "Video", clips), track("A1", "Audio", [music])]},
    }


def _rate_xml(fps: float) -> str:
    base = int(round(fps))
    ntsc = "TRUE" if abs(fps - base) > 0.005 else "FALSE"
    return f"<rate><timebase>{base}</timebase><ntsc>{ntsc}</ntsc></rate>"


def _speed_xml(speed: float) -> str:
    """A constant retime, written the way Premiere and Resolve read it from FCP7 XML."""
    if abs(speed - 1.0) < 1e-3:
        return ""
    return ("<filter><effect><name>Time Remap</name><effectid>timeremap</effectid>"
            "<effectcategory>motion</effectcategory><effecttype>motion</effecttype>"
            "<mediatype>video</mediatype>"
            "<parameter><parameterid>variablespeed</parameterid><name>variablespeed</name>"
            "<valuemin>0</valuemin><valuemax>1</valuemax><value>0</value></parameter>"
            "<parameter><parameterid>speed</parameterid><name>speed</name>"
            f"<valuemin>-100000</valuemin><valuemax>100000</valuemax><value>{speed * 100:.2f}</value></parameter>"
            "<parameter><parameterid>reverse</parameterid><name>reverse</name><value>FALSE</value></parameter>"
            "<parameter><parameterid>frameblending</parameterid><name>frameblending</name>"
            "<value>FALSE</value></parameter></effect></filter>")


def fcp7_xml(plan: dict, shots: dict[str, Shot], audio_path: str, audio_duration: float,
             name: str) -> str:
    fps = float(plan["fps"])
    seq_rate = _rate_xml(fps)
    seen: set[str] = set()
    items = []
    for s in plan["segments"]:
        sh = shots[s["shot"]]
        rate = _src_rate(sh)
        src_in = int(round((sh.window_start + s["src_in"]) * rate))
        speed = float(s.get("rate", 1.0))
        src_out = src_in + int(round((s["f1"] - s["f0"]) / fps * rate * speed))
        fid = f"file-{sh.id}"
        if fid in seen:
            file_xml = f'<file id="{fid}"/>'
        else:
            seen.add(fid)
            file_xml = (f'<file id="{fid}"><name>{escape(sh.name)}</name>'
                        f"<pathurl>{escape(_url(sh.path).replace('file://', 'file://localhost', 1))}</pathurl>"
                        f"{_rate_xml(rate)}<duration>{int(round(sh.src_duration * rate))}</duration>"
                        f"<media><video><samplecharacteristics>{_rate_xml(rate)}</samplecharacteristics></video></media>"
                        f"</file>")
        items.append(
            f'<clipitem id="clipitem-{s["index"] + 1}"><name>{escape(sh.name)}</name>'
            f"<duration>{int(round(sh.src_duration * rate))}</duration>{_rate_xml(rate)}"
            f"<start>{s['f0']}</start><end>{s['f1']}</end><in>{src_in}</in><out>{src_out}</out>"
            f"{file_xml}{_speed_xml(speed)}</clipitem>")
    a_name = escape(Path(audio_path).name)
    a_in = int(round(plan["start"] * fps))
    audio_item = (
        f'<clipitem id="clipitem-music"><name>{a_name}</name>'
        f"<duration>{int(round(audio_duration * fps))}</duration>{seq_rate}"
        f"<start>0</start><end>{plan['frames']}</end><in>{a_in}</in><out>{a_in + plan['frames']}</out>"
        f'<file id="file-music"><name>{a_name}</name>'
        f"<pathurl>{escape(_url(audio_path).replace('file://', 'file://localhost', 1))}</pathurl>"
        f"{seq_rate}<duration>{int(round(audio_duration * fps))}</duration>"
        f"<media><audio><channelcount>2</channelcount></audio></media></file></clipitem>")
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n<xmeml version="4">'
        f'<sequence id="sequence-1"><name>{escape(name)}</name><duration>{plan["frames"]}</duration>{seq_rate}'
        f"<timecode>{seq_rate}<string>00:00:00:00</string><frame>0</frame><displayformat>NDF</displayformat></timecode>"
        "<media><video><format><samplecharacteristics>"
        f"{seq_rate}<width>1080</width><height>1920</height><pixelaspectratio>square</pixelaspectratio>"
        "<fielddominance>none</fielddominance></samplecharacteristics></format>"
        f"<track>{''.join(items)}</track></video>"
        f"<audio><track>{audio_item}</track></audio></media></sequence></xmeml>\n")


def write(plan: dict, shots: dict[str, Shot], audio_path: str, audio_duration: float,
          base: Path, name: str) -> list[Path]:
    o = base.with_suffix(".otio")
    o.write_text(json.dumps(otio(plan, shots, audio_path, audio_duration, name), indent=1))
    x = base.with_suffix(".xml")
    x.write_text(fcp7_xml(plan, shots, audio_path, audio_duration, name))
    return [o, x]
