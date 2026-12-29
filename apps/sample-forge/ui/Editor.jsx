// The step editor under a Forge 2 sample. Each layer shows its pads (the
// slices it can play) and its steps on the bar grid, with the chords above.
//
//   click a rest        place the selected pad there, fitted to the chord
//   click a hit         select it (the inspector below edits it)
//   Shift-click         clear the step
//   Alt-click           play the hit backwards
//   drag up or down     move its pitch along the key's scale (a stab by inversion)
//   ↑ ↓, Delete         the same from the keyboard, on the focused step
//
// On a phone the grid shows one bar, folded into rows wide enough to tap, and a
// finger scrolls the page instead of dragging a pitch (the inspector has it).
//
// Every change goes through onEdit(change, tag): the page re-renders, saves,
// keeps an undo step and locks what the edit stands on.

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, Dices, Headphones, Minus, Plus, Volume2, VolumeX, X } from "lucide-react";
import { audition, player, slicePeaks } from "./audio.js";
import { PHONE, pct, useMedia } from "./util.js";
import { MAX_ROLL, MAX_LEN, chordAtStep, clearStep, movePitch, placeHit, setHit, setOctave, setTexture, usesNotes } from "../lib/engine/edit.js";
import { chordNames } from "../lib/engine/forge.js";
import { formatTime } from "../lib/engine/recipe.js";
import { layerLabel } from "../lib/engine/sample.js";
import { SCALES, pcName, pcOf, prefersFlats } from "../lib/theory/index.js";

const DRAG_PX = 14;
const noteName = (midi, flats) => `${pcName(pcOf(midi), flats)}${Math.floor(midi / 12) - 1}`;
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");

/** A pad's label: its own note, its chord, or nothing clear. */
function padLabel(slice, flats) {
  if (slice.note !== null && slice.note !== undefined) return noteName(slice.note, flats);
  if (slice.root !== null && slice.root !== undefined) return `${pcName(slice.root, flats)}${slice.quality === "min" ? "m" : slice.quality === "maj" ? "" : slice.quality || ""}`;
  return "—";
}

/** What a hit sounds at, in words: its line note, its voicing, or its re-pitch. */
function pitchText(hit, flats) {
  if (!hit) return "";
  if (usesNotes(hit)) return hit.notes.map((n) => noteName(n, flats)).join(" ");
  return hit.semis ? `${signed(hit.semis)} st` : "";
}

const TEXTURE_CONTROLS = [
  { key: "density", label: "Density", min: 1, max: 60, step: 0.5, fmt: (v) => `${v} /s`, hint: "Grains per second" },
  { key: "grainLength", label: "Grain", min: 0.03, max: 1, step: 0.005, fmt: (v) => `${Math.round(v * 1000)} ms`, hint: "How long each grain is" },
  { key: "scan", label: "Scan", min: 0, max: 1, step: 0.01, fmt: pct, hint: "How far the grains travel through the slice over the loop" },
  { key: "jitter", label: "Scatter", min: 0, max: 1, step: 0.01, fmt: pct, hint: "Randomness in where each grain starts" },
  { key: "spread", label: "Spread", min: 0, max: 1, step: 0.01, fmt: pct, hint: "Stereo spread" },
  { key: "reverseChance", label: "Reverse", min: 0, max: 1, step: 0.01, fmt: pct, hint: "Share of grains played backwards" },
  { key: "octaveChance", label: "Octave up", min: 0, max: 1, step: 0.01, fmt: pct, hint: "Share of grains an octave up (shimmer)" },
  { key: "detune", label: "Detune", min: 0, max: 50, step: 0.5, fmt: (v) => `${v} ct`, hint: "Random detune per grain" }
];

