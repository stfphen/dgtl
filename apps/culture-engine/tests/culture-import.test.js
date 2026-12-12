// Culture Engine: importing a design system as a desk. Token files in,
// a draft out (each role guessed from names, then contrast), a profile the
// renderer draws, and the desk stored beside the code profiles.

import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { applySchema } from "../lib/db.js";
import {
  buildDeskProfile,
  deskIdFor,
  deskWarnings,
  parseColor,
  parseTokens,
  saveLogo,
  suggestDraft,
  validateDesk
} from "../lib/designSystems.js";
import { PACKS } from "../lib/render.js";
import { __setCultureDbForTests, deleteDesk, getDesk, listDesks, profileStates, saveDesk, setProfileState } from "../lib/store.js";
import { loadLogo, logoFile } from "../lib/templates/common.js";
import { contrastRatio } from "../lib/vendor/brandKit.js";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "culture-import-"));
process.env.CULTURE_DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));

const db = new PGlite();
await applySchema(db);
__setCultureDbForTests(db);
after(() => __setCultureDbForTests(null));

// A W3C design-tokens file with a palette, aliases and two schemes, like a
// brand kit export: the dark group is the default only if nothing says light.
const DTCG = JSON.stringify({
  palette: {
    night: { $type: "color", $value: "#101114" },
    slate: { $type: "color", $value: "#565A63" },
    fog: { $type: "color", $value: "#E9EAEE" },
    snow: { $type: "color", $value: "#FFFFFF" },
    lime: { $type: "color", $value: "#2BD96B" },
    "lime-deep": { $type: "color", $value: "#3E6B00" }
  },
  dark: {
    bg: { $type: "color", $value: "{palette.night}" },
    text: { $type: "color", $value: "{palette.snow}" },
    "text-muted": { $type: "color", $value: "#A3A7B0" },
    line: { $type: "color", $value: "rgba(255,255,255,.12)" },
    accent: { $type: "color", $value: "{palette.lime}" }
  },
  paper: {
    bg: { $type: "color", $value: "{palette.snow}" },
    text: { $type: "color", $value: "{palette.night}" },
    "text-muted": { $type: "color", $value: "{palette.slate}" },
    line: { $type: "color", $value: "{palette.fog}" },
    accent: { $type: "color", $value: "{palette.lime}" },
    "accent-text": { $type: "color", $value: "{palette.lime-deep}" }
  },
  font: {
    display: { $type: "fontFamily", $value: ["Technor", "Inter", "system-ui", "sans-serif"] },
    body: { $type: "fontFamily", $value: ["Inter", "system-ui"] },
    mono: { $type: "fontFamily", $value: ["JetBrains Mono", "monospace"] }
  },
  fontWeight: { display: { $type: "fontWeight", $value: 300 }, body: { $type: "fontWeight", $value: 400 }, strong: { $type: "fontWeight", $value: 500 } }
});

// Hand-written CSS: the unsuffixed base surface is dark, so the system is dark by default.
const CSS = `:root {
  --ink: #0A0A0B; --carbon: #17191D; --steel: #9CA0A8; --white: #FFFFFF;
  --coral: #FF4B26; --coral-deep: #C2330F;
  --surface-base: var(--ink);
  --surface-elevated: var(--carbon);
  --surface-light: var(--white);
  --text-on-dark: var(--white);
  --text-on-dark-secondary: var(--steel);
  --text-primary: var(--ink);
  --accent: var(--coral);
  --accent-text-on-light: var(--coral-deep);
  --hairline-on-dark: #232529;
  --font-display: 'Technor', 'Inter', system-ui, sans-serif;
  --weight-display: 300;
  --tracking-kicker: 0.14em;
}`;

test("colours parse from hex, rgb(), hsl() and alpha forms", () => {
  assert.deepEqual(parseColor("#abc"), { hex: "#AABBCC", alpha: 1 });
  assert.deepEqual(parseColor("rgba(255, 0, 0, .5)"), { hex: "#FF0000", alpha: 0.5 });
  assert.deepEqual(parseColor("rgb(0 128 255 / 50%)"), { hex: "#0080FF", alpha: 0.5 });
  assert.equal(parseColor("hsl(0, 100%, 50%)").hex, "#FF0000");
  assert.equal(parseColor("#11223380").alpha.toFixed(2), "0.50");
  assert.equal(parseColor("tomato"), null);
});

