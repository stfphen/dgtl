// What feeds an open card and what it feeds, by name: the same links the flow
// view draws, to add and remove without finding a line on the canvas.

import { X } from "lucide-react";
import { SECTIONS } from "../lib/shared/layout.js";
import { TypeIcon } from "./bits.jsx";

export default function Links({ project, node, actions, onOpen }) {
  const byId = new Map(project.nodes.map((n) => [n.id, n]));
  const into = project.edges.filter((e) => e.to === node.id);
  const outof = project.edges.filter((e) => e.from === node.id);
  const side = (label, edges, other, add) => {
    const linked = new Set(edges.map(other));
    return (
      <div className="sl-links__side">
        <span className="sl-links__label">{label}</span>
        {edges.map((edge) => {
          const at = byId.get(other(edge));
          return at ? (
            <span key={edge.id} className="sl-links__one">
              <button type="button" onClick={() => onOpen(at.id)} title={`Open ${at.title}`}>
                <TypeIcon type={at.type} size={12} />
                <span>{at.title}</span>
              </button>
              <button type="button" className="sl-links__cut" onClick={() => actions.removeEdge(edge.id)} aria-label={`Remove the link with ${at.title}`} title="Remove this link">
                <X size={11} />
              </button>
            </span>
          ) : null;
        })}
        <select className="sl-select is-small" value="" onChange={(e) => e.target.value && add(e.target.value)} aria-label={`${label}: add a link`}>
          <option value="">Add…</option>
          {SECTIONS.map((section) => {
            const list = project.nodes.filter((n) => section.types.includes(n.type) && n.id !== node.id && !linked.has(n.id));
            return list.length ? (
              <optgroup key={section.id} label={section.label}>
                {list.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title}
                  </option>
                ))}
              </optgroup>
            ) : null;
          })}
        </select>
      </div>
    );
  };
  return (
    <div className="sl-links">
      {side("Comes from", into, (e) => e.from, (id) => actions.addEdge(id, node.id))}
      {side("Feeds", outof, (e) => e.to, (id) => actions.addEdge(node.id, id))}
    </div>
  );
}
