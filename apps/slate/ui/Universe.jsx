// Universe: plan, write, make and pack DGTL Universe episodes in bulk. The work
// lives in DGTL Studio (a second local app); this is a table over it, reached
// through Slate's own server (lib/universe.js).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ClipboardCopy, ClipboardPaste, ExternalLink, FolderOpen, Plus, Square, Trash2, X } from "lucide-react";
import { api, studioFile } from "./api.js";
import { HAS_CHAT } from "./portable.js";

const STAGES = [
  ["idea", "Idea", ""],
  ["script", "Script", "is-info"],
  ["preproduction", "Pre-production", "is-warning"],
  ["reel", "Reel made", "is-success"],
  ["ready", "Ready to post", "is-success"],
  ["posted", "Posted", "is-success"]
];
const JOBS = { write: "Writing", board: "Storyboards", reel: "Reels", pack: "Packages" };
const jobName = (kind) => JOBS[kind] || (kind.startsWith("pod-") ? "Podcast" : kind); // one queue: a podcast step can be what a reel waits for
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const plusDays = (date, days) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const live = (job) => job.state === "working" || job.state === "waiting";

/** One episode a line: Title | idea | characters | place | shape | date. A line with no bar is just an idea. */
export function readLines(text, { names, shapes }) {
  const low = (v) => v.toLowerCase();
  return text
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim())
    .filter(Boolean)
    .map((line) => {
      const cells = line.split("|").map((cell) => cell.trim());
      if (cells.length === 1) return { idea: cells[0] };
      const [title, idea = "", cast = "", place = "", shape = "", date = ""] = cells;
      const people = cast.split(/,|&| and /).map((n) => n.trim()).filter(Boolean);
      return {
        title,
        idea,
        cast: people.map((n) => names.find((k) => low(k) === low(n))).filter(Boolean),
        place,
        shape: shapes.find((s) => low(s) === low(shape)),
        date,
        unknown: people.filter((n) => !names.some((k) => low(k) === low(n)))
      };
    });
}

