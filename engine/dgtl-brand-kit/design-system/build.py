#!/usr/bin/env python3
"""Build the claude.ai "DGTL" design-system library from this brand kit.

The library is https://claude.ai/artifact/LoMR66uZV3hwEHGDwGYbvE (Design System type, private).
Everything in it is generated from the kit, so a brand change is made HERE and re-published:

  python3 engine/dgtl-brand-kit/design-system/build.py <out-dir>

writes <out-dir>/project/: tokens.json, a first tokens.css, components/bundle.css, one preview and
README per component, the cover, assets/Logos/README.md, README.md (copied from brand-book.md) and
the index design-system.json. Publish the folder to the library in ONE Artifact call (root =
<out-dir>, file_path = project/design-system.json, files = the rest). On a re-sync, read the live
index first and keep its createdOnFiles and any keys a person changed on the page.

Sources: ../assets/dgtl-tokens.css, ../assets/dgtl-social.css, ../assets/social/specimens.html.
The two logo uploads below are the library's own asset ids (uploaded 2026-12-11).
"""
import json, re, sys, datetime, pathlib

KIT = pathlib.Path(__file__).resolve().parent.parent      # engine/dgtl-brand-kit
OUT = pathlib.Path(sys.argv[1]).resolve() / "project"
WORDMARK = "/_blob/6c88eb8af289830984a877612614fff4"
SPARK = "/_blob/2f98365295009ad2212913076f4dfacf"
NOW = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
FONT_LINK = '<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap" rel="stylesheet">'

def w(rel, text):
    p = OUT / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text, encoding="utf-8")

(OUT).mkdir(parents=True, exist_ok=True)
w("README.md", (KIT / "design-system/brand-book.md").read_text())
kit_css = (KIT / "assets/dgtl-tokens.css").read_text()
social_css = (KIT / "assets/dgtl-social.css").read_text()
specimens = (KIT / "assets/social/specimens.html").read_text()

# ---------------------------------------------------------------- tokens.json
def T(name, value, usage):
    return {"name": name, "value": value, "usage": usage}

colors = [
    T("bg", "#000000", "Page and app background: the ground for every DGTL surface."),
    T("surface-1", "#0a0a0a", "Inputs, wells and inset areas on bg."),
    T("surface-2", "#111111", "Raised panels, sidebars and table heads."),
    T("surface-card", "rgba(0,0,0,0.45)", "Card fill over textured, blurred or photo grounds."),
    T("glass-bg", "rgba(0,0,0,0.45)", "Glassy nav bars and app headers, with an 8px backdrop blur."),
    T("text", "#f0f0f0", "Primary text on bg, surface-1 and surface-2 (18:1 on bg)."),
    T("text-muted", "#d0d0d0", "Secondary text, nav links and body-adjacent copy on bg, surface-1 and surface-2."),
    T("text-dim", "#8a8a8a", "Captions, labels and metadata on bg, surface-1 and surface-2 (5.5:1 on surface-2); social source lines and counters."),
    T("text-ghost", "#5a5a56", "Oversized statement lines only, ending in a gold word. 2.9:1 on bg, below the 3:1 large-text floor: kept exact from the brand, never for words someone must read."),
    T("placeholder", "#6a6a6a", "Input placeholder text on surface-1. 3.7:1, kept exact from the brand: never carry required information in a placeholder."),
    T("gold-tan", "#b3a06a", "Eyebrows, kickers and category lines, uppercase and letterspaced, on bg and surfaces."),
    T("gold", "#f0cf50", "THE accent: the primary action, one key number, one accent phrase, active states, brand marks. One gold moment per view."),
    T("gold-strong", "#cbab35", "Pressed or darkened gold, for a primary button's active state."),
    T("gold-tint", "rgba(240,207,80,0.08)", "Background of gold tag pills and icon chips, behind gold text."),
    T("gold-ring", "rgba(240,207,80,0.15)", "The 3px focus halo around a gold focus border, on every control."),
    T("on-gold", "#000000", "Text on gold fills (primary buttons, CTA chips, count badges), weight 700."),
    T("border", "#2a2a2a", "The default 1px border: cards, inputs, tables, dividers."),
    T("border-hover", "#3a3a3a", "Card border on hover."),
    T("border-subtle", "rgba(255,255,255,0.08)", "Hairlines on glassy bars."),
    T("border-strong", "rgba(255,255,255,0.4)", "Secondary button outline; the hairline in the social page lockup."),
    T("row-line", "#1c1c1c", "Table row separators."),
    T("row-hover", "#0f0f0f", "Table row hover fill."),
    T("success", "#7bc47f", "Success text and icons, on success-tint or bg."),
    T("success-tint", "rgba(123,196,127,0.10)", "Success badge background."),
    T("warning", "#e8a33d", "Warning text and icons, on warning-tint or bg. Never use gold for warnings."),
    T("warning-tint", "rgba(232,163,61,0.10)", "Warning badge background."),
    T("error", "#e5484d", "Error text, destructive button text and outline, on error-tint or bg."),
    T("error-tint", "rgba(229,72,77,0.10)", "Error badge background."),
    T("info", "#6e9fdb", "Info text and icons, on info-tint or bg; safe-zone guides in design files."),
    T("info-tint", "rgba(110,159,219,0.10)", "Info badge background."),
    T("chart-1", "{gold}", "Primary chart series."),
    T("chart-2", "{gold-tan}", "Second chart series."),
    T("chart-3", "{text}", "Third chart series."),
    T("chart-4", "{info}", "Fourth chart series."),
    T("chart-5", "{success}", "Fifth chart series."),
    T("chart-6", "{text-dim}", "Sixth chart series."),
    T("chart-grid", "{row-line}", "Chart gridlines."),
    T("sc-scrim-foot", "rgba(0,0,0,0.88)", "Social: the bottom of the scrim behind text on photos."),
    T("sc-scrim-mid", "rgba(0,0,0,0.6)", "Social: the scrim 30% up from the bottom."),
    T("sc-scrim-head", "rgba(0,0,0,0.55)", "Social: the top scrim behind the page lockup on photos."),
]

