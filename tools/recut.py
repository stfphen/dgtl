#!/usr/bin/env python3
"""Cut a creator's own films to a moment of an Influence Journal podcast episode, as one vertical video.

  python3 tools/recut.py formats                 the formats, and what each is for
  python3 tools/recut.py library <creator>       what is in a creator's media library, and what is cleared
  python3 tools/recut.py lines <episode>         every line of a mixed episode, with the number and time a recut uses
  python3 tools/recut.py check <slug>            the recut can be made: films, times, rights, the episode's sound
  python3 tools/recut.py render <slug>           dist/recuts/<slug>/: the video, a contact sheet and what is left to clear

A recut is data: recuts/<slug>/recut.json. The films stay in ~/.dgtl-studio/creators and are never committed, and their own
sound is never used. Nothing here posts anything. The contract is recuts/README.md.
"""
import argparse
import html
import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RECUTS = ROOT / "recuts"
WORK = ROOT / "dist" / "recuts"            # gitignored
CREATORS = Path(os.environ.get("DGTL_CREATORS") or Path.home() / ".dgtl-studio" / "creators")
FORMATS = json.loads((RECUTS / "formats.json").read_text(encoding="utf-8"))["formats"]
FPS, W, H = 30, 1080, 1920
AI_LABEL = "Voices, music and sound are AI"

sys.path.insert(0, str(ROOT / "tools"))
import podcast as pod  # noqa: E402


class RecutError(Exception):
    pass


# ---------------------------------------------------------------- times

def seconds_of(ref, lines):
    """'7.1' is when chapter 7 line 1 starts in the episode. '7.1+2.5' and '7.1-1' move it."""
    m = re.fullmatch(r"(\d+)\.(\d+)([+-]\d+(?:\.\d+)?)?", str(ref))
    if not m or (int(m[1]), int(m[2])) not in lines:
        raise RecutError(f"{ref!r} is not a line of this episode: run lines")
    return lines[int(m[1]), int(m[2])][0] + float(m[3] or 0)


def ranges_of(spec, lines):
    """[(from, to)] in the episode, in seconds, in the order they play."""
    out, order = [], sorted(lines)
    for r in spec["audio"]:
        a = seconds_of(r["from"], lines) - r.get("lead", 0.3)
        seconds_of(r["to"], lines)
        first, last = (order.index(tuple(map(int, r[k].split(".")))) for k in ("from", "to"))
        b = lines[order[last]][1] + r.get("tail", 0.3)
        if first:                                       # never a scrap of the line before or after
            a = max(a, min(lines[order[first - 1]][1], lines[order[first]][0]))
        if last + 1 < len(order):
            b = min(b, max(lines[order[last + 1]][0] - 0.03, lines[order[last]][1]))
        out.append((max(0, a), b))
        if out[-1][1] <= out[-1][0]:
            raise RecutError(f"{r['from']} to {r['to']} runs backwards")
    return out


def placed(t, ranges):
    """An episode time as a time in the recut, or None when that moment is not in it."""
    at = 0
    for a, b in ranges:
        if a - 0.01 <= t <= b:
            return at + max(0, t - a)
        at += b - a
    return None


def shot_list(spec, ranges, lines):
    """[(first frame, frames, shot)]: each shot runs until the next one starts."""
    total = round(sum(b - a for a, b in ranges) * FPS)
    starts = []
    for i, s in enumerate(spec["shots"]):
        at = 0 if i == 0 else placed(seconds_of(s["at"], lines), ranges)
        if at is None:
            raise RecutError(f"shot {i + 1} starts at {s['at']}, which is outside the recut's sound")
        starts.append(round(at * FPS))
    if starts != sorted(set(starts)):
        raise RecutError("the shots are not in time order")
    return [(a, b - a, s) for a, b, s in zip(starts, starts[1:] + [total], spec["shots"])]


