#!/usr/bin/env python3
"""Build the Artist Sites offer pages from src/*.tpl + offer.config.json.

    python3 build.py

Writes index.html (sales page) and start.html (onboarding brief) next to this file.
Both outputs are fully self-contained (inline CSS/JS, logos as data URLs), so they can be
uploaded to deploy.dgtl.ltd as-is. Prices, Stripe links and the intake endpoint live in
offer.config.json — never edit them in the built HTML.
"""
import json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "src")


def read(name):
    with open(os.path.join(SRC, name), encoding="utf-8") as fh:
        return fh.read()


def main():
    with open(os.path.join(HERE, "offer.config.json"), encoding="utf-8") as fh:
        cfg = json.load(fh)
    assets = json.loads(read("assets.json"))

    for key in ("site", "siteFunnel"):
        link = cfg["stripe"].get(key, "")
        if link and not link.startswith("https://"):
            sys.exit(f"stripe.{key} must be an https:// Payment Link (got {link!r})")

    rounds = int(cfg["terms"]["revisionRounds"])
    words = {1: "One", 2: "Two", 3: "Three", 4: "Four"}
    rev = words.get(rounds, str(rounds))

    public = {k: v for k, v in cfg.items() if not k.startswith("_")}
    tokens = {
        "BASE_CSS": read("base.css.tpl"),
        "LOGO": assets["logo"],
        "SPARK": assets["spark"],
        "MARQUEE": assets["marquee"],
        "SWAE": assets["swae"],
        "ARTVILLAS": assets["artvillas"],
        "P_SITE": cfg["price"]["site"],
        "P_FSETUP": cfg["price"]["funnelSetup"],
        "P_FMONTH": cfg["price"]["funnelMonthly"],
        "P_HOST": cfg["price"]["hostingMonthly"],
        "BUILD_DAYS": cfg["terms"]["buildDays"],
        "REV_WORD": rev,
        "REV_WORD_L": rev.lower(),
        "BOOK": cfg["bookCall"],
        "CONFIG_JSON": json.dumps(public).replace("</", "<\\/"),
    }
    partials = {"NAV": read("nav.tpl"), "FOOTER": read("footer.tpl")}

    def fill(text):
        return re.sub(r"\{\{([A-Z_]+)\}\}", lambda m: tokens.get(m.group(1), m.group(0)), text)

    for page in ("index", "start"):
        html = read(page + ".tpl")
        for k, v in partials.items():
            html = html.replace("{{" + k + "}}", v)
        html = fill(html)
        left = set(re.findall(r"\{\{[A-Z_]+\}\}", html))
        if left:
            sys.exit(f"{page}: unresolved tokens {sorted(left)}")
        with open(os.path.join(HERE, page + ".html"), "w", encoding="utf-8") as fh:
            fh.write(html)
        print(f"built {page}.html  {len(html) // 1024} KB")

    live = [k for k in ("site", "siteFunnel") if cfg["stripe"].get(k)]
    print("stripe links live:", ", ".join(live) if live else "none (buttons route to the brief first)")
    print("intake endpoint:", cfg["intakeEndpoint"] or f"none (falls back to email -> {cfg['intakeEmail']})")


if __name__ == "__main__":
    main()