social_usage = {
    "sc-width": "Width of every 1080 canvas: feed, square, story, reel and cover.",
    "sc-feed-h": "Height of feed posts and carousel slides (4:5).",
    "sc-square-h": "Height of square posts, when a square is required.",
    "sc-tall-h": "Height of story, reel and cover canvases (9:16).",
    "sc-margin": "Outer margin on every canvas; also covers the profile grid's 3:4 crop on feed posts.",
    "sc-story-top": "Story: keep text below this line (progress bar, account row).",
    "sc-story-bottom": "Story: keep text above this distance from the bottom (reply bar).",
    "sc-reel-top": "Reel: keep text below this line.",
    "sc-reel-bottom": "Reel: keep text above this distance from the bottom (caption, audio line).",
    "sc-reel-right": "Reel: keep text clear of the right-hand action rail.",
    "sc-cover-top": "Reel cover: the top of the area that survives both the 3:4 grid crop and the 4:5 feed crop.",
    "sc-cover-bottom": "Reel cover: the bottom inset of that area.",
    "sc-linkedin-w": "Width of the LinkedIn canvases (link image and square).",
    "sc-linkedin-h": "Height of the LinkedIn post and link image (1.91:1).",
    "sc-linkedin-square-h": "Height of the LinkedIn square.",
    "sc-linkedin-margin": "Outer margin on the 1200 × 627 LinkedIn canvas.",
    "sc-x-w": "Width of the X canvas (16:9).",
    "sc-x-h": "Height of the X canvas.",
    "sc-x-margin": "Outer margin on the X canvas.",
    "sc-display": "Font size of .sc-display: hero statements, 3 lines max.",
    "sc-headline": "Font size of .sc-headline: slide titles and photo headlines.",
    "sc-title": "Font size of .sc-title: step titles, places, names.",
    "sc-body": "Font size of .sc-body: carousel body, 6 lines max.",
    "sc-label": "Font size of .sc-label: eyebrows in gold-tan.",
    "sc-meta": "Font size of .sc-meta and the floor: nothing on a canvas is smaller.",
    "sc-number": "Font size of .sc-number: the one big gold number.",
    "sc-cta": "Font size of the CTA chip.",
    "sc-lockup-h": "Height of the DGTL wordmark in the page lockup.",
    "sc-lockup-rule": "Height of the lockup's hairline.",
    "sc-lockup-gap": "Gap either side of the lockup's hairline.",
    "sc-descriptor": "Font size of the page descriptor (REELS, TRAVEL, GROWTH).",
    "sc-space-1": "Social spacing step 1.", "sc-space-2": "Social spacing step 2.",
    "sc-space-3": "Social spacing step 3: eyebrow to headline, headline to body.",
    "sc-space-4": "Social spacing step 4.", "sc-space-5": "Social spacing step 5: block to footer row.",
    "sc-watermark-opacity": "Opacity of the spark watermark on type-led posts.",
    "sc-ease": "Easing for text entering a reel or story.",
    "sc-enter": "Duration of text entering a reel or story.",
}
root = re.search(r":root\{(.*?)\n\}", social_css, re.S).group(1)
social = []
for name, value in re.findall(r"--(sc-[a-z0-9-]+):([^;]+);", root):
    if name.startswith("sc-scrim"):
        continue  # colours, above
    social.append(T(name, value.strip(), social_usage[name]))
