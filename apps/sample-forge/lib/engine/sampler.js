// The sampler: plays a layer's events (slices, grains, stabs) from its source
// into one stereo buffer, in plain JS. Pitch is varispeed (read faster or
// slower, like a hardware sampler), read with 4-point cubic interpolation.
//
// The buffer is `duration` long plus whatever the last events hang over the
// end. graph.js plays it once per pass; the overhang of one pass lands on the
// start of the next, which is what makes the loop seamless.

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

/** Cubic (Catmull-Rom) read of `data` at fractional index `pos`. */
function readCubic(data, pos) {
  const i = Math.floor(pos);
  const f = pos - i;
  const last = data.length - 1;
  const y0 = data[clamp(i - 1, 0, last)];
  const y1 = data[clamp(i, 0, last)];
  const y2 = data[clamp(i + 1, 0, last)];
  const y3 = data[clamp(i + 2, 0, last)];
  const c1 = 0.5 * (y2 - y0);
  const c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
  const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
  return ((c3 * f + c2) * f + c1) * f + y1;
}

/**
 * events: from plan.js. channels: the source's Float32Arrays (mono or stereo).
 * Returns { channels: [left, right], length } at `sampleRate`.
 */
export function renderEvents(events, channels, sourceRate, sampleRate, duration) {
  const srcL = channels[0];
  const srcR = channels[1] || channels[0];
  const srcLen = srcL.length;
  let end = duration;
  for (const ev of events) end = Math.max(end, ev.start + ev.dur);
  const length = Math.ceil(end * sampleRate) + 1;
  const outL = new Float32Array(length);
  const outR = new Float32Array(length);

  for (const ev of events) {
    const n = Math.round(ev.dur * sampleRate);
    const o0 = Math.round(ev.start * sampleRate);
    if (n <= 1 || o0 >= length) continue;
    const step = (ev.rate * sourceRate) / sampleRate;
    // Backwards: start at the far end of [offset, offset + dur * rate] and walk back.
    const p0 = ev.reverse ? (ev.offset + ev.dur * ev.rate) * sourceRate - 1 : ev.offset * sourceRate;
    const dir = ev.reverse ? -step : step;
    const attack = Math.max(1, Math.round(ev.attack * sampleRate));
    const release = Math.max(1, Math.round(ev.release * sampleRate));
    const pan = clamp(ev.pan || 0, -1, 1);
    const gl = (pan > 0 ? 1 - pan : 1) * ev.gain;
    const gr = (pan < 0 ? 1 + pan : 1) * ev.gain;
    const count = Math.min(n, length - o0);
    for (let i = 0; i < count; i++) {
      const pos = p0 + i * dir;
      if (pos < 0 || pos > srcLen - 1) continue;
      const env = i < attack ? i / attack : i > n - release ? (n - i) / release : 1;
      outL[o0 + i] += readCubic(srcL, pos) * env * gl;
      outR[o0 + i] += readCubic(srcR, pos) * env * gr;
    }
  }
  return { channels: [outL, outR], length };
}
