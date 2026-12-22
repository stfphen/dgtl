#!/usr/bin/env node
// A stand-in for `python -m remix_worker`, so the server tests run the whole
// pipeline (upload → separate → mix → master) without Demucs or the network.
// The server calls it as DGTL_REMIX_PYTHON with ["-m", "remix_worker", ...].
//
//   separate <in.wav> <out dir>   four "stems": the source through four
//                                 different filters, written with ffmpeg
//   fetch ...                     refuses: tests never touch the network
//   versions                      reports itself

import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";

const emit = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const [, , flag, mod, command, ...rest] = process.argv;
if (flag !== "-m" || mod !== "remix_worker") {
  emit({ error: "called wrongly" });
  process.exit(1);
}
const ffmpeg = process.env.DGTL_REMIX_FFMPEG || "ffmpeg";

if (command === "versions") {
  emit({ done: true, python: "fake", torch: "fake", demucs: "fake", yt_dlp: "fake" });
} else if (command === "separate") {
  const [source, out] = rest;
  mkdirSync(out, { recursive: true });
  const filters = { vocals: "bandpass=f=1000:w=800,volume=0.5", drums: "highpass=f=2000,volume=0.8", bass: "lowpass=f=200", other: "bandpass=f=500:w=400" };
  let i = 0;
  for (const [stem, af] of Object.entries(filters)) {
    execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", source, "-af", af, "-c:a", "pcm_s24le", path.join(out, `${stem}.wav`)]);
    emit({ stage: "separate", progress: ++i / 4 });
  }
  emit({ done: true, stems: {}, samplerate: 44100 });
} else if (command === "fetch") {
  emit({ error: "No network in tests." });
  process.exit(1);
} else {
  emit({ error: `unknown command ${command}` });
  process.exit(1);
}
