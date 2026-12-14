// The canvas: every node of the project as a card, in four stage columns, with
// the links between them. Drag a card to move it, drag from its right edge to
// link it, double-click it (or press Open) to work on it.
//
// Solid links are the ones you draw ("feeds"). Dashed links are read off the
// work itself: a storyboard uses the characters, locations and style its shots
// name. They are drawn, not stored, so they can never be out of date.

import { useCallback, useEffect, useRef, useState } from "react";
import { Background, BackgroundVariant, ConnectionMode, Handle, MarkerType, Panel, Position, ReactFlow, ReactFlowProvider, ViewportPortal, useReactFlow } from "@xyflow/react";
import { LayoutDashboard, Maximize, Minus, Plus } from "lucide-react";
import { COLUMN_WIDTH, NODE_TYPES, STAGES, derivedEdges, summarize } from "../lib/shared/model.js";
import { boardStatus } from "../lib/shared/prompts.js";
import { assetUrl } from "./api.js";
import { TypeIcon } from "./bits.jsx";

const coverOf = (node) => {
  const d = node.data;
  return d.shots?.find((s) => s.frameAssetId)?.frameAssetId || d.assetIds?.[0] || d.refAssetIds?.[0] || null;
};

function Card({ data, selected }) {
  const { node, projectId, cover, stale, onOpen } = data;
  const type = NODE_TYPES[node.type];
  const summary = summarize(node);
  return (
    <div className={`sl-card is-${type.stage}${selected ? " is-selected" : ""}`}>
      {/* A handle on every side: a link leaves by the side that faces where it is going. */}
      <Handle id="l" type="source" position={Position.Left} />
      <Handle id="t" type="source" position={Position.Top} />
      <div className="sl-card__head">
        <TypeIcon type={node.type} />
        <span className="sl-card__type">{type.label}</span>
        <span className={`sl-status is-${node.status}`}>{node.status}</span>
      </div>
      <div className="sl-card__main">
        <div>
          <strong className="sl-card__title">{node.title}</strong>
          <p className={`sl-card__summary${summary ? "" : " is-empty"}`}>{summary || type.hint}</p>
        </div>
        {cover ? <img className="sl-card__cover" src={assetUrl(projectId, cover)} alt="" loading="lazy" draggable={false} /> : null}
      </div>
      <div className="sl-card__foot">
        {stale ? <span className="sl-state is-stale">{stale} to refresh</span> : <span />}
        <button type="button" className="sl-card__open nodrag" onClick={() => onOpen(node.id)}>
          Open
        </button>
      </div>
      <Handle id="r" type="source" position={Position.Right} />
      <Handle id="b" type="source" position={Position.Bottom} />
    </div>
  );
}

const nodeTypes = { slate: Card };
// Room for the stage headings and the Add button above the cards, and the zoom buttons below.
// (In this React Flow a bare number is pixels, so the units are spelled out.)
const FIT = { padding: { top: "150px", right: "48px", bottom: "76px", left: "48px" }, maxZoom: 1 };

function buildNodes(project, assets, projectId, selectedId, onOpen, previous = []) {
  const before = new Map(previous.map((n) => [n.id, n]));
  const library = new Map(assets.map((a) => [a.id, a]));
  return project.nodes.map((node) => {
    const old = before.get(node.id);
    return {
      ...(old || {}),
      id: node.id,
      type: "slate",
      // A card being dragged keeps the pointer's position; everything else follows the project.
      position: old?.dragging ? old.position : { x: node.x, y: node.y },
      selected: node.id === selectedId,
      data: { node, projectId, cover: coverOf(node), stale: node.type === "storyboard" ? boardStatus(project, node, library).stale : 0, onOpen }
    };
  });
}

const ARROW = { type: MarkerType.ArrowClosed, width: 15, height: 15, color: "var(--border-hover)" };

/** Which sides a link joins: down the column when both cards share one, across otherwise. */
function sides(from, to) {
  if (!from || !to) return {};
  const dx = to.x - from.x;
  if (Math.abs(dx) < COLUMN_WIDTH / 2) return to.y >= from.y ? { sourceHandle: "b", targetHandle: "t" } : { sourceHandle: "t", targetHandle: "b" };
  return dx > 0 ? { sourceHandle: "r", targetHandle: "l" } : { sourceHandle: "l", targetHandle: "r" };
}

function buildEdges(project, previous = []) {
  const selected = new Set(previous.filter((e) => e.selected).map((e) => e.id));
  const byId = new Map(project.nodes.map((n) => [n.id, n]));
  const ends = (e) => ({ source: e.from, target: e.to, ...sides(byId.get(e.from), byId.get(e.to)) });
  const stored = project.edges.map((e) => ({ id: e.id, ...ends(e), markerEnd: ARROW, selected: selected.has(e.id) }));
  const drawn = new Set(project.edges.map((e) => `${e.from}>${e.to}`));
  const derived = derivedEdges(project)
    .filter((e) => !drawn.has(`${e.from}>${e.to}`))
    .map((e) => ({ id: e.id, ...ends(e), className: "is-derived", selectable: false, focusable: false, deletable: false, data: { derived: true } }));
  return [...stored, ...derived];
}

