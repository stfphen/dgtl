// The chat beside the canvas: Claude on this Mac's own Claude sign-in
// (lib/chat.js), adapted from the Culture Engine's Chat tab. It differs in one
// way that matters: it can build. As it answers it creates and edits this
// project's nodes, the canvas updates while the answer streams, and every turn
// that changed something can be undone in one click.
//
//   Enter sends · Shift+Enter new line · ↑ recalls the last message · Esc stops
//
// Gold is the Send button only; states use the functional palette.

import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, RefreshCw, Square, Trash2, Undo2 } from "lucide-react";
import { NODE_TYPES } from "../lib/shared/model.js";
import { api } from "./api.js";
import { TypeIcon, useAutoGrow } from "./bits.jsx";
import Markdown from "./Markdown.jsx";

const seconds = (ms) => (ms ? `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s` : "");
const WINDOW = { five_hour: "5-hour", seven_day: "weekly", seven_day_opus: "weekly Opus", seven_day_sonnet: "weekly Sonnet" };
const VERB = { create: "Added", update: "Updated", delete: "Deleted", link: "Linked", unlink: "Unlinked" };

/** Starters that fit what is open. They fill the box; nothing is sent until you press Enter. */
const STARTERS = {
  none: ["Here's everything I know so far: ", "Read the project and tell me what's missing.", "Build this out: characters, locations, a style and a first storyboard."],
  brief: ["Turn this brief into a strategy and a treatment.", "What questions should this brief answer that it doesn't yet?"],
  strategy: ["Pressure-test this strategy. What's weak?", "Turn the pillars into a content plan."],
  note: ["Work this note into the plan where it belongs."],
  treatment: ["Break this treatment into scenes.", "Cast the bible from this: characters, locations and a style."],
  script: ["Board this script: shots with camera and timing.", "Tighten the dialogue."],
  character: ["Rewrite the look so an image model can't get it wrong.", "Who is missing from the cast?"],
  location: ["Rewrite the look so an image model can't get it wrong."],
  style: ["Sharpen this style: medium, palette, light, lens.", "What should every image keep out?"],
  moodboard: ["What do these references have in common? Write it into the style."],
  storyboard: ["Fill in camera and timing for every shot.", "Check the board for continuity and repeated shots.", "Add the shots this board is missing."]
};

function limitLine(event) {
  const window = WINDOW[event.window] || "usage";
  const resets = event.resetsAt ? ` It resets ${new Date(event.resetsAt * 1000).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}.` : "";
  if (event.status === "rejected") return `Your plan's ${window} limit is used up.${resets}`;
  const used = typeof event.utilization === "number" ? ` (${Math.round(event.utilization * 100)}% used)` : "";
  return `You're close to your plan's ${window} limit${used}.${resets}`;
}

function Account({ status, onRefresh, checking }) {
  if (!status) return <span className="sl-chat__who">Checking your Claude sign-in…</span>;
  if (!status.signedIn) return <span className="sl-chat__who is-warn">Not signed in</span>;
  const { plan, organization, email } = status.account || {};
  return (
    <span className="sl-chat__who" title={email || undefined}>
      <span className="sl-chat__dot" aria-hidden />
      {[plan || "Claude plan", organization].filter(Boolean).join(" · ")}
      <button type="button" className="sl-icon is-quiet is-small" onClick={onRefresh} disabled={checking} aria-label="Check the sign-in again" title="Check the sign-in again">
        <RefreshCw size={12} />
      </button>
    </span>
  );
}

function Change({ change, exists, onOpen }) {
  const label = NODE_TYPES[change.type]?.label || "Node";
  const text = `${VERB[change.op] || "Changed"} ${label.toLowerCase()}`;
  return (
    <li className={`sl-change is-${change.op}`}>
      {change.type ? <TypeIcon type={change.type} size={12} /> : null}
      <span>{text}</span>
      {exists && change.op !== "delete" ? (
        <button type="button" className="sl-link" onClick={() => onOpen(change.nodeId)}>
          {change.title}
        </button>
      ) : (
        <strong>{change.title}</strong>
      )}
      {change.detail && change.op !== "create" ? <small>{change.detail}</small> : null}
    </li>
  );
}

