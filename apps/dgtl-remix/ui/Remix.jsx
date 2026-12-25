// DGTL Remix — the main screen: two decks, the mixer between them, and the
// mashups made so far. The server does the heavy work (stems, stretching,
// mastering) in jobs; this page follows them over /api/events.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FolderOpen, KeyRound, LoaderCircle, Play, Shuffle, Sparkles, Square, Trash2, Wand2, X } from "lucide-react";
import { DECKS, defaultDeck, planMix } from "../lib/mixplan.js";
import { api, upload } from "./api.js";
import { player } from "./audio.js";
import Deck from "./Deck.jsx";
import Visualizer from "./Visualizer.jsx";
import Waveform from "./Waveform.jsx";
import { HAS_LINKS } from "./portable.js";

const formatTime = (s) => {
  const t = Math.max(0, Math.round(s || 0));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};
const formatBytes = (n) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : `${Math.round((n || 0) / 1024 ** 2)} MB`);

const RENDER_STAGES = { queued: "Waiting", starting: "Starting", mixing: "Syncing and mixing the stems", measuring: "Measuring loudness", mastering: "Mastering", checking: "Checking the peaks", encoding: "Writing the MP3", finishing: "Finishing" };

function usePlayKey() {
  const [key, setKey] = useState(player.key);
  useEffect(() => player.subscribe(setKey), []);
  return key;
}

function Mixer({ plan, planError, session, setSession, tracks, renderJob, onGenerate, canGenerate }) {
  const master = session.master;
  const masterTrack = tracks[master];
  const busy = renderJob && ["queued", "running"].includes(renderJob.status);
  const pct = Math.round((renderJob?.progress || 0) * 100);
  return (
    <aside className="core-card rx-mixer" aria-label="Mixer">
      <div className="rx-mixer__top">
        <p className="core-eyebrow">Mashup</p>
        <div className="rx-big">
          <span>{plan ? plan.tempo.toFixed(1) : "—"}</span>
          <small>BPM</small>
        </div>
        <div className="rx-mixer__key">
          <KeyRound size={13} aria-hidden /> {plan?.key?.label || "—"}
        </div>
        <p className="rx-dim rx-mixer__who">{masterTrack ? `Deck ${master.toUpperCase()} leads` : "Load a track to start"}</p>
      </div>

      <div className="rx-mixer__rows">
        {DECKS.map((d) => {
          const p = plan?.decks?.[d];
          return (
            <div key={d} className="rx-mixer__row">
              <span className="rx-deck__letter is-small">{d.toUpperCase()}</span>
              <span className="rx-mixer__kept">{p ? (p.kept.length ? p.kept.map((s) => ({ vocals: "Vox", drums: "Beat", bass: "Bass", other: "Mel" })[s]).join(" · ") : "Muted") : "—"}</span>
              <output>{p ? (p.isMaster ? "master" : `${p.tempoChange > 0 ? "+" : p.tempoChange < 0 ? "−" : ""}${Math.abs(p.tempoChange).toFixed(1)}%${p.shift ? ` ${p.shift > 0 ? "+" : "−"}${Math.abs(p.shift)}st` : ""}`) : ""}</output>
            </div>
          );
        })}
      </div>

      <div className="rx-mixer__controls">
        <button type="button" className={`rx-chip ${session.keyLock ? "is-on" : ""}`} aria-pressed={session.keyLock} onClick={() => setSession({ ...session, keyLock: !session.keyLock })} title="Move the other deck's vocals, bass and melody into the master's key">
          <KeyRound size={13} aria-hidden /> Key match
        </button>
        <button type="button" className="rx-chip" onClick={() => setSession({ ...session, master: master === "a" ? "b" : "a" })} title="Swap which deck leads">
          <Shuffle size={13} aria-hidden /> Swap master
        </button>
      </div>

      <div className="rx-mixer__go">
        {plan && <p className="rx-dim rx-length">{formatTime(plan.seconds)} long · mastered to −14 LUFS</p>}
        {planError && <p className="rx-dim rx-length">{planError}</p>}
        <button type="button" className="core-button is-primary rx-go" disabled={!canGenerate || busy} onClick={onGenerate}>
          {busy ? <LoaderCircle size={18} className="rx-spin" aria-hidden /> : <Wand2 size={18} aria-hidden />}
          {busy ? `${RENDER_STAGES[renderJob.stage] || "Working"}${pct ? ` · ${pct}%` : ""}` : "Generate mashup"}
        </button>
        {renderJob?.status === "error" && <p className="core-notice is-error">{renderJob.error}</p>}
      </div>
    </aside>
  );
}

