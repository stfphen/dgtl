-- 018_connection_invites.sql: connected accounts, the connect flow
-- Module: lib/connections/. Follows 017.
--
-- Idempotent like 001-017: every statement is safe to re-run.
--
-- A creator has no platform login. Two secret links stand in for one:
--   - an invite link, made by staff, that lets the creator connect one account
--     once, before it expires;
--   - a manage link, given to the creator when they connect, that lets them
--     see the connection and disconnect it.
-- Each link carries a random token. Only its SHA-256 is stored, so a database
-- dump holds no usable link.

create table if not exists creator_invites (
  id text primary key,
  team_id text not null references teams(id) on delete cascade,
  tenant_id text not null references tenants(id) on delete restrict,
  creator_id text not null references creators(id) on delete cascade,
  provider text not null check (provider in ('mock', 'instagram')),
  -- The capability keys the creator will be asked for (capabilities.js).
  grants jsonb not null,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  connection_id text references creator_connections(id) on delete set null,
  revoked_at timestamptz,
  created_by text references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists creator_invites_creator_idx on creator_invites (creator_id, created_at desc);
create index if not exists creator_invites_team_idx on creator_invites (team_id, created_at desc);

alter table creator_connections add column if not exists manage_token_hash text;
create unique index if not exists creator_connections_manage_token_uidx
  on creator_connections (manage_token_hash) where manage_token_hash is not null;
