// Sample Forge — the one page: references on the left, the current sample and
// its adjustments on the right, the library underneath.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Dices,
  Download,
  FolderOpen,
  LoaderCircle,
  Maximize2,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Shuffle,
  Square,
  Star,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X
} from "lucide-react";
import { api, upload } from "./api.js";
import { analyzeBuffer, decodeReference, player, renderSample, resumeAudio } from "./audio.js";
import Waveform from "./Waveform.jsx";
import Visualizer from "./Visualizer.jsx";
import FullScreen from "./FullScreen.jsx";
import { ANALYSIS_VERSION, keyLabel } from "../lib/engine/analysis.js";
import { crushBits, waveformPeaks } from "../lib/engine/dsp.js";
import { newSeed } from "../lib/engine/rng.js";
import {
  MAX_DURATION,
  MAX_REFERENCES,
  MIN_DURATION,
  ROLE_LABELS,
  describeLayer,
  formatTime,
  generatedControls,
  makeRecipe,
  recipeSummary,
  referenceTempo,
  varyRecipe
} from "../lib/engine/recipe.js";
import { encodeWav } from "../lib/engine/wav.js";

const ACCEPT = "audio/*,.wav,.wave,.aif,.aiff,.aifc,.mp3,.m4a,.aac,.flac,.caf";
const MAX_BYTES = 250 * 1024 * 1024;

const pct = (v) => `${Math.round(v * 100)}%`;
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

function useStored(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? initial : JSON.parse(raw);
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // private mode: keep it in memory
    }
  }, [key, value]);
  return [value, setValue];
}

function ago(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}

const withPeaks = (rendered) => ({ ...rendered, peaks: waveformPeaks([rendered.left, rendered.right], 900) });

