-- 009_research.sql: the pages a story was researched from (lib/research.js), before its article.
--
-- One row per story. links are the addresses to read; pages is what the app itself read at each,
-- with the text, so every figure, date and quote in the article can be looked up; sites is the same
-- list without the text, for the topic list. angle and format are what the editor picked for the
-- episode the article is meant for (lib/topics.js).

create table if not exists culture_research (
  id text primary key,
  team_id text not null,
  tenant_id text not null,
  item_id text not null references culture_items(id) on delete cascade,
  title text,
  angle text,
  format text,
  links jsonb not null default '[]',
  pages jsonb not null default '[]',
  sites jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists culture_research_item_idx on culture_research (team_id, tenant_id, item_id);
