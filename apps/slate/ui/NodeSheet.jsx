// A node, open. The sheet slides over the canvas from the right; its head is the
// same for every type (name, status, export, delete) and its body is the editor
// that fits what the node holds.

import { useEffect } from "react";
import { FolderOutput, Trash2, X } from "lucide-react";
import { NODE_TYPES, STATUSES } from "../lib/shared/model.js";
import BibleEditor from "./BibleEditor.jsx";
import { TypeIcon } from "./bits.jsx";
import Links from "./Links.jsx";
import DocEditor from "./DocEditor.jsx";
import MoodboardEditor from "./MoodboardEditor.jsx";
import ScriptEditor from "./ScriptEditor.jsx";
import StoryboardEditor from "./StoryboardEditor.jsx";

function editorFor(node) {
  const type = NODE_TYPES[node.type];
  if (type.doc) return DocEditor;
  if (type.bible) return BibleEditor;
  if (node.type === "script") return ScriptEditor;
  if (node.type === "moodboard") return MoodboardEditor;
  return StoryboardEditor;
}

export default function NodeSheet({ project, assets, node, actions, onClose, onOpen }) {
  const type = NODE_TYPES[node.type];
  const Editor = editorFor(node);

  useEffect(() => {
    const onKey = (event) => {
      // Esc in a field leaves the field; Esc anywhere else closes the sheet.
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (event.target instanceof HTMLElement && event.target.matches("input, textarea, select")) event.target.blur();
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const remove = () => {
    if (window.confirm(`Delete "${node.title}"? Its links go with it, and shots that name it will stop.`)) actions.removeNode(node.id);
  };

  return (
    <aside className={`sl-sheet${node.type === "storyboard" ? " is-wide" : ""}`} aria-label={`${type.label}: ${node.title}`}>
      <header className="sl-sheet__head">
        <div className="sl-sheet__type">
          <TypeIcon type={node.type} size={15} />
          <span className="core-eyebrow">{type.label}</span>
          <span className="sl-sheet__hint">{type.hint}</span>
        </div>
        <div className="sl-sheet__row">
          <input
            key={`${node.id}:${node.title}`}
            className="sl-sheet__title"
            defaultValue={node.title}
            maxLength={160}
            aria-label="Name"
            onBlur={(e) => {
              const next = e.target.value.trim();
              if (next && next !== node.title) actions.patchNode(node.id, { title: next });
              else e.target.value = node.title;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.target.blur();
            }}
          />
          <select className={`sl-select sl-status-pick is-${node.status}`} value={node.status} onChange={(e) => actions.patchNode(node.id, { status: e.target.value })} aria-label="Status">
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {status[0].toUpperCase() + status.slice(1)}
              </option>
            ))}
          </select>
          <button type="button" className="sl-icon" onClick={() => actions.exportNode(node.id)} aria-label="Export this node" title="Export to the exports folder">
            <FolderOutput size={15} />
          </button>
          <button type="button" className="sl-icon" onClick={remove} aria-label="Delete this node" title="Delete">
            <Trash2 size={15} />
          </button>
          <button type="button" className="sl-icon" onClick={onClose} aria-label="Close" title="Close (Esc)">
            <X size={16} />
          </button>
        </div>
        <Links project={project} node={node} actions={actions} onOpen={onOpen} />
      </header>
      <div className="sl-sheet__body">
        <Editor project={project} assets={assets} node={node} actions={actions} onOpen={onOpen} />
      </div>
    </aside>
  );
}
