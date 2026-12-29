// Form: how a loop's bars relate. Music is heard in 4-bar phrases: the first
// bars state an idea, the last one answers it or breaks it with a fill, and
// the seam returns to the start. A loop that varies every bar has no idea to
// hold on to; one that never varies has nowhere to go.
//
// Each bar gets a section letter, how far it may stray from the first bar
// (variation, 0..1), and whether it ends in a fill.

export const FORMS = {
  AAAB: { label: "AAAB (statement, answer at the end)", plan: ["A", "A", "A2", "B"] },
  ABAB: { label: "ABAB′ (call and response)", plan: ["A", "B", "A", "B2"] },
  AABA: { label: "AABA (contrast in the third bar)", plan: ["A", "A", "B", "A2"] },
  static: { label: "Static (no variation)", plan: ["A", "A", "A", "A"] }
};
export const FORM_IDS = Object.keys(FORMS);

const VARIATION = { A: 0, A2: 0.3, B: 0.6, B2: 0.75 };

/**
 * Per-bar plan for a loop of `bars` bars: [{ section, variation, fill }].
 * One bar has no room for form; two bars are an A and an answer; four and
 * eight follow the form, the eighth bar carrying the bigger fill.
 */
export function phrasePlan(bars, formId = "AAAB") {
  const form = FORMS[formId] || FORMS.AAAB;
  if (bars <= 1) return [{ section: "A", variation: 0, fill: false }];
  if (bars === 2) {
    const last = formId === "static" ? "A" : form.plan[3];
    return [
      { section: "A", variation: 0, fill: false },
      { section: last, variation: VARIATION[last] ?? 0, fill: formId !== "static" }
    ];
  }
  const out = [];
  for (let b = 0; b < bars; b++) {
    const section = form.plan[b % 4];
    const phraseEnd = b % 4 === 3;
    const last = b === bars - 1;
    let variation = VARIATION[section] ?? 0;
    if (last && bars > 4 && formId !== "static") variation = Math.min(1, variation + 0.2);
    out.push({ section, variation, fill: formId !== "static" && phraseEnd });
  }
  return out;
}
