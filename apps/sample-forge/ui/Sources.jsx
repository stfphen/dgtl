// The references: up to three tracks to cut from, each with its tempo, key,
// waveform and the notes Basic Pitch read from it.

import { useRef, useState } from "react";
import { Play, Plus, Square, X } from "lucide-react";
import Waveform from "./Waveform.jsx";
import { keyLabel } from "../lib/engine/analysis.js";
import { MAX_REFERENCES, formatTime, referenceTempo } from "../lib/engine/recipe.js";

const ACCEPT = "audio/*,.wav,.wave,.aif,.aiff,.aifc,.mp3,.m4a,.aac,.flac,.caf";

/** What the card says about the reference's notes (read by Basic Pitch), or null. */
function notesText(r) {
  if (r.notesState === "queued") return "Notes: waiting to be read";
  if (r.notesState === "reading") return `Reading notes… ${Math.round((r.notesProgress || 0) * 100)}%`;
  if (r.notesState === "error") return `Notes not read: ${r.notesError} Chords come from the audio.`;
  if (!r.notes?.items) return null;
  const part = r.notes.to < (r.analysis?.duration || 0) - 1 ? ` in the first ${formatTime(r.notes.to).replace(/\.\d$/, "")}` : "";
  return `${r.notes.items.length} notes read${part}`;
}

function ReferenceCard({ reference, playing, onPreview, onRemove, onTempo }) {
  const a = reference.analysis;
  const [editing, setEditing] = useState(false);
  const busy = ["uploading", "loading", "analysing"].includes(reference.status);
  const statusText = { uploading: "Uploading…", loading: "Reading the audio…", analysing: "Finding beats, key and the best stretches…" }[reference.status];
  return (
    <div className={`sf-ref ${reference.status === "error" ? "is-error" : ""}`}>
      <div className="sf-ref__top">
        <button
          type="button"
          className={`sf-icon ${playing ? "is-on" : ""}`}
          onClick={onPreview}
          disabled={reference.status !== "ready"}
          aria-label={playing ? `Stop ${reference.name}` : `Play ${reference.name}`}
        >
          {playing ? <Square size={14} /> : <Play size={14} />}
        </button>
        <div className="sf-ref__meta">
          <strong title={reference.name}>{reference.name}</strong>
          {reference.status === "ready" && a ? (
            <span>
              {editing ? (
                <input
                  className="sf-bpm-input"
                  type="number"
                  min={40}
                  max={240}
                  step={0.5}
                  autoFocus
                  defaultValue={Math.round(referenceTempo(reference) * 10) / 10}
                  onBlur={(e) => {
                    setEditing(false);
                    onTempo(e.target.value === "" ? null : Number(e.target.value));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") setEditing(false);
                  }}
                  aria-label="Tempo in BPM"
                />
              ) : (
                <button type="button" className="sf-bpm" onClick={() => setEditing(true)} title="Correct the tempo if the guess is off">
                  {Math.round(referenceTempo(reference) * 10) / 10} BPM{reference.tempoOverride ? " (set)" : ""}
                </button>
              )}
              {" · "}
              {a.key?.label || keyLabel(a.key?.tonic || 0, a.key?.mode)} · {formatTime(a.duration).replace(/\.\d$/, "")}
            </span>
          ) : (
            <span className={reference.status === "error" ? "sf-error-text" : ""}>{reference.error || statusText}</span>
          )}
        </div>
        <button type="button" className="sf-icon is-quiet" onClick={onRemove} disabled={reference.status === "uploading"} aria-label={`Remove ${reference.name}`}>
          <X size={15} />
        </button>
      </div>
      {busy ? <div className="sf-progress" aria-hidden="true" /> : null}
      {a?.peaks ? (
        <Waveform
          className="is-mini"
          peaks={a.peaks}
          duration={a.duration}
          playKey={`ref:${reference.id}`}
          onSeek={(t) => onPreview(t)}
          label={`${reference.name} waveform`}
        />
      ) : null}
      {reference.status === "ready" && notesText(reference) ? (
        <p className={`sf-ref__notes ${reference.notesState === "error" ? "is-error" : ""}`}>{notesText(reference)}</p>
      ) : null}
      {reference.tempoOverride && editing === false && reference.status === "ready" ? (
        <button type="button" className="sf-link" onClick={() => onTempo(null)}>
          Use the detected tempo ({Math.round(a.tempo * 10) / 10})
        </button>
      ) : null}
    </div>
  );
}

export default function Sources({ refs, playingKey, preview, removeReference, setTempo, addFiles }) {
  const fileInput = useRef(null);
  const slots = Array.from({ length: MAX_REFERENCES - refs.length });
  return (
    <section className="core-card sf-tab-tracks">
      <header className="core-card__header">
        <div>
          <h2>References</h2>
          <p>Up to three tracks to cut from.<span className="sf-keys"> Drop files anywhere.</span></p>
        </div>
        <span className="sf-count">
          {refs.length}/{MAX_REFERENCES}
        </span>
      </header>
      <div className="core-card__body sf-refs">
        {refs.map((r) => (
          <ReferenceCard
            key={r.id}
            reference={r}
            playing={playingKey === `ref:${r.id}`}
            onPreview={(from) => preview(r, typeof from === "number" ? from : undefined)}
            onRemove={() => removeReference(r)}
            onTempo={(v) => setTempo(r, v)}
          />
        ))}
        {slots.map((_, i) => (
          <button key={`slot-${i}`} type="button" className="sf-slot" onClick={() => fileInput.current?.click()}>
            <Plus size={16} />
            <span>Add a track</span>
            <small>WAV, AIFF, MP3, M4A, FLAC</small>
          </button>
        ))}
        <input
          ref={fileInput}
          type="file"
          accept={ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>
    </section>
  );
}
