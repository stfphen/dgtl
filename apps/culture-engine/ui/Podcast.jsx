"use client";

// Culture Engine — a desk's podcast, from its own stories to a script.
//
//   The show    whose podcast this is, and what it may never say (lib/shows.js)
//   Topics      the desk's stories as leads: read the pages, find more, write the article (lib/research.js)
//   New script  from the show's articles, by the podcast tool
//   Episodes    each script, with what the tool's checks and audit left open
//
// It ends at a script. The voices and the mix are made with the podcast tool, and a
// person listens before anything is public. Long work runs as a job: the page asks
// for it, then looks every two seconds until it is done.

import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, Mic, Search, Square } from "lucide-react";
import { api, q } from "./api.js";

const STAGE = {
  new: ["Lead", "neutral"],
  needs_sources: ["Needs sources", "warning"],
  researched: ["Researched", "info"],
  in_review: ["Article in review", "warning"],
  approved: ["Article approved", "success"],
  in_show: ["In the show", "success"],
  episode: ["In an episode", "neutral"]
};
const TEMPLATE = { story: "Story", breakdown: "Breakdown", briefing: "Briefing" };
const NEXT = { script: "The checks found faults in the script", audit: "Needs an audit", voices: "Script ready for voices", mix: "Ready to mix", listen: "Waiting for a person to listen", published: "Published" };
const JOB_TONE = { waiting: "neutral", working: "info", done: "success", stopped: "neutral", failed: "error" };
const live = (job) => job.state === "waiting" || job.state === "working";
const sourcesRead = (n, need) => (n >= need ? `${plural(n, "source")} read` : `${n} of ${need} sources read`);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

const Link = ({ href, children }) => (
  <a href={href} target="_blank" rel="noreferrer noopener">{children} <ExternalLink size={12} aria-hidden /></a>
);

function ShowForm({ start, deskRules, isNew, busy, onSave, onCancel }) {
  const [form, setForm] = useState({ ...start, rules: (start.rules || []).filter((r) => !deskRules.includes(r)).join("\n") });
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  return (
    <form className="core-form core-card__body" onSubmit={(e) => { e.preventDefault(); onSave({ ...form, rules: form.rules.split("\n") }); }}>
      <div className="core-form__row">
        <label>Show<input required value={form.title} onChange={set("title")} /></label>
        <label>From<input required value={form.publisher} onChange={set("publisher")} /></label>
      </div>
      <label>What it is<input required value={form.about} onChange={set("about")} /></label>
      <label>Description<textarea rows={2} value={form.description} onChange={set("description")} /></label>
      <div className="core-form__row">
        <label>Listeners<input value={form.audience} onChange={set("audience")} /></label>
        <label>Where the sources are <span className="culture-dim">(optional: a site it can name aloud)</span><input value={form.site} placeholder="example.com" onChange={set("site")} /></label>
      </div>
      <label>Voice<textarea rows={3} value={form.voice} onChange={set("voice")} /></label>
      <label>Rules, one a line <span className="culture-dim">(what it may never say{deskRules.length ? `, on top of the desk's ${deskRules.length}, which always apply` : ""})</span><textarea rows={3} value={form.rules} onChange={set("rules")} /></label>
      <label>Disclaimer <span className="culture-dim">(optional: said word for word in every episode and article)</span><textarea rows={2} value={form.disclaimer} onChange={set("disclaimer")} /></label>
      <p className="culture-dim">The hosts are AI voices, and every episode says so. The show, its articles and its scripts stay on this Mac. For a client, get their yes before you make one in their name.</p>
      <div className="core-actions">
        <button className="core-button" disabled={busy}>{isNew ? "Set up the show" : "Save"}</button>
        {onCancel ? <button type="button" className="core-button is-ghost" onClick={onCancel}>Cancel</button> : null}
      </div>
    </form>
  );
}

