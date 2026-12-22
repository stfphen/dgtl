// The mix plan: two decks' settings in, one ffmpeg filtergraph out. Pure, so
// the tests can check every rule without audio.
//
//   master deck  -> sets the tempo and the key; plays at its own speed
//   other deck   -> every kept stem is stretched to the master's tempo
//                   (half/double time folded, so 70 BPM against 140 is not a
//                   2x stretch) and its tonal stems (vocals, bass, melody) are
//                   moved to the master's key. Drums keep their pitch.
//   start points -> snapped to each deck's beat grid, then nudged by whole
//                   beats; both decks enter at 0 so the grids line up
//   engineering  -> 30 Hz high-pass off the bass stem, a 3 dB pocket at 3 kHz
//                   in the non-vocal stems when a vocal is on, gentle glue
//                   compression, then (in the render) two-pass loudnorm to
//                   -14 LUFS / -1 dBTP and a limiter.

import { keyLabel } from "./engine/analysis.js";

export const STEMS = ["vocals", "drums", "bass", "other"];
export const STEM_LABELS = { vocals: "Vocals", drums: "Beat", bass: "Bass", other: "Melody" };
export const TONAL = new Set(["vocals", "bass", "other"]);
export const DECKS = ["a", "b"];

export const GAIN_DB = { min: -24, max: 6 };
export const MAX_SHIFT = 6;
export const MAX_SECONDS = 10 * 60;
export const FADE_OUT_BEATS = 8;

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const round = (v, places = 4) => Math.round(v * 10 ** places) / 10 ** places;
export const dbToGain = (db) => 10 ** (db / 20);

/**
 * Semitones that move `key` onto `lead` (relative major/minor count as one),
 * in -6..5. No shift when either key reading is too unsure to trust.
 * (From Sample Forge's recipe engine.)
 */
export function keyShift(key, lead) {
  if (!key || !lead || (key.confidence ?? 1) < 0.15 || (lead.confidence ?? 1) < 0.15) return 0;
  const rel = (k) => (k.mode === "minor" ? k.tonic + 3 : k.tonic) % 12;
  const d = (((rel(lead) - rel(key)) % 12) + 12) % 12;
  return d >= 6 ? d - 12 : d;
}

/** The tempo a deck plays at: the owner's typed BPM, or the detected one times the ½×/2× fix. */
export function deckTempo(deck) {
  const manual = num(deck.bpmOverride, 0);
  if (manual >= 40 && manual <= 260) return manual;
  const detected = num(deck.analysis?.tempo, 120);
  const multiplier = [0.5, 1, 2].includes(Number(deck.tempoMultiplier)) ? Number(deck.tempoMultiplier) : 1;
  return detected * multiplier;
}

/**
 * The time-stretch ratio that puts `from` on `to`'s grid, as rubberband's
 * tempo factor (above 1 is faster). Folded by octaves so it stays within
 * ±√2 of 1: half- and double-time grids still line up beat for beat.
 */
export function stretchRatio(from, to) {
  if (!(from > 0) || !(to > 0)) return 1;
  let r = to / from;
  while (r > Math.SQRT2) r /= 2;
  while (r < Math.SQRT1_2) r *= 2;
  return r;
}

/** Seconds per beat of a deck as it plays in the mix (after its stretch). */
const beatLength = (tempo) => 60 / tempo;

/**
 * Where a deck starts in its own source: the beat nearest the chosen start
 * point (on the deck's own grid), moved by `nudge` whole beats. Never before
 * the first beat, never past the end.
 */
export function snapStart(deck) {
  const tempo = deckTempo(deck);
  const beat = beatLength(tempo);
  const offset = num(deck.analysis?.beatOffset, 0) % beat;
  const duration = num(deck.analysis?.duration, 0);
  const wanted = clamp(num(deck.start, 0), 0, Math.max(0, duration - beat));
  let k = Math.round((wanted - offset) / beat) + Math.round(num(deck.nudge, 0));
  k = Math.max(0, k);
  let start = offset + k * beat;
  while (start > duration - beat && k > 0) start = offset + --k * beat;
  return round(Math.max(0, start), 4);
}

