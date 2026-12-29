// Sample Forge — the one page. It holds the state and the actions; the panels
// draw it: Design (or Classic) and Sources on the left, then Arrange, Sound
// and Library on the right.

import { useCallback, useEffect, useRef, useState } from "react";
import { FolderOpen, Upload, X } from "lucide-react";
import { api, upload } from "./api.js";
import { analyzeBuffer, decodeReference, player, renderSample, resumeAudio, transcribeBuffer } from "./audio.js";
import Design from "./Design.jsx";
import Classic from "./Classic.jsx";
import Sources from "./Sources.jsx";
import Arrange from "./Arrange.jsx";
import Sound from "./Sound.jsx";
import Library from "./Library.jsx";
import FullScreen from "./FullScreen.jsx";
import PhoneBar from "./PhoneBar.jsx";
import { PHONE, useStored, withPeaks } from "./util.js";
import { ANALYSIS_VERSION } from "../lib/engine/analysis.js";
import { NOTES_VERSION } from "../lib/engine/notes.js";
import { newSeed } from "../lib/engine/rng.js";
import { MAX_REFERENCES, makeRecipe, varyRecipe } from "../lib/engine/recipe.js";
import { EDIT_HOLDS, diceLayer, diceLocks, forgeSample } from "../lib/engine/forge.js";
import { durationLabel, isForge2, summaryOf } from "../lib/engine/sample.js";
import { encodeWav } from "../lib/engine/wav.js";

const MAX_BYTES = 250 * 1024 * 1024;

// ---------------------------------------------------------------------------
// References
// ---------------------------------------------------------------------------

