#!/usr/bin/env python3
"""Build the DGTL brand-kit page for Oction Publish (deploy.oction.dev, Media kit destination).

  python3 engine/dgtl-brand-kit/media-kit/build.py [--url https://kit.oction.dev/dgtl-brand-kit/] [--out DIR]

Writes, under DIR (default media-kit/dist/, which is gitignored):

  brand-kit/                       the page exactly as served: index.html, _headers, css/, logos/,
                                   lockups/, downloads/ (the kit zip, colour files)
  dgtl-brand-kit-page.zip          the upload: drop it on deploy.oction.dev, destination Media kit
                                   (`kit`), slug dgtl-brand-kit. index.html sits at the zip root, so it
                                   also works on DGTL's deploy.dgtl.ltd (`pitch-ltd`). --url must
                                   match wherever it goes: the kit read-me links to it.
  dgtl-brand-kit.single.html       the same page as one file (CSS inlined, files as data: URIs)

Everything comes from the kit, so a brand change is made in the kit and the page is rebuilt:
colours from ../assets/dgtl-tokens.css, social sizes from ../assets/dgtl-social.css, lockups from
../assets/social/pages.json (status "launch"), canvases and templates from
../assets/social/specimens.html, PNGs from png/ (made by render-pngs.cjs). Page copy and layout
live in template.html. Never edit dist/ by hand.

Left out on purpose: the client logos (third-party marks, used only where the relationship is
public), pages.json and the social spec (internal planning), and ClipVault material.
"""
import argparse, datetime, html, io, json, pathlib, re, shutil, struct, sys, zipfile

HERE = pathlib.Path(__file__).resolve().parent              # engine/dgtl-brand-kit/media-kit
KIT = HERE.parent                                           # engine/dgtl-brand-kit

ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
ap.add_argument("--url", default="https://kit.oction.dev/dgtl-brand-kit/", help="where the page will be served (goes in the kit read-me)")
ap.add_argument("--out", default=str(HERE / "dist"))
args = ap.parse_args()

OUT = pathlib.Path(args.out).resolve()
SITE = OUT / "brand-kit"
TODAY = datetime.date.today()
DATE_LONG = f"{TODAY.day} {TODAY:%B %Y}"

# ------------------------------------------------------------------ read the kit
tokens_css = (KIT / "assets/dgtl-tokens.css").read_text()
social_css = (KIT / "assets/dgtl-social.css").read_text()
specimens = (KIT / "assets/social/specimens.html").read_text()
pages = json.loads((KIT / "assets/social/pages.json").read_text())["pages"]
template = (HERE / "template.html").read_text()

def root_vars(css):
    block = re.search(r":root\{(.*?)\n\}", css, re.S).group(1)
    block = re.sub(r"/\*.*?\*/", "", block, flags=re.S)
    return {k: v.strip() for k, v in re.findall(r"--([\w-]+)\s*:\s*([^;]+);", block)}

TOK = root_vars(tokens_css)
SC = root_vars(social_css)
launch = [p for p in pages if p.get("status") == "launch" and p.get("descriptor")]
if not launch:
    sys.exit("pages.json has no launch page with a descriptor")

def hexv(name):
    v = TOK[name]
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", v):
        sys.exit(f"--{name} is not a 6-digit hex ({v}); update build.py")
    return v.upper()

def rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))

