-- 002_chat.sql: the Chat tab's history (2026-12-11). Applied by lib/db.js on every start;
-- every statement is idempotent.
--
-- The conversation Claude reads lives in Claude Code's own session (session_id, resumed on
-- every turn). These rows are what the window shows: what was asked, what came back, which
-- web searches ran. Scoped by team and desk like every other table here.

create table if not exists culture_chat_threads (
  id text primary key,
  team_id text not null,
  tenant_id text not null,
  title text not null,
  -- The Claude Code session this chat resumes. Null until the first answer, and again if
  -- Claude Code loses the session (the next message then starts a fresh one).
  session_id text,
  model text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists culture_chat_threads_tenant_idx on culture_chat_threads (team_id, tenant_id, updated_at desc);

create table if not exists culture_chat_messages (
  id text primary key,
  thread_id text not null references culture_chat_threads(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  text text not null default '',
  -- assistant rows: done | stopped (the editor pressed Stop) | error
  status text not null default 'done' check (status in ('done', 'stopped', 'error')),
  error text,
  -- the web searches it ran: [{ "name": "WebSearch", "query": "…" }]
  tools jsonb not null default '[]',
  model text,
  -- Claude Code's estimate of what the turn would cost at API prices. A subscription
  -- is not billed per token; this is only a sense of size.
  cost_usd numeric,
  duration_ms integer,
  created_at timestamptz not null default now()
);
create index if not exists culture_chat_messages_thread_idx on culture_chat_messages (thread_id, created_at);
