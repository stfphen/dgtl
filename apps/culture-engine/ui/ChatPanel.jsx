// Culture Engine — the Chat tab: a terminal-style chat with Claude on this
// Mac's own Claude sign-in (lib/chat.js). Chats belong to the desk that is
// open; the desk's lane, audience and voice go along as the brief, and Claude
// can work that desk with its own tools (lib/chatTools.js): bring in a link,
// make graphics, rewrite captions. Everything it makes waits in Review.
//
//   Enter sends · Shift+Enter new line · ↑ recalls the last message · Esc stops
//   /new starts a fresh chat · /help lists these
//
// Gold is the Send button only; states use the functional palette.

import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, RefreshCw, Square, Trash2 } from "lucide-react";

async function getJson(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { Accept: "application/json", ...(options.body ? { "Content-Type": "application/json" } : {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || `Request failed (${response.status}).`), { code: data.code, status: response.status });
  return data;
}

const qs = (params) => new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
const seconds = (ms) => (ms ? `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s` : "");
const WINDOW = { five_hour: "5-hour", seven_day: "weekly", seven_day_opus: "weekly Opus", seven_day_sonnet: "weekly Sonnet" };
const HELP = [
  "Enter sends, Shift+Enter adds a line, ↑ brings back your last message, Esc stops an answer.",
  "/new starts a fresh chat. Anything else, slashes included, goes to Claude as written.",
  "Claude can search the web and work this desk: bring in a link, make graphics, rewrite captions in Review.",
  "Everything it makes waits in Review: only you approve and export. It can't open files or run anything on this Mac."
];

// What each desk tool did, for the log. The names are the MCP server's (mcp/tools.mjs).
const DESK_ACTIONS = {
  culture_desk: "read the desk",
  culture_items: "read the desk's stories",
  culture_graphics: "read the graphics",
  culture_view_graphic: "looked at a graphic",
  culture_import_link: "brought in a link",
  culture_package_item: "made graphics for a story",
  culture_edit_captions: "rewrote captions",
  culture_articles: "read the articles",
  culture_write_article: "wrote an article"
};
const DESK_WRITES = new Set(["culture_import_link", "culture_package_item", "culture_edit_captions", "culture_write_article"]);

/** Did this answer make or change graphics? Read from its tools, so a reopened chat shows it too. */
const changedDesk = (message) => (message.tools || []).some((t) => t.desk && t.ok && DESK_WRITES.has(t.name));

function ToolLine({ tool, running }) {
  if (!tool.desk) return <div className="term-line is-dim">⌕ searched the web{tool.query ? `: ${tool.query}` : ""}</div>;
  const action = `▸ ${DESK_ACTIONS[tool.name] || tool.name}${tool.query ? `: ${tool.query}` : ""}`;
  if (tool.ok === false) return <div className="term-line is-err">{action} · {tool.result || "it failed"}</div>;
  if (tool.ok) return <div className={`term-line ${DESK_WRITES.has(tool.name) ? "is-ok" : "is-dim"}`}>{action}{tool.result ? ` · ${tool.result}` : ""}</div>;
  return <div className="term-line is-dim">{action}{running ? " …" : ""}</div>;
}

function limitLine(event) {
  const window = WINDOW[event.window] || "usage";
  const resets = event.resetsAt ? ` It resets ${new Date(event.resetsAt * 1000).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}.` : "";
  if (event.status === "rejected") return `Your plan's ${window} limit is used up.${resets}`;
  const used = typeof event.utilization === "number" ? ` (${Math.round(event.utilization * 100)}% used)` : "";
  return `You're close to your plan's ${window} limit${used}.${resets}`;
}

function Account({ status, onRefresh, checking }) {
  if (!status) return <span className="ce-chat__who">Checking your Claude sign-in…</span>;
  if (!status.signedIn) return <span className="ce-chat__who is-warn">Not signed in</span>;
  const { plan, organization, email } = status.account || {};
  return (
    <span className="ce-chat__who" title={email || undefined}>
      <span className="ce-chat__dot" aria-hidden />
      {[plan || "Claude plan", organization].filter(Boolean).join(" · ")}
      <button type="button" className="core-icon-button ce-chat__mini" onClick={onRefresh} disabled={checking} aria-label="Check the sign-in again" title="Check the sign-in again">
        <RefreshCw size={13} />
      </button>
    </span>
  );
}

// URLs in an answer open in the default browser (the Mac app hands every
// outside link to it). Everything else stays plain text, as in a terminal.
const URL_RE = /https?:\/\/[^\s<>"'`)\]]+/g;
function Linked({ text }) {
  const parts = [];
  let last = 0;
  for (const match of text.matchAll(URL_RE)) {
    const url = match[0].replace(/[.,;:!?]+$/, "");
    if (match.index > last) parts.push(text.slice(last, match.index));
    parts.push(<a key={match.index} className="ce-chat__link" href={url} target="_blank" rel="noreferrer noopener">{url}</a>);
    last = match.index + url.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

function Message({ message, onOpenReview }) {
  if (message.role === "user") {
    return (
      <div className="term-echo">
        <span className="term-ps" aria-hidden>›</span>
        <span className="term-cmd">{message.text}</span>
      </div>
    );
  }
  const meta = [message.model, seconds(message.durationMs)].filter(Boolean).join(" · ");
  return (
    <div className="ce-chat__answer">
      {(message.tools || []).map((tool, i) => <ToolLine key={i} tool={tool} running={message.pending} />)}
      {message.text ? <div className="term-line"><Linked text={message.text} /></div> : null}
      {!message.pending && changedDesk(message) && onOpenReview ? (
        <div className="term-line is-dim ce-chat__review">
          Sent to Review: only you approve and export.
          <button type="button" className="core-button ce-chat__review-button" onClick={onOpenReview}>Open Review</button>
        </div>
      ) : null}
      {message.limit ? <div className="term-line is-warn">{message.limit}</div> : null}
      {message.status === "stopped" ? <div className="term-line is-dim">(stopped)</div> : null}
      {message.status === "error" && message.error ? <div className="term-line is-err">{message.error}</div> : null}
      {message.pending && !message.text ? (
        <div className="term-thinking"><span className="term-dots" aria-hidden><i /><i /><i /></span> thinking</div>
      ) : null}
      {!message.pending && meta ? <div className="term-line is-dim ce-chat__meta">{meta}</div> : null}
    </div>
  );
}

export default function ChatPanel({ tenantId, deskName, onOpenReview, onDeskChanged }) {
  const [status, setStatus] = useState(null);
  const [checking, setChecking] = useState(false);
  const [threads, setThreads] = useState([]);
  const [threadId, setThreadId] = useState(null);
  const [lines, setLines] = useState([]); // messages + local notes
  const [model, setModel] = useState("default");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const logRef = useRef(null);
  const inputRef = useRef(null);
  const reader = useRef(null);
  const pinned = useRef(true);

  const checkStatus = useCallback(async (refresh = false) => {
    setChecking(true);
    try {
      setStatus(await getJson(`/api/chat/status${refresh ? "?refresh=1" : ""}`));
    } catch (e) {
      setStatus({ available: false, signedIn: false, error: e.message });
    } finally {
      setChecking(false);
    }
  }, []);

  const loadThreads = useCallback(async () => {
    try {
      setThreads((await getJson(`/api/chat/threads?${qs({ tenantId })}`)).threads);
    } catch (e) {
      setError(e.message);
    }
  }, [tenantId]);

  useEffect(() => {
    checkStatus();
  }, [checkStatus]);
  useEffect(() => {
    loadThreads();
  }, [loadThreads]);

  // Keep the newest line in view unless the editor scrolled up to read.
  useEffect(() => {
    const log = logRef.current;
    if (log && pinned.current) log.scrollTop = log.scrollHeight;
  }, [lines]);
  const onScroll = () => {
    const log = logRef.current;
    if (log) pinned.current = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  };

  const openThread = useCallback(async (id) => {
    if (busy) return;
    setError("");
    try {
      const data = await getJson(`/api/chat/threads/${encodeURIComponent(id)}?${qs({ tenantId })}`);
      setThreadId(id);
      setLines(data.messages);
      setModel(data.thread.model || "default");
      pinned.current = true;
    } catch (e) {
      setError(e.message);
    }
    inputRef.current?.focus();
  }, [busy, tenantId]);

  const newChat = useCallback(() => {
    if (busy) return;
    setThreadId(null);
    setLines([]);
    setError("");
    inputRef.current?.focus();
  }, [busy]);

  const deleteThread = async () => {
    if (!threadId || busy) return;
    try {
      await getJson(`/api/chat/threads/${encodeURIComponent(threadId)}?${qs({ tenantId })}`, { method: "DELETE" });
      newChat();
      loadThreads();
    } catch (e) {
      setError(e.message);
    }
  };

  const stop = useCallback(async () => {
    await getJson("/api/chat/stop", { method: "POST", body: "{}" }).catch(() => {});
  }, []);

  const note = (text, tone = "dim") => setLines((list) => [...list, { id: `note-${Date.now()}-${list.length}`, role: "note", text, tone }]);

  const send = async (raw) => {
    const text = raw.trim();
    if (!text || busy) return;
    setError("");
    if (text === "/new" || text === "/clear") {
      setDraft("");
      return newChat();
    }
    if (text === "/help") {
      setDraft("");
      HELP.forEach((line) => note(line));
      return;
    }
    if (!status?.signedIn) {
      setError(status?.error || "Claude Code is not signed in on this Mac.");
      return;
    }
    setDraft("");
    setBusy(true);
    pinned.current = true;
    const pendingId = `pending-${Date.now()}`;
    const optimistic = { id: `you-${Date.now()}`, role: "user", text };
    setLines((list) => [...list, optimistic, { id: pendingId, role: "assistant", text: "", tools: [], pending: true }]);
    const patch = (fn) => setLines((list) => list.map((line) => (line.id === pendingId ? fn(line) : line)));

    try {
      const response = await fetch("/api/chat/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
        body: JSON.stringify({ tenantId, threadId, text, model })
      });
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || `Request failed (${response.status}).`);
      }
      reader.current = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finished = false;
      while (!finished) {
        const { value, done } = await reader.current.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline;
        while ((newline = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          if (!line) continue;
          const event = JSON.parse(line);
          if (event.type === "thread") {
            setThreadId(event.thread.id);
            if (!threadId) setThreads((list) => [event.thread, ...list.filter((t) => t.id !== event.thread.id)]);
          } else if (event.type === "user") {
            setLines((list) => list.map((l) => (l.id === optimistic.id ? event.message : l)));
          } else if (event.type === "text") {
            patch((l) => ({ ...l, text: l.text + event.text }));
          } else if (event.type === "tool") {
            patch((l) => ({ ...l, tools: [...l.tools, { name: event.name, query: event.query, desk: event.desk || undefined }] }));
          } else if (event.type === "tool_result") {
            patch((l) => ({ ...l, tools: l.tools.map((t, i) => (i === event.index ? { ...t, ok: event.ok, result: event.result || undefined } : t)) }));
          } else if (event.type === "limit") {
            patch((l) => ({ ...l, limit: limitLine(event) }));
          } else if (event.type === "done") {
            patch((l) => ({ ...event.message, limit: l.limit }));
            if (event.deskChanged) onDeskChanged?.();
            finished = true;
          } else if (event.type === "error") {
            patch((l) => ({ ...l, pending: false, status: "error", error: event.error }));
            finished = true;
          }
        }
      }
      if (!finished) patch((l) => ({ ...l, pending: false, status: "stopped" }));
    } catch (e) {
      patch((l) => ({ ...l, pending: false, status: "error", error: e.message }));
    } finally {
      reader.current = null;
      setBusy(false);
      loadThreads();
      inputRef.current?.focus();
    }
  };

  const lastPrompt = () => [...lines].reverse().find((l) => l.role === "user")?.text || "";
  const onKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send(draft);
    } else if (event.key === "Escape" && busy) {
      event.preventDefault();
      stop();
    } else if (event.key === "ArrowUp" && !draft) {
      const last = lastPrompt();
      if (last) {
        event.preventDefault();
        setDraft(last);
      }
    }
  };

  const models = status?.models?.length ? status.models : [{ value: "default", name: "Default" }];
  const ready = Boolean(status?.signedIn);

  return (
    <div className="chat-shell ce-chat">
      <aside className="chat-threads" aria-label="Chats">
        <button type="button" className="core-button" onClick={newChat} disabled={busy}><Plus size={15} /> New chat</button>
        <div className="chat-threads__list">
          {threads.length ? threads.map((t) => (
            <button key={t.id} type="button" className={`chat-threads__item${t.id === threadId ? " is-active" : ""}`} onClick={() => openThread(t.id)} disabled={busy && t.id !== threadId} title={t.title}>
              {t.title}
            </button>
          )) : <p className="culture-dim ce-chat__none">No chats on this desk yet.</p>}
        </div>
      </aside>

      <section className="term-shell" aria-label="Chat with Claude">
        <header className="ce-chat__bar">
          <span className="term-panel__eyebrow">claude · {deskName}</span>
          <Account status={status} onRefresh={() => checkStatus(true)} checking={checking} />
          <label className="ce-chat__model">
            <span className="culture-sr">Model</span>
            <select value={model} onChange={(e) => setModel(e.target.value)} disabled={busy || !ready}>
              {models.map((m) => <option key={m.value} value={m.value} title={m.description}>{m.name}</option>)}
              {models.some((m) => m.value === model) ? null : <option value={model}>{model}</option>}
            </select>
          </label>
          {threadId ? (
            <button type="button" className="core-icon-button ce-chat__mini" onClick={deleteThread} disabled={busy} aria-label="Delete this chat" title="Delete this chat">
              <Trash2 size={14} />
            </button>
          ) : null}
        </header>

        <div className="term-log" ref={logRef} onScroll={onScroll} role="log" aria-live="polite" tabIndex={0}>
          {status && !status.signedIn ? (
            <div className="chat-unavailable">
              <p>{status.error || "Claude Code is not signed in on this Mac."}</p>
              <p>Chat runs on your Claude plan through Claude Code, never on an API key. After signing in, check again.</p>
              <button type="button" className="core-button" onClick={() => checkStatus(true)} disabled={checking}>
                <RefreshCw size={14} /> {checking ? "Checking…" : "Check again"}
              </button>
            </div>
          ) : null}
          {!lines.length && ready ? (
            <>
              <div className="term-line is-dim">Chat with Claude on your {status.account?.plan || "Claude"} plan. It knows the {deskName} desk&apos;s lane, audience and voice, and can make graphics for it.</div>
              {HELP.map((line) => <div key={line} className="term-line is-dim">{line}</div>)}
            </>
          ) : null}
          {lines.map((line) => line.role === "note"
            ? <div key={line.id} className={`term-line is-${line.tone}`}>{line.text}</div>
            : <Message key={line.id} message={line} onOpenReview={onOpenReview} />)}
        </div>

        <form className="term-input" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
          {error ? <p className="term-line is-err ce-chat__error" role="alert">{error}</p> : null}
          <div className="term-row ce-chat__row">
            <span className="term-ps" aria-hidden>›</span>
            <textarea
              ref={inputRef}
              rows={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={ready ? "Ask about a story, or paste a link to make graphics…" : "Sign in to Claude Code to chat"}
              aria-label="Message"
              autoFocus
            />
            {busy ? (
              <button type="button" className="core-button" onClick={stop}><Square size={13} /> Stop</button>
            ) : (
              <button type="submit" className="core-button is-primary" disabled={!draft.trim()}>Send</button>
            )}
          </div>
          <p className="term-hint">Runs on your Claude plan, not an API key · web search and this desk · nothing posts · /help</p>
        </form>
      </section>
    </div>
  );
}