def contrast(h1, h2="#000000"):
    def lum(h):
        c = [x / 255 for x in rgb(h)]
        c = [x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
    a, b = sorted((lum(h1), lum(h2)), reverse=True)
    return (a + 0.05) / (b + 0.05)

# ------------------------------------------------------------------ palette (values from the kit; names and use are page copy)
CORE = [
    ("gold", "Gold", "The accent. The main action, one accent phrase or the one key number. Once per view.", False),
    ("bg", "Black", "Every page, app and canvas starts here.", False),
    ("surface-1", "Surface 1", "Inputs, wells and inset areas.", False),
    ("surface-2", "Surface 2", "Raised panels, sidebars and table heads.", False),
    ("border", "Border", "The 1px hairline. The default divider everywhere.", False),
    ("text", "Text", "Primary copy and headlines.", True),
    ("text-muted", "Text muted", "Secondary copy and navigation links.", True),
    ("text-dim", "Text dim", "Captions, labels and metadata.", True),
    ("gold-tan", "Gold tan", "Eyebrows and kickers, uppercase and tracked.", True),
]
STATE = [("success", "Success"), ("warning", "Warning"), ("error", "Error"), ("info", "Info")]
CHART = [(f"chart-{i}", f"Series {i}") for i in range(1, 7)] + [("chart-grid", "Grid")]

def swatch(token, name, use=None, show_contrast=False):
    h = hexv(token)
    r, g, b = rgb(h)
    sub = f'<span class="sw__sub">RGB {r} {g} {b}</span><span class="sw__tok">--{token}</span>'
    ratio = f'<span class="sw__sub">{contrast(h):.1f}:1 on black</span>' if show_contrast else ""
    use_html = f'<span class="sw__use">{html.escape(use)}</span>' if use else ""
    return (f'<li><button class="sw" type="button" data-copy="{h}" aria-label="Copy {html.escape(name)}, {h}">'
            f'<span class="sw__chip" style="background:var(--{token})"></span><span class="sw__body">'
            f'<span class="sw__name">{html.escape(name)}</span><span class="sw__hex">{h}</span>{sub}{ratio}{use_html}'
            f'</span></button></li>')

palette = {
    "core": [{"token": t, "name": n, "hex": hexv(t), "rgb": list(rgb(hexv(t))), "use": u} for t, n, u, _ in CORE],
    "states": [{"token": t, "name": n, "hex": hexv(t), "rgb": list(rgb(hexv(t))), "tint": TOK[f"{t}-tint"]} for t, n in STATE],
    "chart": [{"token": t, "name": n, "hex": hexv(t), "rgb": list(rgb(hexv(t)))} for t, n in CHART],
}

def ase(groups):
    """Adobe Swatch Exchange (ASE 1.0): one RGB global colour per entry."""
    blocks = b""
    count = 0
    for title, items in groups:
        nm = (title + "\0").encode("utf-16-be")
        body = struct.pack(">H", len(title) + 1) + nm
        blocks += struct.pack(">HI", 0xC001, len(body)) + body
        count += 1
        for it in items:
            name = f"DGTL {it['name']} {it['hex']}"
            nm = (name + "\0").encode("utf-16-be")
            r, g, b = (x / 255 for x in it["rgb"])
            body = struct.pack(">H", len(name) + 1) + nm + b"RGB " + struct.pack(">fffH", r, g, b, 0)
            blocks += struct.pack(">HI", 0x0001, len(body)) + body
            count += 1
        blocks += struct.pack(">HI", 0xC002, 0)
        count += 1
    return b"ASEF" + struct.pack(">HHI", 1, 0, count) + blocks

# ------------------------------------------------------------------ lay out dist/brand-kit
if SITE.exists():
    shutil.rmtree(SITE)
for d in ("css", "logos/png", "lockups", "downloads"):
    (SITE / d).mkdir(parents=True, exist_ok=True)

shutil.copy(KIT / "assets/dgtl-tokens.css", SITE / "css/dgtl-tokens.css")
shutil.copy(KIT / "assets/dgtl-social.css", SITE / "css/dgtl-social.css")
for n in ("logo-white-gold.svg", "spark.svg"):
    shutil.copy(KIT / "assets/logos" / n, SITE / "logos" / n)

PNG = HERE / "png"
WORD_PNG = [f"logo-white-gold-{w}w.png" for w in (600, 1200, 2400)]
SPARK_PNG = [f"spark-{h}.png" for h in (256, 512, 1024)]
LOCK_PNG = [f"lockup-{p['id']}-{s}.png" for p in launch for s in ("1x", "2x")]
missing = [n for n in WORD_PNG + SPARK_PNG + LOCK_PNG if not (PNG / n).exists()]
if missing:
    sys.exit("missing PNGs in media-kit/png/: " + ", ".join(missing) + "\nrun render-pngs.cjs first (see its header)")
for n in WORD_PNG + SPARK_PNG:
    shutil.copy(PNG / n, SITE / "logos/png" / n)
for n in LOCK_PNG:
    shutil.copy(PNG / n, SITE / "lockups" / n)

(SITE / "downloads/dgtl-colours.json").write_text(json.dumps(
    {"name": "DGTL colours", "updated": TODAY.isoformat(), "source": "engine/dgtl-brand-kit/assets/dgtl-tokens.css", **palette},
    indent=2) + "\n")
(SITE / "downloads/dgtl-colours.ase").write_bytes(ase([("DGTL core", palette["core"]), ("DGTL states", palette["states"]), ("DGTL charts", palette["chart"])]))
(SITE / "_headers").write_text("/*\n  X-Content-Type-Options: nosniff\n")

README = f"""DGTL BRAND KIT
Updated {DATE_LONG}. The full guide, with every rule and example: {args.url}

WHAT'S IN HERE
  logos/      logo-white-gold.svg (the wordmark) and spark.svg (the bolt), plus transparent PNGs
  lockups/    the page lockups for the DGTL Instagram pages, sized for a 1080px canvas (1x) and 2x
  colours/    dgtl-colours.ase (Adobe swatches) and dgtl-colours.json
  css/        dgtl-tokens.css (colours, type and base components) and dgtl-social.css (the social layer)

THE SHORT VERSION
  1. Black does the work. Every surface starts on black ({hexv('bg')}); gold ({hexv('gold')}) lands once per view.
  2. The wordmark is white and gold, for dark backgrounds only. Never redraw, recolour, stretch or add effects.
  3. Manrope everywhere, 400 to 800. Free from https://fonts.google.com/specimen/Manrope (not included).
  4. On social graphics: one gold moment per frame, every word inside the safe zone, nothing under {SC['sc-meta']}.
  5. No invented facts. Every number carries its source.

Questions: https://dgtlgroup.io/contact
(c) {TODAY.year} DGTL. All Rights Reserved.
"""

KIT_ZIP = SITE / "downloads/dgtl-brand-kit.zip"
kit_files = [("README.txt", README.encode())]
kit_files += [(f"logos/{n}", (SITE / "logos" / n).read_bytes()) for n in ("logo-white-gold.svg", "spark.svg")]
kit_files += [(f"logos/png/{n}", (SITE / "logos/png" / n).read_bytes()) for n in WORD_PNG + SPARK_PNG]
kit_files += [(f"lockups/{n}", (SITE / "lockups" / n).read_bytes()) for n in LOCK_PNG]
kit_files += [(f"colours/{n}", (SITE / "downloads" / n).read_bytes()) for n in ("dgtl-colours.ase", "dgtl-colours.json")]
kit_files += [(f"css/{n}", (SITE / "css" / n).read_bytes()) for n in ("dgtl-tokens.css", "dgtl-social.css")]
with zipfile.ZipFile(KIT_ZIP, "w", zipfile.ZIP_DEFLATED) as z:
    for name, data in kit_files:
        z.writestr(f"DGTL-brand-kit/{name}", data)

def size(p):
    n = p.stat().st_size
    return f"{n / 1024 / 1024:.1f} MB" if n >= 1024 * 1024 else f"{max(1, round(n / 1024))} KB"

# ------------------------------------------------------------------ page fragments
DL_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v12m0 0-5-5m5 5 5-5M5 20h14"/></svg>'

def chip(href, label, path):
    return f'<a class="file" href="{href}" download>{DL_ICON}{label} <small>{size(path)}</small></a>'

word_files = chip("logos/logo-white-gold.svg", "SVG", SITE / "logos/logo-white-gold.svg") + "".join(
    chip(f"logos/png/{n}", "PNG " + n.split("-")[-1][:-4], SITE / "logos/png" / n) for n in WORD_PNG)
spark_files = chip("logos/spark.svg", "SVG", SITE / "logos/spark.svg") + "".join(
    chip(f"logos/png/{n}", "PNG " + n.split("-")[-1][:-4] + "px", SITE / "logos/png" / n) for n in SPARK_PNG)

WORD = "logos/logo-white-gold.svg"
def lockup_cell(p):
    pngs = "".join(chip("lockups/" + n, "PNG " + s, SITE / "lockups" / n)
                   for s in ("1x", "2x") for n in ["lockup-%s-%s.png" % (p["id"], s)])
    return ('<figure class="cell"><div class="sc strip"><div class="sc-frame sc-frame--center">'
            '<div class="sc-lockup"><img class="sc-lockup__mark" src="%s" alt="DGTL"><span class="sc-lockup__rule"></span>'
            '<span class="sc-lockup__name">%s</span></div></div></div><figcaption><b>%s</b></figcaption>'
            '<div class="files">%s</div></figure>') % (WORD, html.escape(p["descriptor"]), html.escape(p["handle"]), pngs)
lockups = "".join(lockup_cell(p) for p in launch)

# specimens: sections are <h2 class="eyebrow">…</h2> followed by one <div class="grid">…</div>
sections = re.findall(r'<h2 class="eyebrow">(.*?)</h2>\s*<div class="grid">(.*?)\n</div>\s*(?=<h2|</main>)', specimens, re.S)
sec = {title: body.replace("../logos/", "logos/") for title, body in sections}
if "Canvases and safe zones" not in sec:
    sys.exit("specimens.html: 'Canvases and safe zones' section not found")
template_secs = [(t, b) for t, b in sections if t.startswith("@")]
if not template_secs:
    sys.exit("specimens.html: no @page template sections found")
templates = "".join(
    f'<p class="page-h">{html.escape(t)}</p><div class="grid">{b.replace("../logos/", "logos/")}\n</div>'
    for t, b in template_secs)
# The specimen sheet is an internal file; its captions name internal tools. Say what the viewer sees.
templates = templates.replace("+ Studio caption", "+ burned-in caption")

KIT_CONTENTS = "".join(f"<li><b>{a}</b> {b}</li>" for a, b in [
    ("Logos", "wordmark and spark, SVG and transparent PNG"),
    ("Lockups", f"{len(launch)} page lockups, PNG at 1x and 2x"),
    ("Colours", "Adobe swatches (.ase) and JSON"),
    ("CSS", "brand tokens and the social layer"),
    ("Read-me", "the rules in brief"),
])

ROWS = [
    ("logos/logo-white-gold.svg", "Wordmark, vector"),
    ("logos/png/logo-white-gold-2400w.png", "Wordmark, transparent PNG, 2400px wide"),
    ("logos/spark.svg", "Spark, vector"),
    ("logos/png/spark-1024.png", "Spark, transparent PNG, 1024px tall"),
    ("downloads/dgtl-colours.ase", "Colour swatches for Adobe apps"),
    ("downloads/dgtl-colours.json", "Colour values with names and uses"),
    ("css/dgtl-tokens.css", "Brand tokens and base components for the web"),
    ("css/dgtl-social.css", "The social layer: canvases, safe zones, type and templates"),
]
file_rows = "".join(
    f'<tr><td data-label="File"><a href="{p}" download>{p.split("/")[-1]}</a></td><td data-label="What it is">{what}</td>'
    f'<td class="num" data-label="Size">{size(SITE / p)}</td></tr>'
    for p, what in ROWS)

fill = {
    "DATE_LONG": DATE_LONG, "YEAR": str(TODAY.year), "KIT_SIZE": size(KIT_ZIP), "GOLD_HEX": hexv("gold"),
    "WORDMARK_FILES": word_files, "SPARK_FILES": spark_files,
    "SWATCHES_CORE": "".join(swatch(t, n, u, c) for t, n, u, c in CORE),
    "SWATCHES_STATE": "".join(swatch(t, n) for t, n in STATE),
    "SWATCHES_CHART": "".join(swatch(t, n) for t, n in CHART),
    "LOCKUPS": lockups, "CANVASES": sec["Canvases and safe zones"], "TEMPLATES": templates,
    "KIT_CONTENTS": KIT_CONTENTS, "FILE_ROWS": file_rows,
}
for k, v in SC.items():
    if k.startswith("sc-") and v.endswith("px"):
        fill[k.upper().replace("-", "_")] = v
page = re.sub(r"<!-- DGTL brand kit page\. TEMPLATE:.*?-->", "<!-- DGTL brand kit page, generated from the DGTL brand kit. Do not edit by hand. -->",
              template, count=1, flags=re.S)
for k, v in fill.items():
    page = page.replace("{{" + k + "}}", v)
left = sorted(set(re.findall(r"\{\{([A-Z_]+)\}\}", page)))
if left:
    sys.exit("unfilled template slots: " + ", ".join(left))
if "../" in page:
    sys.exit("a ../ path leaked into the page; every path must stay inside the served folder")
if re.search(r'(?:href|src)="/', page):
    sys.exit("a root-absolute path leaked into the page; it breaks under /<slug>/ on the portal")
internal = [w for w in ("ClipVault", "Studio", "pages.json", "engine/", "social-system.md") if w in page.split("</style>", 1)[1]]
if internal:
    sys.exit("internal names on the public page: " + ", ".join(internal))
(SITE / "index.html").write_text(page)

# ------------------------------------------------------------------ the upload
DEPLOY = OUT / "dgtl-brand-kit-page.zip"
with zipfile.ZipFile(DEPLOY, "w", zipfile.ZIP_DEFLATED) as z:
    for f in sorted(SITE.rglob("*")):
        if f.is_file() and f.name != ".DS_Store":
            z.write(f, f.relative_to(SITE).as_posix())

# ------------------------------------------------------------------ single-file copy (for hosts that take one HTML file)
# Oction Studio's publish_page takes one HTML document (max 1,024,000 characters), so this inlines the
# CSS and turns every file reference into a data: URI. Downloads keep their file names via download="…".
import base64, mimetypes
MIME = {".svg": "image/svg+xml", ".png": "image/png", ".zip": "application/zip", ".json": "application/json",
        ".ase": "application/octet-stream", ".css": "text/css"}
def data_uri(rel):
    f = SITE / rel
    return f"data:{MIME.get(f.suffix, 'application/octet-stream')};base64,{base64.b64encode(f.read_bytes()).decode()}"
single = page
for css in ("dgtl-tokens.css", "dgtl-social.css"):
    single = single.replace(f'<link rel="stylesheet" href="css/{css}">', "<style>\n" + (SITE / "css" / css).read_text() + "</style>")
single = re.sub(r"<script>\n/\* Every path on this page is relative.*?</script>\n", "", single, count=1, flags=re.S)
# Each download is embedded once. Later buttons for the same file point at that copy and a small
# script clicks it; without the script they still scroll to it.
dl_ids = {}
def inline(m):
    attr, rel, dl = m.group(1), m.group(2), m.group(3)
    if not dl:
        return f'{attr}="{data_uri(rel)}"'
    if rel in dl_ids:
        return f'{attr}="#{dl_ids[rel]}" data-proxy="{dl_ids[rel]}"'
    dl_ids[rel] = f"dl-{len(dl_ids) + 1}"
    return f'id="{dl_ids[rel]}" {attr}="{data_uri(rel)}" download="{rel.split("/")[-1]}"'
single = re.sub(r'(href|src)="((?:logos|lockups|downloads|css)/[^"]+)"(\s+download)?', inline, single)
single = single.replace("</body>", "<script>document.addEventListener('click',function(e){var a=e.target.closest('[data-proxy]');"
                        "if(!a)return;var t=document.getElementById(a.dataset.proxy);if(t){e.preventDefault();t.click();}});</script>\n</body>", 1)
if len(single) > 1_024_000:
    print(f"warning: single-file copy is {len(single):,} characters, over Oction Studio's 1,024,000 limit")
loose = re.findall(r'(?:href|src)="(?!https?:|data:|#)([^"]+)"', single)
if loose:
    sys.exit("single-file copy still has relative references: " + ", ".join(sorted(set(loose))[:5]))
SINGLE = OUT / "dgtl-brand-kit.single.html"
SINGLE.write_text(single)

print(f"page:   {SITE / 'index.html'}")
print(f"single: {SINGLE} ({len(single):,} characters)")
print(f"kit:    {KIT_ZIP} ({size(KIT_ZIP)}, {len(kit_files)} files)")
print(f"upload: {DEPLOY} ({size(DEPLOY)})")
print(f"serve:  {args.url}")