function MixCard({ mix, playKey, onReveal, onForget }) {
  const key = `mix:${mix.id}`;
  const playing = playKey === key;
  return (
    <div className="rx-mix">
      <div className="rx-mix__top">
        <button type="button" className={`rx-icon ${playing ? "is-on" : ""}`} onClick={() => (playing ? player.stop() : player.play(`/api/mixes/${mix.id}/audio`, { key }))} aria-label={playing ? "Stop" : `Play ${mix.name}`}>
          {playing ? <Square size={14} aria-hidden /> : <Play size={14} aria-hidden />}
        </button>
        <div className="rx-mix__meta">
          <strong title={mix.name}>{mix.name}</strong>
          <span>
            {formatTime(mix.seconds)} · {mix.tempo?.toFixed?.(1)} BPM{mix.key ? ` · ${mix.key}` : ""} · {new Date(mix.createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
          </span>
        </div>
        <button type="button" className="rx-icon is-quiet" onClick={onReveal} title="Show in Finder" aria-label="Show in Finder">
          <FolderOpen size={15} aria-hidden />
        </button>
        <button type="button" className="rx-icon is-quiet" onClick={onForget} title="Remove from this list (the files stay)" aria-label="Remove from the list">
          <X size={15} aria-hidden />
        </button>
      </div>
      <Waveform peaks={mix.peaks} duration={mix.seconds} playKey={key} className="is-mini" onSeek={(t) => (playing ? player.seek(t) : player.play(`/api/mixes/${mix.id}/audio`, { key, from: t }))} label={`${mix.name} waveform`} />
      <p className="rx-mix__recipe">
        {Object.entries(mix.decks || {}).map(([d, info]) => (
          <span key={d}>
            <b>{d.toUpperCase()}</b> {info.track}: {info.kept.length ? info.kept.map((s) => ({ vocals: "vocals", drums: "beat", bass: "bass", other: "melody" })[s]).join(", ") : "muted"} ({info.change})
          </span>
        ))}
      </p>
    </div>
  );
}

export default function Remix() {
  const [state, setState] = useState(null);
  const [session, setSessionState] = useState(null);
  const [toast, setToast] = useState(null);
  const [uploading, setUploading] = useState({});
  const [fetching, setFetching] = useState({}); // deck -> job id
  const [renderJobId, setRenderJobId] = useState(null);
  const [dragDeck, setDragDeck] = useState(null);
  const playKey = usePlayKey();
  const saveTimer = useRef(null);
  const fetchingRef = useRef(fetching);
  fetchingRef.current = fetching;

  const notify = useCallback((message, kind = "error") => setToast({ message, kind, at: Date.now() }), []);

  const refresh = useCallback(async () => {
    const next = await api("/api/state");
    setState(next);
    setSessionState((current) => current || next.session);
    return next;
  }, []);

  useEffect(() => {
    refresh().catch((error) => notify(error.message));
  }, [refresh, notify]);

  // Live updates: jobs, tracks and mixes.
  useEffect(() => {
    const source = new EventSource("/api/events");
    source.addEventListener("job", (event) => {
      const job = JSON.parse(event.data);
      setState((s) => (s ? { ...s, jobs: [job, ...s.jobs.filter((j) => j.id !== job.id)] } : s));
      if (job.kind === "fetch" && job.status !== "queued" && job.status !== "running") {
        const deck = Object.keys(fetchingRef.current).find((d) => fetchingRef.current[d] === job.id);
        if (deck) {
          setFetching((f) => ({ ...f, [deck]: null }));
          if (job.status === "done" && job.result?.trackId) loadTrackOnDeck(deck, job.result.trackId);
          if (job.status === "error") notify(job.error);
        }
      }
      if (job.kind === "update" && job.status === "done") notify("yt-dlp is up to date.", "success");
      if (job.kind === "update" && job.status === "error") notify(job.error);
    });
    source.addEventListener("track", (event) => {
      const track = JSON.parse(event.data);
      setState((s) => (s ? { ...s, tracks: [track, ...s.tracks.filter((t) => t.id !== track.id)] } : s));
    });
    source.addEventListener("mix", (event) => {
      const mix = JSON.parse(event.data);
      setState((s) => (s ? { ...s, mixes: [mix, ...s.mixes.filter((m) => m.id !== mix.id)] } : s));
    });
    source.onerror = () => {};
    return () => source.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The decks are saved as they change, so a reload or a restart keeps them.
  const setSession = useCallback((next) => {
    setSessionState(next);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => api("/api/session", { method: "PUT", body: next }).catch(() => {}), 400);
  }, []);

  const sessionRef = useRef(session);
  sessionRef.current = session;
  const updateDeck = useCallback((deck, patch) => {
    const current = sessionRef.current;
    setSession({ ...current, decks: { ...current.decks, [deck]: { ...current.decks[deck], ...patch } } });
  }, [setSession]);

  const loadTrackOnDeck = useCallback(
    (deck, trackId) => {
      const current = sessionRef.current;
      const other = deck === "a" ? "b" : "a";
      const fresh = defaultDeck(trackId);
      // A first track on an empty pair leads; a second one doesn't steal master.
      const master = current.decks[other].trackId ? current.master : deck;
      setSession({ ...current, master, decks: { ...current.decks, [deck]: fresh } });
    },
    [setSession]
  );

  const byId = useMemo(() => Object.fromEntries((state?.tracks || []).map((t) => [t.id, t])), [state?.tracks]);
  const deckTracks = useMemo(() => (session ? { a: byId[session.decks.a.trackId] || null, b: byId[session.decks.b.trackId] || null } : { a: null, b: null }), [session, byId]);

  const { plan, planError } = useMemo(() => {
    if (!session) return { plan: null, planError: null };
    const decks = {};
    for (const d of DECKS) if (deckTracks[d]?.analysis) decks[d] = { ...session.decks[d], analysis: deckTracks[d].analysis };
    if (!Object.keys(decks).length) return { plan: null, planError: null };
    const master = decks[session.master] ? session.master : Object.keys(decks)[0];
    try {
      return { plan: planMix({ decks, master, keyLock: session.keyLock }), planError: null };
    } catch (error) {
      return { plan: null, planError: error.message };
    }
  }, [session, deckTracks]);

  const jobFor = (kind, trackId) => state?.jobs.find((j) => j.kind === kind && j.trackId === trackId && ["queued", "running"].includes(j.status)) || null;
  const renderJob = state?.jobs.find((j) => j.id === renderJobId) || null;

  const onFile = async (deck, file) => {
    setUploading((u) => ({ ...u, [deck]: true }));
    try {
      const result = await upload("/api/tracks", file, { "X-Filename": encodeURIComponent(file.name) });
      setState((s) => ({ ...s, tracks: [result.track, ...s.tracks.filter((t) => t.id !== result.track.id)] }));
      loadTrackOnDeck(deck, result.track.id);
      if (result.separation?.error) notify(result.separation.error, "warning");
    } catch (error) {
      notify(error.message);
    } finally {
      setUploading((u) => ({ ...u, [deck]: false }));
    }
  };

  const onLink = async (deck, url) => {
    try {
      const { job } = await api("/api/tracks/link", { method: "POST", body: { url } });
      setFetching((f) => ({ ...f, [deck]: job.id }));
      setState((s) => ({ ...s, jobs: [job, ...s.jobs] }));
      return true;
    } catch (error) {
      notify(error.message);
      return false;
    }
  };

  const separate = async (trackId) => {
    try {
      await api(`/api/tracks/${trackId}/separate`, { method: "POST" });
    } catch (error) {
      notify(error.message);
    }
  };

  // A track put back on a deck whose stems were cleared gets separated again.
  useEffect(() => {
    for (const d of DECKS) {
      const t = deckTracks[d];
      if (t && t.stems?.status === "none" && state?.tools?.worker && !jobFor("separate", t.id)) separate(t.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deckTracks.a?.id, deckTracks.b?.id, deckTracks.a?.stems?.status, deckTracks.b?.stems?.status]);

  const eject = (deck) => {
    if (playKey?.includes(`:${deck}`)) player.stop();
    const current = sessionRef.current;
    setSession({ ...current, decks: { ...current.decks, [deck]: defaultDeck() } });
  };

  const generate = async () => {
    try {
      const { job } = await api("/api/mixes", { method: "POST", body: { ...session, master: plan?.master || session.master } });
      setRenderJobId(job.id);
      setState((s) => ({ ...s, jobs: [job, ...s.jobs] }));
    } catch (error) {
      notify(error.message);
    }
  };

  const reveal = async (mix) => {
    try {
      await api(`/api/mixes/${mix.id}/reveal`, { method: "POST" });
    } catch (error) {
      notify(error.message);
    }
  };
  const forget = async (mix) => {
    if (playKey === `mix:${mix.id}`) player.stop();
    await api(`/api/mixes/${mix.id}`, { method: "DELETE" }).catch((error) => notify(error.message));
    setState((s) => ({ ...s, mixes: s.mixes.filter((m) => m.id !== mix.id) }));
  };
  const clearCache = async () => {
    if (!window.confirm("Delete the stems of every track that isn't on a deck? They can be separated again later.")) return;
    const { freed } = await api("/api/cache/stems", { method: "DELETE" });
    notify(`Freed ${formatBytes(freed)}.`, "success");
    refresh();
  };
  const updateYtDlp = async () => {
    try {
      const { job } = await api("/api/tools/yt-dlp", { method: "POST" });
      setState((s) => ({ ...s, jobs: [job, ...s.jobs] }));
      notify("Updating yt-dlp…", "info");
    } catch (error) {
      notify(error.message);
    }
  };

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), toast.kind === "error" ? 9000 : 4000);
    return () => clearTimeout(t);
  }, [toast]);

  if (!state || !session) {
    return (
      <div className="rx-loading">
        <LoaderCircle size={20} className="rx-spin" aria-hidden /> Opening DGTL Remix…
      </div>
    );
  }

  const tools = state.tools;
  const canGenerate = Boolean(plan) && DECKS.every((d) => !plan.decks[d] || !plan.decks[d].kept.length || deckTracks[d]?.stems?.status === "ready") && tools.rubberband;
  const latest = state.mixes[0];

  const dropProps = (deck) => ({
    onDragOver: (e) => {
      if ([...(e.dataTransfer?.types || [])].includes("Files")) {
        e.preventDefault();
        setDragDeck(deck);
      }
    },
    onDragLeave: () => setDragDeck((d) => (d === deck ? null : d)),
    onDrop: (e) => {
      e.preventDefault();
      setDragDeck(null);
      const file = e.dataTransfer?.files?.[0];
      if (file) onFile(deck, file);
    }
  });

  return (
    <>
      {(!tools.worker || !tools.ffmpeg || !tools.rubberband) && (
        <div className="core-notice is-warning rx-setup">
          {!tools.ffmpeg && <p>ffmpeg isn't installed. Install it with Homebrew (brew install ffmpeg), then reopen the app.</p>}
          {tools.ffmpeg && !tools.rubberband && <p>This ffmpeg has no rubberband filter, so decks can't be stretched. Install Homebrew's ffmpeg (brew install ffmpeg).</p>}
          {!tools.worker && (
            <p>
              The stem separator isn't set up. Run <code>bash native/setup-worker.sh</code> in the DGTL Remix folder (about 1 GB, once), then reopen the app.
            </p>
          )}
        </div>
      )}

      <div className="rx-desk">
        {DECKS.map((d) => (
          <div key={d} className={`rx-deck-wrap ${dragDeck === d ? "is-drop" : ""} ${d === "b" ? "is-right" : ""}`} {...dropProps(d)}>
            <Deck
              id={d}
              deck={session.decks[d]}
              track={deckTracks[d]}
              isMaster={(plan?.master || session.master) === d && Boolean(deckTracks[d])}
              plan={plan}
              separation={deckTracks[d] ? jobFor("separate", deckTracks[d].id) : null}
              fetchJob={fetching[d] ? state.jobs.find((j) => j.id === fetching[d]) || { stage: "queued", progress: 0 } : null}
              uploading={Boolean(uploading[d])}
              playKey={playKey}
              onChange={(patch) => updateDeck(d, patch)}
              onFile={(file) => onFile(d, file)}
              onLink={(url) => onLink(d, url)}
              onEject={() => eject(d)}
              onMaster={() => setSession({ ...session, master: d })}
              onSeparate={() => separate(deckTracks[d].id)}
            />
          </div>
        ))}
        <Mixer plan={plan} planError={planError} session={session} setSession={setSession} tracks={deckTracks} renderJob={renderJob} onGenerate={generate} canGenerate={canGenerate} />
      </div>

      <section className="core-card rx-results" aria-label="Mashups">
        <div className="core-card__header">
          <div>
            <h2>Mashups</h2>
            <p>Saved as WAV and MP3 in {state.exportDir}</p>
          </div>
          <div className="core-actions">
            <button type="button" className="core-button is-ghost" onClick={() => api("/api/exports", { method: "POST" }).catch((e) => notify(e.message))}>
              <FolderOpen size={15} aria-hidden /> Open folder
            </button>
          </div>
        </div>
        <div className="core-card__body">
          {latest && (
            <div className="rx-viz">
              <Visualizer label="Mashup visualizer" />
            </div>
          )}
          {state.mixes.length ? (
            <div className="rx-mixes">
              {state.mixes.slice(0, 30).map((mix) => (
                <MixCard key={mix.id} mix={mix} playKey={playKey} onReveal={() => reveal(mix)} onForget={() => forget(mix)} />
              ))}
            </div>
          ) : (
            <p className="core-empty">
              <Sparkles size={20} aria-hidden />
              <strong>No mashups yet</strong>
              <span>Load two songs, pick what to keep from each, and press Generate.</span>
            </p>
          )}
        </div>
      </section>

      <footer className="rx-foot">
        <span>
          Stem cache {formatBytes(state.usage?.used)}
          {state.usage?.free != null ? ` · ${formatBytes(state.usage.free)} free on disk` : ""}
        </span>
        <button type="button" className="rx-link-button" onClick={clearCache}>
          <Trash2 size={12} aria-hidden /> Clear stem cache
        </button>
        {HAS_LINKS && tools.worker && (
          <button type="button" className="rx-link-button" onClick={updateYtDlp}>
            Update yt-dlp{tools.versions?.yt_dlp ? ` (${tools.versions.yt_dlp})` : ""}
          </button>
        )}
        <span className="rx-foot__note">{HAS_LINKS ? "YouTube links are for" : "Use"} audio you have the rights to use. Everything stays on this Mac.</span>
        <span>v{state.version}</span>
      </footer>

      {toast && (
        <div className={`core-notice rx-toast is-${toast.kind}`} role="status">
          <span>{toast.message}</span>
          <button type="button" className="rx-icon is-quiet" onClick={() => setToast(null)} aria-label="Dismiss">
            <X size={14} aria-hidden />
          </button>
        </div>
      )}
    </>
  );
}