function Message({ message, project, canUndo, onUndo, onOpen }) {
  if (message.role === "user") {
    return (
      <div className="term-echo">
        <span className="term-ps" aria-hidden>
          ›
        </span>
        <span className="term-cmd">{message.text}</span>
      </div>
    );
  }
  const meta = [message.model, seconds(message.durationMs)].filter(Boolean).join(" · ");
  const changes = message.changes || [];
  const ids = new Set(project.nodes.map((n) => n.id));
  return (
    <div className="sl-chat__answer">
      {(message.tools || []).map((tool, i) => (
        <div key={i} className="term-line is-dim">
          ⌕ searched the web{tool.query ? `: ${tool.query}` : ""}
        </div>
      ))}
      {message.text ? <Markdown source={message.text} /> : null}
      {changes.length ? (
        <div className={`sl-changes${message.undone ? " is-undone" : ""}`}>
          <ul>
            {changes.map((change, i) => (
              <Change key={i} change={change} exists={ids.has(change.nodeId)} onOpen={onOpen} />
            ))}
          </ul>
          {message.undone ? (
            <span className="sl-dim">Undone</span>
          ) : canUndo ? (
            <button type="button" className="core-button sl-undo" onClick={() => onUndo(message)}>
              <Undo2 size={14} /> Undo this turn
            </button>
          ) : null}
        </div>
      ) : null}
      {message.limit ? <div className="term-line is-warn">{message.limit}</div> : null}
      {message.status === "stopped" ? <div className="term-line is-dim">(stopped)</div> : null}
      {message.status === "error" && message.error ? <div className="term-line is-err">{message.error}</div> : null}
      {message.pending && !message.text ? (
        <div className="term-thinking">
          <span className="term-dots" aria-hidden>
            <i />
            <i />
            <i />
          </span>{" "}
          {changes.length ? "building" : "thinking"}
        </div>
      ) : null}
      {!message.pending && meta ? <div className="term-line is-dim sl-chat__meta">{meta}</div> : null}
    </div>
  );
}

