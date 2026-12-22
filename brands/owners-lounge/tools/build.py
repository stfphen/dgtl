#!/usr/bin/env python3
"""Renders the Owners Lounge Instagram starter kit to PNG and zips it into ../dist/ (gitignored).

Usage: python3 brands/owners-lounge/tools/build.py   (needs Python Playwright with Chromium, and network for Inter)
"""
import json, os, re, shutil, zipfile
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(HERE, "canvas")
SVG = os.path.join(HERE, "logos", "svg")
FONT_DIR, OUT_PARENT = os.path.join(HERE, "fonts"), os.path.join(HERE, "dist")
os.makedirs(OUT_PARENT, exist_ok=True)
KIT = os.path.join(OUT_PARENT, "owners-lounge-instagram-starter")
INK, PAPER, PLAT, LINE, SLATE = "#101214", "#EFECE6", "#B9BCC0", "#2B2F33", "#4A4D52"
MAR = "font-family: 'Marcellus', serif; font-weight: 400"
INT = "font-family: 'Inter', sans-serif"

if os.path.exists(KIT):
    shutil.rmtree(KIT)
for d in ["logos/svg", "logos/png", "profile", "feed-starting", "templates/feed", "templates/stories", "edition-01-teasers", "fonts", "brand", "_html"]:
    os.makedirs(os.path.join(KIT, d))
for fn in os.listdir(SVG):
    shutil.copy(os.path.join(SVG, fn), os.path.join(KIT, "logos/svg", fn))
shutil.copy(os.path.join(FONT_DIR, "Marcellus-Regular.ttf"), os.path.join(KIT, "fonts"))
shutil.copy(os.path.join(FONT_DIR, "OFL.txt"), os.path.join(KIT, "fonts", "Marcellus-OFL.txt"))

HEAD = ('<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500&display=swap">'
        '<style>@font-face{font-family:"Marcellus";src:url("file://%s/Marcellus-Regular.ttf")}html,body{margin:0;background:transparent}</style></head><body>' % FONT_DIR)


def wm(size, color, center=False):
    return ('<div style="%s; font-size: %dpx; letter-spacing: 0.26em; line-height: 1.2; color: %s; white-space: nowrap%s">OWNERS LOUNGE</div>'
            % (MAR, size, color, "; padding-left: 0.26em" if center else ""))


def seal(size, color, ground, mono=True, px=0.9):
    u = 120.0 / size
    o = '<svg width="%d" height="%d" viewBox="0 0 120 120" style="flex: none; display: block">' % (size, size)
    for i in range(24):
        o += '<ellipse cx="60" cy="60" rx="54" ry="21" fill="none" stroke="%s" stroke-width="%.3f" transform="rotate(%s 60 60)"></ellipse>' % (color, px * u, i * 7.5)
    if mono:
        o += '<circle cx="60" cy="60" r="20" fill="%s" stroke="%s" stroke-width="%.3f"></circle>' % (ground, color, px * u)
        o += '<text x="60.5" y="67" text-anchor="middle" font-family="Marcellus, serif" font-size="20" letter-spacing="1" fill="%s">OL</text>' % color
    return o + "</svg>"


def cap(size=24, color=PLAT):
    return "%s; font-size: %dpx; font-weight: 500; letter-spacing: 0.2em; text-transform: uppercase; color: %s" % (INT, size, color)


def stamp(t, col):
    return '<div style="border: 1px solid %s; padding: 14px 22px; %s; font-size: 28px; letter-spacing: 0.16em; color: %s; white-space: nowrap">%s</div>' % (col, MAR, col, t)


def post(bg, middle, label="MMXXVI"):
    fg = PAPER if bg == INK else INK
    sub = PLAT if bg == INK else SLATE
    rule = LINE if bg == INK else INK
    return ('<div style="position: relative; overflow: hidden; width: 1080px; height: 1350px; box-sizing: border-box; padding: 96px; background: %s; color: %s; display: flex; flex-direction: column; justify-content: space-between">' % (bg, fg)
            + '<div style="position: relative; display: flex; justify-content: space-between">%s<div style="%s">%s</div></div>' % (wm(22, fg), cap(22, sub), label)
            + '<div style="position: relative; display: flex; flex-direction: column; align-items: center; text-align: center; gap: 44px">%s</div>' % middle
            + '<div style="position: relative; display: flex; justify-content: center; border-top: 1px solid %s; padding-top: 28px"><div style="%s; padding-left: 0.2em">@ownerslounge</div></div></div>' % (rule, cap(22, sub)))


def h1(t, size=104):
    return '<h1 style="margin: 0; %s; font-size: %dpx; line-height: 1.06">%s</h1>' % (MAR, size, t)


