"use client";

// Culture Engine — the workspace (the whole app UI; ui/main.jsx mounts it).
//
//   Desk      pull now, import one link, what the last runs did
//   Feed      everything pulled, best score first, with why it scored that way
//   Review    the queue: every graphic and every article (Articles.jsx) waits here for a person
//   Approved  ready to post: export a ZIP of PNGs + captions
//   Podcast   the desk's stories as topics, researched into articles, and scripts for its own show (Podcast.jsx)
//   Sources   where the desk reads from
//   Settings  the desk's lane, scoring and look; switch the engine on/off
//   Chat      Claude on this Mac's Claude sign-in, briefed on the desk; can make graphics for Review (ChatPanel.jsx)
//
// Gold marks the one primary action per tab; states use the functional palette.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ChatPanel from "./ChatPanel.jsx";
import { Check, ChevronLeft, ChevronRight, Download, ExternalLink, Film, Image as ImageIcon, Newspaper, RefreshCw, Search, Sparkles, X } from "lucide-react";
import { api, q } from "./api.js";
import { Articles } from "./Articles.jsx";
import { Podcast } from "./Podcast.jsx";
import { Posting } from "./Posting.jsx";
import { CaptureSettings } from "./CaptureSettings.jsx";
import { DesignSystems, SourcePacks } from "./DesignSystems.jsx";
import { HAS_CHAT } from "./portable.js";

const TABS = [
  ["desk", "Desk"],
  ["feed", "Feed"],
  ["review", "Review"],
  ["approved", "Approved"],
  ...(HAS_CHAT ? [["podcast", "Podcast"]] : []),
  ["sources", "Sources"],
  ["settings", "Settings"],
  ...(HAS_CHAT ? [["chat", "Chat"]] : [])
];

const RECOMMENDATION = {
  generate: ["Generate", "success"],
  draft: ["Draft", "info"],
  watchlist: ["Watchlist", "neutral"],
  archive: ["Archive", "neutral"],
  needs_human_review: ["Flagged", "error"]
};
const RUN_TONE = { running: "info", success: "success", partial: "warning", failed: "error" };
const ASSET_LABEL = { post: "Post", quote_card: "Quote card", carousel: "Carousel", stat_card: "Stat card", brief: "Brief", video: "Video" };

const when = (value) => (value ? new Date(value).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "Never");
const human = (value) => String(value || "").replaceAll("_", " ");
// "feed", "feed and story", "feed, story and reel".
const listOf = (words) => (words.length < 3 ? words.join(" and ") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);
// A finished graphic (imported as made, lib/finished.js) pages through its own frames: images, or a video.
const finishedFrames = (asset) => asset.payload?.finished?.frames || [];
const isFinished = (asset) => asset.templateKey === "finished" && Boolean(asset.payload?.finished);
const slideCount = (asset) =>
  isFinished(asset) ? Math.max(finishedFrames(asset).length, 1) : asset.assetType === "carousel" ? Math.min((asset.payload?.slides || []).length, 6) + 2 : 1;
// One stored file of a finished graphic, by its stored name (the server answers byte ranges for video).
const fileUrl = (asset, name, { download } = {}) =>
  `/api/assets/${encodeURIComponent(asset.id)}/file/${encodeURIComponent(name)}?${q({ download: download ? 1 : undefined, v: asset.updatedAt })}`;
const frameAt = (asset, slide) => (isFinished(asset) ? finishedFrames(asset)[slide - 1] : null);
// What the one-graphic download hands over: a finished graphic's single file, else a ZIP; a drawn graphic's PNG, or a carousel's ZIP.
function downloadLabel(asset) {
  if (!isFinished(asset)) return asset.assetType === "carousel" ? "ZIP" : "PNG";
  const frames = finishedFrames(asset);
  if (frames.length !== 1 || frames[0].poster) return "ZIP";
  return (frames[0].file.split(".").pop() || "file").toUpperCase();
}
// A drawn graphic comes in every size the desk lists (settings.sizes: feed, story, reel). Feed is the
// default, so it is left off the address; a finished graphic has only the size it was made in.
const sizeParam = (asset, size) => (size && size !== "feed" && !isFinished(asset) ? size : undefined);
const sizeOf = (sizes, key) => (sizes || []).find((s) => s.key === key) || null;
// Taller than the desk's feed canvas: a story or a reel.
const isTall = (sizes, key) => {
  const feed = sizeOf(sizes, "feed");
  const size = sizeOf(sizes, key);
  return Boolean(feed && size && size.height / size.width > feed.height / feed.width);
};
const renderUrl = (asset, { slide = 1, width, download, size } = {}) =>
  `/api/assets/${encodeURIComponent(asset.id)}/render?${q({ slide, width, size: sizeParam(asset, size), download: download ? 1 : undefined, v: asset.updatedAt })}`;
// The graphic as a file, not exported: its PNG, or a carousel's slides + captions as a ZIP, in the size asked for.
const downloadUrl = (asset, size) => `/api/assets/${encodeURIComponent(asset.id)}/download?${q({ size: sizeParam(asset, size), v: asset.updatedAt })}`;

/** Hand a blob to the browser (or the Mac app, which saves it to ~/Downloads). */
function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  // Revoked later, not at once: the native window reads the blob after click() returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const filenameOf = (response, fallback) => /filename="([^"]+)"/.exec(response.headers.get("content-disposition") || "")?.[1] || fallback;

async function failure(response, fallback) {
  const data = await response.json().catch(() => ({}));
  const error = new Error(data.error || `${fallback} (${response.status}).`);
  error.code = data.code;
  error.status = response.status;
  return error;
}

/** Read a newline-delimited JSON stream, one event per line. A throw in onEvent stops it. */
async function readEvents(response, onEvent) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
      let nl;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (line) onEvent(JSON.parse(line));
      }
      if (done) break;
    }
    if (buffer.trim()) onEvent(JSON.parse(buffer));
  } finally {
    reader.cancel().catch(() => {});
  }
}

/** GET a file with byte progress. Returns { blob, name }. */
async function fetchFile(url, onProgress) {
  const response = await fetch(url);
  if (!response.ok) throw await failure(response, "Download failed");
  const total = Number(response.headers.get("content-length") || 0);
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  let shown = -1;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    // Re-render on a visible change only, not per chunk.
    const pct = total ? Math.floor((received / total) * 100) : Math.floor(received / 262144);
    if (pct !== shown) {
      shown = pct;
      onProgress(received, total);
    }
  }
  return { blob: new Blob(chunks, { type: response.headers.get("content-type") || "application/octet-stream" }), name: filenameOf(response, "culture-graphic") };
}

function Tone({ tone = "neutral", children }) {
  return <span className={`core-status is-${tone}`}>{children}</span>;
}

function Score({ value, thresholds, flagged }) {
  if (value === null || value === undefined) return <span className="culture-score is-none">—</span>;
  const tone = flagged ? "error" : value >= thresholds.generate ? "success" : value >= thresholds.draft ? "info" : value >= thresholds.watchlist ? "warning" : "neutral";
  return <span className={`culture-score is-${tone}`}>{value}</span>;
}

// ---------------------------------------------------------------------------
// Graphic preview: a thumbnail, slide pager and a full-size view.
// ---------------------------------------------------------------------------

/** Feed, Story, Reel: which canvas a drawn graphic is shown and saved on. Nothing for a desk with one size. */
function SizeSwitch({ sizes, value, onChange }) {
  if (!sizes || sizes.length < 2) return null;
  return (
    <div className="culture-sizes" role="group" aria-label="Size">
      {sizes.map((s) => (
        <button key={s.key} type="button" className={s.key === value ? "is-on" : ""} aria-pressed={s.key === value} onClick={() => onChange(s.key)} title={`${s.width} × ${s.height}${s.ratio ? ` (${s.ratio})` : ""}. ${s.use}`}>
          {s.name}
        </button>
      ))}
    </div>
  );
}

