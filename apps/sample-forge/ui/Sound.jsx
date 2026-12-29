// Sound: the sample's master controls and its layer mixer. Every change
// re-renders under the playhead.

import { useMemo } from "react";
import { ArrowLeftRight, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { pct } from "./util.js";
import { crushBits } from "../lib/engine/dsp.js";
import { controlsOf, isForge2, layerLabel } from "../lib/engine/sample.js";

const SLIDERS = [
  { key: "pitch", label: "Pitch", min: -12, max: 12, step: 1, fmt: (v) => (v === 0 ? "0 st" : `${v > 0 ? "+" : "−"}${Math.abs(v)} st`) },
  { key: "tone", label: "Tone", min: -1, max: 1, step: 0.01, fmt: (v) => (Math.abs(v) < 0.05 ? "neutral" : v < 0 ? `dark ${pct(-v)}` : `bright ${pct(v)}`) },
  { key: "chop", label: "Chop", min: 0, max: 1, step: 0.01, fmt: pct, hint: "How far the chops stray from the original order" },
  { key: "space", label: "Space", min: 0, max: 1, step: 0.01, fmt: pct, hint: "Reverb" },
  { key: "echo", label: "Echo", min: 0, max: 1, step: 0.01, fmt: pct, hint: "Tempo-synced delay" },
  { key: "drive", label: "Drive", min: 0, max: 1, step: 0.01, fmt: (v) => (v < 0.01 ? "off" : pct(v)), hint: "Saturation" },
  { key: "crush", label: "Crush", min: 0, max: 1, step: 0.01, fmt: (v) => (v < 0.01 ? "off" : `${crushBits(v)}-bit`), hint: "Bit reduction" },
  { key: "width", label: "Width", min: 0, max: 2, step: 0.01, fmt: pct, hint: "Stereo width" }
];

const panText = (v) => (Math.abs(v) < 0.02 ? "C" : `${v < 0 ? "L" : "R"} ${Math.round(Math.abs(v) * 100)}`);

export default function Sound({ current, adjust, resetAdjust }) {
  const controls = useMemo(() => controlsOf(current.sample.recipe), [current.sample.recipe]);
  const value = (key) => current.sample.adjust?.[key] ?? controls?.[key] ?? 0;
  const touched = (key) => current.sample.adjust?.[key] !== undefined;
  return (
    <section className="core-card sf-tab-sample">
      <header className="core-card__header">
        <div>
          <h2>Adjust</h2>
          <p>Tweak this sample. Changes re-render under the playhead.</p>
        </div>
        <div className="core-actions">
          <button type="button" className={`core-button sf-toggle ${current.sample.adjust.reverse ? "is-on" : ""}`} onClick={() => adjust({ reverse: !current.sample.adjust.reverse })} aria-pressed={!!current.sample.adjust.reverse}>
            <ArrowLeftRight size={15} /> Reverse
          </button>
          <button type="button" className="core-button is-ghost" onClick={resetAdjust} disabled={!Object.keys(current.sample.adjust).length}>
            <RotateCcw size={15} /> Reset
          </button>
        </div>
      </header>
      <div className="core-card__body">
        <div className="sf-sliders">
          {SLIDERS.filter((s) => !(s.key === "chop" && isForge2(current.sample.recipe))).map((s) => {
            const disabled = s.key === "chop" && controls?.chop === null;
            const v = value(s.key);
            return (
              <label key={s.key} className={`sf-field ${disabled ? "is-disabled" : ""}`} title={s.hint}>
                <span className="sf-field__row">
                  <span>
                    {s.label}
                    {touched(s.key) ? <i className="sf-dot" aria-label="changed" /> : null}
                  </span>
                  <output>{disabled ? "no chops" : s.fmt(v)}</output>
                </span>
                <input
                  type="range"
                  min={s.min}
                  max={s.max}
                  step={s.step}
                  value={v}
                  disabled={disabled}
                  onChange={(e) => adjust({ [s.key]: Number(e.target.value) })}
                  onDoubleClick={() => adjust({ [s.key]: undefined })}
                />
              </label>
            );
          })}
        </div>
        <div className="sf-mixer">
          {current.sample.recipe.layers.map((layer) => {
            const la = current.sample.adjust.layers?.[layer.id] || {};
            const muted = la.mute === true;
            return (
              <div key={layer.id} className={`sf-mixer__row ${muted ? "is-muted" : ""}`}>
                <button
                  type="button"
                  className={`sf-icon ${muted ? "is-off" : ""}`}
                  onClick={() => adjust({ layers: { [layer.id]: { ...la, mute: !muted } } })}
                  aria-pressed={muted}
                  aria-label={muted ? `Unmute ${layerLabel(layer)}` : `Mute ${layerLabel(layer)}`}
                >
                  {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                </button>
                <span className="sf-mixer__name">
                  {layerLabel(layer)} <small>{layer.refName}</small>
                </span>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.01}
                  value={la.gain ?? 1}
                  onChange={(e) => adjust({ layers: { [layer.id]: { ...la, gain: Number(e.target.value) } } })}
                  aria-label={`${layerLabel(layer)} level`}
                />
                <output>{pct(la.gain ?? 1)}</output>
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.01}
                  value={la.pan ?? layer.pan ?? 0}
                  onChange={(e) => adjust({ layers: { [layer.id]: { ...la, pan: Number(e.target.value) } } })}
                  onDoubleClick={() => {
                    const { pan, ...rest } = la;
                    adjust({ layers: { [layer.id]: rest } });
                  }}
                  aria-label={`${layerLabel(layer)} pan`}
                  title="Pan (double-click: back to the generated one)"
                />
                <output>{panText(la.pan ?? layer.pan ?? 0)}</output>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
