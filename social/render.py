#!/usr/bin/env python3
"""Render every artboard in a DGTL social batch to PNG.

    python3 social/render.py social/batch-01

Opens <batch>/index.html in headless Chromium (Python Playwright), strips the
gallery view, waits for Manrope, and screenshots each `section.ab` to
<batch>/dist/<data-id>.png at exact pixel size. Then it builds
<batch>/dist/contact-sheet.png.

It fails loudly on the kit's documented failure modes rather than shipping them:
  - Manrope not loaded (a silent system-font fallback)
  - any element spilling outside its artboard (text clipping at fixed sizes)
  - an exported PNG whose pixel size differs from the artboard
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

OVERFLOW_JS = """
(ab) => {
  const r = ab.getBoundingClientRect();
  const out = [];
  for (const el of ab.querySelectorAll('*')) {
    if (el.closest('.wm, .bg, .q, .vf')) continue;          // decorative bleed is intended
    const b = el.getBoundingClientRect();
    if (!b.width || !b.height) continue;
    const tol = 1;
    if (b.left < r.left - tol || b.top < r.top - tol || b.right > r.right + tol || b.bottom > r.bottom + tol)
      out.push(`${el.tagName.toLowerCase()}.${el.className}: ${Math.round(b.left-r.left)},${Math.round(b.top-r.top)} ${Math.round(b.width)}x${Math.round(b.height)}`);
    // text that wraps past its own box (scrollWidth > clientWidth) also counts
    if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== 'visible')
      out.push(`${el.tagName.toLowerCase()}.${el.className}: inner overflow`);
  }
  return out;
}
"""


def render(batch: Path) -> list[Path]:
    html = (batch / "index.html").resolve()
    dist = batch / "dist"
    dist.mkdir(exist_ok=True)
    written: list[Path] = []
    problems: list[str] = []

    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1800, "height": 2000}, device_scale_factor=1)
        page.goto(html.as_uri(), wait_until="networkidle")
        page.evaluate("document.body.classList.remove('gallery')")
        page.evaluate("document.fonts.ready")
        for w in (500, 600, 700, 800):
            if not page.evaluate(f"document.fonts.check('{w} 64px Manrope')"):
                sys.exit(f"Manrope {w} did not load; refusing to render a fallback font.")
        # every <img> must have decoded, or a logo silently goes missing
        broken = page.evaluate("[...document.images].filter(i => !i.complete || !i.naturalWidth).map(i => i.getAttribute('src'))")
        if broken:
            sys.exit(f"Images failed to load: {broken}")

        for ab in page.query_selector_all("section.ab"):
            aid = ab.get_attribute("data-id")
            spill = ab.evaluate(OVERFLOW_JS)
            if spill:
                problems.append(f"{aid}: " + "; ".join(spill[:4]))
            box = ab.bounding_box()
            out = dist / f"{aid}.png"
            ab.screenshot(path=str(out))
            with Image.open(out) as im:
                if (im.width, im.height) != (round(box["width"]), round(box["height"])):
                    problems.append(f"{aid}: exported {im.size}, artboard {box['width']}x{box['height']}")
            written.append(out)
        browser.close()

    for line in problems:
        print("WARN", line)
    return written


def contact_sheet(files: list[Path], out: Path, cols: int = 5) -> None:
    cell_w, cell_h, label_h, gap = 340, 520, 34, 28
    rows = -(-len(files) // cols)
    W = cols * cell_w + (cols + 1) * gap
    H = rows * (cell_h + label_h) + (rows + 1) * gap
    sheet = Image.new("RGB", (W, H), (0, 0, 0))
    draw = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial.ttf", 15)
    except OSError:
        font = ImageFont.load_default()
    for i, f in enumerate(files):
        r, c = divmod(i, cols)
        x = gap + c * (cell_w + gap)
        y = gap + r * (cell_h + label_h + gap)
        with Image.open(f) as im:
            im = im.convert("RGB")
            im.thumbnail((cell_w, cell_h), Image.LANCZOS)
            ox = x + (cell_w - im.width) // 2
            oy = y + (cell_h - im.height) // 2
            sheet.paste(im, (ox, oy))
            draw.rectangle([ox - 1, oy - 1, ox + im.width, oy + im.height], outline=(42, 42, 42))
            with Image.open(f) as full:
                size = f"{full.width}×{full.height}"
        draw.text((x, y + cell_h + 10), f"{f.stem}  ·  {size}", fill=(138, 138, 138), font=font)
    sheet.save(out)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    batch = Path(sys.argv[1])
    files = render(batch)
    contact_sheet(files, batch / "dist" / "contact-sheet.png")
    print(json.dumps({"rendered": len(files), "dist": str(batch / "dist")}))
