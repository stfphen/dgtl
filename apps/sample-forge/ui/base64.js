// esbuild inlines binary files as Uint8Array.fromBase64(...), which older
// WebKit lacks. Imported first by ui/pitch.js, so it runs before the weights.
if (typeof Uint8Array.fromBase64 !== "function") {
  Object.defineProperty(Uint8Array, "fromBase64", {
    configurable: true,
    writable: true,
    value(text) {
      const bin = atob(text);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
  });
}
