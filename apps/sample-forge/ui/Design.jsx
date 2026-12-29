// Forge 2's Design panel: every decision the generator makes, shown and
// editable. A locked row keeps its value on Generate; an unlocked one is
// drawn again from the style and the references. The dice on a row re-roll
// that part alone (and the parts drawn from it), holding everything else.
// Changing a value locks its row, since it's now the person's choice.

import { useMemo, useState } from "react";
import { CircleAlert, CircleCheck, Dices, LoaderCircle, Lock, LockOpen, Plus, X } from "lucide-react";
import {
  CHARACTERS,
  CHARACTER_IDS,
  GROOVES,
  GROOVE_IDS,
  PROGRESSIONS,
  SCALES,
  SCALE_IDS,
  STYLES,
  STYLE_IDS,
  TECHNIQUES,
  TECHNIQUE_IDS,
  pcName,
  prefersFlats
} from "../lib/theory/index.js";
import { BAR_CHOICES, MAX_SECONDS, MAX_TEMPO, MIN_TEMPO, chordNames, theoryCheck } from "../lib/engine/forge.js";
import { formatTime } from "../lib/engine/recipe.js";

const pct = (v) => `${Math.round(v * 100)}%`;
const PCS = Array.from({ length: 12 }, (_, i) => i);
const sectionValue = (s) => (s ? `${s.start}-${s.end}` : "auto");

function Row({ label, part, hint, locks, onLock, onDice, busy, children }) {
  const locked = locks[part] === true;
  return (
    <div className={`sf-row ${locked ? "is-locked" : ""}`}>
      <div className="sf-row__head">
        <span title={hint}>{label}</span>
        <span className="sf-row__tools">
          <button
            type="button"
            className={`sf-lock ${locked ? "is-locked" : ""}`}
            aria-pressed={locked}
            aria-label={locked ? `Unlock ${label}` : `Lock ${label}`}
            title={locked ? "Locked: Generate keeps it" : "Unlocked: Generate may change it"}
            onClick={() => onLock(part)}
          >
            {locked ? <Lock size={13} /> : <LockOpen size={13} />}
          </button>
          {onDice ? (
            <button type="button" className="sf-dice" disabled={busy} aria-label={`Re-roll ${label}`} title={`Re-roll only the ${label.toLowerCase()}`} onClick={() => onDice(part)}>
              <Dices size={13} />
            </button>
          ) : null}
        </span>
      </div>
      {children}
    </div>
  );
}

function TempoInput({ value, onCommit }) {
  const [draft, setDraft] = useState(null);
  return (
    <input
      className="sf-input sf-input--num"
      type="number"
      min={MIN_TEMPO}
      max={MAX_TEMPO}
      step={1}
      value={draft ?? (value ? Math.round(value * 10) / 10 : "")}
      placeholder="auto"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== "" && Number.isFinite(Number(draft))) onCommit(Math.min(MAX_TEMPO, Math.max(MIN_TEMPO, Number(draft))));
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setDraft(null);
      }}
      aria-label="Tempo in BPM"
    />
  );
}

/**
 * design: the values on show (the last sample's, with the person's edits).
 * locks: { [part]: true }. recipe: the current Forge 2 recipe, if any.
 * refs: the ready references. onDesign(patch, lockParts), onLock(part),
 * onDice(part), onGenerate().
 */
