"use client";

// Culture Engine — a desk's articles, above the graphics in Review and Approved.
// Shown when it has any (lib/articles.js).
//
//   Review    an article Claude wrote waits here: read it, then approve or reject
//   Approved  a desk with a journal downloads the journal folder (article.json +
//             the story's approved graphics) for the journal's repository; a desk
//             without one adds it to its podcast. Either way it is then marked exported
//
// An article written from a researched topic also lists anything in it that its
// pages do not bear out (lib/factCheck.js), for the person deciding.
//
// Words are drawn as text, never as markup: the three marks an article may
// carry (**bold**, *italic*, [text](link)) are shown as written.

import { useCallback, useEffect, useState } from "react";
import { Download, FileText, Mic } from "lucide-react";
import { api, q } from "./api.js";

const STATUS = { needs_review: ["In review", "warning"], approved: ["Approved", "success"], exported: ["Exported", "info"], rejected: ["Rejected", "neutral"] };

function Block({ block }) {
  if (block.type === "h2") return <h3>{block.text}</h3>;
  if (block.type === "h3") return <h4>{block.text}</h4>;
  if (block.type === "quote") return <blockquote>{block.text}<cite>{block.cite}</cite></blockquote>;
  if (block.type === "stat") return <p><strong>{block.figure}</strong> {block.text}</p>;
  if (block.type === "list" || block.type === "callout") {
    const List = block.ordered ? "ol" : "ul";
    return (
      <>
        {block.title ? <h4>{block.title}</h4> : null}
        <List>{block.items.map((item, i) => <li key={i}>{item}</li>)}</List>
      </>
    );
  }
  return <p>{block.text}</p>;
}

function Check({ check }) {
  if (!check) return null;
  if (!check.faults.length) return <p className="core-notice is-success">Every figure, month and quotation was found in the {check.pages} pages that were read. Whether it is fair is yours to judge.</p>;
  return (
    <div className="core-notice is-warning culture-article__check">
      <strong>{check.faults.length} point{check.faults.length === 1 ? "" : "s"} to settle before you approve it</strong>
      <ul>{check.faults.map((fault, i) => <li key={i}>{fault}</li>)}</ul>
    </div>
  );
}

function ArticleBody({ tenantId, id }) {
  const [state, setState] = useState(null);
  useEffect(() => {
    let live = true;
    api(`/api/articles/${encodeURIComponent(id)}?${q({ tenantId })}`).then((data) => live && setState(data), (error) => live && setState({ error: error.message }));
    return () => { live = false; };
  }, [tenantId, id]);
  if (!state) return <p className="culture-dim">Loading…</p>;
  if (state.error) return <p className="culture-dim">{state.error}</p>;
  const a = state.article.payload;
  return (
    <div className="culture-article__read">
      <p className="culture-dim">{state.url ? `Will publish at ${state.url}` : `For ${state.home.name}'s podcast. It has no public page.`}</p>
      <Check check={state.check} />
      <p className="culture-article__dek">{a.dek}</p>
      {a.body.map((block, i) => <Block key={i} block={block} />)}
      {a.faq?.length ? (
        <>
          <h4>FAQ</h4>
          {a.faq.map((f, i) => <p key={i}><strong>{f.q}</strong> {f.a}</p>)}
        </>
      ) : null}
      <h4>Sources</h4>
      <ol>{a.sources.map((s, i) => <li key={i}>{s.title || s.name}{s.title ? `, ${s.name}` : ""} <span className="culture-dim">{s.url}</span></li>)}</ol>
    </div>
  );
}

