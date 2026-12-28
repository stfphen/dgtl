// The canvas, three ways of looking at one project:
//
//   Board      the default. Cards sort themselves into areas and groups
//              (lib/shared/layout.js). Drag to reorder or to move into a group.
//              Only the lines of the card you pick are drawn, plus the spine from
//              brief to script to storyboard.
//   Flow       the tree, left to right: what feeds what.
//   Freeform   every card where you left it, on stored x/y.
//
// The view, folded groups and which version a place shows belong to this window,
// not to the project, so nothing here changes what Claude or another tool reads.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Background, BackgroundVariant, ConnectionMode, Handle, MarkerType, NodeToolbar, Panel, Position, ReactFlow, ReactFlowProvider, ViewportPortal, useOnViewportChange, useReactFlow } from "@xyflow/react";
import { ChevronDown, ChevronRight, Crop, FolderInput, Frame, GitFork, LayoutDashboard, LayoutGrid, Maximize, Maximize2, Minus, PanelLeftOpen, Pencil, Plus } from "lucide-react";
import { SECTIONS, SMALL, STACK, allLinks, boardLayout, dropTarget, flowLayout, groupNames, sectionOf, trace } from "../lib/shared/layout.js";
import { NODE_TYPES, STATUSES } from "../lib/shared/model.js";
import { boardStatus } from "../lib/shared/prompts.js";
import { imageFiles } from "./api.js";
import { TypeIcon } from "./bits.jsx";
import { Face, Stack } from "./cards.jsx";
import CoverEditor from "./CoverEditor.jsx";
import Outline, { useSearch } from "./Outline.jsx";
import { coversOf } from "./pics.jsx";

const VIEWS = [
  { id: "board", label: "Board", Icon: LayoutGrid, hint: "Sorted by what each card is" },
  { id: "flow", label: "Flow", Icon: GitFork, hint: "What feeds what, left to right" },
  { id: "free", label: "Freeform", Icon: Frame, hint: "Place cards by hand" }
];
const PICTURED = ["character", "location", "style", "moodboard"];

/** A choice this window remembers. */
function useKept(key, fallback) {
  const [value, setValue] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  });
  const keep = useCallback(
    (next) =>
      setValue((old) => {
        const now = typeof next === "function" ? next(old) : next;
        try {
          localStorage.setItem(key, JSON.stringify(now));
        } catch {
          // private mode: it lasts until the window closes
        }
        return now;
      }),
    [key]
  );
  return [value, keep];
}

// ---------------------------------------------------------------------------
// What sits on the canvas
// ---------------------------------------------------------------------------

function CardTools({ data, selected }) {
  const { node, group, groups, view, act } = data;
  const [naming, setNaming] = useState(false);
  useEffect(() => {
    if (!selected) setNaming(false);
  }, [selected]);
  const move = (name) => {
    setNaming(false);
    if (name !== group) act.regroup(data.along, name);
  };
  return (
    <NodeToolbar isVisible={selected} position={Position.Top} align="start" offset={10} className="sl-bar">
      <button type="button" onClick={() => act.open(node.id)} title="Open (double-click)">
        <Maximize2 size={13} /> Open
      </button>
      <select className={`is-${node.status}`} value={node.status} onChange={(e) => act.status(node.id, e.target.value)} aria-label="Status">
        {STATUSES.map((status) => (
          <option key={status} value={status}>
            {status[0].toUpperCase() + status.slice(1)}
          </option>
        ))}
      </select>
      {view === "board" ? (
        <span className="sl-bar__menu">
          <button type="button" onClick={() => setNaming((v) => !v)} aria-expanded={naming}>
            <FolderInput size={13} /> {group || "Group"}
          </button>
          {naming ? (
            <span className="sl-pop">
              {groups.filter((name) => name !== group).map((name) => (
                <button key={name} type="button" onClick={() => move(name)}>
                  {name}
                </button>
              ))}
              {group ? (
                <button type="button" onClick={() => move("")}>
                  No group
                </button>
              ) : null}
              <input
                className="sl-input"
                placeholder="New group…"
                aria-label="New group"
                autoFocus
                maxLength={80}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Escape") setNaming(false);
                  if (e.key === "Enter" && e.target.value.trim()) move(e.target.value.trim());
                }}
              />
            </span>
          ) : null}
        </span>
      ) : null}
      {data.linked && view !== "flow" ? (
        <button type="button" onClick={() => act.follow(node.id)} title="See what feeds this and what it feeds">
          <GitFork size={13} /> Follow
        </button>
      ) : null}
      {["character", "location"].includes(node.type) && node.data.refAssetIds.length ? (
        <button type="button" onClick={() => act.frame(node.id)} title="Choose what this card shows">
          <Crop size={13} /> Picture
        </button>
      ) : null}
    </NodeToolbar>
  );
}