export default function Design({ design, locks, recipe, refs, busy, canGenerate, onDesign, onLock, onDice, onGenerate }) {
  const style = STYLES[design.style] || STYLES.source;
  const key = design.key;
  const flats = key ? prefersFlats(key.tonic, SCALES[key.scale]?.family) : false;
  const chords = useMemo(() => (recipe ? chordNames(recipe) : []), [recipe]);
  const dice = recipe ? onDice : null;
  const rowProps = { locks, onLock, onDice: dice, busy };
  const layers = design.layers || [];
  const refById = new Map(refs.map((r) => [r.id, r]));
  const tempo = design.tempo || recipe?.tempo || 0;
  const setLayers = (next) => onDesign({ layers: next }, ["layers"]);
  const hits = recipe ? recipe.layers.reduce((n, l) => n + (l.steps || []).filter((s) => s && !s.drop).length, 0) : 0;

  return (
    <div className="sf-design">
      <label className="sf-field">
        <span className="sf-field__row">
          <span>Style</span>
        </span>
        <select className="sf-input" value={design.style || "source"} onChange={(e) => onDesign({ style: e.target.value }, [])}>
          {STYLE_IDS.map((id) => (
            <option key={id} value={id}>
              {STYLES[id].label}
            </option>
          ))}
        </select>
        <small className="sf-blurb">{style.blurb}</small>
      </label>

      <Row label="Key" part="key" hint="The key every layer is moved into" {...rowProps}>
        <div className="sf-pair">
          <select className="sf-input" value={key ? key.tonic : ""} onChange={(e) => onDesign({ key: { tonic: Number(e.target.value), scale: key?.scale || "minor" } }, ["key"])} aria-label="Tonic">
            {!key ? <option value="">From the source</option> : null}
            {PCS.map((pc) => (
              <option key={pc} value={pc}>
                {pcName(pc, flats)}
              </option>
            ))}
          </select>
          <select className="sf-input" value={key ? key.scale : ""} onChange={(e) => onDesign({ key: { tonic: key?.tonic ?? 0, scale: e.target.value } }, ["key"])} aria-label="Scale">
            {!key ? <option value="">—</option> : null}
            {SCALE_IDS.map((id) => (
              <option key={id} value={id} title={SCALES[id].blurb}>
                {SCALES[id].label}
              </option>
            ))}
          </select>
        </div>
      </Row>

      <Row label="Chords" part="progression" hint="The progression, one chord per bar or half bar" {...rowProps}>
        <select
          className="sf-input"
          value={design.progression?.id || ""}
          onChange={(e) => onDesign({ progression: e.target.value === "generated" ? design.progression : { id: e.target.value } }, ["progression"])}
          aria-label="Progression"
        >
          {!design.progression ? <option value="">Chosen on Generate</option> : null}
          <option value="follow">From the source (its own chords)</option>
          {design.progression?.id === "generated" ? <option value="generated">Generated: {design.progression.romans.join("–")}</option> : null}
          {["major", "minor"].map((family) => (
            <optgroup key={family} label={family === "major" ? "Major" : "Minor"}>
              {PROGRESSIONS.filter((p) => p.family === family).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        {chords.length ? (
          <div className="sf-chords" aria-label="Chords bar by bar">
            {chords.map((c, i) => (
              <span key={i} className="sf-chord" title={c.fn ? { T: "Tonic", PD: "Predominant", D: "Dominant" }[c.fn] : undefined}>
                <strong>{c.name}</strong>
                <small>{c.roman}</small>
              </span>
            ))}
          </div>
        ) : null}
      </Row>

      <div className="sf-pair">
        <Row label="Tempo" part="tempo" hint="Beats per minute; slices retrigger on the grid, so nothing is stretched" {...rowProps}>
          <span className="sf-inline">
            <TempoInput value={design.tempo} onCommit={(v) => onDesign({ tempo: v }, ["tempo"])} />
            <small>BPM</small>
          </span>
        </Row>
        <Row label="Length" part="bars" hint="Whole bars, so the loop lands on the downbeat" {...rowProps} onDice={null}>
          <div className="sf-chips" role="radiogroup" aria-label="Length in bars">
            {BAR_CHOICES.map((b) => {
              const seconds = tempo ? (b * 240) / tempo : 0;
              const tooLong = seconds > MAX_SECONDS;
              return (
                <button
                  key={b}
                  type="button"
                  role="radio"
                  aria-checked={design.bars === b}
                  className={`sf-chip is-small ${design.bars === b ? "is-on" : ""}`}
                  disabled={tooLong}
                  title={seconds ? `${seconds.toFixed(1)} s at ${Math.round(tempo)} BPM` : undefined}
                  onClick={() => onDesign({ bars: b }, ["bars"])}
                >
                  {b}
                </button>
              );
            })}
          </div>
        </Row>
      </div>

      <Row label="Groove" part="groove" hint="Swing, accents and micro-timing" {...rowProps}>
        <select
          className="sf-input"
          value={design.groove?.id || ""}
          onChange={(e) => onDesign({ groove: { id: e.target.value, swing: GROOVES[e.target.value].swing, humanize: design.groove?.humanize ?? 0.1 } }, ["groove"])}
          aria-label="Groove"
        >
          {!design.groove ? <option value="">Chosen on Generate</option> : null}
          {GROOVE_IDS.map((id) => (
            <option key={id} value={id}>
              {GROOVES[id].label}
            </option>
          ))}
        </select>
        {design.groove ? (
          <div className="sf-pair">
            <label className="sf-field">
              <span className="sf-field__row">
                <span>Swing</span>
                <output>{pct(design.groove.swing)}</output>
              </span>
              <input type="range" min={0.5} max={0.75} step={0.01} value={design.groove.swing} onChange={(e) => onDesign({ groove: { ...design.groove, swing: Number(e.target.value) } }, ["groove"])} />
            </label>
            <label className="sf-field">
              <span className="sf-field__row">
                <span>Humanise</span>
                <output>{pct(design.groove.humanize)}</output>
              </span>
              <input type="range" min={0} max={1} step={0.05} value={design.groove.humanize} onChange={(e) => onDesign({ groove: { ...design.groove, humanize: Number(e.target.value) } }, ["groove"])} />
            </label>
          </div>
        ) : null}
      </Row>

      <Row label="Layers" part="layers" hint="What each layer does, and which reference and section it cuts from" {...rowProps}>
        {layers.length ? (
          <ul className="sf-layer-design">
            {layers.map((layer, i) => {
              const ref = refById.get(layer.ref);
              const segments = ref?.analysis?.segments || [];
              const change = (patch) => setLayers(layers.map((l, j) => (j === i ? { ...l, ...patch } : l)));
              return (
                <li key={i}>
                  <select className="sf-input" value={layer.technique} onChange={(e) => change({ technique: e.target.value })} aria-label={`Layer ${i + 1} technique`} title={TECHNIQUES[layer.technique]?.blurb}>
                    {TECHNIQUE_IDS.map((id) => (
                      <option key={id} value={id}>
                        {TECHNIQUES[id].label}
                      </option>
                    ))}
                  </select>
                  <select className="sf-input" value={layer.ref} onChange={(e) => change({ ref: e.target.value, section: null })} aria-label={`Layer ${i + 1} reference`}>
                    {!ref ? <option value={layer.ref}>(not loaded)</option> : null}
                    {refs.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                  <select
                    className="sf-input"
                    value={sectionValue(layer.section)}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === "auto") return change({ section: null });
                      const [start, end] = v.split("-").map(Number);
                      change({ section: { start, end } });
                    }}
                    aria-label={`Layer ${i + 1} section`}
                  >
                    <option value="auto">Best section</option>
                    {layer.section && !segments.some((g) => sectionValue(g) === sectionValue(layer.section)) ? (
                      <option value={sectionValue(layer.section)}>
                        {formatTime(layer.section.start)}–{formatTime(layer.section.end)}
                      </option>
                    ) : null}
                    {segments.map((g) => (
                      <option key={sectionValue(g)} value={sectionValue(g)}>
                        {g.label} · {formatTime(g.start)}–{formatTime(g.end)} · {g.energy}
                      </option>
                    ))}
                  </select>
                  <button type="button" className="sf-icon is-quiet" disabled={layers.length <= 1} onClick={() => setLayers(layers.filter((_, j) => j !== i))} aria-label={`Remove layer ${i + 1}`}>
                    <X size={14} />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <small className="sf-blurb">The style's layers ({style.layers.map((t) => TECHNIQUES[t].label).join(", ")}), chosen on Generate.</small>
        )}
        {layers.length && layers.length < 3 && refs.length ? (
          <button type="button" className="sf-link" onClick={() => setLayers([...layers, { technique: "texture", ref: refs[0].id, section: null }])}>
            <Plus size={12} /> Add a layer
          </button>
        ) : null}
      </Row>

      <div className="sf-pair">
        <Row label="Pattern" part="rhythm" hint="Where each layer hits, on the groove and the phrase form" {...rowProps}>
          <small className="sf-blurb">{recipe ? `${hits} hits over ${recipe.bars} bar${recipe.bars === 1 ? "" : "s"}` : "Drawn on Generate"}</small>
        </Row>
        <Row label="Cuts" part="slices" hint="Which slice each hit plays, fitted to its chord" {...rowProps}>
          <small className="sf-blurb">{recipe ? "Fitted to the chords" : "Drawn on Generate"}</small>
        </Row>
      </div>

      <Row label="Character" part="character" hint="The colour: effects only, never the pattern" {...rowProps}>
        <div className="sf-chips" role="radiogroup" aria-label="Character">
          {CHARACTER_IDS.map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={design.character?.id === id}
              className={`sf-chip is-small ${design.character?.id === id ? "is-on" : ""}`}
              title={CHARACTERS[id].blurb}
              onClick={() => onDesign({ character: { id, amount: design.character?.amount ?? 0.5 } }, ["character"])}
            >
              {CHARACTERS[id].label}
            </button>
          ))}
        </div>
        {design.character ? (
          <label className="sf-field">
            <span className="sf-field__row">
              <span>Amount</span>
              <output>{pct(design.character.amount)}</output>
            </span>
            <input type="range" min={0} max={1} step={0.05} value={design.character.amount} onChange={(e) => onDesign({ character: { ...design.character, amount: Number(e.target.value) } }, ["character"])} />
          </label>
        ) : null}
      </Row>

      <Row label="Strictness" part="strictness" hint="How hard the theory rules hold: free lets more clashes and surprises through" {...rowProps} onDice={null}>
        <label className="sf-field">
          <span className="sf-field__row">
            <span>Free</span>
            <output>{design.strictness === undefined ? "style default" : pct(design.strictness)}</output>
            <span>Strict</span>
          </span>
          <input type="range" min={0} max={1} step={0.05} value={design.strictness ?? style.strictness ?? 0.7} onChange={(e) => onDesign({ strictness: Number(e.target.value) }, ["strictness"])} aria-label="Strictness" />
        </label>
      </Row>

      <button type="button" className="core-button is-primary sf-go" onClick={onGenerate} disabled={busy || !canGenerate}>
        {busy ? <LoaderCircle size={18} className="sf-spin" /> : <Dices size={18} />}
        {busy ? "Generating…" : "Generate"}
        <kbd>G</kbd>
      </button>
    </div>
  );
}

/** The ruleset's verdict on a Forge 2 sample: the same check the generator optimised. */
export function TheoryCheck({ recipe }) {
  const check = useMemo(() => theoryCheck(recipe), [recipe]);
  const judged = check.rules.filter((r) => r.score !== null);
  const failing = judged.filter((r) => !r.pass).length;
  return (
    <details className="sf-check">
      <summary>
        Theory check <strong>{pct(check.score)}</strong>
        <span className={failing ? "is-warn" : "is-ok"}>{failing ? `${failing} rule${failing === 1 ? "" : "s"} bent` : "every rule holds"}</span>
      </summary>
      <ul>
        {judged.map((r) => (
          <li key={r.id} className={r.pass ? "is-ok" : "is-warn"} title={r.explain}>
            {r.pass ? <CircleCheck size={14} /> : <CircleAlert size={14} />}
            <strong>{r.label}</strong>
            <span>{r.detail}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
