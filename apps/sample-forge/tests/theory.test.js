// lib/theory: the music theory that governs generation. Facts are checked
// against Tonal where Tonal has them, and against the textbook where it
// doesn't.

import assert from "node:assert/strict";
import test from "node:test";

import { Chord, Interval, Key, Scale } from "tonal";

import { makeRng } from "../lib/engine/rng.js";
import {
  FORMS,
  GROOVES,
  IC_ROUGHNESS,
  PROGRESSIONS,
  SCALES,
  STYLES,
  TECHNIQUES,
  TIMELINES,
  bestShiftToFit,
  borrowedChords,
  camelot,
  chordChanges,
  chordFit,
  chordName,
  chordPcs,
  chromaOfPcs,
  compatibility,
  diatonicChords,
  euclid,
  evaluate,
  functionOf,
  generateProgression,
  groupWeight,
  keyShift,
  metricWeights,
  nameOfPcs,
  neoRiemann,
  parseRoman,
  passMark,
  phrasePlan,
  progressionChords,
  progressionOptions,
  progressionPlausibility,
  progressionTimeline,
  romanOf,
  rotateChroma,
  secondaryDominants,
  snapToScale,
  stepDegrees,
  stepTime,
  syncopation,
  syncopationNorm,
  voice,
  voiceLead,
  voiceLeadingDistance
} from "../lib/theory/index.js";

const C = { tonic: 0, scale: "major" };
const Am = { tonic: 9, scale: "minor" };
const names = (chords, flats = false) => chords.map((c) => chordName(c, flats));

test("every scale matches Tonal's interval set", () => {
  for (const [id, scale] of Object.entries(SCALES)) {
    const tonal = Scale.get(`C ${scale.tonal}`);
    assert.ok(!tonal.empty, `Tonal knows ${scale.tonal}`);
    assert.deepEqual(scale.steps, tonal.intervals.map((i) => Interval.semitones(i)), `${id} (${scale.tonal})`);
  }
});

test("scale helpers snap and step by degree", () => {
  assert.equal(snapToScale(1, C), 0); // C# snaps down to C on a tie
  assert.equal(snapToScale(6, C), 5); // F# to F
  assert.equal(snapToScale(10, Am), 9); // Bb to A in A minor (tie goes down)
  assert.equal(stepDegrees(60, 2, C), 64); // C up two degrees is E
  assert.equal(stepDegrees(60, -1, C), 59); // and down one is B
  assert.equal(stepDegrees(57, 7, Am), 69); // an octave of A minor
});

test("diatonic chords match Tonal's keys", () => {
  assert.deepEqual(names(diatonicChords(C, { sevenths: true })), ["Cmaj7", "Dm7", "Em7", "Fmaj7", "G7", "Am7", "Bm7b5"]);
  assert.deepEqual(names(diatonicChords(Am, { sevenths: true })), [...Key.minorKey("A").natural.chords]);
  assert.deepEqual(names(diatonicChords(C)), ["C", "Dm", "Em", "F", "G", "Am", "Bdim"]);
  assert.deepEqual(diatonicChords(C).map((c) => c.roman), ["I", "ii", "iii", "IV", "V", "vi", "vii°"]);
  assert.deepEqual(diatonicChords(Am).map((c) => c.roman), ["i", "ii°", "III", "iv", "v", "VI", "VII"]);
  // Modes read against their family: Dorian's IV is major, its sixth is raised.
  assert.deepEqual(diatonicChords({ tonic: 2, scale: "dorian" }).map((c) => c.roman), ["i", "ii", "III", "IV", "v", "#vi°", "VII"]);
  assert.deepEqual(diatonicChords({ tonic: 9, scale: "harmonicMinor" }, { sevenths: true }).map((c) => c.roman).slice(4), ["V7", "VImaj7", "#vii°7"]);
  // Pentatonic keys borrow their family's seven-note chords.
  assert.equal(diatonicChords({ tonic: 9, scale: "minorPentatonic" }).length, 7);
});

