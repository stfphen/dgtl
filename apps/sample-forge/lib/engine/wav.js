// WAV in and out. The page encodes exports with encodeWav; the server checks
// an upload's header with readWavHeader before writing it to the exports folder.

/** PCM WAV (16- or 24-bit, little-endian) from Float32 channels. Returns a Uint8Array. */
export function encodeWav(channels, sampleRate, bitDepth = 24) {
  if (bitDepth !== 16 && bitDepth !== 24) throw new Error("bitDepth must be 16 or 24.");
  const numChannels = channels.length;
  const frames = channels[0]?.length || 0;
  const bytesPer = bitDepth / 8;
  const dataSize = frames * numChannels * bytesPer;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const text = (offset, s) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPer, true);
  view.setUint16(32, numChannels * bytesPer, true);
  view.setUint16(34, bitDepth, true);
  text(36, "data");
  view.setUint32(40, dataSize, true);
  const max = bitDepth === 16 ? 0x7fff : 0x7fffff;
  let p = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const v = Math.max(-1, Math.min(1, channels[c][i]));
      const n = Math.round(v * max);
      if (bitDepth === 16) {
        view.setInt16(p, n, true);
      } else {
        view.setUint8(p, n & 0xff);
        view.setUint8(p + 1, (n >> 8) & 0xff);
        view.setUint8(p + 2, (n >> 16) & 0xff);
      }
      p += bytesPer;
    }
  }
  return new Uint8Array(buffer);
}

/** The fmt and data facts of a WAV, or null if it isn't a PCM/float WAV we understand. */
export function readWavHeader(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < 44) return null;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tag = (offset) => String.fromCharCode(b[offset], b[offset + 1], b[offset + 2], b[offset + 3]);
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;
  let offset = 12;
  let fmt = null;
  while (offset + 8 <= b.length) {
    const id = tag(offset);
    const size = view.getUint32(offset + 4, true);
    if (id === "fmt " && offset + 24 <= b.length) {
      fmt = {
        format: view.getUint16(offset + 8, true),
        channels: view.getUint16(offset + 10, true),
        sampleRate: view.getUint32(offset + 12, true),
        bitDepth: view.getUint16(offset + 22, true)
      };
    } else if (id === "data" && fmt) {
      const frames = Math.floor(Math.min(size, b.length - offset - 8) / (fmt.channels * (fmt.bitDepth / 8)));
      return { ...fmt, dataOffset: offset + 8, frames, duration: frames / fmt.sampleRate };
    }
    offset += 8 + size + (size & 1);
  }
  return null;
}

/** Float32 channels from a 16/24-bit PCM or 32-bit float WAV. For tests and tools. */
export function decodeWav(bytes) {
  const h = readWavHeader(bytes);
  if (!h) throw new Error("Not a WAV file.");
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const channels = Array.from({ length: h.channels }, () => new Float32Array(h.frames));
  const bytesPer = h.bitDepth / 8;
  let p = h.dataOffset;
  for (let i = 0; i < h.frames; i++) {
    for (let c = 0; c < h.channels; c++) {
      let v;
      if (h.format === 3 && h.bitDepth === 32) v = view.getFloat32(p, true);
      else if (h.bitDepth === 16) v = view.getInt16(p, true) / 0x8000;
      else if (h.bitDepth === 24) {
        let n = b[p] | (b[p + 1] << 8) | (b[p + 2] << 16);
        if (n & 0x800000) n |= ~0xffffff;
        v = n / 0x800000;
      } else if (h.bitDepth === 32) v = view.getInt32(p, true) / 0x80000000;
      else throw new Error(`Unsupported WAV bit depth ${h.bitDepth}.`);
      channels[c][i] = v;
      p += bytesPer;
    }
  }
  return { channels, sampleRate: h.sampleRate };
}