def phrases(text, limit=46):
    """A line in caption-sized parts, cut after punctuation where it can be."""
    out = []
    for clause in re.split(r"(?<=[,.?!:;])\s+", text.strip()):
        words = clause.split()
        while len(" ".join(words)) > limit:
            keep, half = 1, len(" ".join(words)) / 2 if len(" ".join(words)) <= limit * 2 else limit
            while keep < len(words) - 1 and len(" ".join(words[:keep + 1])) <= half + 3:
                keep += 1
            out.append(" ".join(words[:keep]))
            words = words[keep:]
        clause = " ".join(words)
        if out and len(out[-1]) + len(clause) + 1 <= limit * 0.7 and out[-1][-1] in ",:":
            out[-1] += " " + clause
        else:
            out.append(clause)
    return out


# ---------------------------------------------------------------- what a recut rests on

def library(creator):
    path = CREATORS / creator / "manifest.json"
    if not path.is_file():
        raise RecutError(f"there is no media library at {path}")
    lib = json.loads(path.read_text(encoding="utf-8"))
    lib["_dir"] = path.parent
    lib["_items"] = {x["id"]: x for x in [*lib["films"], *lib["stills"]]}
    return lib


def load(slug):
    path = RECUTS / slug / "recut.json"
    if not path.is_file():
        raise RecutError(f"{path.relative_to(ROOT)} does not exist")
    return json.loads(path.read_text(encoding="utf-8"))


def faults(spec, lib, lines):
    """Everything that stops a recut, from its data alone."""
    out = [f"{k} is missing" for k in ("slug", "format", "creator", "episode", "hook", "audio", "shots", "tie", "status") if not spec.get(k)]
    if out:
        return out
    f = FORMATS.get(spec["format"])
    if not f:
        return [f"there is no format called {spec['format']!r}"]
    try:
        ranges = ranges_of(spec, lines)
        shots = shot_list(spec, ranges, lines)
    except RecutError as e:
        return [str(e)]
    long = sum(b - a for a, b in ranges)
    if not f["seconds"][0] <= long <= f["seconds"][1]:
        out.append(f"it runs {long:.0f} seconds; a {spec['format']} runs {f['seconds'][0]} to {f['seconds'][1]}")
    for i, (_, frames, s) in enumerate(shots, 1):
        item, need = lib["_items"].get(s["use"]), frames / FPS
        if not item:
            out.append(f"shot {i}: {s['use']!r} is not in the library")
        elif not item.get("creatorCleared"):
            out.append(f"shot {i}: the creator has not agreed to {s['use']}")
        elif item.get("use") == "evidence":
            out.append(f"shot {i}: {s['use']} is a screenshot kept as evidence, not footage")
        elif "seconds" in item and s.get("in", 0) + need * s.get("speed", 1) > item["seconds"] + 0.05:
            out.append(f"shot {i}: needs {need * s.get('speed', 1):.1f} s from {s.get('in', 0)} s, and {s['use']} ends at {item['seconds']} s")
        if need < 0.6:
            out.append(f"shot {i}: is on screen for {need:.1f} s, too short to see")
        if not 0.2 <= s.get("speed", 1) <= 2 or not 1 <= s.get("zoom", 1) <= 2:
            out.append(f"shot {i}: speed is 0.2 to 2 and zoom is 1 to 2")
        if s.get("fit", "cover") not in ("cover", "square", "wide"):
            out.append(f"shot {i}: fit is cover, square or wide")
    return out


def to_clear(spec, lib):
    """What still needs a person's yes before this is posted."""
    used = [lib["_items"][u] for u in dict.fromkeys(s["use"] for s in spec["shots"])]
    out = [f"{x.get('brand', 'The brand')}: ask before posting. {x['id']} was made as {x['campaign']} ({x['label']})." for x in used if "brand" in x and not x.get("brandCleared")]
    who = [f"{x['id']} ({x['others']})" for x in used if x.get("others")]
    out.append("Anybody else you can recognise: the creator's yes does not cover them. " + (f"Ask the people in {', '.join(who)}." if who else "Look through every shot."))
    if any(x.get("watermark") for x in used):
        out.append("The footage is a small copy with TikTok's mark on it. Ask the creator for the original files before posting.")
    return out


