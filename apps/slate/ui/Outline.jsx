// The contents of the project, down the left: every area, group and card by
// name. Click one to go to it. Search looks through what the cards say, not
// only what they are called, and dims the rest of the board while it is on.

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, PanelLeftClose, Search, X } from "lucide-react";
import { shortTitle } from "../lib/shared/layout.js";
import { TypeIcon } from "./bits.jsx";

const textOf = (node) => {
  const d = node.data;
  return [node.title, node.group, d.role, d.description, d.look, d.wardrobe, d.voice, d.body, d.note, ...(d.scenes || []).flatMap((s) => [s.heading, s.body]), ...(d.shots || []).flatMap((s) => [s.title, s.action, s.camera])].filter(Boolean).join(" ").toLowerCase();
};

/** The ids of the cards that hold every word asked for, or null when nothing is asked. */
export function useSearch(project, query) {
  const texts = useMemo(() => new Map(project.nodes.map((n) => [n.id, textOf(n)])), [project.nodes]);
  return useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return null;
    return new Set([...texts].filter(([, text]) => words.every((w) => text.includes(w))).map(([id]) => id));
  }, [texts, query]);
}

export default function Outline({ layout, nodes, selectedId, query, onQuery, found, onGo, onGoArea, onClose }) {
  const [closed, setClosed] = useState(() => new Set(nodes.size > 40 ? layout.sections.flatMap((s) => s.groups.filter((g) => g.name).map((g) => g.key)) : []));
  const input = useRef(null);
  const toggle = (key) =>
    setClosed((old) => {
      const next = new Set(old);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  useEffect(() => {
    const onKey = (event) => {
      if (event.key.toLowerCase() !== "f" || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const row = (id, title, inset) => {
    const node = nodes.get(id);
    return (
      <button key={id} type="button" className={`sl-out__card${inset ? " is-inset" : ""}${id === selectedId ? " is-on" : ""}`} onClick={() => onGo(id)} title={node.title}>
        <TypeIcon type={node.type} size={13} />
        <span>{title}</span>
      </button>
    );
  };
  const listed = (card) => card.ids.filter((id) => !found || found.has(id));

  return (
    <nav className="sl-out" aria-label="Contents">
      <div className="sl-out__find">
        <Search size={14} aria-hidden />
        <input
          ref={input}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              onQuery("");
              e.target.blur();
            }
            if (e.key === "Enter" && found?.size) onGo([...found][0]);
          }}
          placeholder="Find in this project"
          aria-label="Find in this project"
        />
        {query ? (
          <button type="button" className="sl-icon is-quiet is-small" onClick={() => onQuery("")} aria-label="Clear search">
            <X size={13} />
          </button>
        ) : (
          <button type="button" className="sl-icon is-quiet is-small" onClick={onClose} aria-label="Hide contents" title="Hide contents">
            <PanelLeftClose size={14} />
          </button>
        )}
      </div>
      <div className="sl-out__list">
        {found ? <p className="sl-out__sum">{found.size ? `${found.size} card${found.size === 1 ? "" : "s"}` : "Nothing mentions that."}</p> : null}
        {layout.sections.map((section) => {
          const groups = section.groups.filter((g) => g.cards.some((c) => listed(c).length));
          if (!groups.length) return null;
          return (
            <section key={section.id}>
              <button type="button" className="sl-out__area" onClick={() => onGoArea(section.id)}>
                <span>{section.label}</span>
                <small>{section.count}</small>
              </button>
              {groups.map((group) => {
                const open = !group.name || found || !closed.has(group.key);
                return (
                  <div key={group.key}>
                    {group.name ? (
                      <div className="sl-out__group">
                        <button type="button" className={`sl-out__turn${open ? " is-open" : ""}`} onClick={() => toggle(group.key)} aria-expanded={Boolean(open)} aria-label={`${open ? "Fold" : "Unfold"} ${group.name}`}>
                          <ChevronRight size={13} />
                        </button>
                        <button type="button" className="sl-out__name" onClick={() => onGoArea(group.key)} title={group.name}>
                          <span>{group.name}</span>
                          <small>{group.count}</small>
                        </button>
                      </div>
                    ) : null}
                    {open ? group.cards.flatMap((card) => (found ? listed(card) : [card.id]).map((id) => row(id, id === card.id ? card.short : shortTitle(nodes.get(id).title, group.name), Boolean(group.name)))) : null}
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
    </nav>
  );
}
