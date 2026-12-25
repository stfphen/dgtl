// One deck: load a track (a file, or a YouTube link), read its tempo and key,
// correct the grid if the detection is off (½×, 2×, a typed BPM, a nudge),
// pick where it starts, and choose which stems it brings to the mix.

import { useRef, useState } from "react";
import { Crown, Disc3, Headphones, Link2, LoaderCircle, Minus, Play, Plus, RotateCcw, Square, Upload, X } from "lucide-react";
import { GAIN_DB, STEMS, STEM_LABELS, deckTempo, snapStart } from "../lib/mixplan.js";
import { player } from "./audio.js";
import Waveform from "./Waveform.jsx";
import { HAS_LINKS } from "./portable.js";

const formatTime = (s) => {
  const t = Math.max(0, Math.round(s || 0));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

const formatDb = (db) => (db === 0 ? "0 dB" : `${db > 0 ? "+" : "−"}${Math.abs(db).toFixed(db % 1 ? 1 : 0)} dB`);

const STAGES = {
  queued: "Waiting its turn",
  starting: "Starting",
  model: "Loading the stem model",
  separate: "Separating stems",
  refining: "Reading the grid from the drums",
  downloading: "Downloading",
  analysing: "Reading tempo and key"
};

function Progress({ job, fallback }) {
  const pct = Math.round((job?.progress || 0) * 100);
  return (
    <div className="rx-busy" role="status">
      <div className="rx-busy__row">
        <LoaderCircle size={14} className="rx-spin" aria-hidden />
        <span>{STAGES[job?.stage] || fallback}</span>
        <output>{job?.status === "running" && pct > 0 ? `${pct}%` : ""}</output>
      </div>
      <div className="rx-meter">
        <span style={{ width: `${Math.max(3, pct)}%` }} />
      </div>
    </div>
  );
}

function LoadPanel({ id, onFile, onLink, fetchJob, busy }) {
  const input = useRef(null);
  const [link, setLink] = useState("");
  const submit = (event) => {
    event.preventDefault();
    if (link.trim()) onLink(link.trim()).then((ok) => ok && setLink(""));
  };
  if (fetchJob) return <Progress job={fetchJob} fallback="Fetching the link" />;
  return (
    <div className="rx-load">
      <button type="button" className="rx-slot" onClick={() => input.current?.click()} disabled={busy}>
        {busy ? <LoaderCircle size={22} className="rx-spin" aria-hidden /> : <Upload size={22} aria-hidden />}
        <strong>{busy ? "Reading the track…" : `Drop a track on deck ${id.toUpperCase()}`}</strong>
        <small>or click to choose · WAV, AIFF, MP3, M4A, FLAC</small>
      </button>
      <input
        ref={input}
        type="file"
        accept="audio/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onFile(file);
        }}
      />
      {HAS_LINKS ? (
        <form className="rx-link" onSubmit={submit}>
          <Link2 size={15} aria-hidden />
          <input type="url" placeholder="Or paste a YouTube link" value={link} onChange={(e) => setLink(e.target.value)} aria-label={`YouTube link for deck ${id.toUpperCase()}`} />
          <button type="submit" className="core-button" disabled={!link.trim()}>
            Load
          </button>
        </form>
      ) : null}
    </div>
  );
}

function StemStrip({ stem, setting, onChange, disabled, onPreview, previewing }) {
  return (
    <div className={`rx-strip ${setting.on ? "is-on" : ""}`}>
      <output className="rx-strip__db">{formatDb(setting.gain)}</output>
      <input
        className="rx-fader"
        type="range"
        min={GAIN_DB.min}
        max={GAIN_DB.max}
        step={0.5}
        value={setting.gain}
        disabled={disabled || !setting.on}
        onChange={(e) => onChange({ ...setting, gain: Number(e.target.value) })}
        onDoubleClick={() => onChange({ ...setting, gain: 0 })}
        aria-label={`${STEM_LABELS[stem]} level`}
      />
      <button
        type="button"
        className={`rx-stem ${setting.on ? "is-on" : ""}`}
        aria-pressed={setting.on}
        disabled={disabled}
        onClick={() => onChange({ ...setting, on: !setting.on })}
      >
        {STEM_LABELS[stem]}
      </button>
      <button type="button" className={`rx-icon is-quiet ${previewing ? "is-on" : ""}`} disabled={disabled} onClick={onPreview} title={`Listen to the ${STEM_LABELS[stem].toLowerCase()} alone`} aria-label={`Listen to the ${STEM_LABELS[stem].toLowerCase()} alone`}>
        <Headphones size={14} aria-hidden />
      </button>
    </div>
  );
}

