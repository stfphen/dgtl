"""The long-form video of a podcast episode: 1920x1080, 30 frames a second, timed to the finished mix.

    python3 tools/podcast_video/render.py times <slug>              hear the mix and note when each word is said
    python3 tools/podcast_video/render.py list  <slug>              the shots and how long each one lasts
    python3 tools/podcast_video/render.py sheet <slug> [--shots 3,7-9] [--per 1]    look at frames without a render
    python3 tools/podcast_video/render.py draw  <slug> [--shots 3,7-9]              draw the shots not drawn yet, or these again
    python3 tools/podcast_video/render.py join  <slug>              shots and sound into one MP4, with captions beside it
    python3 tools/podcast_video/render.py footage <slug> <name> --clipvault <id> | --file <path> [--in 12] [--seconds 8]
                                                                    a stretch of the owner's own footage as a clip a shot can show

Every command takes --show <id> (tools/shows.py) and --kit <id> (tools/brandkit.py). Left out, the show is the Influence
Journal's and the kit is the one the show names. An episode with no board of its own is drawn with templates/audiogram.js.

A shot is drawn once and kept in dist/podcast/<slug>/video/shots, so changing one shot does not mean drawing the rest
again. The browser draws and encodes on the graphics card. Nothing here publishes anything.
"""
import argparse
import asyncio
import difflib
import importlib
import json
import re
import subprocess
import sys
import tempfile
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
podcast = importlib.import_module("podcast")
brandkit, shows = importlib.import_module("brandkit"), importlib.import_module("shows")
jp = podcast.jp
FPS = 30
OPEN = ("apps/dgtlize/ui/", "tools/podcast_video/", "journal/articles/", "journal/podcast/")
SHOW_OPEN = ("video/", "articles/", "podcast/")        # what a show outside this repo lets the page read, at /show/
NOTICE = "The voices, music and background sound are AI"   # in every shot's header, for every show and kit
HERE = Path(__file__).resolve().parent
KIT = None                                             # --kit: draw in this kit instead of the show's own


def home(slug):
    return podcast.WORK / slug


def run(*cmd):
    subprocess.run([str(c) for c in cmd], check=True)


# -- timing ----------------------------------------------------------------------------------------------------

def script_times(line):
    """When each word of the script is said. The listener spells names its own way, so its times are moved to the script's words."""
    words = [w for w in (re.sub(r"[^a-z0-9$,.']", "", k.lower()).strip(".,") for k in jp.TAG.sub(" ", line["text"]).replace("’", "'").split()) if w]
    pieces = lambda rows: [(p, i) for i, w in enumerate(rows) for p in podcast.heard_as(w)]
    want, got = pieces(words), pieces([w for w, _ in line["heard"]])
    known = {}
    for a, b, n in difflib.SequenceMatcher(None, [p for p, _ in want], [p for p, _ in got], autojunk=False).get_matching_blocks():
        for k in range(n):
            known.setdefault(want[a + k][1], line["heard"][got[b + k][1]][1])
    anchors = sorted({-1: line["start"], **known, len(words): line["end"]}.items())
    out = []
    for i, w in enumerate(words):             # a word the listener missed sits between its neighbours
        (a, ta), (b, tb) = [x for x in anchors if x[0] <= i][-1], [x for x in anchors if x[0] >= i][0]
        out.append([w, round(ta if a == b else ta + (tb - ta) * (i - max(a, 0)) / (b - max(a, 0)), 2)])
    return out