/** A stem setting, cleaned: on/off and a gain in dB. */
export function cleanStem(stem) {
  return {
    on: stem?.on === true,
    gain: round(clamp(num(stem?.gain, 0), GAIN_DB.min, GAIN_DB.max), 2)
  };
}

/** A deck as the page sends it, reduced to the fields the plan reads. */
export function cleanDeck(deck = {}) {
  const stems = {};
  for (const s of STEMS) stems[s] = cleanStem(deck.stems?.[s]);
  return {
    trackId: String(deck.trackId || ""),
    start: Math.max(0, num(deck.start, 0)),
    nudge: Math.round(clamp(num(deck.nudge, 0), -64, 64)),
    tempoMultiplier: [0.5, 1, 2].includes(Number(deck.tempoMultiplier)) ? Number(deck.tempoMultiplier) : 1,
    bpmOverride: deck.bpmOverride === null || deck.bpmOverride === "" || deck.bpmOverride === undefined ? null : clamp(num(deck.bpmOverride, 120), 40, 260),
    stems
  };
}

/** The default deck: every stem on at 0 dB, from the top. */
export const defaultDeck = (trackId = "") => cleanDeck({ trackId, stems: Object.fromEntries(STEMS.map((s) => [s, { on: true, gain: 0 }])) });

/**
 * Plan a mashup. `decks` maps a/b to { ...cleanDeck, analysis }, where analysis
 * holds { tempo, beatOffset, duration, key }. Returns everything the render
 * needs and the page shows: per-deck stretch, shift, start, and the stems in
 * the mix. Throws a plain Error with a readable message when nothing can play.
 */
export function planMix({ decks, master = "a", keyLock = true, seconds = null }) {
  if (!DECKS.includes(master)) master = "a";
  const other = master === "a" ? "b" : "a";
  const m = decks[master];
  const o = decks[other];
  if (!m?.analysis) throw new Error("Load a track on the master deck first.");

  const masterTempo = deckTempo(m);
  const plan = { master, tempo: round(masterTempo, 2), key: m.analysis.key || null, decks: {} };

  for (const id of DECKS) {
    const deck = decks[id];
    if (!deck?.analysis) continue;
    const kept = STEMS.filter((s) => deck.stems?.[s]?.on);
    const isMaster = id === master;
    const ratio = isMaster ? 1 : stretchRatio(deckTempo(deck), masterTempo);
    const shift = isMaster || !keyLock ? 0 : clamp(keyShift(deck.analysis.key, m.analysis.key), -MAX_SHIFT, MAX_SHIFT);
    const start = snapStart(deck);
    // How long this deck can play in the mix, after its stretch.
    const available = (num(deck.analysis.duration, 0) - start) / ratio;
    plan.decks[id] = {
      id,
      isMaster,
      kept,
      ratio: round(ratio, 6),
      tempoChange: round((ratio - 1) * 100, 1), // percent, as a DJ reads it
      shift,
      start,
      available: round(Math.max(0, available), 3),
      key: deck.analysis.key ? { ...deck.analysis.key, shifted: shift ? keyLabel(deck.analysis.key.tonic + shift, deck.analysis.key.mode) : deck.analysis.key.label } : null
    };
  }

  const playing = Object.values(plan.decks).filter((d) => d.kept.length);
  if (!playing.length) throw new Error("Turn on at least one stem.");
  // Run until the shorter deck that is playing ends: a mashup of two songs, not a song with a tail.
  let length = Math.min(...playing.map((d) => d.available), MAX_SECONDS);
  if (seconds) length = Math.min(length, num(seconds, length));
  if (!(length >= 4)) throw new Error("Less than four seconds left after the start points. Move a start point earlier.");
  plan.seconds = round(length, 3);
  plan.fadeOut = round(Math.min(FADE_OUT_BEATS * beatLength(masterTempo), length / 4), 3);
  plan.vocalsOn = playing.some((d) => d.kept.includes("vocals"));
  return plan;
}

