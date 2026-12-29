// The library: every sample generated, kept as a recipe, newest first.

import { FolderOpen, Play, Square, Star, Trash2 } from "lucide-react";
import { api } from "./api.js";
import { player } from "./audio.js";
import { ago } from "./util.js";
import { durationLabel, summaryOf } from "../lib/engine/sample.js";

export default function Library({ samples, current, playingKey, missingFor, open, onShow, toggleStar, deleteSample, clearUnstarred, say }) {
  return (
    <section className="core-card sf-tab-library">
      <header className="core-card__header">
        <div>
          <h2>Library</h2>
          <p>Every sample you generate, kept as a recipe. Star the keepers.</p>
        </div>
        <div className="core-actions">
          <button type="button" className="core-button is-ghost" onClick={() => api("/api/exports", { method: "POST" }).catch((e) => say("error", e.message))}>
            <FolderOpen size={15} /> Exports folder
          </button>
          <button type="button" className="core-button is-ghost" onClick={clearUnstarred} disabled={!samples.some((s) => !s.starred)}>
            <Trash2 size={15} /> Clear unstarred
          </button>
        </div>
      </header>
      {samples.length ? (
        <ul className="sf-library">
          {samples.map((s) => {
            const missing = missingFor(s);
            const active = current?.sample.id === s.id;
            const playing = playingKey === s.id;
            return (
              <li key={s.id} className={`${active ? "is-active" : ""} ${missing.length ? "is-missing" : ""}`}>
                <button
                  type="button"
                  className={`sf-icon ${playing ? "is-on" : ""}`}
                  onClick={() => (playing ? player.stop() : open(s))}
                  disabled={missing.length > 0}
                  aria-label={playing ? `Stop ${s.name}` : `Play ${s.name}`}
                >
                  {playing ? <Square size={14} /> : <Play size={14} />}
                </button>
                <button type="button" className="sf-library__name" onClick={() => {
                    onShow();
                    open(s, { play: false });
                  }} disabled={missing.length > 0}>
                  <strong>{s.name}</strong>
                  <span>
                    {missing.length ? `Needs ${[...new Set(missing)].join(", ")}` : `${summaryOf(s.recipe)} · ${durationLabel(s.recipe)}`}
                    {Object.keys(s.adjust || {}).length ? " · adjusted" : ""}
                    {s.exports?.length ? " · exported" : ""}
                  </span>
                </button>
                <span className="sf-library__when">{ago(s.createdAt)}</span>
                <button type="button" className={`sf-icon ${s.starred ? "is-starred" : "is-quiet"}`} onClick={() => toggleStar(s)} aria-pressed={s.starred} aria-label={`Star ${s.name}`}>
                  <Star size={15} fill={s.starred ? "currentColor" : "none"} />
                </button>
                <button type="button" className="sf-icon is-quiet" onClick={() => deleteSample(s)} aria-label={`Delete ${s.name}`}>
                  <Trash2 size={15} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="core-empty sf-empty is-small">
          <strong>Nothing generated yet</strong>
          <span>Samples you make land here, newest first.</span>
        </div>
      )}
    </section>
  );
}
