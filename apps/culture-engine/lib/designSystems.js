// Culture Engine — importing a design system as a desk.
//
// A design system arrives as token files (CSS custom properties, Sass/Less
// variables, or JSON: W3C design tokens with $value/$type, Style Dictionary
// with value, or a plain name -> value object) plus, optionally, a logo. The
// import screen works in three steps:
//
//   1. parseTokens   every colour, font stack and weight the files define
//   2. suggestDraft  a first guess at each role the graphics need (ground,
//                    text, muted text, hairline, accent), from token names
//                    first and contrast second, for a person to correct
//   3. buildDeskProfile -> a profile like the ones in profiles/, stored in
//                    the database and merged with them (server.mjs)
//
// Nothing here knows any brand: the guesses come from names and contrast only.
// deskWarnings says, in words, what the graphics will do differently from what
// the system asked for (a font that is not loaded, an accent too pale to be
// text), because resvg and the type roles fall back silently.

import crypto from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { fontFamilies, hasFamily, hasItalic, resolveFamily } from "./fonts.js";
import { dataDir } from "./paths.js";
import { PACK_KEYS } from "./sourcePacks.js";
import {
  CultureConfigError,
  DEFAULT_CULTURE_SETTINGS,
  KEY,
  TEMPLATE_PACKS,
  cleanDimension,
  cleanFranchise,
  cleanGate,
  cleanThresholds,
  cultureSettingsForTenant,
  validateDimensions,
  PHOTO_SOURCES
} from "./settings.js";
import { contrastRatio, ensureContrast, hexToRgb, isHex, mix, relativeLuminance } from "./vendor/brandKit.js";

export const DESK_ID_PREFIX = "ds-";
export const MAX_TOKEN_TEXT = 400_000;
export const MAX_LOGO_BYTES = 600_000;

const GENERIC_FAMILIES = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-sans-serif", "ui-serif", "ui-monospace", "ui-rounded", "-apple-system", "blinkmacsystemfont", "emoji", "math", "fangsong", "inherit", "initial"]);

// ---------------------------------------------------------------------------
// Colours
// ---------------------------------------------------------------------------

const hex2 = (n) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0");
const toHex = ({ r, g, b }) => `#${hex2(r)}${hex2(g)}${hex2(b)}`.toUpperCase();

function hslToRgb(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return { r: f(0) * 255, g: f(8) * 255, b: f(4) * 255 };
}

/** A CSS colour as { hex, alpha }, or null. Hex, rgb()/rgba(), hsl()/hsla(), white, black. */
export function parseColor(value) {
  const v = String(value || "").trim().toLowerCase();
  if (v === "white") return { hex: "#FFFFFF", alpha: 1 };
  if (v === "black") return { hex: "#000000", alpha: 1 };
  let m = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(v);
  if (m) {
    let h = m[1];
    if (h.length <= 4) h = [...h].map((c) => c + c).join("");
    const alpha = h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1;
    return { hex: `#${h.slice(0, 6)}`.toUpperCase(), alpha };
  }
  const num = (part, scale = 1) => (part.endsWith("%") ? (parseFloat(part) / 100) * scale : parseFloat(part));
  m = /^rgba?\(([^)]+)\)$/.exec(v);
  if (m) {
    const parts = m[1].split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const [r, g, b] = parts.slice(0, 3).map((p) => num(p, 255));
    const alpha = parts[3] === undefined ? 1 : num(parts[3], 1);
    if (![r, g, b, alpha].every(Number.isFinite)) return null;
    return { hex: toHex({ r, g, b }), alpha: Math.min(1, Math.max(0, alpha)) };
  }
  m = /^hsla?\(([^)]+)\)$/.exec(v);
  if (m) {
    const parts = m[1].split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const h = parseFloat(parts[0]);
    const s = num(parts[1].endsWith("%") ? parts[1] : `${parts[1]}%`, 1);
    const l = num(parts[2].endsWith("%") ? parts[2] : `${parts[2]}%`, 1);
    const alpha = parts[3] === undefined ? 1 : num(parts[3], 1);
    if (![h, s, l, alpha].every(Number.isFinite)) return null;
    return { hex: toHex(hslToRgb(((h % 360) + 360) % 360, s, l)), alpha: Math.min(1, Math.max(0, alpha)) };
  }
  return null;
}

/** A colour with alpha laid over a ground, as the eye sees it. */
export function composite(color, ground) {
  if (!color) return null;
  if (color.alpha >= 1 || !isHex(ground)) return color.hex;
  return mix(ground, color.hex, color.alpha).toUpperCase();
}

