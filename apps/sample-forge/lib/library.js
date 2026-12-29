// The library: up to three reference tracks and every sample made from them,
// kept in <data dir>/library.json with the reference audio beside it. A sample
// is stored as its recipe and adjustments, not audio: the page re-renders it
// in milliseconds. Exports are the only audio the app writes, and they go to
// the exports folder (~/Music/Sample Forge).

import crypto from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { CHORD_QUALITIES } from "./engine/chords.js";
import { MAX_CHAIN, validFx } from "./engine/fx.js";
import { cleanNotes } from "./engine/notes.js";
import { MAX_REFERENCES, MAX_SECONDS, RECIPE_V2, RECIPE_VERSION, sanitizeAdjust } from "./engine/recipe.js";
import { readWavHeader } from "./engine/wav.js";
import { dataDir, exportDir } from "./paths.js";

export const MAX_REFERENCE_BYTES = 250 * 1024 * 1024;
export const MAX_EXPORT_BYTES = 40 * 1024 * 1024;
export const MAX_SAMPLES = 500;

export class ForgeError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const libraryFile = () => path.join(dataDir(), "library.json");
const referenceDir = () => path.join(dataDir(), "references");

let state = null;
let writing = Promise.resolve();

async function load() {
  if (state) return state;
  try {
    const parsed = JSON.parse(await readFile(libraryFile(), "utf8"));
    state = {
      references: Array.isArray(parsed.references) ? parsed.references : [],
      samples: Array.isArray(parsed.samples) ? parsed.samples : []
    };
  } catch {
    state = { references: [], samples: [] };
  }
  return state;
}

/** Atomic and serialised: write a temp file, then rename over the old one. */
function persist() {
  const snapshot = JSON.stringify(state);
  writing = writing
    .catch(() => {})
    .then(async () => {
      await mkdir(dataDir(), { recursive: true });
      const tmp = `${libraryFile()}.${process.pid}.tmp`;
      await writeFile(tmp, snapshot);
      await rename(tmp, libraryFile());
    });
  return writing;
}

/** Tests point the data dir somewhere new and start from an empty library. */
export function resetForTests() {
  state = null;
  writing = Promise.resolve();
}

const newId = () => crypto.randomBytes(6).toString("hex");

// ---------------------------------------------------------------------------
// Audio file types
// ---------------------------------------------------------------------------

const ascii = (b, from, to) => String.fromCharCode(...b.subarray(from, to));

/** What kind of audio file the first bytes say this is, or null. WebKit decodes all of these. */
export function sniffAudio(head) {
  const b = head instanceof Uint8Array ? head : new Uint8Array(head);
  if (b.length < 12) return null;
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WAVE") return { ext: "wav", mime: "audio/wav" };
  if (ascii(b, 0, 4) === "FORM" && ["AIFF", "AIFC"].includes(ascii(b, 8, 12))) return { ext: "aiff", mime: "audio/aiff" };
  if (ascii(b, 0, 4) === "fLaC") return { ext: "flac", mime: "audio/flac" };
  if (ascii(b, 0, 4) === "caff") return { ext: "caf", mime: "audio/x-caf" };
  if (ascii(b, 4, 8) === "ftyp") return { ext: "m4a", mime: "audio/mp4" };
  if (ascii(b, 0, 3) === "ID3") return { ext: "mp3", mime: "audio/mpeg" };
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return { ext: "aac", mime: "audio/aac" };
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return { ext: "mp3", mime: "audio/mpeg" };
  return null;
}

// ---------------------------------------------------------------------------
// Validation of what the page sends
// ---------------------------------------------------------------------------

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const num = (v, min, max, fallback = min) => (Number.isFinite(Number(v)) ? clamp(Number(v), min, max) : fallback);
const nums = (list, min, max, maxLength) => (Array.isArray(list) ? list.slice(0, maxLength).map((v) => num(v, min, max, 0)) : []);

const int = (v, min, max, fallback = min) => Math.round(num(v, min, max, fallback));
const MAX_BEATS = 2000;
const cleanKey = (k) => {
  const key = k && typeof k === "object" ? k : {};
  return {
    tonic: int(key.tonic, 0, 11),
    mode: key.mode === "minor" ? "minor" : "major",
    label: String(key.label || "").slice(0, 12),
    confidence: num(key.confidence, 0, 1)
  };
};