test("tokens are read from JSON (aliases, groups, arrays) and from CSS, Sass and Less (var() chains)", () => {
  const json = parseTokens([{ name: "tokens.json", text: DTCG }]);
  assert.deepEqual(json.formats, ["json"]);
  assert.ok(json.colors.some((c) => c.name === "dark-bg" && c.hex === "#101114"), "an alias resolves to its value");
  assert.deepEqual(json.fonts.find((f) => f.name === "font-display").families, ["Technor", "Inter"], "generic families are dropped");
  assert.deepEqual(json.weights.map((w) => w.value).sort(), [300, 400, 500]);

  const css = parseTokens([{ name: "a.css", text: CSS }, { name: "b.scss", text: "$brand-accent: #123456;\n@less-line: #EEEEEE;" }]);
  assert.ok(css.colors.some((c) => c.name === "surface-base" && c.hex === "#0A0A0B"), "var() resolves");
  assert.ok(css.colors.some((c) => c.name === "brand-accent" && c.hex === "#123456"), "Sass variables count");
  assert.ok(css.colors.some((c) => c.name === "less-line"), "Less variables count");
  assert.ok(css.metrics.some((m) => m.name === "tracking-kicker" && m.value === 0.14 && m.unit === "em"));
  assert.throws(() => parseTokens([{ name: "bad.json", text: "{ nope" }]), /not valid JSON/);
});

test("a light draft takes the light group, and a pale accent stays a fill while its deep twin is the text", () => {
  const draft = suggestDraft(parseTokens([{ name: "t.json", text: DTCG }]), { scheme: "light" });
  assert.equal(draft.scheme, "light");
  assert.equal(draft.colors.background, "#FFFFFF");
  assert.equal(draft.colors.text, "#101114");
  assert.equal(draft.colors.textMuted, "#565A63");
  assert.equal(draft.colors.accent, "#3E6B00", "accent-text is the text accent");
  assert.equal(draft.colors.rule, "#2BD96B", "the bright accent draws the rules");
  assert.equal(draft.type.display.family, "Technor, Inter");
  assert.equal(draft.type.display.weight, 300);
  assert.equal(draft.type.body.strong, 500);
  assert.equal(draft.type.maxWeight, 500, "the heaviest weight the system lists is the cap");
});