function Show({ data, deskName, busy, onSave }) {
  const [editing, setEditing] = useState(false);
  const { show, suggested, tool } = data;
  const form = show && !show.own ? show : suggested;
  const why = !tool.ready ? tool.why : data.cannotWrite || data.note;
  return (
    <section className="core-card" aria-label="The show">
      <div className="core-card__header">
        <div>
          <h2>{show ? show.title : `${deskName} has no show yet`}</h2>
          <p>{show ? [show.publisher ? `From ${show.publisher}` : "", show.about, show.rules?.length ? plural(show.rules.length, "rule") : "", show.disclaimer ? "carries a disclaimer" : ""].filter(Boolean).join(" · ") : "Topics and articles work without one. A script needs it."}</p>
        </div>
        {form && tool.ready && !editing && (show || !data.cannotWrite) ? <button type="button" className={`core-button ${show ? "is-ghost" : "is-primary"}`} onClick={() => setEditing(true)}>{show ? "Change" : "Set it up"}</button> : null}
      </div>
      {why ? <p className="core-notice is-warning culture-podcast__why">{why}</p> : null}
      {editing && form ? <ShowForm start={form} deskRules={data.deskRules} isNew={!show} busy={busy} onCancel={() => setEditing(false)} onSave={async (values) => { if (await onSave(values)) setEditing(false); }} /> : null}
    </section>
  );
}

function Jobs({ jobs, onStop }) {
  const shown = jobs.filter((job, i) => live(job) || i < 3);
  if (!shown.length) return null;
  return (
    <ul className="culture-podcast__jobs" aria-live="polite">
      {shown.map((job) => (
        <li key={job.id}>
          <span className={`core-status is-${JOB_TONE[job.state]}`}>{{ waiting: "Waiting", working: "Working", done: "Done", stopped: "Stopped", failed: "Failed" }[job.state]}</span>
          <span>{job.label}{job.error ? `: ${job.error}` : live(job) && job.says !== job.label ? `: ${job.says}` : job.kind === "find" && job.result ? `: ${plural(job.result.found, "page")} found, ${plural(job.result.sources, "source")} in all` : job.result?.faults?.length ? `: ${plural(job.result.faults.length, "point")} to settle in Review` : ""}</span>
          {live(job) ? <button type="button" className="core-button is-ghost" onClick={() => onStop(job)}><Square size={12} /> Stop</button> : null}
        </li>
      ))}
    </ul>
  );
}

