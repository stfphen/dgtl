// Culture Engine — importing a design system as a desk (Settings), and adding
// source packs to a desk (Sources).
//
//   1. Start from token files (CSS or JSON), a copy of an existing desk, or blank.
//   2. The server reads the tokens and guesses each role the graphics need;
//      every guess is a field here to correct.
//   3. Preview draws three sample graphics in the draft brand and says what
//      will fall back (a font that is not loaded, an accent too pale for text).
//   4. Pick the starter source packs (the ones matching the lane are ticked).
//   5. Import: the desk is saved, off, ready to switch on.

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Upload } from "lucide-react";
import { api, q } from "./api.js";

const COLOR_ROLES = [
  ["background", "Ground", "The page every graphic sits on."],
  ["surfaceRaised", "Raised surface", "Panels and slide numbers."],
  ["line", "Hairline", "Rules between header, copy and footer."],
  ["text", "Text", "Headlines and body copy."],
  ["textMuted", "Muted text", "Sources, credits, the follow line."],
  ["accent", "Accent (text)", "The headline's accent word and the kicker. Needs 4.5:1 on the ground."],
  ["rule", "Accent (fill)", "The rule under a take. May be brighter than the text accent."]
];
const WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900];

// A neutral start: nobody's brand.
const BLANK = {
  name: "",
  handle: "",
  logoText: "",
  logoPath: "",
  scheme: "dark",
  vignette: false,
  colors: { background: "#0E0E10", surfaceRaised: "#1C1C1F", line: "#2A2A2E", text: "#F5F5F5", textMuted: "#A3A3AA", accent: "#7DB4FF", rule: "#7DB4FF" },
  type: {
    display: { family: "Manrope", weight: 800, tracking: -0.025, leading: 1.06, case: "as_is" },
    body: { family: "Manrope", weight: 500, strong: 600 },
    label: { family: "Manrope", weight: 700, tracking: 0.15, case: "upper" },
    number: { family: "Manrope", weight: 800 },
    maxWeight: 900
  },
  lane: "",
  audience: "",
  voice: "",
  sourcePacks: []
};

const asForm = (draft) => ({
  ...BLANK,
  ...draft,
  colors: { ...BLANK.colors, ...(draft.colors || {}) },
  type: {
    display: { ...BLANK.type.display, ...(draft.type?.display || {}) },
    body: { ...BLANK.type.body, ...(draft.type?.body || {}) },
    label: { ...BLANK.type.label, ...(draft.type?.label || {}) },
    number: { ...BLANK.type.number, ...(draft.type?.number || {}) },
    // The form has no fields for it, but an edit must not drop it (a pack's italic close).
    ...(draft.type?.emphasis ? { emphasis: { ...draft.type.emphasis } } : {}),
    maxWeight: draft.type?.maxWeight ?? BLANK.type.maxWeight
  },
  lane: Array.isArray(draft.lane) ? draft.lane.join("\n") : draft.lane || "",
  sourcePacks: draft.sourcePacks || []
});

const forServer = (form) => ({ ...form, lane: form.lane.split("\n").map((l) => l.trim()).filter(Boolean) });
const hex = (value) => (/^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : "#000000");
const readText = (file) => file.text();
const readData = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });

function Swatch({ role, label, hint, value, onChange }) {
  return (
    <label className="culture-swatch" title={hint}>
      <span>{label}</span>
      <span className="culture-swatch__inputs">
        <input type="color" aria-label={`${label} colour`} value={hex(value)} onChange={(e) => onChange(role, e.target.value.toUpperCase())} />
        <input type="text" aria-label={`${label} hex`} value={value} maxLength={7} onChange={(e) => onChange(role, e.target.value.trim())} />
      </span>
    </label>
  );
}