def episode_of(spec):
    """The episode, where each line sits in its mix, and the MP3 made from exactly this script."""
    ep = pod.load(spec["episode"])
    folder = pod.WORK / ep["slug"]
    info = pod.voiced(ep)
    rows = json.loads((folder / "report.json").read_text(encoding="utf-8"))["lines"]
    keys = [(ci, li) for ci, c in enumerate(ep["chapters"], 1) for li in range(1, len(c["lines"]) + 1)]
    return ep, {k: (r["start"], r["end"]) for k, r in zip(keys, rows)}, rows, folder / info["file"]


def captions(ep, rows, ranges):
    """[(start, end, text)] in the recut, each phrase timed to when its first word was heard."""
    show, out, n = pod.jp.load_show(str(pod.JOURNAL)), [], 0
    for take in pod.take_list(ep, show):
        _, _, _, (timed, firsts) = pod.line_up(take["lines"], pod.heard(take["key"]))
        for i, (_, _, line, _) in enumerate(take["lines"]):
            row, used, begins = rows[n], 0, []
            n += 1
            if not any(a - 0.05 <= row["start"] and row["end"] <= b + 0.05 for a, b in ranges):
                continue
            for part in phrases(line["text"]):
                at = next((timed[k][0] for k in range(firsts[i] + used, firsts[i] + used + 4) if k in timed), None)
                begins.append((row["start"] if not begins or at is None else at + row["start"] - row["from"], part))
                used += len(pod.heard_as(pod.performance({"text": part}, show["sayAs"])))
            for (a, part), b in zip(begins, [b for b, _ in begins[1:]] + [row["end"] + 0.15]):
                a = placed(a, ranges)
                if a is not None:
                    out.append((a, a + max(0.3, b - begins[[p for _, p in begins].index(part)][0]), part))
    return sorted(out)


# ---------------------------------------------------------------- drawing

def run(*cmd):
    r = subprocess.run([str(c) for c in cmd], capture_output=True, text=True)
    if r.returncode:
        raise RecutError(f"{cmd[0]} failed: {r.stderr.strip()[-500:]}")
    return r.stdout


STYLE = """
html,body{margin:0;background:transparent}
.f{position:relative;width:var(--sc-width);height:var(--sc-tall-h);overflow:hidden;color:var(--text);font-family:var(--font);font-variant-numeric:tabular-nums}
.f::before,.f::after{content:"";position:absolute;left:0;right:0}
.f::before{top:0;height:560px;background:linear-gradient(var(--sc-scrim-foot),var(--sc-scrim-head) 55%,transparent)}
.f::after{bottom:0;height:920px;background:linear-gradient(transparent,var(--sc-scrim-mid) 40%,var(--sc-scrim-mid))}
.f.dim{background:var(--sc-scrim-mid)}
.in{position:absolute;z-index:1;left:var(--sc-margin);right:var(--sc-reel-right)}
.head{top:var(--sc-reel-top);display:flex;align-items:center;gap:var(--sc-space-3);font-size:var(--sc-label);font-weight:600}
.head img{height:44px}
.src{top:calc(var(--sc-reel-top) + 64px);font-size:var(--sc-meta);font-weight:500;line-height:1.4;color:var(--text)}
.cap{bottom:var(--sc-reel-bottom);font-size:var(--sc-title);font-weight:700;line-height:1.18;letter-spacing:-.02em;text-wrap:balance}
.hook{top:680px;font-size:112px;font-weight:800;line-height:1;letter-spacing:-.035em;text-wrap:balance}
.hook em,.end em{font-style:normal;color:var(--gold)}
.end{position:absolute;inset:0;z-index:2;background:color-mix(in srgb,var(--bg) 90%,transparent);display:flex;flex-direction:column;justify-content:center;gap:var(--sc-space-4);
  padding:0 var(--sc-reel-right) 120px var(--sc-margin)}
.end b{font-size:var(--sc-headline);font-weight:800;line-height:1.02;letter-spacing:-.03em;text-wrap:balance}
.end p{margin:0;font-size:var(--sc-body);font-weight:600;text-wrap:balance} .end small{font-size:var(--sc-label);font-weight:500;line-height:1.45;color:var(--text);text-wrap:balance}
.end img{height:var(--sc-lockup-h);align-self:flex-start}
"""


