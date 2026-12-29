// The page's audio: one AudioContext for decoding and playback, the analysis
// worker, offline rendering of recipes, and a gapless looping player.

import { downmix } from "../lib/engine/dsp.js";
import { analyzeAudio } from "../lib/engine/analysis.js";
import { adjustRecipe } from "../lib/engine/sample.js";
import { RENDER_RATE, renderRecipe } from "../lib/engine/graph.js";
import { MAX_NOTE_SECONDS, compactNotes } from "../lib/engine/notes.js";
import { toModelRate } from "../lib/engine/pitch.js";

let context = null;
// A running AudioContext holds the output device open, and macOS then keeps the
// Mac from idle-sleeping. So the context sleeps whenever nothing is playing.
let idleTimer = null;

function suspendWhenIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (!player.source && context?.state === "running") context.suspend().catch(() => {});
  }, 1500);
}

/** The shared AudioContext, created on first use (decoding needs it too). resumeAudio() before playing. */
export function audioContext() {
  if (!context) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    try {
      context = new Ctx({ sampleRate: RENDER_RATE });
    } catch {
      context = new Ctx();
    }
    suspendWhenIdle();
  }
  return context;
}

let tap = null;

/**
 * The visualizer's tap: everything the player plays passes through this
 * AnalyserNode on its way out. Created with the context, never reconnected.
 */
export function analyser() {
  const ctx = audioContext();
  if (!tap) {
    tap = ctx.createAnalyser();
    tap.fftSize = 4096;
    tap.smoothingTimeConstant = 0.5;
    tap.minDecibels = -100;
    tap.maxDecibels = -10;
    tap.connect(ctx.destination);
  }
  return tap;
}

export async function resumeAudio() {
  clearTimeout(idleTimer);
  const ctx = audioContext();
  if (ctx.state !== "running") await ctx.resume().catch(() => {});
  return ctx;
}

/** Fetch a reference's file from the library and decode it. */
export async function decodeReference(id) {
  const response = await fetch(`/api/references/${encodeURIComponent(id)}/audio`);
  if (!response.ok) throw new Error(`Couldn't load the file (${response.status}).`);
  const bytes = await response.arrayBuffer();
  const ctx = audioContext();
  return new Promise((resolve, reject) =>
    ctx.decodeAudioData(bytes, resolve, () => reject(new Error("This file couldn't be decoded. Try a WAV, AIFF, MP3 or M4A.")))
  );
}

// ---------------------------------------------------------------------------
// Analysis, off the main thread
// ---------------------------------------------------------------------------

let worker = null;
let jobs = 0;
const pending = new Map();

function analysisWorker() {
  if (worker === null) {
    try {
      worker = new Worker("/analysis-worker.js");
      worker.onmessage = (event) => {
        const { id, analysis, error } = event.data || {};
        const job = pending.get(id);
        if (!job) return;
        pending.delete(id);
        if (error) job.reject(new Error(error));
        else job.resolve(analysis);
      };
      worker.onerror = () => {
        for (const job of pending.values()) job.reject(new Error("The analysis worker stopped."));
        pending.clear();
        worker = false;
      };
    } catch {
      worker = false;
    }
  }
  return worker || null;
}

/** Tempo, beats, key, onsets and energy for a decoded buffer. */
export async function analyzeBuffer(buffer) {
  const channels = [];
  for (let c = 0; c < Math.min(2, buffer.numberOfChannels); c++) channels.push(buffer.getChannelData(c));
  const { samples, sampleRate } = downmix(channels, buffer.sampleRate);
  const w = analysisWorker();
  if (!w) return analyzeAudio(samples, sampleRate);
  const id = ++jobs;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ id, samples, sampleRate }, [samples.buffer]);
  });
}

// ---------------------------------------------------------------------------
// Notes (Basic Pitch)
// ---------------------------------------------------------------------------

let pitchReader = null;
// The note reader (TF.js and the model, about 2 MB) loads only when a
// reference needs its notes read.
function loadPitchReader() {
  pitchReader ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "/pitch.js";
    script.onload = () => (self.sampleForgePitch ? resolve(self.sampleForgePitch) : reject(new Error("The note reader did not start.")));
    script.onerror = () => reject(new Error("The note reader did not load."));
    document.head.appendChild(script);
  });
  return pitchReader;
}

