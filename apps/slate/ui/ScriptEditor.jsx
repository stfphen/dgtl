// A script: scenes in order, each a heading and its action and dialogue, with
// room for notes above them. A storyboard's shots can point at a scene.

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Field, GrowingText, makeId, useDraft } from "./bits.jsx";
import { HAS_CHAT } from "./portable.js";

export default function ScriptEditor({ project, node, actions }) {
  const [draft, change] = useDraft(node, (patch) => actions.patchNode(node.id, { data: patch }));
  const scenes = draft.scenes || [];
  const setScenes = (next) => change({ scenes: next });
  const edit = (id, patch) => setScenes(scenes.map((scene) => (scene.id === id ? { ...scene, ...patch } : scene)));
  const move = (index, by) => {
    const to = index + by;
    if (to < 0 || to >= scenes.length) return;
    const next = [...scenes];
    [next[index], next[to]] = [next[to], next[index]];
    setScenes(next);
  };
  const shotsIn = (sceneId) => project.nodes.filter((n) => n.type === "storyboard").reduce((sum, board) => sum + board.data.shots.filter((s) => s.sceneId === sceneId).length, 0);

  return (
    <div className="sl-form">
      <Field label="Notes" hint="Anything about the script as a whole: tone, length, what it has to land.">
        <GrowingText value={draft.body} onChange={(body) => change({ body })} placeholder="Tone, length, the one thing it has to land…" />
      </Field>

      <div className="sl-section">
        <h3>
          Scenes <span className="sl-count">{scenes.length}</span>
        </h3>
      </div>
      {scenes.length ? (
        <ol className="sl-scenes">
          {scenes.map((scene, index) => {
            const used = shotsIn(scene.id);
            return (
              <li key={scene.id} className="sl-scene">
                <div className="sl-scene__head">
                  <span className="sl-scene__n">{index + 1}</span>
                  <input className="sl-input sl-scene__heading" value={scene.heading} onChange={(e) => edit(scene.id, { heading: e.target.value })} placeholder="INT. WAREHOUSE — NIGHT" maxLength={160} aria-label={`Scene ${index + 1} heading`} />
                  <button type="button" className="sl-icon is-quiet" onClick={() => move(index, -1)} disabled={index === 0} aria-label="Move up" title="Move up">
                    <ArrowUp size={14} />
                  </button>
                  <button type="button" className="sl-icon is-quiet" onClick={() => move(index, 1)} disabled={index === scenes.length - 1} aria-label="Move down" title="Move down">
                    <ArrowDown size={14} />
                  </button>
                  <button
                    type="button"
                    className="sl-icon is-quiet"
                    onClick={() => {
                      if (!scene.body.trim() || window.confirm(`Remove scene ${index + 1}?`)) setScenes(scenes.filter((s) => s.id !== scene.id));
                    }}
                    aria-label="Remove scene"
                    title="Remove"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <GrowingText value={scene.body} onChange={(body) => edit(scene.id, { body })} placeholder="What happens, what is said." aria-label={`Scene ${index + 1} text`} />
                {used ? (
                  <span className="sl-dim">
                    {used} shot{used === 1 ? "" : "s"} on the board
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="sl-empty">No scenes yet. Add one{HAS_CHAT ? ", or ask Claude to break the treatment into scenes" : ""}.</p>
      )}
      <button type="button" className="core-button sl-add-row" onClick={() => setScenes([...scenes, { id: makeId("sc"), heading: "", body: "" }])}>
        <Plus size={15} /> Add scene
      </button>
    </div>
  );
}