test("roman numerals read and write the same chord", () => {
  assert.deepEqual(parseRoman("bVII", C), { root: 10, quality: "maj", roman: "bVII" });
  assert.deepEqual(parseRoman("iiø7", C), { root: 2, quality: "m7b5", roman: "iiø7" });
  assert.equal(chordName(parseRoman("V7/vi", C)), "E7");
  assert.equal(chordName(parseRoman("V7/V", C)), "D7");
  assert.equal(chordName(parseRoman("VI", Am)), "F");
  for (const p of PROGRESSIONS) {
    const key = p.family === "major" ? C : Am;
    for (const r of p.romans) {
      const chord = parseRoman(r, key);
      assert.ok(chord, `${p.id}: ${r} parses`);
      assert.equal(romanOf(chord, key), r, `${p.id}: ${r} round-trips`);
    }
  }
});

test("chord names agree with Tonal's chord detection", () => {
  for (const chord of [...diatonicChords(C, { sevenths: true }), ...diatonicChords(Am)]) {
    const tonal = Chord.detect(chordPcs(chord).map((pc) => ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"][pc]));
    const ours = chordName(chord);
    assert.ok(tonal.some((t) => t === ours || t === `${ours}M` || t.replace(/M$/, "") === ours), `${ours} in [${tonal}]`);
  }
  assert.equal(nameOfPcs([4, 7, 0]), "CM/E");
});

test("harmonic function: tonic, predominant, dominant", () => {
  const fn = (r, key = C) => functionOf(parseRoman(r, key), key);
  assert.deepEqual(["I", "ii", "iii", "IV", "V", "vi", "vii°"].map((r) => fn(r)), ["T", "PD", "T", "PD", "D", "T", "D"]);
  assert.deepEqual(["i", "iv", "v", "VI", "VII", "bII"].map((r) => fn(r, Am)), ["T", "PD", "D", "PD", "D", "PD"]);
});

test("borrowed chords and secondary dominants", () => {
  assert.deepEqual(names(borrowedChords(C), true), ["Fm", "Ab", "Bb", "Eb", "Gm"]);
  assert.ok(borrowedChords(C).every((c) => c.borrowed));
  assert.deepEqual(names(secondaryDominants(C)), ["A7", "B7", "C7", "D7", "E7"]);
  assert.ok(secondaryDominants(C).every((c) => c.fn === "D"));
});

test("named progressions are in the library and score as idiomatic loops", () => {
  assert.deepEqual(names(progressionChords("axis", C)), ["C", "G", "Am", "F"]);
  assert.deepEqual(names(progressionChords("andalusian", Am)), ["Am", "G", "F", "E"]);
  // A minor progression in a major key is read in the relative minor.
  assert.deepEqual(names(progressionChords("epic-minor", C)), ["Am", "F", "C", "G"]);
  for (const p of PROGRESSIONS) {
    const key = p.family === "major" ? C : Am;
    assert.ok(progressionPlausibility(progressionChords(p.id, key), key) >= 0.4, p.id);
  }
  // Function grammar prefers the cadence to the retrogression.
  const good = ["ii", "V", "I"].map((r) => ({ ...parseRoman(r, C), fn: functionOf(parseRoman(r, C), C) }));
  const bad = ["V", "ii", "iii"].map((r) => ({ ...parseRoman(r, C), fn: functionOf(parseRoman(r, C), C) }));
  assert.ok(progressionPlausibility(good, C) > progressionPlausibility(bad, C) + 0.2);
  assert.equal(chordChanges(progressionChords("jazz-251", C)).length, 3); // the held I merges
});

test("progressions from the other family are read in the scale that shares the key's notes", () => {
  const dDorian = { tonic: 2, scale: "dorian" };
  const gMixo = { tonic: 7, scale: "mixolydian" };
  assert.deepEqual(names(progressionChords("axis", dDorian)), ["C", "G", "Am", "F"]);
  assert.deepEqual(names(progressionChords("deep-house", gMixo)), ["Am7", "Em7"]);
  assert.ok(progressionChords("axis", dDorian).every((c) => !c.borrowed));
  // In its own family a progression is read from the key's tonic.
  assert.deepEqual(names(progressionChords("dorian-vamp", dDorian)), ["Dm7", "G7"]);
  assert.deepEqual(names(progressionChords("mixo-vamp", gMixo)), ["G", "F", "C", "G"]);
  // Pentatonic keys harmonise with their family's seven notes.
  assert.equal(progressionChords("vamp-major", { tonic: 0, scale: "majorPentatonic" })[0].borrowed, false);
});

test("every style offers, for each of its scales, a progression that stays in key from the tonic", () => {
  for (const [id, style] of Object.entries(STYLES)) {
    if (!Array.isArray(style.progressions)) continue;
    for (const [scale] of style.scales) {
      for (const tonic of [0, 4, 9]) {
        const options = progressionOptions({ tonic, scale }, style.progressions.map(([p]) => p));
        assert.equal(options.length, style.progressions.length);
        assert.ok(options.some((o) => o.borrowed === 0 && !o.crossFamily), `${id} in ${scale}: ${options.map((o) => `${o.id}:${o.borrowed}`).join(" ")}`);
      }
    }
  }
});

test("generated progressions start home, cadence into the seam and vary", () => {
  const rng = makeRng(1234);
  for (let i = 0; i < 40; i++) {
    const key = i % 2 ? C : Am;
    const chords = generateProgression(rng.fork(`g${i}`), key, { length: 4, sevenths: i % 3 === 0, colour: 0.2 });
    assert.equal(chords.length, 4);
    assert.equal(chords[0].fn, "T");
    assert.equal(chords[0].root, key.tonic);
    assert.notEqual(chords[3].fn, "T", "the last chord leads back to the tonic");
    assert.ok(new Set(chords.map((c) => `${c.root}:${c.quality}`)).size >= 3, chords.map((c) => c.roman).join(" "));
    for (let j = 1; j < 4; j++) assert.ok(!(chords[j].root === chords[j - 1].root && chords[j].quality === chords[j - 1].quality));
  }
  // Same seed, same progression.
  const a = generateProgression(makeRng(9).fork("p"), C);
  const b = generateProgression(makeRng(9).fork("p"), C);
  assert.deepEqual(a, b);
});

test("progression timelines cover every beat at each harmonic rhythm", () => {
  const chords = progressionChords("axis", C);
  const bar = progressionTimeline(chords, { bars: 4 });
  assert.deepEqual(bar.map((s) => [s.startBeat, s.beats]), [[0, 4], [4, 4], [8, 4], [12, 4]]);
  const two = progressionTimeline(chords, { bars: 4, rhythm: "2bars" });
  assert.deepEqual(names(two.map((s) => s.chord)), ["C", "G"]);
  const half = progressionTimeline(chords, { bars: 4, rhythm: "half" });
  assert.equal(half.length, 8);
  assert.deepEqual(names(half.slice(4).map((s) => s.chord)), ["C", "G", "Am", "F"]); // it cycles
  assert.equal(progressionTimeline(chords, { bars: 2, beatsPerBar: 3 }).reduce((s, x) => s + x.beats, 0), 6);
});

test("voice leading moves the fewest semitones", () => {
  const Cmaj = { root: 0, quality: "maj" };
  const F = { root: 5, quality: "maj" };
  const G7 = { root: 7, quality: "7" };
  const v = voice(Cmaj);
  assert.deepEqual(v, [60, 64, 67]);
  const next = voiceLead(v, F);
  assert.deepEqual(next, [60, 65, 69]); // C holds, E->F, G->A
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(next[i] - v[i]) <= 2);
  // Three voices on a seventh chord keep the third and seventh.
  const g = voiceLead(v, G7);
  assert.ok(g.map((m) => m % 12).includes(11) && g.map((m) => m % 12).includes(5), String(g));
  assert.ok(voiceLeadingDistance(v, g) <= 4);
  assert.equal(voiceLeadingDistance([60, 64, 67], [60, 64, 67]), 0);
});

test("Neo-Riemannian P, L and R", () => {
  const Cmaj = { root: 0, quality: "maj" };
  assert.equal(chordName(neoRiemann(Cmaj, "P")), "Cm");
  assert.equal(chordName(neoRiemann(Cmaj, "L")), "Em");
  assert.equal(chordName(neoRiemann(Cmaj, "R")), "Am");
  for (const op of ["P", "L", "R"]) assert.deepEqual(neoRiemann(neoRiemann(Cmaj, op), op), Cmaj, `${op} is an involution`);
  assert.equal(neoRiemann({ root: 0, quality: "7" }, "P"), null);
});

test("roughness ranks intervals the way the ear does", () => {
  const [unison, m2, M2, , M3, P4, , P5] = IC_ROUGHNESS;
  assert.equal(unison, 0);
  assert.equal(m2, 1);
  assert.ok(P5 < M3 && M3 < M2 && M2 < m2, IC_ROUGHNESS.map((r) => r.toFixed(2)).join(" "));
  assert.ok(P4 < M3);
});

test("chord fit and the shift that fits best", () => {
  const cTriad = chromaOfPcs([0, 4, 7]);
  assert.ok(chordFit(cTriad, { root: 0, quality: "maj" }) >= 0.9);
  const amFit = chordFit(cTriad, { root: 9, quality: "min" });
  assert.ok(amFit > 0.35 && amFit < 0.75, `Am ${amFit}`); // shares C and E
  assert.ok(chordFit(cTriad, { root: 1, quality: "maj" }) < 0.2);
  assert.ok(chordFit(cTriad, { root: 2, quality: "min" }) < chordFit(cTriad, { root: 9, quality: "min" }));
  // A D major slice moves up two semitones to sit on E major.
  assert.equal(bestShiftToFit(chromaOfPcs([2, 6, 9]), { root: 4, quality: "maj" }).shift, 2);
  assert.equal(bestShiftToFit(cTriad, { root: 0, quality: "maj" }).shift, 0);
  assert.deepEqual(rotateChroma(chromaOfPcs([0]), 2), chromaOfPcs([2]));
});

test("Camelot codes, key compatibility and key shifts", () => {
  assert.equal(camelot(C), "8B");
  assert.equal(camelot(Am), "8A");
  assert.equal(camelot({ tonic: 4, scale: "major" }), "12B");
  assert.equal(camelot({ tonic: 6, scale: "minor" }), "11A");
  assert.equal(camelot({ tonic: 2, scale: "dorian" }), "8A"); // D Dorian shares C major's notes
  assert.equal(camelot({ tonic: 9, scale: "harmonicMinor" }), "8A");
  assert.equal(keyShift({ tonic: 2, scale: "dorian" }, C), 0);
  assert.equal(keyShift(C, { tonic: 7, scale: "mixolydian" }), 0);
  assert.equal(compatibility(C, Am), 1);
  assert.equal(compatibility(C, { tonic: 7, scale: "major" }), 0.85);
  assert.equal(compatibility(C, { tonic: 0, scale: "minor" }), 0.7);
  assert.ok(compatibility(C, { tonic: 6, scale: "major" }) < 0.2);
  assert.equal(keyShift(Am, C), 0); // relatives need no shift
  assert.equal(keyShift({ tonic: 2, scale: "major" }, C), -2);
  assert.equal(keyShift({ tonic: 2, scale: "major", confidence: 0.1 }, C), 0); // unsure keys stay put
});

test("metric weights, Euclid and the timeline catalogue", () => {
  assert.deepEqual(metricWeights("4/4"), [5, 1, 2, 1, 3, 1, 2, 1, 4, 1, 2, 1, 3, 1, 2, 1]);
  assert.deepEqual(metricWeights("3/4"), [4, 1, 2, 1, 3, 1, 2, 1, 3, 1, 2, 1]);
  assert.equal(metricWeights("6/8")[6], 3);
  const fmt = (p) => p.map((x) => (x ? "x" : ".")).join("");
  assert.equal(fmt(euclid(3, 8)), "x..x..x.");
  assert.equal(fmt(euclid(5, 8)), "x.xx.xx.");
  assert.equal(fmt(euclid(4, 16)), "x...x...x...x...");
  assert.equal(fmt(euclid(3, 8, 1)), "..x..x.x");
  assert.equal(fmt(euclid(0, 4)) + fmt(euclid(4, 4)), "....xxxx");
  assert.equal(fmt(TIMELINES.tresillo.steps).slice(0, 8), fmt(euclid(3, 8)));
  assert.equal(fmt(TIMELINES.cinquillo.steps).slice(0, 8), fmt(euclid(5, 8)));
  for (const [id, t] of Object.entries(TIMELINES)) assert.equal(t.steps.length, 16, id);
});

test("syncopation: on the beat is zero, off the beat is more", () => {
  const w = metricWeights("4/4");
  assert.equal(syncopation(TIMELINES.fourFloor.steps, w), 0);
  assert.ok(syncopation(TIMELINES.offbeat.steps, w) > syncopation(TIMELINES.backbeat.steps, w));
  assert.ok(syncopationNorm(TIMELINES.rumbaClave.steps, w) > syncopationNorm(TIMELINES.sonClave.steps, w));
  assert.ok(syncopationNorm(TIMELINES.offbeat.steps, w) <= 1);
});

test("swing pushes the off-step late and leaves the beat alone", () => {
  const d = 0.1; // seconds per 16th
  assert.equal(stepTime(0, d, GROOVES.straight), 0);
  assert.ok(Math.abs(stepTime(1, d, GROOVES.straight) - 0.1) < 1e-9);
  assert.ok(Math.abs(stepTime(1, d, GROOVES.boombap) - 0.112) < 1e-9); // 56% of a 0.2 s pair
  assert.ok(Math.abs(stepTime(2, d, GROOVES.boombap) - 0.2) < 1e-9);
  // The shuffle swings 8ths: the "and" lands two-thirds through the beat.
  assert.ok(Math.abs(stepTime(2, d, GROOVES.shuffle) - (0.4 * 2) / 3) < 1e-9);
  assert.ok(Math.abs(stepTime(4, d, GROOVES.shuffle) - 0.4) < 1e-9);
  // Dilla timing is late on the offbeats, within 26 ms.
  const late = stepTime(3, d, GROOVES.dilla) - stepTime(3, d, { ...GROOVES.dilla, micro: new Array(16).fill(0) });
  assert.ok(late > 0 && late <= 0.026);
  for (const [id, g] of Object.entries(GROOVES)) {
    assert.equal(g.accents.length, 16, id);
    assert.ok(g.swing >= 0.5 && g.swing <= 0.7, id);
  }
});

test("phrase plans give 4-bar phrases an answer and a fill", () => {
  const plan = phrasePlan(4, "AAAB");
  assert.deepEqual(plan.map((b) => b.section), ["A", "A", "A2", "B"]);
  assert.deepEqual(plan.map((b) => b.fill), [false, false, false, true]);
  assert.equal(plan[0].variation, 0);
  const eight = phrasePlan(8, "ABAB");
  assert.deepEqual(eight.filter((b) => b.fill).length, 2);
  assert.ok(eight[7].variation > eight[3].variation);
  assert.ok(phrasePlan(4, "static").every((b) => b.variation === 0 && !b.fill));
  assert.equal(phrasePlan(1).length, 1);
  assert.equal(phrasePlan(2, "AAAB")[1].fill, true);
  for (const id of Object.keys(FORMS)) assert.equal(phrasePlan(4, id).length, 4);
});

test("every style preset refers to things that exist", () => {
  const progIds = new Set(PROGRESSIONS.map((p) => p.id));
  for (const [id, s] of Object.entries(STYLES)) {
    assert.ok(GROOVES[s.groove], `${id}: groove ${s.groove}`);
    assert.ok(FORMS[s.form], `${id}: form ${s.form}`);
    for (const t of s.layers) assert.ok(TECHNIQUES[t], `${id}: technique ${t}`);
    if (s.scales) for (const [scale] of s.scales) assert.ok(SCALES[scale], `${id}: scale ${scale}`);
    if (Array.isArray(s.progressions)) for (const [p] of s.progressions) assert.ok(progIds.has(p), `${id}: progression ${p}`);
    if (s.tempo) assert.ok(s.tempo[0] >= 60 && s.tempo[1] <= 180 && s.tempo[0] <= s.tempo[1], `${id}: tempo`);
    assert.ok([1, 2, 4, 8].includes(s.bars), `${id}: bars`);
  }
});

// A small, plausible view of a two-layer sample: a chop layer and a stab
// layer over I–V–vi–IV in C, 4 bars of 4/4.
function makeView({ fitting = true, clashing = false } = {}) {
  const chords = progressionChords("axis", C);
  const timeline = progressionTimeline(chords, { bars: 4 });
  const weights = metricWeights("4/4");
  const chopEvents = [];
  const stabEvents = [];
  let prev = null;
  const voicings = [];
  timeline.forEach((seg, bar) => {
    const chord = fitting ? seg.chord : { root: (seg.chord.root + 1) % 12, quality: seg.chord.quality };
    const chroma = chromaOfPcs(chordPcs(chord));
    for (const s of [0, 3, 6, 8, 10, 12, 14]) {
      const step = bar * 16 + s;
      chopEvents.push({ step, len: 2, vel: 0.5 + 0.1 * weights[s], semis: 0, chroma, bassPc: chord.root, slice: s % 4, onsetDist: 0.01, crossesChange: false });
    }
    const v = prev ? voiceLead(prev, seg.chord) : voice(seg.chord);
    voicings.push(v);
    prev = v;
    const pitches = clashing ? v.map((m) => m + 1) : v;
    stabEvents.push({ step: bar * 16, len: 4, vel: 1, semis: 0, pitches });
    stabEvents.push({ step: bar * 16 + 10, len: 2, vel: 0.7, semis: 0, pitches });
  });
  return {
    meter: "4/4",
    stepsPerBar: 16,
    stepsPerBeat: 4,
    bars: 4,
    key: C,
    timeline,
    progressionId: "axis",
    groove: GROOVES.boombap,
    form: phrasePlan(4, "static"),
    layers: [
      { id: "L1", technique: "chop", sourceKey: C, transpose: 0, band: [80, 1200], gainDb: 0, events: chopEvents },
      { id: "L2", technique: "stab", sourceKey: Am, transpose: 0, band: [800, 9000], gainDb: -4, voicings, events: stabEvents }
    ]
  };
}

test("the ruleset scores a well-built sample above a clashing one", () => {
  const good = evaluate(makeView(), { strictness: 0.8 });
  const offChord = evaluate(makeView({ fitting: false }), { strictness: 0.8 }); // chops a semitone off the chords
  const offStab = evaluate(makeView({ clashing: true }), { strictness: 0.8 }); // stabs a semitone off
  const rule = (res, id) => res.rules.find((r) => r.id === id);
  for (const id of ["H1", "H2", "H3", "H4", "H5", "H6", "H7", "R1", "R3", "R5", "A1"]) assert.equal(rule(good, id).pass, true, `${id}: ${rule(good, id).detail}`);
  for (const bad of [offChord, offStab]) {
    assert.ok(good.score > bad.score + 0.1, `${good.score.toFixed(2)} vs ${bad.score.toFixed(2)}`);
    assert.ok(rule(bad, "H7").score < rule(good, "H7").score - 0.3, "the layers rub against each other");
  }
  assert.equal(rule(offChord, "H2").pass, false);
  assert.equal(rule(offChord, "H4").pass, false);
  assert.equal(rule(offStab, "H2").pass, true);
  assert.equal(rule(offStab, "H3").pass, false);
  // Every rule explains itself.
  for (const r of good.rules) {
    assert.ok(r.label && r.explain && typeof r.detail === "string", r.id);
    assert.ok(r.score === null || (r.score >= 0 && r.score <= 1), r.id);
  }
});

test("strictness weights harmony and raises its pass mark", () => {
  const bad = makeView({ fitting: false });
  const free = evaluate(bad, { strictness: 0 });
  const strict = evaluate(bad, { strictness: 1 });
  assert.ok(free.score > strict.score, `${free.score.toFixed(2)} vs ${strict.score.toFixed(2)}`);
  const h2 = (res) => res.rules.find((r) => r.id === "H2");
  assert.equal(h2(free).score, h2(strict).score); // strictness changes the verdict, never the measurement
  // Every verdict is the rule's score against the pass mark at that strictness.
  for (const s of [0, 0.5, 1]) {
    for (const r of evaluate(bad, { strictness: s }).rules) if (r.score !== null) assert.equal(r.pass, r.score >= passMark(r.group, s), `${r.id} at ${s}`);
  }
  // A borderline harmony score (0.6) passes when free and fails when strict.
  assert.ok(0.6 >= passMark("harmony", 0) && 0.6 < passMark("harmony", 1));
  assert.ok(groupWeight("harmony", 1) > groupWeight("rhythm", 1) && groupWeight("harmony", 0) < groupWeight("rhythm", 0));
  assert.equal(passMark("rhythm", 0), passMark("rhythm", 1));
});

test("rules with nothing to judge say so instead of guessing", () => {
  const empty = { meter: "4/4", stepsPerBar: 16, stepsPerBeat: 4, bars: 1, key: C, timeline: [], groove: GROOVES.straight, form: phrasePlan(1), layers: [] };
  const res = evaluate(empty);
  assert.ok(res.rules.every((r) => r.score === null && r.pass === null));
  assert.equal(res.score, 0);
});
