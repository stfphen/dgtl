// Rendering a mashup with ffmpeg, in three passes:
//
//   1. mix     every kept stem: trimmed to its start, stretched and shifted
//              onto the master's grid and key (rubberband), cleaned and set to
//              its fader, then summed, glued and faded  -> premaster.wav (float)
//   2. measure loudnorm reads the premaster's loudness
//   3. master  loudnorm (linear, from the measurement) to -14 LUFS, then a
//              4x-oversampled limiter at -1.2 dB
//   4. check   measure the true peak; if very sharp transients still poke
//              over -1 dBTP, trim the whole file by the excess (a static gain,
//              so the ceiling is exact)                  -> the WAV, then an MP3
//
// Files go to the exports folder under a name that never overwrites one there.

import { copyFile, mkdir, open, rename, rm } from "node:fs/promises";
import path from "node:path";
import { DECKS, describeChange, mixGraph, planMix } from "./mixplan.js";
import * as library from "./library.js";
import { dataDir, exportDir } from "./paths.js";
import { decodeMono, measureLoudness, runFfmpeg } from "./tools.js";

export const TARGET_LUFS = -14;
export const TARGET_TP = -1.5;
// The limiter runs at 4x the sample rate, so it catches the inter-sample peaks
// a true-peak meter (and an MP3 decoder) finds: a true-peak limiter at -1.2 dB.
const LIMIT = 0.871;
const OVERSAMPLED = 176400;
export const CEILING_DBTP = -1;

