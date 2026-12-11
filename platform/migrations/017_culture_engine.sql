-- 017_culture_engine.sql: the Culture Engine (research -> score -> package -> render -> approve)
--
-- Rebuilt from the retired standalone DMTV Culture Engine as a tenant-generic
-- Core module. Every row carries team_id + tenant_id: what a tenant watches,
-- how it scores and how its graphics look all come from that tenant's
-- `culture` config block (lib/culture/settings.js), never from this schema.
--
-- Idempotent like 001-016: every statement is safe to re-run.
--
-- Graphics are not stored. An asset keeps its copy (payload) and the renderer
-- draws it on demand from the tenant's current brand, so a brand change
-- re-skins every draft and the table never holds megabytes of SVG.

create table if not exists culture_sources (
  id text primary key,
  team_id text not null references teams(id) on delete cascade,
  tenant_id text not null references tenants(id) on delete cascade,
  name text not null,
  -- rss | manual | social_tracker  (rss also covers podcast + YouTube channel feeds)
  source_type text not null default 'rss',
  url text,
  platform text,
  category_tags jsonb not null default '[]',
  region_tags jsonb not null default '[]',
  priority_score integer not null default 5 check (priority_score between 0 and 10),
  reliability_score integer not null default 5 check (reliability_score between 0 and 10),
  rights_risk_level text not null default 'low' check (rights_risk_level in ('low', 'medium', 'high')),
  default_attribution text,
  notes text,
  is_active boolean not null default true,
  last_checked_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists culture_sources_tenant_idx on culture_sources (team_id, tenant_id);
-- Starter sources are loaded by name; loading them twice must not duplicate.
create unique index if not exists culture_sources_tenant_name_idx on culture_sources (tenant_id, name);

create table if not exists culture_items (
  id text primary key,
  team_id text not null references teams(id) on delete cascade,
  tenant_id text not null references tenants(id) on delete cascade,
  source_id text references culture_sources(id) on delete set null,
  source_name text,
  source_type text,
  original_url text,
  canonical_url text,
  title text,
  author_or_channel text,
  published_at timestamptz,
  discovered_at timestamptz not null default now(),
  raw_excerpt text,
  raw_text text,
  -- The source's own image. Reference only: never rendered into a graphic.
  thumbnail_url text,
  category_tags jsonb not null default '[]',
  region text,
  content_hash text,
  -- fetched | scored | needs_review | draft_ready | archived | failed
  status text not null default 'fetched',
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists culture_items_tenant_idx on culture_items (team_id, tenant_id, discovered_at desc);
-- Dedupe is per tenant: two tenants may both cover the same story.
create unique index if not exists culture_items_tenant_url_idx on culture_items (tenant_id, canonical_url) where canonical_url is not null;
create unique index if not exists culture_items_tenant_hash_idx on culture_items (tenant_id, content_hash) where content_hash is not null;

-- One analysis per item (re-analysis overwrites): the summary, the per-dimension
-- subscores named by the tenant's config, and the weighted 0-100 score.
create table if not exists culture_item_analyses (
  item_id text primary key references culture_items(id) on delete cascade,
  team_id text not null references teams(id) on delete cascade,
  tenant_id text not null references tenants(id) on delete cascade,
  summary jsonb not null default '{}',
  subscores jsonb not null default '{}',
  final_score integer not null default 0 check (final_score between 0 and 100),
  -- generate | watchlist | archive | needs_human_review
  recommendation text not null default 'archive',
  scoring_explanation text,
  ai_model_used text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists culture_item_analyses_tenant_idx on culture_item_analyses (team_id, tenant_id, final_score desc);

-- One row per deliverable in a package (post, quote card, carousel, ...).
-- Captions ride on the asset; the approval state is the asset's status.
create table if not exists culture_assets (
  id text primary key,
  team_id text not null references teams(id) on delete cascade,
  tenant_id text not null references tenants(id) on delete cascade,
  item_id text not null references culture_items(id) on delete cascade,
  package_id text not null,
  idx integer not null default 0,
  asset_type text not null,
  template_key text not null,
  franchise text,
  target_signal text,
  title text,
  hook text,
  payload jsonb not null default '{}',
  captions jsonb not null default '{}',
  rights_notes text,
  -- needs_review | approved | rejected | exported
  status text not null default 'needs_review' check (status in ('needs_review', 'approved', 'rejected', 'exported')),
  decided_by text,
  decided_at timestamptz,
  ai_model_used text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists culture_assets_queue_idx on culture_assets (team_id, tenant_id, status, created_at desc);
create index if not exists culture_assets_item_idx on culture_assets (item_id);

create table if not exists culture_runs (
  id text primary key,
  team_id text not null references teams(id) on delete cascade,
  tenant_id text not null references tenants(id) on delete cascade,
  -- manual | cron | source
  trigger text not null default 'manual',
  status text not null default 'running' check (status in ('running', 'success', 'partial', 'failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  sources_checked integer not null default 0,
  items_found integer not null default 0,
  items_created integer not null default 0,
  items_scored integer not null default 0,
  packages_generated integer not null default 0,
  errors jsonb not null default '[]'
);
create index if not exists culture_runs_tenant_idx on culture_runs (team_id, tenant_id, started_at desc);
