// Culture Engine Capture — the pairing code the app shows in
// Settings > Browser extension: "ce1-<port>-<64 hex>". A bare token is
// accepted too (the port is then left as it was).

export const DEFAULT_PORT = 8791;

export function parsePairing(code) {
  const value = String(code ?? "").trim();
  const full = /^ce1-(\d{2,5})-([0-9a-f]{64})$/i.exec(value);
  if (full) {
    const port = Number(full[1]);
    return port >= 1024 && port <= 65535 ? { port, token: full[2].toLowerCase() } : null;
  }
  const bare = /^([0-9a-f]{64})$/i.exec(value);
  return bare ? { port: null, token: bare[1].toLowerCase() } : null;
}

export function validPort(value) {
  const port = Number(value);
  return Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : null;
}
