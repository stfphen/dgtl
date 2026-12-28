// The projects list: everything in progress, and the way to start something new.

import { useState } from "react";
import { Clapperboard, FolderOpen, Mic, Plus, Trash2 } from "lucide-react";
import { api, assetUrl } from "./api.js";
import { HAS_CHAT } from "./portable.js";

const when = (iso) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString([], { month: "short", day: "numeric", year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
};

export default function Projects({ boot, onOpen, onUniverse, onPodcast, onChanged }) {
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState("music-video");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const kinds = boot.kinds;
  const kindLabel = (id) => kinds.find((k) => k.id === id)?.label || id;

  const create = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const { project } = await api.createProject({ title: title.trim(), kind });
      await onChanged();
      onOpen(project.id);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  const remove = async (project) => {
    if (!window.confirm(`Delete "${project.title}"? It moves to Slate's trash folder; nothing is erased.`)) return;
    try {
      await api.deleteProject(project.id);
      await onChanged();
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <main className="core-main sl-home">
      <div className="core-page">
        <header className="core-page-header">
          <p className="core-eyebrow">DGTL · Slate</p>
          <h1>Slate</h1>
          <p className="core-page-header__description">
            Dump an idea and build it into a plan: strategy, treatments, scripts, a bible of characters and sets, moodboards and storyboards, all on one canvas{HAS_CHAT ? " with Claude beside you" : ""}.
          </p>
        </header>

        {error ? <p className="core-notice is-error">{error}</p> : null}

        {boot.universe ? (
          <section className="core-card sl-new sl-uni-door">
            <div className="core-card__header">
              <div>
                <h2>DGTL Universe</h2>
                <p>Plan a season of animated reels, write them in bulk, and make them, all from one table.</p>
              </div>
              <button type="button" className="core-button" onClick={onUniverse}>
                <Clapperboard size={16} /> Open Universe
              </button>
            </div>
            <div className="core-card__header">
              <div>
                <h2>Podcast</h2>
                <p>Turn published Journal articles into an episode: script, fact check, voices, mix, and a last listen.</p>
              </div>
              <button type="button" className="core-button" onClick={onPodcast}>
                <Mic size={16} /> Open Podcast
              </button>
            </div>
          </section>
        ) : null}

        <form className="core-card sl-new" onSubmit={create}>
          <div className="core-card__header">
            <div>
              <h2>New project</h2>
              <p>Pick what it is. Each kind starts the canvas with the right nodes.</p>
            </div>
          </div>
          <div className="core-card__body sl-new__body">
            <input className="sl-input sl-new__title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Name it: a campaign, an artist, a video, a show…" maxLength={160} aria-label="Project name" autoFocus />
            <div className="sl-kinds" role="radiogroup" aria-label="Project kind">
              {kinds.map((k) => (
                <button key={k.id} type="button" role="radio" aria-checked={kind === k.id} className={`sl-kind${kind === k.id ? " is-on" : ""}`} onClick={() => setKind(k.id)}>
                  <strong>{k.label}</strong>
                  <span>{k.blurb}</span>
                </button>
              ))}
            </div>
            <div className="core-actions">
              <button type="submit" className="core-button is-primary" disabled={busy}>
                <Plus size={16} /> Create project
              </button>
              <button type="button" className="core-button is-ghost" onClick={() => api.openExports().catch(() => {})}>
                <FolderOpen size={15} /> Exports folder
              </button>
            </div>
          </div>
        </form>

        <section className="sl-projects" aria-label="Projects">
          {boot.projects.length ? (
            boot.projects.map((project) => (
              <article key={project.id} className="sl-project">
                <button type="button" className="sl-project__open" onClick={() => onOpen(project.id)}>
                  <span className="sl-project__cover">
                    {project.coverAssetId ? <img src={assetUrl(project.id, project.coverAssetId)} alt="" loading="lazy" /> : <span aria-hidden>{project.title.slice(0, 1).toUpperCase()}</span>}
                  </span>
                  <span className="sl-project__meta">
                    <span className="core-eyebrow">{kindLabel(project.kind)}</span>
                    <strong>{project.title}</strong>
                    <span className="sl-dim">
                      {project.nodeCount} node{project.nodeCount === 1 ? "" : "s"} · edited {when(project.updatedAt)}
                    </span>
                  </span>
                </button>
                <button type="button" className="sl-icon is-quiet sl-project__delete" onClick={() => remove(project)} aria-label={`Delete ${project.title}`} title="Delete">
                  <Trash2 size={15} />
                </button>
              </article>
            ))
          ) : (
            <p className="core-empty">
              <strong>No projects yet</strong>
              <span>Create one above. A good first move is to paste everything you know into its brief.</span>
            </p>
          )}
        </section>
      </div>
    </main>
  );
}
