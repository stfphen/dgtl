// A storyboard: shots in order, each with a frame. A shot does not describe its
// cast or its set; it names them, and the prompt pack pulls their look from the
// bible. Board lays the shots out as a grid; Timeline lays them end to end, each
// as wide as it is long, which is the first step toward a cut.

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Copy, Film, LayoutGrid, Library as LibraryIcon, Plus, Trash2, X } from "lucide-react";
import { ASPECTS, LIMITS, formatSeconds, styleFor } from "../lib/shared/model.js";
import { compilePack, frameState } from "../lib/shared/prompts.js";
import { imageFiles } from "./api.js";
import { AssetPicker, Field, GrowingText, StateBadge, Thumb, makeId, useDraft } from "./bits.jsx";
import PromptPack from "./PromptPack.jsx";
import { HAS_CHAT } from "./portable.js";

const ratio = (aspect) => aspect.replace(":", " / ");
/** Where a clip starts on the timeline, always as m:ss. */
const timecode = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

function Frame({ project, asset, aspect, state, number }) {
  return (
    <span className="sl-frame" style={{ aspectRatio: ratio(aspect) }}>
      {asset ? <Thumb projectId={project.id} asset={asset} alt={`Shot ${number} frame`} /> : <span className="sl-frame__empty">{number}</span>}
      <StateBadge state={asset ? state : null} />
    </span>
  );
}