def bare(bg, inner):
    return '<div style="position: relative; overflow: hidden; width: 1080px; height: 1350px; background: %s; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 56px">%s</div>' % (bg, inner)


three = lambda col: '<div style="display: flex; gap: 16px; justify-content: center">%s</div>' % "".join(stamp(t, col) for t in ["OL", "MMXXVI", "No. 01"])
POSTS = [
    ("01-seal", bare(INK, seal(760, PLAT, INK, True, 1.3)), "Owners Lounge. MMXXVI."),
    ("02-wordmark", bare(PAPER, wm(44, INK, True) + '<div style="%s; padding-left: 0.2em">An event series for owners</div>' % cap(24, SLATE)), "An event series for owners."),
    ("03-in-company", post(INK, h1("Ownership is better in company.")), "Ownership is better in company."),
    ("04-engraving", '<div style="position: relative; overflow: hidden; width: 1080px; height: 1350px; background: %s"><div style="position: absolute; left: -660px; top: -525px">%s</div>'
                     '<div style="position: absolute; inset: 0; display: flex; align-items: center; justify-content: center">%s</div></div>'
                     % (INK, seal(2400, PLAT, INK, False, 1.1), wm(30, PAPER, True)), "Engraved, not printed."),
    ("05-hallmarks", post(PAPER, three(INK) + h1("Maker. Year. Edition.", 92), "The hallmarks"), "Every edition carries its marks: maker, year, number."),
    ("06-good-rooms", post(INK, h1("Good rooms make better owners.")), "Good rooms make better owners."),
    ("07-seal-paper", bare(PAPER, seal(760, INK, PAPER, True, 1.3)), "The seal."),
    ("08-edition-01", post(INK, three(PLAT) + h1("Edition 01.<br>Details to follow."), "Edition 01"), "Edition 01. Details to follow."),
    ("09-the-room", post(PAPER, h1("The room is being set.")), "The room is being set."),
]

jobs = []  # (html, out path, w, h, transparent)
for name, body, _ in POSTS:
    jobs.append((body, "feed-starting/%s.png" % name, 1080, 1350, False))


def canvas_body(stem):
    s = open(os.path.join(SRC, stem + ".dc.html")).read()
    return re.search(r"</helmet>\n(.*)\n</x-dc>", s, re.S).group(1)


jobs.append((canvas_body("HK-Avatar"), "profile/avatar.png", 1080, 1080, False))
for w in ["Evenings", "The-Room", "Partners", "Request"]:
    jobs.append((canvas_body("HK-Highlight-" + w), "profile/highlight-%s.png" % w.lower(), 1080, 1920, False))
for stem, h in [("HK-Feed-Event-Photo", 1350), ("HK-Feed-Event-Type", 1350), ("HK-Feed-Room", 1350), ("HK-Feed-Line", 1350), ("HK-Feed-Partner", 1350), ("HK-Feed-Brief", 1350), ("HK-Square-Invite", 1080)]:
    jobs.append((canvas_body(stem), "templates/feed/%s.png" % stem[3:].lower(), 1080, h, False))
for stem in ["HK-Story-Event", "HK-Story-Requests", "HK-Story-Room", "HK-Story-Partner"]:
    jobs.append((canvas_body(stem), "templates/stories/%s.png" % stem[3:].lower(), 1080, 1920, False))
TEASERS = {"edition": "Edition 01. City, date and room to follow.", "date": "The date is being set. City, date and room to follow.", "follow": "Hear it first. Follow @ownerslounge."}
for fn in sorted(os.listdir(SRC)):
    if fn.startswith("HK-Teaser-"):
        stem = fn[:-len(".dc.html")]
        jobs.append((canvas_body(stem), "edition-01-teasers/%s.png" % stem[len("HK-Teaser-"):].lower(), 1080, 1920 if "Story" in stem else 1350, False))
open(os.path.join(KIT, "edition-01-teasers", "captions.txt"), "w").write(
    "Edition 01 teasers. They state no city, date or venue. Each has a feed and a story version.\n\n"
    + "\n".join("feed-%s.png, story-%s.png\n  %s\n  #ownerslounge\n" % (k, k, c) for k, c in TEASERS.items()))
