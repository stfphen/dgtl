// A live spectrum of whatever the player is playing (a sample or a reference
// preview): log-spaced bars mirrored round a centre line, with peak caps, and
// in full screen an oscilloscope trace behind them. Colours come from CSS tokens
// on the canvas (--viz-bar, --viz-peak, --viz-scope), never literals. It only
// animates while there is sound or the bars are still settling.

import { useEffect, useRef } from "react";
import { analyser, player } from "./audio.js";
import { bandEdges, bandLevels, makeMeter } from "../lib/engine/spectrum.js";

const token = (el, name) => getComputedStyle(el).getPropertyValue(name).trim();

function bar(g, x, y, w, h) {
  if (g.roundRect) {
    g.beginPath();
    g.roundRect(x, y, w, h, Math.min(w / 2, h / 2));
    g.fill();
  } else {
    g.fillRect(x, y, w, h);
  }
}

/** pitch: pixels per bar (bar plus gap). scope: draw the waveform trace too. */
export default function Visualizer({ pitch = 9, scope = false, className = "", label = "Audio visualizer" }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    let frame = 0;
    let last = 0;
    let count = 0;
    let rate = 0;
    let bands = null;
    let meter = null;
    let levels = null;
    let spectrum = null;
    let wave = null;
    let colours = null;

    const fit = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const n = Math.max(24, Math.min(160, Math.floor(w / pitch)));
      if (n !== count) {
        count = n;
        meter = makeMeter(count);
        levels = new Float32Array(count);
        bands = null;
      }
      // Read once: getComputedStyle every frame would cost more than the drawing.
      colours ||= {
        bar: token(canvas, "--viz-bar"),
        peak: token(canvas, "--viz-peak"),
        scope: token(canvas, "--viz-scope")
      };
      return { w, h, dpr };
    };

    const paint = (now) => {
      const { w, h, dpr } = fit();
      if (!w || !h) return false;
      const dt = last ? (now - last) / 1000 : 1 / 60;
      last = now;
      const sounding = Boolean(player.source);
      let node = null;
      if (sounding) {
        node = analyser();
        if (!bands || rate !== node.context.sampleRate) {
          rate = node.context.sampleRate;
          bands = bandEdges(count, { sampleRate: rate, fftSize: node.fftSize });
          spectrum = new Float32Array(node.frequencyBinCount);
          wave = new Float32Array(node.fftSize);
        }
        node.getFloatFrequencyData(spectrum);
        bandLevels(spectrum, bands, {}, levels);
        meter.update(levels, dt);
      } else {
        meter.update(null, dt);
      }

      const g = canvas.getContext("2d");
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const mid = h / 2;
      const reach = mid - 6;

      if (scope && node) {
        node.getFloatTimeDomainData(wave);
        // Start on a rising zero crossing so the trace stands still on a steady tone.
        let start = 0;
        for (let i = 1; i < wave.length / 2; i++) {
          if (wave[i - 1] < 0 && wave[i] >= 0) {
            start = i;
            break;
          }
        }
        const span = Math.floor(wave.length / 2);
        g.globalAlpha = 0.55;
        g.strokeStyle = colours.scope;
        g.lineWidth = 1.5;
        g.beginPath();
        for (let i = 0; i < span; i++) {
          const x = (i / (span - 1)) * w;
          const y = mid - wave[start + i] * reach * 0.9;
          if (i) g.lineTo(x, y);
          else g.moveTo(x, y);
        }
        g.stroke();
      }

      const slot = w / count;
      const bw = Math.max(1.5, slot * 0.62);
      g.fillStyle = colours.bar;
      for (let i = 0; i < count; i++) {
        const v = meter.values[i];
        const x = i * slot + (slot - bw) / 2;
        const half = Math.max(0.75, v * reach);
        g.globalAlpha = 0.22 + 0.78 * v;
        bar(g, x, mid - half, bw, half * 2);
      }
      g.fillStyle = colours.peak;
      for (let i = 0; i < count; i++) {
        const p = meter.peaks[i];
        if (p < 0.02) continue;
        const x = i * slot + (slot - bw) / 2;
        g.globalAlpha = 0.5 + 0.5 * p;
        g.fillRect(x, mid - p * reach - 4, bw, 2);
        g.fillRect(x, mid + p * reach + 2, bw, 2);
      }
      g.globalAlpha = 1;
      return sounding || !meter.idle();
    };

    const loop = (now) => {
      frame = paint(now) ? requestAnimationFrame(loop) : 0;
      if (!frame) last = 0;
    };
    const kick = () => {
      if (!frame) frame = requestAnimationFrame(loop);
    };
    const unsubscribe = player.subscribe(kick);
    const resize = new ResizeObserver(kick);
    resize.observe(canvas);
    kick();
    return () => {
      unsubscribe();
      resize.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [pitch, scope]);

  return <canvas ref={canvasRef} className={`sf-viz-canvas ${className}`} role="img" aria-label={label} />;
}