export default function StoryboardEditor({ project, assets, node, actions, onOpen }) {
  // Frames are set by dropping an image, never by a text save, so a save leaves them out and can't undo a drop.
  const save = (patch) => actions.patchNode(node.id, { data: patch.shots ? { ...patch, shots: patch.shots.map(({ frameAssetId, ...shot }) => shot) } : patch });
  const [draft, change, flush] = useDraft(node, save);
  const [view, setView] = useState("board");
  const [selectedId, setSelectedId] = useState(node.data.shots[0]?.id || null);
  const [picking, setPicking] = useState(false);
  const byId = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);

  const frames = useMemo(() => new Map(node.data.shots.map((s) => [s.id, s.frameAssetId])), [node.data.shots]);
  const shots = useMemo(() => (draft.shots || []).map((s) => ({ ...s, frameAssetId: frames.get(s.id) ?? null })), [draft.shots, frames]);
  const aspect = draft.aspect || "16:9";
  // The board as it reads right now, saved or not: packs and their states follow what is on screen.
  const live = useMemo(() => ({ ...project, nodes: project.nodes.map((n) => (n.id === node.id ? { ...n, data: { ...node.data, ...draft, shots } } : n)) }), [project, node, draft, shots]);
  const board = live.nodes.find((n) => n.id === node.id);

  const characters = project.nodes.filter((n) => n.type === "character");
  const locations = project.nodes.filter((n) => n.type === "location");
  const styles = project.nodes.filter((n) => n.type === "style");
  const scenes = project.nodes.filter((n) => n.type === "script").flatMap((script) => script.data.scenes.map((scene, i) => ({ id: scene.id, label: `${script.title} · ${i + 1}${scene.heading ? ` ${scene.heading}` : ""}` })));
  const style = styleFor(live, board);

  const packs = useMemo(() => new Map(shots.map((shot) => [shot.id, compilePack(live, node.id, shot.id)])), [live, node.id, shots]);
  const stateOf = (shot) => frameState(packs.get(shot.id), shot.frameAssetId ? byId.get(shot.frameAssetId) : null);
  const total = shots.reduce((sum, shot) => sum + (Number(shot.durationSec) || 0), 0);
  const framed = shots.filter((s) => s.frameAssetId).length;
  const stale = shots.filter((s) => stateOf(s) === "stale").length;

  const selected = shots.find((s) => s.id === selectedId) || null;
  const selectedIndex = selected ? shots.indexOf(selected) : -1;
  useEffect(() => {
    if (selectedId && !shots.some((s) => s.id === selectedId)) setSelectedId(shots[0]?.id || null);
  }, [shots, selectedId]);

  const setShots = (next) => change({ shots: next });
  const edit = (id, patch) => setShots(shots.map((shot) => (shot.id === id ? { ...shot, ...patch } : shot)));
  const addShot = (after = shots.length - 1, from = null) => {
    if (shots.length >= LIMITS.shots) return;
    const previous = shots[after];
    const shot = from
      ? { ...from, id: makeId("sh"), frameAssetId: null }
      : { id: makeId("sh"), title: "", action: "", camera: "", durationSec: LIMITS.defaultShotSeconds, characterIds: previous?.characterIds || [], locationId: previous?.locationId || null, sceneId: previous?.sceneId || null, frameAssetId: null };
    const next = [...shots];
    next.splice(after + 1, 0, shot);
    setShots(next);
    setSelectedId(shot.id);
  };
  const move = (index, by) => {
    const to = index + by;
    if (to < 0 || to >= shots.length) return;
    const next = [...shots];
    [next[index], next[to]] = [next[to], next[index]];
    setShots(next);
  };
  const remove = (shot) => {
    if ((shot.frameAssetId || shot.action.trim()) && !window.confirm("Remove this shot? Its frame stays in the library.")) return;
    setShots(shots.filter((s) => s.id !== shot.id));
  };
  const toggleCharacter = (shot, id) => edit(shot.id, { characterIds: shot.characterIds.includes(id) ? shot.characterIds.filter((c) => c !== id) : [...shot.characterIds, id] });

  // A file dropped on a shot's card becomes its frame, stamped with the pack that is on screen.
  const dropOn = async (event, shot) => {
    const files = imageFiles(event.dataTransfer?.files);
    if (!files.length) return;
    event.preventDefault();
    setSelectedId(shot.id);
    await flush();
    actions.upload(files.slice(0, 1), { nodeId: node.id, shotId: shot.id, recipe: true });
  };

  let clock = 0;

  return (
    <div className="sl-form sl-storyboard">
      <div className="sl-sb__bar">
        <div className="sl-seg" role="tablist" aria-label="View">
          <button type="button" role="tab" aria-selected={view === "board"} className={view === "board" ? "is-on" : ""} onClick={() => setView("board")}>
            <LayoutGrid size={14} /> Board
          </button>
          <button type="button" role="tab" aria-selected={view === "timeline"} className={view === "timeline" ? "is-on" : ""} onClick={() => setView("timeline")}>
            <Film size={14} /> Timeline
          </button>
        </div>
        <label className="sl-inline">
          <span>Frame</span>
          <select className="sl-select" value={aspect} onChange={(e) => change({ aspect: e.target.value })}>
            {ASPECTS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
        <label className="sl-inline">
          <span>Style</span>
          {styles.length ? (
            <select className="sl-select" value={draft.styleId || ""} onChange={(e) => change({ styleId: e.target.value || null })}>
              <option value="">{styles[0].title} (the project&apos;s first)</option>
              {styles.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          ) : (
            <button type="button" className="sl-link" onClick={() => actions.addNode("style")}>
              Add a style
            </button>
          )}
        </label>
        <span className="sl-sb__sum">
          {shots.length} shot{shots.length === 1 ? "" : "s"} · {formatSeconds(total)} · {framed} framed
          {stale ? <span className="sl-state is-stale">{stale} to refresh</span> : null}
        </span>
      </div>

      {shots.length === 0 ? (
        <p className="sl-empty">No shots yet. Add the first one{HAS_CHAT ? ", or ask Claude to board the script" : ""}.</p>
      ) : view === "board" ? (
        <div className="sl-shots">
          {shots.map((shot, index) => (
            <button
              key={shot.id}
              type="button"
              className={`sl-shot${shot.id === selectedId ? " is-selected" : ""}`}
              onClick={() => setSelectedId(shot.id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => dropOn(e, shot)}
              aria-pressed={shot.id === selectedId}
            >
              <Frame project={project} asset={byId.get(shot.frameAssetId)} aspect={aspect} state={stateOf(shot)} number={index + 1} />
              <span className="sl-shot__meta">
                <strong>
                  {index + 1}
                  {shot.title ? ` · ${shot.title}` : ""}
                </strong>
                <span>{formatSeconds(shot.durationSec)}</span>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className="sl-timeline" role="list" aria-label="Timeline">
          {shots.map((shot, index) => {
            const start = clock;
            clock += Number(shot.durationSec) || 0;
            const asset = byId.get(shot.frameAssetId);
            return (
              <button
                key={shot.id}
                type="button"
                role="listitem"
                className={`sl-clip${shot.id === selectedId ? " is-selected" : ""}`}
                style={{ flexGrow: shot.durationSec, flexBasis: `${Math.round(shot.durationSec * 26)}px` }}
                onClick={() => setSelectedId(shot.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => dropOn(e, shot)}
                title={`Shot ${index + 1}${shot.title ? ` · ${shot.title}` : ""}`}
              >
                <span className="sl-clip__frame">{asset ? <Thumb projectId={project.id} asset={asset} alt="" /> : <span className="sl-frame__empty">{index + 1}</span>}</span>
                <span className="sl-clip__meta">
                  <strong>{index + 1}</strong>
                  <span>
                    {timecode(start)} · {shot.durationSec}s
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      <button type="button" className="core-button sl-add-row" onClick={() => addShot()} disabled={shots.length >= LIMITS.shots}>
        <Plus size={15} /> Add shot
      </button>

      {selected ? (
        <section className="sl-shot-detail" aria-label={`Shot ${selectedIndex + 1}`}>
          <header className="sl-section">
            <h3>Shot {selectedIndex + 1}</h3>
            <div className="sl-tools">
              <button type="button" className="sl-icon is-quiet" onClick={() => move(selectedIndex, -1)} disabled={selectedIndex === 0} aria-label="Move earlier" title="Move earlier">
                <ArrowLeft size={14} />
              </button>
              <button type="button" className="sl-icon is-quiet" onClick={() => move(selectedIndex, 1)} disabled={selectedIndex === shots.length - 1} aria-label="Move later" title="Move later">
                <ArrowRight size={14} />
              </button>
              <button type="button" className="sl-icon is-quiet" onClick={() => addShot(selectedIndex, selected)} aria-label="Duplicate" title="Duplicate">
                <Copy size={14} />
              </button>
              <button type="button" className="sl-icon is-quiet" onClick={() => remove(selected)} aria-label="Remove shot" title="Remove">
                <Trash2 size={14} />
              </button>
            </div>
          </header>

          <div className="sl-shot-detail__grid">
            <div className="sl-shot-detail__frame">
              <Frame project={project} asset={byId.get(selected.frameAssetId)} aspect={aspect} state={stateOf(selected)} number={selectedIndex + 1} />
              <div className="sl-tools">
                <button type="button" className="core-button is-ghost" onClick={() => setPicking(true)}>
                  <LibraryIcon size={15} /> From the library
                </button>
                {selected.frameAssetId ? (
                  <button type="button" className="core-button is-ghost" onClick={() => actions.detach(selected.frameAssetId, { nodeId: node.id, shotId: selected.id })}>
                    <X size={15} /> Clear frame
                  </button>
                ) : null}
              </div>
            </div>

            <div className="sl-shot-detail__fields">
              <Field label="Title">
                <input className="sl-input" value={selected.title} onChange={(e) => edit(selected.id, { title: e.target.value })} placeholder="The moment, in a few words" maxLength={160} />
              </Field>
              <Field label="What we see" hint="The action in this frame. It goes into the prompt after the style, set and cast.">
                <GrowingText value={selected.action} onChange={(action) => edit(selected.id, { action })} placeholder="She steps out of the rain into the doorway and looks back…" />
              </Field>
              <div className="sl-pair">
                <Field label="Camera">
                  <input className="sl-input" value={selected.camera} onChange={(e) => edit(selected.id, { camera: e.target.value })} placeholder="Wide, low angle, slow push in" />
                </Field>
                <Field label="Seconds">
                  <input
                    className="sl-input"
                    type="number"
                    min={LIMITS.minShotSeconds}
                    max={LIMITS.maxShotSeconds}
                    step="0.5"
                    value={selected.durationSec}
                    onChange={(e) => {
                      const seconds = Number(e.target.value);
                      if (Number.isFinite(seconds) && seconds > 0) edit(selected.id, { durationSec: Math.min(LIMITS.maxShotSeconds, Math.max(LIMITS.minShotSeconds, seconds)) });
                    }}
                  />
                </Field>
              </div>

              <div className="sl-field">
                <span className="sl-field__label">Who is in it</span>
                {characters.length ? (
                  <div className="sl-chips">
                    {characters.map((c) => (
                      <button key={c.id} type="button" className={`sl-chip${selected.characterIds.includes(c.id) ? " is-on" : ""}`} aria-pressed={selected.characterIds.includes(c.id)} onClick={() => toggleCharacter(selected, c.id)}>
                        {c.title}
                      </button>
                    ))}
                  </div>
                ) : (
                  <button type="button" className="sl-link" onClick={() => actions.addNode("character")}>
                    Add a character to the bible
                  </button>
                )}
              </div>

              <div className="sl-pair">
                <Field label="Where">
                  <select className="sl-select" value={selected.locationId || ""} onChange={(e) => edit(selected.id, { locationId: e.target.value || null })}>
                    <option value="">No location</option>
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.title}
                      </option>
                    ))}
                  </select>
                </Field>
                {scenes.length ? (
                  <Field label="Scene">
                    <select className="sl-select" value={selected.sceneId || ""} onChange={(e) => edit(selected.id, { sceneId: e.target.value || null })}>
                      <option value="">No scene</option>
                      {scenes.map((scene) => (
                        <option key={scene.id} value={scene.id}>
                          {scene.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                ) : null}
              </div>
              {!style ? <p className="sl-dim">There is no style in the bible yet, so prompts carry no shared look.</p> : null}
            </div>
          </div>

          <PromptPack
            project={project}
            assets={assets}
            pack={packs.get(selected.id)}
            asset={byId.get(selected.frameAssetId) || null}
            slot={{ nodeId: node.id, shotId: selected.id }}
            heldIds={[selected.frameAssetId]}
            actions={actions}
            flush={flush}
            onOpen={onOpen}
            dropLabel="Add the frame"
          />
        </section>
      ) : null}

      {picking && selected ? (
        <AssetPicker
          projectId={project.id}
          assets={assets.filter((a) => a.id !== selected.frameAssetId)}
          title={`Use an image from the library for shot ${selectedIndex + 1}`}
          onClose={() => setPicking(false)}
          onPick={async (asset) => {
            setPicking(false);
            await flush();
            actions.attach(asset.id, { nodeId: node.id, shotId: selected.id });
          }}
        />
      ) : null}
    </div>
  );
}
