// The ruleset: the theory that governs how samples are built.
//
// The generator draws candidates and keeps the one these rules score best;
// the page shows every rule's verdict as the "Theory check". Each rule reads
// a view of a sample (below), returns 0..1 or null (nothing to judge), and
// says why. Strictness (0 free .. 1 strict) weights the harmony rules and
// raises their pass mark: free lets a happy accident through, strict wants
// textbook.
//
// The view (built by the engine from a recipe and its references' analyses):
//   meter, stepsPerBar, stepsPerBeat, bars,
//   key: { tonic, scale },
//   timeline: [{ startBeat, beats, chord }]       the progression on the beats
//   progressionId?: a PROGRESSIONS id, when the chords are a named one unedited
//   groove: a GROOVES entry,
//   form: [{ section, variation, fill }]          one per bar
//   layers: [{
//     id, technique, sourceKey?, transpose, band: [hpHz, lpHz], gainDb,
//     voicings?: [midi[]]                         stabs and pads, one per chord
//     events: [{ step, len, vel, semis,           step = 16ths from the start
//                chroma?, bassPc?,                the slice's own, before semis
//                pitches?,                        sounding MIDI notes, after semis
//                slice?, onsetDist?, crossesChange? }]
//   }]

import { PROGRESSIONS, chordAt, chordChanges, chordPcs, progressionPlausibility } from "./harmony.js";
import { chordFit, chromaClash, chromaOfPcs } from "./consonance.js";
import { compatibility } from "./keymatch.js";
import { pcOf, rotateChroma } from "./pitch.js";
import { metricWeights, syncopationNorm } from "./rhythm.js";
import { inScale } from "./scales.js";

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const mean = (list) => (list.length ? list.reduce((s, v) => s + v, 0) / list.length : null);
const smooth = (x, lo, hi) => clamp01((x - lo) / (hi - lo));
const RHYTHMIC = new Set(["chop", "stutter", "stab", "flip", "loop"]);

const beatOf = (view, step) => step / view.stepsPerBeat;
const chordAtStep = (view, step) => chordAt(view.timeline, beatOf(view, step));

/** What a layer's event sounds like as a 12-bin chroma (after its pitch shift). */
function eventChroma(ev) {
  if (ev.pitches?.length) return chromaOfPcs(ev.pitches);
  if (ev.chroma) return rotateChroma(ev.chroma, ev.semis || 0);
  return null;
}

// Calibration for the clash rule: a triad against itself scores 1, against
// the triad a semitone up scores 0.
const TRIAD = chromaOfPcs([0, 4, 7]);
const CLASH_SELF = chromaClash(TRIAD, TRIAD);
const CLASH_SEMI = chromaClash(TRIAD, chromaOfPcs([1, 5, 8]));

// Events per bar that suit each technique.
const DENSITY = { chop: [4, 16], stutter: [6, 32], stab: [1, 8], flip: [2, 12], loop: [1, 4] };
// Level (dB) a layer should sit at, relative to the lead.
const LEVELS = { texture: [-12, -3], stab: [-9, 0], flip: [-9, 0], stutter: [-8, 0], chop: [-6, 0], loop: [-6, 0] };

