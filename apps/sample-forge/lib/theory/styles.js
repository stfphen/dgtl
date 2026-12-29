// Style presets: data only. A style fills every Design control as a starting
// point (tempo, groove, scale, progressions, harmonic rhythm, techniques,
// sound character, strictness); the person changes anything after.
//
// Techniques are how a layer cuts its source; character is the sound's
// colour. The old moods mixed the two (Chop and Glitch are techniques, Dusty
// and Haze are colours), which is why they're separate here.

export const TECHNIQUES = {
  chop: { label: "Chop", blurb: "Slices on the grid, re-sequenced, each bar's slices chosen to fit its chord." },
  flip: { label: "Flip", blurb: "Note-clear slices re-pitched into a melody on the chords." },
  stutter: { label: "Stutter", blurb: "Rolls and retriggers on weak beats and in fills." },
  texture: { label: "Texture", blurb: "A granular pad from a sustained passage that follows the chords." },
  stab: { label: "Stabs", blurb: "One hit pitched into chords, voice-led, on a groove rhythm." },
  loop: { label: "Loop", blurb: "A straight, bar-aligned loop moved into the key." }
};
export const TECHNIQUE_IDS = Object.keys(TECHNIQUES);

export const CHARACTERS = {
  clean: { label: "Clean", blurb: "No colour: the source as cut." },
  dusty: { label: "Dusty", blurb: "Tape wobble, saturation, soft top end and vinyl hiss." },
  haze: { label: "Haze", blurb: "Long reverb, chorus and a darker top." },
  air: { label: "Air", blurb: "Lifted highs, octave shimmer and long echoes." },
  dark: { label: "Dark", blurb: "Low-passed and weighty." },
  glitch: { label: "Glitch", blurb: "Bit-crush, gating and stutter." }
};
export const CHARACTER_IDS = Object.keys(CHARACTERS);

/**
 * tempo: [min, max] BPM. scales / progressions: [[id, weight]].
 * harmonicRhythm: "bar" | "2bars" | "half". sevenths: chance of seventh
 * chords when a progression is generated. colour: chance of a borrowed chord.
 */
