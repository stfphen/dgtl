-- 004_culture_advisor.sql: the advisor's verdict on each story (lib/advisor.js).
-- Applied on every open, so every statement is idempotent. Stories pulled before
-- this have no verdict (gate is null) until "Check the feed" reads them again;
-- nothing is archived or re-scored by the migration itself.

-- { v, verdict: pass|hold|reject, code, format, reasons[], terms[], places[], fit, categories[], clusterOf, override }
alter table culture_items add column if not exists gate jsonb;
-- The first story in the feed with the same headline subject (a second source's copy points at it).
alter table culture_items add column if not exists cluster_id text;
create index if not exists culture_items_cluster_idx on culture_items (tenant_id, cluster_id) where cluster_id is not null;

-- How many stories a run filtered out or held for a person.
alter table culture_runs add column if not exists items_filtered integer not null default 0;