const chroma = (hex) => {
  const { r, g, b } = hexToRgb(hex);
  return (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
};
const isNeutral = (hex) => chroma(hex) < 0.12;

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

const norm = (name) =>
  String(name)
    .replace(/^--|^\$|^@/, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

function cssVariables(text) {
  const vars = new Map();
  const clean = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  for (const m of clean.matchAll(/(--[A-Za-z0-9_-]+|\$[A-Za-z0-9_-]+|@[A-Za-z0-9_-]+)\s*:\s*([^;{}]+?)\s*(?:!default\s*)?;/g)) {
    if (m[1].startsWith("@") && /^@(media|import|font-face|supports|keyframes|layer|charset|use|forward|include|mixin|function|if|else|each|return)$/.test(m[1])) continue;
    if (!vars.has(norm(m[1]))) vars.set(norm(m[1]), { raw: m[1], value: m[2].trim() });
  }
  // var(--x), $x and @x references, a few levels deep.
  const resolve = (value, depth = 0) =>
    depth > 6
      ? value
      : value.replace(/var\(\s*(--[A-Za-z0-9_-]+)\s*(?:,\s*([^)]+))?\)|\$([A-Za-z0-9_-]+)|@([A-Za-z0-9_-]+)/g, (whole, cssVar, fallback, sassVar, lessVar) => {
          const key = norm(cssVar || sassVar || lessVar);
          const hit = vars.get(key);
          if (hit) return resolve(hit.value, depth + 1);
          return fallback ? resolve(fallback.trim(), depth + 1) : whole;
        });
  return [...vars.entries()].map(([name, { value }]) => ({ name, value: resolve(value), type: "" }));
}

function jsonTokens(data) {
  const out = [];
  const walk = (node, trail, inheritedType) => {
    if (node === null || node === undefined) return;
    if (typeof node !== "object" || Array.isArray(node)) {
      out.push({ name: norm(trail.join("-")), path: trail.join("."), value: node, type: inheritedType || "" });
      return;
    }
    const type = typeof node.$type === "string" ? node.$type : typeof node.type === "string" && !("value" in node) ? node.type : inheritedType;
    if ("$value" in node || ("value" in node && (typeof node.value !== "object" || Array.isArray(node.value)))) {
      out.push({ name: norm(trail.join("-")), path: trail.join("."), value: "$value" in node ? node.$value : node.value, type: node.$type || node.type || inheritedType || "" });
      return;
    }
    for (const [key, child] of Object.entries(node)) {
      if (key.startsWith("$")) continue;
      walk(child, [...trail, key], type);
    }
  };
  walk(data, [], "");
  // {group.token} aliases (W3C design tokens, Style Dictionary).
  const byPath = new Map(out.map((t) => [t.path, t]));
  const resolve = (value, depth = 0) => {
    if (typeof value !== "string" || depth > 6) return value;
    const alias = /^\{([^}]+)\}$/.exec(value.trim());
    if (alias) {
      const hit = byPath.get(alias[1]) || byPath.get(alias[1].replace(/\.value$/, ""));
      return hit ? resolve(hit.value, depth + 1) : value;
    }
    return value;
  };
  return out.map((t) => ({ name: t.name, value: resolve(t.value), type: t.type }));
}

/**
 * Every colour, font family and font weight in a set of token files.
 * files: [{ name, text }]. Returns { colors, fonts, weights, metrics, count, formats }.
 */