function AddMenu({ onAdd }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => {
      if (!box.current?.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div className="sl-add" ref={box}>
      <button type="button" className="core-button is-primary" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="menu">
        <Plus size={16} /> Add node
      </button>
      {open ? (
        <div className="sl-add__menu" role="menu">
          {STAGES.map((stage) => (
            <div key={stage.id} className="sl-add__group">
              <span className="core-eyebrow">{stage.label}</span>
              {Object.entries(NODE_TYPES)
                .filter(([, type]) => type.stage === stage.id)
                .map(([id, type]) => (
                  <button
                    key={id}
                    type="button"
                    role="menuitem"
                    className="sl-add__item"
                    onClick={() => {
                      setOpen(false);
                      onAdd(id);
                    }}
                  >
                    <TypeIcon type={id} size={15} />
                    <span>
                      <strong>{type.label}</strong>
                      <small>{type.hint}</small>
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

function Flow({ project, assets, projectId, selectedId, onSelect, onOpen, actions }) {
  const flow = useReactFlow();
  const [nodes, setNodes] = useState(() => buildNodes(project, assets, projectId, selectedId, onOpen));
  const [edges, setEdges] = useState(() => buildEdges(project));

  useEffect(() => {
    setNodes((previous) => buildNodes(project, assets, projectId, selectedId, onOpen, previous));
  }, [project, assets, projectId, selectedId, onOpen]);
  useEffect(() => {
    setEdges((previous) => buildEdges(project, previous));
  }, [project]);

  const onNodeDragStop = useCallback(
    (_event, _node, dragged) => {
      for (const node of dragged || []) actions.patchNode(node.id, { x: node.position.x, y: node.position.y });
    },
    [actions]
  );

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      colorMode="dark"
      connectionMode={ConnectionMode.Loose}
      onNodesChange={(changes) => setNodes((list) => changes.applyTo(list))}
      onEdgesChange={(changes) => setEdges((list) => changes.applyTo(list))}
      onNodeClick={(_event, node) => onSelect(node.id)}
      onNodeDoubleClick={(_event, node) => onOpen(node.id)}
      onPaneClick={() => onSelect(null)}
      onNodeDragStop={onNodeDragStop}
      onConnect={(link) => {
        if (link.source && link.target) actions.addEdge(link.source, link.target);
      }}
      // Backspace removes a selected link, never a card: cards are deleted from their sheet, on purpose.
      onBeforeDelete={async ({ edges: doomed }) => ({ nodes: [], edges: doomed.filter((e) => !e.data?.derived) })}
      onEdgesDelete={(doomed) => doomed.forEach((edge) => actions.removeEdge(edge.id))}
      fitView
      fitViewOptions={FIT}
      minZoom={0.2}
      maxZoom={1.6}
      zoomOnDoubleClick={false}
      nodesConnectable
      proOptions={{ hideAttribution: false }}
    >
      <Background variant={BackgroundVariant.Dots} gap={24} size={1} />
      <ViewportPortal>
        {STAGES.map((stage, i) => (
          <div key={stage.id} className="sl-lane" style={{ transform: `translate(${i * COLUMN_WIDTH}px, -76px)` }}>
            <span className="core-eyebrow">{stage.label}</span>
            <span className="sl-lane__blurb">{stage.blurb}</span>
          </div>
        ))}
      </ViewportPortal>
      <Panel position="top-left">
        <AddMenu onAdd={(type) => actions.addNode(type)} />
      </Panel>
      <Panel position="bottom-left" className="sl-zoom">
        <button type="button" className="sl-icon" onClick={() => flow.zoomOut()} aria-label="Zoom out" title="Zoom out">
          <Minus size={15} />
        </button>
        <button type="button" className="sl-icon" onClick={() => flow.zoomIn()} aria-label="Zoom in" title="Zoom in">
          <Plus size={15} />
        </button>
        <button type="button" className="sl-icon" onClick={() => flow.fitView(FIT)} aria-label="Fit the canvas" title="Fit the canvas">
          <Maximize size={15} />
        </button>
        <button
          type="button"
          className="sl-icon"
          onClick={async () => {
            await actions.tidy();
            requestAnimationFrame(() => flow.fitView(FIT));
          }}
          aria-label="Tidy into columns"
          title="Tidy into stage columns"
        >
          <LayoutDashboard size={15} />
        </button>
      </Panel>
    </ReactFlow>
  );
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