missing = [t["name"] for t in social if not t["usage"]]
assert not missing, missing

tokens = {
    "name": "DGTL", "version": 1,
    "meta": {"source": "github", "repo": "stfphen/dgtl", "ref": "claude/compassionate-kare-6ff9ab@e19b239 (social layer not yet committed)",
             "package": "engine/dgtl-brand-kit",
             "paths": {"tokens": ["assets/dgtl-tokens.css", "assets/dgtl-social.css"], "assets": ["assets/logos/logo-white-gold.svg", "assets/logos/spark.svg"],
                       "docs": ["references/brand-tokens.md", "references/ui-components.md", "references/application-guide.md", "references/social-system.md"]},
             "synced": "2026-12-11"},
    "color": {"themes": [{"id": "dark", "name": "Dark"}], "tokens": colors},
    "type": {"fonts": [],
             "families": {"sans": "Manrope, ui-sans-serif, system-ui, -apple-system, sans-serif"},
             "groups": [{"name": "Web and app", "family": "sans", "styles": [
                 {"name": "h-display", "fontSize": "70px", "lineHeight": 1.1, "fontWeight": 700, "letterSpacing": "-1.4px", "sample": "Websites That Win.", "usage": "Hero headline; scales clamp(40px, 6vw, 70px). Optionally the last word in gold."},
                 {"name": "h-section", "fontSize": "40px", "lineHeight": 1.2, "fontWeight": 700, "sample": "Receipts, Not Promises.", "usage": "Section titles on marketing pages."},
                 {"name": "panel-title", "fontSize": "24px", "lineHeight": 1.25, "fontWeight": 700, "sample": "Pipeline", "usage": "Panel and page titles in apps (20–24px)."},
                 {"name": "body", "fontSize": "16px", "lineHeight": "24px", "fontWeight": 400, "sample": "Six in-house capabilities, one team, end-to-end delivery.", "usage": "Body copy in text or text-muted."},
                 {"name": "small", "fontSize": "14px", "lineHeight": "20px", "fontWeight": 500, "sample": "Updated 2 hours ago", "usage": "Meta, table cells, app-scale buttons."},
                 {"name": "eyebrow", "fontSize": "11px", "lineHeight": 1.4, "fontWeight": 400, "letterSpacing": "0.15em", "sample": "CONTENT CREATION", "usage": "Kickers above headlines, uppercase, in gold-tan."},
                 {"name": "metric", "fontSize": "56px", "lineHeight": 1, "fontWeight": 800, "sample": "12M+", "usage": "Big metrics (48–64px) in gold with tabular figures."},
             ]}]},
    "spacing": {"tokens": [
        T("space-gutter", "24px", "Page and app side gutters."),
        T("space-card", "24px", "Card and panel padding (20–24px)."),
        T("space-grid", "24px", "Gap between grid items."),
        T("content-max", "1120px", "Max width of the marketing content column."),
        T("control-h", "48px", "Height of buttons and inputs."),
    ]},
    "radius": {"tokens": [
        T("r-control", "7px", "Buttons, inputs, selects, icon buttons."),
        T("r-card", "16px", "Cards, panels, modals, table wrappers."),
        T("r-pill", "9999px", "Pills, badges, avatars, the social CTA chip."),
    ]},
    "shadow": {"tokens": [T("shadow-card", "0 6px 6px rgba(0,0,0,0.3), 0 0 20px rgba(0,0,0,0.15)", "Cards and panels; depth comes from this plus border, not from lighter fills.")]},
    "social": {"note": "Sizes for 1080px social canvases. 1 canvas px is about 0.36pt on a phone.", "tokens": social},
}
w("tokens.json", json.dumps(tokens, indent=2, ensure_ascii=False) + "\n")