for fn in sorted(os.listdir(SVG)):
    svg = open(os.path.join(SVG, fn)).read()
    vw, vh = [float(x) for x in re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"', svg).groups()]
    W = 2000 if fn.startswith("seal") else 2400
    H = round(W * vh / vw)
    svg = re.sub(r' width="[\d.]+" height="[\d.]+"', ' width="%d" height="%d"' % (W, H), svg, 1)
    jobs.append((svg, "logos/png/" + fn.replace(".svg", ".png"), W, H, True))

warn = []
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 1200, "height": 1200}, device_scale_factor=1)
    for i, (body, out, w, h, transparent) in enumerate(jobs):
        hp = os.path.join(KIT, "_html", "%02d.html" % i)
        open(hp, "w").write(HEAD + '<div id="a" style="width:%dpx;height:%dpx;overflow:hidden">%s</div></body></html>' % (w, h, body))
        pg.set_viewport_size({"width": max(w, 400), "height": max(h, 400)})
        pg.goto("file://" + hp)
        pg.wait_for_load_state("networkidle")
        ok = pg.evaluate("document.fonts.ready.then(() => [document.fonts.check('40px Marcellus'), document.fonts.check('500 20px Inter')])")
        if not ok[0] and not transparent:  # logo files are outlined and use no font
            warn.append("font not loaded: %s %s" % (out, ok))
        over = pg.evaluate("""() => { const a = document.getElementById('a').getBoundingClientRect(); let n = 0;
            document.querySelectorAll('#a h1, #a div').forEach(e => { if (e.children.length) return; const r = e.getBoundingClientRect();
            if (r.width && (r.right > a.right + 1 || r.bottom > a.bottom + 1 || r.left < -1 || r.top < -1) && !e.closest('[aria-hidden]')) n++; }); return n; }""")
        if over:
            warn.append("text outside frame: %s (%d)" % (out, over))
        pg.locator("#a").screenshot(path=os.path.join(KIT, out), omit_background=transparent)
    b.close()
shutil.rmtree(os.path.join(KIT, "_html"))

tokens = {"color": {"ink": INK, "paper": PAPER, "platinum": PLAT, "graphite": "#1D2024", "line": LINE, "slate": SLATE},
          "font": {"display": "Marcellus", "body": "Inter", "caption": "Inter 500, capitals, tracking 0.2em", "wordmarkTracking": "0.26em"}}
json.dump(tokens, open(os.path.join(KIT, "brand", "tokens.json"), "w"), indent=2)
open(os.path.join(KIT, "brand", "tokens.css"), "w").write(
    ":root {\n  --ol-ink: %s;\n  --ol-paper: %s;\n  --ol-platinum: %s;\n  --ol-graphite: #1D2024;\n  --ol-line: %s;\n  --ol-slate: %s;\n"
    "  --ol-font-display: 'Marcellus', serif;\n  --ol-font-body: 'Inter', sans-serif;\n}\n" % (INK, PAPER, PLAT, LINE, SLATE))
open(os.path.join(KIT, "feed-starting", "captions.txt"), "w").write(
    "Starting feed posts for @ownerslounge. Post in number order: 01 first, 09 last.\nCaptions are suggestions; edit before posting.\n\n"
    + "\n".join("%s.png\n  %s\n  #ownerslounge\n" % (n, c) for n, _, c in POSTS))
open(os.path.join(KIT, "README.txt"), "w").write("""OWNERS LOUNGE - INSTAGRAM STARTER KIT (The Hallmark)

logos/svg        Wordmark, seal, horizontal and stacked lockups, outlined (no font needed). Ink, paper and platinum.
logos/png        The same, transparent PNG.
profile          avatar.png (upload as the profile photo) and four highlight covers.
feed-starting    Nine finished 1080 x 1350 posts and captions.txt. Post 01 first, 09 last.
edition-01-teasers  Three teasers for the first event, feed and story, with captions. No city, date or venue stated.
templates/feed   Layout references with [PLACEHOLDERS] and empty photo boxes. Not ready to post.
templates/stories  The same for stories. Text stays clear of the top 250 px and bottom 340 px.
fonts            Marcellus Regular (SIL Open Font License, licence included). Body and captions use Inter.
brand            tokens.css and tokens.json: the five colours and the type roles.

Colours: Ink #101214, Paper #EFECE6, Platinum #B9BCC0. No accent colour.
Templates are edited on the design canvas, where a photo can be dropped into each box and the page exported.

Not confirmed, change before use: "By request", "Evening 01", "MMXXVI" as the founding year, and every caption.
""")

zp = os.path.join(OUT_PARENT, "owners-lounge-instagram-starter.zip")
if os.path.exists(zp):
    os.remove(zp)
with zipfile.ZipFile(zp, "w", zipfile.ZIP_DEFLATED) as z:
    for root, _, files in os.walk(KIT):
        for fn in sorted(files):
            full = os.path.join(root, fn)
            z.write(full, os.path.relpath(full, OUT_PARENT))
print("WARN" if warn else "clean", warn)
print(zp, os.path.getsize(zp), "bytes;", sum(len(f) for _, _, f in os.walk(KIT)), "files")
