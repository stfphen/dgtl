#!/usr/bin/env python3
"""A brand as a motion kit: the one folder the films, the motion graphics and a show draw from.

  python3 tools/brandkit.py list                                     the kits on this Mac
  python3 tools/brandkit.py sync                                     a kit for every Culture Engine desk, each as its desk is now
  python3 tools/brandkit.py from-desk <desk> [--id owners-lounge]    a kit from a Culture Engine desk's design system
  python3 tools/brandkit.py from-tokens <id> --name "Name" <token files>... [--logo logo.svg] [--scheme dark]
  python3 tools/brandkit.py check <id>                               hold a kit to what the drawing code needs

It works the way the Culture Engine's design systems do. A brand is data: colours and type by role, a logo, fonts and a
voice. Templates (a film's shot types, a motion scene, a podcast format) read roles and never name a brand, so the same
storyboard draws in any kit. `from-tokens` sends the files to the Culture Engine's own parser, so there is one reader of
CSS variables, Sass and token JSON, not two.

A kit is the folder DGTLize's loader reads (apps/dgtlize/ui/motion/kit.js): kit.json, two token stylesheets, logo.svg,
spark.svg, and here also fonts/ with fonts.css. DGTL's own kit is the one in the DGTLize mirror. Every other kit lives in
~/.dgtl-studio/kits/<id>/ (DGTL_KITS): this repo is public, and a client's logo and licensed fonts are not ours to publish.

The role names are DGTL's, because the drawing code was written for it: `--gold` is the accent, `--gold-tan` the quiet
accent. A kit for a brand with no gold still fills those roles, with its own colours.

`sync` is what keeps DGTLize's Brand picker the same list as the Culture Engine's desks; DGTLize runs it by itself. It
writes a kit only when the desk changed, never one a person has edited or made by hand, and it never takes one away.
"""
import argparse
import base64
import functools
import hashlib
import json
import os
import re
import shutil
import struct
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUILT_IN = ROOT / "apps" / "dgtlize" / "ui" / "motion" / "kits"
KITS = Path(os.environ.get("DGTL_KITS") or Path.home() / ".dgtl-studio" / "kits")
ASSETS = ROOT / "engine" / "dgtl-brand-kit" / "assets"
ID = re.compile(r"^[a-z0-9][a-z0-9-]{1,40}$")
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
COLOURS = ("--bg", "--surface-1", "--surface-2", "--text", "--text-muted", "--text-dim", "--text-ghost", "--gold", "--gold-tan",
           "--border", "--border-strong")
STATES = ("--success", "--warning", "--error", "--info")          # what something is, not whose it is: the same in every kit
SIZES = ("--sc-width", "--sc-tall-h", "--sc-feed-h", "--sc-square-h", "--sc-margin", "--sc-reel-top", "--sc-reel-right",
         "--sc-reel-bottom", "--sc-story-top", "--sc-story-bottom", "--sc-ease")
SAME = {"dgtl-group": "dgtl"}          # a desk whose kit is the one that ships with DGTLize
SPARK = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M50 4 L96 50 L50 96 L4 50 Z"/></svg>\n'


class KitError(Exception):
    pass


def find(kit_id) -> Path:
    """A kit's folder. DGTL's own cannot be shadowed by a folder of the same name."""
    if not ID.match(kit_id or ""):
        raise KitError(f"{kit_id!r} is not a kit id: lowercase words with hyphens")
    for home in (BUILT_IN, KITS):
        if (home / kit_id / "kit.json").is_file():
            return home / kit_id
    raise KitError(f"there is no kit called {kit_id!r}. Make it with: python3 tools/brandkit.py from-desk <desk> --id {kit_id}")


def every():
    return [p.parent for home in (BUILT_IN, KITS) if home.is_dir() for p in sorted(home.glob("*/kit.json"))]