# ---------------------------------------------------------------- tokens.css (first copy; the page regenerates it on save)
def cval(v):
    return f"var(--{v[1:-1]})" if v.startswith("{") else v
lines = ["/* DGTL — generated from tokens.json */", ':root, [data-theme="dark"] {']
lines += [f"  --{t['name']}: {cval(t['value'])};" for t in colors]
lines += [f"  --{t['name']}: {t['value']};" for t in tokens["shadow"]["tokens"]]
lines += ["}", ":root {"]
for fam in ("spacing", "radius", "social"):
    lines += [f"  --{t['name']}: {t['value']};" for t in tokens[fam]["tokens"]]
lines += [f"  --font-sans: {tokens['type']['families']['sans']};", "}"]
for s in tokens["type"]["groups"][0]["styles"]:
    lh = s["lineHeight"]
    decl = [f"font-family: var(--font-sans)", f"font-size: {s['fontSize']}", f"line-height: {lh}", f"font-weight: {s['fontWeight']}"]
    if "letterSpacing" in s: decl.append(f"letter-spacing: {s['letterSpacing']}")
    lines.append(f".{s['name']} {{ " + "; ".join(decl) + "; }")
w("tokens.css", "\n".join(lines) + "\n")

# ---------------------------------------------------------------- components/bundle.css
def strip_root(css):
    return re.sub(r":root\{.*?\n?\}\n", "", css, count=1, flags=re.S)
bundle = ("/* DGTL components: the brand kit's base classes (assets/dgtl-tokens.css) and the social layer\n"
          "   (assets/dgtl-social.css), with their :root values moved into tokens.json. */\n"
          ":root{--font:var(--font-sans)}\n"
          + strip_root(kit_css) + "\n" + strip_root(social_css))
assert "</style" not in bundle and "--gold:#" not in bundle
w("components/bundle.css", bundle)

# ---------------------------------------------------------------- previews
def doc(marker, body, extra_css=""):
    return (marker + "\n<!doctype html>\n<html><head><meta charset=\"utf-8\">" + FONT_LINK +
            "<style>body{margin:0;padding:16px;background:var(--bg)}.stage{display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start}"
            ".cap{margin-top:8px;font-size:12px;color:var(--text-dim)}" + extra_css + "</style></head>\n<body>\n" + body + "\n</body></html>\n")

def logos(s):
    return s.replace("../logos/logo-white-gold.svg", WORDMARK).replace("../logos/spark.svg", SPARK)

cells = {}
for chunk in specimens.split('<figure class="cell">')[1:]:
    m = re.search(r'id="([a-z0-9-]+)"', chunk)
    cells[m.group(1)] = logos(chunk.split("<figcaption>")[0].strip())

