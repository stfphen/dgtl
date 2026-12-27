/* When things happen. Every time here is a function of the project alone, so any frame can be
   drawn on its own. Words land when they are said; without a voice they follow each other. */

const plain = (w) => String(w).toLowerCase().replace(/[^a-z0-9.%$]/g, "").replace(/^[.]+|[.]+$/g, "").replace(/[%$]/g, "");

export function sceneEnd(project, i) { return i + 1 < project.scenes.length ? project.scenes[i + 1].at : project.length; }

/** What is said during a scene, as [{t, w}] from the scene's start. */
export function said(project, i) {
  const a = project.scenes[i].at, b = sceneEnd(project, i);
  return (project.words || []).filter((w) => w.t >= a - 0.12 && w.t < b - 0.02).map((w) => ({ t: Math.max(0, w.t - a), w: plain(w.w) }));
}

/** A start time for each on-screen word, seconds from the scene's start. */
export function cueWords(list, heard, kit, dur) {
  const m = kit.motion;
  const last = Math.max(0, dur - 0.5);
  if (!heard.length) return list.map((_, i) => Math.min(last, i * m.stagger));
  const out = [];
  let from = 0, prev = 0;
  for (const w of list) {
    const want = plain(w.text);
    let hit = -1;
    if (want) for (let k = from; k < heard.length; k++) if (heard[k].w === want) { hit = k; break; }
    // A word far ahead is a coincidence, not the next one: take it only if it is near, or it is a figure.
    if (hit >= 0 && (hit - from < 9 || /\d/.test(want))) { from = hit + 1; prev = Math.max(prev, heard[hit].t - m.lead); }
    out.push(Math.min(last, Math.max(0, prev)));
  }
  return out;
}

/** When each item of a list lands: when its figure or its label is said, else spread over the scene. With no voice to
    follow they come one after another, so the time that is left is for reading. sound.py ticks to the same rule. */
export function cueItems(items, heard, kit, dur) {
  const m = kit.motion, n = items.length;
  const even = Math.max(0, dur - Math.min(m.holdMin, dur * 0.45)) / Math.max(1, n);
  const step = heard.length ? even : Math.min(even, m.step);
  let from = 0, prev = -1;
  return items.map((it, i) => {
    if (typeof it.at === "number") return (prev = Math.min(it.at, Math.max(0, dur - 0.4)));
    const wants = [String(it.value ?? ""), ...String(it.label ?? "").split(/\s+/)].map(plain).filter((w) => w.length > 2 || /\d/.test(w));
    let hit = -1;
    for (const w of wants) { hit = heard.findIndex((h, k) => k >= from && h.w === w); if (hit >= 0) break; }
    let t = hit >= 0 ? Math.max(0, heard[hit].t - m.lead) : step * i;
    if (hit >= 0) from = hit + 1;
    t = Math.max(t, prev < 0 ? 0 : prev + 0.1);
    return (prev = Math.min(t, Math.max(0, dur - 0.4)));
  });
}
