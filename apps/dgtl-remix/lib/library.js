// The library: every track loaded onto a deck, its stems, the finished mixes,
// and the decks as they were last set, in <data dir>/library.json.
//
//   <data dir>/tracks/<id>/original.<ext>   the file as uploaded or downloaded
//   <data dir>/tracks/<id>/source.wav       44.1 kHz stereo, what Demucs reads
//   <data dir>/tracks/<id>/stems/*.wav      vocals, drums, bass, other
//
// Mixes are written to the exports folder (~/Music/DGTL Remix) and only listed
// here: forgetting a mix never deletes the owner's file.

import crypto from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, readdir, rename, rm, stat, statfs, writeFile } from "node:fs/promises";
import path from "node:path";
import { analyzeAudio } from "./engine/analysis.js";
import { DECKS, STEMS, cleanDeck, defaultDeck } from "./mixplan.js";
import { dataDir } from "./paths.js";
import { decodeMono, decodeToWav } from "./tools.js";

export const MAX_TRACK_BYTES = 300 * 1024 * 1024;
export const MAX_TRACK_SECONDS = 15 * 60;
export const MAX_TRACKS = 30;
export const MAX_MIXES = 200;
/** Separation needs room for four 24-bit stems: refuse below this much free disk. */
export const MIN_FREE_BYTES = 2 * 1024 ** 3;

export class RemixError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const libraryFile = () => path.join(dataDir(), "library.json");
const tracksDir = () => path.join(dataDir(), "tracks");

let state = null;
let writing = Promise.resolve();

const emptySession = () => ({ decks: { a: defaultDeck(), b: defaultDeck() }, master: "a", keyLock: true });