SOCIAL = [  # component, specimen id, format label, zoom, card height, readme
 ("CarouselCover", "growth-carousel-cover", "feed · 1080 × 1350", .4, 580,
  "The first slide of a carousel: lockup, eyebrow, a display headline and a swipe cue.",
  "kicker (eyebrow), headline with at most one `*accent*` phrase, total slide count.",
  "Every carousel on every page. Keep the headline to 3 lines; cut words rather than shrink it."),
 ("CarouselSlide", "growth-carousel-slide", "feed · 1080 × 1350", .4, 580,
  "An inner carousel slide: step number, headline, body and a slide counter, with the handle instead of the lockup.",
  "n and total, title, body (6 lines max at sc-body).",
  "Playbook steps on @dgtlgrowth and BTS stories on @dgtlreels. One idea a slide."),
 ("CarouselEnd", "growth-carousel-end", "feed · 1080 × 1350", .4, 580,
  "The last slide of a carousel: a closing line and the gold CTA chip.",
  "headline, cta (ends in →), the page's link.",
  "The CTA chip is the slide's one gold moment, so the headline carries no accent."),
 ("Statement", "growth-statement", "story · 1080 × 1920", .3, 610,
  "A type-led statement on black with the spark watermark, for a feed post or story.",
  "kicker, headline with one accent phrase, optional one-line sub.",
  "Takes and announcements. On a story, everything sits inside the story safe zone."),
 ("BigNumber", "growth-big-number", "feed · 1080 × 1350", .4, 580,
  "One sourced number, very large and gold, with a label and a source line.",
  "number, label, source (required: no source, no number).",
  "Only DGTL-verified or properly sourced figures. The number is the gold moment."),
 ("MythFact", "growth-myth-fact", "feed · 1080 × 1350", .4, 580,
  "A myth struck through in text-dim, a divider, then the fact with one accent phrase.",
  "myth, fact, source.",
  "@dgtlgrowth takes. The fact must be defensible; add a source whenever it is a number."),
 ("Quote", "growth-quote", "feed · 1080 × 1350", .4, 580,
  "A pull quote in sc-headline with the speaker's name and role.",
  "quote (verbatim), name, role, optional photo.",
  "Real words from a real person only; never paraphrase into quote marks."),
 ("PhotoPost", "travel-photo", "feed · 1080 × 1350", .4, 580,
  "A full-bleed photograph with top and bottom scrims, the lockup and a short headline.",
  "photo (graded in DGTL Grade), kicker, headline.",
  "@dgtltravel and @dgtlreels singles. If a bright photo fights the text, pick another frame; never add a box."),
 ("DestinationCover", "travel-destination-cover", "feed · 1080 × 1350", .4, 580,
  "The cover of a destination set: photo, place and country, a headline and the frame count.",
  "photo, place, region, count.",
  "Opens every @dgtltravel destination carousel."),
 ("Location", "travel-location", "story · 1080 × 1920", .3, 610,
  "A single place, named and pinned: place name, region and coordinates over a photo.",
  "photo, place, region, coordinates.",
  "@dgtltravel stories and singles. Coordinates use tabular figures."),
 ("ReelCover", "reels-reel-cover", "cover · 1080 × 1920", .3, 610,
  "A reel's cover frame, with the headline inside the area that survives both grid crops.",
  "photo (a frame from the reel), kicker, headline.",
  "Every reel. Check it on the profile grid's 3:4 crop before posting."),
 ("ReelOverlay", "reels-frame", "reel · 1080 × 1920", .3, 610,
  "What sits over reel video: the burned-in caption from ClipVault Studio's dgtl preset and a lower third.",
  "Caption words with timings (from Studio), and for a lower third a name and role.",
  "The active caption word is the frame's gold moment. The lower third exports as a transparent PNG."),
 ("ShotOn", "reels-shot-on", "feed · 1080 × 1350", .4, 580,
  "The camera, lens and settings behind a shot, as rows over the shot.",
  "photo, rows (Camera, Lens, Settings).",
  "@dgtlreels' Shot on pillar. Only settings that were really used."),
 ("EndCard", "reels-end-card", "reel · 1080 × 1920", .3, 610,
  "The last 1.5s of a reel or story: the lockup at 2×, the handle and one CTA chip.",
  "cta (ends in →); the page comes from the lockup.",
  "Every reel ends here. No other gold on the card."),
]
for comp, cid, label, z, h, summary, provides, use in SOCIAL:
    body = f'<div class="stage">{cells[cid]}</div><p class="cap">{label} · photo slots left empty on purpose</p>' if "photo" in cells[cid] else f'<div class="stage">{cells[cid]}</div><p class="cap">{label}</p>'
    w(f"components/{comp}/preview.html", doc(f'<!-- @dsCard group="Social templates" height={h} subtitle="{label}" -->', body, f".stage .sc{{zoom:{z}}}"))
    w(f"components/{comp}/README.md", f"# {comp}\n\n{summary}\n\n**The consumer provides:** {provides}\n\n**Use it for:** {use}\n\nMarkup: a `.sc` canvas with `data-format`, the parts inside `.sc-frame`. Every value comes from the Social tokens and `bundle.css`; see the Social system in the README for the gold budget and safe zones.\n")

