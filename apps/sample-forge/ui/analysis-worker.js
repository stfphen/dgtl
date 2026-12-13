// Runs the reference analysis off the main thread, so the window stays live
// while a long track is scanned. Bundled as a classic worker by build-ui.mjs.

import { analyzeAudio } from "../lib/engine/analysis.js";

self.onmessage = (event) => {
  const { id, samples, sampleRate } = event.data || {};
  try {
    self.postMessage({ id, analysis: analyzeAudio(samples, sampleRate) });
  } catch (error) {
    self.postMessage({ id, error: error?.message || "Analysis failed." });
  }
};
