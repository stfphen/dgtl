// The full-screen view: the visualizer large, the current sample's waveform
// under it, and the controls you need while listening (play, loop, vary,
// generate). Forge opens it with F or the button on the visualizer and asks
// the window to go full screen too; Esc or the exit button leaves both.

import { useEffect, useRef } from "react";
import { Dices, LoaderCircle, Minimize2, Play, Repeat, Shuffle, Square } from "lucide-react";
import Visualizer from "./Visualizer.jsx";
import Waveform from "./Waveform.jsx";

export default function FullScreen({ current, summary, isPlaying, loop, busy, canGenerate, onTogglePlay, onLoop, onVary, onGenerate, onSeek, onClose }) {
  const root = useRef(null);

  // Take focus so the buttons under the overlay can't be reached with Tab.
  useEffect(() => {
    const previous = document.activeElement;
    root.current?.focus();
    return () => previous?.focus?.();
  }, []);

  const trapTab = (event) => {
    if (event.key !== "Tab") return;
    const focusable = [...root.current.querySelectorAll("button:not(:disabled), canvas[role='slider']")];
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === root.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="sf-full" role="dialog" aria-modal="true" aria-label="Full-screen visualizer" ref={root} tabIndex={-1} onKeyDown={trapTab}>
      <header className="sf-full__top">
        <div className="sf-full__title">
          <p className="core-eyebrow">DGTL · Sample Forge</p>
          <h2>{current ? current.sample.name : "No sample yet"}</h2>
          <p>{current ? summary : canGenerate ? <>Press Generate<span className="sf-keys"> (or G)</span> to forge one.</> : "Add a reference track to start."}</p>
        </div>
        <button type="button" className="core-button is-ghost" onClick={onClose}>
          <Minimize2 size={16} /> Exit<span className="sf-keys"> full screen</span> <kbd>Esc</kbd>
        </button>
      </header>

      <div className="sf-full__viz">
        <Visualizer pitch={12} scope label="Audio visualizer, full screen" />
      </div>

      {current ? (
        <Waveform
          className="sf-full__wave"
          peaks={current.rendered.peaks}
          duration={current.rendered.buffer.duration}
          playKey={current.sample.id}
          onSeek={onSeek}
          label={`${current.sample.name} waveform`}
        />
      ) : null}

      <div className="sf-full__controls">
        <button type="button" className="core-button sf-play" onClick={onTogglePlay} disabled={!current} aria-label={isPlaying ? "Stop" : "Play"}>
          {isPlaying ? <Square size={16} /> : <Play size={16} />}
          {isPlaying ? "Stop" : "Play"}
          <kbd>Space</kbd>
        </button>
        <button type="button" className={`core-button sf-toggle ${loop ? "is-on" : ""}`} onClick={onLoop} aria-pressed={loop}>
          <Repeat size={16} /> Loop
        </button>
        <button type="button" className="core-button" onClick={onVary} disabled={!current || busy}>
          <Shuffle size={16} /> Vary <kbd>V</kbd>
        </button>
        <span className="sf-transport__spacer" />
        <button type="button" className="core-button is-primary sf-full__go" onClick={onGenerate} disabled={busy || !canGenerate}>
          {busy ? <LoaderCircle size={18} className="sf-spin" /> : <Dices size={18} />}
          {busy ? "Generating…" : "Generate"}
          <kbd>G</kbd>
        </button>
      </div>
    </div>
  );
}
