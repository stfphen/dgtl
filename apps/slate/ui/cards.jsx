// The faces of the cards. Every type looks like the thing it is: a script is a
// page of scenes, a storyboard a strip of film, a character a portrait. They
// differ by shape and content, never by a colour code: colour is kept for states.
//
// Sizes come from lib/shared/layout.js, so a card here always fills the box the
// layout gave it. `small` is the one-size version the flow and freeform views use.

import { Fragment } from "react";
import { Check, Images } from "lucide-react";
import { SMALL, cardSize, filmStrip } from "../lib/shared/layout.js";
import { NODE_TYPES, formatSeconds, outline, runtime } from "../lib/shared/model.js";
import { TypeIcon } from "./bits.jsx";
import { Pic } from "./pics.jsx";

const STATUS = { idea: "Idea", draft: "Draft", review: "In review", locked: "Locked" };

/** Every card has a status; only the ones that ask for something (review) or are settled (locked) spell it out. */
function Status({ node }) {
  const loud = node.status === "review" || node.status === "locked";
  return (
    <span className={`sl-mark is-${node.status}${loud ? " is-loud" : ""}`} title={`Status: ${STATUS[node.status]}`}>
      {loud ? STATUS[node.status] : null}
    </span>
  );
}

function Tag({ node, children }) {
  return (
    <div className="sl-face__tag">
      <TypeIcon type={node.type} size={13} />
      <span>{NODE_TYPES[node.type].label}</span>
      {children}
      <Status node={node} />
    </div>
  );
}

