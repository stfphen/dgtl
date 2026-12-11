// Culture Engine: the Settings switch writes only the `culture` key.
// It must never publish a tenant's unreviewed draft, change anything else in
// its config, or copy a code-only built-in tenant into the database.
//
// The tenant store reads APP_STORE_PATH when it loads, so every import below is
// dynamic and happens after the path points at a throwaway file.

import assert from "node:assert/strict";
import test, { after } from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const dir = await mkdtemp(path.join(os.tmpdir(), "culture-switch-"));
process.env.APP_STORE_PATH = path.join(dir, "app-store.json");
delete process.env.DATABASE_URL;

const { migratedPglite } = await import("./support/migrated-pglite.js");
const { __setCultureDbForTests } = await import("../lib/culture/store.js");
const { setCultureEnabled, cultureTenantsForTeam } = await import("../lib/culture/http.js");
const { getRenderableTenantConfig, getTenantByIdOrSlug, listTenants, upsertTenantConfig } = await import("../lib/store.js");

const db = await migratedPglite();
__setCultureDbForTests(db);
after(async () => {
  __setCultureDbForTests(null);
  await rm(dir, { recursive: true, force: true });
});

const TEAM = "team_default";
// Everything but the culture key (and write timestamps), at the top level and
// in the draft/published snapshots the base config carries.
const strip = (config) => {
  const { culture, updatedAt, updated_at, draftConfig, publishedConfig, ...rest } = config || {};
  const snapshot = (value) => {
    if (!value || typeof value !== "object") return value;
    const { culture: _c, updatedAt: _u, updated_at: _v, ...inner } = value;
    return inner;
  };
  return { ...rest, draftConfig: snapshot(draftConfig), publishedConfig: snapshot(publishedConfig) };
};

await db.exec(`insert into teams (id, name, slug) values ('${TEAM}', 'Default', 'default') on conflict (id) do nothing`);
// A stored client funnel whose draft holds edits nobody has published yet.
await db.exec(`insert into tenants (id, team_id, slug, config) values ('tenant_funnel', '${TEAM}', 'funnel', '{}'::jsonb)`);
await upsertTenantConfig(
  {
    id: "tenant_funnel",
    slug: "funnel",
    domains: ["funnel.example.com"],
    brand: { name: "Funnel Co" },
    hero: { headline: "Live headline" },
    draftConfig: { brand: { name: "Funnel Co" }, hero: { headline: "Unreviewed draft headline" } },
    publishedConfig: { brand: { name: "Funnel Co" }, hero: { headline: "Live headline" } }
  },
  { teamId: TEAM }
);

test("switching culture on adds only the culture key: no draft is published, nothing else changes", async () => {
  const before = await getTenantByIdOrSlug("tenant_funnel", { teamId: TEAM });
  const block = await setCultureEnabled({ teamId: TEAM, tenant: before, enabled: true });
  assert.equal(block.enabled, true);
  const afterOn = await getTenantByIdOrSlug("tenant_funnel", { teamId: TEAM });

  assert.deepEqual(afterOn.publishedConfig, { ...before.publishedConfig, culture: block }, "published gains culture and nothing else");
  assert.deepEqual(afterOn.draftConfig, { ...before.draftConfig, culture: block }, "draft gains culture and nothing else");
  assert.deepEqual(strip(afterOn), strip(before), "base config, domains and status unchanged");
  assert.equal(getRenderableTenantConfig(afterOn, "published").hero.headline, "Live headline", "the live funnel still shows the reviewed headline");
  assert.deepEqual(afterOn.domains, ["funnel.example.com"]);

  await setCultureEnabled({ teamId: TEAM, tenant: afterOn, enabled: false });
  const afterOff = await getTenantByIdOrSlug("tenant_funnel", { teamId: TEAM });
  assert.equal(afterOff.culture.enabled, false);
  assert.equal(afterOff.publishedConfig.culture.enabled, false);
  assert.deepEqual(strip(afterOff.publishedConfig), strip(before.publishedConfig));
  assert.deepEqual(strip(afterOff), strip(before));
});

test("a built-in tenant defined only in code is refused, and no row is written for it", async () => {
  const all = await listTenants({ teamId: TEAM });
  const codeOnly = all.find((t) => t.id !== "tenant_funnel");
  assert.ok(codeOnly, "the default team has built-in tenants");
  const storeBefore = await readFile(process.env.APP_STORE_PATH, "utf8");
  await assert.rejects(setCultureEnabled({ teamId: TEAM, tenant: codeOnly, enabled: true }), { code: "tenant_not_stored", status: 409 });
  assert.equal(await readFile(process.env.APP_STORE_PATH, "utf8"), storeBefore, "the tenant store is untouched");

  const listed = await cultureTenantsForTeam(TEAM);
  assert.equal(listed.find((t) => t.id === "tenant_funnel").stored, true);
  assert.equal(listed.find((t) => t.id === codeOnly.id).stored, false, "the Settings list offers no switch for it");
});