function Card({ data, selected }) {
  const { node, act } = data;
  const [over, setOver] = useState(false);
  const takes = PICTURED.includes(node.type);
  return (
    <div
      className={`sl-card is-${node.type}${selected ? " is-selected" : ""}${over ? " is-over" : ""}`}
      title={node.title}
      onDragOver={(e) => {
        if (!takes || ![...e.dataTransfer.types].includes("Files")) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        if (!takes) return;
        e.preventDefault();
        const files = imageFiles(e.dataTransfer.files);
        if (files.length) act.upload(files, { nodeId: node.id });
      }}
    >
      <CardTools data={data} selected={selected} />
      {/* A handle on every side: a link leaves by the side that faces where it is going. */}
      <Handle id="l" type="source" position={Position.Left} />
      <Handle id="t" type="source" position={Position.Top} />
      <Face node={node} title={data.title} pic={data.pic} projectId={data.projectId} small={data.small} stale={data.stale} cast={data.cast} versions={data.versions} onVersion={act.version} />
      <Handle id="r" type="source" position={Position.Right} />
      <Handle id="b" type="source" position={Position.Bottom} />
    </div>
  );
}

function GroupName({ group, act }) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    const done = (e) => {
      setEditing(false);
      const next = e.target.value.trim();
      if (next && next !== group.name) act.renameGroup(group, next);
    };
    return (
      <input
        className="sl-zone__edit nodrag"
        defaultValue={group.name}
        maxLength={80}
        autoFocus
        aria-label="Group name"
        onFocus={(e) => e.target.select()}
        onBlur={done}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.target.blur();
          if (e.key === "Escape") {
            e.target.value = group.name;
            e.target.blur();
          }
        }}
      />
    );
  }
  return (
    <>
      <button type="button" className="sl-zone__fold" onClick={() => act.fold(group.key)} aria-expanded={!group.collapsed} title={group.collapsed ? "Show these cards" : "Fold into one stack"}>
        {group.collapsed ? <ChevronRight size="1.1em" /> : <ChevronDown size="1.1em" />}
        <strong>{group.name}</strong>
        <small>{group.count}</small>
      </button>
      <button type="button" className="sl-zone__tool" onClick={() => setEditing(true)} aria-label={`Rename ${group.name}`} title="Rename this group">
        <Pencil size={13} />
      </button>
    </>
  );
}

/** An area or a group: the floor its cards stand on, with its name at the top. */
function Zone({ data }) {
  const { section, group, act, aimed } = data;
  return (
    <div className={`sl-zone${group ? " is-group" : ""}${aimed ? " is-aimed" : ""}`}>
      {group ? (
        <header className="sl-zone__head">
          <GroupName group={group} act={act} />
        </header>
      ) : (
        <header className="sl-zone__head">
          <div>
            <h2>
              {section.label} <small>{section.count}</small>
            </h2>
            <p>{section.blurb}</p>
          </div>
          <button type="button" className="sl-zone__tool" onClick={(e) => act.addTo({ id: section.id, by: e.currentTarget.getBoundingClientRect() })} aria-label={`Add to ${section.label}`} title={`Add to ${section.label}`}>
            <Plus size={16} />
          </button>
        </header>
      )}
    </div>
  );
}

function StackNode({ data }) {
  return (
    <>
      <Handle id="l" type="source" position={Position.Left} isConnectable={false} />
      <Handle id="t" type="source" position={Position.Top} isConnectable={false} />
      <Stack group={data.group} projectId={data.projectId} pics={data.pics} onOpen={() => data.act.fold(data.group.key)} />
      <Handle id="r" type="source" position={Position.Right} isConnectable={false} />
      <Handle id="b" type="source" position={Position.Bottom} isConnectable={false} />
    </>
  );
}

