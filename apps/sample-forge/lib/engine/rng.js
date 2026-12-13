// Seeded randomness. Every choice the forge makes comes from one 32-bit seed,
// so a sample can be rebuilt (and adjusted) from its recipe alone.
//
// Streams are forked by label: the pattern of a beat layer draws from
// fork("L1:pattern"), its effects from fork("L1:chain"), and so on. Changing
// how many numbers one stream draws never shifts another stream.

/** FNV-1a over the parts, finished with a murmur-style mix. Returns a uint32. */
export function hashSeed(...parts) {
  let h = 0x811c9dc5;
  for (const part of parts) {
    const text = String(part);
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    h ^= 0x2f; // separator, so ("ab","c") and ("a","bc") differ
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** mulberry32: small, fast, and good enough for musical choices. */
export function makeRng(seed) {
  const root = seed >>> 0;
  let state = root;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rng = {
    seed: root,
    next,
    float: (min = 0, max = 1) => min + (max - min) * next(),
    /** Inclusive of both ends. */
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    chance: (p) => next() < p,
    pick: (list) => list[Math.floor(next() * list.length)],
    /** entries: [[value, weight], ...] */
    weighted(entries) {
      const total = entries.reduce((sum, [, w]) => sum + Math.max(0, w), 0);
      if (!(total > 0)) return entries[0]?.[0];
      let r = next() * total;
      for (const [value, w] of entries) {
        r -= Math.max(0, w);
        if (r < 0) return value;
      }
      return entries[entries.length - 1][0];
    },
    shuffle(list) {
      const out = [...list];
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
    fork: (label) => makeRng(hashSeed(root, label))
  };
  return rng;
}

/** A fresh random seed (crypto where available: the page and Node 22 both have it). */
export function newSeed() {
  const c = globalThis.crypto;
  if (c?.getRandomValues) return c.getRandomValues(new Uint32Array(1))[0];
  return Math.floor(Math.random() * 4294967296) >>> 0;
}

/** 0x7f3a91c2 -> "7F3A91C2", the form the UI shows. */
export const seedLabel = (seed) => (seed >>> 0).toString(16).toUpperCase().padStart(8, "0");
