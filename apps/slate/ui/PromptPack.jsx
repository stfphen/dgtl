// A prompt pack: what to hand an image generator for this character sheet,
// location or shot, assembled from the bible so nothing is typed twice.
//
// It is also where Slate stops work being redone. Before you generate, it shows
// images already in the library that were made from this exact pack, or with the
// same cast and set. After you generate, you drop the result here and Slate
// remembers which pack made it, so it can say later when the bible has moved on.

import { useMemo, useState } from "react";
import { Check, Copy, FolderSearch } from "lucide-react";
import { frameState, matchAssets, packText } from "../lib/shared/prompts.js";
import { copyText } from "./api.js";
import { DropZone, StateBadge, Thumb } from "./bits.jsx";

const WHY = {
  fresh: "This image was made from the pack as it reads now.",
  stale: "The bible has changed since this image was made. Make a new one from the pack below, or keep this one if it still fits.",
  borrowed: "This image was made for something else and reused here.",
  imported: "This image was added by hand, so Slate can't tell whether it matches the pack."
};

export default function PromptPack({ project, assets, pack, asset = null, slot, heldIds = [], actions, flush, onOpen, dropLabel = "Add the result" }) {
  const [copied, setCopied] = useState(false);
  const byId = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);
  if (!pack) return null;

  const state = frameState(pack, asset);
  const held = new Set(heldIds.filter(Boolean));
  const matches = matchAssets(pack, assets);
  const exact = matches.exact.filter((a) => !held.has(a.id));
  const near = matches.near.filter((a) => !held.has(a.id));
  const refs = pack.refAssetIds.map((id) => byId.get(id)).filter(Boolean);

  const copy = async () => {
    if (await copyText(packText(pack))) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };
  // Anything still unsaved in the editor goes first, so the image is stamped against what is on screen.
  const settle = async () => {
    await flush?.();
  };
  const use = async (found) => {
    await settle();
    actions.attach(found.id, slot);
  };
  const keep = async () => {
    await settle();
    actions.attach(asset.id, { ...slot, recipe: true });
  };
  const drop = async (files) => {
    await settle();
    actions.upload(files, { ...slot, recipe: true });
  };

  return (
    <section className="sl-pack" aria-label="Prompt pack">
      <header className="sl-pack__head">
        <div>
          <span className="core-eyebrow">Prompt pack</span>
          <strong>{pack.title}</strong>
        </div>
        <StateBadge state={state} />
        <button type="button" className="core-button" onClick={copy}>
          {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Copied" : "Copy prompt"}
        </button>
      </header>

      {asset && WHY[state] ? (
        <p className={`sl-pack__why is-${state}`}>
          {WHY[state]}
          {state === "stale" ? (
            <button type="button" className="sl-link" onClick={keep}>
              Keep it
            </button>
          ) : null}
        </p>
      ) : null}

      {pack.missing.map((gap) => (
        <p key={gap.nodeId} className="sl-pack__why is-stale">
          {gap.title} has no look yet, so this prompt can&apos;t describe {gap.type === "character" ? "them" : "it"}.
          {gap.nodeId !== slot.nodeId ? (
            <button type="button" className="sl-link" onClick={() => onOpen?.(gap.nodeId)}>
              Write it
            </button>
          ) : null}
        </p>
      ))}

      <dl className="sl-pack__lines">
        {pack.lines.map((line, i) => (
          <div key={i} className="sl-pack__line">
            <dt>
              {line.nodeId && line.nodeId !== slot.nodeId && onOpen ? (
                <button type="button" className="sl-pack__source" onClick={() => onOpen(line.nodeId)} title="Open where this is written">
                  {line.label}
                </button>
              ) : (
                line.label
              )}
            </dt>
            <dd>{line.text}</dd>
          </div>
        ))}
        {pack.negative ? (
          <div className="sl-pack__line">
            <dt>AVOID</dt>
            <dd>{pack.negative}</dd>
          </div>
        ) : null}
      </dl>

      {refs.length ? (
        <div className="sl-pack__refs">
          <span className="sl-field__label">Send these with the prompt</span>
          <div className="sl-strip">
            {refs.map((ref) => (
              <button key={ref.id} type="button" className="sl-strip__item" onClick={() => actions.revealAsset(ref.id)} title={`${ref.name} · show in Finder`}>
                <Thumb projectId={project.id} asset={ref} />
                <FolderSearch size={13} aria-hidden />
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {exact.length || near.length ? (
        <div className="sl-pack__found">
          <span className="sl-field__label">Already in the library</span>
          {exact.map((found) => (
            <div key={found.id} className="sl-found">
              <Thumb projectId={project.id} asset={found} />
              <span>
                <strong>Made from this exact pack</strong>
                <small>{found.name} · no need to make it again</small>
              </span>
              <button type="button" className="core-button" onClick={() => use(found)}>
                Use it
              </button>
            </div>
          ))}
          {near.map((found) => (
            <div key={found.id} className="sl-found">
              <Thumb projectId={project.id} asset={found} />
              <span>
                <strong>{pack.kind === "shot" ? "Same cast, set and style" : "An earlier version of this"}</strong>
                <small>{found.name}</small>
              </span>
              <button type="button" className="core-button" onClick={() => use(found)}>
                Use it
              </button>
            </div>
          ))}
        </div>
      ) : null}

      <DropZone onFiles={drop} multiple={false} label={dropLabel} className="sl-pack__drop">
        <span>Made it? Drop the image here and Slate remembers which pack made it.</span>
      </DropZone>
    </section>
  );
}
