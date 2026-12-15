// Small pieces the editors share: fields, drafts that save themselves, image
// tiles, a drop zone and the picker that reuses an image from the library.

import { useCallback, useEffect, useRef, useState } from "react";
import { Brush, Clapperboard, FileText, ImagePlus, LayoutGrid, Lightbulb, MapPin, ScrollText, StickyNote, Target, User, X } from "lucide-react";
import { assetUrl, imageFiles } from "./api.js";

export const TYPE_ICONS = {
  brief: Lightbulb,
  strategy: Target,
  note: StickyNote,
  treatment: FileText,
  script: ScrollText,
  character: User,
  location: MapPin,
  style: Brush,
  moodboard: LayoutGrid,
  storyboard: Clapperboard
};

export function TypeIcon({ type, size = 14 }) {
  const Icon = TYPE_ICONS[type] || FileText;
  return <Icon size={size} aria-hidden />;
}

export const STATE_LABEL = {
  fresh: "Current",
  stale: "Bible changed",
  borrowed: "Reused",
  imported: "Imported",
  none: "No image"
};

/**
 * A node's data as the editor is changing it. Edits save themselves after a
 * pause and when the editor closes; a change from outside (the chat, an undo)
 * replaces the draft unless you are mid-edit.
 */
export function useDraft(node, save) {
  const [draft, setDraft] = useState(node.data);
  const pending = useRef({});
  const dirty = useRef(false);
  const timer = useRef(null);
  const own = useRef(new Set()); // updatedAt stamps of this editor's own saves
  const saver = useRef(save);
  saver.current = save;

  /** Save what is waiting now. Resolves once the server has it, so a drop that follows is stamped against it. */
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    if (!dirty.current) return Promise.resolve();
    dirty.current = false;
    const patch = pending.current;
    pending.current = {};
    return Promise.resolve(saver.current(patch)).then((saved) => {
      if (saved?.updatedAt) own.current.add(saved.updatedAt);
    });
  }, []);

  useEffect(() => {
    // The echo of our own save: the draft already says it, and replacing it would trip up typing.
    if (own.current.delete(node.updatedAt)) return;
    // Someone else changed the node (the chat, an undo, a dropped image). Take it, keeping whatever is still unsaved here.
    setDraft(dirty.current ? { ...node.data, ...pending.current } : node.data);
  }, [node.id, node.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(
    () => () => {
      flush();
    },
    [node.id, flush]
  );

  const change = useCallback(
    (patch) => {
      setDraft((current) => ({ ...current, ...patch }));
      pending.current = { ...pending.current, ...patch };
      dirty.current = true;
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, 700);
    },
    [flush]
  );
  return [draft, change, flush];
}

/** An id the server will keep: new scenes and shots are named here so the page never waits to know them. */
export function makeId(prefix) {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return `${prefix}_${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** A textarea as tall as what is in it, up to its CSS max-height. */
export function useAutoGrow(value) {
  const ref = useRef(null);
  useEffect(() => {
    const area = ref.current;
    if (!area) return;
    area.style.height = "auto";
    area.style.height = `${area.scrollHeight + 2}px`;
  }, [value]);
  return ref;
}

export function GrowingText({ value, onChange, className = "sl-input", ...rest }) {
  const ref = useAutoGrow(value);
  return <textarea ref={ref} className={className} value={value} onChange={(e) => onChange(e.target.value)} rows={2} {...rest} />;
}

export function Field({ label, hint, children, wide, emphasis }) {
  return (
    <label className={`sl-field${wide ? " is-wide" : ""}${emphasis ? " is-key" : ""}`}>
      <span className="sl-field__label">{label}</span>
      {children}
      {hint ? <span className="sl-field__hint">{hint}</span> : null}
    </label>
  );
}

export function Thumb({ projectId, asset, className = "", alt }) {
  if (!asset) return null;
  return <img className={`sl-thumb ${className}`} src={assetUrl(projectId, asset.id)} alt={alt ?? asset.name} loading="lazy" draggable={false} />;
}

/** Drop images on it, or click it to choose files. `onFiles` gets image files only. */
export function DropZone({ onFiles, children, className = "", label = "Add images", multiple = true, disabled }) {
  const [over, setOver] = useState(false);
  const input = useRef(null);
  const take = (list) => {
    const files = imageFiles(list);
    if (files.length) onFiles(multiple ? files : files.slice(0, 1));
  };
  return (
    <div
      className={`sl-drop ${className}${over ? " is-over" : ""}`}
      onDragOver={(e) => {
        if (disabled) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!disabled) take(e.dataTransfer.files);
      }}
    >
      {children}
      <button type="button" className="sl-drop__pick" onClick={() => input.current?.click()} disabled={disabled}>
        <ImagePlus size={15} aria-hidden /> {label}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
        multiple={multiple}
        hidden
        onChange={(e) => {
          take(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}

/** Choose an image that is already in the library, instead of making or adding another. */
export function AssetPicker({ projectId, assets, title = "Use an image from the library", onPick, onClose }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return (
    <div className="sl-modal" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className="sl-modal__box" onClick={(e) => e.stopPropagation()}>
        <header className="sl-modal__head">
          <h3>{title}</h3>
          <button type="button" className="sl-icon is-quiet" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </header>
        {assets.length ? (
          <div className="sl-grid is-pick">
            {assets.map((asset) => (
              <button key={asset.id} type="button" className="sl-tile" onClick={() => onPick(asset)} title={asset.name}>
                <Thumb projectId={projectId} asset={asset} />
                <span className="sl-tile__name">{asset.name}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="core-empty">
            <strong>The library is empty</strong>
            <span>Drop images onto a moodboard, a bible entry or a shot and they are kept here.</span>
          </p>
        )}
      </div>
    </div>
  );
}

export function StateBadge({ state }) {
  if (!state || state === "none") return null;
  return <span className={`sl-state is-${state}`}>{STATE_LABEL[state]}</span>;
}