export function Articles({ tenantId, status, caps, setNotice, onChanged, arrivals }) {
  const review = status === "needs_review";
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api(`/api/articles?${q({ tenantId, status: review ? "needs_review" : "approved,exported" })}`));
    } catch {
      setData({ journal: null, home: null, articles: [] });
    }
  }, [tenantId, review]);
  useEffect(() => { load(); }, [load, arrivals]);

  async function decide(article, next) {
    setBusy(true);
    try {
      await api(`/api/articles/${encodeURIComponent(article.id)}?${q({ tenantId })}`, { method: "PATCH", body: JSON.stringify({ status: next }) });
      setNotice({ tone: "success", text: next === "approved" ? `Approved "${article.title}". ${data.journal ? "Download it for the journal from Approved." : "Add it to the podcast from Approved."}` : next === "rejected" ? "Article rejected." : "Article sent back to Review." });
      await Promise.all([load(), onChanged?.()]);
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setBusy(false);
    }
  }

  async function download(article) {
    setBusy(true);
    try {
      const response = await fetch(`/api/articles/${encodeURIComponent(article.id)}/export?${q({ tenantId, format: "zip" })}`, { method: "POST", headers: { Accept: "application/zip, application/json" } });
      if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || "The download failed.");
      const url = URL.createObjectURL(await response.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `${article.slug}.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      const graphics = Number(response.headers.get("x-article-graphics") || 0);
      setNotice({ tone: "success", text: `Saved ${article.slug}.zip with ${graphics} graphic${graphics === 1 ? "" : "s"}. Unzip it into the journal's articles folder; it goes live when that change is merged.` });
      await load();
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setBusy(false);
    }
  }

  async function addToShow(article) {
    setBusy(true);
    try {
      await api(`/api/podcast/articles/${encodeURIComponent(article.id)}/add?${q({ tenantId })}`, { method: "POST" });
      setNotice({ tone: "success", text: `"${article.title}" is in the podcast. Write its script from the Podcast tab.` });
      await load();
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setBusy(false);
    }
  }

  if (!data?.home || !data.articles.length) return null;
  return (
    <section className="core-card culture-articles" aria-label="Articles">
      <div className="core-card__header">
        <div>
          <h2>Articles</h2>
          <p>{review ? `Written for ${data.home.name}${data.journal ? "" : "'s podcast"}. Read each one before you approve it.` : data.journal ? `Approved for ${data.journal.name}. Nothing is published from here: download the folder for the journal's repository.` : `Approved for ${data.home.name}'s podcast. An episode is written only from the articles you add to it.`}</p>
        </div>
        <span className="core-count">{data.articles.length}</span>
      </div>
      <ul className="culture-articles__list">
        {data.articles.map((article) => {
          const [label, tone] = article.status === "exported" && !data.journal ? ["In the podcast", "success"] : STATUS[article.status] || [article.status, "neutral"];
          return (
            <li key={article.id}>
              <div className="culture-articles__row">
                <FileText size={18} aria-hidden />
                <div className="culture-articles__text">
                  <strong>{article.title}</strong>
                  <p className="culture-dim">{[article.section, `${article.words} words`, `${article.sources} source${article.sources === 1 ? "" : "s"}`, article.writtenBy ? `written in ${{ chat: "Chat", research: "Podcast" }[article.writtenBy] || "Claude Code"}` : null].filter(Boolean).join(" · ")}</p>
                  <p className="culture-dim">Story: {article.story}</p>
                </div>
                <span className={`core-status is-${tone}`}>{label}</span>
                <div className="core-actions">
                  <button type="button" className="core-button is-ghost" onClick={() => setOpen(open === article.id ? null : article.id)}>{open === article.id ? "Close" : "Read"}</button>
                  {review ? (
                    <>
                      {caps.write ? <button type="button" className="core-button is-ghost" disabled={busy} onClick={() => decide(article, "rejected")}>Reject</button> : null}
                      {caps.approve ? <button type="button" className="core-button" disabled={busy} onClick={() => decide(article, "approved")}>Approve</button> : null}
                    </>
                  ) : (
                    <>
                      {caps.write ? <button type="button" className="core-button is-ghost" disabled={busy} onClick={() => decide(article, "needs_review")}>Back to review</button> : null}
                      {!caps.write ? null : data.journal ? (
                        <button type="button" className="core-button" disabled={busy} onClick={() => download(article)}><Download size={15} /> For the journal (ZIP)</button>
                      ) : (
                        <button type="button" className="core-button" disabled={busy} onClick={() => addToShow(article)}><Mic size={15} /> {article.status === "exported" ? "Add again" : "Add to the podcast"}</button>
                      )}
                    </>
                  )}
                </div>
              </div>
              {open === article.id ? <ArticleBody tenantId={tenantId} id={article.id} /> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
