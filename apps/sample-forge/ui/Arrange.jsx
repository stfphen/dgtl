// Arrange: the current sample, its waveform under the bar grid and chord
// lane, the transport, and for a Forge 2 sample the step editor and the
// theory check. A Classic sample lists its layers as before.

import { useMemo } from "react";
import { CopyPlus, Dices, Download, Maximize2, Play, Redo2, Repeat, Shuffle, Square, Star, Undo2 } from "lucide-react";
import { player } from "./audio.js";
import Waveform from "./Waveform.jsx";
import Visualizer from "./Visualizer.jsx";
import Editor from "./Editor.jsx";
import { TheoryCheck } from "./Design.jsx";
import { chordNames } from "../lib/engine/forge.js";
import { isForge2, layerDetails, layerLabel } from "../lib/engine/sample.js";
import { pcOf } from "../lib/theory/index.js";

/** Bar lines and chord names over the sample's waveform, moved with Pitch and mirrored by Reverse. */
function ChordLane({ recipe, adjust }) {
  const pitch = adjust.pitch || 0;
  const chords = useMemo(
    () => chordNames({ ...recipe, key: { ...recipe.key, tonic: pcOf(recipe.key.tonic + pitch) }, progression: recipe.progression.map((p) => ({ ...p, root: pcOf(p.root + pitch) })) }),
    [recipe, pitch]
  );
  const beats = recipe.bars * 4;
  const reverse = adjust.reverse === true;
  const at = (start, length) => `${((reverse ? beats - start - length : start) / beats) * 100}%`;
  return (
    <div className="sf-lane-overlay" aria-hidden="true">
      {Array.from({ length: beats }, (_, b) => (b ? <i key={b} className={b % 4 ? "is-beat" : "is-bar"} style={{ left: `${(b / beats) * 100}%` }} /> : null))}
      <div className="sf-lane-overlay__chords">
        {chords.map((c, i) => (
          <span key={i} style={{ left: at(c.startBeat, c.beats), width: `${(c.beats / beats) * 100}%` }}>
            {c.name}
          </span>
        ))}
      </div>
    </div>
  );
}

export default function Arrange({
  current,
  summary,
  fullScreen,
  rendering,
  isPlaying,
  loop,
  setLoop,
  busy,
  ready,
  togglePlay,
  vary,
  exportCurrent,
  toggleStar,
  openFullScreen,
  history,
  undo,
  redo,
  saveAsNew,
  solo,
  setSolo,
  bufferOf,
  editRecipe,
  adjust,
  diceOneLayer
}) {
  const forge2 = current ? isForge2(current.sample.recipe) : false;
  return (
    <section className="core-card sf-tab-sample">
      {current ? (
        <>
          <header className="core-card__header">
            <div className="sf-title">
              <h2>{current.sample.name}</h2>
              <p>{summary}</p>
            </div>
            <button type="button" className={`sf-icon ${current.sample.starred ? "is-starred" : ""}`} onClick={() => toggleStar(current.sample)} aria-pressed={current.sample.starred} aria-label="Star">
              <Star size={17} fill={current.sample.starred ? "currentColor" : "none"} />
            </button>
          </header>
          <div className="core-card__body">
            <div className="sf-viz">
              {fullScreen ? null : <Visualizer />}
              <button type="button" className="sf-icon sf-viz__full" onClick={openFullScreen} aria-label="Full screen" title="Full screen (F)">
                <Maximize2 size={15} />
              </button>
            </div>
            <div className={`sf-stage ${rendering ? "is-rendering" : ""} ${forge2 ? "has-lane" : ""}`}>
              {forge2 ? <ChordLane recipe={current.sample.recipe} adjust={current.sample.adjust} /> : null}
              <Waveform
                peaks={current.rendered.peaks}
                duration={current.rendered.buffer.duration}
                playKey={current.sample.id}
                onSeek={(t) => player.play(current.rendered.buffer, { key: current.sample.id, loop, from: t })}
                label={`${current.sample.name} waveform`}
              />
            </div>
            <div className="sf-transport">
              <button type="button" className="core-button sf-play" onClick={togglePlay} aria-label={isPlaying ? "Stop" : "Play"}>
                {isPlaying ? <Square size={16} /> : <Play size={16} />}
                {isPlaying ? "Stop" : "Play"}
                <kbd>Space</kbd>
              </button>
              <button type="button" className={`core-button sf-toggle ${loop ? "is-on" : ""}`} onClick={() => setLoop(!loop)} aria-pressed={loop}>
                <Repeat size={16} /> Loop
              </button>
              <button
                type="button"
                className="core-button sf-vary"
                onClick={() => vary(current.sample)}
                disabled={busy}
                title={isForge2(current.sample.recipe) ? "Same chords and sound, a new pattern and cuts" : "Same cuts, new patterns, pitches and effects"}
              >
                <Shuffle size={16} /> Vary <kbd>V</kbd>
              </button>
              <span className="sf-transport__spacer" />
              <button type="button" className="sf-icon" onClick={undo} disabled={!history.undo} aria-label="Undo" title="Undo (⌘Z)">
                <Undo2 size={15} />
              </button>
              <button type="button" className="sf-icon" onClick={redo} disabled={!history.redo} aria-label="Redo" title="Redo (⇧⌘Z)">
                <Redo2 size={15} />
              </button>
              <button type="button" className="core-button" onClick={saveAsNew} disabled={busy} title="Keep this version as a separate sample in the library. Edits are saved as you make them, so the sample you edited keeps them too; undo there if you want it back as it was.">
                <CopyPlus size={16} /> Save as new
              </button>
              <button type="button" className="core-button" onClick={exportCurrent} disabled={rendering}>
                <Download size={16} /> Export WAV <kbd>E</kbd>
              </button>
            </div>
            {forge2 ? (
              <>
                <Editor sample={current.sample} solo={solo} bufferOf={bufferOf} busy={busy} onEdit={editRecipe} onAdjust={adjust} onSolo={setSolo} onDiceLayer={diceOneLayer} />
                <TheoryCheck recipe={current.sample.recipe} />
              </>
            ) : (
              <ul className="sf-layers">
                {current.sample.recipe.layers.map((layer) => (
                  <li key={layer.id}>
                    <strong>
                      {layerLabel(layer)} <span>from {layer.refName}</span>
                    </strong>
                    <span>{layerDetails(current.sample.recipe, layer).join(" · ")}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      ) : (
        <div className="core-empty sf-empty">
          <Dices size={26} />
          <strong>No sample yet</strong>
          <span>
            {ready.length ? (
              <>
                Press Generate<span className="sf-keys"> (or G)</span> to forge one from your references.
              </>
            ) : (
              "Add up to three reference tracks, then press Generate."
            )}
          </span>
        </div>
      )}
    </section>
  );
}
