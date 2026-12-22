#!/usr/bin/env python3
"""Outlined SVG logos for Owners Lounge (The Hallmark). Needs fontTools (pip install fonttools).

Usage: python3 brands/owners-lounge/tools/logos.py
"""
import os, sys
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "fonts", "Marcellus-Regular.ttf")
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, "logos", "svg")
os.makedirs(OUT, exist_ok=True)
f = TTFont(FONT)
gs, cmap, upm = f.getGlyphSet(), f.getBestCmap(), f["head"].unitsPerEm
hmtx = f["hmtx"]
CAP = (getattr(f["OS/2"], "sCapHeight", 0) or int(upm * 0.7)) / upm
COLORS = {"ink": "#101214", "paper": "#EFECE6", "platinum": "#B9BCC0"}


def text(s, size, ls, x0, base):
    """Outlined text: returns (path d, width). ls is extra tracking in user units."""
    k, x, d = size / upm, x0, []
    for i, ch in enumerate(s):
        g = cmap[ord(ch)]
        pen = SVGPathPen(gs)
        gs[g].draw(TransformPen(pen, (k, 0, 0, -k, x, base)))
        d.append(pen.getCommands())
        x += hmtx[g][0] * k + (ls if i < len(s) - 1 else 0)
    return " ".join(p for p in d if p), x - x0


def wordmark(size, x0, top):
    return text("OWNERS LOUNGE", size, size * 0.26, x0, top + CAP * size)


def seal(cx, cy, r, color, uid):
    """Rosette with the OL disc knocked out. r is the outer radius (54 of a 120 box)."""
    k = r / 54.0
    sw = 0.5 * k
    o = '<mask id="m%s"><rect x="%s" y="%s" width="%s" height="%s" fill="#fff"/><circle cx="%s" cy="%s" r="%s" fill="#000"/></mask>' % (uid, cx - 60 * k, cy - 60 * k, 120 * k, 120 * k, cx, cy, 20 * k)
    o += '<g mask="url(#m%s)" fill="none" stroke="%s" stroke-width="%.3f">' % (uid, color, sw)
    for i in range(24):
        o += '<ellipse cx="%s" cy="%s" rx="%s" ry="%s" transform="rotate(%s %s %s)"/>' % (cx, cy, 54 * k, 21 * k, i * 7.5, cx, cy)
    o += '</g><circle cx="%s" cy="%s" r="%s" fill="none" stroke="%s" stroke-width="%.3f"/>' % (cx, cy, 20 * k, color, sw)
    size = 20 * k
    _, w = text("OL", size, 1 * k, 0, 0)
    d, _ = text("OL", size, 1 * k, cx - w / 2, cy + CAP * size / 2)
    return o + '<path d="%s" fill="%s"/>' % (d, color)


def save(name, w, h, inner):
    with open(os.path.join(OUT, name), "w") as fh:
        fh.write('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %.2f %.2f" width="%.2f" height="%.2f" role="img" aria-label="Owners Lounge">%s</svg>\n' % (w, h, w, h, inner))


for cname, c in COLORS.items():
    d, w = wordmark(100, 0, 0)
    save("wordmark-%s.svg" % cname, w, CAP * 100, '<path d="%s" fill="%s"/>' % (d, c))
    save("seal-%s.svg" % cname, 120, 120, seal(60, 60, 54, c, "s"))
    d, w = wordmark(24, 148, 60 - CAP * 12)
    save("lockup-horizontal-%s.svg" % cname, 148 + w, 120, seal(60, 60, 54, c, "h") + '<path d="%s" fill="%s"/>' % (d, c))
    _, w = wordmark(18, 0, 0)
    W = max(w, 120)
    d, _ = wordmark(18, (W - w) / 2, 144)
    save("lockup-stacked-%s.svg" % cname, W, 144 + CAP * 18, seal(W / 2, 60, 54, c, "v") + '<path d="%s" fill="%s"/>' % (d, c))
print(sorted(os.listdir(OUT)))
