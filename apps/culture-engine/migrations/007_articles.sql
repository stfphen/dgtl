-- 007_articles.sql: a long-form article written for a story (lib/articles.js), for a desk that has
-- a journal. One article per story. It waits in Review like a graphic: needs_review, then a person
-- approves it, then an export writes it out as a journal folder and marks it exported.
--
-- payload is the article as written (title, dek, description, section, tags, body blocks, faq,
-- sources). The slug is fixed when the article is first saved, so its address never changes on a
-- rewrite. published_at is the first export: the article's date on the journal.

create table if not exists culture_articles (
  id text primary key,
  team_id text not null,
  tenant_id text not null,
  item_id text not null references culture_items(id) on delete cascade,
  slug text not null,
  title text not null,
  payload jsonb not null default '{}',
  status text not null default 'needs_review' check (status in ('needs_review', 'approved', 'rejected', 'exported')),
  written_by text,
  decided_by text,
  decided_at timestamptz,
  published_at timestamptz,
  exported_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists culture_articles_item_idx on culture_articles (team_id, tenant_id, item_id);
create unique index if not exists culture_articles_slug_idx on culture_articles (team_id, tenant_id, slug);
create index if not exists culture_articles_queue_idx on culture_articles (team_id, tenant_id, status, updated_at desc);