# Lockup and SafeZones: foundations
lock = "".join(cells[i] for i in ("lockup-reels", "lockup-travel", "lockup-growth"))
w("components/Lockup/preview.html", doc('<!-- @dsCard group="Social foundations" height=430 subtitle="wordmark · hairline · descriptor" -->',
    f'<div class="stage" style="flex-direction:column">{lock}</div>', ".stage .sc{zoom:.5}.strip{height:240px}"))
w("components/Lockup/README.md", "# Lockup\n\nThe page lockup: the DGTL wordmark, a hairline in border-strong, then the page's descriptor.\n\n**The consumer provides:** the descriptor from the page registry (REELS, TRAVEL, GROWTH …).\n\n**Use it for:** single posts, carousel covers and last slides, stories, reel covers and end cards (2×). Inner carousel slides carry the handle instead.\n\n**Never:** recolour or redraw the wordmark, set the descriptor in gold, or give a page its own accent colour.\n")
guides = "".join(cells[i] for i in ("guide-feed", "guide-story", "guide-reel", "guide-cover"))
w("components/SafeZones/preview.html", doc('<!-- @dsCard group="Social foundations" height=470 subtitle="dashed: safe zone · dotted: 3:4 grid crop" -->',
    f'<div class="stage">{guides}</div>', ".stage .sc{zoom:.2;border:1px solid var(--border)}"))
w("components/SafeZones/README.md", "# SafeZones\n\nThe Instagram canvases where the app's UI or the profile grid covers part of the frame, and the area on each where text and faces are safe.\n\n**The consumer provides:** nothing; add `data-guides` to any `.sc` while designing to draw its safe zone.\n\n**Use it for:** checking a layout. Guides are never exported.\n\nfeed 1080 × 1350 with sc-margin all round · story 1080 × 1920 inside sc-story-top and sc-story-bottom · reel adds sc-reel-right for the action rail · cover keeps the headline between sc-cover-top and sc-cover-bottom. The square, LinkedIn and X canvases are in CrossPostCanvases.\n")
cross = "".join(cells[i] for i in ("guide-square", "guide-linkedin", "guide-linkedin-square", "guide-x"))
w("components/CrossPostCanvases/preview.html", doc('<!-- @dsCard group="Social foundations" height=240 subtitle="dashed: margin · square, LinkedIn, X" -->',
    f'<div class="stage">{cross}</div>', ".stage .sc{zoom:.15;border:1px solid var(--border)}"))
w("components/CrossPostCanvases/README.md", "# CrossPostCanvases\n\nThe square, LinkedIn and X canvases. No app UI sits over them, so the safe zone is a plain margin.\n\n**The consumer provides:** nothing; add `data-guides` to any `.sc` while designing to draw its margin.\n\n**Use it for:** cross-posting to LinkedIn and X, and square posts when a square is required.\n\nsquare 1080 × 1080 with sc-margin · linkedin 1200 × 627 with sc-linkedin-margin · linkedin-square 1200 × 1200 with sc-margin · x 1600 × 900 with sc-x-margin. The 1080 type scale is set for a phone; a scale for these wider canvases is not set yet.\n")

