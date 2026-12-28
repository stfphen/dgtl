// Podcast: the Influence Journal's show, from published articles to an episode
// ready to hear. The work is done by DGTL Studio (a second local app), which
// runs the Journal's own podcast tool; this is a page over it, reached through
// Slate's server (lib/universe.js). The tool decides what an episode needs next.
//
// Two steps are handed to a person on purpose: the voices (the connector that
// makes them answers only in a Claude session, and spends credits) and
// publishing (only somebody who has listened may do it).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ClipboardCopy, ExternalLink, Play, Plus, RefreshCw, SlidersHorizontal, Square, Trash2, X } from "lucide-react";
import { api, copyText, podcastSound } from "./api.js";
import { Field, GrowingText } from "./bits.jsx";
import { HAS_CHAT } from "./portable.js";

const STEPS = [
  ["script", "Script"],
  ["audit", "Facts"],
  ["voices", "Voices"],
  ["mix", "Mix"],
  ["listen", "Listen"]
];
const NEXT = {
  script: ["Script to fix", "is-error"],
  audit: ["Facts to check", "is-warning"],
  voices: ["Needs voices", "is-info"],
  mix: ["Ready to mix", "is-info"],
  listen: ["Ready to hear", "is-success"],
  published: ["Published", "is-success"]
};
const JOBS = { "pod-write": "Writing", "pod-audit": "Fact check", "pod-read": "Plain read", "pod-takes": "Takes", "pod-mix": "Mix" };
const live = (job) => job.state === "working" || job.state === "waiting";
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const day = (iso) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
/** The words of a line without its delivery, as the podcast tool compares them. */
const bare = (text) => (text.replace(/\[[^[\]]{1,60}\]/g, " ").toLowerCase().replace(/’/g, "'").match(/[a-z0-9$%'.]*[a-z0-9$%]/g) || []).join(" ");

/** What the checks say about each line: "chapter 2 line 3: …", and the fact check's "2.3". */
export function notesByLine(faults, open) {
  const out = {};
  const add = (key, note) => (out[key] ||= []).push(note);
  for (const fault of faults) {
    const at = /^chapter (\d+) line (\d+): (.*)$/s.exec(fault);
    add(at ? `${at[1]}.${at[2]}` : "", at ? at[3] : fault);
  }
  for (const point of open) add(/^\d+\.\d+$/.test(point.at) ? point.at : "", `${/^\d+\.\d+$/.test(point.at) ? "" : `${point.at}: `}${point.problem}${point.fix ? ` Suggested: ${point.fix}` : ""}`);
  return out;
}

export default function Podcast({ onExit }) {
  const [desk, setDesk] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [adding, setAdding] = useState(false);
  const [slug, setSlug] = useState(null);
  const [ended, setEnded] = useState(0); // goes up when a job finishes, so the open episode reads itself again
  const [seen, setSeen] = useState(() => new Set());
  const wasLive = useRef([]);

  /** Take in the queue. True when something that was being made no longer is. */
  const follow = useCallback((all) => {
    const mine = all.filter((j) => JOBS[j.kind]);
    const now = mine.filter(live).map((j) => j.id);
    const done = wasLive.current.some((id) => !now.includes(id));
    wasLive.current = now;
    setJobs(mine);
    return done;
  }, []);
  const load = useCallback(async () => {
    try {
      const [next, queue] = await Promise.all([api.universe("podcast"), api.universe("jobs")]);
      setDesk(next);
      if (follow(queue.jobs)) setEnded((n) => n + 1);
      setClosed(false);
    } catch (e) {
      if (e.code === "studio_closed") setClosed(true);
      else setError(e.status === 404 ? "This copy of DGTL Studio has no podcast yet. Update its project folder, then quit it and open it again." : e.message);
    }
  }, [follow]);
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

  const working = jobs.filter(live).length;
  useEffect(() => {
    if (!desk?.ready || closed) return undefined;
    const timer = setInterval(async () => {
      try {
        if (follow((await api.universe("jobs")).jobs)) {
          await load();
          setEnded((n) => n + 1);
        }
      } catch (e) {
        if (e.code === "studio_closed") setClosed(true);
      }
    }, working ? 1500 : 8000);
    return () => clearInterval(timer);
  }, [Boolean(desk?.ready), closed, working, load, follow]);

  /** Run one action with the buttons off and its errors shown. Resolves to false when it failed. */
  const act = async (label, work) => {
    if (busy) return false;
    setBusy(label);
    setError("");
    setNote("");
    let ok = true;
    try {
      const said = await work();
      await load();
      if (typeof said === "string") setNote(said);
    } catch (e) {
      setError(e.message);
      ok = false;
    }
    setBusy("");
    return ok;
  };

  const back = slug ? () => setSlug(null) : onExit;
  const shown = jobs.filter((j) => live(j) || (j.trouble.length && !seen.has(j.id + j.ended))).slice(0, 5);
  const title = (id) => desk?.episodes?.find((e) => e.slug === id)?.title || id;
  const about = (j) => j.options?.title || title(j.episodes[0]); // an episode being written has no script to read its title from

  return (
    <main className="core-main sl-home">
      <div className="core-page sl-uni sl-pod">
        <header className="sl-uni-head">
          <div>
            <button type="button" className="core-button is-ghost" onClick={back}>
              <ArrowLeft size={15} /> {slug ? "All episodes" : "Projects"}
            </button>
            <h1>{slug ? title(slug) : "Podcast"}</h1>
            {slug || !desk?.ready ? null : <p className="sl-dim">{desk.show.title}: two AI hosts, who always say so, talking through what the Journal has published.</p>}
          </div>
          {!slug && desk?.ready ? (
            <div className="core-actions">
              <button type="button" className="core-button" disabled={Boolean(busy)} onClick={() => act("refresh", async () => { await api.universe("podcast-refresh", "POST", {}); return "Up to date with what the Journal has published."; })}>
                <RefreshCw size={15} /> {busy === "refresh" ? "Getting articles…" : "Get new articles"}
              </button>
              <button type="button" className={`core-button${adding ? "" : " is-primary"}`} onClick={() => setAdding(!adding)}>
                <Plus size={16} /> New episode
              </button>
            </div>
          ) : null}
        </header>

        {closed && !busy ? (
          <p className="core-notice is-warning">
            DGTL Studio is not open. It makes the podcast.{" "}
            <button type="button" className="sl-link" onClick={start}>
              Open it again
            </button>
          </p>
        ) : null}
        {error ? <p className="core-notice is-error" role="alert">{error}</p> : null}
        {note ? <p className="core-notice is-success" role="status">{note}</p> : null}
        {!desk && !error && !closed ? <p className="sl-loading">Opening DGTL Studio…</p> : null}
        {desk && !desk.ready ? (
          <section className="core-card sl-uni-panel">
            <h2>Set up the podcast</h2>
            <p>Episodes are made in a copy of the DGTL folder that you keep for them. Open Terminal in that folder and run this once:</p>
            <pre className="sl-pod-code">python3 tools/podcast.py desk</pre>
            <div className="core-actions">
              <button type="button" className="core-button" onClick={load}>Look again</button>
            </div>
          </section>
        ) : null}

        {shown.length ? (
          <section className="core-card sl-uni-jobs" aria-label="Queue">
            {shown.map((j) => (
              <div key={j.id} className="sl-uni-job">
                <strong>{JOBS[j.kind]}</strong>
                <span className="sl-dim">
                  {about(j)}
                  {j.trouble.length ? `. ${j.trouble.slice(0, 3).join(" ")}` : j.progress?.shot ? `. ${j.progress.shot}` : ""}
                </span>
                {j.state === "working" ? <progress value={j.progress ? Math.max(0.04, j.progress.drawn / j.progress.frames) : 0.04} max={1} aria-label="Progress" /> : <span className="sl-dim">{j.state === "waiting" ? "Waiting" : j.state === "failed" ? "Stopped with a fault" : "Stopped"}</span>}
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
            ))}
          </section>
        ) : null}

        {desk?.ready && !slug && adding ? <NewEpisode desk={desk} busy={busy} act={act} onDone={() => setAdding(false)} /> : null}
        {desk?.ready && !slug ? <Episodes desk={desk} jobs={jobs} onOpen={setSlug} /> : null}
        {desk?.ready && slug ? <Episode key={slug} slug={slug} desk={desk} ended={ended} making={jobs.some((j) => live(j) && j.episodes.includes(slug))} busy={busy} act={act} onGone={() => setSlug(null)} onLeft={(fault) => (typeof fault === "string" ? setError(`"${title(slug)}" was not saved. ${fault}`) : load())} /> : null}
      </div>
    </main>
  );
}

function Episodes({ desk, jobs, onOpen }) {
  const rows = [...desk.episodes].sort((a, b) => (a.number || 1e6) - (b.number || 1e6)).reverse();
  if (!rows.length) return <p className="sl-empty">No episodes yet. Start one from the articles the Journal has published.</p>;
  return (
    <div className="core-table-wrap">
      <table className="core-table sl-pod-table">
        <thead>
          <tr>
            <th>Episode</th>
            <th>Stage</th>
            <th>Template</th>
            <th>Length</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((e) => {
            const [label, tone] = NEXT[e.next];
            const making = jobs.some((j) => live(j) && j.episodes.includes(e.slug));
            return (
              <tr key={e.slug}>
                <td>
                  <button type="button" className="sl-uni-name" onClick={() => onOpen(e.slug)}>
                    <span aria-hidden>{e.number || "·"}</span>
                    <span>
                      <strong>{e.title}</strong>
                      <small>{e.published ? `Published ${day(e.published)}` : `Draft, from ${plural(e.basedOn.length, "article")}`}</small>
                    </span>
                  </button>
                </td>
                <td><span className={`core-status ${making ? "is-info" : tone}`}>{making ? "Working" : label}</span></td>
                <td className="sl-dim">{e.format || "Briefing"}</td>
                <td className="sl-dim">{e.audio ? clock(e.audio.seconds) : `${e.words.toLocaleString()} words`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function NewEpisode({ desk, busy, act, onDone }) {
  const [title, setTitle] = useState("");
  const [format, setFormat] = useState("story");
  const [angle, setAngle] = useState("");
  const [from, setFrom] = useState([]);
  const [find, setFind] = useState("");
  const [all, setAll] = useState(false);
  const [top, setTop] = useState([]); // a chosen pair is listed first, so it can be seen
  const byId = useMemo(() => new Map(desk.articles.map((a) => [a.slug, a])), [desk.articles]);
  const q = find.trim().toLowerCase();
  const list = desk.articles.filter((a) => from.includes(a.slug) || ((all || q || !a.usedIn.length) && (!q || `${a.title} ${a.section}`.toLowerCase().includes(q)))).sort((a, b) => top.includes(b.slug) - top.includes(a.slug));
  const toggle = (id) => setFrom((f) => (f.includes(id) ? f.filter((x) => x !== id) : f.length < 4 ? [...f, id] : f));
  const create = () =>
    act("create", async () => {
      await api.universe("podcast", "POST", { title, format, from, angle });
      onDone();
      return "Claude is writing it, then checking every line against the articles. That can take ten minutes or more. You can leave this page.";
    });
  return (
    <section className="core-card sl-uni-panel" aria-label="New episode">
      <h2>New episode</h2>
      <input className="sl-input sl-new__title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Working title" maxLength={120} aria-label="Working title" autoFocus />
      <div className="sl-kinds sl-pod-kinds" role="radiogroup" aria-label="Template">
        {Object.entries(desk.formats).map(([id, f]) => (
          <button key={id} type="button" role="radio" aria-checked={format === id} className={`sl-kind${format === id ? " is-on" : ""}`} onClick={() => setFormat(id)}>
            <strong>{f.label}</strong>
            <span>{f.for}</span>
          </button>
        ))}
      </div>
      <div className="sl-uni-cols">
        <div>
          <div className="sl-tools">
            <h3>From these articles</h3>
            <span className="sl-count">{from.length} of 4</span>
            <input className="sl-input sl-uni-find" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find" aria-label="Find an article" />
            <label className="sl-dim sl-pod-check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show used ones</label>
          </div>
          <ul className="sl-pod-articles">
            {list.map((a) => (
              <li key={a.slug}>
                <label className="sl-pod-check">
                  <input type="checkbox" checked={from.includes(a.slug)} disabled={!from.includes(a.slug) && from.length >= 4} onChange={() => toggle(a.slug)} />
                  <span>
                    {a.title}
                    <small className="sl-dim">{[a.section, day(`${a.published}T12:00:00`), a.usedIn.length ? "already in an episode" : ""].filter(Boolean).join(" · ")}</small>
                  </span>
                </label>
              </li>
            ))}
            {list.length ? null : <li className="sl-dim">No article matches.</li>}
          </ul>
        </div>
        <div>
          <Field label="Angle" hint="Optional. The thread to pull, or who it is for.">
            <GrowingText value={angle} onChange={setAngle} maxLength={1500} />
          </Field>
          {desk.pairs.length ? <h3>Belong together</h3> : null}
          {desk.pairs.slice(0, 4).map((p) => (
            <button key={p.articles.join()} type="button" className="sl-pod-pair" onClick={() => { setFrom(p.articles); setTop(p.articles); }}>
              {p.articles.map((id) => <span key={id}>{byId.get(id)?.title}</span>)}
              <small className="sl-dim">{p.why}</small>
            </button>
          ))}
        </div>
      </div>
      <p className="sl-dim">An episode may only say what its articles say. Report a new story as an article first. Articles as of {desk.asOf ? day(desk.asOf) : "an unknown date"}.</p>
      <div className="core-actions">
        {HAS_CHAT && desk.can.write ? (
          <button type="button" className="core-button is-primary" disabled={Boolean(busy) || !title.trim() || !from.length} onClick={create}>
            Write with Claude
          </button>
        ) : (
          <span className="sl-dim">Writing needs Claude Code, signed in on this Mac.</span>
        )}
        <button type="button" className="core-button is-ghost" onClick={onDone}>Cancel</button>
      </div>
    </section>
  );
}

function Episode({ slug, desk, ended, making, busy, act, onGone, onLeft }) {
  const [ep, setEp] = useState(null);
  const [script, setScript] = useState(null); // what is on screen; ep.script is what is saved
  const [dirty, setDirty] = useState(false);
  const [failed, setFailed] = useState("");
  const [tab, setTab] = useState("lines");
  const player = useRef(null);
  const held = useRef(null); // the unsaved words, for the moments this page has no say in: a job ending, or leaving
  held.current = dirty ? { rev: ep.rev, script } : null;

  const take = (next) => {
    setEp(next);
    setScript(next.script);
    setDirty(false);
  };
  useEffect(() => {
    let on = true;
    // Words still being typed are kept. If the script changed underneath them, saving says so.
    api.universe(`podcast/${slug}`).then((next) => on && !held.current && take(next), (e) => on && setFailed(e.message));
    return () => {
      on = false;
    };
  }, [slug, ended]);
  // Leaving keeps what was typed, as every other editor here does.
  useEffect(
    () => () => {
      if (held.current) api.universe(`podcast/${slug}`, "PATCH", held.current).then(onLeft, (e) => onLeft(e.message));
    },
    [slug] // eslint-disable-line react-hooks/exhaustive-deps
  );

  if (!ep) return failed ? <p className="core-notice is-error">{failed}</p> : <p className="sl-loading">Reading the script…</p>;

  const step = (what, body = {}) => act(what, async () => { const r = await api.universe(`podcast/${slug}`, "POST", { do: what, ...body }); if (r.slug) take(r); });
  const change = (patch) => {
    setScript((s) => ({ ...s, ...patch }));
    setDirty(true);
  };
  const save = () => act("save", async () => { take(await api.universe(`podcast/${slug}`, "PATCH", { rev: ep.rev, script })); return "Saved. The facts need checking again whenever the words change."; });
  const remove = () =>
    window.confirm(`Remove "${ep.title}"? The draft moves to a folder in the podcast desk; nothing is erased.`) &&
    act("remove", async () => {
      await api.universe(`podcast/${slug}`, "DELETE");
      onGone();
    });
  const draft = ep.status !== "published";
  const locked = !draft || making;
  const notes = notesByLine(ep.faults, draft ? ep.audit.open : []);
  const playFrom = (at) => {
    if (!player.current) return;
    player.current.currentTime = Math.max(0, at - 0.2);
    player.current.play();
  };
  const at = STEPS.findIndex(([id]) => id === ep.next);

  return (
    <>
      {draft ? (
        <ol className="sl-pod-steps" aria-label="Steps">
          {STEPS.map(([id, label], i) => (
            <li key={id} className={i < at ? "is-done" : i === at ? "is-now" : ""} aria-current={i === at ? "step" : undefined}>{label}</li>
          ))}
        </ol>
      ) : null}
      <section className="core-card sl-uni-panel" aria-label="Next step">
        {dirty ? (
          <>
            <h2>You have changes that are not saved</h2>
            <div className="core-actions">
              <button type="button" className="core-button is-primary" disabled={Boolean(busy) || making} onClick={save}>Save changes</button>
              <button type="button" className="core-button is-ghost" onClick={() => take(ep)}>Undo them</button>
            </div>
          </>
        ) : (
          <Next ep={ep} desk={desk} making={making} busy={busy} step={step} act={act} />
        )}
        {ep.audio && !dirty ? <audio ref={player} controls preload="metadata" src={podcastSound(slug, "episode", ep.audio.version)} /> : null}
        {notes[""]?.length && !dirty ? <ul className="sl-pod-notes">{notes[""].map((n) => <li key={n}>{n}</li>)}</ul> : null}
      </section>

      <div className="sl-uni-bar">
        <div className="sl-seg" role="group" aria-label="Show">
          {[["lines", "Script"], ["page", "Page text"]].map(([id, label]) => (
            <button key={id} type="button" aria-pressed={tab === id} className={tab === id ? "is-on" : ""} onClick={() => setTab(id)}>{label}</button>
          ))}
        </div>
        <span className="sl-dim">
          {ep.format || "Briefing"}, {ep.words.toLocaleString()} words, from {plural(ep.basedOn.length, "article")}
        </span>
      </div>
      <fieldset className="sl-pod-form" disabled={locked}>
        {tab === "lines" ? <Lines ep={ep} desk={desk} chapters={script.chapters || []} notes={dirty ? {} : notes} onChange={(chapters) => change({ chapters })} onPlay={ep.times.length && !dirty ? playFrom : null} /> : <PageText script={script} change={change} />}
      </fieldset>
      {draft ? (
        <div className="core-actions">
          <button type="button" className="core-button is-ghost" disabled={Boolean(busy) || making} onClick={remove}><Trash2 size={14} /> Remove this draft</button>
        </div>
      ) : null}
    </>
  );
}

/** The one thing this episode is waiting for, and the button that does it. */
function Next({ ep, desk, making, busy, step, act }) {
  const [name, setName] = useState("");
  const [heard, setHeard] = useState(false);
  const [byHand, setByHand] = useState(""); // shown when the window refuses the clipboard
  const copy = async (text, said) => {
    const ok = await copyText(text);
    setByHand(ok ? "" : text);
    return ok ? said : "This window would not copy it. Select the text below and copy it by hand.";
  };
  const paste = byHand ? <textarea className="sl-input" rows={8} readOnly value={byHand} aria-label="The request" onFocus={(e) => e.target.select()} /> : null;
  const off = Boolean(busy) || making;
  const go = (what, label, ok = true) => (
    <button type="button" className="core-button is-primary" disabled={off || !ok} onClick={() => step(what)}>{label}</button>
  );
  if (making) return <h2>Working on it</h2>;
  if (ep.next === "published") return <h2>Episode {ep.number}, published {day(ep.published)}</h2>;
  if (ep.next === "script")
    return (
      <>
        <h2>The script has {plural(ep.faults.length, "thing")} to fix</h2>
        <p className="sl-dim">Each one is marked on its line below.</p>
      </>
    );
  if (ep.next === "audit")
    return (
      <>
        <h2>Check the facts</h2>
        <p className="sl-dim">Claude reads every line against the article it came from, fixes what it overstates once, and lists the rest for you.</p>
        <div className="core-actions">{HAS_CHAT && desk.can.write ? go("audit", "Check the facts") : <span className="sl-dim">This needs Claude Code, signed in on this Mac.</span>}</div>
      </>
    );
  const read = desk.can.read ? (
    <div className="sl-pod-read">
      {ep.scratch ? (
        <>
          <span className="sl-dim">Plain read, for checking the script by ear:</span>
          <audio controls preload="metadata" src={podcastSound(ep.slug, "scratch", ep.scratch.version)} />
        </>
      ) : ep.next === "voices" ? (
        <button type="button" className="core-button" disabled={off} onClick={() => step("read")}>Hear a plain read first</button>
      ) : null}
    </div>
  ) : null;
  if (ep.next === "voices") {
    const { all, missing, unheard, bad, credits, list, ask } = ep.takes;
    // Copied inside the click: a Mac window refuses the clipboard once a call has been waited for. Then the list it names is written.
    const request = () =>
      act("request", async () => {
        const said = await copy(ask, "Copied. Paste it into a Claude session that has the Higgsfield connector. This page moves on when the takes are in.");
        await api.universe(`podcast/${ep.slug}`, "POST", { do: "request" });
        return said;
      });
    return (
      <>
        <h2>{missing ? `Make ${missing === all ? "the voices" : plural(missing, "voice take")}` : unheard ? "Check the takes" : `${plural(bad, "take")} came out wrong`}</h2>
        {missing ? <p className="sl-dim">{plural(missing, "take")}, about {credits} Higgsfield credits. The connector that makes them only answers in a Claude session, so you hand it a request. The plain read is free.</p> : null}
        {!missing && unheard ? <p className="sl-dim">Every take is listened to on this Mac and compared with the script, word by word.</p> : null}
        {bad ? (
          <ul className="sl-pod-notes">
            {list.filter((t) => t.state === "bad").map((t) => (
              <li key={t.key}>
                Chapter {t.chapter}, "{t.opens.slice(0, 70)}": {t.lost ? "a line was not heard. " : ""}{t.odd.slice(0, 3).map((o) => `"${o.script}" came out as "${o.heard || "nothing"}"`).join(", ")}{" "}
                <button type="button" className="sl-link" disabled={off} onClick={() => step("redo", { key: t.key })}>Make it again</button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="core-actions">
          {missing ? <button type="button" className="core-button is-primary" disabled={off} onClick={request}><ClipboardCopy size={15} /> Copy the request for Claude</button> : unheard ? go("check", "Listen to the takes", desk.can.hear) : null}
          {missing ? <button type="button" className="core-button" disabled={off} onClick={() => act("look", async () => {})}>Look again</button> : null}
          {read}
        </div>
        {paste}
      </>
    );
  }
  if (ep.next === "mix")
    return (
      <>
        <h2>Mix it</h2>
        <p className="sl-dim">Cuts the takes into lines, adds the music and background sound, then listens to the result for lost words. A few minutes.</p>
        <div className="core-actions">{go("mix", "Mix the episode", desk.can.mix && desk.can.hear)}</div>
      </>
    );
  const who = name.replace(/["'`$\\\n]/g, "").trim();
  const publish = `I have listened to all of the podcast episode "${ep.title}" (${ep.slug}) and read its page. Publish it in my name.\n\nIn ${desk.desk}, run:\n\n${ep.publish} "${who}"\n\nThen commit what it wrote on a new branch, open a pull request, and switch that folder back to the branch it was on, so the apps can go on using it. It goes live when the pull request is merged.`;
  return (
    <>
      <h2>Listen to it</h2>
      <p className="sl-dim">
        {clock(ep.audio.seconds)}. {ep.proof ? `${ep.proof.heard.toLocaleString()} of ${ep.proof.words.toLocaleString()} words were heard in the finished mix.` : ""} Nobody has listened yet, and that is the last check.
      </p>
      {ep.proof?.lost.length ? <ul className="sl-pod-notes">{ep.proof.lost.map((l) => <li key={l}>Not heard: {l}</li>)}</ul> : null}
      <div className="sl-pod-publish">
        <label className="sl-pod-check"><input type="checkbox" checked={heard} onChange={(e) => setHeard(e.target.checked)} /> I listened to the whole episode</label>
        <input className="sl-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" aria-label="Your name" maxLength={80} />
        <button type="button" className="core-button is-primary" disabled={off || !heard || !who} onClick={() => act("publish", () => copy(publish, "Copied. Paste it into Claude Code. Nothing is public until its pull request is merged."))}>
          <ClipboardCopy size={15} /> Copy the publish request
        </button>
        <button type="button" className="core-button" disabled={off} onClick={() => step("open")}><ExternalLink size={14} /> See its page</button>
      </div>
      {paste}
    </>
  );
}

function Lines({ ep, desk, chapters, notes, onChange, onPlay }) {
  const [open, setOpen] = useState(null);
  const names = useMemo(() => new Map(desk.articles.map((a) => [a.slug, a.title])), [desk.articles]);
  const setLines = (ci, lines) => onChange(chapters.map((c, i) => (i === ci ? { ...c, lines } : c)));
  let n = -1;
  return chapters.map((chapter, ci) => (
    <section key={ci} className="sl-pod-chapter">
      <div className="sl-tools">
        <span className="sl-count">{ci + 1}</span>
        <input className="sl-input" value={chapter.title} onChange={(e) => onChange(chapters.map((c, i) => (i === ci ? { ...c, title: e.target.value } : c)))} aria-label={`Chapter ${ci + 1} title`} />
      </div>
      {chapter.lines.map((line, li) => {
        n += 1;
        const at = ep.times[n];
        const id = `${ci + 1}.${li + 1}`;
        const edit = (patch) => setLines(ci, chapter.lines.map((l, i) => (i === li ? { ...l, ...patch } : l)));
        const cue = (key, value) => edit({ cue: { ...line.cue, [key]: value } });
        const drifted = Boolean(line.say) && bare(line.say) !== bare(line.text);
        const more = open === id || drifted;
        const speakers = Object.keys(ep.hosts);
        return (
          <div key={li} className={`sl-pod-line${notes[id] ? " is-marked" : ""}`}>
            <div className="sl-pod-who">
              <button type="button" className="sl-link" title="Change who says it" onClick={() => edit({ who: speakers[(speakers.indexOf(line.who) + 1) % speakers.length] })}>{ep.hosts[line.who] || line.who || "Who?"}</button>
              {onPlay && at !== undefined ? <a role="button" tabIndex={0} className="sl-icon is-quiet is-small" title={`Play from ${clock(at)}`} aria-label={`Play from ${clock(at)}`} onClick={() => onPlay(at)} onKeyDown={(e) => e.key === "Enter" && onPlay(at)}><Play size={12} /></a> : null}
            </div>
            <div className="sl-pod-words">
              <GrowingText value={line.text} onChange={(text) => edit({ text })} rows={1} aria-label={`Line ${id}`} />
              {(notes[id] || []).map((t) => <p key={t} className="sl-pod-note">{t}</p>)}
              {drifted ? <p className="sl-pod-note">The delivery below still says the old words. Change it to match, or empty it.</p> : null}
              {more ? (
                <div className="sl-pod-more">
                  <Field label="Delivery" hint="The same words, with directions in square brackets.">
                    <GrowingText value={line.say || ""} onChange={(say) => edit({ say })} rows={1} />
                  </Field>
                  <div className="sl-tools">
                    <label className="sl-dim">Starts early <input type="number" className="sl-input sl-pod-num" min={0} max={1.5} step={0.1} value={line.over ?? ""} onChange={(e) => edit({ over: e.target.value === "" ? undefined : Number(e.target.value) })} /> s</label>
                    <label className="sl-dim">Pause before <input type="number" className="sl-input sl-pod-num" min={0} max={3} step={0.1} value={line.pause ?? ""} onChange={(e) => edit({ pause: e.target.value === "" ? undefined : Number(e.target.value) })} /> s</label>
                    <Cue label="Plays first" value={line.cue?.break} from={desk.sounds.break} onChange={(v) => cue("break", v)} />
                    <Cue label="Music under it" value={line.cue?.bed} from={{ none: "Stop the music", ...desk.sounds.bed }} onChange={(v) => cue("bed", v)} />
                    <Cue label="Place" value={line.cue?.sound} from={desk.sounds.sound} onChange={(v) => cue("sound", v)} />
                  </div>
                  <div className="sl-chips" role="group" aria-label="Articles this line came from">
                    {ep.basedOn.map((s) => {
                      const on = (line.from || []).includes(s);
                      return <button key={s} type="button" aria-pressed={on} className={`sl-chip${on ? " is-on" : ""}`} onClick={() => edit({ from: on ? line.from.filter((x) => x !== s) : [...(line.from || []), s] })}>{names.get(s) || s}</button>;
                    })}
                  </div>
                </div>
              ) : null}
            </div>
            <div className="sl-pod-tools">
              <button type="button" className="sl-icon is-quiet is-small" title="Delivery, sound and sources" aria-label={`Delivery, sound and sources of line ${id}`} aria-expanded={more} onClick={() => setOpen(open === id ? null : id)}><SlidersHorizontal size={13} /></button>
              <button type="button" className="sl-icon is-quiet is-small" title="Add a line after it" aria-label={`Add a line after ${id}`} onClick={() => setLines(ci, [...chapter.lines.slice(0, li + 1), { who: speakers.find((s) => s !== line.who) || line.who, text: "", from: [] }, ...chapter.lines.slice(li + 1)])}><Plus size={13} /></button>
              <button type="button" className="sl-icon is-quiet is-small" title="Cut this line" aria-label={`Cut line ${id}`} disabled={chapter.lines.length === 1} onClick={() => setLines(ci, chapter.lines.filter((_, i) => i !== li))}><X size={13} /></button>
            </div>
          </div>
        );
      })}
    </section>
  ));
}

function Cue({ label, value, from, onChange }) {
  return (
    <label className="sl-dim">
      {label}{" "}
      <select className="sl-select is-small" value={value || ""} onChange={(e) => onChange(e.target.value)} title={from[value] || ""}>
        <option value="">Nothing</option>
        {Object.entries(from).map(([id, mood]) => <option key={id} value={id} title={mood}>{id === "none" ? mood : id}</option>)}
      </select>
    </label>
  );
}

function PageText({ script, change }) {
  const faq = script.faq || [];
  const setFaq = (i, patch) => change({ faq: faq.map((f, n) => (n === i ? { ...f, ...patch } : f)) });
  return (
    <div className="sl-form">
      <Field label="Title"><input className="sl-input" value={script.title || ""} onChange={(e) => change({ title: e.target.value })} maxLength={120} /></Field>
      <Field label="Description" hint="For search and the feed. Under 160 characters reads best."><GrowingText value={script.description || ""} onChange={(description) => change({ description })} /></Field>
      <Field label="Summary" hint="Shown under the headline. It tells the whole thing outright."><GrowingText value={script.summary || ""} onChange={(summary) => change({ summary })} /></Field>
      <Field label="What it adds" hint="What this episode does that its articles do not."><GrowingText value={script.angle || ""} onChange={(angle) => change({ angle })} /></Field>
      <Field label="Takeaways" hint="One a line."><GrowingText value={(script.takeaways || []).join("\n")} onChange={(v) => change({ takeaways: v.split("\n") })} /></Field>
      {faq.map((f, i) => (
        <Field key={i} label={`Question ${i + 1}`}>
          <input className="sl-input" value={f.q} onChange={(e) => setFaq(i, { q: e.target.value })} aria-label={`Question ${i + 1}`} />
          <GrowingText value={f.a} onChange={(a) => setFaq(i, { a })} aria-label={`Answer ${i + 1}`} />
        </Field>
      ))}
    </div>
  );
}