def read(folder):
    try:
        return json.loads((Path(folder) / "kit.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


# ---------------------------------------------------------------- colour

def rgb(h):
    return [int(h[i:i + 2], 16) for i in (1, 3, 5)]


def mix(a, b, p):
    return "#" + "".join(f"{round(x + (y - x) * p):02X}" for x, y in zip(rgb(a), rgb(b)))


def light(h):
    c = [v / 255 for v in rgb(h)]
    r, g, b = [v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4 for v in c]
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a, b):
    hi, lo = sorted((light(a), light(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)


def root_tokens(css):
    block = re.search(r":root\s*\{([\s\S]*?)\}", re.sub(r"/\*[\s\S]*?\*/", "", css))
    return {m[1]: m[2].strip() for m in re.finditer(r"(--[\w-]+)\s*:\s*([^;]+);", block[1] if block else "")}


# ---------------------------------------------------------------- fonts

def font_facts(path):
    """A TrueType or OpenType file's family, weight, slant and whether the 3D lettering can read its outlines."""
    data = Path(path).read_bytes()
    if data[:4] not in (b"\x00\x01\x00\x00", b"true", b"OTTO"):
        return None
    tables = {}
    for i in range(struct.unpack(">H", data[4:6])[0]):
        tag, _, off, size = struct.unpack(">4sLLL", data[12 + i * 16:28 + i * 16])
        tables[tag.decode("latin-1")] = (off, size)
    if "name" not in tables or "OS/2" not in tables:
        return None
    off, _ = tables["name"]
    count, strings = struct.unpack(">HH", data[off + 2:off + 6])
    names = {}
    for i in range(count):
        plat, _, _, nid, size, at = struct.unpack(">6H", data[off + 6 + i * 12:off + 18 + i * 12])
        raw = data[off + strings + at:off + strings + at + size]
        if nid in (1, 2, 16, 17):
            names.setdefault((nid, plat), raw.decode("utf-16-be" if plat in (0, 3) else "latin-1", "replace"))
    pick = lambda nid: names.get((nid, 3)) or names.get((nid, 0)) or names.get((nid, 1))
    os2 = tables["OS/2"][0]
    return {"family": pick(16) or pick(1), "weight": struct.unpack(">H", data[os2 + 4:os2 + 6])[0],
            "italic": "italic" in (pick(17) or pick(2) or "").lower(), "outlines": "glyf" in tables, "file": Path(path)}


def font_roots():
    return [Path.home() / ".culture-engine" / "fonts", ROOT / "apps" / "culture-engine" / "assets" / "fonts", ROOT / "apps" / "dgtlize" / "ui" / "fonts",
            *sorted((ROOT / "brands").glob("*/fonts"))]


@functools.lru_cache(maxsize=None)
def every_font():
    return [facts for home in font_roots() if home.is_dir() for f in sorted(home.rglob("*"))
            if f.suffix.lower() in (".ttf", ".otf") and (facts := font_facts(f))]


def fonts_for(family):
    want, out = family.strip().lower(), {}
    for facts in every_font():
        if (facts["family"] or "").lower() == want and not facts["italic"]:
            out.setdefault(facts["weight"], facts)
    return [out[w] for w in sorted(out)]


def outlines(path, text):
    """Text as one SVG path from a TrueType file's own outlines: (path data, advance width, units per em). y points down."""
    d = Path(path).read_bytes()
    u16, i16, u32 = (lambda f, n: lambda at: struct.unpack(f, d[at:at + n])[0])(">H", 2), (lambda at: struct.unpack(">h", d[at:at + 2])[0]), (lambda at: struct.unpack(">L", d[at:at + 4])[0])
    tab = {d[12 + i * 16:16 + i * 16].decode("latin-1"): u32(20 + i * 16) for i in range(u16(4))}
    cmap = next((tab["cmap"] + u32(tab["cmap"] + 8 + i * 8) for i in range(u16(tab["cmap"] + 2)) if u16(tab["cmap"] + u32(tab["cmap"] + 8 + i * 8)) == 4), None)
    if cmap is None or "glyf" not in tab:
        raise KitError(f"{Path(path).name} has no outlines this can read")
    segs, wide, count = u16(cmap + 6) // 2, u16(tab["head"] + 50), u16(tab["hhea"] + 34)

    def glyph(ch):
        for i in range(segs):
            if u16(cmap + 14 + i * 2) >= ord(ch):
                start, delta, at = u16(cmap + 16 + segs * 2 + i * 2), u16(cmap + 16 + segs * 4 + i * 2), cmap + 16 + segs * 6 + i * 2
                if start > ord(ch):
                    return 0
                if not u16(at):
                    return (ord(ch) + delta) & 0xFFFF
                g = u16(at + u16(at) + (ord(ch) - start) * 2)
                return (g + delta) & 0xFFFF if g else 0
        return 0

    def shape(g):
        """A glyph's contours: lists of (x, y, on the curve)."""
        a, b = ((u32(tab["loca"] + (g + k) * 4) if wide else u16(tab["loca"] + (g + k) * 2) * 2) for k in (0, 1))
        if a == b:
            return []
        at = tab["glyf"] + a
        n, at = i16(at), at + 10
        if n < 0:                                                # made of other glyphs, as an accented letter is
            out, more = [], True
            while more:
                flags, part, at = u16(at), u16(at + 2), at + 4
                dx, dy = (i16(at), i16(at + 2)) if flags & 1 else struct.unpack(">bb", d[at:at + 2])
                at += 4 if flags & 1 else 2
                m = [1.0, 0.0, 0.0, 1.0]
                size = 1 if flags & 8 else 2 if flags & 0x40 else 4 if flags & 0x80 else 0
                v = [i16(at + k * 2) / 16384 for k in range(size)]
                at += size * 2
                m = [v[0], 0, 0, v[0]] if size == 1 else [v[0], 0, 0, v[1]] if size == 2 else v if size == 4 else m
                if not flags & 2:
                    raise KitError("a letter is joined by points, which this cannot read")
                out += [[(x * m[0] + y * m[2] + dx, x * m[1] + y * m[3] + dy, on) for x, y, on in c] for c in shape(part)]
                more = flags & 0x20
            return out
        ends = [u16(at + k * 2) for k in range(n)]
        at += n * 2 + 2 + u16(at + n * 2)
        flags = []
        while len(flags) <= ends[-1]:
            f, at = d[at], at + 1
            flags.append(f)
            if f & 8:
                flags += [f] * d[at]
                at += 1
        axes = []
        for short, same in ((2, 16), (4, 32)):
            v, line = 0, []
            for f in flags:
                if f & short:
                    v, at = v + (d[at] if f & same else -d[at]), at + 1
                elif not f & same:
                    v, at = v + i16(at), at + 2
                line.append(v)
            axes.append(line)
        pts = [(x, y, bool(f & 1)) for x, y, f in zip(*axes, flags)]
        return [pts[a:b + 1] for a, b in zip([0, *[e + 1 for e in ends]], ends)]

    out, pen = [], 0
    num = lambda v: f"{v:g}"                                      # noqa: E731
    for ch in text:
        g = glyph(ch)
        for c in shape(g):
            mid = lambda p, q: ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, True)     # noqa: E731
            full = [p for i, q in enumerate(c) for p in ([mid(c[i - 1], q)] if not q[2] and not c[i - 1][2] else []) + [q]]
            k = next(i for i, p in enumerate(full) if p[2])
            full = full[k:] + full[:k + 1]
            at = lambda p: f"{num(p[0] + pen)} {num(-p[1])}"      # noqa: E731
            out.append(f"M{at(full[0])}" + "".join("" if not p[2] else f"L{at(p)}" if full[i][2] else f"Q{at(full[i])} {at(p)}" for i, p in enumerate(full[1:])) + "Z")
        pen += u16(tab["hmtx"] + min(g, count - 1) * 4)
    return "".join(out), pen, u16(tab["head"] + 18)


# ---------------------------------------------------------------- building

def logo_svg(path):
    """The logo as an SVG with a viewBox, which is what the loader draws. A PNG is carried inside one, unchanged."""
    path = Path(path)
    if path.suffix.lower() == ".png":
        data = path.read_bytes()
        w, h = struct.unpack(">II", data[16:24])
        return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}"><image width="{w}" height="{h}" '
                f'href="data:image/png;base64,{base64.b64encode(data).decode()}"/></svg>\n')
    text = path.read_text(encoding="utf-8")
    if re.search(r"<script|<foreignObject|\son\w+\s*=", text, re.I):
        raise KitError(f"{path.name} holds a script: a logo is shapes only")
    if "viewBox=" not in text:
        size = [re.search(rf'<svg[^>]*\s{k}="([\d.]+)', text) for k in ("width", "height")]
        if not all(size):
            raise KitError(f"{path.name} has no viewBox and no size")
        text = text.replace("<svg ", f'<svg viewBox="0 0 {size[0][1]} {size[1][1]}" ', 1)
    # The loader gives the drawing its own size, and a second width on one tag is not XML.
    head = re.search(r"<svg\b[^>]*>", text)
    return text.replace(head[0], re.sub(r'\s(?:width|height)="[^"]*"', "", head[0]), 1)