# Web and app primitives
WEB = {
 "Button": (130, '<div class="stage" style="align-items:center"><a class="btn btn-primary">Book a Call →</a><a class="btn btn-secondary">View Work</a><a class="btn btn-ghost">Learn more →</a><a class="btn btn-primary btn-sm">Save →</a><a class="btn btn-danger btn-sm">Delete</a></div>',
   "Buttons: primary (gold), secondary (outline), ghost, destructive, and the app-scale small size.",
   "a label; primary CTAs end in →.", "One primary button per view region; everything else is secondary or ghost. `.btn` plus `.btn-primary`, `.btn-secondary`, `.btn-ghost`, `.btn-danger`, `.btn-sm`, `.btn-icon`."),
 "Card": (240, '<div class="stage"><div class="card" style="width:300px"><p class="eyebrow">Content creation</p><p style="font-size:20px;font-weight:700;margin-top:8px">One shoot, four streams</p><p class="muted" style="margin-top:8px;font-size:14px">Photo, video, FPV drone and influencer content from one production block.</p></div><div class="card card-callout" style="width:300px"><p class="eyebrow">Callout</p><p style="font-size:20px;font-weight:700;margin-top:8px">Highlighted card</p><p class="muted" style="margin-top:8px;font-size:14px">The 3px gold left border marks one card that needs attention.</p></div></div>',
   "Cards and panels: surface-card fill, border, r-card radius and shadow-card.",
   "children; optional `.card-solid` (surface-1 fill in dense apps), `.card-hover`, `.card-callout`.", "Group related content. Use the callout variant for one highlighted card per view, never as a decoration on every card."),
 "Pill": (90, '<div class="stage" style="align-items:center"><span class="pill">New</span><span class="pill badge-success">Paid</span><span class="pill badge-warning">Pending</span><span class="pill badge-error">Failed</span><span class="pill badge-info">Draft</span></div>',
   "Pills and status badges: gold-tint tags, and the functional tint-and-text pairs for states.",
   "a short label; for a status, the class for its state.", "Gold pills are tags, never states. States always use success, warning, error or info, with a word, not colour alone."),
 "Input": (200, '<div class="stage" style="flex-direction:column;max-width:360px"><div style="width:100%"><label class="label" for="i1">Company</label><input class="input" id="i1" placeholder="Company name"></div><div style="width:100%"><label class="label" for="i2">Focused</label><input class="input" id="i2" value="dgtlgroup.io" style="border-color:var(--gold);box-shadow:0 0 0 3px var(--gold-ring)"></div></div>',
   "Text inputs, selects and textareas on surface-1, with the gold focus border and gold-ring halo.",
   "a label above every field (`.label`), the field (`.input`, `.select`, `.textarea`).", "The gold focus ring is universal: never leave a blue default ring. Errors: error border plus a 12px error line."),
 "Table": (230, '<div class="table-wrap" style="max-width:560px"><table class="table"><thead><tr><th>Campaign</th><th>Platform</th><th style="text-align:right">Posts</th><th>Status</th></tr></thead><tbody><tr><td>Spring launch</td><td>Instagram</td><td class="num">24</td><td><span class="pill badge-success">Live</span></td></tr><tr><td>Creator series</td><td>TikTok</td><td class="num">12</td><td><span class="pill badge-warning">Review</span></td></tr><tr><td>Destination set</td><td>Instagram</td><td class="num">9</td><td><span class="pill badge-info">Draft</span></td></tr></tbody></table></div><p class="cap">Sample rows</p>',
   "Data tables: surface-2 head with text-dim uppercase labels, row-line separators, row-hover, tabular numbers.",
   "rows and columns; `.num` on numeric cells.", "Wrap in `.table-wrap` for the rounded border. Numbers right-aligned in tabular figures."),
 "GlassBar": (110, f'<div style="position:relative;overflow:hidden;border-radius:16px;border:1px solid var(--border)"><img src="{SPARK}" alt="" style="position:absolute;right:120px;top:-50px;height:180px;transform:rotate(-12deg);opacity:.35"><div class="glass-bar" style="position:relative;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px 24px"><img src="{WORDMARK}" alt="DGTL" style="height:26px"><span class="muted" style="font-size:14px;display:flex;gap:20px">Services · Work · About</span><a class="btn btn-primary btn-sm">Book a Call →</a></div></div>',
   "The glassy navigation bar and app header: glass-bg with a backdrop blur and a border-subtle bottom hairline.",
   "the wordmark at 26px, links, one primary action.", "Sticky at the top of marketing pages and apps. One gold action in the bar at most."),
}
for comp, (h, body, summary, provides, use) in WEB.items():
    w(f"components/{comp}/preview.html", doc(f'<!-- @dsCard group="Web and app" height={h} -->', body))
    w(f"components/{comp}/README.md", f"# {comp}\n\n{summary}\n\n**The consumer provides:** {provides}\n\n**Use it for:** {use}\n")