def emphasis(text):
    return re.sub(r"\*(.+?)\*", r"<em>\1</em>", html.escape(text))


def credit(item, lib):
    who = f"Film: {lib['creator']}" + (f" for {item['brand'].split(' (')[0]}" if item.get("label") == "Paid partnership" else "") + f", {item['posted'][:4]}" if "posted" in item else f"Photo: {lib['creator']}"
    return who + (". A paid partnership" if item.get("label") == "Paid partnership" else "")


def frame(state, spec, lib):
    kit = "engine/dgtl-brand-kit/assets"
    logo = f'<img src="{(ROOT / kit / "logos/logo-white-gold.svg").as_uri()}" alt="">'
    cap, src, hook, end = state
    if end:
        inner = (f'<div class="end">{logo}<b>{emphasis(spec["end"]["title"])}</b><p>{html.escape(spec["end"]["line"])}</p>'
                 f'<small>{html.escape(spec["tie"])}<br>{AI_LABEL}.</small></div>')
    else:
        inner = (f'<div class="in head">{logo}<span>The Influence Journal podcast</span></div><div class="in src">{html.escape(src)}<br>{AI_LABEL}</div>'
                 + (f'<div class="in hook">{emphasis(spec["hook"])}</div>' if hook else "") + (f'<div class="in cap">{html.escape(cap)}</div>' if cap else ""))
    return f'<div class="f{" dim" if hook else ""}">{inner}</div>'


def draw(states, spec, lib, folder):
    from playwright.sync_api import sync_playwright
    links = "".join(f'<link rel="stylesheet" href="{(ROOT / p).as_uri()}">' for p in ("engine/dgtl-brand-kit/assets/dgtl-tokens.css", "engine/dgtl-brand-kit/assets/dgtl-social.css"))
    page_file = folder / "frame.html"
    page_file.write_text(f'<!doctype html><meta charset="utf-8">{pod_fonts()}{links}<style>{STYLE}</style><body></body>', encoding="utf-8")
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": W, "height": H})
        page.goto(page_file.as_uri(), wait_until="networkidle")
        for i, s in enumerate(states):
            page.evaluate("h => { document.body.innerHTML = h }", frame(s, spec, lib))
            page.evaluate("Promise.all([document.fonts.ready, ...[...document.images].map(i => i.decode())])")
            if i == 0 and not page.evaluate("document.fonts.check('800 64px Manrope')"):
                raise RecutError("Manrope did not load; refusing to draw a fallback font")
            low = page.evaluate("Math.max(0, ...[...document.querySelectorAll('.cap')].map(e => 1200 - e.getBoundingClientRect().top))")
            if low > 0:
                raise RecutError(f"a caption is too long for the frame: {s[0]!r}")
            page.screenshot(path=str(folder / f"o{i:03d}.png"), omit_background=True)
        browser.close()


def pod_fonts():
    """The font links every social batch uses."""
    head = (ROOT / "social" / "batch-01" / "index.html").read_text(encoding="utf-8").split("</head>")[0]
    return "".join(re.findall(r'<link[^>]+(?:googleapis|gstatic)[^>]+>', head))


def shot_filter(s, item):
    x, y = s.get("focus", [0.5, 0.5])
    fit = s.get("fit", "cover")
    w, h = {"cover": (W, H), "square": (W, W), "wide": (W, 2 * round(W * item["height"] / item["width"] / 2))}[fit]
    zw, zh = (2 * round(v * s.get("zoom", 1) / 2) for v in (w, h))
    f = f"scale={zw}:{zh}:force_original_aspect_ratio=increase:flags=lanczos,crop={w}:{h}:(iw-{w})*{x}:(ih-{h})*{y}"
    if "seconds" in item:
        # "blend" cross-fades neighbouring frames of a slowed, still shot. It never invents a picture of anybody.
        rate = f"minterpolate=fps={FPS}:mi_mode=blend" if s.get("blend") else f"fps={FPS}"
        f = f"setpts=(PTS-STARTPTS)/{s.get('speed', 1)},{rate},{f},unsharp=5:5:0.4,tpad=stop_mode=clone:stop_duration=1"
    return f + (f",pad={W}:{H}:0:(oh-ih)*0.42:black" if h < H else "") + ",setsar=1,format=yuv420p"


