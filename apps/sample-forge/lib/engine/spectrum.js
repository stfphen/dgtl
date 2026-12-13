// The visualizer's numbers: log-spaced bands over an FFT, and a meter that
// gives the bars a fast rise, a slow fall and peak caps that hang then drop.
// Pure: the page feeds it an AnalyserNode's dB spectrum, the tests feed it arrays.

/**
 * `count` bands spaced evenly in log frequency from minHz to maxHz. Each band
 * is a fractional range of FFT bins [lo, hi) plus its centre frequency.
 */
export function bandEdges(count, { sampleRate, fftSize, minHz = 30, maxHz = 16000 }) {
  const binHz = sampleRate / fftSize;
  const top = Math.min(maxHz, sampleRate / 2);
  const ratio = top / minHz;
  const bands = [];
  for (let i = 0; i < count; i++) {
    const f0 = minHz * ratio ** (i / count);
    const f1 = minHz * ratio ** ((i + 1) / count);
    bands.push({ lo: f0 / binHz, hi: f1 / binHz, hz: Math.sqrt(f0 * f1) });
  }
  return bands;
}

/**
 * Levels 0..1 per band from a dB spectrum (an AnalyserNode's
 * getFloatFrequencyData). A band narrower than a bin reads between bins; a
 * wider one takes its loudest bin. `tilt` lifts the highs by dB per octave
 * above 1 kHz (and lowers the lows below it), because music has far less
 * energy up there and the bars would otherwise lean left.
 */
export function bandLevels(spectrumDb, bands, { minDb = -90, maxDb = -20, tilt = 3 } = {}, out = new Float32Array(bands.length)) {
  const last = spectrumDb.length - 1;
  const at = (bin) => {
    const i = Math.max(0, Math.min(last, Math.floor(bin)));
    const j = Math.min(last, i + 1);
    const f = Math.max(0, Math.min(1, bin - i));
    return spectrumDb[i] * (1 - f) + spectrumDb[j] * f;
  };
  for (let b = 0; b < bands.length; b++) {
    const { lo, hi, hz } = bands[b];
    let db;
    if (hi - lo < 1) {
      db = at((lo + hi) / 2);
    } else {
      db = -Infinity;
      for (let i = Math.floor(lo); i < Math.ceil(hi) && i <= last; i++) db = Math.max(db, spectrumDb[i]);
    }
    // Nothing there stays at zero: the tilt must not lift silence into bars.
    if (!Number.isFinite(db) || db <= minDb) {
      out[b] = 0;
      continue;
    }
    db += tilt * Math.log2(hz / 1000);
    out[b] = Math.max(0, Math.min(1, (db - minDb) / (maxDb - minDb)));
  }
  return out;
}

/**
 * Bar ballistics, by time so they look the same at any frame rate.
 * update(levels, dt) moves each bar toward its level: quickly up (attack),
 * slowly down (release). Each peak cap holds for `hold` seconds, then falls
 * with gravity, and never sits below its bar.
 */
export function makeMeter(count, { attack = 0.025, release = 0.22, hold = 0.45, gravity = 2.2 } = {}) {
  const values = new Float32Array(count);
  const peaks = new Float32Array(count);
  const holds = new Float32Array(count);
  const speeds = new Float32Array(count);
  return {
    values,
    peaks,
    update(levels, dt) {
      const step = Math.max(0, Math.min(0.1, dt));
      const up = 1 - Math.exp(-step / attack);
      const down = 1 - Math.exp(-step / release);
      for (let i = 0; i < count; i++) {
        const target = levels ? levels[i] || 0 : 0;
        values[i] += (target - values[i]) * (target > values[i] ? up : down);
        if (values[i] >= peaks[i]) {
          peaks[i] = values[i];
          holds[i] = hold;
          speeds[i] = 0;
        } else if (holds[i] > 0) {
          holds[i] -= step;
        } else {
          speeds[i] += gravity * step;
          peaks[i] = Math.max(values[i], peaks[i] - speeds[i] * step);
        }
      }
      return this;
    },
    /** True once every bar and cap has settled to the floor. */
    idle(threshold = 0.002) {
      for (let i = 0; i < count; i++) if (values[i] > threshold || peaks[i] > threshold) return false;
      return true;
    }
  };
}