export function parseTokens(files = []) {
  const raw = [];
  const formats = [];
  let total = 0;
  for (const file of files) {
    const text = String(file?.text || "");
    total += text.length;
    if (total > MAX_TOKEN_TEXT) throw new CultureConfigError("Those token files are too large to read (400 KB of text at most).");
    const trimmed = text.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      let data;
      try {
        data = JSON.parse(trimmed);
      } catch {
        throw new CultureConfigError(`${file.name || "The JSON file"} is not valid JSON.`);
      }
      raw.push(...jsonTokens(data));
      formats.push("json");
    } else {
      raw.push(...cssVariables(text));
      formats.push("css");
    }
  }
  const colors = [];
  const fonts = [];
  const weights = [];
  const metrics = [];
  for (const token of raw) {
    const { name, type } = token;
    if (!name) continue;
    const value = token.value;
    if (type === "fontFamily" || Array.isArray(value) || /(^|-)(font|family|typeface|font-family)(-|$)/.test(name)) {
      const stack = Array.isArray(value) ? value.map(String) : String(value).split(",");
      const families = stack.map((f) => f.trim().replace(/^["']|["']$/g, "")).filter((f) => f && !GENERIC_FAMILIES.has(f.toLowerCase()) && /^[A-Za-z0-9 _-]{1,60}$/.test(f));
      if (families.length && !/weight|size|feature|variation/.test(name)) {
        fonts.push({ name, families: families.slice(0, 3) });
        continue;
      }
    }
    if (type === "fontWeight" || /weight/.test(name)) {
      const n = Number(String(value).trim());
      if (Number.isInteger(n) && n >= 100 && n <= 900) weights.push({ name, value: n });
      continue;
    }
    if (/(^|-)(tracking|letter-spacing|leading|line-height)(-|$)/.test(name)) {
      const m = /^(-?[0-9.]+)(em)?$/.exec(String(value).trim());
      if (m) metrics.push({ name, value: Number(m[1]), unit: m[2] || "" });
      continue;
    }
    const color = typeof value === "string" ? parseColor(value) : null;
    if (color) colors.push({ name, ...color });
  }
  return { colors, fonts, weights, metrics, count: colors.length + fonts.length + weights.length + metrics.length, formats: [...new Set(formats)] };
}

// ---------------------------------------------------------------------------
// Guessing roles
// ---------------------------------------------------------------------------

// Tokens that are not editorial roles: charts, states, interactive chrome.
const NOT_A_ROLE = /(^|-)(chart|series|ramp|data|state|danger|error|success|warning|info|focus|selection|shadow|overlay|disabled|button|btn|hover|press|pressed|active|visited|tint|scrim|backdrop|gradient|code|syntax|input|placeholder|on-accent|accent-on|on-primary|on-button|on-selection|logo)(-|$)/;

const ROLE_PATTERNS = {
  background: [[/(^|-)(bg|background|canvas|page)$/, 4], [/(^|-)surface-(base|0|page|default|ground)$/, 4], [/(^|-)surface$/, 3], [/(^|-)surface-(light|dark)$/, 2], [/(^|-)(bg|background)(-|$)/, 2], [/(^|-)(paper|base|ground)$/, 1]],
  surfaceRaised: [[/(^|-)surface-?(2|raised|elevated|alt)$/, 4], [/(^|-)(elevated|card|panel|raised)(-|$)/, 3], [/(^|-)surface-subtle$/, 2]],
  text: [[/(^|-)text$/, 5], [/(^|-)text-(primary|default|body|base|main|on-dark|on-light)$/, 4], [/(^|-)(fg|foreground|on-bg|on-background|on-surface|copy)$/, 4], [/(^|-)body$/, 1]],
  textMuted: [[/(^|-)text-(muted|secondary|subtle|soft|dim|2|on-dark-secondary|on-light-secondary)$/, 5], [/(^|-)(muted|secondary)(-|$)/, 3], [/(^|-)tertiary(-|$)/, 1]],
  line: [[/(^|-)(line|border|hairline|divider|separator|stroke|outline)$/, 4], [/(^|-)(line|border|hairline|divider|separator)(-|$)/, 3]],
  accentText: [[/(^|-)(accent-text|text-accent|link|brand-text|primary-text|accent-text-on-(light|dark))$/, 5], [/(^|-)accent-.*text/, 3]],
  accent: [[/(^|-)accent$/, 5], [/(^|-)(primary|brand|signal|highlight|cta|key)$/, 3], [/(^|-)(accent|primary|brand)(-|$)/, 2]]
};

const SCHEME_WORDS = { light: /(^|-)(light|paper|day|on-light)(-|$)/, dark: /(^|-)(dark|night|on-dark)(-|$)/ };

function bestByName(tokens, role, scheme) {
  const other = scheme === "light" ? "dark" : "light";
  let best = null;
  for (const token of tokens) {
    if (NOT_A_ROLE.test(token.name)) continue;
    if (role !== "line" && /strong|heavy|bold/.test(token.name)) continue;
    // Accent tokens are never the ground, the text or a hairline.
    if (!role.startsWith("accent") && /(^|-)(accent|brand|link|signal|highlight|cta)(-|$)/.test(token.name)) continue;
    let score = 0;
    for (const [pattern, points] of ROLE_PATTERNS[role]) if (pattern.test(token.name)) score = Math.max(score, points);
    if (!score) continue;
    if (role === "accent" && /text|deep|dark|strong/.test(token.name)) score -= 2;
    if (SCHEME_WORDS[scheme].test(token.name)) score += 3;
    if (SCHEME_WORDS[other].test(token.name)) score -= 4;
    if (score >= 2 && (!best || score > best.score)) best = { token, score };
  }
  return best?.token || null;
}

/**
 * Which way the system runs. Tokens for one scheme only say so; a system with
 * both says its default through its unsuffixed ground ("surface-base" is ink:
 * dark by default). With nothing to go on, light.
 */
function schemeOf(tokens) {
  const light = tokens.some((t) => SCHEME_WORDS.light.test(t.name));
  const dark = tokens.some((t) => SCHEME_WORDS.dark.test(t.name));
  if (light !== dark) return light ? "light" : "dark";
  const neutral = tokens.filter((t) => !SCHEME_WORDS.light.test(t.name) && !SCHEME_WORDS.dark.test(t.name));
  const bg = bestByName(neutral, "background", "light");
  if (bg) return relativeLuminance(bg.hex) > 0.4 ? "light" : "dark";
  return "light";
}

/** The weight a set of weight tokens gives a role, if any. */
function weightFor(weights, pattern) {
  return weights.find((w) => pattern.test(w.name))?.value;
}

/**
 * A first draft of a desk from parsed tokens: each graphic role filled from
 * the token whose name says it is that role, else by contrast. The person
 * corrects it on the import screen. scheme: "light" | "dark" | undefined (guess).
 */
export function suggestDraft(parsed, { scheme } = {}) {
  const tokens = parsed?.colors || [];
  const notes = [];
  const want = scheme === "light" || scheme === "dark" ? scheme : schemeOf(tokens);
  const pick = (role) => bestByName(tokens, role, want);

  // The ground first: every alpha colour is laid over it.
  const bgToken = pick("background");
  const solid = tokens.filter((t) => t.alpha >= 1).map((t) => t.hex);
  const byLum = [...new Set(solid)].sort((a, b) => relativeLuminance(a) - relativeLuminance(b));
  let background = bgToken ? composite(bgToken, want === "light" ? "#FFFFFF" : "#000000") : want === "light" ? byLum.at(-1) : byLum[0];
  if (!background) background = want === "light" ? "#FFFFFF" : "#0A0A0A";
  if (!bgToken) notes.push(`No background token found: using the ${want === "light" ? "lightest" : "darkest"} colour.`);
  const flat = (token) => (token ? composite(token, background) : null);
  const palette = [...new Set(tokens.map((t) => composite(t, background)))].filter((hex) => hex !== background);

  let text = flat(pick("text"));
  if (!text || contrastRatio(text, background) < 4.5) {
    text = [...palette].sort((a, b) => contrastRatio(b, background) - contrastRatio(a, background))[0] || (want === "light" ? "#111111" : "#FFFFFF");
  }

  let textMuted = flat(pick("textMuted"));
  if (!textMuted) {
    textMuted = palette.filter((hex) => isNeutral(hex) && hex !== text && contrastRatio(hex, background) >= 4.5 && contrastRatio(hex, background) < contrastRatio(text, background))
      .sort((a, b) => Math.abs(contrastRatio(a, background) - 7) - Math.abs(contrastRatio(b, background) - 7))[0] || mix(text, background, 0.3);
  }
  if (contrastRatio(textMuted, background) < 4.5) {
    notes.push(`Muted text ${textMuted} reads at ${contrastRatio(textMuted, background).toFixed(1)}:1; darkened to read at 4.5:1.`);
    textMuted = ensureContrast(textMuted, background, 4.5);
  }

  let line = flat(pick("line"));
  if (!line) line = palette.filter((hex) => isNeutral(hex) && contrastRatio(hex, background) > 1.05 && contrastRatio(hex, background) < 2).sort((a, b) => contrastRatio(a, background) - contrastRatio(b, background))[0] || mix(background, text, 0.12);

  let surfaceRaised = flat(pick("surfaceRaised"));
  if (!surfaceRaised || contrastRatio(surfaceRaised, background) > 2) surfaceRaised = line;

  // The accent: the brand moment. Fill and text may be two tokens (a bright
  // accent and a deeper one for small text); the headline's accent word is
  // text, so it must read at 4.5:1, and a pale accent becomes the rule only.
  const accentToken = pick("accent");
  const accentTextToken = pick("accentText");
  let fill = flat(accentToken);
  if (!fill) fill = palette.filter((hex) => !isNeutral(hex)).sort((a, b) => chroma(b) - chroma(a))[0] || text;
  let accent = flat(accentTextToken) || fill;
  if (contrastRatio(accent, background) < 4.5) {
    const deeper = ensureContrast(accent, background, 4.5);
    notes.push(`The accent ${accent} reads at ${contrastRatio(accent, background).toFixed(1)}:1 on the ground, too pale for text: it draws the rules, and accent words use ${deeper}.`);
    accent = deeper;
  }
  // A fill fainter than 1.5:1 would vanish as a thin rule: the text accent draws it instead.
  const rule = contrastRatio(fill, background) >= 1.5 ? fill : accent;

  // Type.
  const fontsBy = (pattern) => parsed?.fonts?.find((f) => pattern.test(f.name))?.families;
  const anyFont = parsed?.fonts?.[0]?.families;
  const display = fontsBy(/display|heading|headline|title|hero|logotype/) || anyFont || ["Manrope"];
  const body = fontsBy(/body|text|base|sans|copy|paragraph|ui|interface/) || anyFont || display;
  const label = fontsBy(/mono|label|kicker|eyebrow|caption|code/) || body;
  const weights = parsed?.weights || [];
  const metrics = parsed?.metrics || [];
  const metric = (pattern) => metrics.find((m) => pattern.test(m.name));
  const displayWeight = weightFor(weights, /display|heading|headline|title/) ?? 700;
  const strong = weightFor(weights, /strong|medium|emphasis|semibold|bold/);
  const maxWeight = weights.length ? Math.max(...weights.map((w) => w.value)) : 900;
  const labelTracking = metric(/tracking-(kicker|label|eyebrow|caps|overline)|letter-spacing-(kicker|label|caps)/);
  const displayLeading = metric(/leading-display|line-height-display|leading-heading|line-height-heading/);
  const displayTracking = metric(/tracking-(display|heading|headline)|letter-spacing-(display|heading)/);

  const bodyWeight = weightFor(weights, /body|regular|base|text/) ?? 400;
  const type = {
    display: {
      family: display.join(", "),
      weight: displayWeight,
      tracking: displayTracking && displayTracking.unit === "em" ? displayTracking.value : displayWeight >= 600 ? -0.02 : 0,
      leading: displayLeading && !displayLeading.unit && displayLeading.value > 0.8 && displayLeading.value < 2 ? displayLeading.value : 1.06,
      case: "as_is"
    },
    body: { family: body.join(", "), weight: bodyWeight, strong: Math.min(strong ?? 600, maxWeight) },
    // A system that lists weights but none for labels sets them in its body weight (mono kickers usually are).
    label: { family: label.join(", "), weight: weightFor(weights, /label|kicker|eyebrow|mono|caption/) ?? (weights.length ? bodyWeight : 600), tracking: labelTracking && labelTracking.unit === "em" ? labelTracking.value : 0.12, case: "upper" },
    number: { family: display.join(", "), weight: weightFor(weights, /stat|number|numeral|figure|display-light|light/) ?? displayWeight },
    maxWeight
  };

  return {
    scheme: want,
    colors: { background, surfaceRaised, line, text, textMuted, accent, rule },
    type,
    vignette: false,
    notes
  };
}

// ---------------------------------------------------------------------------
// From a draft to a desk
// ---------------------------------------------------------------------------

export function deskIdFor(name) {
  const base = String(name || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return base ? `${DESK_ID_PREFIX}${base}` : "";
}

// The default series, minus the one named for the default brand: an imported
// desk must not post a "DGTL Take". Same categories and engagement jobs.
const OWN_NAMES = { dgtl_take: { key: "the_take", name: "The Take" }, built_in_toronto: { key: "local_scene", name: "Local Scene", blurb: "Local business and the creative scene." } };
const neutralFranchises = () => DEFAULT_CULTURE_SETTINGS.franchises.map((f) => ({ ...f, ...(OWN_NAMES[f.key] || {}) }));

/** "#AcmeStudio" from "Acme Studio": the desk's own base hashtag in place of the default brand's. */
const brandTag = (name) => {
  const tag = String(name).normalize("NFKD").replace(/[^A-Za-z0-9 ]+/g, "").split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join("");
  return tag ? [`#${tag.slice(0, 40)}`] : [];
};

const str = (value, max) => String(value ?? "").trim().slice(0, max);
const lines = (value, max = 12) => (Array.isArray(value) ? value : String(value || "").split("\n")).map((line) => str(line, 160)).filter(Boolean).slice(0, max);
const hexOr = (value, fallback) => (isHex(value) ? String(value).toUpperCase() : fallback);

// ---------------------------------------------------------------------------
// The desk's own brain: what it files stories under, how it scores them, the
// series it posts in and its hashtags. A draft may bring any of these; what it
// leaves out is the importer's default (the engine's scoring, neutral series).
// ---------------------------------------------------------------------------

const HASHTAG = /^#[\p{L}\p{N}_]{1,40}$/u;
const hashtag = (value) => {
  const tag = String(value ?? "").trim().replace(/\s+/g, "");
  const withHash = tag.startsWith("#") ? tag : `#${tag}`;
  return HASHTAG.test(withHash) ? withHash : "";
};
const words = (value, max, length = 60) =>
  [...new Set((Array.isArray(value) ? value : []).map((w) => String(w).toLowerCase().slice(0, length)).filter((w) => w.trim()))].slice(0, max);

function brainFromDraft(draft) {
  const brain = {};
  if (Array.isArray(draft.categories)) {
    const categories = [...new Set(draft.categories.map((c) => String(c).trim().toLowerCase()).filter((c) => KEY.test(c)))].slice(0, 30);
    if (categories.length) brain.categories = categories;
  }
  if (Array.isArray(draft.dimensions) && draft.dimensions.length) {
    const dimensions = draft.dimensions.slice(0, 20).map((raw, i) => {
      const d = cleanDimension(raw);
      if (!d) throw new CultureConfigError(`Scoring dimension ${i + 1} needs a key (lowercase letters, digits, underscores) and a weight from 0 to 100.`);
      return { ...d, label: str(d.label, 80), keywords: words(d.keywords, 80), categories: words(d.categories, 30, 41) };
    });
    validateDimensions(dimensions);
    brain.dimensions = dimensions;
  }
  if (Array.isArray(draft.franchises) && draft.franchises.length) {
    const franchises = draft.franchises.slice(0, 12).map((raw, i) => {
      const f = cleanFranchise(raw);
      if (!f) throw new CultureConfigError(`Series ${i + 1} needs a key: lowercase letters, digits and underscores.`);
      return { ...f, name: str(f.name, 40), blurb: str(f.blurb, 200), cats: words(f.cats, 30, 41) };
    });
    if (new Set(franchises.map((f) => f.key)).size !== franchises.length) throw new CultureConfigError("Each series needs its own key.");
    brain.franchises = franchises;
  }
  if (draft.thresholds && typeof draft.thresholds === "object") {
    const t = cleanThresholds(draft.thresholds, DEFAULT_CULTURE_SETTINGS.thresholds);
    if (!(t.generate >= t.draft && t.draft >= t.watchlist)) throw new CultureConfigError("Thresholds run from generate down to draft down to watchlist.");
    brain.thresholds = t;
  }
  if (Array.isArray(draft.riskKeywords)) {
    const riskKeywords = words(draft.riskKeywords, 120);
    if (riskKeywords.length) brain.riskKeywords = riskKeywords;
  }
  // The advisor's settings (lib/advisor.js): extra topic words, blocked words,
  // a category's own words. Checked against the desk's categories.
  if (draft.gate && typeof draft.gate === "object" && !Array.isArray(draft.gate)) {
    brain.gate = cleanGate(draft.gate, brain.categories || DEFAULT_CULTURE_SETTINGS.categories);
  }
  const h = draft.hashtags && typeof draft.hashtags === "object" ? draft.hashtags : {};
  if (Array.isArray(h.base)) {
    const base = [...new Set(h.base.map(hashtag).filter(Boolean))].slice(0, 6);
    if (base.length) brain.hashtagBase = base;
  }
  if (h.byCategory && typeof h.byCategory === "object" && !Array.isArray(h.byCategory)) {
    brain.byCategory = Object.fromEntries(
      Object.entries(h.byCategory)
        .filter(([key]) => KEY.test(key))
        .map(([key, tag]) => [key, hashtag(tag)])
        .filter(([, tag]) => tag)
        .slice(0, 30)
    );
  }
  return brain;
}

/**
 * What a draft carries back from an imported desk so an edit keeps it: the
 * parts of its brain that are its own, not what the importer gives every desk.
 */
export function draftBrain(profile) {
  const own = profile?.culture || {};
  const out = {};
  if (own.desk && own.desk !== "Culture Desk") out.desk = own.desk;
  for (const key of ["categories", "dimensions", "thresholds", "riskKeywords", "gate", "photoSources"]) if (own[key] !== undefined) out[key] = own[key];
  if (Array.isArray(own.franchises) && JSON.stringify(own.franchises) !== JSON.stringify(neutralFranchises())) out.franchises = own.franchises;
  const hashtags = {};
  if (own.hashtags?.base && JSON.stringify(own.hashtags.base) !== JSON.stringify(brandTag(profile.brand?.name || ""))) hashtags.base = own.hashtags.base;
  if (own.hashtags?.byCategory && JSON.stringify(own.hashtags.byCategory) !== JSON.stringify(DEFAULT_CULTURE_SETTINGS.hashtags.byCategory)) hashtags.byCategory = own.hashtags.byCategory;
  if (Object.keys(hashtags).length) out.hashtags = hashtags;
  return out;
}

/**
 * The profile a draft describes, in the shape of profiles/*.js. Throws
 * CultureConfigError when it cannot describe a desk (no name, a bad colour).
 * logo: a stored path (data:/brands/...) or "", from saveLogo.
 */
export function buildDeskProfile(draft = {}, { logo = "" } = {}) {
  const name = str(draft.name, 60);
  if (!name) throw new CultureConfigError("Give the desk a name.");
  const id = draft.id ? str(draft.id, 50) : deskIdFor(name);
  if (!id.startsWith(DESK_ID_PREFIX) || !/^[a-z0-9-]{4,50}$/.test(id)) throw new CultureConfigError("That name does not make a usable desk id. Use letters or numbers.");
  const scheme = draft.scheme === "light" ? "light" : "dark";
  const c = draft.colors || {};
  for (const role of ["background", "text", "accent"]) {
    if (!isHex(c[role])) throw new CultureConfigError(`The ${role} colour must be a hex colour like #1A2B3C.`);
  }
  const background = hexOr(c.background);
  const text = hexOr(c.text);
  const textMuted = hexOr(c.textMuted, mix(text, background, 0.3).toUpperCase());
  const line = hexOr(c.line, mix(background, text, 0.12).toUpperCase());
  const accent = hexOr(c.accent);
  const colors = {
    background,
    surface: background,
    surfaceRaised: hexOr(c.surfaceRaised, line),
    line,
    text,
    textMuted,
    textDim: textMuted,
    textGhost: mix(textMuted, background, 0.45).toUpperCase(),
    kicker: hexOr(c.kicker, accent),
    accent,
    rule: hexOr(c.rule, accent),
    accent2: hexOr(c.accent2, accent),
    // The ink on the accent, when the brand names its own (checked for contrast when the brand is resolved).
    ...(isHex(c.onAccent) ? { onAccent: hexOr(c.onAccent) } : {})
  };
  const packs = Array.isArray(draft.sourcePacks) ? draft.sourcePacks.map(String).filter((k) => PACK_KEYS.includes(k)) : [];
  const handle = str(draft.handle, 60);
  const brain = brainFromDraft(draft);
  return {
    id,
    slug: id,
    imported: true,
    brand: { name, logoText: str(draft.logoText, 40) || name.toLowerCase(), logo, primaryColor: accent },
    culture: {
      enabled: false,
      desk: str(draft.desk, 40) || "Culture Desk",
      handle,
      ...(lines(draft.lane).length ? { lane: lines(draft.lane) } : {}),
      ...(str(draft.audience, 300) ? { audience: str(draft.audience, 300) } : {}),
      ...(str(draft.voice, 1200) ? { voice: str(draft.voice, 1200) } : {}),
      sourcePacks: packs,
      // The engine's categories, scoring and thresholds unless the draft brings its own.
      ...(brain.categories ? { categories: brain.categories } : {}),
      ...(brain.dimensions ? { dimensions: brain.dimensions } : {}),
      ...(brain.thresholds ? { thresholds: brain.thresholds } : {}),
      ...(brain.riskKeywords ? { riskKeywords: brain.riskKeywords } : {}),
      ...(brain.gate ? { gate: brain.gate } : {}),
      franchises: brain.franchises || neutralFranchises(),
      hashtags: { base: brain.hashtagBase || brandTag(name), byCategory: brain.byCategory || { ...DEFAULT_CULTURE_SETTINGS.hashtags.byCategory } },
      // The look its graphics are drawn in: any pack the engine has, the DGTL editorial layouts unless the draft names one.
      templatePack: TEMPLATE_PACKS.includes(draft.templatePack) ? draft.templatePack : "dgtl_editorial",
      // Where Auto photo looks; left out, the stock sources plus whatever archives the lane calls for.
      ...(Array.isArray(draft.photoSources) && draft.photoSources.some((k) => PHOTO_SOURCES.includes(String(k).toLowerCase()))
        ? { photoSources: draft.photoSources.map((k) => String(k).toLowerCase()).filter((k) => PHOTO_SOURCES.includes(k)) }
        : {}),
      brand: { scheme, vignette: draft.vignette === true, logo, colors, type: draft.type || {}, ...(str(draft.band, 120) ? { band: str(draft.band, 120) } : {}) }
    }
  };
}

/** The profile's settings, or a CultureConfigError saying why it is not a valid desk. */
export function validateDesk(profile) {
  return cultureSettingsForTenant(profile);
}

/**
 * What the graphics will do differently from what the design system asked:
 * fonts that are not loaded, weights a family does not have, colours that do
 * not read. Every fallback in the renderer is silent, so this says it aloud.
 */
export function deskWarnings(settings) {
  const warnings = [];
  const { brand } = settings;
  const { colors, type } = brand;
  const available = fontFamilies();
  const seen = new Set();
  const roles = [["Headlines", type.display], ["Body", type.body], ["Labels", type.label], ["Numbers", type.number]];
  // Only a pack that draws an emphasis face is checked for one.
  if (settings.templatePack === "gallery_wall" && type.emphasis) roles.push(["Emphasis", type.emphasis]);
  for (const [role, spec] of roles) {
    const wanted = spec.family.split(",")[0].trim().replace(/^["']|["']$/g, "");
    const drawn = resolveFamily(spec.family);
    if (!hasFamily(wanted) && !seen.has(wanted)) {
      seen.add(wanted);
      warnings.push(`${wanted} is not loaded, so ${role.toLowerCase()} draw in ${drawn}. Put its TTF or OTF files in ${path.join(dataDir(), "fonts")} and press Refresh fonts.`);
    }
    if (role === "Emphasis" && spec.italic && !hasItalic(drawn)) {
      warnings.push(`${drawn} has no italic file here, so a headline's closing phrase draws upright. Name an emphasis face with an italic (EB Garamond Italic is vendored), or add the italic TTF and press Refresh fonts.`);
    }
    const family = available.find((f) => f.family.toLowerCase() === drawn.toLowerCase());
    const weightsWanted = [spec.weight, spec.strong, spec.quiet].filter((w) => Number.isFinite(w));
    for (const w of weightsWanted) {
      if (family && !family.weights.includes(w)) {
        const nearest = family.weights.reduce((best, x) => (Math.abs(x - w) < Math.abs(best - w) ? x : best), family.weights[0]);
        const key = `${drawn}:${w}`;
        if (!seen.has(key)) {
          seen.add(key);
          warnings.push(`${drawn} has no ${w} weight here: ${role.toLowerCase()} set in ${w} draw in ${nearest}.`);
        }
      }
    }
  }
  const ratio = (fg) => contrastRatio(colors[fg], colors.background);
  if (ratio("text") < 4.5) warnings.push(`Text reads at ${ratio("text").toFixed(1)}:1 on the ground; body copy needs 4.5:1.`);
  if (ratio("accent") < 3) warnings.push(`The accent reads at ${ratio("accent").toFixed(1)}:1 on the ground: accent words in headlines will be hard to read. Use a deeper accent and put the bright one in Rule.`);
  else if (ratio("accent") < 4.5) warnings.push(`The accent reads at ${ratio("accent").toFixed(1)}:1: fine for large headline words, not for small text.`);
  if (ratio("textMuted") < 4.5) warnings.push(`Muted text reads at ${ratio("textMuted").toFixed(1)}:1; captions and sources need 4.5:1.`);
  // A series or a score that names a category the desk does not file under never fires.
  const known = new Set(settings.categories);
  const unknown = (cats) => cats.filter((c) => !known.has(c));
  const which = (missing) => `${missing.join(", ")}, which ${missing.length === 1 ? "is not one of" : "are not"} the desk's categories`;
  for (const f of settings.franchises) {
    const missing = unknown(f.cats);
    if (missing.length) warnings.push(`The ${f.name} series routes on ${which(missing)}: no story reaches it that way.`);
  }
  for (const d of settings.dimensions) {
    const missing = unknown(d.categories || []);
    if (missing.length) warnings.push(`"${d.label}" scores up ${which(missing)}: that boost never applies.`);
  }
  return warnings;
}

// ---------------------------------------------------------------------------
// Logos
// ---------------------------------------------------------------------------

export function brandsDir() {
  return path.join(dataDir(), "brands");
}

/**
 * Store an uploaded logo (SVG or PNG, base64) under the data dir, named by its
 * content so a new logo is a new path (the logo and PNG caches key on the path).
 * Returns the path a profile stores: data:/brands/<hash>.<ext>.
 */
export function saveLogo({ name = "", data = "" } = {}) {
  const buffer = Buffer.from(String(data).replace(/^data:[^,]*,/, ""), "base64");
  if (!buffer.length) throw new CultureConfigError("The logo file is empty.");
  if (buffer.length > MAX_LOGO_BYTES) throw new CultureConfigError("The logo is too large (600 KB at most). An SVG is usually a few KB.");
  let ext;
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    ext = "png";
  } else {
    const svg = buffer.toString("utf8");
    if (!/<svg[\s>]/i.test(svg)) throw new CultureConfigError(`${name || "The logo"} is not an SVG or a PNG.`);
    // A logo is artwork: no scripts, no embedded HTML, nothing fetched from elsewhere.
    if (/<script|<foreignObject|\son[a-z]+\s*=|<!ENTITY|xlink:href\s*=\s*["'](?!#|data:image\/)|\shref\s*=\s*["'](?!#|data:image\/)/i.test(svg)) {
      throw new CultureConfigError("That SVG has scripts, embedded HTML or links to other files. Export the logo as plain artwork (outlined text, no linked images).");
    }
    try {
      const box = new Resvg(svg, { font: { loadSystemFonts: false } }).getBBox();
      if (!box || box.width <= 0 || box.height <= 0) throw new Error("empty");
    } catch {
      throw new CultureConfigError("That SVG has nothing to draw. If its text is live text, outline it first.");
    }
    ext = "svg";
  }
  const hash = crypto.createHash("sha256").update(buffer).digest("hex").slice(0, 16);
  mkdirSync(brandsDir(), { recursive: true });
  writeFileSync(path.join(brandsDir(), `${hash}.${ext}`), buffer);
  return `data:/brands/${hash}.${ext}`;
}
