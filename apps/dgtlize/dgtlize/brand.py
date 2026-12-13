"""Brand colours for the renderer, read from the app's copy of the DGTL token layer.

The overlay's gold is the brand gold. It comes from ui/dgtl-tokens.css (a pinned copy of
platform/app/dgtl-tokens.css) so the renderer never carries a second palette.
"""

from __future__ import annotations

import re
from functools import lru_cache

from . import paths


@lru_cache(maxsize=None)
def token(name: str) -> str:
    css = paths.TOKENS_CSS.read_text(encoding="utf-8")
    m = re.search(rf"--{re.escape(name)}\s*:\s*(#[0-9a-fA-F]{{6}})\b", css)
    if not m:
        raise KeyError(f"--{name} is not a hex token in {paths.TOKENS_CSS.name}")
    return m.group(1)


def bgr(name: str) -> tuple[int, int, int]:
    h = token(name).lstrip("#")
    r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
    return b, g, r
