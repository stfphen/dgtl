-- 017_connected_accounts.sql: connected accounts (a tenant's creators and their social accounts)
-- Module: lib/connections/. Read-only in this phase: content and insights.
-- A creator signs in with a network on the tenant's join page; that sign-in is
-- both their way in and the connection.
--
-- Idempotent like 001-016: every statement is safe to re-run.
--
-- A creator signs in with a network and the platform holds the token that
-- sign-in returned. Three rules shape these tables:
--   - The token is stored sealed (AES-256-GCM, lib/connections/vault.js) and a
--     revoked connection holds none.
--   - What the creator agreed to is its own row, with a hash of the words they
--     saw, and it outlives the connection: it is the proof a network asks for.
--   - The platform keeps links, captions and numbers. Never a creator's media.

-- ---------------------------------------------------------------------------
-- Creators: the people whose accounts a tenant works with (not sales leads,
-- not staff: a creator has no platform login)
-- ---------------------------------------------------------------------------

create table if not exists creators (
  id text primary key,
  team_id text not null references teams(id) on delete cascade,
  tenant_id text not null references tenants(id) on delete restrict,
  slug text not null,
  name text not null,
  email text,
  status text not null default 'active' check (status in ('active', 'archived')),
  -- 'self': they signed in on the join page. 'staff': a team member added them.
  origin text not null default 'staff' check (origin in ('staff', 'self')),
  -- Which point in the funnel sent them to the join page (?from=), if any.
  source text,
  created_by text references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists creators_tenant_slug_uidx on creators (tenant_id, slug);
create index if not exists creators_team_idx on creators (team_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Connections: one creator's account on one network
-- ---------------------------------------------------------------------------

create table if not exists creator_connections (
  id text primary key,
  team_id text not null references teams(id) on delete cascade,
  tenant_id text not null references tenants(id) on delete restrict,
  creator_id text not null references creators(id) on delete cascade,
  -- 'mock' is the fixture provider the pages and tests run on.
  provider text not null check (provider in ('mock', 'tiktok', 'instagram')),
  provider_account_id text not null,
  username text,
  display_name text,
  -- Public profile facts as text: { bio, verified, profileUrl }. No pictures.
  profile jsonb not null default '{}',
  -- The network's own permission names, exactly as it granted them.
  scopes jsonb not null default '[]',
  -- active: usable. expired: the network refused the token; sign in again.
  -- error: the last sync failed for another reason. revoked: disconnected.
  status text not null default 'active' check (status in ('active', 'expired', 'error', 'revoked')),
  -- vault.js format "v1.<keyId>.<iv>.<ciphertext>.<tag>", bound to this row's
  -- id and provider so it cannot be moved to another row.
  token_sealed text,
  token_key_id text,
  token_expires_at timestamptz,               -- null = the network sets no expiry
  -- Some networks (TikTok) issue a short access token and a long refresh
  -- token. Sealed the same way, under its own binding.
  refresh_sealed text,
  refresh_expires_at timestamptz,
  last_synced_at timestamptz,
  last_error text,
  connected_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by text references users(id) on delete set null,
  revoke_reason text,                         -- 'creator', 'staff', 'provider', 'deletion_request'
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint creator_connections_active_has_token check (status <> 'active' or token_sealed is not null),
  constraint creator_connections_revoked_has_none check (status <> 'revoked' or (token_sealed is null and refresh_sealed is null)),
  constraint creator_connections_token_has_key check ((token_sealed is null) = (token_key_id is null))
);
-- One live connection per account per tenant. Another tenant may connect the
-- same account: each keeps its own token and its own data.
create unique index if not exists creator_connections_live_account_uidx
  on creator_connections (tenant_id, provider, provider_account_id) where status <> 'revoked';
create index if not exists creator_connections_creator_idx on creator_connections (creator_id, connected_at desc);
create index if not exists creator_connections_team_idx on creator_connections (team_id, status);

-- ---------------------------------------------------------------------------
-- Consents: what a creator agreed to when they connected
-- ---------------------------------------------------------------------------

create table if not exists creator_consents (
  id text primary key,
  team_id text not null references teams(id) on delete cascade,
  tenant_id text not null references tenants(id) on delete restrict,
  creator_id text not null references creators(id) on delete cascade,
  -- Kept when the connection row goes, so the proof survives a disconnect.
  connection_id text references creator_connections(id) on delete set null,
  -- Capability keys from lib/connections/capabilities.js, e.g.
  -- ["content.read", "insights.read", "insights.share"].
  grants jsonb not null,
  statement_version text not null,
  statement_sha256 text not null,             -- of the exact words shown
  user_agent text,
  granted_at timestamptz not null default now(),
  withdrawn_at timestamptz
);
create index if not exists creator_consents_creator_idx on creator_consents (creator_id, granted_at desc);
create index if not exists creator_consents_connection_idx on creator_consents (connection_id);

-- ---------------------------------------------------------------------------
-- Media: a connected account's posts, as links and text only
-- ---------------------------------------------------------------------------

create table if not exists creator_media (
  id text primary key,
  team_id text not null references teams(id) on delete cascade,
  tenant_id text not null references tenants(id) on delete restrict,
  connection_id text not null references creator_connections(id) on delete cascade,
  provider_media_id text not null,
  kind text not null default 'post' check (kind in ('post', 'carousel', 'video', 'reel', 'story')),
  caption text not null default '',
  permalink text,
  posted_at timestamptz,
  first_seen_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists creator_media_connection_media_uidx on creator_media (connection_id, provider_media_id);
create index if not exists creator_media_connection_posted_idx on creator_media (connection_id, posted_at desc);

-- ---------------------------------------------------------------------------
-- Metric snapshots: one row per subject per day, so trends can be drawn
-- ---------------------------------------------------------------------------

create table if not exists creator_metric_snapshots (
  id text primary key,
  team_id text not null references teams(id) on delete cascade,
  tenant_id text not null references tenants(id) on delete restrict,
  connection_id text not null references creator_connections(id) on delete cascade,
  media_id text references creator_media(id) on delete cascade,   -- null = the account itself
  captured_on date not null,
  -- Provider-neutral names (lib/connections/metrics.js): followers, reach,
  -- following, posts, views, interactions, likes, comments, shares, saves,
  -- reposts, avgWatchMs, durationMs,
  -- and for an account an "audience" object.
  metrics jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists creator_metric_snapshots_subject_day_uidx
  on creator_metric_snapshots (connection_id, coalesce(media_id, ''), captured_on);
create index if not exists creator_metric_snapshots_team_idx on creator_metric_snapshots (team_id, captured_on desc);
