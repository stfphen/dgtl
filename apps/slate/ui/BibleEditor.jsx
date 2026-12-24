// A bible entry: a character, a location or the style. Its `look` is written
// here once and reused word for word in every prompt that shows it, which is
// what keeps a face, a room or a palette the same from one image to the next.

import { useMemo, useState } from "react";
import { Library as LibraryIcon, X } from "lucide-react";
import { styleFor } from "../lib/shared/model.js";
import { compilePack, frameState } from "../lib/shared/prompts.js";
import { AssetPicker, DropZone, Field, GrowingText, StateBadge, Thumb, useDraft } from "./bits.jsx";
import PromptPack from "./PromptPack.jsx";
import { HAS_CHAT } from "./portable.js";

const COPY = {
  character: {
    look: "How they appear, written once and precisely: face, build, hair, skin, age, anything distinctive. Slate reuses this word for word in every prompt that shows them.",
    lookHint: "Mid-20s, slight build, shaved head, a thin scar through the left eyebrow, deep brown skin, tired watchful eyes…",
    description: `Who they are: backstory, attitude, what they want. For you${HAS_CHAT ? " and Claude" : ""}, not for the image.`,
    sheet: "Add the character sheet"
  },
  location: {
    look: "Exactly how the place looks: architecture, materials, light, time of day, colour. Reused word for word in every shot set here.",
    lookHint: "A gutted textile mill, brick and rusted steel, shafts of late sun through broken skylights, dust in the air…",
    description: "What the place is and what happens here.",
    sheet: "Add the establishing view"
  },
  style: {
    look: "The visual language every image shares: medium, palette, light, lens, grain. It leads every prompt in the project.",
    lookHint: "35mm film still, muted teal and amber palette, soft practical light, shallow depth of field, fine grain…",
    description: "Where the look comes from: references, the feeling it should give.",
    sheet: "Add the style frame"
  }
};

/** Where an entry is used: each storyboard, and which of its shots. */
function usesOf(project, node) {
  const out = [];
  for (const board of project.nodes.filter((n) => n.type === "storyboard")) {
    const shots = board.data.shots
      .map((shot, index) => ({ shot, index }))
      .filter(({ shot }) => (node.type === "character" ? shot.characterIds.includes(node.id) : node.type === "location" ? shot.locationId === node.id : false));
    if (node.type === "style" ? board.data.shots.length && styleFor(project, board)?.id === node.id : shots.length) {
      out.push({ board, label: node.type === "style" ? `all ${board.data.shots.length} shots` : `shot${shots.length === 1 ? "" : "s"} ${shots.map(({ index }) => index + 1).join(", ")}` });
    }
  }
  return out;
}

export default function BibleEditor({ project, assets, node, actions, onOpen }) {
  const [draft, change, flush] = useDraft(node, (patch) => actions.patchNode(node.id, { data: patch }));
  const [picking, setPicking] = useState(false);
  const copy = COPY[node.type];
  const byId = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);

  // The pack as the entry reads right now, saved or not, so it updates as you type.
  const live = useMemo(
    () => ({ ...project, nodes: project.nodes.map((n) => (n.id === node.id ? { ...n, data: { ...node.data, ...draft, refAssetIds: node.data.refAssetIds } } : n)) }),
    [project, node, draft]
  );
  const pack = compilePack(live, node.id);
  const refs = node.data.refAssetIds.map((id) => byId.get(id)).filter(Boolean);
  // The entry's own sheet: the newest reference that was made from its pack.
  const sheet = [...refs].reverse().find((a) => a.recipe?.nodeId === node.id && !a.recipe.shotId) || null;
  const uses = usesOf(project, node);
  const slot = { nodeId: node.id };

  const add = async (files) => {
    await flush();
    actions.upload(files, slot);
  };

  return (
    <div className="sl-form">
      {node.type === "character" ? (
        <Field label="Role">
          <input className="sl-input" value={draft.role} onChange={(e) => change({ role: e.target.value })} placeholder="Lead, the rival, the narrator…" maxLength={160} />
        </Field>
      ) : null}

      <Field label="Look" hint={copy.look} emphasis>
        <GrowingText value={draft.look} onChange={(look) => change({ look })} placeholder={copy.lookHint} />
      </Field>

      {node.type === "character" ? (
        <Field label="Wardrobe" hint="What they wear unless a shot says otherwise. It follows the look into every prompt.">
          <GrowingText value={draft.wardrobe} onChange={(wardrobe) => change({ wardrobe })} placeholder="Oversized charcoal bomber, white tee, silver chain…" />
        </Field>
      ) : null}

      {node.type === "style" ? (
        <Field label="Keep out" hint="What no image in this project should contain. It is added to every prompt.">
          <GrowingText value={draft.negative} onChange={(negative) => change({ negative })} placeholder="Text, watermarks, extra fingers, lens flare…" />
        </Field>
      ) : null}

      <Field label="Description" hint={copy.description}>
        <GrowingText value={draft.description} onChange={(description) => change({ description })} />
      </Field>

      {node.type === "character" ? (
        <Field label="Voice" hint="How they talk, for scripts and captions.">
          <GrowingText value={draft.voice} onChange={(voice) => change({ voice })} />
        </Field>
      ) : null}

      <div className="sl-section">
        <h3>
          Reference images <span className="sl-count">{refs.length}</span>
        </h3>
        <button type="button" className="core-button is-ghost" onClick={() => setPicking(true)}>
          <LibraryIcon size={15} /> From the library
        </button>
      </div>
      <p className="sl-dim">These go to the generator with every prompt that shows this {node.type}. Adding or removing one marks frames made without it.</p>
      <div className="sl-grid">
        {refs.map((asset) => (
          <figure key={asset.id} className="sl-tile">
            <Thumb projectId={project.id} asset={asset} />
            <StateBadge state={asset.recipe ? frameState(pack, asset) : null} />
            <button type="button" className="sl-tile__remove" onClick={() => actions.detach(asset.id, slot)} aria-label={`Remove ${asset.name}`} title="Remove (it stays in the library)">
              <X size={14} />
            </button>
            <figcaption className="sl-tile__name">{asset.name}</figcaption>
          </figure>
        ))}
        <DropZone onFiles={add} label="Add references" className="sl-tile is-drop" />
      </div>

      <PromptPack project={project} assets={assets} pack={pack} asset={sheet} slot={slot} heldIds={node.data.refAssetIds} actions={actions} flush={flush} onOpen={onOpen} dropLabel={copy.sheet} />

      <div className="sl-section">
        <h3>Used in</h3>
      </div>
      {uses.length ? (
        <ul className="sl-uses">
          {uses.map(({ board, label }) => (
            <li key={board.id}>
              <button type="button" className="sl-link" onClick={() => onOpen(board.id)}>
                {board.title}
              </button>
              <span className="sl-dim">{label}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sl-empty">Not on a storyboard yet. Name this {node.type} on a shot and its look goes into that shot&apos;s prompt.</p>
      )}

      {picking ? (
        <AssetPicker
          projectId={project.id}
          assets={assets.filter((a) => !node.data.refAssetIds.includes(a.id))}
          onClose={() => setPicking(false)}
          onPick={(asset) => {
            setPicking(false);
            actions.attach(asset.id, slot);
          }}
        />
      ) : null}
    </div>
  );
}