/** Analysis v2's harmony and form fields (beat chroma, chords, downbeat, tonality, sections). */
function cleanHarmony(a) {
  const chroma = Array.isArray(a.beatChroma) ? a.beatChroma.slice(0, MAX_BEATS).map((c) => (typeof c === "string" && /^[0-9]{12}$/.test(c) ? c : "000000000000")) : [];
  const beats = chroma.length;
  return {
    beatChroma: chroma,
    beatBass: typeof a.beatBass === "string" ? a.beatBass.slice(0, beats).replace(/[^0-9ab-]/g, "-") : "",
    chords: (Array.isArray(a.chords) ? a.chords : [])
      .filter((c) => Array.isArray(c) && CHORD_QUALITIES.includes(c[3]))
      .slice(0, MAX_BEATS)
      .map(([start, length, root, quality, conf]) => [int(start, 0, MAX_BEATS), int(length, 1, MAX_BEATS, 1), int(root, 0, 11), quality, num(conf, 0, 1)]),
    barOffset: int(a.barOffset, 0, 3),
    barConfidence: num(a.barConfidence, 0, 1),
    tonality: cleanKey(a.tonality || a.key),
    segments: (Array.isArray(a.segments) ? a.segments : [])
      .filter((g) => g && typeof g === "object")
      .slice(0, 64)
      .map((g) => ({
        startBeat: int(g.startBeat, 0, MAX_BEATS),
        endBeat: int(g.endBeat, 0, MAX_BEATS),
        start: num(g.start, 0, 24 * 3600),
        end: num(g.end, 0, 24 * 3600),
        label: /^[A-H]$/.test(g.label) ? g.label : "A",
        energy: ["low", "mid", "high"].includes(g.energy) ? g.energy : "mid"
      }))
  };
}

/** The analysis the page computed, reduced to known fields of the right types and sizes. */
export function cleanAnalysis(a) {
  if (!a || typeof a !== "object" || !Number.isFinite(Number(a.tempo))) throw new ForgeError("analysis_invalid", "That analysis is not valid.");
  const key = a.key && typeof a.key === "object" ? a.key : {};
  const version = Math.round(num(a.version, 0, 1000));
  return {
    ...(version >= 2 ? cleanHarmony(a) : {}),
    version,
    duration: num(a.duration, 0, 24 * 3600),
    analyzedSeconds: num(a.analyzedSeconds, 0, 24 * 3600),
    tempo: num(a.tempo, 30, 300, 120),
    tempoConfidence: num(a.tempoConfidence, 0, 1),
    beatOffset: num(a.beatOffset, 0, 10),
    key: {
      tonic: Math.round(num(key.tonic, 0, 11)),
      mode: key.mode === "minor" ? "minor" : "major",
      label: String(key.label || "").slice(0, 12),
      confidence: num(key.confidence, 0, 1)
    },
    brightness: num(a.brightness, 0, 30000),
    loudness: num(a.loudness, -200, 20),
    hop: num(a.hop, 0.01, 10, 0.25),
    energy: nums(a.energy, 0, 1, 4000),
    flux: nums(a.flux, 0, 1, 4000),
    onsets: Array.isArray(a.onsets) ? a.onsets.slice(0, 3000).map((o) => [num(o?.[0], 0, 24 * 3600), num(o?.[1], 0, 1000)]) : [],
    peaks: nums(a.peaks, 0, 1, 1000)
  };
}

export const MAX_RECIPE_BYTES = 256_000;

/**
 * A recipe is stored as the page built it, after a shape check and a size
 * cap. Version 1 is the original generator's; version 2 is Forge 2's
 * (whole bars, explicit steps), whose shape is checked a little further.
 */
export function checkRecipe(recipe) {
  const ok =
    recipe &&
    typeof recipe === "object" &&
    (recipe.v === RECIPE_VERSION || recipe.v === RECIPE_V2) &&
    Number.isFinite(recipe.duration) &&
    recipe.duration > 0 &&
    Number.isFinite(recipe.tempo) &&
    Array.isArray(recipe.layers) &&
    recipe.layers.length >= 1 &&
    recipe.layers.length <= 3 &&
    recipe.master &&
    typeof recipe.master === "object" &&
    (recipe.v !== RECIPE_V2 || checkV2(recipe));
  if (!ok) throw new ForgeError("recipe_invalid", "That recipe is not valid.");
  if (JSON.stringify(recipe).length > MAX_RECIPE_BYTES) throw new ForgeError("recipe_too_large", "That recipe is too large.", 413);
  return recipe;
}