def wordmark(text, face, colour):
    """The name set in the brand's own face, for a brand with no logo file. The Culture Engine's graphics sign it the same way."""
    d, wide, em = outlines(face, text)
    ys = [float(v) for v in re.findall(r"[-\d.]+ ([-\d.]+)", d)]
    if not ys:
        raise KitError(f"there is nothing to draw in {text!r}")
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 {min(ys):g} {wide} {max(ys) - min(ys):g}"><path fill="{colour}" d="{d}"/></svg>\n'


def seal(folder):
    """What a kit is, as one word: every file in it, but not where it came from or when."""
    h = hashlib.sha256()
    for f in sorted(p for p in Path(folder).rglob("*") if p.is_file() and not p.name.startswith(".")):
        data = f.read_bytes()
        if f.name == "kit.json":
            data = json.dumps({k: v for k, v in json.loads(data).items() if k != "source"}, sort_keys=True).encode()
        h.update(f"{f.relative_to(folder)}\0{hashlib.sha256(data).hexdigest()}\n".encode())
    return h.hexdigest()[:20]


def build(draft, kit_id, logo, source, force=False):
    """A kit folder from a design-system draft: the shape the Culture Engine's /api/design-systems/:id gives."""
    if not ID.match(kit_id):
        raise KitError(f"{kit_id!r} is not a kit id: lowercase words with hyphens")
    out = KITS / kit_id
    if out.exists() and not force:
        raise KitError(f"{out} is already there: add --force to write it again")
    room = KITS / f".new-{os.getpid()}"
    try:
        return place(draw(draft, kit_id, logo, source, room), out)
    finally:
        shutil.rmtree(room, ignore_errors=True)