async function load() {
  if (state) return state;
  try {
    const parsed = JSON.parse(await readFile(libraryFile(), "utf8"));
    state = {
      tracks: Array.isArray(parsed.tracks) ? parsed.tracks : [],
      mixes: Array.isArray(parsed.mixes) ? parsed.mixes : [],
      session: parsed.session && typeof parsed.session === "object" ? cleanSession(parsed.session) : emptySession()
    };
    // A separation that was running when the app quit never finished.
    for (const t of state.tracks) if (t.stems && ["queued", "running"].includes(t.stems.status)) t.stems = { status: "none" };
  } catch {
    state = { tracks: [], mixes: [], session: emptySession() };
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

export function resetForTests() {
  state = null;
  writing = Promise.resolve();
}

const newId = () => crypto.randomBytes(6).toString("hex");

const cleanName = (value, fallback) => {
  const name = String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 120);
  return name || fallback;
};

// ---------------------------------------------------------------------------
// Audio file types
// ---------------------------------------------------------------------------

const ascii = (b, from, to) => String.fromCharCode(...b.subarray(from, to));

/** What kind of audio file the first bytes say this is, or null. ffmpeg decodes all of these. */
export function sniffAudio(head) {
  const b = head instanceof Uint8Array ? head : new Uint8Array(head);
  if (b.length < 12) return null;
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WAVE") return { ext: "wav", mime: "audio/wav" };
  if (ascii(b, 0, 4) === "FORM" && ["AIFF", "AIFC"].includes(ascii(b, 8, 12))) return { ext: "aiff", mime: "audio/aiff" };
  if (ascii(b, 0, 4) === "fLaC") return { ext: "flac", mime: "audio/flac" };
  if (ascii(b, 0, 4) === "caff") return { ext: "caf", mime: "audio/x-caf" };
  if (ascii(b, 0, 4) === "OggS") return { ext: "ogg", mime: "audio/ogg" };
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { ext: "webm", mime: "audio/webm" };
  if (ascii(b, 4, 8) === "ftyp") return { ext: "m4a", mime: "audio/mp4" };
  if (ascii(b, 0, 3) === "ID3") return { ext: "mp3", mime: "audio/mpeg" };
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return { ext: "aac", mime: "audio/aac" };
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return { ext: "mp3", mime: "audio/mpeg" };
  return null;
}

// ---------------------------------------------------------------------------
// Tracks
// ---------------------------------------------------------------------------

export const trackDir = (track) => path.join(tracksDir(), track.id);
export const sourcePath = (track) => path.join(trackDir(track), "source.wav");
export const stemDir = (track) => path.join(trackDir(track), "stems");
export const stemPath = (track, stem) => {
  if (!STEMS.includes(stem)) throw new RemixError("stem_unknown", "No such stem.", 404);
  return path.join(stemDir(track), `${stem}.wav`);
};

/** The analysis fields the decks and the planner read. */
function trimAnalysis(a) {
  return {
    version: a.version,
    duration: a.duration,
    tempo: a.tempo,
    tempoConfidence: a.tempoConfidence,
    beatOffset: a.beatOffset,
    key: a.key,
    loudness: a.loudness,
    peaks: a.peaks
  };
}

export async function snapshot() {
  const s = await load();
  return { tracks: s.tracks, mixes: s.mixes, session: s.session };
}

export async function findTrack(id) {
  const s = await load();
  const track = s.tracks.find((t) => t.id === id);
  if (!track) throw new RemixError("track_not_found", "That track is gone.", 404);
  return track;
}

async function analyse(track) {
  const mono = await decodeMono(sourcePath(track));
  const duration = mono.length / 22050;
  if (duration < 8) throw new RemixError("track_short", "That track is under eight seconds.");
  track.analysis = trimAnalysis(analyzeAudio(mono, 22050));
  track.analysis.duration = Math.round(duration * 1000) / 1000;
}

/**
 * Bring a file into the library: hash it, keep one copy per content, decode
 * it to source.wav and analyse it. `file` is a path the library may move.
 */
async function ingest(file, { ext, name, source, sha256, size }) {
  const s = await load();
  const existing = s.tracks.find((t) => t.sha256 === sha256);
  if (existing) {
    await rm(file, { force: true });
    existing.usedAt = new Date().toISOString();
    await persist();
    return { track: existing, duplicate: true };
  }
  const id = newId();
  const track = {
    id,
    name: cleanName(name, "Untitled").replace(/\.[a-z0-9]{2,4}$/i, ""),
    sha256,
    size,
    ext,
    source,
    addedAt: new Date().toISOString(),
    usedAt: new Date().toISOString(),
    analysis: null,
    stems: { status: "none" }
  };
  await mkdir(trackDir(track), { recursive: true });
  const original = path.join(trackDir(track), `original.${ext}`);
  await rename(file, original);
  try {
    await decodeToWav(original, sourcePath(track));
    await analyse(track);
    if (track.analysis.duration > MAX_TRACK_SECONDS) {
      throw new RemixError("track_long", `That track is ${Math.round(track.analysis.duration / 60)} min long; the limit is ${MAX_TRACK_SECONDS / 60} min.`);
    }
  } catch (error) {
    await rm(trackDir(track), { recursive: true, force: true });
    if (error instanceof RemixError) throw error;
    throw new RemixError("track_unreadable", "That file couldn't be decoded as audio.", 415);
  }
  s.tracks.unshift(track);
  await evict();
  await persist();
  return { track, duplicate: false };
}

/** Store an uploaded file. `body` is an async iterable of chunks (the request). */
export async function addUpload(body, filename) {
  await mkdir(tracksDir(), { recursive: true });
  const tmp = path.join(tracksDir(), `upload-${newId()}.part`);
  const hash = crypto.createHash("sha256");
  let size = 0;
  let head = Buffer.alloc(0);
  const out = createWriteStream(tmp);
  try {
    for await (const chunk of body) {
      size += chunk.length;
      if (size > MAX_TRACK_BYTES) throw new RemixError("track_too_large", "That file is over 300 MB.", 413);
      if (head.length < 64) head = Buffer.concat([head, chunk.subarray(0, 64 - head.length)]);
      hash.update(chunk);
      if (!out.write(chunk)) await new Promise((resolve) => out.once("drain", resolve));
    }
    await new Promise((resolve, reject) => out.end((error) => (error ? reject(error) : resolve())));
    if (!size) throw new RemixError("track_empty", "That file is empty.");
    const type = sniffAudio(head);
    if (!type) throw new RemixError("track_type", "That isn't an audio file this app can read (WAV, AIFF, MP3, M4A/AAC, FLAC, OGG or CAF).", 415);
    return await ingest(tmp, { ext: type.ext, name: filename || "Untitled", source: { kind: "file" }, sha256: hash.digest("hex"), size });
  } catch (error) {
    out.destroy();
    await rm(tmp, { force: true });
    throw error;
  }
}

/** Store a file the worker downloaded from a link. */
export async function addDownloaded(file, { title, url }) {
  const hash = crypto.createHash("sha256");
  let size = 0;
  for await (const chunk of createReadStream(file)) {
    size += chunk.length;
    hash.update(chunk);
  }
  return ingest(file, { ext: "wav", name: title, source: { kind: "youtube", url }, sha256: hash.digest("hex"), size });
}

export async function updateTrack(id, { name } = {}) {
  const track = await findTrack(id);
  if (name !== undefined) track.name = cleanName(name, track.name);
  await persist();
  return track;
}

export async function setStems(id, stems) {
  const track = await findTrack(id);
  track.stems = stems;
  await persist();
  return track;
}

export async function removeTrack(id) {
  const s = await load();
  const track = await findTrack(id);
  s.tracks = s.tracks.filter((t) => t.id !== id);
  for (const deck of DECKS) if (s.session.decks[deck].trackId === id) s.session.decks[deck] = defaultDeck();
  await persist();
  await rm(trackDir(track), { recursive: true, force: true });
}

const onDeck = (s, id) => DECKS.some((d) => s.session.decks[d].trackId === id);

/** Keep the library bounded: drop the least recently used tracks that aren't on a deck. */
async function evict() {
  const s = await load();
  while (s.tracks.length > MAX_TRACKS) {
    const candidates = s.tracks.filter((t) => !onDeck(s, t.id)).sort((a, b) => String(a.usedAt).localeCompare(String(b.usedAt)));
    const victim = candidates[0];
    if (!victim) break;
    s.tracks = s.tracks.filter((t) => t !== victim);
    await rm(trackDir(victim), { recursive: true, force: true });
  }
}

async function dirSize(dir) {
  let total = 0;
  let entries = [];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += await dirSize(full);
    else total += (await stat(full).catch(() => ({ size: 0 }))).size;
  }
  return total;
}