const strip = (l) => l.replace(/^(#{1,6}|>|[-*+]|\d+[.)])(\s+|$)/, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*_`]/g, "").trim();
/** What is written, without its headings or Markdown. */
const prose = (body, max = 420) =>
  String(body || "")
    .split("\n")
    .map((l) => (l.trim().startsWith("#") ? "" : strip(l.trim())))
    .filter(Boolean)
    .join(" ")
    .slice(0, max);

const Hint = ({ node }) => <p className="sl-face__hint">{NODE_TYPES[node.type].hint}</p>;

function Brief({ node, title }) {
  const text = prose(node.data.body);
  return (
    <>
      <Tag node={node} />
      <strong className="sl-face__title">{title}</strong>
      {text ? <p className="sl-face__text">{text}</p> : <Hint node={node} />}
    </>
  );
}

/** A plan is read by its parts: which are there, and which are still only a heading. */
function Strategy({ node, title, small }) {
  const parts = outline(node.data.body);
  const max = small ? 3 : title.length > 30 ? 6 : 7;
  const done = parts.filter((p) => p.written).length;
  return (
    <>
      <Tag node={node}>{parts.length ? <span className="sl-face__n">{done === parts.length ? "" : `${done} of ${parts.length} written`}</span> : null}</Tag>
      <strong className="sl-face__title">{title}</strong>
      {parts.length ? (
        <ul className="sl-parts">
          {parts.slice(0, parts.length > max ? max - 1 : max).map((part, i) => (
            <li key={i} className={part.written ? "is-written" : ""}>
              <i>{part.written ? <Check size={11} strokeWidth={3} /> : null}</i>
              <span>{part.title}</span>
            </li>
          ))}
          {parts.length > max ? <li className="is-more">and {parts.length - max + 1} more</li> : null}
        </ul>
      ) : node.data.body.trim() ? (
        <p className="sl-face__text">{prose(node.data.body)}</p>
      ) : (
        <Hint node={node} />
      )}
    </>
  );
}

function Treatment({ node, title }) {
  const text = prose(node.data.body, 520);
  return (
    <>
      <Tag node={node} />
      <strong className="sl-face__title">{title}</strong>
      {text ? <p className="sl-face__lead">{text}</p> : <Hint node={node} />}
    </>
  );
}

function Note({ node, title }) {
  return (
    <>
      <strong className="sl-face__title">{title}</strong>
      <p className="sl-face__text">{prose(node.data.body, 300) || NODE_TYPES.note.hint}</p>
      <Status node={node} />
    </>
  );
}

function Script({ node, title, small }) {
  const { scenes } = node.data;
  const max = small ? 3 : 7;
  const shown = scenes.slice(0, scenes.length > max ? max - 1 : max);
  return (
    <>
      <Tag node={node}>{scenes.length ? <span className="sl-face__n">{scenes.length} scene{scenes.length === 1 ? "" : "s"}</span> : null}</Tag>
      <strong className="sl-face__title">{title}</strong>
      {scenes.length ? (
        <ol className="sl-slugs">
          {shown.map((scene, i) => (
            <li key={scene.id}>
              <i>{i + 1}</i>
              <span>{scene.heading || "Untitled scene"}</span>
            </li>
          ))}
          {scenes.length > max ? <li className="is-more">and {scenes.length - max + 1} more</li> : null}
        </ol>
      ) : node.data.body.trim() ? (
        <p className="sl-face__text">{prose(node.data.body)}</p>
      ) : (
        <Hint node={node} />
      )}
    </>
  );
}

const PORTRAIT = { w: 184, h: 204 };
function Character({ node, title, pic, projectId, small }) {
  const look = prose(node.data.look || node.data.description, 200);
  const box = small ? { w: 112, h: SMALL.h } : PORTRAIT;
  return (
    <>
      <div className="sl-face__pic">
        {pic ? <Pic projectId={projectId} assetId={pic.assetId} cover={pic.cover} person={!pic.from} {...box} /> : <b className="sl-face__letter">{(title.replace(/^(the|a|an)\s+/i, "").match(/[\p{L}\p{N}]/u) || ["?"])[0].toUpperCase()}</b>}
      </div>
      <div className="sl-face__name">
        <strong className="sl-face__title">{title}</strong>
        <span className="sl-face__sub">{node.data.role || (look ? "" : "No look written yet")}</span>
        {small || !node.data.role ? <p className="sl-face__text">{look}</p> : null}
        <Status node={node} />
      </div>
    </>
  );
}

function Location({ node, title, pic, projectId, small, versions, onVersion }) {
  const look = prose(node.data.look || node.data.description, 260);
  const count = node.data.refAssetIds.length;
  const box = small ? SMALL : { w: 292, h: 158 };
  return (
    <>
      <div className={`sl-face__pic${pic ? "" : " is-words"}`}>
        {pic ? <Pic projectId={projectId} assetId={pic.assetId} cover={pic.cover} {...box} /> : <p className="sl-face__text">{look || "No look written yet"}</p>}
        {pic && count > 1 ? (
          <span className="sl-face__count">
            <Images size={11} /> {count}
          </span>
        ) : null}
      </div>
      <div className="sl-face__name">
        <strong className="sl-face__title">
          <TypeIcon type="location" size={13} />
          <span>{title}</span>
        </strong>
        {versions?.length > 1 && !small ? (
          <span className="sl-versions nodrag" role="group" aria-label="Versions">
            {versions.map((v) => (
              <button key={v.id} type="button" className={v.id === node.id ? "is-on" : ""} aria-pressed={v.id === node.id} onClick={(e) => onVersion(e, v.id)}>
                {v.label}
              </button>
            ))}
          </span>
        ) : (
          <span className="sl-face__sub">{pic?.from ? `Seen in ${pic.from}` : pic ? look : ""}</span>
        )}
        <Status node={node} />
      </div>
    </>
  );
}

function Style({ node, title, projectId, small }) {
  const refs = node.data.refAssetIds.slice(0, 3);
  const text = prose(node.data.look || node.data.description, small ? 160 : 340);
  return (
    <>
      <Tag node={node} />
      <strong className="sl-face__title">{title}</strong>
      {refs.length && !small ? (
        <div className="sl-swatch">
          {refs.map((id) => (
            <Pic key={id} projectId={projectId} assetId={id} w={84} h={64} />
          ))}
        </div>
      ) : null}
      {text ? <p className="sl-face__text">{text}</p> : <Hint node={node} />}
    </>
  );
}

/** The frame of picture `i` in a collage 348 wide: a grid of six, or one large beside two. */
function collageCell(i, of, h) {
  if (of >= 6) return { w: 116, h: h / 2 };
  if (of >= 3) return i ? { w: 116, h: h / 2 } : { w: 232, h };
  return { w: 348 / of, h };
}

function Moodboard({ node, title, projectId, small }) {
  const { assetIds, note } = node.data;
  const shown = assetIds.slice(0, assetIds.length >= 6 ? 6 : assetIds.length >= 3 ? 3 : assetIds.length);
  return (
    <>
      {shown.length ? (
        <div className={`sl-collage is-${shown.length}`}>
          {shown.map((id, i) => (
            <Pic key={id} projectId={projectId} assetId={id} {...collageCell(i, shown.length, small ? 104 : 200)} />
          ))}
        </div>
      ) : (
        <div className="sl-collage is-empty">
          <span>Drop pictures here</span>
          <span />
          <span />
        </div>
      )}
      <div className="sl-face__name">
        <strong className="sl-face__title">
          <TypeIcon type="moodboard" size={13} />
          <span>{title}</span>
        </strong>
        <span className="sl-face__sub">{assetIds.length ? `${assetIds.length} picture${assetIds.length === 1 ? "" : "s"}` : prose(note, 90) || "Reference pictures side by side"}</span>
        <Status node={node} />
      </div>
    </>
  );
}

function Storyboard({ node, title, projectId, small, stale, cast }) {
  const film = filmStrip(node);
  const { shots } = node.data;
  const framed = shots.filter((s) => s.frameAssetId).length;
  // Small: two rows of wide frames, or one row of tall ones.
  const tall = film.w < film.h * 1.2;
  const cell = small ? { w: tall ? Math.round((86 * film.w) / film.h) : 80, h: tall ? 86 : Math.round((80 * film.h) / film.w) } : { w: film.w, h: film.h };
  const shown = shots.slice(0, small ? Math.floor(258 / (cell.w + 6)) * (tall ? 1 : 2) : film.shown);
  const facts = [`${shots.length} shot${shots.length === 1 ? "" : "s"}`, formatSeconds(runtime(node)), framed < shots.length ? `${framed} drawn` : ""].filter(Boolean).join(" · ");
  return (
    <>
      <div className="sl-face__tag">
        <TypeIcon type="storyboard" size={13} />
        <span>Storyboard</span>
        {shots.length ? <span className="sl-face__n">{facts}</span> : null}
        <Status node={node} />
      </div>
      <strong className="sl-face__title">{title}</strong>
      <div className="sl-film">
        {shown.length ? (
          <div className="sl-film__frames">
            {shown.map((shot, i) => (
              <span key={shot.id} className="sl-film__frame" style={{ width: cell.w, height: cell.h }}>
                {shot.frameAssetId ? <Pic projectId={projectId} assetId={shot.frameAssetId} {...cell} /> : <b>{i + 1}</b>}
                {i === shown.length - 1 && shots.length > shown.length ? <em>+{shots.length - shown.length}</em> : null}
              </span>
            ))}
          </div>
        ) : (
          <p className="sl-face__hint">No shots yet. Open it to add the first.</p>
        )}
      </div>
      {small ? null : (
        <div className="sl-film__foot">
          {cast.length ? (
            <span className="sl-heads">
              {cast.slice(0, 8).map((c) => (
                <span key={c.id} title={c.title}>
                  {c.pic ? <Pic projectId={projectId} assetId={c.pic.assetId} cover={c.pic.cover} person={!c.pic.from} w={26} h={26} /> : c.title[0]}
                </span>
              ))}
              {cast.length > 8 ? <em>+{cast.length - 8}</em> : null}
            </span>
          ) : null}
          {stale ? <span className="sl-state is-stale">{stale} to refresh</span> : null}
        </div>
      )}
    </>
  );
}

const FACES = { brief: Brief, strategy: Strategy, treatment: Treatment, note: Note, script: Script, character: Character, location: Location, style: Style, moodboard: Moodboard, storyboard: Storyboard };

/** One card's face, at its own size. */
export function Face(props) {
  const Body = FACES[props.node.type] || Note;
  const size = props.small ? SMALL : cardSize(props.node);
  return (
    <div className={`sl-face is-${props.node.type}${props.small ? " is-small" : ""}`} style={{ width: size.w, height: size.h }}>
      <Body {...props} />
    </div>
  );
}

/** A folded group: what is in it, as a stack of its pictures. */
export function Stack({ group, projectId, pics, onOpen }) {
  const shown = group.cards.map((c) => pics.get(c.id)).filter(Boolean).slice(0, 4);
  return (
    <button type="button" className="sl-stack" onClick={onOpen} title={`Open ${group.name}`}>
      <span className={`sl-stack__pics is-${shown.length}`}>
        {shown.map((pic, i) => (
          <Pic key={i} projectId={projectId} assetId={pic.assetId} cover={pic.cover} person={group.sectionId === "cast" && !pic.from} w={140} h={shown.length > 2 ? 72 : 146} />
        ))}
        {shown.length ? null : group.cards.slice(0, 4).map((c) => <Fragment key={c.id}><span className="sl-stack__word">{c.short}</span></Fragment>)}
      </span>
      <span className="sl-stack__foot">Show all {group.count}</span>
    </button>
  );
}
