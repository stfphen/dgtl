// Synthetic reference tracks with a known tempo, beat offset and key, so the
// analysis and the engine can be checked without shipping audio files.

const mtof = (m) => 440 * 2 ** ((m - 69) / 12);

export const CHORDS = {
  "A min": [[57, 60, 64], [62, 65, 69], [64, 67, 71], [57, 60, 64]],
  "C maj": [[60, 64, 67], [65, 69, 72], [67, 71, 74], [60, 64, 67]],
  "D min": [[62, 65, 69], [67, 70, 74], [69, 72, 76], [62, 65, 69]]
};

/**
 * A drum-and-chords track. Returns { left, right, sampleRate }.
 * Kicks on every beat from `offset`, hats on the off-beats, a chord per bar.
 */
export function synthTrack({ bpm = 100, seconds = 20, offset = 0.2, key = "A min", sampleRate = 44100, seed = 7 } = {}) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const n = Math.round(seconds * sampleRate);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const beat = 60 / bpm;
  const add = (i, l, r = l) => {
    if (i >= 0 && i < n) {
      left[i] += l;
      right[i] += r;
    }
  };
  const chords = CHORDS[key];
  for (let b = 0; offset + b * beat < seconds; b++) {
    const t0 = Math.round((offset + b * beat) * sampleRate);
    for (let i = 0; i < 0.12 * sampleRate; i++) {
      add(t0 + i, 0.6 * rnd() * Math.exp(-i / (0.012 * sampleRate)));
    }
    const hat = Math.round((offset + (b + 0.5) * beat) * sampleRate);
    for (let i = 0; i < 0.03 * sampleRate; i++) add(hat + i, 0.1 * rnd() * Math.exp(-i / (0.006 * sampleRate)));
    const chord = chords[Math.floor(b / 4) % chords.length];
    for (let i = 0; i < beat * sampleRate; i++) {
      let v = 0;
      for (const m of chord) v += Math.sin((2 * Math.PI * mtof(m) * (t0 + i)) / sampleRate);
      add(t0 + i, 0.06 * v, 0.055 * v);
    }
  }
  return { left, right, sampleRate };
}

/** Plain arrays posing as an AudioBuffer, for code that only reads one. */
export function fakeBuffer({ left, right, sampleRate }) {
  return {
    sampleRate,
    length: left.length,
    duration: left.length / sampleRate,
    numberOfChannels: 2,
    getChannelData: (c) => (c === 0 ? left : right)
  };
}

const TRIAD = { maj: [0, 4, 7], min: [0, 3, 7] };

/**
 * A song-shaped mono track for the harmony reading, at 22.05 kHz: a kick on
 * every beat, a sine triad and a bass note per chord, sections with their
 * own progressions and levels, and `pickup` beats of the first section's
 * last chord before the first downbeat. Returns { samples, sampleRate,
 * truth: per-beat { root, quality }, boundaries: section starts in beats }.
 */
export function synthSong({ bpm = 100, offset = 0.15, pickup = 1, sections, sampleRate = 22050, seed = 11 }) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const beat = 60 / bpm;
  const plan = [];
  const first = sections[0].chords;
  for (let i = 0; i < pickup; i++) plan.push({ chord: first[first.length - 1], section: sections[0] });
  const boundaries = [];
  for (const section of sections) {
    boundaries.push(plan.length);
    for (let bar = 0; bar < section.bars; bar++) for (let b = 0; b < 4; b++) plan.push({ chord: section.chords[bar % section.chords.length], section });
  }
  const n = Math.round((offset + (plan.length + 1) * beat) * sampleRate);
  const samples = new Float32Array(n);
  plan.forEach(({ chord: [root, quality], section }, b) => {
    const t0 = Math.round((offset + b * beat) * sampleRate);
    const level = section.level ?? 0.5;
    for (let i = 0; i < 0.08 * sampleRate && t0 + i < n; i++) samples[t0 + i] += 0.25 * level * rnd() * Math.exp(-i / (0.01 * sampleRate));
    const notes = TRIAD[quality].map((iv) => 60 + ((root + iv) % 12) - (root + iv >= 12 ? 0 : 0));
    if (section.bright) notes.push(...notes.map((m) => m + 12));
    const bassHz = mtof(36 + root);
    for (let i = 0; i < beat * sampleRate && t0 + i < n; i++) {
      const t = (t0 + i) / sampleRate;
      let v = 0;
      for (const m of notes) v += Math.sin(2 * Math.PI * mtof(m) * t);
      samples[t0 + i] += level * (0.08 * v + 0.2 * Math.sin(2 * Math.PI * bassHz * t));
    }
  });
  return { samples, sampleRate, truth: plan.map((p) => ({ root: p.chord[0], quality: p.chord[1] })), boundaries };
}

