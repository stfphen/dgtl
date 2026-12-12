#!/usr/bin/env python3
"""
DGTL content pack — cut raw clips and photos to the DGTL Studios packaging spec.

    # one clip, one or more formats
    python3 tools/content-pack/dgtl_pack.py one CLIP.mov --page build --season S2 --ep 4 \\
        --series "The Build" --hook "14,000 sq ft and no lights yet." --captions CLIP.srt \\
        --formats 9x16,4x5 --cleared

    # a batch exported from the vault sheet (only rows marked Cleared are rendered)
    python3 tools/content-pack/dgtl_pack.py batch vault-week-12.csv

What every export gets (the "Packaging spec" in the DGTL Studios Season 2 strategy doc):
  * 9:16 1080x1920, 4:5 1080x1350 or 16:9 1920x1080 masters.
  * Cinematic footage that is much wider than the frame goes into a letterbox stack: the film
    uncropped in the middle, the title above, captions below. Everything else is cover-cropped.
  * The DGTL lockup at ~68% opacity in the page's fixed corner (pages.json).
  * The series tag ("S2 · EP 04 · THE BUILD") in gold and the hook line for the first 2.5 s.
  * Burned-in captions from an SRT, Manrope, white with a soft dark halo, split into 2-4 word beats,
    kept out of the bottom 20% and the right-edge button column of a vertical frame.
  * A 1-second end card with a gold line on 16:9 only; vertical pieces end clean so they loop.
  * iPhone HDR (HLG / Dolby Vision / PQ) is tone-mapped to SDR bt709 so exports don't look grey.
  * Names like S2_EP04_BUILD_lens_9x16_v1.mp4, written to the vault's exports/ folder.

Brand colours are read from the brand kit (engine/dgtl-brand-kit/assets/dgtl-tokens.css), never
hardcoded here. Requires ffmpeg (with libass and zimg; the Homebrew build has both) and Pillow.
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass, field
from fractions import Fraction
from pathlib import Path

try:  # Pillow renders the static brand layers; the pure helpers below work without it.
    from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps
except ImportError:  # pragma: no cover - reported at render time
    Image = None

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
TOKENS_CSS = REPO / "engine" / "dgtl-brand-kit" / "assets" / "dgtl-tokens.css"
FONTS_DIR = HERE / "fonts"
LOGO_PNG = HERE / "assets" / "dgtl-logo-white-gold.png"
PAGES_JSON = HERE / "pages.json"

FORMATS = {"9x16": (1080, 1920), "4x5": (1080, 1350), "16x9": (1920, 1080)}
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".tif", ".tiff", ".webp", ".heic", ".heif"}
VIDEO_EXTS = {".mov", ".mp4", ".m4v", ".mkv", ".avi", ".mts", ".mxf", ".webm"}

# Margins kept clear of platform UI, in output pixels. A vertical frame loses its bottom 20% to
# captions/handles and its right edge to the like/comment/share column.
SAFE = {
    "9x16": {"top": 150, "side": 64, "bottom": 384, "right": 140},
    "4x5": {"top": 48, "side": 48, "bottom": 96, "right": 48},
    "16x9": {"top": 48, "side": 56, "bottom": 72, "right": 56},
}
# Type sizes and the lockup width, in output pixels.
TYPE = {
    "9x16": {"logo": 210, "tag": 30, "hook": 74, "title": 58, "caption": 66, "endcard": 64},
    "4x5": {"logo": 180, "tag": 26, "hook": 62, "title": 50, "caption": 54, "endcard": 56},
    "16x9": {"logo": 200, "tag": 26, "hook": 64, "title": 52, "caption": 52, "endcard": 56},
}
HOOK_Y = {"9x16": 0.24, "4x5": 0.22, "16x9": 0.22}  # top of the hook block, as a share of height
OPEN_SECONDS = 2.5        # series tag + hook are on screen from 0 to here
ENDCARD_SECONDS = 1.0
LOGO_OPACITY = 0.68
LETTERBOX_ABOVE = 1.25    # auto: letterbox when the source is this much wider than the frame
NARROWEST_CROP = 0.5      # auto: refuse (would need a pillarbox) when narrower than this
STANDARD_FPS = [Fraction(24000, 1001), Fraction(24), Fraction(25), Fraction(30000, 1001),
                Fraction(30), Fraction(50), Fraction(60000, 1001), Fraction(60)]
AUDIO_FMT = "aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo"
# Frames carry their own colour properties and the encoder follows them, so tag them as SDR.
SDR_TAGS = "setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv"
FONT_FILES = {"semibold": "Manrope_600SemiBold.ttf", "bold": "Manrope_700Bold.ttf",
              "extrabold": "Manrope_800ExtraBold.ttf"}


class PackError(Exception):
    """A problem with one input that the user can fix; reported, never a traceback."""


# ── Brand ─────────────────────────────────────────────────────────────────────────────────────

def hex_to_rgb(value: str) -> tuple[int, int, int]:
    value = value.lstrip("#")
    return tuple(int(value[i:i + 2], 16) for i in (0, 2, 4))


def parse_tokens(css_text: str) -> dict[str, tuple[int, int, int]]:
    """Read the three colours the pack uses from the brand-kit token sheet."""
    wanted = {"gold": "--gold", "bg": "--bg", "text": "--text"}
    out = {}
    for key, var in wanted.items():
        # `--text\s*:` cannot match `--text-muted:`, so the exact token wins.
        m = re.search(re.escape(var) + r"\s*:\s*(#[0-9A-Fa-f]{6})\b", css_text)
        if not m:
            raise PackError(f"brand token {var} not found in {TOKENS_CSS}")
        out[key] = hex_to_rgb(m.group(1))
    return out


def load_tokens(path: Path = TOKENS_CSS) -> dict[str, tuple[int, int, int]]:
    if not path.exists():
        raise PackError(f"brand kit token sheet missing: {path}")
    return parse_tokens(path.read_text(encoding="utf-8"))


def load_pages(path: Path = PAGES_JSON) -> dict[str, dict]:
    pages = json.loads(path.read_text(encoding="utf-8"))["pages"]
    for name, page in pages.items():
        if page.get("corner") not in ("top-left", "top-right"):
            raise PackError(f"pages.json: {name}.corner must be top-left or top-right")
    return pages


def ass_colour(rgb: tuple[int, int, int], alpha: int = 0) -> str:
    """ASS colours are &HAABBGGRR, with alpha 00 = opaque."""
    r, g, b = rgb
    return f"&H{alpha:02X}{b:02X}{g:02X}{r:02X}"


def ffmpeg_colour(rgb: tuple[int, int, int]) -> str:
    return "0x" + "".join(f"{c:02X}" for c in rgb)


# ── Small parsers ─────────────────────────────────────────────────────────────────────────────

def parse_timecode(value) -> float | None:
    """'12', '12.5', '00:12', '1:02:03', '00:00:12,250' -> seconds. Blank -> None."""
    if value is None:
        return None
    text = str(value).strip().replace(",", ".")
    if not text:
        return None
    parts = text.split(":")
    if len(parts) > 3 or not all(re.fullmatch(r"\d+(\.\d+)?", p) for p in parts):
        raise PackError(f"not a timecode: {value!r}")
    seconds = 0.0
    for part in parts:
        seconds = seconds * 60 + float(part)
    return seconds


def parse_rate(value) -> Fraction | None:
    if not value or value in ("0/0", "N/A"):
        return None
    try:
        rate = Fraction(value)
    except (ValueError, ZeroDivisionError):
        return None
    return rate if rate > 0 else None


def snap_fps(rate: Fraction | None) -> Fraction:
    """iPhone footage is variable frame rate; exports are constant, snapped to a standard rate."""
    if not rate:
        return Fraction(30)
    return min(STANDARD_FPS, key=lambda s: abs(float(s) - float(rate)))


def fps_str(rate: Fraction) -> str:
    return str(rate.numerator) if rate.denominator == 1 else f"{rate.numerator}/{rate.denominator}"


def even(n: float) -> int:
    n = int(round(n))
    return n - (n % 2)


def slug(text: str) -> str:
    return re.sub(r"[^A-Za-z0-9]+", "-", text).strip("-")


def series_key(series: str) -> str:
    """'The Build' -> 'BUILD'; 'Previously on DGTL' -> 'PREVIOUSLY-ON-DGTL'."""
    key = re.sub(r"^THE\s+", "", series.strip().upper())
    return slug(key)


def series_tag(season: str, episode: int | None, series: str) -> str:
    """'S2 · EP 04 · THE BUILD'. No series and no episode -> no tag."""
    if not episode and not series.strip():
        return ""
    parts = [season.upper()]
    if episode:
        parts.append(f"EP {int(episode):02d}")
    if series:
        parts.append(series.strip().upper())
    return " · ".join(parts)


def output_name(season: str, episode: int | None, series: str, page: str, fmt: str,
                version: int, stem: str, ext: str) -> str:
    """S2_EP04_BUILD_lens_9x16_v1.mp4. Without an episode the source name keeps it unique."""
    parts = [season.upper() or "S0"]
    if episode:
        parts.append(f"EP{int(episode):02d}")
    if series:
        parts.append(series_key(series))
    if not episode:
        parts.append(slug(stem).upper() or "CLIP")
    parts += [page.lower(), fmt, f"v{int(version)}"]
    return "_".join(parts) + ext


def default_out_dir(source: Path) -> Path:
    """Vault layout: <shoot>/{raw,selects,exports}. Exports land beside raw/ and selects/."""
    parent = source.parent
    if parent.name.lower() in ("raw", "selects"):
        return parent.parent / "exports"
    return parent / "exports"


def media_kind(path: Path) -> str:
    ext = path.suffix.lower()
    if ext in IMAGE_EXTS:
        return "photo"
    if ext in VIDEO_EXTS:
        return "video"
    raise PackError(f"unsupported file type {ext!r}: {path.name}")


# ── Probe ─────────────────────────────────────────────────────────────────────────────────────

@dataclass
class Probe:
    width: int                 # display width, after rotation and non-square pixels
    height: int
    duration: float
    fps: Fraction
    has_audio: bool
    rotation: int = 0
    sar: Fraction = Fraction(1)
    transfer: str = ""
    primaries: str = ""
    matrix: str = ""

    @property
    def hdr(self) -> bool:
        return self.transfer in ("arib-std-b67", "smpte2084")


def parse_probe(data: dict) -> Probe:
    streams = data.get("streams") or []
    video = next((s for s in streams if s.get("codec_type") == "video"), None)
    if video is None:
        raise PackError("no video stream")
    rotation = 0
    for side in video.get("side_data_list") or []:
        if "rotation" in side:
            rotation = int(round(float(side["rotation"])))
    if not rotation and (video.get("tags") or {}).get("rotate"):
        rotation = int(video["tags"]["rotate"])
    sar = Fraction(1)
    raw_sar = video.get("sample_aspect_ratio")
    if raw_sar and raw_sar not in ("0:1", "1:1", "N/A"):
        num, den = (int(x) for x in raw_sar.split(":"))
        if num and den:
            sar = Fraction(num, den)
    width = int(round(int(video["width"]) * sar))
    height = int(video["height"])
    if abs(rotation) % 180 == 90:  # ffmpeg autorotates frames; layout must see display size
        width, height = height, width
    fps = snap_fps(parse_rate(video.get("avg_frame_rate")) or parse_rate(video.get("r_frame_rate")))
    duration = float((data.get("format") or {}).get("duration") or video.get("duration") or 0)
    return Probe(
        width=width, height=height, duration=duration, fps=fps,
        has_audio=any(s.get("codec_type") == "audio" for s in streams),
        rotation=rotation, sar=sar,
        transfer=video.get("color_transfer", ""), primaries=video.get("color_primaries", ""),
        matrix=video.get("color_space", ""),
    )


def probe(path: Path) -> Probe:
    out = run(["ffprobe", "-v", "error", "-print_format", "json", "-show_streams", "-show_format",
               str(path)], capture=True)
    return parse_probe(json.loads(out))


# ── Layout ────────────────────────────────────────────────────────────────────────────────────

@dataclass(frozen=True)
class Rect:
    x: int
    y: int
    w: int
    h: int

    @property
    def right(self) -> int:
        return self.x + self.w

    @property
    def bottom(self) -> int:
        return self.y + self.h


@dataclass
class Layout:
    fmt: str
    mode: str                  # crop | letterbox
    video: Rect                # where the picture sits in the frame
    hook_box: Rect
    hook_valign: str           # top | bottom
    title_box: Rect | None     # letterbox only: the band above the film (or below, if no captions)
    cap_align: int             # ASS: 2 = bottom-centre, 8 = top-centre
    cap_margin_v: int
    cap_margin_l: int
    cap_margin_r: int
    corner: str
    lock_bottom: int           # lowest pixel of the lockup + series tag block
    title_valign: str = "bottom"

    @property
    def size(self) -> tuple[int, int]:
        return FORMATS[self.fmt]


def choose_mode(src_w: int, src_h: int, fmt: str, requested: str = "auto") -> str:
    W, H = FORMATS[fmt]
    ratio = (src_w / src_h) / (W / H)  # >1: source wider than the frame
    if requested == "crop":
        return "crop"
    if requested == "letterbox":
        if ratio < 1:
            raise PackError(f"{fmt}: the source is narrower than the frame, so a letterbox would "
                            "need side bars (pillarbox), which this tool doesn't make. Use "
                            "--layout crop, or export vertical footage as 9x16 or 4x5.")
        return "letterbox"
    if ratio > LETTERBOX_ABOVE:
        return "letterbox"
    if ratio < NARROWEST_CROP:
        raise PackError(f"{fmt}: vertical footage into a wide frame would lose most of the "
                        "picture. Export it as 9x16 or 4x5, or force it with --layout crop.")
    return "crop"


def compute_layout(fmt: str, mode: str, src_w: int, src_h: int, corner: str,
                   logo_h: int, captions: bool = True) -> Layout:
    W, H = FORMATS[fmt]
    s, t = SAFE[fmt], TYPE[fmt]
    lock_bottom = s["top"] + logo_h + 12 + round(t["tag"] * 1.7)
    inner_l, inner_r = s["side"], W - s["right"]
    cap_l, cap_r = inner_l + 16, (W - inner_r) + 16
    crop_hook = Rect(inner_l + 24, max(lock_bottom + 48, round(H * HOOK_Y[fmt])),
                     (inner_r - 24) - (inner_l + 24), round(t["hook"] * 1.2 * 3))
    bottom_caps = (2, s["bottom"] + 40)
    if mode == "crop":
        return Layout(fmt, mode, Rect(0, 0, W, H), crop_hook, "top", None, *bottom_caps,
                      cap_l, cap_r, corner, lock_bottom)

    vh = min(even(W * src_h / src_w), H)
    vy = even((H - vh) / 2)
    video = Rect(0, vy, W, vh)
    zone_top, zone_bottom = lock_bottom + 24, vy - 32
    title_box = None
    if zone_bottom - zone_top >= round(t["title"] * 1.2):
        title_box = Rect(s["side"], zone_top, W - 2 * s["side"], zone_bottom - zone_top)
    below_top = video.bottom + 36
    cap_block = round(t["caption"] * 1.25 * 2)
    caps = (8, below_top) if below_top + cap_block <= H - s["bottom"] else bottom_caps
    if title_box:
        return Layout(fmt, mode, video, title_box, "bottom", title_box, *caps,
                      cap_l, cap_r, corner, lock_bottom)
    below = Rect(s["side"], video.bottom + 32, W - 2 * s["side"],
                 (H - s["bottom"]) - (video.bottom + 32))
    if not captions and below.h >= round(t["title"] * 1.2):
        # No room above the film and nothing below it: the title goes under the picture.
        return Layout(fmt, mode, video, crop_hook, "top", below, *caps, cap_l, cap_r, corner,
                      lock_bottom, title_valign="top")
    return Layout(fmt, mode, video, crop_hook, "top", None, *caps, cap_l, cap_r, corner,
                  lock_bottom)


# ── Captions ──────────────────────────────────────────────────────────────────────────────────

@dataclass
class Cue:
    start: float
    end: float
    text: str


def parse_srt(text: str) -> list[Cue]:
    cues = []
    blocks = re.split(r"\n\s*\n", text.replace("﻿", "").replace("\r\n", "\n").strip())
    stamp = re.compile(r"(\d+:\d{2}:\d{2}[,.]\d{1,3})\s*-->\s*(\d+:\d{2}:\d{2}[,.]\d{1,3})")
    for block in blocks:
        lines = [ln for ln in block.split("\n") if ln.strip()]
        for i, line in enumerate(lines):
            m = stamp.search(line)
            if m:
                body = " ".join(lines[i + 1:])
                body = re.sub(r"<[^>]+>|\{[^}]*\}", "", body).strip()
                if body:
                    cues.append(Cue(parse_timecode(m.group(1)), parse_timecode(m.group(2)), body))
                break
    return cues


def chunk_cues(cues: list[Cue], max_words: int = 4) -> list[Cue]:
    """Split long cues into short beats, timed in proportion to their length."""
    out = []
    for cue in cues:
        words = cue.text.split()
        if len(words) <= max_words:
            out.append(cue)
            continue
        n = math.ceil(len(words) / max_words)
        size, extra = divmod(len(words), n)
        groups, i = [], 0
        for k in range(n):
            take = size + (1 if k < extra else 0)
            groups.append(" ".join(words[i:i + take]))
            i += take
        total = sum(len(g) for g in groups)
        t = cue.start
        for k, g in enumerate(groups):
            end = cue.end if k == n - 1 else t + (cue.end - cue.start) * len(g) / total
            out.append(Cue(t, end, g))
            t = end
    return out


def shift_cues(cues: list[Cue], start: float, duration: float) -> list[Cue]:
    """Re-time cues to a trimmed clip that starts at `start` and runs `duration` seconds."""
    out = []
    for cue in cues:
        a, b = cue.start - start, cue.end - start
        if b <= 0 or a >= duration:
            continue
        out.append(Cue(max(a, 0.0), min(b, duration), cue.text))
    return out


def ass_time(seconds: float) -> str:
    cs = int(round(seconds * 100))
    h, cs = divmod(cs, 360000)
    m, cs = divmod(cs, 6000)
    s, cs = divmod(cs, 100)
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def build_ass(cues: list[Cue], layout: Layout, tokens: dict) -> str:
    """Captions are white (text token) with a soft dark halo (bg token) — never gold."""
    W, H = layout.size
    size = TYPE[layout.fmt]["caption"]
    style = ",".join(str(v) for v in [
        "Caption", "Manrope", size, ass_colour(tokens["text"]), ass_colour(tokens["text"]),
        ass_colour(tokens["bg"], 0x50), ass_colour(tokens["bg"], 0x80),
        -1, 0, 0, 0, 100, 100, 0, 0, 1, 3, 0,
        layout.cap_align, layout.cap_margin_l, layout.cap_margin_r, layout.cap_margin_v, 1,
    ])
    lines = [
        "[Script Info]", "ScriptType: v4.00+", f"PlayResX: {W}", f"PlayResY: {H}",
        "WrapStyle: 0", "ScaledBorderAndShadow: yes", "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, "
        "BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, "
        "BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        f"Style: {style}", "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]
    for cue in cues:
        text = cue.text.replace("\\", "/").replace("{", "(").replace("}", ")")
        lines.append(f"Dialogue: 0,{ass_time(cue.start)},{ass_time(cue.end)},Caption,,0,0,0,,"
                     f"{{\\blur4}}{text}")
    return "\n".join(lines) + "\n"


# ── Jobs and the manifest ─────────────────────────────────────────────────────────────────────

@dataclass
class Job:
    source: Path
    page: str
    season: str = "S2"
    episode: int | None = None
    series: str = ""
    hook: str = ""
    title: str = ""
    captions: Path | None = None
    start: float = 0.0
    end: float | None = None
    formats: list[str] = field(default_factory=lambda: ["9x16"])
    layout: str = "auto"
    focus: tuple[float, float] = (0.5, 0.5)
    audio: str = "keep"            # keep | mute | replace
    audio_replace: Path | None = None
    endcard: str | None = None
    version: int = 1
    cleared: bool = False
    row: int | None = None


def parse_formats(value: str) -> list[str]:
    formats = [f.strip().lower().replace(":", "x") for f in (value or "9x16").split(",") if f.strip()]
    bad = [f for f in formats if f not in FORMATS]
    if bad:
        raise PackError(f"unknown format {', '.join(bad)} (use {', '.join(FORMATS)})")
    return formats


def parse_focus(value: str) -> tuple[float, float]:
    parts = [p for p in str(value or "").replace(" ", "").split(",") if p]
    nums = [float(p) for p in parts] or [0.5]
    fx, fy = (nums + [0.5])[:2]
    if not (0 <= fx <= 1 and 0 <= fy <= 1):
        raise PackError("focus values run from 0 (left/top) to 1 (right/bottom)")
    return fx, fy


def audio_plan(tag: str, replace: str) -> tuple[str, Path | None]:
    """Map the vault's Audio tag to an action. Copyrighted music is muted unless replaced."""
    if replace:
        return "replace", Path(replace)
    tag = (tag or "").strip().lower()
    if tag in ("mute", "copyrighted music", "copyrighted"):
        return "mute", None
    return "keep", None