const TECHNIQUES = new Set(["chop", "flip", "stutter", "texture", "stab", "loop"]);

// A Forge 2 recipe can now come back edited by hand (Arrange, Sound), so
// every value the renderer reads is held to a range: a NaN, a 99-semitone
// jump or an effect the renderer doesn't know is refused, not rendered.
const inRange = (v, lo, hi) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const opt = (v, test) => v === undefined || test(v);
const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const finiteTree = (v, depth = 0) =>
  depth < 4 && (typeof v === "number" ? Number.isFinite(v) : Array.isArray(v) || isObject(v) ? Object.values(v).every((x) => finiteTree(x, depth + 1)) : true);
const notesOk = (v) => Array.isArray(v) && v.length >= 1 && v.length <= 6 && v.every((n) => isInt(n, 0, 127));

function checkStep(s, slices) {
  if (s === null) return true;
  return (
    isObject(s) &&
    opt(s.slice, (v) => isInt(v, 0, slices - 1)) &&
    opt(s.semis, (v) => inRange(v, -24, 24)) &&
    opt(s.vel, (v) => inRange(v, 0, 1.5)) &&
    opt(s.roll, (v) => isInt(v, 1, 8)) &&
    opt(s.len, (v) => isInt(v, 1, 128)) &&
    opt(s.reverse, (v) => typeof v === "boolean") &&
    opt(s.drop, (v) => typeof v === "boolean") &&
    opt(s.notes, notesOk)
  );
}

const checkSlice = (s) => isObject(s) && inRange(s.offset, 0, 36_000) && inRange(s.length, 0.001, 60) && opt(s.note, (v) => v === null || isInt(v, 0, 127));

function checkTexture(t) {
  return (
    isObject(t) &&
    inRange(t.density, 0.1, 100) &&
    inRange(t.grainLength, 0.005, 2) &&
    ["scan", "jitter", "spread", "reverseChance", "octaveChance"].every((k) => inRange(t[k], 0, 1)) &&
    inRange(t.detune, 0, 100) &&
    opt(t.shifts, (v) => Array.isArray(v) && v.length <= 64 && v.every((x) => isObject(x) && isInt(x.startStep, 0, 128) && isInt(x.steps, 1, 128) && inRange(x.semis, -24, 24)))
  );
}

function checkLayer(l, steps) {
  return (
    isObject(l) &&
    TECHNIQUES.has(l.technique) &&
    typeof l.ref === "string" &&
    Array.isArray(l.slices) &&
    l.slices.length >= 1 &&
    l.slices.length <= 128 &&
    l.slices.every(checkSlice) &&
    Array.isArray(l.steps) &&
    l.steps.length <= steps &&
    l.steps.every((s) => checkStep(s, l.slices.length)) &&
    opt(l.gain, (v) => inRange(v, -60, 12)) &&
    opt(l.pan, (v) => inRange(v, -1, 1)) &&
    opt(l.transpose, (v) => isInt(v, -24, 24)) &&
    opt(l.octave, (v) => isInt(v, -2, 2)) &&
    opt(l.sends, (v) => isObject(v) && opt(v.reverb, (x) => inRange(x, 0, 1)) && opt(v.delay, (x) => inRange(x, 0, 1))) &&
    opt(l.chain, (v) => Array.isArray(v) && v.length <= MAX_CHAIN && v.every(validFx)) &&
    opt(l.chainEdited, (v) => typeof v === "boolean") &&
    opt(l.texture, checkTexture) &&
    opt(l.voicings, (v) => Array.isArray(v) && v.length <= 64 && v.every(notesOk)) &&
    (l.technique !== "texture" || checkTexture(l.texture))
  );
}