/** The notes of the first MAX_NOTE_SECONDS of a decoded reference, as stored. */
export async function transcribeBuffer(buffer, { onProgress, cancelled } = {}) {
  const seconds = Math.min(buffer.duration, MAX_NOTE_SECONDS);
  const samples = await toModelRate(buffer, OfflineAudioContext, seconds);
  const reader = await loadPitchReader();
  return compactNotes(await reader.transcribe(samples, { onProgress, cancelled }), seconds);
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

/**
 * Render a sample (recipe + adjustments) to an AudioBuffer for playback, plus
 * the raw channels for export. `sources` maps reference id to { buffer, analysis }.
 */
export async function renderSample(recipe, adjust, sources) {
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const result = await renderRecipe(adjustRecipe(recipe, adjust), sources, { OfflineAudioContext: Offline, sampleRate: RENDER_RATE });
  const ctx = audioContext();
  const buffer = ctx.createBuffer(2, result.frames, result.sampleRate);
  buffer.copyToChannel(result.left, 0);
  buffer.copyToChannel(result.right, 1);
  return { buffer, left: result.left, right: result.right, sampleRate: result.sampleRate };
}

// ---------------------------------------------------------------------------
// Player: one thing plays at a time
// ---------------------------------------------------------------------------

export class Player {
  constructor() {
    this.source = null;
    this.buffer = null;
    this.key = null;
    this.loop = true;
    this.startedAt = 0;
    this.listeners = new Set();
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit() {
    for (const listener of this.listeners) listener(this.key);
  }

  /** Seconds into the buffer, or null when stopped. */
  position() {
    if (!this.source || !this.buffer) return null;
    const elapsed = audioContext().currentTime - this.startedAt;
    const d = this.buffer.duration;
    return this.loop ? ((elapsed % d) + d) % d : Math.min(elapsed, d);
  }

  async play(buffer, { key, loop = this.loop, from = 0 } = {}) {
    const ctx = await resumeAudio();
    this.halt();
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    source.connect(analyser());
    const start = Math.max(0, Math.min(buffer.duration - 0.001, from));
    source.start(0, start);
    source.onended = () => {
      if (this.source !== source) return;
      this.source = null;
      this.key = null;
      this.emit();
      suspendWhenIdle();
    };
    this.source = source;
    this.buffer = buffer;
    this.key = key;
    this.loop = loop;
    this.startedAt = ctx.currentTime - start;
    this.emit();
  }

  /** Swap in a re-rendered buffer without losing the place. */
  async swap(buffer, key = this.key) {
    if (!this.source) return;
    const at = this.position() ?? 0;
    await this.play(buffer, { key, loop: this.loop, from: at % buffer.duration });
  }

  setLoop(loop) {
    const at = this.position();
    this.loop = loop;
    if (this.source && at !== null) {
      this.source.loop = loop;
      this.startedAt = audioContext().currentTime - at;
    }
  }

  halt() {
    if (this.source) {
      const s = this.source;
      this.source = null;
      try {
        s.stop();
      } catch {
        // already stopped
      }
      s.disconnect();
    }
  }

  stop() {
    this.halt();
    this.key = null;
    this.emit();
    suspendWhenIdle();
  }
}

export const player = new Player();

/**
 * Play one slice of a reference once, at a pitch, over whatever is playing
 * (a pad being auditioned). It never touches the player's loop.
 */
export async function audition(buffer, { offset, length, semis = 0, reverse = false }) {
  const ctx = await resumeAudio();
  const rate = 2 ** (semis / 12);
  let source = buffer;
  let from = Math.max(0, Math.min(buffer.duration - 0.01, offset));
  const span = Math.max(0.02, Math.min(length, buffer.duration - from));
  if (reverse) {
    // A reversed hit: copy the slice backwards into a small buffer.
    const frames = Math.max(1, Math.round(span * buffer.sampleRate));
    const start = Math.round(from * buffer.sampleRate);
    source = ctx.createBuffer(buffer.numberOfChannels, frames, buffer.sampleRate);
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const src = buffer.getChannelData(c).subarray(start, start + frames);
      const dst = source.getChannelData(c);
      for (let i = 0; i < src.length; i++) dst[i] = src[src.length - 1 - i];
    }
    from = 0;
  }
  const node = ctx.createBufferSource();
  node.buffer = source;
  node.playbackRate.value = rate;
  const gain = ctx.createGain();
  const end = ctx.currentTime + span / rate;
  gain.gain.setValueAtTime(1, end - Math.min(0.01, span / rate / 4));
  gain.gain.linearRampToValueAtTime(0, end);
  node.connect(gain).connect(analyser());
  node.start(0, from, span);
  node.onended = () => {
    node.disconnect();
    gain.disconnect();
    suspendWhenIdle();
  };
}

/** Peaks of one slice of a buffer, for a pad's little waveform. */
export function slicePeaks(buffer, offset, length, points = 40) {
  const rate = buffer.sampleRate;
  const a = Math.max(0, Math.floor(offset * rate));
  const b = Math.min(buffer.length, Math.ceil((offset + length) * rate));
  const data = buffer.getChannelData(0);
  const per = Math.max(1, Math.floor((b - a) / points));
  const out = [];
  for (let p = 0; p < points; p++) {
    let peak = 0;
    for (let i = a + p * per; i < Math.min(b, a + (p + 1) * per); i++) peak = Math.max(peak, Math.abs(data[i]));
    out.push(peak);
  }
  const top = Math.max(1e-6, ...out);
  return out.map((v) => v / top);
}
