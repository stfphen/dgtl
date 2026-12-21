// Draws the grounds the grain_poster pack lays its type on, and saves them as
// JPEGs in assets/textures/. They are made here from SVG noise, so they are
// owned outright: no texture is taken from a photo or a stock library.
//
//   grain      black with a fine salt grain (film grain on a dark print)
//   denim      a charcoal diagonal twill with soft creases
//   blue_wall  a pale blue painted block wall with chalky patches
//
// Each ground is saved twice: <name>.jpg at 1080 x 1350 for the pack's own
// canvas, and <name>_tall.jpg at 1080 x 1920 for a story or a reel. The noise
// is laid out in canvas units, so the tall file is the same ground with more of
// it below, not the short one stretched.
//
// Run it only to change a ground: node scripts/make-textures.mjs
// Name files to write only those:  node scripts/make-textures.mjs grain_tall denim_tall
// It needs ffmpeg on the PATH for the JPEG step. The pack reads the files; it
// never draws the noise itself (turbulence costs 2-5 s a frame in resvg).

import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";

const W = 1080;
const H = 1350;
const TALL_H = 1920;
const OUT = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "assets", "textures");

/** The three grounds, `H` tall. */
function groundsAt(H) {
  /** Salt grain: white specks, alpha from high-frequency noise. */
  const grain = (opacity, seed = 7) =>
    `<filter id="g${seed}" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.62" numOctaves="3" seed="${seed}"/><feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 3.6 -1.95"/></filter>
    <rect width="${W}" height="${H}" filter="url(#g${seed})" opacity="${opacity}"/>`;

  /** Slow mottling, so a ground never reads as a flat fill. */
  const mottle = (rgb, frequency, opacity, seed, alpha = "0.9 -0.3") =>
    `<filter id="m${seed}" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${frequency}" numOctaves="4" seed="${seed}"/><feColorMatrix type="matrix" values="0 0 0 0 ${rgb[0]}  0 0 0 0 ${rgb[1]}  0 0 0 0 ${rgb[2]}  0 0 0 ${alpha}"/></filter>
    <rect width="${W}" height="${H}" filter="url(#m${seed})" opacity="${opacity}"/>`;

  return {
    grain: `<rect width="${W}" height="${H}" fill="#0a0a0a"/>
    ${mottle([1, 1, 1], "0.01", 0.1, 2)}
    ${grain(0.85)}`,
    denim: `<rect width="${W}" height="${H}" fill="#202022"/>
    <pattern id="twill" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(-32)"><rect width="7" height="2.6" fill="#ffffff" fill-opacity="0.09"/><rect y="3.6" width="7" height="2.2" fill="#000000" fill-opacity="0.42"/></pattern>
    <rect width="${W}" height="${H}" fill="url(#twill)"/>
    ${mottle([0, 0, 0], "0.006 0.02", 0.5, 4, "1.4 -0.45")}
    ${grain(0.35, 3)}`,
    blue_wall: `<rect width="${W}" height="${H}" fill="#5aa7c2"/>
    <pattern id="blocks" width="300" height="150" patternUnits="userSpaceOnUse"><path d="M0 0H300M0 75H300M0 0V75M150 75V150" stroke="#cdeaf3" stroke-width="4" fill="none" stroke-opacity="0.28"/></pattern>
    <filter id="wobble" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="2" seed="3" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="8"/><feGaussianBlur stdDeviation="1.4"/></filter>
    <rect width="${W}" height="${H}" fill="url(#blocks)" filter="url(#wobble)"/>
    ${mottle([0.85, 0.94, 0.97], "0.004 0.008", 0.32, 11, "2.2 -1.0")}
    ${mottle([0.12, 0.38, 0.5], "0.03", 0.3, 9, "2.0 -0.7")}
    ${grain(0.3, 5)}`
  };
}

export const GROUNDS = groundsAt(H);
export const TALL_GROUNDS = groundsAt(TALL_H);

if (process.argv[1] === new URL(import.meta.url).pathname) {
  mkdirSync(OUT, { recursive: true });
  const only = process.argv.slice(2);
  const files = [
    ...Object.entries(GROUNDS).map(([name, body]) => ({ name, body, height: H })),
    ...Object.entries(TALL_GROUNDS).map(([name, body]) => ({ name: `${name}_tall`, body, height: TALL_H }))
  ].filter((f) => !only.length || only.includes(f.name));
  for (const { name, body, height } of files) {
    const png = path.join(OUT, `_${name}.png`);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${height}" viewBox="0 0 ${W} ${height}">${body}</svg>`;
    writeFileSync(png, new Resvg(svg, { font: { loadSystemFonts: false } }).render().asPng());
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", png, "-q:v", "4", path.join(OUT, `${name}.jpg`)]);
    rmSync(png);
    console.log(`assets/textures/${name}.jpg`);
  }
}