def times(args):
    ep, folder = podcast.load(args.slug), home(args.slug)
    info, report = podcast.voiced(ep), json.loads((folder / "report.json").read_text(encoding="utf-8"))
    mp3, show = folder / info["file"], jp.load_show(str(podcast.JOURNAL))
    rows = [(ci, li, l) for ci, c in enumerate(ep["chapters"], 1) for li, l in enumerate(c["lines"], 1)]
    lines = [{"c": ci, "l": li, "who": l["who"], "start": r["start"], "end": r["end"], "text": l["text"], "heard": []} for (ci, li, l), r in zip(rows, report["lines"])]
    with tempfile.TemporaryDirectory() as tmp:
        share, clips = -(-len(lines) // 4), []
        for n in range(0, len(lines), share):
            part = lines[n:n + share]
            begin, end, path = max(0, part[0]["start"] - 0.1), part[-1]["end"] + 0.2, Path(tmp) / f"{n:03d}.wav"
            run("ffmpeg", "-y", "-v", "error", "-ss", begin, "-i", mp3, "-t", end - begin, "-ac", 1, "-ar", 16000, path)
            clips.append((begin, part, path))
        podcast.hear([p for *_, p in clips])
        for begin, part, path in clips:
            for word, a, _ in json.loads(path.with_suffix(".json").read_text(encoding="utf-8")):
                at = begin + a
                line = next((x for x in part if x["start"] - 0.15 <= at < x["end"] + 0.1), None)
                if line:
                    line["heard"].append([re.sub(r"[^a-z0-9$,.']", "", word.lower()).strip(".,"), round(at, 2)])
    for line in lines:
        line["words"] = script_times(line)
    pcm = subprocess.run(["ffmpeg", "-v", "error", "-i", str(mp3), "-ac", "1", "-ar", "12000", "-f", "s16le", "-"], stdout=subprocess.PIPE, check=True).stdout
    import array
    s = array.array("h", pcm); hop = 12000 // FPS
    level = [(sum(v * v for v in s[i:i + hop:4]) / max(1, len(s[i:i + hop:4]))) ** 0.5 for i in range(0, len(s), hop)]
    top = sorted(level)[int(len(level) * 0.97)] or 1
    starts = json.loads((folder / "media" / "chapters.json").read_text(encoding="utf-8"))["chapters"]
    out = {"seconds": len(s) / 12000, "audio": info["file"], "lines": lines, "music": report["music"],
           "chapters": [{"title": c["title"], "start": c["startTime"]} for c in starts],
           "level": [round(min(1, v / top), 3) for v in level]}
    (folder / "video").mkdir(exist_ok=True)
    (folder / "video" / "times.json").write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    print(f"{len(lines)} lines, {sum(len(l['words']) for l in lines)} words timed, {out['seconds']:.1f} s")


def job(slug):
    folder = home(slug) / "video"
    if not (folder / "times.json").is_file():
        sys.exit("there are no timings: run times")
    t = json.loads((folder / "times.json").read_text(encoding="utf-8"))
    t["clips"] = {p.name: len(list(p.glob("*.jpg"))) for p in sorted((folder / "clips").iterdir()) if p.is_dir()} if (folder / "clips").is_dir() else {}
    show = jp.load_show(str(podcast.JOURNAL))
    return {**t, "slug": slug, "board": slug, "boardUrl": board_of(slug), "kit": kit_of(show),
            "show": {"title": show["title"], "notice": NOTICE, "hosts": [[k, v["label"]] for k, v in show["hosts"].items()], **shows.facts(show)}}


def kit_of(show):
    kit = KIT or shows.facts(show)["kit"]
    try:
        folder = brandkit.find(kit)
    except brandkit.KitError as err:
        sys.exit(f"podcast video: {err}")
    if errors := brandkit.check(folder)[0]:
        sys.exit(f"podcast video: the {kit} kit cannot be drawn:\n- " + "\n- ".join(errors))
    return kit


def board_of(slug):
    """The episode's own storyboard, or the template every show can use. A show outside this repo keeps its boards with it."""
    if podcast.SHOW == shows.DEFAULT:
        return None if (HERE / "boards" / f"{slug}.js").is_file() else "/tools/podcast_video/templates/audiogram.js"
    return f"/show/video/boards/{slug}.js" if (podcast.JOURNAL / "video" / "boards" / f"{slug}.js").is_file() else "/tools/podcast_video/templates/audiogram.js"


# -- drawing -----------------------------------------------------------------------------------------------------

def serve(slug):
    media = home(slug) / "video"

    class Handler(SimpleHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *a):
            pass

        def translate_path(self, path):
            p = unquote(urlsplit(path).path).lstrip("/")
            base, rest, fine = ROOT, p, p.startswith(OPEN)
            if p.startswith("media/"):
                base, rest, fine = media, p[6:], True
            elif p.startswith("kits/") and brandkit.ID.match(p.split("/")[1]):       # a kit, wherever it lives
                try:
                    base, rest, fine = brandkit.find(p.split("/")[1]), p.split("/", 2)[2] if p.count("/") > 1 else "", True
                except brandkit.KitError:
                    fine = False
            elif p.startswith("show/"):
                base, rest, fine = podcast.JOURNAL, p[5:], p[5:].startswith(SHOW_OPEN)
            f = (base / rest).resolve()
            fine = fine and f.is_relative_to(base.resolve())
            return str(f) if fine and f.is_file() else str(media / "none")

        def do_POST(self):
            data = self.rfile.read(int(self.headers["Content-Length"]))
            m = re.fullmatch(r"/part/(\d{3})/(\d+)", self.path)
            if m:
                with open(media / "shots" / f"{m[1]}.part", "ab" if int(m[2]) else "wb") as f:
                    f.write(data)
            self.send_response(204 if m else 404)
            self.send_header("Content-Length", "0")
            self.end_headers()

    (media / "shots").mkdir(parents=True, exist_ok=True)
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def wanted(text, count):
    if not text:
        return None
    out = []
    for part in text.split(","):
        a, _, b = part.partition("-")
        out += range(int(a), int(b or a) + 1)
    return [n for n in out if n < count]


async def browse(slug, work, tabs):
    from playwright.async_api import async_playwright
    httpd, data = serve(slug), job(slug)
    try:
        async with async_playwright() as p:
            browser = await p.chromium.launch(args=["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--force_high_performance_gpu", "--mute-audio",
                                                    "--disable-background-timer-throttling", "--disable-renderer-backgrounding"])

            async def tab():
                page = await (await browser.new_context(viewport={"width": 1920, "height": 1080})).new_page()
                page.on("pageerror", lambda e: print("page:", str(e)[:400], file=sys.stderr))
                page.on("console", lambda m: print("page:", m.text[:300], file=sys.stderr) if m.type == "error" else None)
                await page.goto(f"http://127.0.0.1:{httpd.server_address[1]}/tools/podcast_video/stage.html?kit={data['kit']}")
                await page.wait_for_function("window.ready === true", timeout=60000)
                return page, await page.evaluate("(j) => stage.load(j)", data)
            pages = await asyncio.gather(*[tab() for _ in range(tabs)])
            await work([p for p, _ in pages], pages[0][1], data)
            await browser.close()
    finally:
        httpd.shutdown()


def listing(args):
    async def work(_, shots, data):
        for i, s in enumerate(shots):
            print(f"{i:3d}  {s['start']:7.2f}  {s['end'] - s['start']:5.1f} s  {s['at']:<14} {s['name']}")
        print(f"{len(shots)} shots, {data['seconds']:.1f} s")
    asyncio.run(browse(args.slug, work, 1))


def sheet(args):
    import base64
    import io
    sys.path.append(str(Path.home() / "Library/Python/3.12/lib/python/site-packages"))
    from PIL import Image, ImageDraw

    async def work(pages, shots, _):
        pick = wanted(args.shots, len(shots)) or range(len(shots))
        todo = []
        for i in pick:
            s = shots[i]; span = s["end"] - s["start"]
            for k in range(args.per):
                todo.append((i, s["start"] + (span * 0.72 if args.per == 1 else 0.25 + (span - 0.5) * k / max(1, args.per - 1))))
        got, line = {}, list(enumerate(todo))

        async def draw(page):
            while line:
                k, (i, at) = line.pop(0)
                got[k] = (i, at, await page.evaluate("(n) => stage.still(n)", round(at * FPS)))
        await asyncio.gather(*[draw(p) for p in pages])
        cols, w = args.cols, args.width; h = w * 9 // 16
        page = Image.new("RGB", (cols * (w + 6), -(-len(todo) // cols) * (h + 22)), (60, 60, 60)); pen = ImageDraw.Draw(page)
        for k in sorted(got):
            i, at, url = got[k]
            x, y = k % cols * (w + 6), k // cols * (h + 22)
            page.paste(Image.open(io.BytesIO(base64.b64decode(url.split(",")[1]))).resize((w, h)), (x, y)); pen.text((x + 4, y + h + 4), f"{i}  {at:.1f} s", fill=(255, 255, 255))
        page.save(args.out, quality=84)
        print(f"{len(todo)} frames on {args.out}")
    asyncio.run(browse(args.slug, work, args.tabs))


def draw(args):
    folder = home(args.slug) / "video" / "shots"

    async def work(pages, shots, _):
        again = wanted(args.shots, len(shots))
        edge = lambda t: round(t * FPS)
        plan = {i: [edge(s["start"]), edge(s["end"])] for i, s in enumerate(shots)}
        note = folder / "plan.json"
        old = json.loads(note.read_text()) if note.is_file() else {}
        todo = [i for i in plan if (i in again if again is not None else not (folder / f"{i:03d}.h264").is_file() or old.get(str(i)) != plan[i])]
        todo.sort(key=lambda i: plan[i][0] - plan[i][1])
        total = sum(plan[i][1] - plan[i][0] for i in todo)
        print(f"{len(todo)} shots, {total} frames", flush=True)

        async def go(page):
            while todo:
                i = todo.pop(0); a, b = plan[i]
                r = await page.evaluate("([a, b, n]) => stage.run(a, b, n)", [a, b, f"{i:03d}"])
                (folder / f"{i:03d}.part").replace(folder / f"{i:03d}.h264")
                old[str(i)] = plan[i]; note.write_text(json.dumps(old))
                print(f"shot {i}: {r['frames']} frames in {r['seconds']:.0f} s ({r['frames'] / r['seconds']:.0f} a second)", flush=True)
        await asyncio.gather(*[go(p) for p in pages])
        note.write_text(json.dumps({str(i): plan[i] for i in plan}))
    asyncio.run(browse(args.slug, work, args.tabs))


def join(args):
    folder, data = home(args.slug) / "video", job(args.slug)
    plan = json.loads((folder / "shots" / "plan.json").read_text())
    files = [folder / "shots" / f"{int(i):03d}.h264" for i in sorted(plan, key=int)]
    if gone := [f.name for f in files if not f.is_file()]:
        sys.exit(f"not drawn yet: {', '.join(gone)}")
    out = folder / f"{args.slug}.mp4"
    # The graphics card writes big files, so the film is packed once more as it is joined. Piped, so it needs no second copy on disk.
    pack = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-framerate", str(FPS), "-f", "h264", "-i", "pipe:0", "-i", str(home(args.slug) / data["audio"]), "-map", "0:v", "-map", "1:a",
                             "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-x264-params", "aq-mode=3", "-pix_fmt", "yuv420p", "-g", "60", "-r", str(FPS), "-c:a", "aac", "-b:a", "192k",
                             "-movflags", "+faststart", "-metadata", f"title={podcast.load(args.slug)['title']}", str(out)], stdin=subprocess.PIPE)
    for f in files:
        pack.stdin.write(f.read_bytes())
    pack.stdin.close()
    if pack.wait():
        sys.exit("ffmpeg could not join the shots")
    vtt = (home(args.slug) / "media" / "transcript.vtt")
    if vtt.is_file():
        run("ffmpeg", "-y", "-v", "error", "-i", vtt, folder / f"{args.slug}.srt")
    facts = json.loads(subprocess.run(["ffprobe", "-v", "error", "-count_packets", "-show_entries", "stream=codec_name,width,height,nb_read_packets,duration", "-of", "json", str(out)], stdout=subprocess.PIPE, check=True).stdout)["streams"]
    print(out, f"{out.stat().st_size / 1e6:.0f} MB", facts)


def footage(args):
    """Frames of a video on this Mac as a clip: 1600x900, 30 a second, no sound. The file itself is only read."""
    if bool(args.clipvault) == bool(args.file):
        sys.exit("podcast video: give --clipvault <asset id> or --file <path>")
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", args.name):
        sys.exit("podcast video: a clip's name is lowercase words with hyphens")
    src = {"path": args.file, "id": ""}
    if args.clipvault:
        src = importlib.import_module("clipvault").asset(args.clipvault)
    path = Path(src["path"]).expanduser()
    if not path.is_file():
        sys.exit(f"podcast video: {path} is not on this Mac now (a drive that is not connected?)")
    out = home(args.slug) / "video" / "clips" / args.name
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("*.jpg"):
        old.unlink()
    run("ffmpeg", "-y", "-v", "error", "-ss", args.start, "-t", args.seconds, "-i", path, "-an",
        "-vf", f"fps={FPS},scale=1600:900:force_original_aspect_ratio=increase,crop=1600:900", "-q:v", 3, "-start_number", 0, out / "%04d.jpg")
    (out / "source.json").write_text(json.dumps({"file": str(path), "clipvault": src.get("id") or None, "in": args.start, "seconds": args.seconds}, indent=1) + "\n", encoding="utf-8")
    print(f"{len(list(out.glob('*.jpg')))} frames in {out}\nA shot shows it with clip: \"{args.name}\". Who is in it, and whose brands, is for a person to clear before the film is posted.")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name, fn in (("times", times), ("list", listing), ("sheet", sheet), ("draw", draw), ("join", join)):
        p = sub.add_parser(name); p.add_argument("slug"); p.set_defaults(go=fn); p.add_argument("--show"); p.add_argument("--kit")
        if name in ("sheet", "draw"):
            p.add_argument("--shots"); p.add_argument("--tabs", type=int, default=2)
        if name == "sheet":
            p.add_argument("--per", type=int, default=1); p.add_argument("--cols", type=int, default=5); p.add_argument("--width", type=int, default=480); p.add_argument("--out", default="sheet.jpg")
    p = sub.add_parser("footage"); p.add_argument("slug"); p.add_argument("name"); p.set_defaults(go=footage); p.add_argument("--show"); p.add_argument("--kit")
    p.add_argument("--clipvault", metavar="ID"); p.add_argument("--file"); p.add_argument("--in", dest="start", type=float, default=0); p.add_argument("--seconds", type=float, default=8)
    args = ap.parse_args()
    global KIT
    KIT = args.kit
    podcast.use_show(args.show)
    args.go(args)


if __name__ == "__main__":
    main()