export const STYLES = {
  source: {
    label: "From source",
    blurb: "The section's own tempo, key and chords, cut cleanly.",
    tempo: null,
    groove: "straight",
    humanize: 0.15,
    scales: null,
    progressions: "follow",
    harmonicRhythm: "bar",
    sevenths: 0.3,
    colour: 0,
    layers: ["chop", "texture"],
    character: { id: "clean", amount: 0.2 },
    form: "AAAB",
    strictness: 0.6,
    bars: 4
  },
  lofi: {
    label: "Lo-fi",
    blurb: "Jazzy sevenths, lazy swing, dusty tape.",
    tempo: [70, 90],
    groove: "dilla",
    humanize: 0.45,
    scales: [["major", 2], ["dorian", 1.5], ["minor", 1]],
    progressions: [["lofi-1625", 2], ["jazz-251", 1.5], ["neo-soul", 1], ["royal-road", 1], ["minor-soul", 1], ["dorian-vamp", 1]],
    harmonicRhythm: "bar",
    sevenths: 0.9,
    colour: 0.15,
    layers: ["chop", "texture", "stab"],
    character: { id: "dusty", amount: 0.6 },
    form: "AAAB",
    strictness: 0.75,
    bars: 4
  },
  boombap: {
    label: "Boom bap",
    blurb: "Chopped soul on an MPC swing, hard backbeat.",
    tempo: [86, 96],
    groove: "boombap",
    humanize: 0.25,
    scales: [["minor", 2], ["dorian", 1], ["major", 0.6]],
    progressions: [["minor-soul", 2], ["trap-two", 1], ["minor-cadence", 1], ["lofi-1625", 0.6], ["dark-descent", 0.6], ["dorian-vamp", 0.6]],
    harmonicRhythm: "bar",
    sevenths: 0.6,
    colour: 0.1,
    layers: ["chop", "stab"],
    character: { id: "dusty", amount: 0.3 },
    form: "AAAB",
    strictness: 0.7,
    bars: 2
  },
  trap: {
    label: "Trap",
    blurb: "Dark minor, half-time, rolling stutters.",
    tempo: [130, 150],
    groove: "trap",
    humanize: 0.05,
    scales: [["minor", 2], ["phrygian", 1.2], ["harmonicMinor", 1]],
    progressions: [["trap-two", 2], ["epic-minor", 1], ["phrygian", 1], ["dark-descent", 1]],
    harmonicRhythm: "2bars",
    sevenths: 0.1,
    colour: 0.1,
    layers: ["texture", "stutter", "stab"],
    character: { id: "dark", amount: 0.5 },
    form: "AAAB",
    strictness: 0.7,
    bars: 4
  },
  drill: {
    label: "Drill",
    blurb: "Harmonic minor, sliding half-time, tension.",
    tempo: [138, 146],
    groove: "halftime",
    humanize: 0.08,
    scales: [["harmonicMinor", 2], ["minor", 1], ["phrygian", 1]],
    progressions: [["drill", 2], ["andalusian", 1], ["phrygian", 1], ["trap-two", 0.6]],
    harmonicRhythm: "bar",
    sevenths: 0,
    colour: 0.05,
    layers: ["stab", "texture", "stutter"],
    character: { id: "dark", amount: 0.4 },
    form: "AAAB",
    strictness: 0.75,
    bars: 4
  },
  house: {
    label: "House",
    blurb: "Offbeat chord stabs, four-on-the-floor bounce.",
    tempo: [120, 126],
    groove: "house",
    humanize: 0.1,
    scales: [["minor", 1.5], ["dorian", 1.2], ["major", 1], ["mixolydian", 0.6]],
    progressions: [["deep-house", 1.5], ["sensitive", 1], ["dorian-vamp", 1], ["vamp-minor", 1], ["mixo-vamp", 0.6]],
    harmonicRhythm: "bar",
    sevenths: 0.8,
    colour: 0.1,
    layers: ["chop", "stab"],
    character: { id: "air", amount: 0.3 },
    form: "AAAB",
    strictness: 0.7,
    bars: 4
  },
  ukg: {
    label: "UK garage",
    blurb: "Shuffled 2-step, minor ninths, chopped vocals.",
    tempo: [130, 134],
    groove: "twostep",
    humanize: 0.12,
    scales: [["minor", 2], ["dorian", 1]],
    progressions: [["ukg-minor", 2], ["sensitive", 1], ["royal-road", 1], ["deep-house", 1]],
    harmonicRhythm: "bar",
    sevenths: 0.9,
    colour: 0.1,
    layers: ["chop", "stab", "stutter"],
    character: { id: "clean", amount: 0.2 },
    form: "ABAB",
    strictness: 0.7,
    bars: 4
  },
  neosoul: {
    label: "Neo-soul",
    blurb: "Extended chords, Dorian colour, behind-the-beat feel.",
    tempo: [76, 92],
    groove: "dilla",
    humanize: 0.35,
    scales: [["dorian", 2], ["major", 1.5], ["minor", 0.6]],
    progressions: [["neo-soul", 2], ["jazz-251", 1.5], ["dorian-vamp", 1.5], ["royal-road", 1], ["minor-soul", 0.8]],
    harmonicRhythm: "bar",
    sevenths: 1,
    colour: 0.2,
    layers: ["chop", "flip", "stab"],
    character: { id: "dusty", amount: 0.25 },
    form: "AAAB",
    strictness: 0.8,
    bars: 4
  },
  ambient: {
    label: "Ambient",
    blurb: "Slow, wide pads on Lydian and major-seventh colour.",
    tempo: [60, 80],
    groove: "free",
    humanize: 0.2,
    scales: [["lydian", 2], ["major", 1.5], ["majorPentatonic", 1], ["dorian", 0.8]],
    progressions: [["lydian-float", 2], ["vamp-major", 1.5], ["gospel-plagal", 1], ["dorian-vamp", 0.8], ["vamp-minor", 0.6]],
    harmonicRhythm: "2bars",
    sevenths: 1,
    colour: 0.25,
    layers: ["texture", "texture", "flip"],
    character: { id: "haze", amount: 0.7 },
    form: "static",
    strictness: 0.85,
    bars: 4
  },
  cinematic: {
    label: "Cinematic",
    blurb: "Epic minor progressions, borrowed chords, big space.",
    tempo: [70, 100],
    groove: "halftime",
    humanize: 0.1,
    scales: [["minor", 2], ["harmonicMinor", 1], ["phrygian", 0.6]],
    progressions: [["epic-minor", 2], ["andalusian", 1.5], ["dark-descent", 1], ["gospel-plagal", 0.6], ["drill", 0.6], ["phrygian", 0.6]],
    harmonicRhythm: "bar",
    sevenths: 0.2,
    colour: 0.3,
    layers: ["texture", "stab", "chop"],
    character: { id: "haze", amount: 0.5 },
    form: "AAAB",
    strictness: 0.8,
    bars: 4
  },
  glitch: {
    label: "Glitch",
    blurb: "Stutters, gates and crush on a tight grid.",
    tempo: [90, 160],
    groove: "straight",
    humanize: 0,
    scales: [["minor", 1.5], ["phrygian", 1], ["minorPentatonic", 1]],
    progressions: [["vamp-minor", 1.5], ["trap-two", 1], ["phrygian", 1]],
    harmonicRhythm: "2bars",
    sevenths: 0.3,
    colour: 0.2,
    layers: ["stutter", "chop", "texture"],
    character: { id: "glitch", amount: 0.6 },
    form: "ABAB",
    strictness: 0.5,
    bars: 2
  }
};
export const STYLE_IDS = Object.keys(STYLES);