function PadStrip({ layer, buffer, selected, onSelect, shift, flats }) {
  const peaks = useMemo(() => (buffer ? layer.slices.map((s) => slicePeaks(buffer, s.offset, s.length, 24)) : []), [buffer, layer.slices]);
  return (
    <div className="sf-pads" role="radiogroup" aria-label={`${layerLabel(layer)} pads`}>
      {layer.slices.map((slice, i) => (
        <button
          key={i}
          type="button"
          role="radio"
          aria-checked={selected === i}
          className={`sf-pad ${selected === i ? "is-on" : ""}`}
          title={`Pad ${i + 1}: ${formatTime(slice.offset)}, ${Math.round(slice.length * 1000)} ms. Click to hear it and place it.`}
          onClick={() => {
            onSelect(i);
            if (buffer) audition(buffer, { offset: slice.offset, length: slice.length, semis: shift });
          }}
        >
          <svg viewBox="0 0 24 10" preserveAspectRatio="none" aria-hidden="true">
            {(peaks[i] || []).map((p, k) => (
              <rect key={k} x={k} y={5 - p * 4.5} width={0.7} height={Math.max(0.3, p * 9)} />
            ))}
          </svg>
          <span>
            {i + 1} <small>{padLabel(slice, flats)}</small>
          </span>
        </button>
      ))}
    </div>
  );
}

function Cell({ layerId, step, place, canDrag, hit, selected, now, flats, onPlace, onSelect, onClear, onReverse, onPitch, onFocusStep }) {
  const drag = useRef(null);
  const dragged = useRef(false);
  const kind = !hit ? "rest" : hit.drop ? "drop" : "hit";
  const pitched = pitchText(hit, flats);
  const label = !hit ? `Step ${step + 1}: rest` : hit.drop ? `Step ${step + 1}: silenced` : `Step ${step + 1}: pad ${(hit.slice ?? 0) + 1}${pitched ? `, ${pitched}` : ""}`;
  return (
    <button
      type="button"
      style={place}
      data-step={step}
      data-layer={layerId}
      className={`sf-step is-${kind} ${step % 4 === 0 ? "is-beat" : ""} ${step % 16 === 0 ? "is-bar" : ""} ${selected ? "is-selected" : ""} ${now ? "is-now" : ""} ${hit?.reverse ? "is-reverse" : ""}`}
      aria-label={label}
      aria-pressed={selected}
      title={kind === "rest" ? "Click: place the selected pad" : kind === "drop" ? "Silenced: nothing fitted the chord here. Click to bring it back with the selected pad." : `${label}. Drag up or down to move its pitch.`}
      onPointerDown={(e) => {
        dragged.current = false;
        if (!canDrag || kind !== "hit" || e.shiftKey || e.altKey || e.button !== 0) return;
        drag.current = { y: e.clientY, applied: 0 };
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // no live pointer (a synthetic event): the drag still works inside the step
        }
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const degrees = Math.trunc((d.y - e.clientY) / DRAG_PX) - d.applied;
        if (!degrees) return;
        d.applied += degrees;
        dragged.current = true;
        onPitch(degrees);
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
      onClick={(e) => {
        if (dragged.current) {
          dragged.current = false;
          return;
        }
        if (e.shiftKey) return onClear();
        if (e.altKey) return kind === "hit" ? onReverse() : undefined;
        if (kind === "hit") return onSelect();
        onPlace();
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          if (kind === "hit") onPitch(e.key === "ArrowUp" ? 1 : -1);
        } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          onFocusStep(step + (e.key === "ArrowRight" ? 1 : -1));
        } else if (e.key === "Delete" || e.key === "Backspace") {
          e.preventDefault();
          onClear();
        }
      }}
    >
      {kind === "hit" ? (
        <>
          <i className="sf-step__vel" style={{ height: `${Math.round(Math.min(1, hit.vel ?? 1) * 100)}%` }} aria-hidden="true" />
          <b>{(hit.slice ?? 0) + 1}</b>
          {hit.roll > 1 ? <em>×{hit.roll}</em> : null}
        </>
      ) : null}
    </button>
  );
}