test("the dark draft composites rgba hairlines over the ground", () => {
  const draft = suggestDraft(parseTokens([{ name: "t.json", text: DTCG }]), { scheme: "dark" });
  assert.equal(draft.colors.background, "#101114");
  assert.equal(draft.colors.accent, "#2BD96B");
  assert.match(draft.colors.line, /^#[0-9A-F]{6}$/i);
  assert.ok(contrastRatio(draft.colors.line, draft.colors.background) < 1.6, "a 12% white hairline stays a hairline");
});

test("a system says which way it runs; accent tokens never become the text", () => {
  const draft = suggestDraft(parseTokens([{ name: "c.css", text: CSS }]));
  assert.equal(draft.scheme, "dark", "surface-base is ink: dark by default");
  assert.equal(draft.colors.background, "#0A0A0B");
  assert.equal(draft.colors.text, "#FFFFFF");
  assert.equal(draft.colors.accent, "#FF4B26");
  const light = suggestDraft(parseTokens([{ name: "c.css", text: CSS }]), { scheme: "light" });
  assert.equal(light.colors.background, "#FFFFFF");
  assert.equal(light.colors.text, "#0A0A0B", "not accent-text-on-light");
  assert.equal(light.type.label.tracking, 0.14);
});

test("an accent too pale for text is deepened for text and kept for the rule, with a note", () => {
  const draft = suggestDraft(parseTokens([{ name: "p.css", text: ":root{--paper:#FFFFFF;--ink:#111111;--brand:#F5A300;}" }]), { scheme: "light" });
  assert.equal(draft.colors.rule, "#F5A300");
  assert.ok(contrastRatio(draft.colors.accent, "#FFFFFF") >= 4.5);
  assert.ok(draft.notes.some((n) => /too pale for text/.test(n)));
});

test("an imported desk is a profile the renderer draws, in its own name: no DGTL series or hashtag", () => {
  const draft = suggestDraft(parseTokens([{ name: "t.json", text: DTCG }]), { scheme: "light" });
  const profile = buildDeskProfile({ ...draft, name: "Field Notes", handle: "@fieldnotes", lane: "streetwear drops\nToronto nightlife", sourcePacks: ["toronto", "nope"] });
  assert.equal(profile.id, "ds-field-notes");
  assert.equal(profile.culture.enabled, false);
  assert.deepEqual(profile.culture.sourcePacks, ["toronto"], "unknown packs are dropped");
  const settings = validateDesk(profile);
  assert.equal(settings.brand.scheme, "light");
  assert.deepEqual(settings.hashtags.base, ["#FieldNotes"]);
  assert.doesNotMatch(JSON.stringify(settings.franchises), /DGTL/);
  assert.ok(settings.starterSources.some((s) => s.name === "NOW Toronto"));
  const svgs = PACKS.dgtl_editorial.TEMPLATES.flatMap((t) => PACKS.dgtl_editorial.render(t.key, settings.brand, { headline: "A headline", body: "Body", quote: "A quote", slides: [], cta: "Save" }));
  assert.match(svgs.join(""), /font-family="Technor, Inter"/);
  assert.doesNotMatch(svgs.join(""), /font-weight="(6|7|8|9)00"/, "nothing over the system's 500");
  assert.throws(() => buildDeskProfile({ name: "", colors: draft.colors }), /name/);
  assert.throws(() => buildDeskProfile({ name: "X", colors: { ...draft.colors, accent: "teal" } }), /accent colour/);
  assert.equal(deskIdFor("Café Ñoño"), "ds-cafe-nono");
});

test("warnings say what will fall back: a font that is not loaded, a weight the family lacks", () => {
  const profile = buildDeskProfile({
    name: "Fallbacks",
    colors: { background: "#FFFFFF", text: "#111111", accent: "#0B5FFF" },
    type: { display: { family: "Nope Sans", weight: 700 }, body: { family: "Inter", weight: 400, strong: 700 }, maxWeight: 900 }
  });
  const warnings = deskWarnings(validateDesk(profile));
  assert.ok(warnings.some((w) => /Nope Sans is not loaded/.test(w)), warnings.join(" | "));
  assert.ok(warnings.some((w) => /Inter has no 700 weight/.test(w)), warnings.join(" | "));
});

test("a logo is stored by its content under the data dir, and only plain artwork is accepted", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 20"><rect width="100" height="20" fill="#111"/></svg>';
  const stored = saveLogo({ name: "logo.svg", data: Buffer.from(svg).toString("base64") });
  assert.match(stored, /^data:\/brands\/[a-f0-9]{16}\.svg$/);
  assert.equal(saveLogo({ name: "again.svg", data: Buffer.from(svg).toString("base64") }), stored, "same file, same path");
  assert.equal(readdirSync(path.join(dataDir, "brands")).length, 1);
  assert.ok(loadLogo(stored)?.href.startsWith("data:image/svg+xml;base64,"), "the renderer reads it");
  for (const bad of [
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" onload="x()"><rect width="1" height="1"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><image xlink:href="/etc/hosts" width="1" height="1"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div/></foreignObject></svg>',
    "not an image"
  ]) {
    assert.throws(() => saveLogo({ name: "bad.svg", data: Buffer.from(bad).toString("base64") }), /scripts|SVG or a PNG/, bad);
  }
  assert.throws(() => saveLogo({ name: "huge.png", data: Buffer.alloc(700_000).toString("base64") }), /too large/);
});

test("a logo path cannot leave its folder", () => {
  assert.equal(logoFile("data:/brands/../pgdata/x.svg"), null);
  assert.equal(logoFile("data:/elsewhere/x.svg"), null);
  assert.equal(logoFile("/../../etc/x.svg"), null);
  assert.ok(logoFile("/assets/brand/dgtl-logo.svg").endsWith(path.join("assets", "brand", "dgtl-logo.svg")));
});

test("imported desks are stored, listed, replaced and removed (with their switch)", async () => {
  const profile = buildDeskProfile({ name: "Stored Desk", colors: { background: "#000000", text: "#FFFFFF", accent: "#FF8800" } });
  const saved = await saveDesk({ profile, origin: { files: ["tokens.css"] } });
  assert.equal(saved.id, "ds-stored-desk");
  assert.equal(saved.imported, true);
  await assert.rejects(saveDesk({ profile }), /already exists/);
  const replaced = await saveDesk({ profile: { ...profile, brand: { ...profile.brand, name: "Stored Desk 2" } }, replace: true });
  assert.equal(replaced.brand.name, "Stored Desk 2");
  assert.deepEqual((await listDesks()).map((d) => d.id), ["ds-stored-desk"]);
  assert.equal(validateDesk(await getDesk("ds-stored-desk")).brand.colors.accent, "#FF8800", "a stored desk is still a valid profile");
  await setProfileState("ds-stored-desk", true);
  assert.equal(await deleteDesk("ds-stored-desk"), true);
  assert.equal(await getDesk("ds-stored-desk"), null);
  assert.equal((await profileStates()).has("ds-stored-desk"), false);
  assert.equal(await deleteDesk("ds-stored-desk"), false);
});
