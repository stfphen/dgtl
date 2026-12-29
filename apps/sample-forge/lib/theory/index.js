// lib/theory: the music theory that governs how Sample Forge builds samples.
// Pure modules (no DOM, no Node APIs), shared by the page and the tests.
// Built on Tonal (MIT) for note and chord naming; the rules, grammars and
// catalogues are cited in each module.

export * from "./pitch.js";
export * from "./scales.js";
export * from "./harmony.js";
export * from "./voicing.js";
export * from "./consonance.js";
export * from "./keymatch.js";
export * from "./rhythm.js";
export * from "./form.js";
export * from "./styles.js";
export * from "./rules.js";