export const RULES = [
  {
    id: "H1",
    group: "harmony",
    label: "In key",
    explain: "Every layer's source is moved into the target key (relative keys count as the same key).",
    score(view) {
      const scores = [];
      const off = [];
      for (const layer of view.layers) {
        if (!layer.sourceKey) continue;
        const moved = { ...layer.sourceKey, tonic: pcOf(layer.sourceKey.tonic + (layer.transpose || 0)) };
        const s = compatibility(moved, view.key);
        scores.push(s);
        if (s < 0.85) off.push(layer.id);
      }
      return { score: mean(scores), detail: off.length ? `${off.join(", ")} sit outside the key` : "every layer is in key" };
    }
  },
  {
    id: "H2",
    group: "harmony",
    label: "Fits the chords",
    explain: "Each slice matches the chord of the bar it plays in, after its transposition.",
    score(view) {
      let sum = 0;
      let weight = 0;
      let good = 0;
      let count = 0;
      for (const layer of view.layers) {
        for (const ev of layer.events) {
          if (!ev.chroma || ev.pitches?.length) continue;
          const chord = chordAtStep(view, ev.step);
          if (!chord) continue;
          const fit = chordFit(rotateChroma(ev.chroma, ev.semis || 0), chord);
          const w = Math.max(1, ev.len || 1);
          sum += smooth(fit, 0.3, 0.75) * w;
          weight += w;
          count++;
          if (fit >= 0.6) good++;
        }
      }
      if (!weight) return { score: null, detail: "no slices with harmony to judge" };
      return { score: sum / weight, detail: `${Math.round((100 * good) / count)}% of slices fit their chord` };
    }
  },
  {
    id: "H3",
    group: "harmony",
    label: "Chord tones on strong beats",
    explain: "Pitched notes on beats are chord tones; other notes sit between beats and resolve by step.",
    score(view) {
      const weights = metricWeights(view.meter);
      const beatLevel = weights[view.stepsPerBeat] ?? 3;
      const scores = [];
      for (const layer of view.layers) {
        const pitched = layer.events.filter((e) => e.pitches?.length);
        pitched.forEach((ev, i) => {
          const chord = chordAtStep(view, ev.step);
          if (!chord) return;
          const tones = new Set(chordPcs(chord));
          const strong = weights[ev.step % view.stepsPerBar] >= beatLevel;
          const inChord = ev.pitches.filter((m) => tones.has(pcOf(m))).length / ev.pitches.length;
          if (strong || inChord === 1) return scores.push(inChord);
          const next = pitched[(i + 1) % pitched.length];
          const resolves = ev.pitches.every((m) => tones.has(pcOf(m)) || next?.pitches.some((n) => Math.abs(n - m) <= 2 && n !== m));
          scores.push(resolves ? 1 : ev.pitches.every((m) => inScale(m, view.key)) ? 0.5 : 0);
        });
      }
      const s = mean(scores);
      return { score: s, detail: s === null ? "no pitched notes" : `${Math.round(100 * s)}% of pitched notes placed well` };
    }
  },
  {
    id: "H4",
    group: "harmony",
    label: "Root in the bass",
    explain: "Where the chord changes, the lowest sound carries the chord's root (an inversion counts for half). A flipped melody isn't the bass.",
    score(view) {
      const scores = [];
      for (const seg of view.timeline) {
        const from = Math.round(seg.startBeat * view.stepsPerBeat);
        const to = from + view.stepsPerBeat;
        let bass = null;
        for (const layer of view.layers) {
          // A flipped melody is a top line, not the bass.
          if (layer.technique === "flip") continue;
          const ev = layer.events.find((e) => e.step >= from && e.step < to && (e.bassPc !== undefined || e.pitches?.length));
          if (!ev) continue;
          const pc = ev.pitches?.length ? pcOf(Math.min(...ev.pitches)) : pcOf(ev.bassPc + (ev.semis || 0));
          const low = ev.pitches?.length ? Math.min(...ev.pitches) : 36;
          if (!bass || low < bass.low) bass = { pc, low };
        }
        if (!bass) continue;
        scores.push(bass.pc === seg.chord.root ? 1 : chordPcs(seg.chord).includes(bass.pc) ? 0.5 : 0);
      }
      const s = mean(scores);
      return { score: s, detail: s === null ? "no bass to judge" : `root under ${Math.round(100 * s)}% of chord changes` };
    }
  },
  {
    id: "H5",
    group: "harmony",
    label: "Smooth voice leading",
    explain: "Stabs and pads move to the next chord by the smallest steps (common tones held).",
    score(view) {
      const moves = [];
      for (const layer of view.layers) {
        const v = layer.voicings;
        if (!v || v.length < 2) continue;
        for (let i = 0; i < v.length; i++) {
          const a = [...v[i]].sort((x, y) => x - y);
          const b = [...v[(i + 1) % v.length]].sort((x, y) => x - y);
          const n = Math.min(a.length, b.length);
          let d = 0;
          for (let k = 0; k < n; k++) d += Math.abs(a[k] - b[k]);
          moves.push(d / n);
        }
      }
      const m = mean(moves);
      return { score: m === null ? null : clamp01(1 - (m - 2) / 4), detail: m === null ? "no chord voicings" : `voices move ${m.toFixed(1)} semitones on average` };
    }
  },
  {
    id: "H6",
    group: "harmony",
    label: "Progression resolves",
    explain: "Chords move tonic → predominant → dominant and the last chord cadences into the first, so the loop resolves at its seam.",
    score(view) {
      const chords = chordChanges(view.timeline.map((seg) => seg.chord));
      if (!chords.length) return { score: null, detail: "no progression" };
      const romans = chords.map((c) => c.roman || "?").join(" – ");
      // A named progression is idiomatic by definition, even where function
      // grammar undersells it (rock's I–bVII–IV, the minor plagal iv–I), and
      // so are the chords the source record itself plays.
      const named = view.progressionId ? PROGRESSIONS.find((p) => p.id === view.progressionId) : null;
      const s = Math.max(progressionPlausibility(chords, view.key), named || view.progressionFromSource ? 0.8 : 0);
      return { score: s, detail: named ? `${romans} (${named.label})` : view.progressionFromSource ? `${romans} (the source's own chords)` : romans };
    }
  },
  {
    id: "H7",
    group: "harmony",
    label: "Layers don't clash",
    explain: "No sustained semitone or tritone rubs between layers sounding together (Sethares roughness).",
    score(view) {
      const totalBeats = view.bars * (view.stepsPerBar / view.stepsPerBeat);
      const clashes = [];
      for (let beat = 0; beat < totalBeats; beat++) {
        const step = beat * view.stepsPerBeat;
        const sounding = view.layers
          .map((layer) => layer.events.find((e) => e.step <= step && e.step + (e.len || 1) > step))
          .map((ev) => (ev ? eventChroma(ev) : null))
          .filter(Boolean);
        for (let i = 0; i < sounding.length; i++) for (let j = i + 1; j < sounding.length; j++) clashes.push(chromaClash(sounding[i], sounding[j]));
      }
      const c = mean(clashes);
      if (c === null) return { score: null, detail: "layers never overlap" };
      return { score: clamp01((CLASH_SEMI - c) / (CLASH_SEMI - CLASH_SELF)), detail: `roughness ${c.toFixed(2)} (a matching triad is ${CLASH_SELF.toFixed(2)})` };
    }
  },
  {
    id: "R1",
    group: "rhythm",
    label: "Downbeats anchored",
    explain: "Every bar starts with a hit in at least one rhythmic layer.",
    score(view) {
      const layers = view.layers.filter((l) => RHYTHMIC.has(l.technique));
      if (!layers.length) return { score: null, detail: "no rhythmic layer" };
      let hit = 0;
      for (let b = 0; b < view.bars; b++) {
        const step = b * view.stepsPerBar;
        if (layers.some((l) => l.events.some((e) => e.step === step))) hit++;
      }
      return { score: hit / view.bars, detail: `${hit} of ${view.bars} downbeats` };
    }
  },
  {
    id: "R2",
    group: "rhythm",
    label: "Syncopation suits the groove",
    explain: "Off-beat emphasis (Longuet-Higgins & Lee) sits in the range the groove calls for.",
    score(view) {
      const weights = metricWeights(view.meter);
      const [lo, hi] = view.groove?.syncopation || [0, 1];
      const values = [];
      for (const layer of view.layers) {
        if (!RHYTHMIC.has(layer.technique) || layer.technique === "stutter") continue;
        const onsets = new Array(view.bars * view.stepsPerBar).fill(false);
        for (const e of layer.events) if (e.step >= 0 && e.step < onsets.length) onsets[e.step] = true;
        values.push(syncopationNorm(onsets, weights));
      }
      const v = mean(values);
      if (v === null) return { score: null, detail: "no rhythmic layer" };
      const off = v < lo ? lo - v : v > hi ? v - hi : 0;
      return { score: clamp01(1 - off / 0.25), detail: `syncopation ${v.toFixed(2)} (target ${lo}–${hi})` };
    }
  },
  {
    id: "R3",
    group: "rhythm",
    label: "Accents follow the meter",
    explain: "Hits on strong beats are louder than hits between them.",
    score(view) {
      const weights = metricWeights(view.meter);
      const xs = [];
      const ys = [];
      for (const layer of view.layers) {
        if (!RHYTHMIC.has(layer.technique)) continue;
        for (const e of layer.events) {
          xs.push(weights[e.step % view.stepsPerBar]);
          ys.push(e.vel ?? 1);
        }
      }
      if (xs.length < 4) return { score: null, detail: "too few hits" };
      const mx = mean(xs);
      const my = mean(ys);
      let num = 0;
      let dx = 0;
      let dy = 0;
      for (let i = 0; i < xs.length; i++) {
        num += (xs[i] - mx) * (ys[i] - my);
        dx += (xs[i] - mx) ** 2;
        dy += (ys[i] - my) ** 2;
      }
      const r = dx > 0 && dy > 0 ? num / Math.sqrt(dx * dy) : 0;
      return { score: clamp01(0.5 + r), detail: `accent/meter correlation ${r.toFixed(2)}` };
    }
  },
  {
    id: "R4",
    group: "rhythm",
    label: "Phrase has a shape",
    explain: "Bars repeat the rhythm where the form says A and change it where it says answer or fill. (Which slice plays may follow the chords.)",
    score(view) {
      if (view.bars < 2 || !view.form?.length) return { score: null, detail: "one bar has no form" };
      const scores = [];
      for (const layer of view.layers) {
        if (!RHYTHMIC.has(layer.technique)) continue;
        const bar = (b) => new Set(layer.events.filter((e) => Math.floor(e.step / view.stepsPerBar) === b).map((e) => e.step % view.stepsPerBar));
        const first = bar(0);
        for (let b = 1; b < view.bars; b++) {
          const cur = bar(b);
          const union = new Set([...first, ...cur]).size || 1;
          const sim = [...cur].filter((x) => first.has(x)).length / union;
          const plan = view.form[b] || { variation: 0 };
          const want = 1 - plan.variation;
          scores.push(clamp01(1 - Math.abs(sim - want) / 0.6) * (plan.fill && sim > 0.95 ? 0.5 : 1));
        }
      }
      const s = mean(scores);
      return { score: s, detail: s === null ? "no rhythmic layer" : `bars follow the form at ${Math.round(100 * s)}%` };
    }
  },
  {
    id: "R5",
    group: "rhythm",
    label: "Clean slices",
    explain: "Slices start on a transient and never straddle a chord change in the source.",
    score(view) {
      let ok = 0;
      let n = 0;
      for (const layer of view.layers) {
        for (const e of layer.events) {
          if (e.onsetDist === undefined) continue;
          n++;
          if (e.onsetDist <= 0.025 && !e.crossesChange) ok++;
        }
      }
      return { score: n ? ok / n : null, detail: n ? `${ok} of ${n} slices clean` : "no slices" };
    }
  },
  {
    id: "R6",
    group: "rhythm",
    label: "Density suits the technique",
    explain: "Each layer plays as many hits per bar as its technique calls for.",
    score(view) {
      const scores = [];
      const notes = [];
      for (const layer of view.layers) {
        const range = DENSITY[layer.technique];
        if (!range) continue;
        const perBar = layer.events.length / view.bars;
        const off = perBar < range[0] ? (range[0] - perBar) / range[0] : perBar > range[1] ? (perBar - range[1]) / range[1] : 0;
        scores.push(clamp01(1 - off));
        notes.push(`${layer.id} ${perBar.toFixed(1)}/bar`);
      }
      return { score: mean(scores), detail: notes.join(", ") || "nothing to count" };
    }
  },
  {
    id: "A1",
    group: "mix",
    label: "Layers own their bands",
    explain: "Layers sit in different frequency ranges, about an octave apart or more, so they don't mask each other.",
    score(view) {
      const centres = view.layers.filter((l) => l.band).map((l) => Math.log2(Math.sqrt(l.band[0] * l.band[1])));
      if (centres.length < 2) return { score: null, detail: "one layer" };
      const seps = [];
      for (let i = 0; i < centres.length; i++) for (let j = i + 1; j < centres.length; j++) seps.push(clamp01(Math.abs(centres[i] - centres[j]) / 1));
      return { score: mean(seps), detail: `centres ${centres.map((c) => Math.round(2 ** c)).join(", ")} Hz` };
    }
  },
  {
    id: "A2",
    group: "mix",
    label: "Balanced levels",
    explain: "The lead layer is loudest; the others sit under it at the level their role calls for.",
    score(view) {
      if (view.layers.length < 2) return { score: null, detail: "one layer" };
      const lead = view.layers[0].gainDb || 0;
      const ok = view.layers.slice(1).map((l) => {
        const [lo, hi] = LEVELS[l.technique] || [-12, 0];
        const rel = (l.gainDb || 0) - lead;
        return rel >= lo && rel <= hi ? 1 : clamp01(1 - Math.min(Math.abs(rel - lo), Math.abs(rel - hi)) / 6);
      });
      return { score: mean(ok), detail: view.layers.map((l) => `${l.id} ${(l.gainDb || 0).toFixed(0)} dB`).join(", ") };
    }
  }
];

