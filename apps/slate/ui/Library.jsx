// The library: every image the project holds, each stored once however many
// places use it. It says where an image is used and, when it was made from a
// prompt pack, which one, so the next image can be found here before it is made.

import { useEffect, useMemo, useState } from "react";
import { Copy, FolderSearch, HardDrive, Trash2, X } from "lucide-react";
import { NODE_TYPES, assetUses } from "../lib/shared/model.js";
import { api, copyText } from "./api.js";
import { DropZone, Thumb, TypeIcon } from "./bits.jsx";
import ClipVaultPicker from "./ClipVaultPicker.jsx";

const size = (bytes) => (bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const AS = { reference: "reference", board: "on the board", frame: "frame" };

export default function Library({ project, assets, actions, onClose, onOpen }) {
  const [filter, setFilter] = useState("all");
  const [openId, setOpenId] = useState(null);
  // ClipVault is another app of the owner's. The button shows only on a Mac that has it.
  const [vault, setVault] = useState(null);
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    let live = true;
    api.clipvault().then((status) => live && setVault(status)).catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  const nodes = useMemo(() => new Map(project.nodes.map((n) => [n.id, n])), [project.nodes]);
  const uses = useMemo(() => new Map(assets.map((a) => [a.id, assetUses(project, a.id)])), [project, assets]);
  const bible = project.nodes.filter((n) => NODE_TYPES[n.type].bible);

  // "Shows Mara": made from a pack that names her, or attached to her as a reference.
  const shows = (asset, nodeId) => asset.recipe?.subjects?.includes(nodeId) || uses.get(asset.id).some((use) => use.nodeId === nodeId);
  const shown = assets.filter((asset) => (filter === "all" ? true : filter === "unused" ? uses.get(asset.id).length === 0 : shows(asset, filter)));
  const sorted = [...shown].sort((a, b) => String(b.addedAt).localeCompare(String(a.addedAt)));
  const open = assets.find((a) => a.id === openId) || null;
  const openUses = open ? uses.get(open.id) : [];

  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== "Escape" || event.defaultPrevented || picking) return;
      if (event.target instanceof HTMLElement && event.target.matches("input, textarea, select")) event.target.blur();
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, picking]);

  const remove = (asset) => {
    const count = uses.get(asset.id).length;
    const where = count ? ` It is used in ${count} place${count === 1 ? "" : "s"}, which will lose it.` : "";
    if (!window.confirm(`Remove "${asset.name}" from the library?${where} The file moves to Slate's trash folder.`)) return;
    setOpenId(null);
    actions.removeAsset(asset.id);
  };

  return (
    <aside className="sl-sheet is-wide sl-library" aria-label="Library">
      <header className="sl-sheet__head">
        <div className="sl-sheet__type">
          <span className="core-eyebrow">Library</span>
          <span className="sl-sheet__hint">Every image in the project, stored once. Reuse before you remake.</span>
        </div>
        <div className="sl-sheet__row">
          <h2 className="sl-sheet__title is-static">
            {assets.length} image{assets.length === 1 ? "" : "s"}
          </h2>
          <select className="sl-select" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Show">
            <option value="all">All images</option>
            <option value="unused">Not used anywhere</option>
            {bible.length ? (
              <optgroup label="Shows">
                {bible.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
          <button type="button" className="sl-icon" onClick={onClose} aria-label="Close" title="Close (Esc)">
            <X size={16} />
          </button>
        </div>
      </header>

      <div className="sl-sheet__body sl-library__body">
        <div className="sl-library__main">
          <DropZone onFiles={(files) => actions.upload(files)} label="Add images" className="sl-board-drop">
            <span>Drop images here to keep them in the library. Dropping the same file twice stores it once.</span>
          </DropZone>
          {vault?.installed ? (
            <div className="sl-tools">
              <button type="button" className="core-button" onClick={() => setPicking(true)}>
                <HardDrive size={15} /> From ClipVault
              </button>
              <span className="sl-dim">Copy a photo in from your footage library. The original is never changed.</span>
            </div>
          ) : null}
          {sorted.length ? (
            <div className="sl-grid">
              {sorted.map((asset) => {
                const count = uses.get(asset.id).length;
                return (
                  <button key={asset.id} type="button" className={`sl-tile${asset.id === openId ? " is-selected" : ""}`} onClick={() => setOpenId(asset.id)} title={asset.name}>
                    <Thumb projectId={project.id} asset={asset} />
                    <span className="sl-tile__name">{asset.name}</span>
                    <span className="sl-tile__meta">
                      {count ? `Used ${count}×` : "Unused"}
                      {asset.recipe ? " · from a pack" : ""}
                      {asset.tags?.includes("clipvault") ? " · from ClipVault" : ""}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="sl-empty">{assets.length ? "Nothing matches that filter." : "The library is empty. Images you drop onto a moodboard, a bible entry or a shot are kept here."}</p>
          )}
        </div>

        {open ? (
          <div className="sl-library__detail">
            <Thumb projectId={project.id} asset={open} className="sl-library__preview" />
            <input
              key={`${open.id}:${open.name}`}
              className="sl-input"
              defaultValue={open.name}
              maxLength={160}
              aria-label="Image name"
              onBlur={(e) => {
                const next = e.target.value.trim();
                if (next && next !== open.name) actions.patchAsset(open.id, { name: next });
                else e.target.value = open.name;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.target.blur();
              }}
            />
            <span className="sl-dim">
              {open.ext.toUpperCase()} · {size(open.bytes)} · added {new Date(open.addedAt).toLocaleDateString([], { month: "short", day: "numeric" })}
            </span>

            <span className="sl-field__label">Used in</span>
            {openUses.length ? (
              <ul className="sl-uses">
                {openUses.map((use, i) => {
                  const node = nodes.get(use.nodeId);
                  if (!node) return null;
                  const shot = use.shotId ? node.data.shots.findIndex((s) => s.id === use.shotId) + 1 : 0;
                  return (
                    <li key={i}>
                      <button type="button" className="sl-link" onClick={() => onOpen(node.id)}>
                        <TypeIcon type={node.type} size={13} /> {node.title}
                      </button>
                      <span className="sl-dim">{shot ? `shot ${shot}` : AS[use.as]}</span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="sl-dim">Nowhere yet.</p>
            )}

            {open.recipe ? (
              <>
                <span className="sl-field__label">Made from this pack</span>
                <pre className="sl-library__recipe">{open.recipe.prompt}</pre>
                <button type="button" className="core-button is-ghost" onClick={() => copyText(open.recipe.prompt)}>
                  <Copy size={15} /> Copy that prompt
                </button>
              </>
            ) : null}

            <div className="sl-tools">
              <button type="button" className="core-button" onClick={() => actions.revealAsset(open.id)}>
                <FolderSearch size={15} /> Show in Finder
              </button>
              <button type="button" className="core-button is-danger" onClick={() => remove(open)}>
                <Trash2 size={15} /> Remove
              </button>
            </div>
          </div>
        ) : null}
      </div>
      {picking ? <ClipVaultPicker actions={actions} onClose={() => setPicking(false)} /> : null}
    </aside>
  );
}