def place(new, out):
    """A finished kit where the old one was. The old one is moved aside whole, so a film being drawn never finds half a kit."""
    old = new.parent / f"{out.name}.old"
    if out.exists():
        out.rename(old)
    try:
        new.rename(out)
    except OSError:
        if old.exists():
            old.rename(out)
        raise
    return out


def draw(draft, kit_id, logo, source, room):
    """The kit, in a folder of its own inside `room`."""
    if not ID.match(kit_id):
        raise KitError(f"{kit_id!r} is not a kit id: lowercase words with hyphens")
    if (BUILT_IN / kit_id).exists():
        raise KitError(f"{kit_id} is a kit that ships with DGTLize: change it there")
    c, t = draft.get("colors") or {}, draft.get("type") or {}
    for role in ("background", "text", "accent"):
        if not HEX.match(c.get(role) or ""):
            raise KitError(f"the brand has no {role} colour as a six-digit hex")
    bg, text, accent = c["background"], c["text"], c["accent"]
    pick = lambda *names: next((c[n] for n in names if HEX.match(c.get(n) or "")), None)
    raised = pick("surfaceRaised", "surface") or mix(bg, text, 0.06)
    line = pick("line") or mix(bg, text, 0.14)
    muted = pick("textMuted") or mix(text, bg, 0.35)
    tokens = {
        "--bg": bg, "--surface-1": raised, "--surface-2": mix(raised, text, 0.07),
        "--text": text, "--text-muted": muted, "--text-dim": pick("textDim") or mix(muted, bg, 0.3), "--text-ghost": pick("textGhost") or mix(text, bg, 0.68),
        "--gold": accent, "--gold-tan": pick("accent2", "kicker") or mix(accent, bg, 0.3),
        "--border": line, "--border-strong": mix(line, text, 0.2),
    }
    dgtl = root_tokens((ASSETS / "dgtl-tokens.css").read_text(encoding="utf-8"))
    tokens.update({k: dgtl[k] for k in STATES})
    family = lambda role, d: ((t.get(role) or {}).get("family") or d).split(",")[0].strip()
    display = family("display", "Manrope")
    body = family("body", display)
    faces = {f: fonts_for(f) for f in dict.fromkeys((display, body))}
    if gone := [f for f, files in faces.items() if not files]:
        raise KitError(f"no font file for {', '.join(gone)}. Put its TTF in ~/.culture-engine/fonts/<brand>/ (the Culture Engine reads the same folder)")

    base = json.loads((BUILT_IN / "dgtl" / "kit.json").read_text(encoding="utf-8"))
    name = draft.get("name") or kit_id
    handle = draft.get("handle") or ""
    link = handle if "." in handle and not handle.startswith("@") else ""
    solid = [f for f in faces[display] if f["outlines"]]
    kit = {
        "id": kit_id, "name": name,
        "tokens": ["tokens.css", "social.css"],
        "logo": "logo.svg", "spark": "spark.svg",
        "font": display, "bodyFont": body,
        "fonts": [{"family": f["family"], "weight": f["weight"], "file": f"fonts/{f['file'].name}"} for files in faces.values() for f in files],
        # The 3D lettering reads TrueType outlines only. A brand without one keeps the stage's own face for solid figures.
        "glyphs": f"fonts/{solid[-1]['file'].name}" if solid else "",
        "pages": {"main": {"descriptor": name.upper(), "handle": handle, "link": link}},
        "defaultPage": "main",
        # How big, how fast and how loud are the format's, so every kit starts from the same scale and timing.
        **{k: base[k] for k in ("type", "motion", "materials", "daylight", "sound")},
        "brand": {k: draft[k] for k in ("voice", "audience", "lane", "scheme") if draft.get(k)},
        "source": {**source, "made": date.today().isoformat()},
    }
    if logo and Path(logo).is_file():
        mark = logo_svg(logo)
    elif solid and draft.get("logoText"):
        mark = wordmark(draft["logoText"], solid[-1]["file"], text)
        kit["logoFrom"] = "the name, set in the brand's own face: the brand gave no logo file"
    else:
        raise KitError("the brand has no logo file: pass --logo with an SVG or PNG")

    # A long logo of a brand's whole name needs no name set beside it. A short one may only be its initials, so it keeps the name.
    box = [float(v) for v in re.search(r'viewBox="([^"]+)"', mark)[1].replace(",", " ").split()]
    plain = lambda v: re.sub(r"\W", "", v or "").lower()         # noqa: E731
    if box[2] >= 4 * box[3] and plain(draft.get("logoText")) == plain(name):
        kit["logoSays"] = True

    tmp = room / kit_id
    shutil.rmtree(tmp, ignore_errors=True)
    (tmp / "fonts").mkdir(parents=True)
    (tmp / "kit.json").write_text(json.dumps(kit, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    (tmp / "tokens.css").write_text(f"/* {name}: colours by role, written by tools/brandkit.py. Make it again instead of editing it. */\n:root {{\n"
                                    + "".join(f"  {k}: {v};\n" for k, v in tokens.items()) + f'  --font: "{display}", sans-serif;\n}}\n', encoding="utf-8")
    shutil.copy2(ASSETS / "dgtl-social.css", tmp / "social.css")
    (tmp / "logo.svg").write_text(mark, encoding="utf-8")
    (tmp / "spark.svg").write_text(SPARK, encoding="utf-8")
    css = []
    for files in faces.values():
        for f in files:
            shutil.copy2(f["file"], tmp / "fonts" / f["file"].name)
            # The heaviest file a family has answers for every heavier weight, or a one-weight face is smeared into a fake bold.
            weight = f"{f['weight']} 900" if f is files[-1] and f["weight"] < 900 else f["weight"]
            css.append(f'@font-face {{ font-family: "{f["family"]}"; font-weight: {weight}; src: url("fonts/{f["file"].name}"); }}')
    (tmp / "fonts.css").write_text("\n".join(css) + "\n", encoding="utf-8")
    kit["source"]["seal"] = seal(tmp)
    (tmp / "kit.json").write_text(json.dumps(kit, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return tmp


def sync(culture):
    """A kit for every desk the Culture Engine has: [(desk's name, kit id, what happened)]. One bad desk never stops the rest."""
    made, out = {}, []
    # A desk may have a second kit that a person made or edited, so the one still as this tool left it comes first.
    kits = [(folder, read(folder).get("source") or {}) for folder in every() if folder.parent == KITS]
    for folder, source in sorted(kits, key=lambda k: k[1].get("seal") != seal(k[0])):
        made.setdefault(source.get("desk"), folder)
    room = KITS / f".new-{os.getpid()}"
    try:
        for row in culture.call("/api/desks")["desks"]:
            desk, name = row["id"], row.get("name") or row["id"]
            if desk in SAME:
                out.append((name, SAME[desk], "ships with DGTLize"))
                continue
            at = made.get(desk) or KITS / desk.removeprefix("ds-")
            try:
                draft = culture.brand(desk)
                if at.exists():
                    source = read(at).get("source") or {}
                    if source.get("desk") != desk or source.get("seal") != seal(at):
                        out.append((name, at.name, "left alone: it was made or changed by hand"))
                        continue
                new = draw(draft, at.name, culture.logo_file(draft.get("logoPath")), {"engine": "culture-engine", "desk": desk}, room)
                if errors := check(new)[0]:
                    raise KitError("; ".join(errors))
                if at.exists() and seal(new) == seal(at):
                    out.append((name, at.name, "as it was"))
                    continue
                what = "changed" if at.exists() else "new"
                place(new, at)
                out.append((name, at.name, what))
            except (KitError, OSError, ValueError, KeyError, IndexError, struct.error, culture.Closed) as err:
                out.append((name, at.name, f"NOT MADE: {err}"))
    finally:
        shutil.rmtree(room, ignore_errors=True)
    return out


# ---------------------------------------------------------------- checking

def check(folder):
    """(errors, warnings). An error is something the drawing code would stop on or draw wrongly."""
    folder, errors, warnings = Path(folder), [], []
    try:
        kit = json.loads((folder / "kit.json").read_text(encoding="utf-8"))
    except (OSError, ValueError) as err:
        return [f"kit.json cannot be read: {err}"], []
    if kit.get("id") != folder.name:
        errors.append(f"kit.json says id {kit.get('id')!r} and the folder is {folder.name!r}")
    for key in ("tokens", "logo", "spark", "font", "type", "materials", "motion", "pages", "defaultPage"):
        if not kit.get(key):
            errors.append(f"kit.json has no {key}")
    tokens = {}
    for f in kit.get("tokens") or []:
        if not (folder / f).is_file():
            errors.append(f"the token file {f} is missing")
        else:
            tokens.update(root_tokens((folder / f).read_text(encoding="utf-8")))
    for name in COLOURS:
        if name not in tokens:
            errors.append(f"no token {name}")
        elif name != "--border-strong" and not HEX.match(tokens[name]):
            errors.append(f"{name} is {tokens[name]}: the drawing code fades six-digit hex colours only")
    errors += [f"no token {n}" for n in SIZES if n not in tokens]
    errors += [f"type.{k} names {v['token']}, which is not a token" for k, v in (kit.get("type") or {}).items() if v.get("token") and v["token"] not in tokens]
    errors += [f"materials.{k} names {v.get('color')}, which is not a token" for k, v in (kit.get("materials") or {}).items() if v.get("color") not in tokens]
    if "--sc-ease" in tokens and "cubic-bezier(" not in tokens["--sc-ease"]:
        errors.append("--sc-ease is not a cubic-bezier()")
    for key in ("logo", "spark"):
        f = folder / (kit.get(key) or "-")
        if not f.is_file():
            errors.append(f"the {key} file is missing")
        elif "viewBox=" not in (svg := f.read_text(encoding="utf-8", errors="replace")):
            errors.append(f"{f.name} has no viewBox")
        elif key == "spark" and ' d="' not in svg:
            errors.append("spark.svg has no path: the 3D mark is built from its first one")
    if kit.get("defaultPage") not in (kit.get("pages") or {}):
        errors.append("defaultPage is not one of pages")
    for f in kit.get("fonts") or []:
        facts = font_facts(folder / f["file"]) if (folder / f["file"]).is_file() else None
        if not facts:
            errors.append(f"the font {f['file']} is missing or is not TrueType or OpenType")
    if kit.get("glyphs"):
        facts = font_facts(folder / kit["glyphs"]) if (folder / kit["glyphs"]).is_file() else None
        if not facts or not facts["outlines"]:
            errors.append(f"glyphs {kit['glyphs']} has no TrueType outlines for the 3D lettering")
    elif "fonts" in kit:
        warnings.append("no TrueType outlines for this face: solid 3D figures are drawn in the stage's own face")
    if "fonts" in kit:
        have = {f["weight"] for f in kit["fonts"] if f["family"] == kit["font"]}
        if have and max(have) < 700:
            warnings.append(f"{kit['font']} has no bold: headings are drawn at {max(have)}")
    if not errors:
        bg = tokens["--bg"]
        if contrast(tokens["--text"], bg) < 4.5:
            errors.append(f"text on background is {contrast(tokens['--text'], bg):.1f} to 1: under 4.5")
        if contrast(tokens["--gold"], bg) < 3:
            warnings.append(f"the accent on the background is {contrast(tokens['--gold'], bg):.1f} to 1: an accent word may be hard to read")
        if contrast(tokens["--text-muted"], bg) < 4.5:
            warnings.append(f"muted text on the background is {contrast(tokens['--text-muted'], bg):.1f} to 1")
        if light(bg) > light(tokens["--text"]):
            warnings.append("a light background: the film's room, floor and reflections were lit for a dark one, so look at a sheet before a render")
        if contrast(tokens["--gold"], tokens["--text"]) < 1.3:
            warnings.append("the accent is nearly the text colour: 'one accent a shot' will not show, so use weight and size for emphasis")
    return errors, warnings


# ---------------------------------------------------------------- commands

def report(folder):
    errors, warnings = check(folder)
    for w in warnings:
        print(f"  note: {w}")
    for e in errors:
        print(f"  ERROR: {e}")
    print(f"{folder}: {'not usable' if errors else 'ready'}")
    return not errors


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True, metavar="command")
    sub.add_parser("list")
    sub.add_parser("sync")
    sub.add_parser("check").add_argument("id")
    p = sub.add_parser("from-desk"); p.add_argument("desk"); p.add_argument("--id"); p.add_argument("--logo"); p.add_argument("--force", action="store_true")
    p = sub.add_parser("from-tokens"); p.add_argument("id"); p.add_argument("files", nargs="+"); p.add_argument("--name", required=True)
    p.add_argument("--logo", required=True); p.add_argument("--handle", default=""); p.add_argument("--scheme", default="dark", choices=("dark", "light")); p.add_argument("--force", action="store_true")
    a = ap.parse_args()
    sys.path.insert(0, str(ROOT / "tools"))
    import culture
    try:
        if a.cmd == "list":
            for folder in every():
                kit = json.loads((folder / "kit.json").read_text(encoding="utf-8"))
                errors, _ = check(folder)
                print(f"{kit['id']:<20} {kit['name']:<24} {kit['font']:<16} {'ready' if not errors else f'{len(errors)} faults'}  {folder}")
        elif a.cmd == "sync":
            rows = sync(culture)
            for name, kit_id, what in rows:
                print(f"{name:<20} {kit_id:<20} {what}")
            sys.exit(1 if any(what.startswith("NOT MADE") for _, _, what in rows) else 0)
        elif a.cmd == "check":
            sys.exit(0 if report(find(a.id)) else 1)
        elif a.cmd == "from-desk":
            draft = culture.brand(a.desk)
            kit_id = a.id or draft["id"].removeprefix("ds-")
            out = build(draft, kit_id, a.logo or culture.logo_file(draft.get("logoPath")), {"engine": "culture-engine", "desk": draft["id"]}, a.force)
            sys.exit(0 if report(out) else 1)
        elif a.cmd == "from-tokens":
            files = [{"name": Path(f).name, "text": Path(f).read_text(encoding="utf-8")} for f in a.files]
            draft = culture.call("/api/design-systems/parse", {"files": files, "scheme": a.scheme})["draft"]
            draft.update(name=a.name, handle=a.handle)
            out = build(draft, a.id, a.logo, {"engine": "tokens", "files": [f["name"] for f in files]}, a.force)
            sys.exit(0 if report(out) else 1)
    except (KitError, culture.Closed) as err:
        sys.exit(f"brandkit: {err}")


if __name__ == "__main__":
    main()
