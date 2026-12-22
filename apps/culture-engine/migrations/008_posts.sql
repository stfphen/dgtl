-- 008_posts.sql: a graphic posted to a social account from the app window (lib/posting.js).
--
-- One row per graphic and network, so the same graphic cannot go to the same account twice.
-- The row is claimed as 'posting' before the network is called. A call that fails leaves it
-- 'failed' and it can be tried again. A row left 'posting' by a crash may or may not be public:
-- only a person, having looked at the account, tells the app to try it again.
--
-- culture_articles.media is where each of the story's graphics is served once the journal
-- publishes the exported folder: [{ assetId, file, url }]. A network fetches a graphic from there.

alter table culture_articles add column if not exists media jsonb not null default '[]';

create table if not exists culture_posts (
  id text primary key,
  team_id text not null,
  tenant_id text not null,
  asset_id text not null references culture_assets(id) on delete cascade,
  network text not null check (network in ('instagram', 'facebook')),
  status text not null default 'posting' check (status in ('posting', 'posted', 'failed')),
  account text,
  remote_id text,
  permalink text,
  caption text,
  image_urls jsonb not null default '[]',
  error text,
  posted_by text,
  posted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists culture_posts_once_idx on culture_posts (team_id, tenant_id, asset_id, network);