/** How much a rule group counts at a strictness (0..1): harmony counts more the stricter it is. */
export const groupWeight = (group, strictness) => (group === "harmony" ? 0.35 + 1.65 * strictness : group === "rhythm" ? 1 : 0.5);
/** The score a rule needs to pass: harmony's mark rises with strictness. */
export const passMark = (group, strictness) => (group === "harmony" ? 0.45 + 0.35 * strictness : 0.6);

/**
 * Judge a view. Returns { score, rules } where score is the weighted mean of
 * every rule that had something to judge, and each rule reports its score,
 * whether it passes at this strictness, and why.
 */
export function evaluate(view, { strictness = 0.7 } = {}) {
  const s = clamp01(strictness);
  let sum = 0;
  let weight = 0;
  const rules = RULES.map((rule) => {
    let result;
    try {
      result = rule.score(view);
    } catch {
      result = { score: null, detail: "couldn't judge" };
    }
    const score = result.score === null || result.score === undefined || Number.isNaN(result.score) ? null : clamp01(result.score);
    if (score !== null) {
      const w = groupWeight(rule.group, s);
      sum += score * w;
      weight += w;
    }
    return { id: rule.id, group: rule.group, label: rule.label, explain: rule.explain, score, pass: score === null ? null : score >= passMark(rule.group, s), detail: result.detail };
  });
  return { score: weight ? sum / weight : 0, rules };
}
