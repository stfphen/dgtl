// The page's one player: a single <audio> element streaming from the local
// server (tracks are minutes long, so nothing is decoded into memory), routed
// through an AnalyserNode for the visualizer. One thing plays at a time; each
// sound has a key ("deck:a", "mix:<id>") so waveforms know whether the
// playhead is theirs.

let context = null;
let tap = null;
let element = null;
let idleTimer = null;

function audioElement() {
  if (!element) {
    element = new Audio();
    element.preload = "auto";
    element.addEventListener("ended", () => player.stop());
    element.addEventListener("error", () => player.fail());
  }
  return element;
}

/** The shared AudioContext and the analyser everything plays through. */
export function analyser() {
  if (!context) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    context = new Ctx();
    tap = context.createAnalyser();
    tap.fftSize = 4096;
    tap.smoothingTimeConstant = 0.5;
    tap.minDecibels = -100;
    tap.maxDecibels = -10;
    context.createMediaElementSource(audioElement()).connect(tap);
    tap.connect(context.destination);
  }
  return tap;
}

/** A running AudioContext keeps the output device open, and the Mac awake: sleep it when idle. */
function suspendWhenIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (!player.source && context?.state === "running") context.suspend().catch(() => {});
  }, 1500);
}

class Player {
  constructor() {
    this.key = null;
    this.source = null; // the URL playing, or null (the visualizer checks it)
    this.duration = 0;
    this.error = null;
    this.listeners = new Set();
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit() {
    for (const listener of this.listeners) listener(this.key);
  }

  /** Seconds into the sound, or null when stopped. */
  position() {
    return this.source ? audioElement().currentTime : null;
  }

  async play(url, { key, from = 0 } = {}) {
    analyser();
    clearTimeout(idleTimer);
    if (context.state !== "running") await context.resume().catch(() => {});
    const el = audioElement();
    this.error = null;
    if (this.source !== url) {
      el.src = url;
      await new Promise((resolve) => {
        const done = () => {
          el.removeEventListener("loadedmetadata", done);
          el.removeEventListener("error", done);
          resolve();
        };
        el.addEventListener("loadedmetadata", done);
        el.addEventListener("error", done);
      });
    }
    el.currentTime = Math.max(0, from);
    this.source = url;
    this.key = key;
    this.duration = el.duration || 0;
    this.emit();
    await el.play().catch((error) => {
      this.error = error.message;
      this.stop();
    });
  }

  seek(seconds) {
    if (this.source) audioElement().currentTime = Math.max(0, seconds);
  }

  stop() {
    if (element) element.pause();
    this.source = null;
    this.key = null;
    this.emit();
    suspendWhenIdle();
  }

  fail() {
    if (!this.source) return;
    this.error = "That audio couldn't be played.";
    this.stop();
  }
}

export const player = new Player();
