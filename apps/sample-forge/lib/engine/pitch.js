// Runs Spotify's Basic Pitch note-transcription model (Apache-2.0,
// github.com/spotify/basic-pitch-ts) over mono audio at 22.05 kHz.
//
// The windowing is Basic Pitch's own (2 s windows, 30 overlapping frames,
// 15 trimmed from each edge, the same output length), rewritten for two
// reasons:
// - it reads each window back synchronously. TF.js's async readback polls with
//   timers, and WebKit slows timers on a hidden page to about one a second, so
//   a transcription would stall whenever the window is behind another app;
// - it frames the audio in plain JS. tf.signal.frame failed to compile a
//   WebGL shader in WKWebView.
//
// TF.js, the model and the decoder are passed in, so the same code runs in the
// page (WebGL, ui/pitch.js) and in Node (CPU, the opt-in model test).

export const MODEL_RATE = 22050;
const FFT_HOP = 256;
const WINDOW = MODEL_RATE * 2 - FFT_HOP;
const OVERLAP = 30 * FFT_HOP;
const STEP = WINDOW - OVERLAP;
const TRIM = 15;
const FPS = Math.floor(MODEL_RATE / FFT_HOP);
const PITCHES = 88;

// Basic Pitch's Python defaults: onset 0.5, frame 0.3, notes of at least
// 11 frames (128 ms).
export const DECODE = { onset: 0.5, frame: 0.3, minFrames: 11 };

/** Seconds of audio one model window advances. */
export const WINDOW_SECONDS = STEP / MODEL_RATE;

/**
 * Notes as Basic Pitch decodes them: { startTimeSeconds, durationSeconds,
 * pitchMidi, amplitude }. `pause` runs between windows (the page yields to
 * input there); `cancelled` stops it with an error.
 */
export async function runBasicPitch({ tf, model, decode }, samples, { onProgress, pause, cancelled } = {}) {
  const padded = new Float32Array(OVERLAP / 2 + samples.length);
  padded.set(samples, OVERLAP / 2);
  const windows = Math.max(1, Math.ceil(padded.length / STEP));
  const want = Math.floor((samples.length * FPS) / MODEL_RATE);
  const frames = [];
  const onsets = [];
  for (let w = 0; w < windows && frames.length < want; w++) {
    if (cancelled?.()) throw new Error("Note reading was cancelled.");
    const chunk = new Float32Array(WINDOW);
    chunk.set(padded.subarray(w * STEP, w * STEP + WINDOW));
    const input = tf.tensor3d(chunk, [1, WINDOW, 1]);
    const out = model.execute(input, ["Identity_1", "Identity_2"]);
    const f = out[0].dataSync();
    const o = out[1].dataSync();
    tf.dispose([input, ...out]);
    const rows = f.length / PITCHES;
    for (let r = TRIM; r < rows - TRIM && frames.length < want; r++) {
      frames.push(Array.from(f.subarray(r * PITCHES, (r + 1) * PITCHES)));
      onsets.push(Array.from(o.subarray(r * PITCHES, (r + 1) * PITCHES)));
    }
    onProgress?.(Math.min(1, (w + 1) / windows));
    if (pause) await pause();
  }
  if (!frames.length) return [];
  return decode.noteFramesToTime(decode.outputToNotesPoly(frames, onsets, DECODE.onset, DECODE.frame, DECODE.minFrames));
}

/**
 * The first `seconds` of an AudioBuffer as mono at MODEL_RATE. The model
 * assumes 22.05 kHz without checking. The analysis downmix halves a 48 kHz
 * file to 24 kHz, which the model would hear about a semitone and a half flat,
 * so this resamples properly with an OfflineAudioContext: the page's, or
 * node-web-audio-api's in the tests.
 */
export async function toModelRate(buffer, OfflineContext, seconds = Infinity) {
  const length = Math.max(1, Math.ceil(Math.min(buffer.duration, seconds) * MODEL_RATE));
  const ctx = new OfflineContext(1, length, MODEL_RATE);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.start();
  const out = await ctx.startRendering();
  return out.getChannelData(0);
}
