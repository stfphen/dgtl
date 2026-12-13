"""Brand rules: the token file is the platform's, the app's CSS uses only tokens, and the
renderer's gold comes from the same file."""

from __future__ import annotations

import re
import unittest
from pathlib import Path

import common
from dgtlize import brand, paths

PLATFORM_TOKENS = common.APP.parent.parent / "platform" / "app" / "dgtl-tokens.css"


class Brand(unittest.TestCase):
    def test_tokens_are_the_platform_copy(self) -> None:
        if not PLATFORM_TOKENS.is_file():
            self.skipTest("not inside the dgtl monorepo")
        self.assertEqual(paths.TOKENS_CSS.read_text(), PLATFORM_TOKENS.read_text(),
                         "ui/dgtl-tokens.css drifted from platform/app/dgtl-tokens.css: copy it again")

    def test_app_css_has_no_hex_literals(self) -> None:
        for css in sorted(paths.UI_DIR.glob("*.css")):
            if css.name == "dgtl-tokens.css":
                continue
            text = re.sub(r"/\*.*?\*/", "", css.read_text(), flags=re.S)
            with self.subTest(css=css.name):
                self.assertIsNone(re.search(r"#[0-9a-fA-F]{3,8}\b", text),
                                  f"{css.name} must reference tokens from dgtl-tokens.css")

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
