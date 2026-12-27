"""Brand rules: the token file is the platform's, the app's CSS uses only tokens, and the
renderer's gold comes from the same file."""

from __future__ import annotations

import os
import re
import unittest
from pathlib import Path

import common
from dgtlize import brand, paths


def _dgtl_checkout() -> Path:
    """Where dgtl's canonical tokens live. DGTL_REPO names a dgtl checkout; without it, the
    folder two levels up is tried, which is the monorepo when this runs in dgtl's mirror at
    apps/dgtlize. In a plain clone of stfphen/dgtlize neither exists and the drift test skips."""
    env = os.environ.get("DGTL_REPO", "").strip()
    return Path(env).expanduser() if env else common.APP.parent.parent


PLATFORM_TOKENS = _dgtl_checkout() / "platform" / "app" / "dgtl-tokens.css"


class Brand(unittest.TestCase):
    def test_tokens_are_the_platform_copy(self) -> None:
        if not PLATFORM_TOKENS.is_file():
            if os.environ.get("DGTL_REPO", "").strip():
                self.fail(f"DGTL_REPO is set but {PLATFORM_TOKENS} does not exist")
            self.skipTest("no dgtl checkout: set DGTL_REPO to compare ui/dgtl-tokens.css with dgtl's")
        self.assertEqual(paths.TOKENS_CSS.read_text(), PLATFORM_TOKENS.read_text(),
                         "ui/dgtl-tokens.css drifted from platform/app/dgtl-tokens.css: copy it again")

    def test_the_motion_kit_is_the_brand_kit(self) -> None:
        kit = _dgtl_checkout() / "engine" / "dgtl-brand-kit" / "assets"
        if not kit.is_dir():
            if os.environ.get("DGTL_REPO", "").strip():
                self.fail(f"DGTL_REPO is set but {kit} does not exist")
            self.skipTest("no dgtl checkout: set DGTL_REPO to compare the motion kit with dgtl's")
        for name in ("dgtl-tokens.css", "dgtl-social.css"):
            with self.subTest(css=name):
                self.assertEqual((paths.UI_DIR / "motion" / "kits" / "dgtl" / name).read_text(), (kit / name).read_text(),
                                 f"ui/motion/kits/dgtl/{name} drifted from the brand kit: copy it again")

    def test_app_css_has_no_hex_literals(self) -> None:
        for css in [*sorted(paths.UI_DIR.glob("*.css")), *sorted(paths.UI_DIR.glob("motion/*.css"))]:
            if css.name == "dgtl-tokens.css":
                continue
            text = re.sub(r"/\*.*?\*/", "", css.read_text(), flags=re.S)
            with self.subTest(css=css.name):
                self.assertIsNone(re.search(r"#[0-9a-fA-F]{3,8}\b", text),
                                  f"{css.name} must reference tokens from dgtl-tokens.css")

    def test_motion_code_has_no_colours_of_its_own(self) -> None:
        for js in sorted(paths.UI_DIR.glob("motion/*.js")):
            text = re.sub(r"/\*.*?\*/|//[^\n]*", "", js.read_text(), flags=re.S)
            with self.subTest(js=js.name):
                self.assertIsNone(re.search(r"[\"'`]#[0-9a-fA-F]{3,8}\b|0x[0-9a-fA-F]{6}\b", text), f"{js.name} must take its colours from the kit")

    def test_gold_is_the_brand_gold(self) -> None:
        self.assertEqual(brand.token("gold").upper(), "#F0CF50")
        self.assertEqual(brand.bgr("gold"), (0x50, 0xCF, 0xF0))

    def test_the_page_is_a_core_shell(self) -> None:
        html = (paths.UI_DIR / "index.html").read_text()
        self.assertRegex(html, r'<body class="core-shell"')
        self.assertIn('href="dgtl-tokens.css"', html)
        self.assertLess(html.index("dgtl-tokens.css"), html.index("app.css"), "tokens load first")

    def test_manrope_ships_with_the_app(self) -> None:
        for w in ("400Regular", "500Medium", "600SemiBold", "700Bold", "800ExtraBold"):
            self.assertTrue((paths.UI_DIR / "fonts" / f"Manrope_{w}.ttf").is_file(), w)
        self.assertTrue((paths.UI_DIR / "fonts" / "OFL.txt").is_file())


if __name__ == "__main__":
    unittest.main()