function checkV2(recipe) {
  const steps = (recipe.bars || 0) * 16;
  return (
    [1, 2, 4, 8].includes(recipe.bars) &&
    recipe.duration <= MAX_SECONDS + 0.01 &&
    recipe.tempo >= 30 &&
    recipe.tempo <= 300 &&
    isObject(recipe.key) &&
    isInt(recipe.key.tonic, 0, 11) &&
    Array.isArray(recipe.progression) &&
    recipe.progression.length >= 1 &&
    recipe.progression.length <= 64 &&
    recipe.progression.every((p) => isObject(p) && inRange(p.startBeat, 0, steps) && inRange(p.beats, 0.25, steps) && isInt(p.root, 0, 11)) &&
    opt(recipe.groove, (g) => isObject(g) && opt(g.swing, (v) => inRange(v, 0.5, 0.8)) && opt(g.humanize, (v) => inRange(v, 0, 1))) &&
    finiteTree(recipe.master) &&
    recipe.layers.every((l) => checkLayer(l, steps))
  );
}

const cleanName = (value, fallback) => {
  const name = String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 120);
  return name || fallback;
};

// ---------------------------------------------------------------------------
// References
// ---------------------------------------------------------------------------

const publicReference = (r) => ({ ...r, file: undefined });

export async function snapshot() {
  const s = await load();
  return { references: s.references.map(publicReference), samples: s.samples };
}

export async function findReference(id) {
  const s = await load();
  const ref = s.references.find((r) => r.id === id);
  if (!ref) throw new ForgeError("reference_not_found", "That reference is gone.", 404);
  return ref;
}

export const referencePath = (ref) => path.join(referenceDir(), ref.file);

/**
 * Store an uploaded audio file. `body` is an async iterable of chunks (the
 * request). Streams to a temp file under the size cap, checks the bytes are
 * audio, and keeps one copy per content hash.
 */
export async function addReference(body, filename) {
  const s = await load();
  if (s.references.length >= MAX_REFERENCES) throw new ForgeError("references_full", `Three references at most. Remove one first.`, 409);
  await mkdir(referenceDir(), { recursive: true });
  const tmp = path.join(referenceDir(), `upload-${newId()}.part`);
  const hash = crypto.createHash("sha256");
  let size = 0;
  let head = Buffer.alloc(0);
  const out = createWriteStream(tmp);
  try {
    for await (const chunk of body) {
      size += chunk.length;
      if (size > MAX_REFERENCE_BYTES) throw new ForgeError("reference_too_large", "That file is over 250 MB.", 413);
      if (head.length < 64) head = Buffer.concat([head, chunk.subarray(0, 64 - head.length)]);
      hash.update(chunk);
      if (!out.write(chunk)) await new Promise((resolve) => out.once("drain", resolve));
    }
    await new Promise((resolve, reject) => out.end((error) => (error ? reject(error) : resolve())));
    if (!size) throw new ForgeError("reference_empty", "That file is empty.");
    const type = sniffAudio(head);
    if (!type) throw new ForgeError("reference_type", "That isn't an audio file this app can read (WAV, AIFF, MP3, M4A/AAC, FLAC or CAF).", 415);
    const sha256 = hash.digest("hex");
    const existing = s.references.find((r) => r.sha256 === sha256);
    if (existing) {
      await rm(tmp, { force: true });
      return { reference: publicReference(existing), duplicate: true };
    }
    const id = newId();
    const file = `${id}.${type.ext}`;
    await rename(tmp, path.join(referenceDir(), file));
    const name = cleanName(filename, `Track ${s.references.length + 1}`).replace(/\.[a-z0-9]{2,4}$/i, "");
    const reference = { id, name, file, ext: type.ext, mime: type.mime, size, sha256, addedAt: new Date().toISOString(), analysis: null, tempoOverride: null };
    // Another upload may have filled the last slot while this one streamed.
    if (s.references.length >= MAX_REFERENCES) {
      await rm(path.join(referenceDir(), file), { force: true });
      throw new ForgeError("references_full", "Three references at most. Remove one first.", 409);
    }
    s.references.push(reference);
    await persist();
    return { reference: publicReference(reference), duplicate: false };
  } catch (error) {
    out.destroy();
    await rm(tmp, { force: true });
    throw error;
  }
}

export async function updateReference(id, { analysis, notes, tempoOverride, name } = {}) {
  const ref = await findReference(id);
  if (analysis !== undefined) ref.analysis = cleanAnalysis(analysis);
  if (notes !== undefined) {
    // Notes read by Basic Pitch in the page: seconds from the file's start,
    // kept apart from the analysis so a new analysis keeps them.
    const clean = notes === null ? null : cleanNotes(notes);
    if (notes !== null && !clean) throw new ForgeError("bad_notes", "Those notes are not in the expected form.", 400);
    ref.notes = clean;
  }
  if (tempoOverride !== undefined) {
    ref.tempoOverride = tempoOverride === null || tempoOverride === "" ? null : Math.round(num(tempoOverride, 40, 240) * 100) / 100;
  }
  if (name !== undefined) ref.name = cleanName(name, ref.name);
  await persist();
  return publicReference(ref);
}

