// Choose what a character's or place's card shows: which of its pictures, and
// which part. The picture itself, and every prompt pack, stay as they are.

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { assetUrl } from "./api.js";
import { Thumb } from "./bits.jsx";
import { cropOf } from "./pics.jsx";

export default function CoverEditor({ node, assets, projectId, aspect, onSave, onClose }) {
  const mine = node.data.refAssetIds.map((id) => assets.find((a) => a.id === id)).filter(Boolean);
  const [assetId, setAssetId] = useState(node.cover?.assetId || mine[0]?.id);
  const [size, setSize] = useState(null); // the picture's own pixels
  const [part, setPart] = useState(null); // { x, y, w } as fractions
  const frame = useRef(null);
  const grab = useRef(null);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const measure = (e) => {
    const W = e.target.naturalWidth;
    const H = e.target.naturalHeight;
    const box = cropOf(W, H, aspect, node.cover?.assetId === assetId ? node.cover : null, node.type === "character");
    setSize({ W, H });
    setPart({ x: box.x / W, y: box.y / H, w: box.w / W });
  };
  const tall = size && part ? (part.w * size.W) / aspect / size.H : 0;
  const widest = size ? Math.min(1, (size.H * aspect) / size.W) : 1;
  const place = (next) => {
    const h = (next.w * size.W) / aspect / size.H;
    setPart({ w: next.w, x: Math.min(Math.max(0, next.x), 1 - next.w), y: Math.min(Math.max(0, next.y), 1 - h) });
  };

  return (
    <div className="sl-modal" role="dialog" aria-modal="true" aria-label={`Picture for ${node.title}`} onClick={onClose}>
      <div className="sl-modal__box sl-cover" onClick={(e) => e.stopPropagation()}>
        <header className="sl-modal__head">
          <h3>What {node.title}'s card shows</h3>
          <button type="button" className="sl-icon is-quiet" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </header>
        <div className="sl-cover__body">
          <div className="sl-cover__stage">
            <div className="sl-cover__frame" ref={frame}>
              <img key={assetId} src={assetUrl(projectId, assetId)} alt="" draggable={false} onLoad={measure} />
              {part ? (
                <div
                  className="sl-cover__part"
                  style={{ left: `${part.x * 100}%`, top: `${part.y * 100}%`, width: `${part.w * 100}%`, height: `${tall * 100}%` }}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    grab.current = { x: e.clientX, y: e.clientY, part };
                  }}
                  onPointerMove={(e) => {
                    if (!grab.current) return;
                    const box = frame.current.getBoundingClientRect();
                    place({ ...grab.current.part, x: grab.current.part.x + (e.clientX - grab.current.x) / box.width, y: grab.current.part.y + (e.clientY - grab.current.y) / box.height });
                  }}
                  onPointerUp={() => {
                    grab.current = null;
                  }}
                />
              ) : null}
            </div>
          </div>
          <label className="sl-inline">
            Size
            <input type="range" min={Math.min(0.08, widest)} max={widest} step={0.005} value={part?.w ?? widest} disabled={!part} onChange={(e) => {
              const w = Number(e.target.value);
              const grow = w - part.w;
              place({ w, x: part.x - grow / 2, y: part.y - (grow * size.W) / aspect / size.H / 2 });
            }} />
          </label>
          {mine.length > 1 ? (
            <div className="sl-strip">
              {mine.map((asset) => (
                <button key={asset.id} type="button" className={`sl-strip__item${asset.id === assetId ? " is-on" : ""}`} title={asset.name} onClick={() => { if (asset.id !== assetId) { setPart(null); setAssetId(asset.id); } }}>
                  <Thumb projectId={projectId} asset={asset} />
                </button>
              ))}
            </div>
          ) : null}
          <div className="sl-tools">
            <button type="button" className="core-button is-primary" disabled={!part} onClick={() => onSave({ assetId, ...part })}>
              Use this part
            </button>
            {node.cover ? (
              <button type="button" className="core-button is-ghost" onClick={() => onSave(null)}>
                Back to automatic
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