export default function Deck({ id, deck, track, isMaster, plan, separation, fetchJob, uploading, playKey, onChange, onFile, onLink, onEject, onMaster, onSeparate }) {
  const [bpmText, setBpmText] = useState(null);
  const a = track?.analysis;
  const stems = track?.stems?.status;
  const ready = stems === "ready";
  const deckPlan = plan?.decks?.[id];

  if (!track) {
    return (
      <section className={`core-card rx-deck ${isMaster ? "is-master" : ""}`} aria-label={`Deck ${id.toUpperCase()}`}>
        <header className="rx-deck__head">
          <span className="rx-deck__letter">{id.toUpperCase()}</span>
          <div className="rx-deck__title">
            <strong>Empty deck</strong>
            <span>Load the {id === "a" ? "first" : "second"} song</span>
          </div>
        </header>
        <div className="rx-deck__body">
          <LoadPanel id={id} onFile={onFile} onLink={onLink} fetchJob={fetchJob} busy={uploading} />
        </div>
      </section>
    );
  }

  const tempo = deckTempo({ ...deck, analysis: a });
  const start = a ? snapStart({ ...deck, analysis: a }) : 0;
  const deckKey = `deck:${id}`;
  const playing = playKey === deckKey;
  const togglePlay = () => (playing ? player.stop() : player.play(`/api/tracks/${track.id}/audio`, { key: deckKey, from: start }));
  const preview = (stem) => {
    const key = `stem:${id}:${stem}`;
    if (playKey === key) return player.stop();
    player.play(`/api/tracks/${track.id}/stems/${stem}`, { key, from: start });
  };

  const commitBpm = () => {
    if (bpmText === null) return;
    const value = Number(bpmText);
    onChange({ bpmOverride: bpmText.trim() === "" || !Number.isFinite(value) ? null : Math.min(260, Math.max(40, value)), tempoMultiplier: 1 });
    setBpmText(null);
  };

  return (
    <section className={`core-card rx-deck ${isMaster ? "is-master" : ""}`} aria-label={`Deck ${id.toUpperCase()}`}>
      <header className="rx-deck__head">
        <span className="rx-deck__letter">{id.toUpperCase()}</span>
        <div className="rx-deck__title">
          <strong title={track.name}>{track.name}</strong>
          <span>
            {track.source?.kind === "youtube" ? "YouTube" : "File"} · {formatTime(a?.duration)}
          </span>
        </div>
        <button type="button" className={`rx-chip ${isMaster ? "is-on" : ""}`} aria-pressed={isMaster} onClick={onMaster} title="The master deck sets the tempo and key; the other deck is matched to it">
          <Crown size={13} aria-hidden /> {isMaster ? "Master" : "Make master"}
        </button>
        <button type="button" className="rx-icon is-quiet" onClick={onEject} title="Eject" aria-label={`Eject deck ${id.toUpperCase()}`}>
          <X size={16} aria-hidden />
        </button>
      </header>

      <div className="rx-deck__body">
        <div className="rx-readout">
          <div className="rx-readout__cell">
            <span>BPM</span>
            {bpmText === null ? (
              <button type="button" className="rx-bpm" onClick={() => setBpmText(String(Math.round(tempo * 100) / 100))} title="Type the right tempo if the detection is off">
                {tempo.toFixed(1)}
              </button>
            ) : (
              <input
                className="rx-bpm-input"
                autoFocus
                inputMode="decimal"
                value={bpmText}
                onChange={(e) => setBpmText(e.target.value)}
                onBlur={commitBpm}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitBpm();
                  if (e.key === "Escape") setBpmText(null);
                }}
                aria-label="Tempo in BPM"
              />
            )}
            <div className="rx-mini">
              <button type="button" className={`rx-mini__b ${deck.tempoMultiplier === 0.5 ? "is-on" : ""}`} onClick={() => onChange({ tempoMultiplier: deck.tempoMultiplier === 0.5 ? 1 : 0.5, bpmOverride: null })} title="Half time: the detection doubled the tempo">
                ½×
              </button>
              <button type="button" className={`rx-mini__b ${deck.tempoMultiplier === 2 ? "is-on" : ""}`} onClick={() => onChange({ tempoMultiplier: deck.tempoMultiplier === 2 ? 1 : 2, bpmOverride: null })} title="Double time: the detection halved the tempo">
                2×
              </button>
              {(deck.bpmOverride || deck.tempoMultiplier !== 1) && (
                <button type="button" className="rx-mini__b" onClick={() => onChange({ tempoMultiplier: 1, bpmOverride: null })} title="Back to the detected tempo" aria-label="Reset tempo">
                  <RotateCcw size={11} aria-hidden />
                </button>
              )}
            </div>
          </div>
          <div className="rx-readout__cell">
            <span>Key</span>
            <strong>{a?.key?.label || "—"}</strong>
            <small>{deckPlan?.shift ? `→ ${deckPlan.key?.shifted}` : a?.key?.confidence < 0.15 ? "unsure" : ""}</small>
          </div>
          <div className="rx-readout__cell">
            <span>In mix</span>
            <strong className="rx-change">{deckPlan ? (deckPlan.isMaster ? "As is" : `${deckPlan.tempoChange > 0 ? "+" : deckPlan.tempoChange < 0 ? "−" : ""}${Math.abs(deckPlan.tempoChange).toFixed(1)}%`) : "—"}</strong>
            <small>{deckPlan && !deckPlan.isMaster ? (deckPlan.shift ? `${deckPlan.shift > 0 ? "+" : "−"}${Math.abs(deckPlan.shift)} st` : "key as is") : ""}</small>
          </div>
        </div>

        <div className="rx-stage">
          <Waveform peaks={a?.peaks} duration={a?.duration} playKey={deckKey} marker={start} onSeek={(t) => onChange({ start: t, nudge: 0 })} label={`Deck ${id.toUpperCase()} waveform: click to set where it starts`} />
        </div>
        <div className="rx-transport">
          <button type="button" className={`core-button rx-play ${playing ? "is-on" : ""}`} onClick={togglePlay}>
            {playing ? <Square size={14} aria-hidden /> : <Play size={14} aria-hidden />} {playing ? "Stop" : "Cue"}
          </button>
          <span className="rx-start">
            Starts at <strong>{formatTime(start)}</strong>
          </span>
          <span className="rx-transport__spacer" />
          <span className="rx-dim">Nudge</span>
          <button type="button" className="rx-icon" onClick={() => onChange({ nudge: deck.nudge - 1 })} title="One beat earlier" aria-label="Start one beat earlier">
            <Minus size={14} aria-hidden />
          </button>
          <output className="rx-nudge">{deck.nudge > 0 ? `+${deck.nudge}` : deck.nudge}</output>
          <button type="button" className="rx-icon" onClick={() => onChange({ nudge: deck.nudge + 1 })} title="One beat later" aria-label="Start one beat later">
            <Plus size={14} aria-hidden />
          </button>
        </div>

        <div className="rx-stems">
          <div className="rx-stems__head">
            <span>Stems</span>
            {ready && <small>Separated</small>}
          </div>
          {!ready && (stems === "queued" || stems === "running") && <Progress job={separation} fallback="Separating stems" />}
          {!ready && stems === "error" && (
            <div className="core-notice is-error rx-stems__msg">
              <span>{track.stems.error || "Separation failed."}</span>
              <button type="button" className="core-button" onClick={onSeparate}>
                Try again
              </button>
            </div>
          )}
          {!ready && (stems === "none" || !stems) && (
            <div className="core-notice rx-stems__msg">
              <span>Stems aren't separated yet.</span>
              <button type="button" className="core-button" onClick={onSeparate}>
                <Disc3 size={14} aria-hidden /> Separate
              </button>
            </div>
          )}
          <div className={`rx-strips ${ready ? "" : "is-waiting"}`}>
            {STEMS.map((stem) => (
              <StemStrip
                key={stem}
                stem={stem}
                setting={deck.stems[stem]}
                disabled={!ready}
                previewing={playKey === `stem:${id}:${stem}`}
                onPreview={() => preview(stem)}
                onChange={(next) => onChange({ stems: { ...deck.stems, [stem]: next } })}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