/**
 * Chords, then a melody alone, for the note reading. Four bars of sine triads
 * over a bass and a soft kick, a chord per bar (A min, F maj, C maj, G maj),
 * then two bars of a sine melody with one note per beat. Returns { samples,
 * sampleRate, bpm, offset, truth: per-beat { root, quality } for the chord
 * bars, melody: MIDI per beat for the melody bars, melodyFrom: its first beat }.
 */
export const NOTES_SONG = {
  chords: [[[57, 60, 64], 45, 9, "min"], [[57, 60, 65], 41, 5, "maj"], [[55, 60, 64], 36, 0, "maj"], [[55, 59, 62], 43, 7, "maj"]],
  melody: [76, 74, 72, 69, 67, 69, 72, 76]
};
export function synthNotesSong({ bpm = 100, offset = 0.2, sampleRate = 22050, seed = 5 } = {}) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const beat = 60 / bpm;
  const chordBeats = NOTES_SONG.chords.length * 4;
  const beats = chordBeats + NOTES_SONG.melody.length;
  const n = Math.round((offset + (beats + 1) * beat) * sampleRate);
  const samples = new Float32Array(n);
  const tone = (t0, dur, midis, level) => {
    const a = Math.round(t0 * sampleRate);
    const len = Math.round(dur * sampleRate);
    for (let i = 0; i < len && a + i < n; i++) {
      const env = Math.min(1, i / (0.005 * sampleRate), (len - i) / (0.02 * sampleRate));
      const t = (a + i) / sampleRate;
      let v = 0;
      for (const m of midis) v += Math.sin(2 * Math.PI * mtof(m) * t) + 0.2 * Math.sin(4 * Math.PI * mtof(m) * t);
      samples[a + i] += level * env * v;
    }
  };
  const truth = [];
  for (let b = 0; b < chordBeats; b++) {
    const [triad, bass, root, quality] = NOTES_SONG.chords[Math.floor(b / 4)];
    const t0 = offset + b * beat;
    const k = Math.round(t0 * sampleRate);
    for (let i = 0; i < 0.06 * sampleRate && k + i < n; i++) samples[k + i] += 0.12 * rnd() * Math.exp(-i / (0.008 * sampleRate));
    tone(t0, beat, triad, 0.06);
    tone(t0, beat, [bass], 0.16);
    truth.push({ root, quality });
  }
  NOTES_SONG.melody.forEach((m, i) => tone(offset + (chordBeats + i) * beat, 0.8 * beat, [m], 0.25));
  return { samples, sampleRate, bpm, offset, truth, melody: NOTES_SONG.melody, melodyFrom: chordBeats };
}

/**
 * Basic Pitch in Node on the CPU: TF.js, the model from the package's own
 * files and the decoder. Loaded on demand, so the tests that never run the
 * model never load TF.js.
 */
export async function loadBasicPitch() {
  const { createRequire } = await import("node:module");
  const { readFile } = await import("node:fs/promises");
  const require = createRequire(import.meta.url);
  const tf = require("@tensorflow/tfjs");
  const bp = require("@spotify/basic-pitch");
  const dir = new URL("../node_modules/@spotify/basic-pitch/model/", import.meta.url);
  const json = JSON.parse(await readFile(new URL("model.json", dir), "utf8"));
  const bin = await readFile(new URL("group1-shard1of1.bin", dir));
  const model = await tf.loadGraphModel(
    tf.io.fromMemory({
      modelTopology: json.modelTopology,
      format: json.format,
      generatedBy: json.generatedBy,
      convertedBy: json.convertedBy,
      signature: json.signature,
      weightSpecs: json.weightsManifest.flatMap((m) => m.weights),
      weightData: bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength)
    })
  );
  return { tf, model, decode: { outputToNotesPoly: bp.outputToNotesPoly, noteFramesToTime: bp.noteFramesToTime }, BasicPitch: bp.BasicPitch };
}
