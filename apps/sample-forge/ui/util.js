// Small helpers the Forge panels share.

import { useEffect, useState } from "react";
import { waveformPeaks } from "../lib/engine/dsp.js";

/** What counts as a phone: the same query as forge.css (tests/phone.test.js checks). */
export const PHONE = "(max-width: 720px), (max-width: 979px) and (max-height: 500px)";

/** Whether a media query matches, kept current as the window changes. */
export function useMedia(query) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const list = matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, [query]);
  return matches;
}

export const pct = (v) => `${Math.round(v * 100)}%`;

export function useStored(key, initial) {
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

export function ago(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}

export const withPeaks = (rendered) => ({ ...rendered, peaks: waveformPeaks([rendered.left, rendered.right], 900) });