/** The filter chain for one stem of one deck, from its file to the mix bus. */
export function stemChain(stem, deckPlan, gainDb, { vocalsOn, seconds }) {
  const filters = [];
  // Trim in source time: the stretch turns `seconds * ratio` of source into `seconds` of mix.
  const sourceSpan = seconds * deckPlan.ratio + 0.5;
  filters.push(`atrim=start=${deckPlan.start}:duration=${round(sourceSpan, 4)}`, "asetpts=PTS-STARTPTS");
  const pitch = TONAL.has(stem) && deckPlan.shift ? 2 ** (deckPlan.shift / 12) : 1;
  if (Math.abs(deckPlan.ratio - 1) > 1e-6 || pitch !== 1) {
    const opts = [`tempo=${round(deckPlan.ratio, 6)}`, `pitch=${round(pitch, 6)}`, "pitchq=quality"];
    if (stem === "drums") opts.push("transients=crisp", "detector=percussive");
    else if (stem === "vocals") opts.push("formant=preserved", "transients=mixed");
    else opts.push("transients=mixed");
    filters.push(`rubberband=${opts.join(":")}`);
  }
  if (stem !== "bass") filters.push("highpass=f=30");
  if (vocalsOn && stem !== "vocals") filters.push("equalizer=f=3000:t=q:w=1:g=-3");
  filters.push(`volume=${round(dbToGain(gainDb), 5)}`, `atrim=duration=${seconds}`, "asetpts=PTS-STARTPTS");
  return filters.join(",");
}

/**
 * The ffmpeg inputs and -filter_complex for a plan. `stemPath(deckId, stem)`
 * names each stem file. The output label is [premaster]: summed, glued and
 * faded, before loudness normalisation (a second pass, after measuring).
 */
export function mixGraph(plan, decks, stemPath) {
  const inputs = [];
  const chains = [];
  const labels = [];
  for (const id of DECKS) {
    const deckPlan = plan.decks[id];
    if (!deckPlan) continue;
    for (const stem of deckPlan.kept) {
      const index = inputs.length;
      inputs.push(stemPath(id, stem));
      const label = `${id}${stem}`;
      chains.push(`[${index}:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,${stemChain(stem, deckPlan, decks[id].stems[stem].gain, plan)}[${label}]`);
      labels.push(`[${label}]`);
    }
  }
  const sum = labels.length > 1 ? `${labels.join("")}amix=inputs=${labels.length}:normalize=0:dropout_transition=0` : `${labels[0]}anull`;
  const fadeStart = round(plan.seconds - plan.fadeOut, 3);
  const master = [
    sum,
    "acompressor=threshold=0.125:ratio=2:attack=20:release=250:makeup=1",
    "afade=t=in:d=0.02",
    `afade=t=out:st=${fadeStart}:d=${plan.fadeOut}`
  ].join(",");
  return { inputs, filter: `${chains.join(";")};${master}[premaster]` };
}

/** "B +4.2% · −1 st" — what the centre column says a deck will go through. */
export function describeChange(deckPlan) {
  if (!deckPlan) return "";
  if (deckPlan.isMaster) return "Master · plays as is";
  const parts = [];
  parts.push(Math.abs(deckPlan.tempoChange) < 0.05 ? "tempo as is" : `${deckPlan.tempoChange > 0 ? "+" : "−"}${Math.abs(deckPlan.tempoChange).toFixed(1)}%`);
  parts.push(deckPlan.shift ? `${deckPlan.shift > 0 ? "+" : "−"}${Math.abs(deckPlan.shift)} st` : "key as is");
  return parts.join(" · ");
}