/** Bytes the library uses, and bytes free on its disk. */
export async function usage() {
  await mkdir(dataDir(), { recursive: true });
  const [used, fs] = await Promise.all([dirSize(tracksDir()), statfs(dataDir()).catch(() => null)]);
  return { used, free: fs ? fs.bavail * fs.bsize : null };
}

/** Delete the stems of every track that isn't on a deck. They can be separated again. */
export async function clearStems() {
  const s = await load();
  let freed = 0;
  for (const track of s.tracks) {
    if (onDeck(s, track.id) || track.stems?.status !== "ready") continue;
    freed += await dirSize(stemDir(track));
    await rm(stemDir(track), { recursive: true, force: true });
    track.stems = { status: "none" };
  }
  await persist();
  return freed;
}

/** Are all four stems of a track on disk? */
export async function stemsPresent(track) {
  for (const stem of STEMS) {
    const info = await stat(stemPath(track, stem)).catch(() => null);
    if (!info?.isFile() || info.size < 1000) return false;
  }
  return true;
}

/**
 * After separation: the drums stem gives a cleaner beat grid than the full
 * mix, and bass + melody a cleaner key (no drums smearing the chroma, no
 * vocal slides). Each is used only when that stem has enough in it and the
 * new reading is at least as confident.
 */
export async function refineFromStems(id) {
  const track = await findTrack(id);
  const base = track.analysis;
  if (!base) return track;
  const drums = analyzeAudio(await decodeMono(stemPath(track, "drums")), 22050);
  if (drums.loudness > -40 && drums.tempoConfidence >= base.tempoConfidence) {
    base.tempo = drums.tempo;
    base.tempoConfidence = drums.tempoConfidence;
    base.beatOffset = drums.beatOffset;
    base.gridFrom = "drums";
  }
  const tonal = analyzeAudio(await decodeMono([stemPath(track, "bass"), stemPath(track, "other")]), 22050);
  if (tonal.loudness > -45 && tonal.key.confidence >= (base.key?.confidence ?? 0) * 0.9) {
    base.key = tonal.key;
    base.keyFrom = "stems";
  }
  await persist();
  return track;
}

export async function hasRoomToSeparate() {
  const { free } = await usage();
  return free === null || free >= MIN_FREE_BYTES;
}

// ---------------------------------------------------------------------------
// Session: the decks as the owner left them
// ---------------------------------------------------------------------------

export function cleanSession(session = {}) {
  return {
    decks: { a: cleanDeck(session.decks?.a), b: cleanDeck(session.decks?.b) },
    master: session.master === "b" ? "b" : "a",
    keyLock: session.keyLock !== false
  };
}

export async function saveSession(session) {
  const s = await load();
  s.session = cleanSession(session);
  for (const deck of DECKS) {
    const id = s.session.decks[deck].trackId;
    if (id && !s.tracks.some((t) => t.id === id)) s.session.decks[deck] = defaultDeck();
  }
  await persist();
  return s.session;
}

// ---------------------------------------------------------------------------
// Mixes
// ---------------------------------------------------------------------------

export async function addMix(record) {
  const s = await load();
  s.mixes.unshift(record);
  s.mixes = s.mixes.slice(0, MAX_MIXES);
  await persist();
  return record;
}

export async function findMix(id) {
  const s = await load();
  const mix = s.mixes.find((m) => m.id === id);
  if (!mix) throw new RemixError("mix_not_found", "That mix is gone.", 404);
  return mix;
}

/** Forget a mix. Its files in the exports folder stay. */
export async function forgetMix(id) {
  const s = await load();
  await findMix(id);
  s.mixes = s.mixes.filter((m) => m.id !== id);
  await persist();
}

export { newId };