export default function ChatDock({ projectId, project, focusNode, undoId, actions, onProjectChanged, onOpenNode }) {
  const [status, setStatus] = useState(null);
  const [checking, setChecking] = useState(false);
  const [threads, setThreads] = useState([]);
  const [threadId, setThreadId] = useState(null);
  const [lines, setLines] = useState([]);
  const [model, setModel] = useState("default");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const logRef = useRef(null);
  const inputRef = useAutoGrow(draft);
  const pinned = useRef(true);

  const checkStatus = useCallback(async (refresh = false) => {
    setChecking(true);
    try {
      setStatus(await api.chatStatus(refresh));
    } catch (e) {
      setStatus({ available: false, signedIn: false, error: e.message });
    } finally {
      setChecking(false);
    }
  }, []);

  const loadThreads = useCallback(async () => {
    try {
      const list = (await api.threads(projectId)).threads;
      setThreads(list);
      return list;
    } catch (e) {
      setError(e.message);
      return [];
    }
  }, [projectId]);

  const openThread = useCallback(
    async (id) => {
      setError("");
      try {
        const data = await api.thread(projectId, id);
        setThreadId(id);
        setLines(data.messages);
        setModel(data.thread.model || "default");
        pinned.current = true;
      } catch (e) {
        setError(e.message);
      }
    },
    [projectId]
  );

  useEffect(() => {
    checkStatus();
  }, [checkStatus]);
  // A project opens on its latest chat, so the thread of thought is still there.
  useEffect(() => {
    loadThreads().then((list) => {
      if (list[0]) openThread(list[0].id);
    });
  }, [loadThreads, openThread]);

  useEffect(() => {
    const log = logRef.current;
    if (log && pinned.current) log.scrollTop = log.scrollHeight;
  }, [lines]);
  const onScroll = () => {
    const log = logRef.current;
    if (log) pinned.current = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  };

  const newChat = useCallback(() => {
    if (busy) return;
    setThreadId(null);
    setLines([]);
    setError("");
    inputRef.current?.focus();
  }, [busy, inputRef]);

  const deleteThread = async () => {
    if (!threadId || busy) return;
    if (!window.confirm("Delete this chat? What it built on the canvas stays.")) return;
    try {
      await api.deleteThread(projectId, threadId);
      newChat();
      loadThreads();
    } catch (e) {
      setError(e.message);
    }
  };

  const stop = useCallback(() => api.chatStop().catch(() => {}), []);

  const undo = async (message) => {
    if (busy) return;
    // The snapshot holds the whole project as it stood ahead of the turn, so edits made since go with it.
    if (project.rev !== message.revAfter && !window.confirm("The project has changed since this turn. Undoing puts it back to how it was just before the turn, so those later changes are undone too. Go ahead?")) return;
    if (await actions.undo(message.undoId)) setLines((list) => list.map((l) => (l.id === message.id ? { ...l, undone: true } : l)));
  };

  const send = async (raw) => {
    const text = raw.trim();
    if (!text || busy) return;
    setError("");
    if (text === "/new" || text === "/clear") {
      setDraft("");
      return newChat();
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
    setLines((list) => [...list, optimistic, { id: pendingId, role: "assistant", text: "", tools: [], changes: [], pending: true }]);
    const patch = (fn) => setLines((list) => list.map((line) => (line.id === pendingId ? fn(line) : line)));

    try {
      const response = await api.chatSend(projectId, { threadId, text, model: model === "default" ? undefined : model, focusNodeId: focusNode?.id || null });
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || `Request failed (${response.status}).`);
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finished = false;
      while (!finished) {
        const { value, done } = await reader.read();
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
            setThreads((list) => [event.thread, ...list.filter((t) => t.id !== event.thread.id)]);
          } else if (event.type === "user") {
            setLines((list) => list.map((l) => (l.id === optimistic.id ? event.message : l)));
          } else if (event.type === "text") {
            patch((l) => ({ ...l, text: l.text + event.text }));
          } else if (event.type === "tool") {
            patch((l) => ({ ...l, tools: [...l.tools, { name: event.name, query: event.query }] }));
          } else if (event.type === "change") {
            // The canvas follows along while the answer is still streaming.
            patch((l) => ({ ...l, changes: [...l.changes, event.change] }));
            onProjectChanged();
          } else if (event.type === "limit") {
            patch((l) => ({ ...l, limit: limitLine(event) }));
          } else if (event.type === "done") {
            patch((l) => ({ ...event.message, limit: l.limit }));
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
      setBusy(false);
      // The turn's last word on the project, and the snapshot that now undoes it.
      actions.reload();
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
  const starters = STARTERS[focusNode?.type || "none"] || STARTERS.none;

  return (
    <aside className="sl-chat" aria-label="Chat with Claude">
      <header className="sl-chat__bar">
        <span className="term-panel__eyebrow">claude</span>
        <Account status={status} onRefresh={() => checkStatus(true)} checking={checking} />
        <select className="sl-select is-small sl-chat__model" value={model} onChange={(e) => setModel(e.target.value)} disabled={busy || !ready} aria-label="Model">
          {models.map((m) => (
            <option key={m.value} value={m.value} title={m.description}>
              {m.name}
            </option>
          ))}
          {models.some((m) => m.value === model) ? null : <option value={model}>{model}</option>}
        </select>
      </header>
      <div className="sl-chat__threads">
        <select className="sl-select is-small" value={threadId || ""} onChange={(e) => (e.target.value ? openThread(e.target.value) : newChat())} disabled={busy} aria-label="Chat">
          <option value="">New chat</option>
          {threads.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title}
            </option>
          ))}
        </select>
        <button type="button" className="sl-icon is-quiet is-small" onClick={newChat} disabled={busy || !threadId} aria-label="New chat" title="New chat">
          <Plus size={14} />
        </button>
        <button type="button" className="sl-icon is-quiet is-small" onClick={deleteThread} disabled={busy || !threadId} aria-label="Delete this chat" title="Delete this chat">
          <Trash2 size={13} />
        </button>
      </div>

      <div className="term-log sl-chat__log" ref={logRef} onScroll={onScroll} role="log" aria-live="polite" tabIndex={0}>
        {status && !status.signedIn ? (
          <div className="chat-unavailable">
            <p>{status.error || "Claude Code is not signed in on this Mac."}</p>
            <p>The chat runs on your Claude plan through Claude Code, never on an API key. After signing in, check again.</p>
            <button type="button" className="core-button" onClick={() => checkStatus(true)} disabled={checking}>
              <RefreshCw size={14} /> {checking ? "Checking…" : "Check again"}
            </button>
          </div>
        ) : null}
        {!lines.length && ready ? (
          <div className="sl-chat__intro">
            <strong>Dump it here.</strong>
            <p>The idea, the artist, the references, the deadline, half a thought. Claude sorts it into nodes on the canvas and builds from there: treatments, scripts, a bible, storyboards.</p>
            <p>It writes straight into the project. Every turn that changes something comes with an Undo.</p>
          </div>
        ) : null}
        {lines.map((line) => (
          <Message key={line.id} message={line} project={project} canUndo={!busy && Boolean(line.undoId) && line.undoId === undoId} onUndo={undo} onOpen={onOpenNode} />
        ))}
      </div>

      <form
        className="term-input sl-chat__input"
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
        }}
      >
        {error ? (
          <p className="term-line is-err sl-chat__error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="sl-chat__focus">
          {focusNode ? (
            <>
              <TypeIcon type={focusNode.type} size={12} />
              <span>
                Working on <strong>{focusNode.title}</strong>
              </span>
            </>
          ) : (
            <span>Working on the whole project. Select a node to point Claude at it.</span>
          )}
        </div>
        {ready && !busy && !draft ? (
          <div className="term-suggest">
            {starters.map((starter) => (
              <button
                key={starter}
                type="button"
                className="term-chip"
                onClick={() => {
                  setDraft(starter);
                  inputRef.current?.focus();
                }}
              >
                {starter}
              </button>
            ))}
          </div>
        ) : null}
        <div className="term-row sl-chat__row">
          <span className="term-ps" aria-hidden>
            ›
          </span>
          <textarea ref={inputRef} rows={1} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKeyDown} placeholder={ready ? "Dump an idea or say what to build…" : "Sign in to Claude Code to chat"} aria-label="Message" />
          {busy ? (
            <button type="button" className="core-button" onClick={stop}>
              <Square size={13} /> Stop
            </button>
          ) : (
            <button type="submit" className="core-button is-primary" disabled={!draft.trim()}>
              Send
            </button>
          )}
        </div>
        <p className="term-hint">Runs on your Claude plan, not an API key · edits this project only · can search the web</p>
      </form>
    </aside>
  );
}
