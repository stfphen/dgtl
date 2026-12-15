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