function TypeRole({ label, spec, onChange, fields }) {
  return (
    <fieldset className="culture-typerole">
      <legend>{label}</legend>
      <label>Family<input list="culture-font-families" value={spec.family} onChange={(e) => onChange({ ...spec, family: e.target.value })} /></label>
      <label>Weight
        <select value={spec.weight} onChange={(e) => onChange({ ...spec, weight: Number(e.target.value) })}>
          {WEIGHTS.map((w) => <option key={w} value={w}>{w}</option>)}
        </select>
      </label>
      {fields.includes("strong") ? (
        <label>Emphasis
          <select value={spec.strong} onChange={(e) => onChange({ ...spec, strong: Number(e.target.value) })}>
            {WEIGHTS.map((w) => <option key={w} value={w}>{w}</option>)}
          </select>
        </label>
      ) : null}
      {fields.includes("tracking") ? (
        <label>Tracking (em)<input type="number" step="0.005" min="-0.1" max="0.4" value={spec.tracking} onChange={(e) => onChange({ ...spec, tracking: Number(e.target.value) })} /></label>
      ) : null}
      {fields.includes("case") ? (
        <label>Case
          <select value={spec.case} onChange={(e) => onChange({ ...spec, case: e.target.value })}>
            <option value="as_is">As written</option>
            <option value="upper">Capitals</option>
          </select>
        </label>
      ) : null}
    </fieldset>
  );
}