// ---------------------------------------------------------------------------
// References
// ---------------------------------------------------------------------------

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
      {reference.tempoOverride && editing === false && reference.status === "ready" ? (
        <button type="button" className="sf-link" onClick={() => onTempo(null)}>
          Use the detected tempo ({Math.round(a.tempo * 10) / 10})
        </button>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

export default function Forge() {
  const [boot, setBoot] = useState(null);
  const [fatal, setFatal] = useState("");
  const [refs, setRefs] = useState([]);
  const [samples, setSamples] = useState([]);
  const [current, setCurrent] = useState(null);
  const [rendering, setRendering] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fullScreen, setFullScreen] = useState(false);
  const [notice, setNotice] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [playingKey, setPlayingKey] = useState(null);
  const [duration, setDuration] = useStored("sf.duration", 10);
  const [mood, setMood] = useStored("sf.mood", "any");
  const [loop, setLoop] = useStored("sf.loop", true);

  const buffers = useRef(new Map());
  const fileInput = useRef(null);
  const currentRef = useRef(null);
  currentRef.current = current;
  const renderToken = useRef(0);
  const saveTimer = useRef(0);
  const renderTimer = useRef(0);

  useEffect(() => player.subscribe((key) => setPlayingKey(key)), []);
  useEffect(() => player.setLoop(loop), [loop]);

  const say = useCallback((tone, text, action) => {
    setNotice({ tone, text, action, at: Date.now() });
  }, []);
  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice((n) => (n === notice ? null : n)), notice.action ? 9000 : 5000);
    return () => clearTimeout(t);
  }, [notice]);

  const patchRef = (id, changes) => setRefs((list) => list.map((r) => (r.id === id ? { ...r, ...changes } : r)));

  // ---- references --------------------------------------------------------

  const loadReference = useCallback(async (reference) => {
    try {
      patchRef(reference.id, { status: "loading", error: "" });
      const buffer = await decodeReference(reference.id);
      buffers.current.set(reference.id, buffer);
      let analysis = reference.analysis;
      if (!analysis || analysis.version !== ANALYSIS_VERSION) {
        patchRef(reference.id, { status: "analysing" });
        analysis = await analyzeBuffer(buffer);
        const saved = await api(`/api/references/${reference.id}`, { method: "PATCH", body: { analysis } });
        analysis = saved.reference.analysis;
      }
      patchRef(reference.id, { status: "ready", analysis });
    } catch (error) {
      patchRef(reference.id, { status: "error", error: error.message });
    }
  }, []);

  // A reference can reach the page three ways (the library at start, the page's own
  // upload, a file handed over by the Mac app); its audio is read once, by the first.
  const reading = useRef(new Set());
  const readOnce = useCallback(
    (reference) => {
      if (reading.current.has(reference.id)) return;
      reading.current.add(reference.id);
      loadReference(reference);
    },
    [loadReference]
  );

  useEffect(() => {
    api("/api/state")
      .then((state) => {
        setBoot(state);
        setSamples(state.samples);
        setRefs(state.references.map((r) => ({ ...r, status: "loading" })));
        state.references.forEach((r) => readOnce(r));
      })
      .catch((error) => setFatal(error.message));
  }, [readOnce]);

  const addFiles = useCallback(
    async (fileList) => {
      const files = [...(fileList || [])];
      if (!files.length) return;
      const free = MAX_REFERENCES - refs.length;
      if (free <= 0) {
        say("warning", "Three references at most. Remove one to add another.");
        return;
      }
      if (files.length > free) say("warning", `Only ${free} more reference${free === 1 ? "" : "s"} fit, so the first ${free} were added.`);
      for (const file of files.slice(0, free)) {
        if (file.size > MAX_BYTES) {
          say("error", `${file.name} is over 250 MB.`);
          continue;
        }
        const temp = `upload-${Math.random().toString(36).slice(2)}`;
        setRefs((list) => [...list, { id: temp, name: file.name.replace(/\.[a-z0-9]{2,4}$/i, ""), status: "uploading" }]);
        try {
          const { reference, duplicate } = await upload("/api/references", file, { "X-Filename": encodeURIComponent(file.name) });
          if (duplicate) {
            setRefs((list) => list.filter((r) => r.id !== temp));
            say("info", `${reference.name} is already loaded.`);
            continue;
          }
          // A handover may have listed it already while this upload was answering.
          setRefs((list) =>
            list.some((r) => r.id === reference.id)
              ? list.filter((r) => r.id !== temp)
              : list.map((r) => (r.id === temp ? { ...reference, status: "loading" } : r))
          );
          readOnce(reference);
        } catch (error) {
          setRefs((list) => list.filter((r) => r.id !== temp));
          say("error", `${file.name}: ${error.message}`);
        }
      }
    },
    [refs.length, readOnce, say]
  );

  // ---- files handed over by the Mac app ------------------------------------
  // Open With, a file dropped on the Dock icon, or another app running
  // `open -b io.dgtl.sample-forge song.wav` reaches the native window. It posts each
  // file to /api/references just as addFiles does (this page's session cookie, no
  // Origin), then calls sampleForgeHandedOver with what the server answered. The page
  // lists whatever the library gained and reads it like a dropped file. In a browser
  // (npm run dev) there is no window.webkit, so none of this runs.

  const syncReferences = useCallback(async () => {
    const state = await api("/api/state");
    const added = state.references.filter((r) => !reading.current.has(r.id));
    if (!added.length) return;
    setRefs((list) => {
      const listed = new Set(list.map((r) => r.id));
      return [...list, ...added.filter((r) => !listed.has(r.id)).map((r) => ({ ...r, status: "loading" }))];
    });
    added.forEach((r) => readOnce(r));
  }, [readOnce]);

  useEffect(() => {
    const bridge = window.webkit?.messageHandlers?.sampleForge;
    if (!boot || !bridge) return undefined;
    window.sampleForgeHandedOver = async (files) => {
      const notes = [];
      for (const { name, status, body, error } of files || []) {
        let data = {};
        try {
          data = JSON.parse(body || "{}");
        } catch {
          data = {};
        }
        if (data.duplicate) notes.push(["info", `${data.reference?.name || name} is already loaded.`]);
        else if (!(status >= 200 && status < 300 && data.reference)) {
          notes.push(["error", `${name}: ${data.error || error || "Sample Forge couldn't add it."}`]);
        }
      }
      try {
        await syncReferences();
      } catch (syncError) {
        notes.push(["error", syncError.message]);
      }
      if (notes.length) say(notes.some(([tone]) => tone === "error") ? "error" : "info", notes.map(([, text]) => text).join(" "));
      return true;
    };
    bridge.postMessage("ready"); // the window holds files opened before now until it hears this
    return () => {
      delete window.sampleForgeHandedOver;
    };
  }, [boot, syncReferences, say]);

  const removeReference = async (reference) => {
    const used = samples.some((s) => s.recipe.layers.some((l) => l.ref === reference.id));
    if (used && !window.confirm(`Remove ${reference.name}? Samples made from it can no longer be played or adjusted (exported WAVs are kept).`)) return;
    try {
      if (!reference.id.startsWith("upload-")) await api(`/api/references/${reference.id}`, { method: "DELETE" });
      if (player.key === `ref:${reference.id}`) player.stop();
      buffers.current.delete(reference.id);
      setRefs((list) => list.filter((r) => r.id !== reference.id));
    } catch (error) {
      say("error", error.message);
    }
  };

  const setTempo = async (reference, value) => {
    try {
      const { reference: saved } = await api(`/api/references/${reference.id}`, { method: "PATCH", body: { tempoOverride: value } });
      patchRef(reference.id, { tempoOverride: saved.tempoOverride });
    } catch (error) {
      say("error", error.message);
    }
  };

  const preview = async (reference, from) => {
    const buffer = buffers.current.get(reference.id);
    if (!buffer) return;
    const key = `ref:${reference.id}`;
    if (player.key === key && from === undefined) return player.stop();
    await player.play(buffer, { key, loop: false, from: from || 0 });
  };

  // ---- rendering ---------------------------------------------------------

  const ready = refs.filter((r) => r.status === "ready" && r.analysis && buffers.current.has(r.id));
  const sources = useCallback(() => {
    const out = {};
    for (const r of refs) if (r.status === "ready" && buffers.current.has(r.id)) out[r.id] = { buffer: buffers.current.get(r.id), analysis: r.analysis };
    return out;
  }, [refs]);
  const engineRefs = () => ready.map((r) => ({ id: r.id, name: r.name, analysis: r.analysis, tempoOverride: r.tempoOverride }));

  const missingFor = (sample) => sample.recipe.layers.filter((l) => !ready.some((r) => r.id === l.ref)).map((l) => l.refName);

  const generate = async (base = null) => {
    if (busy || !ready.length) return;
    resumeAudio();
    setBusy(true);
    try {
      const seed = newSeed();
      const recipe = base ? varyRecipe(base.recipe, engineRefs(), { seed, duration }) : makeRecipe(engineRefs(), { seed, duration, mood });
      const rendered = withPeaks(await renderSample(recipe, {}, sources()));
      const { sample } = await api("/api/samples", { method: "POST", body: { recipe, adjust: {}, parent: base?.id || null } });
      setSamples((list) => [sample, ...list]);
      setCurrent({ sample, rendered });
      await player.play(rendered.buffer, { key: sample.id, loop });
    } catch (error) {
      say("error", error.message);
    } finally {
      setBusy(false);
    }
  };

  const open = async (sample, { play = true } = {}) => {
    const missing = missingFor(sample);
    if (missing.length) {
      say("warning", `This sample needs ${[...new Set(missing)].join(" and ")}, which ${missing.length > 1 ? "are" : "is"} no longer loaded.`);
      return;
    }
    if (play) resumeAudio();
    try {
      setRendering(true);
      const rendered = withPeaks(await renderSample(sample.recipe, sample.adjust, sources()));
      setCurrent({ sample, rendered });
      if (play) await player.play(rendered.buffer, { key: sample.id, loop });
    } catch (error) {
      say("error", error.message);
    } finally {
      setRendering(false);
    }
  };

  const togglePlay = async () => {
    const c = currentRef.current;
    if (!c) return;
    if (player.key === c.sample.id) player.stop();
    else await player.play(c.rendered.buffer, { key: c.sample.id, loop });
  };

  // Adjustments re-render shortly after the last change and swap in under the playhead.
  const setAdjust = (next) => {
    const c = currentRef.current;
    if (!c) return;
    const sample = { ...c.sample, adjust: next };
    currentRef.current = { ...c, sample };
    setCurrent(currentRef.current);
    setSamples((list) => list.map((s) => (s.id === sample.id ? sample : s)));

    clearTimeout(renderTimer.current);
    renderTimer.current = setTimeout(async () => {
      const token = ++renderToken.current;
      setRendering(true);
      try {
        const rendered = withPeaks(await renderSample(sample.recipe, next, sources()));
        if (token !== renderToken.current || currentRef.current?.sample.id !== sample.id) return;
        setCurrent((cur) => (cur && cur.sample.id === sample.id ? { ...cur, rendered } : cur));
        if (player.key === sample.id) await player.swap(rendered.buffer);
      } catch (error) {
        say("error", error.message);
      } finally {
        if (token === renderToken.current) setRendering(false);
      }
    }, 140);

    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      api(`/api/samples/${sample.id}`, { method: "PATCH", body: { adjust: next } }).catch((error) => say("error", error.message));
    }, 600);
  };

  /** Merge changes into the current adjustments; an undefined value puts that control back to the generated one. */
  const adjust = (changes) => {
    const c = currentRef.current;
    if (!c) return;
    const next = { ...c.sample.adjust, ...changes };
    if (changes.layers) next.layers = { ...(c.sample.adjust.layers || {}), ...changes.layers };
    for (const key of Object.keys(next)) if (next[key] === undefined || next[key] === false) delete next[key];
    setAdjust(next);
  };

  const resetAdjust = () => setAdjust({});

  const exportCurrent = async () => {
    const c = currentRef.current;
    if (!c) return;
    try {
      const wav = encodeWav([c.rendered.left, c.rendered.right], c.rendered.sampleRate, 24);
      const result = await upload(`/api/samples/${c.sample.id}/export`, wav);
      setSamples((list) => list.map((s) => (s.id === c.sample.id ? { ...s, exports: [...(s.exports || []), result] } : s)));
      say("success", `Saved ${result.file} to ${result.dir.replace(/^\/Users\/[^/]+/, "~")}.`, {
        label: "Show in Finder",
        run: () => api(`/api/samples/${c.sample.id}/reveal`, { method: "POST" }).catch((error) => say("error", error.message))
      });
    } catch (error) {
      say("error", error.message);
    }
  };

  const toggleStar = async (sample) => {
    try {
      const { sample: saved } = await api(`/api/samples/${sample.id}`, { method: "PATCH", body: { starred: !sample.starred } });
      setSamples((list) => list.map((s) => (s.id === saved.id ? { ...s, starred: saved.starred } : s)));
      setCurrent((c) => (c && c.sample.id === saved.id ? { ...c, sample: { ...c.sample, starred: saved.starred } } : c));
    } catch (error) {
      say("error", error.message);
    }
  };

  const deleteSample = async (sample) => {
    if (!window.confirm(`Delete ${sample.name}? Exported WAVs stay in the exports folder.`)) return;
    try {
      await api(`/api/samples/${sample.id}`, { method: "DELETE" });
      if (player.key === sample.id) player.stop();
      setSamples((list) => list.filter((s) => s.id !== sample.id));
      setCurrent((c) => (c && c.sample.id === sample.id ? null : c));
    } catch (error) {
      say("error", error.message);
    }
  };

  const clearUnstarred = async () => {
    const count = samples.filter((s) => !s.starred).length;
    if (!count || !window.confirm(`Delete ${count} unstarred sample${count === 1 ? "" : "s"}? Starred ones and exported WAVs stay.`)) return;
    try {
      await api("/api/samples?unstarred=1", { method: "DELETE" });
      setSamples((list) => list.filter((s) => s.starred));
      setCurrent((c) => (c && !c.sample.starred ? null : c));
      if (current && !current.sample.starred && player.key === current.sample.id) player.stop();
    } catch (error) {
      say("error", error.message);
    }
  };

  // ---- full screen ---------------------------------------------------------
  // The view is an overlay; the window also goes full screen when WebKit allows
  // it (the Mac app turns element full screen on). If the window leaves full
  // screen by itself (Esc, the green button), the overlay closes with it.

  const windowFullScreen = () => document.fullscreenElement || document.webkitFullscreenElement || null;

  const openFullScreen = () => {
    setFullScreen(true);
    const el = document.documentElement;
    const request = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!request || windowFullScreen()) return;
    try {
      request.call(el)?.catch?.(() => {});
    } catch {
      // not allowed here: the overlay still fills the window
    }
  };

  const closeFullScreen = () => {
    setFullScreen(false);
    if (!windowFullScreen()) return;
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    try {
      exit?.call(document)?.catch?.(() => {});
    } catch {
      // already out
    }
  };

  useEffect(() => {
    const onChange = () => {
      if (!windowFullScreen()) setFullScreen(false);
    };
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("webkitfullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("webkitfullscreenchange", onChange);
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("sf-locked", fullScreen);
  }, [fullScreen]);

  // ---- keyboard and drag-and-drop ----------------------------------------

  const keyActions = useRef({});
  keyActions.current = {
    generate,
    togglePlay,
    vary: () => current && generate(current.sample),
    exportCurrent,
    loop: () => setLoop((l) => !l),
    fullScreen: () => (fullScreen ? closeFullScreen() : openFullScreen()),
    escape: () => fullScreen && closeFullScreen()
  };
  useEffect(() => {
    const onKey = (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.target.closest?.("input, textarea, select, [contenteditable]")) return;
      const k = keyActions.current;
      if (event.code === "Space") {
        event.preventDefault();
        k.togglePlay();
      } else if (event.key === "g") k.generate();
      else if (event.key === "v") k.vary();
      else if (event.key === "l") k.loop();
      else if (event.key === "e") k.exportCurrent();
      else if (event.key === "f") k.fullScreen();
      else if (event.key === "Escape") k.escape();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    let depth = 0;
    const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
    const enter = (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      setDragging(true);
    };
    const over = (e) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = hasFiles(e) ? "copy" : "none";
    };
    const leave = () => {
      depth = Math.max(0, depth - 1);
      if (!depth) setDragging(false);
    };
    const drop = (e) => {
      e.preventDefault();
      depth = 0;
      setDragging(false);
      if (e.dataTransfer?.files?.length) keyActions.current.addFiles(e.dataTransfer.files);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, []);
  keyActions.current.addFiles = addFiles;

  // ---- view --------------------------------------------------------------

  const controls = useMemo(() => (current ? generatedControls(current.sample.recipe) : null), [current?.sample.recipe]);
  const value = (key) => current?.sample.adjust?.[key] ?? controls?.[key] ?? 0;
  const touched = (key) => current?.sample.adjust?.[key] !== undefined;
  const isPlaying = current && playingKey === current.sample.id;
  const summary = current
    ? `${recipeSummary({ ...current.sample.recipe, key: current.sample.recipe.key ? { ...current.sample.recipe.key, tonic: (current.sample.recipe.key.tonic + (current.sample.adjust.pitch || 0) + 120) % 12 } : null })} · ${current.sample.recipe.duration} s`
    : "";
  const moods = boot?.moods || [];
  const slots = Array.from({ length: MAX_REFERENCES - refs.length });

  if (fatal) return <p className="core-notice is-error">{fatal}</p>;
  if (!boot) return <p className="sf-dim">Opening the library…</p>;

  return (
    <div className="sf-layout">
      {fullScreen ? (
        <FullScreen
          current={current}
          summary={summary}
          isPlaying={isPlaying}
          loop={loop}
          busy={busy}
          canGenerate={ready.length > 0}
          onTogglePlay={togglePlay}
          onLoop={() => setLoop(!loop)}
          onVary={() => current && generate(current.sample)}
          onGenerate={() => generate()}
          onSeek={(t) => current && player.play(current.rendered.buffer, { key: current.sample.id, loop, from: t })}
          onClose={closeFullScreen}
        />
      ) : null}
      {dragging ? (
        <div className="sf-drop" aria-hidden="true">
          <Upload size={28} />
          <strong>Drop audio to add it as a reference</strong>
          <span>{refs.length >= MAX_REFERENCES ? "All three slots are full: remove one first." : `${MAX_REFERENCES - refs.length} slot${MAX_REFERENCES - refs.length === 1 ? "" : "s"} free`}</span>
        </div>
      ) : null}

      {notice ? (
        <div className={`sf-toast core-notice is-${notice.tone}`} role="status">
          <span>{notice.text}</span>
          {notice.action ? (
            <button type="button" className="core-button is-ghost" onClick={notice.action.run}>
              <FolderOpen size={14} /> {notice.action.label}
            </button>
          ) : null}
          <button type="button" className="sf-icon is-quiet" onClick={() => setNotice(null)} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      ) : null}

      <div className="sf-side">
        <section className="core-card">
          <header className="core-card__header">
            <div>
              <h2>Generate</h2>
              <p>A new random sample from the references, every press.</p>
            </div>
          </header>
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
        </section>

        <section className="core-card">
          <header className="core-card__header">
            <div>
              <h2>References</h2>
              <p>Up to three tracks to cut from. Drop files anywhere.</p>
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
      </div>

      <div className="sf-main">
        <section className="core-card">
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
                <div className={`sf-stage ${rendering ? "is-rendering" : ""}`}>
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
                  <button type="button" className="core-button" onClick={() => generate(current.sample)} disabled={busy} title="Same cuts, new patterns, pitches and effects">
                    <Shuffle size={16} /> Vary <kbd>V</kbd>
                  </button>
                  <span className="sf-transport__spacer" />
                  <button type="button" className="core-button" onClick={exportCurrent} disabled={rendering}>
                    <Download size={16} /> Export WAV <kbd>E</kbd>
                  </button>
                </div>
                <ul className="sf-layers">
                  {current.sample.recipe.layers.map((layer) => (
                    <li key={layer.id}>
                      <strong>
                        {ROLE_LABELS[layer.role]} <span>from {layer.refName}</span>
                      </strong>
                      <span>{describeLayer(layer).join(" · ")}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          ) : (
            <div className="core-empty sf-empty">
              <Dices size={26} />
              <strong>No sample yet</strong>
              <span>{ready.length ? "Press Generate (or G) to forge one from your references." : "Add up to three reference tracks, then press Generate."}</span>
            </div>
          )}
        </section>

        {current ? (
          <section className="core-card">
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
                {SLIDERS.map((s) => {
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
                        aria-label={muted ? `Unmute ${ROLE_LABELS[layer.role]}` : `Mute ${ROLE_LABELS[layer.role]}`}
                      >
                        {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                      </button>
                      <span className="sf-mixer__name">
                        {ROLE_LABELS[layer.role]} <small>{layer.refName}</small>
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={1.5}
                        step={0.01}
                        value={la.gain ?? 1}
                        onChange={(e) => adjust({ layers: { [layer.id]: { ...la, gain: Number(e.target.value) } } })}
                        aria-label={`${ROLE_LABELS[layer.role]} level`}
                      />
                      <output>{pct(la.gain ?? 1)}</output>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        ) : null}

        <section className="core-card">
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
                    <button type="button" className="sf-library__name" onClick={() => open(s, { play: false })} disabled={missing.length > 0}>
                      <strong>{s.name}</strong>
                      <span>
                        {missing.length ? `Needs ${[...new Set(missing)].join(", ")}` : `${recipeSummary(s.recipe)} · ${s.recipe.duration} s`}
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
      </div>
    </div>
  );
}
