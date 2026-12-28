// Card-sized pictures. A library image can be 2400 pixels wide and a board shows
// a hundred of them, so each card draws a small copy, cut to its own shape and
// made once. Nothing is stored: the originals stay as they are.

import { useEffect, useRef, useState } from "react";
import { assetUrl } from "./api.js";

const made = new Map(); // key -> Promise<canvas>
const waiting = [];
let running = 0;

function next() {
  while (running < 6 && waiting.length) {
    running += 1;
    const job = waiting.shift();
    job().finally(() => {
      running -= 1;
      next();
    });
  }
}
const queued = (work) =>
  new Promise((resolve, reject) => {
    waiting.push(() => work().then(resolve, reject));
    next();
  });

/** The part of a W x H picture to show in a frame of this shape. `cover` is a person's own choice (fractions of the picture). */
export function cropOf(W, H, aspect, cover, person) {
  // A wide picture of a character is a sheet: several views side by side, the front one first. Show its head and shoulders.
  const part = cover || (person && W / H > 1.2 ? { x: 0.042, y: 0.049, w: 0.25, h: 0.42 } : null);
  let w = part ? part.w * W : Math.min(W, H * aspect);
  let h = w / aspect;
  if (h > H) {
    h = H;
    w = H * aspect;
  }
  if (part?.h && h > part.h * H) {
    h = part.h * H;
    w = h * aspect;
  }
  const x = part ? part.x * W + (part.h ? (part.w * W - w) / 2 : 0) : (W - w) / 2;
  const y = part ? part.y * H : (H - h) / 2;
  return { x: Math.min(Math.max(0, x), W - w), y: Math.min(Math.max(0, y), H - h), w, h };
}

async function make(url, width, aspect, cover, person) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("missing");
  const bitmap = await createImageBitmap(await response.blob());
  const from = cropOf(bitmap.width, bitmap.height, aspect, cover, person);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(Math.min(width, from.w)));
  canvas.height = Math.max(1, Math.round(canvas.width / aspect));
  const pen = canvas.getContext("2d");
  pen.imageSmoothingQuality = "high";
  pen.drawImage(bitmap, from.x, from.y, from.w, from.h, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return canvas;
}

function small(projectId, assetId, width, aspect, cover, person) {
  const url = assetUrl(projectId, assetId);
  const key = [url, width, aspect.toFixed(3), cover ? `${cover.x},${cover.y},${cover.w}` : "", person ? 1 : 0].join("|");
  if (!made.has(key)) made.set(key, queued(() => make(url, width, aspect, cover, person)).catch(() => null));
  return made.get(key);
}

/** A picture in a frame `w` x `h` (in board pixels). It fills its parent. */
export function Pic({ projectId, assetId, w, h, cover, person, className = "" }) {
  const ref = useRef(null);
  const [state, setState] = useState("loading");
  const at = cover ? `${cover.x},${cover.y},${cover.w}` : "";
  useEffect(() => {
    let live = true;
    // Drawn, not turned back into a file: encoding one takes far longer than drawing it.
    small(projectId, assetId, Math.round(w * 1.7), w / h, cover, person).then((made) => {
      const el = ref.current;
      if (!live || !el) return;
      if (!made) return setState("missing");
      el.width = made.width;
      el.height = made.height;
      el.getContext("2d").drawImage(made, 0, 0);
      setState("ready");
    });
    return () => {
      live = false;
    };
  }, [projectId, assetId, w, h, at, person]); // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={ref} width={1} height={1} className={`sl-pic is-${state} ${className}`} aria-hidden />;
}

/**
 * The picture each card shows: the one a person chose, else its first. A place
 * or character with none of its own borrows a storyboard frame it appears in
 * (a character only when they are alone in it), and says so.
 */
export function coversOf(project) {
  const covers = new Map();
  for (const node of project.nodes) {
    const d = node.data;
    const own = d.refAssetIds?.[0] || d.assetIds?.[0];
    if (node.cover && [...(d.refAssetIds || []), ...(d.assetIds || [])].includes(node.cover.assetId)) covers.set(node.id, { assetId: node.cover.assetId, cover: node.cover });
    else if (own) covers.set(node.id, { assetId: own });
  }
  for (const board of project.nodes) {
    for (const shot of board.data.shots || []) {
      if (!shot.frameAssetId || shot.camera === "card") continue; // a title card shows words, not the place
      const seen = [shot.locationId, shot.characterIds.length === 1 ? shot.characterIds[0] : null].filter(Boolean);
      for (const id of seen) if (!covers.has(id)) covers.set(id, { assetId: shot.frameAssetId, from: board.title });
    }
  }
  return covers;
}