export default function Universe({ onExit }) {
  const [studio, setStudio] = useState(null); // everything the studio knows
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [picked, setPicked] = useState(() => new Set());
  const [stage, setStage] = useState("all");
  const [series, setSeries] = useState("");
  const [find, setFind] = useState("");
  const [panel, setPanel] = useState(""); // add | paste | schedule | series
  const [open, setOpen] = useState(null);
  const jobs = studio?.jobs || [];
  const [seen, setSeen] = useState(() => new Set()); // finished jobs whose troubles have been read
  const wasLive = useRef(0);

  const load = useCallback(async () => {
    try {
      setStudio(await api.universe("state"));
      setClosed(false);
    } catch (e) {
      if (e.code === "studio_closed") setClosed(true);
      else setError(e.message);
    }
  }, []);

  const start = useCallback(async () => {
    setError("");
    setBusy("start");
    try {
      await api.universe("start", "POST", {});
      await load();
    } catch (e) {
      setError(e.message);
      setClosed(true);
    }
    setBusy("");
  }, [load]);

  useEffect(() => {
    start();
  }, [start]);

  // Follow the queue; read the episodes again whenever something finishes.
  const working = jobs.filter(live).length;
  useEffect(() => {
    if (!studio || closed) return undefined;
    const timer = setInterval(async () => {
      try {
        const next = await api.universe("jobs");
        const left = next.jobs.filter(live).length;
        setStudio((s) => ({ ...s, jobs: next.jobs }));
        if (left < wasLive.current) await load();
        wasLive.current = left;
      } catch (e) {
        if (e.code === "studio_closed") setClosed(true);
      }
    }, working ? 1500 : 10_000);
    return () => clearInterval(timer);
  }, [Boolean(studio), closed, working, load]);

  const episodes = studio?.episodes || [];
  const inSeries = useMemo(() => episodes.filter((e) => !series || (series === "none" ? !e.series : e.series === series)), [episodes, series]);
  const rows = useMemo(() => {
    const q = find.trim().toLowerCase();
    return inSeries
      .filter((e) => (stage === "all" || e.stage === stage) && (!q || `${e.title} ${e.idea} ${e.cast.join(" ")}`.toLowerCase().includes(q)))
      .sort((a, b) => (a.date || "9").localeCompare(b.date || "9") || a.title.localeCompare(b.title));
  }, [inSeries, stage, find]);
  const chosen = rows.filter((e) => picked.has(e.id));
  const names = useMemo(() => (studio ? [...Object.values(studio.cast.people), ...Object.values(studio.cast.monsters)].map((c) => c.name) : []), [studio]);
  const places = useMemo(() => (studio ? Object.values(studio.places).map((p) => p.name) : []), [studio]);

  /** Run one action with the button disabled, its errors shown, and the table read again. */
  const act = async (label, work) => {
    if (busy) return;
    setBusy(label);
    setError("");
    setNote("");
    try {
      const said = await work();
      await load();
      if (typeof said === "string") setNote(said);
    } catch (e) {
      setError(e.message);
    }
    setBusy("");
  };
  const queue = (kind, list, options) =>
    act(kind, async () => {
      if (!list.length) throw new Error("None of the ticked episodes is ready for that step.");
      const r = await api.universe("jobs", "POST", { kind, episodes: list.map((e) => e.id), options });
      wasLive.current = r.jobs.filter(live).length;
      return `${JOBS[kind]}: ${list.length} in the queue.`;
    });
  const patch = (id, body) => act("patch", () => api.universe(`episode/${id}`, "PATCH", body));
  const edit = (id, body) => {
    setStudio((s) => ({ ...s, episodes: s.episodes.map((e) => (e.id === id ? { ...e, ...body } : e)) }));
    return patch(id, body);
  };

  if (!studio) {
    return (
      <main className="core-main sl-home">
        <div className="core-page">
          <button type="button" className="core-button is-ghost" onClick={onExit}>
            <ArrowLeft size={15} /> Projects
          </button>
          {error ? <p className="core-notice is-error">{error}</p> : <p className="sl-loading">Opening DGTL Studio…</p>}
          {closed && !busy ? (
            <button type="button" className="core-button is-primary" onClick={start}>
              Try again
            </button>
          ) : null}
        </div>
      </main>
    );
  }

  const shownJobs = jobs.filter((j) => live(j) || (j.trouble.length && !seen.has(j.id + j.ended))).slice(0, 6);
  const without = chosen.filter((e) => e.rev === null);
  const good = chosen.filter((e) => e.rev !== null && !e.problems.length);
  const reeled = chosen.filter((e) => e.reel?.current);
  const packed = chosen.filter((e) => e.pack?.current || e.stage === "posted");
  const allPosted = packed.length > 0 && packed.every((e) => e.stage === "posted");
  const toggle = (id) =>
    setPicked((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const allOn = rows.length > 0 && chosen.length === rows.length;
  const copyBrief = () =>
    act("copy", async () => {
      const { text } = await api.universe("prompt", "POST", { ids: without.map((e) => e.id) });
      await navigator.clipboard.writeText(text);
      return `Copied one brief for ${without.length}. Paste it into any chat, then bring the answer back with Paste scripts.`;
    });

  return (
    <main className="core-main sl-home">
      <div className="core-page sl-uni">
        <header className="sl-uni-head">
          <div>
            <button type="button" className="core-button is-ghost" onClick={onExit}>
              <ArrowLeft size={15} /> Projects
            </button>
            <h1>DGTL Universe</h1>
          </div>
          <div className="core-actions">
            <button type="button" className="core-button" onClick={() => act("open", () => api.universe("open", "POST", {}))}>
              <ExternalLink size={15} /> Open DGTL Studio
            </button>
            <button type="button" className="core-button is-primary" onClick={() => setPanel(panel === "add" ? "" : "add")}>
              <Plus size={16} /> Plan episodes
            </button>
          </div>
        </header>

        {closed ? (
          <p className="core-notice is-warning">
            DGTL Studio has closed.{" "}
            <button type="button" className="sl-link" onClick={start}>
              Open it again
            </button>
          </p>
        ) : null}
        {error ? <p className="core-notice is-error" role="alert">{error}</p> : null}
        {note ? <p className="core-notice is-success" role="status">{note}</p> : null}

        <div className="sl-uni-bar">
          <div className="sl-seg" role="group" aria-label="Stage">
            {[["all", "All"], ...STAGES].map(([id, label]) => (
              <button key={id} type="button" aria-pressed={stage === id} className={stage === id ? "is-on" : ""} onClick={() => setStage(id)}>
                {label}
                <span className="sl-count">{id === "all" ? inSeries.length : inSeries.filter((e) => e.stage === id).length}</span>
              </button>
            ))}
          </div>
          <div className="sl-tools">
            <select className="sl-select" value={series} onChange={(e) => setSeries(e.target.value)} aria-label="Series">
              <option value="">Every series</option>
              {Object.entries(studio.series).map(([id, s]) => (
                <option key={id} value={id}>{s.title}</option>
              ))}
              <option value="none">Not in a series</option>
            </select>
            <button type="button" className="core-button" onClick={() => setPanel(panel === "series" ? "" : "series")}>
              {studio.series[series] ? "Series notes" : "New series"}
            </button>
            <input className="sl-input sl-uni-find" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find" aria-label="Find an episode" />
          </div>
        </div>

        {panel === "add" ? <PlanPanel studio={studio} series={studio.series[series] ? series : ""} names={names} places={places} act={act} busy={busy} onDone={(ids) => { setPicked(new Set(ids)); setPanel(""); setStage("all"); }} /> : null}
        {panel === "paste" ? <PastePanel ids={chosen.map((e) => e.id)} act={act} onDone={() => setPanel("")} /> : null}
        {panel === "schedule" ? <SchedulePanel list={chosen} platforms={studio.platforms} act={act} onDone={() => setPanel("")} /> : null}
        {panel === "series" ? <SeriesPanel key={series} id={studio.series[series] ? series : ""} value={studio.series[series]} act={act} onDone={(id) => { setSeries(id); setPanel(""); }} /> : null}

        {shownJobs.length ? (
          <section className="core-card sl-uni-jobs" aria-label="Queue">
            {shownJobs.map((j) => {
              const k = j.progress?.frames ? j.progress.drawn / j.progress.frames : 0;
              return (
                <div key={j.id} className="sl-uni-job">
                  <strong>{jobName(j.kind)}</strong>
                  <span className="sl-dim">
                    {j.episodes.map((id) => episodes.find((e) => e.id === id)?.title || id).join(", ")}
                    {j.trouble.length ? `. ${j.trouble.slice(0, 2).join(" ")}` : ""}
                  </span>
                  {j.state === "working" ? <progress value={k} max={1} aria-label={`${Math.round(k * 100)}%`} /> : <span className="sl-dim">{j.state === "waiting" ? "Waiting" : j.state === "failed" ? "Failed" : "Needs a look"}</span>}
                  {live(j) ? (
                    <button type="button" className="sl-icon is-quiet" title="Stop" aria-label="Stop" onClick={() => act("stop", () => api.universe(`jobs/${j.id}`, "DELETE"))}>
                      <Square size={13} />
                    </button>
                  ) : (
                    <button type="button" className="sl-icon is-quiet" title="Dismiss" aria-label="Dismiss" onClick={() => setSeen((s) => new Set(s).add(j.id + j.ended))}>
                      <X size={14} />
                    </button>
                  )}
                </div>
              );
            })}
          </section>
        ) : null}

        {chosen.length ? (
          <section className="core-card sl-uni-bulk" aria-label="Ticked episodes">
            <strong>{chosen.length} ticked</strong>
            <div className="sl-uni-step">
              <span className="sl-dim">Script</span>
              {HAS_CHAT && studio.writer ? (
                <button type="button" className="core-button" disabled={Boolean(busy) || !without.length} onClick={() => queue("write", without)} title="On this Mac's Claude sign-in, five scripts to a question">
                  Write {without.length || ""} with Claude
                </button>
              ) : null}
              <button type="button" className="core-button" disabled={Boolean(busy) || !without.length} onClick={() => act("shape", async () => { for (const e of without) await api.universe(`shape/${e.id}`, "POST", {}); return `${without.length} started from their shapes.`; })}>
                Start from shapes
              </button>
              <button type="button" className="core-button" disabled={Boolean(busy) || !without.length} onClick={copyBrief}>
                <ClipboardCopy size={14} /> Copy brief
              </button>
              <button type="button" className="core-button" onClick={() => setPanel("paste")}>
                <ClipboardPaste size={14} /> Paste scripts
              </button>
            </div>
            <div className="sl-uni-step">
              <span className="sl-dim">Make</span>
              <button type="button" className="core-button" disabled={Boolean(busy) || !good.length} onClick={() => queue("board", good)}>Storyboards</button>
              <button type="button" className="core-button" disabled={Boolean(busy) || !good.length} onClick={() => queue("reel", good, { captions: "pop", size: 1080 })}>Reels</button>
            </div>
            <div className="sl-uni-step">
              <span className="sl-dim">Post</span>
              <button type="button" className="core-button" onClick={() => setPanel("schedule")}>Schedule</button>
              <button type="button" className="core-button" disabled={Boolean(busy) || !reeled.length} onClick={() => queue("pack", reeled)}>Package</button>
              <button
                type="button"
                className="core-button"
                disabled={Boolean(busy) || !packed.length}
                onClick={() => act("posted", async () => { if (allPosted) { for (const e of packed) await api.universe(`episode/${e.id}`, "PATCH", { posted: [] }); return `${packed.length} back to not posted.`; } for (const e of packed) await api.universe(`episode/${e.id}`, "PATCH", { posted: (e.platforms.length ? e.platforms : ["Posted"]).map((platform) => ({ platform, date: today() })) }); return `${packed.length} marked as posted.`; })}
              >
                {allPosted ? "Not posted" : "Mark posted"}
              </button>
            </div>
          </section>
        ) : null}

        <div className="core-table-wrap">
          <table className="core-table sl-uni-table">
            <thead>
              <tr>
                <th><input type="checkbox" checked={allOn} onChange={() => setPicked(allOn ? new Set() : new Set(rows.map((e) => e.id)))} aria-label="Tick every episode shown" /></th>
                <th>Episode</th>
                <th>Stage</th>
                <th>Cast</th>
                <th>Where</th>
                <th>Shape</th>
                <th>Post on</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => {
                const [, label, tone] = STAGES.find(([id]) => id === e.stage);
                return (
                  <tr key={e.id}>
                    <td><input type="checkbox" checked={picked.has(e.id)} onChange={() => toggle(e.id)} aria-label={`Tick ${e.title}`} /></td>
                    <td>
                      <button type="button" className="sl-uni-name" onClick={() => setOpen(open === e.id ? null : e.id)} aria-expanded={open === e.id}>
                        {e.thumb ? <img src={studioFile(e.thumb)} alt="" loading="lazy" /> : <span aria-hidden>{e.title.slice(0, 1).toUpperCase()}</span>}
                        <span>
                          <strong>{e.title}</strong>
                          <small>{e.idea || e.logline || "No idea written yet"}</small>
                        </span>
                      </button>
                      {open === e.id ? <Detail episode={e} act={act} onEdit={edit} /> : null}
                    </td>
                    <td>
                      <span className={`core-status ${e.problems.length ? "is-error" : tone}`}>{e.problems.length ? `${e.problems.length} to fix` : label}</span>
                      {e.reel?.current && e.reel.draftVoices ? <span className="core-status is-warning" title="macOS voices, for personal, non-commercial use. Record or add takes before posting.">Draft voices</span> : null}
                      {e.seconds ? <span className="sl-dim sl-uni-secs">{Math.round(e.seconds)} s</span> : null}
                    </td>
                    <td className="sl-dim">{e.cast.join(", ")}</td>
                    <td>
                      {e.rev === null ? (
                        <select className="sl-select is-small" value={places.includes(e.place) ? e.place : ""} onChange={(ev) => edit(e.id, { place: ev.target.value })} aria-label={`Where ${e.title} happens`}>
                          <option value="">Choose</option>
                          {places.map((p) => <option key={p}>{p}</option>)}
                        </select>
                      ) : <span className="sl-dim">{e.place}</span>}
                    </td>
                    <td>
                      {e.rev === null ? (
                        <select className="sl-select is-small" value={e.shape} onChange={(ev) => edit(e.id, { shape: ev.target.value })} aria-label={`Shape of ${e.title}`}>
                          {Object.entries(studio.shapes).map(([id, s]) => <option key={id} value={id}>{s.label}</option>)}
                        </select>
                      ) : null}
                    </td>
                    <td><span className={`sl-uni-date${e.date ? "" : " is-empty"}`}><input type="date" className="sl-select is-small" value={e.date} onChange={(ev) => edit(e.id, { date: ev.target.value })} aria-label={`When to post ${e.title}`} /></span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length ? null : <p className="sl-empty">{episodes.length ? "Nothing matches." : "No episodes yet. Plan a few above."}</p>}
        </div>
      </div>
    </main>
  );
}

function Detail({ episode: e, act, onEdit }) {
  const [idea, setIdea] = useState(e.idea);
  return (
    <div className="sl-uni-detail">
      <textarea className="sl-input" rows={2} value={idea} onChange={(ev) => setIdea(ev.target.value)} onBlur={() => idea !== e.idea && onEdit(e.id, { idea })} placeholder="What happens, or the opening line" aria-label="Idea" />
      {e.problems.slice(0, 4).map((p) => <p key={p} className="sl-dim">{p}</p>)}
      {e.reel ? <video src={studioFile(e.reel.file)} controls preload="metadata" /> : e.board ? <img src={studioFile(e.board.file)} alt={`Storyboard of ${e.title}`} /> : null}
      {(e.board?.notes || []).slice(0, 4).map((t) => <p key={t} className="sl-dim">{t}</p>)}
      {e.reel && !e.reel.current ? <p className="sl-dim">This reel is older than the script.</p> : null}
      {e.pack?.current ? <ul className="sl-dim">{e.pack.check.map((c) => <li key={c}>{c}</li>)}</ul> : null}
      <div className="sl-tools">
        <button type="button" className="core-button" onClick={() => act("open", () => api.universe("open", "POST", { id: e.id }))}><ExternalLink size={14} /> Edit in the studio</button>
        {e.pack ? <button type="button" className="core-button" onClick={() => act("reveal", () => api.universe("reveal", "POST", { file: e.pack.folder }))}><FolderOpen size={14} /> Post folder</button> : null}
        {e.pack ? <button type="button" className="core-button" onClick={() => act("copy", async () => { await navigator.clipboard.writeText(e.pack.caption); return "Post text copied."; })}><ClipboardCopy size={14} /> Post text</button> : null}
        {e.stage === "posted" ? <button type="button" className="core-button" onClick={() => onEdit(e.id, { posted: [] })}>Not posted after all</button> : null}
        <button type="button" className="sl-icon is-quiet" title="Delete" aria-label={`Delete ${e.title}`} onClick={() => window.confirm(`Delete "${e.title}"? It moves to the studio's trash folder; nothing is erased.`) && act("delete", () => api.universe(`episode/${e.id}`, "DELETE"))}><Trash2 size={15} /></button>
      </div>
    </div>
  );
}

function PlanPanel({ studio, series, names, places, act, busy, onDone }) {
  const [text, setText] = useState("");
  const [about, setAbout] = useState("");
  const [count, setCount] = useState(10);
  const [into, setInto] = useState(series);
  const lines = useMemo(() => readLines(text, { names, shapes: Object.keys(studio.shapes) }), [text, names, studio.shapes]);
  const odd = lines.flatMap((l) => [...(l.unknown || []).map((n) => `${n} is not in the cast`), ...(l.place && !places.some((p) => p.toLowerCase() === l.place.toLowerCase()) ? [`${l.place} is not a place yet`] : [])]);
  const ask = (run) =>
    act("season", async () => {
      const r = await api.universe("season", "POST", { series: into || null, count, about, run });
      if (run) return setText((t) => [t.trim(), r.lines].filter(Boolean).join("\n"));
      await navigator.clipboard.writeText(r.prompt);
      return "Planning brief copied. Paste it into any chat, then paste the lines it answers with here.";
    });
  return (
    <section className="core-card sl-uni-panel">
      <div className="sl-uni-cols">
        <div>
          <h2>Plan episodes</h2>
          <p className="sl-dim">One a line. A plain idea is enough, or: Title | idea | characters | place | shape | date</p>
          <textarea className="sl-input sl-uni-lines" rows={9} value={text} onChange={(e) => setText(e.target.value)} placeholder={"The Last Patty | Who ate my patty? | Jammers, Shrimp | Kensington Market | argument"} aria-label="Episodes, one a line" autoFocus />
          {odd.length ? <p className="sl-dim">{[...new Set(odd)].slice(0, 5).join(". ")}. Those are left out or replaced.</p> : null}
        </div>
        <div>
          <h2>Need ideas?</h2>
          <textarea className="sl-input" rows={3} value={about} onChange={(e) => setAbout(e.target.value)} placeholder="What this batch is about" aria-label="What this batch is about" />
          <div className="sl-tools">
            <input type="number" className="sl-select sl-uni-count" min={1} max={30} value={count} onChange={(e) => setCount(e.target.value)} aria-label="How many" />
            {HAS_CHAT && studio.writer ? <button type="button" className="core-button" disabled={Boolean(busy)} onClick={() => ask(true)}>{busy === "season" ? "Thinking…" : "Draft with Claude"}</button> : null}
            <button type="button" className="core-button" disabled={Boolean(busy)} onClick={() => ask(false)}><ClipboardCopy size={14} /> Copy brief</button>
          </div>
        </div>
      </div>
      <div className="core-actions">
        <select className="sl-select" value={into} onChange={(e) => setInto(e.target.value)} aria-label="Add to series">
          <option value="">Not in a series</option>
          {Object.entries(studio.series).map(([id, s]) => <option key={id} value={id}>{s.title}</option>)}
        </select>
        <button type="button" className="core-button is-primary" disabled={Boolean(busy) || !lines.length} onClick={() => act("add", async () => { const r = await api.universe("episodes", "POST", { episodes: lines.map(({ unknown, ...l }) => ({ ...l, series: into || null })) }); onDone(r.ids); return `${r.ids.length} added and ticked.`; })}>
          Add {lines.length || ""} episode{lines.length === 1 ? "" : "s"}
        </button>
      </div>
    </section>
  );
}

function PastePanel({ ids, act, onDone }) {
  const [text, setText] = useState("");
  return (
    <section className="core-card sl-uni-panel">
      <h2>Paste scripts</h2>
      <p className="sl-dim">Paste the whole answer. Each script finds its episode by the "===" line above it. Scripts you already have are kept.</p>
      <textarea className="sl-input sl-uni-lines" rows={10} value={text} onChange={(e) => setText(e.target.value)} aria-label="Scripts" autoFocus />
      <div className="core-actions">
        <button type="button" className="core-button is-primary" disabled={!text.trim()} onClick={() => act("scripts", async () => { const { scripts } = await api.universe("scripts", "POST", { text, ids }); const all = Object.values(scripts); onDone(); return `${all.filter((s) => !s.kept).length} scripts in, ${all.filter((s) => s.kept).length} kept as they were, ${all.filter((s) => s.problems.length).length} to fix.`; })}>Use these</button>
        <button type="button" className="core-button is-ghost" onClick={onDone}>Cancel</button>
      </div>
    </section>
  );
}

function SchedulePanel({ list, platforms, act, onDone }) {
  const [from, setFrom] = useState(today);
  const [every, setEvery] = useState(1);
  const [where, setWhere] = useState(["Instagram Reels", "TikTok", "YouTube Shorts"]);
  return (
    <section className="core-card sl-uni-panel">
      <h2>Schedule {list.length} episode{list.length === 1 ? "" : "s"}</h2>
      <p className="sl-dim">In the order shown. This is a plan only: you post each one yourself.</p>
      <div className="sl-tools">
        <label className="sl-dim">First on <span className={`sl-uni-date${from ? "" : " is-empty"}`}><input type="date" className="sl-select" value={from} onChange={(e) => setFrom(e.target.value)} /></span></label>
        <label className="sl-dim">then every <input type="number" className="sl-select sl-uni-count" min={1} max={60} value={every} onChange={(e) => setEvery(e.target.value)} /> days</label>
      </div>
      <div className="sl-chips">
        {platforms.map((p) => <button key={p} type="button" aria-pressed={where.includes(p)} className={`sl-chip${where.includes(p) ? " is-on" : ""}`} onClick={() => setWhere((w) => (w.includes(p) ? w.filter((q) => q !== p) : [...w, p]))}>{p}</button>)}
      </div>
      <div className="core-actions">
        <button type="button" className="core-button is-primary" disabled={!from} onClick={() => act("schedule", async () => { for (const [i, e] of list.entries()) await api.universe(`episode/${e.id}`, "PATCH", { date: plusDays(from, i * Math.max(1, Number(every) || 1)), platforms: where }); onDone(); return `${list.length} scheduled.`; })}>Set the dates</button>
        <button type="button" className="core-button is-ghost" onClick={onDone}>Cancel</button>
      </div>
    </section>
  );
}

function SeriesPanel({ id, value, act, onDone }) {
  const [form, setForm] = useState({ title: value?.title || "", premise: value?.premise || "", rules: value?.rules || "" });
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  return (
    <section className="core-card sl-uni-panel">
      <h2>{id ? "Series notes" : "New series"}</h2>
      <input className="sl-input" value={form.title} onChange={set("title")} placeholder="Name" aria-label="Series name" autoFocus />
      <textarea className="sl-input" rows={2} value={form.premise} onChange={set("premise")} placeholder="What it is about" aria-label="What it is about" />
      <textarea className="sl-input" rows={2} value={form.rules} onChange={set("rules")} placeholder="Rules for writers: tone, running jokes, what never happens" aria-label="Rules for writers" />
      <p className="sl-dim">Lore and headlines for this series live in the studio, under Series and notes.</p>
      <div className="core-actions">
        <button type="button" className="core-button is-primary" disabled={!form.title.trim()} onClick={() => act("series", async () => { const r = await api.universe(id ? `series/${id}` : "series", id ? "PUT" : "POST", form); onDone(r.id); return "Saved."; })}>Save</button>
        <button type="button" className="core-button is-ghost" onClick={() => onDone(id)}>Cancel</button>
      </div>
    </section>
  );
}
