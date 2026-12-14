// The library: up to three reference tracks and every sample made from them,
// kept in <data dir>/library.json with the reference audio beside it. A sample
// is stored as its recipe and adjustments, not audio: the page re-renders it
// in milliseconds. Exports are the only audio the app writes, and they go to
// the exports folder (~/Music/Sample Forge).

import crypto from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { MAX_REFERENCES, RECIPE_VERSION, sanitizeAdjust } from "./engine/recipe.js";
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

/** The analysis the page computed, reduced to known fields of the right types and sizes. */
export function cleanAnalysis(a) {
  if (!a || typeof a !== "object" || !Number.isFinite(Number(a.tempo))) throw new ForgeError("analysis_invalid", "That analysis is not valid.");
  const key = a.key && typeof a.key === "object" ? a.key : {};
  return {
    version: Math.round(num(a.version, 0, 1000)),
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

/** A recipe is stored as the page built it, after a shape check and a size cap. */
export function checkRecipe(recipe) {
  const ok =
    recipe &&
    typeof recipe === "object" &&
    recipe.v === RECIPE_VERSION &&
    Number.isFinite(recipe.duration) &&
    Number.isFinite(recipe.tempo) &&
    Array.isArray(recipe.layers) &&
    recipe.layers.length >= 1 &&
    recipe.layers.length <= 3 &&
    recipe.master &&
    typeof recipe.master === "object";
  if (!ok) throw new ForgeError("recipe_invalid", "That recipe is not valid.");
  if (JSON.stringify(recipe).length > 64_000) throw new ForgeError("recipe_too_large", "That recipe is too large.", 413);
  return recipe;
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

export async function updateReference(id, { analysis, tempoOverride, name } = {}) {
  const ref = await findReference(id);
  if (analysis !== undefined) ref.analysis = cleanAnalysis(analysis);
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

export async function updateSample(id, { adjust, starred, name } = {}) {
  const sample = await findSample(id);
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