// Five minutes of audio reads in well under a minute with WebGL.
const NOTE_READ_LIMIT = 180_000;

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
  const [tab, setTab] = useState("design"); // which cards a phone shows; a larger window shows them all
  const [notice, setNotice] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [playingKey, setPlayingKey] = useState(null);
  const [duration, setDuration] = useStored("sf.duration", 10);
  const [mood, setMood] = useStored("sf.mood", "any");
  // Forge 2 (the theory-governed generator) or Classic (the original random one).
  const [engine, setEngine] = useStored("sf.engine", "forge2");
  const [design, setDesign] = useStored("sf.design", { style: "source" });
  const [locks, setLocks] = useStored("sf.locks", {});
  const locksRef = useRef(locks);
  locksRef.current = locks;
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

  // Basic Pitch reads one reference at a time: it uses the GPU from this page.
  const noteQueue = useRef(Promise.resolve());
  const readNotes = useCallback((id) => {
    patchRef(id, { notesState: "queued", notesError: "" });
    noteQueue.current = noteQueue.current.then(async () => {
      const buffer = buffers.current.get(id);
      if (!buffer) return;
      try {
        patchRef(id, { notesState: "reading", notesProgress: 0 });
        let shown = 0;
        let late = false;
        let timer;
        const reading = transcribeBuffer(buffer, {
          onProgress: (p) => {
            if (p - shown >= 0.05 || p === 1) patchRef(id, { notesProgress: (shown = p) });
          },
          cancelled: () => late || !buffers.current.has(id)
        });
        // A read that stalls must not hold up the references queued behind it.
        const limit = new Promise((_, reject) => {
          timer = setTimeout(() => {
            late = true;
            reject(new Error("Reading the notes took too long."));
          }, NOTE_READ_LIMIT);
        });
        const notes = await Promise.race([reading, limit]).finally(() => clearTimeout(timer));
        const saved = await api(`/api/references/${id}`, { method: "PATCH", body: { notes } });
        patchRef(id, { notes: saved.reference.notes, notesState: "" });
      } catch (error) {
        if (buffers.current.has(id)) patchRef(id, { notesState: "error", notesError: error.message });
      }
    });
  }, []);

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
      if (reference.notes?.v !== NOTES_VERSION) readNotes(reference.id);
    } catch (error) {
      patchRef(reference.id, { status: "error", error: error.message });
    }
  }, [readNotes]);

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
        if (!state.references.length) setTab("tracks");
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
  const engineRefs = () => ready.map((r) => ({ id: r.id, name: r.name, analysis: r.analysis, notes: r.notes, tempoOverride: r.tempoOverride }));

  const missingFor = (sample) => sample.recipe.layers.filter((l) => !ready.some((r) => r.id === l.ref)).map((l) => l.refName);

  /** Build a recipe (Classic or Forge 2), render it, keep it in the library and play it. */
  const generate = async (base = null, forge = null) => {
    if (busy || !ready.length) return;
    resumeAudio();
    setBusy(true);
    try {
      const seed = newSeed();
      let recipe;
      if (forge) {
        recipe = forgeSample(engineRefs(), { seed, ...forge });
        setDesign(recipe.design);
      } else if (engine === "forge2" && !(base && !isForge2(base.recipe))) {
        // Generate: everything the person hasn't locked is drawn again. A held
        // pattern or set of cuts needs the current sample to hold it from.
        const holds = locks.rhythm || locks.slices;
        recipe = forgeSample(engineRefs(), { seed, design, locks, base: holds && isForge2(currentRef.current?.sample.recipe) ? currentRef.current.sample.recipe : null });
        setDesign(recipe.design);
      } else {
        recipe = base ? varyRecipe(base.recipe, engineRefs(), { seed, duration }) : makeRecipe(engineRefs(), { seed, duration, mood });
      }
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

  /** Re-roll one part of the current Forge 2 sample, holding the rest. */
  const dice = (part) => {
    const c = currentRef.current;
    if (!c || !isForge2(c.sample.recipe)) return;
    generate(c.sample, { design: { ...c.sample.recipe.design, ...lockedValues() }, locks: diceLocks(part, locks), base: c.sample.recipe, reroll: part });
  };
  /** The design values the person has locked, which a re-roll must honour too. */
  const lockedValues = () => Object.fromEntries(Object.entries(design).filter(([part]) => locks[part]));

  /** Vary: a Forge 2 sample gets a new pattern and cuts on the same chords and sound. */
  const vary = (sample) => (isForge2(sample.recipe) ? dice("rhythm") : generate(sample));

  const editDesign = (patch, lockParts) => {
    setDesign((d) => ({ ...d, ...patch }));
    if (lockParts.length) setLocks((l) => ({ ...l, ...Object.fromEntries(lockParts.map((p) => [p, true])) }));
  };
  const toggleLock = (part) => setLocks((l) => ({ ...l, [part]: !l[part] }));

  // A sample opened from the library shows its own design.
  const showDesign = (sample) => {
    if (isForge2(sample.recipe) && sample.recipe.design) setDesign(sample.recipe.design);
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
      showDesign(sample);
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

  // ---- changing the current sample -------------------------------------
  // One path for every change: the recipe (Arrange's editor) and the
  // adjustments (Sound). Each change re-renders shortly after the last one
  // and swaps in under the playhead, saves once things settle, and leaves an
  // undo step (a run of changes to one control is one step).

  const [solo, setSoloState] = useState(null);
  const soloRef = useRef(null);
  const history = useRef({ id: null, past: [], future: [], tag: null, at: 0 });
  const [historySize, setHistorySize] = useState({ undo: 0, redo: 0 });
  const pendingSave = useRef(null);

  const flushSave = useCallback(() => {
    clearTimeout(saveTimer.current);
    const pending = pendingSave.current;
    pendingSave.current = null;
    if (!pending) return Promise.resolve();
    return api(`/api/samples/${pending.id}`, { method: "PATCH", body: pending.body }).catch((error) => say("error", error.message));
  }, [say]);

  const scheduleSave = (id, fields) => {
    if (pendingSave.current && pendingSave.current.id !== id) flushSave();
    pendingSave.current = { id, body: { ...(pendingSave.current?.body || {}), ...fields } };
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(flushSave, 600);
  };

  /** The adjustments a render uses: the saved ones, with every layer but the soloed one muted. */
  const renderAdjust = (sample) => {
    const id = soloRef.current;
    if (!id || !sample.recipe.layers.some((l) => l.id === id)) return sample.adjust;
    const layers = { ...(sample.adjust.layers || {}) };
    for (const l of sample.recipe.layers) layers[l.id] = { ...(layers[l.id] || {}), mute: l.id !== id || layers[l.id]?.mute === true };
    return { ...sample.adjust, layers };
  };

  const scheduleRender = (sample) => {
    clearTimeout(renderTimer.current);
    renderTimer.current = setTimeout(async () => {
      const token = ++renderToken.current;
      setRendering(true);
      try {
        const rendered = withPeaks(await renderSample(sample.recipe, renderAdjust(sample), sources()));
        if (token !== renderToken.current || currentRef.current?.sample.id !== sample.id) return;
        setCurrent((cur) => (cur && cur.sample.id === sample.id ? { ...cur, rendered } : cur));
        if (player.key === sample.id) await player.swap(rendered.buffer);
      } catch (error) {
        say("error", error.message);
      } finally {
        if (token === renderToken.current) setRendering(false);
      }
    }, 140);
  };

  const historyFor = (id) => {
    const h = history.current;
    if (h.id !== id) Object.assign(h, { id, past: [], future: [], tag: null, at: 0 });
    return h;
  };

  /** Lock what a hand edit stands on, so Generate keeps it, and say so the first time. */
  const lockForEdit = () => {
    const missing = EDIT_HOLDS.filter((p) => !locksRef.current[p]);
    if (!missing.length) return;
    setLocks((l) => ({ ...l, ...Object.fromEntries(EDIT_HOLDS.map((p) => [p, true])) }));
    say("info", "Locked the layers, key, chords, length, pattern and cuts, so Generate keeps your edit. Unlock a row in Design to let it change.");
  };

  /** Apply { recipe?, adjust? } to the current sample. */
  const commit = (next, { tag = null, record = true, edit = false } = {}) => {
    const c = currentRef.current;
    if (!c) return;
    const h = historyFor(c.sample.id);
    if (record) {
      const now = Date.now();
      if (!(tag && h.tag === tag && now - h.at < 1500)) {
        h.past.push({ recipe: c.sample.recipe, adjust: c.sample.adjust });
        if (h.past.length > 100) h.past.shift();
      }
      h.tag = tag;
      h.at = now;
      h.future = [];
    }
    const sample = { ...c.sample, ...next };
    currentRef.current = { ...c, sample };
    setCurrent(currentRef.current);
    setSamples((list) => list.map((s) => (s.id === sample.id ? sample : s)));
    setHistorySize({ undo: h.past.length, redo: h.future.length });
    if (edit) lockForEdit();
    scheduleRender(sample);
    scheduleSave(sample.id, next);
  };

  const undo = () => {
    const c = currentRef.current;
    const h = c && historyFor(c.sample.id);
    if (!h?.past.length) return;
    h.future.push({ recipe: c.sample.recipe, adjust: c.sample.adjust });
    h.tag = null;
    commit(h.past.pop(), { record: false });
  };
  const redo = () => {
    const c = currentRef.current;
    const h = c && historyFor(c.sample.id);
    if (!h?.future.length) return;
    h.past.push({ recipe: c.sample.recipe, adjust: c.sample.adjust });
    h.tag = null;
    commit(h.future.pop(), { record: false });
  };

  /** Edit the current Forge 2 recipe with one of edit.js's functions. */
  const editRecipe = (change, tag = null) => {
    const c = currentRef.current;
    if (!c || !isForge2(c.sample.recipe)) return;
    let recipe;
    try {
      recipe = change(c.sample.recipe);
    } catch (error) {
      say("error", error.message);
      return;
    }
    if (recipe.layers.every((l, i) => l === c.sample.recipe.layers[i])) return;
    commit({ recipe }, { tag, edit: true });
  };

  const diceOneLayer = (layerId, part) => {
    if (!ready.length) return;
    editRecipe((r) => diceLayer(engineRefs(), r, layerId, part, { seed: newSeed() }));
  };

  // Solo and the undo buttons belong to one sample.
  const soloOwner = useRef(null);
  useEffect(() => {
    const id = current?.sample.id ?? null;
    const h = history.current;
    setHistorySize(h.id === id ? { undo: h.past.length, redo: h.future.length } : { undo: 0, redo: 0 });
    if (soloRef.current && id !== soloOwner.current) {
      soloRef.current = null;
      setSoloState(null);
    }
    soloOwner.current = id;
  }, [current?.sample.id]);

  const setSolo = (id) => {
    soloRef.current = id;
    setSoloState(id);
    if (currentRef.current) scheduleRender(currentRef.current.sample);
  };

  /** Merge changes into the current adjustments; an undefined value puts that control back to the generated one. */
  const adjust = (changes) => {
    const c = currentRef.current;
    if (!c) return;
    const next = { ...c.sample.adjust, ...changes };
    if (changes.layers) next.layers = { ...(c.sample.adjust.layers || {}), ...changes.layers };
    for (const key of Object.keys(next)) if (next[key] === undefined || next[key] === false) delete next[key];
    const slider = Object.keys(changes).length === 1 && typeof Object.values(changes)[0] === "number";
    const layerTag = changes.layers ? Object.entries(changes.layers).map(([id, v]) => `${id}:${Object.keys(v).join(",")}`).join() : "";
    commit({ adjust: next }, { tag: slider ? `adjust:${Object.keys(changes)[0]}` : layerTag ? `layer:${layerTag}` : null });
  };

  const resetAdjust = () => commit({ adjust: {} });

  /** Keep the current version as a new sample; the one it came from keeps its last save. */
  const saveAsNew = async () => {
    const c = currentRef.current;
    if (!c) return;
    try {
      await flushSave();
      const base = c.sample.name.replace(/ \d+$/, "");
      const taken = new Set(samples.map((s) => s.name));
      let n = 2;
      while (taken.has(`${base} ${n}`)) n++;
      const { sample } = await api("/api/samples", { method: "POST", body: { recipe: { ...c.sample.recipe, name: `${base} ${n}` }, adjust: c.sample.adjust, parent: c.sample.id } });
      setSamples((list) => [sample, ...list]);
      currentRef.current = { ...c, sample };
      setCurrent(currentRef.current);
      if (player.key === c.sample.id) {
        player.key = sample.id;
        player.emit();
      }
      say("success", `Saved as ${sample.name}.`);
    } catch (error) {
      say("error", error.message);
    }
  };

  const exportCurrent = async () => {
    const c = currentRef.current;
    if (!c) return;
    try {
      // Solo is for listening: the file always has every layer the sample has.
      const full = soloRef.current ? await renderSample(c.sample.recipe, c.sample.adjust, sources()) : c.rendered;
      const wav = encodeWav([full.left, full.right], full.sampleRate, 24);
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
    undo,
    redo,
    generate,
    togglePlay,
    vary: () => current && vary(current.sample),
    exportCurrent,
    loop: () => setLoop((l) => !l),
    fullScreen: () => (fullScreen ? closeFullScreen() : openFullScreen()),
    escape: () => fullScreen && closeFullScreen()
  };
  useEffect(() => {
    const onKey = (event) => {
      // ⌘Z and ⇧⌘Z undo and redo edits, except where a text field has its own.
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "z") {
        if (event.target.closest?.('input:not([type="range"]), textarea, select, [contenteditable]')) return;
        event.preventDefault();
        if (event.shiftKey) keyActions.current.redo();
        else keyActions.current.undo();
        return;
      }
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

  // ---- phone tabs --------------------------------------------------------

  const showTab = (next) => {
    if (next === tab) return;
    setTab(next);
    if (matchMedia(PHONE).matches) window.scrollTo(0, 0);
  };

  // Making a sample shows it, except from Design with one already loaded: there
  // you are locking and re-rolling, and the panel shows what changed.
  const showSample = () => {
    if (tab !== "design" || !current) showTab("sample");
  };

  // ---- view --------------------------------------------------------------

  const isPlaying = current && playingKey === current.sample.id;
  const summary = current
    ? `${summaryOf({ ...current.sample.recipe, key: current.sample.recipe.key ? { ...current.sample.recipe.key, tonic: (current.sample.recipe.key.tonic + (current.sample.adjust.pitch || 0) + 120) % 12 } : null })} · ${durationLabel(current.sample.recipe)}`
    : "";
  const moods = boot?.moods || [];

  if (fatal) return <p className="core-notice is-error">{fatal}</p>;
  if (!boot) return <p className="sf-dim">Opening the library…</p>;

  return (
    <div className={`sf-layout is-${tab}`}>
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
          onVary={() => current && vary(current.sample)}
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

      <PhoneBar
        tab={tab}
        onTab={showTab}
        isPlaying={isPlaying}
        hasSample={!!current}
        busy={busy}
        canGenerate={ready.length > 0}
        onTogglePlay={togglePlay}
        onVary={() => {
          showSample();
          vary(current.sample);
        }}
        onGenerate={() => {
          showSample();
          generate();
        }}
      />

      <div className="sf-side">
        <section className="core-card sf-tab-design sf-generate-card">
          <header className="core-card__header">
            <div>
              <h2>{engine === "forge2" ? "Design" : "Generate"}</h2>
              <p>{engine === "forge2" ? "Built under the theory rules. Lock what you like; Generate re-rolls the rest." : "A new random sample from the references, every press."}</p>
            </div>
            <div className="sf-segmented" role="radiogroup" aria-label="Generator">
              {[
                ["forge2", "Forge 2"],
                ["classic", "Classic"]
              ].map(([id, label]) => (
                <button key={id} type="button" role="radio" aria-checked={engine === id} className={engine === id ? "is-on" : ""} onClick={() => setEngine(id)}>
                  {label}
                </button>
              ))}
            </div>
          </header>
          {engine === "forge2" ? (
            <div className="core-card__body">
              <Design
                design={design}
                locks={locks}
                recipe={current && isForge2(current.sample.recipe) ? current.sample.recipe : null}
                refs={ready}
                busy={busy}
                canGenerate={ready.length > 0}
                onDesign={editDesign}
                onLock={toggleLock}
                onDice={dice}
                onGenerate={() => generate()}
              />
              {!ready.length ? <p className="sf-hint">{refs.length ? "Waiting for the references to finish reading." : "Add a reference track to start."}</p> : null}
            </div>
          ) : (
            <Classic duration={duration} setDuration={setDuration} mood={mood} setMood={setMood} moods={moods} busy={busy} ready={ready} refs={refs} generate={generate} />
          )}
        </section>

        <Sources refs={refs} playingKey={playingKey} preview={preview} removeReference={removeReference} setTempo={setTempo} addFiles={addFiles} />
      </div>

      <div className="sf-main">
        <Arrange
          current={current}
          summary={summary}
          fullScreen={fullScreen}
          rendering={rendering}
          isPlaying={isPlaying}
          loop={loop}
          setLoop={setLoop}
          busy={busy}
          ready={ready}
          togglePlay={togglePlay}
          vary={vary}
          exportCurrent={exportCurrent}
          toggleStar={toggleStar}
          openFullScreen={openFullScreen}
          history={historySize}
          undo={undo}
          redo={redo}
          saveAsNew={saveAsNew}
          solo={solo}
          setSolo={setSolo}
          bufferOf={(id) => buffers.current.get(id) || null}
          editRecipe={editRecipe}
          adjust={adjust}
          diceOneLayer={diceOneLayer}
        />

        {current ? <Sound current={current} adjust={adjust} resetAdjust={resetAdjust} /> : null}

        <Library samples={samples} current={current} playingKey={playingKey} missingFor={missingFor} open={open} onShow={() => showTab("sample")} toggleStar={toggleStar} deleteSample={deleteSample} clearUnstarred={clearUnstarred} say={say} />
      </div>
    </div>
  );
}
