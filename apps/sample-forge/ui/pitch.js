// The note reader, bundled on its own by server/build-ui.mjs and loaded by the
// page only when a reference needs its notes read (ui/audio.js). It holds
// TF.js and Spotify's Basic Pitch model (Apache-2.0) with the weights inlined
// in this file, so nothing is downloaded and no audio leaves the Mac.
//
// It runs on the page's main thread with WebGL. In WKWebView a worker's
// WebGL stalled, and the CPU backend reads about a fifth of real time, so
// without WebGL notes are not read and chords come from the audio alone.

import "./base64.js";
import * as tf from "@tensorflow/tfjs";
import { noteFramesToTime, outputToNotesPoly } from "@spotify/basic-pitch";
import modelJson from "@spotify/basic-pitch/model/model.json";
import weights from "@spotify/basic-pitch/model/group1-shard1of1.bin" with { type: "bytes" };
import { runBasicPitch } from "../lib/engine/pitch.js";

let ready = null;
function load() {
  ready ??= (async () => {
    if (!(await tf.setBackend("webgl"))) throw new Error("Note reading needs WebGL, which this window does not offer.");
    await tf.ready();
    return tf.loadGraphModel(
      tf.io.fromMemory({
        modelTopology: modelJson.modelTopology,
        format: modelJson.format,
        generatedBy: modelJson.generatedBy,
        convertedBy: modelJson.convertedBy,
        signature: modelJson.signature,
        weightSpecs: modelJson.weightsManifest.flatMap((m) => m.weights),
        weightData: weights.buffer.slice(weights.byteOffset, weights.byteOffset + weights.byteLength)
      })
    );
  })();
  return ready;
}

// Between model windows, yield with a message rather than a timer: WebKit
// slows timers on a hidden page, and this should keep going behind other apps.
const channel = new MessageChannel();
const pause = () =>
  new Promise((resolve) => {
    channel.port1.onmessage = () => resolve();
    channel.port2.postMessage(0);
  });

async function transcribe(samples, { onProgress, cancelled } = {}) {
  const model = await load();
  return runBasicPitch({ tf, model, decode: { outputToNotesPoly, noteFramesToTime } }, samples, { onProgress, pause, cancelled });
}

self.sampleForgePitch = { transcribe };