function Graphic({ asset, width = 432, onOpen, sizes, size = "feed", onSize }) {
  const [slide, setSlide] = useState(1);
  const total = slideCount(asset);
  const drawn = !isFinished(asset);
  // A story or reel is shown whole inside the feed frame, so switching size never moves the card's text.
  const feed = sizeOf(sizes, "feed");
  const tall = drawn && isTall(sizes, size);
  return (
    <div className="culture-graphic">
      {frameAt(asset, slide)?.kind === "video" ? (
        // A finished video plays in place; its cover, when it came with one, is the poster.
        <div className="culture-graphic__frame is-video">
          <video key={`${asset.id}-${slide}`} src={fileUrl(asset, frameAt(asset, slide).file)} poster={frameAt(asset, slide).poster ? renderUrl(asset, { slide, width }) : undefined} controls playsInline preload="metadata" aria-label={`Video: ${asset.hook || asset.title || ""}`} />
        </div>
      ) : (
        <button type="button" className={`culture-graphic__frame${tall ? " is-tall" : ""}`} style={tall ? { aspectRatio: `${feed.width} / ${feed.height}` } : undefined} onClick={() => onOpen?.(asset, slide)} aria-label="Open full size">
          {/* Rendered on demand from the asset's copy and the tenant's brand; a finished graphic's own image. */}
          <img src={renderUrl(asset, { slide, width, size })} alt={`${ASSET_LABEL[asset.assetType] || asset.assetType}${tall ? `, ${sizeOf(sizes, size).name.toLowerCase()} size` : ""}: ${asset.hook || asset.title || ""}`} loading="lazy" />
        </button>
      )}
      {drawn && onSize ? <SizeSwitch sizes={sizes} value={size} onChange={onSize} /> : null}
      {total > 1 ? (
        <div className="culture-pager">
          <button type="button" className="core-icon-button" onClick={() => setSlide((s) => Math.max(1, s - 1))} disabled={slide === 1} aria-label="Previous slide">
            <ChevronLeft size={16} />
          </button>
          <span>{slide} / {total}</span>
          <button type="button" className="core-icon-button" onClick={() => setSlide((s) => Math.min(total, s + 1))} disabled={slide === total} aria-label="Next slide">
            <ChevronRight size={16} />
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Lightbox({ view, onClose }) {
  const [slide, setSlide] = useState(view?.slide || 1);
  const [size, setSize] = useState(view?.size || "feed");
  useEffect(() => {
    setSlide(view?.slide || 1);
    setSize(view?.size || "feed");
  }, [view]);
  useEffect(() => {
    if (!view) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowRight") setSlide((s) => Math.min(slideCount(view.asset), s + 1));
      if (event.key === "ArrowLeft") setSlide((s) => Math.max(1, s - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, onClose]);
  if (!view) return null;
  const { asset, sizes } = view;
  const total = slideCount(asset);
  const tall = !isFinished(asset) && isTall(sizes, size);
  return (
    <div className="culture-lightbox" role="dialog" aria-modal="true" aria-label="Graphic preview" onClick={onClose}>
      <div className="culture-lightbox__panel" onClick={(event) => event.stopPropagation()}>
        <header>
          <span>{asset.payload?.franchise_name || human(asset.franchise)} · {ASSET_LABEL[asset.assetType]}{total > 1 ? ` · ${slide}/${total}` : ""}</span>
          <div className="core-actions">
            {isFinished(asset) ? null : <SizeSwitch sizes={sizes} value={size} onChange={setSize} />}
            {frameAt(asset, slide) ? (
              <a className="core-button" href={fileUrl(asset, frameAt(asset, slide).file, { download: true })}><Download size={15} /> {(frameAt(asset, slide).file.split(".").pop() || "file").toUpperCase()}</a>
            ) : (
              <a className="core-button" href={renderUrl(asset, { slide, size, download: true })}><Download size={15} /> PNG</a>
            )}
            <button type="button" className="core-icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button>
          </div>
        </header>
        {frameAt(asset, slide)?.kind === "video" ? (
          <video key={`${asset.id}-${slide}`} src={fileUrl(asset, frameAt(asset, slide).file)} controls autoPlay playsInline />
        ) : (
          <img className={tall ? "is-tall" : undefined} src={renderUrl(asset, { slide, size, width: 1080 })} alt="" />
        )}
        {total > 1 ? (
          <div className="culture-pager">
            <button type="button" className="core-icon-button" onClick={() => setSlide((s) => Math.max(1, s - 1))} disabled={slide === 1} aria-label="Previous slide"><ChevronLeft size={18} /></button>
            <span>{slide} / {total}</span>
            <button type="button" className="core-icon-button" onClick={() => setSlide((s) => Math.min(total, s + 1))} disabled={slide === total} aria-label="Next slide"><ChevronRight size={18} /></button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Asset card (Review and Approved)
// ---------------------------------------------------------------------------

function Captions({ asset, platforms, editable, onSave }) {
  const [draft, setDraft] = useState(() => ({ ...asset.captions }));
  const [saving, setSaving] = useState(false);
  useEffect(() => setDraft({ ...asset.captions }), [asset.id, asset.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = [...platforms, "hashtags"].some((p) => (draft[p] || "") !== (asset.captions?.[p] || ""));
  return (
    <details className="culture-captions">
      <summary>Captions</summary>
      <div className="core-form">
        {[...platforms, "hashtags"].map((platform) => (
          <label key={platform}>
            {human(platform)}
            <textarea
              value={draft[platform] || ""}
              readOnly={!editable}
              rows={platform === "hashtags" ? 2 : 4}
              onChange={(event) => setDraft((d) => ({ ...d, [platform]: event.target.value }))}
            />
          </label>
        ))}
        {editable ? (
          <div className="core-actions">
            <button type="button" className="core-button" disabled={!dirty || saving} onClick={async () => {
              setSaving(true);
              try {
                await onSave(draft);
              } finally {
                setSaving(false);
              }
            }}>
              {saving ? "Saving…" : "Save captions"}
            </button>
          </div>
        ) : null}
      </div>
    </details>
  );
}

// What an auto-photo run is doing. The server streams stages; "file" is the
// download in the page. Colour is state only (info while running, success,
// error): gold stays on the primary action.
const AUTO_STEPS = [
  ["search", "Search", ["read", "search"]],
  ["rank", "Rank", ["rank"]],
  ["fetch", "Fetch", ["download", "save"]],
  ["render", "Render", ["render"]],
  ["file", "Download", ["file"]]
];

function AutoProgress({ run }) {
  const steps = run.download ? AUTO_STEPS : AUTO_STEPS.slice(0, -1);
  const at = run.status === "done" ? steps.length : Math.max(0, steps.findIndex(([, , stages]) => stages.includes(run.stage)));
  const tone = run.status === "error" ? "error" : run.status === "done" ? "success" : "info";
  const pct = Math.round(Math.min(100, Math.max(0, run.pct || 0)));
  return (
    <div className={`culture-auto is-${tone}`}>
      <ol className="culture-auto__steps" aria-hidden>
        {steps.map(([key, label], i) => (
          <li key={key} className={i < at ? "is-done" : i === at && run.status !== "done" ? "is-current" : ""}>{label}</li>
        ))}
      </ol>
      <div className="culture-auto__bar" role="progressbar" aria-label="Auto photo progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <span style={{ width: `${run.status === "error" ? 100 : pct}%` }} />
      </div>
      <p className={`culture-dim${run.status === "error" ? " culture-error" : ""}`} aria-live="polite">{run.status === "error" ? run.error : run.label}</p>
    </div>
  );
}

function AssetCard({ asset, platforms, sizes, size = "feed", onSize, caps, selected, onSelect, onDecide, onSaveCaptions, onOpen, onPhoto, onRemovePhoto, onAutoPhoto, onVideoCover, onLayout, run, busy }) {
  const p = asset.payload || {};
  const running = run?.status === "running";
  // The size this card shows; its Download saves the same one. Nothing is stored: every size is always there.
  // The queue holds the choice, so it outlasts the reload after a photo or layout change.
  const setSize = (next) => onSize?.(asset.id, next);
  const sized = !isFinished(asset) && size !== "feed" ? sizeOf(sizes, size) : null;
  return (
    <article className={`culture-asset${selected ? " is-selected" : ""}`}>
      <Graphic asset={asset} sizes={sizes} size={size} onSize={setSize} onOpen={(a, slide) => onOpen?.(a, slide, size)} />
      <div className="culture-asset__body">
        <div className="culture-asset__meta">
          {onSelect ? (
            <label className="culture-check">
              <input type="checkbox" checked={selected} onChange={(event) => onSelect(asset.id, event.target.checked)} />
              <span className="culture-sr">Select</span>
            </label>
          ) : null}
          <span className="culture-kicker">{p.franchise_name || human(asset.franchise)}</span>
          <Tone>{ASSET_LABEL[asset.assetType] || asset.assetType}</Tone>
          {isFinished(asset) ? <Tone tone="info">Finished file</Tone> : null}
          {isFinished(asset) && (p.finished.format || p.finished.size) ? <Tone>{[human(String(p.finished.format || "").replaceAll("-", "_")), (p.finished.size || "").replace("x", "×")].filter(Boolean).join(" · ")}</Tone> : null}
          {asset.assetType === "quote_card" && p.quote_kind ? <Tone tone={p.quote_kind === "direct" ? "success" : "neutral"}>{human(p.quote_kind)}</Tone> : null}
        </div>
        <h3>{asset.title}</h3>
        {/* Graphics made before the advisor, from a story it would not pick: say so, so they are quick to clear. */}
        {asset.itemGate && asset.itemGate.verdict !== "pass" ? (
          <p className="culture-warn culture-asset__gate" title={asset.itemGate.reasons?.join(" ")}>
            The advisor {asset.itemGate.verdict === "hold" ? "held" : "filtered out"} this story: {(GATE_REASON[asset.itemGate.code] || human(asset.itemGate.code)).toLowerCase()}.
          </p>
        ) : null}
        {p.why_this_works ? <p className="culture-muted">{p.why_this_works}</p> : null}
        {asset.itemUrl ? (
          <a className="culture-source" href={asset.itemUrl} target="_blank" rel="noreferrer noopener">
            {asset.sourceName || "Source"} <ExternalLink size={12} aria-hidden />
          </a>
        ) : null}
        {asset.rightsNotes ? <p className="culture-dim">{asset.rightsNotes}</p> : null}
        {onPhoto && asset.photoCapable && caps.write && asset.status !== "exported" ? (
          <div className="culture-photo">
            {p.photo ? (
              <span className="culture-dim">
                <ImageIcon size={13} aria-hidden /> {p.photo.creator || "Photo"} · {p.photo.licenseName}
                {p.photo.autoPick ? ` · auto-picked from ${p.photo.autoPick.considered}${p.photo.autoPick.why?.length ? `: ${p.photo.autoPick.why.join(", ")}` : ""}` : ""}
                {(p.slide_photos || []).some(Boolean) ? ` · ${(p.slide_photos || []).filter(Boolean).length} more frame${(p.slide_photos || []).filter(Boolean).length === 1 ? "" : "s"} with their own photo` : ""}
              </span>
            ) : null}
            <div className="core-actions">
              {onAutoPhoto ? (
                <button type="button" className="core-button is-ghost" disabled={busy || running} onClick={() => onAutoPhoto(asset)} title={asset.framePhotos ? "Find a different licensed photo for every frame, put them on the carousel and download the result" : "Find the best licensed photo for this post, put it on the graphic and download the result"}>
                  <Sparkles size={15} /> {running ? "Working…" : p.photo && p.photo.provider !== "video" ? "Try another" : "Auto photo"}
                </button>
              ) : null}
              <button type="button" className="core-button is-ghost" disabled={busy || running} onClick={() => onPhoto(asset)}><ImageIcon size={15} /> {p.photo ? "Change photo" : "Add photo"}</button>
              {onVideoCover && asset.itemVideo && p.photo?.provider !== "video" ? (
                <button type="button" className="core-button is-ghost" disabled={busy || running} onClick={() => onVideoCover(asset)} title="Draw the video’s own cover frame on this graphic, credited to its creator. It is the creator’s: publish it only if the video is yours or they have agreed.">
                  <Film size={15} /> Use video cover
                </button>
              ) : null}
              {p.photo ? <button type="button" className="core-button is-ghost" disabled={busy || running} onClick={() => onRemovePhoto(asset)}>Remove photo</button> : null}
            </div>
            {run ? <AutoProgress run={run} /> : null}
          </div>
        ) : null}
        {onLayout && asset.layouts?.length && caps.write && asset.status !== "exported" ? (
          <div className="culture-layouts" role="group" aria-label="Layout">
            <span className="culture-dim">Layout</span>
            {asset.layouts.map((layout) => (
              <button
                key={layout.key}
                type="button"
                className={`culture-filter${layout.current ? " is-active" : ""}`}
                aria-pressed={layout.current}
                disabled={busy || running || layout.current || !layout.fits}
                title={layout.fits ? layout.description : layout.photo === "required" ? `${layout.description} Needs a photo first.` : `${layout.description} Not with a photo.`}
                onClick={() => onLayout(asset, layout.key)}
              >
                {layout.name}
              </button>
            ))}
          </div>
        ) : null}
        <Captions asset={asset} platforms={platforms} editable={caps.write && asset.status !== "exported"} onSave={(captions) => onSaveCaptions(asset, captions)} />
        {onDecide ? (
          <div className="core-actions">
            {asset.status === "needs_review" ? (
              <>
                {caps.approve ? (
                  <button type="button" className="core-button culture-approve" disabled={busy} onClick={() => onDecide(asset, "approved")}><Check size={15} /> Approve</button>
                ) : null}
                {caps.write ? (
                  <button type="button" className="core-button is-ghost" disabled={busy} onClick={() => onDecide(asset, "rejected")}><X size={15} /> Reject</button>
                ) : null}
              </>
            ) : caps.write && asset.status !== "exported" ? (
              <button type="button" className="core-button is-ghost" disabled={busy} onClick={() => onDecide(asset, "needs_review")}>Back to review</button>
            ) : null}
            <a className="core-button is-ghost" href={downloadUrl(asset, size)} title={`${downloadLabel(asset) === "ZIP" ? "Every file plus captions, as a ZIP" : `The graphic as a ${downloadLabel(asset)}`}${sized ? `, in ${sized.name.toLowerCase()} size (${sized.width} × ${sized.height})` : ""}. Not marked exported.`}>
              <Download size={15} /> {sized ? `${sized.name} ` : ""}{downloadLabel(asset)}
            </a>
          </div>
        ) : null}
      </div>
    </article>
  );
}

// ---------------------------------------------------------------------------
// Photo picker: licensed stock photos from Openverse (no key) or Unsplash.
// Thumbnails load straight from the provider, as Unsplash requires; picking
// sends only {provider, photoId} and the server fetches the file itself.
// ---------------------------------------------------------------------------

function PickerThumb({ photo }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <span className="culture-picker__none">No preview<br />{photo.title ? photo.title.slice(0, 60) : ""}</span>;
  return <img src={photo.thumb} alt={photo.title || ""} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

function PhotoPicker({ tenantId, asset, onClose, onPicked }) {
  const [providers, setProviders] = useState([]);
  const [provider, setProvider] = useState("");
  // The server's first search for this graphic (lib/autoPhoto.js photoQueries).
  const [query, setQuery] = useState(() => asset.photoQuery || "");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [picking, setPicking] = useState("");
  const [error, setError] = useState("");
  const current = providers.find((p) => p.key === provider);
  // The desk's own library and the owner's ClipVault: no credit, and no words needed to browse.
  const own = current?.kind === "library";

  useEffect(() => {
    api(`/api/media/providers?${q({ tenantId })}`)
      .then((data) => {
        setProviders(data.providers);
        setProvider((current) => current || data.providers.find((p) => p.ready)?.key || "openverse");
      })
      .catch((e) => setError(e.message));
  }, [tenantId]);
  useEffect(() => {
    const onKey = (event) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const search = useCallback(async (page = 1) => {
    if (!provider || (!query.trim() && !own)) return;
    setLoading(true);
    setError("");
    try {
      setResult(await api(`/api/media/search?${q({ tenantId, provider, q: query, page })}`));
    } catch (e) {
      setResult(null);
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [tenantId, provider, query, own]);
  // Search on open and when the provider changes; typing waits for Enter.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (provider && (!current || current.ready)) search(1); }, [provider, current?.ready]);

  async function pick(photo) {
    setPicking(photo.id);
    setError("");
    try {
      const data = await api(`/api/assets/${encodeURIComponent(asset.id)}/photo`, { method: "POST", body: JSON.stringify({ tenantId, provider: photo.provider, photoId: photo.id }) });
      onPicked(data.asset, asset);
    } catch (e) {
      setError(e.message);
      setPicking("");
    }
  }

  return (
    <div className="culture-lightbox" role="dialog" aria-modal="true" aria-label="Pick a photo" onClick={onClose}>
      <div className="culture-lightbox__panel culture-picker" onClick={(event) => event.stopPropagation()}>
        <header>
          <span>Photo for “{asset.title}”</span>
          <button type="button" className="core-icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </header>
        <div className="culture-picker__bar">
          {/* Stock (and the desk's own library) first, then the archives (public domain, and Wellcome's CC BY). */}
          <div className="culture-picker__sources">
            {[
              { label: "Photo source", list: providers.filter((p) => p.kind !== "archive") },
              { label: "Archives", list: providers.filter((p) => p.kind === "archive") }
            ].filter((group) => group.list.length).map((group, g) => (
              <div key={group.label} className="culture-filters" role="tablist" aria-label={group.label}>
                {g ? <span className="culture-picker__group" aria-hidden="true">Archives</span> : null}
                {group.list.map((p) => (
                  <button key={p.key} type="button" role="tab" aria-selected={provider === p.key} title={p.ready ? undefined : p.key === "clipvault" ? "ClipVault is not open" : "Needs a key (see the README)"} className={`culture-filter${provider === p.key ? " is-active" : ""}${p.ready ? "" : " is-off"}`} onClick={() => setProvider(p.key)}>
                    {p.name}
                  </button>
                ))}
              </div>
            ))}
          </div>
          <form className="culture-picker__search" onSubmit={(event) => { event.preventDefault(); search(1); }}>
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search photos" aria-label="Search photos" />
            <button type="submit" className="core-button" disabled={loading || (!query.trim() && !own) || (current && !current.ready)}><Search size={15} /> Search</button>
          </form>
        </div>
        {current ? (
          <p className="culture-dim">
            {current.note}
            {current.link ? <> <a href={current.link.href} target="_blank" rel="noreferrer noopener">{current.link.label}</a>.</> : null}
            {!own ? (current.auto ? " Auto photo searches it for this desk." : " Search it here by hand: Auto photo does not use it for this desk.") : null}
          </p>
        ) : null}
        {error ? <p className="culture-dim culture-error">{error}</p> : null}
        {loading ? <p className="culture-dim">Searching…</p> : null}
        {result && !loading ? (
          result.results.length ? (
            <div className="culture-picker__grid">
              {result.results.map((photo) => (
                <figure key={photo.id} className={`culture-picker__item${picking === photo.id ? " is-picking" : ""}${photo.offline ? " is-offline" : ""}`}>
                  {/* A ClipVault photo on a drive that is not plugged in can be seen, not picked. */}
                  <button type="button" disabled={Boolean(picking) || Boolean(photo.offline)} onClick={() => pick(photo)} aria-label={`Use ${photo.title || "this photo"}`} title={photo.offline ? "Its drive is not connected" : photo.title || ""}>
                    <PickerThumb photo={photo} />
                  </button>
                  <figcaption>
                    <span>
                      {photo.provider === "clipvault" ? null : photo.creatorUrl ? <a href={photo.creatorUrl} target="_blank" rel="noreferrer noopener">{photo.creator || "Unknown"}</a> : photo.creator || "Unknown"}
                      {photo.pageUrl ? <> · <a href={photo.pageUrl} target="_blank" rel="noreferrer noopener">{photo.provider === "unsplash" ? "Unsplash" : photo.source || current?.name || "Source"}</a></> : null}
                    </span>
                    <Tone>{photo.licenseName}</Tone>
                    {photo.pictured ? <span className="culture-dim">Pictured: {photo.pictured}</span> : null}
                    {photo.provider === "clipvault" ? <span className="culture-dim">{[photo.folder, photo.title].filter(Boolean).join(" / ")}</span> : null}
                    {photo.offline ? <span className="culture-dim">Drive not connected</span> : null}
                  </figcaption>
                </figure>
              ))}
            </div>
          ) : <p className="culture-dim">{own && query.trim() ? "No photos for that search. Clear the box and search again to see everything." : "No photos for that search. Try fewer or broader words."}</p>
        ) : null}
        {result && result.totalPages > 1 ? (
          <div className="culture-pager">
            <button type="button" className="core-icon-button" disabled={loading || result.page <= 1} onClick={() => search(result.page - 1)} aria-label="Previous page"><ChevronLeft size={16} /></button>
            <span>{result.page} / {result.totalPages}</span>
            <button type="button" className="core-icon-button" disabled={loading || result.page >= result.totalPages} onClick={() => search(result.page + 1)} aria-label="Next page"><ChevronRight size={16} /></button>
          </div>
        ) : null}
        <p className="culture-dim">{provider === "clipvault" ? "A copy of the photo is drawn behind the copy with no credit. The rights note says to confirm it is yours to use and who is pictured." : provider === "library" ? "The desk's own footage is drawn behind the copy. It needs no credit, and the rights note names who is pictured." : "The photo is drawn behind the copy with its credit on the graphic, in the captions and in the export manifest."}</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

// Hosts whose links may be a video the engine reads as one (lib/video.js decides; this only saves a request).
const MAYBE_VIDEO = /^https?:\/\/(?:[\w-]+\.)*(?:youtube\.com|youtu\.be|youtube-nocookie\.com|tiktok\.com|instagram\.com|vimeo\.com)\//i;
const EMPTY_IMPORT = { url: "", title: "", text: "", generate: true, useCover: false, formats: null };
const VIDEO_STATS = [["views", "views"], ["likes", "likes"], ["comments", "comments"]];

/**
 * A video link read before it is imported: its cover, who made it, what they
 * wrote under it, how long it runs and how it is doing.
 */
function VideoPreview({ preview }) {
  const v = preview.video;
  const stats = VIDEO_STATS.filter(([key]) => v.stats?.[key]).map(([key, label]) => `${v.stats[key]} ${label}`);
  const byline = [v.creator, v.handle && v.handle !== v.creator ? v.handle : "", v.publishedAt ? new Date(v.publishedAt).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }) : ""].filter(Boolean);
  return (
    <div className="culture-video">
      {v.cover ? (
        <img className="culture-video__cover" src={`/api/video/cover?${q({ key: v.cover })}`} alt="" />
      ) : (
        <span className="culture-video__cover is-empty" aria-hidden><Film size={20} /></span>
      )}
      <div className="culture-video__body">
        <div className="culture-asset__meta">
          <Tone tone="info">{v.noun}</Tone>
          {v.duration ? <Tone>{v.duration}</Tone> : null}
          {stats.length ? <span className="culture-dim">{stats.join(" · ")}</span> : null}
        </div>
        {v.title || v.text ? <strong>{v.title || (v.text.length > 120 ? `${v.text.slice(0, 120)}…` : v.text)}</strong> : null}
        {byline.length ? <small>{byline.join(" · ")}</small> : null}
        {v.title && v.text ? <p className="culture-dim">{v.text.length > 220 ? `${v.text.slice(0, 220)}…` : v.text}</p> : null}
        {v.readable ? (
          <p className="culture-dim">
            Read: {[v.title ? "title" : "", v.text ? `${v.title ? "description" : "caption"} (${v.words} words)` : "", v.chapters ? `${v.chapters} chapters` : "", v.hashtags?.length ? `${v.hashtags.length} hashtags` : ""].filter(Boolean).join(", ")}.
          </p>
        ) : null}
        {v.note ? <p className="culture-dim culture-warn">{v.note}</p> : null}
        {preview.duplicate ? <p className="culture-dim culture-warn">Already in this desk’s feed: importing it again changes nothing.</p> : null}
      </div>
    </div>
  );
}

function Desk({ tenantId, desk, caps, enabled, onChanged, setNotice }) {
  const [form, setForm] = useState(EMPTY_IMPORT);
  const [importing, setImporting] = useState(false);
  // What the pasted link is, when it is a video: { loading } | { video, duplicate, coverSlots } | { error }.
  const [preview, setPreview] = useState(null);
  const types = desk?.settings?.assetTypes || [];
  const formats = form.formats || types;

  // A pasted video link is read as soon as it is whole, so its options show before Import.
  useEffect(() => {
    const link = form.url.trim();
    if (!MAYBE_VIDEO.test(link)) {
      setPreview(null);
      return undefined;
    }
    let stale = false;
    setPreview({ loading: true });
    const timer = setTimeout(() => {
      api("/api/video/preview", { method: "POST", body: JSON.stringify({ tenantId, url: link }) })
        .then((data) => { if (!stale) setPreview(data.video ? data : null); })
        .catch((error) => { if (!stale) setPreview({ error: error.message }); });
    }, 450);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [form.url, tenantId]);
  const video = preview?.video || null;
  const canCover = Boolean(video?.cover && preview?.coverSlots);
  const [pulling, setPulling] = useState(false);
  const running = desk?.runs?.find((r) => r.status === "running");
  const o = desk?.overview;

  async function pull() {
    setPulling(true);
    try {
      await api("/api/runs", { method: "POST", body: JSON.stringify({ tenantId }) });
      setNotice({ tone: "info", text: "Pulling sources. New packages land in Review as they are made." });
      await onChanged();
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setPulling(false);
    }
  }

  async function importLink(event) {
    event.preventDefault();
    setImporting(true);
    try {
      const { useCover, formats: picked, ...fields } = form;
      const body = { tenantId, ...fields };
      if (video) {
        body.use_cover = useCover && canCover;
        // Every format ticked is the desk's default: only a narrower pick is sent.
        if (picked && picked.length < types.length) body.asset_types = picked;
      }
      const result = await api("/api/items", { method: "POST", body: JSON.stringify(body) });
      const made = result.packaged ? result.packaged.assets.map((a) => (ASSET_LABEL[a.assetType] || human(a.assetType)).toLowerCase()) : [];
      const text = result.duplicate
        ? "Already in the feed: that story was pulled before."
        : result.packaged
          ? `Packaged as ${result.packaged.franchise}: ${made.length} graphic${made.length === 1 ? "" : "s"} in Review (${made.join(", ")}).`
          : result.recommendation === "needs_human_review"
            ? "Imported, but flagged for a person: it is in the Feed, not packaged."
            : "Imported to the Feed.";
      const notes = (result.notes || []).join(" ");
      setNotice({ tone: result.recommendation === "needs_human_review" || notes ? "warning" : "success", text: notes ? `${text} ${notes}` : text });
      setForm(EMPTY_IMPORT);
      await onChanged();
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="culture-stack">
      <div className="culture-kpis">
        <div className="culture-kpi"><span>Waiting for review</span><strong>{o?.assets.needs_review ?? "—"}</strong><small>graphics</small></div>
        <div className="culture-kpi"><span>Approved</span><strong>{o?.assets.approved ?? "—"}</strong><small>ready to export</small></div>
        <div className="culture-kpi"><span>Pulled today</span><strong>{o?.items.today ?? "—"}</strong><small>{o ? `${o.items.picks} picks · ${o.items.filtered + o.items.held} held or filtered out · ${o.items.flagged} flagged` : ""}</small></div>
        <div className="culture-kpi"><span>Sources</span><strong>{o?.sources.active ?? "—"}</strong><small>{o ? `active of ${o.sources.total}` : ""}</small></div>
      </div>

      <div className="culture-two">
        <section className="core-card">
          <header className="core-card__header">
            <div>
              <h2>Pull the lane</h2>
              <p>Reads every active feed, scores what is new, and packages the best {desk?.settings?.maxPackagesPerRun ?? ""}.</p>
            </div>
          </header>
          <div className="core-card__body culture-stack">
            <div className="core-actions">
              <button type="button" className="core-button is-primary" disabled={!caps.write || !enabled || pulling || Boolean(running)} onClick={pull}>
                <RefreshCw size={15} className={running ? "culture-spin" : ""} /> {running ? "Pulling…" : "Pull now"}
              </button>
              {!o?.sources.active ? <span className="culture-dim">Add or load sources first.</span> : null}
            </div>
            {desk?.runs?.length ? (
              <ul className="culture-runs">
                {desk.runs.slice(0, 6).map((run) => (
                  <li key={run.id}>
                    <Tone tone={RUN_TONE[run.status]}>{run.status}</Tone>
                    <span>{when(run.startedAt)} · {run.trigger}</span>
                    <span className="culture-dim">
                      {run.sourcesChecked} sources · {run.itemsCreated} new{run.itemsFiltered ? ` (${run.itemsFiltered} filtered out)` : ""} · {run.packagesGenerated} packages{run.errors?.length ? ` · ${run.errors.length} errors` : ""}
                    </span>
                    {run.errors?.length ? (
                      <details>
                        <summary>Errors</summary>
                        <ul>{run.errors.slice(0, 8).map((e, i) => <li key={i}>{e.source || e.item || e.stage}: {e.error}</li>)}</ul>
                      </details>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="culture-dim">No runs yet.</p>
            )}
          </div>
        </section>

        <section className="core-card">
          <header className="core-card__header">
            <div>
              <h2>Import a link</h2>
              <p>Any public story, post or video. A YouTube, TikTok, Reel or Vimeo link is read as a video and turned into this desk’s formats. It is scored like the rest and packaged unless it is flagged.</p>
            </div>
          </header>
          <form className="core-card__body core-form" onSubmit={importLink}>
            <label>Link<input type="url" required placeholder="https://" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} /></label>
            {preview?.loading ? <p className="culture-dim">Reading the video…</p> : null}
            {preview?.error ? <p className="culture-dim culture-error">{preview.error}</p> : null}
            {video ? <VideoPreview preview={preview} /> : null}
            <label>Headline <span className="culture-dim">{video ? "(optional, else the video’s title or the opening of its caption)" : "(optional, else the page title)"}</span><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
            <label>Text <span className="culture-dim">{video ? "(optional: a transcript or your notes. It replaces the caption as what the graphics are cut from)" : "(optional: paste the story if the page will not load)"}</span><textarea rows={4} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} /></label>
            {video && types.length > 1 ? (
              <fieldset className="culture-chips">
                <legend>Formats <span className="culture-dim">(each is made only if the video gives it enough to say)</span></legend>
                {types.map((type) => (
                  <label key={type} className={formats.includes(type) ? "is-on" : ""}>
                    <input
                      type="checkbox"
                      checked={formats.includes(type)}
                      onChange={(e) => setForm({ ...form, formats: types.filter((t) => (t === type ? e.target.checked : formats.includes(t))) })}
                    />
                    {ASSET_LABEL[type] || human(type)}
                  </label>
                ))}
              </fieldset>
            ) : null}
            {video ? (
              <div className="culture-stack-tight">
                <label className="culture-inline">
                  <input type="checkbox" disabled={!canCover} checked={form.useCover && canCover} onChange={(e) => setForm({ ...form, useCover: e.target.checked })} /> Use the video’s cover frame on the graphics
                </label>
                <p className="culture-dim">
                  {!video.cover
                    ? "No cover frame could be fetched for this video."
                    : !preview.coverSlots
                      ? "This desk’s template pack has no photo slot, so its graphics stay typographic."
                      : "Off, the graphics are typographic. On, the frame goes behind the post and the carousel cover with the creator credited. It is theirs: publish it only if the video is yours or they have agreed."}
                </p>
              </div>
            ) : null}
            <label className="culture-inline"><input type="checkbox" checked={form.generate} onChange={(e) => setForm({ ...form, generate: e.target.checked })} /> Package it straight away</label>
            <div className="core-actions">
              <button type="submit" className="core-button" disabled={!caps.write || !enabled || importing || Boolean(preview?.loading) || (video && form.generate && !formats.length)}>{importing ? "Importing…" : "Import"}</button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}

// The feed's tabs: what the advisor picked, held for a person, or filtered out
// (lib/advisor.js), then the safety-flagged, everything, and the archive.
// [key, label, what the server is asked for, count key]
const FEED_FILTERS = [
  ["picks", "Picks", { verdict: "pass" }, "picks"],
  ["held", "Held", { verdict: "hold" }, "held"],
  ["filtered", "Filtered out", { verdict: "reject" }, "filtered"],
  ["flagged", "Flagged", { status: "needs_review" }, "flagged"],
  ["unchecked", "Not checked", { verdict: "unchecked" }, "unchecked"],
  ["all", "All", {}, "all"],
  ["archived", "Archived", { status: "archived" }, "archived"]
];
const FEED_EMPTY = {
  picks: "No picks yet. Pull the lane from the Desk, or import a link.",
  held: "Nothing held. Podcasts and anything the model doubts wait here for you.",
  filtered: "Nothing filtered out.",
  flagged: "Nothing flagged by the safety check.",
  unchecked: "Every story has been checked.",
  all: "Nothing here yet. Pull the lane from the Desk, or import a link.",
  archived: "Nothing archived."
};
// Short names for why the advisor held or filtered a story out.
const GATE_REASON = {
  sponsored: "Sponsored",
  deal: "Deal or gift guide",
  roundup: "Roundup",
  listing: "Listing",
  housekeeping: "Publisher news",
  podcast: "Podcast",
  off_lane: "Off topic",
  weak_fit: "Weak fit",
  duplicate: "Duplicate",
  blocked: "Blocked term",
  model: "Model doubts it",
  short_post: "Too short",
  kept: "Kept by you"
};

function GateChip({ gate }) {
  if (!gate) return <span className="culture-dim">Not checked</span>;
  const notes = gate.reasons?.join(" ") || "";
  if (gate.verdict === "pass") {
    return gate.code === "kept"
      ? <span title={notes}><Tone tone="info">Kept by you</Tone></span>
      : <small className="culture-dim culture-gate-terms" title={notes}>{gate.terms?.length ? `Fits: ${gate.terms.slice(0, 3).join(", ")}` : "Fits"}</small>;
  }
  return <span title={notes}><Tone tone={gate.verdict === "hold" ? "warning" : "neutral"}>{GATE_REASON[gate.code] || human(gate.code)}</Tone></span>;
}

/**
 * Reload a list in place when the workspace counts a new arrival (a capture from the browser
 * extension, say). In place, not by remounting, so the filter, the open row and the selection
 * survive.
 */
function useReloadOnArrival(arrivals, load, setNotice) {
  const seen = useRef(arrivals);
  useEffect(() => {
    if (arrivals === seen.current) return;
    seen.current = arrivals;
    load({ keepSelection: true }).catch((error) => setNotice({ tone: "error", text: error.message }));
  }, [arrivals, load, setNotice]);
}

function Feed({ tenantId, settings, caps, enabled, setNotice, onChanged, arrivals }) {
  const [items, setItems] = useState(null);
  const [counts, setCounts] = useState(null);
  const [filter, setFilter] = useState("picks");
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState("");
  const [checking, setChecking] = useState(false);

  const load = useCallback(async () => {
    const [, , ask] = FEED_FILTERS.find(([key]) => key === filter) || FEED_FILTERS[0];
    const data = await api(`/api/items?${q({ tenantId, ...ask })}`);
    setItems(data.items);
    setCounts(data.counts || null);
  }, [tenantId, filter]);
  useEffect(() => {
    load().catch((error) => setNotice({ tone: "error", text: error.message }));
  }, [load, setNotice]);
  useReloadOnArrival(arrivals, load, setNotice);

  const shown = useMemo(() => {
    if (!items) return [];
    return filter === "archived" ? items : items.filter((i) => i.status !== "archived");
  }, [items, filter]);

  // The advisor reads the whole feed again: for stories pulled before it, or
  // after the desk's topics changed. Nothing is deleted or archived.
  async function checkFeed() {
    setChecking(true);
    try {
      const { checked: c } = await api(`/api/items/check?${q({ tenantId })}`, { method: "POST", body: JSON.stringify({ tenantId }) });
      setNotice({ tone: "success", text: `Checked ${c.checked} stories: ${c.pass} picks, ${c.hold} held, ${c.reject} filtered out${c.changed ? ` (${c.changed} changed)` : ""}.` });
      await Promise.all([load(), onChanged()]);
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setChecking(false);
    }
  }

  async function act(item, action) {
    setBusy(item.id);
    try {
      if (action === "package") {
        const pkg = await api(`/api/items/${encodeURIComponent(item.id)}`, { method: "POST", body: JSON.stringify({ tenantId }) });
        setNotice({ tone: "success", text: `Packaged as ${pkg.franchise}: ${pkg.assets.length} graphics in Review.` });
      } else if (action === "keep") {
        await api(`/api/items/${encodeURIComponent(item.id)}`, { method: "PATCH", body: JSON.stringify({ tenantId, keep: true }) });
        setNotice({ tone: "success", text: "Kept: it is in the picks now, and a re-check leaves it there." });
      } else {
        await api(`/api/items/${encodeURIComponent(item.id)}`, { method: "PATCH", body: JSON.stringify({ tenantId, status: action }) });
      }
      await Promise.all([load(), onChanged()]);
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setBusy("");
    }
  }

  if (!items) return <p className="culture-dim">Loading the feed…</p>;
  const tabs = FEED_FILTERS.filter(([key, , , count]) => key !== "unchecked" || filter === key || (counts?.[count] || 0) > 0);
  return (
    <div className="culture-stack">
      <div className="culture-feed-bar">
        <div className="culture-filters" role="tablist" aria-label="Filter the feed">
          {tabs.map(([key, label, , count]) => (
            <button key={key} type="button" role="tab" aria-selected={filter === key} className={`culture-filter${filter === key ? " is-active" : ""}`} onClick={() => { setFilter(key); setOpen(null); }}>
              {label}{counts ? <span className="culture-filter__n">{counts[count] ?? 0}</span> : null}
            </button>
          ))}
        </div>
        {caps.write ? (
          <button type="button" className="core-button is-ghost" disabled={checking} onClick={checkFeed} title="The advisor reads every story again against the desk's topics. Nothing is deleted.">
            <RefreshCw size={14} aria-hidden /> {checking ? "Checking…" : "Check the feed"}
          </button>
        ) : null}
      </div>
      {filter === "unchecked" && shown.length ? (
        <p className="culture-dim">These came in before the advisor read the feed. Check the feed to sort them into picks, held and filtered out.</p>
      ) : null}
      {!shown.length ? (
        <div className="core-empty">
          <span className="core-empty__icon" aria-hidden><Newspaper size={20} /></span>
          {filter === "picks" && counts?.unchecked ? (
            <><p>{counts.unchecked} {counts.unchecked === 1 ? "story came" : "stories came"} in before the advisor read the feed.</p><small>Check the feed to sort them into picks, held and filtered out. Nothing is deleted.</small></>
          ) : (
            <p>{FEED_EMPTY[filter] || "Nothing here yet."}</p>
          )}
        </div>
      ) : (
        <div className="core-table-wrap">
          <table className="core-table culture-feed">
            <thead>
              <tr><th className="core-table__num">Score</th><th>Story</th><th>Advisor</th><th>Call</th><th>Packages</th><th aria-label="Actions" /></tr>
            </thead>
            <tbody>
              {shown.map((item) => {
                const [label, tone] = RECOMMENDATION[item.analysis?.recommendation] || ["Unscored", "neutral"];
                const expanded = open === item.id;
                return (
                  <FeedRow
                    key={item.id}
                    item={item}
                    label={label}
                    tone={tone}
                    expanded={expanded}
                    settings={settings}
                    caps={caps}
                    enabled={enabled}
                    busy={busy === item.id}
                    onToggle={() => setOpen(expanded ? null : item.id)}
                    onAct={(action) => act(item, action)}
                  />
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function FeedRow({ item, label, tone, expanded, settings, caps, enabled, busy, onToggle, onAct }) {
  const dims = settings?.dimensions || [];
  return (
    <>
      <tr>
        <td className="core-table__num"><Score value={item.analysis?.finalScore} thresholds={settings.thresholds} flagged={item.analysis?.recommendation === "needs_human_review"} /></td>
        <td>
          <div className="core-table__primary">
            <button type="button" className="culture-link" onClick={onToggle} aria-expanded={expanded}>{item.title}</button>
            <small>{item.video?.platform ? "Video · " : ""}{item.source_name || "Manual"} · {when(item.published_at || item.discoveredAt)}{item.analysis?.model === "heuristic" ? " · heuristic" : ""}</small>
          </div>
        </td>
        <td><GateChip gate={item.gate} /></td>
        <td><Tone tone={tone}>{label}</Tone></td>
        <td>{item.assetCount ? <Tone tone="success">{item.assetCount} graphics</Tone> : <span className="culture-dim">None</span>}</td>
        <td>
          <div className="core-actions culture-row-actions">
            {caps.write && item.gate && item.gate.verdict !== "pass" ? (
              <button type="button" className="core-button is-ghost" disabled={busy} onClick={() => onAct("keep")} title="Overrule the advisor: put it in the picks">{busy ? "Working…" : "Keep"}</button>
            ) : caps.write && enabled && !item.assetCount && item.status !== "archived" ? (
              <button type="button" className="core-button" disabled={busy} onClick={() => onAct("package")}>{busy ? "Working…" : "Package"}</button>
            ) : null}
            {caps.write ? (
              <button type="button" className="core-button is-ghost" disabled={busy} onClick={() => onAct(item.status === "archived" ? "scored" : "archived")}>
                {item.status === "archived" ? "Restore" : "Archive"}
              </button>
            ) : null}
          </div>
        </td>
      </tr>
      {expanded ? (
        <tr className="culture-detail">
          <td colSpan={6}>
            <div className="culture-detail__grid">
              <div>
                {item.gate?.reasons?.length ? (<><p className="culture-label">Advisor</p><p>{item.gate.reasons.join(" ")}</p></>) : null}
                <p className="culture-label">Summary</p>
                <p>{item.analysis?.summary?.short_summary || item.raw_excerpt || "Not analysed yet."}</p>
                {item.analysis?.summary?.why_it_matters ? (<><p className="culture-label">Why it matters</p><p>{item.analysis.summary.why_it_matters}</p></>) : null}
                {item.analysis?.summary?.risk_notes ? (<><p className="culture-label">Risks</p><p>{item.analysis.summary.risk_notes}</p></>) : null}
                {item.analysis?.explanation ? (<><p className="culture-label">Score</p><p>{item.analysis?.explanation}</p></>) : null}
                {item.original_url ? <a className="culture-source" href={item.original_url} target="_blank" rel="noreferrer noopener">Open the original <ExternalLink size={12} aria-hidden /></a> : null}
              </div>
              <div>
                <p className="culture-label">Subscores</p>
                <ul className="culture-bars">
                  {dims.filter((d) => d.weight > 0).map((d) => {
                    const v = Number(item.analysis?.subscores?.[d.key] ?? 0);
                    return (
                      <li key={d.key}>
                        <span>{d.label}</span>
                        <span className="culture-bar"><span style={{ width: `${v * 10}%` }} /></span>
                        <span className="culture-bar__n">{v}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}

function Queue({ tenantId, status, settings, caps, setNotice, onChanged, onOpen, arrivals }) {
  const [assets, setAssets] = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [picker, setPicker] = useState(null);
  const [runs, setRuns] = useState({}); // asset id -> auto-photo run
  const [bulkRun, setBulkRun] = useState(null);
  // The sizes an export writes each drawn graphic in. Feed alone is the ZIP it always was.
  const [exportSizes, setExportSizes] = useState(["feed"]);
  // The size each card is showing, by graphic. Not stored: a view, kept while the tab is open.
  const [cardSizes, setCardSizes] = useState({});
  const sizes = settings.sizes || [];
  const review = status === "needs_review";
  const setRun = useCallback((id, patch) => setRuns((prev) => {
    const next = { ...prev };
    if (patch === null) delete next[id];
    else next[id] = { ...(prev[id] || {}), ...patch };
    return next;
  }), []);

  // After a decision the selection is cleared; a reload for new arrivals keeps what is still here.
  const load = useCallback(async ({ keepSelection = false } = {}) => {
    const data = await api(`/api/assets?${q({ tenantId, status })}`);
    setAssets(data.assets);
    setSelected((prev) => (keepSelection ? new Set(data.assets.map((a) => a.id).filter((id) => prev.has(id))) : new Set()));
  }, [tenantId, status]);
  useEffect(() => {
    load().catch((error) => setNotice({ tone: "error", text: error.message }));
  }, [load, setNotice]);
  useReloadOnArrival(arrivals, load, setNotice);

  const select = (id, on) => setSelected((prev) => {
    const next = new Set(prev);
    if (on) next.add(id);
    else next.delete(id);
    return next;
  });

  async function decide(asset, next) {
    setBusy(true);
    try {
      await api(`/api/assets/${encodeURIComponent(asset.id)}`, { method: "PATCH", body: JSON.stringify({ tenantId, status: next }) });
      await Promise.all([load(), onChanged()]);
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setBusy(false);
    }
  }

  async function bulk(action) {
    setBusy(true);
    try {
      const result = await api("/api/assets", { method: "POST", body: JSON.stringify({ tenantId, action, ids: [...selected] }) });
      setNotice({ tone: "success", text: `${result.updated} graphic${result.updated === 1 ? "" : "s"} ${action === "approve" ? "approved" : action === "reject" ? "rejected" : "moved back"}.` });
      await Promise.all([load(), onChanged()]);
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setBusy(false);
    }
  }

  async function photoChanged(updated, before) {
    setPicker(null);
    const reopened = before.status === "approved" && updated.status === "needs_review";
    setNotice({ tone: "success", text: `${updated.payload?.photo ? "Photo set" : "Photo removed"}.${reopened ? " The graphic went back to Review for a fresh approval." : ""}` });
    await Promise.all([load(), onChanged()]);
  }

  async function setLayout(asset, layout) {
    setBusy(true);
    try {
      const data = await api(`/api/assets/${encodeURIComponent(asset.id)}/layout?${q({ tenantId })}`, { method: "POST", body: JSON.stringify({ layout }) });
      const reopened = asset.status === "approved" && data.asset.status === "needs_review";
      const name = data.asset.layouts?.find((l) => l.current)?.name || layout;
      setNotice({ tone: "success", text: `Layout: ${name}.${reopened ? " The graphic went back to Review for a fresh approval." : ""}` });
      await Promise.all([load(), onChanged()]);
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setBusy(false);
    }
  }

  /** The cover frame of the story's own video, on this graphic (the server fetches it if it is not held). */
  async function videoCover(asset) {
    setBusy(true);
    try {
      const data = await api(`/api/assets/${encodeURIComponent(asset.id)}/photo`, { method: "POST", body: JSON.stringify({ tenantId, provider: "video" }) });
      await photoChanged(data.asset, asset);
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setBusy(false);
    }
  }

  async function removePhoto(asset) {
    setBusy(true);
    try {
      const data = await api(`/api/assets/${encodeURIComponent(asset.id)}/photo?${q({ tenantId })}`, { method: "DELETE" });
      await photoChanged(data.asset, asset);
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setBusy(false);
    }
  }

  /**
   * One auto-photo run: the server finds, ranks, fetches and sets the photo and
   * renders the graphic, streaming each stage; then (when download is on) the
   * file comes down with byte progress. With a download the server's part fills
   * the bar to 90% and the file the rest. Returns the server's "done" event.
   */
  async function runAutoPhoto(asset, { download }) {
    const scale = download ? 0.9 : 1;
    setRun(asset.id, { status: "running", stage: "read", label: "Starting…", pct: 1, download, error: "" });
    const response = await fetch(`/api/assets/${encodeURIComponent(asset.id)}/photo/auto`, {
      method: "POST",
      headers: { Accept: "application/x-ndjson, application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ tenantId })
    });
    if (!response.ok) throw await failure(response, "Auto photo failed");
    let done = null;
    await readEvents(response, (event) => {
      if (event.type === "progress") setRun(asset.id, { stage: event.stage, label: event.label, pct: event.pct * scale });
      else if (event.type === "done") done = event;
      else if (event.type === "error") throw Object.assign(new Error(event.error || "Auto photo failed."), { code: event.code });
    });
    if (!done) throw new Error("The auto photo run stopped before it finished. Try again.");
    if (download) {
      const label = done.slides > 1 ? `Downloading the carousel (${done.slides} slides)` : "Downloading the PNG";
      setRun(asset.id, { stage: "file", label, pct: 90 });
      const file = await fetchFile(done.download, (received, total) => setRun(asset.id, {
        label: `${label}${total ? ` · ${Math.round((received / total) * 100)}%` : ""}`,
        pct: total ? 90 + 10 * (received / total) : 95
      }));
      saveBlob(file.blob, file.name);
      done.fileName = file.name;
    }
    setRun(asset.id, { status: "done", stage: "done", pct: 100, label: "Done" });
    return done;
  }

  async function autoPhoto(asset) {
    try {
      const done = await runAutoPhoto(asset, { download: true });
      const who = done.pick?.creator ? ` by ${done.pick.creator}` : "";
      const picked = done.frames ? `Put photos on ${done.framesWithPhotos} of ${done.frames} frames (from ${done.considered} found)` : `Picked a photo${who} (best of ${done.considered})`;
      setNotice({
        tone: "success",
        text: `${picked} and downloaded ${done.fileName}.${done.reopened ? " The graphic went back to Review for a fresh approval." : ""}`
      });
      setRun(asset.id, null);
    } catch (error) {
      setRun(asset.id, { status: "error", error: error.message });
      setNotice({ tone: "error", text: error.message });
    } finally {
      // Always: the photo is already on the graphic if only the file download failed.
      await Promise.all([load(), onChanged()]).catch(() => {});
    }
  }

  // Review: auto photos for the selected graphics, one at a time (Openverse
  // rate-limits anonymous use). A graphic that already has a photo is skipped,
  // so a hand-picked photo is never replaced. No downloads: export does that.
  async function autoSelected() {
    const chosen = assets.filter((a) => selected.has(a.id));
    const todo = chosen.filter((a) => a.photoCapable && !a.payload?.photo && a.status !== "exported");
    const skipped = chosen.length - todo.length;
    if (!todo.length) {
      setNotice({ tone: "info", text: "Every selected graphic already has a photo or has no photo slot." });
      return;
    }
    setBusy(true);
    let ok = 0;
    let tried = 0;
    const failed = [];
    try {
      for (const [i, asset] of todo.entries()) {
        tried += 1;
        setBulkRun({ done: i, total: todo.length, title: asset.title });
        try {
          await runAutoPhoto(asset, { download: false });
          ok += 1;
          setRun(asset.id, null);
        } catch (error) {
          failed.push(error);
          setRun(asset.id, { status: "error", error: error.message });
          // Every provider is refusing (the server already fell back where it could): the rest would fail too.
          if (["media_rate_limited", "media_unauthorized", "media_unavailable"].includes(error.code)) break;
        }
      }
      const parts = [`Auto photos: ${ok} of ${todo.length} picked`];
      if (skipped) parts.push(`${skipped} skipped (already had a photo or no photo slot)`);
      if (failed.length) parts.push(`${failed.length} not picked: ${failed.at(-1).message}`);
      if (tried < todo.length) parts.push(`${todo.length - tried} not tried, because the photo provider stopped answering; run Auto photos again later`);
      setNotice({ tone: failed.length ? (ok ? "warning" : "error") : "success", text: `${parts.join("; ")}.` });
      await Promise.all([load(), onChanged()]);
      // Errors stay on their cards; the rest of the runs are cleared by load().
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setBulkRun(null);
      setBusy(false);
    }
  }

  async function saveCaptions(asset, captions) {
    try {
      await api(`/api/assets/${encodeURIComponent(asset.id)}`, { method: "PATCH", body: JSON.stringify({ tenantId, captions }) });
      setNotice({ tone: "success", text: "Captions saved." });
      await load();
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    }
  }

  async function exportZip() {
    setBusy(true);
    try {
      const response = await fetch("/api/export", {
        method: "POST",
        headers: { Accept: "application/zip, application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ tenantId, ...(selected.size ? { ids: [...selected] } : {}), ...(sizes.length ? { sizes: exportSizes } : {}) })
      });
      if (!response.ok) throw await failure(response, "Export failed");
      const name = filenameOf(response, "culture-export.zip");
      saveBlob(await response.blob(), name);
      const inSizes = exportSizes.length > 1 || exportSizes[0] !== "feed" ? ` in ${listOf(exportSizes.map((key) => sizeOf(sizes, key)?.name.toLowerCase() || key))} size${exportSizes.length > 1 ? "s" : ""}` : "";
      setNotice({ tone: "success", text: `Exported ${response.headers.get("x-export-count") || ""} graphics${inSizes} to ${name}. They are marked exported.` });
      await Promise.all([load(), onChanged()]);
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setBusy(false);
    }
  }

  if (!assets) return <p className="culture-dim">Loading…</p>;
  const all = assets.length > 0 && selected.size === assets.length;
  const canAuto = assets.some((a) => selected.has(a.id) && a.photoCapable && !a.payload?.photo);
  return (
    <div className="culture-stack">
      <div className="culture-toolbar">
        <label className="culture-inline">
          <input type="checkbox" checked={all} disabled={!assets.length} onChange={(e) => setSelected(e.target.checked ? new Set(assets.map((a) => a.id)) : new Set())} />
          {selected.size ? `${selected.size} selected` : `${assets.length} graphic${assets.length === 1 ? "" : "s"}`}
        </label>
        <div className="core-actions">
          {review ? (
            <>
              {caps.write ? (
                <button type="button" className="core-button is-ghost" disabled={busy || !canAuto} onClick={autoSelected} title="Pick the best licensed photo for each selected graphic that has none yet">
                  <Sparkles size={15} /> {bulkRun ? `Auto photos ${bulkRun.done + 1} of ${bulkRun.total}…` : "Auto photos"}
                </button>
              ) : null}
              {caps.write ? <button type="button" className="core-button is-ghost" disabled={busy || !selected.size} onClick={() => bulk("reject")}>Reject selected</button> : null}
              {caps.approve ? <button type="button" className="core-button is-primary" disabled={busy || !selected.size} onClick={() => bulk("approve")}>Approve selected</button> : null}
            </>
          ) : (
            <>
              {caps.write && sizes.length > 1 ? (
                <div className="culture-chips is-inline" role="group" aria-label="Sizes to export">
                  <span className="culture-dim">Sizes</span>
                  {sizes.map((s) => (
                    <label key={s.key} className={exportSizes.includes(s.key) ? "is-on" : ""} title={`${s.width} × ${s.height}${s.ratio ? ` (${s.ratio})` : ""}. ${s.use}`}>
                      <input type="checkbox" checked={exportSizes.includes(s.key)} onChange={(e) => setExportSizes(sizes.map((x) => x.key).filter((key) => (key === s.key ? e.target.checked : exportSizes.includes(key))))} />
                      {s.name}
                    </label>
                  ))}
                </div>
              ) : null}
              {caps.write ? <button type="button" className="core-button is-ghost" disabled={busy || !selected.size} onClick={() => bulk("reset")}>Back to review</button> : null}
              {caps.write ? (
                <button type="button" className="core-button is-primary" disabled={busy || !assets.length || !exportSizes.length} onClick={exportZip} title={exportSizes.length ? undefined : "Pick at least one size to export"}>
                  <Download size={15} /> {selected.size ? `Export ${selected.size}` : "Export all"} (ZIP)
                </button>
              ) : null}
            </>
          )}
        </div>
      </div>
      {!caps.approve && review ? <p className="culture-dim">Approving is an owner or admin decision. You can edit captions and reject.</p> : null}
      {!assets.length ? (
        <div className="core-empty">
          <span className="core-empty__icon" aria-hidden><Check size={20} /></span>
          <p>{review ? "Nothing waiting for review." : "Nothing approved yet."}</p>
          <small>{review ? "Pull the lane or import a link from the Desk." : "Approve graphics in Review and they land here, ready to export."}</small>
        </div>
      ) : (
        <div className="culture-grid">
          {assets.map((asset) => (
            <AssetCard
              key={asset.id}
              asset={asset}
              platforms={settings.captionPlatforms}
              sizes={sizes}
              size={cardSizes[asset.id]}
              onSize={(id, next) => setCardSizes((all) => ({ ...all, [id]: next }))}
              caps={caps}
              selected={selected.has(asset.id)}
              onSelect={select}
              onDecide={decide}
              onSaveCaptions={saveCaptions}
              onOpen={(a, slide, size) => onOpen({ asset: a, slide, size, sizes })}
              onPhoto={setPicker}
              onRemovePhoto={removePhoto}
              onAutoPhoto={autoPhoto}
              onVideoCover={videoCover}
              onLayout={setLayout}
              run={runs[asset.id]}
              busy={busy}
            />
          ))}
        </div>
      )}
      {picker ? <PhotoPicker tenantId={tenantId} asset={picker} onClose={() => setPicker(null)} onPicked={photoChanged} /> : null}
    </div>
  );
}

// Follow a person across the platforms that have public feeds, or a news search
// (lib/follow.js). Instagram, TikTok and X have none: they stay import-by-link.
const FOLLOW_PLATFORMS = [
  ["bluesky", "Bluesky", "name.bsky.social"],
  ["mastodon", "Mastodon", "@name@mastodon.social"],
  ["substack", "Substack or newsletter", "name.substack.com"],
  ["youtube", "YouTube", "@handle"],
  ["medium", "Medium", "@name"],
  ["instagram", "Instagram", "@name"]
];
const EMPTY_FOLLOW = { person: "", aliases: "", accounts: {}, mentions: true, search: "" };

function FollowCard({ tenantId, enabled, setNotice, onAdded }) {
  const [form, setForm] = useState(EMPTY_FOLLOW);
  const [busy, setBusy] = useState("");
  const [instagram, setInstagram] = useState(null);

  useEffect(() => {
    api(`/api/sources/follow?tenantId=${encodeURIComponent(tenantId)}`)
      .then((r) => setInstagram(r.instagram))
      .catch(() => setInstagram({ ready: false, reason: "Could not check whether Instagram is set up." }));
  }, [tenantId]);

  async function follow(event, mode) {
    event.preventDefault();
    setBusy(mode);
    try {
      const body = mode === "search" ? { tenantId, search: form.search } : { tenantId, person: form.person, aliases: form.aliases, accounts: form.accounts, mentions: form.mentions };
      const r = await api("/api/sources/follow", { method: "POST", body: JSON.stringify(body) });
      const failed = r.errors.map((e) => e.error).join(" ");
      setNotice({
        tone: r.errors.length ? (r.added.length ? "warning" : "error") : "success",
        text: `${r.added.length ? `Following: ${r.added.map((s) => s.name).join(", ")}.` : "Nothing added."}${failed ? ` Not added: ${failed}` : ""}`
      });
      if (r.added.length) {
        setForm(EMPTY_FOLLOW);
        await onAdded();
      }
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setBusy("");
    }
  }

  const setAccount = (key, value) => setForm({ ...form, accounts: { ...form.accounts, [key]: value } });
  return (
    <section className="core-card">
      <header className="core-card__header">
        <div>
          <h2>Follow a person</h2>
          <p>An artist, a founder, a creator: their public posts and the news that names them. Each account is read once before it is saved.</p>
        </div>
      </header>
      <form className="core-card__body core-form" onSubmit={(e) => follow(e, "person")}>
        <div className="core-form__row">
          <label>Name<input required value={form.person} placeholder="As stories write it" onChange={(e) => setForm({ ...form, person: e.target.value })} /></label>
          <label>Also known as<input value={form.aliases} placeholder="Optional: other names, comma-separated" onChange={(e) => setForm({ ...form, aliases: e.target.value })} /></label>
        </div>
        <div className="core-form__row culture-follow-grid">
          {FOLLOW_PLATFORMS.map(([key, label, example]) => {
            const off = key === "instagram" && !instagram?.ready;
            return (
              <label key={key}>
                {label}
                <input value={form.accounts[key] || ""} placeholder={off ? "Not set up" : example} disabled={off} title={off ? instagram?.reason : undefined} onChange={(e) => setAccount(key, e.target.value)} />
              </label>
            );
          })}
        </div>
        <label className="culture-inline"><input type="checkbox" checked={form.mentions} onChange={(e) => setForm({ ...form, mentions: e.target.checked })} /> News that names them (Google News)</label>
        <p className="culture-dim">
          {instagram?.ready
            ? "Instagram reads Business and Creator accounts through your Meta app; personal accounts can't be followed."
            : instagram ? `${instagram.reason}` : ""}{" "}
          TikTok and X have no public feed: import a post from them by link on the Desk. Follow public figures only.
        </p>
        <div className="core-actions">
          <button type="submit" className="core-button" disabled={!enabled || Boolean(busy)}>{busy === "person" ? "Checking…" : "Follow"}</button>
        </div>
      </form>
      <form className="core-card__body core-form culture-follow-search" onSubmit={(e) => follow(e, "search")}>
        <label>Or follow a news search<input required minLength={3} value={form.search} placeholder={'A phrase, e.g. "open call" Toronto'} onChange={(e) => setForm({ ...form, search: e.target.value })} /></label>
        <div className="core-actions">
          <button type="submit" className="core-button is-ghost" disabled={!enabled || Boolean(busy)}>{busy === "search" ? "Checking…" : "Follow search"}</button>
        </div>
      </form>
    </section>
  );
}

function Sources({ tenantId, settings, caps, enabled, setNotice, onChanged }) {
  const [sources, setSources] = useState(null);
  const [audit, setAudit] = useState({});
  const [form, setForm] = useState({ name: "", url: "", source_type: "rss", category_tags: [] });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [data, fit] = await Promise.all([api(`/api/sources?${q({ tenantId })}`), api(`/api/sources/audit?${q({ tenantId })}`).catch(() => ({ audit: [] }))]);
    setSources(data.sources);
    setAudit(Object.fromEntries((fit.audit || []).map((a) => [a.sourceId, a])));
  }, [tenantId]);
  useEffect(() => {
    load().catch((error) => setNotice({ tone: "error", text: error.message }));
  }, [load, setNotice]);

  async function run(fn, success) {
    setBusy(true);
    try {
      const result = await fn();
      if (success) setNotice({ tone: "success", text: typeof success === "function" ? success(result) : success });
      await Promise.all([load(), onChanged()]);
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setBusy(false);
    }
  }

  const starters = () => run(
    () => api("/api/sources", { method: "POST", body: JSON.stringify({ tenantId, starters: true }) }),
    (r) => `Loaded ${r.added} of ${r.total} starter sources (names you already had were skipped).`
  );
  const add = (event) => {
    event.preventDefault();
    run(async () => {
      await api("/api/sources", { method: "POST", body: JSON.stringify({ tenantId, ...form, url: form.url || null }) });
      setForm({ name: "", url: "", source_type: "rss", category_tags: [] });
    }, "Source added.");
  };
  const toggle = (source) => run(() => api(`/api/sources/${encodeURIComponent(source.id)}`, { method: "PATCH", body: JSON.stringify({ tenantId, is_active: !source.isActive }) }));
  const remove = (source) => {
    if (!window.confirm(`Remove ${source.name}? Stories already pulled from it stay in the feed.`)) return;
    run(() => api(`/api/sources/${encodeURIComponent(source.id)}?${q({ tenantId })}`, { method: "DELETE" }), "Source removed.");
  };

  if (!sources) return <p className="culture-dim">Loading sources…</p>;
  const empty = sources.length === 0;
  return (
    <div className="culture-stack">
      <div className="culture-toolbar">
        <p className="culture-muted">{sources.filter((s) => s.isActive).length} active of {sources.length}. RSS feeds are pulled; manual and social sources are imported by link from the Desk.</p>
        {caps.write ? (
          <button type="button" className={`core-button${empty ? " is-primary" : ""}`} disabled={busy || !enabled} onClick={starters}>
            Load {settings.starterSourceCount} starter sources
          </button>
        ) : null}
      </div>
      {empty ? null : (
        <div className="core-table-wrap">
          <table className="core-table culture-sources">
            <thead><tr><th>Source</th><th>Type</th><th>Fit</th><th>Last checked</th><th aria-label="Actions" /></tr></thead>
            <tbody>
              {sources.map((source) => (
                <tr key={source.id}>
                  <td>
                    <div className="core-table__primary">
                      <strong className="culture-strong">{source.name}</strong>
                      {source.tracks ? (
                        <small className="culture-follows">{source.tracks.kind === "search" ? `Follows the news search "${source.tracks.query}"` : source.tracks.kind === "mentions" ? `Follows news that names ${source.tracks.person}` : `Follows ${source.tracks.person}'s posts`}</small>
                      ) : null}
                      <small>{source.url || "No feed: import by link"}</small>
                      {source.notes ? <small>{source.notes}</small> : null}
                    </div>
                  </td>
                  <td><Tone tone={source.isActive ? "success" : "neutral"}>{source.isActive ? human(source.sourceType) : "off"}</Tone></td>
                  <td>
                    {/* The advisor's audit: how much of this feed fits the desk. A suggestion; pausing stays your call. */}
                    <div className="core-table__primary culture-fit">
                      {audit[source.id]?.checked ? (
                        <span>
                          <Tone tone={audit[source.id].tone === "error" ? "error" : audit[source.id].suggestPause ? "warning" : audit[source.id].tone === "success" ? "success" : "neutral"}>
                            {audit[source.id].passed} of {audit[source.id].checked} fit
                          </Tone>
                        </span>
                      ) : null}
                      <small className={audit[source.id]?.suggestPause ? "culture-warn" : ""}>{audit[source.id]?.note || (source.categoryTags || []).map(human).join(", ")}</small>
                    </div>
                  </td>
                  <td>
                    <div className="core-table__primary">
                      <span>{when(source.lastCheckedAt)}</span>
                      {source.lastError ? <small className="culture-error">{source.lastError}</small> : null}
                    </div>
                  </td>
                  <td>
                    {caps.write ? (
                      <div className="core-actions culture-row-actions">
                        <button type="button" className="core-button is-ghost" disabled={busy} onClick={() => toggle(source)}>{source.isActive ? "Pause" : "Resume"}</button>
                        <button type="button" className="core-button is-ghost" disabled={busy} onClick={() => remove(source)}>Remove</button>
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {caps.write ? <FollowCard tenantId={tenantId} enabled={enabled} setNotice={setNotice} onAdded={() => Promise.all([load(), onChanged()])} /> : null}
      {caps.write ? <SourcePacks tenantId={tenantId} enabled={enabled} setNotice={setNotice} onAdded={() => Promise.all([load(), onChanged()])} /> : null}
      {caps.write ? (
        <section className="core-card">
          <header className="core-card__header"><div><h2>Add a source</h2><p>An RSS or Atom feed URL, or a manual lane for links you import by hand.</p></div></header>
          <form className="core-card__body core-form" onSubmit={add}>
            <div className="core-form__row">
              <label>Name<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
              <label>Type
                <select value={form.source_type} onChange={(e) => setForm({ ...form, source_type: e.target.value })}>
                  <option value="rss">RSS / Atom feed</option>
                  <option value="manual">Manual (import by link)</option>
                  <option value="social_tracker">Social tracker (reference only)</option>
                </select>
              </label>
            </div>
            <label>Feed URL<input type="url" placeholder="https://" required={form.source_type === "rss"} value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} /></label>
            <fieldset className="culture-chips">
              <legend>Lane</legend>
              {settings.categories.map((c) => (
                <label key={c} className={form.category_tags.includes(c) ? "is-on" : ""}>
                  <input
                    type="checkbox"
                    checked={form.category_tags.includes(c)}
                    onChange={(e) => setForm({ ...form, category_tags: e.target.checked ? [...form.category_tags, c] : form.category_tags.filter((x) => x !== c) })}
                  />
                  {human(c)}
                </label>
              ))}
            </fieldset>
            <div className="core-actions">
              <button type="submit" className={`core-button${empty ? "" : " is-primary"}`} disabled={busy || !enabled}>Add source</button>
            </div>
          </form>
        </section>
      ) : null}
    </div>
  );
}

function Settings({ tenant, tenants, settings, caps, aiMode, setNotice, onToggled, onDesksChanged }) {
  const [busy, setBusy] = useState("");
  async function toggle(target, enabled) {
    setBusy(target.id);
    try {
      await api("/api", { method: "PATCH", body: JSON.stringify({ tenantId: target.id, enabled }) });
      setNotice({ tone: "success", text: `The Culture Engine is ${enabled ? "on" : "off"} for ${target.name}.` });
      await onToggled(target.id, enabled);
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setBusy("");
    }
  }
  const others = tenants.filter((t) => t.id !== tenant.id && !t.configured);
  return (
    <div className="culture-stack">
      <section className="core-card">
        <header className="core-card__header">
          <div>
            <h2>{tenant.name}</h2>
            <p>{settings.enabled ? "The engine is on." : "The engine is off. Its settings are kept; nothing is pulled or packaged."}</p>
          </div>
          {caps.approve ? (
            <button type="button" className={`core-button${settings.enabled ? " is-ghost" : " is-primary"}`} disabled={busy === tenant.id} onClick={() => toggle(tenant, !settings.enabled)}>
              {settings.enabled ? "Switch off" : "Switch on"}
            </button>
          ) : null}
        </header>
        <div className="core-card__body">
          <dl className="core-definition-grid">
            <div className="is-wide"><dt>Lane</dt><dd>{settings.lane.join(" · ")}</dd></div>
            <div className="is-wide"><dt>Audience</dt><dd>{settings.audience}</dd></div>
            <div className="is-wide"><dt>Voice</dt><dd>{settings.voice}</dd></div>
            <div><dt>Look</dt><dd>{human(settings.templatePack)} · {settings.brand.name}{settings.brand.handle ? ` · ${settings.brand.handle}` : ""} · {settings.brand.scheme} ground</dd></div>
            <div><dt>Type</dt><dd>{[...new Set([settings.brand.type.display, settings.brand.type.body, settings.brand.type.label].map((f) => f.split(",")[0].trim()))].join(" / ")}</dd></div>
            <div className="is-wide"><dt>Starter packs</dt><dd>{settings.sourcePacks.length ? settings.sourcePacks.map(human).join(", ") : "Its own list"} · {settings.starterSourceCount} sources</dd></div>
            <div><dt>Copy</dt><dd>{aiMode === "mock" ? "Heuristic (no AI configured): lifted from the source, never written" : `Claude (${aiMode})`}</dd></div>
            <div><dt>Thresholds</dt><dd>Package at {settings.thresholds.draft}+ (priority {settings.thresholds.generate}+) · watch at {settings.thresholds.watchlist}+</dd></div>
            <div><dt>Per run</dt><dd>{settings.maxItemsPerSource} per source · {settings.maxAnalysedPerRun} AI-scored · {settings.maxPackagesPerRun} packaged</dd></div>
            <div className="is-wide"><dt>Captions</dt><dd>{settings.captionPlatforms.map(human).join(", ")} · {settings.hashtags.base.join(" ")}</dd></div>
            {settings.sizes?.length ? <div className="is-wide"><dt>Sizes</dt><dd>{settings.sizes.map((s) => `${s.name} ${s.width} × ${s.height}`).join(" · ")}</dd></div> : null}
          </dl>
        </div>
      </section>

      <div className="culture-two">
        <section className="core-card">
          <header className="core-card__header"><div><h2>Scoring</h2><p>Weights out of 100. Brand and rights safety gate: a low score sends the story to a person.</p></div></header>
          <div className="core-card__body">
            <ul className="culture-bars">
              {settings.dimensions.filter((d) => d.weight > 0).map((d) => (
                <li key={d.key}>
                  <span>{d.label}</span>
                  <span className="culture-bar"><span style={{ width: `${d.weight * 4}%` }} /></span>
                  <span className="culture-bar__n">{d.weight}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
        <section className="core-card">
          <header className="core-card__header"><div><h2>Franchises</h2><p>The recurring series a package is routed into, and the engagement each is built for.</p></div></header>
          <div className="core-card__body">
            <ul className="culture-franchises">
              {settings.franchises.map((f) => (
                <li key={f.key}><strong>{f.name}</strong><Tone>{f.signal}</Tone><span className="culture-dim">{f.blurb}</span></li>
              ))}
            </ul>
          </div>
        </section>
      </div>

      {caps.approve ? <DesignSystems tenants={tenants} setNotice={setNotice} onDesksChanged={onDesksChanged} /> : null}

      {caps.approve ? <CaptureSettings setNotice={setNotice} /> : null}

      {caps.approve && others.length ? (
        <section className="core-card">
          <header className="core-card__header"><div><h2>Other tenants</h2><p>Switching one on gives it the default lane and scoring, drawn in its own brand.</p></div></header>
          <div className="core-card__body">
            <ul className="culture-others">
              {others.map((t) => (
                <li key={t.id}>
                  <span>{t.name}</span>
                  {t.stored ? (
                    <button type="button" className="core-button" disabled={busy === t.id} onClick={() => toggle(t, true)}>Switch on</button>
                  ) : (
                    <span className="culture-muted">Defined in code only. Save it in the Tenant Builder first.</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Workspace
// ---------------------------------------------------------------------------

/** What changes when something new reaches the desk: its stories, and the graphics in Review. */
function arrivalMark(desk) {
  const o = desk?.overview;
  return o ? `${o.items?.total ?? ""}:${o.assets?.needs_review ?? ""}` : "";
}

export default function CultureWorkspace({ tenants: initialTenants, caps, status }) {
  const [tenants, setTenants] = useState(initialTenants);
  const configured = tenants.filter((t) => t.configured);
  const [tenantId, setTenantId] = useState(() => configured.find((t) => t.enabled)?.id || configured[0]?.id || "");
  const [tab, setTab] = useState("desk");
  const [desk, setDesk] = useState(null);
  const [notice, setNotice] = useState(null);
  const [view, setView] = useState(null);
  const [revision, setRevision] = useState(0);

  const tenant = tenants.find((t) => t.id === tenantId);
  const loadDesk = useCallback(async () => {
    if (!tenantId || !status.database) return;
    try {
      setDesk(await api(`/api?${q({ tenantId })}`));
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    }
  }, [tenantId, status.database]);

  useEffect(() => {
    setDesk(null);
    loadDesk();
  }, [loadDesk]);

  // While a pull runs, refresh the desk until it finishes.
  const running = desk?.runs?.some((r) => r.status === "running");
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(() => {
      loadDesk();
      setRevision((n) => n + 1);
    }, 4000);
    return () => clearInterval(timer);
  }, [running, loadDesk]);

  // A capture from the browser extension lands while this window sits behind the browser. Coming
  // back to the window re-reads the desk, and when a story or a graphic has come in since, the
  // feed and Review reload in place.
  const [arrivals, setArrivals] = useState(0);
  const deskRef = useRef(desk);
  deskRef.current = desk;
  useEffect(() => {
    if (!tenantId || !status.database) return undefined;
    let live = true;
    let last = 0;
    const check = async () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 2000) return;
      last = Date.now();
      try {
        const next = await api(`/api?${q({ tenantId })}`);
        if (!live) return;
        const before = arrivalMark(deskRef.current);
        setDesk(next);
        if (before && before !== arrivalMark(next)) setArrivals((n) => n + 1);
      } catch {
        // Quietly: the next return to the window tries again.
      }
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      live = false;
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [tenantId, status.database]);

  // When a run this page watched finishes, replace "Pulling…" with what it did.
  const watchedRuns = useRef(new Set());
  useEffect(() => {
    for (const run of desk?.runs || []) {
      if (run.status === "running") {
        watchedRuns.current.add(run.id);
      } else if (watchedRuns.current.has(run.id)) {
        watchedRuns.current.delete(run.id);
        const errors = run.errors?.length ? ` ${run.errors.length} source${run.errors.length === 1 ? "" : "s"} failed.` : "";
        setNotice({
          tone: RUN_TONE[run.status] || "info",
          text: run.status === "failed"
            ? `The pull failed.${errors}`
            : `Pull finished: ${run.itemsCreated} new, ${run.packagesGenerated} packaged for review.${errors}`
        });
      }
    }
  }, [desk]);

  const onChanged = useCallback(async () => {
    await loadDesk();
  }, [loadDesk]);

  const onToggled = useCallback(async (id, enabled) => {
    setTenants((list) => list.map((t) => (t.id === id ? { ...t, configured: true, enabled } : t)));
    if (id !== tenantId) setTenantId(id);
    else await loadDesk();
  }, [tenantId, loadDesk]);

  // An import or a removal changes the desk list; select the new desk, or
  // move off a removed one.
  const onDesksChanged = useCallback((desks, selectId) => {
    setTenants(desks);
    if (selectId) setTenantId(selectId);
    else if (!desks.some((t) => t.id === tenantId)) setTenantId(desks.find((t) => t.enabled)?.id || desks[0]?.id || "");
  }, [tenantId]);

  if (!status.database) {
    return <p className="core-notice is-warning">The Culture Engine database did not open. Quit and reopen the app; the server log says why.</p>;
  }
  if (!configured.length) {
    return (
      <div className="core-empty">
        <span className="core-empty__icon" aria-hidden><Newspaper size={20} /></span>
        <p>No desk profiles found.</p>
        <small>Add a profile under <code>profiles/</code> and register it in <code>profiles/index.js</code>.</small>
      </div>
    );
  }

  const settings = desk?.settings;
  const enabled = Boolean(settings?.enabled);
  const reviewCount = desk?.overview?.assets?.needs_review;
  const approvedCount = desk?.overview?.assets?.approved;

  return (
    <div className="culture-stack">
      <div className="culture-toolbar">
        <label className="culture-tenant">
          Desk
          <select value={tenantId} onChange={(e) => { setTenantId(e.target.value); setNotice(null); }}>
            {configured.map((t) => <option key={t.id} value={t.id}>{t.name}{t.enabled ? "" : " (off)"}</option>)}
          </select>
        </label>
        {desk ? <span className="culture-dim">{status.aiMode === "mock" ? "Heuristic mode: no AI configured" : `AI: Claude (${status.aiMode})`}</span> : null}
      </div>

      {tenant?.error ? <p className="core-notice is-error">This tenant's culture settings are invalid: {tenant.error}</p> : null}
      {settings && !enabled ? (
        <p className="core-notice is-warning">
          The Culture Engine is off for {tenant?.name}. Its settings are kept, so it can be switched back on in Settings{caps.approve ? "" : " by an owner or admin"}.
        </p>
      ) : null}
      {notice ? (
        <p className={`core-notice is-${notice.tone}`} role="status">
          {notice.text}
          <button type="button" className="culture-dismiss" onClick={() => setNotice(null)} aria-label="Dismiss"><X size={14} /></button>
        </p>
      ) : null}

      <nav className="culture-tabs" role="tablist" aria-label="Culture">
        {TABS.map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className={`culture-tab${tab === key ? " is-active" : ""}`} onClick={() => setTab(key)}>
            {label}
            {key === "review" && reviewCount ? <span className="culture-count">{reviewCount}</span> : null}
            {key === "approved" && approvedCount ? <span className="culture-count">{approvedCount}</span> : null}
          </button>
        ))}
      </nav>

      {!settings ? (
        <p className="culture-dim">Loading…</p>
      ) : tab === "desk" ? (
        <Desk tenantId={tenantId} desk={desk} caps={caps} enabled={enabled} onChanged={onChanged} setNotice={setNotice} />
      ) : tab === "feed" ? (
        <Feed key={`${tenantId}:${revision}`} tenantId={tenantId} settings={settings} caps={caps} enabled={enabled} setNotice={setNotice} onChanged={onChanged} arrivals={arrivals} />
      ) : tab === "review" ? (
        <div className="culture-stack">
          <Articles key={`${tenantId}:articles:review:${revision}`} tenantId={tenantId} status="needs_review" caps={caps} setNotice={setNotice} onChanged={onChanged} arrivals={arrivals} />
          <Queue key={`${tenantId}:review:${revision}`} tenantId={tenantId} status="needs_review" settings={settings} caps={caps} setNotice={setNotice} onChanged={onChanged} onOpen={setView} arrivals={arrivals} />
        </div>
      ) : tab === "approved" ? (
        <div className="culture-stack">
          <Articles key={`${tenantId}:articles:approved`} tenantId={tenantId} status="approved" caps={caps} setNotice={setNotice} onChanged={onChanged} />
          <Posting key={`${tenantId}:posting:${revision}`} tenantId={tenantId} caps={caps} setNotice={setNotice} />
          <Queue key={`${tenantId}:approved`} tenantId={tenantId} status="approved" settings={settings} caps={caps} setNotice={setNotice} onChanged={onChanged} onOpen={setView} />
        </div>
      ) : tab === "podcast" ? (
        <Podcast key={tenantId} tenantId={tenantId} deskName={tenant?.name || settings.brand?.name || "this desk"} setNotice={setNotice} onChanged={onChanged} onReview={() => setTab("review")} onApproved={() => setTab("approved")} />
      ) : tab === "sources" ? (
        <Sources key={tenantId} tenantId={tenantId} settings={settings} caps={caps} enabled={enabled} setNotice={setNotice} onChanged={onChanged} />
      ) : tab === "chat" ? (
        <ChatPanel key={tenantId} tenantId={tenantId} deskName={tenant?.name || settings.brand?.name || "this"} onOpenReview={() => setTab("review")} onDeskChanged={onChanged} />
      ) : (
        <Settings tenant={tenant} tenants={tenants} settings={settings} caps={caps} aiMode={desk.aiMode} setNotice={setNotice} onToggled={onToggled} onDesksChanged={onDesksChanged} />
      )}

      <Lightbox view={view} onClose={() => setView(null)} />
    </div>
  );
}
