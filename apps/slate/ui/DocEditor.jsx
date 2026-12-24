// A brief, strategy, note or treatment: one Markdown document. Write it as text,
// read it laid out.

import { useState } from "react";
import { Eye, PenLine } from "lucide-react";
import { useDraft } from "./bits.jsx";
import Markdown from "./Markdown.jsx";
import { HAS_CHAT } from "./portable.js";

const words = (text) => (text.trim() ? text.trim().split(/\s+/).length : 0);

export default function DocEditor({ node, actions }) {
  const [draft, change] = useDraft(node, (patch) => actions.patchNode(node.id, { data: patch }));
  // Something already written opens laid out; an empty page opens ready to type.
  const [mode, setMode] = useState(node.data.body.trim() ? "read" : "write");
  const count = words(draft.body);

  return (
    <div className="sl-doc">
      <div className="sl-doc__bar">
        <div className="sl-seg" role="tablist" aria-label="View">
          <button type="button" role="tab" aria-selected={mode === "write"} className={mode === "write" ? "is-on" : ""} onClick={() => setMode("write")}>
            <PenLine size={14} /> Write
          </button>
          <button type="button" role="tab" aria-selected={mode === "read"} className={mode === "read" ? "is-on" : ""} onClick={() => setMode("read")}>
            <Eye size={14} /> Read
          </button>
        </div>
        <span className="sl-dim">
          {count} word{count === 1 ? "" : "s"} · saves as you type
        </span>
      </div>
      {mode === "write" ? (
        <textarea
          className="sl-doc__text"
          value={draft.body}
          onChange={(e) => change({ body: e.target.value })}
          placeholder={`Dump it all here. Markdown works: # headings, - lists, **bold**.${HAS_CHAT ? "\n\nOr tell Claude in the chat and it writes this for you." : ""}`}
          aria-label={`${node.title} text`}
          spellCheck
          autoFocus
        />
      ) : (
        <div className="sl-doc__read" onDoubleClick={() => setMode("write")} title="Double-click to edit">
          <Markdown source={draft.body} empty={`Nothing written yet. Switch to Write${HAS_CHAT ? ", or ask Claude in the chat" : ""}.`} />
        </div>
      )}
    </div>
  );
}