def render(args):
    spec, lib, ep, lines, rows, mp3 = ready(args.slug)
    ranges = ranges_of(spec, lines)
    shots = shot_list(spec, ranges, lines)
    total = sum(n for _, n, _ in shots)
    folder = WORK / args.slug
    parts = folder / "parts"
    parts.mkdir(parents=True, exist_ok=True)
    for old in parts.glob("*"):
        old.unlink()

    jobs = []
    for i, (_, frames, s) in enumerate(shots):
        item = lib["_items"][s["use"]]
        source = ["-ss", s.get("in", 0), "-i", lib["_dir"] / item["file"]] if "seconds" in item else ["-loop", 1, "-framerate", FPS, "-i", lib["_dir"] / item["file"]]
        jobs.append([str(c) for c in ["ffmpeg", "-y", "-v", "error", *source, "-an", "-vf", shot_filter(s, item), "-frames:v", frames, "-c:v", "libx264", "-preset", "veryfast",
                                      "-crf", 14, "-threads", 2, parts / f"s{i:03d}.mp4"]])
    for k in range(0, len(jobs), 4):                    # four at a time
        running = [subprocess.Popen(j, stderr=subprocess.PIPE, text=True) for j in jobs[k:k + 4]]
        for p in running:
            _, err = p.communicate()
            if p.returncode:
                raise RecutError(f"a shot could not be cut: {err[-300:]}")
    (parts / "shots.txt").write_text("".join(f"file 's{i:03d}.mp4'\n" for i in range(len(shots))), encoding="utf-8")

    # One picture for each moment the words or the credit change.
    caps, hook, end = captions(ep, rows, ranges), spec.get("hookSeconds", 3), total / FPS - spec["end"].get("seconds", 3)
    marks = sorted({0, total, round(hook * FPS), round(end * FPS), *(a for a, _, _ in shots), *(round(t * FPS) for a, b, _ in caps for t in (a, b) if t * FPS < total)})
    states, shown = [], []
    for a, b in zip(marks, marks[1:]):
        mid = (a + b) / 2 / FPS
        cap = next((text for s, e, text in reversed(caps) if s <= mid < e), "")
        src = credit(lib["_items"][next(s["use"] for at, n, s in shots if at <= mid * FPS < at + n)], lib)
        state = ("", "", False, True) if mid >= end else (cap, src, mid < hook, False)
        if state not in states:
            states.append(state)
        shown.append((states.index(state), (b - a) / FPS))
    draw(states, spec, lib, parts)
    (parts / "words.txt").write_text("ffconcat version 1.0\n" + "".join(f"file 'o{i:03d}.png'\nduration {d:.5f}\n" for i, d in shown) + f"file 'o{shown[-1][0]:03d}.png'\n", encoding="utf-8")

    cut = [f"[2:a]atrim={a:.3f}:{b:.3f},asetpts=PTS-STARTPTS,afade=t=in:d=0.25,afade=t=out:st={b - a - (1.5 if i == len(ranges) - 1 else 0.35):.3f}:d={1.5 if i == len(ranges) - 1 else 0.35}[a{i}]"
           for i, (a, b) in enumerate(ranges)]
    joined = "".join(f"[a{i}]" for i in range(len(ranges))) + f"concat=n={len(ranges)}:v=0:a=1[a]"
    if len(ranges) > 1:
        cut[0] = cut[0].replace("[2:a]", "[c0]")
        cut = [f"[2:a]asplit={len(ranges)}" + "".join(f"[c{i}]" for i in range(len(ranges)))] + [c.replace("[2:a]", f"[c{i}]") for i, c in enumerate(cut)]
    video = folder / f"{args.slug}{'' if spec['status'] == 'cleared' else '-proof'}.mp4"
    run("ffmpeg", "-y", "-v", "error", "-f", "concat", "-i", parts / "shots.txt", "-f", "concat", "-i", parts / "words.txt", "-i", mp3,
        "-filter_complex", f"[1:v]fps={FPS},format=rgba[o];[0:v][o]overlay=0:0:format=auto,fade=t=in:d=0.3,format=yuv420p[v];" + ";".join([*cut, joined]),
        "-map", "[v]", "-map", "[a]", "-frames:v", total, "-c:v", "libx264", "-preset", "fast", "-crf", 21, "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
        "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-map_metadata", "-1", "-metadata", f"comment={AI_LABEL}. {spec['tie']}", video)
    run("ffmpeg", "-y", "-v", "error", "-i", video, "-vf", f"fps=20/{total / FPS:.3f},scale=270:-2,tile=10x2", "-frames:v", 1, "-update", 1, folder / "contact-sheet.jpg")
    left = to_clear(spec, lib)
    (folder / "to-clear.md").write_text(f"# {spec['slug']}\n\nStatus: {spec['status']}\n\n## Before anybody posts this\n\n" + "\n".join(f"- [ ] {x}" for x in left) + "\n", encoding="utf-8")
    print(f"{video.relative_to(ROOT)}: {total / FPS:.1f} s, {len(shots)} shots, {len(caps)} captions, {video.stat().st_size / 1e6:.1f} MB\n{len(left)} thing(s) to clear before it is posted: {folder / 'to-clear.md'}")


