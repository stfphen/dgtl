// Connected accounts — the one error a provider throws.
// Its own file so providers/index.js and each provider can both import it.

export class ProviderError extends Error {
  /** kind: "token" (sign in again), "scope" (not shared), "rate", "unavailable", "bad_response". */
  constructor(kind, message) {
    super(message);
    this.name = "ProviderError";
    this.kind = kind;
  }
}