/** Several cards with the same links, in the flow: one box, one line in, one line out. */
function Bundle({ data }) {
  return (
    <div className="sl-bundle">
      <Handle id="l" type="source" position={Position.Left} isConnectable={false} />
      <span>
        <TypeIcon type={data.unit.type} size={14} /> {data.unit.label}
      </span>
      <Handle id="r" type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}

const nodeTypes = { card: Card, zone: Zone, stack: StackNode, bundle: Bundle };
const ARROW = { type: MarkerType.ArrowClosed, width: 15, height: 15, color: "var(--border-hover)" };
const ARROW_ON = { ...ARROW, color: "var(--text-primary)" };

/** Which sides a line joins: across when there is room between the two, else up or down. */
function sides(a, b) {
  if (a.x + a.w <= b.x) return ["r", "l"];
  if (b.x + b.w <= a.x) return ["l", "r"];
  return b.y >= a.y ? ["b", "t"] : ["t", "b"];
}

/** Under the + that opened it, kept on the screen. */
function beside(button, from) {
  const at = from.getBoundingClientRect();
  const left = Math.min(Math.max(button.right - 320, at.left), window.innerWidth - 340);
  const top = Math.min(button.bottom + 6, window.innerHeight - 270);
  return { left: left - at.left, top: top - at.top };
}

/** `only`: the area whose + was pressed, { id, by: where that button is }. */
function AddMenu({ only, onOnly, onAdd }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const shown = open || Boolean(only);
  const close = useCallback(() => {
    setOpen(false);
    onOnly(null);
  }, [onOnly]);
  useEffect(() => {
    if (!shown) return undefined;
    const away = (event) => {
      if (!box.current?.contains(event.target)) close();
    };
    const onKey = (event) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", onKey);
    };
  }, [shown, close]);
  return (
    <div className="sl-add" ref={box}>
      <button type="button" className="core-button is-primary" onClick={() => (shown ? close() : setOpen(true))} aria-expanded={shown} aria-haspopup="menu">
        <Plus size={16} /> Add card
      </button>
      {shown ? (
        <div className={`sl-add__menu${only ? " is-one" : ""}`} role="menu" style={only ? beside(only.by, box.current) : undefined}>
          {SECTIONS.filter((s) => !only || s.id === only.id).map((section) => (
            <div key={section.id} className="sl-add__group">
              <span className="core-eyebrow">{section.label}</span>
              {section.types.map((id) => (
                <button
                  key={id}
                  type="button"
                  role="menuitem"
                  className="sl-add__item"
                  onClick={() => {
                    close();
                    onAdd(id);
                  }}
                >
                  <TypeIcon type={id} size={15} />
                  <span>
                    <strong>{NODE_TYPES[id].label}</strong>
                    <small>{NODE_TYPES[id].hint}</small>
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------

function Flow({ project, assets, projectId, selectedId, openId, onSelect, onOpen, actions }) {
  const flow = useReactFlow();
  const stage = useRef(null);
  const [view, setView] = useKept("slate.view", "board");
  const [folded, setFolded] = useKept(`slate.folded.${projectId}`, []);
  const [showOutline, setShowOutline] = useKept("slate.contents", true);
  const [versionShown, setVersionShown] = useState({}); // place id -> the version its card shows
  const [query, setQuery] = useState("");
  const [focus, setFocus] = useState(undefined); // the flow of one card, null for all of it, undefined until it opens
  const [addTo, setAddTo] = useState(null);
  const [framing, setFraming] = useState(null);
  const [drop, setDrop] = useState(null);

  const byId = useMemo(() => new Map(project.nodes.map((n) => [n.id, n])), [project.nodes]);
  const collapsed = useMemo(() => new Set(folded), [folded]);
  // The shape the areas settled into stays, also the next time this project is opened.
  const [shape, setShape] = useKept(`slate.shape.${projectId}`, null);
  const board = useMemo(() => boardLayout(project, { collapsed, shape }), [project, collapsed, shape]);
  useEffect(() => {
    if (board.shape !== shape) setShape(board.shape);
  }, [board, shape, setShape]);
  const names = useMemo(() => groupNames(project), [project]);
  const links = useMemo(() => allLinks(project), [project]);
  const tree = useMemo(() => (view === "flow" ? flowLayout(project, focus) : null), [view, project, focus]);
  // A flow too tall to take in opens on one story: the picked card's, or the first storyboard's.
  useEffect(() => {
    if (view !== "flow") setFocus(undefined);
    else if (focus === undefined) {
      const all = flowLayout(project);
      const linked = all.units.flatMap((u) => u.ids);
      const tall = all.h > 2200 && all.h > all.w * 1.6;
      setFocus(!tall ? null : linked.includes(selectedId) ? selectedId : all.ends[0] || null);
    }
  }, [view, focus]); // eslint-disable-line react-hooks/exhaustive-deps
  const pics = useMemo(() => coversOf(project), [project]);
  const found = useSearch(project, query);
  const library = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);

  /** The card that stands for a node on the board: itself, its main version, or the stack its group is folded into. */
  const standIn = useMemo(() => {
    const at = new Map();
    for (const section of board.sections) for (const group of section.groups) for (const card of group.cards) for (const id of card.ids) at.set(id, group.collapsed ? `stack:${group.key}` : card.id);
    return at;
  }, [board]);

  // What the picked card is linked to. In the flow that is the whole path through it.
  const related = useMemo(() => {
    if (!selectedId || !byId.has(selectedId)) return null;
    if (view === "flow") return new Set([...trace(links, selectedId), ...trace(links, selectedId, true)]);
    const near = new Set([selectedId]);
    for (const l of links) {
      if (l.from === selectedId) near.add(l.to);
      if (l.to === selectedId) near.add(l.from);
    }
    return near.size > 1 ? near : null;
  }, [selectedId, byId, links, view]);

  const goRef = useRef(() => {});
  const act = useMemo(() => {
    const members = (group) => group.cards.flatMap((c) => c.ids);
    return {
      open: onOpen,
      upload: actions.upload,
      status: (id, status) => actions.patchNode(id, { status }),
      follow: (id) => {
        setFocus(id);
        setView("flow");
      },
      frame: setFraming,
      addTo: setAddTo,
      fold: (key) => setFolded((list) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key])),
      version: (event, id) => {
        event.stopPropagation();
        setVersionShown((old) => ({ ...old, [standIn.get(id)]: id }));
        onSelect(id);
      },
      renameGroup: (group, name) => actions.arrange([{ ids: members(group), group: name }]),
      regroup: (ids, name) => {
        const section = board.sections.find((s) => s.id === sectionOf(byId.get(ids[0]).type).id);
        const target = section.groups.find((g) => g.name === name);
        place(ids, name, [...(target ? members(target) : []), ...ids], section);
      }
    };

    /** Put cards in a group at a place, and keep both groups together even where nobody had named them. */
    function place(ids, name, order, section) {
      const sets = [];
      const source = section.groups.find((g) => g.cards.some((c) => c.ids.includes(ids[0])));
      if (source?.name && source.name !== name) {
        const left = members(source).filter((id) => !ids.includes(id));
        if (left.length) sets.push({ ids: left, group: source.name });
      }
      if (name) sets.push({ ids: order, group: name });
      else {
        if (source?.name) sets.push({ ids, group: "" });
        sets.push({ ids: order });
      }
      actions.arrange(sets);
    }
  }, [onOpen, onSelect, actions, board, byId, standIn, setFolded, setView]);

  // ---- nodes ---------------------------------------------------------------

  const build = useCallback(
    (previous = []) => {
      const before = new Map(previous.map((n) => [n.id, n]));
      const out = [];
      const dimmed = (ids) => (found ? !ids.some((id) => found.has(id)) : related ? !ids.some((id) => related.has(id)) : false);
      const card = (id, box, extra = {}) => {
        const ids = extra.ids || [id];
        const shown = ids.includes(selectedId) ? selectedId : ids.includes(versionShown[id]) ? versionShown[id] : id;
        const node = byId.get(shown);
        const old = before.get(id);
        const section = board.sections.find((s) => s.types?.includes(node.type) || s.id === sectionOf(node.type).id);
        out.push({
          ...(old || {}),
          id,
          type: "card",
          position: old?.dragging ? old.position : { x: box.x, y: box.y },
          width: box.w,
          height: box.h,
          zIndex: 1,
          deletable: false,
          selected: ids.includes(selectedId),
          draggable: view !== "flow",
          className: dimmed(ids) ? "is-dim" : "",
          data: {
            node,
            ids,
            along: extra.along || ids, // what moves with it to another group
            view,
            projectId,
            act,
            small: view !== "board",
            title: extra.title || node.title,
            pic: pics.get(shown),
            group: names.get(id),
            groups: section.groups.map((g) => g.name).filter(Boolean),
            versions: extra.ids?.length > 1 ? board.versions.get(id) : null,
            linked: ids.some((x) => links.some((l) => l.from === x || l.to === x)),
            stale: node.type === "storyboard" ? boardStatus(project, node, library).stale : 0,
            cast: node.type === "storyboard" ? [...new Set(node.data.shots.flatMap((s) => s.characterIds))].map((x) => ({ id: x, title: byId.get(x)?.title || "?", pic: pics.get(x) })) : []
          }
        });
      };
      const floor = (id, type, box, data) =>
        out.push({ ...(before.get(id) || {}), id, type, position: { x: box.x, y: box.y }, width: box.w, height: box.h, zIndex: data.group ? -1 : -2, draggable: false, selectable: false, focusable: false, className: "is-floor", data: { ...data, act } });

      if (view === "board") {
        for (const section of board.sections) {
          floor(`area:${section.id}`, "zone", section, { section, aimed: drop && !drop.same && !drop.group && drop.sectionId === section.id });
          for (const group of section.groups) {
            if (group.name) floor(`group:${group.key}`, "zone", group, { section, group, aimed: Boolean(drop && !drop.same && drop.key === group.key) });
            if (group.collapsed) {
              const id = `stack:${group.key}`;
              const ids = group.cards.flatMap((c) => c.ids);
              out.push({ ...(before.get(id) || {}), id, type: "stack", position: { x: group.x + 22, y: group.y + 50 }, width: STACK.w, height: STACK.h, zIndex: 1, draggable: false, selectable: false, className: dimmed(ids) ? "is-dim" : "", data: { group, projectId, pics, act } });
            } else for (const c of group.cards) card(c.id, c, { ids: c.ids, along: (c.unit || [c.id]).flatMap((id) => group.cards.find((x) => x.id === id).ids), title: c.ids.length > 1 || group.name ? c.short : undefined });
          }
        }
      } else if (view === "flow") {
        for (const unit of tree.units) {
          if (unit.ids.length > 1) out.push({ ...(before.get(unit.id) || {}), id: unit.id, type: "bundle", position: { x: unit.x, y: unit.y }, width: unit.w, height: unit.h, zIndex: 0, draggable: false, selectable: false, focusable: false, className: `is-floor${dimmed(unit.ids) ? " is-dim" : ""}`, data: { unit } });
          for (const c of unit.cards) card(c.id, c);
        }
      } else for (const node of project.nodes) card(node.id, { x: node.x, y: node.y, ...SMALL });
      return out;
    },
    [view, board, tree, project, projectId, byId, names, links, pics, library, found, related, selectedId, versionShown, drop, act]
  );

  // ---- lines ---------------------------------------------------------------

  const lines = useMemo(() => {
    const out = [];
    const add = (l, from, to, a, b, on) => {
      const [sourceHandle, targetHandle] = sides(a, b);
      out.push({
        id: l.id,
        source: from,
        target: to,
        sourceHandle,
        targetHandle,
        markerEnd: l.derived ? undefined : on ? ARROW_ON : ARROW,
        className: `${l.derived ? "is-derived" : ""}${on ? " is-on" : ""}${related && !on ? " is-dim" : ""}`,
        zIndex: on ? 2 : 0,
        ...(l.derived || l.fixed ? { selectable: false, focusable: false, deletable: false, data: { derived: true } } : {})
      });
    };
    if (view === "flow") {
      const unitAt = new Map(tree.units.map((u) => [u.id, u]));
      const end = (u) => (u.ids.length > 1 ? u.id : u.ids[0]);
      for (const l of tree.links) {
        const [a, b] = [unitAt.get(l.from), unitAt.get(l.to)];
        // One card to one card is the stored link itself, so it can be picked and removed.
        const own = a.ids.length + b.ids.length === 2 && links.find((x) => !x.derived && x.from === a.ids[0] && x.to === b.ids[0]);
        const on = Boolean(related && a.ids.some((id) => related.has(id)) && b.ids.some((id) => related.has(id)));
        add(own || { ...l, fixed: true }, end(a), end(b), a, b, on);
      }
      return out;
    }
    if (view === "free") {
      const at = new Map(project.nodes.map((n) => [n.id, { x: n.x, y: n.y, ...SMALL }]));
      for (const l of links) add(l, l.from, l.to, at.get(l.from), at.get(l.to), l.from === selectedId || l.to === selectedId);
      return out;
    }
    const at = new Map();
    for (const section of board.sections)
      for (const group of section.groups) {
        if (group.collapsed) at.set(`stack:${group.key}`, { x: group.x + 22, y: group.y + 50, ...STACK });
        else for (const c of group.cards) at.set(c.id, c);
      }
    const spine = (id) => ["idea", "story"].includes(sectionOf(byId.get(id).type).id);
    const drawn = new Set();
    for (const l of links) {
      const on = l.from === selectedId || l.to === selectedId;
      if (!on && !(spine(l.from) && spine(l.to))) continue;
      const [from, to] = [standIn.get(l.from), standIn.get(l.to)];
      const key = `${from}>${to}`;
      if (from === to || drawn.has(key)) continue;
      drawn.add(key);
      add(l, from, to, at.get(from), at.get(to), on);
    }
    return out;
  }, [view, tree, board, project, links, related, selectedId, standIn, byId]);

  const [nodes, setNodes] = useState(() => build());
  const [edges, setEdges] = useState(lines);
  useEffect(() => setNodes((previous) => build(previous)), [build]);
  useEffect(
    () =>
      setEdges((previous) => {
        const picked = new Set(previous.filter((e) => e.selected).map((e) => e.id));
        return lines.map((e) => (picked.has(e.id) ? { ...e, selected: true } : e));
      }),
    [lines]
  );

  // ---- looking around --------------------------------------------------------

  // Names of areas keep their size on screen as you zoom out; what is too small to read goes away.
  const onZoom = useCallback(({ zoom }) => {
    const el = stage.current;
    if (!el) return;
    el.style.setProperty("--hz", String(Math.min(2.7, Math.max(1, Math.round((0.95 / zoom) * 10) / 10))));
    el.classList.toggle("is-far", zoom < 0.5);
  }, []);
  useOnViewportChange({ onChange: onZoom });

  /** All of it if that can be read, else its start at a size that can. */
  const fit = useCallback(
    (duration = 0) => {
      const box = stage.current?.getBoundingClientRect();
      if (!box?.width) return;
      const all = view === "board" ? { x: 0, y: 0, w: board.w, h: board.h } : view === "flow" ? { x: 0, y: 0, w: tree.w, h: tree.h } : bounds(project.nodes);
      if (!all.w) return;
      const top = 74;
      const room = { w: box.width - 56, h: box.height - top - 28 };
      const whole = Math.min(room.w / all.w, room.h / all.h, 1);
      // A big project is read downwards: its full width, then scroll.
      const zoom = view === "free" ? Math.max(whole, 0.2) : Math.max(whole, Math.min(0.42, Math.max(0.3, room.w / all.w)));
      const x = all.w * zoom <= room.w ? 28 + (room.w - all.w * zoom) / 2 : 28;
      const y = all.h * zoom <= room.h ? top + (view === "flow" ? (room.h - all.h * zoom) / 2 : 0) : top;
      flow.setViewport({ x: x - all.x * zoom, y: y - all.y * zoom, zoom }, { duration });
      onZoom({ zoom });
    },
    [view, board, tree, project.nodes, flow, onZoom]
  );
  const fitRef = useRef(fit);
  fitRef.current = fit;
  useEffect(() => {
    // After the new view's cards are in place. Only on a change of view, never when a card is added.
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => fitRef.current(0)));
    // Cards glide when the board rearranges, but a new view is simply there.
    const el = stage.current;
    el?.classList.remove("is-live");
    const live = setTimeout(() => el?.classList.add("is-live"), 400);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(live);
    };
  }, [view, focus]);

  const lookAt = useCallback(
    (box, beside = 0, most = 1) => {
      const room = stage.current?.getBoundingClientRect();
      if (!room?.width || !box) return;
      const wide = Math.max(240, room.width - beside - 60);
      const zoom = Math.min(most, wide / box.w, (room.height - 150) / box.h);
      flow.setViewport({ x: 30 + (wide - box.w * zoom) / 2 - box.x * zoom, y: 90 + Math.max(0, (room.height - 150 - box.h * zoom) / 2) - box.y * zoom, zoom }, { duration: 380 });
    },
    [flow]
  );

  /** Bring a card into view wherever it is: unfold its group, show its version, leave a flow it is not part of. */
  goRef.current = (id, beside = 0) => {
    if (!byId.has(id)) return;
    if (view === "free") {
      const n = byId.get(id);
      lookAt({ x: n.x, y: n.y, ...SMALL }, beside, 0.85);
      return;
    }
    if (view === "flow") {
      const c = tree.units.flatMap((u) => u.cards).find((x) => x.id === id);
      if (c) return void lookAt(c, beside, 0.85);
      setView("board");
    }
    let layout = board;
    const group = board.sections.flatMap((s) => s.groups).find((g) => g.cards.some((c) => c.ids.includes(id)));
    if (group.collapsed) {
      act.fold(group.key);
      layout = boardLayout(project, { collapsed: new Set([...collapsed].filter((k) => k !== group.key)), shape });
    }
    const c = layout.sections.flatMap((s) => s.groups.flatMap((g) => g.cards)).find((x) => x.ids.includes(id));
    // Left by the change of view above, which fits the board first.
    setTimeout(() => lookAt(c, beside, 0.85), view === "flow" ? 80 : 0);
  };
  const go = useCallback(
    (id) => {
      clicked.current = id;
      onSelect(id);
      goRef.current(id);
    },
    [onSelect]
  );
  const goArea = (key) => {
    if (view !== "board") setView("board");
    const area = board.sections.find((s) => s.id === key) || board.sections.flatMap((s) => s.groups).find((g) => g.key === key);
    setTimeout(() => lookAt(area, 0, 0.9), view !== "board" ? 80 : 0);
  };

  // A card opened from the chat, the library or a link: go to it. One clicked here is already in view.
  const clicked = useRef(null);
  useEffect(() => {
    if (!selectedId) return;
    const here = clicked.current === selectedId;
    clicked.current = null;
    if (!here) goRef.current(selectedId, openId === selectedId ? 720 : 0);
  }, [selectedId, openId]);

  // Escape lets go of the picked card, unless something in front of the board wants it.
  useEffect(() => {
    if (!selectedId || openId) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape" && !event.defaultPrevented && !/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) && !document.querySelector("[role=dialog]")) onSelect(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId, openId, onSelect]);

  // Two fingers pan and a pinch zooms. The Mac window reports a pinch as WebKit's own gesture events.
  useEffect(() => {
    const el = stage.current;
    if (!el) return undefined;
    let from = null;
    const start = (e) => {
      e.preventDefault();
      from = flow.getViewport();
    };
    const change = (e) => {
      e.preventDefault();
      if (!from) return;
      const box = el.getBoundingClientRect();
      const zoom = Math.min(1.8, Math.max(0.12, from.zoom * e.scale));
      const [px, py] = [e.clientX - box.left, e.clientY - box.top];
      flow.setViewport({ x: px - ((px - from.x) * zoom) / from.zoom, y: py - ((py - from.y) * zoom) / from.zoom, zoom });
    };
    const end = () => {
      from = null;
    };
    el.addEventListener("gesturestart", start);
    el.addEventListener("gesturechange", change);
    el.addEventListener("gestureend", end);
    return () => {
      el.removeEventListener("gesturestart", start);
      el.removeEventListener("gesturechange", change);
      el.removeEventListener("gestureend", end);
    };
  }, [flow]);

  // ---- moving cards ------------------------------------------------------------

  const aim = (event, node) => {
    const sectionId = sectionOf(node.data.node.type).id;
    const at = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }, { snapToGrid: false });
    const target = dropTarget(board, sectionId, node.id, at.x, at.y);
    return target && { ...target, sectionId };
  };
  const onNodeDrag = (event, node) => {
    if (view !== "board" || node.type !== "card") return;
    const target = aim(event, node);
    setDrop((old) => (old?.key === target?.key && old?.ids.join() === target?.ids.join() ? old : target));
  };
  const onNodeDragStop = (event, node, dragged) => {
    if (view === "free") {
      for (const n of dragged || []) actions.patchNode(n.id, { x: n.position.x, y: n.position.y });
      return;
    }
    if (view !== "board" || node.type !== "card") return;
    const target = aim(event, node);
    setDrop(null);
    const section = board.sections.find((s) => s.id === sectionOf(node.data.node.type).id);
    const source = section.groups.find((g) => g.cards.some((c) => c.id === node.id));
    if (!target || target.same) {
      setNodes((list) => build(list.map((n) => (n.id === node.id ? { ...n, dragging: false } : n)))); // back where it was
      return;
    }
    const all = new Map(section.groups.flatMap((g) => g.cards).map((c) => [c.id, c.ids]));
    const ids = target.moved.flatMap((id) => all.get(id));
    const order = target.ids.flatMap((id) => all.get(id));
    const sets = [];
    if (source.name && source.name !== target.group) {
      const left = source.cards.flatMap((c) => c.ids).filter((id) => !ids.includes(id));
      if (left.length) sets.push({ ids: left, group: source.name });
    }
    if (target.group) sets.push({ ids: order, group: target.group });
    else {
      if (source.name) sets.push({ ids, group: "" });
      sets.push({ ids: order });
    }
    actions.arrange(sets).then((done) => {
      if (done === null) setNodes((list) => build(list));
    });
  };
  const mark = drop?.mark;

  const framed = framing && byId.get(framing);
  const ends = tree?.ends || [];
  return (
    <>
      {showOutline ? (
        <Outline layout={board} nodes={byId} selectedId={selectedId} query={query} onQuery={(text) => {
          setQuery(text);
          if (text) onSelect(null); // what was found stands out, not what was picked before
        }} found={found} onGo={go} onGoArea={goArea} onClose={() => setShowOutline(false)} />
      ) : null}
      <div className={`sl-pane is-${view}`} ref={stage}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          colorMode="dark"
          connectionMode={ConnectionMode.Loose}
          onInit={() => fitRef.current(0)}
          onNodesChange={(changes) => setNodes((list) => changes.applyTo(list))}
          onEdgesChange={(changes) => setEdges((list) => changes.applyTo(list))}
          onNodeClick={(_event, node) => {
            if (node.type !== "card") return;
            const id = node.data.node.id;
            if (id !== selectedId) clicked.current = id;
            onSelect(id);
          }}
          onNodeDoubleClick={(_event, node) => {
            if (node.type === "card") onOpen(node.data.node.id);
          }}
          onPaneClick={() => onSelect(null)}
          onNodeDrag={onNodeDrag}
          onNodeDragStop={onNodeDragStop}
          onConnect={(link) => {
            const real = (id) => nodes.find((n) => n.id === id)?.data?.node?.id;
            const [from, to] = [real(link.source), real(link.target)];
            if (from && to && from !== to) actions.addEdge(from, to);
          }}
          // Backspace removes a selected link, never a card: cards are deleted from their sheet, on purpose.
          // A picked card also offers up every link it has, so only links picked themselves count.
          onBeforeDelete={async ({ edges: doomed }) => ({ nodes: [], edges: doomed.filter((e) => e.selected && !e.data?.derived) })}
          onEdgesDelete={(doomed) => doomed.forEach((edge) => actions.removeEdge(edge.id))}
          minZoom={0.12}
          maxZoom={1.8}
          panOnScroll
          zoomOnDoubleClick={false}
          nodeDragThreshold={4}
          selectNodesOnDrag={false}
          elevateNodesOnSelect={false}
          nodesConnectable
          proOptions={{ hideAttribution: false }}
        >
          {view === "free" ? <Background variant={BackgroundVariant.Dots} gap={24} size={1} /> : null}
          {mark ? (
            <ViewportPortal>
              <div className="sl-insert" style={{ transform: `translate(${mark.x}px, ${mark.y}px)`, width: mark.w, height: mark.h }} />
            </ViewportPortal>
          ) : null}
          <Panel position="top-left" className="sl-tray">
            {showOutline ? null : (
              <button type="button" className="sl-icon" onClick={() => setShowOutline(true)} aria-label="Show contents" title="Show contents">
                <PanelLeftOpen size={15} />
              </button>
            )}
            <AddMenu only={addTo} onOnly={setAddTo} onAdd={(type) => actions.addNode(type)} />
            <div className="sl-seg" role="group" aria-label="View">
              {VIEWS.map(({ id, label, Icon, hint }) => (
                <button key={id} type="button" className={view === id ? "is-on" : ""} aria-pressed={view === id} title={hint} onClick={() => setView(id)}>
                  <Icon size={14} /> <span>{label}</span>
                </button>
              ))}
            </div>
            {view === "flow" && project.nodes.length ? (
              <select className="sl-select" value={focus || ""} onChange={(e) => setFocus(e.target.value || null)} aria-label="Follow">
                <option value="">Everything linked</option>
                {focus && !ends.includes(focus) && byId.has(focus) ? <option value={focus}>{byId.get(focus).title}</option> : null}
                {ends.length ? (
                  <optgroup label="What leads to">
                    {ends.map((id) => (
                      <option key={id} value={id}>
                        {NODE_TYPES[byId.get(id).type].label}: {byId.get(id).title}
                      </option>
                    ))}
                  </optgroup>
                ) : null}
              </select>
            ) : null}
          </Panel>
          {view === "flow" ? (
            <Panel position="bottom-center" className="sl-flow-note">
              {tree.units.length
                ? focus
                  ? null
                  : tree.loose
                    ? `${tree.loose} card${tree.loose === 1 ? " isn't" : "s aren't"} linked to anything yet. The Board shows ${tree.loose === 1 ? "it" : "them"}.`
                    : null
                : "Nothing is linked yet. On the Board, drag from the edge of one card to another to say “this feeds that”."}
            </Panel>
          ) : null}
          <Panel position="bottom-left" className="sl-zoom">
            <button type="button" className="sl-icon" onClick={() => flow.zoomOut()} aria-label="Zoom out" title="Zoom out">
              <Minus size={15} />
            </button>
            <button type="button" className="sl-icon" onClick={() => flow.zoomIn()} aria-label="Zoom in" title="Zoom in">
              <Plus size={15} />
            </button>
            <button type="button" className="sl-icon" onClick={() => fit(300)} aria-label="Fit to the window" title="Fit to the window">
              <Maximize size={15} />
            </button>
            {view === "free" ? (
              <button
                type="button"
                className="sl-icon"
                onClick={async () => {
                  if (!window.confirm("Put every card back in columns? This replaces where you placed them in Freeform.")) return;
                  await actions.tidy();
                  requestAnimationFrame(() => requestAnimationFrame(() => fitRef.current(300)));
                }}
                aria-label="Tidy into columns"
                title="Tidy into columns"
              >
                <LayoutDashboard size={15} />
              </button>
            ) : null}
          </Panel>
        </ReactFlow>
      </div>
      {framed ? (
        <CoverEditor
          key={framed.id}
          node={framed}
          assets={assets}
          projectId={projectId}
          aspect={framed.type === "character" ? 184 / 204 : 292 / 158}
          onClose={() => setFraming(null)}
          onSave={(cover) => {
            actions.patchNode(framed.id, { cover });
            setFraming(null);
          }}
        />
      ) : null}
    </>
  );
}

function bounds(nodes) {
  if (!nodes.length) return { x: 0, y: 0, w: 0, h: 0 };
  const x = Math.min(...nodes.map((n) => n.x));
  const y = Math.min(...nodes.map((n) => n.y));
  return { x, y, w: Math.max(...nodes.map((n) => n.x)) + SMALL.w - x, h: Math.max(...nodes.map((n) => n.y)) + SMALL.h - y };
}

export default function Canvas(props) {
  return (
    <div className="sl-canvas">
      <ReactFlowProvider>
        <Flow {...props} />
      </ReactFlowProvider>
    </div>
  );
}
