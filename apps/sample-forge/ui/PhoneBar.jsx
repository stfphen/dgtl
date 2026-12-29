// The phone layout's bottom bar: the three actions you need all the time and the
// tabs that show one part of the page at a time. forge.css shows it on phone-sized
// screens only, and hides the cards that belong to the other tabs there. On a
// larger window (the Mac app never goes that narrow) every card shows and the bar doesn't.

import { AudioLines, AudioWaveform, Dices, LibraryBig, LoaderCircle, Play, Shuffle, SlidersHorizontal, Square } from "lucide-react";

const TABS = [
  { id: "design", label: "Design", Icon: SlidersHorizontal },
  { id: "sample", label: "Sample", Icon: AudioWaveform },
  { id: "tracks", label: "Tracks", Icon: AudioLines },
  { id: "library", label: "Library", Icon: LibraryBig }
];

export default function PhoneBar({ tab, onTab, isPlaying, hasSample, busy, canGenerate, onTogglePlay, onVary, onGenerate }) {
  return (
    <div className="sf-phonebar">
      <div className="sf-phonebar__actions">
        <button type="button" className="core-button" onClick={onTogglePlay} disabled={!hasSample}>
          {isPlaying ? <Square size={16} /> : <Play size={16} />} {isPlaying ? "Stop" : "Play"}
        </button>
        <button type="button" className="core-button" onClick={onVary} disabled={!hasSample || busy}>
          <Shuffle size={16} /> Vary
        </button>
        <button type="button" className="core-button is-primary" onClick={onGenerate} disabled={busy || !canGenerate}>
          {busy ? <LoaderCircle size={18} className="sf-spin" /> : <Dices size={18} />} {busy ? "Generating…" : "Generate"}
        </button>
      </div>
      <nav className="sf-phonebar__tabs" aria-label="Sections">
        {TABS.map(({ id, label, Icon }) => (
          <button key={id} type="button" className={tab === id ? "is-on" : ""} aria-current={tab === id ? "page" : undefined} onClick={() => onTab(id)}>
            <Icon size={18} /> {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
