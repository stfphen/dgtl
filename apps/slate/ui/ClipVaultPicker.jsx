// Photos from ClipVault, the owner's footage library, copied into this project's
// library. The page only ever names a photo by its id: Slate's server finds the
// file, copies it in and never changes the original (lib/clipvault.js).

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { api, clipvaultThumb } from "./api.js";

export default function ClipVaultPicker({ actions, onClose }) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  // Photo id -> true once it is in the library, so a second click is not needed to be sure.
  const [taken, setTaken] = useState({});

  const search = useCallback(
    async (page = 1, words = query) => {
      setLoading(true);
      setError("");
      try {
        setResult(await api.clipvaultSearch(words.trim(), page));
      } catch (e) {
        setResult(null);
        setError(e.message);
      } finally {
        setLoading(false);
      }
    },
    [query]
  );

  // Opens on the library as ClipVault lists it; typing waits for Enter.
  useEffect(() => {
    search(1, "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function take(photo) {
    setBusy(photo.id);
    setError("");
    try {
      await actions.fromClipvault(photo.id);
      setTaken((t) => ({ ...t, [photo.id]: true }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }

  const meta = (photo) => (photo.offline ? "Drive not connected" : busy === photo.id ? "Copying…" : taken[photo.id] ? "In the library" : photo.folder || "\u00a0");

  return (
    <div className="sl-modal" role="dialog" aria-modal="true" aria-label="From ClipVault" onClick={onClose}>
      <div className="sl-modal__box" onClick={(e) => e.stopPropagation()}>
        <header className="sl-modal__head">
          <h3>From ClipVault</h3>
          <button type="button" className="sl-icon is-quiet" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </header>
        <form
          className="sl-vault__bar"
          onSubmit={(e) => {
            e.preventDefault();
            search(1);
          }}
        >
          <input className="sl-input" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your photos, or leave empty to see them all" aria-label="Search ClipVault" autoFocus />
          <button type="submit" className="core-button" disabled={loading}>
            <Search size={15} /> Search
          </button>
        </form>
        <p className="sl-dim sl-vault__note">
          Click a photo to copy it into this project's library. ClipVault holds everything in the folders it watches, client shoots and downloads included, so use only what is yours to use.
        </p>
        {error ? (
          <div className="sl-vault__note">
            <p className="core-notice is-error" role="alert">
              {error}
            </p>
          </div>
        ) : null}
        {loading ? <p className="sl-dim sl-vault__note">Searching…</p> : null}
        {result && !loading ? (
          result.results.length ? (
            <div className="sl-grid is-pick sl-vault__grid">
              {result.results.map((photo) => (
                <button
                  key={photo.id}
                  type="button"
                  className={`sl-tile${photo.offline ? " is-away" : ""}${busy === photo.id ? " is-busy" : ""}${taken[photo.id] ? " is-taken" : ""}`}
                  disabled={Boolean(busy) || photo.offline}
                  onClick={() => take(photo)}
                  title={photo.offline ? "Its drive is not connected" : photo.name}
                >
                  <img className="sl-thumb" src={clipvaultThumb(photo.id)} alt={photo.name} loading="lazy" draggable={false} />
                  <span className="sl-tile__name">{photo.name}</span>
                  <span className="sl-tile__meta">{meta(photo)}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="core-empty">
              <strong>No photos for that search</strong>
              <span>{query.trim() ? "Try fewer words, or clear the box and search again to see everything." : "ClipVault has no photos yet."}</span>
            </p>
          )
        ) : null}
        {result && result.totalPages > 1 ? (
          <footer className="sl-vault__foot">
            <button type="button" className="sl-icon" disabled={loading || result.page <= 1} onClick={() => search(result.page - 1)} aria-label="Previous page">
              <ChevronLeft size={16} />
            </button>
            <span className="sl-dim">
              {result.page} / {result.totalPages}
            </span>
            <button type="button" className="sl-icon" disabled={loading || result.page >= result.totalPages} onClick={() => search(result.page + 1)} aria-label="Next page">
              <ChevronRight size={16} />
            </button>
          </footer>
        ) : null}
      </div>
    </div>
  );
}