/** The recipe as it sounds with the Pitch adjustment: its key and chords moved with it (names only). */
const heard = (recipe, pitch) =>
  pitch ? { ...recipe, key: { ...recipe.key, tonic: pcOf(recipe.key.tonic + pitch) }, progression: recipe.progression.map((p) => ({ ...p, root: pcOf(p.root + pitch) })) } : recipe;

function Inspector({ recipe, layer, step, pad, flats, pitch, phone, onEdit, onClose }) {
  const root = useRef(null);
  // On a phone it can open under the bottom bar: bring it into view.
  useEffect(() => {
    if (phone) root.current?.scrollIntoView({ block: "nearest" });
  }, [phone, layer.id, step]);
  const hit = layer.steps[step] ?? null;
  const chord = chordAtStep(heard(recipe, pitch), step);
  const chordName = chordNames({ ...heard(recipe, pitch), progression: [{ ...chord, startBeat: 0, beats: 4 }] })[0]?.name;
  const bar = Math.floor(step / 16) + 1;
  const beat = Math.floor((step % 16) / 4) + 1;
  const sixteenth = (step % 4) + 1;
  const tag = (what) => `${what}:${layer.id}:${step}`;
  return (
    <div className="sf-inspector" ref={root} role="group" aria-label="Selected step">
      <div className="sf-inspector__head">
        <strong>
          {layerLabel(layer)} · bar {bar}, beat {beat}
          {sixteenth > 1 ? `.${sixteenth}` : ""}
        </strong>
        <span>under {chordName}</span>
        <button type="button" className="sf-icon is-quiet" onClick={onClose} aria-label="Close the step">
          <X size={14} />
        </button>
      </div>
      {!hit || hit.drop ? (
        <div className="sf-inspector__row">
          <span className="sf-blurb">{hit?.drop ? "Silenced: no pad fitted this chord when it was generated." : "A rest."}</span>
          <button type="button" className="core-button" onClick={() => onEdit((r) => placeHit(r, layer.id, step, pad), null)}>
            Place pad {pad + 1}
          </button>
        </div>
      ) : (
        <>
          <div className="sf-inspector__row">
            <span className="sf-inspector__label">Pad</span>
            <div className="sf-chips">
              {layer.slices.map((_, i) => (
                <button key={i} type="button" className={`sf-chip is-small ${hit.slice === i ? "is-on" : ""}`} onClick={() => onEdit((r) => placeHit(r, layer.id, step, i), null)}>
                  {i + 1}
                </button>
              ))}
            </div>
          </div>
          <div className="sf-inspector__row">
            <span className="sf-inspector__label" title={layer.technique === "stab" && usesNotes(hit) ? "Up and down move the voicing by inversion" : "Up and down walk the key's scale"}>
              {layer.technique === "stab" && usesNotes(hit) ? "Voicing" : "Pitch"}
            </span>
            <button type="button" className="sf-icon" onClick={() => onEdit((r) => movePitch(r, layer.id, step, -1), tag("pitch"))} aria-label="Down a step of the scale">
              <Minus size={14} />
            </button>
            <output className="sf-inspector__value">{pitchText(hit, flats) || "as cut"}</output>
            <button type="button" className="sf-icon" onClick={() => onEdit((r) => movePitch(r, layer.id, step, 1), tag("pitch"))} aria-label="Up a step of the scale">
              <Plus size={14} />
            </button>
            <button
              type="button"
              className={`core-button sf-toggle ${hit.reverse ? "is-on" : ""}`}
              aria-pressed={!!hit.reverse}
              onClick={() => onEdit((r) => setHit(r, layer.id, step, { reverse: !hit.reverse }), null)}
            >
              <ArrowLeftRight size={14} /> Reverse
            </button>
          </div>
          <div className="sf-inspector__grid">
            <label className="sf-field">
              <span className="sf-field__row">
                <span>Velocity</span>
                <output>{pct(hit.vel ?? 1)}</output>
              </span>
              <input type="range" min={0.1} max={1.2} step={0.01} value={hit.vel ?? 1} onChange={(e) => onEdit((r) => setHit(r, layer.id, step, { vel: Number(e.target.value) }), tag("vel"))} />
            </label>
            <div className="sf-field">
              <span className="sf-field__row">
                <span>Roll</span>
              </span>
              <div className="sf-chips" role="radiogroup" aria-label="Roll">
                {Array.from({ length: MAX_ROLL }, (_, i) => i + 1).map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={(hit.roll ?? 1) === n} className={`sf-chip is-small ${(hit.roll ?? 1) === n ? "is-on" : ""}`} onClick={() => onEdit((r) => setHit(r, layer.id, step, { roll: n }), null)}>
                    {n === 1 ? "Off" : `×${n}`}
                  </button>
                ))}
              </div>
            </div>
            <div className="sf-field">
              <span className="sf-field__row">
                <span>Length</span>
                <output>
                  {hit.len ?? 1} step{(hit.len ?? 1) === 1 ? "" : "s"}
                </output>
              </span>
              <div className="sf-inline">
                <button type="button" className="sf-icon" disabled={(hit.len ?? 1) <= 1} onClick={() => onEdit((r) => setHit(r, layer.id, step, { len: (hit.len ?? 1) - 1 }), tag("len"))} aria-label="Shorter">
                  <Minus size={14} />
                </button>
                <button type="button" className="sf-icon" disabled={(hit.len ?? 1) >= MAX_LEN} onClick={() => onEdit((r) => setHit(r, layer.id, step, { len: (hit.len ?? 1) + 1 }), tag("len"))} aria-label="Longer">
                  <Plus size={14} />
                </button>
              </div>
            </div>
          </div>
          <div className="sf-inspector__row">
            <button type="button" className="core-button is-ghost" onClick={() => onEdit((r) => clearStep(r, layer.id, step), null)}>
              Clear the step
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Where the playhead is, as a 16th step of the sample, or null when it isn't playing. */
function usePlayStep(playKey, recipe, reverse) {
  const [step, setStep] = useState(null);
  useEffect(() => {
    let frame = 0;
    const total = recipe.bars * 16;
    const tick = () => {
      const at = player.key === playKey ? player.position() : null;
      let next = null;
      if (at !== null) {
        const s = Math.floor((at / recipe.duration) * total) % total;
        next = reverse ? total - 1 - s : s;
      }
      setStep((prev) => (prev === next ? prev : next));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playKey, recipe.bars, recipe.duration, reverse]);
  return step;
}

export default function Editor({ sample, solo, bufferOf, busy, onEdit, onAdjust, onSolo, onDiceLayer }) {
  const { recipe, adjust } = sample;
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState(null);
  const [pads, setPads] = useState({});
  const gridRef = useRef(null);
  const flats = prefersFlats(recipe.key.tonic, SCALES[recipe.key.scale]?.family);
  const phone = useMedia(PHONE);
  const wide = useMedia("(min-width: 600px)");
  const pageBars = phone ? 1 : Math.min(2, recipe.bars);
  const pages = Math.ceil(recipe.bars / pageBars);
  const shown = Math.min(page, pages - 1);
  const first = shown * pageBars * 16;
  const count = pageBars * 16;
  const cols = !phone ? count : wide ? 16 : 8; // steps in a row; each row has its chords above it
  const steps = Array.from({ length: count }, (_, i) => first + i);
  const playStep = usePlayStep(sample.id, recipe, adjust.reverse === true);
  const chords = useMemo(() => chordNames(heard(recipe, adjust.pitch || 0)), [recipe, adjust.pitch]);

  // A new sample starts on its first page with nothing selected.
  useEffect(() => {
    setPage(0);
    setSelected(null);
    setPads({});
  }, [sample.id]);

  const padOf = (layer) => Math.min(pads[layer.id] ?? layer.steps.find((s) => s && !s.drop)?.slice ?? 0, layer.slices.length - 1);
  const focusStep = (layerId, step) => {
    if (step < 0 || step >= recipe.bars * 16) return;
    const target = Math.floor(step / count);
    if (target !== shown) setPage(target);
    requestAnimationFrame(() => gridRef.current?.querySelector(`[data-layer="${layerId}"][data-step="${step}"]`)?.focus());
  };
  const selectedLayer = selected ? recipe.layers.find((l) => l.id === selected.layer) : null;
  const chordCells = chords
    .map((c) => ({ ...c, from: c.startBeat * 4, to: (c.startBeat + c.beats) * 4 }))
    .flatMap((c) =>
      Array.from({ length: count / cols }, (_, row) => {
        const from = Math.max(c.from, first + row * cols);
        const to = Math.min(c.to, first + (row + 1) * cols);
        return { ...c, row, at: from, col: from - first - row * cols + 1, span: to - from };
      })
    )
    .filter((c) => c.span > 0);

  return (
    <div className="sf-editor" ref={gridRef}>
      {pages > 1 ? (
        <div className="sf-chips sf-editor__pages" role="radiogroup" aria-label="Bars shown">
          {Array.from({ length: pages }, (_, p) => (
            <button key={p} type="button" role="radio" aria-checked={shown === p} className={`sf-chip is-small ${shown === p ? "is-on" : ""}`} onClick={() => setPage(p)}>
              {pageBars === 1 ? `Bar ${p + 1}` : `Bars ${p * pageBars + 1}–${(p + 1) * pageBars}`}
            </button>
          ))}
        </div>
      ) : null}
      {recipe.layers.map((layer) => {
        const la = adjust.layers?.[layer.id] || {};
        const muted = la.mute === true;
        const soloed = solo === layer.id;
        const buffer = bufferOf(layer.ref);
        const shift = (layer.transpose || 0) + 12 * (layer.octave || 0) + (adjust.pitch || 0);
        const pad = padOf(layer);
        return (
          <section key={layer.id} className={`sf-lane ${muted || (solo && !soloed) ? "is-quiet" : ""}`} aria-label={layerLabel(layer)}>
            <header className="sf-lane__head">
              <button type="button" className={`sf-icon is-small ${muted ? "is-off" : ""}`} aria-pressed={muted} aria-label={muted ? `Unmute ${layerLabel(layer)}` : `Mute ${layerLabel(layer)}`} onClick={() => onAdjust({ layers: { [layer.id]: { ...la, mute: !muted } } })}>
                {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              </button>
              <button type="button" className={`sf-icon is-small ${soloed ? "is-on" : ""}`} aria-pressed={soloed} aria-label={`Solo ${layerLabel(layer)}`} title="Solo: hear this layer alone (not saved)" onClick={() => onSolo(soloed ? null : layer.id)}>
                <Headphones size={14} />
              </button>
              <strong>
                {layerLabel(layer)} <span>from {layer.refName}</span>
              </strong>
              <span className="sf-lane__tools">
                <span className="sf-inline" title="Move the whole layer by octaves (varispeed, so an octave up is twice as fast)">
                  Octave
                  <button type="button" className="sf-icon is-small" disabled={(layer.octave || 0) <= -2} onClick={() => onEdit((r) => setOctave(r, layer.id, (layer.octave || 0) - 1), null)} aria-label="Octave down">
                    <Minus size={13} />
                  </button>
                  <output>{signed(layer.octave || 0)}</output>
                  <button type="button" className="sf-icon is-small" disabled={(layer.octave || 0) >= 2} onClick={() => onEdit((r) => setOctave(r, layer.id, (layer.octave || 0) + 1), null)} aria-label="Octave up">
                    <Plus size={13} />
                  </button>
                </span>
                <button type="button" className="sf-dice-text" disabled={busy} onClick={() => onDiceLayer(layer.id, "rhythm")} title={layer.technique === "texture" ? "New grains for this layer alone" : "A new pattern (and cuts on it) for this layer alone"}>
                  <Dices size={13} /> {layer.technique === "texture" ? "Grains" : "Pattern"}
                </button>
                {layer.technique !== "texture" ? (
                  <button type="button" className="sf-dice-text" disabled={busy} onClick={() => onDiceLayer(layer.id, "slices")} title="New cuts and pitches on the same pattern, for this layer alone">
                    <Dices size={13} /> Cuts
                  </button>
                ) : null}
              </span>
            </header>

            {layer.technique === "texture" ? (
              <div className="sf-sliders is-compact">
                {TEXTURE_CONTROLS.map((c) => (
                  <label key={c.key} className="sf-field" title={c.hint}>
                    <span className="sf-field__row">
                      <span>{c.label}</span>
                      <output>{c.fmt(layer.texture[c.key])}</output>
                    </span>
                    <input type="range" min={c.min} max={c.max} step={c.step} value={layer.texture[c.key]} onChange={(e) => onEdit((r) => setTexture(r, layer.id, { [c.key]: Number(e.target.value) }), `texture:${layer.id}:${c.key}`)} />
                  </label>
                ))}
              </div>
            ) : (
              <>
                <PadStrip layer={layer} buffer={buffer} selected={pad} shift={shift} flats={flats} onSelect={(i) => setPads((p) => ({ ...p, [layer.id]: i }))} />
                <div className="sf-grid" style={{ "--steps": cols }}>
                  {layer.id === recipe.layers.find((l) => l.technique !== "texture")?.id
                    ? chordCells.map((c) => (
                        <span key={c.at} className="sf-grid__chord" style={{ gridColumn: `${c.col} / span ${c.span}`, gridRow: c.row * 2 + 1 }} title={c.roman}>
                          {c.name}
                        </span>
                      ))
                    : null}
                  {steps.map((step) => (
                    <Cell
                      key={step}
                      layerId={layer.id}
                      step={step}
                      place={{ gridColumn: ((step - first) % cols) + 1, gridRow: Math.floor((step - first) / cols) * 2 + 2 }}
                      canDrag={!phone}
                      hit={layer.steps[step] ?? null}
                      selected={selected?.layer === layer.id && selected.step === step}
                      now={playStep === step}
                      flats={flats}
                      onPlace={() => {
                        onEdit((r) => placeHit(r, layer.id, step, pad), null);
                        // On a phone, tapping in a pattern leaves a closed inspector closed: opening it would move the page.
                        setSelected((s) => (phone && !s ? null : { layer: layer.id, step }));
                        if (buffer) audition(buffer, { offset: layer.slices[pad].offset, length: layer.slices[pad].length, semis: shift });
                      }}
                      onSelect={() => setSelected({ layer: layer.id, step })}
                      onClear={() => onEdit((r) => clearStep(r, layer.id, step), null)}
                      onReverse={() => onEdit((r) => setHit(r, layer.id, step, { reverse: !layer.steps[step]?.reverse }), null)}
                      onPitch={(degrees) => {
                        setSelected({ layer: layer.id, step });
                        onEdit((r) => movePitch(r, layer.id, step, degrees), `pitch:${layer.id}:${step}`);
                      }}
                      onFocusStep={(s) => focusStep(layer.id, s)}
                    />
                  ))}
                </div>
              </>
            )}
            {selectedLayer?.id === layer.id ? <Inspector recipe={recipe} layer={selectedLayer} step={selected.step} pad={pad} flats={flats} pitch={adjust.pitch || 0} phone={phone} onEdit={onEdit} onClose={() => setSelected(null)} /> : null}
          </section>
        );
      })}
      <p className="sf-hint sf-editor__help">
        {phone
          ? "Tap a pad, then tap an empty step to place it, fitted to its chord. Tap a hit to change or clear it."
          : "Click a rest to place the selected pad, fitted to its chord. Shift-click clears, Alt-click reverses, drag a hit up or down to move it along the scale."}
      </p>
    </div>
  );
}