def norm_header(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", (name or "").strip().lower()).strip("_")


def read_manifest(path: Path, pages: dict) -> tuple[list[Job], list[tuple[int, str, str]]]:
    """Rows marked Cleared become jobs; every other row is listed with the reason it waits."""
    jobs, skipped = [], []
    base = path.parent
    with path.open(newline="", encoding="utf-8-sig") as fh:
        reader = csv.DictReader(fh)
        for number, raw in enumerate(reader, start=2):  # row 1 is the header
            row = {norm_header(k): (v or "").strip() for k, v in raw.items() if k}
            if not any(row.values()):
                continue
            src = row.get("source", "")
            clearance = row.get("clearance", "")
            if not src:
                skipped.append((number, "", "no source path"))
                continue
            if clearance.lower() != "cleared":
                skipped.append((number, src, f"clearance is {clearance or 'blank'!r}, not 'Cleared'"))
                continue
            try:
                page = row.get("page", "").lower()
                if page not in pages:
                    raise PackError(f"page {page or '(blank)'!r} is not in pages.json")
                source = Path(src).expanduser()
                source = source if source.is_absolute() else (base / source)
                audio, replace = audio_plan(row.get("audio", ""), row.get("audio_replace", ""))
                if replace and not replace.is_absolute():
                    replace = base / replace
                endcard = row.get("endcard", "")
                endcard = "" if endcard.lower() in ("none", "no", "-") else (endcard or None)
                caps = row.get("captions", "")
                caps_path = None
                if caps:
                    caps_path = Path(caps).expanduser()
                    caps_path = caps_path if caps_path.is_absolute() else base / caps_path
                jobs.append(Job(
                    source=source, page=page, season=(row.get("season") or "S2").upper(),
                    episode=int(row["episode"]) if row.get("episode") else None,
                    series=row.get("series", ""), hook=row.get("hook", ""),
                    title=row.get("title", ""), captions=caps_path,
                    start=parse_timecode(row.get("start")) or 0.0,
                    end=parse_timecode(row.get("end")),
                    formats=parse_formats(row.get("formats", "")),
                    layout=(row.get("layout") or "auto").lower(),
                    focus=parse_focus(row.get("focus", "")),
                    audio=audio, audio_replace=replace,
                    endcard=endcard,
                    version=int(row.get("version") or 1), cleared=True, row=number,
                ))
            except (PackError, ValueError) as exc:
                skipped.append((number, src, f"invalid row: {exc}"))
    return jobs, skipped


# ── Rendering: static layers (Pillow) ─────────────────────────────────────────────────────────

def require_pillow():
    if Image is None:
        raise PackError("Pillow is required: python3 -m pip install pillow")


def font(weight: str, size: int):
    return ImageFont.truetype(str(FONTS_DIR / FONT_FILES[weight]), size)


def text_width(fnt, text: str, tracking: float = 0) -> float:
    if not tracking:
        return fnt.getlength(text)
    return sum(fnt.getlength(ch) for ch in text) + tracking * max(len(text) - 1, 0)


def wrap_text(text: str, measure, max_width: float) -> list[str]:
    lines, cur = [], ""
    for word in text.split():
        trial = f"{cur} {word}".strip()
        if not cur or measure(trial) <= max_width:
            cur = trial
        else:
            lines.append(cur)
            cur = word
    if cur:
        lines.append(cur)
    return lines


def balance_text(text: str, measure, max_width: float) -> list[str]:
    """Same number of lines as a greedy wrap, but evened out, so no word sits alone."""
    lines = wrap_text(text, measure, max_width)
    if len(lines) < 2:
        return lines
    lo, hi = max(measure(w) for w in text.split()), max_width
    while hi - lo > 2:
        mid = (lo + hi) / 2
        if len(wrap_text(text, measure, mid)) <= len(lines):
            hi = mid
        else:
            lo = mid
    return wrap_text(text, measure, hi)


def fit_text(text: str, weight: str, size: int, box: Rect, line_h: float = 1.18):
    """Largest size (down to 70%) whose wrapped lines fit the box; else truncate with an ellipsis."""
    warning = None
    for step in range(7):
        s = max(int(size * (1 - 0.05 * step)), 1)
        fnt = font(weight, s)
        lines = balance_text(text, fnt.getlength, box.w)
        if len(lines) * round(s * line_h) <= box.h:
            return fnt, s, lines, warning
    max_lines = max(box.h // round(s * line_h), 1)
    lines = lines[:max_lines]
    lines[-1] = lines[-1].rstrip(".,;: ") + "…"
    warning = f"text too long for the frame, cut to {max_lines} line(s): {text!r}"
    return fnt, s, lines, warning


def draw_lines(layer, lines, fnt, size, fill, box: Rect, halign, valign, shadow_rgb,
               tracking: float = 0, line_h: float = 1.18):
    lh = round(size * line_h)
    block = lh * len(lines)
    y0 = {"top": box.y, "bottom": box.bottom - block, "middle": box.y + (box.h - block) // 2}[valign]
    placed = []
    for i, line in enumerate(lines):
        w = text_width(fnt, line, tracking)
        x = {"left": box.x, "right": box.right - w, "center": box.x + (box.w - w) / 2}[halign]
        placed.append((x, y0 + i * lh, line))

    def paint(draw, colour, dy=0):
        for x, y, line in placed:
            if not tracking:
                draw.text((x, y + dy), line, font=fnt, fill=colour)
                continue
            cx = x
            for ch in line:
                draw.text((cx, y + dy), ch, font=fnt, fill=colour)
                cx += fnt.getlength(ch) + tracking

    halo = Image.new("RGBA", layer.size, (0, 0, 0, 0))
    paint(ImageDraw.Draw(halo), shadow_rgb + (170,), dy=2)
    layer.alpha_composite(halo.filter(ImageFilter.GaussianBlur(max(2, size * 0.12))))
    paint(ImageDraw.Draw(layer), fill + (255,))


def load_logo():
    logo = Image.open(LOGO_PNG).convert("RGBA")
    return logo.crop(logo.getbbox())


def logo_height(fmt: str) -> int:
    logo = load_logo()
    return round(logo.height * TYPE[fmt]["logo"] / logo.width)


def render_layers(layout: Layout, job: Job, tokens: dict) -> tuple[dict, list[str]]:
    """Transparent full-frame PNG layers: lockup, tag, hook, title (any may be None)."""
    require_pillow()
    W, H = layout.size
    s, t = SAFE[layout.fmt], TYPE[layout.fmt]
    warnings = []
    blank = lambda: Image.new("RGBA", (W, H), (0, 0, 0, 0))  # noqa: E731

    lockup = blank()
    logo = load_logo()
    lw = t["logo"]
    logo = logo.resize((lw, round(logo.height * lw / logo.width)), Image.LANCZOS)
    lx = s["side"] if layout.corner == "top-left" else W - s["side"] - lw
    # A soft dark shadow keeps the watermark readable on bright footage.
    shadow = Image.new("RGBA", logo.size, tokens["bg"] + (0,))
    shadow.putalpha(logo.getchannel("A").point(lambda v: int(v * 0.45)))
    halo = blank()
    halo.alpha_composite(shadow, (lx, s["top"] + 2))
    lockup.alpha_composite(halo.filter(ImageFilter.GaussianBlur(6)))
    logo.putalpha(logo.getchannel("A").point(lambda v: int(v * LOGO_OPACITY)))
    lockup.alpha_composite(logo, (lx, s["top"]))
    layers = {"lockup": lockup, "tag": None, "hook": None, "title": None}

    tag_text = series_tag(job.season, job.episode, job.series)
    if tag_text:
        # Gold on a dark chip: legible on any footage, and gold stays a brand moment.
        tag = blank()
        size = t["tag"]
        fnt = font("extrabold", size)
        tracking = size * 0.14
        pad_x, pad_y = round(size * 0.55), round(size * 0.32)
        tw = round(text_width(fnt, tag_text, tracking))
        chip_w, chip_h = tw + 2 * pad_x, round(size * 1.3) + 2 * pad_y - round(size * 0.3)
        cx = s["side"] if layout.corner == "top-left" else W - s["side"] - chip_w
        cy = s["top"] + logo.height + 12
        ImageDraw.Draw(tag).rounded_rectangle((cx, cy, cx + chip_w, cy + chip_h),
                                              radius=round(size * 0.3),
                                              fill=tokens["bg"] + (150,))
        draw_lines(tag, [tag_text], fnt, size, tokens["gold"],
                   Rect(cx + pad_x, cy + pad_y - round(size * 0.12), tw, round(size * 1.3)),
                   "left", "top", tokens["bg"], tracking=tracking)
        layers["tag"] = tag

    for key, text in (("hook", job.hook), ("title", job.title)):
        if not text:
            continue
        if key == "title" and layout.title_box is None:
            why = ("the picture fills the frame, so there is no band for it" if layout.mode == "crop"
                   else "the bands around the picture are too thin in this format")
            warnings.append(f"{layout.fmt}: title skipped — {why}")
            continue
        box = layout.hook_box if key == "hook" else layout.title_box
        valign = layout.hook_valign if key == "hook" else layout.title_valign
        weight, size = ("extrabold", t["hook"]) if key == "hook" else ("extrabold", t["title"])
        fnt, fitted, lines, warn = fit_text(text, weight, size, box)
        if warn:
            warnings.append(f"{layout.fmt}: {warn}")
        layer = blank()
        draw_lines(layer, lines, fnt, fitted, tokens["text"], box, "center", valign, tokens["bg"])
        layers[key] = layer
    return layers, warnings


def merge(*layers):
    present = [lay for lay in layers if lay is not None]
    if not present:
        return None
    out = present[0].copy()
    for lay in present[1:]:
        out.alpha_composite(lay)
    return out


def render_endcard(fmt: str, line: str, tokens: dict):
    W, H = FORMATS[fmt]
    card = Image.new("RGBA", (W, H), tokens["bg"] + (255,))
    logo = load_logo()
    lw = round(W * 0.16)
    logo = logo.resize((lw, round(logo.height * lw / logo.width)), Image.LANCZOS)
    size = TYPE[fmt]["endcard"]
    gap = round(size * 0.8)
    block = logo.height + gap + round(size * 1.2)
    top = (H - block) // 2
    card.alpha_composite(logo, ((W - lw) // 2, top))
    fnt = font("extrabold", size)
    box = Rect(0, top + logo.height + gap, W, round(size * 1.2))
    ImageDraw.Draw(card).text((box.x + (W - fnt.getlength(line)) / 2, box.y), line, font=fnt,
                              fill=tokens["gold"] + (255,))
    return card


# ── Rendering: video (ffmpeg) ─────────────────────────────────────────────────────────────────

@dataclass
class VideoPlan:
    start: float
    duration: float
    audio: str                 # keep | mute | replace
    audio_replace: Path | None
    opening: bool              # an opening layer (tag/hook) exists
    after: bool                # a title that takes over once the opening ends
    captions: bool
    endcard: bool
    tonemap: bool
    focus: tuple[float, float]
    pad_colour: str


TRANSFER = {"arib-std-b67": "arib-std-b67", "smpte2084": "smpte2084"}
MATRIX = {"bt2020nc": "2020_ncl", "bt2020c": "2020_cl", "bt709": "709"}
PRIMARIES = {"bt2020": "2020", "bt709": "709", "smpte432": "smpte432"}


def tonemap_chain(p: Probe) -> str:
    tin = TRANSFER.get(p.transfer, "arib-std-b67")
    mat = MATRIX.get(p.matrix, "2020_ncl")
    pin = PRIMARIES.get(p.primaries, "2020")
    return (f"zscale=tin={tin}:min={mat}:pin={pin}:t=linear:npl=100,format=gbrpf32le,"
            "zscale=p=709,tonemap=tonemap=hable:desat=0,zscale=t=709:m=709:r=tv,format=yuv420p")


def build_video_cmd(source: Path, p: Probe, layout: Layout, plan: VideoPlan,
                    out_path: Path) -> list[str]:
    """argv for ffmpeg, run with cwd = the staging dir. User paths only ever appear after -i or
    as the output; the filter graph names staged files (captions.ass, fonts/) relatively."""
    W, H = layout.size
    fps = fps_str(p.fps)
    D = plan.duration
    args = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y"]
    if plan.start > 0:
        args += ["-ss", f"{plan.start:.3f}"]
    args += ["-t", f"{D:.3f}", "-i", str(source), "-i", "layer_always.png"]
    nxt = 2
    i_open = i_after = None
    if plan.opening:
        args += ["-i", "layer_opening.png"]
        i_open, nxt = nxt, nxt + 1
    if plan.after:
        args += ["-i", "layer_after.png"]
        i_after, nxt = nxt, nxt + 1
    if plan.audio == "replace":
        args += ["-i", str(plan.audio_replace)]
        i_aud, nxt = nxt, nxt + 1
    elif plan.audio == "mute" or not p.has_audio:
        args += ["-f", "lavfi", "-t", f"{D:.3f}", "-i", "anullsrc=r=48000:cl=stereo"]
        i_aud, nxt = nxt, nxt + 1
    else:
        i_aud = 0
    if plan.endcard:
        args += ["-loop", "1", "-framerate", fps, "-t", f"{ENDCARD_SECONDS}", "-i", "endcard.png",
                 "-f", "lavfi", "-t", f"{ENDCARD_SECONDS}", "-i", "anullsrc=r=48000:cl=stereo"]
        i_ec, i_eca = nxt, nxt + 1

    chain = []
    if p.sar != 1:
        chain.append("scale=iw*sar:ih")
    if plan.tonemap and p.hdr:
        chain.append(tonemap_chain(p))
    if layout.mode == "crop":
        fx, fy = plan.focus
        chain += [f"scale={W}:{H}:force_original_aspect_ratio=increase:flags=lanczos",
                  f"crop={W}:{H}:(iw-{W})*{fx}:(ih-{H})*{fy}"]
    else:
        v = layout.video
        chain += [f"scale={v.w}:{v.h}:flags=lanczos", f"pad={W}:{H}:{v.x}:{v.y}:color={plan.pad_colour}"]
    chain += [f"fps={fps}", "setsar=1", "format=yuv420p"]

    graph = [f"[0:v]{','.join(chain)}[base]", "[base][1:v]overlay=0:0[v1]"]
    cur = "v1"
    if i_open is not None:
        graph.append(f"[{cur}][{i_open}:v]overlay=0:0:enable='lt(t,{OPEN_SECONDS})'[v2]")
        cur = "v2"
    if i_after is not None:
        graph.append(f"[{cur}][{i_after}:v]overlay=0:0:enable='gte(t,{OPEN_SECONDS})'[v3]")
        cur = "v3"
    if plan.captions:
        graph.append(f"[{cur}]ass=captions.ass:fontsdir=fonts[v4]")
        cur = "v4"
    graph.append(f"[{cur}]format=yuv420p,{SDR_TAGS}[vmain]")
    if plan.audio == "replace":
        graph.append(f"[{i_aud}:a]{AUDIO_FMT},apad,atrim=end={D:.3f},"
                     f"afade=t=out:st={max(D - 1, 0):.3f}:d=1,asetpts=PTS-STARTPTS[amain]")
    elif i_aud == 0:
        graph.append(f"[0:a]{AUDIO_FMT},apad,atrim=end={D:.3f},asetpts=PTS-STARTPTS[amain]")
    else:
        graph.append(f"[{i_aud}:a]{AUDIO_FMT}[amain]")
    vout, aout = "vmain", "amain"
    if plan.endcard:
        graph += [f"[{i_ec}:v]fps={fps},setsar=1,format=yuv420p,{SDR_TAGS}[ecv]",
                  f"[{i_eca}:a]{AUDIO_FMT}[eca]",
                  "[vmain][amain][ecv][eca]concat=n=2:v=1:a=1[vout][aout]"]
        vout, aout = "vout", "aout"

    return args + [
        "-filter_complex", ";".join(graph), "-map", f"[{vout}]", "-map", f"[{aout}]",
        "-c:v", "libx264", "-profile:v", "high", "-preset", "medium", "-crf", "18",
        "-pix_fmt", "yuv420p", "-color_primaries", "bt709", "-color_trc", "bt709",
        "-colorspace", "bt709", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
        "-movflags", "+faststart", str(out_path),
    ]


def run(cmd: list[str], cwd: Path | None = None, capture: bool = False) -> str:
    if shutil.which(cmd[0]) is None:
        raise PackError(f"{cmd[0]} not found — install it (macOS: brew install ffmpeg)")
    proc = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    if proc.returncode != 0:
        tail = (proc.stderr or proc.stdout).strip().splitlines()[-6:]
        raise PackError(f"{cmd[0]} failed:\n    " + "\n    ".join(tail))
    return proc.stdout if capture else ""


@dataclass
class Opts:
    force: bool = False
    dry_run: bool = False
    cover: bool = True
    caption_words: int = 4
    tonemap: bool = True
    out: Path | None = None
    drafts: bool = False


def stage(tmp: Path):
    fonts = tmp / "fonts"
    fonts.mkdir(exist_ok=True)
    for name in FONT_FILES.values():
        shutil.copy(FONTS_DIR / name, fonts / name)


def pack_video(job: Job, fmt: str, dest: Path, tokens: dict, corner: str, opts: Opts,
               tmp: Path) -> list[str]:
    p = probe(job.source)
    end = min(job.end, p.duration) if job.end is not None else p.duration
    duration = end - job.start
    if duration <= 0.1:
        raise PackError(f"start {job.start:.2f}s is past the end of the clip ({p.duration:.2f}s)")
    mode = choose_mode(p.width, p.height, fmt, job.layout)
    layout = compute_layout(fmt, mode, p.width, p.height, corner, logo_height(fmt),
                            captions=bool(job.captions))
    layers, warnings = render_layers(layout, job, tokens)
    if p.hdr and opts.tonemap:
        warnings.append(f"{fmt}: HDR source ({p.transfer}) tone-mapped to SDR bt709")

    after = None
    opening = merge(layers["tag"], layers["hook"])
    if layers["title"] is not None:
        if layers["hook"] is not None:      # hook first, then the title takes over the band
            after = layers["title"]
        else:
            layers["lockup"] = merge(layers["lockup"], layers["title"])
    layers["lockup"].save(tmp / "layer_always.png")
    if opening is not None:
        opening.save(tmp / "layer_opening.png")
    if after is not None:
        after.save(tmp / "layer_after.png")

    captions = False
    if job.captions:
        if not job.captions.exists():
            raise PackError(f"captions file not found: {job.captions}")
        cues = shift_cues(chunk_cues(parse_srt(job.captions.read_text(encoding="utf-8-sig")),
                                     opts.caption_words), job.start, duration)
        if cues:
            (tmp / "captions.ass").write_text(build_ass(cues, layout, tokens), encoding="utf-8")
            captions = True
        else:
            warnings.append(f"{fmt}: no captions fall inside the trimmed clip")

    endcard = bool(job.endcard) and fmt == "16x9"
    if endcard:
        render_endcard(fmt, job.endcard, tokens).convert("RGB").save(tmp / "endcard.png")
    if job.audio == "replace" and not (job.audio_replace and job.audio_replace.exists()):
        raise PackError(f"replacement audio not found: {job.audio_replace}")

    plan = VideoPlan(start=job.start, duration=duration, audio=job.audio,
                     audio_replace=job.audio_replace, opening=opening is not None,
                     after=after is not None, captions=captions, endcard=endcard,
                     tonemap=opts.tonemap, focus=job.focus, pad_colour=ffmpeg_colour(tokens["bg"]))
    cmd = build_video_cmd(job.source, p, layout, plan, dest)
    if opts.dry_run:
        print("    " + shlex.join(cmd))
        return warnings
    dest.parent.mkdir(parents=True, exist_ok=True)
    run(cmd, cwd=tmp)
    if opts.cover and fmt in ("9x16", "4x5"):
        cover = dest.with_name(dest.stem + "_cover.jpg")
        run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-ss",
             f"{min(1.0, duration / 2):.2f}", "-i", str(dest), "-frames:v", "1", "-q:v", "2",
             str(cover)])
    return warnings


# ── Rendering: photos ─────────────────────────────────────────────────────────────────────────

def open_photo(path: Path, tmp: Path):
    require_pillow()
    src = path
    if path.suffix.lower() in (".heic", ".heif"):
        if shutil.which("sips") is None:
            raise PackError("HEIC needs macOS sips (or convert the photo to JPEG first)")
        src = tmp / (path.stem + ".jpg")
        run(["sips", "-s", "format", "jpeg", str(path), "--out", str(src)])
    img = ImageOps.exif_transpose(Image.open(src))
    return img.convert("RGB")


def pack_photo(job: Job, fmt: str, dest: Path, tokens: dict, corner: str, opts: Opts,
               tmp: Path) -> list[str]:
    img = open_photo(job.source, tmp)
    W, H = FORMATS[fmt]
    mode = choose_mode(img.width, img.height, fmt, job.layout)
    layout = compute_layout(fmt, mode, img.width, img.height, corner, logo_height(fmt),
                            captions=False)
    canvas = Image.new("RGBA", (W, H), tokens["bg"] + (255,))
    if mode == "crop":
        scale = max(W / img.width, H / img.height)
        rw, rh = math.ceil(img.width * scale), math.ceil(img.height * scale)
        big = img.resize((rw, rh), Image.LANCZOS)
        fx, fy = job.focus
        x, y = round((rw - W) * fx), round((rh - H) * fy)
        canvas.paste(big.crop((x, y, x + W, y + H)), (0, 0))
    else:
        v = layout.video
        canvas.paste(img.resize((v.w, v.h), Image.LANCZOS), (v.x, v.y))
    layers, warnings = render_layers(layout, job, tokens)
    text = layers["title"] if layers["title"] is not None else layers["hook"]
    for layer in (layers["lockup"], layers["tag"], text):
        if layer is not None:
            canvas.alpha_composite(layer)
    if opts.dry_run:
        print(f"    would write {dest}")
        return warnings
    dest.parent.mkdir(parents=True, exist_ok=True)
    canvas.convert("RGB").save(dest, "JPEG", quality=92, subsampling=0)
    return warnings


# ── Orchestration ─────────────────────────────────────────────────────────────────────────────

@dataclass
class Result:
    job: Job
    fmt: str
    dest: Path | None
    status: str                # written | exists | failed | dry-run
    message: str = ""
    warnings: list[str] = field(default_factory=list)


def run_job(job: Job, pages: dict, tokens: dict, opts: Opts) -> list[Result]:
    results = []
    try:
        if not job.source.exists():
            raise PackError(f"source not found: {job.source}")
        kind = media_kind(job.source)
    except PackError as exc:
        return [Result(job, ",".join(job.formats), None, "failed", str(exc))]
    corner = pages[job.page]["corner"]
    if job.endcard is None:
        job.endcard = pages[job.page].get("endcard") or None
    out_dir = opts.out or default_out_dir(job.source)
    draft = not job.cleared
    if draft:
        out_dir = out_dir / "drafts"
    for fmt in job.formats:
        name = output_name(job.season, job.episode, job.series, job.page, fmt, job.version,
                           job.source.stem, ".mp4" if kind == "video" else ".jpg")
        dest = out_dir / (("DRAFT_" if draft else "") + name)
        if dest.exists() and not opts.force:
            results.append(Result(job, fmt, dest, "exists", "already exported (--force to redo)"))
            continue
        with tempfile.TemporaryDirectory(prefix="dgtl-pack-") as tmp_name:
            tmp = Path(tmp_name)
            stage(tmp)
            try:
                packer = pack_video if kind == "video" else pack_photo
                warnings = packer(job, fmt, dest, tokens, corner, opts, tmp)
                status = "dry-run" if opts.dry_run else "written"
                results.append(Result(job, fmt, dest, status, warnings=warnings))
            except PackError as exc:
                results.append(Result(job, fmt, dest, "failed", str(exc)))
    return results


def report(results: list[Result], skipped: list[tuple[int, str, str]]) -> int:
    for r in results:
        label = f"row {r.job.row}: " if r.job.row else ""
        target = r.dest.name if r.dest else r.job.source.name
        print(f"  {r.status:<8} {label}{target}" + (f" — {r.message}" if r.message else ""))
        for w in r.warnings:
            print(f"           note: {w}")
    if skipped:
        print(f"\n  Waiting on clearance or fixes ({len(skipped)} row(s), not rendered):")
        for number, src, reason in skipped:
            print(f"    row {number}: {src or '(no source)'} — {reason}")
    written = sum(r.status == "written" for r in results)
    failed = sum(r.status == "failed" for r in results)
    print(f"\n  {written} written · {failed} failed · "
          f"{sum(r.status == 'exists' for r in results)} already there · {len(skipped)} skipped")
    if any(r.status == "written" and r.dest and r.dest.parent.name == "drafts" for r in results):
        print("  Drafts are not cleared to post: clear the rights, then re-export with --cleared.")
    return 1 if failed else 0


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(prog="dgtl_pack.py", description=__doc__.split("\n\n")[0],
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)

    def common(p):
        p.add_argument("--out", type=Path, help="output folder (default: the vault's exports/ next to the source)")
        p.add_argument("--force", action="store_true", help="re-export files that already exist")
        p.add_argument("--dry-run", action="store_true", help="print the ffmpeg commands, write nothing")
        p.add_argument("--no-cover", action="store_true", help="skip the cover JPG for 9x16 and 4x5 videos")
        p.add_argument("--no-tonemap", action="store_true", help="don't convert HDR footage to SDR")
        p.add_argument("--caption-words", type=int, default=4, help="max words per caption beat (default 4)")

    one = sub.add_parser("one", help="package one clip or photo")
    one.add_argument("source", type=Path)
    one.add_argument("--page", required=True, help="hub, lens, nights or build (pages.json)")
    one.add_argument("--season", default="S2")
    one.add_argument("--ep", type=int, help="episode number")
    one.add_argument("--series", default="", help='e.g. "The Build"')
    one.add_argument("--hook", default="", help="on-screen hook line for the first 2.5 s")
    one.add_argument("--title", default="", help="title above the film in the letterbox stack")
    one.add_argument("--captions", type=Path, help="SRT file, timed to the source clip")
    one.add_argument("--start", help="in point, e.g. 00:12 (the vault's hook timestamp)")
    one.add_argument("--end", help="out point")
    one.add_argument("--formats", default="9x16", help="comma list of 9x16, 4x5, 16x9")
    one.add_argument("--layout", default="auto", choices=["auto", "crop", "letterbox"])
    one.add_argument("--focus", default="0.5", help="crop centre x[,y], 0-1 (default 0.5)")
    one.add_argument("--audio", default="keep",
                     help="keep, mute, or a path to a licensed track that replaces the sound")
    one.add_argument("--endcard", help="gold end-card line for 16x9 (default from pages.json)")
    one.add_argument("--no-endcard", action="store_true")
    one.add_argument("--version", type=int, default=1, dest="ver")
    one.add_argument("--cleared", action="store_true",
                     help="the rights are cleared; without it the export is a DRAFT in exports/drafts/")
    common(one)

    batch = sub.add_parser("batch", help="package every Cleared row of a vault CSV")
    batch.add_argument("manifest", type=Path)
    common(batch)
    return ap


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        tokens = load_tokens()
        pages = load_pages()
        require_pillow()
        opts = Opts(force=args.force, dry_run=args.dry_run, cover=not args.no_cover,
                    caption_words=max(args.caption_words, 1), tonemap=not args.no_tonemap,
                    out=args.out)
        skipped: list[tuple[int, str, str]] = []
        if args.cmd == "one":
            page = args.page.lower()
            if page not in pages:
                raise PackError(f"--page must be one of {', '.join(pages)}")
            if args.audio in ("keep", "mute"):
                audio, replace = args.audio, None
            else:
                audio, replace = "replace", Path(args.audio).expanduser()
            jobs = [Job(source=args.source.expanduser(), page=page, season=args.season.upper(),
                        episode=args.ep, series=args.series, hook=args.hook, title=args.title,
                        captions=args.captions, start=parse_timecode(args.start) or 0.0,
                        end=parse_timecode(args.end), formats=parse_formats(args.formats),
                        layout=args.layout, focus=parse_focus(args.focus), audio=audio,
                        audio_replace=replace,
                        endcard="" if args.no_endcard else args.endcard, version=args.ver,
                        cleared=args.cleared)]
        else:
            if not args.manifest.exists():
                raise PackError(f"manifest not found: {args.manifest}")
            jobs, skipped = read_manifest(args.manifest, pages)
        results = []
        for job in jobs:
            results += run_job(job, pages, tokens, opts)
        return report(results, skipped)
    except PackError as exc:
        print(f"dgtl_pack: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