function Topic({ topic, data, busy, working, act, onReview, onApproved, onScript }) {
  const [form, setForm] = useState({ title: topic.title, angle: topic.angle, format: topic.format, links: "" });
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const sites = topic.research?.sites || [];
  const enough = (topic.research?.sources || 0) >= data.minSources;
  const known = new Set(sites.map((s) => s.url));
  const offered = topic.stories.filter((s) => !known.has(s.url));
  const read = (extra = {}) => act(`topics/${topic.id}/read`, { title: form.title, angle: form.angle, format: form.format, links: [...form.links.split(/\s+/).filter(Boolean), ...(topic.research ? [] : offered.map((s) => s.url))].slice(0, 12), ...extra }).then((ok) => ok && setForm((f) => ({ ...f, links: "" })));
  const off = busy || working;
  const open = ["new", "needs_sources", "researched", "in_review"].includes(topic.stage);
  return (
    <div className="culture-podcast__topic">
      {topic.why ? <p>{topic.why}</p> : null}
      {open ? <div className="core-form">
        <label>Working title<input value={form.title} onChange={set("title")} /></label>
        <label>Angle <span className="culture-dim">(what the piece is about, and what you want to know)</span><textarea rows={2} value={form.angle} onChange={set("angle")} /></label>
        <div className="core-form__row">
          <label>Template<select value={form.format} onChange={set("format")}>{Object.entries(TEMPLATE).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label>Add pages<textarea rows={1} value={form.links} placeholder="Links, one a line" onChange={set("links")} /></label>
        </div>
      </div> : topic.angle ? <p>{topic.angle}</p> : null}
      {sites.length ? (
        <div>
          <h4>{topic.research.sources >= data.minSources ? `${topic.research.sources} separate sources read` : `${topic.research.sources} of ${data.minSources} separate sources read`}</h4>
          <ul className="culture-podcast__pages">
            {sites.map((s) => (
              <li key={s.url}>
                <span className={`core-status is-${s.counts ? "success" : s.status === "failed" ? "error" : "neutral"}`}>{s.counts ? "Counts" : s.status === "read" ? "Read" : "Not a source"}</span>
                <span><Link href={s.url}>{s.title || s.url}</Link> <span className="culture-dim">{[s.site, s.status === "read" ? `${s.words} words` : "", s.why].filter(Boolean).join(" · ")}</span></span>
                {open ? <button type="button" className="core-button is-ghost" disabled={off} onClick={() => read({ drop: [s.url], links: [] })}>Leave out</button> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div>
          <h4>{plural(topic.outlets, "outlet")} carried it</h4>
          <ul className="culture-podcast__pages">{topic.stories.map((s) => <li key={s.url}><span><Link href={s.url}>{s.title}</Link> <span className="culture-dim">{s.source}{s.desk ? ", from another desk's feed" : ""}</span></span></li>)}</ul>
        </div>
      )}
      {topic.related.length ? <p className="culture-dim">Also on this desk: {topic.related.map((s) => s.title).join("; ")}</p> : null}
      <div className="core-actions">
        {topic.stage === "in_review" ? <button type="button" className="core-button" onClick={onReview}>Read it in Review</button> : null}
        {topic.stage === "approved" ? <button type="button" className="core-button" onClick={onApproved}>{data.show?.own ? "Open Approved" : "Add it from Approved"}</button> : null}
        {topic.stage === "in_show" ? <button type="button" className="core-button" onClick={() => onScript(topic)}>Write its script</button> : null}
        {open ? (
          <>
            <button type="button" className={`core-button${topic.research ? " is-ghost" : ""}`} disabled={off} onClick={() => read()}>{topic.research ? "Save and read new pages" : "Read its pages"}</button>
            {topic.research ? <button type="button" className={`core-button${enough ? " is-ghost" : ""}`} disabled={off} onClick={() => act(`topics/${topic.id}/find`)}><Search size={15} /> Find more sources</button> : null}
            {enough ? <button type="button" className={`core-button${topic.stage === "in_review" ? " is-ghost" : ""}`} disabled={off} onClick={() => act(`topics/${topic.id}/write`)}>{topic.article ? "Write it again" : "Write the article"}</button> : null}
          </>
        ) : null}
      </div>
      {open && topic.research ? <p className="culture-dim">Finding sources and writing use this Mac's Claude sign-in. The article lands in Review with anything its pages do not bear out listed beside it.</p> : null}
    </div>
  );
}

function Topics({ data, busy, act, onReview, onApproved, onScript }) {
  const [open, setOpen] = useState(null);
  const [all, setAll] = useState(false);
  const shown = all ? data.topics : data.topics.slice(0, 12);
  return (
    <section className="core-card culture-articles" aria-label="Topics">
      <div className="core-card__header">
        <div>
          <h2>Topics</h2>
          <p>The desk's own stories that could carry an article and an episode. Each needs {data.minSources} separate sources, read in full, before anything is written.</p>
        </div>
        <span className="core-count">{data.topics.length}</span>
      </div>
      {data.topics.length ? (
        <ul className="culture-articles__list">
          {shown.map((topic) => {
            const [label, tone] = STAGE[topic.stage];
            const working = data.jobs.some((job) => live(job) && job.about === `topic:${topic.id}`);
            return (
              <li key={topic.id}>
                <div className="culture-articles__row">
                  <div className="culture-articles__text">
                    <strong>{topic.title}</strong>
                    <p className="culture-dim">{[TEMPLATE[topic.format], topic.score === null ? null : `scored ${topic.score}`, plural(topic.outlets, "outlet"), topic.research ? sourcesRead(topic.research.sources, data.minSources) : null].filter(Boolean).join(" · ")}</p>
                    <p className="culture-dim">{topic.next}</p>
                  </div>
                  <span className={`core-status is-${working ? "info" : tone}`}>{working ? "Working" : label}</span>
                  <button type="button" className="core-button is-ghost" aria-expanded={open === topic.id} onClick={() => setOpen(open === topic.id ? null : topic.id)}>{open === topic.id ? "Close" : "Open"}</button>
                </div>
                {open === topic.id ? <Topic topic={topic} data={data} busy={busy} working={working} act={act} onReview={onReview} onApproved={onApproved} onScript={onScript} /> : null}
              </li>
            );
          })}
        </ul>
      ) : <p className="culture-dim core-card__body">No stories yet. Pull the desk's sources from Desk, or import a link there.</p>}
      {data.topics.length > 12 ? <div className="culture-podcast__more"><button type="button" className="core-button is-ghost" onClick={() => setAll(!all)}>{all ? "Show the first 12" : `Show all ${data.topics.length}`}</button></div> : null}
    </section>
  );
}

function NewScript({ data, busy, act, pick }) {
  const [form, setForm] = useState({ from: [], format: "story", angle: "" });
  const card = useRef(null);
  useEffect(() => {
    if (!pick) return;
    setForm({ from: [pick.article.slug], format: pick.format, angle: pick.angle || "" });
    card.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [pick]);
  if (!data.show || !data.articles.length) return null;
  const toggle = (slug) => setForm({ ...form, from: form.from.includes(slug) ? form.from.filter((s) => s !== slug) : [...form.from, slug].slice(-4) });
  const free = data.articles.filter((a) => !(a.usedIn || []).length || form.from.includes(a.slug));
  return (
    <section className="core-card" aria-label="New script" ref={card}>
      <div className="core-card__header">
        <div>
          <h2>New script</h2>
          <p>Written only from the articles you pick, then every line is read against them. It takes some minutes.</p>
        </div>
      </div>
      <form className="core-form core-card__body" onSubmit={async (e) => { e.preventDefault(); if (await act("episodes", form)) setForm({ from: [], format: "story", angle: "" }); }}>
        {data.pairs.length ? (
          <div className="culture-podcast__pairs">
            <span className="culture-dim">Belong together:</span>
            {data.pairs.slice(0, 4).map((p) => <button key={p.articles.join()} type="button" className="core-button is-ghost" title={p.why} onClick={() => setForm({ ...form, from: p.articles })}>{p.articles.map((s) => data.articles.find((a) => a.slug === s)?.title || s).join(" + ")}</button>)}
          </div>
        ) : null}
        <fieldset className="culture-podcast__pick">
          <legend>Articles no episode has used</legend>
          {free.length ? free.slice(0, 30).map((a) => <label key={a.slug} className="culture-inline"><input type="checkbox" checked={form.from.includes(a.slug)} onChange={() => toggle(a.slug)} /> {a.title}</label>) : <p className="culture-dim">Every article is in an episode. Write another from a topic.</p>}
        </fieldset>
        <div className="core-form__row">
          <label>Template<select value={form.format} onChange={(e) => setForm({ ...form, format: e.target.value })}>{Object.entries(TEMPLATE).map(([key, label]) => <option key={key} value={key}>{data.formats[key]?.label || label}</option>)}</select></label>
          <label>Angle<input value={form.angle} onChange={(e) => setForm({ ...form, angle: e.target.value })} /></label>
        </div>
        <div className="core-actions"><button className="core-button is-primary" disabled={busy || !form.from.length || Boolean(data.cannotWrite)}><Mic size={15} /> Write the script</button></div>
      </form>
    </section>
  );
}

function Episode({ tenantId, slug, stamp, busy, act }) {
  const [state, setState] = useState(null);
  useEffect(() => {
    let on = true;
    api(`/api/podcast/episodes/${encodeURIComponent(slug)}?${q({ tenantId })}`).then((d) => on && setState(d.episode), (e) => on && setState({ error: e.message }));
    return () => { on = false; };
  }, [tenantId, slug, stamp]);
  if (!state) return <p className="culture-dim">Loading…</p>;
  if (state.error) return <p className="culture-dim">{state.error}</p>;
  const open = [...(state.faults || []), ...(state.brandFaults || []), ...(state.audit?.open || []).map((o) => (typeof o === "string" ? o : [o.at, o.problem].filter(Boolean).join(": ")))];
  return (
    <div className="culture-article__read">
      {open.length ? <div className="core-notice is-warning culture-article__check"><strong>{plural(open.length, "point")} to settle</strong><ul>{open.map((f, i) => <li key={i}>{f}</li>)}</ul></div> : state.status === "published" ? null : <p className="core-notice is-success">The checks and the audit left nothing open.</p>}
      {state.script?.summary ? <p className="culture-article__dek">{state.script.summary}</p> : null}
      {(state.script?.chapters || []).map((chapter, i) => (
        <div key={i} className="culture-podcast__chapter">
          <h4>{chapter.title}</h4>
          {(chapter.lines || []).map((l, j) => <p key={j}><strong>{state.hosts?.[l.who] || l.who}</strong> {l.text}</p>)}
        </div>
      ))}
      {state.status === "published" ? null : (
        <>
          <div className="core-actions"><button type="button" className="core-button is-ghost" disabled={busy} onClick={() => act(`episodes/${slug}/audit`)}>Read it against its articles again</button></div>
          <p className="culture-dim">Lines, voices and the mix are done in Slate, DGTL Studio or with the podcast-episode skill. A person listens before it is public.</p>
        </>
      )}
    </div>
  );
}

function Episodes({ tenantId, data, busy, act }) {
  const [open, setOpen] = useState(null);
  if (!data.episodes.length) return null;
  const finished = data.jobs.filter((j) => !live(j)).length;
  return (
    <section className="core-card culture-articles" aria-label="Episodes">
      <div className="core-card__header"><div><h2>Episodes</h2><p>Every script the show has, newest work first.</p></div><span className="core-count">{data.episodes.length}</span></div>
      <ul className="culture-articles__list">
        {data.episodes.map((e) => {
          const toSettle = e.status === "published" ? 0 : (e.brandFaults || []).length + (e.audit?.open || []).length;
          return (
          <li key={e.slug}>
            <div className="culture-articles__row">
              <div className="culture-articles__text"><strong>{e.title}</strong><p className="culture-dim">{[e.format, `${e.words} words`, `from ${plural(e.basedOn.length, "article")}`].filter(Boolean).join(" · ")}</p></div>
              <span className={`core-status is-${e.status === "published" ? "success" : toSettle || e.next === "script" ? "warning" : "info"}`}>{toSettle && e.next !== "script" ? `${plural(toSettle, "point")} to settle` : NEXT[e.next] || e.status}</span>
              <button type="button" className="core-button is-ghost" aria-expanded={open === e.slug} onClick={() => setOpen(open === e.slug ? null : e.slug)}>{open === e.slug ? "Close" : "Read"}</button>
            </div>
            {open === e.slug ? <Episode tenantId={tenantId} slug={e.slug} stamp={finished} busy={busy} act={act} /> : null}
          </li>
          );
        })}
      </ul>
    </section>
  );
}

export function Podcast({ tenantId, deskName, setNotice, onChanged, onReview, onApproved }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState(null);
  const on = useRef(true);
  useEffect(() => { on.current = true; return () => { on.current = false; }; }, []);

  const load = useCallback(async () => {
    try {
      const next = await api(`/api/podcast?${q({ tenantId })}`);
      if (on.current) setData(next);
    } catch (e) {
      if (on.current) setError(e.message);
    }
  }, [tenantId]);
  useEffect(() => { load(); }, [load]);

  // While something runs, only the jobs are asked for: the whole page reads two stores and runs the tool.
  const running = Boolean(data?.jobs.some(live));
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(async () => {
      const { jobs } = await api(`/api/podcast/jobs?${q({ tenantId })}`).catch(() => ({}));
      if (!jobs || !on.current) return;
      setData((d) => ({ ...d, jobs }));
      if (!jobs.some(live)) { load(); onChanged?.(); }
    }, 2000);
    return () => clearInterval(timer);
  }, [running, tenantId, load, onChanged]);

  async function act(route, body = {}) {
    setBusy(true);
    try {
      await api(`/api/podcast/${route}?${q({ tenantId })}`, { method: "POST", body: JSON.stringify(body) });
      await load();
      return true;
    } catch (e) {
      setNotice({ tone: "error", text: e.message });
      return false;
    } finally {
      if (on.current) setBusy(false);
    }
  }

  if (error) return <p className="core-notice is-error">{error}</p>;
  if (!data) return <p className="culture-dim">Loading…</p>;
  return (
    <div className="culture-stack">
      <Show data={data} deskName={deskName} busy={busy} onSave={(values) => act("show", values)} />
      <Jobs jobs={data.jobs} onStop={(job) => act(`jobs/${job.id}/stop`)} />
      <Topics data={data} busy={busy} act={act} onReview={onReview} onApproved={onApproved} onScript={setPick} />
      <NewScript data={data} busy={busy} act={act} pick={pick} />
      <Episodes tenantId={tenantId} data={data} busy={busy} act={act} />
    </div>
  );
}
