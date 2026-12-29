// One project's workspace: the canvas, the sheet of whichever node is open, the
// library, and the chat beside them. The project lives here; every change goes
// to the server and what the server sends back is what the page shows.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, FolderOutput, Images, MessageSquare } from "lucide-react";
import { api } from "./api.js";
import Canvas from "./Canvas.jsx";
import ChatDock from "./ChatDock.jsx";
import Library from "./Library.jsx";
import NodeSheet from "./NodeSheet.jsx";
import { HAS_CHAT } from "./portable.js";

const withNode = (data, node, rev) =>
  data && {
    ...data,
    project: {
      ...data.project,
      rev: rev ?? data.project.rev,
      nodes: data.project.nodes.some((n) => n.id === node.id) ? data.project.nodes.map((n) => (n.id === node.id ? node : n)) : [...data.project.nodes, node]
    }
  };
const withAsset = (data, asset) => data && { ...data, assets: data.assets.some((a) => a.id === asset.id) ? data.assets.map((a) => (a.id === asset.id ? asset : a)) : [...data.assets, asset] };
const withEdges = (data, rev, change) => data && { ...data, project: { ...data.project, rev, edges: change(data.project.edges) } };

export default function Workspace({ projectId, boot, onExit }) {
  const [data, setData] = useState(null); // { project, assets, undoId }
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [showLibrary, setShowLibrary] = useState(false);
  const [chatOpen, setChatOpen] = useState(HAS_CHAT);
  const reloadTimer = useRef(null);

  const reload = useCallback(async () => {
    try {
      setData(await api.project(projectId));
    } catch (e) {
      setError(e.message);
    }
  }, [projectId]);
  useEffect(() => {
    reload();
    return () => clearTimeout(reloadTimer.current);
  }, [reload]);

  // The chat changes the project several times a second while it builds: one reload covers a burst.
  const reloadSoon = useCallback(() => {
    clearTimeout(reloadTimer.current);
    reloadTimer.current = setTimeout(reload, 200);
  }, [reload]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(""), 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  const actions = useMemo(() => {
    const run = async (work) => {
      try {
        setError("");
        return await work();
      } catch (e) {
        setError(e.message);
        return null;
      }
    };
    return {
      reload,
      addNode: (type, extra = {}) =>
        run(async () => {
          const { node, rev } = await api.addNode(projectId, { type, ...extra });
          setData((d) => withNode(d, node, rev));
          setSelectedId(node.id);
          setOpenId(node.id);
          return node;
        }),
      patchNode: (nodeId, patch) =>
        run(async () => {
          const { node, rev } = await api.patchNode(projectId, nodeId, patch);
          setData((d) => withNode(d, node, rev));
          return node;
        }),
      removeNode: (nodeId) =>
        run(async () => {
          setData(await api.deleteNode(projectId, nodeId));
          setOpenId((id) => (id === nodeId ? null : id));
          setSelectedId((id) => (id === nodeId ? null : id));
        }),
      addEdge: (from, to) =>
        run(async () => {
          const { edge, rev } = await api.addEdge(projectId, { from, to });
          setData((d) => withEdges(d, rev, (edges) => (edges.some((e) => e.id === edge.id) ? edges : [...edges, edge])));
        }),
      removeEdge: (edgeId) =>
        run(async () => {
          const { rev } = await api.deleteEdge(projectId, edgeId);
          setData((d) => withEdges(d, rev, (edges) => edges.filter((e) => e.id !== edgeId)));
        }),
      arrange: (sets) => run(async () => setData(await api.arrange(projectId, sets))),
      tidy: () => run(async () => setData(await api.tidy(projectId))),
      /** Add image files. `slot` = { nodeId, shotId?, recipe? } puts each where a node shows it. */
      upload: (files, slot) =>
        run(async () => {
          let last = null;
          let repeats = 0;
          for (const file of files) {
            last = await api.upload(projectId, file, slot);
            if (last.duplicate) repeats += 1;
            const result = last;
            setData((d) => {
              const next = withAsset(d, result.asset);
              return result.node ? withNode(next, result.node, result.rev) : next;
            });
          }
          // Content-addressed: the same picture is never stored twice, however many times it is dropped.
          if (repeats) setToast(repeats === 1 ? "That image was already in the library, so Slate used the stored copy." : `${repeats} of those were already in the library, so Slate used the stored copies.`);
          return last;
        }),
      /** Copy one ClipVault photo into the library. It throws, so the picker can say what went wrong where the person is looking. */
      fromClipvault: async (photoId) => {
        const result = await api.fromClipvault(projectId, photoId);
        setData((d) => withAsset(d, result.asset));
        return result;
      },
      attach: (assetId, slot) =>
        run(async () => {
          const result = await api.attach(projectId, { assetId, ...slot });
          setData((d) => withNode(withAsset(d, result.asset), result.node, result.rev));
        }),
      detach: (assetId, slot) =>
        run(async () => {
          const result = await api.detach(projectId, { assetId, ...slot });
          setData((d) => withNode(d, result.node, result.rev));
        }),
      patchAsset: (assetId, patch) =>
        run(async () => {
          const { asset } = await api.patchAsset(projectId, assetId, patch);
          setData((d) => withAsset(d, asset));
        }),
      removeAsset: (assetId) => run(async () => setData(await api.deleteAsset(projectId, assetId))),
      revealAsset: (assetId) => run(() => api.revealAsset(projectId, assetId)),
      exportNode: (nodeId) =>
        run(async () => {
          const result = await api.exportNode(projectId, nodeId);
          setToast(`Exported ${result.files.length} file${result.files.length === 1 ? "" : "s"} to ${result.dir}`);
        }),
      undo: (undoId) =>
        run(async () => {
          setData(await api.undo(projectId, undoId));
          return true;
        }),
      rename: (title) =>
        run(async () => {
          const { project } = await api.patchProject(projectId, { title });
          setData((d) => d && { ...d, project: { ...d.project, title: project.title, rev: project.rev } });
        })
    };
  }, [projectId, reload]);

  const open = useCallback((nodeId) => {
    setShowLibrary(false);
    setSelectedId(nodeId);
    setOpenId(nodeId);
  }, []);

  if (!data) {
    return (
      <main className="sl-work">
        {error ? <p className="core-notice is-error sl-boot-error">{error}</p> : <p className="sl-loading">Opening the project…</p>}
        {error ? (
          <button type="button" className="core-button sl-back" onClick={onExit}>
            <ChevronLeft size={15} /> Projects
          </button>
        ) : null}
      </main>
    );
  }

  const { project, assets } = data;
  const openNode = project.nodes.find((n) => n.id === openId) || null;
  const focusNode = openNode || project.nodes.find((n) => n.id === selectedId) || null;
  const kind = boot.kinds.find((k) => k.id === project.kind)?.label || project.kind;

  return (
    <main className={`sl-work${chatOpen ? "" : " is-chat-closed"}`}>
      <header className="sl-top">
        <button type="button" className="core-button is-ghost sl-top__back" onClick={onExit}>
          <ChevronLeft size={15} /> Projects
        </button>
        <input
          key={project.title}
          className="sl-top__title"
          defaultValue={project.title}
          maxLength={160}
          aria-label="Project name"
          onBlur={(e) => {
            const next = e.target.value.trim();
            if (next && next !== project.title) actions.rename(next);
            else e.target.value = project.title;
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.target.blur();
          }}
        />
        <span className="core-eyebrow sl-top__kind">{kind}</span>
        <div className="sl-top__actions">
          <button type="button" className={`core-button${showLibrary ? " is-on" : ""}`} onClick={() => setShowLibrary((v) => !v)} aria-pressed={showLibrary}>
            <Images size={15} /> Library <span className="sl-count">{assets.length}</span>
          </button>
          <button type="button" className="core-button" onClick={() => actions.exportNode(null)} title="Export every node to the exports folder">
            <FolderOutput size={15} /> Export all
          </button>
          {HAS_CHAT ? (
            <button type="button" className={`core-button${chatOpen ? " is-on" : ""}`} onClick={() => setChatOpen((v) => !v)} aria-pressed={chatOpen}>
              <MessageSquare size={15} /> Chat
            </button>
          ) : null}
        </div>
      </header>

      {error ? (
        <p className="core-notice is-error sl-banner" role="alert">
          {error}
          <button type="button" className="sl-link" onClick={() => setError("")}>
            Dismiss
          </button>
        </p>
      ) : null}
      {toast ? (
        <p className="core-notice is-success sl-banner" role="status">
          {toast}
        </p>
      ) : null}

      <div className="sl-body">
        <section className="sl-stage" aria-label="Canvas">
          <Canvas project={project} assets={assets} projectId={projectId} selectedId={selectedId} openId={showLibrary ? null : openId} onSelect={setSelectedId} onOpen={open} actions={actions} />
          {openNode && !showLibrary ? (
            <NodeSheet key={openNode.id} project={project} assets={assets} node={openNode} actions={actions} onClose={() => setOpenId(null)} onOpen={open} />
          ) : null}
          {showLibrary ? <Library project={project} assets={assets} actions={actions} onClose={() => setShowLibrary(false)} onOpen={open} /> : null}
        </section>
        {chatOpen ? <ChatDock projectId={projectId} project={project} focusNode={focusNode} undoId={data.undoId} actions={actions} onProjectChanged={reloadSoon} onOpenNode={open} /> : null}
      </div>
    </main>
  );
}