export async function removeReference(id) {
  const s = await load();
  const ref = await findReference(id);
  s.references = s.references.filter((r) => r.id !== id);
  await persist();
  await rm(referencePath(ref), { force: true });
}

// ---------------------------------------------------------------------------
// Samples
// ---------------------------------------------------------------------------

export async function findSample(id) {
  const s = await load();
  const sample = s.samples.find((x) => x.id === id);
  if (!sample) throw new ForgeError("sample_not_found", "That sample is gone.", 404);
  return sample;
}

export async function addSample({ recipe, adjust, parent } = {}) {
  const s = await load();
  checkRecipe(recipe);
  const sample = {
    id: newId(),
    name: cleanName(recipe.name, "Untitled"),
    createdAt: new Date().toISOString(),
    starred: false,
    parent: typeof parent === "string" ? parent.slice(0, 24) : null,
    recipe,
    adjust: sanitizeAdjust(adjust),
    exports: []
  };
  s.samples.unshift(sample);
  // Keep the library bounded: drop the oldest unstarred samples first.
  while (s.samples.length > MAX_SAMPLES) {
    const last = s.samples.map((x) => !x.starred).lastIndexOf(true);
    if (last < 0) break;
    s.samples.splice(last, 1);
  }
  await persist();
  return sample;
}

export async function updateSample(id, { adjust, starred, name, recipe } = {}) {
  const sample = await findSample(id);
  // An edited recipe replaces the stored one (Forge 2's editor saves this way).
  if (recipe !== undefined) sample.recipe = checkRecipe(recipe);
  if (adjust !== undefined) sample.adjust = sanitizeAdjust(adjust);
  if (starred !== undefined) sample.starred = starred === true;
  if (name !== undefined) sample.name = cleanName(name, sample.name);
  await persist();
  return sample;
}

export async function removeSample(id) {
  const s = await load();
  await findSample(id);
  s.samples = s.samples.filter((x) => x.id !== id);
  await persist();
}

/** Remove every sample that isn't starred. Returns how many went. */
export async function clearUnstarred() {
  const s = await load();
  const before = s.samples.length;
  s.samples = s.samples.filter((x) => x.starred);
  await persist();
  return before - s.samples.length;
}

const fileSlug = (value) =>
  String(value || "sample")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60) || "sample";

/** Write a rendered WAV for a sample into the exports folder, never overwriting. */
export async function exportSample(id, bytes, { suffix = "" } = {}) {
  const sample = await findSample(id);
  if (bytes.length > MAX_EXPORT_BYTES) throw new ForgeError("export_too_large", "That export is too large.", 413);
  const header = readWavHeader(bytes);
  if (!header || header.frames < 1) throw new ForgeError("export_invalid", "That isn't a WAV file.", 415);
  const dir = exportDir();
  await mkdir(dir, { recursive: true });
  const base = `${fileSlug(sample.name)}${suffix ? `-${fileSlug(suffix)}` : ""}`;
  let fileName = `${base}.wav`;
  for (let n = 2; ; n++) {
    try {
      // "wx" fails if the file exists, so two exports never collide.
      const handle = await open(path.join(dir, fileName), "wx");
      try {
        await handle.writeFile(bytes);
      } finally {
        await handle.close();
      }
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      fileName = `${base}-${n}.wav`;
    }
  }
  const record = { file: fileName, at: new Date().toISOString(), seconds: Math.round(header.duration * 100) / 100 };
  sample.exports = [...(sample.exports || []), record].slice(-20);
  await persist();
  return { ...record, path: path.join(dir, fileName), dir };
}

/** The newest export of a sample that is still on disk, or null. */
export async function lastExportPath(id) {
  const sample = await findSample(id);
  for (const record of [...(sample.exports || [])].reverse()) {
    const full = path.join(exportDir(), path.basename(record.file));
    try {
      if ((await stat(full)).isFile()) return full;
    } catch {
      // moved or deleted: try the one before
    }
  }
  return null;
}
