// In-place radix-2 FFT and a Hann window, cached per size. Enough for the
// analysis pass (onsets, brightness, chroma); nothing here runs per sample at
// render time.

const twiddles = new Map();
const windows = new Map();

function tables(n) {
  let t = twiddles.get(n);
  if (!t) {
    const cos = new Float64Array(n / 2);
    const sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      cos[i] = Math.cos((2 * Math.PI * i) / n);
      sin[i] = -Math.sin((2 * Math.PI * i) / n);
    }
    const rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >>> b) & 1) << (bits - 1 - b);
      rev[i] = r;
    }
    t = { cos, sin, rev };
    twiddles.set(n, t);
  }
  return t;
}

/** Forward FFT of (re, im), both Float64Array of a power-of-two length, in place. */
export function fft(re, im) {
  const n = re.length;
  if (n & (n - 1)) throw new Error("FFT size must be a power of two.");
  const { cos, sin, rev } = tables(n);
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (j > i) {
      let tmp = re[i]; re[i] = re[j]; re[j] = tmp;
      tmp = im[i]; im[i] = im[j]; im[j] = tmp;
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >>> 1;
    const step = (n / size) | 0;
    for (let k = 0; k < half; k++) {
      const wr = cos[k * step];
      const wi = sin[k * step];
      for (let a = k; a < n; a += size) {
        const b = a + half;
        const br = re[b];
        const bi = im[b];
        const xr = br * wr - bi * wi;
        const xi = br * wi + bi * wr;
        const ar = re[a];
        const ai = im[a];
        re[b] = ar - xr;
        im[b] = ai - xi;
        re[a] = ar + xr;
        im[a] = ai + xi;
      }
    }
  }
}

export function hann(n) {
  let w = windows.get(n);
  if (!w) {
    w = new Float64Array(n);
    for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    windows.set(n, w);
  }
  return w;
}

/**
 * Magnitude spectra of `signal`, frame by frame. Calls onFrame(index, mags)
 * with a reused Float64Array of n/2 + 1 bins; copy it if you keep it.
 */
export function stft(signal, n, hop, onFrame) {
  const win = hann(n);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  const mags = new Float64Array(n / 2 + 1);
  const frames = signal.length >= n ? 1 + Math.floor((signal.length - n) / hop) : 0;
  for (let f = 0; f < frames; f++) {
    const start = f * hop;
    for (let i = 0; i < n; i++) {
      re[i] = signal[start + i] * win[i];
      im[i] = 0;
    }
    fft(re, im);
    for (let k = 0; k <= n / 2; k++) mags[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
    onFrame(f, mags);
  }
  return frames;
}