# ---------------------------------------------------------------- commands

def ready(slug):
    spec = load(slug)
    lib = library(spec.get("creator", ""))
    ep, lines, rows, mp3 = episode_of(spec)
    wrong = faults(spec, lib, lines)
    if wrong:
        raise RecutError("not ready:\n- " + "\n- ".join(wrong))
    for use in {s["use"] for s in spec["shots"]}:
        item = lib["_items"][use]
        if pod.jp.file_sha(lib["_dir"] / item["file"]) != item["sha256"]:
            raise RecutError(f"{item['file']} is not the file the library lists")
    return spec, lib, ep, lines, rows, mp3


def check(args):
    spec, lib, _, lines, _, _ = ready(args.slug)
    print(f"check passed: {sum(b - a for a, b in ranges_of(spec, lines)):.1f} s, {len(spec['shots'])} shots, {len(to_clear(spec, lib))} thing(s) to clear before posting")


def show_formats(_):
    for name, f in FORMATS.items():
        print(f"{name}: {f['for']}\n  {f['seconds'][0]} to {f['seconds'][1]} seconds\n  " + "\n  ".join(f"{i}. {s}" for i, s in enumerate(f["shape"], 1)))


def show_library(args):
    lib = library(args.creator)
    wrong = [x["file"] for x in lib["_items"].values() if not (lib["_dir"] / x["file"]).is_file() or pod.jp.file_sha(lib["_dir"] / x["file"]) != x["sha256"]]
    for x in lib["films"]:
        print(f"{x['id']}\n  {x['brand']}, {x['place']}. {x['seconds']} s, {x['width']}x{x['height']}. {x['shows']}")
    print(f"\n{len(lib['films'])} films, {len(lib['stills'])} stills. Creator: {lib['rights']['creator']}\nBrands: {lib['rights']['brands']}\nMusic: {lib['rights']['music']}")
    if wrong:
        raise RecutError("missing or changed since they were indexed: " + ", ".join(wrong))
    print("every file matches its checksum")


def show_lines(args):
    ep, lines, _, _ = episode_of({"episode": args.episode})
    for (c, n), (a, b) in lines.items():
        print(f"{c}.{n:<3} {a:7.1f} to {b:6.1f}  {ep['chapters'][c - 1]['lines'][n - 1]['text'][:110]}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="command", required=True)
    for name, fn, arg in (("formats", show_formats, None), ("library", show_library, "creator"), ("lines", show_lines, "episode"), ("check", check, "slug"), ("render", render, "slug")):
        p = sub.add_parser(name)
        if arg:
            p.add_argument(arg)
        p.set_defaults(fn=fn)
    args = ap.parse_args()
    try:
        args.fn(args)
    except RecutError as e:
        sys.exit(f"recut: {e}")


if __name__ == "__main__":
    main()