const fileSlug = (value) =>
  String(value || "mix")
    .replace(/[^A-Za-z0-9 ._()&,'-]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80) || "mix";

/**
 * A base name free in `dir` for every extension in `exts`, reserved by
 * creating each file empty ("wx" fails on an existing file, so nothing the
 * owner has there is ever overwritten). Returns the reserved paths.
 */
async function reserve(dir, base, exts) {
  for (let n = 1; ; n++) {
    const stem = n === 1 ? base : `${base} ${n}`;
    const made = [];
    try {
      for (const ext of exts) {
        const handle = await open(path.join(dir, `${stem}${ext}`), "wx");
        await handle.close();
        made.push(path.join(dir, `${stem}${ext}`));
      }
      return made;
    } catch (error) {
      for (const file of made) await rm(file, { force: true });
      if (error.code !== "EEXIST") throw error;
    }
  }
}

async function moveInto(from, to) {
  try {
    await rename(from, to);
  } catch (error) {
    if (error.code !== "EXDEV") throw error;
    await copyFile(from, to);
    await rm(from, { force: true });
  }
}

/** Absolute peaks for the result's waveform (0..1), from a low-rate decode. */
async function peaksOf(file, buckets = 600) {
  const x = await decodeMono(file, 4000);
  const size = Math.max(1, Math.ceil(x.length / buckets));
  const peaks = [];
  let top = 0;
  for (let b = 0; b * size < x.length; b++) {
    let m = 0;
    for (let i = b * size; i < Math.min(x.length, (b + 1) * size); i++) m = Math.max(m, Math.abs(x[i]));
    peaks.push(m);
    top = Math.max(top, m);
  }
  return peaks.map((p) => Math.round((top > 0 ? p / top : 0) * 1000) / 1000);
}

/** Parse ffmpeg's `-progress pipe:1` lines into 0..1 of `seconds`. */
const progressReader = (seconds, report, from, to, stage) => (line) => {
  const m = /^out_time_(?:us|ms)=(\d+)/.exec(line);
  if (!m || !(seconds > 0)) return;
  const done = Number(m[1]) / 1e6 / seconds;
  report({ stage, progress: from + (to - from) * Math.max(0, Math.min(1, done)) });
};

/**
 * Plan and render the session's decks. Returns the mix record (already added
 * to the library). Throws RemixError for anything the owner can fix.
 */
export async function renderMix(session, { report = () => {}, signal } = {}) {
  const decks = {};
  const tracks = {};
  for (const id of DECKS) {
    const deck = session.decks[id];
    if (!deck.trackId) continue;
    const track = await library.findTrack(deck.trackId);
    const anyOn = Object.values(deck.stems).some((s) => s.on);
    if (anyOn && track.stems?.status !== "ready") {
      throw new library.RemixError("stems_not_ready", `Deck ${id.toUpperCase()}'s stems aren't ready yet.`, 409);
    }
    if (anyOn && !(await library.stemsPresent(track))) {
      await library.setStems(track.id, { status: "none" });
      throw new library.RemixError("stems_missing", `Deck ${id.toUpperCase()}'s stems are missing. Separate it again.`, 409);
    }
    tracks[id] = track;
    decks[id] = { ...deck, analysis: track.analysis };
  }

  let plan;
  try {
    plan = planMix({ decks, master: session.master, keyLock: session.keyLock });
  } catch (error) {
    throw new library.RemixError("plan_invalid", error.message, 400);
  }

  const id = library.newId();
  const work = path.join(dataDir(), "render", id);
  await mkdir(work, { recursive: true });
  const premaster = path.join(work, "premaster.wav");
  const mastered = path.join(work, "master.wav");
  const mp3 = path.join(work, "master.mp3");
  try {
    // 1. Mix
    report({ stage: "mixing", progress: 0 });
    const graph = mixGraph(plan, decks, (deckId, stem) => library.stemPath(tracks[deckId], stem));
    const inputs = graph.inputs.flatMap((file) => ["-i", file]);
    await runFfmpeg([...inputs, "-filter_complex", graph.filter, "-map", "[premaster]", "-c:a", "pcm_f32le", "-ar", "44100", "-progress", "pipe:1", "-nostats", premaster], {
      signal,
      onLine: progressReader(plan.seconds, report, 0, 0.7, "mixing")
    });

    // 2. Measure
    report({ stage: "measuring", progress: 0.72 });
    const loud = `loudnorm=I=${TARGET_LUFS}:TP=${TARGET_TP}:LRA=11`;
    const measured = await runFfmpeg(["-i", premaster, "-af", `${loud}:print_format=json`, "-f", "null", "-"], { signal });
    const json = /\{[\s\S]*?"input_i"[\s\S]*?\}/.exec(measured.stderr);
    if (!json) throw new library.RemixError("measure_failed", "Couldn't measure the mix's loudness.", 500);
    const m = JSON.parse(json[0]);
    if (!Number.isFinite(Number(m.input_i)) || Number(m.input_i) < -70) throw new library.RemixError("mix_silent", "The mix came out silent. Turn up a stem.", 400);

    // 3. Master
    report({ stage: "mastering", progress: 0.78 });
    const second = `${loud}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`;
    await runFfmpeg(["-i", premaster, "-af", `${second},aresample=${OVERSAMPLED}:resampler=soxr,alimiter=limit=${LIMIT}:level=false:attack=5:release=60,aresample=44100:resampler=soxr`, "-ar", "44100", "-c:a", "pcm_s24le", "-progress", "pipe:1", "-nostats", mastered], {
      signal,
      onLine: progressReader(plan.seconds, report, 0.78, 0.93, "mastering")
    });
    // 4. True-peak check, and a trim if needed.
    report({ stage: "checking", progress: 0.93 });
    let final = await measureLoudness(mastered, { signal });
    let trimmed = 0;
    if (final.truePeak > CEILING_DBTP) {
      trimmed = Math.round((final.truePeak - CEILING_DBTP + 0.1) * 100) / 100;
      const trimmedFile = path.join(work, "trimmed.wav");
      await runFfmpeg(["-i", mastered, "-af", `volume=${-trimmed}dB`, "-c:a", "pcm_s24le", trimmedFile], { signal });
      await rename(trimmedFile, mastered);
      final = await measureLoudness(mastered, { signal });
    }
    report({ stage: "encoding", progress: 0.95 });
    await runFfmpeg(["-i", mastered, "-c:a", "libmp3lame", "-b:a", "320k", "-id3v2_version", "3", mp3], { signal });

    // Name it and move it into the exports folder.
    const names = DECKS.filter((d) => plan.decks[d]?.kept.length).map((d) => tracks[d].name);
    const name = names.length > 1 ? `${names[0]} x ${names[1]}` : `${names[0]} (remix)`;
    const dir = exportDir();
    await mkdir(dir, { recursive: true });
    const [wavOut, mp3Out] = await reserve(dir, fileSlug(name), [".wav", ".mp3"]);
    await moveInto(mastered, wavOut);
    await moveInto(mp3, mp3Out);
    report({ stage: "finishing", progress: 0.97 });

    const record = {
      id,
      name,
      createdAt: new Date().toISOString(),
      seconds: plan.seconds,
      tempo: plan.tempo,
      key: plan.key?.label || null,
      master: plan.master,
      wav: path.basename(wavOut),
      mp3: path.basename(mp3Out),
      loudness: { premaster: Number(m.input_i), target: TARGET_LUFS, integrated: final.integrated, truePeak: final.truePeak, trimmed },
      decks: Object.fromEntries(
        DECKS.filter((d) => plan.decks[d]).map((d) => [
          d,
          { track: tracks[d].name, trackId: tracks[d].id, kept: plan.decks[d].kept, start: plan.decks[d].start, change: describeChange(plan.decks[d]) }
        ])
      ),
      session,
      peaks: await peaksOf(wavOut)
    };
    await library.addMix(record);
    return record;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** The mix's file on disk (wav or mp3), checked to sit in the exports folder. */
export function mixFile(mix, kind) {
  const name = path.basename(kind === "mp3" ? mix.mp3 : mix.wav);
  return path.join(exportDir(), name);
}