function ImportForm({ initial, origin, packs, fonts, fontsDir, onRefreshFonts, onDone, onCancel, setNotice }) {
  const [form, setForm] = useState(() => asForm(initial));
  const [files, setFiles] = useState(origin?.files || []);
  const [logo, setLogo] = useState(null);
  const [notes, setNotes] = useState(origin?.notes || []);
  const [found, setFound] = useState(origin?.found || null);
  const [preview, setPreview] = useState(null);
  const [packsTouched, setPacksTouched] = useState(Boolean(initial.id) || (initial.sourcePacks || []).length > 0);
  const [busy, setBusy] = useState("");
  const editing = Boolean(initial.id);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setColor = (role, value) => setForm((f) => ({ ...f, colors: { ...f.colors, [role]: value } }));
  const setType = (role, value) => setForm((f) => ({ ...f, type: { ...f.type, [role]: value } }));

  const runPreview = useCallback(async (current = form, currentLogo = logo) => {
    setBusy("preview");
    try {
      const result = await api("/api/design-systems/preview", { method: "POST", body: JSON.stringify({ draft: forServer(current), logo: currentLogo }) });
      setPreview(result);
      if (result.logoPath && currentLogo) {
        // The logo is stored now: later previews and the import use its path.
        setLogo(null);
        setForm((f) => ({ ...f, logoPath: result.logoPath }));
      }
      if (!packsTouched) setForm((f) => ({ ...f, sourcePacks: result.packs.filter((p) => p.recommended).map((p) => p.key) }));
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setBusy("");
    }
  }, [form, logo, packsTouched, setNotice]);

  // Preview once on open, so a copied desk or parsed tokens show at once.
  useEffect(() => {
    runPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function parse(list, scheme) {
    setBusy("parse");
    try {
      const result = await api("/api/design-systems/parse", { method: "POST", body: JSON.stringify({ files: list, scheme }) });
      const next = asForm({ ...forServer(form), ...result.draft, name: form.name, handle: form.handle, logoText: form.logoText, logoPath: form.logoPath, lane: form.lane, audience: form.audience, voice: form.voice, sourcePacks: form.sourcePacks, id: form.id });
      setForm(next);
      setNotes(result.draft.notes || []);
      setFound(result.found);
      await runPreview(next);
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setBusy("");
    }
  }

  async function pickTokens(event) {
    const chosen = [...event.target.files];
    event.target.value = "";
    if (!chosen.length) return;
    const list = await Promise.all(chosen.map(async (file) => ({ name: file.name, text: await readText(file) })));
    setFiles(list);
    await parse(list, undefined);
  }

  async function pickLogo(event) {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    if (!/\.(svg|png)$/i.test(file.name)) {
      setNotice({ tone: "error", text: "A logo is an SVG or a PNG." });
      return;
    }
    const next = { name: file.name, data: await readData(file) };
    setLogo(next);
    await runPreview(form, next);
  }

  function switchScheme(scheme) {
    set({ scheme });
    // Token files usually define both schemes: read them again for this one.
    if (files.length) parse(files, scheme);
  }

  async function submit(event) {
    event.preventDefault();
    setBusy("import");
    try {
      const result = await api("/api/design-systems", {
        method: "POST",
        body: JSON.stringify({ draft: forServer(form), logo, replace: editing, origin: { files: files.map((f) => f.name) } })
      });
      onDone(result);
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setBusy("");
    }
  }

  const togglePack = (key, on) => {
    setPacksTouched(true);
    setForm((f) => ({ ...f, sourcePacks: on ? [...f.sourcePacks, key] : f.sourcePacks.filter((k) => k !== key) }));
  };
  const ranked = preview?.packs || packs.map((p) => ({ ...p, score: 0, recommended: false }));

  return (
    <form className="core-card__body core-form culture-import" onSubmit={submit}>
      <datalist id="culture-font-families">
        {fonts.map((f) => <option key={f.family} value={f.family}>{f.weights.join(" · ")}</option>)}
      </datalist>

      <p className="culture-label">Tokens</p>
      <div className="culture-toolbar">
        <label className="core-button culture-file">
          <Upload size={14} aria-hidden /> {files.length ? "Read other token files" : "Read token files"}
          <input type="file" accept=".css,.scss,.less,.json,.tokens,text/css,application/json" multiple onChange={pickTokens} />
        </label>
        <span className="culture-dim">
          {found
            ? `${files.map((f) => f.name).join(", ")}: ${found.colors} colours${found.fonts.length ? `, ${found.fonts.join(", ")}` : ""}${found.weights.length ? `, weights ${found.weights.join("/")}` : ""}.`
            : "CSS custom properties, Sass or Less variables, or JSON design tokens. Optional: every field below can be set by hand."}
        </span>
      </div>
      {notes.length ? <ul className="culture-notes">{notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}

      <div className="core-form__row">
        <label>Desk name<input required maxLength={60} value={form.name} disabled={editing} onChange={(e) => set({ name: e.target.value })} placeholder="Acme Studio" /></label>
        <label>Handle<input maxLength={60} value={form.handle} onChange={(e) => set({ handle: e.target.value })} placeholder="@acme or acme.com" /></label>
      </div>
      <div className="core-form__row">
        <div className="culture-field">
          <span>Logo (SVG or PNG)</span>
          <span className="culture-toolbar">
            <label className="core-button culture-file">
              <Upload size={14} aria-hidden /> {logo ? logo.name : form.logoPath ? "Replace logo" : "Choose logo"}
              <input type="file" accept=".svg,.png,image/svg+xml,image/png" onChange={pickLogo} />
            </label>
            {form.logoPath || logo ? <button type="button" className="core-button is-ghost" onClick={() => { setLogo(null); set({ logoPath: "" }); }}>Use text</button> : null}
          </span>
        </div>
        <label>Text logo (when there is no file)<input maxLength={40} value={form.logoText} onChange={(e) => set({ logoText: e.target.value })} placeholder={form.name.toLowerCase()} /></label>
      </div>

      <p className="culture-label">Colour</p>
      <div className="culture-toolbar">
        <span className="culture-inline">
          Ground
          <select value={form.scheme} onChange={(e) => switchScheme(e.target.value)}>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </span>
        <label className="culture-inline"><input type="checkbox" checked={form.vignette} onChange={(e) => set({ vignette: e.target.checked })} /> Soft vignette behind the copy</label>
      </div>
      <div className="culture-swatches">
        {COLOR_ROLES.map(([role, label, hint]) => <Swatch key={role} role={role} label={label} hint={hint} value={form.colors[role]} onChange={setColor} />)}
      </div>

      <p className="culture-label">Type</p>
      <div className="culture-types">
        <TypeRole label="Headlines" spec={form.type.display} fields={["tracking", "case"]} onChange={(v) => setType("display", v)} />
        <TypeRole label="Body" spec={form.type.body} fields={["strong"]} onChange={(v) => setType("body", v)} />
        <TypeRole label="Labels" spec={form.type.label} fields={["tracking", "case"]} onChange={(v) => setType("label", v)} />
        <TypeRole label="Numbers" spec={form.type.number} fields={[]} onChange={(v) => setType("number", v)} />
      </div>
      <div className="culture-toolbar">
        <span className="culture-inline">
          Heaviest weight allowed
          <select value={form.type.maxWeight} onChange={(e) => set({ type: { ...form.type, maxWeight: Number(e.target.value) } })}>
            {WEIGHTS.map((w) => <option key={w} value={w}>{w}</option>)}
          </select>
        </span>
        <span className="culture-dim">
          Fonts drawn: {fonts.map((f) => f.family).join(", ")}. Add TTF or OTF files to {fontsDir}, then
        </span>
        <button type="button" className="core-button is-ghost" disabled={busy === "fonts"} onClick={async () => { setBusy("fonts"); await onRefreshFonts(); setBusy(""); runPreview(); }}>
          <RefreshCw size={14} aria-hidden /> Refresh fonts
        </button>
      </div>

      <p className="culture-label">Lane</p>
      <label>What the desk covers, one line each<textarea rows={4} value={form.lane} onChange={(e) => set({ lane: e.target.value })} placeholder={"streetwear drops and collabs\nToronto nightlife and events"} /></label>
      <div className="core-form__row">
        <label>Audience<input maxLength={300} value={form.audience} onChange={(e) => set({ audience: e.target.value })} placeholder="Who the posts are for" /></label>
        <label>Voice (optional)<input maxLength={1200} value={form.voice} onChange={(e) => set({ voice: e.target.value })} placeholder="Default: short, plain, sourced" /></label>
      </div>

      <fieldset className="culture-packs">
        <legend>Starter sources <span className="culture-dim">Ticked from the lane (press Preview after editing it); change them freely.</span></legend>
        {ranked.map((p) => (
          <label key={p.key} className={form.sourcePacks.includes(p.key) ? "is-on" : ""}>
            <input type="checkbox" checked={form.sourcePacks.includes(p.key)} onChange={(e) => togglePack(p.key, e.target.checked)} />
            <span><strong>{p.name}</strong>{p.recommended ? <em> · matches the lane</em> : null}</span>
            <small>{p.description}</small>
          </label>
        ))}
      </fieldset>

      <p className="culture-label">Preview</p>
      {preview?.warnings?.length ? <ul className="culture-notes is-warning">{preview.warnings.map((w) => <li key={w}>{w}</li>)}</ul> : null}
      {preview ? (
        <div className="culture-previews">
          {preview.previews.map((src, i) => <img key={i} src={src} alt={`Sample graphic ${i + 1} in the draft brand`} />)}
        </div>
      ) : (
        <p className="culture-dim">{busy === "preview" ? "Drawing…" : "No preview yet."}</p>
      )}

      <div className="core-actions">
        <button type="button" className="core-button" disabled={Boolean(busy)} onClick={() => runPreview()}>{busy === "preview" ? "Drawing…" : "Preview"}</button>
        <button type="submit" className="core-button is-primary" disabled={Boolean(busy) || !form.name.trim()}>{editing ? "Save desk" : "Import desk"}</button>
        <button type="button" className="core-button is-ghost" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/** Settings: the imported desks, and the way to add one. */
export function DesignSystems({ tenants, setNotice, onDesksChanged }) {
  const [library, setLibrary] = useState(null);
  const [editing, setEditing] = useState(null); // { draft, key }
  const [start, setStart] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => setLibrary(await api("/api/design-systems")), []);
  useEffect(() => {
    load().catch((error) => setNotice({ tone: "error", text: error.message }));
  }, [load, setNotice]);

  async function begin(from) {
    setBusy("start");
    try {
      if (!from) setEditing({ draft: BLANK, key: Date.now() });
      else {
        const { draft } = await api(`/api/design-systems/${encodeURIComponent(from)}`);
        setEditing({ draft, key: Date.now() });
      }
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setBusy("");
    }
  }

  async function remove(desk) {
    if (!window.confirm(`Remove the ${desk.name} desk? Its sources, stories and graphics stay in the database, and come back if a desk with the same name is imported again.`)) return;
    setBusy(desk.id);
    try {
      const result = await api(`/api/design-systems/${encodeURIComponent(desk.id)}`, { method: "DELETE" });
      setNotice({ tone: "success", text: `Removed ${desk.name}.` });
      await load();
      onDesksChanged(result.desks);
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setBusy("");
    }
  }

  async function refreshFonts() {
    try {
      const { fonts } = await api("/api/fonts/refresh", { method: "POST", body: "{}" });
      setLibrary((l) => ({ ...l, fonts }));
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    }
  }

  function done(result) {
    const edited = Boolean(editing?.draft?.id);
    setEditing(null);
    setNotice({
      tone: "success",
      text: edited
        ? `Saved ${result.desk.name}. Its graphics redraw in the new look.`
        : `Imported ${result.desk.name}. It is off: switch it on here, then load its starter sources on the Sources tab.`
    });
    load();
    onDesksChanged(result.desks, result.desk.id);
  }

  if (!library) return null;
  return (
    <section className="core-card">
      <header className="core-card__header">
        <div>
          <h2>Design systems</h2>
          <p>Bring another brand in as a desk: its colours, type and logo on every graphic, its lane, and the sources it starts from.</p>
        </div>
      </header>
      {editing ? (
        <ImportForm
          key={editing.key}
          initial={editing.draft}
          packs={library.packs}
          fonts={library.fonts}
          fontsDir={library.fontsDir}
          onRefreshFonts={refreshFonts}
          onDone={done}
          onCancel={() => setEditing(null)}
          setNotice={setNotice}
        />
      ) : (
        <div className="core-card__body culture-stack">
          {library.desks.length ? (
            <ul className="culture-others">
              {library.desks.map((d) => (
                <li key={d.id}>
                  <span>{d.name} <span className="culture-dim">{d.origin?.files?.length ? `from ${d.origin.files.join(", ")}` : "set by hand"}</span></span>
                  <span className="core-actions">
                    <button type="button" className="core-button is-ghost" disabled={Boolean(busy)} onClick={() => begin(d.id)}>Edit</button>
                    <button type="button" className="core-button is-ghost" disabled={Boolean(busy)} onClick={() => remove(d)}>Remove</button>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="culture-muted">No imported desks yet. The Oction and DMTV desks are built in (profiles/).</p>
          )}
          <div className="culture-toolbar">
            <span className="culture-inline">
              Start from
              <select value={start} onChange={(e) => setStart(e.target.value)}>
                <option value="">Token files, or blank</option>
                {tenants.map((t) => <option key={t.id} value={t.id}>A copy of {t.name}</option>)}
              </select>
            </span>
            <button type="button" className="core-button" disabled={busy === "start"} onClick={() => begin(start)}>New desk</button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Sources: add whole packs from the library to this desk. */
export function SourcePacks({ tenantId, enabled, setNotice, onAdded }) {
  const [packs, setPacks] = useState(null);
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api(`/api/source-packs?${q({ tenantId })}`)
      .then((data) => {
        setPacks(data.packs);
        setPicked(data.packs.filter((p) => p.recommended && !p.chosen).map((p) => p.key));
      })
      .catch((error) => setNotice({ tone: "error", text: error.message }));
  }, [tenantId, setNotice]);

  async function add() {
    setBusy(true);
    try {
      const result = await api("/api/sources", { method: "POST", body: JSON.stringify({ tenantId, packs: picked }) });
      setNotice({ tone: "success", text: `Added ${result.added} source${result.added === 1 ? "" : "s"} from ${picked.length} pack${picked.length === 1 ? "" : "s"} (names the desk already had were skipped).` });
      await onAdded();
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setBusy(false);
    }
  }

  if (!packs) return null;
  return (
    <section className="core-card">
      <header className="core-card__header">
        <div><h2>Source packs</h2><p>Groups of checked feeds. The desk's own packs are its starter sources; add others here.</p></div>
      </header>
      <div className="core-card__body core-form">
        <fieldset className="culture-packs">
          {packs.map((p) => (
            <label key={p.key} className={picked.includes(p.key) ? "is-on" : ""}>
              <input type="checkbox" checked={picked.includes(p.key)} onChange={(e) => setPicked((list) => (e.target.checked ? [...list, p.key] : list.filter((k) => k !== p.key)))} />
              <span><strong>{p.name}</strong> <span className="culture-dim">{p.size} sources{p.chosen ? " · a starter pack" : p.recommended ? " · matches the lane" : ""}</span></span>
              <small>{p.description}</small>
            </label>
          ))}
        </fieldset>
        <div className="core-actions">
          <button type="button" className="core-button" disabled={busy || !enabled || !picked.length} onClick={add}>Add {picked.length || ""} pack{picked.length === 1 ? "" : "s"}</button>
        </div>
      </div>
    </section>
  );
}