# ---------------------------------------------------------------- cover
cover = f'''<!-- @dsCard height=300 -->
<!doctype html>
<html><head><meta charset="utf-8">{FONT_LINK}
<style>
body{{margin:0;background:var(--bg);width:960px;height:300px;position:relative;overflow:hidden;font-family:var(--font-sans)}}
svg{{position:absolute;left:0;top:0}}
.ground{{fill:var(--bg)}} .slab{{fill:var(--surface-2)}} .gold{{fill:var(--gold)}} .tan{{fill:var(--gold-tan)}} .ink{{fill:var(--text)}} .cut{{fill:var(--bg)}}
.name{{position:absolute;left:40px;bottom:40px;width:440px}}
.name h1{{margin:0;font-size:120px;line-height:.92;font-weight:800;letter-spacing:-.03em;color:var(--text)}}
.name p{{margin:12px 0 0;font-size:14px;color:var(--text-muted)}}
</style></head>
<body>
<svg width="960" height="300" viewBox="0 0 960 300" aria-hidden="true">
<!-- blocks: gold slab 144×316 (r-card 16, bleeds off top), surface-2 slab 232×236 (r-card), gold-tan 72×96 (r-card), text 72×72 (r-control 7)
     arrangement: one tall gold slab with satellites, right of x=480, bleeding off the top edge
     pattern: the spark's diagonal, as four bg bars cut through the gold slab at the watermark's -12°; chosen because the spark is DGTL's one literal motif
     steps and radii: sc-space-3 24 and sc-space-5 72 gaps, r-card 16, r-control 7 -->
<rect class="slab" x="696" y="40" width="232" height="236" rx="16"/>
<rect class="gold" x="528" y="-16" width="144" height="316" rx="16"/>
<defs><clipPath id="slab"><rect x="528" y="-16" width="144" height="316" rx="16"/></clipPath></defs>
<g clip-path="url(#slab)"><g transform="rotate(-12 600 150)"><rect class="cut" x="500" y="70" width="220" height="8"/><rect class="cut" x="500" y="118" width="220" height="8"/><rect class="cut" x="500" y="166" width="220" height="8"/><rect class="cut" x="500" y="214" width="220" height="8"/></g></g>
<rect class="tan" x="784" y="180" width="72" height="96" rx="16"/>
<rect class="ink" x="856" y="64" width="72" height="72" rx="7"/>
</svg>
<div class="name"><h1>DGTL</h1><p>Black, gold and Manrope, for every DGTL surface.</p></div>
</body></html>
'''
w("components/Cover/preview.html", cover)

# ---------------------------------------------------------------- asset group note and index
w("assets/Logos/README.md", "# Logos\n\n- `logo-white-gold.svg`: the DGTL wordmark, white letters and a gold (#F0CF50) spark. Use it on bg or photos with a scrim, never on a light chip, never recoloured.\n- `spark.svg`: the spark alone, single ink gold (#F0CF50). Use it as a brand mark or as the watermark at 4–6% opacity.\n")
index = {"v": 3, "layout": "files", "createdOnFiles": {"v": 1, "at": NOW}, "title": "DGTL", "namespace": "DGTL",
         "libraries": [], "sections": {}, "groups": ["Logos"],
         "assetGroups": {"Logos": {"name": "Logos", "tile": "l", "order": ["logo-white-gold.svg", "spark.svg"], "files": {
             "logo-white-gold.svg": {"name": "logo-white-gold.svg", "blob": WORDMARK.rsplit("/", 1)[1], "size": 2383, "type": "image/svg+xml"},
             "spark.svg": {"name": "spark.svg", "blob": SPARK.rsplit("/", 1)[1], "size": 1109, "type": "image/svg+xml"}}}},
         "blobs": {}, "docs": {"sections": []},
         "lastChange": {"by": "Claude", "at": NOW, "via": "Claude Code", "note": "First build from engine/dgtl-brand-kit, with the new social layer."}}
w("design-system.json", json.dumps(index, indent=2) + "\n")

files = sorted(str(p.relative_to(OUT.parent)) for p in OUT.rglob("*") if p.is_file())
print(len(files), "files in", OUT)
print("social tokens:", len(social), "colors:", len(colors))
