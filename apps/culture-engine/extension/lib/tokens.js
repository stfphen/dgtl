// Culture Engine Capture — the brand tokens, read from the extension's copy of
// the app's ui/dgtl-tokens.css (styles/dgtl-tokens.css, pinned by
// tests/capture-extension.test.js). The picker overlay and the toolbar badge
// draw on other people's pages and on Chrome's toolbar, where the stylesheet
// cannot reach, so they take resolved values from here instead of naming a
// colour of their own.

/** Custom properties of the dark Core blocks, with var() references resolved. */
export function resolveTokens(css) {
  const raw = {};
  for (const [, selector, body] of String(css).replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    // The Core surface's own blocks; the light admin theme is not ours.
    if (!/\.core-shell(?![\w-])/.test(selector) || /data-theme="light"/.test(selector)) continue;
    for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) raw[name] = value.trim();
  }
  const resolve = (value, depth = 0) =>
    depth > 8
      ? value
      : value
          .replace(/var\((--[\w-]+)\)\s*,?\s*/g, (_, name) => (raw[name] ? `${resolve(raw[name], depth + 1)}${/,\s*$/.test(_) ? ", " : ""}` : ""))
          .trim();
  return Object.fromEntries(Object.entries(raw).map(([name, value]) => [name, resolve(value)]));
}

const PICKER = ["--gold", "--gold-tint", "--gold-ring", "--bg", "--border", "--text-primary", "--text-secondary", "--text-dim", "--shadow-card", "--font-sans"];

export function pickerPalette(tokens) {
  return Object.fromEntries(PICKER.filter((name) => tokens[name]).map((name) => [name, tokens[name]]));
}
