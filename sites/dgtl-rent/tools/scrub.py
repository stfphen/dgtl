#!/usr/bin/env python3
"""Build the scroll-scrub footage for flight.html from the walkthrough clips.

    python3 tools/scrub.py <clips-dir> [media-dir]

Writes walk-1280x720.mp4, walk-720x1280.mp4 and their posters into media-dir
(default: ./media, which is gitignored; see DEPLOY.md §5a).

The clips go back to back with HARD cuts and no cards or labels. Labels live in
the page, so they stay honest and editable. Seconds in this file are what FOOT in
public/flight.html maps t onto: change a duration here and you must change FOOT.

Encoding is for seeking, not playback: 24 fps, a keyframe every 4 frames
(-g 4, no B-frames), faststart. All-intra seeks fractionally faster at ~1.4×
the size; GOP 4 was the measured middle ground.
"""
import os
import subprocess
import sys

# (clip file stem, seconds used) — order and durations must match FOOT.
SEG = [
    ("01_ext", 6.0),          # FOOT t 0.00–0.25  exterior (AI-cleaned Google 3D render)
    ("02_arrival", 5.0),      # t 0.52–0.58  freight doors (IMG_9208)
    ("04_floor_dolly", 6.0),  # t 0.58–0.64  window wall (IMG_8825)
    ("03_span", 5.5),         # t 0.64–0.73  the span (IMG_7351)
    ("05_setup1", 6.0),       # t 0.73–0.82  concept render
    ("06_setup2", 6.0),       # t 0.82–0.91  concept render
    ("07_setup3", 6.0),       # t 0.91–1.00  concept render
]
SIZES = [(1280, 720), (720, 1280)]


def build(clips, out, w, h, crf="25", gop="4"):
    args = ["ffmpeg", "-v", "error", "-y"]
    for name, _ in SEG:
        args += ["-i", os.path.join(clips, name + ".mp4")]
    fc = [
        f"[{i}:v]trim=0:{d},setpts=PTS-STARTPTS,fps=24,"
        f"scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},setsar=1[s{i}]"
        for i, (_, d) in enumerate(SEG)
    ]
    fc.append("".join(f"[s{i}]" for i in range(len(SEG)))
              + f"concat=n={len(SEG)}:v=1:a=0,format=yuv420p[v]")
    args += ["-filter_complex", ";".join(fc), "-map", "[v]", "-an",
             "-c:v", "libx264", "-profile:v", "high", "-preset", "slow", "-crf", crf,
             "-g", gop, "-keyint_min", gop, "-sc_threshold", "0", "-bf", "0",
             "-movflags", "+faststart", out]
    subprocess.run(args, check=True)


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    clips = sys.argv[1]
    media = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), "..", "media")
    os.makedirs(media, exist_ok=True)
    missing = [n for n, _ in SEG if not os.path.exists(os.path.join(clips, n + ".mp4"))]
    if missing:
        sys.exit("missing clips: " + ", ".join(missing))
    for w, h in SIZES:
        out = os.path.join(media, f"walk-{w}x{h}.mp4")
        build(clips, out, w, h)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", "0.2", "-i", out, "-frames:v", "1",
                        "-q:v", "4", os.path.join(media, f"poster-{w}x{h}.jpg")], check=True)
        print(f"✓ {out}  {os.path.getsize(out) / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
