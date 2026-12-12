-- Culture Engine: desks imported from a design system (lib/designSystems.js).
-- Each row is a profile in the shape of profiles/*.js; the server merges them
-- with the code profiles. Their on/off switch is culture_profile_state, like
-- every desk's. Applied on every open, so every statement is idempotent.

create table if not exists culture_desks (
  id text primary key,
  name text not null,
  profile jsonb not null,
  origin jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
