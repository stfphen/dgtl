// A waveform on a canvas, with the played part lit and a playhead while the
// player is on this sound, and an optional marker (a deck's start point).
// Colours come from CSS tokens on the canvas (--wave-base, --wave-played,
// --wave-head, --wave-marker), never literals.

import { useEffect, useRef } from "react";
import { player } from "./audio.js";

const token = (el, name) => getComputedStyle(el).getPropertyValue(name).trim();

/** Accepts { min, max } (-1..1) or a list of absolute peaks (0..1). */
function normalizePeaks(peaks) {
  if (!peaks) return { min: [], max: [] };
  if (Array.isArray(peaks)) return { min: peaks.map((p) => -p), max: peaks };
  return peaks;
}

function draw(canvas, peaks, progress, marker) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const g = canvas.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const { min, max } = peaks;
  const n = max.length;
  if (!n) return;
  // One bar per ~3px, each taking the extremes of the peaks under it.
  const bars = Math.max(1, Math.floor(w / 3));
  const per = n / bars;
  const base = token(canvas, "--wave-base");
  const played = token(canvas, "--wave-played");
  const mid = h / 2;
  for (let b = 0; b < bars; b++) {
    let lo = 0;
    let hi = 0;
    for (let i = Math.floor(b * per); i < Math.min(n, Math.floor((b + 1) * per) || 1); i++) {
      lo = Math.min(lo, min[i]);
      hi = Math.max(hi, max[i]);
    }
    const top = mid - hi * mid * 0.94;
    const bottom = mid - lo * mid * 0.94;
    g.fillStyle = progress !== null && b / bars < progress ? played : base;
    g.fillRect(b * 3, top, 2, Math.max(1, bottom - top));
  }
  if (marker !== null && marker >= 0 && marker <= 1) {
    g.fillStyle = token(canvas, "--wave-marker");
    const x = Math.min(w - 2, marker * w);
    g.fillRect(x, 0, 2, h);
    g.beginPath();
    g.moveTo(x - 5, 0);
    g.lineTo(x + 7, 0);
    g.lineTo(x + 1, 7);
    g.closePath();
    g.fill();
  }
  if (progress !== null) {
    g.fillStyle = token(canvas, "--wave-head");
    g.fillRect(Math.min(w - 2, progress * w), 0, 2, h);
  }
}

export default function Waveform({ peaks, duration, playKey, className = "", onSeek, label, marker = null }) {
  const canvasRef = useRef(null);
  const data = useRef(normalizePeaks(peaks));
  data.current = normalizePeaks(peaks);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    let frame = 0;
    const paint = () => {
      const pos = player.key === playKey ? player.position() : null;
      draw(canvas, data.current, pos === null || !duration ? null : pos / duration, marker === null || !duration ? null : marker / duration);
    };
    const loop = () => {
      paint();
      frame = player.key === playKey ? requestAnimationFrame(loop) : 0;
    };
    const kick = () => {
      if (!frame) frame = requestAnimationFrame(loop);
    };
    const unsubscribe = player.subscribe(kick);
    const resize = new ResizeObserver(paint);
    resize.observe(canvas);
    kick();
    return () => {
      unsubscribe();
      resize.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [playKey, duration, peaks, marker]);

  const seek = (event) => {
    if (!onSeek || !duration) return;
    const rect = event.currentTarget.getBoundingClientRect();
    onSeek(Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * duration);
  };

  return (
    <canvas
      ref={canvasRef}
      className={`rx-wave ${onSeek ? "is-seekable" : ""} ${className}`}
      onClick={seek}
      role={onSeek ? "slider" : "img"}
      aria-label={label || "Waveform"}
      aria-valuemin={onSeek ? 0 : undefined}
      aria-valuemax={onSeek ? Math.round(duration || 0) : undefined}
    />
  );
}
