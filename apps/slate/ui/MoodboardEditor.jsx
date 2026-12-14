// A moodboard: reference images side by side, with a line on what they are for.
// Drop files on it, paste from the clipboard, or reuse what the library holds.

import { useEffect, useMemo, useState } from "react";
import { Library as LibraryIcon, X } from "lucide-react";
import { imageFiles } from "./api.js";
import { AssetPicker, DropZone, Field, GrowingText, Thumb, useDraft } from "./bits.jsx";

export default function MoodboardEditor({ project, assets, node, actions }) {
  const [draft, change] = useDraft(node, (patch) => actions.patchNode(node.id, { data: patch }));
  const [picking, setPicking] = useState(false);
  const byId = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);
  const images = node.data.assetIds.map((id) => byId.get(id)).filter(Boolean);
  const slot = useMemo(() => ({ nodeId: node.id }), [node.id]);

  // An image copied from a browser or a screenshot can be pasted straight in.
  useEffect(() => {
    const onPaste = (event) => {
      const files = imageFiles(event.clipboardData?.files);
      if (!files.length) return;
      event.preventDefault();
      actions.upload(files, slot);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [actions, slot]);

  return (
    <div className="sl-form">
      <Field label="What this board is for">
        <GrowingText value={draft.note} onChange={(note) => change({ note })} placeholder="The feeling, the palette, the references that matter…" />
      </Field>

      <div className="sl-section">
        <h3>
          Images <span className="sl-count">{images.length}</span>
        </h3>
        <button type="button" className="core-button is-ghost" onClick={() => setPicking(true)}>
          <LibraryIcon size={15} /> From the library
        </button>
      </div>

      <DropZone onFiles={(files) => actions.upload(files, slot)} label="Add images" className="sl-board-drop">
        <span>Drop images here, paste one, or choose files.</span>
      </DropZone>

      {images.length ? (
        <div className="sl-board">
          {images.map((asset) => (
            <figure key={asset.id} className="sl-board__item">
              <Thumb projectId={project.id} asset={asset} />
              <button type="button" className="sl-tile__remove" onClick={() => actions.detach(asset.id, slot)} aria-label={`Remove ${asset.name}`} title="Remove (it stays in the library)">
                <X size={14} />
              </button>
            </figure>
          ))}
        </div>
      ) : null}

      {picking ? (
        <AssetPicker
          projectId={project.id}
          assets={assets.filter((a) => !node.data.assetIds.includes(a.id))}
          onClose={() => setPicking(false)}
          onPick={(asset) => {
            setPicking(false);
            actions.attach(asset.id, slot);
          }}
        />
      ) : null}
    </div>
  );
}
