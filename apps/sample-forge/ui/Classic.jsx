// Classic: the original generator, a random sample per press within a mood.

import { Dices, LoaderCircle } from "lucide-react";
import { MAX_DURATION, MIN_DURATION } from "../lib/engine/recipe.js";

export default function Classic({ duration, setDuration, mood, setMood, moods, busy, ready, refs, generate }) {
  return (
    <div className="core-card__body sf-generate">
      <label className="sf-field">
        <span className="sf-field__row">
          <span>Duration</span>
          <output>{duration} s</output>
        </span>
        <input type="range" min={MIN_DURATION} max={MAX_DURATION} step={1} value={duration} onChange={(e) => setDuration(Number(e.target.value))} />
      </label>
      <div className="sf-field">
        <span className="sf-field__row">
          <span>Mood</span>
        </span>
        <div className="sf-chips" role="radiogroup" aria-label="Mood">
          {[{ id: "any", label: "Any", blurb: "A different mood every time." }, ...moods].map((m) => (
            <button key={m.id} type="button" role="radio" aria-checked={mood === m.id} className={`sf-chip ${mood === m.id ? "is-on" : ""}`} onClick={() => setMood(m.id)} title={m.blurb}>
              {m.label}
            </button>
          ))}
        </div>
      </div>
      <button type="button" className="core-button is-primary sf-go" onClick={() => generate()} disabled={busy || !ready.length}>
        {busy ? <LoaderCircle size={18} className="sf-spin" /> : <Dices size={18} />}
        {busy ? "Generating…" : "Generate"}
        <kbd>G</kbd>
      </button>
      {!ready.length ? <p className="sf-hint">{refs.length ? "Waiting for the references to finish reading." : "Add a reference track to start."}</p> : null}
    </div>
  );
}
